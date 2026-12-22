import { createHash } from "node:crypto";
import type { ModuleManifest, ModuleRelease } from "@funkonext/contracts";
import { CORE_CONTRACT_VERSION } from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import { GEOMETRY_ENGINE_VERSION } from "@funkonext/geometry";
import { buildSparePartsGeometry, type ReferenceObjectResolver } from "./geometry.js";
import { validateSparePartsParameters } from "./schema.js";
import { CURATED_SPARE_PART_TEMPLATES } from "./templates.js";
import type { SparePartsParameters } from "./types.js";

type Reference = ReturnType<ReferenceObjectResolver>;

export const SPARE_PARTS_MODULE_ID = "spare-parts" as const;
export const SPARE_PARTS_MODULE_VERSION = "1.1.0" as const;

export const SPARE_PARTS_MANIFEST: ModuleManifest = {
  moduleId: SPARE_PARTS_MODULE_ID,
  moduleVersion: SPARE_PARTS_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/spare-parts/1.0.0/parameters.json",
  editorEntry: "internal://modules/spare-parts/editor",
  validateEntry: "internal://modules/spare-parts/validate",
  buildEntry: "internal://modules/spare-parts/build",
  templateProvider: "internal://modules/spare-parts/templates",
  moderationChecklistRef: "internal://checklists/spare-parts/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const SPARE_PARTS_RELEASE: ModuleRelease = {
  releaseId: "spare-parts-1.1.0-r1",
  moduleId: SPARE_PARTS_MODULE_ID,
  moduleVersion: SPARE_PARTS_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-spare-parts-1.1.0-manifold4").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: {
    "manifold-3d": "4.0.0",
  },
  qualityProfiles: {
    preview: { circularSegments: 48, curveToleranceMm: 0.05 },
    standard: { circularSegments: 72, curveToleranceMm: 0.025 },
    export: { circularSegments: 96, curveToleranceMm: 0.015 },
  },
  enabled: true,
  publishedAt: "2026-12-17T00:00:00.000Z",
};

/**
 * Spare-parts specific moderation checklist (Section 18, Abnahme #30).
 */
export const SPARE_PARTS_MODERATION_CHECKLIST = [
  { id: "sp-measure-clarity", label: "Maßbezüge (Innen-/Außenmaß, Lochmittenabstand, D-Abflachung) sind eindeutig dokumentiert", required: true },
  { id: "sp-fit-basis", label: "Passungsbasis (diametral / radial / normal_offset) und Richtung (weiblich/männlich) sind plausibel", required: true },
  { id: "sp-no-false-claims", label: "Keine unbelegten Traglast-, Antirutsch-, Normteil- oder Zertifikatsbehauptungen enthalten", required: true },
  { id: "sp-ref-privacy", label: "Nur freigegebene Mess-Snapshots enthalten; keine privaten Originalfotos oder personenbezogenen Notizen", required: true },
  { id: "sp-print-honesty", label: "Kein vorgetäuschter physischer Drucknachweis (physical_print bleibt bis zum realen Versuch not_run)", required: true },
];

export const DEFAULT_SPARE_PARTS_PARAMETERS: SparePartsParameters = JSON.parse(
  JSON.stringify(CURATED_SPARE_PART_TEMPLATES[0]!.parameters)
) as SparePartsParameters;

export function createSparePartsReferenceResolver(platform: ForgePlatform): ReferenceObjectResolver {
  return (referenceObjectRevisionId: string, actorUserId?: string) => {
    if (!actorUserId) {
      return {
        ok: false,
        code: "CORE.REF_OBJECT_FORBIDDEN",
        message: "Authentifizierter Eigentümer für privaten Referenzobjekt-Zugriff erforderlich.",
      };
    }
    const row = platform.db.db
      .prepare("SELECT * FROM reference_object_revisions WHERE revision_id = ?")
      .get(referenceObjectRevisionId) as Record<string, unknown> | undefined;
    if (!row) {
      return {
        ok: false,
        code: "CORE.REF_OBJECT_NOT_FOUND",
        message: `Referenzobjekt-Revision ${referenceObjectRevisionId} nicht gefunden.`,
      };
    }
    if (String(row.owner_id) !== actorUserId) {
      return {
        ok: false,
        code: "CORE.REF_OBJECT_FORBIDDEN",
        message: `Kein Zugriffsrecht auf fremde Referenzobjekt-Revision ${referenceObjectRevisionId}.`,
      };
    }
    return {
      ok: true,
      data: {
        sourceKind: "reference_object",
        referenceObjectRevisionId,
        measurementSchemaId: String(row.measurement_schema_id),
        measuredValues: JSON.parse(String(row.measured_values_json)),
        measurementMethod: String(row.measurement_method),
        uncertaintyMm: row.uncertainty_mm === null ? null : Number(row.uncertainty_mm),
        isUserMeasured: true,
      },
    };
  };
}

export function createSparePartsModuleImplementation(platform: ForgePlatform): RegisteredModuleImplementation {
  const refResolver = createSparePartsReferenceResolver(platform);
  return {
    manifest: SPARE_PARTS_MANIFEST,
    release: SPARE_PARTS_RELEASE,
    supersedes: ["1.0.0"],
    defaultParameters: DEFAULT_SPARE_PARTS_PARAMETERS as unknown as Record<string, unknown>,
    validateParameters(parameters) {
      return validateSparePartsParameters(parameters).issues;
    },
    loadPrivateData(request) {
      const ids = new Set<string>();
      // The measurement sits at a different place in every family of parts
      const collect = (value: unknown): void => {
        if (!value || typeof value !== "object") return;
        for (const [key, inner] of Object.entries(value)) {
          if (key === "referenceObjectRevisionId" && typeof inner === "string" && inner) ids.add(inner);
          else collect(inner);
        }
      };
      collect(request.parameters);
      return ids.size ? new Map([...ids].map((id) => [id, refResolver(id, request.actorUserId)])) : null;
    },
    buildGeometry(request, privateData) {
      if (!privateData) return buildSparePartsGeometry(request, refResolver);
      const missing: Reference = { ok: false, code: "CORE.REF_OBJECT_FORBIDDEN", message: "Auf dieses Messobjekt besteht kein Zugriff." };
      return buildSparePartsGeometry(request, (id) => (privateData.get(id) as Reference | undefined) ?? missing);
    },
    moderationChecklist: SPARE_PARTS_MODERATION_CHECKLIST,
  };
}

function renderSafeCatalogThumbSvg(title: string, colorHex: string, family: string): string {
  const safeLabel = title.slice(0, 22).replace(/[<>&"']/g, "");
  const safeFam = family.toUpperCase().replace(/[^A-Z_]/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120" width="240" height="120"><rect x="14" y="14" width="212" height="92" rx="12" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/><circle cx="56" cy="60" r="24" fill="${colorHex}" fill-opacity="0.9"/><circle cx="56" cy="60" r="13" fill="#f8fafc"/><text x="94" y="54" fill="#0f172a" font-family="sans-serif" font-size="13" font-weight="700">${safeFam}</text><text x="94" y="74" fill="#475569" font-family="sans-serif" font-size="11">${safeLabel}</text></svg>`;
}

/**
 * Registers spare-parts@1.1.0 once in the central ModuleRegistry and seeds the 6 curated starter templates
 * into `public_catalog_entries` with strictly guest-safe metadata (no parameters/meshes for guests — Abnahme #1 & #2).
 */
export function registerSparePartsModule(platform: ForgePlatform): void {
  platform.registry.register(createSparePartsModuleImplementation(platform));

  const now = new Date().toISOString();
  for (let i = 0; i < CURATED_SPARE_PART_TEMPLATES.length; i++) {
    const tpl = CURATED_SPARE_PART_TEMPLATES[i]!;
    platform.db.db
      .prepare(
        `INSERT INTO public_catalog_entries (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)
         ${REFRESH_BUILTIN_CATALOG_ENTRY_SQL}`
      )
      .run(
        tpl.slug,
        tpl.templateId,
        `${tpl.templateId}-r1`,
        SPARE_PARTS_MODULE_ID,
        SPARE_PARTS_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.category,
        tpl.dimensions,
        renderSafeCatalogThumbSvg(tpl.title, tpl.parameters.colorHex ?? "#2563EB", tpl.parameters.family),
        JSON.stringify({ parameters: tpl.parameters }),
        tpl.license,
        20 + i,
        now,
        now,
        now
      );
  }
}
