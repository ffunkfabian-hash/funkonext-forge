import { createHash } from "node:crypto";
import type { ModuleManifest, ModuleRelease } from "@funkonext/contracts";
import { CORE_CONTRACT_VERSION, mmText } from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { AuthActor, ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import { GEOMETRY_ENGINE_VERSION } from "@funkonext/geometry";
import { buildLabelsGeometry, type SvgAssetResolver } from "./geometry.js";
import { validateLabelsParameters } from "./schema.js";
import { CURATED_LABEL_TEMPLATES } from "./templates.js";
import type { LabelParameters } from "./types.js";

type SvgAsset = ReturnType<SvgAssetResolver>;

export const LABELS_MODULE_ID = "labels" as const;
export const LABELS_MODULE_VERSION = "1.1.0" as const;

export const LABELS_MANIFEST: ModuleManifest = {
  moduleId: LABELS_MODULE_ID,
  moduleVersion: LABELS_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/labels/1.0.0/parameters.json",
  editorEntry: "internal://modules/labels/editor",
  validateEntry: "internal://modules/labels/validate",
  buildEntry: "internal://modules/labels/build",
  templateProvider: "internal://modules/labels/templates",
  moderationChecklistRef: "internal://checklists/labels/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const LABELS_RELEASE: ModuleRelease = {
  releaseId: "labels-1.1.0-r1",
  moduleId: LABELS_MODULE_ID,
  moduleVersion: LABELS_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-labels-1.1.0-manifold4-opentype1-qr1.5.4").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: {
    "manifold-3d": "4.0.0",
    "opentype.js": "2.0.2",
    "dejavu-fonts-ttf": "2.37.3",
    qrcode: "1.5.4",
    jsqr: "1.4.0",
  },
  qualityProfiles: {
    preview: { circularSegments: 32, curveToleranceMm: 0.25 },
    standard: { circularSegments: 48, curveToleranceMm: 0.12 },
    export: { circularSegments: 64, curveToleranceMm: 0.05 },
  },
  enabled: true,
  publishedAt: "2026-12-17T00:00:00.000Z",
};

/**
 * Labels-specific moderation checklist (Section 22, Abnahme #23).
 */
export const LABELS_MODERATION_CHECKLIST = [
  { id: "lbl-text-legal", label: "Texte, Symbole und Markenzeichen sind rechtlich unbedenklich und frei von verbotenen Inhalten", required: true },
  { id: "lbl-svg-rights", label: "Verwendete SVG-Logos/Konturen haben geklärte Rechte und bestehen die sichere Importprüfung", required: true },
  { id: "lbl-qr-target", label: "QR-Code-Nutzlast ist sicher, nicht irreführend und besteht den digitalen Rücklesetest (Ruhezone intakt)", required: true },
  { id: "lbl-print-limits", label: "Schriftgröße, Strichstärken, Restbodenstärke und ggf. Schablonenstege sind druckbar", required: true },
  { id: "lbl-accessory-fit", label: "Bei Einsteck-/Tischschildern ist das definierte Normal-Konturspiel dokumentiert und geprüft", required: false },
];

export const DEFAULT_LABELS_PARAMETERS: LabelParameters = JSON.parse(
  JSON.stringify(CURATED_LABEL_TEMPLATES[0]!.parameters)
) as LabelParameters;

export function createLabelsSvgResolver(platform: ForgePlatform): SvgAssetResolver {
  return (assetId: string, actorUserId?: string) => {
    if (!actorUserId) {
      return {
        ok: false,
        code: "CORE.ASSET_FORBIDDEN",
        message: "Authentifizierter Eigentümer für privaten SVG-Asset-Zugriff erforderlich.",
      };
    }
    const actor: AuthActor = {
      userId: actorUserId,
      role: "user",
      accountState: "active",
      mfaEnabled: false,
      mfaVerified: false,
      moderatorScopes: { modules: [], languages: [], categories: [] },
    };
    try {
      const data = platform.assets.readAuthorizedBytes(actor, assetId);
      return {
        ok: true,
        svgText: new TextDecoder("utf-8").decode(data.bytes),
        sha256: data.sha256,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("NOT_FOUND")) {
        return { ok: false, code: "CORE.ASSET_NOT_FOUND", message: msg };
      }
      return { ok: false, code: "CORE.ASSET_FORBIDDEN", message: msg };
    }
  };
}

export function createLabelsModuleImplementation(platform: ForgePlatform): RegisteredModuleImplementation {
  const svgResolver = createLabelsSvgResolver(platform);
  return {
    manifest: LABELS_MANIFEST,
    release: LABELS_RELEASE,
    supersedes: ["1.0.0"],
    defaultParameters: DEFAULT_LABELS_PARAMETERS as unknown as Record<string, unknown>,
    validateParameters(parameters) {
      return validateLabelsParameters(parameters).issues;
    },
    loadPrivateData(request) {
      const { outline, logoBlocks } = request.parameters as { outline?: { assetId?: unknown }; logoBlocks?: unknown };
      const named = [outline, ...(Array.isArray(logoBlocks) ? logoBlocks : [])].map((block) => block?.assetId);
      const ids = new Set(named.filter((id): id is string => typeof id === "string" && id !== ""));
      return ids.size ? new Map([...ids].map((id) => [id, svgResolver(id, request.actorUserId)])) : null;
    },
    buildGeometry(request, privateData) {
      if (!privateData) return buildLabelsGeometry(request, svgResolver);
      const missing: SvgAsset = { ok: false, code: "CORE.ASSET_FORBIDDEN", message: "Auf diese Datei besteht kein Zugriff." };
      return buildLabelsGeometry(request, (id) => (privateData.get(id) as SvgAsset | undefined) ?? missing);
    },
    moderationChecklist: LABELS_MODERATION_CHECKLIST,
  };
}

/**
 * Registers labels@1.1.0 once in the central ModuleRegistry and seeds the curated starter templates
 * into the public catalog with strictly guest-safe metadata (no parameters or meshes exposed to guests — Abnahme #21).
 */
export function registerLabelsModule(platform: ForgePlatform): void {
  platform.registry.register(createLabelsModuleImplementation(platform));

  const now = new Date().toISOString();
  for (let i = 0; i < CURATED_LABEL_TEMPLATES.length; i++) {
    const tpl = CURATED_LABEL_TEMPLATES[i]!;
    const dims = `${mmText(tpl.parameters.size.widthMm)} × ${mmText(tpl.parameters.size.heightMm)} × ${mmText(tpl.parameters.size.thicknessMm)} mm`;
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
        LABELS_MODULE_ID,
        LABELS_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.category,
        dims,
        renderSafeCatalogThumbSvg(tpl.parameters),
        JSON.stringify({ parameters: tpl.parameters }),
        tpl.license,
        10 + i,
        now,
        now,
        now
      );
  }
}

function renderSafeCatalogThumbSvg(p: LabelParameters): string {
  const base = p.materials?.baseHex ?? "#243447";
  const accent = p.materials?.markingHex ?? "#F8FAFC";
  const label = (p.textBlocks[0]?.text ?? p.family).split("\n")[0]!.slice(0, 18).replace(/[<>&"']/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120" width="240" height="120"><rect x="16" y="20" width="208" height="80" rx="10" fill="${base}" stroke="#94a3b8" stroke-width="2"/><text x="120" y="66" text-anchor="middle" fill="${accent}" font-family="sans-serif" font-size="18" font-weight="700">${label}</text></svg>`;
}
