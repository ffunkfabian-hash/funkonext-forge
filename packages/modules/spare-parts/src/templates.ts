import type { SparePartsParameters } from "./types.js";

export interface CuratedSparePartTemplate {
  templateId: string;
  slug: string;
  title: string;
  goalLabel: string;
  /** Size shown in the catalogue. */
  dimensions: string;
  summary: string;
  useCase: string;
  category: string;
  license: string;
  parameters: SparePartsParameters;
}

export const CURATED_SPARE_PART_TEMPLATES: CuratedSparePartTemplate[] = [
  {
    templateId: "tpl-spare-cap-round",
    slug: "rundkappe-12mm-stab",
    title: "Runde Schutzkappe für 12-mm-Stab (Demo-Konstruktion)",
    goalLabel: "Über ein Ende stecken",
    dimensions: "Ø 15,5 × 20,4 mm",
    summary: "Geschlossene runde Kappe (12,30 mm Innen-Ø bei 0,30 mm diametralem Spiel, 18 mm Überdeckung, 0,6 mm Einführfase).",
    useCase: "Rohrenden, Stangen, Gewindeschutz (synthetisches Beispiel — vor Druck eigenes Gegenstück messen)",
    category: "Kappen & Hülsen",
    license: "CC-BY-4.0",
    parameters: {
      family: "cap",
      variant: "round_closed",
      interface: {
        featureId: "socket",
        source: { kind: "design_values", diameterMm: 12.0, availableLengthMm: 18.0 },
        engagementDepthMm: 18.0,
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "cylindrical",
          matingRole: "female",
          clearance: { basis: "diametral", valueMm: 0.3 },
          axialClearanceMm: 0.4,
        },
      },
      body: {
        dimensionDriver: "wall_thickness",
        wallThicknessMm: 1.6,
        endThicknessMm: 2.0,
        leadInAxialLengthMm: 0.6,
        leadInAngleDeg: 45.0,
        outerEdgeChamferMm: 0.3,
        relief: { type: "none" },
      },
      includeCounterpartReference: true,
      colorHex: "#2563EB",
    },
  },
  {
    templateId: "tpl-spare-plug-round",
    slug: "einsteckstopfen-12mm-oeffnung",
    title: "Runder Einsteckstopfen mit Anschlagflansch (12 mm Öffnung)",
    goalLabel: "Eine Öffnung verschließen",
    dimensions: "Ø 15,7 × 14,4 mm",
    summary: "Männlicher Stopfen (11,70 mm Außen-Ø bei 0,30 mm diametralem Spiel) mit verjüngter Einführfase und sauberem Flansch.",
    useCase: "Rohröffnungen, Bohrungen, Möbelblenden",
    category: "Stopfen",
    license: "CC-BY-4.0",
    parameters: {
      family: "plug",
      variant: "round_plug",
      interface: {
        featureId: "plug_body",
        source: { kind: "design_values", diameterMm: 12.0, availableDepthMm: 16.0 },
        engagementDepthMm: 12.0,
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "cylindrical",
          matingRole: "male",
          clearance: { basis: "diametral", valueMm: 0.3 },
          axialClearanceMm: 0.5,
        },
      },
      body: {
        flangeOverhangMm: 2.0,
        flangeThicknessMm: 2.4,
        leadInAxialLengthMm: 0.8,
        leadInAngleDeg: 45.0,
        outerEdgeChamferMm: 0.4,
        hollowWallMm: null,
      },
      includeCounterpartReference: true,
      colorHex: "#0F766E",
    },
  },
  {
    templateId: "tpl-spare-foot-rect",
    slug: "aufsteckfuss-rechteck-20x10",
    title: "Aufsteckfuß / Schutzgleiter für 20 × 10 mm Rechteckprofil",
    goalLabel: "Einen Fuß ersetzen",
    dimensions: "27,8 × 17,8 × 18,4 mm",
    summary: "Prismatischer Schutzgleiter mit echtem Konturoffset (0,20 mm pro Seite) und eigenständig bemaßter 4-mm-Sohle.",
    useCase: "Stuhlbeine, Tischgestelle, Regalrahmen",
    category: "Füße & Schutzgleiter",
    license: "CC-BY-4.0",
    parameters: {
      family: "foot",
      variant: "rounded_rect_foot",
      interface: {
        featureId: "socket",
        source: { kind: "design_values", widthMm: 20.0, heightMm: 10.0, cornerRadiusMm: 2.0, availableLengthMm: 20.0 },
        engagementDepthMm: 14.0,
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "prismatic",
          matingRole: "female",
          clearance: { basis: "normal_offset", valueMm: 0.2 },
          axialClearanceMm: 0.4,
          profileRef: { profileId: "demo-rect-20x10", profileRevisionId: "v1" },
        },
      },
      body: {
        wallThicknessMm: 2.2,
        soleThicknessMm: 4.0,
        soleExtraWidthMm: 1.5,
        leadInAxialLengthMm: 0.6,
        leadInAngleDeg: 45.0,
        outerEdgeChamferMm: 0.5,
      },
      includeCounterpartReference: true,
      colorHex: "#334155",
    },
  },
  {
    templateId: "tpl-spare-spacer-round",
    slug: "distanzstueck-rund-10mm",
    title: "Rundes Distanzstück (10 mm Abstand, 5,4 mm Durchgang)",
    goalLabel: "Abstand herstellen",
    dimensions: "Ø 14 × 10 mm",
    summary: "Frei bemaßter Abstandsring mit exakter Funktionshöhe zwischen den Auflageflächen (kein Normteil-Versprechen).",
    useCase: "Platinen, Halterungen, Gerätegehäuse",
    category: "Distanzstücke",
    license: "CC-BY-4.0",
    parameters: {
      family: "spacer",
      variant: "round_spacer",
      interface: {
        featureId: "bore",
        source: { kind: "design_values", diameterMm: 5.0 },
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "cylindrical",
          matingRole: "female",
          clearance: { basis: "diametral", valueMm: 0.4 },
          axialClearanceMm: 0.0,
        },
      },
      body: {
        spacerHeightMm: 10.0,
        outerDiameterMm: 14.0,
        outerEdgeChamferMm: 0.4,
        counterbore: null,
      },
      includeCounterpartReference: false,
      colorHex: "#D97706",
    },
  },
  {
    templateId: "tpl-spare-knob-dshaft",
    slug: "bedienknopf-d-welle-6mm",
    title: "Kompakter Bedienknopf für 6-mm-D-Welle",
    goalLabel: "Einen Knopf ersetzen",
    dimensions: "Ø 24 × 16 mm",
    summary: "Griffiger Drehknopf mit echtem Normal-Offset auf D-Profil (Ø 6,0 mm, Abflachungshöhe 4,5 mm), Griffrippen und Markierung.",
    useCase: "Potentiometer, Haushaltsgeräte, Werkstatt-Regler",
    category: "Knöpfe",
    license: "CC-BY-4.0",
    parameters: {
      family: "knob",
      variant: "d_shaft_knob",
      interface: {
        featureId: "shaft_socket",
        source: { kind: "design_values", diameterMm: 6.0, flatHeightMm: 4.5, availableLengthMm: 14.0 },
        engagementDepthMm: 11.0,
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "prismatic",
          matingRole: "female",
          clearance: { basis: "normal_offset", valueMm: 0.15 },
          axialClearanceMm: 0.4,
          profileRef: { profileId: "demo-d-shaft-6mm", profileRevisionId: "v1" },
        },
      },
      body: {
        outerDiameterMm: 24.0,
        totalHeightMm: 16.0,
        gripRibCount: 16,
        gripRibDepthMm: 0.8,
        indicatorMark: true,
        leadInAxialLengthMm: 0.5,
        leadInAngleDeg: 45.0,
        outerEdgeChamferMm: 0.6,
      },
      includeCounterpartReference: true,
      colorHex: "#1E293B",
    },
  },
  {
    templateId: "tpl-spare-handle-bridge",
    slug: "buegelgriff-64mm-lochabstand",
    title: "Einfacher Bügelgriff (64 mm Lochmittenabstand)",
    goalLabel: "Einen einfachen Griff erstellen",
    dimensions: "78 × 14 × 31 mm",
    summary: "Bügelgriff mit 64 mm Lochabstand. Die Schrauben (M4) gehen von oben durch den ganzen Griff, der Rest ist frei anpassbar.",
    useCase: "Schubladen, Klappen, Werkstattboxen (ohne Traglast-Zertifizierung)",
    category: "Einfache Griffe",
    license: "CC-BY-4.0",
    parameters: {
      family: "handle",
      variant: "bridge_handle",
      interface: null,
      body: {
        holeCenterDistanceMm: 64.0,
        holeDiameterMm: 4.4,
        padWidthMm: 14.0,
        padLengthMm: 14.0,
        padThicknessMm: 5.0,
        gripClearanceHeightMm: 22.0,
        gripWidthMm: 12.0,
        gripThicknessMm: 9.0,
        outerEdgeChamferMm: 0.6,
      },
      includeCounterpartReference: false,
      colorHex: "#475569",
    },
  },
];
