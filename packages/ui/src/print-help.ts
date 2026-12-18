import type { GeometryPart } from "@funkonext/contracts";

/** Density in g/cm³. */
export const FILAMENTS = { PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21 } as const;
export type Filament = keyof typeof FILAMENTS;

/** Walls, floors and lids that are printed solid, as usual with two lines of a 0.4 mm nozzle. */
const SHELL_MM = 0.85;
/** Cross-section of 1.75 mm filament in mm². */
const FILAMENT_AREA = Math.PI * 0.875 ** 2;
/** Colours may reach this far into each other: raised letters start slightly inside the plate. */
const TOLERANCE_MM = 0.3;

type Part = Pick<GeometryPart, "role" | "colorHex" | "volumeMm3" | "boundsMm"> & { mesh?: GeometryPart["mesh"] };

const printed = (parts: readonly Part[]) => parts.filter((p) => p.role !== "hardware_reference" && p.volumeMm3 > 0);
const colorOf = (p: Part) => (p.colorHex ?? "#888888").toUpperCase();

function surfaceMm2(mesh: NonNullable<Part["mesh"]>): number {
  const { positions: v, indices } = mesh;
  let sum = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
    const [ux, uy, uz] = [v[b]! - v[a]!, v[b + 1]! - v[a + 1]!, v[b + 2]! - v[a + 2]!];
    const [wx, wy, wz] = [v[c]! - v[a]!, v[c + 1]! - v[a + 1]!, v[c + 2]! - v[a + 2]!];
    sum += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
  }
  return sum;
}

export interface MaterialUse {
  colorHex: string;
  grams: number;
  metres: number;
  euros: number;
}

/** Estimated filament per colour: solid walls plus loose filling, without supports and brim. */
export function estimateMaterial(parts: readonly Part[], filament: Filament, infillPercent: number, eurosPerKg: number): MaterialUse[] {
  const byColor = new Map<string, number>();
  for (const part of printed(parts)) {
    const shell = part.mesh ? Math.min(part.volumeMm3, surfaceMm2(part.mesh) * SHELL_MM) : part.volumeMm3;
    const used = shell + ((part.volumeMm3 - shell) * infillPercent) / 100;
    byColor.set(colorOf(part), (byColor.get(colorOf(part)) ?? 0) + used);
  }
  return [...byColor].map(([colorHex, mm3]) => {
    const grams = (mm3 / 1000) * FILAMENTS[filament];
    return { colorHex, grams, metres: mm3 / FILAMENT_AREA / 1000, euros: (grams / 1000) * eurosPerKg };
  });
}

export type ColorPlan =
  | { kind: "single" }
  /** Printable on any printer by changing the filament at the given heights. */
  | { kind: "swap"; first: string; swaps: Array<{ atMm: number; colorHex: string }> }
  /** Colours share layers. `apart` means every part has a single colour and stands by itself. */
  | { kind: "mixed"; apart: boolean };

/** Heights at which a part has material. Plates of one colour with gaps in between are a single part in the file. */
function occupiedHeights({ mesh, boundsMm }: Part): Array<[from: number, to: number]> {
  if (!mesh || mesh.indices.length === 0) return [[boundsMm.min[2], boundsMm.max[2]]];
  const { positions: v, indices } = mesh;
  const spans: Array<[number, number]> = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [v[indices[i]! * 3 + 2]!, v[indices[i + 1]! * 3 + 2]!, v[indices[i + 2]! * 3 + 2]!];
    spans.push([Math.min(a, b, c), Math.max(a, b, c)]);
  }
  // Every height with material is crossed by the side walls of a closed body
  spans.sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [from, to] of spans) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 0.01) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out.filter(([from, to]) => to - from > 0.01);
}

/** Finds out whether a multi-coloured model can be printed by changing the filament in between. */
export function planColors(parts: readonly Part[]): ColorPlan {
  const items = printed(parts);
  const layers = items.map((p) => ({ color: colorOf(p), heights: occupiedHeights(p) }));
  if (new Set(items.map(colorOf)).size < 2) return { kind: "single" };
  const levels = [...new Set(layers.flatMap((l) => l.heights.flat()))].sort((a, b) => a - b);
  const sequence: Array<{ from: number; color: string }> = [];
  let mixed = false;
  for (let i = 0; i + 1 < levels.length; i++) {
    const [from, to] = [levels[i]!, levels[i + 1]!];
    const z = (from + to) / 2;
    const colors = [...new Set(layers.filter((l) => l.heights.some(([lo, hi]) => lo < z && hi > z)).map((l) => l.color))];
    if (colors.length > 1) {
      if (i > 0 && i + 2 < levels.length && to - from <= TOLERANCE_MM) continue;
      mixed = true;
      break;
    }
    const color = colors[0];
    if (color && sequence[sequence.length - 1]?.color !== color) sequence.push({ from, color });
  }
  if (!mixed && sequence.length > 1) {
    return { kind: "swap", first: sequence[0]!.color, swaps: sequence.slice(1).map((s) => ({ atMm: Math.round((s.from - levels[0]!) * 100) / 100, colorHex: s.color })) };
  }
  const overlapsAside = (a: Part, b: Part) =>
    [0, 1].every((k) => a.boundsMm.min[k]! < b.boundsMm.max[k]! - 0.05 && b.boundsMm.min[k]! < a.boundsMm.max[k]! - 0.05);
  return { kind: "mixed", apart: !items.some((a, i) => items.slice(i + 1).some((b) => colorOf(a) !== colorOf(b) && overlapsAside(a, b))) };
}
