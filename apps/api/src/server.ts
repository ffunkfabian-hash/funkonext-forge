import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import path from "node:path";
import {
  DevCapturedMailTransport,
  HttpApiMailTransport,
  RateLimiter,
  SupabaseBackedObjectStore,
  SupabaseSqliteSync,
  UnavailableMailTransport,
  type MailTransport,
} from "@funkonext/core";
import { createApiApp } from "./app.js";
import { compressBytes, pickEncoding } from "./compression.js";
import { defaultComputeThreads } from "./compute.js";
import { buildContentSecurityPolicy, injectSeoIntoHtml, parseValidHttpOrigin, resolvePublicBaseUrl, resolveRouteSeo } from "./seo.js";

const port = Number(process.env.PORT || 3081);
const host = process.env.HOST || "0.0.0.0";
const dbPath = process.env.FORGE_DB_PATH || "./data/funkonext-forge.sqlite";
const storageDir = process.env.FORGE_STORAGE_DIR || "./data/private-store";
const webDistDir = path.resolve(
  process.env.FORGE_WEB_DIST || path.resolve(import.meta.dirname, "../../web/dist")
);

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

// 1. Optional 0-EUR Supabase Cloud Persistence (private bucket for SQLite snapshot + private uploads/exports)
const supabaseUrl = process.env.SUPABASE_URL?.trim();
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const supabaseBucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || "forge-private";

let cloudStore: SupabaseBackedObjectStore | undefined;
let cloudSync: SupabaseSqliteSync | undefined;

if (supabaseUrl && supabaseServiceKey) {
  cloudStore = new SupabaseBackedObjectStore(storageDir, {
    supabaseUrl,
    serviceRoleKey: supabaseServiceKey,
    bucket: supabaseBucket,
  });
  cloudSync = new SupabaseSqliteSync(dbPath, cloudStore);
  const hydrated = await cloudSync.hydrateBeforeOpen({ allowFreshDatabase: process.env.FORGE_ALLOW_FRESH_DB === "1" });
  console.log(
    `[cloud-sync] Supabase-Bucket '${supabaseBucket}' verbunden (DB wiederhergestellt=${hydrated.restoredDb}, Dateien=${hydrated.restoredObjects})`
  );
}

// 2. Mail Transport: Brevo Free (EU) or Resend Free -> DevCaptured in dev -> Unavailable in prod without config
let mailTransport: MailTransport;
const publicAppUrl =
  parseValidHttpOrigin(process.env.PUBLIC_APP_URL) ||
  parseValidHttpOrigin(process.env.RENDER_EXTERNAL_URL) ||
  `http://localhost:${port}`;
const mailFromEmail = process.env.MAIL_FROM_EMAIL?.trim() || "noreply@funkonext.local";
const mailFromName = process.env.MAIL_FROM_NAME?.trim() || "Funkonext Forge";

if (process.env.BREVO_API_KEY?.trim()) {
  mailTransport = new HttpApiMailTransport({
    provider: "brevo",
    apiKey: process.env.BREVO_API_KEY.trim(),
    senderEmail: mailFromEmail,
    senderName: mailFromName,
    publicAppUrl,
  });
} else if (process.env.RESEND_API_KEY?.trim()) {
  mailTransport = new HttpApiMailTransport({
    provider: "resend",
    apiKey: process.env.RESEND_API_KEY.trim(),
    senderEmail: mailFromEmail,
    senderName: mailFromName,
    publicAppUrl,
  });
} else if (process.env.NODE_ENV === "production") {
  mailTransport = new UnavailableMailTransport();
} else {
  mailTransport = new DevCapturedMailTransport();
}

// Render's free instances have a tenth of a processor core and 512 MB: too little for a second thread or for drawing ahead
const smallHost = Boolean(process.env.RENDER);
const isPublic = process.env.NODE_ENV === "production" && !smallHost;
// A container may use less than the machine has. Without a limit the number is 0 or larger than the machine.
const memory = Math.min(totalmem(), process.constrainedMemory() || Infinity);
const numberSetting = (name: string, fallback: number): number => {
  const text = process.env[name]?.trim();
  if (!text) return fallback;
  const value = Number(text);
  if (Number.isFinite(value)) return Math.max(0, Math.round(value));
  console.warn(`[api] ${name}=${text} ist keine Zahl, es gilt die Vorgabe ${fallback}.`);
  return fallback;
};
// On somebody's own computer one thread is enough and leaves the rest to other programs
const computeThreads = numberSetting("FORGE_COMPUTE_THREADS", smallHost ? 0 : isPublic ? defaultComputeThreads(availableParallelism(), memory) : 1);
const { app, platform, maintainThumbnails } = createApiApp({
  dbPath,
  computeThreads: Math.min(8, computeThreads),
  thumbnailDir: process.env.FORGE_THUMBNAIL_DIR?.trim() || path.join(path.dirname(dbPath), "thumbnails"),
  storageDir,
  objectStore: cloudStore,
  mailTransport,
  onKernelBroken: () => {
    console.error("[compute] Der Geometrie-Kern ist nach mehreren Abstürzen unbrauchbar. Der Server beendet sich, damit er frisch startet.");
    void shutdown("Neustart", 1);
  },
});
const interrupted = platform.exports.failInterruptedJobs();
if (interrupted > 0) console.log(`[api] ${interrupted} Exporte vom letzten Lauf als unterbrochen vermerkt.`);

// Automatically persist SQLite snapshot to private Supabase bucket after mutating requests
if (cloudSync) {
  const syncRef = cloudSync;
  app.addHook("onResponse", async (req, reply) => {
    // Signing in with Google creates accounts and sessions, although the browser returns with a GET
    const writes = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) || req.url.startsWith("/api/v1/auth/google/callback");
    if (writes && reply.statusCode < 500) {
      syncRef.scheduleSnapshot(platform.db, 1500);
    }
  });
}

// Always registered: as the first process in a container, Node ignores SIGTERM without a handler and gets killed
const stopping = new AbortController();
let ending = false;
const shutdown = async (signal: string, exitCode = 0) => {
  if (ending) return;
  ending = true;
  stopping.abort();
  // First let running requests finish and accept no new ones: what they write belongs into the last snapshot
  await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, 8000))]);
  if (cloudSync) {
    console.log(`[api] ${signal} — sichere letzten Stand nach Supabase …`);
    try {
      await cloudSync.pushSnapshotNow(platform.db);
      console.log("[cloud-sync] Abschluss-Snapshot erfolgreich gesichert.");
    } catch (err) {
      console.error("[cloud-sync] Abschluss-Snapshot fehlgeschlagen:", err);
    }
  }
  platform.close();
  // Anything but 0 tells the host to start the server again
  process.exit(exitCode);
};
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
process.once("SIGINT", () => { void shutdown("SIGINT"); });

// Purges accounts whose withdrawal period is over, expired technical records and old backups, also when nobody changes anything.
// Runs at startup too, because free instances rarely stay up for long.
const runMaintenance = async () => {
  try {
    const { purged } = await platform.accounts.purgeDueAccounts();
    if (purged > 0) console.log(`[privacy] ${purged} Konto/Konten nach Ablauf der Widerrufsfrist endgültig gelöscht.`);
    const { deleted } = platform.accounts.purgeExpiredRecords();
    if (deleted > 0) console.log(`[privacy] ${deleted} technische Einträge nach Ablauf der Aufbewahrungsfrist gelöscht.`);
    await platform.accounts.purgeUnusedImages();
    await cloudSync?.pushSnapshotNow(platform.db);
    const tidied = await cloudStore?.removeUnreferenced(platform.accounts.storedFiles());
    if (tidied?.removed) console.log(`[cloud-sync] ${tidied.removed} nicht mehr benutzte Dateien entfernt.`);
  } catch (err) {
    console.error("[maintenance] Wartungslauf fehlgeschlagen:", err);
  }
};
void runMaintenance();
setInterval(() => void runMaintenance(), 6 * 3600_000).unref();

// Draws the small pictures of the whole catalog and full turns of the most popular models once, so that nobody has to wait for them
const prerender = process.env.FORGE_PRERENDER_THUMBNAILS?.trim() || (isPublic ? "1" : "0");
// With less than about 1 GB the memory is needed for the visitors
const turns = numberSetting("FORGE_PRERENDER_SPINS", smallHost || memory < 0.9 * 1024 ** 3 ? 0 : 300);
setTimeout(() => {
  maintainThumbnails({ prerender: prerender === "1", turns, signal: stopping.signal })
    .then(({ removed, drawn, turned }) => console.log(`[thumbnails] ${drawn} Vorschaubilder und ${turned} Streifen von Drehansichten vorab gezeichnet, ${removed} veraltete entfernt.`))
    .catch((err) => console.error("[thumbnails] Vorabzeichnen fehlgeschlagen:", err));
}, 10_000).unref();

// 3. Single-origin production hosting: serve built Vite SPA + server-side SEO meta/JSON-LD injection
const indexHtmlPath = path.join(webDistDir, "index.html");
if (existsSync(indexHtmlPath)) {
  const indexHtmlTemplate = readFileSync(indexHtmlPath, "utf8");
  const contentSecurityPolicy = buildContentSecurityPolicy(indexHtmlTemplate, process.env.CLOUDINARY_CLOUD_NAME?.trim());
  const compressedAssets = new Map<string, Buffer>();
  // Looking up title and description searches the whole catalog
  const pageLimit = new RateLimiter(600, 60_000, "CORE.RATE_LIMIT");
  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith("/api/")) {
      return reply.code(404).send({ code: "CORE.NOT_FOUND", message: "API-Endpunkt nicht gefunden." });
    }
    let cleanPath = (req.url.split("?")[0] || "/").replace(/^\/+/, "");
    try {
      cleanPath = decodeURIComponent(cleanPath);
    } catch {
      // Ignore malformed percent-encoding from bots/scanners
    }
    const candidate = path.resolve(webDistDir, cleanPath);
    const safeInsideDist = candidate.startsWith(webDistDir + path.sep);

    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");

    if (safeInsideDist && cleanPath && existsSync(candidate) && statSync(candidate).isFile()) {
      const isImmutableAsset = cleanPath.startsWith("assets/");
      reply.header("Cache-Control", isImmutableAsset ? "public, max-age=31536000, immutable" : "public, max-age=3600");
      reply.type(MIME_TYPES[path.extname(candidate)] || "application/octet-stream");
      const encoding = pickEncoding(req.headers["accept-encoding"]);
      if (isImmutableAsset && encoding && /\.(?:js|css|svg|json)$/.test(candidate)) {
        const key = `${encoding}:${candidate}`;
        const body = compressedAssets.get(key) ?? (await compressBytes(readFileSync(candidate), encoding, 9));
        compressedAssets.set(key, body);
        reply.header("Vary", "Accept-Encoding").header("Content-Encoding", encoding);
        return reply.send(body);
      }
      return reply.send(createReadStream(candidate));
    }

    // A missing bundle must fail as such. HTML in its place would leave the page blank after a deployment.
    if (/^assets\/|\.(?:js|css|map|png|svg|ico|woff2|json|webmanifest)$/.test(cleanPath)) {
      return reply.code(404).header("Cache-Control", "no-store").type("text/plain; charset=utf-8").send("Datei nicht gefunden.");
    }

    // Dynamic server-side SEO tags (title, description, canonical, OG, Twitter Card, JSON-LD & real 404 status)
    if (!pageLimit.isBelow(req.clientIp)) {
      // The page itself still works, only without a title of its own
      reply.header("Cache-Control", "private, no-store").header("Content-Security-Policy", contentSecurityPolicy);
      return reply.type("text/html; charset=utf-8").send(indexHtmlTemplate);
    }
    pageLimit.hit(req.clientIp);
    const baseUrl = resolvePublicBaseUrl(req.headers, publicAppUrl);
    const seo = resolveRouteSeo(platform, req.url, baseUrl);
    const html = injectSeoIntoHtml(indexHtmlTemplate, seo);
    reply.code(seo.statusCode);
    // The page names its bundles by content hash. A stale copy would ask for files an update has removed and stay blank.
    reply.header("Cache-Control", seo.robots.startsWith("noindex") ? "private, no-store" : "no-cache");
    reply.header("Content-Security-Policy", contentSecurityPolicy);
    reply.type("text/html; charset=utf-8");
    return reply.send(html);
  });
}

await app.listen({ port, host });
// "0.0.0.0" and "::" mean every network card and are no address a browser can open
const shownHost = host === "0.0.0.0" || host === "::" ? "localhost" : host.includes(":") ? `[${host}]` : host;
console.log(
  `[api] Funkonext Forge läuft auf http://${shownHost}:${port} (Mail=${mailTransport.mode}, CloudSync=${cloudSync ? "Supabase" : "Lokal"}, Web=${existsSync(path.join(webDistDir, "index.html")) ? "aktiv" : "dev"})`
);
