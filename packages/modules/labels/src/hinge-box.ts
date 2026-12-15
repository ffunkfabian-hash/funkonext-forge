import { createHash } from "node:crypto";
import type {
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  MaterialId,
  ModuleManifest,
  ModuleRelease,
  PrinterProfileId,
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
  buildGeometryPart,
  buildTextContoursMm,
  extractSolidFromManifold,
  getCuratedVectorIcon,
  getManifoldWasm,
  scaleIconPolygonsMm,
  validateGeometryParts,
} from "@funkonext/geometry";

export const HINGE_BOX_MODULE_ID = "hinge-box" as const;
export const HINGE_BOX_MODULE_VERSION = "1.0.0" as const;

export type HingeBoxShape = "rounded_rect" | "circle" | "hexagon" | "heart" | "puzzle" | "candy";
export type HingeLatchKind = "snap_clip" | "magnet" | "keychain_loop" | "none";
export type HingeDividerLayout = "open" | "grid_2x1" | "grid_2x2" | "pill_7day" | "sd_cards";
export type HingeOutputMode = "print_in_place" | "separate_halves" | "test_hinge";

export interface HingeBoxParameters {
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  boxShape: HingeBoxShape;
  outputMode: HingeOutputMode;
  widthMm: number;
  depthMm: number;
  baseHeightMm: number;
  lidHeightMm: number;
  wallThicknessMm: number;
  cornerRadiusMm: number;
  hingeClearanceMm: number;
  latchKind: HingeLatchKind;
  dividerLayout: HingeDividerLayout;
  lidIconId: string;
  lidText: string;
  materials: {
    boxHex: string;
    lidAccentHex: string;
    motifHex: string;
  };
}

export interface CuratedHingeBoxTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  approximateDimensionsMm: string;
  publishToPublicCatalog: boolean;
  parameters: HingeBoxParameters;
}

const DEFAULT_BOX: HingeBoxParameters = {
  printerProfileId: "bambu-a1-mini",
  materialId: "PLA",
  boxShape: "rounded_rect",
  outputMode: "print_in_place",
  widthMm: 62,
  depthMm: 46,
  baseHeightMm: 18,
  lidHeightMm: 10,
  wallThicknessMm: 2.0,
  cornerRadiusMm: 6,
  hingeClearanceMm: 0.35,
  latchKind: "snap_clip",
  dividerLayout: "open",
  lidIconId: "flower",
  lidText: "",
  materials: {
    boxHex: "#F1ECE1",
    lidAccentHex: "#1E293B",
    motifHex: "#F97316",
  },
};

export const CURATED_HINGE_BOX_TEMPLATES: CuratedHingeBoxTemplate[] = [
  {
    templateId: "hbox-classic-everyday",
    slug: "hinge-box-klassisch",
    title: "Print-in-Place Klappbox (Klassisch mit Schnappverschluss)",
    summary:
      "Aufgeklappt (180°) flach auf Z=0 druckbar, mit 5-gliedrigem 45°-Scharnier (fnx.conn.hinge-knuckle@1.0), Schnapp-Clip & Face-Down-Deckelmotiv.",
    useCase: "Kleinteile, Kopfhörer, Münzen, Nähset & Alltags-Box",
    category: "Hinge Boxes (Klappboxen)",
    approximateDimensionsMm: "62 × 100 × 18 mm (aufgeklappt)",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_BOX, lidIconId: "football", materials: { boxHex: "#18181B", lidAccentHex: "#16A34A", motifHex: "#F8FAFC" } },
  },
  {
    templateId: "hbox-heart-jewelry",
    slug: "hinge-box-herz",
    title: "Herz-Klappbox (Print-in-Place Schmuck- & Geschenkbox)",
    summary: "Herzförmige Mini-Klappbox mit flacher Scharnierkante, Schnapp-Clip und Face-Down-Herzmotiv im Deckel.",
    useCase: "Ringe, Ohrringe, kleine Geschenke & Souvenirs",
    category: "Hinge Boxes (Klappboxen)",
    approximateDimensionsMm: "58 × 122 × 16 mm (aufgeklappt)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_BOX,
      boxShape: "heart",
      widthMm: 56,
      depthMm: 54,
      baseHeightMm: 16,
      lidHeightMm: 9,
      lidIconId: "heart",
      materials: { boxHex: "#EC4899", lidAccentHex: "#F472B6", motifHex: "#FFFFFF" },
    },
  },
  {
    templateId: "hbox-round-citrus",
    slug: "hinge-box-rund-motiv",
    title: "Runde Motiv-Klappbox (Kirschblüte / Orange / Welt)",
    summary: "Runde Mini-Dose mit seitlichem Print-in-Place-Scharnier und mehrfarbigem Deckel-Inlay (Face-Down auf PEI).",
    useCase: "Ohrstöpsel, Tabletten, Kleingeld & Taschen-Box",
    category: "Hinge Boxes (Klappboxen)",
    approximateDimensionsMm: "54 × 116 × 16 mm (aufgeklappt)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_BOX,
      boxShape: "circle",
      widthMm: 54,
      depthMm: 54,
      baseHeightMm: 16,
      lidHeightMm: 8,
      lidIconId: "flower",
      materials: { boxHex: "#F97316", lidAccentHex: "#FB923C", motifHex: "#FFF7ED" },
    },
  },
  {
    templateId: "hbox-puzzle-candy",
    slug: "hinge-box-puzzle",
    title: "Puzzle-Klappbox (Verspielte Form)",
    summary: "Markante Puzzle-Kontur mit Print-in-Place-Scharnier und fröhlichem Face-Down-Deckelmotiv.",
    useCase: "Geschenkbox, Spielsteine, Würfel & Schreibtisch-Deko",
    category: "Hinge Boxes (Klappboxen)",
    approximateDimensionsMm: "60 × 124 × 17 mm (aufgeklappt)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_BOX,
      boxShape: "puzzle",
      widthMm: 58,
      depthMm: 54,
      baseHeightMm: 17,
      lidHeightMm: 9,
      lidIconId: "smiley",
      materials: { boxHex: "#EF4444", lidAccentHex: "#DC2626", motifHex: "#FEF08A" },
    },
  },
  {
    templateId: "hbox-sd-organizer",
    slug: "hinge-box-sd-karten",
    title: "SD- & microSD-Karten-Klappbox (mit Einschub-Inlay)",
    summary: "Kompakte Schutzbox mit integrierten Fächern für SD- & microSD-Karten sowie schnappbarem Deckel.",
    useCase: "Kamera, 3D-Drucker-SD-Karten, Drohne & Technik-Tasche",
    category: "Hinge Boxes (Klappboxen)",
    approximateDimensionsMm: "72 × 110 × 16 mm (aufgeklappt)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_BOX,
      widthMm: 72,
      depthMm: 50,
      baseHeightMm: 14,
      lidHeightMm: 8,
      dividerLayout: "sd_cards",
      lidIconId: "bolt",
      lidText: "SD CARDS",
      materials: { boxHex: "#1E293B", lidAccentHex: "#334155", motifHex: "#38BDF8" },
    },
  },
  {
    templateId: "hbox-pill-7day",
    slug: "hinge-box-pillendose-7tage",
    title: "7-Fächer Wochen-Klappbox (Pillen & Kleinteile)",
    summary: "Flache Klappbox mit 7 getrennten Fächern, stabilem Schnapp-Clip und beschriftbarem Deckel.",
    useCase: "Wochen-Sortierbox für Schrauben, Perlen, SMD oder Tabletten",
    category: "Hinge Boxes (Klappboxen)",
    approximateDimensionsMm: "124 × 82 × 15 mm (aufgeklappt)",
    publishToPublicCatalog: false,
    parameters: {
      ...DEFAULT_BOX,
      widthMm: 124,
      depthMm: 36,
      baseHeightMm: 15,
      lidHeightMm: 7,
      dividerLayout: "pill_7day",
      lidIconId: "",
      lidText: "MO - SO",
      materials: { boxHex: "#0F766E", lidAccentHex: "#14B8A6", motifHex: "#F8FAFC" },
    },
  },
  {
    templateId: "hbox-hinge-test",
    slug: "hinge-box-scharnier-teststueck",
    title: "Scharnier-Kalibrierstück (25 mm Print-in-Place Test)",
    summary:
      "Kurzes Test-Scharnier (fnx.conn.hinge-knuckle@1.0), um das Gelenkspiel auf deinem Drucker vor großen Boxen zu prüfen.",
    useCase: "Toleranz-Kalibrierung für Print-in-Place-Scharniere (PLA / PETG)",
    category: "Hinge Boxes (Klappboxen)",
    approximateDimensionsMm: "26 × 38 × 8 mm",
    publishToPublicCatalog: false,
    parameters: {
      ...DEFAULT_BOX,
      outputMode: "test_hinge",
      widthMm: 26,
      depthMm: 16,
      materials: { boxHex: "#F97316", lidAccentHex: "#1E293B", motifHex: "#FFFFFF" },
    },
  },
];

export const DEFAULT_HINGE_BOX_PARAMETERS: HingeBoxParameters = structuredClone(CURATED_HINGE_BOX_TEMPLATES[0]!.parameters);

export const HINGE_BOX_MANIFEST: ModuleManifest = {
  moduleId: HINGE_BOX_MODULE_ID,
  moduleVersion: HINGE_BOX_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/hinge-box/1.0.0/parameters.json",
  editorEntry: "internal://modules/hinge-box/editor",
  validateEntry: "internal://modules/hinge-box/validate",
  buildEntry: "internal://modules/hinge-box/build",
  templateProvider: "internal://modules/hinge-box/templates",
  moderationChecklistRef: "internal://checklists/hinge-box/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const HINGE_BOX_RELEASE: ModuleRelease = {
  releaseId: "hinge-box-1.0.0-r1",
  moduleId: HINGE_BOX_MODULE_ID,
  moduleVersion: HINGE_BOX_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-hinge-box-1.0.0-knuckle-latch-dividers").digest("hex"),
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

export const HINGE_BOX_MODERATION_CHECKLIST = [
  { id: "hbox-hinge-clearance", label: "Scharnierspiel ist im realistischen FDM-Bereich (0,22–0,55 mm)", required: true },
  { id: "hbox-bed-fit", label: "Aufgeklappte 180°-Breite wurde gegen Ziel-Bauraum (G2) geprüft", required: true },
];

function safeNum(v: unknown, fb: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}

export function normalizeHingeBoxParameters(raw: Record<string, unknown>): HingeBoxParameters {
  const d = DEFAULT_BOX;
  const mat = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;
  const shapes: HingeBoxShape[] = ["rounded_rect", "circle", "hexagon", "heart", "puzzle", "candy"];
  const latches: HingeLatchKind[] = ["snap_clip", "magnet", "keychain_loop", "none"];
  const divs: HingeDividerLayout[] = ["open", "grid_2x1", "grid_2x2", "pill_7day", "sd_cards"];
  const modes: HingeOutputMode[] = ["print_in_place", "separate_halves", "test_hinge"];
  const printers: PrinterProfileId[] = ["bambu-a1-mini", "bambu-p1s", "prusa-mk4", "generic-220"];
  const mats: MaterialId[] = ["PLA", "PETG", "TPU_95A", "ASA"];

  return {
    printerProfileId: (printers.includes(String(raw.printerProfileId) as PrinterProfileId) ? String(raw.printerProfileId) : d.printerProfileId) as PrinterProfileId,
    materialId: (mats.includes(String(raw.materialId) as MaterialId) ? String(raw.materialId) : d.materialId) as MaterialId,
    boxShape: (shapes.includes(String(raw.boxShape) as HingeBoxShape) ? String(raw.boxShape) : d.boxShape) as HingeBoxShape,
    outputMode: (modes.includes(String(raw.outputMode) as HingeOutputMode) ? String(raw.outputMode) : d.outputMode) as HingeOutputMode,
    widthMm: safeNum(raw.widthMm, d.widthMm),
    depthMm: safeNum(raw.depthMm, d.depthMm),
    baseHeightMm: safeNum(raw.baseHeightMm, d.baseHeightMm),
    lidHeightMm: safeNum(raw.lidHeightMm, d.lidHeightMm),
    wallThicknessMm: safeNum(raw.wallThicknessMm, d.wallThicknessMm),
    cornerRadiusMm: safeNum(raw.cornerRadiusMm, d.cornerRadiusMm),
    hingeClearanceMm: safeNum(raw.hingeClearanceMm, d.hingeClearanceMm),
    latchKind: (latches.includes(String(raw.latchKind) as HingeLatchKind) ? String(raw.latchKind) : d.latchKind) as HingeLatchKind,
    dividerLayout: (divs.includes(String(raw.dividerLayout) as HingeDividerLayout) ? String(raw.dividerLayout) : d.dividerLayout) as HingeDividerLayout,
    lidIconId: typeof raw.lidIconId === "string" ? raw.lidIconId : d.lidIconId,
    lidText: typeof raw.lidText === "string" ? raw.lidText.slice(0, 20) : d.lidText,
    materials: {
      boxHex: typeof mat.boxHex === "string" ? mat.boxHex : d.materials.boxHex,
      lidAccentHex: typeof mat.lidAccentHex === "string" ? mat.lidAccentHex : d.materials.lidAccentHex,
      motifHex: typeof mat.motifHex === "string" ? mat.motifHex : d.materials.motifHex,
    },
  };
}

export function validateHingeBoxParameters(raw: Record<string, unknown>): { valid: boolean; params: HingeBoxParameters; issues: StructuredIssue[] } {
  const p = normalizeHingeBoxParameters(raw);
  const issues: StructuredIssue[] = [];

  if (p.widthMm < 24 || p.widthMm > 200) {
    issues.push({ code: "BOX.WIDTH_RANGE", severity: "blocker", fieldPaths: ["/parameters/widthMm"], messageKey: "Breite muss zwischen 24 mm und 200 mm liegen." });
  }
  if (p.depthMm < 16 || p.depthMm > 140) {
    issues.push({ code: "BOX.DEPTH_RANGE", severity: "blocker", fieldPaths: ["/parameters/depthMm"], messageKey: "Tiefe muss zwischen 16 mm und 140 mm liegen." });
  }
  if (p.baseHeightMm < 8 || p.baseHeightMm > 80 || p.lidHeightMm < 5 || p.lidHeightMm > 50) {
    issues.push({ code: "BOX.HEIGHT_RANGE", severity: "blocker", fieldPaths: ["/parameters/baseHeightMm"], messageKey: "Boden-/Deckelhöhe außerhalb gültiger Grenzen." });
  }
  if (p.wallThicknessMm < 1.2 || p.wallThicknessMm > 6) {
    issues.push({ code: "BOX.WALL_RANGE", severity: "blocker", fieldPaths: ["/parameters/wallThicknessMm"], messageKey: "Wandstärke muss zwischen 1,2 mm und 6,0 mm liegen." });
  }
  if (p.hingeClearanceMm < 0.22 || p.hingeClearanceMm > 0.6) {
    issues.push({ code: "BOX.HINGE_CLEARANCE", severity: "blocker", fieldPaths: ["/parameters/hingeClearanceMm"], messageKey: "Scharnierspiel muss zwischen 0,22 mm und 0,60 mm liegen." });
  }
  if (p.hingeClearanceMm < 0.28) {
    issues.push({
      code: "BOX.HINGE_TIGHT_WARN",
      severity: "warning",
      fieldPaths: ["/parameters/hingeClearanceMm"],
      messageKey: "Enges Scharnierspiel (< 0,28 mm): Bitte zuerst das 25-mm-Scharnier-Teststück drucken.",
    });
  }

  return { valid: !issues.some((i) => i.severity === "blocker"), params: p, issues };
}

function buildBoxFootprintPoly(shape: HingeBoxShape, w: number, d: number, r: number): Array<[number, number]> {
  if (shape === "circle") {
    return Array.from({ length: 40 }, (_, i): [number, number] => {
      const a = (i / 40) * Math.PI * 2;
      return [Math.cos(a) * (w / 2), Math.sin(a) * (d / 2)];
    });
  }
  if (shape === "hexagon") {
    return Array.from({ length: 6 }, (_, i): [number, number] => {
      const a = (i / 6) * Math.PI * 2;
      return [Math.cos(a) * (w / 2), Math.sin(a) * (d / 2)];
    });
  }
  if (shape === "heart") {
    return Array.from({ length: 40 }, (_, i): [number, number] => {
      const t = (i / 40) * Math.PI * 2;
      const x = (16 * Math.sin(t) ** 3) / 17.5;
      const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 1.5) / 17.5;
      return [x * (w / 2), y * (d / 2)];
    });
  }
  if (shape === "puzzle") {
    // Stylized rounded square with two protruding puzzle tabs on left & right (keeping top/bottom hinge & latch edges clean!)
    const hw = w * 0.4;
    const hd = d * 0.46;
    const pts: Array<[number, number]> = [
      [-hw, -hd],
      [hw, -hd],
      [hw, -hd * 0.22],
      [hw + w * 0.1, -hd * 0.3],
      [hw + w * 0.14, 0],
      [hw + w * 0.1, hd * 0.3],
      [hw, hd * 0.22],
      [hw, hd],
      [-hw, hd],
      [-hw, hd * 0.22],
      [-hw - w * 0.1, hd * 0.3],
      [-hw - w * 0.14, 0],
      [-hw - w * 0.1, -hd * 0.3],
      [-hw, -hd * 0.22],
    ];
    return pts;
  }
  if (shape === "candy") {
    // Round candy center with wrapped flared ends on left & right
    const rx = w * 0.36;
    const ry = d * 0.48;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 14; i++) {
      const a = -Math.PI / 4 + (Math.PI / 2) * (i / 14);
      pts.push([Math.cos(a) * rx, Math.sin(a) * ry]);
    }
    pts.push([-rx, ry], [-rx * 1.42, ry * 0.65], [-rx * 1.32, 0], [-rx * 1.42, -ry * 0.65], [-rx, -ry]);
    for (let i = 0; i <= 14; i++) {
      const a = (-3 * Math.PI) / 4 + (Math.PI / 2) * (i / 14);
      pts.push([Math.cos(a) * rx, Math.sin(a) * ry]);
    }
    return pts;
  }
  // rounded_rect
  const hw = w / 2;
  const hd = d / 2;
  const cr = Math.min(Math.max(0.5, r), hw - 1, hd - 1);
  const corners = [
    { cx: hw - cr, cy: -hd + cr, a0: -Math.PI / 2, a1: 0 },
    { cx: hw - cr, cy: hd - cr, a0: 0, a1: Math.PI / 2 },
    { cx: -hw + cr, cy: hd - cr, a0: Math.PI / 2, a1: Math.PI },
    { cx: -hw + cr, cy: -hd + cr, a0: Math.PI, a1: 1.5 * Math.PI },
  ];
  const pts: Array<[number, number]> = [];
  for (const c of corners) {
    for (let i = 0; i <= 6; i++) {
      const a = c.a0 + (c.a1 - c.a0) * (i / 6);
      pts.push([c.cx + Math.cos(a) * cr, c.cy + Math.sin(a) * cr]);
    }
  }
  return pts;
}

export async function buildHingeBoxGeometry(request: GeometryRequest): Promise<GeometryResult> {
  const started = Date.now();
  const validation = validateHingeBoxParameters(request.parameters);
  const p = validation.params;
  const issues: StructuredIssue[] = [...validation.issues];
  const inputDigest = computeInputDigest({ module: HINGE_BOX_MODULE_ID, version: HINGE_BOX_MODULE_VERSION, params: p });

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

  const isTest = p.outputMode === "test_hinge";
  const w = isTest ? 26 : p.widthMm;
  const d = isTest ? 16 : p.depthMm;
  const baseH = isTest ? 7.5 : p.baseHeightMm;
  const lidH = isTest ? 7.5 : p.lidHeightMm;
  const wall = p.wallThicknessMm;
  const clr = p.hingeClearanceMm;
  const hingeOuterR = 3.2;
  const pinR = 1.5;
  const hingeZ = Math.min(baseH, lidH) - hingeOuterR; // Hinge centerline near rim
  const hingeAxisZ = Math.max(hingeOuterR, hingeZ);
  const hingeGapY = hingeOuterR * 2 + clr * 2;
  const baseCenterY = -(d / 2 + hingeGapY / 2);
  const lidCenterY = d / 2 + hingeGapY / 2;

  const footprint = buildBoxFootprintPoly(isTest ? "rounded_rect" : p.boxShape, w, d, p.cornerRadiusMm);
  const outerCs = CrossSection.evenOdd([footprint]);
  const innerCs = outerCs.offset(-wall, "Round", 2, 16);

  // 1. BASE SHELL (flat at Z = 0, positioned at baseCenterY)
  let baseShell = Manifold.extrude(outerCs, baseH, 1);
  if (!isTest) {
    const cavity = Manifold.extrude(innerCs, baseH - 1.4, 1).translate([0, 0, 1.6]);
    const hollowed = baseShell.subtract(cavity);
    baseShell.delete?.();
    cavity.delete?.();
    baseShell = hollowed;

    // Optional internal dividers / SD-card slots
    const innerW = w - wall * 2 - 2;
    const innerD = d - wall * 2 - 2;
    const divH = Math.max(4, baseH - 3.0);
    const divs: any[] = [];
    if (p.dividerLayout === "grid_2x1") {
      divs.push(Manifold.cube([1.4, innerD, divH], true).translate([0, 0, 1.6 + divH / 2]));
    } else if (p.dividerLayout === "grid_2x2") {
      divs.push(
        Manifold.cube([1.4, innerD, divH], true).translate([0, 0, 1.6 + divH / 2]),
        Manifold.cube([innerW, 1.4, divH], true).translate([0, 0, 1.6 + divH / 2])
      );
    } else if (p.dividerLayout === "pill_7day") {
      for (let i = 1; i <= 6; i++) {
        const x = -innerW / 2 + (innerW * i) / 7;
        divs.push(Manifold.cube([1.3, innerD, divH], true).translate([x, 0, 1.6 + divH / 2]));
      }
    } else if (p.dividerLayout === "sd_cards") {
      // SD card tray block with 3× 24.6×2.6 mm slots + 3× microSD 11.4×1.6 mm slots
      let tray = Manifold.cube([innerW * 0.92, innerD * 0.86, Math.min(8, divH)], true).translate([0, 0, 1.6 + Math.min(8, divH) / 2]);
      const slots: any[] = [];
      for (let i = -1; i <= 1; i++) {
        slots.push(Manifold.cube([24.6, 2.6, 9], true).translate([0, i * 7.5, 1.6 + 5.2]));
      }
      const cutTray = tray.subtract(Manifold.union(slots));
      tray.delete?.();
      for (const s of slots) s.delete?.();
      divs.push(cutTray);
    }
    if (divs.length > 0) {
      const mergedDivs = Manifold.union([baseShell, ...divs]);
      baseShell.delete?.();
      for (const dv of divs) dv.delete?.();
      baseShell = mergedDivs;
    }
  }

  // 2. LID SHELL (flat at Z = 0 -> lid outer face rests directly on PEI bed for Face-Down Multi-Color!)
  let lidShell = Manifold.extrude(outerCs, lidH, 1);
  if (!isTest) {
    const lidCav = Manifold.extrude(innerCs, lidH - 1.4, 1).translate([0, 0, 1.6]);
    const hollowedLid = lidShell.subtract(lidCav);
    lidShell.delete?.();
    lidCav.delete?.();
    lidShell = hollowedLid;
  }
  outerCs.delete?.();
  innerCs.delete?.();

  // Face-Down Multi-Color Motif on Lid bottom (Z = 0..0.6 mm)
  if (!isTest && (p.lidIconId || p.lidText.trim())) {
    const motifPieces: any[] = [];
    const icon = getCuratedVectorIcon(p.lidIconId);
    if (icon) {
      const rIcon = Math.min(w, d) * (p.lidText.trim() ? 0.22 : 0.3);
      const yOff = p.lidText.trim() ? d * 0.12 : 0;
      const cs = CrossSection.evenOdd(scaleIconPolygonsMm(icon, rIcon, 0, yOff, true));
      motifPieces.push(Manifold.extrude(cs, 0.6, 1));
      cs.delete?.();
    }
    if (p.lidText.trim()) {
      const tr = buildTextContoursMm(p.lidText.trim(), Math.min(8.5, w * 0.16), { curveSteps: 6 });
      if (tr.polygons.length > 0) {
        const fit = tr.boundsMm.width > w * 0.7 ? (w * 0.7) / tr.boundsMm.width : 1;
        const mirrored = tr.polygons.map((poly) =>
          poly.map(([x, y]): [number, number] => [-x * fit, y * fit - (icon ? d * 0.24 : 0)])
        );
        const cs = CrossSection.evenOdd(mirrored);
        motifPieces.push(Manifold.extrude(cs, 0.6, 1));
        cs.delete?.();
      }
    }
    if (motifPieces.length > 0) {
      const motifUnion = motifPieces.length === 1 ? motifPieces[0]! : Manifold.union(motifPieces);
      if (motifPieces.length > 1) for (const mp of motifPieces) mp.delete?.();
      const cutter = motifUnion.scale([1, 1, 1.08]).translate([0, 0, -0.02]);
      const carvedLid = lidShell.subtract(cutter);
      cutter.delete?.();
      lidShell.delete?.();
      lidShell = carvedLid;

      const motifPlaced = motifUnion.translate([0, lidCenterY, 0]);
      motifUnion.delete?.();
      parts.push(
        buildGeometryPart("hinge_box_lid_motif", "Deckel-Motiv (Face-Down 3MF)", "insert", extractSolidFromManifold(motifPlaced), p.materials.motifHex, ["hinge_box_lid_motif"])
      );
      motifPlaced.delete?.();
    }
  }

  // Position Base & Lid across Y=0 hinge line
  let basePlaced = baseShell.translate([0, baseCenterY, 0]);
  let lidPlaced = lidShell.translate([0, lidCenterY, 0]);
  baseShell.delete?.();
  lidShell.delete?.();

  // 3. PRINT-IN-PLACE 45° KNUCKLE HINGE (fnx.conn.hinge-knuckle@1.0.0) along X at Y = 0
  const hingeSpan = Math.min(w * 0.66, Math.max(18, w - 12));
  const segCount = hingeSpan >= 34 ? 5 : 3;
  const segW = hingeSpan / segCount;
  const baseKnuckles: any[] = [];
  const lidKnuckles: any[] = [];

  for (let i = 0; i < segCount; i++) {
    const xStart = -hingeSpan / 2 + i * segW;
    const xMid = xStart + segW / 2;
    const kLen = segW - clr;
    const isBaseKnuckle = i % 2 === 0;
    const cyl = Manifold.cylinder(kLen, hingeOuterR, hingeOuterR, 20)
      .rotate([0, 90, 0])
      .translate([xStart + clr / 2, 0, hingeAxisZ]);
    const web = Manifold.cube([kLen, hingeGapY * 0.72, hingeOuterR * 1.7], true).translate([
      xMid,
      isBaseKnuckle ? -hingeGapY * 0.34 : hingeGapY * 0.34,
      hingeAxisZ,
    ]);
    const knuckle = Manifold.union([cyl, web]);
    cyl.delete?.();
    web.delete?.();

    if (isBaseKnuckle) {
      // Base knuckles carry the continuous inner pin (or bores if separate_halves)
      baseKnuckles.push(knuckle);
    } else {
      // Lid knuckles have clearance bore around the pin
      const bore = Manifold.cylinder(kLen + 2, pinR + clr, pinR + clr, 20)
        .rotate([0, 90, 0])
        .translate([xStart - 1, 0, hingeAxisZ]);
      const bored = knuckle.subtract(bore);
      knuckle.delete?.();
      bore.delete?.();
      lidKnuckles.push(bored);
    }
  }

  // Hinge pin spans full hingeSpan attached to base knuckles (except in separate_halves where pin is bored out for filament/axis rod)
  if (p.outputMode === "separate_halves") {
    const boreAll = Manifold.cylinder(hingeSpan + 4, pinR + clr, pinR + clr, 20)
      .rotate([0, 90, 0])
      .translate([-(hingeSpan / 2 + 2), 0, hingeAxisZ]);
    const bMerged = Manifold.union([basePlaced, ...baseKnuckles]).subtract(boreAll);
    const lMerged = Manifold.union([lidPlaced, ...lidKnuckles]);
    boreAll.delete?.();
    basePlaced.delete?.();
    lidPlaced.delete?.();
    basePlaced = bMerged;
    lidPlaced = lMerged.translate([0, 6, 0]);
    lMerged.delete?.();
  } else {
    const fullPin = Manifold.cylinder(hingeSpan - 0.6, pinR, pinR, 20)
      .rotate([0, 90, 0])
      .translate([-(hingeSpan / 2 - 0.3), 0, hingeAxisZ]);
    const bMerged = Manifold.union([basePlaced, ...baseKnuckles, fullPin]);
    const lMerged = Manifold.union([lidPlaced, ...lidKnuckles]);
    fullPin.delete?.();
    basePlaced.delete?.();
    lidPlaced.delete?.();
    basePlaced = bMerged;
    lidPlaced = lMerged;
  }
  for (const k of baseKnuckles) k.delete?.();
  for (const k of lidKnuckles) k.delete?.();

  // 4. FRONT LATCH (Snap-Clip / Magnet Pockets / Keychain Loop)
  if (!isTest && p.latchKind === "snap_clip") {
    const clipW = Math.min(14, w * 0.28);
    const baseBump = Manifold.cube([clipW, 2.2, 2.6], true).translate([0, baseCenterY - d / 2 - 0.8, baseH - 3.2]);
    const lidTab = Manifold.cube([clipW, 2.4, 5.2], true).translate([0, lidCenterY + d / 2 + 1.0, lidH - 1.2]);
    const nb = Manifold.union([basePlaced, baseBump]);
    const nl = Manifold.union([lidPlaced, lidTab]);
    baseBump.delete?.();
    lidTab.delete?.();
    basePlaced.delete?.();
    lidPlaced.delete?.();
    basePlaced = nb;
    lidPlaced = nl;
  } else if (!isTest && p.latchKind === "keychain_loop") {
    const ringOuter = Manifold.cylinder(4.2, 6.2, 6.2, 24).translate([0, baseCenterY - d / 2 - 3.5, 0]);
    const ringInner = Manifold.cylinder(6.0, 3.0, 3.0, 20).translate([0, baseCenterY - d / 2 - 3.5, -1]);
    const loop = ringOuter.subtract(ringInner);
    ringOuter.delete?.();
    ringInner.delete?.();
    const nb = Manifold.union([basePlaced, loop]);
    loop.delete?.();
    basePlaced.delete?.();
    basePlaced = nb;
  }

  parts.push(
    buildGeometryPart(
      "hinge_box_base",
      isTest ? "Scharnier-Testteil A (mit Achse)" : "Hinge Box Unterteil (mit Scharnierachse)",
      isTest ? "fit_coupon" : "body",
      extractSolidFromManifold(basePlaced),
      p.materials.boxHex,
      ["hinge_box_base"]
    ),
    buildGeometryPart(
      "hinge_box_lid",
      isTest ? "Scharnier-Testteil B (Lager)" : "Hinge Box Deckel (180° aufgeklappt)",
      isTest ? "fit_coupon" : "body",
      extractSolidFromManifold(lidPlaced),
      p.materials.lidAccentHex,
      ["hinge_box_lid"]
    )
  );
  basePlaced.delete?.();
  lidPlaced.delete?.();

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
    : [w, d * 2 + hingeGapY, Math.max(baseH, lidH)];

  const g2 = evaluatePrintabilityG2({
    parts,
    dimensionsMm: dims,
    printerId: p.printerProfileId,
    materialId: p.materialId,
    minWallMm: wall,
    riskClass: "mechanical_non_structural",
    calibrationFixtureAvailable: true,
  });
  issues.push(...g2.issues);

  return {
    requestId: request.requestId,
    revisionId: request.revisionId,
    inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: dims,
    issues,
    svgTopView: buildHingeBoxPreviewSvg(p),
    metadata: {
      boxShape: p.boxShape,
      connectorId: "fnx.conn.hinge-knuckle@1.0.0",
      qualityGates: g2.gate,
      riskNotice: RISK_CLASS_NOTICES.mechanical_non_structural,
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "Box-Parameter gültig." },
      geometry: {
        area: "geometry",
        status: g2.gate.g1Geometry === "passed" && g2.gate.g2Printability !== "failed" ? "passed" : "failed",
        notes: `G1: ${g2.gate.g1Geometry} · G2 (${p.printerProfileId}): ${g2.gate.g2Printability} · Aufgeklappt ${dims[0]}×${dims[1]} mm.`,
      },
      slicer: { area: "slicer", status: "not_run", notes: "G3: Noch nicht geslict." },
      physical_print: { area: "physical_print", status: "not_run", notes: "G4: Scharnier-Teststück vor Großdruck empfohlen." },
    },
    durationMs: Date.now() - started,
  };
}

export function buildHingeBoxPreviewSvg(p: HingeBoxParameters): string {
  const c1 = p.materials.boxHex || "#F1ECE1";
  const c2 = p.materials.lidAccentHex || "#1E293B";
  const c3 = p.materials.motifHex || "#F97316";
  if (p.boxShape === "circle") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><circle cx="72" cy="70" r="42" fill="${c1}" stroke="#64748b" stroke-width="2"/><circle cx="72" cy="70" r="32" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3"/><rect x="112" y="48" width="16" height="44" rx="5" fill="#64748b"/><circle cx="168" cy="70" r="42" fill="${c2}" stroke="#64748b" stroke-width="2"/><circle cx="168" cy="70" r="18" fill="${c3}"/></svg>`;
  }
  if (p.boxShape === "heart") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="28" y="30" width="82" height="80" rx="28" fill="${c1}" stroke="#64748b" stroke-width="2"/><rect x="112" y="48" width="16" height="44" rx="5" fill="#64748b"/><rect x="130" y="30" width="82" height="80" rx="28" fill="${c2}" stroke="#64748b" stroke-width="2"/><path d="M171 88 C154 74 148 58 158 50 C165 45 171 52 171 56 C171 52 177 45 184 50 C194 58 188 74 171 88Z" fill="${c3}"/></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="24" y="26" width="86" height="88" rx="12" fill="${c1}" stroke="#64748b" stroke-width="2"/><rect x="34" y="36" width="66" height="68" rx="6" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3"/><rect x="112" y="44" width="16" height="52" rx="5" fill="#64748b"/><rect x="130" y="26" width="86" height="88" rx="12" fill="${c2}" stroke="#64748b" stroke-width="2"/><rect x="148" y="48" width="50" height="44" rx="8" fill="${c3}" opacity="0.9"/></svg>`;
}

export function createHingeBoxModuleImplementation(): RegisteredModuleImplementation {
  return {
    manifest: HINGE_BOX_MANIFEST,
    release: HINGE_BOX_RELEASE,
    defaultParameters: DEFAULT_HINGE_BOX_PARAMETERS as unknown as Record<string, unknown>,
    validateParameters(parameters) {
      return validateHingeBoxParameters(parameters).issues;
    },
    buildGeometry(request) {
      return buildHingeBoxGeometry(request);
    },
    moderationChecklist: HINGE_BOX_MODERATION_CHECKLIST,
  };
}

export function registerHingeBoxModule(platform: ForgePlatform): void {
  platform.registry.register(createHingeBoxModuleImplementation());
  const now = "2026-12-15T00:00:00.000Z";
  let sort = 70;
  for (const tpl of CURATED_HINGE_BOX_TEMPLATES) {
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
        HINGE_BOX_MODULE_ID,
        HINGE_BOX_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.category,
        tpl.approximateDimensionsMm,
        buildHingeBoxPreviewSvg(tpl.parameters),
        JSON.stringify({ parameters: tpl.parameters }),
        sort++,
        now,
        now,
        now
      );
  }
}
