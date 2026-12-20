/**
 * Turns an uploaded picture or SVG into outlines for the design window. Uploads are not trusted: the picture arrives
 * already reduced to light and dark by the browser, at most MAX_TRACE_SIDE pixels on its longer side, and every result
 * is limited in points and checked for tangles before anything is built from it.
 */
import { withManifoldScope } from "./kernel.js";
import { outlinesTooTangled } from "./outline-ops.js";
import { MAX_SVG_PARSE_CHARS, parseSafeSvgGeometry } from "./svg-geometry.js";

type Point = [number, number];
export const MAX_TRACE_SIDE = 320;
/** Enough for a detailed logo; a design layer takes up to 8000. */
export const MAX_TRACED_POINTS = 2400;

export type TracedOutline = { loops: Point[][]; ratio: number } | { error: string };

const area2 = (loop: readonly Point[]) => loop.reduce((sum, [x1, y1], i) => {
  const [x2, y2] = loop[(i + 1) % loop.length]!;
  return sum + x1 * y2 - x2 * y1;
}, 0);

function segmentDistance([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const [dx, dy] = [bx - ax, by - ay];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Douglas-Peucker without recursion, so that long outlines cannot exhaust the stack. */
function simplifyOpen(points: readonly Point[], eps: number): Point[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let [worst, at] = [0, -1];
    for (let i = from + 1; i < to; i++) {
      const d = segmentDistance(points[i]!, points[from]!, points[to]!);
      if (d > worst) [worst, at] = [d, i];
    }
    if (at >= 0 && worst > eps) {
      keep[at] = 1;
      stack.push([from, at], [at, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** A closed outline is split at two far apart points, so that it is simplified alike on both sides. */
function simplifyLoop(loop: readonly Point[], eps: number): Point[] {
  if (loop.length <= 4) return [...loop];
  let [lo, hi] = [0, 0];
  loop.forEach(([x, y], i) => {
    if (x < loop[lo]![0] || (x === loop[lo]![0] && y < loop[lo]![1])) lo = i;
    if (x > loop[hi]![0] || (x === loop[hi]![0] && y > loop[hi]![1])) hi = i;
  });
  if (lo === hi) return [...loop];
  const turned = [...loop.slice(lo), ...loop.slice(0, lo)];
  const split = (hi - lo + loop.length) % loop.length;
  const a = simplifyOpen(turned.slice(0, split + 1), eps);
  const b = simplifyOpen([...turned.slice(split), turned[0]!], eps);
  const merged = [...a.slice(0, -1), ...b.slice(0, -1)];
  return merged.length >= 3 ? merged : [...loop];
}

/** Ever coarser until the points fit; the largest outlines are kept first. `size` is the extent of the drawing. */
function withinBudget(loops: Point[][], size: number, budget = MAX_TRACED_POINTS): Point[][] {
  const sorted = loops.filter((l) => l.length >= 3).sort((a, b) => Math.abs(area2(b)) - Math.abs(area2(a)));
  let fewer = sorted;
  for (const part of [0, 0.0015, 0.0025, 0.004, 0.006, 0.009, 0.013, 0.02]) {
    fewer = part ? sorted.map((l) => simplifyLoop(l, part * size)).filter((l) => l.length >= 3) : sorted;
    if (fewer.reduce((n, l) => n + l.length, 0) <= budget) break;
  }
  const kept: Point[][] = [];
  let count = 0;
  for (const loop of fewer) {
    if (count + loop.length > budget) continue;
    kept.push(loop);
    count += loop.length;
  }
  return kept;
}

/**
 * Outlines of the dark pixels (`mask[i] = 1`), along the pixel edges, in pixel units with y downwards.
 * Touching corners are passed by turning right, so no outline crosses itself.
 */
export function traceMask(mask: Uint8Array, width: number, height: number): Point[][] {
  // Edges leave every corner point at most twice; they are found by the index of their start point
  const stride = width + 1;
  const next = new Map<number, number[]>();
  const edges: Array<[from: number, to: number]> = [];
  const add = (fx: number, fy: number, tx: number, ty: number) => {
    const from = fy * stride + fx;
    const list = next.get(from);
    if (list) list.push(edges.length);
    else next.set(from, [edges.length]);
    edges.push([from, ty * stride + tx]);
  };
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!on(x, y)) continue;
      if (!on(x, y - 1)) add(x, y, x + 1, y);
      if (!on(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!on(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!on(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const used = new Uint8Array(edges.length);
  const loops: Point[][] = [];
  const at = (p: number): Point => [p % stride, Math.floor(p / stride)];
  for (let start = 0; start < edges.length; start++) {
    if (used[start]) continue;
    const raw: Point[] = [];
    let edge = start;
    while (!used[edge]) {
      used[edge] = 1;
      const [from, to] = edges[edge]!;
      raw.push(at(from));
      const open = (next.get(to) ?? []).filter((e) => !used[e]);
      if (!open.length) break;
      if (open.length === 1) edge = open[0]!;
      else {
        const [fx, fy] = at(from);
        const [tx, ty] = at(to);
        const [dx, dy] = [tx - fx, ty - fy];
        const dir = (e: number) => {
          const [a, b] = [at(edges[e]![0]), at(edges[e]![1])];
          return [b[0] - a[0], b[1] - a[1]];
        };
        edge = open.find((e) => { const [ex, ey] = dir(e); return ex === -dy && ey === dx; }) ?? open[0]!;
      }
    }
    // Points on a straight run add nothing
    const clean = raw.filter((p, i) => {
      const [a, b] = [raw[(i - 1 + raw.length) % raw.length]!, raw[(i + 1) % raw.length]!];
      return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
    });
    if (clean.length >= 3 && Math.abs(area2(clean)) >= 4) loops.push(clean);
  }
  return loops;
}

/** Outlines in a box of 100 × 100 units with y upwards and the natural width : height, as the text outlines are. */
function inBox(loops: Point[][]): { loops: Point[][]; ratio: number } | null {
  const xs = loops.flat().map((p) => p[0]);
  const ys = loops.flat().map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (!(x1 - x0 > 0 && y1 - y0 > 0)) return null;
  const part = (v: number, from: number, size: number) => Math.round(((v - from) / size) * 10_000) / 100;
  return {
    loops: loops.map((l) => l.map(([x, y]): Point => [part(x, x0, x1 - x0), part(y, y0, y1 - y0)])),
    ratio: Math.round(((x1 - x0) / (y1 - y0)) * 1000) / 1000,
  };
}

const NOTHING = "Im Bild ist keine Form zu erkennen. Verschiebe den Regler für hell und dunkel oder kehre ihn um.";

/** A picture, reduced to one bit per pixel by the browser: row by row, the first pixel in the highest bit. */
export function tracePicture(bits: Uint8Array, width: number, height: number): TracedOutline {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8 || width > MAX_TRACE_SIDE || height > MAX_TRACE_SIDE) {
    return { error: `Das Bild muss zwischen 8 und ${MAX_TRACE_SIDE} Pixel breit und hoch sein.` };
  }
  if (bits.length !== Math.ceil((width * height) / 8)) return { error: "Die Bilddaten sind unvollständig." };
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = (bits[i >> 3]! >> (7 - (i & 7))) & 1;
  const dark = mask.reduce((n, v) => n + v, 0);
  if (dark === 0 || dark === mask.length) return { error: NOTHING };
  const traced = withinBudget(traceMask(mask, width, height).map((l) => l.map(([x, y]): Point => [x, height - y])), Math.max(width, height));
  const boxed = traced.length ? inBox(traced) : null;
  return boxed ?? { error: NOTHING };
}

/** An SVG file: only its shapes, without scripts, links or pictures, filled as the file says. */
export async function traceSvg(svg: string): Promise<TracedOutline> {
  if (svg.length > MAX_SVG_PARSE_CHARS) return { error: "Die SVG-Datei ist größer als 2 MB." };
  const report = parseSafeSvgGeometry(svg, "/upload");
  if (!report.ok || !report.polygons.length) {
    const reason = report.issues.find((i) => i.suggestedAction)?.suggestedAction ?? report.rejected[0];
    return { error: `In der SVG-Datei ist keine nutzbare Form.${reason ? ` ${reason}` : ""}` };
  }
  let loops = report.polygons.filter((l) => l.length >= 3).map((l) => l.map(([x, y]): Point => [x, y]));
  const size = Math.max(report.bounds.width, report.bounds.height);
  if (loops.reduce((n, l) => n + l.length, 0) > 20 * MAX_TRACED_POINTS) return { error: "Die SVG-Datei hat zu viele Punkte. Vereinfache die Pfade, zum Beispiel in Inkscape." };
  loops = withinBudget(loops, size, 4 * MAX_TRACED_POINTS);
  if (outlinesTooTangled(loops)) return { error: "Die Pfade der SVG-Datei kreuzen sich zu oft. Vereinfache sie, zum Beispiel in Inkscape." };
  // Filled shapes become outlines that read the same even-odd, as the design window fills them
  loops = await withManifoldScope((wasm) => {
    const section = report.fillRule === "nonzero" ? wasm.CrossSection.nonZero(loops) : wasm.CrossSection.evenOdd(loops);
    return (section.simplify(size * 0.0005).toPolygons() as Point[][]).map((l) => l.map(([x, y]): Point => [x, y]));
  });
  const boxed = loops.length ? inBox(withinBudget(loops, size)) : null;
  return boxed ?? { error: "In der SVG-Datei ist keine gefüllte Form." };
}
