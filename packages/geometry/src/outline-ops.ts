import { withManifoldScope } from "./kernel.js";
import { listCuratedFonts } from "./fonts.js";
import { readFileSync } from "node:fs";
import { buildTextContoursMm } from "./text.js";

type Point = [number, number];
/** One flat shape: its outlines, filled even-odd. */
export type OutlineShape = Point[][];

export const OUTLINE_OPERATIONS = ["union", "subtract", "intersect", "exclude", "split", "offset", "round", "outline"] as const;
export type OutlineOperation = (typeof OUTLINE_OPERATIONS)[number];

const MAX_POINTS = 32_000;
/** Far above anything drawn on purpose, but low enough to be computed in a few hundredths of a second. */
const MAX_CROSSINGS = 5000;
const MAX_COMPARED_EDGES = 12_000_000;
/**
 * Growing and shrinking round every corner. That gets slow with many corners, and far slower where many edges lie side
 * by side while corners are closer together than the radius, because then all their arcs cross each other.
 * These limits, taken over all steps of a request, were measured to keep it near half a second.
 */
const MAX_ARC_POINTS = 170_000;
const MAX_EDGES_SIDE_BY_SIDE = 2_000_000;
const MAX_CROWDED_CORNERS = 800_000;
const MAX_ARC_EFFORT = 150e9;
const ARC_SEGMENTS = 48;

/** Outlines that cross each other very often take minutes to fill. Found out here by counting, which stops early. */
export function outlinesTooTangled(
  loops: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  maxCrossings = MAX_CROSSINGS,
  maxCompared = MAX_COMPARED_EDGES
): boolean {
  const edges: Array<readonly [minX: number, maxX: number, ax: number, ay: number, bx: number, by: number]> = [];
  for (const loop of loops) {
    loop.forEach(([bx, by], i) => {
      const [ax, ay] = loop[(i || loop.length) - 1]!;
      edges.push([Math.min(ax, bx), Math.max(ax, bx), ax, ay, bx, by]);
    });
  }
  edges.sort((a, b) => a[0] - b[0]);
  let crossings = 0;
  let compared = 0;
  for (let i = 0; i < edges.length; i++) {
    const [, maxX, ax, ay, bx, by] = edges[i]!;
    for (let k = i + 1; k < edges.length && edges[k]![0] <= maxX; k++) {
      if (++compared > maxCompared) return true;
      const [, , cx, cy, dx, dy] = edges[k]!;
      const sideC = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const sideD = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
      if (sideC * sideD >= 0) continue;
      const sideA = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
      const sideB = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
      if (sideA * sideB < 0 && ++crossings > maxCrossings) return true;
    }
  }
  return false;
}

/** Points after rounding every corner: the sharper the corner, the longer its arc. */
function arcPointCount(loops: Point[][]): number {
  let points = 0;
  for (const loop of loops) {
    loop.forEach(([x, y], i) => {
      const [ax, ay] = loop[(i || loop.length) - 1]!;
      const [bx, by] = loop[(i + 1) % loop.length]!;
      const turn = Math.atan2((x - ax) * (by - y) - (y - ay) * (bx - x), (x - ax) * (bx - x) + (y - ay) * (by - y));
      points += 1 + (Math.abs(turn) / (2 * Math.PI)) * ARC_SEGMENTS;
    });
  }
  return points;
}

/** Pairs of edges that share some height, and pairs of corners closer together than both their arcs; Infinity if too many. */
function arcEffort(loops: Point[][], radius: number): number {
  const heights = loops.flatMap((loop) =>
    loop.map(([, y], i): Point => {
      const before = loop[(i || loop.length) - 1]![1];
      return [Math.min(y, before), Math.max(y, before)];
    })
  );
  heights.sort((a, b) => a[0] - b[0]);
  let sideBySide = 0;
  for (let i = 0; i < heights.length; i++) {
    for (let k = i + 1; k < heights.length && heights[k]![0] < heights[i]![1]; k++) {
      if (++sideBySide > MAX_EDGES_SIDE_BY_SIDE) return Infinity;
    }
  }
  const corners = loops.flat().sort((a, b) => a[0] - b[0]);
  let crowded = 0;
  for (let i = 0; i < corners.length; i++) {
    const [x, y] = corners[i]!;
    for (let k = i + 1; k < corners.length && corners[k]![0] - x < 2 * radius; k++) {
      if (Math.abs(corners[k]![1] - y) < 2 * radius && ++crowded > MAX_CROWDED_CORNERS) return Infinity;
    }
  }
  return sideBySide * crowded;
}

/** Reads shapes from a request; null when something in it is not a usable outline. */
export function parseOutlineShapes(raw: unknown): OutlineShape[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) return null;
  for (const shape of raw) {
    if (!Array.isArray(shape) || shape.length === 0 || shape.length > 200) return null;
    for (const loop of shape) {
      if (!Array.isArray(loop) || loop.length < 3) return null;
      for (const p of loop) {
        if (!Array.isArray(p) || p.length !== 2 || !p.every((v) => typeof v === "number" && Math.abs(v) <= 1000)) return null;
      }
    }
  }
  return raw as OutlineShape[];
}

/**
 * Combines flat shapes the way PowerPoint and CAD programs do. The first shape is the base for "subtract".
 * "offset" grows (positive) or shrinks every shape by `amount`, "round" rounds all its corners with that radius,
 * "outline" leaves a line of that width along its edge.
 * The result may be empty when nothing is left. Null if the shapes are too intricate to be computed in time.
 */
export async function combineOutlines(operation: OutlineOperation, shapes: OutlineShape[], amount = 0): Promise<OutlineShape[] | null> {
  if (shapes.flat().reduce((n, loop) => n + loop.length, 0) > MAX_POINTS || outlinesTooTangled(shapes.flat())) return null;
  const { combined } = await withManifoldScope((wasm): { combined: OutlineShape[] | null } => {
    // A single outline may cross itself when drawn by hand and is then filled completely
    const sections: any[] = shapes.map((s) => (s.length > 1 ? wasm.CrossSection.evenOdd(s) : wasm.CrossSection.nonZero(s)));
    const all = () => wasm.CrossSection.union(sections);
    const common = () => sections.slice(1).reduce((a, b) => a.intersect(b), sections[0]);
    let arcPoints = 0;
    let effort = 0;
    const tooMuch = () => arcPoints > MAX_ARC_POINTS || effort > MAX_ARC_EFFORT;
    const grow = (section: any, by: number) => {
      if (tooMuch()) return section;
      const loops = section.toPolygons() as Point[][];
      arcPoints += arcPointCount(loops);
      if (arcPoints <= MAX_ARC_POINTS) effort += arcEffort(loops, Math.abs(by));
      return tooMuch() ? section : section.offset(by, "Round", 2, ARC_SEGMENTS).simplify(0.01);
    };
    if (operation === "offset" || operation === "round" || operation === "outline") {
      sections.forEach((s, i) => (sections[i] = s.simplify(0.03)));
    }
    let results: any[];
    switch (operation) {
      case "union": results = [all()]; break;
      case "subtract": results = [sections.length > 1 ? sections[0].subtract(wasm.CrossSection.union(sections.slice(1))) : sections[0]]; break;
      case "intersect": results = [common()]; break;
      case "exclude": results = [wasm.CrossSection.evenOdd(sections.flatMap((s) => s.toPolygons()))]; break;
      case "split": results = all().decompose(); break;
      case "offset": results = sections.map((s) => grow(s, amount)); break;
      case "round": results = sections.map((s) => {
        const r = Math.abs(amount);
        return grow(grow(grow(s, -r), 2 * r), -r);
      }); break;
      case "outline": results = sections.map((s) => grow(s, Math.abs(amount) / 2).subtract(grow(s, -Math.abs(amount) / 2))); break;
    }
    if (tooMuch()) return { combined: null };
    const combined = results
      .map((s): OutlineShape =>
        (s.simplify(0.02).toPolygons() as Point[][])
          .map((loop) => loop.map(([x, y]): Point => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]))
          .filter((loop) => loop.length >= 3)
      )
      .filter((s) => s.length > 0);
    return { combined };
  });
  return combined;
}

/** Outlines of a text in a box of 100 × 100 units with its natural width : height; null without visible characters. */
export function textOutlines(text: string, fontId: string, curveSteps = 4): { loops: OutlineShape; ratio: number; missing: string[] } | null {
  const { polygons, boundsMm: b, missingCharacters } = buildTextContoursMm(text, 20, { fontId, curveSteps });
  if (polygons.length === 0 || missingCharacters.length > 0 || b.width <= 0 || b.height <= 0) {
    return missingCharacters.length > 0 ? { loops: [], ratio: 1, missing: missingCharacters } : null;
  }
  const part = (v: number, from: number, size: number) => Math.round(((v - from) / size) * 10_000) / 100;
  return {
    loops: polygons.map((loop) => loop.map(([x, y]): Point => [part(x, b.minX, b.width), part(y, b.minY, b.height)])),
    ratio: Math.round((b.width / b.height) * 1000) / 1000,
    missing: [],
  };
}

export interface FontSample { d: string; ratio: number }
export const FONT_SAMPLE_FILE = new URL("./font-samples.json", import.meta.url);

/** One drawn sample for every family. It loads all of them, so the result is kept in a file. */
export function drawFontSamples(): Record<string, FontSample> {
  const families = new Map(listCuratedFonts().reverse().map((f) => [f.family, f]));
  return Object.fromEntries([...families].reverse().map(([family, f]) => {
    const sample = textOutlines("Grüße 123", f.fontAssetId, 2)!;
    // Drawn on a sheet of ratio × 100 units with y downwards
    const d = sample.loops.map((l) => `M${l.map(([x, y]) => `${Math.round(x * sample.ratio)} ${Math.round(100 - y)}`).join("L")}Z`).join("");
    return [family, { ratio: sample.ratio, d }];
  }));
}

export interface FontChoice {
  fontAssetId: string;
  family: string;
  category: string;
  bold: boolean;
  italic: boolean;
  /** The family in its first style, the same on every device. Only the first style of a family carries it. */
  sample?: FontSample;
}
let choices: FontChoice[] | null = null;

/** All styles of the catalogue fonts, the style a family is offered in comes first. */
export function listFontChoices(): FontChoice[] {
  if (choices) return choices;
  const samples = JSON.parse(readFileSync(FONT_SAMPLE_FILE, "utf8")) as Record<string, FontSample>;
  const seen = new Set<string>();
  choices = listCuratedFonts().map(({ fontAssetId, family, category, bold, italic }) => {
    const first = !seen.has(family);
    seen.add(family);
    return { fontAssetId, family, category, bold, italic, ...(first ? { sample: samples[family]! } : {}) };
  });
  return choices;
}
