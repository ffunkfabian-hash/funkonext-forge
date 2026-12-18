import { createHash } from "node:crypto";
import type {
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  MaterialId,
  ModuleManifest,
  ModuleRelease,
  FigurePart,
  GameDrawing,
  PrinterProfileId,
  StructuredIssue,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  DEFAULT_PRINTER_PROFILE_ID,
  DRAWING_SIZE,
  DRAWING_STARTERS,
  FIGURE_STARTERS,
  GAME_PARAMETER_BOUNDS,
  RISK_CLASS_NOTICES,
  clampToBounds,
  computeInputDigest,
  drawingLoops,
  evaluatePrintabilityG2,
  getPrinterProfile,
  mmText,
  normalizeDrawing,
  normalizeFigureParts,
  reportClampedParameters,
  resolvePrinterProfileId,
} from "@funkonext/contracts";
import type { RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  buildTextContoursMm,
  extractSolidFromManifold,
  getCuratedVectorIcon,
  outlinesTooTangled,
  scaleIconPolygonsMm,
  scaleSafeSvgPolygonsMm,
  validateGeometryParts,
  withManifoldScope,
  type ManifoldWasm,
  withTextFont,
} from "@funkonext/geometry";
import {
  DIE_KINDS,
  FLAT_FIGURES,
  OWN_FIGURES,
  TURNED_FIGURES,
  dieLabels,
  dieShape,
  drawSilhouette,
  labelMatrix,
  type DieKind,
  type FigureKind,
} from "./tabletop-shapes.js";
import { buildFigureStack, drawingSections, thinArea } from "./tabletop-custom.js";

export const TABLETOP_GAMES_MODULE_ID = "tabletop-games" as const;
export const TABLETOP_GAMES_MODULE_VERSION = "1.1.0" as const;

export type GameFamily =
  | "poker_chip"
  | "game_stone"
  | "domino"
  | "game_figure"
  | "poly_dice"
  | "dice_tower"
  | "chip_rack"
  | "card_holder"
  | "card_box"
  | "box_insert";

export const GAME_FAMILIES: readonly GameFamily[] = [
  "poker_chip", "game_stone", "domino", "game_figure", "poly_dice",
  "dice_tower", "chip_rack", "card_holder", "card_box", "box_insert",
];

export type ChipStyle = "solid" | "weighted" | "airless";
export type EdgePattern = "none" | "blocks" | "double" | "triangles";
export type WasherKind = "m8_wide" | "m10" | "m12";
/** Where a motif or a drawn figure comes from: value or symbol, the drawing sheet, or an uploaded SVG. */
export type MotifSource = "builtin" | "drawing" | "svg";
export type StoneStyle = "draughts" | "mill" | "backgammon";

/** Steel washers that fit into a weighted chip (outer diameter × hole × height in mm). */
export const WASHERS: Record<WasherKind, { od: number; id: number; h: number; label: string }> = {
  m8_wide: { od: 24, id: 8.4, h: 2, label: "M8 breit (DIN 9021, 24 × 8,4 × 2 mm)" },
  m10: { od: 20, id: 10.5, h: 2, label: "M10 (DIN 125, 20 × 10,5 × 2 mm)" },
  m12: { od: 24, id: 13, h: 2.5, label: "M12 (DIN 125, 24 × 13 × 2,5 mm)" },
};

export interface TabletopGamesParameters {
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  gameFamily: GameFamily;
  // Set printing
  setCount: number;
  plateNumber: number;
  twoPlayerSet: boolean;
  // Poker chips (also the size a chip rack is made for)
  chipStyle: ChipStyle;
  chipDiameterMm: number;
  chipThicknessMm: number;
  edgePattern: EdgePattern;
  edgeSpots: number;
  washerKind: WasherKind;
  // Draughts, mill and backgammon pieces
  stoneStyle: StoneStyle;
  stoneDiameterMm: number;
  stoneThicknessMm: number;
  // Dominoes
  dominoLengthMm: number;
  dominoThicknessMm: number;
  dominoFullSet: boolean;
  pipsA: number;
  pipsB: number;
  // Figures
  figureKind: FigureKind;
  figureHeightMm: number;
  footDiameterMm: number;
  figureDepthMm: number;
  /** Parts of a stacked figure from the bottom up. */
  figureParts: FigurePart[];
  // Dice
  diceKind: DieKind | "set7";
  diceSizeMm: number;
  // Accessories
  towerDiceMm: number;
  towerStyle: "castle" | "plain";
  includeTray: boolean;
  rackColumns: number;
  chipsPerColumn: number;
  cardWidthMm: number;
  cardHeightMm: number;
  cardCount: number;
  holderLengthMm: number;
  holderRows: number;
  holderCurved: boolean;
  fitClearanceMm: number;
  // Sorting inserts
  insertWidthMm: number;
  insertDepthMm: number;
  insertHeightMm: number;
  insertColumns: number;
  insertRows: number;
  columnRatio: string;
  rowRatio: string;
  insertWallMm: number;
  insertScoop: boolean;
  splitX: number;
  splitY: number;
  // Marking
  motifSource: MotifSource;
  drawing: GameDrawing;
  customSvg?: string;
  customSvgName?: string;
  valueText: string;
  iconId: string;
  inlayAccent: boolean;
  materials: { bodyHex: string; accentHex: string };
}

export const DEFAULT_GAME_PARAMS: TabletopGamesParameters = {
  printerProfileId: DEFAULT_PRINTER_PROFILE_ID,
  materialId: "PLA",
  gameFamily: "poker_chip",
  setCount: 1,
  plateNumber: 1,
  twoPlayerSet: false,
  chipStyle: "solid",
  chipDiameterMm: 39,
  chipThicknessMm: 3.4,
  edgePattern: "blocks",
  edgeSpots: 6,
  washerKind: "m8_wide",
  stoneStyle: "draughts",
  stoneDiameterMm: 30,
  stoneThicknessMm: 8,
  dominoLengthMm: 40,
  dominoThicknessMm: 7,
  dominoFullSet: false,
  pipsA: 3,
  pipsB: 5,
  figureKind: "pawn",
  figureHeightMm: 28,
  footDiameterMm: 16,
  figureDepthMm: 10,
  figureParts: FIGURE_STARTERS[0]!.parts,
  diceKind: "d20",
  diceSizeMm: 22,
  towerDiceMm: 20,
  towerStyle: "castle",
  includeTray: true,
  rackColumns: 4,
  chipsPerColumn: 20,
  cardWidthMm: 63,
  cardHeightMm: 88,
  cardCount: 55,
  holderLengthMm: 160,
  holderRows: 2,
  holderCurved: true,
  fitClearanceMm: 0.2,
  insertWidthMm: 160,
  insertDepthMm: 120,
  insertHeightMm: 35,
  insertColumns: 3,
  insertRows: 2,
  columnRatio: "",
  rowRatio: "",
  insertWallMm: 1.6,
  insertScoop: true,
  splitX: 1,
  splitY: 1,
  motifSource: "builtin",
  drawing: DRAWING_STARTERS[0]!.drawing,
  valueText: "25",
  iconId: "none",
  inlayAccent: true,
  materials: { bodyHex: "#DC2626", accentHex: "#F8FAFC" },
};

const safeHex = (v: unknown, fallback: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const flag = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** „2:1:1“ or „2 1 1“ → relative sizes; null when the text is not a list of `count` positive numbers. */
export function parseRatio(text: string, count: number): number[] | null {
  if (!text.trim()) return new Array(count).fill(1 / count);
  const values = text.trim().split(/[:;/\s]+/).map((t) => Number(t.replace(",", ".")));
  if (values.length !== count || values.some((v) => !Number.isFinite(v) || v <= 0)) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  return values.map((v) => v / sum);
}

export function normalizeTabletopGamesParameters(raw: Record<string, unknown>): TabletopGamesParameters {
  const d = DEFAULT_GAME_PARAMS;
  const b = GAME_PARAMETER_BOUNDS;
  const mats = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;
  const num = (key: keyof typeof b) => clampToBounds(raw[key], d[key], b[key]);
  const int = (key: keyof typeof b) => Math.round(num(key));
  const customSvg = typeof raw.customSvg === "string" ? raw.customSvg.trim().slice(0, 120_500) : "";
  return {
    printerProfileId: resolvePrinterProfileId(raw.printerProfileId),
    materialId: oneOf<MaterialId>(raw.materialId, ["PLA", "PETG", "TPU_95A", "ASA"], d.materialId),
    gameFamily: oneOf(raw.gameFamily, GAME_FAMILIES, d.gameFamily),
    setCount: int("setCount"),
    plateNumber: int("plateNumber"),
    twoPlayerSet: flag(raw.twoPlayerSet, d.twoPlayerSet),
    chipStyle: oneOf<ChipStyle>(raw.chipStyle, ["solid", "weighted", "airless"], d.chipStyle),
    chipDiameterMm: num("chipDiameterMm"),
    chipThicknessMm: num("chipThicknessMm"),
    edgePattern: oneOf<EdgePattern>(raw.edgePattern, ["none", "blocks", "double", "triangles"], d.edgePattern),
    edgeSpots: int("edgeSpots"),
    washerKind: oneOf<WasherKind>(raw.washerKind, ["m8_wide", "m10", "m12"], d.washerKind),
    stoneStyle: oneOf<StoneStyle>(raw.stoneStyle, ["draughts", "mill", "backgammon"], d.stoneStyle),
    stoneDiameterMm: num("stoneDiameterMm"),
    stoneThicknessMm: num("stoneThicknessMm"),
    dominoLengthMm: num("dominoLengthMm"),
    dominoThicknessMm: num("dominoThicknessMm"),
    dominoFullSet: flag(raw.dominoFullSet, d.dominoFullSet),
    pipsA: int("pipsA"),
    pipsB: int("pipsB"),
    figureKind: oneOf<FigureKind>(raw.figureKind, [...TURNED_FIGURES, ...FLAT_FIGURES, ...OWN_FIGURES], d.figureKind),
    figureHeightMm: num("figureHeightMm"),
    footDiameterMm: num("footDiameterMm"),
    figureDepthMm: num("figureDepthMm"),
    figureParts: normalizeFigureParts(raw.figureParts),
    diceKind: oneOf<DieKind | "set7">(raw.diceKind, [...DIE_KINDS, "set7"], d.diceKind),
    diceSizeMm: num("diceSizeMm"),
    towerDiceMm: num("towerDiceMm"),
    towerStyle: oneOf<"castle" | "plain">(raw.towerStyle, ["castle", "plain"], d.towerStyle),
    includeTray: flag(raw.includeTray, d.includeTray),
    rackColumns: int("rackColumns"),
    chipsPerColumn: int("chipsPerColumn"),
    cardWidthMm: num("cardWidthMm"),
    cardHeightMm: num("cardHeightMm"),
    cardCount: int("cardCount"),
    holderLengthMm: num("holderLengthMm"),
    holderRows: int("holderRows"),
    holderCurved: flag(raw.holderCurved, d.holderCurved),
    fitClearanceMm: num("fitClearanceMm"),
    insertWidthMm: num("insertWidthMm"),
    insertDepthMm: num("insertDepthMm"),
    insertHeightMm: num("insertHeightMm"),
    insertColumns: int("insertColumns"),
    insertRows: int("insertRows"),
    columnRatio: typeof raw.columnRatio === "string" ? raw.columnRatio.slice(0, 60) : "",
    rowRatio: typeof raw.rowRatio === "string" ? raw.rowRatio.slice(0, 60) : "",
    insertWallMm: num("insertWallMm"),
    insertScoop: flag(raw.insertScoop, d.insertScoop),
    splitX: int("splitX"),
    splitY: int("splitY"),
    motifSource: oneOf<MotifSource>(raw.motifSource, ["builtin", "drawing", "svg"], d.motifSource),
    drawing: normalizeDrawing(raw.drawing),
    ...(customSvg ? { customSvg, customSvgName: typeof raw.customSvgName === "string" ? raw.customSvgName.trim().slice(0, 80) : "" } : {}),
    valueText: typeof raw.valueText === "string" ? raw.valueText.trim().slice(0, 12) : "",
    iconId: typeof raw.iconId === "string" && raw.iconId.trim() ? raw.iconId.trim() : "none",
    inlayAccent: flag(raw.inlayAccent, d.inlayAccent),
    materials: { bodyHex: safeHex(mats.bodyHex, d.materials.bodyHex), accentHex: safeHex(mats.accentHex, d.materials.accentHex) },
  };
}

/** A washer needs a 0.2 mm gap and at least 0.8 mm of plastic above and below. */
function weightedChipMinThickness(p: TabletopGamesParameters): number {
  return Number((WASHERS[p.washerKind].h + 0.2 + 1.6).toFixed(2));
}

/** As printed: a chip grows if its washer needs the room. */
const chipHeight = (p: TabletopGamesParameters): number =>
  p.chipStyle === "weighted" ? Math.max(p.chipThicknessMm, weightedChipMinThickness(p)) : p.chipThicknessMm;

export function validateTabletopGamesParameters(raw: Record<string, unknown>): StructuredIssue[] {
  const p = normalizeTabletopGamesParameters(raw);
  const issues = reportClampedParameters(raw, p, GAME_PARAMETER_BOUNDS, "GAME.PARAMETER_CLAMPED", ["plateNumber"]);
  const add = (code: string, severity: StructuredIssue["severity"], field: string, messageKey: string, suggestedAction?: string) =>
    issues.push({ code: `GAME.${code}`, severity, fieldPaths: [`/parameters/${field}`], messageKey, ...(suggestedAction ? { suggestedAction } : {}) });

  if (p.gameFamily === "poker_chip") {
    if (p.chipStyle === "weighted") {
      const washer = WASHERS[p.washerKind];
      if (p.chipDiameterMm < washer.od + 8) {
        add("WASHER_TOO_WIDE", "blocker", "washerKind",
          `Die Unterlegscheibe (Ø ${mmText(washer.od)} mm) lässt im Chip mit Ø ${mmText(p.chipDiameterMm)} mm zu wenig Rand.`,
          `Chip auf mindestens ${mmText(washer.od + 8)} mm vergrößern oder eine kleinere Scheibe wählen.`);
      }
      const min = weightedChipMinThickness(p);
      if (p.chipThicknessMm < min) {
        add("CHIP_THICKENED", "info", "chipThicknessMm", `Mit dieser Unterlegscheibe wird der Chip ${mmText(min)} mm dick, damit sie rundum verdeckt ist.`);
      }
    }
    if (p.chipStyle === "airless" && p.materialId !== "TPU_95A") {
      add("AIRLESS_STIFF", "info", "materialId", "Das Wabengitter federt nur mit TPU. Aus anderem Material ist der Chip leicht, aber steif.");
    }
  }
  if (p.gameFamily === "game_figure" && TURNED_FIGURES.includes(p.figureKind) && p.figureHeightMm > p.footDiameterMm * 4) {
    add("FIGURE_TIPPY", "warning", "footDiameterMm", "Die Figur ist sehr hoch für ihren Fuß und kippt leicht um.", "Fuß breiter oder Figur niedriger machen.");
  }
  if (p.gameFamily === "game_figure" && (FLAT_FIGURES.includes(p.figureKind) || p.figureKind === "drawn") && p.figureHeightMm > p.figureDepthMm * 5) {
    add("FIGURE_TIPPY", "warning", "figureDepthMm", "Die Figur ist sehr dünn für ihre Höhe und kippt leicht um.", "Figur dicker oder niedriger machen.");
  }
  if (p.gameFamily === "poly_dice" && (p.diceKind === "d20" || p.diceKind === "set7") && p.diceSizeMm < 20) {
    add("DICE_NUMBERS_SMALL", "warning", "diceSizeMm", "Auf einem so kleinen W20 sind die Zahlen kaum noch sauber druckbar.", "Mindestens 20 mm wählen.");
  }
  if (p.gameFamily === "box_insert") {
    for (const [field, count, name] of [["columnRatio", p.insertColumns, "Spalten"], ["rowRatio", p.insertRows, "Reihen"]] as const) {
      if (!parseRatio(p[field], count)) {
        add("RATIO_INVALID", "warning", field,
          `Das Verhältnis passt nicht zu ${count} ${name}; es werden gleich große Fächer gebaut.`,
          `${count} Zahlen eingeben, zum Beispiel ${Array.from({ length: count }, (_, i) => (i === 0 ? 2 : 1)).join(":")}.`);
      }
    }
  }
  return issues;
}

/* ----------------------------------------------------------------------------
 * Helpers
 * -------------------------------------------------------------------------- */

type Pt = [number, number];
/** One printed piece: `a` in the first colour, `b` in the second. */
interface Piece {
  a: any;
  b: any | null;
}
interface Ctx {
  Manifold: any;
  CrossSection: any;
  p: TabletopGamesParameters;
  issues: StructuredIssue[];
  /** The pieces consist of several bodies on purpose, or their being loose is already reported. */
  severalBodies?: boolean;
}

/** Reports an issue once, however many faces or pieces cause it. */
function report(ctx: Ctx, code: string, severity: StructuredIssue["severity"], field: string, messageKey: string, suggestedAction?: string): void {
  if (ctx.issues.some((i) => i.code === `GAME.${code}`)) return;
  ctx.issues.push({ code: `GAME.${code}`, severity, fieldPaths: [`/parameters/${field}`], messageKey, ...(suggestedAction ? { suggestedAction } : {}) });
}

/** The user's own shape, drawn or uploaded, in any size and position; null when there is none. */
function ownShape(ctx: Ctx, source: "drawing" | "svg", sizeMm: number): { outline: any; details: any | null } | null {
  const { CrossSection, p, issues } = ctx;
  if (source === "drawing") {
    if (outlinesTooTangled(p.drawing.areas.flatMap(drawingLoops))) {
      report(ctx, "DRAWING_TOO_INTRICATE", "blocker", "drawing", "Deine Zeichnung hat zu viele Ecken oder Überschneidungen.", "Lösche einige Teile oder verwende einfachere Formen.");
      return null;
    }
    const shape = drawingSections(CrossSection, p.drawing);
    if (!shape) {
      report(ctx, "DRAWING_EMPTY", "blocker", "drawing", "Auf der Zeichenfläche ist noch keine Fläche.", "Eine Form einfügen oder freihändig zeichnen.");
    }
    return shape;
  }
  if (!p.customSvg) {
    report(ctx, "SVG_MISSING", "blocker", "customSvg", "Es ist noch keine SVG-Datei gewählt.", "Eine SVG-Datei wählen oder selbst zeichnen.");
    return null;
  }
  const svg = scaleSafeSvgPolygonsMm({ rawSvg: p.customSvg, targetBoxMm: sizeMm, cx: 0, cy: 0, mirrorX: false, nozzleMm: 0.4, fieldPath: "/parameters/customSvg" });
  for (const issue of svg.issues) if (!issues.some((i) => i.code === issue.code)) issues.push(issue);
  if (!svg.ok || svg.polygons.length === 0) return null;
  const outline = svg.fillRule === "evenodd" ? CrossSection.evenOdd(svg.polygons) : CrossSection.nonZero(svg.polygons);
  return outline.area() > 0.5 ? { outline, details: null } : null;
}

function reportThinSpots(ctx: Ctx, section: any): void {
  if (thinArea(section) > 1) {
    report(ctx, "DRAWING_THIN", "warning", ctx.p.motifSource === "svg" ? "customSvg" : "drawing",
      "Einige Stellen deiner Form sind für eine 0,4-mm-Düse zu dünn und fehlen im Druck.", "Dünne Stellen breiter zeichnen oder das Teil vergrößern.");
  }
}

function hasMotif(p: TabletopGamesParameters): boolean {
  return p.motifSource !== "builtin" || Boolean(p.valueText || getCuratedVectorIcon(p.iconId));
}

function roundedRect(CrossSection: any, w: number, d: number, r: number): any {
  const cr = Math.max(0, Math.min(r, w / 2 - 0.05, d / 2 - 0.05));
  if (cr < 0.05) return CrossSection.square([w, d], true);
  return CrossSection.square([w - 2 * cr, d - 2 * cr], true).offset(cr, "Round", 2, 48);
}

/** Solid of revolution from an outline [radius, z] that runs from the bottom centre to the top centre. */
function lathe(Manifold: any, profile: Pt[], segments = 72): any {
  const outline: Pt[] = [[0, profile[0]![1]], ...profile, [0, profile[profile.length - 1]![1]]];
  const clean = outline.filter((pt, i) => i === 0 || Math.hypot(pt[0] - outline[i - 1]![0], pt[1] - outline[i - 1]![1]) > 1e-3);
  return Manifold.revolve([clean], segments);
}

function ring(Manifold: any, r0: number, r1: number, z0: number, z1: number, segments = 64): any {
  return Manifold.cylinder(z1 - z0, r1, r1, segments)
    .subtract(Manifold.cylinder(z1 - z0 + 2, r0, r0, segments).translate([0, 0, -1]))
    .translate([0, 0, z0]);
}

/** Text, or the chosen symbol when there is no text, fitted into a box centred on the origin. */
function motif(ctx: Ctx, maxW: number, maxH: number, mirrored = false): any | null {
  const { CrossSection, p, issues } = ctx;
  if (p.motifSource !== "builtin") {
    const own = ownShape(ctx, p.motifSource, Math.min(maxW, maxH));
    if (!own) return null;
    // Only one colour lies on top of the piece, so areas in the second colour are left open
    const shape = own.details ? own.outline.subtract(own.details) : own.outline;
    const { min, max } = shape.bounds();
    const fit = Math.min(maxW / (max[0] - min[0]), maxH / (max[1] - min[1]));
    const placed = shape.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2]).scale([mirrored ? -fit : fit, fit]);
    reportThinSpots(ctx, placed);
    return placed;
  }
  let polys: Pt[][] = [];
  if (p.valueText) {
    const text = buildTextContoursMm(p.valueText, 10, { fieldPath: "/parameters/valueText", curveSteps: 5 });
    if (!issues.some((i) => i.code === "CORE.FONT_MISSING_GLYPHS")) issues.push(...text.issues);
    polys = text.polygons;
  } else {
    const icon = getCuratedVectorIcon(p.iconId);
    if (icon) polys = scaleIconPolygonsMm(icon, 10);
  }
  if (polys.length === 0) return null;
  const xs = polys.flatMap((q) => q.map((v) => v[0]));
  const ys = polys.flatMap((q) => q.map((v) => v[1]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min(maxW / (x1 - x0), maxH / (y1 - y0));
  if (p.valueText && (y1 - y0) * s < 2.6 && !issues.some((i) => i.code === "GAME.TEXT_TOO_SMALL")) {
    issues.push({
      code: "GAME.TEXT_TOO_SMALL", severity: "warning", fieldPaths: ["/parameters/valueText"],
      messageKey: "Der Text ist für diese Größe zu lang und wird nur noch sehr klein gedruckt.",
      suggestedAction: "Kürzeren Text eingeben oder das Teil vergrößern.",
    });
  }
  return CrossSection.evenOdd(
    polys.map((q) => q.map(([x, y]): Pt => [(x - (x0 + x1) / 2) * s * (mirrored ? -1 : 1), (y - (y0 + y1) / 2) * s]))
  );
}

/** Cuts `tool` out of the body; with a second colour the cut-out is filled again. */
function inlay(p: TabletopGamesParameters, body: any, tool: any | null): Piece {
  if (!tool) return { a: body, b: null };
  const fill = p.inlayAccent ? tool.intersect(body) : null;
  return { a: body.subtract(tool), b: fill && fill.volume() > 0.05 ? fill : null };
}

/** Moves a piece to the middle of the bed, resting on it. */
function centred(piece: Piece): Piece {
  const a = piece.a.boundingBox();
  const b = piece.b?.boundingBox() ?? a;
  const lo = [0, 1, 2].map((i) => Math.min(a.min[i], b.min[i]));
  const hi = [0, 1, 2].map((i) => Math.max(a.max[i], b.max[i]));
  const move = [-(lo[0]! + hi[0]!) / 2, -(lo[1]! + hi[1]!) / 2, -lo[2]!];
  return { a: piece.a.translate(move), b: piece.b?.translate(move) ?? null };
}

/* ----------------------------------------------------------------------------
 * Chips and pieces
 * -------------------------------------------------------------------------- */

const INLAY_DEPTH = 0.6;

function edgeMarks(ctx: Ctx, radius: number, depth: number): any | null {
  const { CrossSection, p } = ctx;
  if (p.edgePattern === "none") return null;
  const step = (2 * Math.PI) / p.edgeSpots;
  const outer = radius + 2;
  const inner = radius - depth;
  const at = (a: number, r: number): Pt => [Math.cos(a) * r, Math.sin(a) * r];
  const arc = (r: number, a0: number, a1: number) => Array.from({ length: 9 }, (_, i) => at(a0 + ((a1 - a0) * i) / 8, r));
  const sector = (from: number, to: number): Pt[] => [...arc(outer, from, to), ...arc(inner, to, from)];
  const shapes: Pt[][] = [];
  for (let i = 0; i < p.edgeSpots; i++) {
    const mid = i * step + Math.PI / 2;
    if (p.edgePattern === "blocks") shapes.push(sector(mid - step * 0.22, mid + step * 0.22));
    else if (p.edgePattern === "double") {
      shapes.push(sector(mid - step * 0.27, mid - step * 0.08), sector(mid + step * 0.08, mid + step * 0.27));
    } else {
      const half = step * 0.33;
      shapes.push([at(mid - half, outer), at(mid, outer / Math.cos(half)), at(mid + half, outer), at(mid, inner)]);
    }
  }
  return CrossSection.union(shapes.map((s) => CrossSection.evenOdd([s])));
}

function buildChip(ctx: Ctx): Piece & { pauseAtMm?: number } {
  const { Manifold, CrossSection, p } = ctx;
  const R = p.chipDiameterMm / 2;
  const washer = WASHERS[p.washerKind];
  const T = chipHeight(p);
  let chip = lathe(Manifold, [[R - 0.4, 0], [R, 0.4], [R, T - 0.4], [R - 0.4, T]], 96);

  const rimWidth = Math.max(3.4, R * 0.18);
  let faceR = R * 0.68;
  let spotDepth = R * 0.2;
  let depth = INLAY_DEPTH;
  let pauseAtMm: number | undefined;

  if (p.chipStyle === "airless") {
    const hubR = R * (hasMotif(p) ? 0.46 : 0.2);
    const pitch = Math.max(4.6, R * 0.27);
    const cellR = (pitch - 1.2) / Math.sqrt(3);
    const cells: any[] = [];
    const n = Math.ceil((R * 1.2) / pitch) + 1;
    for (let row = -n; row <= n; row++) {
      for (let col = -n; col <= n; col++) {
        const x = (col + (row % 2 === 0 ? 0 : 0.5)) * pitch;
        const y = row * pitch * (Math.sqrt(3) / 2);
        if (Math.hypot(x, y) < R) cells.push(CrossSection.circle(cellR, 6).rotate(30).translate([x, y]));
      }
    }
    const band = CrossSection.circle(R - rimWidth, 96).subtract(CrossSection.circle(hubR, 72));
    // Cells cut to slivers by rim or hub would be gaps no nozzle can form
    const holes = CrossSection.union(cells).intersect(band).decompose().filter((c: any) => c.area() > 2);
    if (holes.length > 0) chip = chip.subtract(CrossSection.union(holes).extrude(T + 2).translate([0, 0, -1]));
    faceR = hubR - 0.8;
    spotDepth = rimWidth - 1.3;
  } else if (p.chipStyle === "weighted") {
    const cavityH = washer.h + 0.2;
    const z0 = (T - cavityH) / 2;
    const cavityR = washer.od / 2 + 0.2;
    // The post in the washer's hole carries the cover above it
    chip = chip.subtract(ring(Manifold, washer.id / 2 - 0.3, cavityR, z0, z0 + cavityH));
    pauseAtMm = Number((z0 + cavityH).toFixed(2));
    depth = Math.min(INLAY_DEPTH, z0 - 0.4);
    spotDepth = Math.max(0.8, Math.min(spotDepth, R - cavityR - 1.2));
  }

  const tools: any[] = [];
  const spots = edgeMarks(ctx, R, p.inlayAccent ? spotDepth : 0.7);
  if (spots) tools.push(spots.extrude(T + 2).translate([0, 0, -1]));
  if (p.chipStyle !== "airless" && p.edgePattern !== "none") {
    // Thin line that frames the value
    const line = (z0: number, z1: number) => ring(Manifold, R - spotDepth - 1.7, R - spotDepth - 0.8, z0, z1);
    tools.push(line(T - depth, T + 1));
    if (p.inlayAccent) tools.push(line(-1, depth));
    faceR = Math.min(faceR, R - spotDepth - 2.5);
  }
  const top = motif(ctx, faceR * 1.55, faceR * 1.05);
  if (top) tools.push(top.extrude(depth + 1).translate([0, 0, T - depth]));
  // A recess in the underside would have to be bridged, so the value is on both sides only when it is filled
  const bottom = p.inlayAccent ? motif(ctx, faceR * 1.55, faceR * 1.05, true) : null;
  if (bottom) tools.push(bottom.extrude(depth + 1).translate([0, 0, -1]));

  return { ...inlay(p, chip, tools.length ? Manifold.union(tools) : null), ...(pauseAtMm ? { pauseAtMm } : {}) };
}

function buildStone(ctx: Ctx): Piece {
  const { Manifold, p } = ctx;
  const R = p.stoneDiameterMm / 2;
  const T = p.stoneThicknessMm;
  const bevel = Math.min(0.8, T * 0.15);
  const tools: any[] = [];
  let body: any;
  let faceZ = T;
  let faceR: number;

  if (p.stoneStyle === "draughts") {
    // A raised ring on top fits into the groove below, so crowned pieces do not slide
    const lip = Math.min(1, T * 0.18);
    const r0 = R * 0.6;
    const r1 = R * 0.78;
    body = lathe(Manifold, [
      [R - bevel, 0], [R, bevel], [R, T - lip - bevel], [R - bevel, T - lip],
      [r1, T - lip], [r1 - lip * 0.6, T], [r0 + lip * 0.6, T], [r0, T - lip],
    ]);
    const g = lip + 0.3;
    body = body.subtract(
      Manifold.revolve([[[r0 - 0.4, -0.01], [r1 + 0.4, -0.01], [r1 + 0.4 - g * 0.6, g], [r0 - 0.4 + g * 0.6, g]]], 72)
    );
    const teeth = Math.max(18, Math.round(R * 2.4));
    const notch = Manifold.cylinder(T + 2, 0.9, 0.9, 14).translate([R + 0.35, 0, -1]);
    body = body.subtract(Manifold.union(Array.from({ length: teeth }, (_, i) => notch.rotate([0, 0, (i * 360) / teeth]))));
    faceZ = T - lip;
    faceR = r0 - 0.8;
  } else if (p.stoneStyle === "mill") {
    body = lathe(Manifold, [[R - bevel, 0], [R, bevel], [R, T - bevel], [R - bevel, T]]);
    for (const f of [0.6, 0.8]) tools.push(ring(Manifold, R * f - 0.5, R * f + 0.5, T - INLAY_DEPTH, T + 1));
    faceR = R * 0.6 - 1.3;
  } else {
    const dish = Math.min(1.6, T * 0.2);
    const r = R * 0.66;
    const round = bevel * 1.5;
    body = lathe(Manifold, [[R - round, 0], [R, round], [R, T - round], [R - round, T], [r, T], [r - dish, T - dish]]);
    tools.push(ring(Manifold, R * 0.76, R * 0.76 + 1, T - INLAY_DEPTH, T + 1));
    faceZ = T - dish;
    faceR = r - dish - 0.6;
  }
  const shape = motif(ctx, faceR * 1.5, faceR * 1.15);
  if (shape) tools.push(shape.extrude(INLAY_DEPTH).translate([0, 0, faceZ - INLAY_DEPTH]));
  return inlay(p, body, tools.length ? Manifold.union(tools) : null);
}

const PIPS: Record<number, Pt[]> = {
  0: [],
  1: [[0, 0]],
  2: [[-1, 1], [1, -1]],
  3: [[-1, 1], [0, 0], [1, -1]],
  4: [[-1, 1], [1, 1], [-1, -1], [1, -1]],
  5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]],
  6: [[-1, 1], [0, 1], [1, 1], [-1, -1], [0, -1], [1, -1]],
};

/** All 28 tiles of a double-six set, from 0|0 to 6|6. */
export function dominoTiles(): Array<[number, number]> {
  return Array.from({ length: 7 }, (_, a) => Array.from({ length: 7 - a }, (_, k): [number, number] => [a, a + k])).flat();
}

function buildDomino(ctx: Ctx, [left, right]: [number, number]): Piece {
  const { Manifold, CrossSection, p } = ctx;
  const L = p.dominoLengthMm;
  const W = L / 2;
  const T = p.dominoThicknessMm;
  const bevel = 0.6;
  const body = Manifold.hull([
    roundedRect(CrossSection, L - 2 * bevel, W - 2 * bevel, 1.8).extrude(T),
    roundedRect(CrossSection, L, W, 2.4).extrude(T - 2 * bevel).translate([0, 0, bevel]),
  ]);
  const depth = Math.min(1, T * 0.2);
  const pip = CrossSection.circle(W * 0.088, 28);
  const marks = [CrossSection.square([0.9, W * 0.78], true)];
  for (const [value, cx] of [[left, -L / 4], [right, L / 4]] as const) {
    for (const [x, y] of PIPS[value]!) marks.push(pip.translate([cx + x * W * 0.27, y * W * 0.27]));
  }
  return inlay(p, body, CrossSection.union(marks).extrude(depth + 1).translate([0, 0, T - depth]));
}

/* ----------------------------------------------------------------------------
 * Figures
 * -------------------------------------------------------------------------- */

/** A figure built from stacked parts; printed standing. */
function buildStack(ctx: Ctx): Piece {
  const { Manifold, CrossSection, p } = ctx;
  const stack = buildFigureStack(Manifold, CrossSection, p.figureParts, p.inlayAccent);
  if (stack.b) ctx.severalBodies = true;
  if (stack.slopes.length > 0) {
    const list = stack.slopes.map((s) => `Teil ${s.part} (${mmText(s.heightMm)} mm)`).join(", ");
    report(ctx, "SLOPE_ADDED", "info", "figureParts", `Damit nichts frei in der Luft hängt, trägt eine Schräge: ${list}. Die Teile sind von unten gezählt.`);
  }
  if (stack.steep.length > 0) {
    report(ctx, "PART_TOO_STEEP", "warning", "figureParts", `Teil ${stack.steep.join(", ")} (von unten gezählt) wird nach oben sehr schnell breiter und braucht beim Druck Stützen.`,
      "Das Teil höher machen oder oben schmaler.");
  }
  if (stack.heightMm > p.figureParts[0]!.bottomMm * 4) {
    report(ctx, "FIGURE_TIPPY", "warning", "figureParts", "Die Figur ist sehr hoch für ihren Fuß und kippt leicht um.", "Das unterste Teil breiter machen.");
  }
  return { a: stack.a, b: stack.b };
}

/** The user's outline as a figure that stands on y = 0. */
function drawnFigure(ctx: Ctx): { outline: any; details: any | null } {
  const { CrossSection, p } = ctx;
  const own = ownShape(ctx, p.motifSource === "svg" ? "svg" : "drawing", DRAWING_SIZE);
  if (!own) return drawSilhouette(CrossSection, "person");
  const { min, max } = own.outline.bounds();
  const [w, h] = [max[0] - min[0], max[1] - min[1]];
  const move: Pt = [-(min[0] + max[0]) / 2, -min[1]];
  let outline = own.outline.translate(move);
  const details = own.details?.translate(move) ?? null;
  const mm = p.figureHeightMm / h;
  // Width that touches the table once the figure is stood up
  const strip = (height: number) => outline.intersect(CrossSection.square([w + 2, height], false).translate([-w / 2 - 1, 0])).bounds();

  if (p.drawing.foot) {
    const footH = Math.max(2.4 / mm, h * 0.08);
    const touch = strip(footH);
    const half = Math.max(w * 0.3, h * 0.2);
    const [x0, x1] = [Math.min(touch.min[0], -half), Math.max(touch.max[0], half)];
    outline = outline.add(CrossSection.square([x1 - x0, footH], false).translate([x0, 0]));
  } else {
    const touch = strip(0.6 / mm);
    if (touch.max[0] - touch.min[0] < h * 0.22) {
      report(ctx, "FIGURE_TIPPY", "warning", "drawing", "Die Figur steht nur auf einer schmalen Stelle und kippt leicht um.", "„Standfuß ergänzen“ einschalten oder unten breiter zeichnen.");
    }
  }
  const pieces = outline.decompose().length;
  if (pieces > 1) {
    ctx.severalBodies = true;
    report(ctx, "DRAWING_LOOSE", "blocker", "drawing", `Deine Figur besteht aus ${pieces} getrennten Teilen und würde auseinanderfallen.`, "Die Flächen so verschieben, dass sie sich überlappen.");
  }
  reportThinSpots(ctx, outline.scale([mm, mm]));
  return { outline, details };
}

function buildFigure(ctx: Ctx): Piece {
  const { Manifold, CrossSection, p } = ctx;
  const H = p.figureHeightMm;
  if (p.figureKind === "stack") return buildStack(ctx);
  if (p.figureKind === "drawn" || FLAT_FIGURES.includes(p.figureKind)) {
    // Printed lying on its back and stood up afterwards, so no shape needs supports
    const drawn = p.figureKind === "drawn" ? drawnFigure(ctx) : drawSilhouette(CrossSection, p.figureKind);
    const s = H / drawn.outline.bounds().max[1];
    const D = p.figureDepthMm;
    const bevel = 0.4;
    const outline = drawn.outline.scale([s, s]);
    const body = Manifold.union([
      outline.offset(-bevel, "Round", 2, 24).extrude(D),
      outline.extrude(D - 2 * bevel).translate([0, 0, bevel]),
    ]);
    const details = drawn.details?.scale([s, s]).extrude(INLAY_DEPTH + 1).translate([0, 0, D - INLAY_DEPTH]) ?? null;
    return inlay(p, body, details);
  }

  const F = p.footDiameterMm / 2;
  const c = Math.min(0.6, F * 0.08, H * 0.06);
  let body: any;
  let band: any | null = null;
  switch (p.figureKind) {
    case "cone": {
      const tip = Math.max(1.2, F * 0.14);
      body = lathe(Manifold, [[F - c, 0], [F, c], [F, H * 0.06 + c], [tip, H - tip * 0.6], [tip * 0.55, H]]);
      break;
    }
    case "cylinder":
      body = lathe(Manifold, [[F - c, 0], [F, c], [F, H - c], [F - c, H]]);
      break;
    case "barrel": {
      const steps = 18;
      const belly = Math.min(F * 0.16, H * 0.12);
      body = lathe(Manifold, Array.from({ length: steps + 1 }, (_, i): Pt => [F - belly + belly * Math.sin((Math.PI * i) / steps), (H * i) / steps]));
      band = Manifold.union([0.24, 0.76].map((z) => ring(Manifold, F - belly - 0.2, F + 1, H * (z - 0.035), H * (z + 0.035))));
      break;
    }
    case "cube":
      body = Manifold.hull([
        roundedRect(CrossSection, 2 * (F - c), 2 * (F - c), 1).extrude(H),
        roundedRect(CrossSection, 2 * F, 2 * F, 1.2).extrude(H - 2 * c).translate([0, 0, c]),
      ]);
      break;
    case "castle": {
      const shaft = F * 0.78;
      const crown = F * 0.96;
      const zCrown = H * 0.68;
      body = lathe(Manifold, [
        [F - c, 0], [F, c], [F, H * 0.1], [shaft, H * 0.1 + (F - shaft)],
        [shaft, zCrown - (crown - shaft)], [crown, zCrown], [crown, H],
      ]);
      const gap = Math.max(1.2, crown * 0.36);
      const cuts = [0, 60, 120].map((deg) =>
        Manifold.cube([crown * 2 + 2, gap, H], true).rotate([0, 0, deg]).translate([0, 0, H * 0.84 + H / 2])
      );
      body = body.subtract(Manifold.union([Manifold.cylinder(H, crown * 0.62, crown * 0.62, 48).translate([0, 0, H * 0.84]), ...cuts]));
      break;
    }
    default: {
      // Pawn: foot, waist and ball; the neck is wide enough that the ball starts at a 45° overhang
      const ball = Math.min(F * 0.66, H * 0.24);
      const neck = ball * 0.74;
      const zBall = H - ball;
      const zNeck = zBall - Math.sqrt(ball * ball - neck * neck);
      const foot = H * 0.1;
      const profile: Pt[] = [[F - c, 0], [F, c], [F, foot]];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        profile.push([neck + (F * 0.86 - neck) * (1 - t) ** 1.9, foot + (zNeck - foot) * t]);
      }
      const start = Math.asin((zNeck - zBall) / ball);
      for (let i = 1; i <= 22; i++) {
        const a = start + ((Math.PI / 2 - start) * i) / 22;
        profile.push([Math.cos(a) * ball, zBall + Math.sin(a) * ball]);
      }
      body = lathe(Manifold, profile);
    }
  }
  return inlay(p, body, band);
}

/* ----------------------------------------------------------------------------
 * Dice
 * -------------------------------------------------------------------------- */

/** Common proportions of a role-playing set: the W20 is the largest, the W6 the smallest. */
const SET_FACTOR: Record<DieKind, number> = { d4: 0.86, d6: 0.74, d8: 0.76, d10: 0.8, d10p: 0.8, d12: 0.9, d20: 1 };
/** Radius of the ball that blunts the corners, relative to the corner distance. */
const CORNER_CUT: Record<DieKind, number> = { d4: 0.8, d6: 0.93, d8: 0.9, d10: 0.97, d10p: 0.97, d12: 0.985, d20: 0.985 };

function buildDie(ctx: Ctx, kind: DieKind, sizeMm: number): Piece {
  const { Manifold, CrossSection, p } = ctx;
  const shape = dieShape(kind, sizeMm);
  const body = Manifold.hull(shape.vertices).intersect(Manifold.sphere(shape.circumRadius * CORNER_CUT[kind], 72));
  const depth = Math.max(0.5, Math.min(0.9, sizeMm * 0.035));

  const tools = dieLabels(kind, sizeMm).map((label) => {
    const text = buildTextContoursMm(label.text, 10, { curveSteps: 4 });
    const { minX, maxX, minY, maxY } = text.boundsMm;
    const bar = label.underline ? 2.2 : 0;
    const w = maxX - minX;
    const s = label.reachMm / Math.hypot(w / 2, (maxY - minY + bar) / 2);
    let glyphs = CrossSection.evenOdd(text.polygons);
    if (bar) glyphs = glyphs.add(CrossSection.square([w, 1.2], false).translate([minX, minY - bar]));
    return glyphs
      .translate([-(minX + maxX) / 2, -(minY - bar + maxY) / 2])
      .scale([s, s])
      .extrude(depth + 0.5)
      .translate([0, 0, -depth])
      .transform(labelMatrix(label));
  });
  return inlay(p, body, Manifold.union(tools));
}

/* ----------------------------------------------------------------------------
 * Accessories
 * -------------------------------------------------------------------------- */

interface NamedPiece extends Piece {
  id: string;
  name: string;
}

function buildDiceTower(ctx: Ctx): NamedPiece[] {
  const { Manifold, CrossSection, p } = ctx;
  const die = p.towerDiceMm;
  const wall = 2.4;
  const floor = 2;
  const innerW = die * 2.3;
  const innerD = die * 2.6;
  const reach = innerD * 0.42;
  const outW = innerW + 2 * wall;
  const outD = innerD + 2 * wall;
  const front = -innerD / 2;
  const back = innerD / 2;
  const tipBack = floor + innerD * 0.406 + die * 1.5;
  const tipFront = tipBack + die * 1.6;
  const wallTop = tipFront + reach + die * 0.5;
  const H = p.towerStyle === "castle" ? wallTop + 8 : wallTop;

  const shell = roundedRect(CrossSection, outW, outD, 3)
    .extrude(H)
    .subtract(CrossSection.square([innerW, innerD], true).extrude(H).translate([0, 0, floor]));
  // Side profile [y, z], extruded across the inner width and a little into both walls
  const wedge = (pts: Pt[]) =>
    CrossSection.evenOdd([pts]).extrude(innerW + 1).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, -(innerW + 1) / 2, 0, 0, 1]);
  const e = 0.5;
  const rampBack = floor + innerD * 0.7;
  const ramp = wedge([[front, floor - e], [back + e, floor - e], [back + e, rampBack], [back, rampBack], [front, floor]]);
  // Each step is a wedge: 45° slope on top for the dice, 45° below so it prints without supports
  const stepBack = wedge([[back + e, tipBack - reach - e], [back + e, tipBack + reach + e], [back - reach, tipBack]]);
  const stepFront = wedge([[front - e, tipFront - reach - e], [front + reach, tipFront], [front - e, tipFront + reach + e]]);
  let tower = Manifold.union([shell, ramp, stepBack, stepFront]);

  // [x, z] drawn on the front face: local +Z points out of the tower (−Y)
  const onFront = (cs: any, depth: number, out: number) =>
    cs.extrude(depth + out).transform([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, -outD / 2 + depth, 0, 1]);
  const doorH = die * 1.7;
  const cut = Math.min(innerW * 0.32, doorH * 0.6);
  const door = CrossSection.evenOdd([[
    [-innerW / 2, floor], [innerW / 2, floor], [innerW / 2, floor + doorH - cut], [innerW / 2 - cut, floor + doorH],
    [-innerW / 2 + cut, floor + doorH], [-innerW / 2, floor + doorH - cut],
  ]]);
  tower = tower.subtract(onFront(door, wall + 0.01, 1));

  if (p.towerStyle === "castle") {
    const gaps: any[] = [];
    for (const k of [-2, 0, 2]) {
      gaps.push(Manifold.cube([outW / 7, outD + 2, 20], true).translate([(k * outW) / 7, 0, H + 4]));
      gaps.push(Manifold.cube([outW + 2, outD / 7, 20], true).translate([0, (k * outD) / 7, H + 4]));
    }
    tower = tower.subtract(Manifold.union(gaps));
  }
  const shape = motif(ctx, outW * 0.62, Math.min(outW * 0.5, wallTop - floor - doorH - 10));
  const mark = shape ? onFront(shape.translate([0, (floor + doorH + wallTop) / 2]), 0.8, 1) : null;
  const pieces: NamedPiece[] = [{ id: "tower", name: "Würfelturm", ...inlay(p, tower, mark) }];

  if (p.includeTray) {
    const gap = Math.max(0.3, p.fitClearanceMm * 1.5);
    const tw = outW + 2 * gap;
    const td = outD + 2 * gap + die * 3.4;
    const rim = Math.max(12, die * 0.8);
    const tray = roundedRect(CrossSection, tw + 2 * wall, td + 2 * wall, 5)
      .extrude(rim + floor)
      .subtract(roundedRect(CrossSection, tw, td, 2.8).extrude(rim + floor).translate([0, 0, floor]));
    pieces.push({ id: "tray", name: "Auffangschale", a: tray, b: null });
  }
  return pieces;
}

function buildChipRack(ctx: Ctx): NamedPiece[] {
  const { Manifold, CrossSection, p } = ctx;
  const r = p.chipDiameterMm / 2 + 0.6;
  const pitch = 2 * r + 1.6;
  const length = p.chipsPerColumn * chipHeight(p) * 1.03 + 1.5;
  const floor = 2;
  const block = roundedRect(CrossSection, p.rackColumns * pitch + 2.4, length + 6, 4).extrude(floor + r * 0.86);
  const trough = Manifold.cylinder(length, r, r, 96, true).rotate([90, 0, 0]);
  const troughs = Array.from({ length: p.rackColumns }, (_, i) =>
    trough.translate([(i - (p.rackColumns - 1) / 2) * pitch, 0, floor + r])
  );
  return [{ id: "rack", name: "Chip-Ständer", a: block.subtract(Manifold.union(troughs)), b: null }];
}

function buildCardHolder(ctx: Ctx): Piece {
  const { Manifold, CrossSection, p } = ctx;
  const rows = p.holderRows;
  const slot = 2.4;
  const rowPitch = 11;
  const step = 4;
  const D = 12 + rows * rowPitch;
  const lean = Math.tan((14 * Math.PI) / 180);
  const frontH = 17;
  const H = frontH + (rows - 1) * step;
  // Cross-section [depth, height], low in front: cards of the back row look over the front row
  const outline: Pt[] = [[0.8, 0], [0, 0.8], [0, frontH - 2], [2, frontH]];
  for (let i = 1; i < rows; i++) {
    const y = 4 + i * rowPitch;
    outline.push([y - step / 2, frontH + (i - 1) * step], [y + step / 2, frontH + i * step]);
  }
  outline.push([D - 2, H], [D, H - 2], [D, 0.8], [D - 0.8, 0]);
  let section = CrossSection.evenOdd([outline]);
  for (let i = 0; i < rows; i++) {
    const y = 9 + i * rowPitch;
    const z0 = 4 + i * step;
    const shift = (H + 5 - z0) * lean;
    section = section.subtract(CrossSection.evenOdd([[[y, z0], [y + slot, z0], [y + slot + shift, H + 5], [y + shift, H + 5]]]));
  }
  const L = p.holderLengthMm;
  if (!p.holderCurved) {
    return { a: section.extrude(L).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, -L / 2, 0, 0, 1]), b: null };
  }
  // Gentle arc around the player, whose side is the low front edge
  const radius = 220;
  const angle = (L / (radius + D)) * (180 / Math.PI);
  return { a: Manifold.revolve(section.translate([radius, 0]), 256, angle).rotate([0, 0, 90 - angle / 2]), b: null };
}

function buildCardBox(ctx: Ctx): NamedPiece[] {
  const { CrossSection, Manifold, p } = ctx;
  const wall = 2.4;
  const floor = 1.8;
  const w = p.cardWidthMm + 1.6;
  const t = p.cardCount * 0.31 + 1.6;
  const h = p.cardHeightMm + 1.2;
  const box = (grow: number) => roundedRect(CrossSection, w + 2 * grow, t + 2 * grow, 0.6 + grow);
  const baseH = floor + h * 0.62;
  const lipH = 14;
  const lipWall = (wall - p.fitClearanceMm) / 2;

  // Round cut-out on both wide sides to get hold of the cards
  const notch = Manifold.cylinder(t + 2 * wall + 4, 11, 11, 48, true).rotate([90, 0, 0]).translate([0, 0, baseH + lipH + 3]);
  const base = box(wall)
    .extrude(baseH)
    .add(box(lipWall).extrude(baseH + lipH))
    .subtract(box(0).extrude(h * 2).translate([0, 0, floor]))
    .subtract(notch);

  // The lid is printed upside down, its outside on the bed
  const lidH = floor + h - baseH + floor;
  const lid = box(wall)
    .extrude(lidH)
    .subtract(box(0).extrude(lidH).translate([0, 0, floor]))
    .subtract(box(lipWall + p.fitClearanceMm).extrude(lidH).translate([0, 0, lidH - lipH - 0.4]));
  const shape = motif(ctx, w * 0.8, t * 0.62, true);
  return [
    { id: "base", name: "Kartenbox", a: base, b: null },
    { id: "lid", name: "Deckel", ...inlay(p, lid, shape ? shape.extrude(INLAY_DEPTH + 1).translate([0, 0, -1]) : null) },
  ];
}

const SPLIT_GAP_MM = 0.4;

function buildInsertModule(ctx: Ctx): Piece {
  const { CrossSection, Manifold, p } = ctx;
  const W = (p.insertWidthMm - (p.splitX - 1) * SPLIT_GAP_MM) / p.splitX;
  const D = (p.insertDepthMm - (p.splitY - 1) * SPLIT_GAP_MM) / p.splitY;
  const H = p.insertHeightMm;
  const wall = p.insertWallMm;
  const floor = 1.4;
  const equal = (n: number) => new Array<number>(n).fill(1 / n);
  const cols = (parseRatio(p.columnRatio, p.insertColumns) ?? equal(p.insertColumns)).map((f) => f * (W - (p.insertColumns + 1) * wall));
  const rows = (parseRatio(p.rowRatio, p.insertRows) ?? equal(p.insertRows)).map((f) => f * (D - (p.insertRows + 1) * wall));
  const body = roundedRect(CrossSection, W, D, 2).extrude(H);
  const smallest = Math.min(...cols, ...rows);
  if (smallest < 8) {
    ctx.issues.push({
      code: "GAME.CELL_TOO_SMALL", severity: "blocker", fieldPaths: ["/parameters/insertColumns", "/parameters/insertRows"],
      messageKey: `Das kleinste Fach wäre nur ${mmText(Math.max(0, smallest), 1)} mm breit. Nötig sind mindestens 8 mm.`,
      suggestedAction: "Weniger Fächer wählen oder den Einsatz vergrößern.",
    });
    return { a: body, b: null };
  }
  const pockets: any[] = [];
  let y = -D / 2 + wall;
  for (const d of rows) {
    let x = -W / 2 + wall;
    for (const w of cols) {
      let pocket = roundedRect(CrossSection, w, d, 2).extrude(H).translate([0, 0, floor]);
      const r = p.insertScoop ? Math.min(14, H * 0.5, d * 0.45) : 0;
      if (r > 3) {
        // Curved front edge: small parts slide up along it
        const fillet = CrossSection.square([r + 1, r + 1], false).translate([-1, -1]).subtract(CrossSection.circle(r, 64).translate([r, r]));
        pocket = pocket.subtract(
          fillet.extrude(w + 2).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, -w / 2 - 1, -d / 2, floor, 1])
        );
      }
      pockets.push(pocket.translate([x + w / 2, y + d / 2, 0]));
      x += w + wall;
    }
    y += d + wall;
  }
  return { a: body.subtract(Manifold.union(pockets)), b: null };
}

/* ----------------------------------------------------------------------------
 * Set printing
 * -------------------------------------------------------------------------- */

export interface PlateInfo {
  /** Pieces of the whole set. */
  total: number;
  perPlate: number;
  plates: number;
  plate: number;
  onThisPlate: number;
  firstIndex: number;
}

const PIECE_GAP_MM = 3;

/** Distributes `total` equal pieces over as many print plates as needed and places those of the chosen plate. */
export function layoutPlate(
  total: number,
  pieceMm: [number, number],
  bedMm: [number, number],
  plateNumber: number
): { info: PlateInfo; positions: Array<[number, number]> } {
  const [w, d] = [pieceMm[0] + PIECE_GAP_MM, pieceMm[1] + PIECE_GAP_MM];
  const maxCols = Math.max(1, Math.floor((bedMm[0] + PIECE_GAP_MM + 1e-4) / w));
  const maxRows = Math.max(1, Math.floor((bedMm[1] + PIECE_GAP_MM + 1e-4) / d));
  const perPlate = maxCols * maxRows;
  const plates = Math.ceil(total / perPlate);
  const plate = Math.min(Math.max(1, plateNumber), plates);
  const firstIndex = (plate - 1) * perPlate;
  const count = Math.min(perPlate, total - firstIndex);
  // As square as possible, so the plate stays compact
  let cols = Math.min(maxCols, Math.max(1, Math.round(Math.sqrt((count * d) / w))));
  while (Math.ceil(count / cols) > maxRows) cols++;
  const rows = Math.ceil(count / cols);
  const positions = Array.from({ length: count }, (_, i): [number, number] => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? count - row * cols : cols;
    return [((i % cols) - (inRow - 1) / 2) * w, ((rows - 1) / 2 - row) * d];
  });
  return { info: { total, perPlate, plates, plate, onThisPlate: count, firstIndex }, positions };
}

/** Singular and plural of the families that are printed as equal or similar pieces. */
const PIECE_NAMES: Partial<Record<GameFamily, [string, string]>> = {
  poker_chip: ["Pokerchip", "Pokerchips"],
  game_stone: ["Spielstein", "Spielsteine"],
  domino: ["Dominostein", "Dominosteine"],
  game_figure: ["Spielfigur", "Spielfiguren"],
  poly_dice: ["Würfel", "Würfel"],
  card_holder: ["Kartenhalter", "Kartenhalter"],
  box_insert: ["Sortiereinsatz", "Sortiereinsätze"],
};
const TWO_PLAYER_FAMILIES: readonly GameFamily[] = ["poker_chip", "game_stone", "game_figure", "poly_dice"];

interface PieceSet {
  total: number;
  /** Number of different pieces; piece i equals piece i + kinds. */
  kinds: number;
  pieceAt(index: number): Piece;
  minWallMm: number;
  pauseAtMm?: number;
}

function buildPieceSet(ctx: Ctx): PieceSet {
  const { p } = ctx;
  const same = (piece: Piece, minWallMm = 1.6, total = p.setCount): PieceSet => {
    const c = centred(piece);
    return { total, kinds: 1, pieceAt: () => c, minWallMm };
  };
  switch (p.gameFamily) {
    case "poker_chip": {
      const chip = buildChip(ctx);
      return { ...same(chip, p.chipStyle === "airless" ? 1.2 : 1.6), ...(chip.pauseAtMm ? { pauseAtMm: chip.pauseAtMm } : {}) };
    }
    case "game_stone":
      return same(buildStone(ctx));
    case "domino": {
      if (!p.dominoFullSet) return same(buildDomino(ctx, [p.pipsA, p.pipsB]));
      const tiles = dominoTiles();
      return { total: tiles.length, kinds: 1, pieceAt: (i) => centred(buildDomino(ctx, tiles[i]!)), minWallMm: 1.6 };
    }
    case "game_figure":
      return same(buildFigure(ctx));
    case "poly_dice": {
      if (p.diceKind !== "set7") return same(buildDie(ctx, p.diceKind, p.diceSizeMm));
      const dice = DIE_KINDS.map((kind) => centred(buildDie(ctx, kind, p.diceSizeMm * SET_FACTOR[kind])));
      return { total: dice.length * p.setCount, kinds: dice.length, pieceAt: (i) => dice[i % dice.length]!, minWallMm: 1.6 };
    }
    case "card_holder":
      return same(buildCardHolder(ctx), 2.4);
    default:
      return same(buildInsertModule(ctx), p.insertWallMm, p.splitX * p.splitY);
  }
}

export async function executeTabletopGamesGeometry(request: GeometryRequest): Promise<GeometryResult> {
  return withManifoldScope((wasm) => withTextFont(request.parameters?.textFontId, () => buildTabletopGames(wasm, request)));
}

function buildTabletopGames(wasm: ManifoldWasm, request: GeometryRequest): GeometryResult {
  const started = Date.now();
  const raw = request.parameters as Record<string, unknown>;
  const p = normalizeTabletopGamesParameters(raw);
  const issues = validateTabletopGamesParameters(raw);
  const { Manifold, CrossSection } = wasm as any;
  const ctx: Ctx = { Manifold, CrossSection, p, issues };
  const parts: GeometryPart[] = [];
  const expected: Record<string, number> = {};
  const { bodyHex, accentHex } = p.materials;
  const bed = getPrinterProfile(p.printerProfileId).usableVolumeMm;
  let plate: PlateInfo | null = null;
  let pauseAtMm: number | undefined;
  let minWallMm: number;

  const names = PIECE_NAMES[p.gameFamily];
  if (names) {
    const set = buildPieceSet(ctx);
    ({ pauseAtMm, minWallMm } = { pauseAtMm: undefined, ...set });
    const footprint: [number, number] = [0, 0];
    for (let i = 0; i < set.kinds; i++) {
      // Pieces are centred, so the larger half width of both colours counts
      const piece = set.pieceAt(i);
      for (const solid of piece.b ? [piece.a, piece.b] : [piece.a]) {
        const bb = solid.boundingBox();
        for (const axis of [0, 1] as const) footprint[axis] = Math.max(footprint[axis], 2 * Math.max(bb.max[axis], -bb.min[axis]));
      }
    }
    const { info, positions } = layoutPlate(set.total, footprint, [bed[0], bed[1]], p.plateNumber);
    plate = info;

    const colorA: any[] = [];
    const colorB: any[] = [];
    let bodiesA = 0;
    let bodiesB = 0;
    positions.forEach(([x, y], i) => {
      const index = info.firstIndex + i;
      const piece = set.pieceAt(index);
      // Second player: same piece with both colours swapped
      const swapped = p.twoPlayerSet && TWO_PLAYER_FAMILIES.includes(p.gameFamily) && set.total > 1 && index >= Math.ceil(set.total / 2);
      (swapped ? colorB : colorA).push(piece.a.translate([x, y, 0]));
      if (swapped) bodiesB++;
      else bodiesA++;
      if (piece.b) (swapped ? colorA : colorB).push(piece.b.translate([x, y, 0]));
    });
    const label = (count: number) => (count === 0 ? "Markierung" : count === 1 ? names[0] : `${names[1]} (${count} Stück)`);
    // In a stacked figure one colour may start above the other; only what touches the bed counts as a body
    const role = (solids: any[], bodies: number) => (bodies > 0 && solids.some((m) => m.boundingBox().min[2] < 0.01) ? "body" : "insert");
    if (colorA.length > 0) {
      if (bodiesB === 0 && !ctx.severalBodies) expected.game_color_1 = bodiesA;
      parts.push(buildGeometryPart("game_color_1", label(bodiesA), role(colorA, bodiesA), extractSolidFromManifold(Manifold.union(colorA)), bodyHex, ["game_color_1"]));
    }
    if (colorB.length > 0) {
      parts.push(buildGeometryPart("game_color_2", label(bodiesB), role(colorB, bodiesB), extractSolidFromManifold(Manifold.union(colorB)), accentHex, ["game_color_2"]));
    }
  } else {
    const pieces =
      p.gameFamily === "dice_tower" ? buildDiceTower(ctx) : p.gameFamily === "chip_rack" ? buildChipRack(ctx) : buildCardBox(ctx);
    minWallMm = p.gameFamily === "card_box" ? (2.4 - p.fitClearanceMm) / 2 : p.gameFamily === "chip_rack" ? 1.6 : 2.4;
    const placed = pieces.map((piece) => ({ ...piece, ...centred(piece) }));
    const widths = placed.map((x) => x.a.boundingBox().max[0] * 2);
    let x = -(widths.reduce((s, w) => s + w, 0) + 8 * (widths.length - 1)) / 2;
    placed.forEach((piece, i) => {
      const shift: [number, number, number] = [x + widths[i]! / 2, 0, 0];
      x += widths[i]! + 8;
      const id = `game_${piece.id}`;
      expected[id] = 1;
      parts.push(buildGeometryPart(id, piece.name, "body", extractSolidFromManifold(piece.a.translate(shift)), bodyHex, [id]));
      if (piece.b) {
        parts.push(buildGeometryPart(`${id}_mark`, "Markierung", "insert", extractSolidFromManifold(piece.b.translate(shift)), accentHex, [`${id}_mark`]));
      }
    });
  }

  if (plate && plate.plates > 1) {
    issues.push({
      code: "GAME.SEVERAL_PLATES", severity: "info", fieldPaths: ["/parameters/plateNumber"],
      messageKey: `Auf dein Druckbett passen ${plate.perPlate} Stück. Für alle ${plate.total} brauchst du ${plate.plates} Druckplatten; das hier ist Platte ${plate.plate}.`,
      suggestedAction: "Unter „Druckplatte“ die nächste Platte wählen und ebenfalls herunterladen.",
    });
  }
  if (pauseAtMm !== undefined) {
    issues.push({
      code: "GAME.PRINT_PAUSE", severity: "info", fieldPaths: ["/parameters/chipStyle"],
      messageKey: `Im Slicer eine Druckpause bei ${mmText(pauseAtMm)} mm Höhe setzen und je Chip eine Unterlegscheibe ${WASHERS[p.washerKind].label} einlegen.`,
    });
  }
  issues.push(...validateGeometryParts(parts, expected, request));

  const lo = [0, 1, 2].map((i) => Math.min(...parts.map((part) => part.boundsMm.min[i]!)));
  const hi = [0, 1, 2].map((i) => Math.max(...parts.map((part) => part.boundsMm.max[i]!)));
  const dims = lo.map((v, i) => Number((hi[i]! - v).toFixed(2))) as [number, number, number];
  const g2 = evaluatePrintabilityG2({
    parts,
    dimensionsMm: dims,
    printerId: p.printerProfileId,
    materialId: p.materialId,
    minWallMm,
    riskClass: "child_small_parts_notice",
    calibrationFixtureAvailable: true,
  });
  issues.push(...g2.issues);

  return {
    requestId: request.requestId,
    revisionId: request.revisionId,
    inputDigest: computeInputDigest(p as unknown as Record<string, unknown>),
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: dims,
    issues,
    svgTopView: buildGamePreviewSvg(p),
    metadata: {
      gameFamily: p.gameFamily,
      ...(plate ? { plate } : {}),
      ...(pauseAtMm !== undefined ? { pauseAtMm } : {}),
      qualityGates: g2.gate,
      riskNotice: RISK_CLASS_NOTICES.child_small_parts_notice,
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "Spiele-Parameter gültig." },
      geometry: {
        area: "geometry",
        status: g2.gate.g1Geometry === "passed" && g2.gate.g2Printability !== "failed" ? "passed" : "failed",
        notes: `G1: ${g2.gate.g1Geometry} · G2 (${p.printerProfileId}): ${g2.gate.g2Printability} · Maße ${dims[0]}×${dims[1]}×${dims[2]} mm.`,
      },
      slicer: { area: "slicer", status: "not_run", notes: "G3: Noch nicht geslict." },
      physical_print: { area: "physical_print", status: "not_run", notes: "G4: Realdruck-Probe noch offen." },
    },
    durationMs: Date.now() - started,
  };
}

export function buildGamePreviewSvg(p: TabletopGamesParameters): string {
  const { bodyHex: a, accentHex: b } = p.materials;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><circle cx="92" cy="70" r="46" fill="${a}" stroke="#64748b" stroke-width="2"/><circle cx="92" cy="70" r="40" fill="none" stroke="${b}" stroke-width="8" stroke-dasharray="20 22"/><circle cx="92" cy="70" r="24" fill="${b}"/><rect x="152" y="46" width="48" height="48" rx="9" fill="${a}" stroke="#64748b" stroke-width="2"/><circle cx="176" cy="70" r="6" fill="${b}"/></svg>`;
}

export const TABLETOP_GAMES_MANIFEST: ModuleManifest = {
  moduleId: TABLETOP_GAMES_MODULE_ID,
  moduleVersion: TABLETOP_GAMES_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/tabletop-games/1.0.0/parameters.json",
  editorEntry: "internal://modules/tabletop-games/editor",
  validateEntry: "internal://modules/tabletop-games/validate",
  buildEntry: "internal://modules/tabletop-games/build",
  templateProvider: "internal://modules/tabletop-games/templates",
  moderationChecklistRef: "internal://checklists/tabletop-games/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const TABLETOP_GAMES_RELEASE: ModuleRelease = {
  releaseId: "tabletop-games-1.1.0-r1",
  moduleId: TABLETOP_GAMES_MODULE_ID,
  moduleVersion: TABLETOP_GAMES_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-tabletop-games-1.1.0-chips-stones-figures-dice-accessories").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: { "manifold-3d": "4.0.0", "opentype.js": "2.0.2", "dejavu-fonts-ttf": "2.37.3" },
  qualityProfiles: {
    preview: { circularSegments: 24, curveToleranceMm: 0.25 },
    standard: { circularSegments: 36, curveToleranceMm: 0.12 },
    export: { circularSegments: 48, curveToleranceMm: 0.06 },
  },
  enabled: true,
  publishedAt: "2026-12-18T00:00:00.000Z",
};

export const TABLETOP_GAMES_MODERATION_CHECKLIST = [
  { id: "game-own-shapes", label: "Figuren, Chips und Texte sind keine Nachbildung geschützter Spielfiguren, Spieltitel oder Casino-Marken.", required: true },
  { id: "game-no-money", label: "Keine Verwechslungsgefahr mit echten Münzen, Banknoten oder Wertmarken.", required: true },
  { id: "game-small-parts", label: "Hinweis auf verschluckbare Kleinteile ist vorhanden, das Modell wird nicht als Kinderspielzeug beworben.", required: true },
];

export function createTabletopGamesModuleImplementation(): RegisteredModuleImplementation {
  return {
    manifest: TABLETOP_GAMES_MANIFEST,
    release: TABLETOP_GAMES_RELEASE,
    // Same lineage as the other generators, whose projects may be stored as 1.0.0
    supersedes: ["1.0.0"],
    defaultParameters: DEFAULT_GAME_PARAMS as unknown as Record<string, unknown>,
    validateParameters: (parameters) => validateTabletopGamesParameters(parameters),
    buildGeometry: (request) => executeTabletopGamesGeometry(request),
    moderationChecklist: TABLETOP_GAMES_MODERATION_CHECKLIST,
  };
}
