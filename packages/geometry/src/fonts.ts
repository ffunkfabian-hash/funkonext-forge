import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import opentype, { type Font } from "opentype.js";
import type { StructuredIssue } from "@funkonext/contracts";
import { getManifoldWasm, mergeOverlappingOutlines } from "./kernel.js";

const require = createRequire(import.meta.url);

export type FontCategory = "Klar" | "Rund" | "Schmal" | "Schreibschrift" | "Elegant" | "Auffällig" | "Schablone" | "Technik";

export interface CuratedFontMeta {
  fontAssetId: string;
  family: string;
  style: string;
  /** What the font is good for, in plain words. */
  category: FontCategory;
  version: string;
  sha256: string;
  license: string;
  redistributable: boolean;
  filePath: string;
  recommendedMinStrokeMm: number;
}

interface FontDefinition {
  fontAssetId: string;
  family: string;
  style: string;
  category: FontCategory;
  modulePath: string;
  /** Further file with the letters of other European languages. */
  extraPath?: string;
  packageName: string;
  license: string;
  recommendedMinStrokeMm: number;
}

const dejavu = (id: string, family: string, style: string, file: string, category: FontCategory, recommendedMinStrokeMm: number): FontDefinition => ({
  fontAssetId: `font-dejavu-${id}`, family, style, category, recommendedMinStrokeMm,
  modulePath: `dejavu-fonts-ttf/ttf/${file}.ttf`,
  packageName: "dejavu-fonts-ttf",
  license: "DejaVu Fonts License (Bitstream Vera / Arev permissive license)",
});
const openFont = (id: string, family: string, weight: number, style: string, category: FontCategory, recommendedMinStrokeMm: number): FontDefinition => ({
  fontAssetId: `font-${id}`, family, style, category, recommendedMinStrokeMm,
  modulePath: `@fontsource/${id}/files/${id}-latin-${weight}-normal.woff`,
  extraPath: `@fontsource/${id}/files/${id}-latin-ext-${weight}-normal.woff`,
  packageName: `@fontsource/${id}`,
  license: "SIL Open Font License 1.1",
});

export const DEFAULT_FONT_ID = "font-dejavu-sans-bold";

const FONT_DEFINITIONS: readonly FontDefinition[] = [
  dejavu("sans-bold", "DejaVu Sans", "Bold", "DejaVuSans-Bold", "Klar", 0.55),
  dejavu("sans", "DejaVu Sans", "Regular", "DejaVuSans", "Klar", 0.45),
  openFont("montserrat", "Montserrat", 700, "Bold", "Klar", 0.5),
  openFont("poppins", "Poppins", 700, "Bold", "Klar", 0.5),
  openFont("fredoka", "Fredoka", 600, "SemiBold", "Rund", 0.5),
  openFont("nunito", "Nunito", 800, "ExtraBold", "Rund", 0.5),
  openFont("oswald", "Oswald", 600, "SemiBold", "Schmal", 0.5),
  openFont("barlow-condensed", "Barlow Condensed", 700, "Bold", "Schmal", 0.5),
  openFont("bebas-neue", "Bebas Neue", 400, "Großbuchstaben", "Schmal", 0.5),
  openFont("pacifico", "Pacifico", 400, "Regular", "Schreibschrift", 0.45),
  openFont("lobster", "Lobster", 400, "Regular", "Schreibschrift", 0.45),
  openFont("caveat", "Caveat", 700, "Bold", "Schreibschrift", 0.4),
  openFont("patrick-hand", "Patrick Hand", 400, "Regular", "Schreibschrift", 0.4),
  dejavu("serif-bold", "DejaVu Serif", "Bold", "DejaVuSerif-Bold", "Elegant", 0.48),
  openFont("playfair-display", "Playfair Display", 800, "ExtraBold", "Elegant", 0.35),
  openFont("alfa-slab-one", "Alfa Slab One", 400, "Regular", "Auffällig", 0.5),
  openFont("bangers", "Bangers", 400, "Comic", "Auffällig", 0.5),
  openFont("saira-stencil-one", "Saira Stencil One", 400, "Regular", "Schablone", 0.5),
  openFont("press-start-2p", "Press Start 2P", 400, "Pixel", "Technik", 0.6),
  dejavu("mono-bold", "DejaVu Sans Mono", "Bold", "DejaVuSansMono-Bold", "Technik", 0.52),
];

export interface LoadedFont {
  font: Font;
  /** Same design, letters of other European languages. */
  extra: Font | null;
  /** Letters may overlap each other, so their outlines have to be merged. */
  overlaps: boolean;
  meta: CuratedFontMeta;
}

// Fonts are parsed on first use: all of them together would take memory that a small server needs elsewhere
const loadedFonts = new Map<string, LoadedFont>();
const fontMetas = new Map<string, CuratedFontMeta>();

const readFont = (path: string): Font => {
  const buf = readFileSync(require.resolve(path));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
};

function metaOf(def: FontDefinition): CuratedFontMeta {
  const known = fontMetas.get(def.fontAssetId);
  if (known) return known;
  const filePath = require.resolve(def.modulePath);
  const meta: CuratedFontMeta = {
    fontAssetId: def.fontAssetId,
    family: def.family,
    style: def.style,
    category: def.category,
    version: (require(`${def.packageName}/package.json`) as { version: string }).version,
    sha256: createHash("sha256").update(readFileSync(filePath)).digest("hex"),
    license: def.license,
    redistributable: true,
    filePath,
    recommendedMinStrokeMm: def.recommendedMinStrokeMm,
  };
  fontMetas.set(def.fontAssetId, meta);
  return meta;
}

export function listCuratedFonts(): CuratedFontMeta[] {
  return FONT_DEFINITIONS.map(metaOf);
}

/**
 * Strictly resolves a curated font by fontAssetId. NEVER falls back to an uncontrolled system font (Abnahme #3).
 */
export function resolveCuratedFont(fontAssetId: string): LoadedFont | null {
  const known = loadedFonts.get(fontAssetId);
  if (known) return known;
  const def = FONT_DEFINITIONS.find((d) => d.fontAssetId === fontAssetId);
  if (!def) return null;
  const loaded: LoadedFont = {
    font: readFont(def.modulePath),
    extra: def.extraPath ? readFont(def.extraPath) : null,
    overlaps: Boolean(def.extraPath),
    meta: metaOf(def),
  };
  loadedFonts.set(fontAssetId, loaded);
  return loaded;
}

const hasGlyph = (font: Font, ch: string) => {
  const glyph = font.charToGlyph(ch);
  return Boolean(glyph) && glyph.index !== 0;
};

/** The font that draws one character: the chosen one, else DejaVu Sans Bold for symbols such as ♥. Null if neither has it. */
export function fontForCharacter(chosen: LoadedFont, ch: string): Font | null {
  if (/\s/.test(ch) || hasGlyph(chosen.font, ch)) return chosen.font;
  if (chosen.extra && hasGlyph(chosen.extra, ch)) return chosen.extra;
  const symbols = resolveCuratedFont(DEFAULT_FONT_ID)!.font;
  return hasGlyph(symbols, ch) ? symbols : null;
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

function measureLineAdvance(chosen: LoadedFont, line: string, fontSizeMm: number, letterSpacingMm: number): number {
  const chars = [...line];
  let x = 0;
  for (let i = 0; i < chars.length; i++) {
    const font = fontForCharacter(chosen, chars[i]!) ?? chosen.font;
    const unitsPerEm = (font as unknown as { unitsPerEm: number }).unitsPerEm || 2048;
    const scale = fontSizeMm / unitsPerEm;
    const g = font.charToGlyph(chars[i]!) as unknown as { advanceWidth?: number };
    x += (g.advanceWidth ?? unitsPerEm * 0.5) * scale;
    if (i < chars.length - 1) x += letterSpacingMm;
  }
  return x;
}

function buildLinePolygons(
  chosen: LoadedFont,
  line: string,
  fontSizeMm: number,
  letterSpacingMm: number,
  curveSteps: number
): { polygons: Array<Array<[number, number]>>; advanceWidthMm: number } {
  const chars = [...line];
  let cursorX = 0;
  const allPolys: Array<Array<[number, number]>> = [];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const font = fontForCharacter(chosen, ch) ?? chosen.font;
    const unitsPerEm = (font as unknown as { unitsPerEm: number }).unitsPerEm || 2048;
    const scale = fontSizeMm / unitsPerEm;
    const g = font.charToGlyph(ch) as unknown as { advanceWidth?: number; getPath?: (x: number, y: number, sz: number) => { commands: any[] } };
    const p = font.getPath(ch, cursorX, 0, fontSizeMm);
    allPolys.push(...pathCommandsToPolygons(p.commands, curveSteps));
    cursorX += (g.advanceWidth ?? unitsPerEm * 0.5) * scale + (i < chars.length - 1 ? letterSpacingMm : 0);
  }
  return { polygons: allPolys, advanceWidthMm: cursorX };
}

function wrapTextLines(
  font: LoadedFont,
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

  const { meta } = resolved;
  // Reproducible NFC normalization preserves accents, umlauts, and combining marks (Abnahme #2)
  const normalized = input.text.normalize("NFC");
  const missing = new Set<string>();
  for (const ch of normalized) {
    if (!fontForCharacter(resolved, ch)) missing.add(ch);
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
    const lines = wrapTextLines(resolved, normalized, sizeMm, input.letterSpacingMm, input.frame.widthMm, input.wrapMode);
    const lineStep = sizeMm * input.lineHeightFactor;
    const built = lines.map((line) => buildLinePolygons(resolved, line, sizeMm, input.letterSpacingMm, curveSteps));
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
    polygons: resolved.overlaps ? mergeOverlappingOutlines(finalPolys) : finalPolys,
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
