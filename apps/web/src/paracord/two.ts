import { CatmullRomCurve3, Vector3 } from "three";
import { benchClamp, splitRing } from "./anchors.js";
import type { Cord, CordPattern, CordScene, CordState, Vec3 } from "./types.js";

export const doubledNames = ["A1", "A2", "B1", "B2"];
export const bandIndex = (pattern: CordPattern, index: number) => (pattern.folded ? Math.floor(index / 2) : index);
export const ringFixture = { type: "ring" as const, ...splitRing };
/** Positions [x, z] of the four ends around a round braid: back, right, front, left. */
export const roundPositions: ReadonlyArray<readonly [number, number]> = [[0, -3.65], [3.65, 0], [0, 3.65], [-3.65, 0]];

function ringBight(a: Vec3, b: Vec3, side: number): Vec3[] {
  const center = side * 2.88;
  const route = Array.from({ length: 15 }, (_, i): Vec3 => {
    const t = i / 14, angle = ((215 - 260 * t) * Math.PI) / 180;
    const x = center + 1.12 * (t * 2 - 1);
    const underside = 17.4 - Math.sqrt(7.6 ** 2 - x * x);
    const across = Math.cos(angle);
    return [x, underside + 1.91 * Math.sin(angle), 1.91 * across + 0.71 * Math.tanh(4 * across)];
  });
  return [[(a[0] + center - 1.12) / 2, 4.4, (a[2] - 1.62) / 2], ...route, [(b[0] + center + 1.12) / 2, 4.4, (b[2] + 1.62) / 2]];
}

/** Joins four flat strands to two cords that loop around the ring. */
export function foldTwoCords(arms: Cord[], round: boolean): Cord[] {
  return [0, 1].map((band) => {
    const left = arms[band * 2]!, right = arms[band * 2 + 1]!;
    const side = (band === 0 ? -1 : 1) * (round ? -1 : 1);
    const bight = round && band === 1
      ? ringBight(right.points[0]!, left.points[0]!, side).reverse()
      : ringBight(left.points[0]!, right.points[0]!, side);
    return {
      index: left.index, second: right.index, colorIndex: band, secondColorIndex: band,
      join: left.points.length + Math.floor(bight.length / 2),
      points: [...left.points.slice().reverse(), ...bight, ...right.points],
    };
  });
}

export function foldedScene(flat: CordScene): CordScene {
  return { ...flat, fixture: ringFixture, flat, cords: foldTwoCords(flat.cords, flat.layout === "round") };
}

// Each cord doubles back through the other bight and exits the same side.
const reefBights: Vec3[][] = [
  [[-7, 9.45, 0], [-7, 1, 0], [-5.7, -4.75, 0], [-4.7, -6, 0], [-3.3, -6.42, 0],
    [-1.4, -6.7, 0], [0.65, -6.63, 0.65], [2.65, -6.52, 2.1], [3.6, -7.45, 2.35], [4.16, -8.7, 0.2],
    [3.65, -10.65, -2.36], [2.66, -11.5, -2.1], [0.65, -11.44, -0.65], [-1.4, -11.3, 0], [-3.3, -11.58, 0],
    [-4.7, -12, 0], [-6.2, -14, 0], [-9, -19.5, 0], [-15, -24.3, 0]],
  [[7, 9.45, 0], [7, 1, 0], [5.7, -4.5, 0], [4.75, -5.8, 0], [3.2, -6.52, -0.72], [2.4, -6.3, -1.05],
    [0.5, -4.5, -0.8], [-1.5, -4.48, 0.35], [-2.8, -5.7, 2.1], [-3.75, -7, 2.35], [-4.25, -8.9, 0.05],
    [-3.98, -10.75, -2.36], [-2.8, -12.3, -2.1], [-1.5, -13.53, -0.35], [0.5, -13.53, 0.8],
    [2.4, -11.7, 1.05], [3.2, -11.48, 0.72], [4.75, -12.2, 0], [6.2, -14, 0], [9, -19.5, 0], [15, -24.3, 0]],
];

export function reefScene(state: CordState, compact: number): CordScene {
  const reflection = state.rows[0]!.side === "left" ? 1 : -1;
  const slack = 1 - compact;
  const cords = reefBights.map((points, index): Cord => ({
    index: reflection === 1 ? index : 1 - index,
    points: points.map(([x, y, z]): Vec3 => [
      reflection * x * (1 + 0.18 * slack * Math.max(0, 1 - Math.abs(y + 9) / 12)),
      y < 0 ? y * (1 + 0.19 * slack) : y, z,
    ]),
  })).sort((a, b) => a.index - b.index);
  return { cords, tracer: cords[0]!.points.slice(3, 14), fixture: benchClamp, move: state.last?.kind, layout: "reef" };
}

function stopper(stage: number, compact: number): Vec3[] {
  if (!stage) return [[0, 9.45, 0], [0, 1, 0], [0, -9, 0], [0, -20, 0]];
  if (stage === 1) return [[6, 9.45, 0], [4, 2, 0], [3, -5, 1.4], [0, -6, 2.4], [-5, -8, 2], [-5.7, -13, 1],
    [-2.5, -17, 0], [3, -16, -0.6], [5, -11, -1.7], [4, -7, -2.1], [7, -9, -3], [8, -18, -2]];
  const width = stage === 3 ? 5.35 - 0.35 * compact : 5.75;
  const depth = stage === 3 ? 5 - 0.3 * compact : 5.2;
  const close = Array.from({ length: 59 }, (_, i): Vec3 => {
    const t = 0.245 + ((Math.PI * 2 - 0.48) * i) / 58;
    const r = width + 2.75 * Math.cos(3 * t);
    return [r * Math.cos(2 * t), -11 + r * Math.sin(2 * t), depth * Math.sin(3 * t)];
  });
  const [firstX, firstY, firstZ] = close[0]!, [lastX, lastY, lastZ] = close.at(-1)!;
  return [[firstX + 3, 9.45, 0], [firstX + 2, 1.5, firstZ * 0.64],
    [firstX + 0.8, firstY + 2.6, firstZ], ...close, [lastX + 0.9, lastY - 2.5, lastZ], [lastX + 3, -25, lastZ - 0.2]];
}

export function overhandScene(state: CordState, compact: number): CordScene {
  const stage = state.pending?.phase ?? (state.rows.length ? 3 : 0);
  const path = stopper(stage, compact);
  const curve = new CatmullRomCurve3(path.map((point) => new Vector3(...point)), false, "centripetal");
  const divisions = 85, angle = stage < 2 ? 2.45 : 1.16;
  const { normals, binormals } = curve.computeFrenetFrames(divisions, false);
  const points = curve.getSpacedPoints(divisions);
  // Carry the pair along the bend with constant separation through each turn.
  const cords = [0, 1].map((index): Cord => {
    const side = (index === 0 ? -1 : 1) * 1.12;
    return {
      index,
      points: points.map((point, i) => point.clone()
        .addScaledVector(normals[i]!, side * Math.cos(angle))
        .addScaledVector(binormals[i]!, side * Math.sin(angle)).toArray() as Vec3),
    };
  });
  return { cords, tracer: stage ? cords[0]!.points : null, fixture: benchClamp, move: state.last?.kind, layout: "overhand" };
}
