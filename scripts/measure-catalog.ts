/**
 * Builds every catalog entry and writes its measured size to apps/api/src/catalog-dimensions.json.
 * Run after changing a generator or the catalog: npx tsx scripts/measure-catalog.ts
 */
import { writeFileSync } from "node:fs";
import { createApiApp } from "../apps/api/src/app.js";
import { getParametricCatalogLibrary } from "../apps/api/src/catalog-library.js";
import { measureCatalogEntry } from "../apps/api/src/catalog-measure.js";

const { platform } = createApiApp();
const lines: string[] = [];
const blocked: string[] = [];
for (const entry of getParametricCatalogLibrary()) {
  const { size, bodies, blockers } = await measureCatalogEntry(platform, entry);
  if (size.every((v) => Number.isFinite(v) && v > 0)) lines.push(`${JSON.stringify(entry.templateId)}:${JSON.stringify([...size, bodies])}`);
  // The bed size is chosen from the measured size on the next start, so it is not a fault here
  const faults = blockers.filter((code) => code !== "CORE.BUILD_VOLUME_EXCEEDED");
  if (faults.length > 0) blocked.push(`${entry.slug}: ${faults.join(", ")}`);
}
writeFileSync(new URL("../apps/api/src/catalog-dimensions.json", import.meta.url), `{\n${lines.join(",\n")}\n}\n`);
console.log(`${lines.length} Einträge vermessen, ${blocked.length} nicht baubar`);
for (const line of blocked) console.log(`  ${line}`);
process.exit(blocked.length > 0 ? 1 : 0);
