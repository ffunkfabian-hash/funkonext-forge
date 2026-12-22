import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import type { StructuredIssue } from "@funkonext/contracts";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_ZIP_ENTRIES = 120;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB

export interface AssetValidationResult {
  ok: boolean;
  detectedMediaType: string;
  sanitizedBytes?: Uint8Array;
  sha256?: string;
  issues: StructuredIssue[];
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Strips PNG ancillary metadata chunks (tEXt, iTXt, zTXt, eXIf) while preserving IHDR/PLTE/IDAT/IEND/tRNS.
 */
function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const keepTypes = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "sRGB", "cHRM"]);
  const chunks: Uint8Array[] = [bytes.slice(0, 8)];
  let pos = 8;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos, false);
    const type = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
    const total = 12 + length;
    if (pos + total > bytes.length) break;
    if (keepTypes.has(type)) {
      chunks.push(bytes.slice(pos, pos + total));
    }
    pos += total;
    if (type === "IEND") break;
  }
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

export function validateSvgContent(raw: string): { ok: boolean; issues: StructuredIssue[] } {
  const issues: StructuredIssue[] = [];
  if (!/<svg[\s>]/i.test(raw)) {
    issues.push({
      code: "CORE.ASSET_INVALID_SVG",
      severity: "blocker",
      fieldPaths: ["/file"],
      messageKey: "errors.asset.invalidSvg",
      suggestedAction: "Bitte eine gültige SVG-Vektorgrafik hochladen.",
    });
    return { ok: false, issues };
  }

  const forbiddenPatterns: Array<[RegExp, string]> = [
    [/<(?:[\w.-]+:)?script[\s>/]/i, "Skript-Tags (<script>) sind in SVGs nicht erlaubt."],
    [/\son[a-z]+\s*=/i, "Event-Handler (z. B. onload/onclick) sind in SVGs nicht erlaubt."],
    [/javascript\s*:/i, "javascript:-URIs sind in SVGs nicht erlaubt."],
    [/<(?:[\w.-]+:)?foreignObject[\s>/]/i, "Eingebettete foreignObject-Elemente sind nicht erlaubt."],
    [/<(?:[\w.-]+:)?(?:iframe|object|embed)[\s>/]/i, "Eingebettete aktive Objekte sind nicht erlaubt."],
    [/(?:xlink:)?href\s*=\s*["']\s*https?:\/\//i, "Externe Ressourcen-Verweise (http/https) in SVGs sind nicht erlaubt."],
    [/url\(\s*(?:["']\s*)?https?:\/\//i, "Externe CSS-Ressourcen in SVGs sind nicht erlaubt."],
    [/<!ENTITY/i, "XML-Entity-Deklarationen (XXE) sind nicht erlaubt."],
  ];

  for (const [re, reason] of forbiddenPatterns) {
    if (re.test(raw)) {
      issues.push({
        code: "CORE.ASSET_UNSAFE_SVG",
        severity: "blocker",
        fieldPaths: ["/file"],
        messageKey: "errors.asset.unsafeSvg",
        messageParams: { reason },
        suggestedAction: "Entferne aktive Skripte, Event-Handler und externe Links aus der SVG-Datei.",
      });
    }
  }
  return { ok: issues.length === 0, issues };
}

export function validateZipSafety(bytes: Uint8Array): {
  ok: boolean;
  entries?: Record<string, Uint8Array>;
  issues: StructuredIssue[];
} {
  const issues: StructuredIssue[] = [];
  let entries: Record<string, Uint8Array>;
  let count = 0;
  let announced = 0;
  try {
    // The sizes are in the directory of the archive, so what is too large never gets unpacked. An archive that lies
    // about them is caught as well: fflate reserves exactly the announced size and cuts off what goes beyond.
    entries = unzipSync(bytes, {
      filter: (file) => {
        count++;
        announced += file.originalSize;
        return count <= MAX_ZIP_ENTRIES && announced <= MAX_ZIP_UNCOMPRESSED_BYTES;
      },
    });
  } catch {
    issues.push({
      code: "CORE.ARCHIVE_CORRUPT",
      severity: "blocker",
      fieldPaths: ["/file"],
      messageKey: "errors.asset.archiveCorrupt",
    });
    return { ok: false, issues };
  }

  const names = Object.keys(entries);
  if (count > MAX_ZIP_ENTRIES) {
    issues.push({
      code: "CORE.ARCHIVE_TOO_MANY_FILES",
      severity: "blocker",
      fieldPaths: ["/file"],
      messageKey: "errors.asset.archiveTooManyFiles",
      messageParams: { count, limit: MAX_ZIP_ENTRIES },
    });
  }

  if (announced > MAX_ZIP_UNCOMPRESSED_BYTES) {
    issues.push({
      code: "CORE.ARCHIVE_TOO_LARGE",
      severity: "blocker",
      fieldPaths: ["/file"],
      messageKey: "errors.asset.archiveTooLarge",
      messageParams: { limitMb: Math.round(MAX_ZIP_UNCOMPRESSED_BYTES / (1024 * 1024)) },
    });
  }
  for (const name of names) {
    if (name.includes("..") || name.startsWith("/") || name.startsWith("\\") || /^[a-zA-Z]:/.test(name)) {
      issues.push({
        code: "CORE.ARCHIVE_PATH_TRAVERSAL",
        severity: "blocker",
        fieldPaths: ["/file"],
        messageKey: "errors.asset.pathTraversal",
        messageParams: { entry: name },
      });
    }
  }

  return { ok: issues.length === 0, entries, issues };
}

/**
 * Inspects actual file bytes (magic numbers + content), never trusting filename or declared MIME alone (Section 22, F41).
 */
export function validateUploadedAsset(
  bytes: Uint8Array,
  originalFilename: string,
  declaredMediaType?: string
): AssetValidationResult {
  const issues: StructuredIssue[] = [];
  if (bytes.byteLength === 0) {
    issues.push({
      code: "CORE.ASSET_EMPTY",
      severity: "blocker",
      fieldPaths: ["/file"],
      messageKey: "errors.asset.empty",
    });
    return { ok: false, detectedMediaType: "application/octet-stream", issues };
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    issues.push({
      code: "CORE.ASSET_TOO_LARGE",
      severity: "blocker",
      fieldPaths: ["/file"],
      messageKey: "errors.asset.tooLarge",
      messageParams: { maxMb: Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)) },
    });
    return { ok: false, detectedMediaType: "application/octet-stream", issues };
  }

  // PNG
  if (isPng(bytes)) {
    const cleaned = stripPngMetadata(bytes);
    return {
      ok: true,
      detectedMediaType: "image/png",
      sanitizedBytes: cleaned,
      sha256: sha256Hex(cleaned),
      issues: [],
    };
  }

  // JPEG
  if (isJpeg(bytes)) {
    return {
      ok: true,
      detectedMediaType: "image/jpeg",
      sanitizedBytes: bytes,
      sha256: sha256Hex(bytes),
      issues: [],
    };
  }

  // ZIP / 3MF
  if (isZip(bytes)) {
    const zipCheck = validateZipSafety(bytes);
    if (!zipCheck.ok) {
      return { ok: false, detectedMediaType: "application/zip", issues: zipCheck.issues };
    }
    const is3mf = Boolean(zipCheck.entries?.["3D/3dmodel.model"]);
    return {
      ok: true,
      detectedMediaType: is3mf ? "model/3mf" : "application/zip",
      sanitizedBytes: bytes,
      sha256: sha256Hex(bytes),
      issues: [],
    };
  }

  // SVG or JSON (inspect text)
  const text = strFromU8(bytes);
  const trimmed = text.trim();
  const ext = path.extname(originalFilename).toLowerCase();

  if (trimmed.startsWith("<svg") || trimmed.includes("<svg") || ext === ".svg" || declaredMediaType === "image/svg+xml") {
    const svgCheck = validateSvgContent(text);
    if (!svgCheck.ok) {
      return { ok: false, detectedMediaType: "image/svg+xml", issues: svgCheck.issues };
    }
    return {
      ok: true,
      detectedMediaType: "image/svg+xml",
      sanitizedBytes: bytes,
      sha256: sha256Hex(bytes),
      issues: [],
    };
  }

  if (trimmed.startsWith("{") && (ext === ".json" || declaredMediaType === "application/json")) {
    try {
      JSON.parse(trimmed);
      return {
        ok: true,
        detectedMediaType: "application/json",
        sanitizedBytes: bytes,
        sha256: sha256Hex(bytes),
        issues: [],
      };
    } catch {
      issues.push({
        code: "CORE.ASSET_INVALID_JSON",
        severity: "blocker",
        fieldPaths: ["/file"],
        messageKey: "errors.asset.invalidJson",
      });
      return { ok: false, detectedMediaType: "application/json", issues };
    }
  }

  issues.push({
    code: "CORE.ASSET_UNSUPPORTED_TYPE",
    severity: "blocker",
    fieldPaths: ["/file"],
    messageKey: "errors.asset.unsupportedType",
    suggestedAction: "Unterstützt werden PNG, JPEG, sicheres SVG, 3MF, ZIP und JSON.",
  });
  return { ok: false, detectedMediaType: "application/octet-stream", issues };
}

export type StorageNamespace = "assets" | "exports" | "batches" | "public-media";

export interface ObjectStore {
  readonly available: boolean;
  put(namespace: StorageNamespace, bytes: Uint8Array): { storageKey: string; sha256: string; size: number };
  get(storageKey: string): Uint8Array | null;
  delete(storageKey: string): void;
}

export class LocalPrivateObjectStore implements ObjectStore {
  public readonly available = true;
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    mkdirSync(this.rootDir, { recursive: true });
  }

  public put(namespace: StorageNamespace, bytes: Uint8Array) {
    const sha256 = sha256Hex(bytes);
    // Opaque key prevents guessable URLs and avoids global deduplication side-channels (Section 22)
    const storageKey = `${namespace}/${randomUUID()}-${sha256.slice(0, 12)}`;
    const full = path.resolve(this.rootDir, storageKey);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, bytes);
    return { storageKey, sha256, size: bytes.byteLength };
  }

  public get(storageKey: string): Uint8Array | null {
    if (storageKey.includes("..") || path.isAbsolute(storageKey)) return null;
    const full = path.resolve(this.rootDir, storageKey);
    if (!full.startsWith(this.rootDir) || !existsSync(full)) return null;
    return new Uint8Array(readFileSync(full));
  }

  public delete(storageKey: string): void {
    if (storageKey.includes("..") || path.isAbsolute(storageKey)) return;
    const full = path.resolve(this.rootDir, storageKey);
    if (full.startsWith(this.rootDir) && existsSync(full)) {
      unlinkSync(full);
    }
  }
}

export class MemoryPrivateObjectStore implements ObjectStore {
  public readonly available = true;
  private readonly blobs = new Map<string, Uint8Array>();

  public put(namespace: StorageNamespace, bytes: Uint8Array) {
    const sha256 = sha256Hex(bytes);
    const storageKey = `${namespace}/${randomUUID()}-${sha256.slice(0, 12)}`;
    this.blobs.set(storageKey, new Uint8Array(bytes));
    return { storageKey, sha256, size: bytes.byteLength };
  }

  public get(storageKey: string): Uint8Array | null {
    return this.blobs.get(storageKey) ?? null;
  }

  public delete(storageKey: string): void {
    this.blobs.delete(storageKey);
  }
}

export class UnavailableObjectStore implements ObjectStore {
  public readonly available = false;
  public put(): never {
    throw new Error("CORE.STORAGE_UNAVAILABLE: Objektspeicher ist nicht konfiguriert oder nicht erreichbar.");
  }
  public get(): null {
    return null;
  }
  public delete(): void {
    // no-op
  }
}
