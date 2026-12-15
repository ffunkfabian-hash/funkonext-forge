import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ForgeDatabase } from "./db.js";
import { LocalPrivateObjectStore, type ObjectStore, type StorageNamespace } from "./storage.js";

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
  private readonly pendingUploads = new Set<Promise<void>>();

  constructor(
    localDir: string,
    private readonly cfg: SupabaseStorageConfig
  ) {
    this.rootDir = path.resolve(localDir);
    this.local = new LocalPrivateObjectStore(this.rootDir);
    this.baseUrl = cfg.supabaseUrl.replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
    this.fetchFn = cfg.fetchImpl ?? fetch;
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
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`CORE.CLOUD_DOWNLOAD_FAILED: Download von '${clean}' fehlgeschlagen (${res.status} ${txt}).`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  public async deleteObject(objectPath: string): Promise<void> {
    const clean = objectPath.replace(/^\/+/, "");
    await this.fetchFn(`${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.cfg.bucket)}`, {
      method: "DELETE",
      headers: this.authHeaders("application/json"),
      body: JSON.stringify({ prefixes: [clean] }),
    }).catch(() => {});
  }

  public async listPrefix(prefix: string): Promise<string[]> {
    const res = await this.fetchFn(`${this.baseUrl}/storage/v1/object/list/${encodeURIComponent(this.cfg.bucket)}`, {
      method: "POST",
      headers: this.authHeaders("application/json"),
      body: JSON.stringify({ prefix, limit: 1000, offset: 0 }),
    });
    if (!res.ok) return [];
    const items = (await res.json().catch(() => [])) as Array<{ name?: string; id?: string | null }>;
    return items.filter((it) => it.name && it.id !== null).map((it) => `${prefix}/${it.name}`);
  }

  /**
   * Restores all persisted private blobs (assets/exports/batches) from Supabase Storage into the local cache directory on cold start.
   */
  public async hydrateAllObjects(): Promise<{ restoredCount: number }> {
    let restoredCount = 0;
    for (const ns of ["assets", "exports", "batches", "public-media"] as const) {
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

  public put(namespace: StorageNamespace, bytes: Uint8Array) {
    const res = this.local.put(namespace, bytes);
    const task = this.uploadObject(res.storageKey, bytes)
      .catch((err) => console.error("[cloud-sync] Blob-Upload fehlgeschlagen:", err))
      .finally(() => this.pendingUploads.delete(task));
    this.pendingUploads.add(task);
    return res;
  }

  public get(storageKey: string): Uint8Array | null {
    return this.local.get(storageKey);
  }

  public delete(storageKey: string): void {
    this.local.delete(storageKey);
    const task = this.deleteObject(storageKey).finally(() => this.pendingUploads.delete(task));
    this.pendingUploads.add(task);
  }

  public async flushPending(): Promise<void> {
    await Promise.all([...this.pendingUploads]);
  }
}

/**
 * Coordinates consistent SQLite snapshot hydration & persistence against a private Supabase Storage bucket
 * for single-instance 0-EUR cloud deployments (Render Free / Koyeb Free + Supabase Free).
 */
export class SupabaseSqliteSync {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private syncing = false;
  private dirtyAgain = false;
  private readonly dbRemoteKey = "db/funkonext-forge.sqlite";

  constructor(
    private readonly dbPath: string,
    private readonly cloudStore: SupabaseBackedObjectStore
  ) {}

  public async hydrateBeforeOpen(): Promise<{ restoredDb: boolean; restoredObjects: number }> {
    await this.cloudStore.ensureBucketExists();
    mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
    let restoredDb = false;
    const remoteDb = await this.cloudStore.downloadObject(this.dbRemoteKey);
    if (remoteDb && remoteDb.byteLength > 0) {
      writeFileSync(this.dbPath, remoteDb);
      restoredDb = true;
    }
    const { restoredCount } = await this.cloudStore.hydrateAllObjects();
    return { restoredDb, restoredObjects: restoredCount };
  }

  public scheduleSnapshot(db: ForgeDatabase, delayMs = 1500): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pushSnapshotNow(db).catch((err) => console.error("[cloud-sync] DB-Snapshot-Upload fehlgeschlagen:", err));
    }, delayMs);
  }

  public async pushSnapshotNow(db: ForgeDatabase): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.syncing) {
      this.dirtyAgain = true;
      return;
    }
    this.syncing = true;
    const tmpSnap = `${path.resolve(this.dbPath)}.snap.sqlite`;
    try {
      if (existsSync(tmpSnap)) unlinkSync(tmpSnap);
      // Consistent atomic SQLite snapshot via VACUUM INTO (safe with WAL mode!)
      db.db.exec(`VACUUM INTO '${tmpSnap.replace(/'/g, "''")}'`);
      const bytes = new Uint8Array(readFileSync(tmpSnap));
      await this.cloudStore.uploadObject(this.dbRemoteKey, bytes, "application/x-sqlite3");
      await this.cloudStore.flushPending();
    } catch (err) {
      // Fallback copy if VACUUM INTO unavailable
      if (existsSync(this.dbPath)) {
        copyFileSync(this.dbPath, tmpSnap);
        const bytes = new Uint8Array(readFileSync(tmpSnap));
        await this.cloudStore.uploadObject(this.dbRemoteKey, bytes, "application/x-sqlite3");
        await this.cloudStore.flushPending();
      } else {
        throw err;
      }
    } finally {
      if (existsSync(tmpSnap)) {
        try { unlinkSync(tmpSnap); } catch {}
      }
      this.syncing = false;
      if (this.dirtyAgain) {
        this.dirtyAgain = false;
        await this.pushSnapshotNow(db);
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
    const fetchFn = cfg.fetchImpl ?? fetch;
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
    const res = await fetchFn(endpoint, { method: "POST", body: form });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`CORE.MEDIA_UPLOAD_FAILED: Externer Bild-Upload (Cloudinary) fehlgeschlagen (HTTP ${res.status}): ${txt.slice(0, 160)}`);
    }
    const json = (await res.json()) as { secure_url?: string };
    if (!json.secure_url || !json.secure_url.startsWith("https://")) {
      throw new Error("CORE.MEDIA_UPLOAD_FAILED: Externer Dienst lieferte keine gültige Bild-URL.");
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
