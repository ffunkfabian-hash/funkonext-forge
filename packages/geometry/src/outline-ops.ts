import { withManifoldScope } from "./kernel.js";
import { listCuratedFonts } from "./fonts.js";
import { buildTextContoursMm } from "./text.js";

type Point = [number, number];
/** One flat shape: its outlines, filled even-odd. */
export type OutlineShape = Point[][];

export const OUTLINE_OPERATIONS = ["union", "subtract", "intersect", "exclude", "split", "offset", "round", "outline"] as const;
export type OutlineOperation = (typeof OUTLINE_OPERATIONS)[number];

const MAX_POINTS = 20_000;

/** Reads shapes from a request; null when something in it is not a usable outline. */
export function parseOutlineShapes(raw: unknown): OutlineShape[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) return null;
  let points = 0;
  for (const shape of raw) {
    if (!Array.isArray(shape) || shape.length === 0 || shape.length > 200) return null;
    for (const loop of shape) {
      if (!Array.isArray(loop) || loop.length < 3 || (points += loop.length) > MAX_POINTS) return null;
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
 * The result may be empty when nothing is left.
 */
export async function combineOutlines(operation: OutlineOperation, shapes: OutlineShape[], amount = 0): Promise<OutlineShape[]> {
  return withManifoldScope((wasm) => {
    // A single outline may cross itself when drawn by hand and is then filled completely
    const sections: any[] = shapes.map((s) => (s.length > 1 ? wasm.CrossSection.evenOdd(s) : wasm.CrossSection.nonZero(s)));
    const all = () => wasm.CrossSection.union(sections);
    const common = () => sections.slice(1).reduce((a, b) => a.intersect(b), sections[0]);
    const grow = (section: any, by: number) => section.offset(by, "Round", 2, 48);
    let results: any[];
    switch (operation) {
      case "union": results = [all()]; break;
      case "subtract": results = [sections.slice(1).reduce((a, b) => a.subtract(b), sections[0])]; break;
      case "intersect": results = [common()]; break;
      case "exclude": results = [sections.slice(1).reduce((a, b) => a.add(b).subtract(a.intersect(b)), sections[0])]; break;
      case "split": results = all().decompose(); break;
      case "offset": results = sections.map((s) => grow(s, amount)); break;
      case "round": results = sections.map((s) => {
        const r = Math.abs(amount);
        return grow(grow(grow(s, -r), 2 * r), -r);
      }); break;
      case "outline": results = sections.map((s) => grow(s, Math.abs(amount) / 2).subtract(grow(s, -Math.abs(amount) / 2))); break;
    }
    return results
      .map((s): OutlineShape =>
        (s.simplify(0.02).toPolygons() as Point[][])
          .map((loop) => loop.map(([x, y]): Point => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]))
          .filter((loop) => loop.length >= 3)
      )
      .filter((s) => s.length > 0);
  });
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

let choices: Array<{ fontAssetId: string; label: string; category: string; sample: { d: string; ratio: number } }> | null = null;

/** The catalogue fonts with a drawn sample, so that a picker looks the same on every device. */
export function listFontChoices() {
  choices ??= listCuratedFonts().map((f) => {
    const sample = textOutlines("Grüße 123", f.fontAssetId, 3)!;
    return {
      fontAssetId: f.fontAssetId,
      label: f.style === "Regular" ? f.family : `${f.family} ${f.style}`,
      category: f.category,
      sample: {
        ratio: sample.ratio,
        // Drawn on a sheet of ratio × 100 units with y downwards
        d: sample.loops.map((l) => `M${l.map(([x, y]) => `${(x * sample.ratio).toFixed(1)} ${(100 - y).toFixed(1)}`).join("L")}Z`).join(""),
      },
    };
  });
  return choices;
}
