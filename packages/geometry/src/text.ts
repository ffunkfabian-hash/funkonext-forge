import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import opentype, { type Font } from "opentype.js";
import { computeInputDigest, type StructuredIssue } from "@funkonext/contracts";
import { DEFAULT_FONT_ID, fontForCharacter, resolveCuratedFont, stripVariationSelectors, type LoadedFont } from "./fonts.js";
import { mergeOverlappingOutlines, type ManifoldWasm } from "./kernel.js";

const require = createRequire(import.meta.url);

export interface BundledFontInfo {
  fontId: string;
  version: string;
  sha256: string;
  license: string;
  redistributable: boolean;
  filePath: string;
}

let cachedFont: { font: Font; info: BundledFontInfo } | null = null;

export function getBundledDefaultFont(): { font: Font; info: BundledFontInfo } {
  if (cachedFont) return cachedFont;
  const filePath = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");
  const buf = readFileSync(filePath);
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const font = opentype.parse(arrayBuffer);
  const info: BundledFontInfo = {
    fontId: "dejavu-sans-bold",
    version: "2.37.3",
    sha256,
    license: "DejaVu Fonts License (Bitstream Vera / Arev permissive license)",
    redistributable: true,
    filePath,
  };
  cachedFont = { font, info };
  return cachedFont;
}

let chosenFontId: string | null = null;

/**
 * Sets all texts of one synchronous build in the given catalogue font. Unknown or missing ids keep the default font.
 * The font changes the model but is no parameter of the modules, so it enters the digest here.
 */
export function withTextFont<T extends { inputDigest: string }>(fontId: unknown, build: () => T): T {
  const outer = chosenFontId;
  chosenFontId = typeof fontId === "string" ? fontId : null;
  try {
    const result = build();
    const used = chosenFontId ? resolveCuratedFont(chosenFontId)?.meta.fontAssetId : undefined;
    return used && used !== DEFAULT_FONT_ID
      ? { ...result, inputDigest: computeInputDigest({ inputDigest: result.inputDigest, textFontId: used }) }
      : result;
  } finally {
    chosenFontId = outer;
  }
}

export function currentTextFont(fontId: string | null = chosenFontId): LoadedFont {
  return (fontId ? resolveCuratedFont(fontId) : null) ?? resolveCuratedFont(DEFAULT_FONT_ID)!;
}

function sampleQuad(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  steps: number
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ]);
  }
  return pts;
}

function sampleCubic(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  steps: number
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

export interface TextContoursResult {
  polygons: Array<Array<[number, number]>>;
  boundsMm: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
  missingCharacters: string[];
  issues: StructuredIssue[];
  contourCount: number;
}

/** Characters of a text that neither the chosen font nor the default one has a glyph for; they would come out as empty boxes. */
function findMissingCharacters(text: string, chosen: LoadedFont = currentTextFont()): string[] {
  const missing = new Set<string>();
  for (const ch of stripVariationSelectors(text.normalize("NFC"))) {
    if (/\s/.test(ch)) continue;
    if (!fontForCharacter(chosen, ch)) missing.add(ch);
  }
  return [...missing];
}

/** Characters that a text in this font of the catalogue could not be printed with. */
export const missingTextCharacters = (text: string, fontId: string): string[] => findMissingCharacters(text, currentTextFont(fontId));

function missingGlyphsIssue(missing: string[], fieldPath: string): StructuredIssue {
  const chars = missing.join(", ");
  return {
    code: "CORE.FONT_MISSING_GLYPHS",
    severity: "blocker",
    fieldPaths: [fieldPath],
    messageKey: "errors.font.missingGlyphs",
    messageParams: { chars },
    suggestedAction: `Diese Zeichen gibt es in der Schrift nicht: ${chars}. Entferne sie oder schreibe den Text anders.`,
  };
}

/** Reports characters without a glyph once per input field, however often the text is laid out. */
export function reportMissingGlyphs(issues: StructuredIssue[], text: string, fieldPath: string): void {
  if (issues.some((i) => i.code === "CORE.FONT_MISSING_GLYPHS" && i.fieldPaths.includes(fieldPath))) return;
  const missing = findMissingCharacters(text);
  if (missing.length > 0) issues.push(missingGlyphsIssue(missing, fieldPath));
}

/**
 * Converts text into closed 2D millimeter contours preserving inner holes (A, B, O, Ö, Ü, etc.)
 * using opentype.js glyph outlines. Flips Y from font screen-down coords into RH_Z_UP (+Y up).
 */
export function buildTextContoursMm(
  text: string,
  fontSizeMm: number,
  options: { curveSteps?: number; fieldPath?: string; fontId?: string } = {}
): TextContoursResult {
  const chosen = currentTextFont(options.fontId);
  const curveSteps = options.curveSteps ?? 10;
  const fieldPath = options.fieldPath ?? "/parameters/labelText";
  const normalized = stripVariationSelectors(text.normalize("NFC"));

  const missingCharacters = findMissingCharacters(normalized, chosen);
  const issues: StructuredIssue[] = missingCharacters.length > 0 ? [missingGlyphsIssue(missingCharacters, fieldPath)] : [];

  // Characters of one font stay together, so that kerning between them is kept
  const runs: Array<{ font: Font; text: string }> = [];
  for (const ch of normalized) {
    const font = fontForCharacter(chosen, ch) ?? chosen.font;
    const last = runs[runs.length - 1];
    if (last && (last.font === font || /\s/.test(ch))) last.text += ch;
    else runs.push({ font, text: ch });
  }
  let runX = 0;
  const commands = runs.flatMap(({ font, text: run }) => {
    const x = runX;
    runX += font.getAdvanceWidth(run, fontSizeMm);
    return font.getPath(run, x, 0, fontSizeMm).commands;
  });
  const rawPolys: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  let cursor: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];

  const pushPoint = (pt: [number, number]) => {
    const prev = current[current.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) {
      current.push(pt);
    }
  };

  for (const cmd of commands) {
    if (cmd.type === "M") {
      if (current.length >= 3) rawPolys.push(current);
      current = [];
      start = [cmd.x, -cmd.y];
      cursor = start;
      pushPoint(start);
    } else if (cmd.type === "L") {
      const next: [number, number] = [cmd.x, -cmd.y];
      pushPoint(next);
      cursor = next;
    } else if (cmd.type === "Q") {
      const p1: [number, number] = [cmd.x1, -cmd.y1];
      const p2: [number, number] = [cmd.x, -cmd.y];
      for (const pt of sampleQuad(cursor, p1, p2, curveSteps)) pushPoint(pt);
      cursor = p2;
    } else if (cmd.type === "C") {
      const p1: [number, number] = [cmd.x1, -cmd.y1];
      const p2: [number, number] = [cmd.x2, -cmd.y2];
      const p3: [number, number] = [cmd.x, -cmd.y];
      for (const pt of sampleCubic(cursor, p1, p2, p3, curveSteps)) pushPoint(pt);
      cursor = p3;
    } else if (cmd.type === "Z") {
      if (current.length >= 3) {
        const first = current[0]!;
        const last = current[current.length - 1]!;
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) current.pop();
        if (current.length >= 3) rawPolys.push(current);
      }
      current = [];
      cursor = start;
    }
  }
  if (current.length >= 3) rawPolys.push(current);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of rawPolys) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (!Number.isFinite(minX)) {
    return {
      polygons: [],
      boundsMm: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
      missingCharacters,
      issues,
      contourCount: 0,
    };
  }

  // Center text around (0, 0) in XY
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const centered = rawPolys.map((poly) => poly.map(([x, y]): [number, number] => [x - cx, y - cy]));
  const width = maxX - minX;
  const height = maxY - minY;

  return {
    polygons: chosen.overlaps ? mergeOverlappingOutlines(centered) : centered,
    boundsMm: {
      minX: -width / 2,
      minY: -height / 2,
      maxX: width / 2,
      maxY: height / 2,
      width,
      height,
    },
    missingCharacters,
    issues,
    contourCount: centered.length,
  };
}

export function extrudeTextManifold(
  wasm: ManifoldWasm,
  text: string,
  fontSizeMm: number,
  depthMm: number,
  options: { curveSteps?: number; maxWidthMm?: number; fieldPath?: string; fontId?: string } = {}
): { manifold: any | null; contours: TextContoursResult } {
  const contours = buildTextContoursMm(text, fontSizeMm, options);
  if (contours.polygons.length === 0 || contours.issues.some((i) => i.severity === "blocker")) {
    return { manifold: null, contours };
  }
  // CrossSection.evenOdd is winding-independent and accurately preserves inner holes (A, B, O, Ö, Ü).
  let section = wasm.CrossSection.evenOdd(contours.polygons);
  if (options.maxWidthMm && contours.boundsMm.width > options.maxWidthMm) {
    const scale = options.maxWidthMm / contours.boundsMm.width;
    const scaled = section.scale([scale, scale]);
    section.delete();
    section = scaled;
  }
  const solid = wasm.Manifold.extrude(section, depthMm, 1, 0, [1, 1], false);
  section.delete();
  return { manifold: solid, contours };
}

/** A circular keep-out area (drill hole incl. countersink, QR field …) that fitted text must stay clear of. */
export interface TextKeepOutCircle {
  xMm: number;
  yMm: number;
  radiusMm: number;
}

export interface FittedTextLineRequest {
  text: string;
  /** Preferred font size; the line is never set larger than this. */
  targetSizeMm: number;
  /** Vertical centre of the line's slot. */
  centerYMm: number;
  /** Height of the slot; a wrapped line has to fit both rows inside it. */
  slotHeightMm: number;
}

export interface FittedTextLineResult {
  text: string;
  rows: string[];
  sizeMm: number;
  /** Width the text needs at the minimum size vs. the width that is free at its height. */
  neededWidthMm: number;
  availableWidthMm: number;
  fits: boolean;
}

/**
 * Sets one or more centred text lines into a box (G2/G3): each line is shrunk until it fits the free width at its
 * height – the box width minus every keep-out circle that reaches into that band – but never below `minSizeMm`.
 * Below that the line is wrapped into two rows when its slot is tall enough; otherwise it is reported as not
 * fitting (and set at the size that does fit, so the preview shows the problem without leaving the plate).
 * Never lets text run over the box edge, a hole or a countersink.
 */
export function fitTextLinesInBox(input: {
  lines: FittedTextLineRequest[];
  centerXMm: number;
  maxWidthMm: number;
  minSizeMm: number;
  keepOuts?: TextKeepOutCircle[];
  clearanceMm?: number;
}): { polygons: Array<Array<[number, number]>>; lines: FittedTextLineResult[] } {
  const clearance = input.clearanceMm ?? 1.0;
  const keepOuts = input.keepOuts ?? [];
  const cx = input.centerXMm;

  // Free half width for a horizontal band [y0, y1] centred on cx.
  const freeHalfWidth = (y0: number, y1: number): number => {
    let half = Math.max(0, input.maxWidthMm / 2);
    for (const k of keepOuts) {
      const r = k.radiusMm + clearance;
      const dy = k.yMm < y0 ? y0 - k.yMm : k.yMm > y1 ? k.yMm - y1 : 0;
      if (dy >= r) continue;
      // Horizontal reach of the circle at the closest band height.
      const reach = Math.sqrt(Math.max(0, r * r - dy * dy));
      const dx = Math.abs(k.xMm - cx);
      half = Math.min(half, dx - reach);
    }
    return Math.max(0, half);
  };

  type Placed = { polys: Array<Array<[number, number]>>; sizeMm: number; widthAtSize: number; widthPerMm: number; freeW: number };
  // Places one row centred at (cx, y) at the largest size <= maxSize that fits its band.
  const placeRow = (text: string, y: number, maxSize: number): Placed | null => {
    const probe = buildTextContoursMm(text, maxSize);
    if (!probe.polygons.length) return null;
    const w0 = Math.max(1e-3, probe.boundsMm.width);
    const h0 = Math.max(1e-3, probe.boundsMm.height);
    let size = maxSize;
    for (let iter = 0; iter < 6; iter++) {
      const halfH = (h0 * size) / maxSize / 2;
      const freeW = 2 * freeHalfWidth(y - halfH, y + halfH);
      const next = Math.min(maxSize, (maxSize * freeW) / w0);
      if (Math.abs(next - size) < 1e-3) {
        size = next;
        break;
      }
      size = next;
    }
    const halfH = (h0 * size) / maxSize / 2;
    const freeW = 2 * freeHalfWidth(y - halfH, y + halfH);
    // Glyph outlines scale linearly with the font size, so the probe is scaled instead of laid out again
    const k = size / maxSize;
    const polys =
      size > 0.5 ? probe.polygons.map((poly) => poly.map(([x, yy]): [number, number] => [x * k + cx, yy * k + y])) : [];
    return { polys, sizeMm: size, widthAtSize: (w0 * size) / maxSize, widthPerMm: w0 / maxSize, freeW };
  };

  const polygons: Array<Array<[number, number]>> = [];
  const results: FittedTextLineResult[] = [];
  for (const line of input.lines) {
    const text = line.text.trim();
    if (!text) continue;
    const single = placeRow(text, line.centerYMm, line.targetSizeMm);
    if (!single) continue;
    const probeAtMin = single.widthPerMm * input.minSizeMm;
    if (single.sizeMm >= input.minSizeMm - 1e-6) {
      polygons.push(...single.polys);
      results.push({ text, rows: [text], sizeMm: single.sizeMm, neededWidthMm: probeAtMin, availableWidthMm: single.freeW, fits: true });
      continue;
    }

    // Try two rows: split at the word gap that balances both halves best.
    const words = text.split(/\s+/);
    let wrapped: { rows: string[]; placed: Placed[] } | null = null;
    if (words.length > 1) {
      let best: [string, string] | null = null;
      let bestW = Infinity;
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(" ");
        const b = words.slice(i).join(" ");
        const w = Math.max(buildTextContoursMm(a, 10).boundsMm.width, buildTextContoursMm(b, 10).boundsMm.width);
        if (w < bestW) {
          bestW = w;
          best = [a, b];
        }
      }
      if (best) {
        const rowSize = Math.min(line.targetSizeMm, line.slotHeightMm / 2.45);
        const step = rowSize * 1.22;
        const top = placeRow(best[0], line.centerYMm + step / 2, rowSize);
        const bottom = placeRow(best[1], line.centerYMm - step / 2, rowSize);
        if (top && bottom) {
          const size = Math.min(top.sizeMm, bottom.sizeMm);
          if (size >= input.minSizeMm - 1e-6) {
            // Both rows at the same size for an even look.
            const t2 = size < top.sizeMm - 1e-3 ? placeRow(best[0], line.centerYMm + step / 2, size)! : top;
            const b2 = size < bottom.sizeMm - 1e-3 ? placeRow(best[1], line.centerYMm - step / 2, size)! : bottom;
            wrapped = { rows: best, placed: [t2, b2] };
          }
        }
      }
    }
    if (wrapped) {
      for (const pl of wrapped.placed) polygons.push(...pl.polys);
      results.push({
        text,
        rows: wrapped.rows,
        sizeMm: Math.min(...wrapped.placed.map((pl) => pl.sizeMm)),
        neededWidthMm: probeAtMin,
        availableWidthMm: Math.min(...wrapped.placed.map((pl) => pl.freeW)),
        fits: true,
      });
      continue;
    }
    polygons.push(...single.polys);
    results.push({ text, rows: [text], sizeMm: single.sizeMm, neededWidthMm: probeAtMin, availableWidthMm: single.freeW, fits: false });
  }
  return { polygons, lines: results };
}
