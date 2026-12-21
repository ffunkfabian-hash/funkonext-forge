import type { Cord, Vec3 } from "./types.js";

export const maxTailPoints = 12;

/** A laid tail: 2 to 12 finite points within reach of its anchor. */
export function validTailShape(points: unknown): points is Vec3[] {
  return Array.isArray(points) && points.length >= 2 && points.length <= maxTailPoints &&
    points.every((point) => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite) && Math.hypot(...(point as number[])) <= 80);
}

/** The loose end of a cord: the points from where it leaves the braid up to its tip, the anchor first. */
export function looseTail(cord: Cord, index: number) {
  const fromStart = cord.second !== undefined && cord.index === index;
  const count = cord.tailSizes?.[index] ?? 2;
  const points = fromStart ? cord.points.slice(0, count + 1).reverse() : cord.points.slice(-count - 1);
  return { fromStart, count, points };
}

export function replaceTail(cord: Cord, index: number, points: Vec3[]): Cord {
  const { fromStart, count } = looseTail(cord, index);
  const extra = points.length - count - 1;
  const route = fromStart ? [...points].reverse().concat(cord.points.slice(count + 1)) :
    cord.points.slice(0, -count - 1).concat(points);
  return {
    ...cord, points: route, join: fromStart ? cord.join! + extra : cord.join!,
    tailSizes: { ...cord.tailSizes, [index]: points.length - 1 },
  };
}

export function tailOffsets(cord: Cord, index: number): Vec3[] {
  const { points: [anchor, ...points] } = looseTail(cord, index);
  return points.map((point) => point.map((value, axis) => value - anchor![axis]!) as Vec3);
}

export function shapeCords(cords: Cord[], laid: Record<number, Vec3[]>): Cord[] {
  if (!laid || !Object.keys(laid).length) return cords;
  return cords.map((original) => {
    let cord = original;
    for (const index of [cord.index, cord.second]) {
      if (index === undefined || !laid[index]) continue;
      const { points: [anchor] } = looseTail(cord, index);
      cord = replaceTail(cord, index, [anchor!, ...laid[index].map((point) => point.map((value, axis) => value + anchor![axis]!) as Vec3)]);
    }
    return cord;
  });
}

/** Moves the tip (or a bend) of a loose end towards `destination`; the reach is limited. */
export function shapeTail(cord: Cord, index: number, destination: Vec3, bend: { at: number; insert?: boolean } | null = null): Cord {
  const { points } = looseTail(cord, index);
  const anchor = points[0]!;
  const delta = destination.map((value, axis) => value - anchor[axis]!) as Vec3;
  const scale = Math.min(1, 79 / (Math.hypot(...delta) || 1));
  const snapped = anchor.map((value, axis) => value + scale * delta[axis]!) as Vec3;
  // Give an unshaped tail a smooth bend. Explicit bends are left where they were placed.
  if (!bend && !cord.tailSizes?.[index]) points[1] = points[1]!.map((value, axis) => value + 0.34 * (snapped[axis]! - points[2]![axis]!)) as Vec3;
  if (bend?.insert) points.splice(bend.at, 0, snapped);
  else points[bend?.at ?? points.length - 1] = snapped;
  return replaceTail(cord, index, points);
}
