/**
 * Self-built game pieces: figures stacked from simple parts and shapes drawn on a 100 × 100 sheet.
 * Editor and generator share this file, so the sheet shows exactly the outline that is printed.
 */

export type FigurePartShape = "round" | "ball" | "square" | "hexagon" | "star" | "heart";
export const FIGURE_PART_SHAPES: readonly FigurePartShape[] = ["round", "ball", "square", "hexagon", "star", "heart"];

/** One layer of a stacked figure. A ball only uses `bottomMm`, its diameter. */
export interface FigurePart {
  shape: FigurePartShape;
  bottomMm: number;
  topMm: number;
  heightMm: number;
  /** Printed in the second colour. */
  accent: boolean;
}

export const FIGURE_PART_BOUNDS = {
  bottomMm: { min: 4, max: 60, step: 0.5 },
  topMm: { min: 1.5, max: 60, step: 0.5 },
  heightMm: { min: 1, max: 60, step: 0.5 },
} as const;
export const MAX_FIGURE_PARTS = 10;
/** A ball rests on the circle where its side leaves at 45°, so it prints without supports. */
export const BALL_REST = Math.SQRT1_2;

export type DrawingPoint = [number, number];
export type DrawingAreaKind = "fill" | "hole" | "accent";
export interface DrawingArea {
  /** Names the part while it is edited, whatever its place in the list. Every normalized drawing has them. */
  id?: string;
  kind: DrawingAreaKind;
  smooth: boolean;
  /** Closed outline on the sheet, x to the right and y upwards, both 0–100. */
  points: DrawingPoint[];
  /** Further outlines of the same part, filled even-odd: openings, or the other letters of a text. */
  loops?: DrawingPoint[][];
  name?: string;
  /** Set when the outlines were made from a text, so that it can still be edited. */
  text?: { value: string; fontId: string };
  /** Parts with the same number are selected and moved together. */
  group?: number;
}
export interface GameDrawing {
  /** Repeats every area mirrored at the vertical centre line. */
  mirror: boolean;
  /** Adds a flat base below a drawn figure. */
  foot: boolean;
  areas: DrawingArea[];
}

export const DRAWING_SIZE = 100;
export const MAX_DRAWING_AREAS = 40;
export const MAX_DRAWING_POINTS = 120;
/** Outlines of one part, e.g. the letters of a text. */
export const MAX_DRAWING_LOOPS = 80;
/** Points of the whole drawing. */
export const MAX_DRAWING_TOTAL_POINTS = 8000;

const round1 = (v: number) => Math.round(v * 10) / 10;
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

const part = (shape: FigurePartShape, bottomMm: number, topMm: number, heightMm: number, accent = false): FigurePart => ({
  shape, bottomMm, topMm, heightMm, accent,
});

/** Ready-made stacks to start from, listed from the bottom up. */
export const FIGURE_STARTERS: ReadonlyArray<{ id: string; label: string; parts: FigurePart[] }> = [
  { id: "guard", label: "Wächter", parts: [part("round", 20, 20, 3), part("round", 15, 8, 14), part("round", 12, 12, 2, true), part("ball", 12, 12, 12), part("round", 9, 1.5, 7, true)] },
  { id: "mushroom", label: "Pilz", parts: [part("round", 18, 14, 4), part("round", 11, 9, 10), part("round", 24, 24, 3, true), part("round", 24, 8, 8, true)] },
  { id: "robot", label: "Roboter", parts: [part("square", 18, 18, 3), part("square", 12, 14, 12), part("round", 7, 7, 2, true), part("square", 12, 12, 9), part("round", 3, 3, 4), part("ball", 5, 5, 5, true)] },
  { id: "trophy", label: "Sternträger", parts: [part("hexagon", 20, 18, 5), part("round", 9, 6, 12), part("star", 16, 16, 5, true)] },
];

const area = (kind: DrawingAreaKind, smooth: boolean, ...points: DrawingPoint[]): DrawingArea => ({ kind, smooth, points });

/** Own drawings to start from. */
export const DRAWING_STARTERS: ReadonlyArray<{ id: string; label: string; drawing: GameDrawing }> = [
  {
    id: "ghost", label: "Gespenst",
    drawing: {
      mirror: false, foot: false,
      areas: [
        area("fill", true, [22, 4], [20, 50], [28, 82], [50, 96], [72, 82], [80, 50], [78, 4], [64, 12], [50, 4], [36, 12]),
        area("fill", false, [20, 0], [80, 0], [80, 12], [20, 12]),
        area("accent", true, [38, 58], [44, 66], [38, 74], [32, 66]),
        area("accent", true, [62, 58], [68, 66], [62, 74], [56, 66]),
      ],
    },
  },
  {
    id: "fish", label: "Fisch",
    drawing: {
      mirror: false, foot: true,
      areas: [
        area("fill", true, [6, 48], [26, 74], [54, 74], [74, 48], [54, 22], [26, 22]),
        area("fill", false, [66, 48], [94, 76], [88, 48], [94, 20]),
        area("accent", true, [24, 52], [29, 57], [24, 62], [19, 57]),
        area("accent", false, [44, 34], [50, 34], [58, 48], [50, 62], [44, 62], [51, 48]),
      ],
    },
  },
  {
    id: "knight", label: "Ritterhelm",
    drawing: {
      mirror: true, foot: false,
      areas: [
        area("fill", false, [50, 0], [80, 0], [80, 10], [72, 18], [78, 40], [76, 66], [64, 82], [50, 88]),
        area("accent", false, [50, 50], [70, 54], [70, 62], [50, 58]),
        area("fill", false, [47, 80], [53, 80], [56, 100], [44, 100]),
        area("accent", false, [47, 84], [53, 84], [56, 100], [44, 100]),
      ],
    },
  },
  {
    id: "crown", label: "Krone",
    drawing: {
      mirror: true, foot: false,
      areas: [
        area("fill", false, [50, 10], [86, 10], [94, 74], [72, 46], [50, 88]),
        area("accent", false, [50, 16], [82, 16], [83, 24], [50, 24]),
      ],
    },
  },
];

/** Keeps only usable parts and limits their sizes; without any the first starter is used. */
export function normalizeFigureParts(raw: unknown): FigurePart[] {
  const clamp = (v: unknown, key: keyof typeof FIGURE_PART_BOUNDS, fallback: number) => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
    return Math.min(FIGURE_PART_BOUNDS[key].max, Math.max(FIGURE_PART_BOUNDS[key].min, n));
  };
  const parts = (Array.isArray(raw) ? raw : []).filter(isRecord).slice(0, MAX_FIGURE_PARTS).map((p): FigurePart => {
    const bottomMm = clamp(p.bottomMm, "bottomMm", 12);
    return {
      shape: FIGURE_PART_SHAPES.includes(p.shape as FigurePartShape) ? (p.shape as FigurePartShape) : "round",
      bottomMm,
      topMm: clamp(p.topMm, "topMm", bottomMm),
      heightMm: clamp(p.heightMm, "heightMm", 6),
      accent: p.accent === true,
    };
  });
  return parts.length > 0 ? parts : FIGURE_STARTERS[0]!.parts.map((p) => ({ ...p }));
}

/** Gives every part a name of its own and keeps the ones that are there. */
export function nameDrawingAreas(areas: DrawingArea[]): Array<DrawingArea & { id: string }> {
  const used = new Set<string>();
  const kept = areas.map((a) => {
    const id = a.id !== undefined && /^a\d{1,9}$/.test(a.id) && !used.has(a.id) ? a.id : undefined;
    if (id) used.add(id);
    return id;
  });
  return areas.map((a, i) => {
    let id = kept[i];
    for (let n = i; !id; n++) if (!used.has(`a${n}`)) used.add((id = `a${n}`));
    return { ...a, id };
  });
}

/** Keeps only areas with at least three valid points. A missing drawing becomes the first starter, an emptied one stays empty. */
export function normalizeDrawing(raw: unknown): GameDrawing {
  if (!isRecord(raw) || !Array.isArray(raw.areas)) return normalizeDrawing(DRAWING_STARTERS[0]!.drawing);
  const limit = (v: number) => round1(Math.min(DRAWING_SIZE, Math.max(0, v)));
  const loopOf = (value: unknown): DrawingPoint[] =>
    (Array.isArray(value) ? value : [])
      .filter((q): q is DrawingPoint => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]))
      .slice(0, MAX_DRAWING_POINTS)
      .map((q): DrawingPoint => [limit(q[0]), limit(q[1])]);
  let budget = MAX_DRAWING_TOTAL_POINTS;
  const areas = raw.areas.filter(isRecord).slice(0, MAX_DRAWING_AREAS).flatMap((a): DrawingArea[] => {
    const points = loopOf(a.points);
    const loops = (Array.isArray(a.loops) ? a.loops : []).slice(0, MAX_DRAWING_LOOPS - 1).map(loopOf).filter((l) => l.length >= 3);
    budget -= points.length + loops.reduce((n, l) => n + l.length, 0);
    if (points.length < 3 || budget < 0) return [];
    const text = isRecord(a.text) && typeof a.text.value === "string" && typeof a.text.fontId === "string"
      ? { value: a.text.value.slice(0, 60), fontId: a.text.fontId.slice(0, 80) }
      : undefined;
    return [{
      ...(typeof a.id === "string" ? { id: a.id } : {}),
      kind: a.kind === "hole" || a.kind === "accent" ? a.kind : "fill",
      smooth: a.smooth === true,
      points,
      ...(loops.length ? { loops } : {}),
      ...(typeof a.name === "string" && a.name ? { name: a.name.slice(0, 40) } : {}),
      ...(text ? { text } : {}),
      ...(Number.isInteger(a.group) ? { group: a.group as number } : {}),
    }];
  });
  return { mirror: raw.mirror === true, foot: raw.foot === true, areas: nameDrawingAreas(areas) };
}

/** The printed outline of an area: its points, or a closed curve through them. */
export function drawingOutline(areaOnSheet: Pick<DrawingArea, "points" | "smooth">): DrawingPoint[] {
  const pts = areaOnSheet.points;
  const n = pts.length;
  if (!areaOnSheet.smooth || n < 3) return pts;
  const out: DrawingPoint[] = [];
  // Many points already follow the curve closely and need fewer steps in between
  const steps = Math.max(2, Math.min(8, Math.ceil(240 / n)));
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [pts[(i + n - 1) % n]!, pts[i]!, pts[(i + 1) % n]!, pts[(i + 2) % n]!];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const at = (axis: 0 | 1) =>
        0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t * t * t);
      out.push([at(0), at(1)]);
    }
  }
  return out;
}

/** All outlines of a part as they are printed. */
export const drawingLoops = (a: DrawingArea): DrawingPoint[][] =>
  [a.points, ...(a.loops ?? [])].map((points) => drawingOutline({ points, smooth: a.smooth }));

export const mirrorPoints = (points: DrawingPoint[]): DrawingPoint[] => points.map(([x, y]) => [DRAWING_SIZE - x, y]);

/** Reduces a freehand line to the few points that carry its shape. */
export function simplifyStroke(points: DrawingPoint[], tolerance = 1.2): DrawingPoint[] {
  const distance = (p: DrawingPoint, a: DrawingPoint, b: DrawingPoint) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const reduce = (from: number, to: number, tol: number): DrawingPoint[] => {
    let worst = 0;
    let at = from;
    for (let i = from + 1; i < to; i++) {
      const d = distance(points[i]!, points[from]!, points[to]!);
      if (d > worst) { worst = d; at = i; }
    }
    return worst <= tol ? [points[from]!] : [...reduce(from, at, tol), ...reduce(at, to, tol)];
  };
  if (points.length < 3) return [];
  // The stroke is closed at the end: split it at the point farthest from its start
  const start = points[0]!;
  let far = 0;
  points.forEach((q, i) => { if (Math.hypot(q[0] - start[0], q[1] - start[1]) > Math.hypot(points[far]![0] - start[0], points[far]![1] - start[1])) far = i; });
  for (let tol = tolerance; ; tol *= 1.5) {
    const out = [...reduce(0, far, tol), ...reduce(far, points.length - 1, tol)];
    const last = points[points.length - 1]!;
    if (Math.hypot(last[0] - start[0], last[1] - start[1]) > 3) out.push(last);
    if (out.length <= MAX_DRAWING_POINTS) return out.length >= 3 ? out.map(([x, y]) => [round1(x), round1(y)]) : [];
  }
}
