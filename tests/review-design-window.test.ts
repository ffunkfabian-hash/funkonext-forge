import { describe, expect, it } from "vitest";
import { DRAWING_STARTERS, normalizeDrawing, type GameDrawing, type GeometryPart } from "@funkonext/contracts";
import {
  arrangeUnits,
  distributeFrames,
  drawingAdapter,
  frameBounds,
  labelAdapter,
  rebaseFrame,
  resizeFrame,
  retypeDrawingText,
  withUniqueBlockIds,
  type Frame,
  type Point,
} from "../apps/web/src/design-model.js";
import { planColors } from "../packages/ui/src/print-help.js";

const SQUARE: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
const frame = (x: number, y: number, width: number, height: number): Frame => ({ x, y, width, height, rotation: 0 });
const adapter = drawingAdapter(true);
const sheet = (...frames: Frame[]): GameDrawing =>
  frames.reduce((value, f) => adapter.addShape(value, { name: "Rechteck", loops: [SQUARE] }, f)!.value, { mirror: false, foot: false, areas: [] } as GameDrawing);
const framesById = (value: GameDrawing) => new Map(adapter.elements(value).map((e) => [e.id, e.frame]));
const at = (value: GameDrawing, id: string) => {
  const f = framesById(value).get(id)!;
  return [f.x, f.y, f.width, f.height].map((v) => Math.round(v * 10) / 10);
};

describe("Zeichenfenster: Teile behalten ihren Namen", () => {
  it("vergibt beim Laden eindeutige Namen und behält vorhandene", () => {
    const loaded = normalizeDrawing(DRAWING_STARTERS[0]!.drawing);
    expect(loaded.areas.map((a) => a.id)).toEqual(["a0", "a1", "a2", "a3"]);
    const [a, b] = loaded.areas;
    const odd = normalizeDrawing({ areas: [{ ...a, id: "a1" }, { ...b, id: "a1" }, { ...b, id: "<x>" }, b] });
    expect(new Set(odd.areas.map((x) => x.id)).size).toBe(4);
    expect(odd.areas[0]!.id).toBe("a1");
    expect(normalizeDrawing(odd)).toEqual(odd);
  });

  it("behält die neue Größe eines Textes, der während des Ziehens neu gesetzt wurde", () => {
    const from = frame(50, 50, 40, 20);
    expect(rebaseFrame(from, frame(60, 45, 40, 20), frame(50, 50, 90, 20))).toEqual(frame(60, 45, 90, 20));
    expect(rebaseFrame(from, { ...from, rotation: 30 }, frame(50, 50, 90, 20))).toEqual({ ...frame(50, 50, 90, 20), rotation: 30 });
    expect(rebaseFrame(from, frame(60, 50, 80, 40), from)).toEqual(frame(60, 50, 80, 40));
  });

  it("ändert nach Umordnen und Löschen immer noch dasselbe Teil", () => {
    const value = sheet(frame(20, 20, 10, 10), frame(50, 50, 20, 20), frame(80, 80, 30, 30));
    const front = adapter.order(value, ["a0"], "front");
    expect(front.areas.map((a) => a.id)).toEqual(["a1", "a2", "a0"]);
    expect(at(front, "a0")).toEqual([20, 20, 10, 10]);
    const less = adapter.remove(value, ["a0"]);
    expect(at(adapter.setFrames(less, new Map([["a2", frame(60, 60, 30, 30)]])), "a1")).toEqual([50, 50, 20, 20]);
  });

  it("setzt das Ergebnis einer Verbindung an die Stelle des untersten Teils", () => {
    const value = sheet(frame(20, 20, 10, 10), frame(30, 20, 10, 10), frame(50, 50, 10, 10), frame(80, 80, 10, 10));
    const made = adapter.replace(value, ["a1", "a2"], [[[[20, 20], [60, 20], [60, 60]]]], "Verbundene Form")!;
    expect(made.value.areas.map((a) => a.id)).toEqual(["a0", made.ids[0], "a3"]);

    const signs = labelAdapter([]);
    const block = (id: string) => ({ id, name: id, loops: [SQUARE], smooth: false, knockout: false, frame: { xMm: 0, yMm: 0, widthMm: 10, heightMm: 10, rotationDeg: 0 } });
    const merged = signs.replace({ shapeBlocks: ["a", "b", "c", "d"].map(block) }, ["b", "c"], [[SQUARE]], "Verbundene Form")!;
    expect(merged.value.shapeBlocks!.map((b: any) => b.id)).toEqual(["a", merged.ids[0], "d"]);
  });
});

describe("Zeichenfenster: Blattrand", () => {
  it("verschiebt mehrere Teile als Ganzes", () => {
    const value = sheet(frame(20, 50, 20, 20), frame(60, 50, 20, 20));
    const moved = adapter.setFrames(value, new Map([...framesById(value)].map(([id, f]) => [id, { ...f, x: f.x + 50 }])));
    expect([at(moved, "a0"), at(moved, "a1")]).toEqual([[50, 50, 20, 20], [90, 50, 20, 20]]);
    const copied = adapter.copy(value, value, ["a0", "a1"], [(f) => ({ ...f, y: f.y + 60 })]);
    expect(copied.ids.map((id) => at(copied.value, id))).toEqual([[20, 90, 20, 20], [60, 90, 20, 20]]);
  });

  it("hält beim Ziehen an einer Seite die andere fest", () => {
    const value = sheet(frame(60, 50, 40, 40));
    const wide = adapter.setFrames(value, new Map([["a0", resizeFrame(frame(60, 50, 40, 40), 1, 0, [140, 50], false)]]));
    expect(frameBounds([framesById(wide).get("a0")!])).toEqual({ x0: 40, x1: 100, y0: 30, y1: 70 });
    const big = adapter.setFrames(value, new Map([["a0", resizeFrame(frame(60, 50, 40, 40), 1, 1, [140, 130], true)]]));
    expect(frameBounds([framesById(big).get("a0")!])).toEqual({ x0: 40, x1: 100, y0: 30, y1: 90 });
  });

  it("begrenzt beim Punkt nur den Punkt", () => {
    const value = sheet(frame(50, 50, 20, 20));
    const loops = adapter.elements(value)[0]!.points!.map((l) => l.map(([x, y]): Point => (x === 60 && y === 60 ? [130, 60] : [x, y])));
    expect(adapter.setPoints(value, "a0", loops, false).areas[0]!.points).toEqual([[40, 40], [60, 40], [100, 60], [40, 60]]);
  });
});

describe("Zeichenfenster: Texte und Gruppen", () => {
  it("nimmt eine späte Textantwort nur für denselben Text an", () => {
    const text = { value: "A", fontId: "font-dejavu-sans-bold" };
    const value = adapter.addText(sheet(frame(20, 20, 10, 10)), text.value, text.fontId, { name: "A", loops: [SQUARE], ratio: 1 }, frame(50, 50, 10, 10))!.value;
    const answer = { loops: [SQUARE], ratio: 2 };
    const next = { ...text, value: "AB" };
    expect(retypeDrawingText(value, "a1", text, next, answer)!.areas[1]!.text).toEqual(next);
    expect(retypeDrawingText(value, "a0", text, next, answer)).toBeNull();
    expect(retypeDrawingText(adapter.remove(value, ["a1"]), "a1", text, next, answer)).toBeNull();
    const changed = retypeDrawingText(value, "a1", text, { ...text, value: "X" }, answer)!;
    expect(retypeDrawingText(changed, "a1", text, next, answer)).toBeNull();
  });

  it("verteilt Gruppen als ein Stück", () => {
    const elements = [
      { id: "l", frame: frame(0, 0, 10, 10) },
      { id: "g1", group: 1, frame: frame(20, 0, 10, 10) },
      { id: "g2", group: 1, frame: frame(30, 0, 10, 10) },
      { id: "r", frame: frame(100, 0, 10, 10) },
    ];
    const moved = arrangeUnits(elements, (boxes) => distributeFrames(boxes, "x"));
    expect([...moved.values()].map((f) => f.x)).toEqual([0, 45, 55, 100]);
  });

  it("macht doppelte Namen aus alten Projekten eindeutig", () => {
    const old = { shapeBlocks: [{ id: "x" }], textBlocks: [{ id: "text-1" }, { id: "text-1", text: "zwei" }, { id: "x" }], qrBlocks: [{}], title: "Schild" };
    const fixed = withUniqueBlockIds(old);
    const ids = [...fixed.shapeBlocks, ...fixed.textBlocks, ...fixed.qrBlocks].map((b: any) => b.id);
    expect(new Set(ids).size).toBe(5);
    expect(ids.every(Boolean)).toBe(true);
    expect(fixed.textBlocks.map((b) => b.id).slice(0, 1)).toEqual(["text-1"]);
    expect(withUniqueBlockIds(fixed)).toBe(fixed);
  });
});

describe("Druckhilfe: Farben nach Höhe", () => {
  /** Plates of 20 × 20 mm at the given heights, as one part of the file. */
  const plates = (colorHex: string, ...heights: Array<[number, number]>): GeometryPart => {
    const positions = heights.flatMap(([lo, hi]) => [lo, hi].flatMap((z) => [0, 20].flatMap((y) => [0, 20].flatMap((x) => [x, y, z]))));
    const cube = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
    const indices = heights.flatMap((_, i) => cube.map((v) => v + i * 8));
    const zs = heights.flat();
    const [lo, hi] = [Math.min(...zs), Math.max(...zs)];
    return {
      partId: colorHex, nameKey: "", role: "body", meshRef: "", colorHex, transform: [], boundsMm: { min: [0, 0, lo], max: [20, 20, hi], size: [20, 20, hi - lo] },
      materialRegionIds: [], volumeMm3: 100, manifold: true, mesh: { positions, indices, vertexCount: positions.length / 3, triangleCount: indices.length / 3 },
    };
  };

  it("erkennt abwechselnde Farben als Farbwechsel", () => {
    expect(planColors([plates("#FF0000", [0, 1], [2, 3]), plates("#00FF00", [1, 2], [3, 4])])).toEqual({
      kind: "swap", first: "#FF0000", swaps: [{ atMm: 1, colorHex: "#00FF00" }, { atMm: 2, colorHex: "#FF0000" }, { atMm: 3, colorHex: "#00FF00" }],
    });
  });

  it("übergeht weder dünne Lagen noch bündige Einlagen", () => {
    const thin = planColors([plates("#FF0000", [0, 1], [1.2, 3]), plates("#00FF00", [1, 1.2])]);
    expect(thin.kind === "swap" && thin.swaps.map((s) => s.atMm)).toEqual([1, 1.2]);
    expect(planColors([plates("#FF0000", [0, 3]), plates("#00FF00", [0, 0.2])]).kind).toBe("mixed");
    expect(planColors([plates("#FF0000", [0, 3]), plates("#00FF00", [2.8, 3])]).kind).toBe("mixed");
    expect(planColors([plates("#FF0000", [0, 3]), plates("#00FF00", [2.8, 4])]).kind).toBe("swap");
  });
});
