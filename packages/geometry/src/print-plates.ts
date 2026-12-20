import type { GeometryPart } from "@funkonext/contracts";
import { exportPlate3mf, printableParts } from "./exporters.js";

/** Room between two objects, enough to take them off one by one. */
const GAP = 3;
/** A slicer has to open the file, and the server has to hold one plate in memory. Enough for 60 names in script on a large bed. */
const MAX_PLATE_TRIANGLES = 1_600_000;

/** One model as it lies on a plate. */
export interface PlateItem {
  parts: GeometryPart[];
  /** Places in mm from the front left corner of the bed, one per copy. */
  places: Array<{ x: number; y: number; z: number; turned: boolean }>;
}
export interface FinishedPlate {
  bytes: Uint8Array;
  /** What was handed to `add`, in the order of the plate. */
  refs: string[];
}

interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

const boxOf = (parts: GeometryPart[]): Box => {
  const side = (pick: "min" | "max") => [0, 1, 2].map((a) => Math[pick](...parts.map((p) => p.boundsMm[pick][a]!))) as [number, number, number];
  return { min: side("min"), max: side("max") };
};

/** Lays models side by side, row by row. A plate is written as soon as it is full, so only one is held in memory. */
export class PlatePacker {
  private items: Array<PlateItem & { box: Box }> = [];
  private refs: string[] = [];
  private triangles = 0;
  private row = { x: 0, y: 0, depth: 0 };
  private used: [number, number] = [0, 0];

  constructor(
    private readonly bed: { nominalMm: readonly [number, number, number]; usableMm: readonly [number, number, number] },
    private readonly meta: { title: string; engineVersion: string; inputDigest: string },
    private readonly onPlate: (plate: FinishedPlate) => void
  ) {}

  /** Returns false if the model is larger than the plate. Copies have to hand over the same list of parts. */
  public add(parts: GeometryPart[], ref: string): boolean {
    const included = printableParts(parts);
    if (!included.length) return false;
    const box = boxOf(included);
    const [w, d, h] = [0, 1, 2].map((a) => box.max[a]! - box.min[a]!) as [number, number, number];
    const [bedX, bedY, bedZ] = this.bed.usableMm;
    const fits = (a: number, b: number) => a <= bedX && b <= bedY;
    const turned = !fits(w, d);
    if (h > bedZ || (turned && !fits(d, w))) return false;
    const [sx, sy] = turned ? [d, w] : [w, d];
    const triangles = included.reduce((sum, p) => sum + p.mesh!.triangleCount, 0);

    const known = this.items.at(-1)?.parts === parts;
    if (!known && this.items.length && this.triangles + triangles > MAX_PLATE_TRIANGLES) this.finish();
    if (this.row.x > 0 && this.row.x + sx > bedX) this.row = { x: 0, y: this.row.y + this.row.depth + GAP, depth: 0 };
    if (this.row.y + sy > bedY) this.finish();

    let item = this.items.at(-1);
    if (item?.parts !== parts) {
      item = { parts, places: [], box };
      this.items.push(item);
      this.triangles += triangles;
    }
    const { x, y } = this.row;
    item.places.push({ x: turned ? x + box.max[1] : x - box.min[0], y: turned ? y - box.min[0] : y - box.min[1], z: -box.min[2], turned });
    this.refs.push(ref);
    this.row = { x: x + sx + GAP, y, depth: Math.max(this.row.depth, sy) };
    this.used = [Math.max(this.used[0], x + sx), Math.max(this.used[1], y + sy)];
    return true;
  }

  /** Writes the plate that has been started. */
  public finish(): void {
    if (this.items.length) {
      // In the middle of the bed
      const [ox, oy] = [0, 1].map((a) => (this.bed.nominalMm[a]! - this.used[a]!) / 2) as [number, number];
      const placed = this.items.map(({ parts, places }) => ({ parts, places: places.map((p) => ({ ...p, x: p.x + ox, y: p.y + oy })) }));
      this.onPlate({ bytes: exportPlate3mf(placed, this.meta), refs: this.refs });
    }
    Object.assign(this, { items: [], refs: [], triangles: 0, row: { x: 0, y: 0, depth: 0 }, used: [0, 0] });
  }
}
