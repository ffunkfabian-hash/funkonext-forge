import type {
  GeometryRequest,
  GeometryResult,
  ModuleManifest,
  ModuleRelease,
  StructuredIssue,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  validateModuleManifest,
  validateModuleRelease,
} from "@funkonext/contracts";
import type { ForgeDatabase } from "./db.js";

/** What a model needs from a member's private files and measurements, by id. Already checked for access. */
export type PrivateGeometryData = ReadonlyMap<string, unknown>;

export interface RegisteredModuleImplementation {
  manifest: ModuleManifest;
  release: ModuleRelease;
  /** Earlier versions whose projects this generator opens. Their parameters still fit; details of the shape may differ. */
  supersedes?: readonly string[];
  defaultParameters: Record<string, unknown>;
  validateParameters(parameters: Record<string, unknown>): StructuredIssue[];
  /**
   * Reads what the parameters name of a member's private data, with the rights of `request.actorUserId`, or returns
   * null if they name none. Required for every module that does so: models are built in threads without access to
   * the database, and a model built without private data is kept and given to anyone with the same parameters.
   */
  loadPrivateData?(request: GeometryRequest): PrivateGeometryData | null;
  /** Without `privateData` a module with `loadPrivateData` reads it itself. */
  buildGeometry(request: GeometryRequest, privateData?: PrivateGeometryData | null): Promise<GeometryResult>;
  moderationChecklist: Array<{ id: string; label: string; required: boolean }>;
}

export class ModuleRegistry {
  private readonly modules = new Map<string, RegisteredModuleImplementation>();

  constructor(private readonly db: ForgeDatabase) {}

  public register(impl: RegisteredModuleImplementation): void {
    const mCheck = validateModuleManifest(impl.manifest);
    if (!mCheck.valid) {
      throw new Error("CORE.MODULE_MANIFEST_INVALID: " + JSON.stringify(mCheck.issues));
    }
    const rCheck = validateModuleRelease(impl.release);
    if (!rCheck.valid) {
      throw new Error("CORE.MODULE_RELEASE_INVALID: " + JSON.stringify(rCheck.issues));
    }
    if (impl.manifest.moduleId !== impl.release.moduleId || impl.manifest.moduleVersion !== impl.release.moduleVersion) {
      throw new Error("CORE.MODULE_VERSION_MISMATCH: Manifest und Release müssen dieselbe moduleId/moduleVersion tragen.");
    }

    const key = `${impl.manifest.moduleId}@${impl.manifest.moduleVersion}`;
    // Prevent mutating an already-published release to point to different buildHash (Section 6)
    const existingRow = this.db.db
      .prepare("SELECT build_hash FROM module_releases WHERE module_id = ? AND module_version = ?")
      .get(impl.manifest.moduleId, impl.manifest.moduleVersion) as { build_hash: string } | undefined;

    if (existingRow && existingRow.build_hash !== impl.release.buildHash) {
      throw new Error(
        `CORE.MODULE_RELEASE_IMMUTABLE: Veröffentlichter Release ${key} darf nicht nachträglich auf anderen Build-Hash umgebogen werden.`
      );
    }

    if (!existingRow) {
      // A module an administrator switched off stays off after the update
      const switchedOff = (impl.supersedes ?? []).some((version) => this.storedEnabled(impl.manifest.moduleId, version) === false);
      this.db.db
        .prepare(
          `INSERT INTO module_releases (release_id, module_id, module_version, core_contract_version, schema_version, build_hash, engine_version, library_versions_json, quality_profiles_json, manifest_json, enabled, published_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          impl.release.releaseId,
          impl.release.moduleId,
          impl.release.moduleVersion,
          impl.release.coreContractVersion,
          impl.release.schemaVersion,
          impl.release.buildHash,
          impl.release.engineVersion,
          JSON.stringify(impl.release.libraryVersions),
          JSON.stringify(impl.release.qualityProfiles),
          JSON.stringify(impl.manifest),
          impl.release.enabled && !switchedOff ? 1 : 0,
          impl.release.publishedAt
        );
    }

    this.modules.set(key, impl);
  }

  public get(moduleId: string, moduleVersion?: string): RegisteredModuleImplementation | undefined {
    if (moduleVersion) {
      return this.modules.get(`${moduleId}@${this.effectiveVersion(moduleId, moduleVersion)}`);
    }
    // Latest enabled release for moduleId
    for (const impl of this.modules.values()) {
      if (impl.manifest.moduleId === moduleId && this.isReleaseEnabled(moduleId, impl.manifest.moduleVersion)) {
        return impl;
      }
    }
    return undefined;
  }

  /** The version that runs for a stored one: itself, or the installed release that supersedes it. */
  private effectiveVersion(moduleId: string, moduleVersion: string): string {
    if (this.modules.has(`${moduleId}@${moduleVersion}`)) return moduleVersion;
    for (const impl of this.modules.values()) {
      if (impl.manifest.moduleId === moduleId && impl.supersedes?.includes(moduleVersion)) return impl.manifest.moduleVersion;
    }
    return moduleVersion;
  }

  private storedEnabled(moduleId: string, moduleVersion: string): boolean | undefined {
    const row = this.db.db
      .prepare("SELECT enabled FROM module_releases WHERE module_id = ? AND module_version = ?")
      .get(moduleId, moduleVersion) as { enabled: number } | undefined;
    return row && Boolean(row.enabled);
  }

  public isReleaseEnabled(moduleId: string, moduleVersion: string): boolean {
    return this.storedEnabled(moduleId, this.effectiveVersion(moduleId, moduleVersion)) ?? false;
  }

  public setReleaseEnabled(moduleId: string, moduleVersion: string, enabled: boolean): void {
    this.db.db
      .prepare("UPDATE module_releases SET enabled = ? WHERE module_id = ? AND module_version = ?")
      .run(enabled ? 1 : 0, moduleId, this.effectiveVersion(moduleId, moduleVersion));
  }

  /** Every release except those an installed one supersedes: switching these on or off would have no effect. */
  public listAllReleases(): Array<ModuleRelease & { manifest: ModuleManifest; runtimeAvailable: boolean }> {
    const rows = this.db.db
      .prepare("SELECT * FROM module_releases ORDER BY module_id, published_at DESC")
      .all() as Array<Record<string, unknown>>;
    const current = rows.filter((row) => {
      const version = String(row.module_version);
      return this.effectiveVersion(String(row.module_id), version) === version;
    });
    return current.map((row) => ({
      releaseId: String(row.release_id),
      moduleId: String(row.module_id),
      moduleVersion: String(row.module_version),
      coreContractVersion: String(row.core_contract_version),
      schemaVersion: String(row.schema_version),
      buildHash: String(row.build_hash),
      engineVersion: String(row.engine_version),
      libraryVersions: JSON.parse(String(row.library_versions_json)),
      qualityProfiles: JSON.parse(String(row.quality_profiles_json)),
      enabled: Boolean(row.enabled),
      publishedAt: String(row.published_at),
      manifest: JSON.parse(String(row.manifest_json)),
      runtimeAvailable: this.modules.has(`${row.module_id}@${row.module_version}`),
    }));
  }

  /**
   * Conformance suite verifying any registered module satisfies the Core 1.0.0 contract (Section 6, F10, F46).
   */
  public async runConformanceCheck(moduleId: string, moduleVersion: string): Promise<{
    passed: boolean;
    checks: Array<{ name: string; passed: boolean; detail: string }>;
  }> {
    const checks: Array<{ name: string; passed: boolean; detail: string }> = [];
    const impl = this.get(moduleId, moduleVersion);
    if (!impl) {
      return { passed: false, checks: [{ name: "registry", passed: false, detail: `Modul ${moduleId}@${moduleVersion} nicht registriert.` }] };
    }

    const mCheck = validateModuleManifest(impl.manifest);
    checks.push({ name: "manifest-schema-2020-12", passed: mCheck.valid, detail: mCheck.valid ? "Manifest gültig" : JSON.stringify(mCheck.issues) });

    const rCheck = validateModuleRelease(impl.release);
    checks.push({ name: "release-schema-2020-12", passed: rCheck.valid, detail: rCheck.valid ? `Release ${impl.release.releaseId}` : JSON.stringify(rCheck.issues) });

    checks.push({
      name: "core-contract-compat",
      passed: impl.release.coreContractVersion === CORE_CONTRACT_VERSION,
      detail: `Core ${impl.release.coreContractVersion}`,
    });

    const valIssues = impl.validateParameters(impl.defaultParameters);
    const noBlockers = !valIssues.some((i) => i.severity === "blocker");
    checks.push({ name: "default-params-valid", passed: noBlockers, detail: noBlockers ? "Standardparameter valide" : JSON.stringify(valIssues) });

    const geo = await impl.buildGeometry({
      requestId: "conformance-check",
      purpose: "validation",
      moduleId,
      moduleVersion,
      engineVersion: impl.release.engineVersion,
      qualityProfile: "preview",
      parameters: impl.defaultParameters,
      inputDigest: "conformance-digest",
    });
    const geoPassed = geo.checks.geometry.status === "passed" && geo.parts.length > 0;
    checks.push({
      name: "geometry-pipeline-valid",
      passed: geoPassed,
      detail: geoPassed ? `${geo.parts.length} Bauteile (${geo.dimensionsMm.join("×")} mm)` : JSON.stringify(geo.issues),
    });

    checks.push({
      name: "moderation-checklist-present",
      passed: impl.moderationChecklist.length > 0,
      detail: `${impl.moderationChecklist.length} Prüfpunkte`,
    });

    return { passed: checks.every((c) => c.passed), checks };
  }
}
