import { CatmullRomCurve3, Vector3 } from "three";
import { foldTwoCords } from "./two.js";
import type { Cord, CordScene, Vec3 } from "./types.js";

/** Cords at a time 0 to 1 between two scenes. */
export type CordMovement = (t: number) => Cord[];

const curveFor = (points: Vec3[]) => new CatmullRomCurve3(points.map((point) => new Vector3(...point)), false, "centripetal");
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const ease = (t: number) => {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
};
const samples = (points: Vec3[], count: number) => curveFor(points).getSpacedPoints(count).map((point) => point.toArray() as Vec3);
const blend = (from: Vec3, to: Vec3, t: number) => from.map((value, i) => mix(value, to[i]!, t)) as Vec3;

function braidMotion(before: CordScene, after: CordScene): CordMovement {
  const paths = after.cords.map((cord) => {
    const { anchor, direction, axis } = after.activeCords![cord.index]!;
    const from = before.cords[cord.index]!.points;
    return {
      cord, direction: direction!, axis, prefix: from.slice(0, anchor),
      from: samples(from.slice(anchor), 20), to: samples(cord.points.slice(anchor), 20),
    };
  });
  return (t) => {
    const sideways = ease((t - 0.24) / 0.54);
    const advance = ease(t);
    const lift = ease(t / 0.27) * (1 - ease((t - 0.69) / 0.31));
    return paths.map(({ cord, direction, axis, prefix, from, to }) => {
      const points = from.map(([x, y, z], i): Vec3 => {
        const [tx, ty, tz] = to[i]!;
        const local = ease(i / 7);
        const offset = direction * 3.35 * lift * local;
        return [mix(x, tx, sideways) + (axis === "depth" ? offset : 0), mix(y, ty, advance), mix(z, tz, sideways) + (axis === "depth" ? 0 : offset)];
      });
      return { ...cord, points: [...prefix, ...points] };
    });
  };
}

function branches(cord: Cord): [Vec3[], Vec3[]] {
  return [cord.points.slice(0, cord.join! + 1).reverse(), cord.points.slice(cord.join)];
}

function joinedCord(template: Cord, [a, b]: Vec3[][]): Cord {
  return { ...template, join: a!.length - 1, points: [...a!.slice().reverse(), ...b!.slice(1)] };
}

// Keep corresponding parts of the loose and tight loop aligned. The two
// front crossings and the turn behind the core remain in the same order.
const closeLandmarks = [[0, 1, 2, 3, 5, 6, 7, 9, 10], [0, 1, 2, 3, 5, 7, 8, 9, 10, 11, 12, 14, 15]];

function tightenPath(from: Vec3[], to: Vec3[], part: number): Array<[Vec3, Vec3]> {
  const open = curveFor(from), tight = curveFor(to);
  const landmarks = closeLandmarks[part]!;
  return from.flatMap((_, i): Array<[Vec3, Vec3]> => {
    if (i === from.length - 1) return [[from[i]!, to.at(-1)!]];
    return [0, 1 / 3, 2 / 3].map((sub): [Vec3, Vec3] => {
      const a = open.getPoint((i + sub) / (from.length - 1));
      const b = tight.getPoint(mix(landmarks[i]!, landmarks[i + 1]!, sub) / (to.length - 1));
      return [a.toArray() as Vec3, b.toArray() as Vec3];
    });
  });
}

function threadPath(from: Vec3[], to: Vec3[]) {
  const route = curveFor(to);
  const take = 28;
  const startFraction = route.getLengths((to.length - 1) * 6);
  const start = startFraction[6]! / startFraction.at(-1)!;
  const approach = samples(from, take);
  const startPoints = Array.from({ length: take + 1 }, (_, i) => route.getPointAt((start * i) / take).toArray() as Vec3);
  return (t: number): Vec3[] => {
    if (t < 0.24) return approach.map((point, i) => blend(point, startPoints[i]!, ease(t / 0.24)));
    const distance = mix(start, 1, ease((t - 0.24) / 0.76));
    return Array.from({ length: take + 1 }, (_, i) => route.getPointAt((distance * i) / take).toArray() as Vec3);
  };
}

function coreMotion(before: CordScene, after: CordScene) {
  const a = before.cords.find((cord) => cord.core)!, b = after.cords.find((cord) => cord.core)!;
  const ends = (cord: Cord): [Vec3[], Vec3[], Vec3[]] => {
    const first = cord.points.findIndex((point) => point[1] > -0.5);
    const last = cord.points.findLastIndex((point) => point[1] > -0.5);
    return [samples(cord.points.slice(0, first + 1), 18), cord.points.slice(first + 1, last), samples(cord.points.slice(last), 18)];
  };
  const [fromLeft, , fromRight] = ends(a), [toLeft, collar, toRight] = ends(b);
  return (t: number): Cord => ({
    ...b, points: [...fromLeft.map((point, i) => blend(point, toLeft[i]!, t)), ...collar,
      ...fromRight.map((point, i) => blend(point, toRight[i]!, t))],
  });
}

function knotMotion(before: CordScene, after: CordScene): CordMovement {
  const separate = after.layout === "separate";
  const pathsOf = (scene: CordScene) => (separate ? scene.cords.map((cord) => cord.points) : branches(scene.cords[0]!));
  const from = pathsOf(before), to = pathsOf(after);
  const mode = after.move;
  const core = separate ? null : coreMotion(before, after);
  const paths = to.map((points, index): ((t: number) => Vec3[]) => {
    const { anchor, part, shape } = after.activeCords![index]!;
    const prefix = points.slice(0, anchor);
    if (mode === "thread") {
      if (part === 0) return () => points;
      const lead = threadPath(from[index]!.slice(anchor), points.slice(anchor));
      return (t) => [...prefix, ...lead(t)];
    }
    if (mode === "tighten") {
      const loose = before.activeCords![index]!.shape!;
      const landmarks = tightenPath(loose, shape!, part!);
      const tail = points.slice(anchor + shape!.length);
      return (t) => {
        const body = landmarks.map(([a, b]) => blend(a, b, ease(t)));
        const end = body.at(-1)!, tight = shape!.at(-1)!;
        const extra = ease((t - 0.42) / 0.58);
        const slack = extra > 0.005 ? tail.map((point) => point.map((value, i) => end[i]! + (value - tight[i]!) * extra) as Vec3) : [];
        return [...prefix, ...body, ...slack];
      };
    }
    const a = samples(from[index]!.slice(anchor), 25), b = samples(points.slice(anchor), 25);
    return (t) => [...prefix, ...a.map((point, i): Vec3 => {
      const [x, y, z] = blend(point, b[i]!, ease(t));
      const rise = part === 0 ? 2.45 * Math.sin(Math.PI * t) * ease(i / 7) : 0;
      return [x, y, z + rise];
    })];
  });
  if (separate) return (t) => after.cords.map((cord, index) => ({ ...cord, points: paths[index]!(t) }));
  return (t) => [joinedCord(after.cords[0]!, paths.map((path) => path(t))), core!(ease(t))];
}

const half = (points: Vec3[]) => points.slice(0, Math.floor(points.length / 2) + 1);
const doubleBack = (points: Vec3[]): Vec3[] => [...points, ...points.slice(0, -1).reverse().map(([x, y, z]): Vec3 => [-x, y, z])];
const blendPath = (from: Vec3[], to: Vec3[], t: number) => from.map((point, i) => blend(point, to[i]!, ease(t)));
function matchLandmarks(points: Vec3[], indices: number[]): Vec3[] {
  const curve = curveFor(points);
  return indices.map((index) => curve.getPoint(index / (points.length - 1)).toArray() as Vec3);
}

function stopperMotion(before: CordScene, after: CordScene): CordMovement {
  const paths = after.cords.map((cord, index) => ({
    cord, from: samples(before.cords[index]!.points, 48), to: samples(cord.points, 48),
  }));
  const midpoint = paths.map(({ from, to }) => blend(from.at(-1)!, to.at(-1)!, 0.5))
    .reduce((a, b) => a.map((value, i) => (value + b[i]!) / 2) as Vec3);
  const shift = [-1, -11, 1].map((value, i) => value - midpoint[i]!);
  return (t) => paths.map(({ cord, from, to }) => {
    const path = blendPath(from, to, t);
    if (after.move !== "overhand-thread") return { ...cord, points: path };
    // Swing the working ends through the opening while the standing ends stay put.
    const travel = Math.sin(Math.PI * t) ** 2;
    return {
      ...cord, points: path.map((point, i) => point.map((value, axis) =>
        value + shift[axis]! * travel * ease((i - 34) / 14)) as Vec3),
    };
  });
}

function mountMotion(before: CordScene, after: CordScene): CordMovement {
  const from = half(before.cords[0]!.points), to = half(after.cords[0]!.points);
  let poses: Vec3[][];
  if (after.attachment === 1) {
    // Lift the bight behind the ring, feed it through the clear opening,
    // then lower it on the front without sweeping across the wire.
    const lifted: Vec3[] = [...to.slice(0, 5), [-2.15, 13.55, 1.3], [-2.8, 14.4, 3.8], [-2.8, 16, 5.15],
      [-2.7, 17.4, 5.6], [-1.42, 18.55, 5.8], [0, 18.8, 5.9]];
    const behind = lifted.map(([x, y, z], i): Vec3 => [x, y, i < 4 ? z : -4.1]);
    poses = [samples(from, to.length - 1), behind, lifted, to];
  } else if (after.attachment === 2) {
    const raised: Vec3[] = [
      [-2.1, 0.87, 3.75], [-2.07, 1.7, 2.85], [-2.04, 2.45, 1.65], [-2.04, 3.9, 0.05],
      [-2.05, 5.65, -1.65], [-2.04, 6.9, -2.6], ...to.slice(6),
    ];
    const through: Vec3[] = [[-2.3, 0.25, 8.6], [-2.2, 0.56, 8.3], [-1.85, 1, 8.2], ...to.slice(3)];
    poses = [matchLandmarks(from, [0, 0.45, 0.9, 1.35, 1.8, 2.15, 2.7, 3, 3.86, 5, 6, 7, 8, 8.5, 9, 10]), raised, through, to];
  } else {
    const landmarks = [0, 0.28, 0.52, 0.78, 1.08, 1.8, 2.7, 3.8, 4.35, 4.7, 5.1, 5.7, 6.6, 6.9, 7.2, 7.5, 7.8, 8.05,
      8.35, 8.62, 8.9, 9.12, 9.38, 9.63, 9.85, 10.05, 10.23, 10.42, 10.7, 11.1, 11.65, 12.25, 13.4, 15];
    poses = [matchLandmarks(from, landmarks), to];
  }
  return (t) => {
    const local = t * (poses.length - 1);
    const index = Math.min(poses.length - 2, Math.floor(local));
    const points = doubleBack(blendPath(poses[index]!, poses[index + 1]!, local - index));
    return [{ ...after.cords[0]!, points }];
  };
}

function addWorkingCord(before: CordScene, after: CordScene): CordMovement {
  const cord = after.cords[0]!, core = coreMotion(before, after);
  return (t) => {
    const distance = 63 * (1 - ease(t / 0.74)), depth = 8 * (1 - ease((t - 0.57) / 0.43));
    const points = cord.points.map(([x, y, z]): Vec3 => [x + distance, y, z - depth]);
    return [{ ...cord, points }, core(ease(t))];
  };
}

/** The movement from one scene to the next, or null if there is none to show. */
export function cordMovement(before: CordScene | null | undefined, after: CordScene): CordMovement | null {
  if (!before || before.freeShape || after.freeShape || before.fixture.type !== after.fixture.type) return null;
  if (after.attachment === 4 && before.attachment === 3) {
    const moving = addWorkingCord(before, after);
    return (t) => (t >= 1 ? after.cords : moving(t));
  }
  let moving: CordMovement;
  if ([1, 2, 3].includes(after.attachment!) && before.attachment === after.attachment! - 1) moving = mountMotion(before, after);
  else if (after.flat && before.flat && after.move) {
    const flat = braidMotion(before.flat, after.flat);
    moving = (t) => foldTwoCords(flat(t), after.layout === "round");
  } else if ((after.layout === "overhand" || before.layout === "reef" || after.layout === "reef") && after.move) moving = stopperMotion(before, after);
  else if (after.move) moving = after.move === "cross" ? braidMotion(before, after) : knotMotion(before, after);
  else return null;
  return (t) => (t <= 0 ? before.cords : t >= 1 ? after.cords : moving(t));
}
