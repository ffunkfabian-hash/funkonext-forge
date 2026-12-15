import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import opentype, { type Font } from "opentype.js";
import type { StructuredIssue } from "@funkonext/contracts";
import { getManifoldWasm } from "./kernel.js";

const require = createRequire(import.meta.url);

export interface CuratedFontMeta {
  fontAssetId: string;
  family: string;
  style: string;
  version: string;
  sha256: string;
  license: string;
  redistributable: boolean;
  filePath: string;
  recommendedMinStrokeMm: number;
}

const FONT_DEFINITIONS = [
  {
    fontAssetId: "font-dejavu-sans-bold",
    family: "DejaVu Sans",
    style: "Bold",
    modulePath: "dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf",
    recommendedMinStrokeMm: 0.55,
  },
  {
    fontAssetId: "font-dejavu-sans",
    family: "DejaVu Sans",
    style: "Regular",
    modulePath: "dejavu-fonts-ttf/ttf/DejaVuSans.ttf",
    recommendedMinStrokeMm: 0.45,
  },
  {
    fontAssetId: "font-dejavu-mono-bold",
    family: "DejaVu Sans Mono",
    style: "Bold",
    modulePath: "dejavu-fonts-ttf/ttf/DejaVuSansMono-Bold.ttf",
    recommendedMinStrokeMm: 0.52,
  },
  {
    fontAssetId: "font-dejavu-serif-bold",
    family: "DejaVu Serif",
    style: "Bold",
    modulePath: "dejavu-fonts-ttf/ttf/DejaVuSerif-Bold.ttf",
    recommendedMinStrokeMm: 0.48,
  },
] as const;

const loadedFonts = new Map<string, { font: Font; meta: CuratedFontMeta }>();

function ensureFontsLoaded() {
  if (loadedFonts.size > 0) return;
  for (const def of FONT_DEFINITIONS) {
    const filePath = require.resolve(def.modulePath);
    const buf = readFileSync(filePath);
    const sha256 = createHash("sha256").update(buf).digest("hex");
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const font = opentype.parse(ab);
    loadedFonts.set(def.fontAssetId, {
      font,
      meta: {
        fontAssetId: def.fontAssetId,
        family: def.family,
        style: def.style,
        version: "2.37.3",
        sha256,
        license: "DejaVu Fonts License (Bitstream Vera / Arev permissive license)",
        redistributable: true,
        filePath,
        recommendedMinStrokeMm: def.recommendedMinStrokeMm,
      },
    });
  }
}

export function listCuratedFonts(): CuratedFontMeta[] {
  ensureFontsLoaded();
  return [...loadedFonts.values()].map((entry) => entry.meta);
}

/**
 * Strictly resolves a curated font by fontAssetId. NEVER falls back to an uncontrolled system font (Abnahme #3).
 */
export function resolveCuratedFont(fontAssetId: string): { font: Font; meta: CuratedFontMeta } | null {
  ensureFontsLoaded();
  return loadedFonts.get(fontAssetId) ?? null;
}

function sampleQuad(p0: [number, number], p1: [number, number], p2: [number, number], steps: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return pts;
}

function sampleCubic(p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], steps: number): Array<[number, number]> {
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

function pathCommandsToPolygons(
  commands: Array<{ type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }>,
  curveSteps: number
): Array<Array<[number, number]>> {
  const polys: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  let cursor: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];
  const push = (pt: [number, number]) => {
    const prev = current[current.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) current.push(pt);
  };
  for (const cmd of commands) {
    if (cmd.type === "M") {
      if (current.length >= 3) polys.push(current);
      current = [];
      start = [cmd.x!, -cmd.y!];
      cursor = start;
      push(start);
    } else if (cmd.type === "L") {
      const next: [number, number] = [cmd.x!, -cmd.y!];
      push(next);
      cursor = next;
    } else if (cmd.type === "Q") {
      const p1: [number, number] = [cmd.x1!, -cmd.y1!];
      const p2: [number, number] = [cmd.x!, -cmd.y!];
      for (const pt of sampleQuad(cursor, p1, p2, curveSteps)) push(pt);
      cursor = p2;
    } else if (cmd.type === "C") {
      const p1: [number, number] = [cmd.x1!, -cmd.y1!];
      const p2: [number, number] = [cmd.x2!, -cmd.y2!];
      const p3: [number, number] = [cmd.x!, -cmd.y!];
      for (const pt of sampleCubic(cursor, p1, p2, p3, curveSteps)) push(pt);
      cursor = p3;
    } else if (cmd.type === "Z") {
      if (current.length >= 3) {
        const first = current[0]!;
        const last = current[current.length - 1]!;
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) current.pop();
        if (current.length >= 3) polys.push(current);
      }
      current = [];
      cursor = start;
    }
  }
  if (current.length >= 3) polys.push(current);
  return polys;
}

function measureLineAdvance(font: Font, line: string, fontSizeMm: number, letterSpacingMm: number): number {
  const unitsPerEm = (font as unknown as { unitsPerEm: number }).unitsPerEm || 2048;
  const scale = fontSizeMm / unitsPerEm;
  const chars = [...line];
  let x = 0;
  for (let i = 0; i < chars.length; i++) {
    const g = font.charToGlyph(chars[i]!) as unknown as { advanceWidth?: number };
    x += (g.advanceWidth ?? unitsPerEm * 0.5) * scale;
    if (i < chars.length - 1) x += letterSpacingMm;
  }
  return x;
}

function buildLinePolygons(
  font: Font,
  line: string,
  fontSizeMm: number,
  letterSpacingMm: number,
  curveSteps: number
): { polygons: Array<Array<[number, number]>>; advanceWidthMm: number } {
  const unitsPerEm = (font as unknown as { unitsPerEm: number }).unitsPerEm || 2048;
  const scale = fontSizeMm / unitsPerEm;
  const chars = [...line];
  let cursorX = 0;
  const allPolys: Array<Array<[number, number]>> = [];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const g = font.charToGlyph(ch) as unknown as { advanceWidth?: number; getPath?: (x: number, y: number, sz: number) => { commands: any[] } };
    const p = font.getPath(ch, cursorX, 0, fontSizeMm);
    allPolys.push(...pathCommandsToPolygons(p.commands, curveSteps));
    cursorX += (g.advanceWidth ?? unitsPerEm * 0.5) * scale + (i < chars.length - 1 ? letterSpacingMm : 0);
  }
  return { polygons: allPolys, advanceWidthMm: cursorX };
}

function wrapTextLines(
  font: Font,
  text: string,
  fontSizeMm: number,
  letterSpacingMm: number,
  maxWidthMm: number,
  wrapMode: "explicit" | "word"
): string[] {
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  if (wrapMode === "explicit") return paragraphs;

  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (!current || measureLineAdvance(font, candidate, fontSizeMm, letterSpacingMm) <= maxWidthMm) {
        current = candidate;
      } else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export interface ShapedTextBlockInput {
  id: string;
  text: string;
  fontAssetId: string;
  fontSizeMm: number;
  letterSpacingMm: number;
  lineHeightFactor: number;
  horizontalAlign: "left" | "center" | "right";
  verticalAlign: "top" | "center" | "bottom";
  wrapMode: "explicit" | "word";
  fitMode: "fixed" | "shrink_to_fit";
  minFontSizeMm: number | null;
  frame: { xMm: number; yMm: number; widthMm: number; heightMm: number; rotationDeg: number };
  fieldPathPrefix: string;
  curveSteps?: number;
}

export interface ShapedTextBlockResult {
  polygons: Array<Array<[number, number]>>;
  resolvedFontSizeMm: number;
  visibleSizeMm: { width: number; height: number };
  boundsMm: { minX: number; minY: number; maxX: number; maxY: number };
  lines: string[];
  fontMeta: CuratedFontMeta | null;
  issues: StructuredIssue[];
}

export function shapeTextBlockToPolygons(input: ShapedTextBlockInput): ShapedTextBlockResult {
  const issues: StructuredIssue[] = [];
  const resolved = resolveCuratedFont(input.fontAssetId);
  if (!resolved) {
    issues.push({
      code: "LABEL.FONT_NOT_AVAILABLE",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/fontAssetId`],
      messageKey: "errors.label.fontNotAvailable",
      messageParams: { fontAssetId: input.fontAssetId },
      suggestedAction: "Wähle eine zugelassene Schrift aus dem kuratierten Schriftkatalog (kein Systemfont-Fallback).",
    });
    return {
      polygons: [],
      resolvedFontSizeMm: input.fontSizeMm,
      visibleSizeMm: { width: 0, height: 0 },
      boundsMm: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      lines: [],
      fontMeta: null,
      issues,
    };
  }

  const { font, meta } = resolved;
  // Reproducible NFC normalization preserves accents, umlauts, and combining marks (Abnahme #2)
  const normalized = input.text.normalize("NFC");
  const missing = new Set<string>();
  for (const ch of normalized) {
    if (/\s/.test(ch)) continue;
    const glyph = font.charToGlyph(ch);
    if (!glyph || glyph.index === 0) missing.add(ch);
  }
  if (missing.size > 0) {
    issues.push({
      code: "LABEL.FONT_GLYPH_MISSING",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/text`, `${input.fieldPathPrefix}/fontAssetId`],
      messageKey: "errors.label.glyphMissing",
      messageParams: { chars: [...missing].join(", "), font: `${meta.family} ${meta.style}` },
      suggestedAction: "Entferne die nicht unterstützten Zeichen oder wähle eine andere Katalogschrift.",
    });
    return {
      polygons: [],
      resolvedFontSizeMm: input.fontSizeMm,
      visibleSizeMm: { width: 0, height: 0 },
      boundsMm: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      lines: [],
      fontMeta: meta,
      issues,
    };
  }

  const curveSteps = input.curveSteps ?? 10;

  const layoutAtSize = (sizeMm: number) => {
    const lines = wrapTextLines(font, normalized, sizeMm, input.letterSpacingMm, input.frame.widthMm, input.wrapMode);
    const lineStep = sizeMm * input.lineHeightFactor;
    const built = lines.map((line) => buildLinePolygons(font, line, sizeMm, input.letterSpacingMm, curveSteps));
    const maxLineW = built.reduce((m, b) => Math.max(m, b.advanceWidthMm), 0);
    const totalH = Math.max(sizeMm, (lines.length - 1) * lineStep + sizeMm * 0.85);

    const placed: Array<Array<[number, number]>> = [];
    for (let li = 0; li < built.length; li++) {
      const b = built[li]!;
      const offsetX =
        input.horizontalAlign === "left"
          ? -input.frame.widthMm / 2
          : input.horizontalAlign === "right"
            ? input.frame.widthMm / 2 - b.advanceWidthMm
            : -b.advanceWidthMm / 2;
      // Compute baseline Y relative to block center
      const topBaseline = totalH / 2 - sizeMm * 0.72;
      const verticalShift =
        input.verticalAlign === "top"
          ? input.frame.heightMm / 2 - totalH / 2
          : input.verticalAlign === "bottom"
            ? -input.frame.heightMm / 2 + totalH / 2
            : 0;
      const baseY = topBaseline - li * lineStep + verticalShift;
      for (const poly of b.polygons) {
        placed.push(poly.map(([x, y]) => [x + offsetX, y + baseY]));
      }
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const poly of placed) {
      for (const [x, y] of poly) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    const visW = Number.isFinite(minX) ? maxX - minX : 0;
    const visH = Number.isFinite(minY) ? maxY - minY : 0;
    const fitsWidth = Math.max(maxLineW, visW) <= input.frame.widthMm + 0.05;
    const fitsHeight = Math.max(totalH, visH) <= input.frame.heightMm + 0.05;
    return { placed, lines, visW, visH, fits: fitsWidth && fitsHeight };
  };

  let chosenSize = input.fontSizeMm;
  let result = layoutAtSize(chosenSize);

  if (!result.fits && input.fitMode === "shrink_to_fit" && input.minFontSizeMm !== null) {
    // Uniform proportional shrink down to minFontSizeMm (never silent truncation or horizontal squash — Abnahme #4)
    let lo = input.minFontSizeMm;
    let hi = input.fontSizeMm;
    const atMin = layoutAtSize(lo);
    if (atMin.fits) {
      let best = atMin;
      let bestSize = lo;
      for (let iter = 0; iter < 12; iter++) {
        const mid = Number(((lo + hi) / 2).toFixed(3));
        const trial = layoutAtSize(mid);
        if (trial.fits) {
          best = trial;
          bestSize = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      chosenSize = bestSize;
      result = best;
    } else {
      chosenSize = lo;
      result = atMin;
    }
  }

  if (!result.fits) {
    issues.push({
      code: "LABEL.TEXT_OVERFLOW",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/text`, `${input.fieldPathPrefix}/frame`],
      messageKey: "errors.label.textOverflow",
      messageParams: {
        resolvedFontSizeMm: Number(chosenSize.toFixed(2)),
        textWidthMm: Number(result.visW.toFixed(2)),
        frameWidthMm: input.frame.widthMm,
      },
      suggestedAction: "Vergrößere den Textrahmen, kürze den Text oder senke die Mindestschriftgröße.",
    });
  }

  // Rotate around frame center (+CCW from +Z) and translate to frame (xMm, yMm)
  const rad = (input.frame.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const finalPolys = result.placed.map((poly) =>
    poly.map(([px, py]): [number, number] => {
      const rx = px * cos - py * sin + input.frame.xMm;
      const ry = px * sin + py * cos + input.frame.yMm;
      if (rx < minX) minX = rx;
      if (ry < minY) minY = ry;
      if (rx > maxX) maxX = rx;
      if (ry > maxY) maxY = ry;
      return [rx, ry];
    })
  );

  return {
    polygons: finalPolys,
    resolvedFontSizeMm: Number(chosenSize.toFixed(3)),
    visibleSizeMm: { width: Number(result.visW.toFixed(3)), height: Number(result.visH.toFixed(3)) },
    boundsMm: Number.isFinite(minX)
      ? { minX, minY, maxX, maxY }
      : { minX: input.frame.xMm, minY: input.frame.yMm, maxX: input.frame.xMm, maxY: input.frame.yMm },
    lines: result.lines,
    fontMeta: meta,
    issues,
  };
}

export async function polygonsToCrossSection(polygons: Array<Array<[number, number]>>, fillRule: "evenodd" | "nonzero" = "evenodd") {
  const wasm = await getManifoldWasm();
  if (polygons.length === 0) return null;
  return fillRule === "nonzero" ? wasm.CrossSection.nonZero(polygons) : wasm.CrossSection.evenOdd(polygons);
}
