/**
 * Recognises a few shapes that may not be printed, whatever they are drawn with: hooked crosses, two sig runes
 * side by side and an explicit silhouette. Texts are checked elsewhere; this looks at outlines.
 *
 * It follows the shape check of the Keychain Forge (cad/content_guard.py) with the same references and thresholds,
 * so that a drawing refused there is refused here. Each region is compared in up to four orientations of its
 * longest edges, as drawn and mirrored, after being stretched to the square from -1 to 1.
 */

type Pt = [number, number];
type Loop = Pt[];
type Section = any;

const signedArea = (loop: Loop) => loop.reduce((sum, [x, y], i) => {
  const [px, py] = loop[(i || loop.length) - 1]!;
  return sum + px * y - py * x;
}, 0) / 2;

const toSegment = ([x, y]: Pt, [ax, ay]: Pt, [bx, by]: Pt) => {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
};

/**
 * Douglas-Peucker on a closed outline that starts and ends at its first point, without recursion. On a zigzag every
 * split takes off only one point, so the inner loop compares squared distances on plain numbers. With `enough`, it
 * stops once that many points are kept, for a caller that only asks whether there are so many.
 */
function simplifyRing(loop: Loop, tolerance: number, enough = Infinity): Loop {
  const n = loop.length + 1;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  loop.forEach(([x, y], i) => {
    xs[i] = x;
    ys[i] = y;
  });
  xs[n - 1] = xs[0]!;
  ys[n - 1] = ys[0]!;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const limit = tolerance * tolerance;
  const stack: number[] = [0, n - 1];
  let kept = 1;
  while (stack.length && kept < enough) {
    const j = stack.pop()!;
    const i = stack.pop()!;
    const [ax, ay] = [xs[i]!, ys[i]!];
    const [dx, dy] = [xs[j]! - ax, ys[j]! - ay];
    const length = dx * dx + dy * dy;
    let far = -1;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = [xs[k]! - ax, ys[k]! - ay];
      const t = length ? Math.min(1, Math.max(0, (px * dx + py * dy) / length)) : 0;
      const [ex, ey] = [px - dx * t, py - dy * t];
      const d = ex * ex + ey * ey;
      if (d > far) {
        far = d;
        at = k;
      }
    }
    if (at > 0 && far > limit) {
      keep[at] = 1;
      kept += 1;
      stack.push(i, at, at, j);
    }
  }
  return loop.filter((_, i) => keep[i]);
}

/** Up to three directions of the long edges, in degrees between 0 and 90, the strongest first. */
function edgeAngles(loop: Loop, length: number): number[] {
  const weights = new Map<number, number>();
  const outline = simplifyRing(loop, length * 0.011);
  outline.forEach(([x1, y1], i) => {
    const [x0, y0] = outline[(i || outline.length) - 1]!;
    const edge = Math.hypot(x1 - x0, y1 - y0);
    if (edge <= length * 0.065) return;
    const bearing = (((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI) % 90 + 90) % 90;
    const bucket = (Math.round(bearing / 4) * 4) % 90;
    weights.set(bucket, (weights.get(bucket) ?? 0) + edge);
  });
  return [...weights].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([angle]) => angle);
}

/** Whether every corner of each outline lies within `limit` of the lines of the other (discrete Hausdorff distance). */
function closeTogether(a: Loop[], b: Loop[], limit: number): boolean {
  const oneWay = (from: Loop[], to: Loop[]) => {
    for (const loop of from) {
      for (const point of loop) {
        let near = false;
        for (const other of to) {
          for (let i = 0; i < other.length && !near; i++) near = toSegment(point, other[(i || other.length) - 1]!, other[i]!) <= limit;
          if (near) break;
        }
        if (!near) return false;
      }
    }
    return true;
  };
  return oneWay(a, b) && oneWay(b, a);
}

type Box = [x0: number, y0: number, x1: number, y1: number];

/** Area of the outlines within a box: every outline clipped on its own, the signed areas added up. */
function areaInBox(loops: Loop[], [x0, y0, x1, y1]: Box): number {
  let total = 0;
  for (const loop of loops) {
    let [lx0, ly0, lx1, ly1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of loop) [lx0, ly0, lx1, ly1] = [Math.min(lx0, x), Math.min(ly0, y), Math.max(lx1, x), Math.max(ly1, y)];
    if (lx0 >= x1 || lx1 <= x0 || ly0 >= y1 || ly1 <= y0) continue;
    if (lx0 >= x0 && lx1 <= x1 && ly0 >= y0 && ly1 <= y1) {
      total += signedArea(loop);
      continue;
    }
    let points: Loop = loop;
    for (const [axis, limit, low] of [[0, x0, true], [0, x1, false], [1, y0, true], [1, y1, false]] as const) {
      const inside = (q: Pt) => (low ? q[axis] >= limit : q[axis] <= limit);
      const next: Loop = [];
      points.forEach((q, i) => {
        const p = points[(i || points.length) - 1]!;
        if (inside(q) !== inside(p)) {
          const t = (limit - p[axis]) / (q[axis] - p[axis]);
          next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
        if (inside(q)) next.push(q);
      });
      points = next;
      if (points.length < 3) break;
    }
    if (points.length >= 3) total += signedArea(points);
  }
  return total;
}

/** A box turned a quarter `times` to the left about the origin. */
const quarterTurn = (box: Box, times: number): Box => {
  let [x0, y0, x1, y1] = box;
  for (let i = 0; i < times; i++) [x0, y0, x1, y1] = [-y1, x0, -y0, x1];
  return [x0, y0, x1, y1];
};

/** The area covered by some boxes, as boxes that do not overlap. */
function disjointBoxes(boxes: Box[]): Box[] {
  const xs = [...new Set(boxes.flatMap((b) => [b[0], b[2]]))].sort((a, b) => a - b);
  const ys = [...new Set(boxes.flatMap((b) => [b[1], b[3]]))].sort((a, b) => a - b);
  const cells: Box[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    const my = (ys[j]! + ys[j + 1]!) / 2;
    for (let i = 0; i + 1 < xs.length; i++) {
      const mx = (xs[i]! + xs[i + 1]!) / 2;
      if (!boxes.some(([x0, y0, x1, y1]) => mx > x0 && mx < x1 && my > y0 && my < y1)) continue;
      const last = cells[cells.length - 1];
      // Cells side by side in one row become one
      if (last && last[1] === ys[j] && last[2] === xs[i]) last[2] = xs[i + 1]!;
      else cells.push([xs[i]!, ys[j]!, xs[i + 1]!, ys[j + 1]!]);
    }
  }
  return cells;
}

const boxArea = ([x0, y0, x1, y1]: Box) => (x1 - x0) * (y1 - y0);
const loopsArea = (loops: Loop[]) => loops.reduce((sum, loop) => sum + signedArea(loop), 0);
const turnLoops = (loops: Loop[], degrees: number): Loop[] => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return loops.map((loop) => loop.map(([x, y]): Pt => [x * c - y * s, x * s + y * c]));
};
const boundsOf = (loops: Loop[]): Box => loops.flat().reduce<Box>(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
/** Stretched to the square from -1 to 1. */
const squareLoops = (loops: Loop[], [x0, y0, x1, y1]: Box): Loop[] => {
  const [cx, cy, sx, sy] = [(x0 + x1) / 2, (y0 + y1) / 2, 2 / (x1 - x0), 2 / (y1 - y0)];
  return loops.map((loop) => loop.map(([x, y]): Pt => [(x - cx) * sx, (y - cy) * sy]));
};
/** Mirrored left to right, with the outlines kept in their direction. */
const mirrorLoops = (loops: Loop[]): Loop[] => loops.map((loop) => loop.map(([x, y]): Pt => [-x, y]).reverse());

/** Largest area of a reference cross, of the 4 of its square, that is still looked for. */
const MAX_CROSS_AREA = 3.2;
/**
 * Hooked crosses of different arm widths and lengths, as boxes, with the boxes their hooks have to fill. Unlike the
 * Keychain Forge, the three that cover more than 3.2 of their square of 4 are left out: they are hardly more than a
 * square, and a plate with two lugs or with battlements looked like them. Hooked crosses of 555 widths and lengths
 * that the Keychain Forge refused are all still refused without them.
 */
const CROSSES = [0.1, 0.14, 0.18, 0.23, 0.28, 0.34].flatMap((half) => [0.55, 0.68, 0.82, 1].map((reach) => {
  const arm: Box[] = [[-half, -half, half, 1], [-half, 1 - 2 * half, reach, 1]];
  const cells = disjointBoxes([0, 1, 2, 3].flatMap((q) => arm.map((b) => quarterTurn(b, q))));
  const end: Box = [Math.max(0.34, half + 0.07), 1 - 1.7 * half, reach - 0.035, 0.96];
  return { cells, area: cells.reduce((sum, b) => sum + boxArea(b), 0), hooks: [0, 1, 2, 3].map((q) => quarterTurn(end, q)) };
})).filter((cross) => cross.area <= MAX_CROSS_AREA);

/** What a region showed, by its outline relative to its lowest left corner; a rune by its centre from that corner. */
interface Verdict { blocked: boolean; rune: [number, number, number, number] | null }
/** Verdicts of earlier drawings: while a text is typed, its letters come again and again. */
const VERDICTS = new Map<string, Verdict>();
const MAX_REMEMBERED = 2_000_000;
let remembered = 0;
const remember = (key: string, verdict: Verdict) => {
  VERDICTS.set(key, verdict);
  remembered += key.length;
  for (const old of VERDICTS.keys()) {
    if (remembered <= MAX_REMEMBERED) break;
    VERDICTS.delete(old);
    remembered -= old.length;
  }
};

export interface ShapeGuard {
  /** True if the outline, one of its parts or, with `holes`, one of its holes is a forbidden shape. */
  blocked(section: Section, holes?: boolean): boolean;
}

/** A guard for one drawing: two sig runes are only found together when both pass through the same guard. */
export function createShapeGuard(wasm: any): ShapeGuard {
  const { CrossSection } = wasm;
  const loopsOf = (s: Section): Loop[] => s.toPolygons() as Loop[];

  const normalize = (s: Section, angle = 0): Section | null => {
    const turned = angle ? s.rotate(angle) : s;
    const { min, max } = turned.bounds();
    const [w, h] = [max[0] - min[0], max[1] - min[1]];
    if (!(w > 1e-9 && h > 1e-9)) return null;
    return turned.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2]).scale([2 / w, 2 / h]);
  };
  const outerOf = (s: Section): Loop => loopsOf(s).reduce<Loop>((best, loop) => (signedArea(loop) > signedArea(best) ? loop : best), []);
  // Every test of a region turns it along the same edges, which are found once
  const angles = new WeakMap<Section, number[]>();
  const anglesOf = (region: Section): number[] => {
    let found = angles.get(region);
    if (!found) {
      const { min, max } = region.bounds();
      found = edgeAngles(outerOf(region), Math.max(max[0] - min[0], max[1] - min[1]));
      angles.set(region, found);
    }
    return found;
  };
  const orientations = (s: Section) => (outerOf(s).length < 3 ? [0] : [0, ...anglesOf(s).map((a) => -a)]);

  // References with curves, built once per guard because the shapes of the library belong to one scope
  let silhouettes: Array<{ shape: Section; area: number; loops: Loop[] }> | null = null;
  const silhouetteReferences = () => silhouettes ??= [0.24, 0.33, 0.42].flatMap((stem) => [0.37, 0.44, 0.54].map((lobe) => {
    const shaft = CrossSection.hull([CrossSection.circle(stem, 52).translate([0, -0.54]), CrossSection.circle(stem, 52).translate([0, 0.85])]);
    const lobes = [-1, 1].map((side) => CrossSection.circle(lobe, 52).translate([side * lobe * 0.93, -0.65]));
    const shape = normalize(CrossSection.union([shaft, ...lobes]))!;
    return { shape, area: shape.area(), loops: loopsOf(shape.simplify(0.002)) };
  }));
  let runes: Array<{ shape: Section; area: number; loops: Loop[] }> | null = null;
  const runeReferences = () => runes ??= [-0.55, -0.25, 0.05].flatMap((top) => [0.1, 0.22].flatMap((arm) => {
    const outline: Loop = [[top, 1], [top + 0.8, 1], [0.15, arm], [0.85, arm], [-0.45, -1], [-0.85, -1], [-0.15, -arm * 0.4], [-0.95, -arm * 0.4]];
    const shape = normalize(CrossSection.nonZero([outline]))!;
    const mirrored = shape.mirror([1, 0]);
    return [shape, mirrored].map((s) => ({ shape: s, area: s.area(), loops: loopsOf(s) }));
  }));

  // The references of the hooked cross are boxes, so its areas are counted directly on the outlines
  const hookedCross = (region: Section, loops: Loop[]): boolean => {
    const { min, max } = region.bounds();
    const [w, h] = [max[0] - min[0], max[1] - min[1]];
    const length = Math.max(w, h);
    if (Math.min(w, h) <= 0 || Math.min(w, h) < length * 0.44) return false;
    const outer = outerOf(region);
    if (simplifyRing(outer, length * 0.014, 12).length < 12) return false;
    if (signedArea(outer) > CrossSection.hull([region]).area() * 0.88 || region.area() < w * h * 0.11) return false;
    for (const bearing of anglesOf(region)) {
      const flat = turnLoops(loops, -bearing);
      const [x0, y0, x1, y1] = boundsOf(flat);
      if (Math.min(x1 - x0, y1 - y0) < 0.45 * Math.max(x1 - x0, y1 - y0)) continue;
      const normalized = squareLoops(flat, [x0, y0, x1, y1]);
      for (const probe of [normalized, mirrorLoops(normalized)]) {
        const area = loopsArea(probe);
        for (const reference of CROSSES) {
          if (Math.min(reference.area, area) < Math.max(reference.area, area) * 0.71) continue;
          if (reference.hooks.some((hook) => areaInBox(probe, hook) < 0.48 * boxArea(hook))) continue;
          const common = reference.cells.reduce((sum, cell) => sum + areaInBox(probe, cell), 0);
          if (common >= 0.78 * (area + reference.area - common)) return true;
        }
      }
    }
    return false;
  };

  const explicitContour = (region: Section, loops: Loop[]): boolean => {
    if (loops.length !== 1) return false;
    const hull = CrossSection.hull([region]).area();
    const area = region.area();
    if (area < hull * 0.62 || area > hull * 0.91) return false;
    for (const bearing of orientations(region)) {
      for (const direction of [bearing, bearing + 90]) {
        const flat = region.rotate(direction);
        const { min, max } = flat.bounds();
        const [w, h] = [max[0] - min[0], max[1] - min[1]];
        if (h < w * 0.95 || h > w * 3.35) continue;
        const probe = normalize(flat);
        if (!probe) continue;
        for (const view of [probe, probe.mirror([0, 1])]) {
          const viewArea = view.area();
          const viewLoops = loopsOf(view.simplify(0.002));
          for (const reference of silhouetteReferences()) {
            if (Math.min(reference.area, viewArea) < Math.max(reference.area, viewArea) * 0.945) continue;
            if (!closeTogether(viewLoops, reference.loops, 0.13)) continue;
            const common = view.intersect(reference.shape).area();
            if (common >= 0.945 * (reference.area + viewArea - common)) return true;
          }
        }
      }
    }
    return false;
  };

  /** Centre, span and area of a region that looks like one sig rune. */
  const runeOf = (region: Section, loops: Loop[]): [number, number, number, number] | null => {
    if (loops.length !== 1) return null;
    const area = region.area();
    const hull = CrossSection.hull([region]).area();
    if (area <= 0 || area < hull * 0.16 || area > hull * 0.78) return null;
    const { min, max } = region.bounds();
    const span = Math.max(max[0] - min[0], max[1] - min[1]);
    if (span <= 0 || simplifyRing(loops[0]!, span * 0.025, 5).length < 5) return null;
    for (const bearing of orientations(region)) {
      const flat = region.rotate(bearing);
      const b = flat.bounds();
      const [w, h] = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
      if (w <= 0 || h <= 0 || h < w * 1.15) continue;
      const probe = normalize(flat);
      if (!probe) continue;
      const probeArea = probe.area();
      const probeLoops = loopsOf(probe.simplify(0.002));
      for (const reference of runeReferences()) {
        if (Math.min(reference.area, probeArea) < Math.max(reference.area, probeArea) * 0.64) continue;
        if (!closeTogether(probeLoops, reference.loops, 0.34)) continue;
        const common = probe.intersect(reference.shape).area();
        if (common >= 0.68 * (reference.area + probeArea - common)) {
          // Centre of the area, as the Keychain Forge measured the distance between two runes
          const [cx, cy] = loops[0]!.reduce<Pt>((c, [x, y], i, l) => {
            const [px, py] = l[(i || l.length) - 1]!;
            const cross = px * y - py * x;
            return [c[0] + (px + x) * cross, c[1] + (py + y) * cross];
          }, [0, 0]).map((v) => v / (6 * signedArea(loops[0]!))) as Pt;
          return [cx, cy, span, area];
        }
      }
    }
    return null;
  };

  const foundRunes: Array<[number, number, number, number]> = [];

  const region = (shape: Section): boolean => {
    const loops = loopsOf(shape);
    if (!loops.length) return false;
    const [x0, y0] = boundsOf(loops);
    const key = loops.map((l) => l.map(([x, y]) => `${Math.round((x - x0) * 1e4)},${Math.round((y - y0) * 1e4)}`).join(" ")).join("|");
    let verdict = VERDICTS.get(key);
    if (!verdict) {
      const blocked = hookedCross(shape, loops) || explicitContour(shape, loops);
      const rune = blocked ? null : runeOf(shape, loops);
      verdict = { blocked, rune: rune && [rune[0] - x0, rune[1] - y0, rune[2], rune[3]] };
      remember(key, verdict);
    }
    if (verdict.blocked) return true;
    if (!verdict.rune) return false;
    // A copy is no new shape, but it can be the second of two runes
    const [cx, cy, span, area] = [verdict.rune[0] + x0, verdict.rune[1] + y0, verdict.rune[2], verdict.rune[3]];
    const rune: [number, number, number, number] = [cx, cy, span, area];
    const pair = foundRunes.some(([ox, oy, otherSpan, otherArea]) => {
      const distance = Math.hypot(cx - ox, cy - oy);
      const wider = Math.max(span, otherSpan);
      return distance > 0.15 * wider && distance <= 2.6 * wider && Math.min(area, otherArea) >= 0.65 * Math.max(area, otherArea);
    });
    foundRunes.push(rune);
    return pair;
  };

  return {
    blocked(section, holes = false) {
      if (section.area() < 1e-6) return false;
      for (const piece of section.decompose()) {
        const loops = loopsOf(piece);
        if (region(piece)) return true;
        if (holes) {
          for (const hole of loops.filter((loop) => signedArea(loop) < 0)) {
            if (region(CrossSection.nonZero([hole]))) return true;
          }
        }
      }
      return false;
    },
  };
}
