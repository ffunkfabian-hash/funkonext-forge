import {
  MAX_DRAWING_AREAS,
  MAX_DRAWING_LOOPS,
  MAX_DRAWING_POINTS,
  MAX_DRAWING_TOTAL_POINTS,
  drawingLoops,
  drawingOutline,
  normalizeDrawing,
  simplifyStroke,
  type DrawingArea,
  type DrawingAreaKind,
  type GameDrawing,
  type ShapePoint,
} from "@funkonext/contracts";

/**
 * Pure part of the design window: what lies on the sheet and how every tool changes it. Signs and game drawings store
 * their content differently, so each has an adapter with the same operations. Nothing here touches the page.
 */
export type Point = ShapePoint;

/** Centre, size and counter-clockwise rotation in degrees; y points upwards. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface DesignElement {
  id: string;
  kind: "shape" | "text" | "logo" | "qr";
  label: string;
  frame: Frame;
  /** Outlines on the sheet, filled even-odd; a single one is filled completely. */
  loops: Point[][];
  tone: string;
  /** Can only be scaled evenly. */
  keepRatio: boolean;
  group?: number;
  /** Points that the point tool may move, on the sheet. */
  points?: Point[][];
  smooth?: boolean;
  text?: { value: string; fontId: string };
}

/** A shape to place: outlines in a box of 100 × 100 units. */
export interface NewShape {
  name: string;
  loops: Point[][];
  smooth?: boolean;
}

export type OrderStep = "front" | "up" | "down" | "back";

export interface DesignAdapter<V> {
  /** Looks and printing role of an element, e.g. printed or cut out. */
  tones: ReadonlyArray<{ id: string; label: string }>;
  maxElements: number;
  elements(value: V): DesignElement[];
  setFrames(value: V, frames: ReadonlyMap<string, Frame>, options?: { scaleText?: boolean }): V;
  /** Copies elements of `source` into `value`, one copy per placement. */
  copy(value: V, source: V, ids: readonly string[], placements: ReadonlyArray<(frame: Frame) => Frame>): { value: V; ids: string[] };
  remove(value: V, ids: readonly string[]): V;
  addShape(value: V, shape: NewShape, frame: Frame, tone?: string): { value: V; id: string } | null;
  addText(value: V, text: string, fontId: string, outline: NewShape & { ratio: number }, frame: Frame): { value: V; id: string } | null;
  setTone(value: V, ids: readonly string[], tone: string): V;
  setGroup(value: V, ids: readonly string[], group: number | null): V;
  order(value: V, ids: readonly string[], step: OrderStep): V;
  flip(value: V, ids: readonly string[], axis: "x" | "y", about: Point): V;
  setPoints(value: V, id: string, loops: Point[][], smooth: boolean): V;
  /** Puts combined shapes (outlines on the sheet) in place of the given elements. */
  replace(value: V, ids: readonly string[], shapes: Point[][][], name: string): { value: V; ids: string[] } | null;
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

/* ---- Geometry ---- */

export function boundsOf(loops: Point[][]): Bounds {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const loop of loops) {
    for (const [x, y] of loop) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 0, y1: 0 };
}

const turn = ([x, y]: Point, degrees: number): Point => {
  const a = (degrees * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
};
export const turnAround = ([x, y]: Point, [cx, cy]: Point, degrees: number): Point => {
  const [dx, dy] = turn([x - cx, y - cy], degrees);
  return [cx + dx, cy + dy];
};

export const frameCorners = (f: Frame): Point[] =>
  ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]): Point => {
    const [x, y] = turn([(sx * f.width) / 2, (sy * f.height) / 2], f.rotation);
    return [f.x + x, f.y + y];
  });

/** Upright box around one or more frames. */
export const frameBounds = (frames: Frame[]): Bounds => boundsOf(frames.map(frameCorners));

/** Outlines that fill `from`, moved, turned and stretched so that they fill `to`. */
export function mapLoops(loops: Point[][], from: Frame, to: Frame): Point[][] {
  const [kx, ky] = [from.width ? to.width / from.width : 1, from.height ? to.height / from.height : 1];
  return loops.map((loop) =>
    loop.map((p): Point => {
      const [x, y] = turn([p[0] - from.x, p[1] - from.y], -from.rotation);
      const [u, v] = turn([x * kx, y * ky], to.rotation);
      return [to.x + u, to.y + v];
    })
  );
}

const UNIT: Frame = { x: 50, y: 50, width: 100, height: 100, rotation: 0 };
export const placeShape = (loops: Point[][], frame: Frame) => mapLoops(loops, UNIT, frame);

const boxFrame = (b: Bounds): Frame => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, width: Math.max(0.01, b.x1 - b.x0), height: Math.max(0.01, b.y1 - b.y0), rotation: 0 });
/** Upright frame around outlines on the sheet, and the same outlines in its box of 100 × 100 units. */
export function fitFrame(loops: Point[][], smooth = false): { frame: Frame; loops: Point[][] } {
  const frame = boxFrame(boundsOf(loops.map((points) => drawingOutline({ points, smooth }))));
  return { frame, loops: mapLoops(loops, frame, UNIT).map((l) => l.map(([x, y]): Point => [round2(x), round2(y)])) };
}

/** Frame after dragging a handle. `hx`/`hy` are -1, 0 or 1 and name the side; the opposite side stays where it is. */
export function resizeFrame(f: Frame, hx: number, hy: number, to: Point, even: boolean, min = 0.5): Frame {
  const [px, py] = turn([to[0] - f.x, to[1] - f.y], -f.rotation);
  let width = hx ? Math.max(min, hx * px + f.width / 2) : f.width;
  let height = hy ? Math.max(min, hy * py + f.height / 2) : f.height;
  if (even) {
    const k = hx && hy ? Math.max(width / f.width, height / f.height) : hx ? width / f.width : height / f.height;
    width = Math.max(min, f.width * k);
    height = Math.max(min, f.height * k);
  }
  const [dx, dy] = turn([(hx * (width - f.width)) / 2, (hy * (height - f.height)) / 2], f.rotation);
  return { ...f, x: f.x + dx, y: f.y + dy, width, height };
}

/** Scales a frame as part of a selection that grows from one box to another. */
export function scaleWithin(f: Frame, from: Bounds, to: Bounds): Frame {
  const kx = (to.x1 - to.x0) / Math.max(1e-6, from.x1 - from.x0);
  const ky = (to.y1 - to.y0) / Math.max(1e-6, from.y1 - from.y0);
  return { ...f, x: to.x0 + (f.x - from.x0) * kx, y: to.y0 + (f.y - from.y0) * ky, width: f.width * kx, height: f.height * ky };
}

export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom";

export function alignFrames(frames: ReadonlyMap<string, Frame>, to: AlignTo, target: Bounds): Map<string, Frame> {
  return new Map([...frames].map(([id, f]) => {
    const b = frameBounds([f]);
    const dx = to === "left" ? target.x0 - b.x0 : to === "right" ? target.x1 - b.x1 : to === "center" ? (target.x0 + target.x1 - b.x0 - b.x1) / 2 : 0;
    const dy = to === "bottom" ? target.y0 - b.y0 : to === "top" ? target.y1 - b.y1 : to === "middle" ? (target.y0 + target.y1 - b.y0 - b.y1) / 2 : 0;
    return [id, { ...f, x: f.x + dx, y: f.y + dy }];
  }));
}

/** Equal gaps between the elements; the outer two stay in place. */
export function distributeFrames(frames: ReadonlyMap<string, Frame>, axis: "x" | "y"): Map<string, Frame> {
  const [lo, hi] = axis === "x" ? (["x0", "x1"] as const) : (["y0", "y1"] as const);
  const list = [...frames].map(([id, f]) => ({ id, f, b: frameBounds([f]) })).sort((a, b) => a.b[lo] + a.b[hi] - b.b[lo] - b.b[hi]);
  if (list.length < 3) return new Map(frames);
  const [first, last] = [list[0]!, list[list.length - 1]!];
  const used = list.reduce((sum, e) => sum + e.b[hi] - e.b[lo], 0);
  const gap = (last.b[hi] - first.b[lo] - used) / (list.length - 1);
  let at = first.b[lo];
  const out = new Map(frames);
  for (const e of list) {
    const shift = at - e.b[lo];
    out.set(e.id, axis === "x" ? { ...e.f, x: e.f.x + shift } : { ...e.f, y: e.f.y + shift });
    at += e.b[hi] - e.b[lo] + gap;
  }
  return out;
}

/** Placements of the copies in rows and columns, without the original. */
export const gridPattern = (columns: number, rows: number, dx: number, dy: number): Array<(f: Frame) => Frame> =>
  Array.from({ length: columns * rows - 1 }, (_, k) => {
    const [c, r] = [(k + 1) % columns, Math.floor((k + 1) / columns)];
    return (f: Frame) => ({ ...f, x: f.x + c * dx, y: f.y - r * dy });
  });

/** Placements of the copies around a centre, without the original. */
export const circlePattern = (count: number, centre: Point): Array<(f: Frame) => Frame> =>
  Array.from({ length: count - 1 }, (_, k) => {
    const angle = (-360 * (k + 1)) / count;
    return (f: Frame) => {
      const [x, y] = turnAround([f.x, f.y], centre, angle);
      return { ...f, x, y, rotation: normalAngle(f.rotation + angle) };
    };
  });

export const normalAngle = (deg: number) => {
  const a = ((((deg + 180) % 360) + 360) % 360) - 180;
  return round2(a === -180 ? 180 : a);
};

/** Closed outline of a line of the given width through the points, with round ends. */
export function strokeOutline(points: Point[], width: number): Point[] {
  const path = points.filter((p, i) => i === 0 || Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1]) > width * 0.05);
  if (path.length < 2) return [];
  const r = width / 2;
  const heading = (a: Point, b: Point) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const at = (p: Point, angle: number): Point => [p[0] + r * Math.cos(angle), p[1] + r * Math.sin(angle)];
  const n = path.length;
  const side = (pts: Point[]) =>
    pts.slice(1, -1).map((p, i): Point => {
      const [a, b] = [heading(pts[i]!, p), heading(p, pts[i + 2]!)];
      return at(p, Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b)) + Math.PI / 2);
    });
  const cap = (p: Point, from: number) => Array.from({ length: 9 }, (_, i) => at(p, from - (i * Math.PI) / 8));
  const reversed = [...path].reverse();
  return [
    ...side(path),
    ...cap(path[n - 1]!, heading(path[n - 2]!, path[n - 1]!) + Math.PI / 2),
    ...side(reversed),
    ...cap(path[0]!, heading(path[1]!, path[0]!) + Math.PI / 2),
  ];
}

/** Reduces a freehand line on a sheet of any size. */
export function simplifyOnSheet(points: Point[]): Point[] {
  const b = boundsOf([points]);
  const size = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  if (size <= 0) return [];
  const k = 100 / size;
  return simplifyStroke(points.map(([x, y]): Point => [(x - b.x0) * k, (y - b.y0) * k])).map(([x, y]): Point => [b.x0 + x / k, b.y0 + y / k]);
}

export interface SnapResult {
  dx: number;
  dy: number;
  /** Lines to show, as positions on the sheet. */
  x: number[];
  y: number[];
}

/** Shift that brings the edges or the centre of `moving` onto nearby lines of `others`, or else onto the grid. */
export function snapBounds(moving: Bounds, others: Bounds[], reach: number, grid: number | null, edges: { x: number[]; y: number[] } | null = null): SnapResult {
  const axis = (own: number[], lines: number[]) => {
    let best: { d: number; line: number } | null = null;
    for (const o of own) {
      for (const line of lines) {
        const d = line - o;
        if (Math.abs(d) <= reach && (!best || Math.abs(d) < Math.abs(best.d) - 1e-9)) best = { d, line };
      }
    }
    if (best) return { d: best.d, lines: [best.line] };
    if (grid && own.length) return { d: Math.round(own[0]! / grid) * grid - own[0]!, lines: [] };
    return { d: 0, lines: [] };
  };
  const x = axis(edges?.x ?? [moving.x0, (moving.x0 + moving.x1) / 2, moving.x1], others.flatMap((b) => [b.x0, (b.x0 + b.x1) / 2, b.x1]));
  const y = axis(edges?.y ?? [moving.y0, (moving.y0 + moving.y1) / 2, moving.y1], others.flatMap((b) => [b.y0, (b.y0 + b.y1) / 2, b.y1]));
  return { dx: x.d, dy: y.d, x: x.lines, y: y.lines };
}

function moveInList<T>(list: T[], chosen: ReadonlySet<T>, step: OrderStep): T[] {
  if (step === "front" || step === "back") {
    const [rest, moved] = [list.filter((e) => !chosen.has(e)), list.filter((e) => chosen.has(e))];
    return step === "front" ? [...rest, ...moved] : [...moved, ...rest];
  }
  const out = [...list];
  const order = step === "up" ? out.map((_, i) => out.length - 1 - i) : out.map((_, i) => i);
  for (const i of order) {
    const j = i + (step === "up" ? 1 : -1);
    if (j >= 0 && j < out.length && chosen.has(out[i]!) && !chosen.has(out[j]!)) [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/* ---- Game drawings: everything is a list of areas on a sheet of 100 × 100 units ---- */

const areaIndex = (id: string) => Number(id.slice(1));
const indexSet = (ids: readonly string[]) => new Set(ids.map(areaIndex));
const limit = (v: number) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;

/** Keeps an area on the sheet: shifted inwards, and made smaller if it is larger than the sheet. */
function keepOnSheet(loops: Point[][]): Point[][] {
  const b = boundsOf(loops);
  const k = Math.min(1, 100 / Math.max(1e-6, b.x1 - b.x0), 100 / Math.max(1e-6, b.y1 - b.y0));
  const [cx, cy] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const [hw, hh] = [((b.x1 - b.x0) * k) / 2, ((b.y1 - b.y0) * k) / 2];
  const [tx, ty] = [Math.min(100 - hw, Math.max(hw, cx)), Math.min(100 - hh, Math.max(hh, cy))];
  return loops.map((l) => l.map(([x, y]): Point => [limit(tx + (x - cx) * k), limit(ty + (y - cy) * k)]));
}

/** An area from outlines on the sheet; points that lie too close together are dropped if there are too many. */
function areaFrom(loops: Point[][], rest: Omit<DrawingArea, "points" | "loops">): DrawingArea | null {
  const [points, ...more] = keepOnSheet(
    loops.filter((l) => l.length >= 3).slice(0, MAX_DRAWING_LOOPS).map((l) => {
      const step = Math.ceil(l.length / MAX_DRAWING_POINTS);
      return step > 1 ? l.filter((_, i) => i % step === 0) : l;
    })
  );
  return points ? { ...rest, points, ...(more.length ? { loops: more } : {}) } : null;
}
const controlLoops = (a: DrawingArea): Point[][] => [a.points, ...(a.loops ?? [])];
const pointCount = (areas: DrawingArea[]) => areas.reduce((n, a) => n + controlLoops(a).reduce((m, l) => m + l.length, 0), 0);
const fits = (areas: DrawingArea[]) => areas.length <= MAX_DRAWING_AREAS && pointCount(areas) <= MAX_DRAWING_TOTAL_POINTS;

/** A figure can carry a second colour; a motif is printed in one colour on its piece. */
export function drawingAdapter(figure: boolean): DesignAdapter<GameDrawing> {
  const kindOf = (tone: string): DrawingAreaKind => (tone === "hole" || (tone === "accent" && figure) ? tone : "fill");
  const frameOf = (a: DrawingArea): Frame => boxFrame(boundsOf(drawingLoops(a)));
  const withAreas = (value: GameDrawing, change: (a: DrawingArea, i: number) => DrawingArea): GameDrawing => ({ ...value, areas: value.areas.map(change) });

  return {
    tones: figure
      ? [{ id: "fill", label: "Fläche" }, { id: "accent", label: "Zweite Farbe" }, { id: "hole", label: "Loch" }]
      : [{ id: "fill", label: "Gedruckt" }, { id: "hole", label: "Ausgespart" }],
    maxElements: MAX_DRAWING_AREAS,
    elements: (value) =>
      value.areas.map((a, i) => ({
        id: `a${i}`,
        kind: a.text ? "text" : "shape",
        label: a.text ? `„${a.text.value}“` : (a.name ?? `Teil ${i + 1}`),
        frame: frameOf(a),
        loops: drawingLoops(a),
        tone: a.kind === "accent" && !figure ? "hole" : a.kind,
        keepRatio: false,
        ...(a.group !== undefined ? { group: a.group } : {}),
        ...(a.text ? { text: a.text } : { points: controlLoops(a), smooth: a.smooth }),
      })),
    setFrames: (value, frames) =>
      withAreas(value, (a, i) => {
        const to = frames.get(`a${i}`);
        if (!to) return a;
        const { points: _p, loops: _l, ...rest } = a;
        return areaFrom(mapLoops(controlLoops(a), frameOf(a), to), rest) ?? a;
      }),
    copy: (value, source, ids, placements) => {
      const groups = new Map<string, number>();
      let nextGroup = Math.max(0, ...value.areas.map((a) => a.group ?? 0)) + 1;
      const added = placements.flatMap((place, n) =>
        ids.flatMap((id) => {
          const a = source.areas[areaIndex(id)];
          if (!a) return [];
          const { points: _p, loops: _l, group, ...rest } = a;
          if (group !== undefined && !groups.has(`${n}/${group}`)) groups.set(`${n}/${group}`, nextGroup++);
          const from = frameOf(a);
          const made = areaFrom(mapLoops(controlLoops(a), from, place(from)), { ...rest, ...(group !== undefined ? { group: groups.get(`${n}/${group}`)! } : {}) });
          return made ? [made] : [];
        })
      );
      const areas = [...value.areas, ...added];
      return fits(areas) ? { value: { ...value, areas }, ids: added.map((_, i) => `a${value.areas.length + i}`) } : { value, ids: [] };
    },
    remove: (value, ids) => {
      const gone = indexSet(ids);
      return { ...value, areas: value.areas.filter((_, i) => !gone.has(i)) };
    },
    addShape: (value, shape, frame, tone = "fill") => {
      const made = areaFrom(placeShape(shape.loops, frame), { kind: kindOf(tone), smooth: shape.smooth === true, name: shape.name });
      const areas = made ? [...value.areas, made] : [];
      return made && fits(areas) ? { value: { ...value, areas }, id: `a${value.areas.length}` } : null;
    },
    addText: (value, text, fontId, outline, frame) => {
      const made = areaFrom(placeShape(outline.loops, frame), { kind: "fill", smooth: false, text: { value: text, fontId } });
      const areas = made ? [...value.areas, made] : [];
      return made && fits(areas) ? { value: { ...value, areas }, id: `a${value.areas.length}` } : null;
    },
    setTone: (value, ids, tone) => {
      const set = indexSet(ids);
      return withAreas(value, (a, i) => (set.has(i) ? { ...a, kind: kindOf(tone) } : a));
    },
    setGroup: (value, ids, group) => {
      const set = indexSet(ids);
      return withAreas(value, (a, i) => {
        if (!set.has(i)) return a;
        const { group: _g, ...rest } = a;
        return group === null ? rest : { ...rest, group };
      });
    },
    order: (value, ids, step) => ({ ...value, areas: moveInList(value.areas, new Set(ids.map((id) => value.areas[areaIndex(id)]!)), step) }),
    flip: (value, ids, axis, [cx, cy]) => {
      const set = indexSet(ids);
      return withAreas(value, (a, i) => {
        if (!set.has(i)) return a;
        const { points: _p, loops: _l, ...rest } = a;
        return areaFrom(controlLoops(a).map((l) => l.map(([x, y]): Point => (axis === "x" ? [2 * cx - x, y] : [x, 2 * cy - y]))), rest) ?? a;
      });
    },
    setPoints: (value, id, loops, smooth) =>
      withAreas(value, (a, i) => {
        if (i !== areaIndex(id)) return a;
        const { points: _p, loops: _l, text: _t, ...rest } = a;
        return areaFrom(loops, { ...rest, smooth }) ?? a;
      }),
    replace: (value, ids, shapes, name) => {
      const gone = indexSet(ids);
      const first = value.areas[areaIndex(ids[0]!)];
      const kept = value.areas.filter((_, i) => !gone.has(i));
      const made = shapes.flatMap((loops) => areaFrom(loops, { kind: first?.kind ?? "fill", smooth: false, name }) ?? []);
      const areas = [...kept, ...made];
      return made.length && fits(areas) ? { value: { ...value, areas }, ids: made.map((_, i) => `a${kept.length + i}`) } : null;
    },
  };
}

/** New outlines for a text in a drawing: same height and place, width as the font needs it. */
export function retypeDrawingText(value: GameDrawing, id: string, text: { value: string; fontId: string }, outline: { loops: Point[][]; ratio: number }): GameDrawing {
  return {
    ...value,
    areas: value.areas.map((a, i) => {
      if (i !== areaIndex(id)) return a;
      const f = boxFrame(boundsOf(controlLoops(a)));
      return areaFrom(placeShape(outline.loops, { ...f, width: f.height * outline.ratio }), { ...withoutLoops(a), smooth: false, text }) ?? a;
    }),
  };
}
const withoutLoops = ({ points: _p, loops: _l, ...rest }: DrawingArea) => rest;

export const readDrawing = normalizeDrawing;

/* ---- Signs: shapes, texts, logos and QR codes with a frame in millimetres around the centre of the sign ---- */

type LabelParams = Record<string, any>;
/** In the order of the generator: what is cut out removes only what comes before it. */
const LISTS = ["shapeBlocks", "textBlocks", "logoBlocks", "qrBlocks"] as const;
type ListName = (typeof LISTS)[number];
const KIND: Record<ListName, DesignElement["kind"]> = { shapeBlocks: "shape", logoBlocks: "logo", textBlocks: "text", qrBlocks: "qr" };
const ID_PREFIX: Record<ListName, string> = { shapeBlocks: "shape", logoBlocks: "logo", textBlocks: "text", qrBlocks: "qr" };
const MAX_BLOCKS: Record<ListName, number> = { shapeBlocks: 60, logoBlocks: 10, textBlocks: 20, qrBlocks: 4 };

export const fromBlockFrame = (f: any): Frame => ({ x: f.xMm, y: f.yMm, width: f.widthMm, height: f.heightMm, rotation: f.rotationDeg ?? 0 });
export const toBlockFrame = (f: Frame) => {
  const within = (v: number, max: number) => round2(Math.min(max, Math.max(-max, v)));
  return {
    xMm: within(f.x, 300), yMm: within(f.y, 300),
    widthMm: Math.max(0.1, within(f.width, 400)), heightMm: Math.max(0.1, within(f.height, 400)),
    rotationDeg: normalAngle(f.rotation),
  };
};

/** Outlines the server drew for texts, logos and codes, with the frame they were drawn for. */
export type DrawnItems = ReadonlyArray<{ id: string; frame: any; loops: Point[][] }>;

function freeId(params: LabelParams, list: ListName): string {
  const used = new Set(LISTS.flatMap((l) => (params[l] ?? []).map((b: any) => b.id)));
  for (let i = 1; ; i++) if (!used.has(`${ID_PREFIX[list]}-${i}`)) return `${ID_PREFIX[list]}-${i}`;
}

export function labelAdapter(drawn: DrawnItems): DesignAdapter<LabelParams> {
  const drawnById = new Map(drawn.map((d) => [d.id, d]));
  const edit = (value: LabelParams, change: (block: any, list: ListName) => any | null): LabelParams => {
    const next: LabelParams = { ...value };
    for (const list of LISTS) if (value[list]) next[list] = value[list].flatMap((b: any) => change(b, list) ?? []);
    return next;
  };
  const push = (value: LabelParams, list: ListName, block: any): { value: LabelParams; id: string } | null => {
    if ((value[list] ?? []).length >= MAX_BLOCKS[list]) return null;
    const id = freeId(value, list);
    return { value: { ...value, [list]: [...(value[list] ?? []), { ...block, id }] }, id };
  };
  const shapeLoops = (b: any): Point[][] => placeShape(b.loops.map((points: Point[]) => drawingOutline({ points, smooth: b.smooth })), fromBlockFrame(b.frame));

  /** Outlines of a text while its frame changes: evenly scaled text grows, a wider frame only moves it. */
  const drawnLoops = (b: any, list: ListName): Point[][] => {
    const d = drawnById.get(b.id);
    if (!d) return [];
    const [from, to] = [fromBlockFrame(d.frame), fromBlockFrame(b.frame)];
    const even = Math.abs(to.width / from.width - to.height / from.height) < 0.02;
    return mapLoops(d.loops, from, list === "textBlocks" && !even ? { ...to, width: from.width, height: from.height } : to);
  };

  return {
    tones: [{ id: "print", label: "Gedruckt" }, { id: "cut", label: "Ausgespart" }],
    maxElements: 60,
    elements: (value) =>
      LISTS.flatMap((list) =>
        (value[list] ?? []).map((b: any): DesignElement => ({
          id: b.id,
          kind: KIND[list],
          label: list === "textBlocks" ? `„${String(b.text).replace(/\s+/g, " ")}“` : list === "qrBlocks" ? "QR-Code" : list === "logoBlocks" ? "Logo" : b.name || "Form",
          frame: fromBlockFrame(b.frame),
          loops: list === "shapeBlocks" ? shapeLoops(b) : drawnLoops(b, list),
          tone: b.knockout ? "cut" : "print",
          keepRatio: list === "qrBlocks" || list === "logoBlocks",
          ...(b.group !== undefined ? { group: b.group } : {}),
          ...(list === "shapeBlocks" ? { points: placeShape(b.loops, fromBlockFrame(b.frame)), smooth: b.smooth } : {}),
          ...(list === "textBlocks" ? { text: { value: b.text, fontId: b.fontAssetId } } : {}),
        }))
      ),
    setFrames: (value, frames, options) =>
      edit(value, (b, list) => {
        const to = frames.get(b.id);
        if (!to) return b;
        const next = { ...b, frame: toBlockFrame(to) };
        if (list === "textBlocks" && options?.scaleText) {
          const k = to.height / b.frame.heightMm;
          next.fontSizeMm = round2(Math.min(150, Math.max(1, b.fontSizeMm * k)));
          if (b.minFontSizeMm !== null) next.minFontSizeMm = Math.min(next.fontSizeMm, round2(Math.max(0.5, b.minFontSizeMm * Math.min(1, k))));
          next.letterSpacingMm = round2(Math.min(20, Math.max(-5, b.letterSpacingMm * k)));
        }
        return next;
      }),
    copy: (value, source, ids, placements) => {
      let next = value;
      const made: string[] = [];
      const groups = new Map<string, number>();
      let nextGroup = Math.max(0, ...LISTS.flatMap((l) => (value[l] ?? []).map((b: any) => b.group ?? 0))) + 1;
      for (const [n, place] of placements.entries()) {
        for (const list of LISTS) {
          for (const b of source[list] ?? []) {
            if (!ids.includes(b.id)) continue;
            const { group, ...rest } = b;
            if (group !== undefined && !groups.has(`${n}/${group}`)) groups.set(`${n}/${group}`, nextGroup++);
            const added = push(next, list, {
              ...rest, frame: toBlockFrame(place(fromBlockFrame(b.frame))), ...(group !== undefined ? { group: groups.get(`${n}/${group}`)! } : {}),
            });
            if (!added) return { value, ids: [] };
            next = added.value;
            made.push(added.id);
          }
        }
      }
      return { value: next, ids: made };
    },
    remove: (value, ids) => edit(value, (b) => (ids.includes(b.id) ? null : b)),
    addShape: (value, shape, frame, tone = "print") =>
      push(value, "shapeBlocks", { name: shape.name.slice(0, 60), loops: shape.loops, smooth: shape.smooth === true, knockout: tone === "cut", frame: toBlockFrame(frame) }),
    addText: (value, text, fontId, _outline, frame) => {
      const fontSizeMm = round2(Math.max(1, frame.height / 1.4));
      return push(value, "textBlocks", {
        text, fontAssetId: fontId, fontSizeMm, letterSpacingMm: 0, lineHeightFactor: 1.2, horizontalAlign: "center", verticalAlign: "center",
        wrapMode: "explicit", fitMode: "shrink_to_fit", minFontSizeMm: Math.min(3, fontSizeMm), languageTag: "de", direction: "ltr", frame: toBlockFrame(frame),
      });
    },
    setTone: (value, ids, tone) =>
      edit(value, (b, list) => {
        if (!ids.includes(b.id) || (list !== "shapeBlocks" && list !== "textBlocks")) return b;
        return { ...b, knockout: tone === "cut" };
      }),
    setGroup: (value, ids, group) =>
      edit(value, (b) => {
        if (!ids.includes(b.id)) return b;
        const { group: _g, ...rest } = b;
        return group === null ? rest : { ...rest, group };
      }),
    order: (value, ids, step) => {
      const next = { ...value };
      for (const list of LISTS) if (value[list]) next[list] = moveInList(value[list], new Set(value[list].filter((b: any) => ids.includes(b.id))), step);
      return next;
    },
    flip: (value, ids, axis, [cx, cy]) =>
      edit(value, (b, list) => {
        if (!ids.includes(b.id)) return b;
        const f = fromBlockFrame(b.frame);
        // Letters, logos and codes only change their place: mirrored they could not be read
        const readable = list !== "shapeBlocks";
        const frame = { ...f, ...(axis === "x" ? { x: 2 * cx - f.x } : { y: 2 * cy - f.y }), rotation: readable ? f.rotation : -f.rotation };
        if (readable) return { ...b, frame: toBlockFrame(frame) };
        return { ...b, frame: toBlockFrame(frame), loops: b.loops.map((l: Point[]) => l.map(([x, y]): Point => (axis === "x" ? [round2(100 - x), y] : [x, round2(100 - y)]))) };
      }),
    setPoints: (value, id, loops, smooth) =>
      edit(value, (b, list) => {
        if (b.id !== id || list !== "shapeBlocks") return b;
        const fitted = fitFrame(loops, smooth);
        return { ...b, loops: fitted.loops, smooth, frame: toBlockFrame(fitted.frame) };
      }),
    replace: (value, ids, shapes, name) => {
      const wasCut = LISTS.some((l) => (value[l] ?? []).some((b: any) => b.id === ids[0] && b.knockout));
      let next = edit(value, (b) => (ids.includes(b.id) ? null : b));
      const made: string[] = [];
      for (const loops of shapes) {
        const fitted = fitFrame(loops.slice(0, 120).map((l) => l.filter((_, i) => i % Math.ceil(l.length / 400) === 0)));
        const added = push(next, "shapeBlocks", { name, loops: fitted.loops, smooth: false, knockout: wasCut, frame: toBlockFrame(fitted.frame) });
        if (!added) return null;
        next = added.value;
        made.push(added.id);
      }
      return made.length ? { value: next, ids: made } : null;
    },
  };
}
