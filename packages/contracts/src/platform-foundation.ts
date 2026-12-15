import type { GeometryPart, StructuredIssue } from "./types.js";

export type PrinterProfileId = "bambu-a1-mini" | "bambu-p1s" | "prusa-mk4" | "generic-220";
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

export const PRINTER_PROFILES: Record<PrinterProfileId, PrinterProfileSpec> = {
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
    name: "Standard FDM 220 × 220 × 250 mm",
    nominalVolumeMm: [220, 220, 250],
    usableVolumeMm: [214, 214, 244],
    defaultNozzleMm: 0.4,
    defaultLineWidthMm: 0.42,
    enclosed: false,
    amsCapable: false,
    notes: "Typischer offener 220-mm-FDM-Drucker (z. B. Ender-Klasse).",
  },
};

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
    body: "Die modellbasierte Prüfung (G1/G2) ersetzt keinen Probedruck im eigenen Slicer und Druckerprofil.",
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
  const printerId: PrinterProfileId =
    input.printerId && PRINTER_PROFILES[input.printerId] ? input.printerId : "bambu-a1-mini";
  const materialId: MaterialId =
    input.materialId && MATERIAL_SPECS[input.materialId] ? input.materialId : "PLA";
  const printer = PRINTER_PROFILES[printerId];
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
      messageKey: `Bauraum überschritten für ${printer.name}: Modell benötigt ${dx.toFixed(1)} × ${dy.toFixed(1)} × ${dz.toFixed(1)} mm (nutzbar: ${ux} × ${uy} × ${uz} mm). Bitte kleiner skalieren, Einzelteil wählen oder größeren Drucker einstellen.`,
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
        messageKey: `Teil „${part.nameKey}“ startet erst bei Z = ${minZ.toFixed(2)} mm (schwebend – Stützstruktur oder andere Druckorientierung prüfen).`,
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
        messageKey: `Dünnste Wand (${input.minWallMm.toFixed(2)} mm) ist dünner als eine Düsen-Linienbreite (${printer.defaultLineWidthMm} mm).`,
      });
    } else if (input.minWallMm < minTwoPerimeters) {
      issues.push({
        code: "CORE.WALL_SINGLE_PERIMETER",
        severity: "warning",
        fieldPaths: ["/parameters"],
        messageKey: `Dünnste Wand (${input.minWallMm.toFixed(2)} mm) liegt unter 2 Wandlinien (${minTwoPerimeters} mm) – bitte Arachne-Slicing oder dickere Wand prüfen.`,
      });
    }
  }

  // Enclosure check (Audit 5.6: never recommend ASA blindly for open printers!)
  if (material.requiresEnclosure && !printer.enclosed) {
    issues.push({
      code: "CORE.MATERIAL_REQUIRES_ENCLOSURE",
      severity: "warning",
      fieldPaths: ["/parameters/materialId"],
      messageKey: `${material.label} benötigt einen geschlossenen Bauraum; der gewählte Drucker (${printer.name}) ist offen (Warping-/Geruchsrisiko). Alternative: PETG.`,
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
