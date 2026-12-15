import type { FitDefinition } from "@funkonext/contracts";

export type SparePartFamily = "cap" | "plug" | "foot" | "spacer" | "knob" | "handle";

export type SparePartVariant =
  | "round_closed"
  | "round_sleeve"
  | "rounded_rect_closed"
  | "rounded_rect_sleeve"
  | "round_plug"
  | "rounded_rect_plug"
  | "round_foot"
  | "rounded_rect_foot"
  | "round_spacer"
  | "rect_spacer"
  | "round_shaft_knob"
  | "d_shaft_knob"
  | "push_on_handle"
  | "bridge_handle";

export interface ReferenceObjectInterfaceSource {
  kind: "reference_object";
  referenceObjectRevisionId: string;
  diameterKey?: string;
  widthKey?: string;
  heightKey?: string;
  cornerRadiusKey?: string;
  flatHeightKey?: string;
  availableLengthKey?: string;
  availableDepthKey?: string;
  holeCenterDistanceKey?: string;
  holeDiameterKey?: string;
}

export interface DesignValuesInterfaceSource {
  kind: "design_values";
  diameterMm?: number;
  widthMm?: number;
  heightMm?: number;
  cornerRadiusMm?: number;
  flatHeightMm?: number;
  availableLengthMm?: number;
  availableDepthMm?: number;
  holeCenterDistanceMm?: number;
  holeDiameterMm?: number;
}

export type SpareInterfaceSource = ReferenceObjectInterfaceSource | DesignValuesInterfaceSource;

export type SpareRelief =
  | { type: "none" }
  | { type: "slots"; count: number; widthMm: number; lengthMm: number };

export interface SpareInterfaceSpec {
  featureId: string;
  source: SpareInterfaceSource;
  engagementDepthMm?: number;
  fitDefinition: FitDefinition & { schemaVersion?: "1.0.0" };
  allowNegativeInterference?: boolean;
}

export interface CapBodySpec {
  dimensionDriver: "wall_thickness" | "outer_diameter" | "outer_dimensions";
  wallThicknessMm?: number;
  outerDiameterMm?: number;
  outerWidthMm?: number;
  outerHeightMm?: number;
  endThicknessMm?: number; // closed variants ONLY (forbidden on sleeves)
  lengthMm?: number; // sleeve variants ONLY
  leadInAxialLengthMm: number;
  leadInAngleDeg: number;
  outerEdgeChamferMm: number;
  relief: SpareRelief;
}

export interface PlugBodySpec {
  flangeOverhangMm: number;
  flangeThicknessMm: number;
  leadInAxialLengthMm: number;
  leadInAngleDeg: number;
  outerEdgeChamferMm: number;
  hollowWallMm?: number | null;
}

export interface FootBodySpec {
  wallThicknessMm: number;
  soleThicknessMm: number;
  soleExtraWidthMm: number;
  leadInAxialLengthMm: number;
  leadInAngleDeg: number;
  outerEdgeChamferMm: number;
}

export interface SpacerBodySpec {
  spacerHeightMm: number;
  outerDiameterMm?: number;
  outerWidthMm?: number;
  outerHeightMm?: number;
  cornerRadiusMm?: number;
  outerEdgeChamferMm: number;
  counterbore?: { diameterMm: number; depthMm: number } | null;
}

export interface KnobBodySpec {
  outerDiameterMm: number;
  totalHeightMm: number;
  gripRibCount: number;
  gripRibDepthMm: number;
  indicatorMark: boolean;
  leadInAxialLengthMm: number;
  leadInAngleDeg: number;
  outerEdgeChamferMm: number;
}

export interface PushOnHandleBodySpec {
  gripDiameterMm: number;
  gripLengthMm: number;
  endThicknessMm: number;
  leadInAxialLengthMm: number;
  leadInAngleDeg: number;
  outerEdgeChamferMm: number;
}

export interface BridgeHandleBodySpec {
  holeCenterDistanceMm: number;
  holeDiameterMm: number;
  padWidthMm: number;
  padLengthMm: number;
  padThicknessMm: number;
  gripClearanceHeightMm: number;
  gripWidthMm: number;
  gripThicknessMm: number;
  outerEdgeChamferMm: number;
}

export interface SparePartsBase {
  includeCounterpartReference?: boolean;
  colorHex?: string;
  accentColorHex?: string;
}

export type SparePartsParameters =
  | (SparePartsBase & {
      family: "cap";
      variant: "round_closed" | "round_sleeve" | "rounded_rect_closed" | "rounded_rect_sleeve";
      interface: SpareInterfaceSpec;
      body: CapBodySpec;
    })
  | (SparePartsBase & {
      family: "plug";
      variant: "round_plug" | "rounded_rect_plug";
      interface: SpareInterfaceSpec;
      body: PlugBodySpec;
    })
  | (SparePartsBase & {
      family: "foot";
      variant: "round_foot" | "rounded_rect_foot";
      interface: SpareInterfaceSpec;
      body: FootBodySpec;
    })
  | (SparePartsBase & {
      family: "spacer";
      variant: "round_spacer" | "rect_spacer";
      interface: SpareInterfaceSpec | null;
      body: SpacerBodySpec;
    })
  | (SparePartsBase & {
      family: "knob";
      variant: "round_shaft_knob" | "d_shaft_knob";
      interface: SpareInterfaceSpec;
      body: KnobBodySpec;
    })
  | (SparePartsBase & {
      family: "handle";
      variant: "push_on_handle";
      interface: SpareInterfaceSpec;
      body: PushOnHandleBodySpec;
    })
  | (SparePartsBase & {
      family: "handle";
      variant: "bridge_handle";
      interface: SpareInterfaceSpec | null;
      body: BridgeHandleBodySpec;
    });

export interface ResolvedReferenceMeasurement {
  sourceKind: "reference_object" | "design_values";
  referenceObjectRevisionId: string | null;
  measurementSchemaId: string | null;
  measuredValues: Record<string, number>;
  measurementMethod: string | null;
  uncertaintyMm: number | null;
  isUserMeasured: boolean;
}

export interface SpareMeasurementSchemaInfo {
  schemaId: string;
  title: string;
  familyHints: SparePartFamily[];
  requiredFields: Array<{ key: string; label: string; unit: "mm"; hint: string }>;
  optionalFields: Array<{ key: string; label: string; unit: "mm"; hint: string }>;
}

export const SPARE_MEASUREMENT_SCHEMAS: SpareMeasurementSchemaInfo[] = [
  {
    schemaId: "spare-parts.round-shaft.v1",
    title: "Runder Stab / Zapfen (Außenkontur)",
    familyHints: ["cap", "foot", "knob", "handle"],
    requiredFields: [{ key: "outerDiameterMm", label: "Außendurchmesser des Stabs", unit: "mm", hint: "An mindestens zwei versetzten Stellen mit Messschieber prüfen" }],
    optionalFields: [{ key: "availableLengthMm", label: "Verfügbare Aufstecklänge", unit: "mm", hint: "Freie gerade Stablänge bis zum Anschlag" }],
  },
  {
    schemaId: "spare-parts.round-opening.v1",
    title: "Runde Öffnung / Bohrung (Innenkontur)",
    familyHints: ["plug", "spacer"],
    requiredFields: [{ key: "innerDiameterMm", label: "Freier Innendurchmesser der Öffnung", unit: "mm", hint: "Kleinstes freies Innenmaß an mehreren Winkeln messen" }],
    optionalFields: [{ key: "availableDepthMm", label: "Verfügbare Einstecktiefe (bei Sackloch)", unit: "mm", hint: "Tiefe bis zum Boden oder inneren Hindernis" }],
  },
  {
    schemaId: "spare-parts.rect-profile.v1",
    title: "Rechteck- / Quadratprofil (Außenkontur)",
    familyHints: ["cap", "foot"],
    requiredFields: [
      { key: "outerWidthMm", label: "Außenbreite des Profils", unit: "mm", hint: "Außenmaß über die breitere Seite" },
      { key: "outerHeightMm", label: "Außenhöhe / -tiefe des Profils", unit: "mm", hint: "Außenmaß rechtwinklig zur Breite" },
    ],
    optionalFields: [
      { key: "cornerRadiusMm", label: "Äußerer Eckradius", unit: "mm", hint: "0 mm bei scharfer Ecke" },
      { key: "availableLengthMm", label: "Verfügbare Aufstecklänge", unit: "mm", hint: "Gerade freie Profillänge" },
    ],
  },
  {
    schemaId: "spare-parts.rect-opening.v1",
    title: "Rechteckige Öffnung (Innenkontur)",
    familyHints: ["plug"],
    requiredFields: [
      { key: "innerWidthMm", label: "Freie Innenbreite der Öffnung", unit: "mm", hint: "Lichte Innenweite" },
      { key: "innerHeightMm", label: "Freie Innenhöhe der Öffnung", unit: "mm", hint: "Lichte Innenhöhe" },
    ],
    optionalFields: [
      { key: "cornerRadiusMm", label: "Innerer Eckradius", unit: "mm", hint: "0 mm bei scharfer Ecke" },
      { key: "availableDepthMm", label: "Verfügbare Einstecktiefe", unit: "mm", hint: "Lichte Tiefe der Öffnung" },
    ],
  },
  {
    schemaId: "spare-parts.d-shaft.v1",
    title: "D-Welle / abgeflachter Schaft (Außenkontur)",
    familyHints: ["knob"],
    requiredFields: [
      { key: "outerDiameterMm", label: "Nenndurchmesser über den runden Bereich", unit: "mm", hint: "Über unbeschädigten Kreisbogen messen" },
      { key: "flatHeightMm", label: "Höhe über die Abflachung (nicht Sehnenbreite!)", unit: "mm", hint: "Abstand von gegenüberliegender Rundung senkrecht bis zur flachen Seite" },
    ],
    optionalFields: [{ key: "availableLengthMm", label: "Verfügbare Schaftlänge", unit: "mm", hint: "Freie Länge der abgeflachten Zone" }],
  },
  {
    schemaId: "spare-parts.mounting-holes.v1",
    title: "Zwei Befestigungslöcher (Bügelgriff)",
    familyHints: ["handle"],
    requiredFields: [
      { key: "holeCenterDistanceMm", label: "Lochmittenabstand", unit: "mm", hint: "Mitte-zu-Mitte-Abstand der beiden Befestigungsbohrungen" },
      { key: "holeDiameterMm", label: "Durchgangsloch-Durchmesser", unit: "mm", hint: "Freier Durchmesser für Befestigungsmittel" },
    ],
    optionalFields: [],
  },
];
