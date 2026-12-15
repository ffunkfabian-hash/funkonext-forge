import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import {
  DevCapturedMailTransport,
  HttpApiMailTransport,
  SupabaseBackedObjectStore,
  SupabaseSqliteSync,
  UnavailableMailTransport,
  type MailTransport,
} from "@funkonext/core";
import { createApiApp } from "./app.js";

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
  const hydrated = await cloudSync.hydrateBeforeOpen();
  console.log(
    `[cloud-sync] Supabase-Bucket '${supabaseBucket}' verbunden (DB wiederhergestellt=${hydrated.restoredDb}, Dateien=${hydrated.restoredObjects})`
  );
}

// 2. Mail Transport: Brevo Free (EU) or Resend Free -> DevCaptured in dev -> Unavailable in prod without config
let mailTransport: MailTransport;
const publicAppUrl = process.env.PUBLIC_APP_URL?.trim() || `http://localhost:${port}`;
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

const { app, platform } = createApiApp({
  dbPath,
  storageDir,
  objectStore: cloudStore,
  mailTransport,
});

// Automatically persist SQLite snapshot to private Supabase bucket after mutating requests
if (cloudSync) {
  const syncRef = cloudSync;
  app.addHook("onResponse", async (req, reply) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && reply.statusCode < 500) {
      syncRef.scheduleSnapshot(platform.db, 1500);
    }
  });

  const shutdown = async (signal: string) => {
    console.log(`[api] ${signal} empfangen — sichere letzten Stand nach Supabase …`);
    try {
      await syncRef.pushSnapshotNow(platform.db);
      console.log("[cloud-sync] Abschluss-Snapshot erfolgreich gesichert.");
    } catch (err) {
      console.error("[cloud-sync] Abschluss-Snapshot fehlgeschlagen:", err);
    }
    await app.close();
    platform.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
  process.on("SIGINT", () => { void shutdown("SIGINT"); });
}

// 3. Single-origin production hosting: serve built Vite SPA when apps/web/dist exists
if (existsSync(path.join(webDistDir, "index.html"))) {
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/")) {
      return reply.code(404).send({ code: "CORE.NOT_FOUND", message: "API-Endpunkt nicht gefunden." });
    }
    const cleanPath = decodeURIComponent((req.url.split("?")[0] || "/").replace(/^\/+/, ""));
    const candidate = path.resolve(webDistDir, cleanPath);
    const safeInsideDist = candidate.startsWith(webDistDir);
    let targetFile = path.join(webDistDir, "index.html");
    let isImmutableAsset = false;

    if (safeInsideDist && cleanPath && existsSync(candidate) && statSync(candidate).isFile()) {
      targetFile = candidate;
      isImmutableAsset = cleanPath.startsWith("assets/");
    }

    reply.header("Cache-Control", isImmutableAsset ? "public, max-age=31536000, immutable" : "no-cache");
    reply.type(MIME_TYPES[path.extname(targetFile)] || "application/octet-stream");
    return reply.send(createReadStream(targetFile));
  });
}

await app.listen({ port, host });
console.log(
  `[api] Funkonext Forge läuft auf http://${host}:${port} (Mail=${mailTransport.mode}, CloudSync=${cloudSync ? "Supabase" : "Lokal"}, Web=${existsSync(path.join(webDistDir, "index.html")) ? "aktiv" : "dev"})`
);
