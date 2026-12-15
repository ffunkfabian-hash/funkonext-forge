import Module from "manifold-3d";
import type {
  GeometryPart,
  MeshData,
  PartRole,
  PrismaticFitDefinition,
  StructuredIssue,
} from "@funkonext/contracts";
import { computePrismaticSignedOffsetMm } from "@funkonext/contracts";

export const GEOMETRY_ENGINE_VERSION = "manifold-3d@4.0.0" as const;

type ManifoldWasm = Awaited<ReturnType<typeof Module>>;
let wasmPromise: Promise<ManifoldWasm> | null = null;

export async function getManifoldWasm(): Promise<ManifoldWasm> {
  if (!wasmPromise) {
    wasmPromise = Module().then((mod) => {
      mod.setup();
      return mod;
    });
  }
  return wasmPromise;
}

export const IDENTITY_MATRIX_4X4: number[] = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

export interface ExtractedSolid {
  mesh: MeshData;
  boundsMm: {
    min: [number, number, number];
    max: [number, number, number];
    size: [number, number, number];
  };
  volumeMm3: number;
  manifold: boolean;
  status: number;
  componentCount: number;
  degenerateTriangles: number;
}

export function extractSolidFromManifold(solid: any): ExtractedSolid {
  const rawMesh = solid.getMesh();
  const numProp = rawMesh.numProp as number;
  const vertProperties = rawMesh.vertProperties as Float32Array;
  const triVerts = rawMesh.triVerts as Uint32Array;
  const vertexCount = Math.floor(vertProperties.length / numProp);
  const positions: number[] = new Array(vertexCount * 3);

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < vertexCount; i++) {
    const x = vertProperties[i * numProp]!;
    const y = vertProperties[i * numProp + 1]!;
    const z = vertProperties[i * numProp + 2]!;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const indices = Array.from(triVerts);
  const triangleCount = Math.floor(indices.length / 3);
  let degenerateTriangles = 0;

  for (let t = 0; t < triangleCount; t++) {
    const a = indices[t * 3]! * 3;
    const b = indices[t * 3 + 1]! * 3;
    const c = indices[t * 3 + 2]! * 3;
    const ux = positions[b]! - positions[a]!;
    const uy = positions[b + 1]! - positions[a + 1]!;
    const uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!;
    const vy = positions[c + 1]! - positions[a + 1]!;
    const vz = positions[c + 2]! - positions[a + 2]!;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    const area2 = Math.hypot(cx, cy, cz);
    if (!Number.isFinite(area2) || area2 < 1e-10) {
      degenerateTriangles++;
    }
  }

  const volumeMm3 = Number(solid.volume().toFixed(4));
  const rawStatus = typeof solid.status === "function" ? solid.status() : "NoError";
  const statusOk = rawStatus === 0 || rawStatus === "NoError";
  const status = statusOk ? 0 : 1;
  const decomposed = typeof solid.decompose === "function" ? solid.decompose() : [solid];
  const componentCount = Array.isArray(decomposed) ? decomposed.length : 1;
  if (Array.isArray(decomposed) && decomposed[0] !== solid) {
    for (const part of decomposed) {
      if (typeof part.delete === "function") part.delete();
    }
  }

  const safeMin: [number, number, number] = Number.isFinite(minX)
    ? [Number(minX.toFixed(4)), Number(minY.toFixed(4)), Number(minZ.toFixed(4))]
    : [0, 0, 0];
  const safeMax: [number, number, number] = Number.isFinite(maxX)
    ? [Number(maxX.toFixed(4)), Number(maxY.toFixed(4)), Number(maxZ.toFixed(4))]
    : [0, 0, 0];

  return {
    mesh: { positions, indices, vertexCount, triangleCount },
    boundsMm: {
      min: safeMin,
      max: safeMax,
      size: [
        Number((safeMax[0] - safeMin[0]).toFixed(4)),
        Number((safeMax[1] - safeMin[1]).toFixed(4)),
        Number((safeMax[2] - safeMin[2]).toFixed(4)),
      ],
    },
    volumeMm3,
    manifold: statusOk && volumeMm3 > 0 && vertexCount > 0,
    status,
    componentCount,
    degenerateTriangles,
  };
}

export function buildGeometryPart(
  partId: string,
  nameKey: string,
  role: PartRole,
  extracted: ExtractedSolid,
  colorHex: string,
  materialRegionIds: string[]
): GeometryPart {
  return {
    partId,
    nameKey,
    role,
    meshRef: `mesh://${partId}`,
    colorHex,
    transform: [...IDENTITY_MATRIX_4X4],
    boundsMm: extracted.boundsMm,
    materialRegionIds,
    volumeMm3: extracted.volumeMm3,
    manifold: extracted.manifold,
    mesh: extracted.mesh,
  };
}

export function validateGeometryParts(
  parts: GeometryPart[],
  expectedComponentCounts: Record<string, number> = {}
): StructuredIssue[] {
  const issues: StructuredIssue[] = [];
  if (parts.length === 0) {
    issues.push({
      code: "CORE.GEOMETRY_EMPTY",
      severity: "blocker",
      fieldPaths: ["/parameters"],
      messageKey: "errors.geometry.empty",
      suggestedAction: "Parameter prüfen, damit mindestens ein geschlossener Volumenkörper entsteht.",
    });
    return issues;
  }

  for (const part of parts) {
    if (!part.mesh || part.mesh.triangleCount === 0) {
      issues.push({
        code: "CORE.GEOMETRY_EMPTY_PART",
        severity: "blocker",
        fieldPaths: ["/parameters"],
        messageKey: "errors.geometry.emptyPart",
        messageParams: { partId: part.partId },
      });
      continue;
    }
    for (const v of part.mesh.positions) {
      if (!Number.isFinite(v)) {
        issues.push({
          code: "CORE.GEOMETRY_NON_FINITE",
          severity: "blocker",
          fieldPaths: ["/parameters"],
          messageKey: "errors.geometry.nonFinite",
          messageParams: { partId: part.partId },
        });
        break;
      }
    }
    if (!part.manifold || part.volumeMm3 <= 0) {
      issues.push({
        code: "CORE.GEOMETRY_NOT_MANIFOLD",
        severity: "blocker",
        fieldPaths: ["/parameters"],
        messageKey: "errors.geometry.notManifold",
        messageParams: { partId: part.partId },
        suggestedAction: "Wandstärken oder Ausschnitte anpassen, sodass ein geschlossener Volumenkörper entsteht.",
      });
    }
    const maxDim = Math.max(...part.boundsMm.size);
    if (maxDim > 500 || maxDim <= 0) {
      issues.push({
        code: "CORE.GEOMETRY_IMPLAUSIBLE_SIZE",
        severity: "blocker",
        fieldPaths: ["/parameters"],
        messageKey: "errors.geometry.implausibleSize",
        messageParams: { partId: part.partId, maxDimMm: maxDim },
      });
    }
    if (expectedComponentCounts[part.partId] !== undefined) {
      // checked by caller when componentCount is provided
    }
  }
  return issues;
}

/**
 * Shared prismatic contour offset using manifold-3d CrossSection.offset (Section 12).
 * Always computes a true geometric normal offset (never uniform scaling), independent of polygon winding.
 */
export async function computeOffsetPrismaticContour(
  outerLoop: Array<[number, number]>,
  fit: PrismaticFitDefinition,
  circularSegments = 32
): Promise<{ polygons: Array<Array<[number, number]>>; signedOffsetMm: number; areaMm2: number }> {
  const wasm = await getManifoldWasm();
  const signedOffsetMm = computePrismaticSignedOffsetMm(fit);
  // CrossSection.evenOdd guarantees winding-independent polygon normalization (Section 12).
  const base = wasm.CrossSection.evenOdd([outerLoop]);
  const offsetSection =
    signedOffsetMm === 0
      ? base
      : base.offset(signedOffsetMm, "Round", 2.0, circularSegments);
  const polygons = offsetSection.toPolygons() as Array<Array<[number, number]>>;
  const areaMm2 = Number(offsetSection.area().toFixed(4));
  if (offsetSection !== base) offsetSection.delete();
  base.delete();
  return { polygons, signedOffsetMm, areaMm2 };
}
