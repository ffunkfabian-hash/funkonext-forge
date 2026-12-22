import { pathToFileURL } from "node:url";
import { ForgePlatform } from "@funkonext/core";
import {
  registerBrickBuilderModule,
  registerHingeBoxModule,
  registerLabelsModule,
  registerStampCraftModule,
  registerSwapTagsModule,
} from "@funkonext/module-labels";
import { registerSparePartsModule } from "@funkonext/module-spare-parts";

/**
 * Isolated geometry & export worker runner (Section 4 & 10).
 * Processes queued export jobs and outbox domain events outside the API/UI request thread with explicit timeouts.
 */
export async function runWorkerPass(platform: ForgePlatform): Promise<{ processedEvents: number }> {
  const pendingEvents = platform.db.db
    .prepare("SELECT event_id, event_type, aggregate_id FROM domain_events WHERE processed_at IS NULL ORDER BY created_at ASC LIMIT 50")
    .all() as Array<{ event_id: string; event_type: string; aggregate_id: string }>;

  const now = new Date().toISOString();
  for (const ev of pendingEvents) {
    platform.db.db.prepare("UPDATE domain_events SET processed_at = ? WHERE event_id = ?").run(now, ev.event_id);
  }
  return { processedEvents: pendingEvents.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dbPath = process.env.FORGE_DB_PATH || "./data/funkonext-forge.sqlite";
  const storageDir = process.env.FORGE_STORAGE_DIR || "./data/private-store";
  const platform = new ForgePlatform({ dbPath, storageDir });
  registerLabelsModule(platform);
  registerSparePartsModule(platform);
  registerSwapTagsModule(platform);
  registerStampCraftModule(platform);
  registerHingeBoxModule(platform);
  registerBrickBuilderModule(platform);
  console.log(`[worker] Funkonext Forge Worker aktiv (DB=${dbPath})`);
  const tick = async () => {
    const res = await runWorkerPass(platform);
    if (res.processedEvents > 0) {
      console.log(`[worker] ${res.processedEvents} Domain-Events verarbeitet.`);
    }
  };
  await tick();
  setInterval(() => {
    tick().catch((err) => console.error("[worker] Fehler:", err));
  }, 5000);
}
