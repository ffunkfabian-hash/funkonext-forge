/**
 * Holder in which a coin slides between two sprung rails. The coin snaps in behind two bumps and can be pulled out at
 * the front with one thumb. Taken over from the former Keychain Forge, with the same measures.
 */
import { SLIDE_GRIPS, type SlideGrip } from "@funkonext/contracts";
import { buildTextContoursMm, getCuratedVectorIcon } from "@funkonext/geometry";
import { closestPoints } from "./keychain-build.js";

export interface CoinSlideParameters {
  coinDiameterMm: number;
  coinThicknessMm: number;
  coinSideClearanceMm: number;
  coinTopClearanceMm: number;
  slideGrip: SlideGrip;
  ringMm: number;
  ringLengthMm: number;
}

const FLOOR = 1.6;
const WALL = 2.2;
const RING_WALL = 2.55;
const MOTIF_DEPTH = 0.44;

export function buildCoinSlideHolder(wasm: any, p: CoinSlideParameters): { holder: any; webMm: number } {
  const { Manifold, CrossSection } = wasm;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const disc = (r: number, x = 0, y = 0) => CrossSection.circle(r, 96).translate([x, y]);
  const rect = (x0: number, y0: number, x1: number, y1: number) => CrossSection.square([x1 - x0, y1 - y0]).translate([x0, y0]);
  const track = (r: number, right: number) => disc(r).add(rect(0, -r, right, r));

  const radius = p.coinDiameterMm / 2;
  const grip = SLIDE_GRIPS[p.slideGrip].mm;
  const track0 = radius + p.coinSideClearanceMm;
  const front = radius + 1.25;
  const length = Math.max(p.ringMm, p.ringLengthMm);
  const ringX = -track0 - length / 2 - RING_WALL;
  const stadium = (r: number, steps: number) => {
    const dx = (length - p.ringMm) / 2;
    const end = CrossSection.circle(r, steps);
    return dx > 0 ? CrossSection.hull([end.translate([ringX - dx, 0]), end.translate([ringX + dx, 0])]) : end.translate([ringX, 0]);
  };
  const ring = stadium(p.ringMm / 2, 96);
  const outside = track(track0 + WALL, front).add(stadium(p.ringMm / 2 + RING_WALL, 96));
  const plainRails = outside.subtract(track(track0, front + 4)).subtract(ring);

  // The rails are tied to the rear of the floor; slits set both arms free towards the mouth
  const root = -radius * 0.62;
  const edge = radius - grip - 0.72;
  const far = radius + 18;
  const slits = rect(root, edge, front + 4, far).add(rect(root, -far, front + 4, -edge));
  const thumb = disc(radius * 0.49, front + radius * 0.12);
  const floor = outside.subtract(slits).subtract(thumb).subtract(ring);

  const bump = 1.48;
  const bumpY = radius - grip + bump;
  const rails = plainRails.add(disc(bump, radius * 0.76, bumpY).add(disc(bump, radius * 0.76, -bumpY)).intersect(outside));

  // The lip that holds the coin down grows inwards in steps that need no supports
  const lip = Math.max(0.95, p.coinSideClearanceMm + 0.44);
  const ceiling = round(FLOOR + p.coinThicknessMm + p.coinTopClearanceMm);
  const slab = (section: any, from: number, to: number) => section.extrude(to - from).translate([0, 0, from]);
  const parts = [slab(floor.add(rails), 0, FLOOR), slab(rails, FLOOR, ceiling)];
  let from = ceiling;
  for (const [rise, inwards] of [[0.32, lip / 3], [0.64, (lip * 2) / 3], [1.48, lip]] as const) {
    const to = round(ceiling + rise);
    parts.push(slab(outside.subtract(track(track0 - inwards, front + 4)).subtract(ring), from, to));
    from = to;
  }
  return { holder: Manifold.union(parts), webMm: closestPoints(outside.toPolygons(), ring.toPolygons()).distance };
}

/** The coin, with a text of up to three characters or a symbol sunk into its upper side. */
export function buildSlideCoin(wasm: any, p: CoinSlideParameters, text: string, iconId: string): { coin: any; motif: any | null } {
  const { CrossSection, Manifold } = wasm;
  const radius = p.coinDiameterMm / 2;
  const h = p.coinThicknessMm;
  // Without the small chamfers the first layer is squeezed out a little and the coin sticks in its track
  const chamfer = 0.25;
  const coin = Manifold.union([
    Manifold.cylinder(chamfer, radius - chamfer, radius, 96),
    Manifold.cylinder(h - 2 * chamfer, radius, radius, 96).translate([0, 0, chamfer]),
    Manifold.cylinder(chamfer, radius, radius - chamfer, 96).translate([0, 0, h - chamfer]),
  ]);
  const loops: Array<Array<readonly [number, number]>> = text ? buildTextContoursMm(text, 9).polygons : getCuratedVectorIcon(iconId)?.polygons ?? [];
  if (!loops.length) return { coin, motif: null };
  const shape = CrossSection.evenOdd(loops.map((loop) => loop.map(([x, y]) => [x, y])));
  const box = shape.bounds();
  const centred = shape.translate([-(box.min[0] + box.max[0]) / 2, -(box.min[1] + box.max[1]) / 2]);
  const reach = Math.max(...(centred.toPolygons() as Array<Array<[number, number]>>).flat().map(([x, y]) => Math.hypot(x, y)));
  const k = (radius * 0.58) / reach;
  const motif = centred.scale([k, k]).extrude(MOTIF_DEPTH).translate([0, 0, h - MOTIF_DEPTH]);
  return { coin: coin.subtract(motif), motif };
}
