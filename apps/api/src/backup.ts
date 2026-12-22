import { ForgeDatabase } from "@funkonext/core";

/** Backs up the database, also while the server is running: `npx tsx apps/api/src/backup.ts <Zieldatei>` */
const target = process.argv[2];
if (!target) {
  console.error("Aufruf: npx tsx apps/api/src/backup.ts <Zieldatei>");
  process.exit(1);
}
const source = process.env.FORGE_DB_PATH || "./data/funkonext-forge.sqlite";
ForgeDatabase.backupFile(source, target);
console.log(`[backup] ${source} gesichert nach ${target}`);
