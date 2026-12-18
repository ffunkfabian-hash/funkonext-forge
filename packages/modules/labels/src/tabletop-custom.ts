/** Geometry of self-built pieces: figures stacked from parts and shapes drawn on the sheet. */
import { BALL_REST, drawingLoops, mirrorPoints, type DrawingAreaKind, type FigurePart, type FigurePartShape, type GameDrawing } from "@funkonext/contracts";
import { outlinesTooTangled } from "@funkonext/geometry";

type Pt = [number, number];

/** Cross-section of a part, centred, `width` mm across. */
function partSection(CrossSection: any, shape: FigurePartShape, width: number): any {
  const r = width / 2;
  switch (shape) {
    case "square":
      return CrossSection.square([width * 0.88, width * 0.88], true).offset(width * 0.06, "Round", 2, 32);
    case "hexagon":
      return CrossSection.circle(width / Math.sqrt(3), 6);
    case "star":
      return CrossSection.evenOdd([
        Array.from({ length: 10 }, (_, i): Pt => {
          const a = Math.PI / 2 + (i * Math.PI) / 5;
          const q = i % 2 ? r * 0.52 : r * 1.05;
          return [Math.cos(a) * q, Math.sin(a) * q];
        }),
      ]);
    case "heart": {
      const tip = CrossSection.circle(r * 0.08, 16).translate([0, -r * 0.88]);
      const half = (side: number) => CrossSection.hull([CrossSection.circle(r * 0.54, 48).translate([side * r * 0.46, r * 0.34]), tip]);
      return half(-1).add(half(1));
    }
    default:
      return CrossSection.circle(r, 72);
  }
}

export interface StackResult {
  /** Solids in the first and the second colour; `b` is null when no part uses the second colour. */
  a: any;
  b: any | null;
  heightMm: number;
  /** Parts (counted from the bottom, starting at 1) below which a 45° slope was added, with its height. */
  slopes: Array<{ part: number; heightMm: number }>;
  /** Parts that widen upwards faster than 45°. */
  steep: number[];
}

const isRound = (shape: FigurePartShape) => shape === "round" || shape === "ball";
const restWidth = (part: FigurePart) => (part.shape === "ball" ? part.bottomMm * BALL_REST : part.bottomMm);

/** Stacks the parts from the bottom up. Where a part sticks out over the one below, a 45° slope carries it. */
export function buildFigureStack(Manifold: any, CrossSection: any, parts: FigurePart[], twoColors: boolean): StackResult {
  const solids: { a: any[]; b: any[] } = { a: [], b: [] };
  const slopes: StackResult["slopes"] = [];
  const steep: number[] = [];
  const useB = twoColors && parts.some((p) => p.accent) && parts.some((p) => !p.accent);
  let z = 0;
  let below: { section: any; width: number; round: boolean } | null = null;

  parts.forEach((part, i) => {
    const target = useB && part.accent ? solids.b : solids.a;
    const bottomWidth = restWidth(part);
    const bottom = partSection(CrossSection, part.shape, bottomWidth);

    if (below) {
      // A ledge of up to 0.6 mm prints cleanly on its own
      const STEP = 0.25;
      let reach = 0;
      const support = below.section;
      const overlap = bottom.subtract(support.offset(0.6, "Round", 2, 48)).area() > 0.2;
      if (overlap) {
        do reach += STEP;
        while (reach < 40 && bottom.subtract(support.offset(reach + 0.1, "Round", 2, 48)).area() > 0.05);
        if (below.round && isRound(part.shape)) {
          reach = Math.max(STEP, (bottomWidth - below.width) / 2);
          target.push(Manifold.cylinder(reach, below.width / 2, bottomWidth / 2, 72).translate([0, 0, z]));
        } else {
          for (let s = 1; s * STEP <= reach + 1e-6; s++) {
            target.push(support.offset(s * STEP, "Round", 2, 48).intersect(bottom).extrude(STEP).translate([0, 0, z + (s - 1) * STEP]));
          }
        }
        z += reach;
        slopes.push({ part: i + 1, heightMm: Math.round(reach * 10) / 10 });
      }
    }

    if (part.shape === "ball") {
      const r = part.bottomMm / 2;
      const next = parts[i + 1];
      const cutRadius = next ? Math.min(r * BALL_REST, Math.max(0.75, restWidth(next) / 2)) : 0;
      const from = -Math.PI / 4;
      const to = next ? Math.acos(cutRadius / r) : Math.PI / 2;
      const outline: Pt[] = [[0, -r * BALL_REST]];
      for (let k = 0; k <= 24; k++) {
        const angle = from + ((to - from) * k) / 24;
        outline.push([k === 24 && !next ? 0 : Math.cos(angle) * r, Math.sin(angle) * r]);
      }
      if (next) outline.push([0, Math.sin(to) * r]);
      target.push(Manifold.revolve([outline], 72).translate([0, 0, z + r * BALL_REST]));
      z += r * BALL_REST + Math.sin(to) * r;
      below = { section: CrossSection.circle(Math.max(0.4, cutRadius), 72), width: cutRadius * 2, round: true };
    } else {
      const scale = part.topMm / part.bottomMm;
      target.push(bottom.extrude(part.heightMm, 0, 0, [scale, scale]).translate([0, 0, z]));
      if ((part.topMm - part.bottomMm) / 2 > part.heightMm * 1.1) steep.push(i + 1);
      z += part.heightMm;
      below = { section: partSection(CrossSection, part.shape, part.topMm), width: part.topMm, round: isRound(part.shape) };
    }
  });

  return {
    a: Manifold.union(solids.a),
    b: solids.b.length ? Manifold.union(solids.b) : null,
    heightMm: z,
    slopes,
    steep,
  };
}

/** Outlines of one area as they are built, with their mirror image if the drawing is symmetrical. */
const areaLoops = (drawing: GameDrawing, area: GameDrawing["areas"][number]) => {
  const loops = drawingLoops(area);
  return drawing.mirror ? [loops, loops.map(mirrorPoints)] : [loops];
};

export const drawingTooTangled = (drawing: GameDrawing): boolean => outlinesTooTangled(drawing.areas.flatMap((a) => areaLoops(drawing, a).flat()));

/** Printed shape of a drawing in sheet units: the outline without its holes, and the areas in the second colour. */
export function drawingSections(CrossSection: any, drawing: GameDrawing): { outline: any; details: any | null } | null {
  const collect = (kind: DrawingAreaKind): any | null => {
    const parts = drawing.areas
      .filter((a) => a.kind === kind)
      .flatMap((a) => areaLoops(drawing, a));
    // A single outline may cross itself when drawn by hand and is then filled completely
    return parts.length
      ? CrossSection.union(parts.map((loops) => (loops.length > 1 ? CrossSection.evenOdd(loops) : CrossSection.nonZero(loops))))
      : null;
  };
  let outline = collect("fill");
  if (!outline) return null;
  const holes = collect("hole");
  if (holes) outline = outline.subtract(holes);
  if (outline.area() < 4) return null;
  const details = collect("accent")?.intersect(outline) ?? null;
  return { outline, details: details && details.area() > 0.5 ? details : null };
}

/** Area (mm²) of the thickest spot that a 0.4 mm nozzle cannot form. */
export function thinArea(section: any): number {
  const lost = section.subtract(section.offset(-0.38, "Round", 2, 24).offset(0.42, "Round", 2, 24));
  return Math.max(0, ...lost.decompose().map((c: any) => c.area()));
}
