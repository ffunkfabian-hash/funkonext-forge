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
  normalizeHex,
  CORE_CONTRACT_VERSION,
  RISK_CLASS_NOTICES,
  STAMP_CRAFT_KIND_PARAMETER_BOUNDS,
  STAMP_CRAFT_PARAMETER_BOUNDS,
  clampToBounds,
  craftFlatKind,
  flatMarkingDepthMm,
  readFlatMarking,
  reportFlatMarkingColor,
  computeInputDigest,
  DEFAULT_PRINTER_PROFILE_ID,
  resolvePrinterProfileId,
  evaluatePrintabilityG2,
  mmText,
  readNum,
  reportClampedParameters,
  reportUnreadableParameters,
} from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildArcTextPolygonsMm,
  buildCardPlotterSheetMm,
  buildGeometryPart,
  buildPlotterDxfMm,
  buildPlotterSvgMm,
  buildTextContoursMm,
  reportMissingGlyphs,
  extractSolidFromManifold,
  sinkMarking,
  withManifoldScope,
  type ManifoldWasm,
  getCuratedVectorIcon,
  scaleIconPolygonsMm,
  scaleSafeSvgPolygonsMm,
  validateGeometryParts,
  withTextFont,
} from "@funkonext/geometry";

export const STAMP_CRAFT_MODULE_ID = "stamp-craft" as const;
export const STAMP_CRAFT_MODULE_VERSION = "1.1.0" as const;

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
  /** Without relief, see `craftFlatKind`. */
  flatMarking?: true;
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
  /** Optional user-uploaded safe vector SVG logo (takes precedence over iconId with thin-line check) */
  customSvg?: string;
  customSvgName?: string;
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
  printerProfileId: DEFAULT_PRINTER_PROFILE_ID,
  materialId: "PLA",
  shape: "circle",
  diameterOrWidthMm: 42,
  lengthOrHeightMm: 42,
  depthOrThicknessMm: 6.2,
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
    approximateDimensionsMm: "91 × 42 × 56,4 mm (2 Teile)",
    riskClass: "general",
    publishToPublicCatalog: true,
    parameters: { ...BASE_PARAMS },
  },
  {
    templateId: "craft-makers-mark-hex",
    slug: "makers-mark-stempel-hexagon",
    title: "Maker's Mark – Hexagon-Stempelkopf (Wechselkopf)",
    summary:
      "Sechseckiger Stempelkopf mit derselben Wechselkupplung – einfach auf deinen vorhandenen Griff aufstecken.",
    useCase: "Werkstatt-Signatur, Keramik-Bodenstempel & DIY-Label",
    category: "Stempel & Maker's Mark",
    approximateDimensionsMm: "44 × 38,1 × 8,2 mm",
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
    approximateDimensionsMm: "58 × 95 × 3,8 mm",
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
    approximateDimensionsMm: "54 × 85 × 3,5 mm",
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
    approximateDimensionsMm: "60 × 107 × 3,8 mm",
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
    approximateDimensionsMm: "116 × 95 × 1,2 mm + Griff",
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
    approximateDimensionsMm: "141 × 63,1 × 14 mm (2 Teile)",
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
    title: "Knete-Pressform (2-teilig mit 4 Zentrierpins & Austriebsrille)",
    summary:
      "Passgenaue 2-Halbschalen-Pressform mit 4 konischen Zentrierpins, angefasten Buchsen, umlaufender Austriebsrille & Greiflaschen für saubere 3D-Knetfiguren.",
    useCase: "Knete, Modelliermasse, Salzteig & Kreativ-Basteln",
    category: "Plätzchen- & Knetformen",
    approximateDimensionsMm: "130 × 52 × 15,1 mm (2 Halbschalen)",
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
      "Modulare Wechselwalze (Ø 34 mm) mit nahtlosem Wabenrelief + Klick-Handgriff + passender 2D-Visitenkarten-Schnittbogen.",
    useCase: "Knete, Ton, Keksteig, Modellbau-Texturen & Papierprägung (mit Plotter-Workflow)",
    category: "Muster- & Strukturwalzen",
    approximateDimensionsMm: "123,4 × 36,8 × 78 mm + Griff",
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
    title: "Papier-Prägeform (Visitenkarte + Plotter SVG/DXF)",
    summary:
      "2-teilige Trockenprägeform (85 × 55 mm) mit 2 Eck-Zentrierpins + exakt passendem 2D-Plotter-Schnittbogen (SVG & DXF) – erst plotten, dann blindprägen!",
    useCase: "Visitenkarten, Einladungen & Geschenkanhänger (Schneideplotter wie Cricut oder Silhouette)",
    category: "Muster- & Strukturwalzen",
    approximateDimensionsMm: "95 × 134 × 4,1 mm (2 Platten)",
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
    approximateDimensionsMm: "136 × 90,4 × 7,2 mm (2 Teile)",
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
  releaseId: "stamp-craft-1.1.0-r1",
  moduleId: STAMP_CRAFT_MODULE_ID,
  moduleVersion: STAMP_CRAFT_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-stamp-craft-1.1.0-cc0icons-arctext-plotter").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: { "manifold-3d": "4.0.0", "opentype.js": "2.0.2", "dejavu-fonts-ttf": "2.37.3" },
  qualityProfiles: {
    preview: { circularSegments: 24, curveToleranceMm: 0.25 },
    standard: { circularSegments: 36, curveToleranceMm: 0.12 },
    export: { circularSegments: 48, curveToleranceMm: 0.06 },
  },
  enabled: true,
  publishedAt: "2026-12-17T00:00:00.000Z",
};

export const STAMP_CRAFT_MODERATION_CHECKLIST = [
  { id: "craft-risk-notice", label: "Risikohinweis (Lebensmittel / Kleinteile / Nicht-Norm) ist korrekt zugeordnet", required: true },
  { id: "craft-ip-clean", label: "Keine geschützten Fremdmarken oder ungeprüften Norm-Symbole im Motiv", required: true },
  { id: "craft-g1-g2", label: "Geometrie und Bauraum wurden für den gewählten Drucker geprüft", required: true },
];

type CraftSizeBounds = Partial<Record<keyof typeof STAMP_CRAFT_PARAMETER_BOUNDS, { min: number; max: number }>>;

/** Bounds of the sizes this product actually uses; unused fields are left out, so they are never reported. */
function craftKindBounds(p: StampCraftParameters): CraftSizeBounds {
  if (p.craftKind === "makers_mark" && (p.outputMode === "coupling_test" || p.outputMode === "handle_only")) return {};
  const variant = p.craftKind === "pattern_roller" && p.outputMode === "embossing_folder" ? "embossing_folder" : p.craftKind;
  const bounds: CraftSizeBounds = { ...STAMP_CRAFT_KIND_PARAMETER_BOUNDS[variant] };
  if (p.craftKind === "cookie_cutter" && p.shape !== "rounded_rect") delete bounds.lengthOrHeightMm;
  if (p.craftKind === "clay_mold") {
    const { depthOrThicknessMm: depth, reliefDepthMm: relief } = STAMP_CRAFT_KIND_PARAMETER_BOUNDS.clay_mold;
    const half = clampToBounds(p.depthOrThicknessMm, depth.min, depth);
    bounds.reliefDepthMm = { min: relief.min, max: Math.min(relief.max, half - 2.6) }; // the floor below the motif
  }
  return bounds;
}

const STAMP_SHAPE_LABELS: Record<CraftShape, string> = { circle: "Kreis", rounded_rect: "Rechteck", hexagon: "Sechseck", heart: "Herz" };
/** The handle's D-shaped spigot and the wall that has to remain around its socket in the stamp head. */
const STAMP_SPIGOT_DIAMETER_MM = 14;
const STAMP_SPIGOT_FLAT_MM = 5.5;
const STAMP_SOCKET_WALL_MM = 1.2;

function dShapePoly(diameterMm: number, flatOffsetMm: number): Array<[number, number]> {
  const r = diameterMm / 2;
  return Array.from({ length: 28 }, (_, i): [number, number] => {
    const a = (i / 28) * Math.PI * 2;
    return [Math.cos(a) * r, Math.min(flatOffsetMm, Math.sin(a) * r)];
  });
}

/** True when the socket for the handle keeps its wall everywhere inside the outline of the stamp head. */
function stampSocketFits(shape: CraftShape, w: number, h: number, clearanceMm: number): boolean {
  const outline = shapeOutlinePoly(shape, w, h);
  return dShapePoly(STAMP_SPIGOT_DIAMETER_MM + clearanceMm, STAMP_SPIGOT_FLAT_MM + clearanceMm / 2).every(([x, y]) => {
    let inside = false;
    let distance = Infinity;
    for (let i = 0; i < outline.length; i++) {
      const [ax, ay] = outline[i]!;
      const [bx, by] = outline[(i + 1) % outline.length]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2)) : 0;
      distance = Math.min(distance, Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y));
    }
    return inside && distance >= STAMP_SOCKET_WALL_MM;
  });
}

/** Smallest size in whole millimetres that still holds the handle socket. */
function minimumStampSizeMm(shape: CraftShape, clearanceMm: number): number {
  let size = STAMP_CRAFT_PARAMETER_BOUNDS.diameterOrWidthMm.min;
  while (size < 80 && !stampSocketFits(shape, size, size, clearanceMm)) size++;
  return size;
}

/** The text fields that end up on this product. */
function printedTextFields(p: StampCraftParameters): Array<"primaryText" | "secondaryText"> {
  switch (p.craftKind) {
    case "makers_mark":
      return p.flatMarking || p.outputMode === "coupling_test" || p.outputMode === "handle_only" ? [] : ["primaryText", "secondaryText"];
    case "cookie_cutter":
      return p.includeInnerStamp && !p.flatMarking ? ["primaryText"] : [];
    case "pattern_roller":
      return p.outputMode === "embossing_folder" ? ["primaryText"] : [];
    case "barista_stencil":
      return ["primaryText"];
    case "clay_mold":
      return [];
    default:
      return ["primaryText", "secondaryText"];
  }
}

/** Products with a choice of output, the default first; all others are always built complete. */
const OUTPUT_MODES: Partial<Record<CraftKind, string[]>> = {
  makers_mark: ["complete", "head_only", "handle_only", "coupling_test"],
  pattern_roller: ["roller_with_handle", "sleeve_only", "embossing_folder"],
};

export function normalizeStampCraftParameters(raw: Record<string, unknown>): StampCraftParameters {
  const d = BASE_PARAMS;
  const mat = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;
  const kinds: CraftKind[] = ["makers_mark", "plant_marker", "barista_stencil", "cookie_cutter", "clay_mold", "pattern_roller", "slide_door_sign"];
  const shapes: CraftShape[] = ["circle", "rounded_rect", "hexagon", "heart"];
  const patterns: RollerPattern[] = ["honeycomb", "brick_wall", "waves", "stars", "ribs", "text_repeat"];
  const mats: MaterialId[] = ["PLA", "PETG", "TPU_95A", "ASA"];

  const p: StampCraftParameters = {
    craftKind: (kinds.includes(String(raw.craftKind) as CraftKind) ? String(raw.craftKind) : d.craftKind) as CraftKind,
    printerProfileId: resolvePrinterProfileId(raw.printerProfileId),
    materialId: (mats.includes(String(raw.materialId) as MaterialId) ? String(raw.materialId) : d.materialId) as MaterialId,
    shape: (shapes.includes(String(raw.shape) as CraftShape) ? String(raw.shape) : d.shape) as CraftShape,
    diameterOrWidthMm: clampToBounds(raw.diameterOrWidthMm, d.diameterOrWidthMm, STAMP_CRAFT_PARAMETER_BOUNDS.diameterOrWidthMm),
    lengthOrHeightMm: clampToBounds(raw.lengthOrHeightMm, d.lengthOrHeightMm, STAMP_CRAFT_PARAMETER_BOUNDS.lengthOrHeightMm),
    depthOrThicknessMm: clampToBounds(raw.depthOrThicknessMm, d.depthOrThicknessMm, STAMP_CRAFT_PARAMETER_BOUNDS.depthOrThicknessMm),
    reliefDepthMm: clampToBounds(raw.reliefDepthMm, d.reliefDepthMm, STAMP_CRAFT_PARAMETER_BOUNDS.reliefDepthMm),
    clearanceMm: clampToBounds(raw.clearanceMm, d.clearanceMm, STAMP_CRAFT_PARAMETER_BOUNDS.clearanceMm),
    outputMode: d.outputMode,
    previewImpression: Boolean(raw.previewImpression),
    primaryText: typeof raw.primaryText === "string" ? raw.primaryText.slice(0, 32) : d.primaryText,
    secondaryText: typeof raw.secondaryText === "string" ? raw.secondaryText.slice(0, 32) : d.secondaryText,
    iconId: typeof raw.iconId === "string" ? raw.iconId : d.iconId,
    ...(typeof raw.customSvg === "string" && raw.customSvg.trim().length > 0
      ? {
          customSvg: raw.customSvg.trim().slice(0, 120_500),
          customSvgName:
            typeof raw.customSvgName === "string" && raw.customSvgName.trim().length > 0
              ? raw.customSvgName.trim().slice(0, 80)
              : "eigenes-logo.svg",
        }
      : {}),
    rollerPattern: (patterns.includes(String(raw.rollerPattern) as RollerPattern) ? String(raw.rollerPattern) : d.rollerPattern) as RollerPattern,
    stakeLengthMm: clampToBounds(raw.stakeLengthMm, d.stakeLengthMm, STAMP_CRAFT_PARAMETER_BOUNDS.stakeLengthMm),
    includeInnerStamp: typeof raw.includeInnerStamp === "boolean" ? raw.includeInnerStamp : d.includeInnerStamp,
    plotterCardWidthMm: clampToBounds(raw.plotterCardWidthMm, d.plotterCardWidthMm, STAMP_CRAFT_PARAMETER_BOUNDS.plotterCardWidthMm),
    plotterCardHeightMm: clampToBounds(raw.plotterCardHeightMm, d.plotterCardHeightMm, STAMP_CRAFT_PARAMETER_BOUNDS.plotterCardHeightMm),
    plotterFoldable: Boolean(raw.plotterFoldable),
    materials: {
      primaryHex: normalizeHex(mat.primaryHex, d.materials.primaryHex),
      secondaryHex: normalizeHex(mat.secondaryHex, d.materials.secondaryHex),
      accentHex: normalizeHex(mat.accentHex, d.materials.accentHex),
    },
  };
  // Each product has its own output modes; one left over from another product would drop the handle or leave nothing to build
  const modes = OUTPUT_MODES[p.craftKind];
  if (modes) p.outputMode = modes.find((mode) => mode === String(raw.outputMode).trim()) ?? modes[0]!;
  if (craftFlatKind(p.craftKind, p.outputMode)) Object.assign(p, readFlatMarking(raw));
  if (p.flatMarking) p.previewImpression = false; // a smooth face leaves no impression
  for (const [key, bounds] of Object.entries(craftKindBounds(p)) as Array<[keyof CraftSizeBounds, { min: number; max: number }]>) {
    p[key] = clampToBounds(p[key], bounds.min, bounds);
  }
  return p;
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
  // Range checks look at the entered value: the geometry is built from the clamped one, so nothing passes silently.
  const entered = { ...p };
  for (const key of Object.keys(STAMP_CRAFT_PARAMETER_BOUNDS) as Array<keyof typeof STAMP_CRAFT_PARAMETER_BOUNDS>) {
    entered[key] = readNum(raw[key]) ?? p[key];
  }
  issues.push(...reportUnreadableParameters(raw, p, STAMP_CRAFT_PARAMETER_BOUNDS, "CRAFT.PARAMETER_UNREADABLE"));

  if (entered.diameterOrWidthMm < 16 || entered.diameterOrWidthMm > 280) {
    issues.push({
      code: "CRAFT.SIZE_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/diameterOrWidthMm"],
      messageKey: "Durchmesser / Breite muss zwischen 16 mm und 280 mm liegen.",
    });
  }
  if (entered.lengthOrHeightMm < 16 || entered.lengthOrHeightMm > 260) {
    issues.push({
      code: "CRAFT.HEIGHT_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/lengthOrHeightMm"],
      messageKey: "Höhe / Länge muss zwischen 16 mm und 260 mm liegen.",
    });
  }
  if (entered.depthOrThicknessMm < 0.8 || entered.depthOrThicknessMm > 35) {
    issues.push({
      code: "CRAFT.THICKNESS_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/depthOrThicknessMm"],
      messageKey: "Stärke / Tiefe muss zwischen 0,8 mm und 35 mm liegen.",
    });
  }
  if (entered.reliefDepthMm < 0.4 || entered.reliefDepthMm > 10) {
    issues.push({
      code: "CRAFT.RELIEF_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/reliefDepthMm"],
      messageKey: "Relieftiefe muss zwischen 0,4 mm und 10 mm liegen.",
    });
  }
  if (entered.clearanceMm < 0.1 || entered.clearanceMm > 0.9) {
    issues.push({
      code: "CRAFT.CLEARANCE_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/clearanceMm"],
      messageKey: "Passungsspiel muss zwischen 0,10 mm und 0,90 mm liegen.",
    });
  }

  // Inside the general range each product has its own limits; what was limited is reported
  const limited: Record<string, unknown> = {};
  const kindBounds = craftKindBounds(p) as Record<string, { min: number; max: number }>;
  for (const key of Object.keys(kindBounds) as Array<keyof typeof STAMP_CRAFT_PARAMETER_BOUNDS>) {
    const general = STAMP_CRAFT_PARAMETER_BOUNDS[key];
    if (entered[key] >= general.min && entered[key] <= general.max && readNum(raw[key]) !== null) limited[key] = entered[key];
  }
  issues.push(...reportClampedParameters(limited, p, kindBounds, "CRAFT.PARAMETER_CLAMPED"));

  const hasSocket = p.craftKind === "makers_mark" && !p.previewImpression && (p.outputMode === "complete" || p.outputMode === "head_only");
  const headH = p.shape === "rounded_rect" ? p.lengthOrHeightMm : p.diameterOrWidthMm;
  if (hasSocket && !stampSocketFits(p.shape, p.diameterOrWidthMm, headH, p.clearanceMm)) {
    const min = minimumStampSizeMm(p.shape, p.clearanceMm);
    issues.push({
      code: "CRAFT.STAMP_TOO_SMALL",
      severity: "blocker",
      fieldPaths: p.shape === "rounded_rect" ? ["/parameters/diameterOrWidthMm", "/parameters/lengthOrHeightMm"] : ["/parameters/diameterOrWidthMm"],
      messageKey: `Der Stempel ist zu klein für die Griffaufnahme. Die Form „${STAMP_SHAPE_LABELS[p.shape]}“ braucht mindestens ${min} mm${p.shape === "rounded_rect" ? " in Breite und Höhe" : ""}.`,
      messageParams: { minMm: min },
    });
  }
  for (const field of printedTextFields(p)) reportMissingGlyphs(issues, p[field], `/parameters/${field}`);

  return { valid: !issues.some((i) => i.severity === "blocker" && i.code !== "CORE.FONT_MISSING_GLYPHS"), params: p, issues };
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

/**
 * Shrinks a relief towards the centre in 5 % steps until it stays inside `allowed`, then clips it as a last guarantee.
 * Adds a hint when the size changed.
 */
function fitReliefInside(relief: any, allowed: any, issues: StructuredIssue[]): any {
  const reliefVolume = relief.volume();
  let scale = 1;
  for (let k = 0; k < 24; k++) {
    if (relief.subtract(allowed).volume() <= reliefVolume * 1e-4) break;
    relief = relief.scale([0.95, 0.95, 1]);
    scale *= 0.95;
  }
  if (scale < 0.999) {
    issues.push({
      code: "CRAFT.MOTIF_SCALED_TO_FIT",
      severity: "info",
      fieldPaths: ["/parameters/iconId", "/parameters/primaryText"],
      messageKey: `Motiv und Text wurden auf ${Math.round(scale * 100)} % verkleinert, damit sie auf die Stempelfläche passen.`,
      messageParams: { scalePercent: Math.round(scale * 100) },
      suggestedAction: "Für ein größeres Motiv eine breitere Form oder einen kürzeren Text wählen.",
    });
  }
  return relief.intersect(allowed);
}

/** Width of the bars that hold inner islands of a stencil, e.g. the eyes of a face or the inside of an "O". */
const STENCIL_BRIDGE_MM = 1.4;

/** Above this, a stencil would consist of bars instead of a motif. */
const STENCIL_MAX_ISLANDS = 150;

/**
 * Connects every loose island of a stencil to the sheet with a short straight bar, so nothing falls out.
 * Blocks the export when islands remain.
 */
function bridgeStencilIslands(CrossSection: any, sheet: any, issues: StructuredIssue[]): any {
  const reach = sheet.bounds();
  const limit = Math.max(reach.max[0] - reach.min[0], reach.max[1] - reach.min[1]);
  const half = STENCIL_BRIDGE_MM / 2;
  let loose = 0;
  for (let round = 0; round < 4; round++) {
    const pieces = (sheet.decompose() as any[]).sort((a, b) => b.area() - a.area());
    const main = pieces[0]!;
    // Crumbs smaller than the bar itself are dropped instead of being held
    const islands = pieces.slice(1).filter((piece) => piece.area() >= STENCIL_BRIDGE_MM ** 2);
    if (islands.length < pieces.length - 1) {
      sheet = CrossSection.union([main, ...islands]);
      if (round === 0) {
        const count = pieces.length - 1 - islands.length;
        issues.push({
          code: "CRAFT.STENCIL_DETAILS_DROPPED",
          severity: "info",
          fieldPaths: ["/parameters/iconId", "/parameters/customSvg", "/parameters/primaryText"],
          messageKey: `${count} sehr kleine Innenflächen (unter 2 mm²) lassen sich nicht halten und wurden weggelassen.`,
          messageParams: { count },
          suggestedAction: "Schablone größer oder Motiv einfacher wählen.",
        });
      }
    }
    loose = islands.length;
    if (loose === 0) return sheet;
    if (loose > STENCIL_MAX_ISLANDS) break;

    const bars: any[] = [];
    for (const island of islands) {
      const box = island.bounds();
      const cx = (box.min[0] + box.max[0]) / 2;
      const cy = (box.min[1] + box.max[1]) / 2;
      const directions: Array<(length: number) => [number, number, number, number]> = [
        (length) => [cx - half, cy, cx + half, cy + length],
        (length) => [cx - half, cy - length, cx + half, cy],
        (length) => [cx, cy - half, cx + length, cy + half],
        (length) => [cx - length, cy - half, cx, cy + half],
      ];
      let best = null as { length: number; bar: any } | null;
      for (const direction of directions) {
        const barOf = (length: number) => {
          const [x0, y0, x1, y1] = direction(length);
          return CrossSection.evenOdd([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]);
        };
        const holds = (bar: any) => bar.intersect(main).area() >= STENCIL_BRIDGE_MM * 0.5 && bar.intersect(island).area() > 0.05;
        // A longer bar always covers the shorter one, so the shortest that holds can be found by halving
        let hi: number = best ? best.length : limit;
        if (!holds(barOf(hi))) continue;
        let lo = 0;
        while (hi - lo > 0.25) {
          const mid = (lo + hi) / 2;
          if (holds(barOf(mid))) hi = mid;
          else lo = mid;
        }
        if (!best || hi < best.length) best = { length: hi, bar: barOf(hi) };
      }
      if (best) bars.push(best.bar);
    }
    if (bars.length === 0) break;
    sheet = CrossSection.union([sheet, ...bars]);
  }
  loose = (sheet.decompose() as any[]).length - 1;
  if (loose > 0) {
    issues.push({
      code: "CRAFT.STENCIL_LOOSE_ISLANDS",
      severity: "blocker",
      fieldPaths: ["/parameters/iconId", "/parameters/customSvg", "/parameters/primaryText"],
      messageKey: `Aus der Schablone würden ${loose} Innenteile herausfallen, weil sie sich nicht mit Stegen halten lassen.`,
      messageParams: { count: loose },
      suggestedAction: "Ein einfacheres Motiv mit weniger geschlossenen Innenflächen wählen.",
    });
  }
  return sheet;
}

function buildDShapedSpigot(Manifold: any, CrossSection: any, diameterMm: number, lengthMm: number, flatOffsetMm: number): any {
  const cs = CrossSection.evenOdd([dShapePoly(diameterMm, flatOffsetMm)]);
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
  return withManifoldScope((wasm) => withTextFont(request.parameters?.textFontId, () => buildStampCraftGeometrySync(request, wasm)));
}

function buildStampCraftGeometrySync(request: GeometryRequest, mod: ManifoldWasm): GeometryResult {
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

  const { Manifold, CrossSection } = mod;
  const parts: GeometryPart[] = [];
  let minWallObserved = p.depthOrThicknessMm;
  let plotterSvg: string | undefined;
  let plotterDxf: string | undefined;
  let svgImportReport: Record<string, unknown> | null = null;
  let svgIssuesRecorded = false;

  /**
   * Resolves either the user-uploaded safe SVG logo (with thin-feature printability check)
   * or the chosen CC0 vector icon into a Manifold CrossSection ready for extrusion/carving.
   */
  const buildMotifCrossSection = (
    radiusMm: number,
    cx: number,
    cy: number,
    mirrorX: boolean,
    fallbackStar = false,
    mirrorY = false
  ): { cs: any; label: string } | null => {
    if (p.customSvg && p.customSvg.trim().length > 0) {
      const scaled = scaleSafeSvgPolygonsMm({
        rawSvg: p.customSvg,
        targetBoxMm: radiusMm * 2,
        cx,
        cy,
        mirrorX,
        nozzleMm: 0.4,
        fieldPath: "/parameters/customSvg",
      });
      if (!svgIssuesRecorded) {
        svgIssuesRecorded = true;
        issues.push(...scaled.issues);
        svgImportReport = {
          ok: scaled.ok,
          filename: p.customSvgName || "eigenes-logo.svg",
          contourCount: scaled.contourCount,
          minFeatureMm: scaled.minFeatureMm,
          minRecommendedMm: scaled.minRecommendedMm,
          imported: scaled.report.imported,
          converted: scaled.report.converted,
          rejected: scaled.report.rejected,
        };
      }
      if (!scaled.ok || scaled.polygons.length === 0) return null;
      const polys = mirrorY
        ? scaled.polygons.map((pl) => pl.map(([x, y]): [number, number] => [x, cy - (y - cy)]).reverse())
        : scaled.polygons;
      const cs = scaled.fillRule === "evenodd" ? CrossSection.evenOdd(polys) : CrossSection.nonZero(polys);
      return { cs, label: p.customSvgName || "Eigenes SVG-Logo" };
    }
    const icon = getCuratedVectorIcon(p.iconId) ?? (fallbackStar ? getCuratedVectorIcon("star") : undefined);
    if (!icon) return null;
    const rawPolys = scaleIconPolygonsMm(icon, radiusMm, cx, cy, mirrorX);
    const polys = mirrorY
      ? rawPolys.map((pl) => pl.map(([x, y]): [number, number] => [x, cy - (y - cy)]).reverse())
      : rawPolys;
    return { cs: CrossSection.evenOdd(polys), label: icon.labelDe };
  };

  if (p.craftKind === "makers_mark") {
    const d = p.diameterOrWidthMm;
    const baseH = p.depthOrThicknessMm;
    const reliefH = p.reliefDepthMm;
    const mirror = !p.previewImpression; // Physical stamp is mirrored; impression preview is readable!

    if (p.outputMode === "coupling_test") {
      // Quick 2-piece coupling fit test matching the EXACT 4.6 mm handle D-spigot + 45°-roofed head socket
      const pinMain = buildDShapedSpigot(Manifold, CrossSection, STAMP_SPIGOT_DIAMETER_MM, 4.1, STAMP_SPIGOT_FLAT_MM);
      const pinTip = Manifold.cylinder(0.6, 6.9, 6.2, 28).translate([0, 0, 4.0]);
      const pinBase = Manifold.cylinder(3, 11, 11, 28);
      const male = Manifold.union([pinBase, pinMain.translate([0, 0, 2.8]), pinTip.translate([0, 0, 2.8])]).translate([-16, 0, 0]);
      pinMain.delete?.();
      pinTip.delete?.();
      pinBase.delete?.();

      const sockOuter = Manifold.cylinder(7.0, 11, 11, 28);
      const sockCut = buildDShapedSpigot(Manifold, CrossSection, STAMP_SPIGOT_DIAMETER_MM + p.clearanceMm, 5.2, STAMP_SPIGOT_FLAT_MM + p.clearanceMm / 2).translate([0, 0, 2.0]);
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
        const insideRing = Manifold.extrude(innerRingCs, baseH + reliefH + 2, 1);
        const ringBand = outerRingCs.subtract(innerRingCs);
        const ringSolid = Manifold.extrude(ringBand, reliefH + 0.1, 1).translate([0, 0, baseH - 0.1]);
        plateCs.delete?.();
        outerRingCs.delete?.();
        innerRingCs.delete?.();
        ringBand.delete?.();

        const reliefPieces: any[] = [];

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

        // Center motif (custom SVG logo or CC0 icon — automatically mirrored on stamp face!)
        const motif = p.flatMarking ? null : buildMotifCrossSection(d * 0.20, 0, 0, mirror);
        if (motif) {
          reliefPieces.push(Manifold.extrude(motif.cs, reliefH + 0.1, 1).translate([0, 0, baseH - 0.1]));
          motif.cs.delete?.();
        }

        const reliefUnion = Manifold.union(
          p.flatMarking ? [] : reliefPieces.length > 0 ? [ringSolid, fitReliefInside(Manifold.union(reliefPieces), insideRing, issues)] : [ringSolid]
        );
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
          // Recessed 4.6 mm D-socket with 45° self-supporting conical ceiling (zero 14 mm flat bridging!)
          const sockDepth = Math.min(4.6, Math.max(3.2, baseH - 1.8));
          const sock = buildDShapedSpigot(Manifold, CrossSection, STAMP_SPIGOT_DIAMETER_MM + p.clearanceMm, sockDepth + 0.1, STAMP_SPIGOT_FLAT_MM + p.clearanceMm / 2).translate([0, 0, -0.1]);
          const coneH = Math.min(1.6, Math.max(0.6, baseH - sockDepth - 0.5));
          const sockCone = Manifold.cylinder(coneH, (14 + p.clearanceMm) / 2, Math.max(2.2, (14 + p.clearanceMm) / 2 - coneH * 1.15), 28).translate([0, 0, sockDepth - 0.05]);
          const sockUnion = Manifold.union([sock, sockCone]);
          sock.delete?.();
          sockCone.delete?.();
          finalHead = combined.subtract(sockUnion).translate([headX, 0, 0]);
          combined.delete?.();
          sockUnion.delete?.();
        }

        const extracted = extractSolidFromManifold(finalHead);
        finalHead.delete?.();
        parts.push(
          buildGeometryPart(
            "makers_mark_head",
            p.flatMarking ? "Glatter Stempelkopf (Rohling)" : p.previewImpression ? "Abdruck-Vorschau (lesbar in Ton/Wachs)" : "Maker's Mark Stempelkopf (spiegelverkehrt)",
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
        const spigotBody = buildDShapedSpigot(Manifold, CrossSection, STAMP_SPIGOT_DIAMETER_MM, 4.1, STAMP_SPIGOT_FLAT_MM).translate([0, 0, 51.8]);
        const spigotTip = Manifold.cylinder(0.55, 6.85, 6.2, 28).translate([0, 0, 55.85]);
        const handle = Manifold.union([handleBody, spigotBody, spigotTip]).translate([handleX, 0, 0]);
        handleBody.delete?.();
        spigotBody.delete?.();
        spigotTip.delete?.();
        const extracted = extractSolidFromManifold(handle);
        handle.delete?.();
        parts.push(
          buildGeometryPart("makers_mark_handle", "Ergonomischer Wechselgriff", "body", extracted, p.materials.primaryHex, ["makers_mark_handle"])
        );
      }
    }
  } else if (p.craftKind === "plant_marker") {
    // Mini Plant Marker with V-rib reinforced soil stake + front CC0 icon + 2-line multi-color text!
    const headW = p.diameterOrWidthMm;
    const headH = p.lengthOrHeightMm;
    const thick = p.depthOrThicknessMm;
    const stakeL = p.stakeLengthMm;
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
    let body = Manifold.union([headSolid, stakeSolid, ribSolid]);
    headSolid.delete?.();
    stakeSolid.delete?.();
    ribSolid.delete?.();

    const markSink = p.flatMarking ? flatMarkingDepthMm(thick) : 0.08;
    const markH = p.flatMarking ? markSink + 0.05 : p.reliefDepthMm + 0.1;
    const iconRadius = Math.min(headH * 0.34, headW * 0.19);
    const iconX = -headW / 2 + iconRadius + 4.5;
    const motif = buildMotifCrossSection(iconRadius, iconX, stakeL / 2, false);
    const hasIcon = Boolean(motif);
    let iconSolid: any | null = null;
    let iconLabel = "";
    if (motif) {
      iconSolid = Manifold.extrude(motif.cs, markH, 1).translate([0, 0, thick - markSink]);
      iconLabel = motif.label;
      motif.cs.delete?.();
    }

    const textAreaX = hasIcon ? iconRadius + 2 : 0;
    const textMaxW = hasIcon ? headW - iconRadius * 2 - 12 : headW - 10;
    const textPieces: any[] = [];
    if (p.primaryText.trim()) {
      const t1 = extrudeTextCentered(Manifold, CrossSection, p.primaryText, textMaxW, Math.min(9.5, headH * 0.28), markH);
      if (t1) textPieces.push(t1.translate([textAreaX, stakeL / 2 + (p.secondaryText.trim() ? headH * 0.15 : 0), thick - markSink]));
    }
    if (p.secondaryText.trim()) {
      const t2 = extrudeTextCentered(Manifold, CrossSection, p.secondaryText, textMaxW, Math.min(6.2, headH * 0.19), markH);
      if (t2) textPieces.push(t2.translate([textAreaX, stakeL / 2 - headH * 0.2, thick - markSink]));
    }
    let textSolid: any | null = textPieces.length === 0 ? null : textPieces.length === 1 ? textPieces[0]! : Manifold.union(textPieces);
    if (iconSolid && textSolid) textSolid = textSolid.subtract(iconSolid);
    if (p.flatMarking) {
      if (iconSolid) reportFlatMarkingColor(issues, "CRAFT.FLAT_SAME_COLOR", "/parameters/materials", p.materials.primaryHex, p.materials.secondaryHex);
      if (textSolid) reportFlatMarkingColor(issues, "CRAFT.FLAT_SAME_COLOR", "/parameters/materials", p.materials.primaryHex, p.materials.accentHex);
      [iconSolid, textSolid] = [iconSolid, textSolid].map((m) => m && sinkMarking(body, m).marking);
    }
    // The sunk part of icon and text belongs to them only (G6)
    for (const insert of [iconSolid, textSolid]) if (insert) body = body.subtract(insert);
    parts.push(buildGeometryPart("plant_marker_body", "Pflanzenschild-Körper mit Erdspieß", "body", extractSolidFromManifold(body), p.materials.primaryHex, ["plant_marker_body"]));
    if (iconSolid) {
      parts.push(
        buildGeometryPart("plant_marker_icon", `Pflanzensymbol (${iconLabel})`, "insert", extractSolidFromManifold(iconSolid), p.materials.secondaryHex, ["plant_marker_icon"])
      );
    }
    if (textSolid) {
      parts.push(buildGeometryPart("plant_marker_text", `Beschriftung (${p.primaryText})`, "insert", extractSolidFromManifold(textSolid), p.materials.accentHex, ["plant_marker_text"]));
    }
  } else if (p.craftKind === "barista_stencil") {
    // Barista / Cocoa Stencil with measured cup rim diameter, handle tab & true stencil bridges!
    const d = p.diameterOrWidthMm;
    const thick = p.depthOrThicknessMm;
    minWallObserved = thick;

    const tab = CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", 26, 18)]).translate([d / 2 + 8, 0]);
    const hangHole = CrossSection.circle(2.8, 18).translate([d / 2 + 15, 0]);
    let sheet = CrossSection.circle(d / 2, 56).add(tab).subtract(hangHole);

    // Cutout motif (custom SVG or CC0 icon) and text
    const cutouts: any[] = [];
    const motif = buildMotifCrossSection(d * 0.28, 0, 0, false);
    if (motif) cutouts.push(motif.cs);
    if (p.primaryText.trim()) {
      const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, d * 0.65, d * 0.14, 1);
      if (ts) cutouts.push(ts.slice(0.5).translate([0, motif ? -d * 0.34 : 0]));
    }
    if (cutouts.length > 0) {
      // One 1.8 mm bar across the motif stiffens the sheet; islands it does not reach get their own bar
      const middleBar = CrossSection.square([d * 0.72, 1.8], true);
      sheet = bridgeStencilIslands(CrossSection, sheet.subtract(CrossSection.union(cutouts).subtract(middleBar)), issues);
    }
    const body = Manifold.extrude(sheet, thick, 1);

    parts.push(buildGeometryPart("barista_stencil", `Schablone Ø ${mmText(d)} mm`, "body", extractSolidFromManifold(body), p.materials.primaryHex, ["barista_stencil"]));
    body.delete?.();
  } else if (p.craftKind === "cookie_cutter") {
    // 2-part Cookie Cutter (flange + tapered cutting wall) + optional inner emboss stamp!
    const w = p.diameterOrWidthMm;
    const h = p.shape === "rounded_rect" ? p.lengthOrHeightMm : w;
    const cutterH = p.depthOrThicknessMm;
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
      const hasCookieText = !p.flatMarking && Boolean(p.primaryText.trim());
      const motif = p.flatMarking ? null : buildMotifCrossSection(
        Math.min(w, h) * (hasCookieText ? 0.19 : 0.26),
        0,
        hasCookieText ? h * 0.11 : 0,
        true
      );
      if (motif) {
        reliefParts.push(Manifold.extrude(motif.cs, p.reliefDepthMm + 0.1, 1).translate([0, 0, 2.9]));
        motif.cs.delete?.();
      }
      if (hasCookieText) {
        const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, w * 0.56, Math.min(8.5, w * 0.13), p.reliefDepthMm + 0.1, true);
        if (ts) reliefParts.push(ts.translate([0, motif ? -h * 0.22 : 0, 2.9]));
      }
      if (reliefParts.length > 0) {
        // Motif and text must stay on the stamp face with a 1 mm margin (G7: the heart and wide SVGs ran over the
        // edge): shrink them together towards the centre until they fit, then clip as a last guarantee.
        const marginMm = 1.0;
        const allowedCs = CrossSection.evenOdd([outerPoly]).offset(-(wall + 1.2 + marginMm), "Round", 2, 16);
        const allowed = Manifold.extrude(allowedCs, p.reliefDepthMm + 10, 1).translate([0, 0, -1]);
        allowedCs.delete?.();
        let relief = reliefParts.length === 1 ? reliefParts[0]! : Manifold.union(reliefParts);
        relief = fitReliefInside(relief, allowed, issues);
        const merged = Manifold.union([stamp, relief]);
        stamp.delete?.();
        for (const r of reliefParts) r.delete?.();
        stamp = merged;
      }
      const placedStamp = stamp.translate([w / 2 + 5, 0, 0]);
      stamp.delete?.();
      parts.push(buildGeometryPart("cookie_inner_stamp", p.flatMarking ? "Glatte Innenplatte zum Ausdrücken" : "Innen-Prägestempel (spiegelverkehrt)", "body", extractSolidFromManifold(placedStamp), p.materials.secondaryHex, ["cookie_inner_stamp"]));
      placedStamp.delete?.();
    }
  } else if (p.craftKind === "clay_mold") {
    // 2-part Precision Self-Aligning Press Mold (flat on Z=0, 4 symmetric corner pins/sockets, flash relief groove & finger tabs — ZERO floating hinge!)
    const sz = p.diameterOrWidthMm;
    const halfH = p.depthOrThicknessMm;
    const cavityDepth = p.reliefDepthMm;
    const sepGap = 8.0;
    const leftX = -(sz / 2 + sepGap / 2);
    const rightX = sz / 2 + sepGap / 2;

    const blockPoly = shapeOutlinePoly("rounded_rect", sz, sz);
    const blockCs = CrossSection.evenOdd([blockPoly]);
    const halfA = Manifold.extrude(blockCs, halfH, 1);
    const halfB = Manifold.extrude(blockCs, halfH, 1);
    blockCs.delete?.();

    const motifA = buildMotifCrossSection(sz * 0.31, 0, 0, false, true);
    const motifB = buildMotifCrossSection(sz * 0.31, 0, 0, true, true);
    const cavA = motifA ? Manifold.extrude(motifA.cs, cavityDepth + 0.5, 1).translate([0, 0, halfH - cavityDepth]) : Manifold.cylinder(cavityDepth, 6, 6, 16).translate([0, 0, halfH - cavityDepth]);
    const cavB = motifB ? Manifold.extrude(motifB.cs, cavityDepth + 0.5, 1).translate([0, 0, halfH - cavityDepth]) : Manifold.cylinder(cavityDepth, 6, 6, 16).translate([0, 0, halfH - cavityDepth]);
    motifA?.cs.delete?.();
    motifB?.cs.delete?.();

    // Thin perimeter flash relief channel around the cavity so excess clay squeezes out cleanly
    const flashOuter = CrossSection.evenOdd([shapeOutlinePoly("circle", sz * 0.72, sz * 0.72, 36)]);
    const flashInner = CrossSection.evenOdd([shapeOutlinePoly("circle", sz * 0.66, sz * 0.66, 36)]);
    const flashRing = Manifold.extrude(flashOuter.subtract(flashInner), 1.0, 1).translate([0, 0, halfH - 0.8]);
    flashOuter.delete?.();
    flashInner.delete?.();

    // 4 symmetric corner tapered registration pins on Half A + 4 matching chamfered sockets on Half B
    const pinOff = sz * 0.38;
    const corners: Array<[number, number]> = [
      [-pinOff, pinOff],
      [pinOff, pinOff],
      [-pinOff, -pinOff],
      [pinOff, -pinOff],
    ];
    const pinsA = corners.map(([cx, cy]) => Manifold.cylinder(3.2, 2.3, 1.6, 18).translate([cx, cy, halfH - 0.1]));
    const tabA = Manifold.extrude(CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", 10, 18)]), 4.2, 1).translate([-sz / 2 - 4, 0, 0]);
    const carvedA = halfA.subtract(Manifold.union([cavA, flashRing]));
    const moldA = Manifold.union([carvedA, ...pinsA, tabA]).translate([leftX, 0, 0]);
    halfA.delete?.();
    carvedA.delete?.();
    cavA.delete?.();
    for (const pn of pinsA) pn.delete?.();
    tabA.delete?.();

    const sockR = 2.3 + p.clearanceMm;
    const socksB = corners.map(([cx, cy]) => {
      const hole = Manifold.cylinder(3.6, sockR, sockR, 18).translate([cx, cy, halfH - 3.4]);
      const lead = Manifold.cylinder(0.9, sockR, sockR + 0.65, 18).translate([cx, cy, halfH - 0.85]);
      const u = Manifold.union([hole, lead]);
      hole.delete?.();
      lead.delete?.();
      return u;
    });
    const tabB = Manifold.extrude(CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", 10, 18)]), 4.2, 1).translate([sz / 2 + 4, 0, 0]);
    const carvedB = halfB.subtract(Manifold.union([cavB, flashRing, ...socksB]));
    const moldB = Manifold.union([carvedB, tabB]).translate([rightX, 0, 0]);
    halfB.delete?.();
    carvedB.delete?.();
    cavB.delete?.();
    flashRing.delete?.();
    for (const sk of socksB) sk.delete?.();
    tabB.delete?.();

    parts.push(
      buildGeometryPart("clay_mold_half_a", "Knete-Pressform Halbschale A (4 Zentrierpins)", "body", extractSolidFromManifold(moldA), p.materials.primaryHex, ["clay_mold_half_a"]),
      buildGeometryPart("clay_mold_half_b", "Knete-Pressform Halbschale B (4 Passbuchsen)", "body", extractSolidFromManifold(moldB), p.materials.secondaryHex, ["clay_mold_half_b"])
    );
    moldA.delete?.();
    moldB.delete?.();
  } else if (p.craftKind === "pattern_roller") {
    // Generate matching 2D Plotter SVG + DXF card sheet for cutting plotters (Cricut, Silhouette, …)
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
      const cw = p.plotterCardWidthMm;
      const ch = p.plotterCardHeightMm;
      const fw = cw + 10;
      const fh = ch + 10;
      const thick = p.depthOrThicknessMm;
      const relief = p.reliefDepthMm;
      const gapY = 4;

      const basePoly = shapeOutlinePoly("rounded_rect", fw, fh);
      const maleBase = Manifold.extrude(CrossSection.evenOdd([basePoly]), thick, 1);
      const femaleBase = Manifold.extrude(CrossSection.evenOdd([basePoly]), thick, 1);

      const embossPieces: any[] = [];
      const motifMale = buildMotifCrossSection(Math.min(cw, ch) * 0.24, 0, ch * 0.14, false);
      if (motifMale) {
        embossPieces.push(Manifold.extrude(motifMale.cs, relief + 0.1, 1).translate([0, 0, thick - 0.08]));
        motifMale.cs.delete?.();
      }
      if (p.primaryText.trim()) {
        const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, cw * 0.72, Math.min(10, ch * 0.22), relief + 0.1, false);
        if (ts) embossPieces.push(ts.translate([0, motifMale ? -ch * 0.2 : 0, thick - 0.08]));
      }
      const maleMergedBase = embossPieces.length > 0 ? Manifold.union([maleBase, ...embossPieces]) : maleBase;
      if (embossPieces.length > 0) maleBase.delete?.();
      // 2 corner registration pins on male plate (outside the card area) + matching holes on female plate for exact alignment!
      const regX = fw / 2 - 3.0;
      const regY = fh / 2 - 3.0;
      const rPin1 = Manifold.cylinder(1.8, 1.5, 1.15, 16).translate([-regX, regY, thick - 0.1]);
      const rPin2 = Manifold.cylinder(1.8, 1.5, 1.15, 16).translate([regX, regY, thick - 0.1]);
      const maleMerged = Manifold.union([maleMergedBase, rPin1, rPin2]);
      maleMergedBase.delete?.();
      rPin1.delete?.();
      rPin2.delete?.();

      // Female counterpart mirrors Y (folds over X-axis!) and subtracts expanded emboss relief + 2 matching registration sockets
      const negPieces: any[] = [
        Manifold.cylinder(2.2, 1.5 + p.clearanceMm, 1.5 + p.clearanceMm, 16).translate([-regX, -regY, thick - 1.9]),
        Manifold.cylinder(2.2, 1.5 + p.clearanceMm, 1.5 + p.clearanceMm, 16).translate([regX, -regY, thick - 1.9]),
      ];
      const motifFemale = buildMotifCrossSection(Math.min(cw, ch) * 0.25, 0, -ch * 0.14, false, false, true);
      if (motifFemale) {
        negPieces.push(Manifold.extrude(motifFemale.cs, relief + 0.35, 1).translate([0, 0, thick - relief - 0.1]));
        motifFemale.cs.delete?.();
      }
      if (p.primaryText.trim()) {
        const ts = extrudeTextCentered(Manifold, CrossSection, p.primaryText, cw * 0.74, Math.min(10, ch * 0.22), relief + 0.35, false);
        if (ts) negPieces.push(ts.scale([1, -1, 1]).translate([0, motifFemale ? ch * 0.2 : 0, thick - relief - 0.1]));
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
      const outerR = p.diameterOrWidthMm / 2;
      const rollerLen = p.lengthOrHeightMm;
      const hubInnerR = (12 + p.clearanceMm) / 2;
      const relief = p.flatMarking ? 0 : p.reliefDepthMm;

      const cylOuter = Manifold.cylinder(rollerLen, outerR, outerR, p.flatMarking ? 128 : 40);
      const cylHole = Manifold.cylinder(rollerLen + 2, hubInnerR, hubInnerR, 28).translate([0, 0, -1]);
      let sleeve = cylOuter.subtract(cylHole);
      cylOuter.delete?.();
      cylHole.delete?.();

      // Add seamless radial 3D relief ribs/studs/honeycomb/bricks around circumference
      const radialPieces: any[] = [];
      const rows = Math.max(3, Math.min(10, Math.floor(rollerLen / 7.5)));
      const cols = Math.max(8, Math.min(18, Math.round((2 * Math.PI * outerR) / 8)));
      const rowStep = (rollerLen - 8) / Math.max(1, rows - 1);

      // Each boss reaches exactly `relief` beyond the nominal radius and is sunk `embed` into the sleeve, which also
      // covers the flats of the 40-gon (G8: before, the bosses were 2·relief tall and only touched the facet corners).
      const embed = 0.6;
      const bossLen = relief + embed;
      const bossX = outerR - embed;
      for (let rIdx = 0; !p.flatMarking && rIdx < rows; rIdx++) {
        const z = 4 + rIdx * rowStep;
        const stagger = p.rollerPattern === "honeycomb" || p.rollerPattern === "brick_wall" ? (rIdx % 2) * (Math.PI / cols) : 0;
        for (let cIdx = 0; cIdx < cols; cIdx++) {
          const a = (cIdx / cols) * Math.PI * 2 + stagger;
          const deg = (a * 180) / Math.PI;
          let bump: any;
          if (p.rollerPattern === "brick_wall") {
            bump = Manifold.cube([bossLen, (2 * Math.PI * outerR) / cols - 1.4, rowStep - 1.4], true).translate([bossLen / 2, 0, 0]);
          } else if (p.rollerPattern === "ribs" || p.rollerPattern === "waves") {
            const zOff = p.rollerPattern === "waves" ? Math.sin(a * 3) * 1.6 : 0;
            bump = Manifold.cube([bossLen, (2 * Math.PI * outerR) / cols * 0.72, 2.2], true).translate([bossLen / 2, 0, zOff]);
          } else {
            // honeycomb / stars / text_repeat: 6-sided tapered embossing bosses (axis along +X after the rotation)
            bump = Manifold.cylinder(bossLen, 2.4, 1.5, 6).rotate([0, 90, 0]);
          }
          radialPieces.push(bump.translate([bossX, 0, z]).rotate([0, 0, deg]));
        }
      }
      // High bricks of long rollers reach past the ends: cut them flush with the sleeve
      const bumps = Manifold.union(radialPieces).trimByPlane([0, 0, 1], 0).trimByPlane([0, 0, -1], -rollerLen);
      for (const rp of radialPieces) rp.delete?.();
      const texturedSleeve = Manifold.union([sleeve, bumps]).translate([p.outputMode === "roller_with_handle" ? -(outerR + 12) : 0, 0, 0]);
      sleeve.delete?.();
      bumps.delete?.();
      parts.push(
        buildGeometryPart("pattern_roller_sleeve", p.flatMarking ? `Glatte Walze (Ø ${p.diameterOrWidthMm} mm)` : `Musterwalze „${p.rollerPattern}“ (Ø ${p.diameterOrWidthMm} mm)`, "body", extractSolidFromManifold(texturedSleeve), p.materials.primaryHex, ["pattern_roller_sleeve"])
      );
      texturedSleeve.delete?.();

      if (p.outputMode === "roller_with_handle") {
        // Ergonomic single-sided roller handle with guaranteed roller clearance (outerR + relief + 14 mm > grip radius)
        const axleX = outerR + 16;
        const gripSpan = Math.max(28, Math.ceil(outerR + relief + 14));
        const collar = Manifold.cylinder(8.2, 9.2, 9.2, 24).translate([axleX, 0, 0]);
        const axle = Manifold.cylinder(rollerLen + 11, 6, 6, 24).translate([axleX, 0, 0]);
        const axleTip = Manifold.cylinder(1.5, 6, 5.1, 24).translate([axleX, 0, rollerLen + 10.9]);
        const grip = Manifold.cylinder(78, 10, 9, 24).translate([axleX + gripSpan, 0, 0]);
        const bridge = Manifold.cube([gripSpan + 6, 13, 8], true).translate([axleX + gripSpan / 2, 0, 4]);
        const handle = Manifold.union([collar, axle, axleTip, grip, bridge]);
        collar.delete?.();
        axle.delete?.();
        axleTip.delete?.();
        grip.delete?.();
        bridge.delete?.();
        parts.push(
          buildGeometryPart("pattern_roller_handle", "Wechsel-Handgriff mit Ø 12 mm Achse", "body", extractSolidFromManifold(handle), p.materials.secondaryHex, ["pattern_roller_handle"])
        );
        handle.delete?.();
      }
    }
  } else {
    // slide_door_sign: 2-part sliding status sign with REAL 45° support-free dovetail retaining rails!
    // Open at +X for side insertion, closed at -X end-stop -> slider CANNOT fall out when mounted on a door!
    const w = p.diameterOrWidthMm;
    const h = p.lengthOrHeightMm;
    const thick = p.depthOrThicknessMm;
    const slotH = 2.8;
    const railBevel = 1.3; // ~45° support-free overhanging dovetail rails!
    const lipH = 1.2;
    const frameH = thick + slotH + lipH;
    const innerTopH = h - 13;
    const innerBotH = innerTopH + railBevel * 2;
    const endWallX = 3.2;

    // Backplate + 45° overhanging top/bottom dovetail retaining rails (open on +X side for inserting cover!)
    const back = Manifold.extrude(CrossSection.evenOdd([shapeOutlinePoly("rounded_rect", w, h)]), frameH, 1);
    const channelProfile: Array<[number, number]> = [
      [-innerBotH / 2, 0],
      [innerBotH / 2, 0],
      [innerTopH / 2, slotH],
      [innerTopH / 2, slotH + lipH + 1.0],
      [-innerTopH / 2, slotH + lipH + 1.0],
      [-innerTopH / 2, slotH],
    ];
    // Extrude along X from x = -w/2 + endWallX through x = +w/2 + 2 (open +X slide-in entry!)
    const channelLen = w - endWallX + 3;
    // Rotate [0, 90, 0] maps (x, y, z) -> (z, y, -x), so pass (-z, y) to orient Y=width, Z=height along X!
    const chanYZ: Array<[number, number]> = channelProfile.map(([yy, zz]): [number, number] => [-(thick + zz), yy]);
    const channelCut = Manifold.extrude(CrossSection.evenOdd([chanYZ]), channelLen, 1)
      .rotate([0, 90, 0])
      .translate([-w / 2 + endWallX, 0, 0]);
    const frame = back.subtract(channelCut);
    back.delete?.();
    channelCut.delete?.();

    const partsFrameX = 0;
    const sliderY = h + 12;

    // Left text (State A) & Right text (State B) sit in the rail floor, raised or level with it; the sunk volume is cut
    // from the frame so both colours never share material (G6)
    const stateTexts: Array<{ solid: any; id: string; name: string; hex: string }> = [];
    const stateSink = p.flatMarking ? flatMarkingDepthMm(thick) : 0.05;
    const stateH = p.flatMarking ? stateSink + 0.05 : 0.55;
    const leftT = extrudeTextCentered(Manifold, CrossSection, p.primaryText || "FREI", w * 0.38, Math.min(h * 0.25, innerTopH * 0.45), stateH);
    if (leftT) {
      stateTexts.push({ solid: leftT.translate([partsFrameX - w * 0.23, 0, thick - stateSink]), id: "slide_sign_state_a", name: `Status A (${p.primaryText})`, hex: p.materials.secondaryHex });
      leftT.delete?.();
    }
    const rightT = extrudeTextCentered(Manifold, CrossSection, p.secondaryText || "BESETZT", w * 0.38, Math.min(h * 0.25, innerTopH * 0.45), stateH);
    if (rightT) {
      stateTexts.push({ solid: rightT.translate([partsFrameX + w * 0.23, 0, thick - stateSink]), id: "slide_sign_state_b", name: `Status B (${p.secondaryText})`, hex: p.materials.accentHex });
      rightT.delete?.();
    }
    if (p.flatMarking) {
      for (const t of stateTexts) {
        t.solid = sinkMarking(frame, t.solid).marking;
        reportFlatMarkingColor(issues, "CRAFT.FLAT_SAME_COLOR", "/parameters/materials", p.materials.primaryHex, t.hex);
      }
    }
    const cleanFrame = stateTexts.reduce((acc: any, t) => acc.subtract(t.solid), frame);
    parts.push(buildGeometryPart("slide_sign_frame", "Schiebeschild-Rahmen (45°-Schwalbenschwanz-Führung)", "body", extractSolidFromManifold(cleanFrame), p.materials.primaryHex, ["slide_sign_frame"]));
    frame.delete?.();
    for (const t of stateTexts) {
      parts.push(buildGeometryPart(t.id, t.name, "insert", extractSolidFromManifold(t.solid), t.hex, [t.id]));
      t.solid.delete?.();
    }

    // Matching 45°-beveled sliding cover with exact perpendicular clearanceMm + central thumb grip!
    const sliderW = w * 0.48;
    const horizClr = p.clearanceMm * 1.42;
    const coverH = slotH - 0.25;
    const coverBotH = Math.max(10, innerBotH - horizClr * 2);
    const coverTopH = Math.max(8, coverBotH - railBevel * 2 * (coverH / slotH));
    const coverYZ: Array<[number, number]> = [
      [0, -coverBotH / 2],
      [0, coverBotH / 2],
      [-coverH, coverTopH / 2],
      [-coverH, -coverTopH / 2],
    ];
    const sliderBody = Manifold.extrude(CrossSection.evenOdd([coverYZ]), sliderW, 1)
      .rotate([0, 90, 0])
      .translate([-sliderW / 2, 0, 0]);
    const thumbGrip = Manifold.cube([4.8, coverTopH * 0.68, 2.0], true).translate([0, 0, coverH + 0.9]);
    const slider = Manifold.union([sliderBody, thumbGrip]).translate([0, sliderY, 0]);
    sliderBody.delete?.();
    thumbGrip.delete?.();
    parts.push(buildGeometryPart("slide_sign_cover", "Schiebeblende (45°-Schwalbenschwanz + Griffsteg)", "body", extractSolidFromManifold(slider), p.materials.accentHex, ["slide_sign_cover"]));
    slider.delete?.();
  }

  const geomIssues = validateGeometryParts(parts, {}, request);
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
      ...(svgImportReport ? { svgImportReport } : {}),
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
    supersedes: ["1.0.0"],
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
    platform.db.db
      .prepare(
        `INSERT INTO public_catalog_entries (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CC-BY-4.0', 'published', ?, ?, ?, ?)
         ${REFRESH_BUILTIN_CATALOG_ENTRY_SQL}`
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
