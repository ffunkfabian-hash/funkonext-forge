import type { MaterialId } from "./platform-foundation.js";

export type ConnectorMatingKind = "self_mating" | "male_female" | "print_in_place";
export type ClearanceKind = "radial" | "diametral" | "normal_per_side" | "axial";

export interface ConnectorInterfaceSpec {
  id: string;
  version: string;
  title: string;
  matingKind: ConnectorMatingKind;
  coordinateConvention: "RH_Z_UP_MM";
  clearanceKind: ClearanceKind;
  defaultClearanceMm: number;
  clearanceRangeMm: [number, number];
  nominalDimensionsMm: Record<string, number>;
  recommendedMaterials: MaterialId[];
  hasCalibrationFixture: boolean;
  calibrationFixtureHint: string;
  nonSupportedLoadCases: string;
}

/**
 * Versioned central registry of reusable mechanical interfaces across Funkonext Forge modules (Audit P0).
 * Every coupling, hinge, slide, hub or interlocking grid is defined once here and referenced by modules.
 */
export const CONNECTOR_REGISTRY: Record<string, ConnectorInterfaceSpec> = {
  "fnx.conn.mushroom-lock@1.0.0": {
    id: "fnx.conn.mushroom-lock",
    version: "1.0.0",
    title: "Pilzkopfverschluss (selbstpaarendes Dual-Lock-Raster)",
    matingKind: "self_mating",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "diametral",
    defaultClearanceMm: 0.23,
    clearanceRangeMm: [0.15, 0.28],
    nominalDimensionsMm: { stemDiameterMm: 1.5, headDiameterMm: 2.7, pitchMm: 3.5, pinHeightMm: 2.85 },
    recommendedMaterials: ["PETG", "TPU_95A"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "22 × 22 mm Klick-Testpad (5×5 vs. 4×4 versetzte Pins) vor großem Anhänger drucken.",
    nonSupportedLoadCases: "Keine Sicherheits-/Absturzsicherung oder schwere Traglasten.",
  },
  "fnx.conn.dovetail-slide@1.0.0": {
    id: "fnx.conn.dovetail-slide",
    version: "1.0.0",
    title: "Schwalbenschwanz-Einschub (45° mit Endanschlag)",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "normal_per_side",
    defaultClearanceMm: 0.25,
    clearanceRangeMm: [0.1, 0.5],
    nominalDimensionsMm: { bevelAngleDeg: 45, bevelWidthMm: 1.2, endStopWallMm: 2.5 },
    recommendedMaterials: ["PLA", "PETG", "ASA"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "Kurzes Einschub-Teststück mit 0,25 mm Spiel prüfen.",
    nonSupportedLoadCases: "Keine dynamischen Schwerlast-Aufhängungen.",
  },
  "fnx.conn.keyhole-bayonet@1.0.0": {
    id: "fnx.conn.keyhole-bayonet",
    version: "1.0.0",
    title: "Schlüsselloch-Bajonett (2 T-Zapfen, 3,6 mm Schubweg)",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "radial",
    defaultClearanceMm: 0.25,
    clearanceRangeMm: [0.1, 0.45],
    nominalDimensionsMm: { slideTravelMm: 3.6, neckToHeadRatio: 0.62 },
    recommendedMaterials: ["PLA", "PETG"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "Einzel-Zapfen und Gegenloch vor Mehrfachdruck testen.",
    nonSupportedLoadCases: "Keine Stoß- oder Überkopf-Sicherheitslasten.",
  },
  "fnx.conn.magnet-align@1.0.0": {
    id: "fnx.conn.magnet-align",
    version: "1.0.0",
    title: "Neodym-Magnettaschen + 2 konische Zentrierpins",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "diametral",
    defaultClearanceMm: 0.2,
    clearanceRangeMm: [0.05, 0.4],
    nominalDimensionsMm: { defaultMagnetDiameterMm: 6.0, defaultMagnetDepthMm: 2.1, alignPinBaseDiameterMm: 2.8 },
    recommendedMaterials: ["PLA", "PETG"],
    hasCalibrationFixture: false,
    calibrationFixtureHint: "Magnet-Durchmesser vorab mit Messschieber gegen Tasche prüfen.",
    nonSupportedLoadCases: "Magnete sicher einkleben; Erstickungs-/Verschluckungsgefahr bei Kindern unter 3 Jahren.",
  },
  "fnx.conn.stamp-bayonet@1.0.0": {
    id: "fnx.conn.stamp-bayonet",
    version: "1.0.0",
    title: "Funkonext Stempel-Wechselkupplung (D-Zapfen mit Verdrehschutz)",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "diametral",
    defaultClearanceMm: 0.25,
    clearanceRangeMm: [0.1, 0.5],
    nominalDimensionsMm: { spigotDiameterMm: 14.0, spigotLengthMm: 4.6, flatOffsetMm: 5.5, collarDiameterMm: 20.0 },
    recommendedMaterials: ["PLA", "PETG"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "Proprietäre Schnellkupplung (kein DIN-Normgewinde) – Kupplungs-Testring vor 10 Stempelköpfen drucken.",
    nonSupportedLoadCases: "Nicht für hydraulische Pressen oder Schlagstempel geeignet.",
  },
  "fnx.conn.hinge-knuckle@1.0.0": {
    id: "fnx.conn.hinge-knuckle",
    version: "1.0.0",
    title: "Print-in-Place 45°-Knuckle-Scharnier (aufgeklappt 180°)",
    matingKind: "print_in_place",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "radial",
    defaultClearanceMm: 0.35,
    clearanceRangeMm: [0.22, 0.55],
    nominalDimensionsMm: { pinDiameterMm: 3.0, outerDiameterMm: 6.4, axialGapMm: 0.35, coneAngleDeg: 45 },
    recommendedMaterials: ["PLA", "PETG"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "Scharnier-Teststück (25 mm breit) vor großer Box drucken, um Verkleben auszuschließen.",
    nonSupportedLoadCases: "Kein Schwerlast- oder dauerhaft spritzwassergeschütztes Scharnier.",
  },
  "fnx.conn.roller-hub@1.0.0": {
    id: "fnx.conn.roller-hub",
    version: "1.0.0",
    title: "Musterwalzen-Wechselkern (Ø 12 mm Laufachse + Seitenanschlag)",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "diametral",
    defaultClearanceMm: 0.4,
    clearanceRangeMm: [0.2, 0.7],
    nominalDimensionsMm: { axleDiameterMm: 12.0, hubInnerDiameterMm: 12.4, axialPlayMm: 0.6 },
    recommendedMaterials: ["PLA", "PETG"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "Kurze 15-mm-Testwalze für Laufspiel auf dem Bügel prüfen.",
    nonSupportedLoadCases: "Nur für Handkraft (Papier, Knete, weicher Teig, Ton).",
  },
  "fnx.conn.brick-8mm@1.0.0": {
    id: "fnx.conn.brick-8mm",
    version: "1.0.0",
    title: "Funkonext 8,0-mm-Noppenstein-System (parametrisch kalibrierbar)",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "diametral",
    defaultClearanceMm: 0.1,
    clearanceRangeMm: [0.0, 0.25],
    nominalDimensionsMm: {
      pitchMm: 8.0,
      plateHeightMm: 3.2,
      brickHeightMm: 9.6,
      studDiameterMm: 4.82,
      studHeightMm: 1.7,
      wallThicknessMm: 1.5,
      tubeOuterDiameterMm: 6.51,
      sidePlayPerEdgeMm: 0.1,
      elephantFootChamferMm: 0.25,
    },
    recommendedMaterials: ["PLA", "PETG"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "2×2-Kalibrierpaar (männlich + weiblich) in X/Y-Orientierung drucken und Klemmkraft prüfen.",
    nonSupportedLoadCases: "Eigenes konfigurierbares 8-mm-System; kein Spielzeugzertifikat (EN 71) und keine garantierte Fremdmarken-Kompatibilität.",
  },
  "fnx.conn.gadget-snap-cage@1.0.0": {
    id: "fnx.conn.gadget-snap-cage",
    version: "1.0.0",
    title: "Herausnehmbarer 3D-Gadget-Snap-Halter & Würfelkäfig",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "normal_per_side",
    defaultClearanceMm: 0.3,
    clearanceRangeMm: [0.18, 0.5],
    nominalDimensionsMm: { wallThicknessMm: 2.4, retentionLipMm: 0.45, flexSlotWidthMm: 1.2, keyringHoleDiameterMm: 6.0 },
    recommendedMaterials: ["PETG", "PLA"],
    hasCalibrationFixture: true,
    calibrationFixtureHint: "Bei Bedarf zuerst „Nur Halter“ (holder_only) drucken und Einrastkraft am Objekt prüfen.",
    nonSupportedLoadCases: "Alltags-Schlüsselanhänger-Caddy für leichte 3D-Gadgets; nicht für Sicherheits- oder Schwerlasten.",
  },
  "fnx.conn.gridfinity-42mm@1.0.0": {
    id: "fnx.conn.gridfinity-42mm",
    version: "1.0.0",
    title: "Gridfinity 42-mm-Raster (Box-Fuß, Grundplatte & Stapellippe)",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "normal_per_side",
    defaultClearanceMm: 0.25,
    clearanceRangeMm: [0.15, 0.45],
    nominalDimensionsMm: {
      pitchMm: 42.0,
      binOuterPerUnitMm: 41.5,
      heightUnitMm: 7.0,
      baseFootHeightMm: 4.75,
      cornerRadiusMm: 3.75,
      magnetHoleDiameterMm: 6.2,
      magnetHoleDepthMm: 2.2,
    },
    recommendedMaterials: ["PLA", "PETG"],
    hasCalibrationFixture: false,
    calibrationFixtureHint: "Bei Bedarf eine 1×1-Grundplatte + 1×1-Box als schnellen Einsetztest drucken.",
    nonSupportedLoadCases: "Ordnungssystem für Schubladen & Werkbänke; offenes Community-Raster (42 mm × 7 mm U).",
  },
  "fnx.conn.skadis-pegboard@1.0.0": {
    id: "fnx.conn.skadis-pegboard",
    version: "1.0.0",
    title: "Lochwand-Schlitzaufnahme (Typ Skådis 5×15 mm, 40-mm-Raster)",
    matingKind: "male_female",
    coordinateConvention: "RH_Z_UP_MM",
    clearanceKind: "normal_per_side",
    defaultClearanceMm: 0.25,
    clearanceRangeMm: [0.15, 0.4],
    nominalDimensionsMm: {
      slotWidthMm: 5.0,
      slotHeightMm: 15.0,
      boardThicknessMm: 5.0,
      horizontalPitchMm: 40.0,
      verticalPitchMm: 40.0,
      hookWidthMm: 4.5,
      hookDepthMm: 5.3,
    },
    recommendedMaterials: ["PETG", "PLA"],
    hasCalibrationFixture: false,
    calibrationFixtureHint: "Einen einzelnen J-Haken liegend drucken und Sitz in der 5-mm-Lochwand prüfen.",
    nonSupportedLoadCases: "Leichte bis mittlere Werkstatt- & Schreibtisch-Werkzeuge; Haken liegend gedruckt für maximale Schichtfestigkeit.",
  },
};

export function listConnectorSpecs(): ConnectorInterfaceSpec[] {
  return Object.values(CONNECTOR_REGISTRY);
}
