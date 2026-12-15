import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import opentype, { type Font } from "opentype.js";
import type { StructuredIssue } from "@funkonext/contracts";
import { getManifoldWasm } from "./kernel.js";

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

/**
 * Converts text into closed 2D millimeter contours preserving inner holes (A, B, O, Ö, Ü, etc.)
 * using opentype.js glyph outlines. Flips Y from font screen-down coords into RH_Z_UP (+Y up).
 */
export function buildTextContoursMm(
  text: string,
  fontSizeMm: number,
  options: { curveSteps?: number; fieldPath?: string } = {}
): TextContoursResult {
  const { font } = getBundledDefaultFont();
  const curveSteps = options.curveSteps ?? 10;
  const fieldPath = options.fieldPath ?? "/parameters/labelText";
  const normalized = text.normalize("NFC");

  const missingSet = new Set<string>();
  for (const ch of normalized) {
    if (/\s/.test(ch)) continue;
    const glyph = font.charToGlyph(ch);
    if (!glyph || glyph.index === 0) {
      missingSet.add(ch);
    }
  }
  const missingCharacters = [...missingSet];
  const issues: StructuredIssue[] = [];
  if (missingCharacters.length > 0) {
    issues.push({
      code: "CORE.FONT_MISSING_GLYPHS",
      severity: "blocker",
      fieldPaths: [fieldPath],
      messageKey: "errors.font.missingGlyphs",
      messageParams: { chars: missingCharacters.join(", ") },
      suggestedAction: "Entferne nicht unterstützte Sonderzeichen oder wähle eine passende Schrift.",
    });
  }

  const path = font.getPath(normalized, 0, 0, fontSizeMm);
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

  for (const cmd of path.commands) {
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
    polygons: centered,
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

export async function extrudeTextManifold(
  text: string,
  fontSizeMm: number,
  depthMm: number,
  options: { curveSteps?: number; maxWidthMm?: number; fieldPath?: string } = {}
): Promise<{ manifold: any | null; contours: TextContoursResult }> {
  const contours = buildTextContoursMm(text, fontSizeMm, options);
  if (contours.polygons.length === 0 || contours.issues.some((i) => i.severity === "blocker")) {
    return { manifold: null, contours };
  }
  const wasm = await getManifoldWasm();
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
