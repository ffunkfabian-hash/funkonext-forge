/**
 * Rounded and chamfered edges of a key tag. The finished outline is divided into runs, straight or curved stretches
 * between two corners. Generator and editor use the same division, so an edge that is clicked is the one that is cut.
 */
type TagPoint = [number, number];

export type TagEdgeSide = "top" | "bottom";
export type TagEdgeKind = "round" | "chamfer";
export interface TagEdge {
  /** All outer rims, all openings, or the middle of one single run in mm. */
  on: "outer" | "holes" | TagPoint;
  /** Rim of a single run: an opening in the middle of a round tag shares its middle with the outer rim. */
  rim?: "outer" | "holes";
  side: TagEdgeSide;
  /** "none" leaves out one run of a rim that is treated as a whole. */
  kind: TagEdgeKind | "none";
  sizeMm: number;
}
export const TAG_EDGE_BOUNDS = { min: 0.2, max: 3, step: 0.1 } as const;
export const MAX_TAG_EDGES = 160;

/** One stretch of the outline. */
export interface TagEdgeRun {
  rim: "outer" | "holes";
  /** Runs with the same number form one closed outline. */
  loop: number;
  label: string;
  points: TagPoint[];
  closed: boolean;
  lengthMm: number;
  /** Middle of the run, or of the whole outline if it has no corners. */
  at: TagPoint;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const distance = (a: TagPoint, b: TagPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const areaOf = (loop: readonly TagPoint[]) => loop.reduce((sum, [x, y], i) => {
  const [nx, ny] = loop[(i + 1) % loop.length]!;
  return sum + x * ny - y * nx;
}, 0) / 2;

/** Leaves out points that lie on the line between their neighbours, so that a side is one segment. */
function thinned(loop: readonly TagPoint[], tolerance = 0.002): TagPoint[] {
  const far = loop.reduce((best, p, i) => (distance(p, loop[0]!) > distance(loop[best]!, loop[0]!) ? i : best), 0);
  if (!far) return [...loop];
  const points = [...loop, loop[0]!];
  const keep = new Set([0, far, loop.length]);
  const stack: Array<[number, number]> = [[0, far], [far, loop.length]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    const [a, b] = [points[from]!, points[to]!];
    const length = distance(a, b) || 1e-9;
    let [worst, at] = [tolerance, -1];
    for (let i = from + 1; i < to; i++) {
      const p = points[i]!;
      const off = length > 1e-6 ? Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / length : distance(a, p);
      if (off > worst) [worst, at] = [off, i];
    }
    if (at > 0) {
      keep.add(at);
      stack.push([from, at], [at, to]);
    }
  }
  return points.filter((_, i) => i < loop.length && keep.has(i));
}

/** Corner, or change from a long side to a curve made of short segments. */
function breaksOf(points: readonly TagPoint[]): number[] {
  const n = points.length;
  const lengths = points.map((p, i) => distance(p, points[(i + 1) % n]!));
  return points.flatMap((p, i) => {
    const before = (i + n - 1) % n;
    const [a, b] = [points[before]!, points[(i + 1) % n]!];
    const cos = ((p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1])) / (lengths[before]! * lengths[i]! || 1e-12);
    const turn = Math.acos(Math.max(-1, Math.min(1, cos)));
    const [short, long] = [Math.min(lengths[before]!, lengths[i]!), Math.max(lengths[before]!, lengths[i]!)];
    return turn > 0.52 || (turn > 0.012 && long > 2.8 * short) ? [i] : [];
  });
}

const along = (points: readonly TagPoint[], share: number): TagPoint => {
  const steps = points.slice(1).map((p, i) => distance(points[i]!, p));
  let left = steps.reduce((a, b) => a + b, 0) * share;
  for (const [i, step] of steps.entries()) {
    if (left <= step && step > 0) {
      const [a, b] = [points[i]!, points[i + 1]!];
      return [a[0] + ((b[0] - a[0]) * left) / step, a[1] + ((b[1] - a[1]) * left) / step];
    }
    left -= step;
  }
  return points[points.length - 1]!;
};

/** All edges of an outline in mm, as it comes out of the generator: outer rims counter-clockwise, openings clockwise. */
export function tagEdgeRuns(outline: readonly TagPoint[][]): TagEdgeRun[] {
  const sorted = [...outline].filter((l) => l.length >= 3).sort((a, b) => Math.sign(areaOf(b)) - Math.sign(areaOf(a)));
  let holes = 0;
  return sorted.flatMap((loop, number): TagEdgeRun[] => {
    const rim = areaOf(loop) > 0 ? "outer" as const : "holes" as const;
    const name = rim === "outer" ? "Außenrand" : `Öffnung ${++holes}`;
    const points = thinned(loop);
    const breaks = breaksOf(points);
    if (!breaks.length) {
      const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
      const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
      const closed = [...points, points[0]!];
      const lengthMm = closed.slice(1).reduce((sum, p, i) => sum + distance(closed[i]!, p), 0);
      return [{ rim, loop: number, label: `${name}, umlaufend`, points, closed: true, lengthMm, at: [r2(middle(xs)), r2(middle(ys))] as TagPoint }];
    }
    return breaks.map((from, i) => {
      const to = i + 1 < breaks.length ? breaks[i + 1]! : breaks[0]! + points.length;
      const part = Array.from({ length: to - from + 1 }, (_, k) => points[(from + k) % points.length]!);
      const [x, y] = along(part, 0.5);
      const lengthMm = part.slice(1).reduce((sum, p, k) => sum + distance(part[k]!, p), 0);
      return { rim, loop: number, label: `${name}, ${part.length > 2 ? "Rundung" : "Kante"} ${i + 1}`, points: part, closed: false, lengthMm, at: [r2(x), r2(y)] as TagPoint };
    });
  });
}

/** Largest radius or chamfer an edge has room for. As part of a `whole` rim it goes on beyond its ends, so its length does not matter. */
export const tagEdgeLimit = (run: Pick<TagEdgeRun, "lengthMm" | "closed">, thicknessMm: number, whole = false) =>
  Math.floor(Math.min(TAG_EDGE_BOUNDS.max, run.closed ? run.lengthMm * 0.15 : whole ? Infinity : run.lengthMm * 0.48, thicknessMm * 0.8) * 10 + 1e-6) / 10;

export function normalizeTagEdges(raw: unknown): TagEdge[] {
  if (!Array.isArray(raw)) return [];
  const edges: TagEdge[] = [];
  for (const v of raw.slice(0, MAX_TAG_EDGES) as Array<Partial<Record<keyof TagEdge, unknown>> | null>) {
    if (typeof v !== "object" || v === null) continue;
    const at = Array.isArray(v.on) && v.on.length === 2 && v.on.every((n) => typeof n === "number" && Math.abs(n) <= 300) ? [r2(v.on[0]), r2(v.on[1])] as TagPoint : null;
    const on = v.on === "outer" || v.on === "holes" ? v.on : at;
    if (!on || (v.side !== "top" && v.side !== "bottom") || (v.kind !== "round" && v.kind !== "chamfer" && !(v.kind === "none" && at))) continue;
    const size = typeof v.sizeMm === "number" && Number.isFinite(v.sizeMm) ? v.sizeMm : 1;
    edges.push({ on, ...(at && (v.rim === "outer" || v.rim === "holes") ? { rim: v.rim } : {}), side: v.side, kind: v.kind, sizeMm: r2(Math.min(TAG_EDGE_BOUNDS.max, Math.max(TAG_EDGE_BOUNDS.min, size))) });
  }
  return edges;
}

/** The run a single edge was chosen on; it may have moved a little since then. */
function runAt(runs: readonly TagEdgeRun[], at: TagPoint, rim?: TagEdgeRun["rim"]): number {
  let [best, nearest] = [-1, Infinity];
  runs.forEach((run, i) => {
    if (rim && run.rim !== rim) return;
    const d = distance(run.at, at);
    if (d < nearest && d <= Math.max(0.6, Math.min(2.5, run.lengthMm * 0.12))) [best, nearest] = [i, d];
  });
  return best;
}

export interface TagEdgeTreatment { kind: TagEdgeKind; sizeMm: number; whole: boolean }

/** What is done to every run on one side; `lost` counts single edges that no longer exist. Later entries win, single ones first. */
export function resolveTagEdges(runs: readonly TagEdgeRun[], edges: readonly TagEdge[], side: TagEdgeSide): { treatments: Array<TagEdgeTreatment | null>; lost: number } {
  const treatments: Array<TagEdgeTreatment | null> = runs.map(() => null);
  const set = (i: number, { on, kind, sizeMm }: TagEdge) => { treatments[i] = kind === "none" ? null : { kind, sizeMm, whole: typeof on === "string" }; };
  let lost = 0;
  const here = edges.filter((e) => e.side === side);
  for (const e of here) if (typeof e.on === "string") runs.forEach((run, i) => { if (run.rim === e.on) set(i, e); });
  for (const e of here) {
    if (typeof e.on === "string") continue;
    const i = runAt(runs, e.on, e.rim);
    if (i >= 0) set(i, e);
    else lost++;
  }
  return { treatments, lost };
}

/** Treats the chosen runs of one side. A rim that is chosen as a whole is stored as such, so it survives a change of the shape. */
export function setTagEdges(runs: readonly TagEdgeRun[], edges: readonly TagEdge[], chosen: ReadonlySet<number>, side: TagEdgeSide, kind: TagEdgeKind | "none", sizeMm: number): TagEdge[] {
  const whole = (["outer", "holes"] as const).filter((rim) => runs.some((r) => r.rim === rim) && runs.every((r, i) => r.rim !== rim || chosen.has(i)));
  const isWhole = (rim: TagEdgeRun["rim"]) => whole.includes(rim);
  const rest = edges.filter((e) => {
    if (e.side !== side) return true;
    if (typeof e.on === "string") return !isWhole(e.on);
    const i = runAt(runs, e.on, e.rim);
    // Edges that are gone are dropped with the next change
    return i >= 0 && !chosen.has(i) && !isWhole(runs[i]!.rim);
  });
  const single = [...chosen].filter((i) => runs[i] && !isWhole(runs[i]!.rim) && (kind !== "none" || rest.some((e) => e.side === side && e.on === runs[i]!.rim)));
  return [
    ...rest,
    ...(kind === "none" ? [] : whole.map((on): TagEdge => ({ on, side, kind, sizeMm }))),
    ...single.map((i): TagEdge => ({ on: runs[i]!.at, rim: runs[i]!.rim, side, kind, sizeMm })),
  ].slice(0, MAX_TAG_EDGES);
}

/** Single edges move along when the tag is scaled; their size stays. */
export const scaleTagEdges = (edges: readonly TagEdge[], factor: number): TagEdge[] =>
  edges.map((e) => (typeof e.on === "string" ? e : { ...e, on: [r2(e.on[0] * factor), r2(e.on[1] * factor)] }));
