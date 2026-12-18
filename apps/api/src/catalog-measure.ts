import type { ForgePlatform, VirtualCatalogEntry } from "@funkonext/core";
import { groupTouchingParts } from "@funkonext/geometry";

/** Builds one catalog entry and returns its real size [x, y, z] in mm (0.1 mm steps) and the number of separate printed bodies. */
export async function measureCatalogEntry(platform: ForgePlatform, entry: VirtualCatalogEntry) {
  const result = await platform.geometry.execute({
    revisionId: `catalog-measure:${entry.slug}`,
    purpose: "preview",
    moduleId: entry.moduleId,
    moduleVersion: entry.moduleVersion,
    qualityProfile: "preview",
    parameters: entry.parameters,
  });
  const parts = result.parts.filter((part) => part.role !== "hardware_reference" && part.mesh);
  const size = [0, 1, 2].map((axis) => {
    const max = Math.max(...parts.map((part) => part.boundsMm.max[axis]!));
    const min = Math.min(...parts.map((part) => part.boundsMm.min[axis]!));
    return Math.round((max - min) * 10) / 10;
  }) as [number, number, number];
  const blockers = result.issues.filter((issue) => issue.severity === "blocker").map((issue) => issue.code);
  return { size, bodies: groupTouchingParts(parts).length, blockers };
}
