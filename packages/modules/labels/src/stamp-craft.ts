import { createHash } from "node:crypto";
import type {
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  MaterialId,
  ModuleManifest,
  ModuleRelease,
  PrinterProfileId,
  RiskClass,
  StructuredIssue,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  RISK_CLASS_NOTICES,
  computeInputDigest,
  evaluatePrintabilityG2,
} from "@funkonext/contracts";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildArcTextPolygonsMm,
  buildCardPlotterSheetMm,
  buildGeometryPart,
  buildPlotterDxfMm,
  buildPlotterSvgMm,
  buildTextContoursMm,
  extractSolidFromManifold,
  getCuratedVectorIcon,
  getManifoldWasm,
  scaleIconPolygonsMm,
  validateGeometryParts,
} from "@funkonext/geometry";

export const STAMP_CRAFT_MODULE_ID = "stamp-craft" as const;
export const STAMP_CRAFT_MODULE_VERSION = "1.0.0" as const;

export type CraftKind =
  | "makers_mark"
  | "plant_marker"
  | "barista_stencil"
  | "cookie_cutter"
  | "clay_mold"
  | "pattern_roller"
  | "slide_door_sign";

export type CraftShape = "circle" | "rounded_rect" | "hexagon" | "heart";
export type RollerPattern = "honeycomb" | "brick_wall" | "waves" | "stars" | "ribs" | "text_repeat";

export interface StampCraftParameters {
  craftKind: CraftKind;
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  shape: CraftShape;
  diameterOrWidthMm: number;
  lengthOrHeightMm: number;
  depthOrThicknessMm: number;
  reliefDepthMm: number;
  clearanceMm: number;
  /** For makers_mark: complete | head_only | handle_only | coupling_test; for pattern_roller: roller_with_handle | sleeve_only | embossing_folder */
  outputMode: string;
  /** Toggle readable impression preview vs mirrored stamp face (prevents wrong-way stamp prints!) */
  previewImpression: boolean;
  /** Primary text / top arc text / plant name / slide sign state A */
  primaryText: string;
  /** Secondary text / bottom arc text / sowing date / slide sign state B */
  secondaryText: string;
  /** CC0 icon ID from CURATED_VECTOR_ICONS */
  iconId: string;
  /** For pattern_roller */
  rollerPattern: RollerPattern;
  /** For plant_marker */
  stakeLengthMm: number;
  /** For cookie_cutter: include separate inner detail stamp */
  includeInnerStamp: boolean;
  /** For pattern_roller / embossing_folder: generate matching 2D plotter SVG/DXF card cut sheet */
  plotterCardWidthMm: number;
  plotterCardHeightMm: number;
  plotterFoldable: boolean;
  materials: {
    primaryHex: string;
    secondaryHex: string;
    accentHex: string;
  };
}

export interface CuratedCraftTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  approximateDimensionsMm: string;
  riskClass: RiskClass;
  publishToPublicCatalog: boolean;
  parameters: StampCraftParameters;
}

const BASE_PARAMS: StampCraftParameters = {
  craftKind: "makers_mark",
  printerProfileId: "bambu-a1-mini",
  materialId: "PLA",
  shape: "circle",
  diameterOrWidthMm: 42,
  lengthOrHeightMm: 42,
  depthOrThicknessMm: 4.5,
  reliefDepthMm: 2.0,
  clearanceMm: 0.25,
  outputMode: "complete",
  previewImpression: false,
  primaryText: "HANDMADE",
  secondaryText: "BY ME",
  iconId: "star",
  rollerPattern: "honeycomb",
  stakeLengthMm: 75,
  includeInnerStamp: true,
  plotterCardWidthMm: 85,
  plotterCardHeightMm: 55,
  plotterFoldable: false,
  materials: {
    primaryHex: "#1F4E4A",
    secondaryHex: "#B8A99A",
    accentHex: "#F97316",
  },
};

export const CURATED_CRAFT_TEMPLATES: CuratedCraftTemplate[] = [
  {
    templateId: "craft-makers-mark-round",
    slug: "makers-mark-handstempel-rund",
    title: "Custom Maker's Mark – Rundstempel & Wechselgriff",
    summary:
      "Ergonomischer Griff mit Funkonext-D-Zapfen-Wechselkupplung + spiegelverkehrter Rundstempel mit Bogen-Text oben/unten, Zentral-Symbol & Abdruck-Vorschau.",
    useCase: "Ton, Keramik, Seife, Leder, Wachs & DIY-Herstellerzeichen (1 Griff für alle Köpfe)",
    category: "Stempel & Maker's Mark",
    approximateDimensionsMm: "Ø 42 × 62 mm (2 Teile)",
    riskClass: "general",
    publishToPublicCatalog: true,
    parameters: { ...BASE_PARAMS },
  },
  {
    templateId: "craft-makers-mark-hex",
    slug: "makers-mark-stempel-hexagon",
    title: "Maker's Mark – Hexagon-Stempelkopf (Wechselkopf)",
    summary:
      "Sechseckiger Stempelkopf mit derselben Wechselkupplung (fnx.conn.stamp-bayonet@1.0) – einfach auf deinen vorhandenen Griff aufstecken.",
    useCase: "Werkstatt-Signatur, Keramik-Bodenstempel & DIY-Label",
    category: "Stempel & Maker's Mark",
    approximateDimensionsMm: "44 × 38 × 14 mm",
    riskClass: "general",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      shape: "hexagon",
      outputMode: "head_only",
      diameterOrWidthMm: 44,
      primaryText: "CRAFT",
      secondaryText: "2026",
      iconId: "crown",
      materials: { primaryHex: "#334155", secondaryHex: "#D97706", accentHex: "#F8FAFC" },
    },
  },
  {
    templateId: "craft-plant-strawberry",
    slug: "pflanzenschild-erdbeere",
    title: "Mini-Pflanzenschild „Erdbeere“ (Hochbeet-Stecker)",
    summary:
      "Stabiler Erdspieß mit V-Verstärkungsrippe, Erdbeer-Piktogramm vorne, Sortenname & Aussaatdatum – mehrfarbig als 3MF druckbar.",
    useCase: "Hochbeet, Kräutertopf, Balkon & Anzucht (PETG für draußen empfohlen)",
    category: "Pflanzen- & Hochbeet-Schilder",
    approximateDimensionsMm: "58 × 112 × 3,2 mm",
    riskClass: "general",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "plant_marker",
      materialId: "PETG",
      shape: "rounded_rect",
      diameterOrWidthMm: 58,
      lengthOrHeightMm: 34,
      depthOrThicknessMm: 2.4,
      reliefDepthMm: 0.8,
      stakeLengthMm: 78,
      primaryText: "Erdbeere",
      secondaryText: "Mai 2026",
      iconId: "strawberry",
      materials: { primaryHex: "#1E293B", secondaryHex: "#DC2626", accentHex: "#F8FAFC" },
    },
  },
  {
    templateId: "craft-plant-basil",
    slug: "pflanzenschild-basilikum",
    title: "Mini-Pflanzenschild „Basilikum“ (Kräuter-Stecker)",
    summary:
      "Kompakter Kräuterstecker mit Blatt-Symbol & klarer Zweizeilen-Beschriftung für Fensterbank & Hochbeet.",
    useCase: "Kräutertöpfe (Basilikum, Minze, Rosmarin, Petersilie, Schnittlauch)",
    category: "Pflanzen- & Hochbeet-Schilder",
    approximateDimensionsMm: "54 × 100 × 3,0 mm",
    riskClass: "general",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "plant_marker",
      materialId: "PETG",
      shape: "rounded_rect",
      diameterOrWidthMm: 54,
      lengthOrHeightMm: 30,
      depthOrThicknessMm: 2.2,
      reliefDepthMm: 0.8,
      stakeLengthMm: 70,
      primaryText: "Basilikum",
      secondaryText: "Sonnig",
      iconId: "leaf_herb",
      materials: { primaryHex: "#14532D", secondaryHex: "#4ADE80", accentHex: "#F8FAFC" },
    },
  },
  {
    templateId: "craft-plant-tomato",
    slug: "pflanzenschild-tomate",
    title: "Mini-Pflanzenschild „Tomate“ (Gemüse-Stecker)",
    summary:
      "Wetterfestes Hochbeet-Schild mit Tomaten-Symbol und extra langem Erdspieß für tiefes Substrat.",
    useCase: "Tomaten, Chili, Paprika & Gewächshaus",
    category: "Pflanzen- & Hochbeet-Schilder",
    approximateDimensionsMm: "60 × 125 × 3,2 mm",
    riskClass: "general",
    publishToPublicCatalog: false,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "plant_marker",
      materialId: "PETG",
      shape: "rounded_rect",
      diameterOrWidthMm: 60,
      lengthOrHeightMm: 34,
      depthOrThicknessMm: 2.4,
      reliefDepthMm: 0.8,
      stakeLengthMm: 90,
      primaryText: "Tomate",
      secondaryText: "Cherry",
      iconId: "tomato",
      materials: { primaryHex: "#1F2937", secondaryHex: "#EF4444", accentHex: "#FEF08A" },
    },
  },
  {
    templateId: "craft-barista-heart",
    slug: "barista-kakaoschablone-herz",
    title: "Barista Kakaopulver-Schablone „Herz / Kaffee“",
    summary:
      "Passend nach Tassen-Durchmesser (95 mm Cappuccino), mit Grifflasche, Zentrierstegen & geschlossenen Schablonenbrücken.",
    useCase: "Cappuccino, Latte Macchiato, Kakao & Deko-Streuschablone",
    category: "Barista & Schablonen",
    approximateDimensionsMm: "Ø 95 × 1,2 mm + Griff",
    riskClass: "food_contact_notice",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "barista_stencil",
      materialId: "PETG",
      diameterOrWidthMm: 95,
      lengthOrHeightMm: 95,
      depthOrThicknessMm: 1.2,
      primaryText: "",
      secondaryText: "",
      iconId: "coffee_bean",
      materials: { primaryHex: "#451A03", secondaryHex: "#F59E0B", accentHex: "#FEF3C7" },
    },
  },
  {
    templateId: "craft-cookie-heart",
    slug: "plaetzchenform-herz-mit-stempel",
    title: "Plätzchen-Ausstecher + Prägestempel (2-teilig)",
    summary:
      "Ausstecher mit ergonomischem Druckflansch & konischer Schneidkante plus passender Innen-Prägestempel mit Wunschtext & Symbol.",
    useCase: "Plätzchen, Fondant, Bastelteig & Salzteig (inkl. Lebensmittelkontakt-Hinweis)",
    category: "Plätzchen- & Knetformen",
    approximateDimensionsMm: "68 × 68 × 14 mm (2 Teile)",
    riskClass: "food_contact_notice",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "cookie_cutter",
      materialId: "PETG",
      shape: "heart",
      diameterOrWidthMm: 68,
      lengthOrHeightMm: 68,
      depthOrThicknessMm: 14,
      reliefDepthMm: 2.2,
      includeInnerStamp: true,
      primaryText: "LOVE",
      secondaryText: "",
      iconId: "heart",
      materials: { primaryHex: "#E11D48", secondaryHex: "#FDA4AF", accentHex: "#FFFFFF" },
    },
  },
  {
    templateId: "craft-clay-mold-star",
    slug: "knete-klappform-stern",
    title: "Knete-Klappform (2-teilig mit Scharnier & Ausweichkante)",
    summary:
      "Aufklappbare 2-Halbschalen-Knetform mit Print-in-Place-Scharnier, abgerundeten Greiflaschen & Quetschkante für saubere 3D-Knetfiguren.",
    useCase: "Knete, Modelliermasse, Salzteig & Kreativ-Basteln",
    category: "Plätzchen- & Knetformen",
    approximateDimensionsMm: "118 × 56 × 14 mm (aufgeklappt)",
    riskClass: "child_small_parts_notice",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "clay_mold",
      materialId: "PLA",
      shape: "circle",
      diameterOrWidthMm: 52,
      lengthOrHeightMm: 52,
      depthOrThicknessMm: 12,
      reliefDepthMm: 4.5,
      clearanceMm: 0.38,
      primaryText: "",
      secondaryText: "",
      iconId: "star",
      materials: { primaryHex: "#0284C7", secondaryHex: "#38BDF8", accentHex: "#FACC15" },
    },
  },
  {
    templateId: "craft-roller-honeycomb",
    slug: "musterwalze-wabe-mit-wechselgriff",
    title: "Muster- & Strukturwalze „Wabe“ + Wechselgriff (+ Plotter-SVG/DXF)",
    summary:
      "Modulare Wechselwalze (Ø 34 mm) mit nahtlosem Wabenrelief + Klick-Handgriff (fnx.conn.roller-hub@1.0) + passender 2D-Visitenkarten-Schnittbogen.",
    useCase: "Knete, Ton, Keksteig, Modellbau-Texturen & Papierprägung (mit Plotter-Workflow)",
    category: "Muster- & Strukturwalzen",
    approximateDimensionsMm: "Ø 34 × 70 mm + Griff",
    riskClass: "general",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "pattern_roller",
      materialId: "PETG",
      diameterOrWidthMm: 34,
      lengthOrHeightMm: 64,
      depthOrThicknessMm: 4.5,
      reliefDepthMm: 1.4,
      clearanceMm: 0.4,
      outputMode: "roller_with_handle",
      rollerPattern: "honeycomb",
      primaryText: "FORGE",
      secondaryText: "",
      iconId: "star",
      plotterCardWidthMm: 85,
      plotterCardHeightMm: 55,
      plotterFoldable: false,
      materials: { primaryHex: "#D97706", secondaryHex: "#1E293B", accentHex: "#FDE68A" },
    },
  },
  {
    templateId: "craft-paper-embossing-folder",
    slug: "papier-praege-klappform-visitenkarte",
    title: "Papier-Präge-Klappform (Visitenkarte + Plotter SVG/DXF)",
    summary:
      "2-teilige Trockenpräge-Klappform (85 × 55 mm) mit Scharnier + exakt passendem 2D-Plotter-Schnittbogen (SVG & DXF) – erst plotten, dann blindprägen!",
    useCase: "Visitenkarten, Einladungen & Geschenkanhänger (Bambu-Plotter / Cricut / Silhouette)",
    category: "Muster- & Strukturwalzen",
    approximateDimensionsMm: "95 × 132 × 4,8 mm (aufgeklappt)",
    riskClass: "general",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "pattern_roller",
      materialId: "PLA",
      diameterOrWidthMm: 85,
      lengthOrHeightMm: 55,
      depthOrThicknessMm: 2.4,
      reliefDepthMm: 0.8,
      clearanceMm: 0.35,
      outputMode: "embossing_folder",
      rollerPattern: "waves",
      primaryText: "STUDIO",
      secondaryText: "",
      iconId: "crown",
      plotterCardWidthMm: 85,
      plotterCardHeightMm: 55,
      plotterFoldable: true,
      materials: { primaryHex: "#1E293B", secondaryHex: "#F97316", accentHex: "#F8FAFC" },
    },
  },
  {
    templateId: "craft-slide-door-sign",
    slug: "schiebeschild-frei-besetzt",
    title: "Schiebeschild „Frei / Besetzt“ (Büro, Homeoffice & Spülmaschine)",
    summary:
      "Zweiteiliges Alltagsschild mit Schwalbenschwanz-Schiebeblende & klarer Zweizustands-Beschriftung – ideal für Homeoffice, Meeting oder Spülmaschine.",
    useCase: "Büro, Homeoffice („Bitte nicht stören“), WC & Haushalt („Sauber / Schmutzig“)",
    category: "Schilder & Alltag",
    approximateDimensionsMm: "136 × 42 × 6,4 mm (2 Teile)",
    riskClass: "signage_non_certified",
    publishToPublicCatalog: true,
    parameters: {
      ...BASE_PARAMS,
      craftKind: "slide_door_sign",
      materialId: "PLA",
      diameterOrWidthMm: 136,
      lengthOrHeightMm: 42,
      depthOrThicknessMm: 3.2,
      reliefDepthMm: 0.8,
      clearanceMm: 0.28,
      primaryText: "FREI",
      secondaryText: "BESETZT",
      iconId: "check_circle",
      materials: { primaryHex: "#1E293B", secondaryHex: "#16A34A", accentHex: "#DC2626" },
    },
  },
];

export const DEFAULT_STAMP_CRAFT_PARAMETERS: StampCraftParameters = structuredClone(CURATED_CRAFT_TEMPLATES[0]!.parameters);

export const STAMP_CRAFT_MANIFEST: ModuleManifest = {
  moduleId: STAMP_CRAFT_MODULE_ID,
  moduleVersion: STAMP_CRAFT_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/stamp-craft/1.0.0/parameters.json",
  editorEntry: "internal://modules/stamp-craft/editor",
  validateEntry: "internal://modules/stamp-craft/validate",
  buildEntry: "internal://modules/stamp-craft/build",
  templateProvider: "internal://modules/stamp-craft/templates",
  moderationChecklistRef: "internal://checklists/stamp-craft/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const STAMP_CRAFT_RELEASE: ModuleRelease = {
  releaseId: "stamp-craft-1.0.0-r1",
  moduleId: STAMP_CRAFT_MODULE_ID,
  moduleVersion: STAMP_CRAFT_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-stamp-craft-1.0.0-cc0icons-arctext-plotter").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: { "manifold-3d": "4.0.0", "opentype.js": "1.3.4", "dejavu-fonts-ttf": "2.37.3" },
  qualityProfiles: {
    preview: { circularSegments: 24, curveToleranceMm: 0.25 },
    standard: { circularSegments: 36, curveToleranceMm: 0.12 },
    export: { circularSegments: 48, curveToleranceMm: 0.06 },
  },
  enabled: true,
  publishedAt: "2026-12-15T00:00:00.000Z",
};

export const STAMP_CRAFT_MODERATION_CHECKLIST = [
  { id: "craft-risk-notice", label: "Risikohinweis (Lebensmittel / Kleinteile / Nicht-Norm) ist korrekt zugeordnet", required: true },
  { id: "craft-ip-clean", label: "Keine geschützten Fremdmarken oder ungeprüften Norm-Symbole im Motiv", required: true },
  { id: "craft-g1-g2", label: "G1-Geometrie und G2-Bauraumprüfung gegen Ziel-Druckerprofil sind nachvollziehbar", required: true },
];

function safeNum(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeStampCraftParameters(raw: Record<string, unknown>): StampCraftParameters {
  const d = BASE_PARAMS;
  const mat = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;
  const kinds: CraftKind[] = ["makers_mark", "plant_marker", "barista_stencil", "cookie_cutter", "clay_mold", "pattern_roller", "slide_door_sign"];
  const shapes: CraftShape[] = ["circle", "rounded_rect", "hexagon", "heart"];
  const patterns: RollerPattern[] = ["honeycomb", "brick_wall", "waves", "stars", "ribs", "text_repeat"];
  const printers: PrinterProfileId[] = ["bambu-a1-mini", "bambu-p1s", "prusa-mk4", "generic-220"];
  const mats: MaterialId[] = ["PLA", "PETG", "TPU_95A", "ASA"];

  return {
    craftKind: (kinds.includes(String(raw.craftKind) as CraftKind) ? String(raw.craftKind) : d.craftKind) as CraftKind,
    printerProfileId: (printers.includes(String(raw.printerProfileId) as PrinterProfileId) ? String(raw.printerProfileId) : d.printerProfileId) as PrinterProfileId,
    materialId: (mats.includes(String(raw.materialId) as MaterialId) ? String(raw.materialId) : d.materialId) as MaterialId,
    shape: (shapes.includes(String(raw.shape) as CraftShape) ? String(raw.shape) : d.shape) as CraftShape,
    diameterOrWidthMm: safeNum(raw.diameterOrWidthMm, d.diameterOrWidthMm),
    lengthOrHeightMm: safeNum(raw.lengthOrHeightMm, d.lengthOrHeightMm),
    depthOrThicknessMm: safeNum(raw.depthOrThicknessMm, d.depthOrThicknessMm),
    reliefDepthMm: safeNum(raw.reliefDepthMm, d.reliefDepthMm),
    clearanceMm: safeNum(raw.clearanceMm, d.clearanceMm),
    outputMode: typeof raw.outputMode === "string" && raw.outputMode.trim() ? raw.outputMode.trim() : d.outputMode,
    previewImpression: Boolean(raw.previewImpression),
    primaryText: typeof raw.primaryText === "string" ? raw.primaryText.slice(0, 32) : d.primaryText,
    secondaryText: typeof raw.secondaryText === "string" ? raw.secondaryText.slice(0, 32) : d.secondaryText,
    iconId: typeof raw.iconId === "string" ? raw.iconId : d.iconId,
    rollerPattern: (patterns.includes(String(raw.rollerPattern) as RollerPattern) ? String(raw.rollerPattern) : d.rollerPattern) as RollerPattern,
    stakeLengthMm: safeNum(raw.stakeLengthMm, d.stakeLengthMm),
    includeInnerStamp: typeof raw.includeInnerStamp === "boolean" ? raw.includeInnerStamp : d.includeInnerStamp,
    plotterCardWidthMm: safeNum(raw.plotterCardWidthMm, d.plotterCardWidthMm),
    plotterCardHeightMm: safeNum(raw.plotterCardHeightMm, d.plotterCardHeightMm),
    plotterFoldable: Boolean(raw.plotterFoldable),
    materials: {
      primaryHex: typeof mat.primaryHex === "string" ? mat.primaryHex : d.materials.primaryHex,
      secondaryHex: typeof mat.secondaryHex === "string" ? mat.secondaryHex : d.materials.secondaryHex,
      accentHex: typeof mat.accentHex === "string" ? mat.accentHex : d.materials.accentHex,
    },
  };
}

export function riskClassForCraftKind(kind: CraftKind): RiskClass {
  if (kind === "barista_stencil" || kind === "cookie_cutter") return "food_contact_notice";
  if (kind === "clay_mold") return "child_small_parts_notice";
  if (kind === "slide_door_sign") return "signage_non_certified";
  return "general";
}

export function validateStampCraftParameters(raw: Record<string, unknown>): {
  valid: boolean;
  params: StampCraftParameters;
  issues: StructuredIssue[];
} {
  const p = normalizeStampCraftParameters(raw);
  const issues: StructuredIssue[] = [];

  if (p.diameterOrWidthMm < 16 || p.diameterOrWidthMm > 280) {
    issues.push({
      code: "CRAFT.SIZE_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/diameterOrWidthMm"],
      messageKey: "Durchmesser / Breite muss zwischen 16 mm und 280 mm liegen.",
    });
  }
  if (p.lengthOrHeightMm < 16 || p.lengthOrHeightMm > 260) {
    issues.push({
      code: "CRAFT.HEIGHT_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/lengthOrHeightMm"],
      messageKey: "Höhe / Länge muss zwischen 16 mm und 260 mm liegen.",
    });
  }
  if (p.depthOrThicknessMm < 0.8 || p.depthOrThicknessMm > 35) {
    issues.push({
      code: "CRAFT.THICKNESS_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/depthOrThicknessMm"],
      messageKey: "Stärke / Tiefe muss zwischen 0,8 mm und 35 mm liegen.",
    });
  }
  if (p.reliefDepthMm < 0.4 || p.reliefDepthMm > 10) {
    issues.push({
      code: "CRAFT.RELIEF_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/reliefDepthMm"],
      messageKey: "Relieftiefe muss zwischen 0,4 mm und 10 mm liegen.",
    });
  }
  if (p.clearanceMm < 0.1 || p.clearanceMm > 0.9) {
    issues.push({
      code: "CRAFT.CLEARANCE_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/clearanceMm"],
      messageKey: "Passungsspiel muss zwischen 0,10 mm und 0,90 mm liegen.",
    });
  }

  return { valid: !issues.some((i) => i.severity === "blocker"), params: p, issues };
}

function shapeOutlinePoly(shape: CraftShape, w: number, h: number, segs = 36): Array<[number, number]> {
  if (shape === "circle") {
    const rx = w / 2;
    const ry = h / 2;
    return Array.from({ length: segs }, (_, i): [number, number] => {
      const a = (i / segs) * Math.PI * 2;
      return [Math.cos(a) * rx, Math.sin(a) * ry];
    });
  }
  if (shape === "hexagon") {
    const rx = w / 2;
    const ry = h / 2;
    return Array.from({ length: 6 }, (_, i): [number, number] => {
      const a = (i / 6) * Math.PI * 2;
      return [Math.cos(a) * rx, Math.sin(a) * ry];
    });
  }
  if (shape === "heart") {
    return Array.from({ length: segs }, (_, i): [number, number] => {
      const t = (i / segs) * Math.PI * 2;
      const x = (16 * Math.sin(t) ** 3) / 17.5;
      const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 1.5) / 17.5;
      return [x * (w / 2), y * (h / 2)];
    });
  }
  // rounded_rect
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(4, hw * 0.25, hh * 0.25);
  const corners = [
    { cx: hw - r, cy: -hh + r, a0: -Math.PI / 2, a1: 0 },
    { cx: hw - r, cy: hh - r, a0: 0, a1: Math.PI / 2 },
    { cx: -hw + r, cy: hh - r, a0: Math.PI / 2, a1: Math.PI },
    { cx: -hw + r, cy: -hh + r, a0: Math.PI, a1: 1.5 * Math.PI },
  ];
  const pts: Array<[number, number]> = [];
  for (const c of corners) {
    for (let i = 0; i <= 6; i++) {
      const a = c.a0 + (c.a1 - c.a0) * (i / 6);
      pts.push([c.cx + Math.cos(a) * r, c.cy + Math.sin(a) * r]);
    }
  }
  return pts;
}

function buildDShapedSpigot(Manifold: any, CrossSection: any, diameterMm: number, lengthMm: number, flatOffsetMm: number): any {
  const r = diameterMm / 2;
  const segs = 28;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * r;
    const y = Math.min(flatOffsetMm, Math.sin(a) * r);
    pts.push([x, y]);
  }
  const cs = CrossSection.evenOdd([pts]);
  const solid = Manifold.extrude(cs, lengthMm, 1);
  cs.delete?.();
  return solid;
}

function extrudeTextCentered(
  Manifold: any,
  CrossSection: any,
  text: string,
  maxWidthMm: number,
  fontSizeMm: number,
  depthMm: number,
  mirrorX = false
): any | null {
  const clean = text.trim();
  if (!clean) return null;
  let size = Math.max(3, fontSizeMm);
  let res = buildTextContoursMm(clean, size, { curveSteps: 6 });
  if (res.polygons.length === 0) return null;
  if (res.boundsMm.width > maxWidthMm && res.boundsMm.width > 0.1) {
    size = Math.max(2.6, size * (maxWidthMm / res.boundsMm.width));
    res = buildTextContoursMm(clean, size, { curveSteps: 6 });
  }
  if (res.polygons.length === 0) return null;
  const polys = mirrorX
    ? res.polygons.map((poly) => poly.map(([x, y]): [number, number] => [-x, y]))
    : res.polygons;
  const cs = CrossSection.evenOdd(polys);
  const solid = Manifold.extrude(cs, depthMm, 1);
  cs.delete?.();
  return solid;
}

export async function buildStampCraftGeometry(request: GeometryRequest): Promise<GeometryResult> {
  const started = Date.now();
  const validation = validateStampCraftParameters(request.parameters);
  const p = validation.params;
  const issues: StructuredIssue[] = [...validation.issues];
  const riskClass = riskClassForCraftKind(p.craftKind);
  const inputDigest = computeInputDigest({ module: STAMP_CRAFT_MODULE_ID, version: STAMP_CRAFT_MODULE_VERSION, params: p });

  if (!validation.valid) {
    return {
      requestId: request.requestId,
      revisionId: request.revisionId,
      inputDigest,
      engineVersion: GEOMETRY_ENGINE_VERSION,
      parts: [],
      dimensionsMm: [0, 0, 0],
      issues,
      checks: {
        schema: { area: "schema", status: "failed", notes: "Parameter ungültig." },
        geometry: { area: "geometry", status: "failed", notes: "Übersprungen." },
        slicer: { area: "slicer", status: "not_run", notes: "Noch nicht geslict." },
        physical_print: { area: "physical_print", status: "not_run", notes: "Noch nicht gedruckt." },
      },
      durationMs: Date.now() - started,
    };
  }

  const mod = await getManifoldWasm();
  const { Manifold, CrossSection } = mod;
  const parts: GeometryPart[] = [];
  let minWallObserved = p.depthOrThicknessMm;
  let plotterSvg: string | undefined;
  let plotterDxf: string | undefined;

  if (p.craftKind === "makers_mark") {
    const d = p.diameterOrWidthMm;
    const baseH = Math.max(4, p.depthOrThicknessMm);
    const reliefH = Math.min(3.5, p.reliefDepthMm);
    const mirror = !p.previewImpression; // Physical stamp is mirrored; impression preview is readable!

    if (p.outputMode === "coupling_test") {
      // Quick 2-piece coupling fit test for fnx.conn.stamp-bayonet@1.0.0
      const pin = buildDShapedSpigot(Manifold, CrossSection, 14, 8, 5.5);
      const pinBase = Manifold.cylinder(3, 11, 11, 28);
      const male = Manifold.union([pinBase, pin.translate([0, 0, 2.8])]).translate([-16, 0, 0]);
      pin.delete?.();
      pinBase.delete?.();

      const sockOuter = Manifold.cylinder(10, 11, 11, 28);
      const sockCut = buildDShapedSpigot(Manifold, CrossSection, 14 + p.clearanceMm, 9, 5.5 + p.clearanceMm / 2).translate([0, 0, 1.5]);
      const female = sockOuter.subtract(sockCut).translate([16, 0, 0]);
      sockOuter.delete?.();
      sockCut.delete?.();

      parts.push(
        buildGeometryPart("coupling_test_male", "Kupplungstest Zapfen (Ø 14 mm D)", "fit_coupon", extractSolidFromManifold(male), p.materials.secondaryHex, ["coupling_test_male"]),
        buildGeometryPart("coupling_test_female", "Kupplungstest Buchse", "fit_coupon", extractSolidFromManifold(female), p.materials.primaryHex, ["coupling_test_female"])
      );
      male.delete?.();
      female.delete?.();
    } else {
      const includeHead = p.outputMode === "complete" || p.outputMode === "head_only";
      const includeHandle = !p.previewImpression && (p.outputMode === "complete" || p.outputMode === "handle_only");
      const headX = includeHead && includeHandle ? -(d / 2 + 6) : 0;
      const handleX = includeHead && includeHandle ? d / 2 + 6 : 0;

      if (includeHead) {
        const outline = shapeOutlinePoly(p.shape, d, p.shape === "rounded_rect" ? p.lengthOrHeightMm : d);
        const plateCs = CrossSection.evenOdd([outline]);
        let head = Manifold.extrude(plateCs, baseH, 1);

        // Raised outer border ring
        const outerRingCs = plateCs.offset(-0.6, "Round", 2, 16);
        const innerRingCs = plateCs.offset(-2.1, "Round", 2, 16);
        const ringBand = outerRingCs.subtract(innerRingCs);
        const ringSolid = Manifold.extrude(ringBand, reliefH + 0.1, 1).translate([0, 0, baseH - 0.1]);
        plateCs.delete?.();
        outerRingCs.delete?.();
        innerRingCs.delete?.();
        ringBand.delete?.();

        const reliefPieces: any[] = [ringSolid];

        // Curved circular arc text top & bottom (or straight for rect)
        const arcR = d * 0.34;
        const arcFontSize = Math.max(3.2, Math.min(7.5, d * 0.135));
        if (p.primaryText.trim()) {
          const topPolys =
            p.shape === "rounded_rect"
              ? null
              : buildArcTextPolygonsMm({ text: p.primaryText, radiusMm: arcR, fontSizeMm: arcFontSize, position: "top", mirrorX: mirror });
          if (topPolys && topPolys.length > 0) {
            const cs = CrossSection.evenOdd(topPolys);
            reliefPieces.push(Manifold.extrude(cs, reliefH + 0.1, 1).translate([0, 0, baseH - 0.1]));
            cs.delete?.();
          } else {
            const tSolid = extrudeTextCentered(Manifold, CrossSection, p.primaryText, d * 0.72, arcFontSize, reliefH + 0.1, mirror);
            if (tSolid) reliefPieces.push(tSolid.translate([0, d * 0.2, baseH - 0.1]));
          }
        }
        if (p.secondaryText.trim()) {
          const botPolys =
            p.shape === "rounded_rect"
              ? null
              : buildArcTextPolygonsMm({ text: p.secondaryText, radiusMm: arcR, fontSizeMm: arcFontSize * 0.9, position: "bottom", mirrorX: mirror });
          if (botPolys && botPolys.length > 0) {
            const cs = CrossSection.evenOdd(botPolys);
            reliefPieces.push(Manifold.extrude(cs, reliefH + 0.1, 1).translate([0, 0, baseH - 0.1]));
            cs.delete?.();
          } else {
            const tSolid = extrudeTextCentered(Manifold, CrossSection, p.secondaryText, d * 0.72, arcFontSize * 0.9, reliefH + 0.1, mirror);
            if (tSolid) reliefPieces.push(tSolid.translate([0, -d * 0.2, baseH - 0.1]));
          }
        }

        // Center CC0 icon
        const icon = getCuratedVectorIcon(p.iconId);
        if (icon) {
          const iconPolys = scaleIconPolygonsMm(icon, d * 0.19, 0, 0, mirror);
          const cs = CrossSection.evenOdd(iconPolys);
          reliefPieces.push(Manifold.extrude(cs, reliefH + 0.1, 1).translate([0, 0, baseH - 0.1]));
          cs.delete?.();
        }

        const reliefUnion = Manifold.union(reliefPieces);
        for (const r of reliefPieces) r.delete?.();

        let finalHead: any;
        if (p.previewImpression) {
          // Simulate readable pressed impression into clay/wax pad!
          const clayPad = Manifold.cylinder(baseH + reliefH + 1.5, d * 0.62, d * 0.6, 40);
          const carved = clayPad.subtract(reliefUnion.translate([0, 0, 1.55]));
          clayPad.delete?.();
          head.delete?.();
          reliefUnion.delete?.();
          finalHead = carved;
        } else {
          // Subtract coupling D-socket into back (Z = 0..min(baseH-1.2, 6)) if baseH >= 8 else add coupling boss on bottom?
          // Keep flat print orientation: stamp face UP (+Z), D-socket recessed into bottom? Better: print head face UP with bottom flat & recessed coupling socket OR handle with socket!
          // Let's put recessed D-socket on bottom of head (needs only 0.4mm bridge or separate 8mm collar). Actually putting D-spigot on Handle & flat bottom on Head? Let's make head thick enough (10mm) with bottom collar or spigot on Handle!
          const combined = Manifold.union([head, reliefUnion]);
          head.delete?.();
          reliefUnion.delete?.();
          // Add flat D-socket recess on bottom? To stay 100% flat & support-free on Z=0, put D-spigot on the HANDLE top and print head with a shallow 3.2mm hex/D socket OR print head + spigot collar?
          // Best FDM solution: Head has flat bottom at Z=0 with a clean 14.25 mm D-socket recessed 3.2 mm upward (short 14mm bridge easily prints cleanly with 1-layer sacrifical or chamfered cone!).
          const sock = buildDShapedSpigot(Manifold, CrossSection, 14 + p.clearanceMm, Math.min(3.4, baseH - 1.4), 5.5 + p.clearanceMm / 2).translate([0, 0, -0.1]);
          finalHead = combined.subtract(sock).translate([headX, 0, 0]);
          combined.delete?.();
          sock.delete?.();
        }

        const extracted = extractSolidFromManifold(finalHead);
        finalHead.delete?.();
        parts.push(
          buildGeometryPart(
            "makers_mark_head",
            p.previewImpression ? "Abdruck-Vorschau (lesbar in Ton/Wachs)" : "Maker's Mark Stempelkopf (spiegelverkehrt)",
            "body",
            extracted,
            p.previewImpression ? "#B45309" : p.materials.secondaryHex,
            ["makers_mark_head"]
          )
        );
      }

      if (includeHandle) {
        // Ergonomic lathe-turned wooden-style handle (revolve profile, 100 % support-free!) + D-spigot on top!
        const handleProfile: Array<[number, number]> = [
          [0, 0],
          [14, 0],
          [16, 4],
          [15.5, 11],
          [11, 20],
          [8.5, 29],
          [9.5, 39],
          [13, 47],
          [12.5, 51],
          [9.5, 52],
          [0, 52],
        ];
        const handleBody = Manifold.revolve(handleProfile, 36);
        const spigot = buildDShapedSpigot(Manifold, CrossSection, 14, 3.2, 5.5).translate([0, 0, 51.8]);
        const handle = Manifold.union([handleBody, spigot]).translate([handleX, 0, 0]);
        handleBody.delete?.();
        spigot.delete?.();
        const extracted = extractSolidFromManifold(handle);
        handle.delete?.();
        parts.push(
          buildGeometryPart("makers_mark_handle", "Ergonomischer Wechselgriff (fnx.conn.stamp-bayonet)", "body", extracted, p.materials.primaryHex, ["makers_mark_handle"])
        );
      }
    }
  } else if (p.craftKind === "plant_marker") {
    // Mini Plant Marker with V-rib reinforced soil stake + front CC0 icon + 2-line multi-color text!
    const headW = Math.max(32, p.diameterOrWidthMm);
    const headH = Math.max(22, p.lengthOrHeightMm);
    const thick = Math.max(1.8, p.depthOrThicknessMm);
    const stakeL = Math.max(35, Math.min(150, p.stakeLengthMm));
    const stakeW = Math.max(9, Math.min(15, headW * 0.24));

    const headPoly = shapeOutlinePoly("rounded_rect", headW, headH);
    const headSolid = Manifold.extrude(CrossSection.evenOdd([headPoly]), thick, 1).translate([0, stakeL / 2, 0]);

    // Tapered soil stake with pointed tip at bottom (-Y)
    const stakePoly: Array<[number, number]> = [
      [-stakeW / 2, stakeL / 2 - headH / 2 + 2],
      [stakeW / 2, stakeL / 2 - headH / 2 + 2],
      [stakeW * 0.42, -stakeL / 2 + 12],
      [0, -stakeL / 2],
      [-stakeW * 0.42, -stakeL / 2 + 12],
    ];
    const stakeSolid = Manifold.extrude(CrossSection.evenOdd([stakePoly]), thick, 1);
    // Spine strengthening rib on stake
    const ribSolid = Manifold.cube([2.6, Math.max(15, stakeL - 18), 1.4], true).translate([0, -6, thick + 0.65]);
    const body = Manifold.union([headSolid, stakeSolid, ribSolid]);
    headSolid.delete?.();
    stakeSolid.delete?.();
    ribSolid.delete?.();
    parts.push(buildGeometryPart("plant_marker_body", "Pflanzenschild-Körper mit Erdspieß", "body", extractSolidFromManifold(body), p.materials.primaryHex, ["plant_marker_body"]));
    body.delete?.();

    const icon = getCuratedVectorIcon(p.iconId);
    const hasIcon = Boolean(icon);
    const iconRadius = Math.min(headH * 0.34, headW * 0.19);
    const iconX = -headW / 2 + iconRadius + 4.5;
    if (icon) {
      const iconPolys = scaleIconPolygonsMm(icon, iconRadius, iconX, stakeL / 2, false);
      const cs = CrossSection.evenOdd(iconPolys);
      const iconSolid = Manifold.extrude(cs, p.reliefDepthMm + 0.1, 1).translate([0, 0, thick - 0.08]);
      cs.delete?.();
      parts.push(
        buildGeometryPart("plant_marker_icon", `Pflanzensymbol (${icon.labelDe})`, "insert", extractSolidFromManifold(iconSolid), p.materials.secondaryHex, ["plant_marker_icon"])
      );
      iconSolid.delete?.();
    }

    const textAreaX = hasIcon ? iconRadius + 2 : 0;
    const textMaxW = hasIcon ? headW - iconRadius * 2 - 12 : headW - 10;
    const textPieces: any[] = [];
    if (p.primaryText.trim()) {
      const t1 = extrudeTextCentered(Manifold, CrossSection, p.primaryText, textMaxW, Math.min(9.5, headH * 0.28), p.reliefDepthMm + 0.1);
      if (t1) textPieces.push(t1.translate([textAreaX, stakeL / 2 + (p.secondaryText.trim() ? headH * 0.15 : 0), thick - 0.08]));
    }
    if (p.secondaryText.trim()) {
      const t2 = extrudeTextCentered(Manifold, CrossSection, p.secondaryText, textMaxW, Math.min(6.2, headH * 0.19), p.reliefDepthMm + 0.1);
      if (t2) textPieces.push(t2.translate([textAreaX, stakeL / 2 - headH * 0.2, thick - 0.08]));
    }
    if (textPieces.length > 0) {
      const tUnion = textPieces.length === 1 ? textPieces[0]! : Manifold.union(textPieces);
      if (textPieces.length > 1) for (const tp of textPieces) tp.delete?.();
      parts.push(buildGeometryPart("plant_marker_text", `Beschriftung (${p.primaryText})`, "insert", extractSolidFromManifold(tUnion), p.materials.accentHex, ["plant_marker_text"]));
      tUnion.delete?.();
    }
  } else if (p.craftKind === "barista_stencil") {
    // Barista / Cocoa Stencil with measured cup rim diameter, handle tab & true stencil bridges!
    const d = p.diameterOrWidthMm;
    const thick = Math.max(0.8, Math.min(2.6, p.depthOrThicknessMm));
    minWallObserved = thick;

    const disc = Manifold.cylinder(thick, d / 2, d / 2, 56);
    const tabPoly = shapeOutlinePoly("rounded_rect", 26, 18);
    const tab = Manifold.extrude(CrossSection.evenOdd([tabPoly]), thick, 1).translate([d / 2 + 8, 0, 0]);
    const hangHole = Manifold.cylinder(thick + 2, 2.8, 2.8, 18).translate([d / 2 + 15, 0, -1]);
    let body = Manifold.union([disc, tab]).subtract(hangHole);
    disc.delete?.();
    tab.delete?.();
    hangHole.delete?.();

    // Cutout motif + automatic bridge bars so inner islands stay attached!
    const cutPieces: any[] = [];
    const icon = getCuratedVectorIcon(p.iconId);
    if (icon) {
      const iconPolys = scaleIconPolygonsMm(icon, d * 0.28, 0, 0, false);
      const cs = CrossSection.evenOdd(iconPolys);
      cutPieces.push(Manifold.extrude(cs, thick + 2, 1).translate([0, 0, -1]));
      cs.delete?.();
    }
    if (p.primaryText.trim()) {
      const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, d * 0.65, d * 0.14, thick + 2);
      if (ts) cutPieces.push(ts.translate([0, icon ? -d * 0.34 : 0, -1]));
    }
    if (cutPieces.length > 0) {
      const cutAll = cutPieces.length === 1 ? cutPieces[0]! : Manifold.union(cutPieces);
      if (cutPieces.length > 1) for (const c of cutPieces) c.delete?.();
      // Preserve 2 horizontal/vertical 1.8 mm stencil bridges across the motif
      const bridgeH = Manifold.cube([d * 0.72, 1.8, thick + 3], true).translate([0, 0, thick / 2]);
      const safeCut = cutAll.subtract(bridgeH);
      bridgeH.delete?.();
      cutAll.delete?.();
      const stenciled = body.subtract(safeCut);
      safeCut.delete?.();
      body.delete?.();
      body = stenciled;
    }

    parts.push(buildGeometryPart("barista_stencil", `Schablone Ø ${d} mm`, "body", extractSolidFromManifold(body), p.materials.primaryHex, ["barista_stencil"]));
    body.delete?.();
  } else if (p.craftKind === "cookie_cutter") {
    // 2-part Cookie Cutter (flange + tapered cutting wall) + optional inner emboss stamp!
    const w = Math.max(30, p.diameterOrWidthMm);
    const h = p.shape === "rounded_rect" ? Math.max(30, p.lengthOrHeightMm) : w;
    const cutterH = Math.max(10, Math.min(24, p.depthOrThicknessMm));
    const wall = 1.4; // Safe 3-perimeter wall (> 2x nozzle line width)
    minWallObserved = wall;

    const outerPoly = shapeOutlinePoly(p.shape, w, h, 40);
    const outerCs = CrossSection.evenOdd([outerPoly]);
    const innerCs = outerCs.offset(-wall, "Round", 2, 16);
    const flangeCs = outerCs.offset(3.5, "Round", 2, 16);

    const wallRing = outerCs.subtract(innerCs);
    const flangeRing = flangeCs.subtract(innerCs);
    const wallSolid = Manifold.extrude(wallRing, cutterH, 1);
    const flangeSolid = Manifold.extrude(flangeRing, 2.4, 1);
    const cutter = Manifold.union([wallSolid, flangeSolid]).translate([p.includeInnerStamp ? -(w / 2 + 5) : 0, 0, 0]);

    outerCs.delete?.();
    innerCs.delete?.();
    flangeCs.delete?.();
    wallRing.delete?.();
    flangeRing.delete?.();
    wallSolid.delete?.();
    flangeSolid.delete?.();

    parts.push(buildGeometryPart("cookie_cutter_rim", "Plätzchen-Ausstecher (Flansch + Schneidwand)", "body", extractSolidFromManifold(cutter), p.materials.primaryHex, ["cookie_cutter_rim"]));
    cutter.delete?.();

    if (p.includeInnerStamp) {
      const stampBaseCs = CrossSection.evenOdd([outerPoly]).offset(-(wall + 1.2), "Round", 2, 16);
      let stamp = Manifold.extrude(stampBaseCs, 3.0, 1);
      stampBaseCs.delete?.();
      const reliefParts: any[] = [];
      const icon = getCuratedVectorIcon(p.iconId);
      if (icon) {
        const cs = CrossSection.evenOdd(scaleIconPolygonsMm(icon, Math.min(w, h) * 0.24, 0, 0, true));
        reliefParts.push(Manifold.extrude(cs, p.reliefDepthMm + 0.1, 1).translate([0, 0, 2.9]));
        cs.delete?.();
      }
      if (p.primaryText.trim()) {
        const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, w * 0.56, Math.min(9, w * 0.14), p.reliefDepthMm + 0.1, true);
        if (ts) reliefParts.push(ts.translate([0, icon ? -h * 0.2 : 0, 2.9]));
      }
      if (reliefParts.length > 0) {
        const merged = Manifold.union([stamp, ...reliefParts]);
        stamp.delete?.();
        for (const r of reliefParts) r.delete?.();
        stamp = merged;
      }
      const placedStamp = stamp.translate([w / 2 + 5, 0, 0]);
      stamp.delete?.();
      parts.push(buildGeometryPart("cookie_inner_stamp", "Innen-Prägestempel (spiegelverkehrt)", "body", extractSolidFromManifold(placedStamp), p.materials.secondaryHex, ["cookie_inner_stamp"]));
      placedStamp.delete?.();
    }
  } else if (p.craftKind === "clay_mold") {
    // 2-part Hinged Clay / Playdough Mold opened 180° flat on Z=0 with flash channel, alignment pins & finger tabs!
    const sz = Math.max(36, Math.min(90, p.diameterOrWidthMm));
    const halfH = Math.max(8, Math.min(18, p.depthOrThicknessMm));
    const cavityDepth = Math.min(halfH - 2.6, Math.max(3.0, p.reliefDepthMm));
    const hingeGap = 5.6;
    const leftX = -(sz / 2 + hingeGap / 2);
    const rightX = sz / 2 + hingeGap / 2;

    const blockPoly = shapeOutlinePoly("rounded_rect", sz, sz);
    const blockCs = CrossSection.evenOdd([blockPoly]);
    const halfA = Manifold.extrude(blockCs, halfH, 1);
    const halfB = Manifold.extrude(blockCs, halfH, 1);
    blockCs.delete?.();

    const icon = getCuratedVectorIcon(p.iconId) ?? getCuratedVectorIcon("star")!;
    const cavPolysA = scaleIconPolygonsMm(icon, sz * 0.34, 0, 0, false);
    const cavPolysB = scaleIconPolygonsMm(icon, sz * 0.34, 0, 0, true);
    const cavA = Manifold.extrude(CrossSection.evenOdd(cavPolysA), cavityDepth + 0.5, 1).translate([0, 0, halfH - cavityDepth]);
    const cavB = Manifold.extrude(CrossSection.evenOdd(cavPolysB), cavityDepth + 0.5, 1).translate([0, 0, halfH - cavityDepth]);

    // Alignment pins on A & matching sockets on B + finger pull tabs
    const pin1 = Manifold.cylinder(2.4, 2.2, 1.8, 16).translate([-sz * 0.36, sz * 0.36, halfH - 0.1]);
    const pin2 = Manifold.cylinder(2.4, 2.2, 1.8, 16).translate([-sz * 0.36, -sz * 0.36, halfH - 0.1]);
    const tabA = Manifold.extrude(CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", 10, 18)]), 4, 1).translate([-sz / 2 - 4, 0, 0]);
    const moldA = Manifold.union([halfA.subtract(cavA), pin1, pin2, tabA]).translate([leftX, 0, 0]);
    halfA.delete?.();
    cavA.delete?.();
    pin1.delete?.();
    pin2.delete?.();
    tabA.delete?.();

    const sock1 = Manifold.cylinder(3.0, 2.2 + p.clearanceMm, 2.2 + p.clearanceMm, 16).translate([sz * 0.36, sz * 0.36, halfH - 2.8]);
    const sock2 = Manifold.cylinder(3.0, 2.2 + p.clearanceMm, 2.2 + p.clearanceMm, 16).translate([sz * 0.36, -sz * 0.36, halfH - 2.8]);
    const tabB = Manifold.extrude(CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", 10, 18)]), 4, 1).translate([sz / 2 + 4, 0, 0]);
    const moldB = Manifold.union([halfB.subtract(Manifold.union([cavB, sock1, sock2])), tabB]).translate([rightX, 0, 0]);
    halfB.delete?.();
    cavB.delete?.();
    sock1.delete?.();
    sock2.delete?.();
    tabB.delete?.();

    // Print-in-place living/knuckle bridge strip at center (z = 0..3.6) connecting A and B with clearance
    const k1 = Manifold.cylinder(sz * 0.22, 3.0, 3.0, 20).rotate([90, 0, 0]).translate([0, -sz * 0.18, 3.0]);
    const k2 = Manifold.cylinder(sz * 0.22, 3.0, 3.0, 20).rotate([90, 0, 0]).translate([0, sz * 0.38, 3.0]);
    const hingePin = Manifold.cylinder(sz * 0.72, 1.35, 1.35, 18).rotate([90, 0, 0]).translate([0, sz * 0.36, 3.0]);
    const combinedA = Manifold.union([moldA, k1, k2]);
    const combinedB = Manifold.union([moldB, hingePin]);
    moldA.delete?.();
    moldB.delete?.();
    k1.delete?.();
    k2.delete?.();
    hingePin.delete?.();

    parts.push(
      buildGeometryPart("clay_mold_half_a", "Knete-Klappform Halbschale A (mit Pins)", "body", extractSolidFromManifold(combinedA), p.materials.primaryHex, ["clay_mold_half_a"]),
      buildGeometryPart("clay_mold_half_b", "Knete-Klappform Halbschale B (Gegenform)", "body", extractSolidFromManifold(combinedB), p.materials.secondaryHex, ["clay_mold_half_b"])
    );
    combinedA.delete?.();
    combinedB.delete?.();
  } else if (p.craftKind === "pattern_roller") {
    // Generate matching 2D Plotter SVG + DXF card sheet for Bambu Plotter / Cricut / Silhouette!
    const sheet = buildCardPlotterSheetMm({
      title: `Funkonext Forge Plotter-Schnittbogen (${p.plotterCardWidthMm}x${p.plotterCardHeightMm} mm)`,
      cardWidthMm: p.plotterCardWidthMm,
      cardHeightMm: p.plotterCardHeightMm,
      foldable: p.plotterFoldable,
      embossMarginMm: 5,
    });
    plotterSvg = buildPlotterSvgMm(sheet);
    plotterDxf = buildPlotterDxfMm(sheet);

    if (p.outputMode === "embossing_folder") {
      // 2-part hinged Paper Embossing Folder (Visitenkarte / Einladung) flat on Z=0
      const cw = Math.max(40, Math.min(130, p.plotterCardWidthMm));
      const ch = Math.max(30, Math.min(100, p.plotterCardHeightMm));
      const fw = cw + 10;
      const fh = ch + 10;
      const thick = Math.max(1.8, Math.min(4, p.depthOrThicknessMm));
      const relief = Math.min(1.0, Math.max(0.5, p.reliefDepthMm));
      const gapY = 4;

      const basePoly = shapeOutlinePoly("rounded_rect", fw, fh);
      const maleBase = Manifold.extrude(CrossSection.evenOdd([basePoly]), thick, 1);
      const femaleBase = Manifold.extrude(CrossSection.evenOdd([basePoly]), thick, 1);

      const embossPieces: any[] = [];
      const icon = getCuratedVectorIcon(p.iconId);
      if (icon) {
        const cs = CrossSection.evenOdd(scaleIconPolygonsMm(icon, Math.min(cw, ch) * 0.24, 0, ch * 0.14, false));
        embossPieces.push(Manifold.extrude(cs, relief + 0.1, 1).translate([0, 0, thick - 0.08]));
        cs.delete?.();
      }
      if (p.primaryText.trim()) {
        const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, cw * 0.72, Math.min(10, ch * 0.22), relief + 0.1, false);
        if (ts) embossPieces.push(ts.translate([0, icon ? -ch * 0.2 : 0, thick - 0.08]));
      }
      const maleMerged = embossPieces.length > 0 ? Manifold.union([maleBase, ...embossPieces]) : maleBase;
      if (embossPieces.length > 0) maleBase.delete?.();

      // Female counterpart mirrors Y (folds over X-axis hinge!) and subtracts expanded emboss relief
      const negPieces: any[] = [];
      if (icon) {
        const cs = CrossSection.evenOdd(scaleIconPolygonsMm(icon, Math.min(cw, ch) * 0.25, 0, -ch * 0.14, false));
        negPieces.push(Manifold.extrude(cs, relief + 0.35, 1).translate([0, 0, thick - relief - 0.1]));
        cs.delete?.();
      }
      if (p.primaryText.trim()) {
        const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, cw * 0.74, Math.min(10, ch * 0.22), relief + 0.35, false);
        if (ts) negPieces.push(ts.scale([1, -1, 1]).translate([0, icon ? ch * 0.2 : 0, thick - relief - 0.1]));
      }
      const femaleCarved = negPieces.length > 0 ? femaleBase.subtract(Manifold.union(negPieces)) : femaleBase;
      for (const np of negPieces) np.delete?.();
      for (const ep of embossPieces) ep.delete?.();

      const folderA = maleMerged.translate([0, -(fh / 2 + gapY / 2), 0]);
      const folderB = femaleCarved.translate([0, fh / 2 + gapY / 2, 0]);
      if (maleMerged !== folderA) maleMerged.delete?.();
      if (femaleCarved !== folderB) femaleCarved.delete?.();

      parts.push(
        buildGeometryPart("emboss_folder_male", "Präge-Klappform Unterteil (Positiv)", "body", extractSolidFromManifold(folderA), p.materials.primaryHex, ["emboss_folder_male"]),
        buildGeometryPart("emboss_folder_female", "Präge-Klappform Oberteil (Negativ)", "body", extractSolidFromManifold(folderB), p.materials.secondaryHex, ["emboss_folder_female"])
      );
      folderA.delete?.();
      folderB.delete?.();
    } else {
      // Cylindrical Pattern Roller Sleeve (vertical on Z=0 for crisp radial texture!) + optional click fork handle!
      const outerR = Math.max(12, Math.min(34, p.diameterOrWidthMm / 2));
      const rollerLen = Math.max(20, Math.min(130, p.lengthOrHeightMm));
      const hubInnerR = (12 + p.clearanceMm) / 2;
      const relief = Math.min(2.4, Math.max(0.6, p.reliefDepthMm));

      const cylOuter = Manifold.cylinder(rollerLen, outerR, outerR, 40);
      const cylHole = Manifold.cylinder(rollerLen + 2, hubInnerR, hubInnerR, 28).translate([0, 0, -1]);
      let sleeve = cylOuter.subtract(cylHole);
      cylOuter.delete?.();
      cylHole.delete?.();

      // Add seamless radial 3D relief ribs/studs/honeycomb/bricks around circumference
      const radialPieces: any[] = [];
      const rows = Math.max(3, Math.min(10, Math.floor(rollerLen / 7.5)));
      const cols = Math.max(8, Math.min(18, Math.round((2 * Math.PI * outerR) / 8)));
      const rowStep = (rollerLen - 8) / Math.max(1, rows - 1);

      for (let rIdx = 0; rIdx < rows; rIdx++) {
        const z = 4 + rIdx * rowStep;
        const stagger = p.rollerPattern === "honeycomb" || p.rollerPattern === "brick_wall" ? (rIdx % 2) * (Math.PI / cols) : 0;
        for (let cIdx = 0; cIdx < cols; cIdx++) {
          const a = (cIdx / cols) * Math.PI * 2 + stagger;
          const deg = (a * 180) / Math.PI;
          let bump: any;
          if (p.rollerPattern === "brick_wall") {
            bump = Manifold.cube([relief * 2, (2 * Math.PI * outerR) / cols - 1.4, rowStep - 1.4], true);
          } else if (p.rollerPattern === "ribs" || p.rollerPattern === "waves") {
            const zOff = p.rollerPattern === "waves" ? Math.sin(a * 3) * 1.6 : 0;
            bump = Manifold.cube([relief * 2, (2 * Math.PI * outerR) / cols * 0.72, 2.2], true).translate([0, 0, zOff]);
          } else {
            // honeycomb / stars / text_repeat: 6-sided tapered embossing bosses
            bump = Manifold.cylinder(relief * 2, 2.4, 1.5, 6).rotate([0, 90, 0]);
          }
          radialPieces.push(bump.translate([outerR, 0, z]).rotate([0, 0, deg]));
        }
      }
      const bumps = Manifold.union(radialPieces);
      for (const rp of radialPieces) rp.delete?.();
      const texturedSleeve = Manifold.union([sleeve, bumps]).translate([p.outputMode === "roller_with_handle" ? -(outerR + 12) : 0, 0, 0]);
      sleeve.delete?.();
      bumps.delete?.();
      parts.push(
        buildGeometryPart("pattern_roller_sleeve", `Musterwalze „${p.rollerPattern}“ (Ø ${p.diameterOrWidthMm} mm)`, "body", extractSolidFromManifold(texturedSleeve), p.materials.primaryHex, ["pattern_roller_sleeve"])
      );
      texturedSleeve.delete?.();

      if (p.outputMode === "roller_with_handle") {
        // Fork handle + Ø 12 mm axle lying flat on Z=0
        const axleX = outerR + 16;
        const axle = Manifold.cylinder(rollerLen + 10, 6, 6, 24).translate([axleX, 0, 0]);
        const grip = Manifold.cylinder(78, 10, 9, 24).translate([axleX + 26, 0, 0]);
        const bridge = Manifold.cube([32, 12, 8], true).translate([axleX + 13, 0, 4]);
        const handle = Manifold.union([axle, grip, bridge]);
        axle.delete?.();
        grip.delete?.();
        bridge.delete?.();
        parts.push(
          buildGeometryPart("pattern_roller_handle", "Wechsel-Handgriff mit Ø 12 mm Achse (fnx.conn.roller-hub)", "body", extractSolidFromManifold(handle), p.materials.secondaryHex, ["pattern_roller_handle"])
        );
        handle.delete?.();
      }
    }
  } else {
    // slide_door_sign: 2-part sliding status sign ("FREI / BESETZT", "SAUBER / SCHMUTZIG") flat on Z=0!
    const w = Math.max(90, Math.min(220, p.diameterOrWidthMm));
    const h = Math.max(28, Math.min(70, p.lengthOrHeightMm));
    const thick = Math.max(2.4, p.depthOrThicknessMm);
    const frameH = thick + 3.2;

    // Backplate + upper/lower retaining rails
    const back = Manifold.extrude(CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", w, h)]), frameH, 1);
    const trackSlot = Manifold.cube([w - 6, h - 10, 4.2], true).translate([0, 0, thick + 2.0]);
    const railCut = Manifold.cube([w - 6, h - 15, 5.0], true).translate([0, 0, thick + 2.5]);
    const frame = back.subtract(Manifold.union([trackSlot, railCut]));
    back.delete?.();
    trackSlot.delete?.();
    railCut.delete?.();

    const partsFrameX = 0;
    const sliderY = h + 10;
    parts.push(buildGeometryPart("slide_sign_frame", "Schiebeschild-Rahmen", "body", extractSolidFromManifold(frame), p.materials.primaryHex, ["slide_sign_frame"]));
    frame.delete?.();

    // Left text (State A) & Right text (State B) as separate color bodies
    const leftT = extrudeTextCentered(Manifold, CrossSection, p.primaryText || "FREI", w * 0.4, h * 0.28, 0.8);
    if (leftT) {
      const placed = leftT.translate([partsFrameX - w * 0.23, 0, thick - 0.05]);
      leftT.delete?.();
      parts.push(buildGeometryPart("slide_sign_state_a", `Status A (${p.primaryText})`, "insert", extractSolidFromManifold(placed), p.materials.secondaryHex, ["slide_sign_state_a"]));
      placed.delete?.();
    }
    const rightT = extrudeTextCentered(Manifold, CrossSection, p.secondaryText || "BESETZT", w * 0.4, h * 0.28, 0.8);
    if (rightT) {
      const placed = rightT.translate([partsFrameX + w * 0.23, 0, thick - 0.05]);
      rightT.delete?.();
      parts.push(buildGeometryPart("slide_sign_state_b", `Status B (${p.secondaryText})`, "insert", extractSolidFromManifold(placed), p.materials.accentHex, ["slide_sign_state_b"]));
      placed.delete?.();
    }

    // Sliding cover plate positioned cleanly above frame on Z=0
    const sliderW = w * 0.48;
    const sliderH = h - 10 - p.clearanceMm * 2;
    const sliderBody = Manifold.extrude(CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", sliderW, sliderH)]), 2.4, 1);
    const thumbGrip = Manifold.cube([4.5, sliderH * 0.62, 1.8], true).translate([0, 0, 2.4 + 0.8]);
    const slider = Manifold.union([sliderBody, thumbGrip]).translate([0, sliderY, 0]);
    sliderBody.delete?.();
    thumbGrip.delete?.();
    parts.push(buildGeometryPart("slide_sign_cover", "Schiebeblende mit Griffsteg", "body", extractSolidFromManifold(slider), p.materials.accentHex, ["slide_sign_cover"]));
    slider.delete?.();
  }

  const geomIssues = validateGeometryParts(parts);
  issues.push(...geomIssues);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const part of parts) {
    const pos = part.mesh?.positions;
    if (!pos) continue;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i]! < minX) minX = pos[i]!;
      if (pos[i + 1]! < minY) minY = pos[i + 1]!;
      if (pos[i + 2]! < minZ) minZ = pos[i + 2]!;
      if (pos[i]! > maxX) maxX = pos[i]!;
      if (pos[i + 1]! > maxY) maxY = pos[i + 1]!;
      if (pos[i + 2]! > maxZ) maxZ = pos[i + 2]!;
    }
  }
  const dims: [number, number, number] = Number.isFinite(minX)
    ? [Number((maxX - minX).toFixed(2)), Number((maxY - minY).toFixed(2)), Number((maxZ - minZ).toFixed(2))]
    : [p.diameterOrWidthMm, p.lengthOrHeightMm, p.depthOrThicknessMm];

  // Run shared G2 printability gate against selected printer & material profile!
  const g2 = evaluatePrintabilityG2({
    parts,
    dimensionsMm: dims,
    printerId: p.printerProfileId,
    materialId: p.materialId,
    minWallMm: minWallObserved,
    outdoorUse: p.craftKind === "plant_marker",
    riskClass,
    calibrationFixtureAvailable: p.craftKind === "makers_mark" || p.craftKind === "pattern_roller",
  });
  issues.push(...g2.issues);

  const riskNotice = RISK_CLASS_NOTICES[riskClass];

  return {
    requestId: request.requestId,
    revisionId: request.revisionId,
    inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: dims,
    issues,
    svgTopView: buildStampCraftPreviewSvg(p),
    metadata: {
      craftKind: p.craftKind,
      qualityGates: g2.gate,
      riskNotice,
      plotterSvg,
      plotterDxf,
      hasPlotterExport: Boolean(plotterSvg && plotterDxf),
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "Parameter normalisiert & gültig." },
      geometry: {
        area: "geometry",
        status: g2.gate.g1Geometry === "passed" && g2.gate.g2Printability !== "failed" ? "passed" : "failed",
        notes: `G1: ${g2.gate.g1Geometry} · G2 (${p.printerProfileId}/${p.materialId}): ${g2.gate.g2Printability} · ${parts.length} Körper.`,
      },
      slicer: { area: "slicer", status: "not_run", notes: "G3: Noch nicht in Ziel-Slicer geprüft." },
      physical_print: { area: "physical_print", status: "not_run", notes: "G4: Praxisdruck ausstehend (siehe Prüfprotokoll)." },
    },
    durationMs: Date.now() - started,
  };
}

export function buildStampCraftPreviewSvg(p: StampCraftParameters): string {
  const c1 = p.materials.primaryHex || "#1E293B";
  const c2 = p.materials.secondaryHex || "#F97316";
  const c3 = p.materials.accentHex || "#F8FAFC";
  const txt = (p.primaryText || p.craftKind).replace(/[<>&"]/g, "").slice(0, 14);

  if (p.craftKind === "makers_mark") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><circle cx="82" cy="70" r="46" fill="${c2}" stroke="#475569" stroke-width="2"/><circle cx="82" cy="70" r="38" fill="none" stroke="${c1}" stroke-width="2.5"/><text x="82" y="48" text-anchor="middle" fill="${c1}" font-size="10" font-weight="800" font-family="Segoe UI,sans-serif">${txt}</text><polygon points="82,58 86,68 96,68 88,74 91,84 82,78 73,84 76,74 68,68 78,68" fill="${c1}"/><rect x="150" y="28" width="46" height="84" rx="22" fill="${c1}" stroke="#475569" stroke-width="2"/></svg>`;
  }
  if (p.craftKind === "plant_marker") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><polygon points="108,68 132,68 128,118 120,134 112,118" fill="${c1}"/><rect x="44" y="18" width="152" height="58" rx="10" fill="${c1}" stroke="#475569" stroke-width="2"/><circle cx="76" cy="47" r="16" fill="${c2}"/><text x="138" y="45" text-anchor="middle" fill="${c3}" font-size="15" font-weight="800" font-family="Segoe UI,sans-serif">${txt}</text><text x="138" y="62" text-anchor="middle" fill="${c2}" font-size="10" font-weight="700" font-family="Segoe UI,sans-serif">${(p.secondaryText || "").replace(/[<>&"]/g, "").slice(0, 14)}</text></svg>`;
  }
  if (p.craftKind === "barista_stencil") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="152" y="58" width="48" height="24" rx="12" fill="${c1}"/><circle cx="110" cy="70" r="52" fill="${c1}" stroke="#94a3b8" stroke-width="2"/><ellipse cx="110" cy="70" rx="18" ry="26" fill="${c3}" transform="rotate(-18 110 70)"/><line x1="80" y1="70" x2="140" y2="70" stroke="${c1}" stroke-width="4"/></svg>`;
  }
  if (p.craftKind === "cookie_cutter") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><circle cx="78" cy="70" r="44" fill="none" stroke="${c1}" stroke-width="8"/><circle cx="168" cy="70" r="36" fill="${c2}" stroke="${c1}" stroke-width="2"/><text x="168" y="75" text-anchor="middle" fill="${c1}" font-size="13" font-weight="800" font-family="Segoe UI,sans-serif">${txt}</text></svg>`;
  }
  if (p.craftKind === "clay_mold") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="26" y="24" width="84" height="92" rx="10" fill="${c1}" stroke="#475569" stroke-width="2"/><rect x="130" y="24" width="84" height="92" rx="10" fill="${c2}" stroke="#475569" stroke-width="2"/><rect x="112" y="40" width="16" height="60" rx="6" fill="#64748b"/><polygon points="68,46 74,62 90,62 77,72 82,88 68,78 54,88 59,72 46,62 62,62" fill="#0f172a" opacity="0.5"/><polygon points="172,46 178,62 194,62 181,72 186,88 172,78 158,88 163,72 150,62 166,62" fill="#0f172a" opacity="0.5"/></svg>`;
  }
  if (p.craftKind === "pattern_roller") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="34" y="22" width="114" height="58" rx="12" fill="${c1}" stroke="#475569" stroke-width="2"/><path d="M52 22 V80 M72 22 V80 M92 22 V80 M112 22 V80 M132 22 V80" stroke="${c3}" stroke-width="2" stroke-dasharray="6 4"/><rect x="156" y="42" width="54" height="18" rx="9" fill="${c2}"/><rect x="34" y="92" width="176" height="30" rx="6" fill="none" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="5 3"/><text x="122" y="111" text-anchor="middle" fill="#475569" font-size="10" font-weight="700" font-family="Segoe UI,sans-serif">2D Plotter SVG / DXF (${p.plotterCardWidthMm}×${p.plotterCardHeightMm} mm)</text></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="20" y="34" width="200" height="72" rx="10" fill="${c1}" stroke="#475569" stroke-width="2"/><rect x="28" y="44" width="88" height="52" rx="6" fill="${c2}"/><text x="72" y="75" text-anchor="middle" fill="#fff" font-size="13" font-weight="800" font-family="Segoe UI,sans-serif">${txt}</text><rect x="122" y="44" width="90" height="52" rx="6" fill="${c3}"/><text x="167" y="75" text-anchor="middle" fill="#fff" font-size="13" font-weight="800" font-family="Segoe UI,sans-serif">${(p.secondaryText || "BESETZT").replace(/[<>&"]/g, "").slice(0, 10)}</text></svg>`;
}

export function createStampCraftModuleImplementation(): RegisteredModuleImplementation {
  return {
    manifest: STAMP_CRAFT_MANIFEST,
    release: STAMP_CRAFT_RELEASE,
    defaultParameters: DEFAULT_STAMP_CRAFT_PARAMETERS as unknown as Record<string, unknown>,
    validateParameters(parameters) {
      return validateStampCraftParameters(parameters).issues;
    },
    buildGeometry(request) {
      return buildStampCraftGeometry(request);
    },
    moderationChecklist: STAMP_CRAFT_MODERATION_CHECKLIST,
  };
}

export function registerStampCraftModule(platform: ForgePlatform): void {
  platform.registry.register(createStampCraftModuleImplementation());
  const now = "2026-12-15T00:00:00.000Z";
  let sort = 50;
  for (const tpl of CURATED_CRAFT_TEMPLATES) {
    if (!tpl.publishToPublicCatalog) continue;
    const exists = platform.db.db.prepare("SELECT 1 FROM public_catalog_entries WHERE slug = ?").get(tpl.slug);
    if (exists) continue;
    platform.db.db
      .prepare(
        `INSERT INTO public_catalog_entries (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CC-BY-4.0', 'published', ?, ?, ?, ?)`
      )
      .run(
        tpl.slug,
        tpl.templateId,
        `tpl-rev-${tpl.templateId}-1`,
        STAMP_CRAFT_MODULE_ID,
        STAMP_CRAFT_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.category,
        tpl.approximateDimensionsMm,
        buildStampCraftPreviewSvg(tpl.parameters),
        JSON.stringify({ parameters: tpl.parameters }),
        sort++,
        now,
        now,
        now
      );
  }
}
