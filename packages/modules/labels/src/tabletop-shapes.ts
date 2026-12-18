/**
 * Shapes of the games module: figure silhouettes and the maths of polyhedral dice.
 * All silhouettes are drawn here from circles, boxes and polygons; none copies a known game figure.
 */

export type FigureKind =
  | "pawn"
  | "cone"
  | "cylinder"
  | "barrel"
  | "cube"
  | "castle"
  | "person"
  | "cat"
  | "dog"
  | "rabbit"
  | "duck"
  | "dino"
  | "house"
  | "ship"
  | "tree"
  | "car"
  | "rocket"
  | "stack"
  | "drawn";

/** Turned pieces are set by height and foot diameter, flat silhouettes by height and depth. */
export const TURNED_FIGURES: readonly FigureKind[] = ["pawn", "cone", "cylinder", "barrel", "cube", "castle"];
/** Built by the user: stacked parts, or an outline drawn on the sheet. */
export const OWN_FIGURES: readonly FigureKind[] = ["stack", "drawn"];
export const FLAT_FIGURES: readonly FigureKind[] = [
  "person", "cat", "dog", "rabbit", "duck", "dino", "house", "ship", "tree", "car", "rocket",
];

type Pt = [number, number];

/** Outline and coloured details of a figure, 100 units tall, standing on y = 0. */
export function drawSilhouette(CrossSection: any, kind: FigureKind): { outline: any; details: any | null } {
  const circle = (x: number, y: number, r: number) => CrossSection.circle(r, 40).translate([x, y]);
  const ellipse = (x: number, y: number, rx: number, ry: number) => CrossSection.circle(1, 48).scale([rx, ry]).translate([x, y]);
  const box = (x0: number, y0: number, x1: number, y1: number) => CrossSection.square([x1 - x0, y1 - y0], false).translate([x0, y0]);
  const poly = (...pts: Pt[]) => CrossSection.evenOdd([pts]);
  const union = (...cs: any[]) => CrossSection.union(cs);
  /** Rounds outer corners by r without changing straight edges. */
  const soften = (cs: any, r: number) => cs.offset(-r, "Round", 2, 32).offset(r, "Round", 2, 32);
  const blob = (...cs: any[]) => CrossSection.hull(cs);

  switch (kind) {
    case "person": {
      // Bell-shaped cloak with a round head, no arms or legs
      const body = blob(circle(-17, 52, 9), circle(17, 52, 9), box(-30, 0, 30, 6));
      return {
        outline: union(soften(body, 3), circle(0, 79, 21), box(-12, 50, 12, 70)),
        details: union(box(-21, 55, 21, 62).intersect(body), circle(0, 40, 4), circle(0, 25, 4)),
      };
    }
    case "cat": {
      const outline = union(
        blob(circle(6, 34, 20), circle(-2, 60, 9), box(-16, 0, 28, 5)),
        circle(-4, 70, 19),
        poly([-22, 73], [-21, 100], [-6, 86]),
        poly([14, 73], [13, 100], [-2, 86]),
        blob(circle(32, 8, 8), circle(44, 12, 7)),
        blob(circle(44, 12, 7), circle(50, 34, 6)),
        box(-16, 0, 44, 5)
      );
      return { outline, details: union(circle(-11, 71, 3.4), circle(4, 71, 3.4), poly([-7, 64], [0, 64], [-3.5, 59.5])) };
    }
    case "dog": {
      const outline = union(
        blob(circle(-26, 48, 15), circle(26, 48, 14)),
        box(-38, 0, -24, 48),
        box(24, 0, 38, 48),
        blob(circle(-30, 52, 12), circle(-38, 78, 13)),
        blob(circle(-40, 80, 14), circle(-60, 74, 8)),
        poly([-41, 88], [-32, 100], [-24, 98], [-24, 74]),
        blob(circle(35, 54, 6), circle(50, 78, 5))
      );
      return { outline, details: union(circle(-45, 83, 3.4), circle(-66, 76, 3.6), box(-43, 58, -21, 64).intersect(outline)) };
    }
    case "rabbit": {
      const outline = union(
        blob(circle(4, 24, 20), circle(-6, 44, 9), box(-20, 0, 24, 5)),
        circle(-8, 54, 16),
        blob(circle(-15, 62, 6), circle(-19, 92, 8)),
        blob(circle(-2, 62, 6), circle(4, 91, 8)),
        circle(27, 16, 9)
      );
      return {
        outline,
        details: union(circle(-14, 56, 3.2), blob(circle(-16.5, 74, 2.2), circle(-18.5, 90, 3)), blob(circle(0.5, 74, 2.2), circle(3.5, 89, 3))),
      };
    }
    case "duck": {
      const outline = union(
        blob(ellipse(8, 28, 44, 26), box(-22, 0, 36, 4)),
        poly([38, 34], [64, 58], [44, 16]),
        blob(circle(-20, 46, 14), circle(-20, 76, 18)),
        circle(-20, 80, 20),
        blob(circle(-37, 76, 6), ellipse(-54, 74, 6, 4.5))
      );
      return {
        outline,
        details: union(circle(-26, 84, 3.6), blob(circle(-42, 75, 4), ellipse(-54, 74, 6, 4.5)), blob(ellipse(12, 34, 16, 8), circle(36, 40, 4))),
      };
    }
    case "dino": {
      const outline = union(
        blob(ellipse(4, 40, 30, 22), circle(-14, 50, 14)),
        blob(circle(-16, 52, 13), circle(-30, 82, 10)),
        blob(circle(-32, 86, 13.5), circle(-54, 82, 9)),
        blob(circle(24, 36, 14), circle(52, 16, 8)),
        blob(circle(52, 16, 8), circle(74, 12, 5)),
        box(-18, 0, -2, 36),
        box(10, 0, 26, 36)
      );
      return {
        outline,
        details: union(circle(-38, 89, 3.4), circle(0, 48, 5), circle(16, 44, 4), circle(30, 34, 3.4)),
      };
    }
    case "house": {
      const outline = union(box(-36, 0, 36, 56), poly([-46, 52], [46, 52], [0, 100]), box(20, 60, 32, 94));
      return {
        outline,
        details: union(
          box(-28, 0, -10, 32), box(4, 18, 26, 38),
          poly([-38, 55], [38, 55], [0, 94]).subtract(poly([-28, 59], [28, 59], [0, 88]))
        ),
      };
    }
    case "ship": {
      const outline = union(
        poly([-50, 32], [52, 32], [36, 0], [-34, 0]),
        box(-4, 28, 4, 100),
        poly([2, 98], [2, 40], [46, 40]),
        poly([-2, 92], [-2, 40], [-36, 40]),
        box(-30, 30, 36, 42)
      );
      return { outline, details: union(circle(-20, 17, 5), circle(0, 17, 5), circle(20, 17, 5), poly([8, 78], [8, 47], [32, 47])) };
    }
    case "tree": {
      const outline = union(
        box(-9, 0, 9, 28), box(-20, 0, 20, 6),
        poly([-40, 20], [40, 20], [0, 64]), poly([-33, 44], [33, 44], [0, 82]), poly([-25, 66], [25, 66], [0, 100])
      );
      return { outline, details: union(circle(-14, 29, 4), circle(13, 33, 4), circle(-6, 53, 4), circle(8, 71, 3.6)) };
    }
    case "car": {
      const outline = union(
        soften(box(-92, 18, 92, 58), 8),
        poly([-58, 54], [-40, 100], [34, 100], [62, 54]),
        circle(-52, 20, 20), circle(52, 20, 20)
      );
      return {
        outline,
        details: union(circle(-52, 20, 9), circle(52, 20, 9), poly([-44, 62], [-32, 90], [-6, 90], [-6, 62]), poly([6, 62], [6, 90], [28, 90], [46, 62])),
      };
    }
    default: {
      // rocket
      const outline = union(
        CrossSection.hull([box(-17, 12, 17, 50), ellipse(0, 62, 15, 34), circle(0, 95, 5)]).intersect(box(-60, 0, 60, 100)),
        poly([-14, 44], [-36, 18], [-36, 0], [-14, 14]),
        poly([14, 44], [36, 18], [36, 0], [14, 14]),
        box(-11, 0, 11, 16)
      );
      return { outline, details: union(circle(0, 60, 8.5), box(-13, 24, 13, 30)) };
    }
  }
}

/* ----------------------------------------------------------------------------
 * Polyhedral dice
 * -------------------------------------------------------------------------- */

export type DieKind = "d4" | "d6" | "d8" | "d10" | "d10p" | "d12" | "d20";
export type Vec3 = [number, number, number];

export const DIE_KINDS: readonly DieKind[] = ["d4", "d6", "d8", "d10", "d10p", "d12", "d20"];

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function faceNormals(kind: DieKind): Vec3[] {
  const phi = (1 + Math.sqrt(5)) / 2;
  const signs = [1, -1];
  if (kind === "d4") return ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] as Vec3[]).map(unit);
  if (kind === "d6") return [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
  const cubeCorners = signs.flatMap((x) => signs.flatMap((y) => signs.map((z): Vec3 => unit([x, y, z]))));
  if (kind === "d8") return cubeCorners;
  if (kind === "d10" || kind === "d10p") {
    const tilt = (46 * Math.PI) / 180;
    const upper = Array.from({ length: 5 }, (_, k): Vec3 => {
      const a = (k * 2 * Math.PI) / 5;
      return [Math.sin(tilt) * Math.cos(a), Math.sin(tilt) * Math.sin(a), Math.cos(tilt)];
    });
    return [...upper, ...upper.map((n): Vec3 => [-n[0], -n[1], -n[2]])];
  }
  const cyc = (a: number, b: number, c: number): Vec3[] => [unit([a, b, c]), unit([c, a, b]), unit([b, c, a])];
  if (kind === "d12") return signs.flatMap((s) => signs.flatMap((t) => cyc(0, s, t * phi)));
  return [...cubeCorners, ...signs.flatMap((s) => signs.flatMap((t) => cyc(0, s / phi, t * phi)))];
}

export interface DieFace {
  normal: Vec3;
  center: Vec3;
  corners: Vec3[];
  /** Radius of the largest circle around the centre that stays inside the face. */
  inRadius: number;
  value: number;
}

export interface DieShape {
  faces: DieFace[];
  vertices: Vec3[];
  circumRadius: number;
}

/** Values so that opposite faces add up to a constant and high numbers are spread evenly around every corner. */
function assignValues(kind: DieKind, normals: Vec3[], cornerFaces: number[][]): number[] {
  const n = normals.length;
  if (kind === "d4") return [1, 2, 3, 4];
  const first = kind === "d10" || kind === "d10p" ? 0 : 1;
  const sum = 2 * first + n - 1;
  const pairs: Array<[number, number]> = [];
  normals.forEach((a, i) => {
    const j = normals.findIndex((b) => dot(a, b) < -0.999);
    if (i < j) pairs.push([i, j]);
  });
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let best: number[] = [];
  let bestCost = Infinity;
  for (let round = 0; round < 1500; round++) {
    const low = Array.from({ length: n / 2 }, (_, k) => first + k);
    for (let i = low.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [low[i], low[j]] = [low[j]!, low[i]!];
    }
    const values = new Array<number>(n);
    pairs.forEach(([i, j], k) => {
      const flip = random() < 0.5;
      values[flip ? j : i] = low[k]!;
      values[flip ? i : j] = sum - low[k]!;
    });
    const cost = cornerFaces.reduce((acc, fs) => acc + (fs.reduce((s, f) => s + values[f]!, 0) - (fs.length * sum) / 2) ** 2, 0);
    if (cost < bestCost - 1e-9) {
      bestCost = cost;
      best = values;
    }
  }
  return best;
}

const unitShapes = new Map<DieKind, DieShape>();

/** Die with inradius 1, resting on the face with the lowest value (d4: on face 1). */
function unitDie(kind: DieKind): DieShape {
  const cached = unitShapes.get(kind);
  if (cached) return cached;
  let normals = faceNormals(kind);

  const cornersOf = (ns: Vec3[]): Vec3[] => {
    const out: Vec3[] = [];
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        for (let k = j + 1; k < ns.length; k++) {
          const c = cross(ns[j]!, ns[k]!);
          const det = dot(ns[i]!, c);
          if (Math.abs(det) < 1e-6) continue;
          const v = add(add(c, cross(ns[k]!, ns[i]!)), cross(ns[i]!, ns[j]!)).map((x) => x / det) as Vec3;
          if (ns.some((m) => dot(m, v) > 1 + 1e-6) || out.some((o) => Math.hypot(...add(o, v, -1)) < 1e-5)) continue;
          out.push(v);
        }
      }
    }
    return out;
  };
  const on = (n: Vec3, v: Vec3) => Math.abs(dot(n, v) - 1) < 1e-5;
  const values = assignValues(kind, normals, cornersOf(normals).map((v) => normals.flatMap((n, i) => (on(n, v) ? [i] : []))));

  // Turn the die so that its lowest face points down
  const down = normals[values.indexOf(Math.min(...values))]!;
  const z = [-down[0], -down[1], -down[2]] as Vec3;
  const x = unit(cross(Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], z));
  const y = cross(z, x);
  normals = normals.map((n): Vec3 => [dot(n, x), dot(n, y), dot(n, z)]);

  const vertices = cornersOf(normals);
  const faces = normals.map((normal, i): DieFace => {
    const raw = vertices.filter((v) => on(normal, v));
    const center = raw.reduce((a, v) => add(a, v, 1 / raw.length), [0, 0, 0] as Vec3);
    const u = unit(add(raw[0]!, center, -1));
    const w = cross(normal, u);
    const angle = (v: Vec3) => Math.atan2(dot(add(v, center, -1), w), dot(add(v, center, -1), u));
    const corners = [...raw].sort((a, b) => angle(a) - angle(b));
    const inRadius = Math.min(
      ...corners.map((a, k) => {
        const edge = unit(add(corners[(k + 1) % corners.length]!, a, -1));
        const d = add(center, a, -1);
        return Math.hypot(...add(d, edge, -dot(d, edge)));
      })
    );
    return { normal, center, corners, inRadius, value: values[i]! };
  });
  const shape = { faces, vertices, circumRadius: Math.max(...vertices.map((v) => Math.hypot(...v))) };
  unitShapes.set(kind, shape);
  return shape;
}

/** Die of the given size, centred on the origin: distance between opposite faces, for a d4 its height. */
export function dieShape(kind: DieKind, sizeMm: number): DieShape {
  const s = kind === "d4" ? sizeMm / 4 : sizeMm / 2;
  const shape = unitDie(kind);
  const scale = (v: Vec3): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
  return {
    vertices: shape.vertices.map(scale),
    circumRadius: shape.circumRadius * s,
    faces: shape.faces.map((f) => ({ ...f, center: scale(f.center), corners: f.corners.map(scale), inRadius: f.inRadius * s })),
  };
}

export interface DieLabel {
  text: string;
  /** Adds a line below, so that 6 and 9 cannot be confused. */
  underline: boolean;
  position: Vec3;
  up: Vec3;
  normal: Vec3;
  /** Half diagonal the label may take up. */
  reachMm: number;
}

export function dieLabels(kind: DieKind, sizeMm: number): DieLabel[] {
  const { faces } = dieShape(kind, sizeMm);
  if (kind === "d4") {
    // A d4 is read at its upper corner: every face carries the number of each of its three corners
    return faces.flatMap((f) =>
      f.corners.map((v): DieLabel => {
        const opposite = faces.find((o) => !o.corners.some((c) => Math.hypot(...add(c, v, -1)) < 1e-4))!;
        const up = unit(add(v, f.center, -1));
        return { text: String(opposite.value), underline: false, position: add(f.center, up, f.inRadius * 0.78), up, normal: f.normal, reachMm: f.inRadius * 0.46 };
      })
    );
  }
  const ambiguous = faces.length >= 10;
  return faces.map((f): DieLabel => {
    const text = kind === "d10p" ? (f.value === 0 ? "00" : String(f.value * 10)) : String(f.value);
    // d10: up is the pointed tip of the kite, i.e. its farthest corner
    const tip = [...f.corners].sort((a, b) => Math.hypot(...add(b, f.center, -1)) - Math.hypot(...add(a, f.center, -1)))[0]!;
    const toward = kind === "d6" ? add(f.corners[0]!, f.corners[1]!) .map((x) => x / 2) as Vec3 : tip;
    return {
      text,
      underline: ambiguous && (text === "6" || text === "9"),
      position: f.center,
      up: unit(add(toward, f.center, -1)),
      normal: f.normal,
      reachMm: f.inRadius * (kind === "d6" ? 0.72 : 0.84),
    };
  });
}

/** Column-major 4×4 matrix that puts a flat XY label onto a face, its top (+Z) pointing out of the die. */
export function labelMatrix(label: DieLabel): number[] {
  const x = cross(label.up, label.normal);
  return [...x, 0, ...label.up, 0, ...label.normal, 0, ...label.position, 1];
}
