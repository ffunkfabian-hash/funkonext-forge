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
  normalizeHex,
  CONNECTOR_REGISTRY,
  BRICK_BUILDER_PARAMETER_BOUNDS,
  CORE_CONTRACT_VERSION,
  RISK_CLASS_NOTICES,
  clampNum,
  clampToBounds,
  flatMarkingDepthMm,
  readFlatMarking,
  computeInputDigest,
  DEFAULT_PRINTER_PROFILE_ID,
  resolvePrinterProfileId,
  evaluatePrintabilityG2,
  readNum,
  reportUnreadableParameters,
} from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  buildTextContoursMm,
  contrastRatio,
  reportMissingGlyphs,
  extractSolidFromManifold,
  sinkMarking,
  withManifoldScope,
  type ManifoldWasm,
  validateGeometryParts,
  withTextFont,
} from "@funkonext/geometry";

export const BRICK_BUILDER_MODULE_ID = "brick-builder" as const;
export const BRICK_BUILDER_MODULE_VERSION = "1.1.0" as const;

export type BrickKind = "brick" | "plate" | "tile" | "slope" | "round" | "technic" | "labeled_tile";
export type BrickMode = "single_brick" | "calibration_pair" | "assembly_set";
export type BrickLayoutMode = "assembled" | "print_plates";

export interface BrickPlacement {
  id: string;
  kind: BrickKind;
  studsX: number;
  studsY: number;
  /** Height in plate units (1 plate = 3.2 mm; 3 plates = 9.6 mm standard brick) */
  platesH: number;
  /** Grid coordinates (X, Y in 8mm stud units, Z in 3.2mm plate units) */
  x: number;
  y: number;
  z: number;
  rotationDeg: 0 | 90 | 180 | 270;
  colorHex: string;
  labelText?: string;
}

export interface BrickBuilderParameters {
  mode: BrickMode;
  layoutMode: BrickLayoutMode;
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  /** Calibratable stud diameter in mm (default 4.82 mm; configurable 4.74..4.94 mm) */
  studDiameterMm: number;
  /** Outer wall thickness in mm (default 1.5 mm) */
  wallThicknessMm: number;
  /** Text of tiles level with the surface instead of raised. */
  flatMarking?: true;
  /** Single brick fields (used when mode === 'single_brick') */
  singleBrick: {
    kind: BrickKind;
    studsX: number;
    studsY: number;
    platesH: number;
    colorHex: string;
    labelText: string;
  };
  /** Multi-brick assembly (used when mode === 'assembly_set') */
  bricks: BrickPlacement[];
}

export interface BrickBomItem {
  key: string;
  kind: BrickKind;
  studsX: number;
  studsY: number;
  platesH: number;
  colorHex: string;
  quantity: number;
}

export interface BrickAssemblyAnalysis {
  collisions: Array<{ aId: string; bId: string; cell: [number, number, number] }>;
  floatingBrickIds: string[];
  connectedCount: number;
  bom: BrickBomItem[];
  layerCount: number;
}

const BRICK_SPEC = CONNECTOR_REGISTRY["fnx.conn.brick-8mm@1.0.0"]!.nominalDimensionsMm;
const PITCH = BRICK_SPEC.pitchMm!; // 8.00 mm
const PLATE_H = BRICK_SPEC.plateHeightMm!; // 3.20 mm
const STUD_H = BRICK_SPEC.studHeightMm!; // 1.70 mm
const SIDE_PLAY = BRICK_SPEC.sidePlayPerEdgeMm!; // 0.10 mm per side
/** Thickest wall that leaves room for the studs of the brick below; thicker walls get a notch per stud. */
const MAX_PLAIN_WALL_MM = 1.5;
const STUD_NOTCH_R = BRICK_SPEC.studDiameterMm! / 2 + 0.05;
const TUBE_OUTER_D = BRICK_SPEC.tubeOuterDiameterMm!; // 6.51 mm

export function effectiveFootprint(b: Pick<BrickPlacement, "studsX" | "studsY" | "rotationDeg">): [number, number] {
  return b.rotationDeg === 90 || b.rotationDeg === 270 ? [b.studsY, b.studsX] : [b.studsX, b.studsY];
}

/**
 * Stud positions of a round brick, as grid cells of the square around it: everything the 8 mm grid offers inside the
 * circle. The four studs of a 2×2 reach 0.2 mm past its edge and are trimmed there, as on the moulded original.
 */
function roundStudCells(side: number): Array<[number, number]> {
  const r = (side * PITCH) / 2 - SIDE_PLAY;
  const cells: Array<[number, number]> = [];
  for (let ix = 0; ix < side; ix++) {
    for (let iy = 0; iy < side; iy++) {
      const reach = Math.hypot((ix - (side - 1) / 2) * PITCH, (iy - (side - 1) / 2) * PITCH) + BRICK_SPEC.studDiameterMm! / 2;
      if (reach <= r + 0.3) cells.push([ix, iy]);
    }
  }
  return cells;
}

/**
 * Real Connector-Graph & Voxel Collision Analyzer (Audit Section 5.7):
 * - Checks discrete 3D voxel collisions
 * - Checks actual top-stud <-> bottom-socket connectivity from build plate Z = 0 upward
 * - Flags floating / mechanically unconnected bricks
 * - Produces deterministic BOM & layer count
 */
export function analyzeBrickAssembly(bricks: BrickPlacement[]): BrickAssemblyAnalysis {
  const occupied = new Map<string, string>(); // "x,y,z" -> brickId
  const collisions: Array<{ aId: string; bId: string; cell: [number, number, number] }> = [];
  const topStudsByBrick = new Map<string, Set<string>>(); // brickId -> set of "x,y,topZ"
  const topStudOwner = new Map<string, string>(); // "x,y,topZ" -> brickId

  for (const b of bricks) {
    const [sx, sy] = effectiveFootprint(b);
    const hasTopStuds = b.kind !== "tile" && b.kind !== "labeled_tile" && b.kind !== "slope";
    const studSet = new Set<string>();
    const roundCells = b.kind === "round" && sx === sy ? new Set(roundStudCells(sx).map(([ix, iy]) => `${ix},${iy}`)) : null;
    for (let dx = 0; dx < sx; dx++) {
      for (let dy = 0; dy < sy; dy++) {
        for (let dz = 0; dz < b.platesH; dz++) {
          const key = `${b.x + dx},${b.y + dy},${b.z + dz}`;
          const prev = occupied.get(key);
          if (prev && prev !== b.id) {
            collisions.push({ aId: prev, bId: b.id, cell: [b.x + dx, b.y + dy, b.z + dz] });
          } else {
            occupied.set(key, b.id);
          }
        }
        if (hasTopStuds && (!roundCells || roundCells.has(`${dx},${dy}`))) {
          const sk = `${b.x + dx},${b.y + dy},${b.z + b.platesH}`;
          studSet.add(sk);
          topStudOwner.set(sk, b.id);
        }
      }
    }
    topStudsByBrick.set(b.id, studSet);
  }

  // Build adjacency graph (brick grounded at z === 0 OR snapped onto another brick's top studs OR supporting below)
  const adj = new Map<string, Set<string>>();
  for (const b of bricks) adj.set(b.id, new Set());

  for (const b of bricks) {
    const [sx, sy] = effectiveFootprint(b);
    for (let dx = 0; dx < sx; dx++) {
      for (let dy = 0; dy < sy; dy++) {
        const belowStudKey = `${b.x + dx},${b.y + dy},${b.z}`;
        const belowOwner = topStudOwner.get(belowStudKey);
        if (belowOwner && belowOwner !== b.id) {
          adj.get(b.id)!.add(belowOwner);
          adj.get(belowOwner)!.add(b.id);
        }
      }
    }
  }

  // BFS from all grounded bricks (z === 0)
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const b of bricks) {
    if (b.z === 0) {
      visited.add(b.id);
      queue.push(b.id);
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const nb of adj.get(cur) || []) {
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }

  const floatingBrickIds = bricks.filter((b) => !visited.has(b.id)).map((b) => b.id);

  // Deterministic BOM grouped by type, footprint, height & color
  const bomMap = new Map<string, BrickBomItem>();
  let maxZ = 0;
  for (const b of bricks) {
    maxZ = Math.max(maxZ, b.z + b.platesH);
    const key = `${b.kind}|${b.studsX}x${b.studsY}x${b.platesH}|${b.colorHex.toUpperCase()}`;
    const existing = bomMap.get(key);
    if (existing) existing.quantity++;
    else {
      bomMap.set(key, {
        key,
        kind: b.kind,
        studsX: b.studsX,
        studsY: b.studsY,
        platesH: b.platesH,
        colorHex: b.colorHex.toUpperCase(),
        quantity: 1,
      });
    }
  }

  return {
    collisions,
    floatingBrickIds,
    connectedCount: visited.size,
    bom: [...bomMap.values()].sort((a, b) => a.key.localeCompare(b.key)),
    layerCount: maxZ,
  };
}

export interface CuratedBrickTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  approximateDimensionsMm: string;
  publishToPublicCatalog: boolean;
  parameters: BrickBuilderParameters;
}

const PEN_HOLDER_SET: BrickPlacement[] = [
  { id: "b1", kind: "plate", studsX: 6, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: "#334155" },
  { id: "b2", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: "#F97316" },
  { id: "b3", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 5, z: 1, rotationDeg: 0, colorHex: "#F97316" },
  { id: "b4", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 0, y: 1, z: 1, rotationDeg: 0, colorHex: "#1E293B" },
  { id: "b5", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 5, y: 1, z: 1, rotationDeg: 0, colorHex: "#1E293B" },
  { id: "b6", kind: "brick", studsX: 1, studsY: 6, platesH: 3, x: 0, y: 0, z: 4, rotationDeg: 0, colorHex: "#F97316" },
  { id: "b7", kind: "brick", studsX: 1, studsY: 6, platesH: 3, x: 5, y: 0, z: 4, rotationDeg: 0, colorHex: "#F97316" },
  { id: "b8", kind: "brick", studsX: 4, studsY: 1, platesH: 3, x: 1, y: 0, z: 4, rotationDeg: 0, colorHex: "#1E293B" },
  { id: "b9", kind: "brick", studsX: 4, studsY: 1, platesH: 3, x: 1, y: 5, z: 4, rotationDeg: 0, colorHex: "#1E293B" },
  { id: "b10", kind: "labeled_tile", studsX: 4, studsY: 1, platesH: 1, x: 1, y: 0, z: 7, rotationDeg: 0, colorHex: "#F8FAFC", labelText: "FORGE" },
];

const PHONE_STAND_SET: BrickPlacement[] = [
  { id: "p1", kind: "plate", studsX: 6, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: "#1E293B" },
  { id: "p2", kind: "tile", studsX: 6, studsY: 1, platesH: 1, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: "#F97316" },
  { id: "p3", kind: "brick", studsX: 6, studsY: 2, platesH: 3, x: 0, y: 4, z: 1, rotationDeg: 0, colorHex: "#0284C7" },
  { id: "p4", kind: "slope", studsX: 6, studsY: 2, platesH: 3, x: 0, y: 4, z: 4, rotationDeg: 0, colorHex: "#38BDF8" },
];

const DEFAULT_BRICK_PARAMS: BrickBuilderParameters = {
  mode: "assembly_set",
  layoutMode: "assembled",
  printerProfileId: DEFAULT_PRINTER_PROFILE_ID,
  materialId: "PLA",
  studDiameterMm: 4.82,
  wallThicknessMm: 1.5,
  singleBrick: {
    kind: "brick",
    studsX: 2,
    studsY: 4,
    platesH: 3,
    colorHex: "#DC2626",
    labelText: "FORGE",
  },
  bricks: PEN_HOLDER_SET,
};

export const CURATED_BRICK_TEMPLATES: CuratedBrickTemplate[] = [
  {
    templateId: "brick-calibration-2x2",
    slug: "klemmbaustein-kalibrierpaar-2x2",
    title: "Klemmbaustein 2×2 Klemmkraft-Kalibrierpaar (Männlich + Weiblich)",
    summary:
      "Reproduzierbares 2×2-Testpaar für unser 8,0-mm-Noppenstein-System zum Einstellen der idealen Klemmkraft auf deinem Drucker.",
    useCase: "Toleranz-Kalibrierung in X/Y-Orientierung vor dem Druck ganzer Sets",
    category: "Klemmbausteine & Sets",
    approximateDimensionsMm: "37,8 × 15,8 × 11,2 mm (2 Steine)",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_BRICK_PARAMS, mode: "calibration_pair" },
  },
  {
    templateId: "brick-single-2x4",
    slug: "klemmbaustein-basis-2x4",
    title: "Einzelstein-Generator (8-mm-System: Stein, Platte, Fliese, Schrägstein)",
    summary:
      "Parametrischer 8-mm-Noppenstein (1×1 bis 8×8) mit echten Unterseiten-Klemmröhren, Anti-Elephant-Foot-Fase und wählbarer Steinform.",
    useCase: "Ersatzsteine, eigene Bauprojekte & Sondergrößen",
    category: "Klemmbausteine & Sets",
    approximateDimensionsMm: "15,8 × 31,8 × 11,2 mm",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_BRICK_PARAMS, mode: "single_brick" },
  },
  {
    templateId: "brick-labeled-tile",
    slug: "klemmbaustein-beschriftete-fliese",
    title: "Beschriftete Klemmbaustein-Fliese (Multi-Color 3MF)",
    summary: "Glatte 2×4 Fliese mit erhabenem Wunschtext als eigenem Farbkörper – ideal für Namens-Aufsteller & beschriftete Modelle.",
    useCase: "Personalisierte Namensfliesen, Schildsteine & Geschenke",
    category: "Klemmbausteine & Sets",
    approximateDimensionsMm: "31,8 × 15,8 × 3,8 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_BRICK_PARAMS,
      mode: "single_brick",
      singleBrick: { kind: "labeled_tile", studsX: 4, studsY: 2, platesH: 1, colorHex: "#1E293B", labelText: "FORGE" },
    },
  },
  {
    templateId: "brick-set-penholder",
    slug: "klemmbaustein-set-stiftehalter",
    title: "Klemmbaustein-Set: Schreibtisch-Stiftehalter (10 Steine)",
    summary:
      "Fertiges Set aus 10 Steinen mit beschrifteter Frontfliese und Stückliste. Du kannst jeden Stein ändern.",
    useCase: "Schreibtisch-Organizer & Demo-Set für den interaktiven 3D-Klemmbaustein-Builder",
    category: "Klemmbausteine & Sets",
    approximateDimensionsMm: "47,8 × 47,8 × 26,2 mm (10 Steine)",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_BRICK_PARAMS, mode: "assembly_set", bricks: PEN_HOLDER_SET },
  },
  {
    templateId: "brick-set-phonestand",
    slug: "klemmbaustein-set-handyhalter",
    title: "Klemmbaustein-Set: Kompakter Handy-Ständer (4 Steine)",
    summary: "Minimalistischer Smartphone-Aufsteller mit 45°-Schrägstein-Rückenlehne – direkt im Builder erweiterbar.",
    useCase: "Schreibtisch, Nachttisch & Werkstatt-Handyhalter",
    category: "Klemmbausteine & Sets",
    approximateDimensionsMm: "47,8 × 47,8 × 22,4 mm (4 Steine)",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_BRICK_PARAMS, mode: "assembly_set", bricks: PHONE_STAND_SET },
  },
];

export const DEFAULT_BRICK_BUILDER_PARAMETERS: BrickBuilderParameters = structuredClone(CURATED_BRICK_TEMPLATES[0]!.parameters);

export const BRICK_BUILDER_MANIFEST: ModuleManifest = {
  moduleId: BRICK_BUILDER_MODULE_ID,
  moduleVersion: BRICK_BUILDER_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/brick-builder/1.0.0/parameters.json",
  editorEntry: "internal://modules/brick-builder/editor",
  validateEntry: "internal://modules/brick-builder/validate",
  buildEntry: "internal://modules/brick-builder/build",
  templateProvider: "internal://modules/brick-builder/templates",
  moderationChecklistRef: "internal://checklists/brick-builder/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const BRICK_BUILDER_RELEASE: ModuleRelease = {
  releaseId: "brick-builder-1.1.0-r1",
  moduleId: BRICK_BUILDER_MODULE_ID,
  moduleVersion: BRICK_BUILDER_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-brick-builder-1.1.0-8mm-graph-bom").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: { "manifold-3d": "4.0.0", "opentype.js": "2.0.2", "dejavu-fonts-ttf": "2.37.3" },
  qualityProfiles: {
    preview: { circularSegments: 18, curveToleranceMm: 0.25 },
    standard: { circularSegments: 28, curveToleranceMm: 0.12 },
    export: { circularSegments: 36, curveToleranceMm: 0.06 },
  },
  enabled: true,
  publishedAt: "2026-12-17T00:00:00.000Z",
};

export const BRICK_BUILDER_MODERATION_CHECKLIST = [
  { id: "brick-no-ip", label: "Keine geschützten Fremdmarken, Minifiguren oder Lizenzmotive im Set", required: true },
  { id: "brick-connected", label: "Connector-Graph meldet 0 Kollisionen und keine unverbundenen schwebenden Steine", required: true },
];

function safeInt(v: unknown, fb: number, min: number, max: number): number {
  return Math.round(clampNum(v, fb, min, max));
}

export function normalizeBrickBuilderParameters(raw: Record<string, unknown>): BrickBuilderParameters {
  const d = DEFAULT_BRICK_PARAMS;
  const modes: BrickMode[] = ["single_brick", "calibration_pair", "assembly_set"];
  const layouts: BrickLayoutMode[] = ["assembled", "print_plates"];
  const kinds: BrickKind[] = ["brick", "plate", "tile", "slope", "round", "technic", "labeled_tile"];
  const mats: MaterialId[] = ["PLA", "PETG", "TPU_95A", "ASA"];

  const sb = (raw.singleBrick && typeof raw.singleBrick === "object" ? raw.singleBrick : {}) as Record<string, unknown>;
  const rawBricks = Array.isArray(raw.bricks) ? raw.bricks : d.bricks;
  const bricks: BrickPlacement[] = rawBricks.slice(0, 64).map((item: any, idx: number) => ({
    id: typeof item?.id === "string" && item.id ? item.id : `b-${idx + 1}`,
    kind: (kinds.includes(String(item?.kind) as BrickKind) ? String(item.kind) : "brick") as BrickKind,
    studsX: safeInt(item?.studsX, 2, BRICK_BUILDER_PARAMETER_BOUNDS.studsX.min, BRICK_BUILDER_PARAMETER_BOUNDS.studsX.max),
    studsY: safeInt(item?.studsY, 4, BRICK_BUILDER_PARAMETER_BOUNDS.studsY.min, BRICK_BUILDER_PARAMETER_BOUNDS.studsY.max),
    platesH: safeInt(item?.platesH, 3, BRICK_BUILDER_PARAMETER_BOUNDS.platesH.min, BRICK_BUILDER_PARAMETER_BOUNDS.platesH.max),
    x: safeInt(item?.x, 0, -16, 16),
    y: safeInt(item?.y, 0, -16, 16),
    z: safeInt(item?.z, 0, 0, 24),
    rotationDeg: ([0, 90, 180, 270].includes(Number(item?.rotationDeg)) ? Number(item.rotationDeg) : 0) as 0 | 90 | 180 | 270,
    colorHex: normalizeHex(item?.colorHex, "#DC2626"),
    labelText: typeof item?.labelText === "string" ? item.labelText.slice(0, 16) : undefined,
  }));

  return {
    mode: (modes.includes(String(raw.mode) as BrickMode) ? String(raw.mode) : d.mode) as BrickMode,
    layoutMode: (layouts.includes(String(raw.layoutMode) as BrickLayoutMode) ? String(raw.layoutMode) : d.layoutMode) as BrickLayoutMode,
    printerProfileId: resolvePrinterProfileId(raw.printerProfileId),
    materialId: (mats.includes(String(raw.materialId) as MaterialId) ? String(raw.materialId) : d.materialId) as MaterialId,
    studDiameterMm: clampToBounds(raw.studDiameterMm, d.studDiameterMm, BRICK_BUILDER_PARAMETER_BOUNDS.studDiameterMm),
    wallThicknessMm: clampToBounds(raw.wallThicknessMm, d.wallThicknessMm, BRICK_BUILDER_PARAMETER_BOUNDS.wallThicknessMm),
    ...readFlatMarking(raw),
    singleBrick: {
      kind: (kinds.includes(String(sb.kind) as BrickKind) ? String(sb.kind) : d.singleBrick.kind) as BrickKind,
      studsX: safeInt(sb.studsX, d.singleBrick.studsX, BRICK_BUILDER_PARAMETER_BOUNDS.studsX.min, BRICK_BUILDER_PARAMETER_BOUNDS.studsX.max),
      studsY: safeInt(sb.studsY, d.singleBrick.studsY, BRICK_BUILDER_PARAMETER_BOUNDS.studsY.min, BRICK_BUILDER_PARAMETER_BOUNDS.studsY.max),
      platesH: safeInt(sb.platesH, d.singleBrick.platesH, BRICK_BUILDER_PARAMETER_BOUNDS.platesH.min, BRICK_BUILDER_PARAMETER_BOUNDS.platesH.max),
      colorHex: normalizeHex(sb.colorHex, d.singleBrick.colorHex),
      labelText: typeof sb.labelText === "string" ? sb.labelText.slice(0, 16) : d.singleBrick.labelText,
    },
    bricks,
  };
}

export function validateBrickBuilderParameters(raw: Record<string, unknown>): { valid: boolean; params: BrickBuilderParameters; issues: StructuredIssue[] } {
  const p = normalizeBrickBuilderParameters(raw);
  const issues: StructuredIssue[] = [];
  // Range checks look at the entered value: the geometry is built from the clamped one, so nothing passes silently.
  const entered = {
    studDiameterMm: readNum(raw.studDiameterMm) ?? p.studDiameterMm,
    wallThicknessMm: readNum(raw.wallThicknessMm) ?? p.wallThicknessMm,
  };

  issues.push(...reportUnreadableParameters(raw, p, BRICK_BUILDER_PARAMETER_BOUNDS, "BRICK.PARAMETER_UNREADABLE"));
  const rawSingle = (raw.singleBrick && typeof raw.singleBrick === "object" ? raw.singleBrick : {}) as Record<string, unknown>;
  issues.push(...reportUnreadableParameters(rawSingle, p.singleBrick, BRICK_BUILDER_PARAMETER_BOUNDS, "BRICK.PARAMETER_UNREADABLE"));
  const unevenRound = [
    ...(p.mode === "single_brick" ? [{ path: "/parameters/singleBrick", ...p.singleBrick }] : []),
    ...(p.mode === "assembly_set" ? p.bricks.map((b, i) => ({ path: `/parameters/bricks/${i}`, ...b })) : []),
  ].filter((b) => b.kind === "round" && b.studsX !== b.studsY);
  const labeledTiles = [
    ...(p.mode === "single_brick" ? [{ path: "/parameters/singleBrick", ...p.singleBrick }] : []),
    ...(p.mode === "assembly_set" ? p.bricks.map((b, i) => ({ path: `/parameters/bricks/${i}`, ...b })) : []),
  ].filter((b) => b.kind === "labeled_tile");
  for (const b of labeledTiles) reportMissingGlyphs(issues, b.labelText ?? "", `${b.path}/labelText`);
  for (const b of unevenRound) {
    const side = Math.min(b.studsX, b.studsY);
    issues.push({
      code: "BRICK.ROUND_NOT_SQUARE",
      severity: "warning",
      fieldPaths: [b.path],
      messageKey: `Runde Steine haben gleich viele Noppen in beide Richtungen; statt ${b.studsX}×${b.studsY} wird ${side}×${side} gebaut.`,
      suggestedAction: "Für beide Richtungen dieselbe Noppenzahl wählen.",
    });
  }

  if (entered.studDiameterMm < 4.7 || entered.studDiameterMm > 4.98) {
    issues.push({
      code: "BRICK.STUD_DIAMETER_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/studDiameterMm"],
      messageKey: "Kalibrierter Noppen-Ø muss zwischen 4,70 mm und 4,98 mm liegen (Standard: 4,82 mm).",
    });
  }
  if (entered.wallThicknessMm < 1.1 || entered.wallThicknessMm > 2.2) {
    issues.push({
      code: "BRICK.WALL_RANGE",
      severity: "blocker",
      fieldPaths: ["/parameters/wallThicknessMm"],
      messageKey: "Wandstärke muss zwischen 1,10 mm und 2,20 mm liegen (Standard: 1,50 mm).",
    });
  }
  if (p.mode === "assembly_set") {
    if (p.bricks.length === 0) {
      issues.push({
        code: "BRICK.EMPTY_SET",
        severity: "blocker",
        fieldPaths: ["/parameters/bricks"],
        messageKey: "Das Klemmbaustein-Set enthält noch keinen Stein.",
      });
    } else {
      const analysis = analyzeBrickAssembly(p.bricks);
      if (analysis.collisions.length > 0) {
        issues.push({
          code: "BRICK.COLLISION_OVERLAP",
          severity: "blocker",
          fieldPaths: ["/parameters/bricks"],
          messageKey: `Kollision erkannt: ${analysis.collisions.length} überlappende Rasterzellen (z. B. zwischen ${analysis.collisions[0]!.aId} und ${analysis.collisions[0]!.bId}).`,
        });
      }
      if (analysis.floatingBrickIds.length > 0) {
        issues.push({
          code: "BRICK.FLOATING_UNCONNECTED",
          severity: "warning",
          fieldPaths: ["/parameters/bricks"],
          messageKey: `Unverbundene / schwebende Steine erkannt (${analysis.floatingBrickIds.join(", ")}): Bitte auf vorhandene Noppen setzen oder auf der untersten Ebene aufstellen.`,
        });
      }
    }
  }

  return { valid: !issues.some((i) => i.severity === "blocker" && i.code !== "CORE.FONT_MISSING_GLYPHS"), params: p, issues };
}

/**
 * Builds one genuine watertight 8.0-mm interlocking brick manifold centered at its local origin (Z = 0..H).
 */
/** Text level with its tile is told from it by colour only, so there it takes the first colour that stands out from every tile. */
function labelInk(usual: string, bricks: ReadonlyArray<{ kind: BrickKind; colorHex: string; labelText?: string }>, flat?: true): string {
  if (!flat) return usual;
  const tiles = bricks.filter((b) => b.kind === "labeled_tile" && b.labelText?.trim());
  const contrast = (ink: string) => Math.min(...tiles.map((b) => contrastRatio(ink, b.colorHex)));
  const inks = [usual, "#1E293B", "#F8FAFC", "#F97316"];
  return inks.find((ink) => contrast(ink) >= 2) ?? inks.reduce((best, ink) => (contrast(ink) > contrast(best) ? ink : best));
}

function buildSingleBrickSolid(
  Manifold: any,
  CrossSection: any,
  spec: {
    kind: BrickKind;
    studsX: number;
    studsY: number;
    platesH: number;
    studDiameterMm: number;
    wallThicknessMm: number;
    labelText?: string;
    flatMarking?: true;
  }
): { bodySolid: any; labelSolid: any | null; outerW: number; outerD: number; totalH: number } {
  const outerW = spec.studsX * PITCH - SIDE_PLAY * 2;
  const outerD = spec.studsY * PITCH - SIDE_PLAY * 2;
  const bodyH = spec.platesH * PLATE_H;
  const roofT = 1.2;
  const wall = spec.wallThicknessMm;
  const studR = spec.studDiameterMm / 2;

  let body: any;
  if (spec.kind === "round") {
    const r = Math.min(outerW, outerD) / 2;
    body = Manifold.cylinder(bodyH, r, r, 28);
    if (bodyH > roofT + 0.5 && r > wall + 1.5) {
      const cav = Manifold.cylinder(bodyH - roofT + 0.1, r - wall, r - wall, 24).translate([0, 0, -0.1]);
      const h = body.subtract(cav);
      body.delete?.();
      cav.delete?.();
      body = h;
      const side = Math.min(spec.studsX, spec.studsY); // the outline follows the shorter side, so the grid does too
      if (side === 1 && r - wall < STUD_NOTCH_R) {
        body = body.subtract(Manifold.cylinder(STUD_H + 0.4, STUD_NOTCH_R, STUD_NOTCH_R, 18).translate([0, 0, -0.1]));
      } else if (side >= 2) {
        // The studs of the brick below reach through the round wall: notches for them, and the clutch tube between them
        const notch = Manifold.cylinder(STUD_H + 0.4, studR + 0.1, studR + 0.1, 18).translate([0, 0, -0.1]);
        const notches: any[] = [];
        const tubes: any[] = [];
        const tube = Manifold.cylinder(bodyH - roofT + 0.15, TUBE_OUTER_D / 2, TUBE_OUTER_D / 2, 20)
          .subtract(Manifold.cylinder(bodyH + 1, studR + 0.04, studR + 0.04, 20).translate([0, 0, -0.2]).intersect(
            Manifold.cylinder(bodyH - roofT + 0.1, r, r, 20).translate([0, 0, -0.1])
          ));
        for (let ix = 0; ix < side; ix++) {
          for (let iy = 0; iy < side; iy++) {
            const x = (ix - (side - 1) / 2) * PITCH;
            const y = (iy - (side - 1) / 2) * PITCH;
            notches.push(notch.translate([x, y, 0]));
            if (ix < side - 1 && iy < side - 1 && Math.hypot(x + PITCH / 2, y + PITCH / 2) + TUBE_OUTER_D / 2 <= r - wall) {
              tubes.push(tube.translate([x + PITCH / 2, y + PITCH / 2, 0]));
            }
          }
        }
        body = Manifold.union([body.subtract(Manifold.union(notches)), ...tubes]);
      }
    }
  } else {
    body = Manifold.cube([outerW, outerD, bodyH], true).translate([0, 0, bodyH / 2]);

    // Slope bevel cut for 36° slope bricks (preserve solid >= 1.3 mm sloped roof above underside cavity!)
    let slopeBodyRef: any | null = null;
    let slopeOuter: any | null = null;
    if (spec.kind === "slope" && spec.studsY >= 2) {
      const slopeCut = Manifold.cube([outerW + 2, outerD * 1.4, bodyH * 1.4], true)
        .rotate([36, 0, 0])
        .translate([0, -outerD * 0.34, bodyH * 0.96]);
      // A one-plate vertical base under the slope (like the moulded original) keeps room for the studs of the brick
      // below; without it the slope roof sank to the bed and studs underneath ran through it (G6, 77 mm³)
      const studBase = Manifold.cube([outerW, outerD, Math.min(bodyH, PLATE_H)], true).translate([0, 0, Math.min(bodyH, PLATE_H) / 2]);
      // On short, tall bricks the cutter leaves a loose sliver at the upper back edge; only the brick itself stays
      const sloped = Manifold.union([body.subtract(slopeCut), studBase])
        .decompose()
        .reduce((a: any, b: any) => (b.volume() > a.volume() ? b : a));
      slopeCut.delete?.();
      studBase.delete?.();
      body.delete?.();
      body = sloped;
      slopeBodyRef = body.translate([0, 0, -1.35]);
      // Tubes and pins run up into the roof: cut at the cavity height they stood loose under the raised stud room
      slopeOuter = body.translate([0, 0, 0]);
    }

    // Hollow underside socket cavity (intersected with lowered slope roof so slopes NEVER punch open!)
    const innerW = outerW - wall * 2;
    const innerD = outerD - wall * 2;
    if (innerW > 2.0 && innerD > 2.0 && bodyH > roofT + 0.6) {
      let cav = Manifold.cube([innerW, innerD, bodyH - roofT + 0.1], true).translate([0, 0, (bodyH - roofT) / 2 - 0.05]);
      if (slopeBodyRef) {
        // Roof-following cavity, but never lower than the stud height plus play
        const studRoom = Manifold.cube([innerW, innerD, STUD_H + 0.3 + 0.1], true).translate([0, 0, (STUD_H + 0.3 + 0.1) / 2 - 0.1]);
        const safeCav = Manifold.union([cav.intersect(slopeBodyRef), studRoom]);
        cav.delete?.();
        studRoom.delete?.();
        cav = safeCav;
      }
      const hollowed = body.subtract(cav);
      body.delete?.();
      cav.delete?.();
      body = hollowed;

      if (wall > MAX_PLAIN_WALL_MM) {
        // The studs of the brick below stand 1.5 mm from its edge: make room for them in the lower end of the wall
        const notch = Manifold.cylinder(STUD_H + 0.4, STUD_NOTCH_R, STUD_NOTCH_R, 18).translate([0, 0, -0.1]);
        const notches: any[] = [];
        for (let ix = 0; ix < spec.studsX; ix++) {
          for (let iy = 0; iy < spec.studsY; iy++) {
            notches.push(notch.translate([(ix - (spec.studsX - 1) / 2) * PITCH, (iy - (spec.studsY - 1) / 2) * PITCH, 0]));
          }
        }
        body = body.subtract(Manifold.union(notches));
      }

      // Underside clutch tubes (for >= 2x2) or thin divider ribs (for 1xN)
      const internals: any[] = [];
      const tubeH = bodyH - roofT;
      if (spec.studsX >= 2 && spec.studsY >= 2) {
        const outerTubeR = TUBE_OUTER_D / 2;
        const innerTubeR = Math.max(1.8, studR + 0.04);
        const tubeProto = Manifold.cylinder(tubeH + 0.15, outerTubeR, outerTubeR, 20)
          .subtract(Manifold.cylinder(tubeH + 0.6, innerTubeR, innerTubeR, 20).translate([0, 0, -0.2]));
        for (let ix = 0; ix < spec.studsX - 1; ix++) {
          for (let iy = 0; iy < spec.studsY - 1; iy++) {
            const tx = (ix - (spec.studsX - 2) / 2) * PITCH;
            const ty = (iy - (spec.studsY - 2) / 2) * PITCH;
            const rawT = tubeProto.translate([tx, ty, 0]);
            if (slopeOuter) {
              const clipped = rawT.intersect(slopeOuter);
              rawT.delete?.();
              internals.push(clipped);
            } else {
              internals.push(rawT);
            }
          }
        }
        tubeProto.delete?.();
      } else if (spec.studsX > 1 || spec.studsY > 1) {
        // Center clutch pins for 1xN bricks
        const pinR = 1.55;
        if (spec.studsX > 1) {
          for (let ix = 0; ix < spec.studsX - 1; ix++) {
            const tx = (ix - (spec.studsX - 2) / 2) * PITCH;
            const rawP = Manifold.cylinder(tubeH + 0.1, pinR, pinR, 14).translate([tx, 0, 0]);
            if (slopeOuter) {
              const clipped = rawP.intersect(slopeOuter);
              rawP.delete?.();
              internals.push(clipped);
            } else {
              internals.push(rawP);
            }
          }
        } else {
          for (let iy = 0; iy < spec.studsY - 1; iy++) {
            const ty = (iy - (spec.studsY - 2) / 2) * PITCH;
            const rawP = Manifold.cylinder(tubeH + 0.1, pinR, pinR, 14).translate([0, ty, 0]);
            if (slopeOuter) {
              const clipped = rawP.intersect(slopeOuter);
              rawP.delete?.();
              internals.push(clipped);
            } else {
              internals.push(rawP);
            }
          }
        }
      }
      if (internals.length > 0) {
        const merged = Manifold.union([body, ...internals]);
        body.delete?.();
        for (const it of internals) it.delete?.();
        body = merged;
      }
    }
    slopeBodyRef?.delete?.();
    slopeOuter?.delete?.();

    // Technic horizontal Ø 4.90 mm cross-holes along Y (placed midway between studs on 1×N beams!)
    if (spec.kind === "technic" && spec.platesH >= 3) {
      const holes: any[] = [];
      const alongX = spec.studsY === 1;
      const length = Math.max(spec.studsX, spec.studsY);
      if (length >= 2 && (alongX || spec.studsX === 1)) {
        // 1×N beam: holes run across the beam between two studs. Each bore sits in its own sleeve, which also carries
        // the clutch pin below it; without the sleeve the bore cut the pin off and it fell out of the brick
        const sleeves: any[] = [];
        const across = (radius: number, len: number) => {
          const lying = Manifold.cylinder(len, radius, radius, 20, true).rotate([90, 0, 0]);
          return alongX ? lying : lying.rotate([0, 0, 90]);
        };
        for (let i = 0; i < length - 1; i++) {
          const at = (i - (length - 2) / 2) * PITCH;
          const pos: [number, number, number] = alongX ? [at, 0, 5.8] : [0, at, 5.8];
          holes.push(across(2.45, PITCH + 4).translate(pos));
          sleeves.push(across(2.45 + 1.2, PITCH - SIDE_PLAY * 2 - 0.4).translate(pos));
        }
        body = Manifold.union([body, ...sleeves]);
      } else {
        for (let ix = 0; ix < spec.studsX; ix++) {
          const hx = (ix - (spec.studsX - 1) / 2) * PITCH;
          holes.push(Manifold.cylinder(outerD + 4, 2.45, 2.45, 20).rotate([90, 0, 0]).translate([hx, outerD / 2 + 2, 5.8]));
        }
      }
      const drilled = body.subtract(Manifold.union(holes));
      for (const hl of holes) hl.delete?.();
      body.delete?.();
      body = drilled;
    }
  }

  // Top studs (omitted on tiles, labeled tiles & slopes)
  const hasTopStuds = spec.kind !== "tile" && spec.kind !== "labeled_tile" && spec.kind !== "slope";
  if (hasTopStuds) {
    const studMain = Manifold.cylinder(STUD_H - 0.15, studR, studR, 18);
    const studChamfer = Manifold.cylinder(0.22, studR, studR - 0.2, 18).translate([0, 0, STUD_H - 0.18]);
    const studProto = Manifold.union([studMain, studChamfer]).translate([0, 0, bodyH - 0.1]);
    studMain.delete?.();
    studChamfer.delete?.();

    const studs: any[] = [];
    if (spec.kind === "round") {
      const side = Math.min(spec.studsX, spec.studsY);
      const edge = Manifold.cylinder(bodyH + STUD_H + 1, Math.min(outerW, outerD) / 2, Math.min(outerW, outerD) / 2, 28);
      for (const [ix, iy] of roundStudCells(side)) {
        studs.push(studProto.translate([(ix - (side - 1) / 2) * PITCH, (iy - (side - 1) / 2) * PITCH, 0]).intersect(edge));
      }
    } else {
      for (let ix = 0; ix < spec.studsX; ix++) {
        for (let iy = 0; iy < spec.studsY; iy++) {
          const sx = (ix - (spec.studsX - 1) / 2) * PITCH;
          const sy = (iy - (spec.studsY - 1) / 2) * PITCH;
          studs.push(studProto.translate([sx, sy, 0]));
        }
      }
    }
    studProto.delete?.();
    const withStuds = Manifold.union([body, ...studs]);
    body.delete?.();
    for (const st of studs) st.delete?.();
    body = withStuds;
  }

  // Optional label on labeled_tile, raised or level with it
  let labelSolid: any | null = null;
  if (spec.kind === "labeled_tile" && spec.labelText?.trim()) {
    const tr = buildTextContoursMm(spec.labelText.trim(), Math.min(outerD * 0.55, 7.5), { curveSteps: 6 });
    if (tr.polygons.length > 0) {
      const fit = tr.boundsMm.width > outerW * 0.82 ? (outerW * 0.82) / tr.boundsMm.width : 1;
      const scaled = tr.polygons.map((poly) => poly.map(([x, y]): [number, number] => [x * fit, y * fit]));
      const cs = CrossSection.evenOdd(scaled);
      const sink = spec.flatMarking ? flatMarkingDepthMm(roofT) : 0.05;
      labelSolid = Manifold.extrude(cs, spec.flatMarking ? sink + 0.05 : 0.65, 1).translate([0, 0, bodyH - sink]);
      cs.delete?.();
      // The sunk part of the label belongs to the label only (G6)
      const sunk = sinkMarking(body, labelSolid);
      if (spec.flatMarking) labelSolid = sunk.marking;
      body.delete?.();
      body = sunk.body;
    }
  }

  return { bodySolid: body, labelSolid, outerW, outerD, totalH: bodyH + (hasTopStuds ? STUD_H : 0.6) };
}

export async function buildBrickBuilderGeometry(request: GeometryRequest): Promise<GeometryResult> {
  return withManifoldScope((wasm) => withTextFont(request.parameters?.textFontId, () => buildBrickBuilderGeometrySync(request, wasm)));
}

function buildBrickBuilderGeometrySync(request: GeometryRequest, mod: ManifoldWasm): GeometryResult {
  const started = Date.now();
  const validation = validateBrickBuilderParameters(request.parameters);
  const p = validation.params;
  const issues: StructuredIssue[] = [...validation.issues];
  const inputDigest = computeInputDigest({ module: BRICK_BUILDER_MODULE_ID, version: BRICK_BUILDER_MODULE_VERSION, params: p });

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
        schema: { area: "schema", status: "failed", notes: "Klemmbaustein-Parameter ungültig." },
        geometry: { area: "geometry", status: "failed", notes: "Übersprungen." },
        slicer: { area: "slicer", status: "not_run", notes: "Noch nicht geslict." },
        physical_print: { area: "physical_print", status: "not_run", notes: "Noch nicht gedruckt." },
      },
      durationMs: Date.now() - started,
    };
  }

  const { Manifold, CrossSection } = mod;
  const parts: GeometryPart[] = [];
  let analysis: BrickAssemblyAnalysis | null = null;

  if (p.mode === "calibration_pair") {
    // Audit 4.2 & 5.7: Real Male + Female 2x2 calibration pair (not just 4 studs on 1 brick!)
    const a = buildSingleBrickSolid(Manifold, CrossSection, {
      kind: "brick",
      studsX: 2,
      studsY: 2,
      platesH: 3,
      studDiameterMm: p.studDiameterMm,
      wallThicknessMm: p.wallThicknessMm,
    });
    const b = buildSingleBrickSolid(Manifold, CrossSection, {
      kind: "plate",
      studsX: 2,
      studsY: 2,
      platesH: 2,
      studDiameterMm: p.studDiameterMm,
      wallThicknessMm: p.wallThicknessMm,
    });
    const placedA = a.bodySolid.translate([-11, 0, 0]);
    const placedB = b.bodySolid.translate([11, 0, 0]);
    a.bodySolid.delete?.();
    b.bodySolid.delete?.();
    parts.push(
      buildGeometryPart("brick_cal_a", `Kalibrierstein A 2×2 (Ø ${p.studDiameterMm.toFixed(2).replace(".", ",")} mm)`, "fit_coupon", extractSolidFromManifold(placedA), "#F97316", ["brick_cal_a"]),
      buildGeometryPart("brick_cal_b", "Kalibrier-Gegenstein B 2×2", "fit_coupon", extractSolidFromManifold(placedB), "#1E293B", ["brick_cal_b"])
    );
    placedA.delete?.();
    placedB.delete?.();
  } else if (p.mode === "single_brick") {
    const sb = p.singleBrick;
    const built = buildSingleBrickSolid(Manifold, CrossSection, {
      ...sb,
      studDiameterMm: p.studDiameterMm,
      wallThicknessMm: p.wallThicknessMm,
      flatMarking: p.flatMarking,
    });
    parts.push(
      buildGeometryPart(
        "single_brick_body",
        `Stein ${sb.studsX}×${sb.studsY} (${sb.kind})`,
        "body",
        extractSolidFromManifold(built.bodySolid),
        sb.colorHex,
        ["single_brick_body"]
      )
    );
    built.bodySolid.delete?.();
    if (built.labelSolid) {
      parts.push(
        buildGeometryPart("single_brick_label", `Beschriftung (${sb.labelText})`, "insert", extractSolidFromManifold(built.labelSolid), labelInk("#F8FAFC", [sb], p.flatMarking), ["single_brick_label"])
      );
      built.labelSolid.delete?.();
    }
  } else {
    // assembly_set: Group identical color bricks cleanly (or lay out flat on Z=0 for print_plates!)
    analysis = analyzeBrickAssembly(p.bricks);
    const byColor = new Map<string, any[]>();
    const labelsAll: any[] = [];

    // Cursor for print_plates auto-layout grouped by color
    const sortedBricks =
      p.layoutMode === "print_plates"
        ? [...p.bricks].sort((a, b) => a.colorHex.localeCompare(b.colorHex) || b.studsX * b.studsY - a.studsX * a.studsY)
        : p.bricks;

    let plateX = 0;
    let plateY = 0;
    let rowMaxD = 0;
    const maxRowW = 140;

    for (const b of sortedBricks) {
      const built = buildSingleBrickSolid(Manifold, CrossSection, {
        kind: b.kind,
        studsX: b.studsX,
        studsY: b.studsY,
        platesH: b.platesH,
        studDiameterMm: p.studDiameterMm,
        wallThicknessMm: p.wallThicknessMm,
        labelText: b.labelText,
        flatMarking: p.flatMarking,
      });

      let placedBody: any;
      let placedLabel: any | null = null;

      if (p.layoutMode === "print_plates") {
        if (plateX > 0 && plateX + built.outerW > maxRowW) {
          plateX = 0;
          plateY += rowMaxD + 4;
          rowMaxD = 0;
        }
        const cx = plateX + built.outerW / 2;
        const cy = plateY + built.outerD / 2;
        plateX += built.outerW + 4;
        rowMaxD = Math.max(rowMaxD, built.outerD);
        placedBody = built.bodySolid.translate([cx, cy, 0]);
        if (built.labelSolid) placedLabel = built.labelSolid.translate([cx, cy, 0]);
      } else {
        const [sx, sy] = effectiveFootprint(b);
        const cx = (b.x + sx / 2) * PITCH;
        const cy = (b.y + sy / 2) * PITCH;
        const cz = b.z * PLATE_H;
        const rot = b.rotationDeg;
        placedBody = (rot ? built.bodySolid.rotate([0, 0, rot]) : built.bodySolid).translate([cx, cy, cz]);
        if (built.labelSolid) {
          placedLabel = (rot ? built.labelSolid.rotate([0, 0, rot]) : built.labelSolid).translate([cx, cy, cz]);
        }
      }
      if (placedBody !== built.bodySolid) built.bodySolid.delete?.();
      if (built.labelSolid && placedLabel !== built.labelSolid) built.labelSolid.delete?.();

      const colKey = b.colorHex.toUpperCase();
      if (!byColor.has(colKey)) byColor.set(colKey, []);
      byColor.get(colKey)!.push(placedBody);
      if (placedLabel) labelsAll.push(placedLabel);
    }

    let colorIdx = 1;
    for (const [hex, solids] of byColor.entries()) {
      const merged = solids.length === 1 ? solids[0]! : Manifold.union(solids);
      if (solids.length > 1) for (const s of solids) s.delete?.();
      parts.push(
        buildGeometryPart(`brick_color_${colorIdx++}`, `Farbgruppe ${hex} (${solids.length} Steine)`, "body", extractSolidFromManifold(merged), hex, [hex])
      );
      merged.delete?.();
    }
    if (labelsAll.length > 0) {
      const mergedLabels = labelsAll.length === 1 ? labelsAll[0]! : Manifold.union(labelsAll);
      if (labelsAll.length > 1) for (const l of labelsAll) l.delete?.();
      parts.push(buildGeometryPart("brick_set_labels", "Fliesen-Beschriftungen", "insert", extractSolidFromManifold(mergedLabels), labelInk("#F97316", p.bricks, p.flatMarking), ["brick_set_labels"]));
      mergedLabels.delete?.();
    }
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
    : [16, 32, 11.3];

  const g2 = evaluatePrintabilityG2({
    parts,
    dimensionsMm: dims,
    printerId: p.printerProfileId,
    materialId: p.materialId,
    minWallMm: p.wallThicknessMm,
    riskClass: "child_small_parts_notice",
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
    svgTopView: buildBrickPreviewSvg(p),
    metadata: {
      mode: p.mode,
      layoutMode: p.layoutMode,
      connectorId: "fnx.conn.brick-8mm@1.0.0",
      assemblyAnalysis: analysis,
      qualityGates: g2.gate,
      riskNotice: RISK_CLASS_NOTICES.child_small_parts_notice,
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "8-mm-Systemparameter gültig." },
      geometry: {
        area: "geometry",
        status: g2.gate.g1Geometry === "passed" && g2.gate.g2Printability !== "failed" ? "passed" : "failed",
        notes: `G1: ${g2.gate.g1Geometry} · G2 (${p.printerProfileId}): ${g2.gate.g2Printability}${
          analysis ? ` · ${p.bricks.length} Steine, ${analysis.floatingBrickIds.length} unverbunden` : ""
        }.`,
      },
      slicer: { area: "slicer", status: "not_run", notes: "G3: Noch nicht geslict." },
      physical_print: { area: "physical_print", status: "not_run", notes: "G4: 2×2-Kalibrierpaar vor Set-Druck empfohlen." },
    },
    durationMs: Date.now() - started,
  };
}

export function buildBrickPreviewSvg(p: BrickBuilderParameters): string {
  const c = p.mode === "single_brick" ? p.singleBrick.colorHex : p.bricks[0]?.colorHex || "#F97316";
  if (p.mode === "calibration_pair") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="34" y="34" width="68" height="68" rx="4" fill="#F97316" stroke="#1e293b" stroke-width="2"/><circle cx="52" cy="52" r="10" fill="#fb923c" stroke="#1e293b"/><circle cx="84" cy="52" r="10" fill="#fb923c" stroke="#1e293b"/><circle cx="52" cy="84" r="10" fill="#fb923c" stroke="#1e293b"/><circle cx="84" cy="84" r="10" fill="#fb923c" stroke="#1e293b"/><rect x="138" y="34" width="68" height="68" rx="4" fill="#1E293B" stroke="#64748b" stroke-width="2"/><circle cx="156" cy="52" r="10" fill="#334155" stroke="#94a3b8"/><circle cx="188" cy="52" r="10" fill="#334155" stroke="#94a3b8"/><circle cx="156" cy="84" r="10" fill="#334155" stroke="#94a3b8"/><circle cx="188" cy="84" r="10" fill="#334155" stroke="#94a3b8"/></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="44" y="34" width="152" height="72" rx="6" fill="${c}" stroke="#0f172a" stroke-width="2"/>${[68, 102, 136, 170]
    .map((x) => `<circle cx="${x}" cy="54" r="10" fill="rgba(255,255,255,0.28)" stroke="#0f172a" stroke-width="1.5"/><circle cx="${x}" cy="86" r="10" fill="rgba(255,255,255,0.28)" stroke="#0f172a" stroke-width="1.5"/>`)
    .join("")}</svg>`;
}

export function createBrickBuilderModuleImplementation(): RegisteredModuleImplementation {
  return {
    manifest: BRICK_BUILDER_MANIFEST,
    release: BRICK_BUILDER_RELEASE,
    supersedes: ["1.0.0"],
    defaultParameters: DEFAULT_BRICK_BUILDER_PARAMETERS as unknown as Record<string, unknown>,
    validateParameters(parameters) {
      return validateBrickBuilderParameters(parameters).issues;
    },
    buildGeometry(request) {
      return buildBrickBuilderGeometry(request);
    },
    moderationChecklist: BRICK_BUILDER_MODERATION_CHECKLIST,
  };
}

export function registerBrickBuilderModule(platform: ForgePlatform): void {
  platform.registry.register(createBrickBuilderModuleImplementation());
  const now = "2026-12-15T00:00:00.000Z";
  let sort = 90;
  for (const tpl of CURATED_BRICK_TEMPLATES) {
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
        BRICK_BUILDER_MODULE_ID,
        BRICK_BUILDER_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.category,
        tpl.approximateDimensionsMm,
        buildBrickPreviewSvg(tpl.parameters),
        JSON.stringify({ parameters: tpl.parameters }),
        sort++,
        now,
        now,
        now
      );
  }
}
