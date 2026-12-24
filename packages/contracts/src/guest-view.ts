/** What visitors without an account get to see of a model: pictures and figures, never its geometry. */
import { encodeTagPath, tagLayerLoops, type TagLayer } from "./keychain-tags.js";
import type { GeometryPart, GeometryResult, PartFigures } from "./types.js";

/** A full turn of the model: `SPIN_STRIPS` pictures with `SPIN_COLUMNS` views each, next to each other. */
export const SPIN_STRIPS = 6;
export const SPIN_COLUMNS = 6;
export const SPIN_FRAMES = SPIN_STRIPS * SPIN_COLUMNS;
export const SPIN_FRAME = { width: 640, height: 400 } as const;

/** Reads off a part what the material estimate needs. */
export function partFigures(part: Pick<GeometryPart, "mesh" | "figures" | "boundsMm">): PartFigures {
  if (part.figures) return part.figures;
  const { mesh, boundsMm } = part;
  if (!mesh || mesh.indices.length === 0) return { surfaceMm2: null, heights: [[boundsMm.min[2], boundsMm.max[2]]] };
  return { surfaceMm2: surfaceMm2(mesh), heights: occupiedHeights(mesh) };
}

function surfaceMm2({ positions: v, indices }: NonNullable<GeometryPart["mesh"]>): number {
  let sum = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
    const [ux, uy, uz] = [v[b]! - v[a]!, v[b + 1]! - v[a + 1]!, v[b + 2]! - v[a + 2]!];
    const [wx, wy, wz] = [v[c]! - v[a]!, v[c + 1]! - v[a + 1]!, v[c + 2]! - v[a + 2]!];
    sum += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
  }
  return sum;
}

/** Plates of one colour with gaps in between are a single part in the file. */
function occupiedHeights({ positions: v, indices }: NonNullable<GeometryPart["mesh"]>): Array<[from: number, to: number]> {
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

/** Notes and readings shown next to a model. Everything else could hold outlines or cutting files and stays here. */
const GUEST_METADATA = ["qualityGates", "riskNotice", "plate", "pillPlate", "qrChecks", "wifiQrCheck", "derived", "assemblyAnalysis"];

/** The preview of a model without its geometry: no meshes, no drawing, no outlines. */
export function guestPreview(result: GeometryResult): GeometryResult {
  const { svgTopView: _drawing, metadata = {}, parts, ...rest } = result;
  return {
    ...rest,
    parts: parts.map((part) => {
      const { mesh: _mesh, ...shown } = part;
      return { ...shown, figures: partFigures(part) };
    }),
    metadata: Object.fromEntries(GUEST_METADATA.filter((key) => key in metadata).map((key) => [key, metadata[key]])),
  };
}

type Point = [number, number];

/** The box around an outline. Sizes and positions next to the pictures stay right, the shape itself does not show. */
function boxAround(loops: ReadonlyArray<ReadonlyArray<readonly [number, number]>>): Point[] {
  const xs = loops.flatMap((loop) => loop.map((p) => p[0]));
  const ys = loops.flatMap((loop) => loop.map((p) => p[1]));
  if (!xs.length) return [];
  const [x0, x1] = xs.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  const [y0, y1] = ys.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

/** The settings of a template without drawn outlines: together with the thickness they would be the model. */
export function guestParameters(parameters: Record<string, unknown>): Record<string, unknown> {
  const { layers, drawing } = parameters as { layers?: unknown; drawing?: { areas?: unknown } };
  return {
    ...parameters,
    ...(Array.isArray(layers)
      ? {
          layers: (layers as TagLayer[]).map((layer) => {
            if (!layer.path) return layer;
            const { smooth: _smooth, ...shown } = layer;
            return { ...shown, path: encodeTagPath([boxAround(tagLayerLoops(layer))]) };
          }),
        }
      : {}),
    ...(Array.isArray(drawing?.areas)
      ? {
          drawing: {
            ...drawing,
            areas: (drawing.areas as Array<{ points: Point[] }>).map(({ points, loops: _loops, smooth: _smooth, ...area }: any) => ({ ...area, smooth: false, points: boxAround([points]) })),
          },
        }
      : {}),
  };
}
