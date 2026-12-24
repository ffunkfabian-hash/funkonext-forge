import { mmText } from "./display.js";
import type { GeometryPart, StructuredIssue } from "./types.js";

export type KnownPrinterProfileId =
  | "universal-180"
  | "generic-220"
  | "generic-256"
  | "generic-300"
  | "prusa-mk4"
  | "bambu-a1-mini"
  | "bambu-p1s";
/** Bekanntes Profil oder eigener Bauraum als „custom:BreitexTiefexHöhe“ in mm, z. B. „custom:235x235x250“. */
export type PrinterProfileId = KnownPrinterProfileId | `custom:${string}`;
export type MaterialId = "PLA" | "PETG" | "TPU_95A" | "ASA";

export interface PrinterProfileSpec {
  id: PrinterProfileId;
  name: string;
  nominalVolumeMm: [number, number, number];
  /** Usable bed & height after keep-out margins (purge line, clips, cutter zone) */
  usableVolumeMm: [number, number, number];
  defaultNozzleMm: number;
  defaultLineWidthMm: number;
  enclosed: boolean;
  amsCapable: boolean;
  notes: string;
}

export interface MaterialSpec {
  id: MaterialId;
  label: string;
  requiresEnclosure: boolean;
  flexible: boolean;
  maxRecommendedTempC: number;
  outdoorSuitable: boolean;
  foodContactCertified: false;
  notes: string;
}

/** Passt auf praktisch jeden Drucker, unabhängig vom Hersteller. */
export const DEFAULT_PRINTER_PROFILE_ID: KnownPrinterProfileId = "universal-180";

function genericPrinter(id: KnownPrinterProfileId, name: string, edgeMm: number, usableMm: number): PrinterProfileSpec {
  return {
    id,
    name,
    nominalVolumeMm: [edgeMm, edgeMm, edgeMm],
    usableVolumeMm: [usableMm, usableMm, usableMm],
    defaultNozzleMm: 0.4,
    defaultLineWidthMm: 0.42,
    enclosed: false,
    amsCapable: false,
    notes: `Herstellerunabhängig, nutzbar sind ${usableMm} × ${usableMm} mm.`,
  };
}

/** Die beiden Bambu-Profile bleiben für ältere Projekte gültig, stehen aber nicht mehr in der Auswahl. */
export const PRINTER_PROFILES: Record<KnownPrinterProfileId, PrinterProfileSpec> = {
  "universal-180": genericPrinter("universal-180", "Alle gängigen Drucker (ab 180 × 180 mm)", 180, 176),
  "generic-256": genericPrinter("generic-256", "Drucker mit 256 × 256 mm", 256, 250),
  "generic-300": genericPrinter("generic-300", "Drucker mit 300 × 300 mm", 300, 294),
  "bambu-a1-mini": {
    id: "bambu-a1-mini",
    name: "Bambu Lab A1 mini (180 × 180 × 180 mm)",
    nominalVolumeMm: [180, 180, 180],
    usableVolumeMm: [176, 176, 176],
    defaultNozzleMm: 0.4,
    defaultLineWidthMm: 0.42,
    enclosed: false,
    amsCapable: true,
    notes: "Kompakter offener Drucker; 176 × 176 mm nutzbare Fläche inkl. Sicherheitsrand.",
  },
  "bambu-p1s": {
    id: "bambu-p1s",
    name: "Bambu Lab P1S / X1C (256 × 256 × 256 mm)",
    nominalVolumeMm: [256, 256, 256],
    usableVolumeMm: [250, 250, 250],
    defaultNozzleMm: 0.4,
    defaultLineWidthMm: 0.42,
    enclosed: true,
    amsCapable: true,
    notes: "Geschlossener Bauraum (auch für ASA/ABS geeignet), 250 × 250 mm nutzbar.",
  },
  "prusa-mk4": {
    id: "prusa-mk4",
    name: "Prusa MK4 / MK4S (250 × 210 × 220 mm)",
    nominalVolumeMm: [250, 210, 220],
    usableVolumeMm: [246, 206, 216],
    defaultNozzleMm: 0.4,
    defaultLineWidthMm: 0.45,
    enclosed: false,
    amsCapable: false,
    notes: "Offener Bettschubser mit hoher Maßhaltigkeit (MMU optional).",
  },
  "generic-220": {
    id: "generic-220",
    name: "Drucker mit 220 × 220 mm",
    nominalVolumeMm: [220, 220, 250],
    usableVolumeMm: [214, 214, 244],
    defaultNozzleMm: 0.4,
    defaultLineWidthMm: 0.42,
    enclosed: false,
    amsCapable: false,
    notes: "Typischer offener 220-mm-FDM-Drucker (z. B. Ender-Klasse).",
  },
};

/** Auswahl im Editor nach Druckbettgröße. Die Modelle sind nur Beispiele. */
export const PRINTER_CHOICES: ReadonlyArray<{ id: KnownPrinterProfileId; label: string }> = [
  { id: "universal-180", label: "Alle gängigen Drucker (ab 180 × 180 mm)" },
  { id: "generic-220", label: "220 × 220 mm (z. B. Creality Ender-3)" },
  { id: "prusa-mk4", label: "250 × 210 mm (z. B. Prusa MK4)" },
  { id: "generic-256", label: "256 × 256 mm (z. B. Elegoo Centauri Carbon, Bambu Lab P1S)" },
  { id: "generic-300", label: "300 × 300 mm (z. B. Creality K1 Max)" },
];

export const CUSTOM_PRINTER_BOUNDS = { min: 80, max: 1000, step: 1 } as const;
/** Rand, den Klammern, Reinigungslinie und Haftrand brauchen (beide Seiten zusammen). */
const CUSTOM_PRINTER_MARGIN_MM = 4;

export function customPrinterProfileId(widthMm: number, depthMm: number, heightMm: number): PrinterProfileId {
  const safe = (v: number) =>
    Math.round(Math.min(CUSTOM_PRINTER_BOUNDS.max, Math.max(CUSTOM_PRINTER_BOUNDS.min, Number.isFinite(v) ? v : 180)));
  return `custom:${safe(widthMm)}x${safe(depthMm)}x${safe(heightMm)}`;
}

export function parseCustomPrinter(id: unknown): [number, number, number] | null {
  const m = typeof id === "string" ? /^custom:(\d{2,4})x(\d{2,4})x(\d{2,4})$/.exec(id) : null;
  if (!m) return null;
  const volume = [Number(m[1]), Number(m[2]), Number(m[3])] as [number, number, number];
  return volume.every((v) => v >= CUSTOM_PRINTER_BOUNDS.min && v <= CUSTOM_PRINTER_BOUNDS.max) ? volume : null;
}

/** Gültige Druckerkennung oder die Vorgabe. Unbekannte Werte aus alten oder fremden Dateien fallen auf die Vorgabe zurück. */
export function resolvePrinterProfileId(
  value: unknown,
  fallback: PrinterProfileId = DEFAULT_PRINTER_PROFILE_ID
): PrinterProfileId {
  if (typeof value === "string" && (Object.hasOwn(PRINTER_PROFILES, value) || parseCustomPrinter(value))) {
    return value as PrinterProfileId;
  }
  return fallback;
}

export function getPrinterProfile(value: unknown): PrinterProfileSpec {
  const id = resolvePrinterProfileId(value);
  const volume = parseCustomPrinter(id);
  if (!volume) return PRINTER_PROFILES[id as KnownPrinterProfileId];
  const usable = volume.map((v) => v - CUSTOM_PRINTER_MARGIN_MM) as [number, number, number];
  return {
    ...PRINTER_PROFILES[DEFAULT_PRINTER_PROFILE_ID],
    id,
    name: `Eigener Drucker (${volume.join(" × ")} mm)`,
    nominalVolumeMm: volume,
    usableVolumeMm: usable,
    notes: `Eigene Angabe, nutzbar sind ${usable.join(" × ")} mm.`,
  };
}

/** Größe des Druckbetts für Texte, z. B. „220 × 220 mm“. */
export function printerBedText(value: unknown): string {
  const [w, d] = getPrinterProfile(value).nominalVolumeMm;
  return `${w} × ${d} mm`;
}

export const MATERIAL_SPECS: Record<MaterialId, MaterialSpec> = {
  PLA: {
    id: "PLA",
    label: "PLA (Standard)",
    requiresEnclosure: false,
    flexible: false,
    maxRecommendedTempC: 50,
    outdoorSuitable: false,
    foodContactCertified: false,
    notes: "Sehr maßhaltig und einfach zu drucken; verformt sich ab ca. 55 °C (nicht spülmaschinengeeignet).",
  },
  PETG: {
    id: "PETG",
    label: "PETG (zäh & leicht federnd)",
    requiresEnclosure: false,
    flexible: false,
    maxRecommendedTempC: 70,
    outdoorSuitable: true,
    foodContactCertified: false,
    notes: "Gute Zähigkeit für Klick-Verschlüsse, Scharniere & Garteneinsatz; nicht pauschal spülmaschinenfest.",
  },
  TPU_95A: {
    id: "TPU_95A",
    label: "TPU 95A (flexibel)",
    requiresEnclosure: false,
    flexible: true,
    maxRecommendedTempC: 75,
    outdoorSuitable: true,
    foodContactCertified: false,
    notes: "Biegsam – ideal für flexible Pilzkopf-Trägerstreifen und rutschfeste Füße.",
  },
  ASA: {
    id: "ASA",
    label: "ASA (UV- & hitzebeständig)",
    requiresEnclosure: true,
    flexible: false,
    maxRecommendedTempC: 90,
    outdoorSuitable: true,
    foodContactCertified: false,
    notes: "Witterungs- und UV-beständig; erfordert geschlossenen Bauraum mit Abluft/Filterung.",
  },
};

export type RiskClass =
  | "general"
  | "food_contact_notice"
  | "child_small_parts_notice"
  | "signage_non_certified"
  | "mechanical_non_structural";

export interface RiskNotice {
  riskClass: RiskClass;
  title: string;
  body: string;
}

export const RISK_CLASS_NOTICES: Record<RiskClass, RiskNotice> = {
  general: {
    riskClass: "general",
    title: "Allgemeiner FDM-3D-Druck",
    body: "Die Prüfung am Modell ersetzt keinen Probedruck auf deinem eigenen Drucker.",
  },
  food_contact_notice: {
    riskClass: "food_contact_notice",
    title: "Hinweis zu Lebensmittel- & Küchenanwendungen",
    body: "FDM-3D-Druckteile besitzen konstruktionsbedingt Schichtrillen und stellen allein durch die Filamentwahl keinen zertifizierten Bedarfsgegenstand nach EU-Lebensmittelkontakt-Verordnung dar. Bitte Nutzung, Hitze (kein heißes Spülwasser bei PLA), Hygiene und ggf. geeignete zugelassene Barrieren eigenverantwortlich prüfen.",
  },
  child_small_parts_notice: {
    riskClass: "child_small_parts_notice",
    title: "Hinweis zu Kleinteilen & Knet-/Spielanwendungen",
    body: "3D-gedruckte Teile sind kein geprüftes Spielzeug (keine EN-71-Zertifizierung). Abbrechende Kleinteile, Magnete und Quetschstellen an Scharnieren beachten – nicht unbeaufsichtigt für Kinder unter 3 Jahren geeignet.",
  },
  signage_non_certified: {
    riskClass: "signage_non_certified",
    title: "Hinweis zu Beschilderung & Symbolen",
    body: "Verwendet eigene, lizenzfreie Alltagspiktogramme (CC0). Keine behördliche oder gewerbliche Norm-Zertifizierung (kein Ersatz für gesetzlich vorgeschriebene oder nachleuchtende Sicherheitskennzeichnung nach ASR A1.3 / ISO 7010).",
  },
  mechanical_non_structural: {
    riskClass: "mechanical_non_structural",
    title: "Hinweis zu mechanischen Teilen & Halterungen",
    body: "Nur für leichte, nicht sicherheitskritische Alltagsanwendungen vorgesehen. Keine Last-, Dauerfestigkeits-, Elektroisolations- oder Brandschutzfreigabe.",
  },
};

export interface QualityGateSummary {
  g1Geometry: "passed" | "failed";
  g2Printability: "passed" | "warning" | "failed";
  g3Slicer: "not_run" | "verified";
  g4Physical: "not_run" | "verified";
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  riskClass: RiskClass;
  calibrationFixtureAvailable: boolean;
}

/** For generators without a choice of printer: says so when a part is larger than a small print bed. */
export function buildVolumeHint([dx, dy, dz]: [number, number, number]): StructuredIssue[] {
  const [ux, uy, uz] = getPrinterProfile(DEFAULT_PRINTER_PROFILE_ID).usableVolumeMm;
  if (((dx <= ux && dy <= uy) || (dy <= ux && dx <= uy)) && dz <= uz) return [];
  return [
    {
      code: "CORE.BUILD_VOLUME_EXCEEDED",
      severity: "warning",
      fieldPaths: ["/parameters"],
      messageKey: `Das Teil ist ${mmText(dx, 1)} × ${mmText(dy, 1)} × ${mmText(dz, 1)} mm groß. Auf ein kleines Druckbett (${printerBedText(DEFAULT_PRINTER_PROFILE_ID)}) passt es nicht. Prüfe, ob dein Drucker groß genug ist.`,
    },
  ];
}

/**
 * Shared G2 Printability Gate evaluating geometry dimensions, bed contact, wall thickness
 * and material compatibility against the selected printer & material profile (Audit Section 4).
 */
export function evaluatePrintabilityG2(input: {
  parts: GeometryPart[];
  dimensionsMm: [number, number, number];
  printerId?: PrinterProfileId;
  materialId?: MaterialId;
  minWallMm?: number;
  outdoorUse?: boolean;
  riskClass?: RiskClass;
  calibrationFixtureAvailable?: boolean;
}): { gate: QualityGateSummary; issues: StructuredIssue[] } {
  const printerId = resolvePrinterProfileId(input.printerId);
  const materialId: MaterialId =
    input.materialId && MATERIAL_SPECS[input.materialId] ? input.materialId : "PLA";
  const printer = getPrinterProfile(printerId);
  const material = MATERIAL_SPECS[materialId];
  const issues: StructuredIssue[] = [];

  const g1Ok =
    input.parts.length > 0 &&
    input.parts.every((p) => p.manifold && p.volumeMm3 > 0 && (p.mesh?.triangleCount ?? 0) > 0);

  const [dx, dy, dz] = input.dimensionsMm;
  const [ux, uy, uz] = printer.usableVolumeMm;

  // Check fits either normal or rotated 90° on build plate
  const fitsXY = (dx <= ux && dy <= uy) || (dy <= ux && dx <= uy);
  if (!fitsXY || dz > uz) {
    issues.push({
      code: "CORE.BUILD_VOLUME_EXCEEDED",
      severity: "blocker",
      fieldPaths: ["/parameters"],
      messageKey: `Das Modell ist zu groß für ein Druckbett mit ${printerBedText(printerId)}: Es braucht ${mmText(dx, 1)} × ${mmText(dy, 1)} × ${mmText(dz, 1)} mm, nutzbar sind ${ux} × ${uy} × ${uz} mm. Verkleinere es oder wähle unter „Dein Drucker“ einen größeren.`,
    });
  }

  // Check bed contact near Z = 0
  for (const part of input.parts) {
    if (part.role === "hardware_reference") continue;
    const minZ = part.boundsMm.min[2];
    if (minZ > 0.25 && part.role !== "insert") {
      issues.push({
        code: "CORE.BED_CONTACT_FLOATING",
        severity: "warning",
        fieldPaths: ["/parameters"],
        messageKey: `Teil „${part.nameKey}“ beginnt erst ${mmText(minZ)} mm über dem Druckbett und braucht Stützen oder eine andere Ausrichtung.`,
      });
    }
  }

  // Relative wall thickness check based on actual nozzle line width (Audit 4.1: never hardcoded absolute guarantee)
  if (input.minWallMm !== undefined) {
    const minTwoPerimeters = Number((printer.defaultLineWidthMm * 2).toFixed(2));
    if (input.minWallMm < printer.defaultLineWidthMm) {
      issues.push({
        code: "CORE.WALL_BELOW_LINE_WIDTH",
        severity: "blocker",
        fieldPaths: ["/parameters"],
        messageKey: `Die dünnste Wand (${mmText(input.minWallMm)} mm) ist schmaler als eine gedruckte Linie (${mmText(printer.defaultLineWidthMm)} mm).`,
      });
    } else if (input.minWallMm < minTwoPerimeters) {
      issues.push({
        code: "CORE.WALL_SINGLE_PERIMETER",
        severity: "warning",
        fieldPaths: ["/parameters"],
        messageKey: `Die dünnste Wand (${mmText(input.minWallMm)} mm) ist schmaler als zwei gedruckte Linien (${mmText(minTwoPerimeters)} mm). Mache sie dicker, wenn das Teil stabil sein soll.`,
      });
    }
  }

  // Enclosure check (Audit 5.6: never recommend ASA blindly for open printers!)
  if (material.requiresEnclosure && !printer.enclosed) {
    issues.push({
      code: "CORE.MATERIAL_REQUIRES_ENCLOSURE",
      severity: "warning",
      fieldPaths: ["/parameters/materialId"],
      messageKey: `${material.label} druckt nur in einem geschlossenen Drucker zuverlässig. Ist deiner offen, nimm besser PETG.`,
    });
  }

  if (input.outdoorUse && !material.outdoorSuitable) {
    issues.push({
      code: "CORE.OUTDOOR_MATERIAL_HINT",
      severity: "warning",
      fieldPaths: ["/parameters/materialId"],
      messageKey: `Für Außeneinsatz/Sonne ist ${material.label} nur eingeschränkt geeignet (erweicht ab ~${material.maxRecommendedTempC} °C). Empfehlung: PETG (oder ASA im geschlossenen Drucker).`,
    });
  }

  const hasBlocker = issues.some((i) => i.severity === "blocker");
  const hasWarn = issues.some((i) => i.severity === "warning");

  return {
    gate: {
      g1Geometry: g1Ok ? "passed" : "failed",
      g2Printability: hasBlocker ? "failed" : hasWarn ? "warning" : "passed",
      g3Slicer: "not_run",
      g4Physical: "not_run",
      printerProfileId: printerId,
      materialId,
      riskClass: input.riskClass ?? "general",
      calibrationFixtureAvailable: Boolean(input.calibrationFixtureAvailable),
    },
    issues,
  };
}

/**
 * Numeric parameter bounds shared by the generators and the editor panels (F6). The generators clamp to these
 * values and report violations; the panels use the same numbers for min/max/step so both never drift apart.
 * Pure data: importing it does not pull any generator code into the web bundle.
 */
export interface NumericParameterBounds {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export const SWAP_TAG_PARAMETER_BOUNDS = {
  widthMm: { min: 14, max: 120, step: 1 },
  lengthMm: { min: 16, max: 180, step: 1 },
  cornerRadiusMm: { min: 0, max: 20, step: 0.5 },
  carrierThicknessMm: { min: 0.7, max: 8, step: 0.1 },
  plateThicknessMm: { min: 0.8, max: 8, step: 0.1 },
  holeMarginMm: { min: 0, max: 40, step: 1 },
  clearanceMm: { min: 0.05, max: 0.8, step: 0.05 },
  magnetDiameterMm: { min: 3, max: 20, step: 0.5 },
  magnetDepthMm: { min: 1, max: 5, step: 0.1 },
  fontSizeMm: { min: 4, max: 32, step: 0.5 },
} as const satisfies Record<string, NumericParameterBounds>;

export const HINGE_BOX_PARAMETER_BOUNDS = {
  widthMm: { min: 24, max: 200, step: 1 },
  depthMm: { min: 16, max: 140, step: 1 },
  baseHeightMm: { min: 8, max: 80, step: 1 },
  lidHeightMm: { min: 5, max: 50, step: 1 },
  wallThicknessMm: { min: 1.2, max: 6, step: 0.2 },
  cornerRadiusMm: { min: 0, max: 40, step: 0.5 },
  hingeClearanceMm: { min: 0.22, max: 0.6, step: 0.02 },
} as const satisfies Record<string, NumericParameterBounds>;

export const STAMP_CRAFT_PARAMETER_BOUNDS = {
  diameterOrWidthMm: { min: 16, max: 280, step: 1 },
  lengthOrHeightMm: { min: 16, max: 260, step: 1 },
  depthOrThicknessMm: { min: 0.8, max: 35, step: 0.2 },
  reliefDepthMm: { min: 0.4, max: 10, step: 0.2 },
  clearanceMm: { min: 0.1, max: 0.9, step: 0.05 },
  stakeLengthMm: { min: 35, max: 150, step: 5 },
  plotterCardWidthMm: { min: 40, max: 220, step: 1 },
  plotterCardHeightMm: { min: 35, max: 220, step: 1 },
} as const satisfies Record<string, NumericParameterBounds>;

/**
 * What each stamp-craft product really allows, inside `STAMP_CRAFT_PARAMETER_BOUNDS`. Only fields the product uses are
 * listed. `embossing_folder` is the folder variant of `pattern_roller`.
 */
export const STAMP_CRAFT_KIND_PARAMETER_BOUNDS = {
  makers_mark: {
    depthOrThicknessMm: { min: 6.2, max: 35, step: 0.2 },
    reliefDepthMm: { min: 0.4, max: 3.5, step: 0.1 },
  },
  plant_marker: {
    diameterOrWidthMm: { min: 32, max: 280, step: 1 },
    lengthOrHeightMm: { min: 22, max: 260, step: 1 },
    depthOrThicknessMm: { min: 1.8, max: 35, step: 0.2 },
  },
  barista_stencil: {
    depthOrThicknessMm: { min: 0.8, max: 2.6, step: 0.2 },
  },
  cookie_cutter: {
    diameterOrWidthMm: { min: 30, max: 280, step: 1 },
    lengthOrHeightMm: { min: 30, max: 260, step: 1 },
    depthOrThicknessMm: { min: 10, max: 24, step: 0.5 },
  },
  clay_mold: {
    diameterOrWidthMm: { min: 36, max: 90, step: 1 },
    depthOrThicknessMm: { min: 8, max: 18, step: 0.5 },
    reliefDepthMm: { min: 3, max: 10, step: 0.2 },
  },
  pattern_roller: {
    diameterOrWidthMm: { min: 24, max: 68, step: 1 },
    lengthOrHeightMm: { min: 20, max: 130, step: 1 },
    reliefDepthMm: { min: 0.6, max: 2.4, step: 0.1 },
  },
  embossing_folder: {
    depthOrThicknessMm: { min: 1.8, max: 4, step: 0.2 },
    reliefDepthMm: { min: 0.5, max: 1, step: 0.1 },
  },
  slide_door_sign: {
    diameterOrWidthMm: { min: 90, max: 220, step: 1 },
    lengthOrHeightMm: { min: 28, max: 70, step: 1 },
    depthOrThicknessMm: { min: 2.4, max: 35, step: 0.2 },
  },
} as const satisfies Record<string, Partial<Record<keyof typeof STAMP_CRAFT_PARAMETER_BOUNDS, NumericParameterBounds>>>;

/**
 * What "without relief" means for a stamp-craft product: signs keep icon and text, level with the surface in their own
 * colour; tools that press a motif into something get a smooth face. Null where the relief is the whole product.
 */
export function craftFlatKind(craftKind: string, outputMode: string): "inlay" | "smooth" | null {
  if (craftKind === "plant_marker" || craftKind === "slide_door_sign") return "inlay";
  if (craftKind === "cookie_cutter") return "smooth";
  if (craftKind === "makers_mark") return outputMode === "handle_only" || outputMode === "coupling_test" ? null : "smooth";
  if (craftKind === "pattern_roller") return outputMode === "embossing_folder" ? null : "smooth";
  return null;
}

export const BRICK_BUILDER_PARAMETER_BOUNDS = {
  studDiameterMm: { min: 4.7, max: 4.98, step: 0.02 },
  wallThicknessMm: { min: 1.1, max: 2.2, step: 0.1 },
  studsX: { min: 1, max: 10, step: 1 },
  studsY: { min: 1, max: 10, step: 1 },
  platesH: { min: 1, max: 6, step: 1 },
} as const satisfies Record<string, NumericParameterBounds>;

/** Size bounds depend on the gadget family; `defaultValue` is the family's start size. */
export const GADGET_SIZE_BOUNDS = {
  dice_d6: { min: 14, max: 32, step: 1, defaultValue: 18 },
  chess_piece: { min: 18, max: 36, step: 1, defaultValue: 24 },
  shopping_token: { min: 20, max: 30, step: 1, defaultValue: 24 },
  whistle: { min: 42, max: 64, step: 1, defaultValue: 52 },
  gyro_fidget: { min: 34, max: 58, step: 2, defaultValue: 44 },
  pocket_stand: { min: 54, max: 78, step: 2, defaultValue: 64 },
  // The coin and `bodyScalePct` set the size of these two
  coin_slide: { min: 20, max: 30, step: 1, defaultValue: 24 },
  body: { min: 14, max: 78, step: 1, defaultValue: 24 },
} as const satisfies Record<string, NumericParameterBounds & { defaultValue: number }>;

export const GADGET_PARAMETER_BOUNDS = {
  holderClearanceMm: { min: 0.18, max: 0.5, step: 0.02 },
  pipDepthMm: { min: 0.55, max: 1.35, step: 0.05 },
  gyroHeightMm: { min: 9, max: 15, step: 0.5 },
  gyroClearanceMm: { min: 0.3, max: 0.55, step: 0.02 },
  slotWidthMm: { min: 9.5, max: 14.5, step: 0.5 },
  tiltAngleDeg: { min: 56, max: 74, step: 1 },
  whistleWidthMm: { min: 15, max: 22, step: 1 },
  coinDiameterMm: { min: 20, max: 29, step: 0.05 },
  coinThicknessMm: { min: 1.8, max: 3.2, step: 0.05 },
  coinSideClearanceMm: { min: 0.18, max: 0.7, step: 0.01 },
  coinTopClearanceMm: { min: 0.2, max: 0.75, step: 0.01 },
  ringMm: { min: 3, max: 8, step: 0.1 },
  ringLengthMm: { min: 3, max: 14, step: 0.1 },
  bodyScalePct: { min: 50, max: 220, step: 5 },
} as const satisfies Record<string, NumericParameterBounds>;

export const GAME_PARAMETER_BOUNDS = {
  setCount: { min: 1, max: 200, step: 1 },
  plateNumber: { min: 1, max: 50, step: 1 },
  chipDiameterMm: { min: 30, max: 60, step: 0.5 },
  chipThicknessMm: { min: 2.4, max: 8, step: 0.1 },
  edgeSpots: { min: 3, max: 16, step: 1 },
  stoneDiameterMm: { min: 16, max: 60, step: 0.5 },
  stoneThicknessMm: { min: 3, max: 16, step: 0.5 },
  dominoLengthMm: { min: 32, max: 80, step: 1 },
  dominoThicknessMm: { min: 4, max: 14, step: 0.5 },
  pipsA: { min: 0, max: 6, step: 1 },
  pipsB: { min: 0, max: 6, step: 1 },
  figureHeightMm: { min: 14, max: 90, step: 0.5 },
  footDiameterMm: { min: 8, max: 50, step: 0.5 },
  figureDepthMm: { min: 5, max: 30, step: 0.5 },
  diceSizeMm: { min: 14, max: 40, step: 1 },
  towerDiceMm: { min: 12, max: 26, step: 1 },
  rackColumns: { min: 1, max: 6, step: 1 },
  chipsPerColumn: { min: 5, max: 50, step: 1 },
  cardCount: { min: 10, max: 200, step: 1 },
  cardWidthMm: { min: 35, max: 110, step: 0.5 },
  cardHeightMm: { min: 50, max: 150, step: 0.5 },
  holderLengthMm: { min: 60, max: 280, step: 5 },
  holderRows: { min: 1, max: 4, step: 1 },
  fitClearanceMm: { min: 0.1, max: 0.6, step: 0.05 },
  insertWidthMm: { min: 30, max: 400, step: 0.5 },
  insertDepthMm: { min: 30, max: 400, step: 0.5 },
  insertHeightMm: { min: 10, max: 120, step: 0.5 },
  insertColumns: { min: 1, max: 8, step: 1 },
  insertRows: { min: 1, max: 8, step: 1 },
  insertWallMm: { min: 1.2, max: 3.2, step: 0.2 },
  splitX: { min: 1, max: 4, step: 1 },
  splitY: { min: 1, max: 4, step: 1 },
} as const satisfies Record<string, NumericParameterBounds>;

export const DIN_SIGN_PARAMETER_BOUNDS = {
  widthMm: { min: 45, max: 220, step: 2 },
  heightMm: { min: 36, max: 220, step: 2 },
  plateThicknessMm: { min: 1.6, max: 8, step: 0.2 },
  reliefHeightMm: { min: 0.4, max: 2.5, step: 0.2 },
  cornerRadiusMm: { min: 1.5, max: 16, step: 0.5 },
  holeDiameterMm: { min: 2.5, max: 8, step: 0.1 },
  magnetDiameterMm: { min: 4, max: 12.4, step: 0.1 },
} as const satisfies Record<string, NumericParameterBounds>;

export const ORGANIZER_PARAMETER_BOUNDS = {
  unitsX: { min: 1, max: 5, step: 1 },
  unitsY: { min: 1, max: 5, step: 1 },
  heightUnits: { min: 2, max: 8, step: 1 },
  dividersX: { min: 0, max: 3, step: 1 },
  dividersY: { min: 0, max: 3, step: 1 },
  wallThicknessMm: { min: 1.2, max: 3.2, step: 0.2 },
  hookLengthMm: { min: 16, max: 65, step: 2 },
  ringDiameterMm: { min: 12, max: 46, step: 1 },
  shelfWidthMm: { min: 48, max: 160, step: 2 },
  shelfDepthMm: { min: 34, max: 80, step: 2 },
  shelfHeightMm: { min: 26, max: 85, step: 2 },
  slotCount: { min: 1, max: 6, step: 1 },
  cableDiameterMm: { min: 3.5, max: 12, step: 0.5 },
  deskThicknessMm: { min: 14, max: 38, step: 1 },
  clipWallThicknessMm: { min: 1.6, max: 9, step: 0.2 },
  labelWidthMm: { min: 32, max: 95, step: 2 },
  labelHeightMm: { min: 14, max: 32, step: 1 },
  pillDays: { min: 1, max: 7, step: 1 },
  pillRows: { min: 1, max: 4, step: 1 },
  pillCellMm: { min: 14, max: 34, step: 0.5 },
  pillDepthMm: { min: 8, max: 30, step: 0.5 },
  pillFitMm: { min: 0.1, max: 0.5, step: 0.05 },
  pillPlate: { min: 1, max: 14, step: 1 },
  bladeLengthMm: { min: 50, max: 65, step: 0.5 },
  bladeHeightMm: { min: 16, max: 22, step: 0.1 },
  bladeThicknessMm: { min: 0.4, max: 0.9, step: 0.05 },
} as const satisfies Record<string, NumericParameterBounds>;

/** How deep a motif is let into the surface when it is printed without relief: three layers of 0.2 mm. */
export const FLAT_MARKING_DEPTH_MM = 0.6;

/** Generators whose motif can be raised or level with the surface share this field. Only "without relief" is stored. */
export interface FlatMarkingParameter {
  flatMarking?: true;
}

export function readFlatMarking(raw: Record<string, unknown>): FlatMarkingParameter {
  return raw.flatMarking === true ? { flatMarking: true } : {};
}

/** Depth of a motif without relief where `materialMm` lies below the surface; 0.4 mm stay under it if there is room. */
export function flatMarkingDepthMm(materialMm: number): number {
  return Number(Math.max(0.2, Math.min(FLAT_MARKING_DEPTH_MM, materialMm - 0.4)).toFixed(2));
}

/** Whether two #RRGGBB colours are too close to tell a level motif from its surroundings. */
export function looksAlike(hexA: string, hexB: string): boolean {
  const [a, b] = [hexA, hexB].map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  return Math.hypot(...a!.map((v, i) => v - b![i]!)) < 60;
}

/** Pockets under the surface can leave room for a single layer of colour only; `enoughMm` is the plate that leaves room for two layers. */
export function reportShallowFlatMarking(issues: StructuredIssue[], code: StructuredIssue["code"], fieldPath: string, depthMm: number, enoughMm: number): void {
  if (depthMm >= 0.4) return;
  issues.push({
    code,
    severity: "info",
    fieldPaths: [fieldPath],
    messageKey: `Über den Taschen ist ohne Relief nur Platz für ${mmText(depthMm)} mm Farbe. Helle Farben decken so dünn oft nicht.`,
    suggestedAction: `Platte mindestens ${mmText(enoughMm)} mm dick machen.`,
  });
}

/** Without relief only the colour tells the motif from its surroundings. */
export function reportFlatMarkingColor(issues: StructuredIssue[], code: StructuredIssue["code"], fieldPath: string, surfaceHex: string, markingHex: string): void {
  if (!looksAlike(surfaceHex, markingHex) || issues.some((i) => i.code === code)) return;
  issues.push({
    code,
    severity: "warning",
    fieldPaths: [fieldPath],
    messageKey: "Ohne Relief sind Schrift und Motiv nur an ihrer Farbe zu erkennen, hier haben sie aber fast dieselbe Farbe wie die Fläche.",
    suggestedAction: "Eine andere Farbe für Schrift und Motiv wählen oder mit Relief drucken.",
  });
}

/** Colours end up in SVG and 3MF, so anything but #RRGGBB is replaced. */
export function normalizeHex(raw: unknown, fallback: string): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : fallback;
}

/**
 * Largest model whose assembly is checked in the live preview. Measured on the 74 curated templates: 44 stay below it
 * with a median of 4 ms and at most 120 ms; text-heavy models above it take up to 240 ms, several times their build.
 * For those the editor asks for a full check as soon as nothing is changed for a moment.
 */
export const PREVIEW_ASSEMBLY_MAX_TRIANGLES = 6000;
