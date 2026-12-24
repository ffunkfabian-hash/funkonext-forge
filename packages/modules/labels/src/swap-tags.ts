import { createHash } from "node:crypto";
import type {
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  ModuleManifest,
  ModuleRelease,
  StructuredIssue,
} from "@funkonext/contracts";
import { normalizeHex, CORE_CONTRACT_VERSION, SWAP_TAG_PARAMETER_BOUNDS, clampToBounds, computeInputDigest, flatMarkingDepthMm, readFlatMarking, reportFlatMarkingColor, reportShallowFlatMarking, mmText, readNum, reportClampedParameters, reportUnreadableParameters } from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  buildTextContoursMm,
  reportMissingGlyphs,
  extractSolidFromManifold,
  sinkMarking,
  largestPartVolumeHint,
  withManifoldScope,
  type ManifoldWasm,
  validateGeometryParts,
  withTextFont,
} from "@funkonext/geometry";

export const SWAP_TAGS_MODULE_ID = "swap-tags" as const;
export const SWAP_TAGS_MODULE_VERSION = "1.1.0" as const;

export type SwapConnectorKind = "mushroom_lock" | "dovetail_slide" | "snap_pin" | "magnet_swap";
export type SwapSnapStrength = "light" | "medium" | "firm";
export type SwapOutputMode = "both" | "plate_only" | "carrier_only" | "test_pad";
export type SwapHoleKind = "slot" | "single_hole" | "dual_hole" | "none";

export interface SwapTagParameters {
  connectorKind: SwapConnectorKind;
  outputMode: SwapOutputMode;
  widthMm: number;
  lengthMm: number;
  cornerRadiusMm: number;
  carrierThicknessMm: number;
  plateThicknessMm: number;
  holeKind: SwapHoleKind;
  holeMarginMm: number;
  snapStrength: SwapSnapStrength;
  clearanceMm: number;
  magnetDiameterMm: number;
  magnetDepthMm: number;
  labelText: string;
  fontSizeMm: number;
  textVertical: boolean;
  /** Text level with the plate instead of raised. Tags with mushroom pins or bayonet always have it level. */
  flatMarking?: true;
  materials: {
    carrierHex: string;
    plateHex: string;
    textHex: string;
  };
}

export interface CuratedSwapTagTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  approximateDimensionsMm: string;
  publishToPublicCatalog: boolean;
  parameters: SwapTagParameters;
}

/**
 * Calibrated 3D-printable Dual-Lock mushroom pin presets (0.4 mm nozzle, 41–42° support-free flare).
 * Every preset satisfies ALL 3 mechanical inequalities simultaneously:
 *   1. Same-plate nozzle gap: pitch - headD >= 0.73 mm (no fusing between neighboring pins)
 *   2. Diagonal snap click:   headD - pitch/sqrt(2) = +0.15 / +0.23 / +0.28 mm (real tactile snap-in!)
 *   3. Seated lock clearance: pitch/sqrt(2) - (headD + stemD)/2 >= 0.30 mm (relaxed hold once locked)
 */
const SNAP_PRESETS: Record<SwapSnapStrength, { stemD: number; headD: number; pitch: number; pinH: number }> = {
  light: { stemD: 1.45, headD: 2.66, pitch: 3.55, pinH: 2.75 },
  medium: { stemD: 1.5, headD: 2.7, pitch: 3.5, pinH: 2.85 },
  firm: { stemD: 1.55, headD: 2.72, pitch: 3.45, pinH: 2.95 },
};

export const CURATED_SWAP_TAG_TEMPLATES: CuratedSwapTagTemplate[] = [
  {
    templateId: "swap-mushroom-lucy",
    slug: "pilzkopf-wechselanhaenger",
    title: "Pilzkopf-Wechselanhänger (Dual-Lock)",
    summary:
      "Biegsamer Träger mit Langloch & 3D-druckbaren Pilzkopf-Noppen + austauschbares Namensschild. Druckt ohne Stützen.",
    useCase: "Schlüsselanhänger, Koffer-, Rucksack- & Schulranzen-Schilder mit wechselbarem Namen",
    category: "Steck- & Wechselsysteme",
    approximateDimensionsMm: "ca. 56 × 82 × 4,5 mm (2 Teile)",
    publishToPublicCatalog: true,
    parameters: {
      connectorKind: "mushroom_lock",
      outputMode: "both",
      widthMm: 24,
      lengthMm: 82,
      cornerRadiusMm: 1.8,
      carrierThicknessMm: 1.0,
      plateThicknessMm: 1.6,
      holeKind: "slot",
      holeMarginMm: 13,
      snapStrength: "medium",
      clearanceMm: 0.25,
      magnetDiameterMm: 6,
      magnetDepthMm: 2.1,
      labelText: "Lucy",
      fontSizeMm: 12,
      textVertical: true,
      materials: {
        carrierHex: "#1E293B",
        plateHex: "#1D78D8",
        textHex: "#DC2626",
      },
    },
  },
  {
    templateId: "swap-mushroom-pads",
    slug: "pilzkopf-befestigungspads",
    title: "Pilzkopf-Befestigungspads (2er-Set)",
    summary:
      "Universelles Dual-Lock-Klett-Paar direkt aus dem 3D-Drucker – mit 2 Befestigungslöchern für Werkstatt, Regal, Kabel oder Schilder.",
    useCase: "Abnehmbare Wand-, Regal-, Werkzeug- & Fernbedienungshalter (PETG/TPU)",
    category: "Steck- & Wechselsysteme",
    approximateDimensionsMm: "ca. 68 × 62 × 4 mm (2 Pads)",
    publishToPublicCatalog: true,
    parameters: {
      connectorKind: "mushroom_lock",
      outputMode: "both",
      widthMm: 30,
      lengthMm: 62,
      cornerRadiusMm: 1.5,
      carrierThicknessMm: 1.0,
      plateThicknessMm: 1.0,
      holeKind: "dual_hole",
      holeMarginMm: 9,
      snapStrength: "firm",
      clearanceMm: 0.25,
      magnetDiameterMm: 6,
      magnetDepthMm: 2.1,
      labelText: "",
      fontSizeMm: 10,
      textVertical: true,
      materials: {
        carrierHex: "#18181B",
        plateHex: "#27272A",
        textHex: "#F97316",
      },
    },
  },
  {
    templateId: "swap-mushroom-testpad",
    slug: "pilzkopf-klick-testpad",
    title: "Pilzkopf Klick-Testpad (Passprobe)",
    summary:
      "Kompaktes 22 × 22 mm Test-Paar (5×5 vs. 4×4 versetzte Pins, ~5 Min. Druckzeit), um die Klick-Stärke für dein Filament (PETG / TPU / PLA) vorab zu prüfen.",
    useCase: "Schnelle Kalibrierung vor dem Druck großer Pilzkopf-Anhänger",
    category: "Steck- & Wechselsysteme",
    approximateDimensionsMm: "ca. 52 × 22 × 3,9 mm (2 Testpads)",
    publishToPublicCatalog: false,
    parameters: {
      connectorKind: "mushroom_lock",
      outputMode: "test_pad",
      widthMm: 18,
      lengthMm: 18,
      cornerRadiusMm: 1.5,
      carrierThicknessMm: 1.0,
      plateThicknessMm: 1.0,
      holeKind: "none",
      holeMarginMm: 0,
      snapStrength: "medium",
      clearanceMm: 0.25,
      magnetDiameterMm: 6,
      magnetDepthMm: 2.1,
      labelText: "",
      fontSizeMm: 9,
      textVertical: false,
      materials: {
        carrierHex: "#1E293B",
        plateHex: "#F97316",
        textHex: "#FFFFFF",
      },
    },
  },
  {
    templateId: "swap-dovetail-tag",
    slug: "schwalbenschwanz-wechselanhaenger",
    title: "Schwalbenschwanz-Wechselanhänger",
    summary:
      "Formschlüssiger 45°-Einschub mit Endanschlag & einstellbarem Schiebespiel – ideal für starres PLA und extrem sicheren Halt.",
    useCase: "Schlüsselanhänger, Kofferschilder & austauschbare Werkstattschilder",
    category: "Steck- & Wechselsysteme",
    approximateDimensionsMm: "ca. 60,7 × 72 × 5,1 mm (2 Teile)",
    publishToPublicCatalog: true,
    parameters: {
      connectorKind: "dovetail_slide",
      outputMode: "both",
      widthMm: 28,
      lengthMm: 72,
      cornerRadiusMm: 3,
      carrierThicknessMm: 2.4,
      plateThicknessMm: 2.2,
      holeKind: "slot",
      holeMarginMm: 13,
      snapStrength: "medium",
      clearanceMm: 0.25,
      magnetDiameterMm: 6,
      magnetDepthMm: 2.1,
      labelText: "FORGE",
      fontSizeMm: 11,
      textVertical: true,
      materials: {
        carrierHex: "#1E293B",
        plateHex: "#F97316",
        textHex: "#F8FAFC",
      },
    },
  },
  {
    templateId: "swap-snap-pin-tag",
    slug: "bajonett-wechselanhaenger",
    title: "Schlüsselloch-Bajonett Anhänger",
    summary:
      "Flacher Steck- & Schiebeverschluss mit 2 T-Kopf-Rastzapfen – aufsetzen, 3,5 mm einschieben, sitzt werkzeuglos & bündig.",
    useCase: "Flache Namens- & Motivanhänger mit wechselbarer Frontplatte",
    category: "Steck- & Wechselsysteme",
    approximateDimensionsMm: "ca. 64 × 72 × 4,2 mm (2 Teile)",
    publishToPublicCatalog: false,
    parameters: {
      connectorKind: "snap_pin",
      outputMode: "both",
      widthMm: 28,
      lengthMm: 72,
      cornerRadiusMm: 3,
      carrierThicknessMm: 2.4,
      plateThicknessMm: 1.8,
      holeKind: "single_hole",
      holeMarginMm: 12,
      snapStrength: "medium",
      clearanceMm: 0.25,
      magnetDiameterMm: 6,
      magnetDepthMm: 2.1,
      labelText: "SWAP",
      fontSizeMm: 11,
      textVertical: true,
      materials: {
        carrierHex: "#334155",
        plateHex: "#0EA5E9",
        textHex: "#F8FAFC",
      },
    },
  },
  {
    templateId: "swap-magnet-tag",
    slug: "magnet-wechselanhaenger",
    title: "Magnet-Wechselanhänger (Neodym + Pins)",
    summary:
      "Blitzschneller Einhand-Wechsel durch 2 Neodym-Magnettaschen (Ø 6×2 mm) plus integrierte Zentrierpins als Verdrehschutz.",
    useCase: "Schlüsselanhänger, Kühlschrank-/Whiteboard-Wechselschilder & Badges",
    category: "Steck- & Wechselsysteme",
    approximateDimensionsMm: "ca. 64 × 68 × 4 mm (2 Teile)",
    publishToPublicCatalog: false,
    parameters: {
      connectorKind: "magnet_swap",
      outputMode: "both",
      widthMm: 28,
      lengthMm: 68,
      cornerRadiusMm: 3,
      carrierThicknessMm: 2.8,
      plateThicknessMm: 2.6,
      holeKind: "slot",
      holeMarginMm: 13,
      snapStrength: "medium",
      clearanceMm: 0.2,
      magnetDiameterMm: 6,
      magnetDepthMm: 2.1,
      labelText: "CLICK",
      fontSizeMm: 10.5,
      textVertical: true,
      materials: {
        carrierHex: "#1E293B",
        plateHex: "#10B981",
        textHex: "#FFFFFF",
      },
    },
  },
];

export const DEFAULT_SWAP_TAG_PARAMETERS: SwapTagParameters = structuredClone(CURATED_SWAP_TAG_TEMPLATES[0]!.parameters);

export const SWAP_TAGS_MANIFEST: ModuleManifest = {
  moduleId: SWAP_TAGS_MODULE_ID,
  moduleVersion: SWAP_TAGS_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/swap-tags/1.0.0/parameters.json",
  editorEntry: "internal://modules/swap-tags/editor",
  validateEntry: "internal://modules/swap-tags/validate",
  buildEntry: "internal://modules/swap-tags/build",
  templateProvider: "internal://modules/swap-tags/templates",
  moderationChecklistRef: "internal://checklists/swap-tags/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const SWAP_TAGS_RELEASE: ModuleRelease = {
  releaseId: "swap-tags-1.1.0-r1",
  moduleId: SWAP_TAGS_MODULE_ID,
  moduleVersion: SWAP_TAGS_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-swap-tags-1.1.0-mushroom-dovetail-snappin-magnet").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: {
    "manifold-3d": "4.0.0",
    "opentype.js": "2.0.2",
    "dejavu-fonts-ttf": "2.37.3",
  },
  qualityProfiles: {
    preview: { circularSegments: 24, curveToleranceMm: 0.25 },
    standard: { circularSegments: 36, curveToleranceMm: 0.12 },
    export: { circularSegments: 48, curveToleranceMm: 0.06 },
  },
  enabled: true,
  publishedAt: "2026-12-17T00:00:00.000Z",
};

export const SWAP_TAGS_MODERATION_CHECKLIST = [
  { id: "swap-text-legal", label: "Beschriftung ist rechtlich unbedenklich und frei von verbotenen Symbolen", required: true },
  { id: "swap-fdm-printable", label: "Beide Stecksystem-Teile liegen flach auf dem Druckbett und sind supportfrei druckbar", required: true },
  { id: "swap-clearance", label: "Klick-Stärke bzw. Schiebespiel ist plausibel und dokumentiert", required: true },
];

/** Size of carrier and plate, and the hole zone at the top that the plate leaves free. */
function swapTagZones(p: Pick<SwapTagParameters, "outputMode" | "widthMm" | "lengthMm" | "holeKind" | "holeMarginMm">) {
  const isTestPad = p.outputMode === "test_pad";
  const w = isTestPad ? 22 : p.widthMm;
  const totalL = isTestPad ? 22 : p.lengthMm;
  const holeZone = isTestPad || p.holeKind === "none" ? 0 : Math.min(p.holeMarginMm, totalL * 0.35);
  return { isTestPad, w, totalL, holeZone, activeL: Math.max(14, totalL - holeZone) };
}

/** Wall between a magnet pocket and the end of the plate, and half the wall between the two pockets. */
const MAGNET_RIM_MM = 1.5;
const MAGNET_HALF_GAP_MM = 1.0;

/** Radius of the bayonet's T-head and neck; narrow tags get smaller ones. */
function bayonetRadii(widthMm: number): { headR: number; neckR: number } {
  const headR = Math.min(2.8, widthMm * 0.14);
  return { headR, neckR: headR * 0.62 };
}

/** How far the plate slides down from the entry holes until it is locked. */
const BAYONET_SLIDE_MM = 3.6;
const BAYONET_RIM_MM = 0.8;

/**
 * Height of the two pins on the plate, or null when it is too short: then the keyholes run into each other or out of
 * the end, and the heads have no ledge to hold on to. On short tags they move as close to the ends as the rim allows.
 */
function bayonetPinY(widthMm: number, activeL: number, clearanceMm: number): [number, number] | null {
  const headR = bayonetRadii(widthMm).headR;
  const reach = headR + clearanceMm;
  if (activeL * 0.26 >= BAYONET_SLIDE_MM + reach + BAYONET_RIM_MM) return [activeL * 0.24, -activeL * 0.24];
  const upper = activeL / 2 - BAYONET_RIM_MM - reach;
  const lower = -activeL / 2 + BAYONET_RIM_MM + BAYONET_SLIDE_MM + reach;
  return upper - lower >= BAYONET_SLIDE_MM + headR + reach ? [upper, lower] : null;
}

/** T-head and dovetail must reach at least this far under their ledge on each side, otherwise the plate falls off. */
const MIN_HOLD_MM = 0.35;

/** Height of the dovetail groove and how far its walls lean in on each side. */
function dovetailSize(plateThicknessMm: number): { slotH: number; bevel: number } {
  const slotH = Math.max(2.2, plateThicknessMm);
  return { slotH, bevel: Math.min(1.4, Number((slotH * 0.55).toFixed(2))) };
}
/** The play is measured across the 45° wall, so it costs this much of the overlap to the side. */
const DOVETAIL_SIDE_PER_PLAY = 1.42;

/** Largest play in 0.05 mm steps with which the plate is still held. */
function maxClearanceMm(p: SwapTagParameters): number {
  let max: number = SWAP_TAG_PARAMETER_BOUNDS.clearanceMm.max;
  if (p.connectorKind === "snap_pin") {
    const { headR, neckR } = bayonetRadii(swapTagZones(p).w);
    max = headR - neckR - MIN_HOLD_MM;
  } else if (p.connectorKind === "dovetail_slide") {
    max = (dovetailSize(p.plateThicknessMm).bevel - MIN_HOLD_MM) / DOVETAIL_SIDE_PER_PLAY;
  }
  return Math.min(SWAP_TAG_PARAMETER_BOUNDS.clearanceMm.max, Math.floor(max * 20 + 1e-6) / 20);
}

export function normalizeSwapTagParameters(raw: Record<string, unknown>): SwapTagParameters {
  const d = DEFAULT_SWAP_TAG_PARAMETERS;
  const B = SWAP_TAG_PARAMETER_BOUNDS;
  const mat = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;
  const params: SwapTagParameters = {
    connectorKind: (["mushroom_lock", "dovetail_slide", "snap_pin", "magnet_swap"].includes(String(raw.connectorKind))
      ? String(raw.connectorKind)
      : d.connectorKind) as SwapConnectorKind,
    outputMode: (["both", "plate_only", "carrier_only", "test_pad"].includes(String(raw.outputMode))
      ? String(raw.outputMode)
      : d.outputMode) as SwapOutputMode,
    widthMm: clampToBounds(raw.widthMm, d.widthMm, B.widthMm),
    lengthMm: clampToBounds(raw.lengthMm, d.lengthMm, B.lengthMm),
    cornerRadiusMm: clampToBounds(raw.cornerRadiusMm, d.cornerRadiusMm, B.cornerRadiusMm),
    carrierThicknessMm: clampToBounds(raw.carrierThicknessMm, d.carrierThicknessMm, B.carrierThicknessMm),
    plateThicknessMm: clampToBounds(raw.plateThicknessMm, d.plateThicknessMm, B.plateThicknessMm),
    holeKind: (["slot", "single_hole", "dual_hole", "none"].includes(String(raw.holeKind))
      ? String(raw.holeKind)
      : d.holeKind) as SwapHoleKind,
    holeMarginMm: clampToBounds(raw.holeMarginMm, d.holeMarginMm, B.holeMarginMm),
    snapStrength: (["light", "medium", "firm"].includes(String(raw.snapStrength))
      ? String(raw.snapStrength)
      : d.snapStrength) as SwapSnapStrength,
    clearanceMm: clampToBounds(raw.clearanceMm, d.clearanceMm, B.clearanceMm),
    magnetDiameterMm: clampToBounds(raw.magnetDiameterMm, d.magnetDiameterMm, B.magnetDiameterMm),
    magnetDepthMm: clampToBounds(raw.magnetDepthMm, d.magnetDepthMm, B.magnetDepthMm),
    labelText: typeof raw.labelText === "string" ? raw.labelText.slice(0, 28) : d.labelText,
    fontSizeMm: clampToBounds(raw.fontSizeMm, d.fontSizeMm, B.fontSizeMm),
    textVertical: typeof raw.textVertical === "boolean" ? raw.textVertical : d.textVertical,
    ...readFlatMarking(raw),
    materials: {
      carrierHex: normalizeHex(mat.carrierHex, d.materials.carrierHex),
      plateHex: normalizeHex(mat.plateHex, d.materials.plateHex),
      textHex: normalizeHex(mat.textHex, d.materials.textHex),
    },
  };
  params.clearanceMm = Math.min(params.clearanceMm, maxClearanceMm(params));
  return params;
}

export function validateSwapTagParameters(raw: Record<string, unknown>): { valid: boolean; params: SwapTagParameters; issues: StructuredIssue[] } {
  const params = normalizeSwapTagParameters(raw);
  const issues: StructuredIssue[] = [];
  // Range checks look at the entered value: the geometry is built from the clamped one, so nothing passes silently.
  const entered = { ...params };
  for (const key of Object.keys(SWAP_TAG_PARAMETER_BOUNDS) as Array<keyof typeof SWAP_TAG_PARAMETER_BOUNDS>) {
    entered[key] = readNum(raw[key]) ?? params[key];
  }
  issues.push(...reportUnreadableParameters(raw, params, SWAP_TAG_PARAMETER_BOUNDS, "LABEL.PARAMETER_UNREADABLE"));

  if (entered.widthMm < 14 || entered.widthMm > 120) {
    issues.push({
      code: "LABEL.SWAP_WIDTH_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/widthMm"],
      messageKey: "Breite muss zwischen 14 mm und 120 mm liegen.",
    });
  }
  if (entered.lengthMm < 16 || entered.lengthMm > 180) {
    issues.push({
      code: "LABEL.SWAP_LENGTH_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/lengthMm"],
      messageKey: "Länge muss zwischen 16 mm und 180 mm liegen.",
    });
  }
  if (entered.carrierThicknessMm < 0.7 || entered.carrierThicknessMm > 8) {
    issues.push({
      code: "LABEL.SWAP_CARRIER_THICKNESS",
      severity: "blocker",
      fieldPaths: ["/parameters/carrierThicknessMm"],
      messageKey: "Trägerstärke muss zwischen 0,7 mm und 8 mm liegen.",
    });
  }
  if (entered.plateThicknessMm < 0.8 || entered.plateThicknessMm > 8) {
    issues.push({
      code: "LABEL.SWAP_PLATE_THICKNESS",
      severity: "blocker",
      fieldPaths: ["/parameters/plateThicknessMm"],
      messageKey: "Schildstärke muss zwischen 0,8 mm und 8 mm liegen.",
    });
  }
  if (entered.clearanceMm < 0.05 || entered.clearanceMm > 0.8) {
    issues.push({
      code: "LABEL.SWAP_CLEARANCE_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/clearanceMm"],
      messageKey: "Steck-/Schiebespiel muss zwischen 0,05 mm und 0,80 mm liegen.",
    });
  }
  if (params.connectorKind === "magnet_swap") {
    const { isTestPad, w, totalL, holeZone, activeL } = swapTagZones(params);
    if (entered.magnetDiameterMm < 3 || entered.magnetDiameterMm > Math.min(20, (isTestPad ? w : entered.widthMm) - 6)) {
      issues.push({
        code: "LABEL.SWAP_MAGNET_TOO_LARGE",
        severity: "blocker",
        fieldPaths: ["/parameters/magnetDiameterMm"],
        messageKey: "Magnetdurchmesser passt nicht in die gewählte Breite (mind. 3 mm Rand je Seite nötig).",
      });
    } else {
      // Two pockets sit behind each other along the length, next to the hole zone
      const needed = (params.magnetDiameterMm + params.clearanceMm) * 2 + (MAGNET_RIM_MM + MAGNET_HALF_GAP_MM) * 2;
      if (needed > Math.min(activeL, totalL - holeZone)) {
        const margin = params.holeKind === "none" ? 0 : params.holeMarginMm;
        const neededLength = Math.ceil(margin <= 0.35 * (needed + margin) ? needed + margin : needed / 0.65);
        issues.push({
          code: "LABEL.SWAP_MAGNET_TOO_LARGE",
          severity: "blocker",
          fieldPaths: ["/parameters/magnetDiameterMm", "/parameters/lengthMm"],
          messageKey: isTestPad
            ? "Zwei Magnete dieser Größe passen nicht auf das 22-mm-Testpad. Wähle kleinere Magnete."
            : `Zwei Magnete mit Ø ${mmText(params.magnetDiameterMm)} mm brauchen eine Länge von mindestens ${neededLength} mm. Wähle kleinere Magnete oder ein längeres Schild.`,
          messageParams: { neededLengthMm: neededLength, lengthMm: totalL },
        });
      }
    }
    if (entered.magnetDepthMm < SWAP_TAG_PARAMETER_BOUNDS.magnetDepthMm.min) {
      issues.push({
        code: "LABEL.SWAP_MAGNET_DEPTH_RANGE",
        severity: "blocker",
        fieldPaths: ["/parameters/magnetDepthMm"],
        messageKey: `Magnettiefe muss mindestens ${SWAP_TAG_PARAMETER_BOUNDS.magnetDepthMm.min} mm betragen.`,
        suggestedAction: "Die Höhe des verwendeten Magneten (meist 2 mm) plus etwas Spiel als Magnettiefe eintragen.",
      });
    }
    if (entered.magnetDepthMm > Math.min(entered.carrierThicknessMm, entered.plateThicknessMm) - 0.5) {
      issues.push({
        code: "LABEL.SWAP_MAGNET_TOO_DEEP",
        severity: "blocker",
        fieldPaths: ["/parameters/magnetDepthMm"],
        messageKey: "Magnettasche ist zu tief — bitte Träger-/Schildstärke um mindestens 0,6 mm größer als die Magnettiefe wählen.",
      });
    }
  }
  if (entered.clearanceMm <= SWAP_TAG_PARAMETER_BOUNDS.clearanceMm.max) {
    issues.push(
      ...reportClampedParameters(
        { clearanceMm: entered.clearanceMm },
        params,
        { clearanceMm: { min: SWAP_TAG_PARAMETER_BOUNDS.clearanceMm.min, max: maxClearanceMm(params) } },
        "LABEL.PARAMETER_CLAMPED"
      )
    );
  }
  const zones = swapTagZones(params);
  if (params.connectorKind === "snap_pin" && !bayonetPinY(zones.w, zones.activeL, params.clearanceMm)) {
    issues.push({
      code: "LABEL.SWAP_BAYONET_TOO_SHORT",
      severity: "blocker",
      fieldPaths: ["/parameters/lengthMm", "/parameters/connectorKind"],
      messageKey: "Für den Bajonettverschluss ist das Schild zu kurz, es würde nicht halten. Mach es länger oder wähle einen anderen Verschluss.",
    });
  }
  if (params.connectorKind === "snap_pin" && entered.carrierThicknessMm < 2.0) {
    issues.push({
      code: "LABEL.SWAP_BAYONET_THIN_CARRIER",
      severity: "warning",
      fieldPaths: ["/parameters/carrierThicknessMm"],
      messageKey: "Hinweis: Schlüsselloch-Bajonett nutzt mind. 2,2 mm Trägerstärke (wird geometrisch abgesichert).",
    });
  }
  if (params.connectorKind === "mushroom_lock" && entered.carrierThicknessMm > 1.6) {
    issues.push({
      code: "LABEL.SWAP_MUSHROOM_FLEX_HINT",
      severity: "warning",
      fieldPaths: ["/parameters/carrierThicknessMm"],
      messageKey: "Hinweis: Für leichtes Abziehen des Pilzkopf-Trägers empfehlen sich 0,8–1,2 mm in PETG oder TPU.",
    });
  }

  return { valid: !issues.some((i) => i.severity === "blocker"), params, issues };
}

function roundedRectPoly(w: number, h: number, r: number, steps = 8): Array<[number, number]> {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(Math.max(0, r), hw - 0.1, hh - 0.1);
  if (cr < 0.05) {
    return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  }
  const corners = [
    { cx: hw - cr, cy: -hh + cr, a0: -Math.PI / 2, a1: 0 },
    { cx: hw - cr, cy: hh - cr, a0: 0, a1: Math.PI / 2 },
    { cx: -hw + cr, cy: hh - cr, a0: Math.PI / 2, a1: Math.PI },
    { cx: -hw + cr, cy: -hh + cr, a0: Math.PI, a1: 1.5 * Math.PI },
  ];
  const pts: Array<[number, number]> = [];
  for (const c of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = c.a0 + (c.a1 - c.a0) * (i / steps);
      pts.push([c.cx + Math.cos(a) * cr, c.cy + Math.sin(a) * cr]);
    }
  }
  return pts;
}

function stadiumSlotPoly(cx: number, cy: number, slotWidth: number, slotHeight: number, steps = 10): Array<[number, number]> {
  const r = slotHeight / 2;
  const straight = Math.max(0.2, slotWidth - slotHeight);
  const hx = straight / 2;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / steps;
    pts.push([cx + hx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / steps;
    pts.push([cx - hx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function circlePoly(cx: number, cy: number, r: number, segs = 20): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function subtractCarrierHoles(
  Manifold: any,
  CrossSection: any,
  solid: any,
  widthMm: number,
  lengthMm: number,
  thicknessMm: number,
  holeKind: SwapHoleKind,
  holeMarginMm: number
): any {
  if (holeKind === "none" || holeMarginMm < 4) return solid;
  const topEdge = lengthMm / 2;
  const holeY = topEdge - holeMarginMm / 2;
  let cut: any = null;
  if (holeKind === "slot") {
    const slotW = Math.min(Math.max(8, widthMm * 0.56), widthMm - 6);
    const slotH = Math.min(4.2, Math.max(2.8, holeMarginMm * 0.36));
    cut = Manifold.extrude(CrossSection.evenOdd([stadiumSlotPoly(0, holeY, slotW, slotH)]), thicknessMm + 2, 1).translate([0, 0, -1]);
  } else if (holeKind === "single_hole") {
    const d = Math.min(5.0, Math.max(3.2, holeMarginMm * 0.42));
    cut = Manifold.cylinder(thicknessMm + 2, d / 2, d / 2, 24).translate([0, holeY, -1]);
  } else if (holeKind === "dual_hole") {
    const d = 3.2;
    const dx = Math.max(4.5, widthMm / 2 - 5.5);
    const c1 = Manifold.cylinder(thicknessMm + 2, d / 2, d / 2, 20).translate([-dx, holeY, -1]);
    const c2 = Manifold.cylinder(thicknessMm + 2, d / 2, d / 2, 20).translate([dx, holeY, -1]);
    cut = Manifold.union([c1, c2]);
  }
  if (!cut) return solid;
  const res = solid.subtract(cut);
  cut.delete?.();
  solid.delete?.();
  return res;
}

/**
 * Builds one 41–42° support-free 10-sided round mushroom-head pin (Dual-Lock principle) starting at z = baseZ.
 * 10 sides keep inscribed flat-to-flat diameter >= 95.1% of headD so diagonal click interference stays accurate.
 */
function buildSingleMushroomPin(Manifold: any, baseZ: number, stemD: number, headD: number, totalH: number): any {
  const stemR = stemD / 2;
  const headR = headD / 2;
  const flareH = Math.max(0.45, (headR - stemR) * 1.12); // ~41.5° printable without support!
  const capH = Math.max(0.42, totalH * 0.2);
  const stemH = Math.max(0.8, totalH - flareH - capH);
  const embed = 0.2;

  const s1 = Manifold.cylinder(stemH + embed, stemR, stemR, 10).translate([0, 0, baseZ - embed]);
  const s2 = Manifold.cylinder(flareH + 0.04, stemR, headR, 10).translate([0, 0, baseZ + stemH - 0.02]);
  const s3 = Manifold.cylinder(capH, headR, headR * 0.64, 10).translate([0, 0, baseZ + stemH + flareH]);
  const pin = Manifold.union([s1, s2, s3]);
  s1.delete?.();
  s2.delete?.();
  s3.delete?.();
  return pin;
}

/**
 * Builds a precision Keyhole Bayonet T-pin whose neck height matches the carrier lock ledge (+0.20 mm axial play)
 * and whose 45°-flared head seats flush inside the carrier's back recess without colliding during slide-lock.
 */
function buildBayonetTPin(
  Manifold: any,
  baseZ: number,
  neckR: number,
  headR: number,
  ledgeH: number,
  recessH: number
): any {
  const embed = 0.25;
  const neckH = ledgeH + 0.2;
  const availHeadH = Math.max(0.95, recessH - 0.15);
  const flareH = Math.min(availHeadH * 0.65, Math.max(0.45, (headR - neckR) * 0.88));
  const capH = Math.max(0.35, availHeadH - flareH);

  const s1 = Manifold.cylinder(neckH + embed, neckR, neckR, 16).translate([0, 0, baseZ - embed]);
  const s2 = Manifold.cylinder(flareH + 0.04, neckR, headR, 16).translate([0, 0, baseZ + neckH - 0.02]);
  const s3 = Manifold.cylinder(capH, headR, headR * 0.92, 16).translate([0, 0, baseZ + neckH + flareH]);
  const pin = Manifold.union([s1, s2, s3]);
  s1.delete?.();
  s2.delete?.();
  s3.delete?.();
  return pin;
}

function buildMushroomPinArray(
  Manifold: any,
  baseZ: number,
  areaMinX: number,
  areaMaxX: number,
  areaMinY: number,
  areaMaxY: number,
  strength: SwapSnapStrength,
  outline: { widthMm: number; lengthMm: number; cornerRadiusMm: number },
  staggerHalfPitch = false
): { pinsSolid: any; pinCount: number; preset: { stemD: number; headD: number; pitch: number; pinH: number } } {
  const preset = SNAP_PRESETS[strength];
  const inset = preset.headD / 2 + 1.05;
  const usableW = Math.max(preset.pitch, areaMaxX - areaMinX - inset * 2);
  const usableH = Math.max(preset.pitch, areaMaxY - areaMinY - inset * 2);
  let c = Math.max(2, Math.floor(usableW / preset.pitch) + 1);
  let r = Math.max(2, Math.floor(usableH / preset.pitch) + 1);
  // Keep exact nominal pitch so diagonal snap interference NEVER gets diluted on larger pads!
  const stepPitch = preset.pitch;
  if (staggerHalfPitch) {
    // Half-pitch interior grid (c-1) × (r-1): lands dead-center between every 4 carrier pins for 100% FLUSH alignment!
    c = Math.max(2, c - 1);
    r = Math.max(2, r - 1);
  }

  const startX = (areaMinX + areaMaxX) / 2 - ((c - 1) * stepPitch) / 2;
  const startY = (areaMinY + areaMaxY) / 2 - ((r - 1) * stepPitch) / 2;

  const proto = buildSingleMushroomPin(Manifold, baseZ, preset.stemD, preset.headD, preset.pinH);
  const instances: any[] = [];
  // Same rounding as roundedRectPoly: a pin beyond a strongly rounded corner would stand beside the plate
  const cornerR = Math.min(outline.cornerRadiusMm, outline.widthMm / 2 - 0.1, outline.lengthMm / 2 - 0.1);
  const standsOnPlate = (x: number, y: number) => {
    const dx = Math.abs(x) - (outline.widthMm / 2 - cornerR);
    const dy = Math.abs(y) - (outline.lengthMm / 2 - cornerR);
    return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) + preset.stemD / 2 <= cornerR;
  };
  for (let ix = 0; ix < c; ix++) {
    for (let iy = 0; iy < r; iy++) {
      const x = startX + ix * stepPitch;
      const y = startY + iy * stepPitch;
      if (standsOnPlate(x, y)) instances.push(proto.translate([x, y, 0]));
    }
  }
  proto.delete?.();

  // Combine pin instances via manifold-3d batch union
  const pinsSolid = Manifold.union(instances);
  for (const inst of instances) inst.delete?.();
  return { pinsSolid, pinCount: instances.length, preset: { ...preset, pitch: stepPitch } };
}

/** Pocket for the text inlay: starts 0.02 mm below the plate and is 0.01 mm deeper than the inlay, however thin that is. */
function inlayPocketCutter(textSolid: any, inlayDepth: number): any {
  return textSolid.scale([1, 1, (inlayDepth + 0.03) / inlayDepth]).translate([0, 0, -0.02]);
}

function buildTextSolids(
  Manifold: any,
  CrossSection: any,
  text: string,
  fontSizeMm: number,
  areaWidthMm: number,
  areaHeightMm: number,
  vertical: boolean,
  extrudeHeightMm: number,
  mirrorX: boolean,
  issues: StructuredIssue[]
): any | null {
  const clean = text.trim();
  if (!clean) return null;
  reportMissingGlyphs(issues, clean, "/parameters/labelText");

  const maxSpan = (vertical ? areaHeightMm : areaWidthMm) * 0.82;
  const maxCross = (vertical ? areaWidthMm : areaHeightMm) * 0.72;
  let size = Math.max(4, Math.min(fontSizeMm, maxCross));

  let shaped = buildTextContoursMm(clean, size, { curveSteps: 6 });

  if (shaped.polygons.length === 0) return null;

  if (shaped.boundsMm.width > maxSpan && shaped.boundsMm.width > 0.1) {
    size = Math.max(4, size * (maxSpan / shaped.boundsMm.width));
    shaped = buildTextContoursMm(clean, size, { curveSteps: 6 });
  }
  if (shaped.polygons.length === 0) return null;

  // 4 mm letters are the smallest that print cleanly; a text that is still too long then must not run over the plate
  const hardSpan = (vertical ? areaHeightMm : areaWidthMm) * 0.94;
  if (shaped.boundsMm.width > hardSpan) {
    issues.push({
      code: "LABEL.TEXT_OVERFLOW",
      severity: "blocker",
      fieldPaths: ["/parameters/labelText"],
      messageKey: `Der Text „${clean}“ braucht bei 4 mm Schrift ${Math.ceil(shaped.boundsMm.width)} mm, auf dem Schild sind ${Math.floor(hardSpan)} mm frei.`,
      messageParams: { neededMm: Math.ceil(shaped.boundsMm.width), availableMm: Math.floor(hardSpan) },
      suggestedAction: vertical ? "Text kürzen oder das Schild verlängern." : "Text kürzen, das Schild verbreitern oder den Text hochkant setzen.",
    });
    shaped = buildTextContoursMm(clean, size * (hardSpan / shaped.boundsMm.width), { curveSteps: 6 });
    if (shaped.polygons.length === 0) return null;
  }

  const cx = (shaped.boundsMm.minX + shaped.boundsMm.maxX) / 2;
  const cy = (shaped.boundsMm.minY + shaped.boundsMm.maxY) / 2;

  const transformed = shaped.polygons.map((poly) =>
    poly.map(([px, py]): [number, number] => {
      const lx = px - cx;
      const ly = py - cy;
      // Rotate -90° for vertical keychain strip reading top-to-bottom like "Lucy"
      let x = vertical ? ly : lx;
      let y = vertical ? -lx : ly;
      if (mirrorX) x = -x;
      return [x, y];
    })
  );

  // Use EvenOdd winding for clean font glyph holes (O, A, B, e, y)
  const cs = CrossSection.evenOdd(transformed);
  const solid = Manifold.extrude(cs, extrudeHeightMm, 1);
  cs.delete?.();
  return solid;
}

export async function buildSwapTagGeometry(request: GeometryRequest): Promise<GeometryResult> {
  return withManifoldScope((wasm) => withTextFont(request.parameters?.textFontId, () => buildSwapTagGeometrySync(request, wasm)));
}

function buildSwapTagGeometrySync(request: GeometryRequest, mod: ManifoldWasm): GeometryResult {
  const started = Date.now();
  const validation = validateSwapTagParameters(request.parameters);
  const p = validation.params;
  const issues: StructuredIssue[] = [...validation.issues];
  const inputDigest = computeInputDigest({ module: SWAP_TAGS_MODULE_ID, version: SWAP_TAGS_MODULE_VERSION, params: p });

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

  const { isTestPad, w, totalL, holeZone, activeL } = swapTagZones(p);
  const gapX = 8;

  const includeCarrier = isTestPad || p.outputMode === "both" || p.outputMode === "carrier_only";
  const includePlate = isTestPad || p.outputMode === "both" || p.outputMode === "plate_only";
  const carrierOffsetX = includeCarrier && includePlate ? -(w / 2 + gapX / 2) : 0;
  const plateOffsetX = includeCarrier && includePlate ? w / 2 + gapX / 2 : 0;

  const parts: GeometryPart[] = [];
  let pinCountMeta = 0;

  if (p.connectorKind === "mushroom_lock") {
    // 1. CARRIER STRIP (with hole at +Y + mushroom pins on active zone facing +Z)
    if (includeCarrier) {
      const basePoly = roundedRectPoly(w, totalL, p.cornerRadiusMm);
      let carrier = Manifold.extrude(CrossSection.evenOdd([basePoly]), p.carrierThicknessMm, 1);
      carrier = subtractCarrierHoles(Manifold, CrossSection, carrier, w, totalL, p.carrierThicknessMm, isTestPad ? "none" : p.holeKind, holeZone);

      const activeMinY = -totalL / 2;
      const activeMaxY = totalL / 2 - holeZone;
      const { pinsSolid, pinCount } = buildMushroomPinArray(Manifold, p.carrierThicknessMm, -w / 2, w / 2, activeMinY, activeMaxY, p.snapStrength, {
        widthMm: w,
        lengthMm: totalL,
        cornerRadiusMm: p.cornerRadiusMm,
      });
      pinCountMeta = pinCount;

      const combined = Manifold.union([carrier, pinsSolid]).translate([carrierOffsetX, 0, 0]);
      carrier.delete?.();
      pinsSolid.delete?.();
      const extracted = extractSolidFromManifold(combined);
      combined.delete?.();
      parts.push(
        buildGeometryPart(
          "carrier_mushroom",
          isTestPad ? "Pilzkopf Testpad A" : "Trägerstreifen (Pilzkopf)",
          "body",
          extracted,
          p.materials.carrierHex,
          ["carrier_mushroom"]
        )
      );
    }

    // 2. EXCHANGEABLE MOTIF PLATE (Face-Down Inlay at Z=0 + Mushroom Pins on back facing +Z — ZERO SUPPORTS!)
    if (includePlate) {
      const platePoly = roundedRectPoly(w, activeL, p.cornerRadiusMm);
      let plate = Manifold.extrude(CrossSection.evenOdd([platePoly]), p.plateThicknessMm, 1);

      // Optional Face-Down multi-color text inlay at Z = 0..0.6 mm (mirrored so it reads right-way-round when flipped!)
      const inlayDepth = Math.min(0.6, p.plateThicknessMm * 0.45);
      const textSolid = !isTestPad && p.labelText.trim()
        ? buildTextSolids(Manifold, CrossSection, p.labelText, p.fontSizeMm, w, activeL, p.textVertical, inlayDepth, true, issues)
        : null;

      if (textSolid) {
        const cutter = inlayPocketCutter(textSolid, inlayDepth);
        const carved = plate.subtract(cutter);
        cutter.delete?.();
        plate.delete?.();
        plate = carved;

        const inlayPlaced = textSolid.translate([plateOffsetX, -holeZone / 2, 0]);
        const extractedInlay = extractSolidFromManifold(inlayPlaced);
        inlayPlaced.delete?.();
        textSolid.delete?.();
        parts.push(
          buildGeometryPart(
            "plate_inlay_text",
            `Wechselschild-Schrift (${p.labelText.trim()})`,
            "insert",
            extractedInlay,
            p.materials.textHex,
            ["plate_inlay_text"]
          )
        );
      }

      const { pinsSolid } = buildMushroomPinArray(
        Manifold, p.plateThicknessMm, -w / 2, w / 2, -activeL / 2, activeL / 2, p.snapStrength,
        { widthMm: w, lengthMm: activeL, cornerRadiusMm: p.cornerRadiusMm },
        true
      );
      const combinedPlate = Manifold.union([plate, pinsSolid]).translate([plateOffsetX, -holeZone / 2, 0]);
      plate.delete?.();
      pinsSolid.delete?.();
      const extractedPlate = extractSolidFromManifold(combinedPlate);
      combinedPlate.delete?.();
      parts.push(
        buildGeometryPart(
          "plate_mushroom",
          isTestPad ? "Pilzkopf Testpad B" : p.labelText.trim() ? `Wechselschild „${p.labelText.trim()}“` : "Pilzkopf-Gegenpad",
          "body",
          extractedPlate,
          p.materials.plateHex,
          ["plate_mushroom"]
        )
      );
    }
  } else if (p.connectorKind === "dovetail_slide") {
    const carrierBase = Math.max(1.6, p.carrierThicknessMm);
    const railWall = Math.max(2.6, Math.min(4.2, w * 0.15));
    const { slotH, bevel } = dovetailSize(p.plateThicknessMm); // ~45° support-free dovetail angle
    const innerTopW = Math.max(8, w - railWall * 2);
    const innerBotW = innerTopW + bevel * 2;

    if (includeCarrier) {
      const carrierH = carrierBase + slotH + 0.5;
      const basePoly = roundedRectPoly(w, totalL, p.cornerRadiusMm);
      let carrier = Manifold.extrude(CrossSection.evenOdd([basePoly]), carrierH, 1);
      carrier = subtractCarrierHoles(Manifold, CrossSection, carrier, w, totalL, carrierH, p.holeKind, holeZone);

      // Cut open the top of the hole tab so only the active zone has the rail walls
      if (holeZone > 0.5) {
        const tabTrim = Manifold.cube([w + 4, holeZone + 2, slotH + 2], true).translate([
          0,
          totalL / 2 - holeZone / 2 + 1,
          carrierBase + (slotH + 2) / 2,
        ]);
        const trimmed = carrier.subtract(tabTrim);
        tabTrim.delete?.();
        carrier.delete?.();
        carrier = trimmed;
      }

      // Carve exact 45° dovetail channel (height = slotH) + clean straight top opening above slotH (leaving 2.5 mm end-stop)
      const endStopY = totalL / 2 - holeZone - 2.5;
      const grooveLen = activeL - 2.5 + 4;
      const grooveProfile: Array<[number, number]> = [
        [-innerBotW / 2, 0],
        [innerBotW / 2, 0],
        [innerTopW / 2, slotH],
        [innerTopW / 2, slotH + 1.4],
        [-innerTopW / 2, slotH + 1.4],
        [-innerTopW / 2, slotH],
      ];
      const groove = Manifold.extrude(CrossSection.evenOdd([grooveProfile]), grooveLen, 1)
        .rotate([90, 0, 0])
        .translate([0, endStopY, carrierBase]);
      const finalCarrier = carrier.subtract(groove).translate([carrierOffsetX, 0, 0]);
      groove.delete?.();
      carrier.delete?.();

      const extracted = extractSolidFromManifold(finalCarrier);
      finalCarrier.delete?.();
      parts.push(
        buildGeometryPart(
          "carrier_dovetail",
          "Schwalbenschwanz-Träger",
          "body",
          extracted,
          p.materials.carrierHex,
          ["carrier_dovetail"]
        )
      );
    }

    if (includePlate) {
      // Exact parallel 45° dovetail walls inset perpendicularly by clearanceMm (horizClr = clr * sqrt(2))
      const clr = p.clearanceMm;
      const horizClr = clr * DOVETAIL_SIDE_PER_PLAY;
      const plateH = slotH - 0.15;
      const plateBotW = Math.max(6, innerBotW - horizClr * 2);
      const plateTopW = Math.max(4, plateBotW - bevel * 2 * (plateH / slotH));
      const slideLen = Math.max(12, activeL - 3.0);
      const slideProfile: Array<[number, number]> = [
        [-plateBotW / 2, 0],
        [plateBotW / 2, 0],
        [plateTopW / 2, plateH],
        [-plateTopW / 2, plateH],
      ];
      const slidePlate = Manifold.extrude(CrossSection.evenOdd([slideProfile]), slideLen, 1)
        .rotate([90, 0, 0])
        .translate([plateOffsetX, slideLen / 2 - holeZone / 2, 0]);
      // Text on top of the slide plate, raised or level with it; its sunk part is cut from the plate (G6)
      const textSink = p.flatMarking ? flatMarkingDepthMm(plateH) : 0.05;
      const dovetailText = buildTextSolids(Manifold, CrossSection, p.labelText, p.fontSizeMm, plateTopW - 1.5, slideLen - 3, p.textVertical, p.flatMarking ? textSink + 0.05 : 0.7, false, issues);
      let dovetailTextPlaced = dovetailText ? dovetailText.translate([plateOffsetX, -holeZone / 2, plateH - textSink]) : null;
      const extractedPlate = extractSolidFromManifold(dovetailTextPlaced ? slidePlate.subtract(dovetailTextPlaced) : slidePlate);
      if (p.flatMarking && dovetailTextPlaced) dovetailTextPlaced = sinkMarking(slidePlate, dovetailTextPlaced).marking;
      slidePlate.delete?.();
      parts.push(
        buildGeometryPart(
          "plate_dovetail",
          `Einschub-Schild „${p.labelText.trim() || "Wechsel"}“`,
          "body",
          extractedPlate,
          p.materials.plateHex,
          ["plate_dovetail"]
        )
      );

      if (dovetailTextPlaced) {
        const extractedText = extractSolidFromManifold(dovetailTextPlaced);
        dovetailTextPlaced.delete?.();
        dovetailText?.delete?.();
        parts.push(
          buildGeometryPart(
            "plate_dovetail_text",
            `Beschriftung (${p.labelText.trim()})`,
            "insert",
            extractedText,
            p.materials.textHex,
            ["plate_dovetail_text"]
          )
        );
      }
    }
  } else if (p.connectorKind === "snap_pin") {
    const carrierH = Math.max(2.4, p.carrierThicknessMm);
    const ledgeH = Math.max(0.9, Math.min(1.15, carrierH * 0.42));
    const recessH = carrierH - ledgeH;
    const pinY = bayonetPinY(w, activeL, p.clearanceMm)!; // validation has refused tags that are too short
    const { headR, neckR } = bayonetRadii(w);
    const slideShift = BAYONET_SLIDE_MM;

    if (includeCarrier) {
      const basePoly = roundedRectPoly(w, totalL, p.cornerRadiusMm);
      let carrier = Manifold.extrude(CrossSection.evenOdd([basePoly]), carrierH, 1);
      carrier = subtractCarrierHoles(Manifold, CrossSection, carrier, w, totalL, carrierH, p.holeKind, holeZone);

      // 2 Keyhole bayonet cutouts: entry circle (headR + clr) + narrow lock slot (neckR + clr) shifted by -slideShift
      const clr = p.clearanceMm;
      const cuts: any[] = [];
      for (const py of pinY.map((y) => y - holeZone / 2)) {
        const entryHole = Manifold.cylinder(carrierH + 2, headR + clr, headR + clr, 24).translate([0, py, -1]);
        const neckSlot = Manifold.extrude(
          CrossSection.evenOdd([stadiumSlotPoly(0, py - slideShift / 2, (neckR + clr) * 2, slideShift + (neckR + clr) * 2)]),
          carrierH + 2,
          1
        ).translate([0, 0, -1]);
        // Back recess (z = 0..recessH) so the T-head clears the front lock ledge and locks 100% flush!
        const recess = Manifold.extrude(
          CrossSection.evenOdd([stadiumSlotPoly(0, py - slideShift / 2, (headR + clr) * 2, slideShift + (headR + clr) * 2)]),
          recessH + 0.05,
          1
        ).translate([0, 0, -0.05]);
        cuts.push(entryHole, neckSlot, recess);
      }
      const cutUnion = Manifold.union(cuts);
      for (const c of cuts) c.delete?.();
      const finalCarrier = carrier.subtract(cutUnion).translate([carrierOffsetX, 0, 0]);
      cutUnion.delete?.();
      carrier.delete?.();
      const extracted = extractSolidFromManifold(finalCarrier);
      finalCarrier.delete?.();
      parts.push(
        buildGeometryPart(
          "carrier_bayonet",
          "Bajonett-Träger (Schlüsselloch)",
          "body",
          extracted,
          p.materials.carrierHex,
          ["carrier_bayonet"]
        )
      );
    }

    if (includePlate) {
      const platePoly = roundedRectPoly(w, activeL, p.cornerRadiusMm);
      let plate = Manifold.extrude(CrossSection.evenOdd([platePoly]), p.plateThicknessMm, 1);

      // Face-down text inlay at Z=0
      const inlayDepth = Math.min(0.6, p.plateThicknessMm * 0.45);
      const textSolid = buildTextSolids(Manifold, CrossSection, p.labelText, p.fontSizeMm, w, activeL, p.textVertical, inlayDepth, true, issues);
      if (textSolid) {
        const cutter = inlayPocketCutter(textSolid, inlayDepth);
        const carved = plate.subtract(cutter);
        cutter.delete?.();
        plate.delete?.();
        plate = carved;
        const placed = textSolid.translate([plateOffsetX, -holeZone / 2, 0]);
        const extractedInlay = extractSolidFromManifold(placed);
        placed.delete?.();
        textSolid.delete?.();
        parts.push(
          buildGeometryPart(
            "plate_bayonet_text",
            `Beschriftung (${p.labelText.trim()})`,
            "insert",
            extractedInlay,
            p.materials.textHex,
            ["plate_bayonet_text"]
          )
        );
      }

      // 2 precision T-Head bayonet pins matched to ledgeH + recessH so they lock flush without ledge collision!
      const pins: any[] = [];
      for (const relY of pinY) {
        const pin = buildBayonetTPin(Manifold, p.plateThicknessMm, neckR, headR, ledgeH, recessH).translate([0, relY, 0]);
        pins.push(pin);
      }
      const combined = Manifold.union([plate, ...pins]).translate([plateOffsetX, -holeZone / 2, 0]);
      plate.delete?.();
      for (const pin of pins) pin.delete?.();
      const extractedPlate = extractSolidFromManifold(combined);
      combined.delete?.();
      parts.push(
        buildGeometryPart(
          "plate_bayonet",
          `Bajonett-Wechselschild „${p.labelText.trim() || "Motiv"}“`,
          "body",
          extractedPlate,
          p.materials.plateHex,
          ["plate_bayonet"]
        )
      );
    }
  } else {
    // magnet_swap: Neodymium pockets + 2 anti-rotation alignment pins!
    const magR = (p.magnetDiameterMm + p.clearanceMm) / 2;
    const magY = Math.min(Math.max(magR + 3, activeL * 0.25), activeL / 2 - magR - MAGNET_RIM_MM);
    const alignX = Math.max(4, w / 2 - 4.2);
    // Blind holes for the alignment pins: at least 0.6 mm of a thin plate stays above them, the pins follow
    const alignHoleMm = Math.min(1.5, p.plateThicknessMm - 0.6);
    const alignPinMm = alignHoleMm - 0.3;

    if (includeCarrier) {
      const basePoly = roundedRectPoly(w, totalL, p.cornerRadiusMm);
      let carrier = Manifold.extrude(CrossSection.evenOdd([basePoly]), p.carrierThicknessMm, 1);
      carrier = subtractCarrierHoles(Manifold, CrossSection, carrier, w, totalL, p.carrierThicknessMm, p.holeKind, holeZone);

      const m1 = Manifold.cylinder(p.magnetDepthMm + 0.5, magR, magR, 32).translate([0, -holeZone / 2 + magY, p.carrierThicknessMm - p.magnetDepthMm]);
      const m2 = Manifold.cylinder(p.magnetDepthMm + 0.5, magR, magR, 32).translate([0, -holeZone / 2 - magY, p.carrierThicknessMm - p.magnetDepthMm]);
      const pockets = Manifold.union([m1, m2]);
      m1.delete?.();
      m2.delete?.();
      const carved = carrier.subtract(pockets);
      pockets.delete?.();
      carrier.delete?.();

      // 2 conical alignment pins (anti-twist)
      const a1 = Manifold.cylinder(alignPinMm + 0.1, 1.4, 1.0, 16).translate([-alignX, -holeZone / 2, p.carrierThicknessMm - 0.1]);
      const a2 = Manifold.cylinder(alignPinMm + 0.1, 1.4, 1.0, 16).translate([alignX, -holeZone / 2, p.carrierThicknessMm - 0.1]);
      const finalCarrier = Manifold.union([carved, a1, a2]).translate([carrierOffsetX, 0, 0]);
      carved.delete?.();
      a1.delete?.();
      a2.delete?.();

      const extracted = extractSolidFromManifold(finalCarrier);
      finalCarrier.delete?.();
      parts.push(
        buildGeometryPart(
          "carrier_magnet",
          `Magnet-Träger (2× Ø ${p.magnetDiameterMm} mm)`,
          "body",
          extracted,
          p.materials.carrierHex,
          ["carrier_magnet"]
        )
      );
    }

    if (includePlate) {
      const platePoly = roundedRectPoly(w, activeL, p.cornerRadiusMm);
      let plate = Manifold.extrude(CrossSection.evenOdd([platePoly]), p.plateThicknessMm, 1);

      // Opposite magnet pockets + alignment holes on bottom (Z=0)
      const m1 = Manifold.cylinder(p.magnetDepthMm + 0.2, magR, magR, 32).translate([0, magY, -0.1]);
      const m2 = Manifold.cylinder(p.magnetDepthMm + 0.2, magR, magR, 32).translate([0, -magY, -0.1]);
      const h1 = Manifold.cylinder(alignHoleMm + 0.1, 1.4 + p.clearanceMm, 1.4 + p.clearanceMm, 16).translate([-alignX, 0, -0.1]);
      const h2 = Manifold.cylinder(alignHoleMm + 0.1, 1.4 + p.clearanceMm, 1.4 + p.clearanceMm, 16).translate([alignX, 0, -0.1]);
      const cuts = Manifold.union([m1, m2, h1, h2]);
      m1.delete?.();
      m2.delete?.();
      h1.delete?.();
      h2.delete?.();
      const carved = plate.subtract(cuts).translate([plateOffsetX, -holeZone / 2, 0]);
      cuts.delete?.();
      plate.delete?.();

      // Text on top of the magnet plate, raised or level with it; its sunk part is cut from the plate (G6)
      const pocketMm = Math.max(p.magnetDepthMm, alignHoleMm);
      const textSink = p.flatMarking ? flatMarkingDepthMm(p.plateThicknessMm - pocketMm) : 0.05;
      if (p.flatMarking && p.labelText.trim()) reportShallowFlatMarking(issues, "LABEL.FLAT_SHALLOW", "/parameters/plateThicknessMm", textSink, Math.max(p.magnetDepthMm, 1.5) + 0.8);
      const magnetText = buildTextSolids(Manifold, CrossSection, p.labelText, p.fontSizeMm, w - 3, activeL - 4, p.textVertical, p.flatMarking ? textSink + 0.05 : 0.7, false, issues);
      let magnetTextPlaced = magnetText ? magnetText.translate([plateOffsetX, -holeZone / 2, p.plateThicknessMm - textSink]) : null;
      const extractedPlate = extractSolidFromManifold(magnetTextPlaced ? carved.subtract(magnetTextPlaced) : carved);
      if (p.flatMarking && magnetTextPlaced) magnetTextPlaced = sinkMarking(carved, magnetTextPlaced).marking;
      carved.delete?.();
      parts.push(
        buildGeometryPart(
          "plate_magnet",
          `Magnet-Wechselschild „${p.labelText.trim() || "Motiv"}“`,
          "body",
          extractedPlate,
          p.materials.plateHex,
          ["plate_magnet"]
        )
      );

      if (magnetTextPlaced) {
        const extractedText = extractSolidFromManifold(magnetTextPlaced);
        magnetTextPlaced.delete?.();
        magnetText?.delete?.();
        parts.push(
          buildGeometryPart(
            "plate_magnet_text",
            `Beschriftung (${p.labelText.trim()})`,
            "insert",
            extractedText,
            p.materials.textHex,
            ["plate_magnet_text"]
          )
        );
      }
    }
  }

  if (p.flatMarking && (p.connectorKind === "dovetail_slide" || p.connectorKind === "magnet_swap") && p.outputMode !== "carrier_only" && p.labelText.trim()) {
    reportFlatMarkingColor(issues, "LABEL.FLAT_SAME_COLOR", "/parameters/materials", p.materials.plateHex, p.materials.textHex);
  }
  const geomIssues = validateGeometryParts(parts, {}, request);
  issues.push(...geomIssues, ...largestPartVolumeHint(parts));
  const geomOk = !geomIssues.some((i) => i.severity === "blocker");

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
    : [w, totalL, p.carrierThicknessMm];

  const svgTopView = buildSwapTagPreviewSvg(p);

  return {
    requestId: request.requestId,
    revisionId: request.revisionId,
    inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: dims,
    issues,
    svgTopView,
    metadata: {
      connectorKind: p.connectorKind,
      outputMode: p.outputMode,
      pinCountPerSide: pinCountMeta,
      supportFree: true,
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "Parameter gültig." },
      geometry: {
        area: "geometry",
        status: geomOk ? "passed" : "failed",
        notes: `${parts.length} wasserdichte Körper · supportfrei flach auf Z=0${
          p.connectorKind === "mushroom_lock" ? ` (${pinCountMeta} Pilzköpfe/Seite)` : ` (Spiel ${p.clearanceMm} mm)`
        }.`,
      },
      slicer: { area: "slicer", status: "not_run", notes: "Im Slicer prüfen (Empfehlung: 0,12–0,16 mm bei Pilzkopf)." },
      physical_print: { area: "physical_print", status: "not_run", notes: "Optional über Klick-Testpad (22×22 mm) prüfen." },
    },
    durationMs: Date.now() - started,
  };
}

export function buildSwapTagPreviewSvg(p: SwapTagParameters): string {
  const safeText = (p.labelText || "").replace(/[<>&"]/g, "");
  const carrierC = p.materials.carrierHex || "#1E293B";
  const plateC = p.materials.plateHex || "#1D78D8";
  const textC = p.materials.textHex || "#DC2626";

  const dots: string[] = [];
  if (p.connectorKind === "mushroom_lock") {
    for (let x = 44; x <= 96; x += 10) {
      for (let y = 44; y <= 130; y += 10) {
        dots.push(`<circle cx="${x}" cy="${y}" r="2.1" fill="#94a3b8" opacity="0.85"/>`);
      }
    }
  } else if (p.connectorKind === "magnet_swap") {
    dots.push(`<circle cx="70" cy="64" r="10" fill="#0f172a" stroke="#94a3b8" stroke-width="2"/>`);
    dots.push(`<circle cx="70" cy="112" r="10" fill="#0f172a" stroke="#94a3b8" stroke-width="2"/>`);
  } else if (p.connectorKind === "dovetail_slide") {
    dots.push(`<path d="M40 38 V136 M100 38 V136" stroke="#f97316" stroke-width="3" stroke-dasharray="5 3"/>`);
  } else {
    dots.push(`<circle cx="70" cy="64" r="7" fill="#0f172a"/><rect x="66.5" y="64" width="7" height="12" rx="3" fill="#0f172a"/>`);
    dots.push(`<circle cx="70" cy="108" r="7" fill="#0f172a"/><rect x="66.5" y="108" width="7" height="12" rx="3" fill="#0f172a"/>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 156" role="img" aria-label="Vorschau Wechselsystem">
    <rect x="34" y="14" width="72" height="128" rx="7" fill="${carrierC}" stroke="#64748b" stroke-width="2"/>
    ${p.holeKind !== "none" ? `<rect x="52" y="22" width="36" height="9" rx="4.5" fill="#f1f5f9"/>` : ""}
    ${dots.join("")}
    <rect x="148" y="34" width="72" height="108" rx="7" fill="${plateC}" stroke="#64748b" stroke-width="2"/>
    ${
      safeText
        ? `<text x="184" y="92" text-anchor="middle" fill="${textC}" font-family="Segoe UI, sans-serif" font-weight="800" font-size="18" transform="rotate(90 184 88)">${safeText.slice(0, 10)}</text>`
        : dots.join("").replace(/cx="(\d+)"/g, (_, v) => `cx="${Number(v) + 114}"`)
    }
    <text x="70" y="152" text-anchor="middle" fill="#475569" font-size="9" font-weight="700" font-family="Segoe UI, sans-serif">Träger</text>
    <text x="184" y="152" text-anchor="middle" fill="#475569" font-size="9" font-weight="700" font-family="Segoe UI, sans-serif">Wechselschild</text>
  </svg>`;
}

export function createSwapTagsModuleImplementation(): RegisteredModuleImplementation {
  return {
    manifest: SWAP_TAGS_MANIFEST,
    release: SWAP_TAGS_RELEASE,
    supersedes: ["1.0.0"],
    defaultParameters: DEFAULT_SWAP_TAG_PARAMETERS as unknown as Record<string, unknown>,
    validateParameters(parameters) {
      return validateSwapTagParameters(parameters).issues;
    },
    buildGeometry(request) {
      return buildSwapTagGeometry(request);
    },
    moderationChecklist: SWAP_TAGS_MODERATION_CHECKLIST,
  };
}

/**
 * Registers swap-tags@1.1.0 ("Steck- & Wechselsysteme") and seeds curated public catalog previews
 * so both guests and members can customize Pilzkopf-Anhänger & other swap systems right away.
 */
export function registerSwapTagsModule(platform: ForgePlatform): void {
  platform.registry.register(createSwapTagsModuleImplementation());

  const now = "2026-12-15T00:00:00.000Z";
  let sort = 40;
  for (const tpl of CURATED_SWAP_TAG_TEMPLATES) {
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
        SWAP_TAGS_MODULE_ID,
        SWAP_TAGS_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.category,
        tpl.approximateDimensionsMm,
        buildSwapTagPreviewSvg(tpl.parameters),
        JSON.stringify({ parameters: tpl.parameters }),
        sort++,
        now,
        now,
        now
      );
  }
}
