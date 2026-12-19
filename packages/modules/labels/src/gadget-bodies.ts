/**
 * Small 3D bodies of the former Keychain Forge: tops, gems, miniatures, trophies and a few tools. Every body stands
 * flat on the bed. `accent` and `detail` mark the space in which a body gets its second and third colour.
 */
import type { GadgetBodyKind } from "@funkonext/contracts";

type V2 = [number, number];
type V3 = [number, number, number];
export interface ModelledBody {
  body: any;
  accent?: any;
  detail?: any;
  /** Where the ring sits and along which axis its hole runs. */
  ring: { at: V3; axis: "y" | "z" };
}

const TAU = 2 * Math.PI;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const circlePoint = (r: number, i: number, n: number): V2 => [r * Math.cos((TAU * i) / n), r * Math.sin((TAU * i) / n)];

function toolkit(wasm: any) {
  const { Manifold, CrossSection } = wasm;
  const join = (...parts: any[]) => Manifold.union(parts);
  const cylinder = (bottom: number, top: number, h: number, steps = 28, at: V3 = [0, 0, 0]) => Manifold.cylinder(h, bottom, top, steps).translate(at);
  const box = (size: V3, at: V3) => Manifold.cube(size, true).translate(at);
  /** Turned body from points [radius, height]. */
  const turned = (profile: V2[], steps = 36) => Manifold.revolve([[[0, profile[0]![1]], ...profile, [0, profile[profile.length - 1]![1]]]], steps);
  const ball = (r: number, at: V3, around = 22, rings = 12) =>
    turned(range(rings - 1).map((i): V2 => {
      const a = Math.PI * ((i + 1) / rings - 0.5);
      return [r * Math.cos(a), r * Math.sin(a)];
    }).reduce<V2[]>((all, p, i, list) => [...(i ? all : [[0, -r] as V2]), p, ...(i === list.length - 1 ? [[0, r] as V2] : [])], []), around).translate(at);
  /** Turns the z axis into the given direction. */
  const aim = (solid: any, [x, y, z]: V3) => {
    const n = Math.hypot(x, y, z);
    const [vx, vy, vz] = [x / n, y / n, z / n];
    if (vz > 1 - 1e-9) return solid;
    if (vz < -1 + 1e-9) return solid.rotate([180, 0, 0]);
    const s = Math.hypot(vx, vy);
    const [kx, ky] = [-vy / s, vx / s];
    const c = 1 - vz;
    return solid.transform([
      vz + c * kx * kx, c * kx * ky, -s * ky, 0,
      c * kx * ky, vz + c * ky * ky, s * kx, 0,
      s * ky, -s * kx, vz, 0,
      0, 0, 0, 1,
    ]);
  };
  const rod = (from: V3, to: V3, r: number, steps = 14) => {
    const way: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const rings = Math.max(8, Math.floor(steps / 2));
    return join(ball(r, from, steps, rings), ball(r, to, steps, rings), aim(cylinder(r, r, Math.hypot(...way), steps), way).translate(from));
  };
  const flat = (points: V2[]) => new CrossSection([points], "NonZero");
  const disc = (r: number, steps: number, x = 0, y = 0) => CrossSection.circle(r, steps).translate([x, y]);
  const rect = (x0: number, y0: number, x1: number, y1: number) => CrossSection.square([x1 - x0, y1 - y0]).translate([x0, y0]);
  const bar = (from: V2, to: V2, r: number, steps: number) => CrossSection.hull([disc(r, steps, ...from), disc(r, steps, ...to)]);
  const grow = (section: any, by: number, steps = 32) => section.offset(by, "Round", 2, steps);
  const slab = (section: any, from: number, to: number) => section.extrude(to - from).translate([0, 0, from]);
  /** What is left of a block when everything beyond the planes is cut away. */
  const cut = (planes: Array<[V3, number]>, size = 60) =>
    planes.reduce((solid, [[x, y, z], d]) => solid.trimByPlane([-x, -y, -z], -d), box([2 * size, 2 * size, 2 * size], [0, 0, 0]));
  const stand = (solid: any, centre = false) => {
    const { min, max } = solid.boundingBox();
    return solid.translate(centre ? [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]] : [0, 0, -min[2]]);
  };
  const height = (solid: any): number => solid.boundingBox().max[2];
  return { Manifold, CrossSection, join, cylinder, box, turned, ball, aim, rod, flat, disc, rect, bar, grow, slab, cut, stand, height };
}

const SIGNS = [-1, 1] as const;
const unit = ([x, y, z]: V3): V3 => {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
};
const GOLDEN = (1 + Math.sqrt(5)) / 2;
/** Directions of the 12 faces of a dodecahedron. */
const twelve = SIGNS.flatMap((a) => SIGNS.flatMap((b): V3[] => [unit([0, a, b * GOLDEN]), unit([a, b * GOLDEN, 0]), unit([b * GOLDEN, 0, a])]));
/** Directions of the 20 faces of an icosahedron. */
const twenty: V3[] = [
  ...SIGNS.flatMap((x) => SIGNS.flatMap((y) => SIGNS.map((z): V3 => unit([x, y, z])))),
  ...SIGNS.flatMap((a) => SIGNS.flatMap((b): V3[] => [unit([0, a / GOLDEN, b * GOLDEN]), unit([b * GOLDEN, 0, a / GOLDEN]), unit([a / GOLDEN, b * GOLDEN, 0])])),
];
const opposite = ([x, y, z]: V3): V3 => [-x, -y, -z];

const BODIES: Record<GadgetBodyKind, (k: ReturnType<typeof toolkit>) => ModelledBody> = {
  spinning_top: (k) => ({
    body: k.turned([[1.6, 0], [1.8, 1.2], [14.5, 11.5], [14.5, 14], [4.5, 17], [3, 17.5], [2.8, 25], [3.8, 26.8], [2.2, 28]], 42),
    accent: k.cylinder(15.5, 15.5, 2.8, 42, [0, 0, 11.3]),
    detail: k.cylinder(5, 5, 4.5, 24, [0, 0, 24]),
    ring: { at: [0, 0, 27.6], axis: "y" },
  }),

  grid_cube: (k) => {
    const [s, h] = [20, 10];
    const [edge, corner] = [(2 * h - 1.3) / Math.SQRT2, (3 * h - 1.8) / Math.sqrt(3)];
    const planes: Array<[V3, number]> = [0, 1, 2].flatMap((axis) => SIGNS.map((sign): [V3, number] => [[0, 1, 2].map((i) => (i === axis ? sign : 0)) as V3, h]));
    for (const a of SIGNS) for (const b of SIGNS) {
      planes.push([unit([a, b, 0]), edge], [unit([a, 0, b]), edge], [unit([0, a, b]), edge]);
      for (const c of SIGNS) planes.push([unit([a, b, c]), corner]);
    }
    const [w, d, long] = [0.9, 1.64, s + 2];
    const grooves = [-s / 6, s / 6].flatMap((off) => [
      ...[0, s].flatMap((z) => [k.box([w, long, d], [off, 0, z]), k.box([long, w - 0.02, d + 0.04], [0, off, z])]),
      ...SIGNS.flatMap((side) => [
        k.box([d, long, w], [side * h, 0, h + off]), k.box([d + 0.04, w - 0.02, long], [side * h, off, h]),
        k.box([long, d, w], [0, side * h, h + off]), k.box([w - 0.02, d + 0.04, long], [off, side * h, h]),
      ]),
    ]);
    return {
      body: k.cut(planes).translate([0, 0, h]).subtract(k.join(...grooves)),
      accent: k.box([s + 1, s + 1, 2.8], [0, 0, 2 * h - 1.2]),
      detail: k.join(k.box([2.6, s + 1, s + 1], [h - 1.1, 0, h]), k.box([s + 1, 2.6, s + 1], [0, h - 1.1, h])),
      ring: { at: [-h + 1.5, 0, s - 1], axis: "y" },
    };
  },

  octahedron: (k) => {
    const faces = SIGNS.flatMap((x) => SIGNS.flatMap((y) => SIGNS.map((z): [V3, number] => [unit([x, y, z]), 10.5])));
    let body = k.stand(k.aim(k.cut(faces), unit([1, 1, -1])), true);
    const top = k.height(body);
    body = k.stand(body.trimByPlane([0, 0, -1], -(top - 0.2)).trimByPlane([0, 0, 1], 0.8), true);
    return { body, accent: k.box([40, 40, 4], [0, 0, k.height(body) / 2]), ring: { at: [0, 0, k.height(body) - 1.6], axis: "y" } };
  },

  dodecahedron: (k) => {
    const body = k.stand(k.aim(k.cut(twelve.map((n) => [n, 10.2])), opposite(twelve[0]!)), true);
    return { body, accent: k.box([40, 40, 3.6], [0, 0, k.height(body) / 2]), ring: { at: [0, 0, k.height(body) - 1.2], axis: "y" } };
  },

  icosahedron: (k) => {
    // Corners 12.2 mm from the middle; the faces lie 0.7947 times as far out
    let body = k.stand(k.aim(k.cut(twenty.map((n) => [n, 12.2 * 0.794654])), opposite(twenty[0]!)), true);
    const top = k.height(body);
    body = k.stand(body.trimByPlane([0, 0, -1], -(top - 0.2)).trimByPlane([0, 0, 1], 0.6), true);
    return { body, accent: k.box([40, 40, 3.5], [0, 0, k.height(body) / 2]), ring: { at: [0, 0, k.height(body) - 1.2], axis: "y" } };
  },

  bit_driver: (k) => {
    const grip = k.turned([[11.5, 0], [14.5, 2.2], [14.5, 11], [11.2, 13.5], [11.2, 16.5], [14, 19], [14, 24], [12, 26]], 36);
    const flutes = range(6).map((i) => k.cylinder(3.2, 3.2, 28, 14, [...circlePoint(15, i, 6), -1]));
    const hex = k.slab(k.flat(range(6).map((i) => circlePoint(3.84, i, 6))), 12.5, 27.5);
    return {
      body: grip.subtract(k.join(...flutes, hex)),
      accent: k.cylinder(15.5, 15.5, 4, 32, [0, 0, 13]),
      detail: k.cylinder(14.5, 14.5, 3, 32, [0, 0, 23.5]),
      ring: { at: [11.5, 0, 24.5], axis: "y" },
    };
  },

  cart_key: (k) => {
    const grip = k.bar([-14, -10.5], [-14, 10.5], 5.5, 64);
    const crown = k.slab(k.grow(grip, -1), 10.4, 13);
    const coin = k.slab(k.disc(11.625, 112, 13.5), 0, 2.2);
    return {
      body: k.join(coin, k.slab(k.rect(-14, -5.2, 8, 5.2), 0, 2.2), k.slab(grip, 0, 11), crown),
      accent: crown, detail: coin, ring: { at: [-18.5, 0, 6.5], axis: "z" },
    };
  },

  bag_handle: (k) => {
    const shape = k.bar([-32, 0], [32, 0], 13, 72).subtract(k.bar([-18, 0], [18, 0], 7.2, 64));
    const crown = k.slab(k.grow(shape, -1.1), 11.2, 14.2);
    return { body: k.join(k.slab(shape, 0, 12), crown), accent: crown, ring: { at: [-46.2, 0, 6], axis: "z" } };
  },

  cable_spool: (k) => ({
    body: k.turned([[16, 0], [16, 2.8], [7.5, 5.2], [7.5, 12.8], [16, 15.2], [16, 18]], 40).subtract(k.box([8, 10, 5], [15, 0, 17])),
    accent: k.cylinder(9, 9, 7.6, 32, [0, 0, 5.2]),
    ring: { at: [12, 0, 17], axis: "y" },
  }),

  fidget_gear: (k) => {
    const outline = k.flat(range(56).map((i) => circlePoint(i % 4 === 1 || i % 4 === 2 ? 18 : 14.2, i, 56)));
    const top = k.slab(k.grow(outline, -0.8), 9.5, 11.8);
    const dishes = k.join(k.cylinder(9, 9, 3, 28, [0, 0, 10.2]), k.cylinder(8.2, 8.2, 2, 28, [0, 0, -0.5]));
    return {
      body: k.join(k.slab(outline, 0, 10.5), top).subtract(dishes),
      accent: k.cylinder(9.5, 9.5, 11.5), detail: top, ring: { at: [14.5, 0, 5.8], axis: "z" },
    };
  },

  knurled_capsule: (k) => {
    const capsule = k.turned([[8.5, 0], [10, 1.8], [10, 22], [8.2, 24.5], [9.5, 25.5], [8.5, 29], [5, 31]], 36);
    const flutes = range(16).map((i) => k.cylinder(1.1, 1.1, 19.5, 10, [...circlePoint(10.2, i, 16), 2.2]));
    return {
      body: capsule.subtract(k.join(...flutes)),
      accent: k.cylinder(10.5, 10.5, 3.2, 32, [0, 0, 22.5]), detail: k.cylinder(10.5, 10.5, 6, 32, [0, 0, 25.5]),
      ring: { at: [0, 0, 30.8], axis: "y" },
    };
  },

  rocket: (k) => {
    const hull = k.turned([[4.8, 0], [6.2, 3.5], [5, 4.5], [7.6, 13], [7.2, 23], [4.6, 30.5], [1.8, 36]], 36);
    const fin = k.slab(k.flat([[2.5, 0], [12.8, 0], [12.8, 2.5], [6.5, 13], [2.5, 13]]), -1.3, 1.3).rotate([90, 0, 0]);
    const fins = range(3).map((i) => fin.rotate([0, 0, i * 120]));
    const window = k.cylinder(3.2, 3.2, 5.2, 20).rotate([0, 90, 0]).translate([3.8, 0, 20.5]);
    return {
      body: k.join(hull, ...fins, window), accent: k.join(...fins),
      detail: k.join(k.cylinder(8, 8, 10, 32, [0, 0, 27]), window), ring: { at: [0, 0, 35.5], axis: "y" },
    };
  },

  lighthouse: (k) => ({
    body: k.turned([[11, 0], [11, 3], [9.2, 4], [6.6, 23], [9.2, 25], [9.2, 26.8], [6.4, 27], [6.2, 31.8], [7.2, 32.5], [1.6, 36.5]], 32),
    accent: k.cylinder(10.5, 10.5, 7, 32, [0, 0, 10.5]),
    detail: k.cylinder(7.5, 7.5, 5.5, 32, [0, 0, 26.8]),
    ring: { at: [0, 0, 36], axis: "y" },
  }),

  camera: (k) => {
    const body = k.join(
      k.slab(k.grow(k.rect(-18, -11, 18, 11), 2.2), 0, 11),
      k.slab(k.flat([[-7, 9], [7, 9], [5, 14.8], [-5, 14.8]]), 0.5, 10.5),
      k.slab(k.disc(3.2, 56, -11.5, 12.2), 1.5, 9.5),
      k.cylinder(8.2, 7.8, 7.5, 32, [2, -0.5, 10])
    ).subtract(k.cylinder(5.2, 5.8, 2.8, 24, [2, -0.5, 15.5]));
    return { body, accent: k.box([42, 5.5, 12], [0, 4.5, 5.5]), detail: k.cylinder(9, 9, 5.5, 28, [2, -0.5, 12.5]), ring: { at: [17.5, 9, 5.5], axis: "z" } };
  },

  race_car: (k) => {
    const chassis = k.slab(k.flat([[-22, 3], [22, 2.5], [22, 6.2], [9, 9.5], [1, 14.2], [-10, 14.2], [-18.5, 9.5], [-22, 9.5]]), -9.5, 9.5).rotate([90, 0, 0]);
    const wheels = SIGNS.flatMap((x) => SIGNS.map((y) => k.cylinder(5, 5, 3.8, 24, [0, 0, -1.9]).rotate([90, 0, 0]).translate([12.5 * x, 9 * y, 5])));
    const struts = SIGNS.map((y) => k.rod([-18.5, 5.5 * y, 9], [-20, 5.5 * y, 14.5], 1.5, 10));
    return {
      body: k.join(chassis, ...struts, k.box([5.5, 18, 2], [-20, 0, 14.8]), ...wheels),
      accent: k.join(...wheels), detail: k.box([16, 16, 6], [-3.5, 0, 12]), ring: { at: [-22, 0, 6.5], axis: "z" },
    };
  },

  gamepad: (k) => {
    const outline = k.disc(8.5, 72, -15, -6).add(k.disc(8.5, 72, 15, -6)).add(k.grow(k.rect(-15, -7, 15, 10.5), 3.5));
    const top = k.slab(k.grow(outline, -1.2), 9.5, 11.4);
    const controls = k.join(
      k.box([8.5, 2.8, 2.2], [-12.5, 2.5, 11.8]), k.box([2.8, 8.5, 2.2], [-12.5, 2.5, 11.8]),
      ...range(4).map((i) => k.cylinder(1.5, 1.5, 2.2, 14, [12.5 + 3.2 * Math.round(Math.cos((i * Math.PI) / 2)), 2.5 + 3.2 * Math.round(Math.sin((i * Math.PI) / 2)), 10.8])),
      ...SIGNS.map((x) => k.cylinder(3.2, 3.6, 3.2, 16, [6.5 * x, -3.5, 10.5]))
    );
    return { body: k.join(k.slab(outline, 0, 10), top, controls), accent: top, detail: controls, ring: { at: [0, 14.5, 5.5], axis: "z" } };
  },

  brilliant: (k) => {
    const planes: Array<[V3, number]> = [[[0, 0, -1], 0], [[0, 0, 1], 13.4]];
    for (const i of range(12)) {
      const [x, y] = circlePoint(1, i, 12);
      const facet = (side: number, up: number, d: number): [V3, number] => [unit([x * side, y * side, up]), d];
      planes.push(facet(0.8, -0.6, 7.6), facet(1, 0, 14), facet(0.72, 0.694, 10.6));
    }
    const body = k.stand(k.cut(planes), true);
    return { body, accent: k.box([40, 40, 3.2], [0, 0, 3.2]), ring: { at: [0, 0, k.height(body) - 1.2], axis: "y" } };
  },

  heart: (k) => {
    const outline = k.grow(k.flat(range(48).map((i): V2 => {
      const t = (TAU * i) / 48;
      return [15.2 * Math.sin(t) ** 3, 0.95 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
    }).reverse()), 0.2);
    const top = k.slab(k.grow(outline, -3, 40), 12.4, 14.4);
    return {
      body: k.join(k.slab(k.grow(outline, -0.7), 0, 1.5), k.slab(outline, 1.3, 10.6), k.slab(k.grow(outline, -1.4, 40), 10.4, 12.6), top),
      accent: k.box([40, 40, 3], [0, 0, 6.5]), detail: top, ring: { at: [0, 7.5, 7], axis: "z" },
    };
  },

  crown: (k) => {
    const band = k.slab(k.disc(14.5, 128).subtract(k.disc(10.8, 112)), 0, 9.5);
    const rim = k.turned([[15.5, 0], [15.5, 2.4], [14.4, 3.4]], 32).subtract(k.cylinder(10.8, 10.8, 6, 28, [0, 0, -1]));
    const spikes = range(6).map((i) => k.cylinder(2.6, 1.1, 7.2, 14, [...circlePoint(12.65, i, 6), 8.8]));
    const jewels = k.join(...range(6).map((i) => k.ball(1.65, [...circlePoint(12.65, i, 6), 16.5], 12, 8)));
    return { body: k.join(band, rim, ...spikes, jewels), accent: rim, detail: jewels, ring: { at: [12.65, 0, 16], axis: "y" } };
  },

  cactus: (k) => {
    const pot = k.turned([[7, 0], [9.5, 9.5], [10.5, 10.2], [10.5, 12.5], [9.2, 12.5]], 28);
    const flower = k.ball(2.4, [0, 0, 33.2], 14, 10);
    return {
      body: k.join(pot, k.rod([0, 0, 10], [0, 0, 29], 4.6, 18),
        k.rod([-3.2, 0, 16], [-9, 0, 20.5], 2.8), k.rod([-9, 0, 20.5], [-9, 0, 26.5], 2.7),
        k.rod([3.2, 0, 18], [8.8, 0, 22], 2.6), k.rod([8.8, 0, 22], [8.8, 0, 27], 2.5), flower),
      accent: pot, detail: flower, ring: { at: [0, 0, 32.8], axis: "y" },
    };
  },

  cat: (k) => {
    const nose = k.ball(1.25, [6.5, 0, 20.6], 11, 7);
    return {
      body: k.join(k.turned([[8, 0], [9, 4.5], [7.6, 13.5], [5, 17.5]], 24), k.ball(6.6, [0.5, 0, 21.2], 21, 13),
        ...SIGNS.map((y) => k.rod([-0.1, 4 * y, 23], [0.2, 5 * y, 29.8], 1.8, 13)),
        k.rod([-6, 0, 2.4], [-11, 3, 4.2], 1.85, 13), k.rod([-10.5, 3.3, 4.4], [-9.2, 6.5, 8.6], 1.6, 11), nose),
      accent: k.cylinder(9.5, 9.5, 9, 20, [3, 0, 2.5]), detail: nose, ring: { at: [0.2, 0, 27.6], axis: "y" },
    };
  },

  soccer_ball: (k) => {
    // Twelve pentagons and twenty hexagons with equal edges; a hexagon lies on the bed
    const down = opposite(twenty[0]!);
    // The corners of the icosahedron that belongs to `twenty`
    const pentagons = twelve.map(([x, y, z]): V3 => [y, x, z]);
    const raw = k.cut([...twenty.map((n): [V3, number] => [n, 11.45]), ...pentagons.map((n): [V3, number] => [n, 11.75])]);
    const { vertProperties: v, numProp } = raw.getMesh();
    const corners = range(v.length / numProp).map((i): V3 => [v[i * numProp]!, v[i * numProp + 1]!, v[i * numProp + 2]!]);
    // Dark pentagons, 3 mm deep
    const patches = k.join(...pentagons.map(([x, y, z]) => {
      const pentagon = corners.filter((c) => c[0] * x + c[1] * y + c[2] * z > 11.7);
      return k.Manifold.hull([0.75, 1.05].flatMap((f) => pentagon.map((c) => c.map((n) => n * f))));
    }));
    const ball = k.aim(raw, down);
    const low = -ball.boundingBox().min[2];
    const body = ball.translate([0, 0, low]);
    return { body, detail: k.aim(patches, down).translate([0, 0, low]), ring: { at: [0, 0, k.height(body) - 1.2], axis: "y" } };
  },

  trophy: (k) => {
    const cup = k.turned([[10, 0], [10, 4], [7.5, 6.2], [3.4, 9], [3.4, 15], [5.5, 17.5], [10.2, 23], [11.2, 31.5], [9, 31.5], [8.2, 24.5], [2.2, 20]], 36);
    const handles = k.join(...SIGNS.flatMap((x) => [k.rod([7.5 * x, 0, 20.5], [14.5 * x, 0, 25.5], 1.85, 12), k.rod([14.5 * x, 0, 25.5], [10.2 * x, 0, 30], 1.85, 12)]));
    return { body: k.join(cup, handles), accent: k.cylinder(10.6, 10.6, 4.2, 32), detail: handles, ring: { at: [10.2, 0, 30.4], axis: "y" } };
  },

  dumbbell: (k) => {
    // Turned by half a side, so the weights lie on a face
    const hex = k.flat(range(6).map((i) => circlePoint(10.2, 2 * i + 1, 12)));
    const small = k.grow(hex, -1);
    const weight = k.join(k.slab(small, 0, 1.8), k.slab(hex, 1.6, 14.4), k.slab(small, 14.2, 16)).rotate([0, 90, 0]);
    const z = -weight.boundingBox().min[2];
    const bar = k.cylinder(3.4, 3.4, 24, 20, [0, 0, -12]).rotate([0, 90, 0]).translate([0, 0, z]);
    return { body: k.join(weight.translate([-18, 0, z]), weight.translate([4, 0, z]), bar), accent: bar, ring: { at: [0, 0, 12.2], axis: "y" } };
  },

  kettlebell: (k) => {
    const weight = k.stand(k.ball(10.8, [0, 0, 10.2], 26, 14).intersect(k.box([30, 30, 22], [0, 0, 11])), true);
    const handle = k.join(...SIGNS.map((x) => k.rod([6.8 * x, 0, 16.5], [8 * x, 0, 24.5], 2.4)), k.rod([-8, 0, 24.5], [8, 0, 24.5], 2.4));
    return { body: k.join(weight, handle), accent: handle, detail: k.cylinder(11.5, 11.5, 2.2, 24, [0, 0, 8]), ring: { at: [0, 0, 26.8], axis: "y" } };
  },

  knight_helmet: (k) => {
    const dome = k.ball(11.5, [0, 0, 14], 26, 14).intersect(k.box([30, 30, 20], [0, 0, 24]));
    const brow = k.cylinder(12.2, 12.2, 2.5, 26, [0, 0, 13.5]);
    const crest = k.box([16, 2.6, 5.5], [-1, 0, 24.5]);
    return {
      body: k.join(dome, k.cylinder(11.5, 11.5, 14.5, 26), brow, k.box([2.8, 3, 12.5], [11.2, 0, 9.5]), crest).subtract(k.box([20, 12, 2], [8, 0, 11.5])),
      accent: brow, detail: crest, ring: { at: [-1, 0, 27], axis: "y" },
    };
  },

  podium: (k) => {
    const badge = k.cylinder(3.6, 3.2, 2, 5).rotate([-90, 0, 0]).translate([0, -7.8, 12.5]);
    return {
      body: k.join(k.box([13, 15, 18], [0, 0, 9]), k.box([12, 15, 13], [-12, 0, 6.5]), k.box([12, 15, 9], [12, 0, 4.5]), badge),
      accent: k.join(k.box([13.5, 15.5, 2.2], [0, 0, 17]), k.box([12.5, 15.5, 2], [-12, 0, 12]), k.box([12.5, 15.5, 2], [12, 0, 8])),
      detail: badge, ring: { at: [0, 0, 17.8], axis: "y" },
    };
  },

  weight_plate: (k) => {
    const hub = k.cylinder(5.5, 5.5, 9.5, 24);
    const ring = k.cylinder(16, 16, 9.5, 36).subtract(k.cylinder(12.5, 12.5, 2.6, 32, [0, 0, 7.5])).subtract(k.cylinder(12.5, 12.5, 2, 32, [0, 0, -0.5]));
    const holes = [k.cylinder(2.6, 2.6, 12, 18, [0, 0, -1]), ...range(3).map((i) => k.cylinder(2.6, 2.6, 12, 14, [...circlePoint(9.4, i, 3), -1]))];
    return {
      body: k.join(ring, hub).subtract(k.join(...holes)), accent: hub, detail: k.cylinder(16.5, 16.5, 3, 32, [0, 0, 3.2]), ring: { at: [14.2, 0, 5], axis: "z" },
    };
  },

  star_award: (k) => {
    const base = k.turned([[9.5, 0], [9.5, 2.5], [7.5, 4], [6.5, 10], [4.5, 12.5]], 32);
    const outline = k.flat(range(10).map((i): V2 => {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 4.8 : 11.5;
      return [r * Math.cos(a), r * Math.sin(a)];
    }));
    const star = k.join(k.slab(outline, -2.5, 2.5), k.slab(k.grow(outline, -1.2), -4.2, 4.2)).rotate([90, 0, 0]).translate([0, 0, 21.5]);
    return { body: k.join(base, k.box([4.8, 4.8, 8], [0, 0, 13.5]), star), accent: base, detail: star, ring: { at: [0, 0, 32], axis: "y" } };
  },
};

export interface GadgetBodyModel {
  /** Body, second and third colour; the latter two are cut out of the body. */
  parts: [any, any | null, any | null];
  components: number;
  /** Middle of the hole in the ring and the direction it runs in. */
  hole: { at: V3; axis: "y" | "z" } | null;
}

export function buildGadgetBody(wasm: any, kind: GadgetBodyKind, scale: number, ringMm: number | null): GadgetBodyModel {
  const k = toolkit(wasm);
  const made = BODIES[kind](k);
  const sized = (solid: any) => (solid && scale !== 1 ? solid.scale([scale, scale, scale]) : solid ?? null);
  const raw = sized(made.body);
  const drop = -raw.boundingBox().min[2];
  const placed = (solid: any) => sized(solid)?.translate([0, 0, drop]) ?? null;
  let body = raw.translate([0, 0, drop]);
  let hole: GadgetBodyModel["hole"] = null;
  if (ringMm !== null) {
    const { at: [x, y, z], axis } = made.ring;
    const ringed = withRing(k, body, [x * scale, y * scale, z * scale], axis, ringMm);
    body = ringed.solid;
    hole = { at: ringed.at, axis };
  }
  // The hole of the ring can cut a crumb off an edge
  const pieces: any[] = body.decompose();
  const kept = pieces.filter((s) => s.volume() > body.volume() * 0.03);
  const components = kept.length;
  if (kept.length < pieces.length) body = wasm.Manifold.union(kept);
  // Same order as in the former Forge: the third colour wins over the second
  const take = (mask: any) => {
    if (!mask) return null;
    const part = body.intersect(mask);
    if (part.isEmpty() || part.volume() <= 0.05) return null;
    body = body.subtract(mask);
    return part;
  };
  const detail = take(placed(made.detail));
  const accent = take(placed(made.accent));
  return { parts: [body, accent, detail], components, hole };
}

/** Ring for the key ring. Upright ones get a foot, flat ones reach down to the bed, so neither hangs in the air. */
function withRing(k: ReturnType<typeof toolkit>, body: any, [x, y, z]: V3, axis: "y" | "z", hole: number): { solid: any; at: V3 } {
  const box = body.boundingBox();
  const wall = Math.max(2, hole * 0.42);
  const outer = hole / 2 + wall;
  const thick = Math.max(3.6, wall * 1.65);
  if (axis === "z") {
    const top = Math.max(z, thick / 2) + thick / 2;
    const drill = k.cylinder(hole / 2, hole / 2, Math.max(top, box.max[2]) + 20, 24, [x, y, -10]);
    return { solid: k.join(body, k.cylinder(outer, outer, top, 80, [x, y, 0])).subtract(drill), at: [x, y, top / 2] };
  }
  let middle = Math.max(z, outer);
  const lying = (r: number, h: number, steps: number) => k.cylinder(r, r, h, steps, [0, 0, -h / 2]).rotate([90, 0, 0]).translate([x, y, middle]);
  // A large body reaches past both ends of the drilling and can close them. The ring then sits higher, so that a common
  // key ring (25 mm wide) passes through.
  const wire = Math.min(1, hole * 0.3);
  const circle = Array.from({ length: 16 }, (_, i): V2 => [12 + wire * Math.cos((i * Math.PI) / 8), wire * Math.sin((i * Math.PI) / 8)]);
  const keyRing = k.Manifold.revolve([circle], 48).rotate([0, 90, 0]).translate([x, y, hole / 2 - wire - 0.3 + 12]);
  const closed = () => {
    const left = body.intersect(keyRing.translate([0, 0, middle])).subtract(lying(hole / 2, thick + 8, 24));
    return !left.isEmpty() && left.volume() > 0.05;
  };
  while (middle < box.max[2] + hole && closed()) middle += 0.5;
  const stem = k.cylinder(outer * 0.62, outer * 0.5, Math.max(2, middle - z + 1.8), 20, [x, y, Math.max(0, z - 1.5)]);
  return { solid: k.join(body, lying(outer, thick, 80), stem).subtract(lying(hole / 2, thick + 8, 24)), at: [x, y, middle] };
}
