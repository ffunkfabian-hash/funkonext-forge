import Module from "manifold-3d";
import type {
  GeometryPart,
  MeshData,
  PartRole,
  PrismaticFitDefinition,
  StructuredIssue,
} from "@funkonext/contracts";
import { PREVIEW_ASSEMBLY_MAX_TRIANGLES, computePrismaticSignedOffsetMm, normalizeHex } from "@funkonext/contracts";

export const GEOMETRY_ENGINE_VERSION = "manifold-3d@4.0.0" as const;

export type ManifoldWasm = Awaited<ReturnType<typeof Module>>;
let wasmPromise: Promise<ManifoldWasm> | null = null;
/** Set once the module has loaded, so synchronous validators inside a build can use it. */
let loadedWasm: ManifoldWasm | null = null;

export async function getManifoldWasm(): Promise<ManifoldWasm> {
  if (!wasmPromise) {
    wasmPromise = Module().then((mod) => {
      mod.setup();
      trackCreatedSolids(mod);
      loadedWasm = mod;
      return mod;
    });
  }
  return wasmPromise;
}

type WasmHandle = { delete(): void; isDeleted(): boolean };
let openScope: Set<WasmHandle> | null = null;

/**
 * Makes every Manifold/CrossSection that is created while a scope is open register itself there, including the
 * unnamed intermediates of chained calls such as `Manifold.cylinder(…).translate(…)`.
 */
function trackCreatedSolids(mod: ManifoldWasm) {
  const target = mod as unknown as Record<"Manifold" | "CrossSection", any>;
  const isHandle = (v: unknown) => typeof (v as WasmHandle | null)?.isDeleted === "function";
  const remember = (result: unknown) => {
    if (openScope) {
      for (const v of Array.isArray(result) ? result : [result]) {
        if (isHandle(v)) openScope.add(v as WasmHandle);
      }
    }
    return result;
  };

  // The instance methods sit further up the prototype chain, part of it shared by both classes.
  const owners = new Set<any>();
  for (const cls of [target.Manifold, target.CrossSection]) {
    owners.add(cls);
    for (let p = cls.prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) owners.add(p);
  }
  const keep = new Set(["constructor", "prototype", "delete", "deleteLater", "isDeleted", "isAliasOf"]);
  for (const owner of owners) {
    for (const name of Object.getOwnPropertyNames(owner)) {
      const desc = Object.getOwnPropertyDescriptor(owner, name)!;
      if (keep.has(name) || typeof desc.value !== "function" || !desc.writable) continue;
      const original = desc.value as (...args: unknown[]) => unknown;
      owner[name] = function (this: unknown, ...args: unknown[]) {
        return remember(original.apply(this, args));
      };
    }
  }
  for (const key of ["Manifold", "CrossSection"] as const) {
    target[key] = new Proxy(target[key], {
      construct: (cls, args) => remember(Reflect.construct(cls, args)) as object,
    });
  }
}

/**
 * Runs one geometry build and frees every WASM solid it created, also when it throws. JavaScript's garbage
 * collector does not see WASM memory, so anything not freed here stays allocated for the life of the process.
 *
 * `build` must be synchronous: that keeps concurrent requests from sharing a scope. It must return plain data
 * (extracted meshes, numbers, strings), never a Manifold or CrossSection.
 */
export async function withManifoldScope<T extends object & { then?: never }>(build: (wasm: ManifoldWasm) => T): Promise<T> {
  const wasm = await getManifoldWasm();
  const outer = openScope;
  const scope = new Set<WasmHandle>();
  openScope = scope;
  try {
    return build(wasm);
  } finally {
    openScope = outer;
    for (const handle of scope) {
      try {
        if (!handle.isDeleted()) handle.delete();
      } catch (err) {
        // Must not hide the build's own result or error, nor keep the remaining solids alive
        console.error("[geometry] WASM-Objekt konnte nicht freigegeben werden:", err);
      }
    }
  }
}

/**
 * Merges overlapping outlines of one colour, e.g. the joined letters of a script font, which an even-odd fill would
 * turn into holes. Needs the loaded module; before that the outlines are returned unchanged.
 */
export function mergeOverlappingOutlines(polygons: Array<Array<[number, number]>>): Array<Array<[number, number]>> {
  if (!loadedWasm || polygons.length < 2) return polygons;
  const section = loadedWasm.CrossSection.nonZero(polygons);
  try {
    return section.toPolygons() as Array<Array<[number, number]>>;
  } finally {
    section.delete();
  }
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
    // Ends up in pages, pictures and 3MF files: nothing but a colour may get through
    colorHex: normalizeHex(colorHex, "#888888"),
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
  expectedComponentCounts: Record<string, number> = {},
  /**
   * The request being built. The quick "preview" quality profile runs the assembly check only up to
   * `PREVIEW_ASSEMBLY_MAX_TRIANGLES`; the "standard" and "export" profiles always run it.
   */
  request?: { qualityProfile?: string }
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
  }
  const triangles = parts.reduce((sum, part) => sum + (part.mesh?.triangleCount ?? 0), 0);
  const tooSlowForPreview = request?.qualityProfile === "preview" && triangles > PREVIEW_ASSEMBLY_MAX_TRIANGLES;
  if (loadedWasm && !tooSlowForPreview && !issues.some((i) => i.severity === "blocker")) {
    try {
      issues.push(...validatePartAssembly(loadedWasm, parts, { expectedComponentCounts }));
    } catch (err) {
      // This check only adds warnings, so it must never stop a build that is otherwise fine
      issues.push({
        code: "CORE.ASSEMBLY_CHECK_SKIPPED",
        severity: "warning",
        fieldPaths: ["/parameters"],
        messageKey: "Ob alle Teile zusammenhängen und aufliegen, konnte nicht geprüft werden. Bitte die Vorschau im Slicer ansehen.",
        messageParams: { reason: String((err as Error)?.message ?? err).slice(0, 200) },
      });
    }
  }
  return issues;
}

/** Overlap between two printable parts that a slicer can no longer resolve (≈ one 0.4 mm line × 0.2 mm layer × 0.6 mm). */
export const ASSEMBLY_OVERLAP_LIMIT_MM3 = 0.05;
/** A separate solid smaller than this is a cutting leftover, not a designed part. */
export const ASSEMBLY_FRAGMENT_LIMIT_MM3 = 0.5;
/** Lowest point above the bed that still counts as bed contact. */
export const ASSEMBLY_BED_TOLERANCE_MM = 0.05;

export interface AssemblyCheckReport {
  overlaps: Array<{ a: string; b: string; volumeMm3: number }>;
  floating: Array<{ minZMm: number; volumeMm3: number }>;
  fragments: Array<{ volumeMm3: number }>;
  componentMismatches: Array<{ partId: string; expected: number; actual: number }>;
  durationMs: number;
}

/**
 * Checks all printable parts together (G6): colour bodies must not overlap, every connected solid must rest on the
 * bed or on another part, no tiny loose fragment may remain, and parts with a known component count must keep it.
 * Runs synchronously on the meshes of the result and frees every solid it creates.
 */
export function checkPartAssembly(
  wasm: ManifoldWasm,
  parts: GeometryPart[],
  options: { expectedComponentCounts?: Record<string, number> } = {}
): AssemblyCheckReport {
  const t0 = Date.now();
  const report: AssemblyCheckReport = { overlaps: [], floating: [], fragments: [], componentMismatches: [], durationMs: 0 };
  const printable = parts.filter((p) => p.role !== "hardware_reference" && p.mesh && p.mesh.triangleCount > 0);
  if (printable.length === 0) return report;
  const created: WasmHandle[] = [];
  const keep = <T>(h: T) => {
    created.push(h as unknown as WasmHandle);
    return h;
  };
  try {
    const solids = printable.map((part) => {
      const mesh = new wasm.Mesh({
        numProp: 3,
        vertProperties: new Float32Array(part.mesh!.positions),
        triVerts: new Uint32Array(part.mesh!.indices),
      });
      mesh.merge();
      return keep(new wasm.Manifold(mesh));
    });

    for (let i = 0; i < printable.length; i++) {
      for (let j = i + 1; j < printable.length; j++) {
        const a = printable[i]!.boundsMm;
        const b = printable[j]!.boundsMm;
        let disjoint = false;
        for (let ax = 0; ax < 3; ax++) {
          if (a.min[ax]! >= b.max[ax]! || b.min[ax]! >= a.max[ax]!) disjoint = true;
        }
        if (disjoint) continue;
        const volume = keep(solids[i]!.intersect(solids[j]!)).volume();
        if (volume > ASSEMBLY_OVERLAP_LIMIT_MM3) {
          report.overlaps.push({ a: printable[i]!.partId, b: printable[j]!.partId, volumeMm3: Number(volume.toFixed(3)) });
        }
      }
    }

    const union = solids.length === 1 ? solids[0]! : keep(wasm.Manifold.union(solids));
    const components = union.decompose();
    for (const c of components) keep(c);
    if (components.length > 1) {
      for (const c of components) {
        const volume = c.volume();
        const minZ = c.boundingBox().min[2];
        // Slivers without volume are rounding noise of the merge, no slicer prints them
        if (volume <= 0.001) continue;
        if (minZ > ASSEMBLY_BED_TOLERANCE_MM) {
          // Letters in a pocket share only a face with it, and that face may differ by a rounding step: sunk by 0.01 mm
          // a supported piece must run into something else
          const sunk = keep(c.translate([0, 0, -0.01]));
          if (components.some((other) => other !== c && keep(sunk.intersect(other)).volume() > 1e-4)) continue;
          report.floating.push({ minZMm: Number(minZ.toFixed(2)), volumeMm3: Number(volume.toFixed(2)) });
        } else if (volume < ASSEMBLY_FRAGMENT_LIMIT_MM3) {
          report.fragments.push({ volumeMm3: Number(volume.toFixed(3)) });
        }
      }
    } else {
      const minZ = components[0]!.boundingBox().min[2];
      if (minZ > ASSEMBLY_BED_TOLERANCE_MM && printable.every((p) => p.role !== "insert")) {
        report.floating.push({ minZMm: Number(minZ.toFixed(2)), volumeMm3: Number(components[0]!.volume().toFixed(2)) });
      }
    }

    for (const [partId, expected] of Object.entries(options.expectedComponentCounts ?? {})) {
      const idx = printable.findIndex((p) => p.partId === partId);
      if (idx < 0) continue;
      const pieces = solids[idx]!.decompose();
      for (const piece of pieces) keep(piece);
      if (pieces.length !== expected) report.componentMismatches.push({ partId, expected, actual: pieces.length });
    }
  } finally {
    for (const h of created) {
      if (!h.isDeleted()) h.delete();
    }
  }
  report.durationMs = Date.now() - t0;
  return report;
}

/** Issues for {@link checkPartAssembly}; warnings, because the geometry itself is still valid and exportable. */
export function validatePartAssembly(
  wasm: ManifoldWasm,
  parts: GeometryPart[],
  options: { expectedComponentCounts?: Record<string, number> } = {}
): StructuredIssue[] {
  const report = checkPartAssembly(wasm, parts, options);
  const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 2 });
  const issues: StructuredIssue[] = [];
  for (const o of report.overlaps) {
    issues.push({
      code: "CORE.PARTS_OVERLAP",
      severity: "warning",
      fieldPaths: ["/parameters"],
      messageKey: `Die Farbkörper „${o.a}“ und „${o.b}“ überschneiden sich um ${fmt(o.volumeMm3)} mm³; der Slicer druckt dort nur eine der beiden Farben.`,
      messageParams: { partA: o.a, partB: o.b, volumeMm3: o.volumeMm3 },
      suggestedAction: "Maße so ändern, dass sich die Teile nur berühren, oder das Problem mit diesen Werten melden.",
    });
  }
  const floating = new Map<string, { minZMm: number; volumeMm3: number; count: number }>();
  for (const f of report.floating) {
    const key = `${f.minZMm.toFixed(1)}/${f.volumeMm3.toFixed(0)}`;
    const same = floating.get(key);
    if (same) same.count += 1;
    else floating.set(key, { ...f, count: 1 });
  }
  for (const f of floating.values()) {
    issues.push({
      code: "CORE.PART_FLOATING",
      severity: "warning",
      fieldPaths: ["/parameters"],
      messageKey:
        f.count === 1
          ? `Ein Teil (${fmt(f.volumeMm3)} mm³) schwebt ${fmt(f.minZMm)} mm über dem Druckbett und berührt kein anderes Teil.`
          : `${f.count} gleiche Teile (je ${fmt(f.volumeMm3)} mm³) schweben ${fmt(f.minZMm)} mm über dem Druckbett und berühren kein anderes Teil.`,
      messageParams: { minZMm: f.minZMm, volumeMm3: f.volumeMm3, count: f.count },
      suggestedAction: "Maße prüfen, damit jedes Teil auf dem Bett oder auf einem anderen Teil aufliegt.",
    });
  }
  if (report.fragments.length > 0) {
    issues.push({
      code: "CORE.LOOSE_FRAGMENT",
      severity: "warning",
      fieldPaths: ["/parameters"],
      messageKey: `${report.fragments.length} loses Bruchstück(e) unter ${fmt(ASSEMBLY_FRAGMENT_LIMIT_MM3)} mm³ entstehen beim Zuschnitt und würden einzeln gedruckt.`,
      messageParams: { count: report.fragments.length },
      suggestedAction: "Größe oder Winkel leicht ändern; bleibt das Bruchstück, das Problem mit diesen Werten melden.",
    });
  }
  for (const m of report.componentMismatches) {
    issues.push({
      code: "CORE.PART_COMPONENT_COUNT",
      severity: "warning",
      fieldPaths: ["/parameters"],
      messageKey: `Teil „${m.partId}“ zerfällt in ${m.actual} statt ${m.expected} zusammenhängende Körper.`,
      messageParams: { partId: m.partId, expected: m.expected, actual: m.actual },
      suggestedAction: "Maße prüfen; zerfällt das Teil weiterhin, das Problem mit diesen Werten melden.",
    });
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
