import { partFigures, type GeometryPart } from "@funkonext/contracts";

/** Density in g/cm³. */
export const FILAMENTS = { PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21 } as const;
export type Filament = keyof typeof FILAMENTS;

/** Walls, floors and lids that are printed solid, as usual with two lines of a 0.4 mm nozzle. */
const SHELL_MM = 0.85;
/** Cross-section of 1.75 mm filament in mm². */
const FILAMENT_AREA = Math.PI * 0.875 ** 2;
/** Colours may reach this far into each other: raised letters start slightly inside the plate. */
const TOLERANCE_MM = 0.3;

type Part = Pick<GeometryPart, "role" | "colorHex" | "volumeMm3" | "boundsMm" | "mesh" | "figures">;

const printed = (parts: readonly Part[]) => parts.filter((p) => p.role !== "hardware_reference" && p.volumeMm3 > 0);
const colorOf = (p: Part) => (p.colorHex ?? "#888888").toUpperCase();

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
    const { surfaceMm2 } = partFigures(part);
    const shell = surfaceMm2 === null ? part.volumeMm3 : Math.min(part.volumeMm3, surfaceMm2 * SHELL_MM);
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

/** Finds out whether a multi-coloured model can be printed by changing the filament in between. */
export function planColors(parts: readonly Part[]): ColorPlan {
  const items = printed(parts);
  const layers = items.map((p) => ({ color: colorOf(p), heights: partFigures(p).heights }));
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
