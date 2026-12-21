/**
 * Key tags by chance, after the seeder of the former Keychain Forge: one of the FORGE shapes, slightly changed in size,
 * with a pattern in its field and up to six holes beside it.
 */
import {
  MAX_SURPRISE_HOLES, SURPRISE_CONTOURS, SURPRISE_EYES, SURPRISE_PALETTES, SURPRISE_PATTERNS, SURPRISE_SHAPES, encodeTagPath, tagLayerLoops,
  type KeychainTagParameters, type SurpriseContour, type SurpriseOptions, type SurprisePattern, type TagLayer, type TagPoint,
} from "@funkonext/contracts";
import { withManifoldScope } from "@funkonext/geometry";
import { listKeychainDesigns } from "./keychain-designs.js";
import { TAG_PRINT } from "./keychain-build.js";

export interface SurpriseTag {
  seed: number;
  /** What was asked for or, left to chance, what came out. */
  choices: Required<SurpriseOptions>;
  /** Wishes that did not fit into this shape. */
  notes: string[];
  parameters: Pick<KeychainTagParameters, "family" | "name" | "thicknessMm" | "bevelMm" | "bodyProfile" | "eyeClearanceMm" | "colors" | "layers" | "edges" | "rearModule">;
}

const BEVEL = 0.6;
/** Free edge between the field and the outside, and around the ring opening. */
const FIELD_EDGE = 1.5;
const EYE_WEB = 3;
const FIELD_TO_EYE = 3;
/** Material between holes, field and pattern. */
const HOLE_WEB = 1.7;
const MOTIF_EDGE = 1;
const MOTIF_GAP = 0.85;
const HOLE_SIZES = { max: 8, min: 2.4 };
const ARC = 48;

type Loops = TagPoint[][];
const round = (v: number, step = 0.2) => Math.round(Math.round(v / step) * step * 1000) / 1000;

const area = (loop: TagPoint[]) => loop.reduce((sum, [x, y], i) => {
  const [px, py] = loop[(i || loop.length) - 1]!;
  return sum + (px * y - py * x) / 2;
}, 0);

/** The shapes: body, ring opening, field and a motif that the pattern replaces. */
const shapeNames = new Map(SURPRISE_SHAPES);
const shapes = () => listKeychainDesigns().filter((d) => shapeNames.has(d.formerId));

/** Independent random numbers per property, so choosing one property leaves the others as they are. */
function chance(seed: number, property: number): () => number {
  let value = (seed ^ Math.imul(property + 1, 0x9e3779b1)) >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), value | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const outlineOf = (l: TagLayer): Loops => {
  const a = (l.angle * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return tagLayerLoops(l).map((loop) => loop.map(([x, y]): TagPoint => {
    const [u, v] = [(x * l.w) / 2, (y * l.h) / 2];
    return [l.x + c * u - s * v, l.y + s * u + c * v];
  }));
};

function layerFrom(id: string, name: string, op: TagLayer["op"], loops: Loops, rest: Partial<TagLayer> = {}): TagLayer {
  const points = loops.flat();
  const [x0, y0, x1, y1] = points.reduce<[number, number, number, number]>(
    ([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const box = { w: r(x1 - x0), h: r(y1 - y0), x: r((x0 + x1) / 2), y: r((y0 + y1) / 2) };
  return { id, name, op, path: encodeTagPath(loops.map((l) => l.map(([x, y]) => [(2 * (x - box.x)) / box.w, (2 * (y - box.y)) / box.h] as const))), ...box, angle: 0, depth: 0.8, ...rest };
}

/** Widens, narrows or bends the body towards the end away from the ring. */
function reshape(loops: Loops, contour: SurpriseContour, from: { x: number; length: number; width: number; scaleY: number; shiftY: number }): Loops {
  const [taper, sweep] = { original: [0, 0], tapered: [-0.24, 0], flared: [0.2, 0], swept: [0, 0.16] }[contour] as [number, number];
  return loops.map((loop) => loop.map(([x, y]): TagPoint => {
    const t = ((x - from.x) / from.length) ** 2;
    return [x, (y * (1 + taper * t) + from.width * sweep * t - from.shiftY) * from.scaleY];
  }));
}

/** Lines of the striped patterns, in a box from -0.5 to 0.5. */
function strokes(pattern: SurprisePattern, count: number, slant: number): Loops {
  if (pattern === "pulse") return [[[0, -0.5], [0, -0.3], [-0.44, -0.14], [0.46, 0.1], [-0.02, 0.26], [-0.02, 0.5]]];
  return Array.from({ length: count }, (_, i): TagPoint[] => {
    const at = (count > 1 ? i / (count - 1) - 0.5 : 0) * 0.7;
    if (pattern === "chevron") return [[at - 0.1, -0.5], [at + 0.08, 0], [at - 0.1, 0.5]];
    if (pattern === "diagonal") return [[at - slant / 2, -0.5], [at + slant / 2, 0.5]];
    if (pattern === "strata") return [[at - 0.04, -0.5], [at + 0.08, -0.23], [at - 0.06, 0.09], [at + 0.1, 0.31], [at + 0.02, 0.5]];
    return [[at, -0.5], [at, 0.5]];
  });
}

export async function surpriseTag(seed: number, options: SurpriseOptions = {}): Promise<SurpriseTag> {
  return withManifoldScope((wasm) => {
    const { CrossSection } = wasm;
    const notes: string[] = [];
    const pick = <T>(list: readonly T[], random: () => number) => list[Math.floor(random() * list.length)]!;
    const grow = (s: any, by: number) => s.offset(by, "Round", 2, ARC);
    const inside = (outer: any, inner: any) => inner.subtract(outer).area() < 0.002;
    const loopsOf = (s: any) => s.toPolygons() as Loops;
    const solid = (loops: Loops) => CrossSection.evenOdd(loops);
    const box = (x0: number, y0: number, x1: number, y1: number) => CrossSection.square([x1 - x0, y1 - y0]).translate([x0, y0]);
    const joined = (list: any[]) => (list.length === 1 ? list[0] : CrossSection.union(list));
    const disc = (x: number, y: number, r: number) => CrossSection.circle(r, ARC).translate([x, y]);
    const largest = (s: any) => s.decompose().sort((a: any, b: any) => b.area() - a.area())[0] ?? s;

    const list = shapes();
    const shape = list.find((d) => d.formerId === options.shape) ?? pick(list, chance(seed, 0));
    const contour = options.contour ?? (chance(seed, 1)() < 0.4 ? "original" : pick(SURPRISE_CONTOURS, chance(seed, 2))[0]);
    const measures = chance(seed, 3);
    const opening = chance(seed, 4);
    const palette = SURPRISE_PALETTES.find(([id]) => id === options.palette) ?? pick(SURPRISE_PALETTES, chance(seed, 5));
    // Always drawn, so the numbers after it stay the same when a property is held
    const eyeByChance = pick(SURPRISE_EYES, opening);
    let eye: (typeof SURPRISE_EYES)[number] = SURPRISE_EYES.find(([id]) => id === options.eye) ?? eyeByChance;
    const source = shape.parameters();
    const [base, bore, field] = [source.layers.find((l) => l.role === "base")!, source.layers.find((l) => l.role === "bore")!, source.layers.find((l) => l.op === "inset")!];

    // Body and field
    const length = Math.min(65, Math.max(45, round(base.w + (measures() - 0.5) * 5)));
    const width = Math.min(35, Math.max(24, round(base.h + (measures() - 0.5) * 2)));
    const [fx, fy] = [length / base.w, width / base.h];
    const sized = (l: TagLayer) => outlineOf(l).map((loop) => loop.map(([x, y]): TagPoint => [x * fx, y * fy]));
    const raw = sized(base);
    const plain = { x: -length / 2, length, width, scaleY: 1, shiftY: 0 };
    const ys = reshape(raw, contour, plain).flat().map(([, y]) => y);
    const [low, high] = [Math.min(...ys), Math.max(...ys)];
    const bend = { ...plain, shiftY: (low + high) / 2, scaleY: width / (high - low) };
    const bodyLoops = reshape(raw, contour, bend);
    const body = solid(bodyLoops);

    // Ring opening: moved inwards and, if that is not enough, made narrower until enough material is left around it
    const room = grow(body, -(EYE_WEB + BEVEL));
    const [ex, ey] = reshape([[[bore.x * fx, bore.y * fy]]], contour, bend)[0]![0]!;
    const fitEye = (size: readonly [number, number] | null) => {
      const eyeLength = size?.[0] ?? round(5.4 + opening() * 1.4);
      const wanted = size?.[1] ?? round(5.4 + opening() * 3);
      const openingAt = (x: number, w: number) => {
        const r = Math.min(eyeLength, w) / 2;
        if (!size) return CrossSection.circle(1, ARC * 2).scale([eyeLength / 2, w / 2]).translate([x, ey]);
        const reach = (w - eyeLength) / 2;
        return CrossSection.hull([disc(x, ey - reach, r), disc(x, ey + reach, r)]);
      };
      for (let w = wanted; w >= 5 - 1e-6; w = Math.round((w - 0.4) * 10) / 10) {
        for (let shift = 0; shift <= 4; shift += 0.2) {
          const hole = openingAt(ex + shift, w);
          if (inside(room, hole)) return { hole, narrowed: w < wanted };
        }
      }
      return { hole: openingAt(ex, eyeLength), narrowed: true };
    };
    let fitted = fitEye(eye[2]);
    if (eye[2] && fitted.narrowed) {
      if (options.eye) notes.push("Die Öse ist schmaler als gewünscht, weil die Grundform dort zu schmal ist.");
      // Two cords would not fit, so chance takes an opening that keeps its promise
      else [eye, fitted] = [SURPRISE_EYES[0], fitEye(null)];
    }
    const { hole } = fitted;

    const allowed = grow(body, -(FIELD_EDGE + BEVEL)).subtract(grow(hole, FIELD_TO_EYE));
    // Holes in the field belong to the motif that is replaced
    const fieldOutline = sized(field).reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a));
    const panel = largest(solid(reshape([fieldOutline], contour, bend)).intersect(allowed)).simplify(0.01);
    const bounds = panel.bounds();
    const [x0, y0] = bounds.min as TagPoint;
    const [x1, y1] = bounds.max as TagPoint;

    /** Holes on an even grid, as large as the field allows, and how much light they let through. */
    const drill = (count: number): any[] | null => {
      const random = chance(seed, 6);
      const split = x0 + (x1 - x0) * (count < 4 ? 0.52 : 0.46);
      const domain = panel.intersect(box(split - 0.4, y0 - 1, x1 + 1, y1 + 1));
      const light = 0.25 + random() * 0.4;
      const tilt = pick([-25, -12, 0, 12, 25], random);
      const start = Math.floor(random() * 5);
      const phases = [[0, 0], [0.5, 0.5], [0, 0.5], [0.5, 0], [0.25, 0.25]] as const;
      for (let d = HOLE_SIZES.max; d >= HOLE_SIZES.min - 1e-6; d -= 0.2) {
        const free = grow(domain, -(d / 2 + HOLE_WEB));
        if (free.area() < 0.01) continue;
        const b = free.bounds();
        const [cx, cy] = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2];
        const pitch = d + HOLE_WEB;
        for (const angle of [tilt, 0, 90]) {
          const [c, s] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
          for (let p = 0; p < phases.length; p++) {
            const [dx, dy] = phases[(start + p) % phases.length]!;
            const spots: Array<[number, number, number]> = [];
            for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) {
              const [u, v] = [(i + dx) * pitch, (k + dy) * pitch];
              const [x, y] = [cx + c * u - s * v, cy + s * u + c * v];
              if (x < b.min[0] || x > b.max[0] || y < b.min[1] || y > b.max[1]) continue;
              if (disc(x, y, 0.05).subtract(free).area() < 1e-4) spots.push([u * u + v * v, x, y]);
            }
            if (spots.length >= count) {
              const r = (HOLE_SIZES.min + (d - HOLE_SIZES.min) * light) / 2;
              return spots.sort((a, b2) => a[0] - b2[0] || a[1] - b2[1] || a[2] - b2[2]).slice(0, count).map(([, x, y]) => disc(x, y, r));
            }
          }
        }
      }
      return null;
    };

    /** Motifs of a pattern, as many and as large as fit into the area. */
    const draw = (pattern: SurprisePattern, space: any): any | null => {
      const random = chance(seed, 7);
      const region = grow(space, -MOTIF_EDGE);
      if (region.area() < 12) return null;
      const b = region.bounds();
      const [w, h] = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
      const [mx, my] = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2];
      const stroke = pick([1.2, 1.3, 1.4], random);
      let count = Math.min(pick([3, 4, 5], random), Math.max(2, Math.floor(w / 3.2)));
      const slant = (random() < 0.5 ? -1 : 1) * (0.1 + random() * 0.09);
      if (pattern === "circuit") count = Math.min(count, 3);
      if (pattern === "orbit") count = 2;
      if (pattern === "pulse") count = 1;
      const trace = (points: TagPoint[]) => joined(points.slice(1).map((q, i) => CrossSection.hull([disc(...points[i]!, stroke / 2), disc(...q, stroke / 2)])));
      const ring = (x: number, y: number, r: number, sides: number) =>
        trace(Array.from({ length: sides + 1 }, (_, i): TagPoint => [x + r * Math.sin((2 * Math.PI * i) / sides), y + r * Math.cos((2 * Math.PI * i) / sides)]));
      const shapesOf = (n: number, lx: number, ly: number): any[] => {
        if (pattern === "orbit") {
          const span = Math.min(lx, ly);
          const radii = (n > 1 ? [0.5, 0.15] : [0.42]).map((q) => q * span);
          if (radii.at(-1)! < stroke / 2 + 0.4) return [];
          return radii.map((r) => disc(mx, my, r + stroke / 2).subtract(disc(mx, my, r - stroke / 2)));
        }
        if (pattern === "circuit") {
          return Array.from({ length: n }, (_, i) => {
            const y = my + (n > 1 ? i / (n - 1) - 0.5 : 0) * ly * 0.66;
            const jog = ly * 0.14 * Math.sign(slant);
            const path: TagPoint[] = [[mx - lx * 0.47, y - jog / 2], [mx - lx * 0.14, y - jog / 2], [mx + lx * 0.12, y + jog / 2], [mx + lx * 0.47, y + jog / 2]];
            return joined([trace(path), disc(...path[0]!, stroke * 0.76), disc(...path[3]!, stroke * 0.76)]);
          });
        }
        return strokes(pattern, n, slant).map((line) => trace(line.map(([a, c]): TagPoint => [mx + a * lx, my + c * ly])));
      };
      if (pattern === "hex" || pattern === "grid") {
        // Fills the area with cells, as large as possible with at least three of them
        const large = 2.6 + random() * 1.2;
        for (const r of [large, large * 0.85, 2.2, 1.9]) {
          const cell = (x: number, y: number) => (pattern === "hex"
            ? ring(x, y, r - stroke / 2, 6)
            : grow(box(x - r * 0.7 + 0.3, y - r * 0.7 + 0.3, x + r * 0.7 - 0.3, y + r * 0.7 - 0.3), 0.3));
          const [px, py] = pattern === "hex" ? [r * Math.sqrt(3) + 1, r * 1.5 + 0.9] : [r * 1.4 + 1.1, r * 1.4 + 1.1];
          let best: any[] = [];
          for (const [dx, dy] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]] as const) {
            const cells: any[] = [];
            for (let i = -8; i <= 8; i++) for (let k = -8; k <= 8; k++) {
              const [x, y] = [mx + (i + dx + (pattern === "hex" && k % 2 ? 0.5 : 0)) * px, my + (k + dy) * py];
              if (Math.abs(x - mx) > w / 2 || Math.abs(y - my) > h / 2) continue;
              const one = cell(x, y);
              if (inside(region, one)) cells.push(one);
            }
            if (cells.length > best.length) best = cells;
          }
          if (best.length >= 3 || (r === 1.9 && best.length)) return joined(best);
        }
        return null;
      }
      const least = pattern === "pulse" || pattern === "orbit" ? 1 : 2;
      for (let n = count; n >= least; n--) {
        for (const sx of [0.94, 0.86, 0.76, 0.66, 0.54]) {
          for (const sy of [0.96, 0.88, 0.8, 0.7, 0.6, 0.48]) {
            const motifs = shapesOf(n, w * sx, h * sy);
            if (!motifs.length) continue;
            const all = joined(motifs);
            if (inside(region, all) && grow(all, MOTIF_GAP / 2).decompose().length === motifs.length) return all;
          }
        }
      }
      if (pattern === "orbit") return null;
      // Slanted and bent fields: lines across the whole field that end at its edge
      for (let n = count; n >= least; n--) {
        const cut = shapesOf(n, w * 0.96, h).map((line) => largest(grow(grow(line.intersect(region), -TAG_PRINT.detail / 2), TAG_PRINT.detail / 2))).filter((line) => line.area() > stroke * 3);
        if (cut.length < least) continue;
        const all = joined(cut);
        if (grow(all, MOTIF_GAP / 2).decompose().length === cut.length) return all;
      }
      return null;
    };

    const styles = chance(seed, 8);
    const patternByChance = pick(SURPRISE_PATTERNS, styles)[0];
    const holesByChance = Math.floor(styles() * 4);
    const [pattern, holes] = [options.pattern ?? patternByChance, options.holes ?? holesByChance];
    // What was chosen goes first; chance steps back. Wishes that exclude each other lose the holes before the pattern
    const others = options.pattern ? [] : SURPRISE_PATTERNS.map(([id]) => id).filter((id) => id !== pattern);
    const fewer = Array.from({ length: holes }, (_, i) => holes - 1 - i);
    const attempts: Array<[SurprisePattern, number]> = [
      [pattern, holes],
      ...(options.holes === undefined ? fewer.map((n): [SurprisePattern, number] => [pattern, n]) : []),
      ...others.map((id): [SurprisePattern, number] => [id, holes]),
      ...fewer.flatMap((n) => [pattern, ...others].map((id): [SurprisePattern, number] => [id, n])),
    ];
    const drilled = new Map<number, any[] | null>([[0, []]]);
    let result: { pattern: SurprisePattern; vents: any[]; motif: any } | null = null;
    for (const [id, n] of attempts) {
      if (!drilled.has(n)) drilled.set(n, drill(n));
      const vents = drilled.get(n);
      if (!vents) continue;
      const free = vents.length ? largest(panel.subtract(grow(joined(vents), HOLE_WEB - MOTIF_EDGE + 0.05)).intersect(box(x0 - 1, y0 - 1, x0 + (x1 - x0) * (n < 4 ? 0.52 : 0.46) - 0.4, y1 + 1))) : panel;
      const motif = draw(id, free);
      if (motif) {
        result = { pattern: id, vents, motif };
        break;
      }
    }
    const { vents, motif, pattern: drawn } = result ?? { vents: [], motif: null, pattern };
    if (options.holes !== undefined && vents.length < options.holes) notes.push(`Neben das Muster ${vents.length === 1 ? "passt nur 1 Loch" : vents.length ? `passen nur ${vents.length} Löcher` : "passt hier kein Loch"}.`);
    if (!motif) notes.push("Dieses Muster passt nicht in das Feld der Grundform.");

    const name = shapeNames.get(shape.formerId)!;
    return {
      seed,
      notes,
      choices: { shape: shape.formerId, contour, pattern: drawn, palette: palette[0], holes: Math.min(MAX_SURPRISE_HOLES, vents.length), eye: eye[0] },
      parameters: {
        family: "design",
        name: `Zufallsanhänger ${name} ${seed}`,
        thicknessMm: Math.max(4, round(source.thicknessMm, TAG_PRINT.layer)),
        bevelMm: BEVEL,
        bodyProfile: "flat",
        eyeClearanceMm: 0,
        colors: [...palette[2]] as [string, string, string],
        rearModule: "none",
        edges: [],
        layers: [
          layerFrom("base", "Grundkörper", "add", bodyLoops, { role: "base" }),
          layerFrom("eye", "Öse", "cut", loopsOf(hole), { role: "bore" }),
          layerFrom("field", "Feld", "inset", loopsOf(panel), { material: 1, depth: 0.6 }),
          ...(motif ? [layerFrom("pattern", "Muster", "relief", loopsOf(motif.simplify(0.01)), { material: 2, depth: source.layers.find((l) => l.op === "relief")?.depth ?? 0.8 })] : []),
          ...vents.map((v, i) => layerFrom(`hole-${i + 1}`, `Loch ${i + 1}`, "cut", loopsOf(v))),
        ],
      },
    };
  });
}
