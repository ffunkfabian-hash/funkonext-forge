import { randomBytes, randomUUID } from "node:crypto";
import { Zip, ZipDeflate, strToU8, zipSync } from "fflate";
import type {
  AssetReference,
  DependencyManifest,
  ExportFormat,
  FitDefinition,
  FitTestVariant,
  GeometryPart,
  GeometryPurpose,
  GeometryRequest,
  GeometryResult,
  JobState,
  ProjectRevision,
  ProjectTransferPackage,
  QualityProfileName,
  SourceKind,
  StructuredIssue,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  CORE_COORDINATE_SYSTEM,
  CORE_UNITS,
  applyFitDeltaToFitDefinition,
  computeInputDigest,
  exportFileBase,
  fileNameBase,
  getPrinterProfile,
  validateFitDefinition,
  validateFitTestVariant,
  validateProjectTransferPackage,
} from "@funkonext/contracts";
import {
  PlatePacker,
  export3mf,
  exportBinaryStl,
  exportStlZip,
  getBundledDefaultFont,
  DEFAULT_FONT_ID,
  resolveCuratedFont,
} from "@funkonext/geometry";
import type { ForgeDatabase } from "./db.js";
import { extractTextFromSvgBytes, extractUserTextFromParameters, type SafetyService } from "./content-guard.js";
import { assertBatchSize } from "./csv.js";
import { describeError, invalidInput, logUnexpectedError } from "./errors.js";
import type { AuthActor, PolicyService } from "./policy.js";
import { GeometryCache } from "./geometry-cache.js";
import type { ModuleRegistry, PrivateGeometryData } from "./registry.js";
import { sha256Hex, validateUploadedAsset, type ObjectStore } from "./storage.js";

function emitEvent(db: ForgeDatabase, eventType: string, aggregateId: string, payload: Record<string, unknown>) {
  db.db
    .prepare(
      `INSERT INTO domain_events (event_id, event_type, contract_version, aggregate_id, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(randomUUID(), eventType, CORE_CONTRACT_VERSION, aggregateId, JSON.stringify(payload), new Date().toISOString());
}

function revisionNotFound() {
  const err = new Error("CORE.REVISION_NOT_FOUND: Diese Projektversion existiert nicht oder ist nicht für dich freigegeben.");
  (err as Error & { statusCode?: number }).statusCode = 404;
  return err;
}

/** Expiry dates are compared as text, so only the one spelling of `toISOString` may be stored. */
function readExpiry(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value) ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) {
    throw invalidInput("CORE.SHARE_EXPIRY_INVALID: Das Ablaufdatum der Freigabe ist ungültig.");
  }
  return date.toISOString();
}

function forbidden(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 403 });
}

/** A revision of a print profile can be used by its owner, that of a system preset by everybody. */
function mayUsePrintProfile(db: ForgeDatabase, ownerId: string, revisionId: string): boolean {
  return Boolean(
    db.db
      .prepare(
        `SELECT 1 FROM print_profile_revisions r JOIN print_profiles p ON p.id = r.print_profile_id
         WHERE r.revision_id = ? AND (p.is_system_preset = 1 OR p.owner_id = ?)`
      )
      .get(revisionId, ownerId)
  );
}

function assertUsablePrintProfile(db: ForgeDatabase, actor: AuthActor, revisionId: string | null | undefined): void {
  if (revisionId && !mayUsePrintProfile(db, actor.userId ?? "", revisionId)) {
    throw forbidden("CORE.PRINT_PROFILE_FORBIDDEN: Dieses Druckprofil gibt es nicht oder es gehört nicht dir.");
  }
}

/** Styles without an owner come with the platform. */
function mayUseStyle(db: ForgeDatabase, ownerId: string, revisionId: string): boolean {
  return Boolean(
    db.db
      .prepare(
        `SELECT 1 FROM style_preset_revisions r JOIN style_presets s ON s.id = r.style_preset_id
         WHERE r.revision_id = ? AND (s.owner_id IS NULL OR s.owner_id = ?)`
      )
      .get(revisionId, ownerId)
  );
}

function assertUsableStyle(db: ForgeDatabase, actor: AuthActor, revisionId: string | null | undefined): void {
  if (revisionId && !mayUseStyle(db, actor.userId ?? "", revisionId)) {
    throw forbidden("CORE.STYLE_FORBIDDEN: Diese Stilvorlage gibt es nicht oder sie gehört nicht dir.");
  }
}

function assertMeasuredValues(values: Record<string, number>): void {
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw invalidInput("CORE.NUMBER_INVALID: Bitte trage mindestens einen Messwert ein.");
  }
  for (const [k, v] of Object.entries(values)) {
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) {
      throw invalidInput(`CORE.NUMBER_INVALID: Messwert '${k}' muss eine positive endliche Zahl in mm sein.`);
    }
  }
}

/** Building geometry takes a while, and the owner can delete the project in another tab meanwhile. */
function projectDeletedMeanwhile(): Error {
  return Object.assign(new Error("CORE.PROJECT_NOT_FOUND: Das Projekt wurde inzwischen gelöscht."), { statusCode: 404 });
}

export class AssetService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly store: ObjectStore,
    private readonly safety?: SafetyService
  ) {}

  public upload(
    actor: AuthActor,
    input: {
      bytes: Uint8Array;
      originalFilename: string;
      declaredMediaType?: string;
      licenseNote?: string;
      origin?: string;
      rightsConfirmed?: boolean;
      requireRightsConfirmation?: boolean;
      ip?: string;
    }
  ) {
    this.policy.assert(actor, "library.manage.own");
    if (this.safety && (input.requireRightsConfirmation || input.rightsConfirmed === false)) {
      this.safety.assertRightsConfirmed(input.rightsConfirmed, "den Datei-/SVG-Upload");
    }
    if (!this.store.available) {
      throw new Error("CORE.STORAGE_UNAVAILABLE: Objektspeicher nicht verfügbar.");
    }
    const validation = validateUploadedAsset(input.bytes, input.originalFilename, input.declaredMediaType);
    if (!validation.ok || !validation.sanitizedBytes || !validation.sha256) {
      const err = new Error(`CORE.ASSET_REJECTED: ${validation.issues.map((i) => i.code).join(", ")}`);
      (err as Error & { issues?: StructuredIssue[]; statusCode?: number }).issues = validation.issues;
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const svgTexts =
      validation.detectedMediaType === "image/svg+xml"
        ? extractTextFromSvgBytes(validation.sanitizedBytes, input.originalFilename)
        : [input.originalFilename];
    const safetyResult = this.safety?.checkAndLog(actor, "svg_upload", svgTexts, { ip: input.ip, logTrademark: false });

    const stored = this.store.put("assets", validation.sanitizedBytes);
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO assets (id, owner_id, storage_key, original_filename, media_type, byte_size, sha256, origin, license_note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        actor.userId!,
        stored.storageKey,
        input.originalFilename.slice(0, 180),
        validation.detectedMediaType,
        stored.size,
        stored.sha256,
        input.origin || "user_upload",
        input.licenseNote || "Eigene Datei",
        now
      );

    if (this.safety && input.rightsConfirmed === true) {
      this.safety.recordRightsConfirmation(actor, "svg_upload", id);
    }

    return {
      assetId: id,
      mediaType: validation.detectedMediaType,
      byteSize: stored.size,
      sha256: stored.sha256,
      originalFilename: input.originalFilename,
      createdAt: now,
      safetyNotices: safetyResult?.issues || [],
    };
  }

  public listOwn(actor: AuthActor) {
    this.policy.assert(actor, "library.manage.own");
    return this.db.db
      .prepare(
        `SELECT id, original_filename, media_type, byte_size, sha256, origin, license_note, archived_at, created_at
         FROM assets WHERE owner_id = ? ORDER BY created_at DESC`
      )
      .all(actor.userId!);
  }

  public readAuthorizedBytes(actor: AuthActor, assetId: string): { bytes: Uint8Array; mediaType: string; filename: string; sha256: string } {
    const row = this.db.db
      .prepare("SELECT * FROM assets WHERE id = ?")
      .get(assetId) as
      | { id: string; owner_id: string; storage_key: string; original_filename: string; media_type: string; sha256: string }
      | undefined;
    if (!row) {
      const err = new Error("CORE.ASSET_NOT_FOUND: Asset nicht gefunden.");
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    this.policy.assert(actor, "library.manage.own", { ownerId: row.owner_id, resourceId: assetId });
    const bytes = this.store.get(row.storage_key);
    if (!bytes) throw new Error("CORE.STORAGE_MISSING: Datei im Objektspeicher nicht vorhanden.");
    if (sha256Hex(bytes) !== row.sha256) {
      throw new Error("CORE.ASSET_INTEGRITY_FAILED: Hash-Prüfung fehlgeschlagen.");
    }
    return { bytes, mediaType: row.media_type, filename: row.original_filename, sha256: row.sha256 };
  }

  public archiveOwn(actor: AuthActor, assetId: string) {
    const row = this.db.db.prepare("SELECT owner_id FROM assets WHERE id = ?").get(assetId) as { owner_id: string } | undefined;
    if (!row) throw new Error("CORE.ASSET_NOT_FOUND");
    this.policy.assert(actor, "library.manage.own", { ownerId: row.owner_id });
    const refs = this.db.db
      .prepare("SELECT COUNT(*) as cnt FROM project_revisions WHERE asset_refs_json LIKE ?")
      .get(`%${assetId}%`) as { cnt: number };
    const now = new Date().toISOString();
    this.db.db.prepare("UPDATE assets SET archived_at = ? WHERE id = ?").run(now, assetId);
    return { archived: true, referencedByRevisions: refs.cnt };
  }
}

export class ReferenceObjectService {
  constructor(private readonly db: ForgeDatabase, private readonly policy: PolicyService) {}

  public create(
    actor: AuthActor,
    input: {
      name: string;
      description?: string;
      measurementSchemaId: string;
      measuredValues: Record<string, number>;
      measurementMethod: string;
      uncertaintyMm?: number | null;
      evidenceAssetIds?: string[];
      sourceKind?: SourceKind;
    }
  ) {
    this.policy.assert(actor, "objects.manage.own");
    assertMeasuredValues(input.measuredValues);
    const id = randomUUID();
    const revisionId = randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO reference_objects (id, owner_id, name, current_revision_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(id, actor.userId!, input.name.trim(), revisionId, now, now);
      this.db.db
        .prepare(
          `INSERT INTO reference_object_revisions (revision_id, reference_object_id, owner_id, description, measurement_schema_id, measured_values_json, measurement_method, uncertainty_mm, evidence_asset_ids_json, source_kind, version_number, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          revisionId,
          id,
          actor.userId!,
          input.description ?? "",
          input.measurementSchemaId,
          JSON.stringify(input.measuredValues),
          input.measurementMethod,
          input.uncertaintyMm ?? null,
          JSON.stringify(input.evidenceAssetIds ?? []),
          input.sourceKind ?? "user_measured",
          now
        );
    });
    return { referenceObjectId: id, revisionId, versionNumber: 1 };
  }

  public createRevision(
    actor: AuthActor,
    referenceObjectId: string,
    input: {
      description?: string;
      measuredValues: Record<string, number>;
      measurementMethod: string;
      uncertaintyMm?: number | null;
      evidenceAssetIds?: string[];
    }
  ) {
    const obj = this.db.db
      .prepare("SELECT * FROM reference_objects WHERE id = ?")
      .get(referenceObjectId) as { id: string; owner_id: string; current_revision_id: string } | undefined;
    if (!obj) throw new Error("CORE.REF_OBJECT_NOT_FOUND");
    this.policy.assert(actor, "objects.manage.own", { ownerId: obj.owner_id });
    assertMeasuredValues(input.measuredValues);

    const prev = this.db.db
      .prepare("SELECT * FROM reference_object_revisions WHERE revision_id = ?")
      .get(obj.current_revision_id) as { measurement_schema_id: string; source_kind: SourceKind; version_number: number };

    const revisionId = randomUUID();
    const nextVersion = prev.version_number + 1;
    const now = new Date().toISOString();

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO reference_object_revisions (revision_id, reference_object_id, owner_id, description, measurement_schema_id, measured_values_json, measurement_method, uncertainty_mm, evidence_asset_ids_json, source_kind, version_number, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          revisionId,
          referenceObjectId,
          obj.owner_id,
          input.description ?? "",
          prev.measurement_schema_id,
          JSON.stringify(input.measuredValues),
          input.measurementMethod,
          input.uncertaintyMm ?? null,
          JSON.stringify(input.evidenceAssetIds ?? []),
          prev.source_kind,
          nextVersion,
          now
        );
      this.db.db
        .prepare("UPDATE reference_objects SET current_revision_id = ?, updated_at = ? WHERE id = ?")
        .run(revisionId, now, referenceObjectId);
    });

    // Identify dependent projects referencing the previous revision (F27: never mutate them silently!)
    const dependentProjects = this.db.db
      .prepare(
        `SELECT DISTINCT p.id, p.title, p.current_revision_id
         FROM projects p JOIN project_revisions r ON r.revision_id = p.current_revision_id
         WHERE p.owner_id = ? AND r.reference_object_revision_ids_json LIKE ?`
      )
      .all(obj.owner_id, `%${obj.current_revision_id}%`);

    return { referenceObjectId, revisionId, versionNumber: nextVersion, dependentProjects };
  }

  public listOwn(actor: AuthActor) {
    this.policy.assert(actor, "objects.manage.own");
    const rows = this.db.db
      .prepare(
        `SELECT o.id, o.name, o.current_revision_id, o.updated_at,
                r.description, r.measurement_schema_id, r.measured_values_json, r.measurement_method, r.uncertainty_mm, r.source_kind, r.version_number
         FROM reference_objects o JOIN reference_object_revisions r ON r.revision_id = o.current_revision_id
         WHERE o.owner_id = ? AND o.archived_at IS NULL ORDER BY o.updated_at DESC`
      )
      .all(actor.userId!) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      currentRevisionId: r.current_revision_id,
      versionNumber: r.version_number,
      description: r.description,
      measurementSchemaId: r.measurement_schema_id,
      measuredValues: JSON.parse(String(r.measured_values_json)),
      measurementMethod: r.measurement_method,
      uncertaintyMm: r.uncertainty_mm,
      sourceKind: r.source_kind,
      updatedAt: r.updated_at,
    }));
  }

  /**
   * Produces a privacy-safe publishable snapshot stripping private description, photos, and internal IDs (Section 19, F47).
   */
  public buildPublishableSnapshot(revisionId: string): ReferenceSnapshot | null {
    const rev = this.db.db
      .prepare("SELECT * FROM reference_object_revisions WHERE revision_id = ?")
      .get(revisionId) as Record<string, unknown> | undefined;
    if (!rev) return null;
    return {
      snapshotId: `ref-snap-${randomUUID().slice(0, 12)}`,
      measurementSchemaId: String(rev.measurement_schema_id),
      measuredValues: JSON.parse(String(rev.measured_values_json)) as Record<string, number>,
      measurementMethod: String(rev.measurement_method),
      uncertaintyMm: rev.uncertainty_mm === null ? null : Number(rev.uncertainty_mm),
      sourceKind: String(rev.source_kind) as SourceKind,
    };
  }
}

export class PrintProfileService {
  constructor(private readonly db: ForgeDatabase, private readonly policy: PolicyService) {}

  public listAvailable(actor: AuthActor) {
    this.policy.assert(actor, "profiles.manage.own");
    const rows = this.db.db
      .prepare(
        `SELECT p.id, p.name, p.is_system_preset, p.current_revision_id,
                r.printer_name, r.build_volume_mm_json, r.nozzle_mm, r.layer_height_mm,
                r.material_profile_revision_id, r.material_name, r.orientation, r.supports_required, r.version_number
         FROM print_profiles p JOIN print_profile_revisions r ON r.revision_id = p.current_revision_id
         WHERE p.is_system_preset = 1 OR p.owner_id = ? ORDER BY p.is_system_preset DESC, p.updated_at DESC`
      )
      .all(actor.userId!) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      isSystemPreset: Boolean(r.is_system_preset),
      currentRevisionId: r.current_revision_id,
      printerName: r.printer_name,
      buildVolumeMm: JSON.parse(String(r.build_volume_mm_json)),
      nozzleMm: r.nozzle_mm,
      layerHeightMm: r.layer_height_mm,
      materialProfileRevisionId: r.material_profile_revision_id,
      materialName: r.material_name,
      orientation: r.orientation,
      supportsRequired: Boolean(r.supports_required),
      versionNumber: r.version_number,
    }));
  }

  public create(
    actor: AuthActor,
    input: {
      name: string;
      printerName: string;
      buildVolumeMm: [number, number, number];
      nozzleMm: number;
      layerHeightMm: number;
      materialProfileRevisionId?: string | null;
      materialName?: string | null;
      orientation?: string;
      supportsRequired?: boolean;
      notes?: string;
    }
  ) {
    this.policy.assert(actor, "profiles.manage.own");
    const id = randomUUID();
    const revisionId = randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO print_profiles (id, owner_id, name, is_system_preset, current_revision_id, created_at, updated_at)
           VALUES (?, ?, ?, 0, ?, ?, ?)`
        )
        .run(id, actor.userId!, input.name.trim(), revisionId, now, now);
      this.db.db
        .prepare(
          `INSERT INTO print_profile_revisions (revision_id, print_profile_id, printer_name, build_volume_mm_json, nozzle_mm, layer_height_mm, material_profile_revision_id, material_name, orientation, supports_required, notes, version_number, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          revisionId,
          id,
          input.printerName,
          JSON.stringify(input.buildVolumeMm),
          input.nozzleMm,
          input.layerHeightMm,
          input.materialProfileRevisionId ?? null,
          input.materialName ?? null,
          input.orientation ?? "flat_z0",
          input.supportsRequired ? 1 : 0,
          input.notes ?? "",
          now
        );
    });
    return { printProfileId: id, revisionId, versionNumber: 1 };
  }
}

export class StyleService {
  constructor(private readonly db: ForgeDatabase, private readonly policy: PolicyService) {}

  public create(actor: AuthActor, input: { name: string; tokens: Record<string, string | number> }) {
    this.policy.assert(actor, "library.manage.own");
    const id = randomUUID();
    const revisionId = randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare("INSERT INTO style_presets (id, owner_id, name, current_revision_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(id, actor.userId!, input.name.trim(), revisionId, now, now);
      this.db.db
        .prepare("INSERT INTO style_preset_revisions (revision_id, style_preset_id, tokens_json, version_number, created_at) VALUES (?, ?, ?, 1, ?)")
        .run(revisionId, id, JSON.stringify(input.tokens), now);
    });
    return { stylePresetId: id, revisionId, versionNumber: 1 };
  }

  public update(actor: AuthActor, stylePresetId: string, tokens: Record<string, string | number>) {
    const row = this.db.db
      .prepare("SELECT owner_id, current_revision_id FROM style_presets WHERE id = ?")
      .get(stylePresetId) as { owner_id: string | null; current_revision_id: string } | undefined;
    if (!row) throw new Error("CORE.STYLE_NOT_FOUND");
    this.policy.assert(actor, "library.manage.own", { ownerId: row.owner_id ?? "__system__" });
    const prev = this.db.db
      .prepare("SELECT version_number FROM style_preset_revisions WHERE revision_id = ?")
      .get(row.current_revision_id) as { version_number: number };
    const revisionId = randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare("INSERT INTO style_preset_revisions (revision_id, style_preset_id, tokens_json, version_number, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(revisionId, stylePresetId, JSON.stringify(tokens), prev.version_number + 1, now);
      this.db.db
        .prepare("UPDATE style_presets SET current_revision_id = ?, updated_at = ? WHERE id = ?")
        .run(revisionId, now, stylePresetId);
    });
    return { stylePresetId, revisionId, versionNumber: prev.version_number + 1 };
  }
}

/** Measurements as a community submission carries them, without anything that leads back to the private object. */
export interface ReferenceSnapshot {
  snapshotId: string;
  measurementSchemaId: string;
  measuredValues: Record<string, number>;
  measurementMethod: string;
  uncertaintyMm: number | null;
  sourceKind: SourceKind;
}

export interface GeometryInput {
  /** For a frozen submission: the measurements its parameters refer to. */
  referenceSnapshots?: ReferenceSnapshot[];
  requestId?: string;
  revisionId?: string;
  workingCopyToken?: string;
  actorUserId?: string;
  purpose: GeometryPurpose;
  moduleId: string;
  moduleVersion: string;
  qualityProfile: QualityProfileName;
  parameters: Record<string, unknown>;
}

export type GeometryRunner = (request: GeometryRequest, privateData: PrivateGeometryData | null) => Promise<GeometryResult>;

export class GeometryService {
  private readonly cache = new GeometryCache();
  private readonly inProgress = new Map<string, Promise<GeometryResult>>();

  constructor(private readonly registry: ModuleRegistry) {}

  /** Builds the model. The server replaces this to compute in another thread. */
  public runner: GeometryRunner = (request, privateData) =>
    this.registry.get(request.moduleId, request.moduleVersion)!.buildGeometry(request, privateData);

  /** Completes a request and fetches the private data it needs. */
  public prepare(input: GeometryInput): { request: GeometryRequest; privateData: PrivateGeometryData | null } {
    const impl = this.registry.get(input.moduleId, input.moduleVersion);
    if (!impl) {
      throw new Error(
        `CORE.ENGINE_UNAVAILABLE: Modul-Release ${input.moduleId}@${input.moduleVersion} ist in dieser Instanz nicht ausführbar.`
      );
    }
    const inputDigest = computeInputDigest({
      moduleId: input.moduleId,
      moduleVersion: impl.manifest.moduleVersion,
      schemaVersion: impl.manifest.schemaVersion,
      engineVersion: impl.release.engineVersion,
      parameters: input.parameters,
    });
    const request: GeometryRequest = {
      requestId: input.requestId || randomUUID(),
      revisionId: input.revisionId,
      workingCopyToken: input.workingCopyToken,
      actorUserId: input.actorUserId,
      purpose: input.purpose,
      moduleId: input.moduleId,
      moduleVersion: impl.manifest.moduleVersion,
      engineVersion: impl.release.engineVersion,
      qualityProfile: input.qualityProfile,
      parameters: input.parameters,
      inputDigest,
    };
    return { request, privateData: impl.loadPrivateData?.(request) ?? null };
  }

  public async execute(input: GeometryInput, signal?: AbortSignal): Promise<GeometryResult> {
    if (signal?.aborted) {
      throw new Error("CORE.GEOMETRY_ABORTED: Berechnung wurde abgebrochen.");
    }
    const prepared = this.prepare(input);
    const { request } = prepared;
    const privateData = prepared.privateData && new Map(prepared.privateData);
    for (const { snapshotId, sourceKind: _s, ...measured } of input.referenceSnapshots ?? []) {
      // A submission names its measurements by ids of its own, which do not lead to an object of the author anymore
      if (!privateData?.has(snapshotId)) continue;
      const data = { sourceKind: "reference_object", referenceObjectRevisionId: snapshotId, ...measured, isUserMeasured: true };
      privateData.set(snapshotId, { ok: true, data });
    }
    // Never shared: what contains private data, whoever asks next might not be allowed to see it
    const res =
      request.purpose === "preview" && !privateData ? await this.buildShared(request) : await this.runner(request, privateData);
    if (signal?.aborted) {
      throw new Error("CORE.GEOMETRY_ABORTED: Ergebnis verworfen, da bereits eine neuere Anfrage vorliegt.");
    }
    return res;
  }

  /** Previews without private data: the same model is computed once, also when several people ask at the same time. */
  private async buildShared(request: GeometryRequest): Promise<GeometryResult> {
    const key = `${request.qualityProfile}:${request.inputDigest}`;
    let result = this.cache.get(key);
    if (!result) {
      let job = this.inProgress.get(key);
      if (!job) {
        // The one who computes must not appear in the answer for the others
        const { actorUserId: _a, revisionId: _r, workingCopyToken: _w, ...neutral } = request;
        job = this.runner(neutral, null).finally(() => this.inProgress.delete(key));
        this.inProgress.set(key, job);
        result = await job;
        this.cache.set(key, result);
      } else {
        result = await job;
      }
    }
    return {
      ...result,
      requestId: request.requestId,
      ...(request.revisionId === undefined ? {} : { revisionId: request.revisionId }),
      ...(request.workingCopyToken === undefined ? {} : { workingCopyToken: request.workingCopyToken }),
    };
  }
}

export class ProjectService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly registry: ModuleRegistry,
    private readonly store: ObjectStore,
    private readonly safety?: SafetyService
  ) {}

  private buildDependencyManifest(
    ownerId: string,
    moduleId: string,
    moduleVersion: string,
    referenceObjectRevisionIds: string[],
    stylePresetRevisionId: string | null,
    printProfileRevisionId: string | null,
    parameters?: Record<string, unknown>
  ): DependencyManifest {
    const impl = this.registry.get(moduleId, moduleVersion);
    const fontInfo = getBundledDefaultFont().info;
    const pinnedFonts: DependencyManifest["fonts"] = [];
    const seenFontIds = new Set<string>();
    const textBlocks = Array.isArray(parameters?.textBlocks) ? (parameters!.textBlocks as Array<{ fontAssetId?: string }>) : [];
    // Labels choose a font per text, all other modules one for everything
    for (const fontAssetId of [...textBlocks.map((tb) => tb?.fontAssetId), parameters?.textFontId]) {
      if (typeof fontAssetId === "string" && !seenFontIds.has(fontAssetId)) {
        const resolved = resolveCuratedFont(fontAssetId);
        if (resolved) {
          seenFontIds.add(fontAssetId);
          pinnedFonts.push({
            fontId: resolved.meta.fontAssetId,
            version: resolved.meta.version,
            sha256: resolved.meta.sha256,
            license: resolved.meta.license,
            redistributable: resolved.meta.redistributable,
          });
        }
      }
    }
    // Also draws the characters the chosen fonts do not have
    if (!seenFontIds.has(DEFAULT_FONT_ID)) {
      pinnedFonts.push({
        fontId: fontInfo.fontId,
        version: fontInfo.version,
        sha256: fontInfo.sha256,
        license: fontInfo.license,
        redistributable: fontInfo.redistributable,
      });
    }

    const refObjs: DependencyManifest["referenceObjects"] = [];
    for (const revId of referenceObjectRevisionIds) {
      const row = this.db.db
        .prepare("SELECT * FROM reference_object_revisions WHERE revision_id = ?")
        .get(revId) as Record<string, unknown> | undefined;
      if (row) {
        refObjs.push({
          referenceObjectId: String(row.reference_object_id),
          revisionId: revId,
          snapshot: {
            measurementSchemaId: String(row.measurement_schema_id),
            measuredValues: JSON.parse(String(row.measured_values_json)),
            measurementMethod: String(row.measurement_method),
            uncertaintyMm: row.uncertainty_mm === null ? null : Number(row.uncertainty_mm),
            sourceKind: String(row.source_kind) as SourceKind,
          },
        });
      }
    }

    let stylePresetSnapshot: Record<string, unknown> | null = null;
    if (stylePresetRevisionId && mayUseStyle(this.db, ownerId, stylePresetRevisionId)) {
      const sRow = this.db.db
        .prepare("SELECT * FROM style_preset_revisions WHERE revision_id = ?")
        .get(stylePresetRevisionId) as Record<string, unknown> | undefined;
      if (sRow) {
        stylePresetSnapshot = {
          revisionId: stylePresetRevisionId,
          stylePresetId: sRow.style_preset_id,
          tokens: JSON.parse(String(sRow.tokens_json)),
          versionNumber: sRow.version_number,
        };
      }
    }

    let printProfileSnapshot: Record<string, unknown> | null = null;
    if (printProfileRevisionId && mayUsePrintProfile(this.db, ownerId, printProfileRevisionId)) {
      const pRow = this.db.db
        .prepare("SELECT * FROM print_profile_revisions WHERE revision_id = ?")
        .get(printProfileRevisionId) as Record<string, unknown> | undefined;
      if (pRow) {
        printProfileSnapshot = {
          revisionId: printProfileRevisionId,
          printProfileId: pRow.print_profile_id,
          printerName: pRow.printer_name,
          buildVolumeMm: JSON.parse(String(pRow.build_volume_mm_json)),
          nozzleMm: pRow.nozzle_mm,
          layerHeightMm: pRow.layer_height_mm,
          materialProfileRevisionId: pRow.material_profile_revision_id,
          materialName: pRow.material_name,
          orientation: pRow.orientation,
        };
      }
    }

    return {
      moduleRelease: {
        moduleId,
        moduleVersion,
        schemaVersion: impl?.manifest.schemaVersion || "1.0.0",
        engineVersion: impl?.release.engineVersion || "unknown",
        buildHash: impl?.release.buildHash || "unknown",
      },
      fonts: pinnedFonts,
      templates: [],
      standards: [],
      referenceObjects: refObjs,
      stylePresetSnapshot,
      printProfileSnapshot,
      libraries: impl?.release.libraryVersions || {},
    };
  }

  private collectReferencedAssetIds(obj: unknown, out = new Set<string>()): Set<string> {
    if (!obj || typeof obj !== "object") return out;
    if (Array.isArray(obj)) {
      for (const item of obj) this.collectReferencedAssetIds(item, out);
      return out;
    }
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (k === "assetId" && typeof v === "string" && v.trim().length > 0) {
        out.add(v);
      } else if (v && typeof v === "object") {
        this.collectReferencedAssetIds(v, out);
      }
    }
    return out;
  }

  private resolveAndAssertOwnedAssets(actor: AuthActor, explicitRefs: AssetReference[], parameters: Record<string, unknown>): AssetReference[] {
    this.assertOwnedAssets(actor, explicitRefs);
    const merged = new Map<string, AssetReference>();
    for (const r of explicitRefs) merged.set(r.assetId, r);
    for (const assetId of this.collectReferencedAssetIds(parameters)) {
      if (merged.has(assetId)) continue;
      const row = this.db.db
        .prepare("SELECT owner_id, sha256, media_type FROM assets WHERE id = ?")
        .get(assetId) as { owner_id: string; sha256: string; media_type: string } | undefined;
      if (!row || row.owner_id !== actor.userId) {
        throw new Error(`CORE.ASSET_FORBIDDEN: Kein Zugriffsrecht auf Asset ${assetId}.`);
      }
      merged.set(assetId, { assetId, sha256: row.sha256, mediaType: row.media_type });
    }
    return [...merged.values()];
  }

  private collectReferencedRefObjectRevIds(obj: unknown, out = new Set<string>()): Set<string> {
    if (!obj || typeof obj !== "object") return out;
    if (Array.isArray(obj)) {
      for (const item of obj) this.collectReferencedRefObjectRevIds(item, out);
      return out;
    }
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (k === "referenceObjectRevisionId" && typeof v === "string" && v.trim().length > 0) {
        out.add(v);
      } else if (v && typeof v === "object") {
        this.collectReferencedRefObjectRevIds(v, out);
      }
    }
    return out;
  }

  private resolveAndAssertOwnedRefObjectRevisions(
    actor: AuthActor,
    explicitRevIds: string[],
    parameters: Record<string, unknown>
  ): string[] {
    const merged = new Set<string>(explicitRevIds);
    for (const revId of this.collectReferencedRefObjectRevIds(parameters)) {
      merged.add(revId);
    }
    for (const revId of merged) {
      const row = this.db.db
        .prepare("SELECT owner_id FROM reference_object_revisions WHERE revision_id = ?")
        .get(revId) as { owner_id: string } | undefined;
      if (!row || row.owner_id !== actor.userId) {
        const err = new Error(`CORE.REF_OBJECT_FORBIDDEN: Kein Zugriffsrecht auf Referenzobjekt-Revision ${revId}.`);
        (err as Error & { statusCode?: number; code?: string }).statusCode = 403;
        (err as Error & { code?: string }).code = "CORE.REF_OBJECT_FORBIDDEN";
        throw err;
      }
    }
    return [...merged];
  }

  private assertOwnedAssets(actor: AuthActor, assetRefs: AssetReference[]) {
    for (const ref of assetRefs) {
      const row = this.db.db
        .prepare("SELECT owner_id, sha256 FROM assets WHERE id = ?")
        .get(ref.assetId) as { owner_id: string; sha256: string } | undefined;
      if (!row || row.owner_id !== actor.userId) {
        throw new Error(`CORE.ASSET_FORBIDDEN: Kein Zugriffsrecht auf Asset ${ref.assetId}.`);
      }
      if (row.sha256 !== ref.sha256) {
        throw new Error(`CORE.ASSET_HASH_MISMATCH: Prüfsumme für Asset ${ref.assetId} stimmt nicht überein.`);
      }
    }
  }

  public create(
    actor: AuthActor,
    input: {
      title: string;
      moduleId: string;
      moduleVersion?: string;
      parameters?: Record<string, unknown>;
      folder?: string;
      tags?: string[];
      assetRefs?: AssetReference[];
      referenceObjectRevisionIds?: string[];
      stylePresetRevisionId?: string | null;
      printProfileRevisionId?: string | null;
      sourceOrigin?: Record<string, unknown>;
    }
  ) {
    this.policy.assert(actor, "project.write.own");
    const impl = this.registry.get(input.moduleId, input.moduleVersion);
    if (!impl || !this.registry.isReleaseEnabled(impl.manifest.moduleId, impl.manifest.moduleVersion)) {
      throw new Error(`CORE.MODULE_UNAVAILABLE: Modul ${input.moduleId} ist nicht verfügbar oder deaktiviert.`);
    }

    const params = input.parameters ?? impl.defaultParameters;
    const safetyResult = this.safety?.checkAndLog(
      actor,
      "project_create",
      [input.title, ...(input.tags ?? []), ...extractUserTextFromParameters(params)],
      { logTrademark: false }
    );
    const issues = impl.validateParameters(params);
    if (issues.some((i) => i.severity === "blocker")) {
      const err = new Error("CORE.VALIDATION_FAILED: Ungültige Parameter beim Anlegen des Projekts.");
      (err as Error & { issues?: StructuredIssue[]; statusCode?: number }).issues = issues;
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const assetRefs = this.resolveAndAssertOwnedAssets(actor, input.assetRefs ?? [], params);
    const refObjIds = this.resolveAndAssertOwnedRefObjectRevisions(actor, input.referenceObjectRevisionIds ?? [], params);
    const styleRevId = input.stylePresetRevisionId ?? null;
    const printRevId = input.printProfileRevisionId ?? null;
    assertUsableStyle(this.db, actor, styleRevId);
    assertUsablePrintProfile(this.db, actor, printRevId);

    const projectId = randomUUID();
    const revisionId = randomUUID();
    const now = new Date().toISOString();
    const deps = this.buildDependencyManifest(actor.userId!, impl.manifest.moduleId, impl.manifest.moduleVersion, refObjIds, styleRevId, printRevId, params);
    const digest = computeInputDigest({
      moduleId: impl.manifest.moduleId,
      moduleVersion: impl.manifest.moduleVersion,
      schemaVersion: impl.manifest.schemaVersion,
      parameters: params,
      assetRefs,
      refObjIds,
      refSnapshots: deps.referenceObjects.map((r) => r.snapshot),
      styleRevId,
      printRevId,
    });

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO projects (id, owner_id, title, module_id, folder, tags_json, current_revision_id, revision_counter, source_origin_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .run(
          projectId,
          actor.userId!,
          input.title.trim() || "Neues Projekt",
          impl.manifest.moduleId,
          input.folder ?? "",
          JSON.stringify(input.tags ?? []),
          revisionId,
          input.sourceOrigin ? JSON.stringify(input.sourceOrigin) : null,
          now,
          now
        );

      this.db.db
        .prepare(
          `INSERT INTO project_revisions (revision_id, project_id, parent_revision_id, revision_number, milestone_label, is_autosave, core_contract_version, module_id, module_version, schema_version, units, coordinate_system, parameters_json, asset_refs_json, reference_object_revision_ids_json, style_preset_revision_id, print_profile_revision_id, dependency_manifest_json, input_digest, created_at)
           VALUES (?, ?, NULL, 1, 'Erster Stand', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          revisionId,
          projectId,
          CORE_CONTRACT_VERSION,
          impl.manifest.moduleId,
          impl.manifest.moduleVersion,
          impl.manifest.schemaVersion,
          CORE_UNITS,
          CORE_COORDINATE_SYSTEM,
          JSON.stringify(params),
          JSON.stringify(assetRefs),
          JSON.stringify(refObjIds),
          styleRevId,
          printRevId,
          JSON.stringify(deps),
          digest,
          now
        );

      emitEvent(this.db, "ProjectRevisionCreated", projectId, { projectId, revisionId, revisionNumber: 1, ownerId: actor.userId });
    });

    return { projectId, revisionId, revisionCounter: 1, inputDigest: digest, safetyNotices: safetyResult?.issues || [] };
  }

  /**
   * Saves a new immutable ProjectRevision using Compare-and-Swap on revisionCounter (Section 16, F16).
   */
  public saveRevision(
    actor: AuthActor,
    projectId: string,
    input: {
      expectedRevisionCounter: number;
      parameters: Record<string, unknown>;
      milestoneLabel?: string;
      isAutosave?: boolean;
      assetRefs?: AssetReference[];
      referenceObjectRevisionIds?: string[];
      stylePresetRevisionId?: string | null;
      printProfileRevisionId?: string | null;
      moduleVersion?: string;
    }
  ) {
    const project = this.db.db
      .prepare("SELECT * FROM projects WHERE id = ?")
      .get(projectId) as Record<string, unknown> | undefined;
    if (!project) throw new Error("CORE.PROJECT_NOT_FOUND");
    this.policy.assert(actor, "project.write.own", { ownerId: String(project.owner_id), resourceId: projectId });

    const currentCounter = Number(project.revision_counter);
    if (currentCounter !== input.expectedRevisionCounter) {
      const currentRev = this.getRevisionRow(projectId, String(project.current_revision_id));
      const err = new Error(
        `CORE.REVISION_CONFLICT: Speicherkonflikt erkannt (erwartet Stand ${input.expectedRevisionCounter}, aktuell ${currentCounter}). Beide Stände bleiben erhalten.`
      );
      (err as Error & { statusCode?: number; code?: string; serverState?: unknown }).statusCode = 409;
      (err as Error & { code?: string }).code = "CORE.REVISION_CONFLICT";
      (err as Error & { serverState?: unknown }).serverState = {
        revisionCounter: currentCounter,
        currentRevision: currentRev,
      };
      throw err;
    }

    const parentRev = this.getRevisionRow(projectId, String(project.current_revision_id));
    const targetVersion = input.moduleVersion ?? parentRev.moduleVersion;
    const impl = this.registry.get(String(project.module_id), targetVersion);
    if (!impl) throw new Error(`CORE.ENGINE_UNAVAILABLE: Modul ${project.module_id}@${targetVersion} nicht verfügbar.`);

    const safetyResult = this.safety?.checkAndLog(
      actor,
      "project_save",
      [input.milestoneLabel, ...extractUserTextFromParameters(input.parameters)],
      { targetId: projectId, logTrademark: false }
    );

    const issues = impl.validateParameters(input.parameters);
    if (issues.some((i) => i.severity === "blocker")) {
      const err = new Error("CORE.VALIDATION_FAILED: Ungültige Parameter.");
      (err as Error & { issues?: StructuredIssue[]; statusCode?: number }).issues = issues;
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const assetRefs = this.resolveAndAssertOwnedAssets(actor, input.assetRefs ?? parentRev.assetRefs, input.parameters);
    const refObjIds = this.resolveAndAssertOwnedRefObjectRevisions(
      actor,
      input.referenceObjectRevisionIds ?? parentRev.referenceObjectRevisionIds,
      input.parameters
    );
    const styleRevId = input.stylePresetRevisionId !== undefined ? input.stylePresetRevisionId : parentRev.stylePresetRevisionId;
    const printRevId = input.printProfileRevisionId !== undefined ? input.printProfileRevisionId : parentRev.printProfileRevisionId;
    // What the project already uses stays: its profile may have been deleted since
    if (styleRevId !== parentRev.stylePresetRevisionId) assertUsableStyle(this.db, actor, styleRevId);
    if (printRevId !== parentRev.printProfileRevisionId) assertUsablePrintProfile(this.db, actor, printRevId);

    const revisionId = randomUUID();
    const nextCounter = currentCounter + 1;
    const now = new Date().toISOString();
    const deps = this.buildDependencyManifest(actor.userId!, impl.manifest.moduleId, impl.manifest.moduleVersion, refObjIds, styleRevId, printRevId, input.parameters);
    const digest = computeInputDigest({
      moduleId: impl.manifest.moduleId,
      moduleVersion: impl.manifest.moduleVersion,
      schemaVersion: impl.manifest.schemaVersion,
      parameters: input.parameters,
      assetRefs,
      refObjIds,
      refSnapshots: deps.referenceObjects.map((r) => r.snapshot),
      styleRevId,
      printRevId,
    });

    this.db.transaction(() => {
      const updated = this.db.db
        .prepare("UPDATE projects SET current_revision_id = ?, revision_counter = ?, updated_at = ? WHERE id = ? AND revision_counter = ?")
        .run(revisionId, nextCounter, now, projectId, currentCounter);
      if (updated.changes !== 1) {
        throw new Error("CORE.REVISION_CONFLICT: Gleichzeitige Änderung erkannt.");
      }

      this.db.db
        .prepare(
          `INSERT INTO project_revisions (revision_id, project_id, parent_revision_id, revision_number, milestone_label, is_autosave, core_contract_version, module_id, module_version, schema_version, units, coordinate_system, parameters_json, asset_refs_json, reference_object_revision_ids_json, style_preset_revision_id, print_profile_revision_id, dependency_manifest_json, input_digest, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          revisionId,
          projectId,
          parentRev.revisionId,
          nextCounter,
          input.milestoneLabel ?? null,
          input.isAutosave ? 1 : 0,
          CORE_CONTRACT_VERSION,
          impl.manifest.moduleId,
          impl.manifest.moduleVersion,
          impl.manifest.schemaVersion,
          CORE_UNITS,
          CORE_COORDINATE_SYSTEM,
          JSON.stringify(input.parameters),
          JSON.stringify(assetRefs),
          JSON.stringify(refObjIds),
          styleRevId,
          printRevId,
          JSON.stringify(deps),
          digest,
          now
        );

      emitEvent(this.db, "ProjectRevisionCreated", projectId, {
        projectId,
        revisionId,
        parentRevisionId: parentRev.revisionId,
        revisionNumber: nextCounter,
      });
    });

    return { projectId, revisionId, revisionCounter: nextCounter, inputDigest: digest, safetyNotices: safetyResult?.issues || [] };
  }

  private stillUsable(revisionId: string | null, check: typeof mayUseStyle, actor: AuthActor): string | null {
    return revisionId && check(this.db, actor.userId ?? "", revisionId) ? revisionId : null;
  }

  /**
   * Restores a historical revision as a BRAND NEW revision, keeping full history intact (Section 16, F19).
   */
  public restoreRevision(actor: AuthActor, projectId: string, targetRevisionId: string) {
    const project = this.db.db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as Record<string, unknown> | undefined;
    if (!project) throw new Error("CORE.PROJECT_NOT_FOUND");
    this.policy.assert(actor, "project.write.own", { ownerId: String(project.owner_id), resourceId: projectId });

    const historical = this.getRevisionRow(projectId, targetRevisionId);

    return this.saveRevision(actor, projectId, {
      expectedRevisionCounter: Number(project.revision_counter),
      parameters: historical.parameters,
      milestoneLabel: `Wiederhergestellt aus Revision ${targetRevisionId.slice(0, 8)}`,
      isAutosave: false,
      assetRefs: historical.assetRefs,
      referenceObjectRevisionIds: historical.referenceObjectRevisionIds,
      stylePresetRevisionId: this.stillUsable(historical.stylePresetRevisionId, mayUseStyle, actor),
      printProfileRevisionId: this.stillUsable(historical.printProfileRevisionId, mayUsePrintProfile, actor),
      moduleVersion: historical.moduleVersion,
    });
  }

  public listOwn(
    actor: AuthActor,
    filters: { query?: string; moduleId?: string; folder?: string; tag?: string; favorite?: boolean; includeArchived?: boolean; includeTrashed?: boolean } = {}
  ) {
    this.policy.assert(actor, "project.read.own");
    const rows = this.db.db
      .prepare("SELECT * FROM projects WHERE owner_id = ? ORDER BY updated_at DESC")
      .all(actor.userId!) as Array<Record<string, unknown>>;
    return rows
      .filter((r) => {
        if (!filters.includeTrashed && r.trashed_at) return false;
        if (!filters.includeArchived && r.archived_at) return false;
        if (filters.moduleId && r.module_id !== filters.moduleId) return false;
        if (filters.folder && r.folder !== filters.folder) return false;
        if (filters.favorite && !r.favorite) return false;
        if (filters.tag && !(JSON.parse(String(r.tags_json)) as string[]).includes(filters.tag)) return false;
        if (filters.query) {
          const q = filters.query.toLowerCase();
          if (!String(r.title).toLowerCase().includes(q) && !String(r.tags_json).toLowerCase().includes(q)) return false;
        }
        return true;
      })
      .map((r) => ({
        id: String(r.id),
        title: String(r.title),
        moduleId: String(r.module_id),
        folder: String(r.folder),
        tags: JSON.parse(String(r.tags_json)) as string[],
        favorite: Boolean(r.favorite),
        currentRevisionId: String(r.current_revision_id),
        revisionCounter: Number(r.revision_counter),
        archivedAt: r.archived_at ? String(r.archived_at) : null,
        trashedAt: r.trashed_at ? String(r.trashed_at) : null,
        updatedAt: String(r.updated_at),
      }));
  }

  /** The project with every version in full. Long histories are large; `openProject` is enough to work on a project. */
  public getProject(actor: AuthActor, projectId: string, opts: { shareCode?: string; revisionId?: string } = {}) {
    const { rows, ...project } = this.loadProject(actor, projectId, opts, true);
    return { ...project, revisions: rows.map((row) => this.mapRevisionRow(row)) };
  }

  /**
   * The project with the values of its current version. Of the owner's older versions it only names what a list shows;
   * `getAccessibleRevision` loads one of them. Somebody it is shared with gets the shared versions in full.
   */
  public openProject(actor: AuthActor, projectId: string, opts: { shareCode?: string; revisionId?: string } = {}) {
    const { rows, ...project } = this.loadProject(actor, projectId, opts, false);
    return {
      ...project,
      revisions: rows.map((row) => {
        const head = {
          projectId,
          revisionId: String(row.revision_id),
          parentRevisionId: row.parent_revision_id ? String(row.parent_revision_id) : null,
          revisionNumber: Number(row.revision_number),
          milestoneLabel: row.milestone_label ? String(row.milestone_label) : null,
          isAutosave: Boolean(row.is_autosave),
          moduleId: String(row.module_id),
          moduleVersion: String(row.module_version),
          createdAt: String(row.created_at),
        };
        return row.parameters_json === undefined ? head : { ...head, ...this.mapRevisionRow(row) };
      }),
    };
  }

  private loadProject(actor: AuthActor, projectId: string, opts: { shareCode?: string; revisionId?: string }, inFull: boolean) {
    const project = this.db.db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as Record<string, unknown> | undefined;
    if (!project) {
      const err = new Error("CORE.PROJECT_NOT_FOUND");
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    this.policy.assert(actor, "project.read.own", {
      ownerId: String(project.owner_id),
      resourceId: projectId,
      revisionId: opts.revisionId,
      shareCode: opts.shareCode,
    });

    const isOwner = String(project.owner_id) === actor.userId;
    // Share recipients only ever see the revisions that were shared with them, never the owner's newer work.
    const sharedIds = isOwner ? [] : this.policy.listSharedRevisionIds(actor, projectId, opts.revisionId, opts.shareCode);
    const oneRevision = this.db.db.prepare("SELECT * FROM project_revisions WHERE revision_id = ? AND project_id = ?");
    let revRows: Array<Record<string, unknown>>;
    if (!isOwner) {
      revRows = sharedIds
        .map((id) => oneRevision.get(id, projectId) as Record<string, unknown> | undefined)
        .filter((row) => row !== undefined);
    } else {
      const columns = inFull
        ? "*"
        : "revision_id, parent_revision_id, revision_number, milestone_label, is_autosave, module_id, module_version, created_at";
      revRows = this.db.db
        .prepare(`SELECT ${columns} FROM project_revisions WHERE project_id = ? ORDER BY revision_number DESC`)
        .all(projectId) as Array<Record<string, unknown>>;
      if (!inFull) {
        revRows = revRows.map((row) =>
          row.revision_id === project.current_revision_id
            ? (oneRevision.get(String(row.revision_id), projectId) as Record<string, unknown>)
            : row
        );
      }
    }
    if (revRows.length === 0) throw revisionNotFound();

    return {
      id: String(project.id),
      ownerId: String(project.owner_id),
      title: String(project.title),
      moduleId: String(project.module_id),
      folder: String(project.folder),
      tags: JSON.parse(String(project.tags_json)) as string[],
      favorite: Boolean(project.favorite),
      currentRevisionId: isOwner ? String(project.current_revision_id) : String(revRows[0]!.revision_id),
      revisionCounter: isOwner ? Number(project.revision_counter) : Number(revRows[0]!.revision_number),
      archivedAt: project.archived_at ? String(project.archived_at) : null,
      trashedAt: project.trashed_at ? String(project.trashed_at) : null,
      rows: revRows,
    };
  }

  public updateMeta(
    actor: AuthActor,
    projectId: string,
    patch: { title?: string; folder?: string; tags?: string[]; favorite?: boolean; archived?: boolean; trashed?: boolean }
  ) {
    const project = this.db.db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as Record<string, unknown> | undefined;
    if (!project) throw new Error("CORE.PROJECT_NOT_FOUND");
    this.policy.assert(actor, "project.write.own", { ownerId: String(project.owner_id), resourceId: projectId });
    this.safety?.checkAndLog(actor, "project_save", [patch.title, patch.folder, ...(patch.tags ?? [])], { targetId: projectId });
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE projects SET title = ?, folder = ?, tags_json = ?, favorite = ?, archived_at = ?, trashed_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.title !== undefined ? patch.title.trim() || String(project.title) : String(project.title),
        patch.folder !== undefined ? patch.folder : String(project.folder),
        patch.tags !== undefined ? JSON.stringify(patch.tags) : String(project.tags_json),
        patch.favorite !== undefined ? (patch.favorite ? 1 : 0) : Number(project.favorite),
        patch.archived !== undefined ? (patch.archived ? now : null) : (project.archived_at as string | null),
        patch.trashed !== undefined ? (patch.trashed ? now : null) : (project.trashed_at as string | null),
        now,
        projectId
      );
    return { ok: true };
  }

  /**
   * Builds a truly portable ProjectTransferPackage containing frozen snapshots & asset bytes (Section 9, F21).
   */
  public exportTransferPackage(actor: AuthActor, projectId: string, revisionId?: string): ProjectTransferPackage {
    const proj = this.openProject(actor, projectId, { revisionId });
    const targetRevId = revisionId || proj.currentRevisionId;
    const revRow = this.db.db
      .prepare("SELECT * FROM project_revisions WHERE revision_id = ? AND project_id = ?")
      .get(targetRevId, projectId) as Record<string, unknown> | undefined;
    if (!revRow) throw new Error("CORE.REVISION_NOT_FOUND");

    const revision = this.mapRevisionRow(revRow);
    const dependencies = JSON.parse(String(revRow.dependency_manifest_json)) as DependencyManifest;
    const missingDependencies: string[] = [];
    const assets: ProjectTransferPackage["assets"] = [];

    for (const ref of revision.assetRefs) {
      const aRow = this.db.db
        .prepare("SELECT storage_key, original_filename, media_type, sha256 FROM assets WHERE id = ?")
        .get(ref.assetId) as { storage_key: string; original_filename: string; media_type: string; sha256: string } | undefined;
      const bytes = aRow ? this.store.get(aRow.storage_key) : null;
      if (!aRow || !bytes) {
        missingDependencies.push(`asset:${ref.assetId}`);
      } else {
        assets.push({
          assetId: ref.assetId,
          sha256: aRow.sha256,
          mediaType: aRow.media_type,
          originalFilename: aRow.original_filename,
          encoding: "base64",
          data: Buffer.from(bytes).toString("base64"),
        });
      }
    }

    for (const font of dependencies.fonts) {
      if (!font.redistributable) {
        missingDependencies.push(`font:${font.fontId}@${font.version}:not-redistributable`);
      }
    }

    return {
      formatId: "funkonext.forge.project-transfer",
      formatVersion: "1.0.0",
      packageKind: "portable-json",
      completeness: missingDependencies.length === 0 ? "complete" : "incomplete",
      missingDependencies,
      projectMeta: {
        title: proj.title,
        tags: proj.tags,
        sourceExportedAt: new Date().toISOString(),
      },
      revision,
      dependencies,
      assets,
    };
  }

  /**
   * Imports a ProjectTransferPackage into a fresh account/instance (Section 9, F21 & F22).
   * Rejects unknown schemas, strips foreign ownership/ACLs, remaps all IDs to new private records.
   */
  public importTransferPackage(actor: AuthActor, rawPackage: unknown) {
    this.policy.assert(actor, "project.write.own");
    const check = validateProjectTransferPackage(rawPackage);
    if (!check.valid) {
      const err = new Error("CORE.IMPORT_SCHEMA_INVALID: Unbekanntes oder ungültiges Projektpaket.");
      (err as Error & { issues?: StructuredIssue[]; statusCode?: number }).issues = check.issues;
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }
    const added = { storageKeys: [] as string[], assetIds: [] as string[], referenceObjectIds: [] as string[] };
    try {
      return this.importCheckedPackage(actor, check.data, added);
    } catch (err) {
      // No surrounding transaction: it would also undo the entry in the safety log that a rejected text leaves behind
      this.db.transaction(() => {
        for (const id of added.assetIds) this.db.db.prepare("DELETE FROM assets WHERE id = ?").run(id);
        for (const id of added.referenceObjectIds) this.db.db.prepare("DELETE FROM reference_objects WHERE id = ?").run(id);
      });
      for (const key of added.storageKeys) this.store.delete(key);
      throw err;
    }
  }

  private importCheckedPackage(
    actor: AuthActor,
    pkg: ProjectTransferPackage,
    added: { storageKeys: string[]; assetIds: string[]; referenceObjectIds: string[] }
  ) {
    const impl = this.registry.get(pkg.revision.moduleId, pkg.revision.moduleVersion);
    if (!impl) {
      throw new Error(
        `CORE.MODULE_RELEASE_MISSING: Benötigter Modul-Release ${pkg.revision.moduleId}@${pkg.revision.moduleVersion} ist nicht installiert.`
      );
    }

    // Re-create assets under new private IDs owned by importing user (never trust foreign IDs!)
    const remappedAssetRefs: AssetReference[] = [];
    const assetIdMap = new Map<string, string>();
    for (const asset of pkg.assets) {
      if (asset.encoding !== "base64" || !asset.data) continue;
      const bytes = new Uint8Array(Buffer.from(asset.data, "base64"));
      const actualHash = sha256Hex(bytes);
      if (actualHash !== asset.sha256) {
        throw new Error(`CORE.IMPORT_HASH_MISMATCH: Manipulierte Asset-Daten für ${asset.originalFilename}.`);
      }
      const val = validateUploadedAsset(bytes, asset.originalFilename, asset.mediaType);
      if (!val.ok || !val.sanitizedBytes || !val.sha256) {
        throw new Error(`CORE.IMPORT_UNSAFE_ASSET: Asset ${asset.originalFilename} verletzt Sicherheitsregeln.`);
      }
      const stored = this.store.put("assets", val.sanitizedBytes);
      added.storageKeys.push(stored.storageKey);
      const newAssetId = randomUUID();
      const now = new Date().toISOString();
      this.db.db
        .prepare(
          `INSERT INTO assets (id, owner_id, storage_key, original_filename, media_type, byte_size, sha256, origin, license_note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'project_import', 'Aus Projektpaket importiert', ?)`
        )
        .run(newAssetId, actor.userId!, stored.storageKey, asset.originalFilename.slice(0, 180), val.detectedMediaType, stored.size, stored.sha256, now);
      added.assetIds.push(newAssetId);
      assetIdMap.set(asset.assetId, newAssetId);
      remappedAssetRefs.push({ assetId: newAssetId, sha256: stored.sha256, mediaType: val.detectedMediaType });
    }

    const remapIdsInParams = (val: unknown): unknown => {
      if (typeof val === "string") return assetIdMap.get(val) ?? val;
      if (Array.isArray(val)) return val.map(remapIdsInParams);
      if (val && typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) out[k] = remapIdsInParams(v);
        return out;
      }
      return val;
    };
    const remappedParameters = remapIdsInParams(pkg.revision.parameters) as Record<string, unknown>;

    // Re-create reference object snapshots as new private reference objects owned by importing user
    const remappedRefRevIds: string[] = [];
    const refIdMap = new Map<string, string>();
    for (const refDep of pkg.dependencies.referenceObjects) {
      const newObjId = randomUUID();
      const newRevId = randomUUID();
      const now = new Date().toISOString();
      assertMeasuredValues(refDep.snapshot.measuredValues);
      this.db.db
        .prepare("INSERT INTO reference_objects (id, owner_id, name, current_revision_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(newObjId, actor.userId!, `Importiertes Referenzobjekt (${refDep.snapshot.measurementSchemaId})`, newRevId, now, now);
      added.referenceObjectIds.push(newObjId);
      this.db.db
        .prepare(
          `INSERT INTO reference_object_revisions (revision_id, reference_object_id, owner_id, description, measurement_schema_id, measured_values_json, measurement_method, uncertainty_mm, evidence_asset_ids_json, source_kind, version_number, created_at)
           VALUES (?, ?, ?, 'Importiert aus Projektpaket', ?, ?, ?, ?, '[]', ?, 1, ?)`
        )
        .run(
          newRevId,
          newObjId,
          actor.userId!,
          refDep.snapshot.measurementSchemaId,
          JSON.stringify(refDep.snapshot.measuredValues),
          refDep.snapshot.measurementMethod,
          refDep.snapshot.uncertaintyMm,
          refDep.snapshot.sourceKind,
          now
        );
      refIdMap.set(refDep.revisionId, newRevId);
      remappedRefRevIds.push(newRevId);
    }

    const remapRefIds = (val: unknown): unknown => {
      if (typeof val === "string") return refIdMap.get(val) ?? val;
      if (Array.isArray(val)) return val.map(remapRefIds);
      if (val && typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) out[k] = remapRefIds(v);
        return out;
      }
      return val;
    };
    const finalRemappedParameters = remapRefIds(remappedParameters) as Record<string, unknown>;

    return this.create(actor, {
      title: pkg.projectMeta.title,
      moduleId: pkg.revision.moduleId,
      moduleVersion: pkg.revision.moduleVersion,
      parameters: finalRemappedParameters,
      tags: pkg.projectMeta.tags,
      assetRefs: remappedAssetRefs,
      referenceObjectRevisionIds: remappedRefRevIds,
      sourceOrigin: {
        importedFromProjectId: pkg.revision.projectId,
        importedFromRevisionId: pkg.revision.revisionId,
        sourceExportedAt: pkg.projectMeta.sourceExportedAt,
      },
    });
  }

  public createShare(
    actor: AuthActor,
    projectId: string,
    input: {
      revisionId?: string;
      allowedRecipientIds?: string[];
      allowRemix?: boolean;
      expiresAt?: string | null;
      purpose?: "member_share" | "support_access";
      supportTicketId?: string | null;
    }
  ) {
    const project = this.db.db.prepare("SELECT owner_id, current_revision_id FROM projects WHERE id = ?").get(projectId) as
      | { owner_id: string; current_revision_id: string }
      | undefined;
    if (!project) throw new Error("CORE.PROJECT_NOT_FOUND");
    this.policy.assert(actor, "share.manage.own", { ownerId: project.owner_id });
    const expiresAt = readExpiry(input.expiresAt);
    const recipients = input.allowedRecipientIds ?? [];
    if (!Array.isArray(recipients) || recipients.some((r) => typeof r !== "string")) {
      throw invalidInput("CORE.SHARE_RECIPIENTS_INVALID: Die Liste der Empfänger ist ungültig.");
    }
    const id = randomUUID();
    const shareCode = `FF-${randomBytes(5).toString("hex").toUpperCase()}`;
    const revId = this.getRevisionRow(projectId, input.revisionId || project.current_revision_id).revisionId;
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO project_shares (id, project_id, revision_id, owner_id, share_code, allowed_recipient_ids_json, allow_remix, purpose, support_ticket_id, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        projectId,
        revId,
        project.owner_id,
        shareCode,
        JSON.stringify(recipients),
        input.allowRemix ? 1 : 0,
        input.purpose ?? "member_share",
        input.supportTicketId ?? null,
        expiresAt,
        now
      );
    return { shareId: id, shareCode, revisionId: revId, expiresAt };
  }

  public revokeShare(actor: AuthActor, shareId: string) {
    const row = this.db.db.prepare("SELECT owner_id FROM project_shares WHERE id = ?").get(shareId) as { owner_id: string } | undefined;
    if (!row) throw new Error("CORE.SHARE_NOT_FOUND");
    this.policy.assert(actor, "share.manage.own", { ownerId: row.owner_id });
    this.db.db.prepare("UPDATE project_shares SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), shareId);
    return { revoked: true };
  }

  public listOwnShares(actor: AuthActor) {
    this.policy.assert(actor, "share.manage.own");
    const rows = this.db.db
      .prepare(
        `SELECT s.id, s.project_id, s.revision_id, s.share_code, s.allow_remix, s.purpose, s.expires_at, s.revoked_at, s.created_at,
                p.title as project_title, p.module_id
         FROM project_shares s JOIN projects p ON p.id = s.project_id
         WHERE s.owner_id = ? ORDER BY s.created_at DESC LIMIT 100`
      )
      .all(actor.userId!) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      shareId: String(r.id),
      projectId: String(r.project_id),
      projectTitle: String(r.project_title),
      moduleId: String(r.module_id),
      revisionId: String(r.revision_id),
      shareCode: String(r.share_code),
      allowRemix: Boolean(r.allow_remix),
      purpose: String(r.purpose),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      revokedAt: r.revoked_at ? String(r.revoked_at) : null,
      createdAt: String(r.created_at),
    }));
  }

  /**
   * Picks a revision out of a project returned by `getProject`. Use this for any revision ID that comes from a
   * client: it accepts only revisions the actor was allowed to see there.
   */
  public getAccessibleRevision(
    project: { id: string; currentRevisionId: string; revisions: ReadonlyArray<{ revisionId: string }> },
    requestedRevisionId?: string
  ) {
    const revisionId = requestedRevisionId || project.currentRevisionId;
    if (!project.revisions.some((r) => r.revisionId === revisionId)) throw revisionNotFound();
    return this.getRevisionRow(project.id, revisionId);
  }

  /** Loads a revision of exactly this project. Performs no permission check of its own. */
  public getRevisionRow(
    projectId: string,
    revisionId: string
  ): ProjectRevision & { dependencyManifest: DependencyManifest; inputDigest: string } {
    const row = this.db.db
      .prepare("SELECT * FROM project_revisions WHERE revision_id = ? AND project_id = ?")
      .get(revisionId, projectId) as Record<string, unknown> | undefined;
    if (!row) throw revisionNotFound();
    return {
      ...this.mapRevisionRow(row),
      dependencyManifest: JSON.parse(String(row.dependency_manifest_json)),
      inputDigest: String(row.input_digest),
    };
  }

  private mapRevisionRow(row: Record<string, unknown>): ProjectRevision {
    return {
      projectId: String(row.project_id),
      revisionId: String(row.revision_id),
      parentRevisionId: row.parent_revision_id ? String(row.parent_revision_id) : null,
      coreContractVersion: String(row.core_contract_version),
      moduleId: String(row.module_id),
      moduleVersion: String(row.module_version),
      schemaVersion: String(row.schema_version),
      units: "mm",
      coordinateSystem: "RH_Z_UP",
      parameters: JSON.parse(String(row.parameters_json)),
      assetRefs: JSON.parse(String(row.asset_refs_json)),
      referenceObjectRevisionIds: JSON.parse(String(row.reference_object_revision_ids_json)),
      stylePresetRevisionId: row.style_preset_revision_id ? String(row.style_preset_revision_id) : null,
      printProfileRevisionId: row.print_profile_revision_id ? String(row.print_profile_revision_id) : null,
      createdAt: String(row.created_at),
    };
  }
}

export class ExportService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly projects: ProjectService,
    private readonly geometry: GeometryService,
    private readonly registry: ModuleRegistry,
    private readonly store: ObjectStore
  ) {}

  public async createAndRunExport(
    actor: AuthActor,
    input: {
      projectId: string;
      revisionId?: string;
      format: ExportFormat;
      qualityProfile?: QualityProfileName;
      idempotencyKey?: string;
      acceptedWarnings?: string[];
    }
  ) {
    const proj = this.projects.openProject(actor, input.projectId);
    this.policy.assert(actor, "project.export.own", { ownerId: proj.ownerId, resourceId: input.projectId });
    if (!this.store.available) {
      throw new Error("CORE.STORAGE_UNAVAILABLE: Export-Speicher ist nicht konfiguriert.");
    }

    if (input.idempotencyKey) {
      const existing = this.db.db
        .prepare("SELECT * FROM export_jobs WHERE owner_id = ? AND idempotency_key = ?")
        .get(actor.userId!, input.idempotencyKey) as Record<string, unknown> | undefined;
      // Asked again after a failure or once the file is gone, the member wants a new export and not the old outcome
      const over =
        existing && (["failed", "cancelled"].includes(String(existing.status)) || String(existing.expires_at ?? "9") <= new Date().toISOString());
      if (existing && !over) {
        return this.mapJob(existing);
      }
      if (existing) this.db.db.prepare("UPDATE export_jobs SET idempotency_key = NULL WHERE id = ?").run(String(existing.id));
    }

    const rev = this.projects.getAccessibleRevision(proj, input.revisionId);
    const revId = rev.revisionId;
    const impl = this.registry.get(rev.moduleId, rev.moduleVersion);

    // F24: Never silently export an old revision with a different engine!
    if (!impl) {
      throw new Error(
        `CORE.ENGINE_UNAVAILABLE: Die Engine für ${rev.moduleId}@${rev.moduleVersion} ist nicht mehr verfügbar. Erstelle eine explizite Migrationsrevision.`
      );
    }

    const jobId = randomUUID();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
    const quality = input.qualityProfile ?? "export";

    this.db.db
      .prepare(
        `INSERT INTO export_jobs (id, owner_id, project_id, revision_id, idempotency_key, format, quality_profile, status, input_digest, engine_version, accepted_warnings_json, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        jobId,
        actor.userId!,
        input.projectId,
        revId,
        input.idempotencyKey ?? null,
        input.format,
        quality,
        rev.inputDigest,
        impl.release.engineVersion,
        JSON.stringify(input.acceptedWarnings ?? []),
        expiresAt,
        now,
        now
      );

    try {
      let bytes: Uint8Array;
      let filename: string;
      let manifest: Record<string, unknown>;
      // A project file holds the whole project and keeps its title; everything to print is named after its text
      const projectName = fileNameBase(proj.title) || "Projekt";
      const modelName = exportFileBase(rev.moduleId, rev.parameters, proj.title);

      if (input.format === "forge-project-json" || input.format === "forge-project-zip") {
        const pkg = this.projects.exportTransferPackage(actor, input.projectId, revId);
        const jsonBytes = strToU8(JSON.stringify(pkg, null, 2));
        if (input.format === "forge-project-json") {
          bytes = jsonBytes;
          filename = `${projectName}.forge-project.json`;
        } else {
          bytes = zipSync({ "forge-project.json": jsonBytes }, { level: 6 });
          filename = `${projectName}.forge-project.zip`;
        }
        manifest = { format: input.format, completeness: pkg.completeness, missingDependencies: pkg.missingDependencies };
      } else {
        const geo = await this.geometry.execute({
          requestId: `export-${jobId}`,
          revisionId: revId,
          actorUserId: actor.userId ?? undefined,
          purpose: "export",
          moduleId: rev.moduleId,
          moduleVersion: rev.moduleVersion,
          qualityProfile: quality,
          parameters: rev.parameters,
        });

        if (geo.issues.some((i) => i.severity === "blocker")) {
          throw new Error(`CORE.EXPORT_BLOCKED: Blockierende Geometriefehler (${geo.issues.map((i) => i.code).join(", ")}).`);
        }

        // Check cancellation right before finalizing bytes (Section 11, F25)
        const currentStatus = (
          this.db.db.prepare("SELECT status FROM export_jobs WHERE id = ?").get(jobId) as { status: JobState }
        ).status;
        if (currentStatus === "cancel_requested" || currentStatus === "cancelled") {
          this.db.db
            .prepare("UPDATE export_jobs SET status = 'cancelled', updated_at = ? WHERE id = ?")
            .run(new Date().toISOString(), jobId);
          return this.mapJob(this.db.db.prepare("SELECT * FROM export_jobs WHERE id = ?").get(jobId) as Record<string, unknown>);
        }

        const printableNames = geo.parts.filter((p) => p.role !== "hardware_reference").map((p) => p.partId);
        manifest = {
          projectId: input.projectId,
          revisionId: revId,
          inputDigest: geo.inputDigest,
          engineVersion: geo.engineVersion,
          generatorVersion: `${rev.moduleId}@${impl.manifest.moduleVersion}`,
          savedWithVersion: `${rev.moduleId}@${rev.moduleVersion}`,
          format: input.format,
          qualityProfile: quality,
          dimensionsMm: geo.dimensionsMm,
          printableParts: printableNames,
          excludedHardwareRefs: geo.parts.filter((p) => p.role === "hardware_reference").map((p) => p.partId),
          acceptedWarnings: input.acceptedWarnings ?? [],
          checks: geo.checks,
        };

        if (input.format === "stl") {
          bytes = exportBinaryStl(geo.parts, `Funkonext Forge ${modelName} (mm)`);
          filename = `${modelName}.stl`;
        } else if (input.format === "3mf") {
          bytes = export3mf(geo.parts, {
            title: proj.title,
            revisionId: revId,
            engineVersion: geo.engineVersion,
            inputDigest: geo.inputDigest,
          });
          filename = `${modelName}.3mf`;
        } else {
          bytes = exportStlZip(geo.parts, manifest);
          filename = `${modelName}-stl-parts.zip`;
        }
      }

      const stored = this.store.put("exports", bytes);
      const doneAt = new Date().toISOString();
      this.db.transaction(() => {
        const res = this.db.db
          .prepare(
            `UPDATE export_jobs
             SET status = 'succeeded', manifest_json = ?, artifact_storage_key = ?, artifact_filename = ?, artifact_sha256 = ?, artifact_bytes = ?, updated_at = ?
             WHERE id = ? AND status = 'running'`
          )
          .run(JSON.stringify(manifest), stored.storageKey, filename, stored.sha256, stored.size, doneAt, jobId);
        if (res.changes !== 1) this.store.delete(stored.storageKey);
        else {
          emitEvent(this.db, "ExportCompleted", jobId, { jobId, projectId: input.projectId, revisionId: revId, format: input.format });
        }
      });
    } catch (err) {
      const { code, message, expected } = describeError(err);
      if (!expected) logUnexpectedError(`Export ${jobId}`, err);
      this.db.db
        .prepare("UPDATE export_jobs SET status = 'failed', error_json = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify({ code, message }), new Date().toISOString(), jobId);
    }

    const finished = this.db.db.prepare("SELECT * FROM export_jobs WHERE id = ?").get(jobId) as Record<string, unknown> | undefined;
    if (!finished) throw projectDeletedMeanwhile();
    return this.mapJob(finished);
  }

  /** Exports run within one request, so after a restart nobody works on those that still say "running". */
  public failInterruptedJobs(): number {
    const res = this.db.db
      .prepare(
        `UPDATE export_jobs SET status = 'failed', error_json = ?, updated_at = ?
         WHERE status IN ('queued', 'running', 'cancel_requested')`
      )
      .run(
        JSON.stringify({ code: "CORE.EXPORT_INTERRUPTED", message: "Der Export wurde durch einen Neustart des Servers unterbrochen. Bitte starte ihn erneut." }),
        new Date().toISOString()
      );
    return Number(res.changes);
  }

  public cancelJob(actor: AuthActor, jobId: string) {
    const row = this.db.db.prepare("SELECT * FROM export_jobs WHERE id = ?").get(jobId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.JOB_NOT_FOUND");
    this.policy.assert(actor, "project.export.own", { ownerId: String(row.owner_id) });
    if (row.status === "succeeded" || row.status === "failed") {
      return { status: String(row.status), cancelled: false };
    }
    const next: JobState = row.status === "queued" ? "cancelled" : "cancel_requested";
    this.db.db.prepare("UPDATE export_jobs SET status = ?, updated_at = ? WHERE id = ?").run(next, new Date().toISOString(), jobId);
    return { status: next, cancelled: true };
  }

  public downloadExport(actor: AuthActor, jobId: string, now = new Date()) {
    const row = this.db.db.prepare("SELECT * FROM export_jobs WHERE id = ?").get(jobId) as Record<string, unknown> | undefined;
    if (!row) {
      const err = new Error("CORE.JOB_NOT_FOUND");
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    this.policy.assert(actor, "project.export.own", { ownerId: String(row.owner_id) });
    if (row.expires_at && String(row.expires_at) <= now.toISOString()) {
      throw new Error("CORE.EXPORT_EXPIRED: Download-Artefakt ist abgelaufen (Auftragsherkunft bleibt erhalten).");
    }
    if (row.status !== "succeeded" || !row.artifact_storage_key) {
      throw new Error(`CORE.EXPORT_NOT_READY: Auftrag hat Status '${row.status}'.`);
    }
    const bytes = this.store.get(String(row.artifact_storage_key));
    if (!bytes) throw new Error("CORE.STORAGE_MISSING");
    return {
      bytes,
      filename: String(row.artifact_filename),
      sha256: String(row.artifact_sha256),
      format: String(row.format) as ExportFormat,
    };
  }

  public listOwn(actor: AuthActor) {
    this.policy.assert(actor, "project.export.own");
    const rows = this.db.db
      .prepare("SELECT * FROM export_jobs WHERE owner_id = ? ORDER BY created_at DESC")
      .all(actor.userId!) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapJob(r));
  }

  private mapJob(row: Record<string, unknown>) {
    return {
      jobId: String(row.id),
      projectId: String(row.project_id),
      revisionId: String(row.revision_id),
      format: String(row.format) as ExportFormat,
      qualityProfile: String(row.quality_profile),
      status: String(row.status) as JobState,
      inputDigest: String(row.input_digest),
      engineVersion: String(row.engine_version),
      filename: row.artifact_filename ? String(row.artifact_filename) : null,
      sha256: row.artifact_sha256 ? String(row.artifact_sha256) : null,
      byteSize: row.artifact_bytes ? Number(row.artifact_bytes) : null,
      manifest: row.manifest_json ? JSON.parse(String(row.manifest_json)) : null,
      error: row.error_json ? JSON.parse(String(row.error_json)) : null,
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      createdAt: String(row.created_at),
    };
  }
}

export class FitTestService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly projects: ProjectService,
    private readonly geometry: GeometryService
  ) {}

  public async create(
    actor: AuthActor,
    input: {
      projectId: string;
      basisRevisionId?: string;
      featureId: string;
      referenceObjectRevisionId?: string | null;
      printProfileRevisionId?: string | null;
      materialProfileRevisionId?: string | null;
      orientation?: string;
      fitDefinition: FitDefinition;
      variants: FitTestVariant[];
    }
  ) {
    const proj = this.projects.openProject(actor, input.projectId);
    this.policy.assert(actor, "fittests.manage.own", { ownerId: proj.ownerId });

    const fitCheck = validateFitDefinition(input.fitDefinition);
    if (!fitCheck.valid) {
      throw invalidInput(
        "CORE.FIT_DEFINITION_INVALID: Die Angaben zur Passung sind unvollständig oder liegen außerhalb des erlaubten Bereichs. Prüfe Spiel und axiales Spiel.",
        fitCheck.issues
      );
    }
    assertUsablePrintProfile(this.db, actor, input.printProfileRevisionId);

    // Section 12: materialProfileRevisionId MUST match printProfileRevisionId's material (never a conflicting override!)
    if (input.printProfileRevisionId && input.materialProfileRevisionId) {
      const pp = this.db.db
        .prepare("SELECT material_profile_revision_id FROM print_profile_revisions WHERE revision_id = ?")
        .get(input.printProfileRevisionId) as { material_profile_revision_id: string | null } | undefined;
      if (!pp) throw new Error("CORE.PRINT_PROFILE_NOT_FOUND");
      if (pp.material_profile_revision_id !== input.materialProfileRevisionId) {
        throw new Error(
          "CORE.MATERIAL_OVERRIDE_CONFLICT: materialProfileRevisionId widerspricht der gespeicherten PrintProfile-Revision. Erstelle zuerst eine neue PrintProfile-Revision."
        );
      }
    }

    const ALLOWED_FIT_PATHS = new Set([
      "/parameters/holeFit/clearance/valueMm",
      "/parameters/marking/clearanceNormalMm",
      "/parameters/mounting/clearanceNormalMm",
      "/parameters/interface/fitDefinition/clearance/valueMm",
    ]);

    const resolvedVariants: FitTestVariant[] = [];
    for (const v of input.variants) {
      const vCheck = validateFitTestVariant(v);
      if (!vCheck.valid) {
        throw invalidInput(
          "CORE.FIT_VARIANT_INVALID: Eine Variante der Passprobe ist ungültig. Erlaubt sind Abweichungen von −5 bis +5 mm.",
          vCheck.issues
        );
      }
      if (!ALLOWED_FIT_PATHS.has(v.delta.parameterPath)) {
        throw new Error(
          `CORE.FIT_PATH_FORBIDDEN: Zielpfad '${v.delta.parameterPath}' ist für Passproben nicht zugelassen (kein freier JSON-Patch).`
        );
      }
      const applied = applyFitDeltaToFitDefinition(input.fitDefinition, v.delta, { allowExplicitBasisConversion: false });
      if (v.delta.parameterPath.endsWith("clearanceNormalMm") && applied.effectiveValueMm < 0) {
        throw new Error(
          `CORE.FIT_CLEARANCE_NEGATIVE: Variante '${v.id}' ergibt ein negatives effektives Normalspiel (${applied.effectiveValueMm} mm).`
        );
      }
      resolvedVariants.push({ ...v, resolvedTargetMm: applied.effectiveValueMm });
    }

    const rev = this.projects.getAccessibleRevision(proj, input.basisRevisionId);
    const basisRevId = rev.revisionId;
    const geo = await this.geometry.execute({
      revisionId: basisRevId,
      actorUserId: actor.userId ?? undefined,
      purpose: "fit_test",
      moduleId: rev.moduleId,
      moduleVersion: rev.moduleVersion,
      qualityProfile: "standard",
      parameters: rev.parameters,
    });

    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO fit_tests (id, owner_id, project_id, basis_revision_id, feature_id, reference_object_revision_id, print_profile_revision_id, material_profile_revision_id, orientation, fit_definition_json, variants_json, geometry_digest, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        actor.userId!,
        input.projectId,
        basisRevId,
        input.featureId,
        input.referenceObjectRevisionId ?? null,
        input.printProfileRevisionId ?? null,
        input.materialProfileRevisionId ?? null,
        input.orientation ?? "flat_z0",
        JSON.stringify(input.fitDefinition),
        JSON.stringify(resolvedVariants),
        geo.inputDigest,
        now,
        now
      );

    return { fitTestId: id, basisRevisionId: basisRevId, geometryDigest: geo.inputDigest, variants: resolvedVariants };
  }

  public recordPrintedResult(
    actor: AuthActor,
    fitTestId: string,
    input: {
      selectedVariantId: string;
      resultStatus: "passed" | "failed" | "inconclusive";
      resultNotes: string;
      photoAssetIds?: string[];
    }
  ) {
    const row = this.db.db.prepare("SELECT * FROM fit_tests WHERE id = ?").get(fitTestId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.FIT_TEST_NOT_FOUND");
    this.policy.assert(actor, "fittests.manage.own", { ownerId: String(row.owner_id) });
    if (!row.print_profile_revision_id) {
      throw new Error(
        "CORE.FIT_TEST_REQUIRES_PRINT_PROFILE: Für einen dokumentierten gedruckten Passversuch ist printProfileRevisionId verpflichtend."
      );
    }
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE fit_tests SET is_printed_result = 1, selected_variant_id = ?, result_status = ?, result_notes = ?, photo_asset_ids_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        input.selectedVariantId,
        input.resultStatus,
        input.resultNotes,
        JSON.stringify(input.photoAssetIds ?? []),
        now,
        fitTestId
      );
    return { ok: true, fitTestId, selectedVariantId: input.selectedVariantId };
  }

  /**
   * Applies the selected fit-test variant locally onto the project, creating a NEW revision (Section 12, F28 & F29).
   */
  public applyVariantAsNewRevision(actor: AuthActor, fitTestId: string, variantId: string) {
    const row = this.db.db.prepare("SELECT * FROM fit_tests WHERE id = ?").get(fitTestId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.FIT_TEST_NOT_FOUND");
    this.policy.assert(actor, "fittests.manage.own", { ownerId: String(row.owner_id) });

    const fitDef = JSON.parse(String(row.fit_definition_json)) as FitDefinition;
    const variants = JSON.parse(String(row.variants_json)) as FitTestVariant[];
    const chosen = variants.find((v) => v.id === variantId);
    if (!chosen) throw new Error("CORE.FIT_VARIANT_NOT_FOUND");

    const applied = applyFitDeltaToFitDefinition(fitDef, chosen.delta, { allowExplicitBasisConversion: false });
    const proj = this.projects.openProject(actor, String(row.project_id));
    const currentRev = this.projects.getAccessibleRevision(proj);

    const nextParams = structuredClone(currentRev.parameters);
    const pointer = chosen.delta.parameterPath;
    if (pointer === "/parameters/marking/clearanceNormalMm" && nextParams.marking && typeof nextParams.marking === "object") {
      if (applied.effectiveValueMm < 0) {
        throw new Error("CORE.FIT_NEGATIVE_CLEARANCE_FORBIDDEN: Negativer Konturabstand ist für diese Familie nicht zulässig.");
      }
      (nextParams.marking as Record<string, unknown>).clearanceNormalMm = applied.effectiveValueMm;
    } else if (pointer === "/parameters/mounting/clearanceNormalMm" && nextParams.mounting && typeof nextParams.mounting === "object") {
      if (applied.effectiveValueMm < 0) {
        throw new Error("CORE.FIT_NEGATIVE_CLEARANCE_FORBIDDEN: Negativer Konturabstand ist für diese Familie nicht zulässig.");
      }
      (nextParams.mounting as Record<string, unknown>).clearanceNormalMm = applied.effectiveValueMm;
    } else if (
      pointer === "/parameters/interface/fitDefinition/clearance/valueMm" &&
      nextParams.interface &&
      typeof nextParams.interface === "object"
    ) {
      (nextParams.interface as Record<string, unknown>).fitDefinition = applied.updatedFit;
    } else if (nextParams.holeFit && typeof nextParams.holeFit === "object") {
      nextParams.holeFit = applied.updatedFit;
    } else {
      nextParams.fitDefinition = applied.updatedFit;
    }

    const saved = this.projects.saveRevision(actor, String(row.project_id), {
      expectedRevisionCounter: proj.revisionCounter,
      parameters: nextParams,
      milestoneLabel: `Passprobe ${chosen.label} übernommen (${applied.effectiveValueMm} mm)`,
      isAutosave: false,
    });

    this.db.db
      .prepare("UPDATE fit_tests SET applied_revision_id = ?, updated_at = ? WHERE id = ?")
      .run(saved.revisionId, new Date().toISOString(), fitTestId);

    return { ...saved, appliedFit: applied.updatedFit, effectiveValueMm: applied.effectiveValueMm };
  }

  public checkTransferability(
    fitTestId: string,
    currentContext: {
      printProfileRevisionId?: string | null;
      orientation?: string;
      referenceObjectRevisionId?: string | null;
      geometryDigest?: string;
    }
  ) {
    const row = this.db.db.prepare("SELECT * FROM fit_tests WHERE id = ?").get(fitTestId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.FIT_TEST_NOT_FOUND");
    const reasons: string[] = [];
    if (currentContext.printProfileRevisionId && row.print_profile_revision_id !== currentContext.printProfileRevisionId) {
      reasons.push("Druck- oder Materialprofil wurde seit dem Passversuch geändert.");
    }
    if (currentContext.orientation && row.orientation !== currentContext.orientation) {
      reasons.push("Druckorientierung weicht vom getesteten Passversuch ab.");
    }
    if (currentContext.referenceObjectRevisionId && row.reference_object_revision_id !== currentContext.referenceObjectRevisionId) {
      reasons.push("Referenzobjekt-Revision wurde aktualisiert.");
    }
    if (currentContext.geometryDigest && row.geometry_digest !== currentContext.geometryDigest) {
      reasons.push("Geometrie oder Qualitätsprofil wurde seit dem Passversuch verändert.");
    }
    if (!row.material_profile_revision_id) {
      reasons.push("Materialprofil war unbekannt (eingeschränkte Übertragbarkeit).");
    }
    return {
      transferable: reasons.length === 0,
      status: reasons.length === 0 ? "valid" : "needs_recheck",
      reasons,
    };
  }
}

export interface BatchInput {
  projectId: string;
  baseRevisionId?: string;
  title: string;
  format: "stl" | "3mf";
  variants: Array<{ itemId: string; filename: string; parameterOverrides: Record<string, unknown> }>;
  /** Also lays everything out on print plates. Copies then share one single file. Only for 3MF. */
  plates?: boolean;
}

/** The finished archive is held in memory, so it has to leave room in a 512 MB instance. */
const MAX_BATCH_ZIP_BYTES = 60 * 1024 * 1024;

const batchTooLarge = (maxBytes: number) =>
  new Error(`CORE.BATCH_TOO_LARGE: Das fertige Archiv wäre größer als ${Math.round(maxBytes / 1048576)} MB. Bitte teile die Serie auf.`);

/**
 * Files of a batch with print plates. When both do not fit into the archive, the plates stay and the single files of
 * everything that lies on one are left out.
 */
class PlateBatchFiles {
  public complete = true;
  private readonly files = new Map<string, { bytes: Uint8Array; spare: boolean }>();
  private size = 0;

  constructor(private readonly maxBytes: number) {}

  public add(name: string, bytes: Uint8Array, spare: boolean): void {
    if (spare && !this.complete) return;
    this.files.set(name, { bytes, spare });
    this.size += bytes.byteLength;
    if (this.size > this.maxBytes && this.complete) {
      this.complete = false;
      for (const [key, file] of this.files) {
        if (!file.spare) continue;
        this.files.delete(key);
        this.size -= file.bytes.byteLength;
      }
    }
    if (this.size > this.maxBytes) throw batchTooLarge(this.maxBytes);
  }

  public moveTo(zip: StreamingZip): void {
    for (const [name, { bytes }] of this.files) {
      zip.add(name, bytes);
      this.files.delete(name);
    }
  }
}

/** Compresses file by file, so only the packed data of a batch stays in memory. */
class StreamingZip {
  private readonly chunks: Uint8Array[] = [];
  private size = 0;
  private readonly names = new Set<string>();
  private readonly zip: Zip;

  constructor(private readonly maxBytes: number) {
    this.zip = new Zip((err, chunk) => {
      if (err) throw err;
      this.chunks.push(chunk);
      this.size += chunk.byteLength;
    });
  }

  /** Returns `name`, or a numbered variant if the folder already holds a file of that name. */
  public freeName(folder: string, name: string): string {
    const dot = name.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    let candidate = name;
    for (let n = 2; this.names.has(`${folder}${candidate}`.toLowerCase()); n++) candidate = `${stem}_${n}${ext}`;
    return candidate;
  }

  public add(name: string, bytes: Uint8Array): void {
    this.names.add(name.toLowerCase());
    const entry = new ZipDeflate(name, { level: 6 });
    this.zip.add(entry);
    entry.push(bytes, true);
    if (this.size > this.maxBytes) {
      throw batchTooLarge(this.maxBytes);
    }
  }

  public finish(): Uint8Array {
    this.zip.end();
    const out = new Uint8Array(this.size);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }
}

/** Batches share one queue; beyond this many, requests would wait longer than a browser does. */
const MAX_OPEN_BATCHES = 4;

export class BatchService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly projects: ProjectService,
    private readonly geometry: GeometryService,
    private readonly store: ObjectStore,
    private readonly safety?: SafetyService
  ) {}

  public maxArchiveBytes = MAX_BATCH_ZIP_BYTES;
  private readonly runningFor = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();

  /**
   * Runs a batch of variants; partial errors are isolated per item while valid items succeed & export cleanly (Section 11, F26).
   * Batches run one after the other, one per member, and hand control back between items so the API stays responsive.
   */
  public async runBatch(actor: AuthActor, input: BatchInput) {
    const userId = actor.userId ?? "";
    assertBatchSize(Array.isArray(input.variants) ? input.variants.length : 0);
    if (this.runningFor.has(userId)) {
      const err = new Error("CORE.BATCH_BUSY: Es läuft bereits eine Serie von dir. Bitte warte, bis sie fertig ist.");
      (err as Error & { statusCode?: number }).statusCode = 429;
      throw err;
    }
    if (this.runningFor.size >= MAX_OPEN_BATCHES) {
      const err = new Error("CORE.BATCH_BUSY: Gerade laufen schon mehrere Serien. Bitte versuche es in ein paar Minuten erneut.");
      (err as Error & { statusCode?: number }).statusCode = 429;
      throw err;
    }
    this.runningFor.add(userId);
    const job = this.queue.then(() => this.processBatch(actor, input));
    this.queue = job.catch(() => {});
    try {
      return await job;
    } finally {
      this.runningFor.delete(userId);
    }
  }

  private async processBatch(actor: AuthActor, input: BatchInput) {
    const proj = this.projects.openProject(actor, input.projectId);
    this.policy.assert(actor, "batches.manage.own", { ownerId: proj.ownerId });
    const baseRev = this.projects.getAccessibleRevision(proj, input.baseRevisionId);
    const baseRevId = baseRev.revisionId;

    const batchId = randomUUID();
    const now = new Date().toISOString();
    const itemResults: Array<{
      itemId: string;
      filename: string;
      status: "succeeded" | "failed";
      issues?: StructuredIssue[];
      sha256?: string;
    }> = [];
    const zip = new StreamingZip(this.maxArchiveBytes);
    let previous: { key: string; bytes: Uint8Array; sha256: string; filename: string; parts: GeometryPart[] } = { key: "", bytes: new Uint8Array(), sha256: "", filename: "", parts: [] };
    const plates: Array<{ filename: string; itemIds: string[] }> = [];
    const notOnPlate: string[] = [];
    // Leaves room for the manifest and the folder of the archive
    const plateFiles = input.plates && input.format === "3mf" ? new PlateBatchFiles(this.maxArchiveBytes * 0.98) : null;
    let packer: PlatePacker | null = null;
    /** Returns whether the model lies on a plate. */
    const layOut = (geo: { parts: GeometryPart[]; engineVersion: string; inputDigest: string }, itemId: string, parameters: Record<string, unknown>): boolean => {
      if (!packer) {
        const { nominalVolumeMm, usableVolumeMm } = getPrinterProfile(parameters.printerProfileId as string);
        packer = new PlatePacker(
          { nominalMm: nominalVolumeMm, usableMm: usableVolumeMm },
          { title: input.title, engineVersion: geo.engineVersion, inputDigest: geo.inputDigest },
          ({ bytes, refs }) => {
            const filename = `Druckplatte-${String(plates.length + 1).padStart(2, "0")}.3mf`;
            plateFiles!.add(filename, bytes, false);
            plates.push({ filename, itemIds: refs });
          }
        );
      }
      const placed = packer.add(geo.parts, itemId);
      if (!placed) notOnPlate.push(itemId);
      return placed;
    };

    for (const v of input.variants) {
      await new Promise((resolve) => setImmediate(resolve));
      const mergedParams = { ...baseRev.parameters, ...v.parameterOverrides };
      const safeFile = zip.freeName("items/", v.filename.replace(/[^a-zA-Z0-9._-]/g, "_"));

      // Copies of one row follow each other and need to be built only once
      const key = JSON.stringify(mergedParams);
      if (previous.key === key && plateFiles) {
        layOut({ parts: previous.parts, engineVersion: "", inputDigest: "" }, v.itemId, mergedParams);
        itemResults.push({ itemId: v.itemId, filename: previous.filename, status: "succeeded", sha256: previous.sha256 });
        continue;
      }
      if (previous.key === key) {
        zip.add(`items/${safeFile}`, previous.bytes);
        itemResults.push({ itemId: v.itemId, filename: safeFile, status: "succeeded", sha256: previous.sha256 });
        continue;
      }
      try {
        this.safety?.checkAndLog(actor, "csv_batch", extractUserTextFromParameters(mergedParams), { targetId: input.projectId });
      } catch (err) {
        const issues = (err as { issues?: StructuredIssue[] }).issues;
        if (!issues) throw err;
        itemResults.push({ itemId: v.itemId, filename: v.filename, status: "failed", issues });
        continue;
      }

      let geo: GeometryResult;
      let bytes: Uint8Array;
      try {
        geo = await this.geometry.execute({
          requestId: `batch-${batchId}-${v.itemId}`,
          revisionId: baseRevId,
          actorUserId: actor.userId ?? undefined,
          purpose: "export",
          moduleId: baseRev.moduleId,
          moduleVersion: baseRev.moduleVersion,
          qualityProfile: "export",
          parameters: mergedParams,
        });
        if (geo.issues.some((i) => i.severity === "blocker")) {
          itemResults.push({ itemId: v.itemId, filename: v.filename, status: "failed", issues: geo.issues });
          continue;
        }
        bytes =
          input.format === "3mf"
            ? export3mf(geo.parts, {
                title: v.filename,
                revisionId: baseRevId,
                engineVersion: geo.engineVersion,
                inputDigest: geo.inputDigest,
              })
            : exportBinaryStl(geo.parts, `Funkonext Batch ${v.itemId}`);
      } catch (err) {
        // One model that cannot be built must not cost the others. While the server stops, all of them would fail.
        const { code, message, expected } = describeError(err);
        if (code === "CORE.GEOMETRY_ABORTED") throw err;
        if (!expected) logUnexpectedError(`Serie ${batchId}`, err);
        const issue: StructuredIssue = { code: code as StructuredIssue["code"], severity: "blocker", fieldPaths: [], messageKey: message };
        itemResults.push({ itemId: v.itemId, filename: v.filename, status: "failed", issues: [issue] });
        continue;
      }

      previous = { key, bytes, sha256: sha256Hex(bytes), filename: safeFile, parts: geo.parts };
      if (plateFiles) plateFiles.add(`items/${safeFile}`, bytes, layOut(geo, v.itemId, mergedParams));
      else zip.add(`items/${safeFile}`, bytes);
      const warnings = geo.issues.filter((i) => i.severity === "warning");
      itemResults.push({ itemId: v.itemId, filename: safeFile, status: "succeeded", sha256: previous.sha256, ...(warnings.length ? { issues: warnings } : {}) });
    }
    (packer as PlatePacker | null)?.finish();
    plateFiles?.moveTo(zip);

    const succeededCount = itemResults.filter((r) => r.status === "succeeded").length;
    const failedCount = itemResults.filter((r) => r.status === "failed").length;
    const manifest = {
      batchId,
      projectId: input.projectId,
      baseRevisionId: baseRevId,
      title: input.title,
      format: input.format,
      succeededCount,
      failedCount,
      items: itemResults,
      ...(plateFiles ? { plates, notOnPlate, singleFiles: plateFiles.complete } : {}),
      createdAt: now,
    };
    zip.add("batch-manifest.json", strToU8(JSON.stringify(manifest, null, 2)));
    const zipBytes = zip.finish();
    if (!this.db.db.prepare("SELECT 1 FROM projects WHERE id = ?").get(input.projectId)) throw projectDeletedMeanwhile();
    const stored = this.store.available ? this.store.put("batches", zipBytes) : null;
    const status: JobState = succeededCount > 0 ? "succeeded" : "failed";

    this.db.db
      .prepare(
        `INSERT INTO batch_jobs (id, owner_id, project_id, base_revision_id, title, status, items_json, manifest_json, artifact_storage_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        batchId,
        actor.userId!,
        input.projectId,
        baseRevId,
        input.title,
        status,
        JSON.stringify(itemResults),
        JSON.stringify(manifest),
        stored?.storageKey ?? null,
        now,
        now
      );

    return { batchId, status, succeededCount, failedCount, manifest, items: itemResults };
  }

  public downloadBatch(actor: AuthActor, batchId: string) {
    const row = this.db.db.prepare("SELECT * FROM batch_jobs WHERE id = ?").get(batchId) as Record<string, unknown> | undefined;
    if (!row) {
      const err = new Error("CORE.BATCH_NOT_FOUND");
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    this.policy.assert(actor, "batches.manage.own", { ownerId: String(row.owner_id) });
    if (!row.artifact_storage_key) {
      throw new Error("CORE.BATCH_EXPIRED: Das Archiv dieser Serie ist abgelaufen. Bitte starte die Serie erneut.");
    }
    const bytes = this.store.get(String(row.artifact_storage_key));
    if (!bytes) throw new Error("CORE.STORAGE_MISSING");
    return {
      bytes,
      filename: `${fileNameBase(String(row.title)) || "Serie"}.zip`,
      manifest: JSON.parse(String(row.manifest_json)),
    };
  }
}

export class PrintJournalService {
  constructor(private readonly db: ForgeDatabase, private readonly policy: PolicyService) {}

  public addEntry(
    actor: AuthActor,
    input: {
      projectId?: string | null;
      revisionId?: string | null;
      printProfileRevisionId?: string | null;
      title: string;
      orientation?: string;
      outcome: "passed" | "failed" | "inconclusive";
      reworkNotes?: string;
      notes?: string;
      photoAssetIds?: string[];
    }
  ) {
    this.policy.assert(actor, "project.read.own");
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO print_journal (id, owner_id, project_id, revision_id, print_profile_revision_id, title, orientation, outcome, rework_notes, notes, photo_asset_ids_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        actor.userId!,
        input.projectId ?? null,
        input.revisionId ?? null,
        input.printProfileRevisionId ?? null,
        input.title.trim(),
        input.orientation ?? "flat_z0",
        input.outcome,
        input.reworkNotes ?? "",
        input.notes ?? "",
        JSON.stringify(input.photoAssetIds ?? []),
        now
      );
    return { id, createdAt: now };
  }

  public listOwn(actor: AuthActor) {
    this.policy.assert(actor, "project.read.own");
    return this.db.db
      .prepare("SELECT * FROM print_journal WHERE owner_id = ? ORDER BY created_at DESC")
      .all(actor.userId!);
  }
}
