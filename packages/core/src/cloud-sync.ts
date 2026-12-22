import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ForgeDatabase } from "./db.js";
import { withTimeout } from "./http.js";
import { LocalPrivateObjectStore, type ObjectStore, type StorageNamespace } from "./storage.js";

const LIST_PAGE_SIZE = 1000;
const OBJECT_NAMESPACES = ["assets", "exports", "batches", "public-media"] as const;
/** Snapshots of the database can be large, on a slow line too. */
const SUPABASE_TIMEOUT_MS = 120_000;
const CLOUDINARY_TIMEOUT_MS = 30_000;
const RETRY_DELAYS_MS = [500, 3000];

export interface SupabaseStorageConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
  fetchImpl?: typeof fetch;
}

/**
 * Wraps LocalPrivateObjectStore with write-through & startup hydration against a PRIVATE Supabase Storage bucket.
 * Enables 0-EUR stateless container hosting (e.g. Render Free / Koyeb Free) without losing user uploads or SQLite data.
 */
export class SupabaseBackedObjectStore implements ObjectStore {
  public readonly available = true;
  private readonly local: LocalPrivateObjectStore;
  private readonly rootDir: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  /** The last operation per file. Uploading and deleting the same file must never overtake each other. */
  private readonly pending = new Map<string, Promise<void>>();

  constructor(
    localDir: string,
    private readonly cfg: SupabaseStorageConfig
  ) {
    this.rootDir = path.resolve(localDir);
    this.local = new LocalPrivateObjectStore(this.rootDir);
    this.baseUrl = cfg.supabaseUrl.replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
    this.fetchFn = withTimeout(cfg.fetchImpl ?? fetch, SUPABASE_TIMEOUT_MS);
  }

  private authHeaders(contentType?: string): Record<string, string> {
    // New Supabase secret keys (`sb_secret_...`) are NOT JWTs and must use `apikey` only (no Authorization: Bearer).
    // Legacy `service_role` JWT keys require both `apikey` and `Authorization: Bearer`.
    const isNewSecretKey = this.cfg.serviceRoleKey.startsWith("sb_secret_");
    return {
      apikey: this.cfg.serviceRoleKey,
      ...(isNewSecretKey ? {} : { Authorization: `Bearer ${this.cfg.serviceRoleKey}` }),
      ...(contentType ? { "Content-Type": contentType } : {}),
    };
  }

  public async ensureBucketExists(): Promise<void> {
    const res = await this.fetchFn(`${this.baseUrl}/storage/v1/bucket/${encodeURIComponent(this.cfg.bucket)}`, {
      method: "GET",
      headers: this.authHeaders(),
    });
    if (res.ok) return;
    const createRes = await this.fetchFn(`${this.baseUrl}/storage/v1/bucket`, {
      method: "POST",
      headers: this.authHeaders("application/json"),
      body: JSON.stringify({ id: this.cfg.bucket, name: this.cfg.bucket, public: false }),
    });
    if (!createRes.ok && createRes.status !== 409) {
      const txt = await createRes.text().catch(() => "");
      throw new Error(`CORE.CLOUD_BUCKET_FAILED: Privater Supabase-Bucket '${this.cfg.bucket}' konnte nicht angelegt werden (${createRes.status} ${txt}).`);
    }
  }

  public async uploadObject(objectPath: string, bytes: Uint8Array, contentType = "application/octet-stream"): Promise<void> {
    const clean = objectPath.replace(/^\/+/, "");
    const res = await this.fetchFn(`${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.cfg.bucket)}/${clean}`, {
      method: "POST",
      headers: {
        ...this.authHeaders(contentType),
        "x-upsert": "true",
      },
      body: Buffer.from(bytes),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`CORE.CLOUD_UPLOAD_FAILED: Upload von '${clean}' fehlgeschlagen (${res.status} ${txt}).`);
    }
  }

  public async downloadObject(objectPath: string): Promise<Uint8Array | null> {
    const clean = objectPath.replace(/^\/+/, "");
    const res = await this.fetchFn(`${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.cfg.bucket)}/${clean}`, {
      method: "GET",
      headers: this.authHeaders(),
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      // Supabase reports a missing object as HTTP 400 with "statusCode":"404" in the body. Every other
      // 400 is a real error and must not pass for "there is no database yet".
      if (res.status === 400 && /"statusCode"\s*:\s*"?404"?/.test(txt)) return null;
      throw new Error(`CORE.CLOUD_DOWNLOAD_FAILED: Download von '${clean}' fehlgeschlagen (${res.status} ${txt}).`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  public async deleteObject(objectPath: string): Promise<void> {
    const clean = objectPath.replace(/^\/+/, "");
    const res = await this.fetchFn(`${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.cfg.bucket)}`, {
      method: "DELETE",
      headers: this.authHeaders("application/json"),
      body: JSON.stringify({ prefixes: [clean] }),
    });
    if (!res.ok) throw new Error(`CORE.CLOUD_DELETE_FAILED: '${clean}' konnte nicht gelöscht werden (HTTP ${res.status}).`);
  }

  public async listPrefix(prefix: string): Promise<string[]> {
    return (await this.listObjects(prefix)).map((o) => o.key);
  }

  private async listObjects(prefix: string): Promise<Array<{ key: string; createdAt: string }>> {
    const keys: Array<{ key: string; createdAt: string }> = [];
    for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
      const res = await this.fetchFn(`${this.baseUrl}/storage/v1/object/list/${encodeURIComponent(this.cfg.bucket)}`, {
        method: "POST",
        headers: this.authHeaders("application/json"),
        body: JSON.stringify({ prefix, limit: LIST_PAGE_SIZE, offset, sortBy: { column: "name", order: "asc" } }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(`CORE.CLOUD_LIST_FAILED: Dateiliste '${prefix}' nicht lesbar (${res.status} ${txt}).`);
      }
      const items = (await res.json()) as Array<{ name?: string; id?: string | null; created_at?: string }>;
      for (const it of items) if (it.name && it.id !== null) keys.push({ key: `${prefix}/${it.name}`, createdAt: it.created_at ?? "" });
      if (items.length < LIST_PAGE_SIZE) return keys;
    }
  }

  /**
   * Restores all persisted private blobs (assets/exports/batches) from Supabase Storage into the local cache directory on cold start.
   */
  public async hydrateAllObjects(): Promise<{ restoredCount: number }> {
    let restoredCount = 0;
    for (const ns of OBJECT_NAMESPACES) {
      const keys = await this.listPrefix(ns);
      for (const key of keys) {
        const localPath = path.resolve(this.rootDir, key);
        if (existsSync(localPath)) continue;
        const bytes = await this.downloadObject(key);
        if (bytes) {
          mkdirSync(path.dirname(localPath), { recursive: true });
          writeFileSync(localPath, bytes);
          restoredCount++;
        }
      }
    }
    return { restoredCount };
  }

  public async hasAnyObject(): Promise<boolean> {
    for (const ns of OBJECT_NAMESPACES) {
      if ((await this.listPrefix(ns)).length > 0) return true;
    }
    return false;
  }

  /**
   * Removes files that no record mentions any more, for example because deleting them failed while the storage was
   * unreachable. Files younger than the daily backups stay, so that going back to one of those loses nothing. Files
   * older than the database itself stay too: it may have been started afresh and knows nothing about them.
   */
  public async removeUnreferenced(
    { keys: known, since }: { keys: ReadonlySet<string>; since: string },
    now = new Date()
  ): Promise<{ removed: number }> {
    const before = new Date(now.getTime() - (BACKUP_DAYS + 1) * 24 * 3600_000).toISOString();
    let removed = 0;
    for (const ns of OBJECT_NAMESPACES) {
      for (const { key, createdAt } of await this.listObjects(ns)) {
        const created = createdAt ? new Date(createdAt).toISOString() : "";
        if (known.has(key) || created <= since || created >= before) continue;
        this.delete(key);
        removed++;
      }
    }
    await this.flushPending();
    return { removed };
  }

  /** Runs after whatever is still going on with the same file, and tries again if the storage does not answer. */
  private enqueue(key: string, label: string, work: () => Promise<void>): void {
    const task = (this.pending.get(key) ?? Promise.resolve())
      .then(async () => {
        for (const delay of RETRY_DELAYS_MS) {
          try {
            return await work();
          } catch {
            await new Promise((resolve) => setTimeout(resolve, delay));
          }
        }
        return work();
      })
      .catch((err) => console.error(`[cloud-sync] ${label} fehlgeschlagen:`, err))
      .finally(() => {
        if (this.pending.get(key) === task) this.pending.delete(key);
      });
    this.pending.set(key, task);
  }

  public put(namespace: StorageNamespace, bytes: Uint8Array) {
    const res = this.local.put(namespace, bytes);
    this.enqueue(res.storageKey, "Blob-Upload", () => this.uploadObject(res.storageKey, bytes));
    return res;
  }

  public get(storageKey: string): Uint8Array | null {
    return this.local.get(storageKey);
  }

  public delete(storageKey: string): void {
    this.local.delete(storageKey);
    this.enqueue(storageKey, "Löschen in der Cloud", () => this.deleteObject(storageKey));
  }

  public async flushPending(): Promise<void> {
    await Promise.all(this.pending.values());
  }
}

const MAX_SNAPSHOT_WAIT_MS = 15_000;
const SNAPSHOT_RETRY_MS = 10_000;
const BACKUP_DAYS = 7;

function isSqliteFile(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 512 && new TextDecoder().decode(bytes.subarray(0, 15)) === "SQLite format 3";
}

/**
 * Coordinates consistent SQLite snapshot hydration & persistence against a private Supabase Storage bucket
 * for single-instance 0-EUR cloud deployments (Render Free / Koyeb Free + Supabase Free).
 */
export class SupabaseSqliteSync {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirtySince = 0;
  private running: Promise<void> | null = null;
  private next: Promise<void> | null = null;
  private lastBackupDay = "";
  private foundDamagedDatabase = false;
  private readonly dbRemoteKey = "db/funkonext-forge.sqlite";
  private readonly backupPrefix = "db-history";

  constructor(
    private readonly dbPath: string,
    private readonly cloudStore: SupabaseBackedObjectStore
  ) {}

  /**
   * Restores the database before it is opened. If it is missing or damaged, the newest daily backup is used.
   * Uploaded files without any database mean that something went wrong: starting empty would overwrite the
   * last good state, so the start is refused unless `allowFreshDatabase` says otherwise.
   */
  public async hydrateBeforeOpen(opts: { allowFreshDatabase?: boolean } = {}): Promise<{ restoredDb: boolean; restoredObjects: number }> {
    await this.cloudStore.ensureBucketExists();
    mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
    const remoteDb = await this.loadNewestDatabase();
    if (remoteDb) {
      writeFileSync(this.dbPath, remoteDb);
      // Leftover WAL files belong to another database file and would corrupt this one
      for (const suffix of ["-wal", "-shm"]) rmSync(`${this.dbPath}${suffix}`, { force: true });
    } else if (!opts.allowFreshDatabase && (this.foundDamagedDatabase || (await this.cloudStore.hasAnyObject()))) {
      throw new Error(
        "CORE.CLOUD_DB_MISSING: Im Cloud-Speicher liegen Daten, aber keine lesbare Datenbank. Start abgebrochen, damit nichts überschrieben wird. " +
          "Bitte die Datenbank im Bucket wiederherstellen oder für einen bewussten Neuanfang FORGE_ALLOW_FRESH_DB=1 setzen."
      );
    }
    const restoredDb = remoteDb !== null;
    const { restoredCount } = await this.cloudStore.hydrateAllObjects();
    return { restoredDb, restoredObjects: restoredCount };
  }

  private async loadNewestDatabase(): Promise<Uint8Array | null> {
    const current = await this.cloudStore.downloadObject(this.dbRemoteKey);
    if (current && isSqliteFile(current)) return current;
    this.foundDamagedDatabase = current !== null;
    const backups = (await this.cloudStore.listPrefix(this.backupPrefix)).sort().reverse();
    for (const key of backups) {
      const bytes = await this.cloudStore.downloadObject(key);
      if (bytes && isSqliteFile(bytes)) {
        console.warn(`[cloud-sync] Aktuelle Datenbank fehlt oder ist beschädigt, Sicherung '${key}' wird verwendet.`);
        return bytes;
      }
    }
    return null;
  }

  /** Waits for a quiet moment, but never longer than `MAX_SNAPSHOT_WAIT_MS` while requests keep coming in. */
  public scheduleSnapshot(db: ForgeDatabase, delayMs = 1500): void {
    const now = Date.now();
    if (this.timer) clearTimeout(this.timer);
    else this.dirtySince = now;
    const wait = Math.max(0, Math.min(delayMs, this.dirtySince + MAX_SNAPSHOT_WAIT_MS - now));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pushSnapshotNow(db).catch((err) => {
        console.error("[cloud-sync] DB-Snapshot-Upload fehlgeschlagen, neuer Versuch folgt:", err);
        if (!this.timer) this.scheduleSnapshot(db, SNAPSHOT_RETRY_MS);
      });
    }, wait);
    this.timer.unref?.();
  }

  /** Keeps one copy per day for a week, so a bad state can be rolled back and deleted data still disappears. */
  private async keepDailyBackup(bytes: Uint8Array): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    if (this.lastBackupDay === day) return;
    await this.cloudStore.uploadObject(`${this.backupPrefix}/${day}.sqlite`, bytes, "application/x-sqlite3");
    this.lastBackupDay = day;
    const oldest = new Date(Date.now() - (BACKUP_DAYS - 1) * 24 * 3600_000).toISOString().slice(0, 10);
    for (const key of await this.cloudStore.listPrefix(this.backupPrefix)) {
      if (key < `${this.backupPrefix}/${oldest}`) await this.cloudStore.deleteObject(key);
    }
  }

  /**
   * Resolves once a snapshot with everything written so far has arrived. While one is being uploaded, all further
   * callers share the one that follows it.
   */
  public pushSnapshotNow(db: ForgeDatabase): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.next) return this.next;
    if (!this.running) return this.startSnapshot(db);
    this.next = this.running
      .catch(() => {})
      .then(() => {
        this.next = null;
        return this.startSnapshot(db);
      });
    return this.next;
  }

  private startSnapshot(db: ForgeDatabase): Promise<void> {
    const run = this.writeSnapshot(db).finally(() => {
      this.running = null;
    });
    this.running = run;
    return run;
  }

  private async writeSnapshot(db: ForgeDatabase): Promise<void> {
    const tmpSnap = `${path.resolve(this.dbPath)}.snap.sqlite`;
    try {
      if (existsSync(tmpSnap)) unlinkSync(tmpSnap);
      // Consistent atomic SQLite snapshot via VACUUM INTO (safe with WAL mode!)
      db.db.exec(`VACUUM INTO '${tmpSnap.replace(/'/g, "''")}'`);
      const bytes = new Uint8Array(readFileSync(tmpSnap));
      await this.cloudStore.uploadObject(this.dbRemoteKey, bytes, "application/x-sqlite3");
      await this.keepDailyBackup(bytes).catch((err) => console.error("[cloud-sync] Tagessicherung fehlgeschlagen:", err));
      await this.cloudStore.flushPending();
    } finally {
      if (existsSync(tmpSnap)) {
        try { unlinkSync(tmpSnap); } catch {}
      }
    }
  }
}

export function listLocalCacheFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listLocalCacheFiles(full));
    else out.push(full);
  }
  return out;
}

export interface ValidatedExternalImage {
  mediaType: "image/webp" | "image/png" | "image/jpeg";
  ext: "webp" | "png" | "jpg";
  byteSize: number;
}

export const MAX_EXTERNAL_IMAGE_BYTES = 600 * 1024; // 600 KB (WebP compressed in browser is ~15-120 KB)

/**
 * Strict magic-byte check for uploaded images (WebP, PNG, JPEG only — never scripts/HTML/SVG).
 */
export function validateExternalImageBytes(bytes: Uint8Array): ValidatedExternalImage {
  if (!bytes || bytes.byteLength < 16) {
    throw new Error("CORE.MEDIA_INVALID: Bilddatei ist leer oder beschädigt.");
  }
  if (bytes.byteLength > MAX_EXTERNAL_IMAGE_BYTES) {
    throw new Error("CORE.MEDIA_TOO_LARGE: Bilddatei überschreitet das 600-KB-Limit (bitte als komprimiertes WebP/JPG hochladen).");
  }
  // WebP: RIFF....WEBP
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  if (isWebp) return { mediaType: "image/webp", ext: "webp", byteSize: bytes.byteLength };

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (isPng) return { mediaType: "image/png", ext: "png", byteSize: bytes.byteLength };

  // JPEG: FF D8 FF
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (isJpeg) return { mediaType: "image/jpeg", ext: "jpg", byteSize: bytes.byteLength };

  throw new Error("CORE.MEDIA_INVALID: Nur echte WebP-, PNG- oder JPEG-Bilder sind erlaubt.");
}

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  endpointOverride?: string;
  fetchImpl?: typeof fetch;
}

/** Deletes an image uploaded through `uploadExternalImage` from Cloudinary. Other URLs are left alone. */
export async function deleteCloudinaryImage(url: string, cfg: CloudinaryConfig): Promise<void> {
  const prefix = `https://res.cloudinary.com/${cfg.cloudName}/image/upload/`;
  const publicId = url.startsWith(prefix) ? /^(?:v\d+\/)?(funkonext-forge\/.+)\.[a-z]+$/.exec(url.slice(prefix.length))?.[1] : undefined;
  if (!publicId) return;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHash("sha1").update(`public_id=${publicId}&timestamp=${timestamp}${cfg.apiSecret}`, "utf8").digest("hex");
  const res = await withTimeout(cfg.fetchImpl ?? fetch, CLOUDINARY_TIMEOUT_MS)(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/destroy`, {
    method: "POST",
    body: new URLSearchParams({ public_id: publicId, timestamp, api_key: cfg.apiKey, signature }),
  });
  if (!res.ok) throw new Error(`CORE.MEDIA_DELETE_FAILED: Cloudinary antwortete mit HTTP ${res.status}.`);
}

/**
 * Uploads a validated image externally:
 * 1) Cloudinary Free CDN (up to 25 GB/mo, 0 EUR, no credit card!) when configured via env vars.
 * 2) External Supabase Storage fallback (1 GB free, already connected!) via ObjectStore.
 */
export async function uploadExternalImage(input: {
  bytes: Uint8Array;
  purpose: "avatar" | "community_photo";
  userId: string;
  store: ObjectStore;
  cloudinary?: CloudinaryConfig | null;
}): Promise<{ provider: "cloudinary" | "supabase_storage"; url: string; mediaType: string; byteSize: number }> {
  const checked = validateExternalImageBytes(input.bytes);

  if (input.cloudinary?.cloudName && input.cloudinary.apiKey && input.cloudinary.apiSecret) {
    const cfg = input.cloudinary;
    const fetchFn = withTimeout(cfg.fetchImpl ?? fetch, CLOUDINARY_TIMEOUT_MS);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const folder = `funkonext-forge/${input.purpose}`;
    const toSign = `folder=${folder}&timestamp=${timestamp}${cfg.apiSecret}`;
    const signature = createHash("sha1").update(toSign, "utf8").digest("hex");

    const form = new FormData();
    const copy = new Uint8Array(input.bytes.byteLength);
    copy.set(input.bytes);
    form.append("file", new Blob([copy], { type: checked.mediaType }), `${input.purpose}.${checked.ext}`);
    form.append("api_key", cfg.apiKey);
    form.append("timestamp", timestamp);
    form.append("folder", folder);
    form.append("signature", signature);

    const endpoint = cfg.endpointOverride || `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`;
    const failed = (reason: string) => {
      console.error(`[media] Bild-Upload zu Cloudinary fehlgeschlagen: ${reason}`);
      return Object.assign(new Error("CORE.MEDIA_UPLOAD_FAILED: Das Bild ließ sich gerade nicht hochladen. Bitte versuche es später erneut."), {
        statusCode: 503,
      });
    };
    let json: { secure_url?: string };
    try {
      const res = await fetchFn(endpoint, { method: "POST", body: form });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 160)}`);
      json = (await res.json()) as { secure_url?: string };
    } catch (err) {
      throw failed(err instanceof Error ? err.message : "unbekannt");
    }
    if (!json.secure_url || !json.secure_url.startsWith("https://")) {
      throw failed("keine gültige Bildadresse");
    }
    return {
      provider: "cloudinary",
      url: json.secure_url,
      mediaType: checked.mediaType,
      byteSize: checked.byteSize,
    };
  }

  // Automatic external Supabase Storage fallback via ObjectStore under isolated `public-media/` prefix
  if (!input.store.available) {
    throw new Error("CORE.STORAGE_UNAVAILABLE: Externer Bildspeicher ist derzeit nicht erreichbar.");
  }
  const stored = input.store.put("public-media", input.bytes);
  const keyId = stored.storageKey.replace(/^public-media\//, "");
  return {
    provider: "supabase_storage",
    url: `/api/v1/media/public/${keyId}.${checked.ext}`,
    mediaType: checked.mediaType,
    byteSize: checked.byteSize,
  };
}
