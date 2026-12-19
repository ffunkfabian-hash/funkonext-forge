import { createHash } from "node:crypto";
import type {
  GadgetBodyKind,
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  MaterialId,
  ModuleManifest,
  ModuleRelease,
  PrinterProfileId,
  SlideGrip,
  StructuredIssue,
} from "@funkonext/contracts";
import {
  GADGET_BODIES,
  SLIDE_COINS,
  SLIDE_GRIPS,
  gadgetBody,
  mmText,
  normalizeHex,
  CORE_CONTRACT_VERSION,
  GADGET_PARAMETER_BOUNDS,
  GADGET_SIZE_BOUNDS,
  RISK_CLASS_NOTICES,
  clampToBounds,
  computeInputDigest,
  DEFAULT_PRINTER_PROFILE_ID,
  resolvePrinterProfileId,
  evaluatePrintabilityG2,
  reportClampedParameters,
} from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  buildTextContoursMm,
  reportMissingGlyphs,
  extractSolidFromManifold,
  withManifoldScope,
  type ManifoldWasm,
  getCuratedVectorIcon,
  scaleIconPolygonsMm,
  validateGeometryParts,
  withTextFont,
} from "@funkonext/geometry";
import { buildGadgetBody } from "./gadget-bodies.js";
import { takenOverGadgetTemplates } from "./gadget-templates.js";
import { buildCoinSlideHolder, buildSlideCoin } from "./gadget-coin-slide.js";

export const GADGETS_3D_MODULE_ID = "gadgets-3d" as const;
export const GADGETS_3D_MODULE_VERSION = "1.1.0" as const;

export type GadgetFamily =
  | "dice_d6"
  | "chess_piece"
  | "shopping_token"
  | "whistle"
  | "gyro_fidget"
  | "pocket_stand"
  | "coin_slide"
  | "body";

/** "fixed_ring" is only for the 3D bodies, which have no holder. */
export type GadgetCarryMode = "standalone" | "removable_holder" | "holder_only" | "fixed_ring";
export type ChessPieceRole = "pawn" | "rook" | "knight" | "bishop" | "queen" | "king";
export type DiceStyle = "pips" | "numerals";
export type CoinStandard = "eur_1" | "eur_2" | "eur_50ct";
export type WeightPocketKind = "none" | "coin_1ct" | "coin_2ct" | "m6_nut";

export interface Gadgets3dParameters {
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  gadgetFamily: GadgetFamily;
  carryMode: GadgetCarryMode;
  sizeMm: number;
  holderClearanceMm: number;
  // Dice options
  diceStyle: DiceStyle;
  pipDepthMm: number;
  inlayAccent: boolean;
  // Chess options
  chessRole: ChessPieceRole;
  weightPocket: WeightPocketKind;
  // Shopping token options
  coinStandard: CoinStandard;
  // Gyro options
  ringCount: 2 | 3;
  gyroHeightMm: number;
  gyroClearanceMm: number;
  // Pocket stand / whistle options
  slotWidthMm: number;
  tiltAngleDeg: number;
  whistleWidthMm: number;
  // Coin between sprung rails
  coinDiameterMm: number;
  coinThicknessMm: number;
  coinSideClearanceMm: number;
  coinTopClearanceMm: number;
  slideGrip: SlideGrip;
  ringMm: number;
  ringLengthMm: number;
  // 3D bodies
  bodyKind: GadgetBodyKind;
  bodyScalePct: number;
  // Personalization
  iconId: string;
  monogramText: string;
  materials: {
    bodyHex: string;
    accentHex: string;
    holderHex: string;
    /** Third colour of the 3D bodies. */
    detailHex?: string;
  };
}

export interface CuratedGadgetTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  subcategory?: string;
  approximateDimensionsMm: string;
  /** The others get into the catalogue through the library, see `buildGadgets3dCatalog`. */
  publishToPublicCatalog: boolean;
  parameters: Gadgets3dParameters;
}

export const DEFAULT_GADGET_PARAMS: Gadgets3dParameters = {
  printerProfileId: DEFAULT_PRINTER_PROFILE_ID,
  materialId: "PLA",
  gadgetFamily: "dice_d6",
  carryMode: "removable_holder",
  sizeMm: 18,
  holderClearanceMm: 0.3,
  diceStyle: "pips",
  pipDepthMm: 0.9,
  inlayAccent: true,
  chessRole: "knight",
  weightPocket: "none",
  coinStandard: "eur_1",
  ringCount: 3,
  gyroHeightMm: 12,
  gyroClearanceMm: 0.38,
  slotWidthMm: 12,
  tiltAngleDeg: 65,
  whistleWidthMm: 18,
  coinDiameterMm: 23.25,
  coinThicknessMm: 2.33,
  coinSideClearanceMm: 0.28,
  coinTopClearanceMm: 0.35,
  slideGrip: "standard",
  ringMm: 5.5,
  ringLengthMm: 5.5,
  bodyKind: "spinning_top",
  bodyScalePct: 100,
  iconId: "star",
  monogramText: "",
  materials: {
    bodyHex: "#DC2626",
    accentHex: "#F8FAFC",
    holderHex: "#1E293B",
    detailHex: "#FACC15",
  },
};

export const CURATED_GADGET_TEMPLATES: CuratedGadgetTemplate[] = [
  {
    templateId: "g3d-dice-casino-cage",
    slug: "gadget-spielwuerfel-d6-snap-kaefig",
    title: "Spielwürfel D6 (18 mm) + Herausnehmbarer Snap-Käfig",
    summary:
      "Echter 6-seitiger Spielwürfel (gegenüberliegende Seiten = 7) mit Mehrfarb-Augen UND separatem Snap-Fit-Schlüsselanhänger-Käfig zum Herausnehmen & Würfeln.",
    useCase: "Brettspiele unterwegs, EDC-Schlüsselanhänger & Geschenk",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "49,4 × 32,7 × 18 mm (2 Teile)",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_GADGET_PARAMS },
  },
  {
    templateId: "g3d-dice-numerals-standalone",
    slug: "gadget-zahlenwuerfel-d6-22mm",
    title: "Großer Zahlenwürfel D6 (22 mm, Ziffern 1–6)",
    summary: "Griffiger 22-mm-Würfel mit abgerundeten Kanten und tief eingravierten Ziffern 1–6 ohne Stützstrukturen.",
    useCase: "Gesellschaftsspiele, Schule, Mathe-Lernwürfel & Tabletop",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "22 × 22 × 22 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      carryMode: "standalone",
      sizeMm: 22,
      diceStyle: "numerals",
      inlayAccent: false,
      materials: { bodyHex: "#1D4ED8", accentHex: "#FACC15", holderHex: "#0F172A" },
    },
  },
  {
    templateId: "g3d-chess-knight-caddy",
    slug: "gadget-schachfigur-springer-caddy",
    title: "Schachfigur Springer (Staunton 3D) + Abnehmbarer Sockel-Caddy",
    summary:
      "Skulpturale 3D-Schachfigur ohne Support druckbar – inklusive abnehmbarem Schlüsselanhänger-Sockel zum Spielen direkt auf dem Schachbrett.",
    useCase: "Schach-Fans, Reise-Figur, Schlüsselanhänger & Ersatzfigur",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "61,4 × 37,8 × 45,6 mm (Figur + Caddy)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "chess_piece",
      chessRole: "knight",
      sizeMm: 24,
      carryMode: "removable_holder",
      materials: { bodyHex: "#F1ECE1", accentHex: "#D97706", holderHex: "#1E293B" },
    },
  },
  {
    templateId: "g3d-chess-king-tournament",
    slug: "gadget-schachfigur-koenig-turnier",
    title: "Schachfigur König (Turnier-Sockel + 1-Cent-Gewichtstasche)",
    summary:
      "Gedrechselte 3D-Königsfigur mit supportfreiem 45°-Kreuz und verdeckter Gewichtstasche für eine 1-Cent-Münze im Boden.",
    useCase: "Komplettes 3D-Schachset, Deko-Pokal & Ersatz-König",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "Ø 26 × 75,5 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "chess_piece",
      chessRole: "king",
      sizeMm: 26,
      weightPocket: "coin_1ct",
      carryMode: "standalone",
      materials: { bodyHex: "#1E293B", accentHex: "#F59E0B", holderHex: "#334155" },
    },
  },
  {
    templateId: "g3d-chess-queen-caddy",
    slug: "gadget-schachfigur-dame-krone",
    title: "Schachfigur Dame (8-Zacken-Krone) + Sockel-Caddy",
    summary: "Elegante Staunton-Dame mit 8-fach gekerbter Krone, supportfrei gedrechselt + herausnehmbarem Schlüsselanhänger-Caddy.",
    useCase: "Schach-Verein, Geschenk & Tabletop-Ersatzfigur",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "61,4 × 37,8 × 59 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "chess_piece",
      chessRole: "queen",
      sizeMm: 24,
      carryMode: "removable_holder",
      materials: { bodyHex: "#7C3AED", accentHex: "#FDE047", holderHex: "#18181B" },
    },
  },
  {
    templateId: "g3d-chess-rook-standalone",
    slug: "gadget-schachfigur-turm-zinnen",
    title: "Schachfigur Turm (6 Zinnen, Staunton 3D)",
    summary: "Massiver 3D-Schachturm mit 6 real ausgefrästen Zinnen, abgesenkter Krone und optionaler M6-Muttern-Gewichtstasche.",
    useCase: "Schachbrett-Set, Schreibtisch-Figur & Vereinsgeschenk",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "Ø 24 × 44,5 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "chess_piece",
      chessRole: "rook",
      sizeMm: 24,
      weightPocket: "m6_nut",
      carryMode: "standalone",
      materials: { bodyHex: "#0F766E", accentHex: "#F8FAFC", holderHex: "#1E293B" },
    },
  },
  {
    templateId: "g3d-chess-bishop-standalone",
    slug: "gadget-schachfigur-laeufer-mitra",
    title: "Schachfigur Läufer (45°-Mitra-Schlitz, Staunton 3D)",
    summary: "Klassischer 3D-Läufer mit diagonalem 45°-Mitra-Einschnitt und Kugelspitze – komplett ohne Stützstrukturen druckbar.",
    useCase: "Eigenes 3D-Schachset & Ersatzfigur",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "Ø 24 × 56 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "chess_piece",
      chessRole: "bishop",
      sizeMm: 24,
      carryMode: "standalone",
      materials: { bodyHex: "#B45309", accentHex: "#FEF3C7", holderHex: "#1E293B" },
    },
  },
  {
    templateId: "g3d-chess-pawn-caddy",
    slug: "gadget-schachfigur-bauer-caddy",
    title: "Schachfigur Bauer (Kompakt) + Snap-Sockel-Caddy",
    summary: "Klassischer Staunton-Bauer mit abnehmbarem Schlüsselanhänger-Sockel – schnell gedruckt für ganze 16er-Sätze.",
    useCase: "Schach-Set, Spielstein & Schlüsselanhänger",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "53,4 × 33,8 × 35,6 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "chess_piece",
      chessRole: "pawn",
      sizeMm: 20,
      carryMode: "removable_holder",
      materials: { bodyHex: "#E2E8F0", accentHex: "#0F172A", holderHex: "#2563EB" },
    },
  },
  {
    templateId: "g3d-shopping-token-1eur",
    slug: "gadget-einkaufschip-1eur-quick-release",
    title: "1-€-Einkaufswagen-Chip + Quick-Release Schlüssel-Caddy",
    summary:
      "Maßgenauer 1-€-Chip (Ø 23,25 × 2,33 mm) mit 2-Farb-Icon UND C-Clip-Halter mit Daumen-Auswurf für den Schlüsselbund.",
    useCase: "Supermarkt-Einkaufswagen, Vereins-Giveaway & Alltag",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "60,1 × 33,5 × 5,1 mm (Chip + Caddy)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "shopping_token",
      coinStandard: "eur_1",
      carryMode: "removable_holder",
      iconId: "heart",
      inlayAccent: true,
      materials: { bodyHex: "#F97316", accentHex: "#FFFFFF", holderHex: "#1E293B" },
    },
  },
  {
    templateId: "g3d-shopping-token-2eur",
    slug: "gadget-einkaufschip-2eur-monogramm",
    title: "2-€-Einkaufswagen-Chip (Monogramm) + Quick-Release Caddy",
    summary: "Maßhaltiger 2-€-Chip (Ø 25,75 × 2,20 mm) mit persönlichem Monogramm & herausdrückbarem Schlüsselanhänger-Halter.",
    useCase: "Große Einkaufswagen, Spinde & personalisierte Geschenke",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "65,1 × 35,4 × 5 mm (Chip + Caddy)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "shopping_token",
      coinStandard: "eur_2",
      carryMode: "removable_holder",
      iconId: "none",
      monogramText: "FF",
      inlayAccent: true,
      materials: { bodyHex: "#0284C7", accentHex: "#F8FAFC", holderHex: "#0F172A" },
    },
  },
  {
    templateId: "g3d-whistle-emergency",
    slug: "gadget-signalpfeife-akustik-holster",
    title: "3D-Signalpfeife (Kugellos, FDM-Akustik) + Abnehmbarer Clip",
    summary:
      "Funktionsfähige kugellose Notfall- & Sportpfeife mit 45°-Labium und Resonanzkammer – flach auf der Seite ohne Support druckbar + Snap-Holster.",
    useCase: "Wandern, Sport, Hundetraining, Camping & Notfall-Set",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "73,4 × 23,5 × 20,8 mm (Pfeife + Clip)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "whistle",
      sizeMm: 52,
      whistleWidthMm: 18,
      carryMode: "removable_holder",
      monogramText: "SOS",
      materials: { bodyHex: "#EA580C", accentHex: "#FFFFFF", holderHex: "#1E293B" },
    },
  },
  {
    templateId: "g3d-gyro-fidget-3ring",
    slug: "gadget-gyro-fidget-3-ringe-clip",
    title: "Print-in-Place 3D-Gyro-Fidget (3 Ringe) + Abnehmbarer Clip",
    summary:
      "3 konzentrische Kugel-Lager-Ringe mit 0,38 mm Spiel direkt beweglich in einem Stück gedruckt + separater C-Clip-Schlüsselhalter.",
    useCase: "Stressabbau, Schreibtisch-Gadget, Konzentration & Geschenk",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "101,8 × 50,5 × 12,1 mm (Gyro + Clip)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "gyro_fidget",
      sizeMm: 44,
      ringCount: 3,
      gyroHeightMm: 12,
      gyroClearanceMm: 0.38,
      carryMode: "removable_holder",
      iconId: "bolt",
      materials: { bodyHex: "#0D9488", accentHex: "#FACC15", holderHex: "#1E293B" },
    },
  },
  {
    templateId: "g3d-gyro-fidget-2ring-desk",
    slug: "gadget-gyro-fidget-2-ringe-kompakt",
    title: "Kompakter 2-Ring-Gyro-Fidget (38 mm, Print-in-Place)",
    summary: "Schnell gedruckter 2-Ring-Taschen-Gyro mit griffigem Stern-Medaillon in der Mitte – komplett supportfrei.",
    useCase: "Hosentaschen-Fidget, Testdruck & Büro-Gadget",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "Ø 38 × 11,1 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "gyro_fidget",
      sizeMm: 38,
      ringCount: 2,
      gyroHeightMm: 11,
      gyroClearanceMm: 0.38,
      carryMode: "standalone",
      iconId: "star",
      materials: { bodyHex: "#6366F1", accentHex: "#F8FAFC", holderHex: "#1E293B" },
    },
  },
  {
    templateId: "g3d-pocket-stand-cable",
    slug: "gadget-taschen-handystaender-kabelwickler",
    title: "3D-Taschen-Handyständer & Kabelwickler + Schlüssel-Sleeve",
    summary:
      "Ergonomischer Smartphone-Ständer (65° Blickwinkel, 12 mm Hüllen-Schlitz) mit integrierter Kabel-Kerbe & abziehbarem Schlüsselanhänger-Clip.",
    useCase: "Zug, Schreibtisch, Video-Calls & USB-C-Kabelordnung",
    category: "3D-Körper & Gadgets",
    approximateDimensionsMm: "90,2 × 30 × 16,8 mm (Ständer + Sleeve)",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_GADGET_PARAMS,
      gadgetFamily: "pocket_stand",
      sizeMm: 64,
      slotWidthMm: 12,
      tiltAngleDeg: 65,
      carryMode: "removable_holder",
      monogramText: "FORGE",
      materials: { bodyHex: "#2563EB", accentHex: "#F8FAFC", holderHex: "#18181B" },
    },
  },
  ...takenOverGadgetTemplates(DEFAULT_GADGET_PARAMS),
];

export function normalizeGadgets3dParameters(raw: Record<string, unknown>): Gadgets3dParameters {
  const validFamilies: GadgetFamily[] = ["dice_d6", "chess_piece", "shopping_token", "whistle", "gyro_fidget", "pocket_stand", "coin_slide", "body"];
  const validCarry: GadgetCarryMode[] = ["standalone", "removable_holder", "holder_only"];
  const validChess: ChessPieceRole[] = ["pawn", "rook", "knight", "bishop", "queen", "king"];
  const validCoins: CoinStandard[] = ["eur_1", "eur_2", "eur_50ct"];
  const validWeights: WeightPocketKind[] = ["none", "coin_1ct", "coin_2ct", "m6_nut"];
  const validMats: MaterialId[] = ["PLA", "PETG", "TPU_95A", "ASA"];

  const gadgetFamily = validFamilies.includes(raw.gadgetFamily as GadgetFamily)
    ? (raw.gadgetFamily as GadgetFamily)
    : DEFAULT_GADGET_PARAMS.gadgetFamily;

  // Per-family sensible size bounds (shared with the editor panel)
  const sizeBounds = GADGET_SIZE_BOUNDS[gadgetFamily];

  const ringMm = clampToBounds(raw.ringMm, DEFAULT_GADGET_PARAMS.ringMm, GADGET_PARAMETER_BOUNDS.ringMm);
  const bodyKind = gadgetBody(raw.bodyKind).id as GadgetBodyKind;

  const mRaw = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;
  const rawText = typeof raw.monogramText === "string" ? raw.monogramText.trim().slice(0, 10) : "";

  return {
    printerProfileId: resolvePrinterProfileId(raw.printerProfileId),
    materialId: validMats.includes(raw.materialId as MaterialId) ? (raw.materialId as MaterialId) : "PLA",
    gadgetFamily,
    carryMode: gadgetFamily === "body"
      ? raw.carryMode === "standalone" ? "standalone" : "fixed_ring"
      : validCarry.includes(raw.carryMode as GadgetCarryMode)
      ? (raw.carryMode as GadgetCarryMode)
      : DEFAULT_GADGET_PARAMS.carryMode,
    sizeMm: clampToBounds(raw.sizeMm, sizeBounds.defaultValue, sizeBounds),
    holderClearanceMm: clampToBounds(raw.holderClearanceMm, 0.3, GADGET_PARAMETER_BOUNDS.holderClearanceMm),
    diceStyle: raw.diceStyle === "numerals" ? "numerals" : "pips",
    pipDepthMm: clampToBounds(raw.pipDepthMm, 0.9, GADGET_PARAMETER_BOUNDS.pipDepthMm),
    inlayAccent: raw.inlayAccent !== undefined ? Boolean(raw.inlayAccent) : true,
    chessRole: validChess.includes(raw.chessRole as ChessPieceRole) ? (raw.chessRole as ChessPieceRole) : "knight",
    weightPocket: validWeights.includes(raw.weightPocket as WeightPocketKind) ? (raw.weightPocket as WeightPocketKind) : "none",
    coinStandard: validCoins.includes(raw.coinStandard as CoinStandard) ? (raw.coinStandard as CoinStandard) : "eur_1",
    ringCount: Number(raw.ringCount) === 2 ? 2 : 3,
    gyroHeightMm: clampToBounds(raw.gyroHeightMm, 12, GADGET_PARAMETER_BOUNDS.gyroHeightMm),
    gyroClearanceMm: clampToBounds(raw.gyroClearanceMm, 0.38, GADGET_PARAMETER_BOUNDS.gyroClearanceMm),
    slotWidthMm: clampToBounds(raw.slotWidthMm, 12, GADGET_PARAMETER_BOUNDS.slotWidthMm),
    tiltAngleDeg: clampToBounds(raw.tiltAngleDeg, 65, GADGET_PARAMETER_BOUNDS.tiltAngleDeg),
    whistleWidthMm: clampToBounds(raw.whistleWidthMm, 18, GADGET_PARAMETER_BOUNDS.whistleWidthMm),
    coinDiameterMm: clampToBounds(raw.coinDiameterMm, 23.25, GADGET_PARAMETER_BOUNDS.coinDiameterMm),
    coinThicknessMm: clampToBounds(raw.coinThicknessMm, 2.33, GADGET_PARAMETER_BOUNDS.coinThicknessMm),
    coinSideClearanceMm: clampToBounds(raw.coinSideClearanceMm, 0.28, GADGET_PARAMETER_BOUNDS.coinSideClearanceMm),
    coinTopClearanceMm: clampToBounds(raw.coinTopClearanceMm, 0.35, GADGET_PARAMETER_BOUNDS.coinTopClearanceMm),
    slideGrip: typeof raw.slideGrip === "string" && Object.hasOwn(SLIDE_GRIPS, raw.slideGrip) ? (raw.slideGrip as SlideGrip) : "standard",
    ringMm,
    ringLengthMm: Math.max(ringMm, clampToBounds(raw.ringLengthMm, ringMm, GADGET_PARAMETER_BOUNDS.ringLengthMm)),
    bodyKind,
    bodyScalePct: gadgetBody(bodyKind).fixedSize ? 100 : clampToBounds(raw.bodyScalePct, 100, GADGET_PARAMETER_BOUNDS.bodyScalePct),
    iconId: typeof raw.iconId === "string" && raw.iconId.trim() ? raw.iconId.trim() : "star",
    monogramText: rawText,
    materials: {
      bodyHex: normalizeHex(mRaw.bodyHex, DEFAULT_GADGET_PARAMS.materials.bodyHex),
      accentHex: normalizeHex(mRaw.accentHex, DEFAULT_GADGET_PARAMS.materials.accentHex),
      holderHex: normalizeHex(mRaw.holderHex, DEFAULT_GADGET_PARAMS.materials.holderHex),
      detailHex: normalizeHex(mRaw.detailHex, DEFAULT_GADGET_PARAMS.materials.detailHex!),
    },
  };
}

export function validateGadgets3dParameters(raw: Record<string, unknown>): StructuredIssue[] {
  const p = normalizeGadgets3dParameters(raw);
  const issues: StructuredIssue[] = reportClampedParameters(
    raw,
    p,
    { ...GADGET_PARAMETER_BOUNDS, sizeMm: GADGET_SIZE_BOUNDS[p.gadgetFamily] },
    "GADGET.PARAMETER_CLAMPED",
    [
      ...(["shopping_token", "coin_slide", "body"].includes(p.gadgetFamily) ? ["sizeMm"] : []), // set by the coin or the body
      ...(gadgetBody(p.bodyKind).fixedSize || p.gadgetFamily !== "body" ? ["bodyScalePct"] : []),
      "ringLengthMm", // a slot is at least as long as it is wide
    ]
  );

  if (p.gadgetFamily === "chess_piece" && p.weightPocket === "coin_2ct" && p.sizeMm < 23.5) {
    issues.push({
      code: "GADGET.WEIGHT_POCKET_TOO_WIDE",
      severity: "warning",
      fieldPaths: ["/parameters/weightPocket"],
      messageKey: "Für eine 2-Cent-Münze (Ø 18,75 mm) sollte der Figurensockel mindestens 24 mm Durchmesser haben – Tasche wird sonst übersprungen.",
    });
  }
  if (p.gadgetFamily === "chess_piece" && p.weightPocket === "coin_1ct" && p.sizeMm < 20.5) {
    issues.push({
      code: "GADGET.WEIGHT_POCKET_TOO_WIDE",
      severity: "warning",
      fieldPaths: ["/parameters/weightPocket"],
      messageKey: "Für eine 1-Cent-Münze (Ø 16,25 mm) sollte der Figurensockel mindestens 21 mm Durchmesser haben.",
    });
  }
  if (p.gadgetFamily === "gyro_fidget" && p.gyroClearanceMm < 0.33) {
    issues.push({
      code: "GADGET.GYRO_TIGHT_CLEARANCE",
      severity: "warning",
      fieldPaths: ["/parameters/gyroClearanceMm"],
      messageKey: "Unter 0,33 mm Spiel können Print-in-Place-Gyro-Ringe bei unkalibriertem Fluss leicht verkleben (empfohlen: 0,38 mm).",
    });
  }
  if (p.carryMode === "removable_holder" && p.holderClearanceMm < 0.22) {
    issues.push({
      code: "GADGET.HOLDER_TIGHT_FIT",
      severity: "warning",
      fieldPaths: ["/parameters/holderClearanceMm"],
      messageKey: "Unter 0,22 mm Halter-Spiel sitzt der Snap-Fit sehr stramm; für leichtes Herausnehmen empfehlen wir 0,28–0,35 mm.",
    });
  }
  const engravedChars = { shopping_token: 4, coin_slide: 3, whistle: 8, pocket_stand: 8 }[p.gadgetFamily as string];
  if (engravedChars && p.carryMode !== "holder_only") {
    reportMissingGlyphs(issues, p.monogramText.trim().slice(0, engravedChars), "/parameters/monogramText");
  }
  if (p.gadgetFamily === "shopping_token" && p.monogramText.length > 4) {
    issues.push({
      code: "GADGET.TOKEN_TEXT_LONG",
      severity: "warning",
      fieldPaths: ["/parameters/monogramText"],
      messageKey: "Auf Einkaufswagen-Chips sind kurze Monogramme (1–4 Zeichen) am besten lesbar.",
    });
  }
  return issues;
}

/* ----------------------------------------------------------------------------
 * Geometric Primitives & Helpers (100% Manifold, Z=0, Support-free ≤45°)
 * -------------------------------------------------------------------------- */

function roundedRectPoly(w: number, d: number, r: number, segs = 10): Array<[number, number]> {
  const hw = w / 2;
  const hd = d / 2;
  const cr = Math.max(0.2, Math.min(r, hw - 0.1, hd - 0.1));
  const pts: Array<[number, number]> = [];
  const corners: Array<[number, number, number]> = [
    [hw - cr, hd - cr, 0],
    [-hw + cr, hd - cr, Math.PI / 2],
    [-hw + cr, -hd + cr, Math.PI],
    [hw - cr, -hd + cr, (3 * Math.PI) / 2],
  ];
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = start + (i / segs) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * cr, cy + Math.sin(a) * cr]);
    }
  }
  return pts;
}

function revolveLatheProfile(Manifold: any, profile: Array<[number, number]>, segs = 40): any {
  // Close lathe contour cleanly along r = 0 axis (CCW winding: bottom-center -> outer profile going up -> top-center)
  const clean: Array<[number, number]> = [];
  const push = (r: number, z: number) => {
    const rr = Math.max(0, r);
    const prev = clean[clean.length - 1];
    if (prev && Math.hypot(prev[0] - rr, prev[1] - z) < 0.015) return;
    clean.push([rr, z]);
  };
  const firstZ = profile[0]![1];
  const lastZ = profile[profile.length - 1]![1];
  push(0, firstZ);
  for (const [r, z] of profile) push(r, z);
  push(0, lastZ);
  return Manifold.revolve([clean], segs);
}

/** Flat-bottom Z=0 keychain ring tab extending along +Y from yStart */
function buildKeyringTab(Manifold: any, CrossSection: any, yAttach: number, heightMm: number, outerR = 5.4, holeR = 2.9): any {
  const stemCy = yAttach + outerR * 0.72;
  const ring = Manifold.cylinder(heightMm, outerR, outerR, 28, false).translate([0, stemCy, 0]);
  const bridge = Manifold.cube([outerR * 1.9, outerR * 1.35, heightMm], false).translate([-outerR * 0.95, yAttach - 1.2, 0]);
  const hole = Manifold.cylinder(heightMm + 2, holeR, holeR, 24, false).translate([0, stemCy + 0.35, -1]);
  // Soft top chamfer ring around hole is optional; keep clean vertical bore for maximum strength
  void CrossSection;
  return Manifold.union([ring, bridge]).subtract(hole);
}

/* ----------------------------------------------------------------------------
 * Family 1: Real D6 Game Die + Removable Snap-Fit Keychain Cage
 * -------------------------------------------------------------------------- */

const PIP_LAYOUTS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
  5: [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]],
  6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};

function buildDiceD6(Manifold: any, CrossSection: any, p: Gadgets3dParameters): { body: any; accent: any | null; holder: any } {
  const S = p.sizeMm;
  const half = S / 2;

  // Rounded-corner beveled casino die (R = 0.69*S -> 95% flat face, bottom slope 46.4° > 45° support-free!)
  const dieRaw = Manifold.cube([S, S, S], true)
    .intersect(Manifold.sphere(S * 0.69, 36))
    .translate([0, 0, half]);

  let dieBody = dieRaw;
  let accentSolid: any | null = null;

  // Opposite faces ALWAYS sum to 7: +Z=6, -Z=1, -Y=2, +Y=5, +X=3, -X=4
  const faces: Array<{ value: number; normal: [number, number, number]; uAxis: [number, number, number]; vAxis: [number, number, number]; rot: [number, number, number] }> = [
    { value: 6, normal: [0, 0, 1], uAxis: [1, 0, 0], vAxis: [0, 1, 0], rot: [0, 0, 0] },
    { value: 1, normal: [0, 0, -1], uAxis: [1, 0, 0], vAxis: [0, -1, 0], rot: [180, 0, 0] },
    { value: 2, normal: [0, -1, 0], uAxis: [1, 0, 0], vAxis: [0, 0, 1], rot: [90, 0, 0] },
    { value: 5, normal: [0, 1, 0], uAxis: [-1, 0, 0], vAxis: [0, 0, 1], rot: [-90, 0, 0] },
    { value: 3, normal: [1, 0, 0], uAxis: [0, 1, 0], vAxis: [0, 0, 1], rot: [90, 0, 90] },
    { value: 4, normal: [-1, 0, 0], uAxis: [0, -1, 0], vAxis: [0, 0, 1], rot: [90, 0, -90] },
  ];

  if (p.diceStyle === "pips") {
    const pipR = S * 0.105;
    const step = S * 0.245;
    const deepCut = Math.min(p.pipDepthMm + (p.inlayAccent ? 0.35 : 0), S * 0.12);
    const shallowCut = Math.min(p.pipDepthMm * 0.55, deepCut - 0.32);

    const deepSpheres: any[] = [];
    const shallowSpheres: any[] = [];
    const sphTemplate = Manifold.sphere(pipR, 18);

    for (const f of faces) {
      const pts = PIP_LAYOUTS[f.value]!;
      for (const [pu, pv] of pts) {
        const cx = f.uAxis[0] * pu * step + f.vAxis[0] * pv * step;
        const cy = f.uAxis[1] * pu * step + f.vAxis[1] * pv * step;
        const cz = half + f.uAxis[2] * pu * step + f.vAxis[2] * pv * step;

        const dOutDeep = half + pipR - deepCut;
        deepSpheres.push(
          sphTemplate.translate([cx + f.normal[0] * dOutDeep, cy + f.normal[1] * dOutDeep, cz + f.normal[2] * dOutDeep])
        );

        // On bottom face (-Z) when inlayAccent is on, keep inlay flush to Z=0 so nothing floats above the build plate!
        if (p.inlayAccent && f.normal[2] !== -1) {
          const dOutShallow = half + pipR - shallowCut;
          shallowSpheres.push(
            sphTemplate.translate([
              cx + f.normal[0] * dOutShallow,
              cy + f.normal[1] * dOutShallow,
              cz + f.normal[2] * dOutShallow,
            ])
          );
        }
      }
    }

    const deepUnion = Manifold.union(deepSpheres);
    dieBody = dieRaw.subtract(deepUnion);
    if (p.inlayAccent) {
      const rawInlay = dieRaw.intersect(deepUnion);
      accentSolid = shallowSpheres.length > 0 ? rawInlay.subtract(Manifold.union(shallowSpheres)) : rawInlay;
    }
  } else {
    // Numerals 1..6 engraved cleanly onto all 6 faces
    const carveList: any[] = [];
    const fontMm = S * 0.56;
    const depth = Math.min(p.pipDepthMm, 1.1);
    for (const f of faces) {
      const built = buildTextContoursMm(String(f.value), fontMm);
      if (built.polygons.length === 0) continue;
      const bw = built.boundsMm.maxX - built.boundsMm.minX;
      const bh = built.boundsMm.maxY - built.boundsMm.minY;
      const ox = -(built.boundsMm.minX + bw / 2);
      const oy = -(built.boundsMm.minY + bh / 2);
      const centered = built.polygons.map((poly) => poly.map(([x, y]) => [x + ox, y + oy] as [number, number]));
      const glyph = CrossSection.evenOdd(centered)
        .extrude(depth + 0.5)
        .translate([0, 0, half - depth])
        .rotate(f.rot)
        .translate([0, 0, half]);
      carveList.push(glyph);
    }
    if (carveList.length > 0) {
      const cutUnion = Manifold.union(carveList);
      dieBody = dieRaw.subtract(cutUnion);
      if (p.inlayAccent) {
        // Optional flush-recessed color numeral inlays on all faces except bed-facing bottom
        const innerCut = Manifold.cube([S - depth * 1.1, S - depth * 1.1, S - depth * 1.1], true).translate([0, 0, half]);
        const inlays = dieRaw.intersect(cutUnion).subtract(innerCut);
        if (inlays.volume() > 0.1) accentSolid = inlays;
      }
    }
  }

  // Removable Snap-Fit Dice Cage (open viewing windows + flexible click tabs + bottom thumb eject hole + keyring loop!)
  const cl = p.holderClearanceMm;
  const wall = 2.4;
  const innerW = S + 2 * cl;
  const outerW = innerW + 2 * wall;
  const cageH = Math.round((S * 0.78 + wall) * 10) / 10;

  const outerPoly = roundedRectPoly(outerW, outerW, 3.0, 8);
  let cage = new CrossSection([outerPoly]).extrude(cageH);

  // Inner cubic cavity starting at z = wall
  const cavity = Manifold.cube([innerW, innerW, cageH + 2], false).translate([-innerW / 2, -innerW / 2, wall]);
  cage = cage.subtract(cavity);

  // Bottom thumb push-out hole so user can pop the die straight out in 1 second!
  const ejectHole = Manifold.cylinder(wall + 2, S * 0.28, S * 0.28, 28, false).translate([0, 0, -1]);
  cage = cage.subtract(ejectHole);

  // Front & back (-Y / +Y) arched viewing windows showing dice pips clearly
  const winW = innerW * 0.58;
  const winZ0 = wall + 1.8;
  const winCutY = Manifold.cube([winW, outerW + 4, cageH + 2], false).translate([-winW / 2, -outerW / 2 - 2, winZ0]);
  cage = cage.subtract(winCutY);

  // Left & right (-X / +X) spring flex slots on sides of retention tabs so PLA/PETG flexes smoothly
  const tabW = innerW * 0.44;
  const slotW = 1.25;
  const slotH = cageH - wall - 1.2;
  const flexSlots = [
    Manifold.cube([outerW + 4, slotW, slotH + 2], false).translate([-outerW / 2 - 2, tabW / 2, wall + 1.2]),
    Manifold.cube([outerW + 4, slotW, slotH + 2], false).translate([-outerW / 2 - 2, -tabW / 2 - slotW, wall + 1.2]),
  ];
  cage = cage.subtract(Manifold.union(flexSlots));

  // Subtle 45°-ramped inward snap-retention bumps on the two spring tabs (±X) gripping above the die's equator
  const bumpDepth = 0.48;
  const bumpProfile: Array<[number, number]> = [
    [0, 0],
    [bumpDepth, bumpDepth],
    [bumpDepth, bumpDepth + 0.7],
    [0, bumpDepth * 2 + 0.7],
  ];
  const bumpZ = cageH - (bumpDepth * 2 + 0.9);
  const leftBump = new CrossSection([bumpProfile])
    .extrude(tabW - 0.6)
    .rotate([90, 0, 0])
    .translate([-innerW / 2 - 0.05, (tabW - 0.6) / 2, bumpZ]);
  const rightBump = leftBump.mirror([1, 0, 0]);
  cage = Manifold.union([cage, leftBump, rightBump]);

  // Flat-bottom keyring loop tab on +Y side
  const loopH = Math.min(7.2, cageH * 0.48);
  const loop = buildKeyringTab(Manifold, CrossSection, outerW / 2, loopH, 5.4, 2.9);
  const holder = Manifold.union([cage, loop]);

  return { body: dieBody, accent: accentSolid, holder };
}

/* ----------------------------------------------------------------------------
 * Family 2: Authentic Staunton 3D Chess Pieces (all 6) + Removable Base Caddy
 * -------------------------------------------------------------------------- */

function buildChessPiece(Manifold: any, CrossSection: any, p: Gadgets3dParameters): { body: any; holder: any } {
  const baseD = p.sizeMm;
  const s = baseD / 24;
  const R = baseD / 2;

  // Common support-free Staunton tournament pedestal (all outward flares ≤ 45°)
  const plinth: Array<[number, number]> = [
    [R, 0],
    [R, 2.2 * s],
    [R * 0.92, 3.2 * s],
    [R * 0.92, 4.2 * s],
    [R * 0.76, 6.2 * s],
    [R * 0.66, 8.2 * s],
  ];

  let piece: any;

  if (p.chessRole === "pawn") {
    const profile: Array<[number, number]> = [
      ...plinth,
      [R * 0.54, 13.5 * s],
      [R * 0.42, 21.5 * s],
      [R * 0.36, 24.5 * s],
      // Collar ring (45° flare)
      [R * 0.56, 26.9 * s],
      [R * 0.56, 28.0 * s],
      [R * 0.34, 29.5 * s],
      // Neck taper into spherical head (45° flare)
      [R * 0.48, 31.2 * s],
    ];
    const stem = revolveLatheProfile(Manifold, profile, 40);
    const headR = R * 0.54;
    const head = Manifold.sphere(headR, 32).translate([0, 0, 31.2 * s + headR * 0.78]);
    piece = Manifold.union([stem, head]);
  } else if (p.chessRole === "rook") {
    const profile: Array<[number, number]> = [
      ...plinth,
      [R * 0.58, 14 * s],
      [R * 0.5, 29 * s],
      // Flared turret neck (42°)
      [R * 0.7, 31.8 * s],
      [R * 0.74, 33.5 * s],
      [R * 0.74, 44.5 * s],
      [R * 0.48, 44.5 * s],
      [R * 0.48, 39.2 * s],
    ];
    let rook = revolveLatheProfile(Manifold, profile, 44);
    // Carve 6 crisp battlement crenellations (3 cuts at 0°, 60°, 120°)
    const slotW = 3.2 * s;
    const slotDepth = 5.0 * s;
    const cuts = [0, 60, 120].map((deg) =>
      Manifold.cube([baseD * 1.4, slotW, slotDepth + 2], true)
        .rotate([0, 0, deg])
        .translate([0, 0, 44.5 * s - slotDepth / 2 + 1])
    );
    piece = rook.subtract(Manifold.union(cuts));
  } else if (p.chessRole === "bishop") {
    const profile: Array<[number, number]> = [
      ...plinth,
      [R * 0.54, 15 * s],
      [R * 0.4, 29 * s],
      [R * 0.36, 31.5 * s],
      // Collar
      [R * 0.58, 34.2 * s],
      [R * 0.58, 35.4 * s],
      [R * 0.36, 37.0 * s],
      // Mitre helmet (42° flare -> graceful pointed dome)
      [R * 0.56, 39.6 * s],
      [R * 0.62, 43.2 * s],
      [R * 0.55, 47.0 * s],
      [R * 0.36, 50.6 * s],
      [R * 0.16, 52.6 * s],
    ];
    let bishop = revolveLatheProfile(Manifold, profile, 40);
    // Royal finial sphere on top
    const finial = Manifold.sphere(2.2 * s, 22).translate([0, 0, 53.8 * s]);
    bishop = Manifold.union([bishop, finial]);
    // Classic 45° diagonal mitre cleft cut (prints completely support-free!)
    const cleft = Manifold.cube([baseD, 2.2 * s, 10 * s], true)
      .rotate([0, 42, 0])
      .translate([R * 0.38, 0, 45.2 * s]);
    piece = bishop.subtract(cleft);
  } else if (p.chessRole === "queen") {
    const profile: Array<[number, number]> = [
      ...plinth,
      [R * 0.56, 16 * s],
      [R * 0.42, 34 * s],
      [R * 0.38, 37 * s],
      // Double collar
      [R * 0.62, 40 * s],
      [R * 0.62, 41.2 * s],
      [R * 0.42, 42.8 * s],
      [R * 0.54, 44.5 * s],
      [R * 0.44, 46.2 * s],
      // Flared coronet crown (42°)
      [R * 0.72, 50.2 * s],
      [R * 0.76, 54.5 * s],
      [R * 0.52, 54.5 * s],
      [R * 0.46, 51.0 * s],
      [R * 0.28, 53.8 * s],
    ];
    let queen = revolveLatheProfile(Manifold, profile, 44);
    // 8 scalloped crown notches around the coronet rim
    const notch = Manifold.cylinder(baseD, 1.9 * s, 1.9 * s, 14, true).rotate([90, 0, 0]);
    const notches = [0, 45, 90, 135].map((deg) => notch.rotate([0, 0, deg]).translate([0, 0, 54.6 * s]));
    queen = queen.subtract(Manifold.union(notches));
    const orb = Manifold.sphere(2.8 * s, 24).translate([0, 0, 56.2 * s]);
    // The notches hollow the crown centre down to ~52.7·s, below the orb (53.4·s): a short stem carries the orb (G4)
    const orbStem = Manifold.cylinder(4.0 * s, 1.3 * s, 1.3 * s, 16).translate([0, 0, 52.2 * s]);
    piece = Manifold.union([queen, orbStem, orb]);
  } else if (p.chessRole === "king") {
    const profile: Array<[number, number]> = [
      ...plinth,
      [R * 0.58, 17 * s],
      [R * 0.44, 38 * s],
      [R * 0.4, 41 * s],
      // Regal double collar
      [R * 0.66, 44.2 * s],
      [R * 0.66, 45.6 * s],
      [R * 0.44, 47.4 * s],
      [R * 0.56, 49.0 * s],
      [R * 0.46, 50.6 * s],
      // Imperial flared crown (≤43°)
      [R * 0.72, 54.2 * s],
      [R * 0.74, 57.6 * s],
      [R * 0.54, 59.8 * s],
      [R * 0.28, 60.4 * s],
    ];
    const kingBase = revolveLatheProfile(Manifold, profile, 44);
    // Support-free 3D Latin Cross with 45° under-arm gusset (zero overhangs!)
    const cw = 2.6 * s;
    const crossVert = Manifold.cube([cw, cw, 11.2 * s], false).translate([-cw / 2, -cw / 2, 58.5 * s]);
    const crossArmProfile: Array<[number, number]> = [
      [-cw / 2, 62.0 * s],
      [cw / 2, 62.0 * s],
      [4.2 * s, 64.9 * s],
      [4.2 * s, 66.8 * s],
      [-4.2 * s, 66.8 * s],
      [-4.2 * s, 64.9 * s],
    ];
    const crossArm = new CrossSection([crossArmProfile])
      .extrude(cw)
      .rotate([90, 0, 0])
      .translate([0, cw / 2, 0]);
    piece = Manifold.union([kingBase, crossVert, crossArm]);
  } else {
    // Sculpted 3D Staunton Knight (revolved plinth + multi-layered contoured horse head, chin angle ≥45° support-free!)
    const pedProfile: Array<[number, number]> = [
      ...plinth,
      [R * 0.66, 11.2 * s],
      [R * 0.6, 14.5 * s],
      [R * 0.54, 17.5 * s],
    ];
    const pedestal = revolveLatheProfile(Manifold, pedProfile, 40);

    // Horse silhouette in XZ plane (X = forward nose to +X, mane at -X; Z = height). Every overhang ≤ 45°!
    const horseOutline: Array<[number, number]> = [
      [-6.8 * s, 14.2 * s], // back of neck base
      [5.4 * s, 14.2 * s],  // chest base
      [6.4 * s, 20.0 * s],  // proud arched chest
      [4.4 * s, 25.5 * s],  // throat hollow
      [9.4 * s, 30.8 * s],  // 45° upward chin line (100% support-free!)
      [10.2 * s, 33.4 * s], // muzzle tip
      [8.6 * s, 36.2 * s],  // nose bridge
      [4.2 * s, 40.4 * s],  // forehead
      [3.6 * s, 45.2 * s],  // front ear peak
      [1.2 * s, 42.4 * s],  // between ears
      [-0.8 * s, 45.6 * s], // rear ear peak
      [-3.4 * s, 42.6 * s], // poll / crest top
      [-7.2 * s, 36.8 * s], // upper mane curve
      [-8.8 * s, 29.0 * s], // mid mane arch
      [-8.2 * s, 20.5 * s], // lower mane sweep
    ];
    // Sculpt 3 stepped cheek/mane widths for genuine 3D horse volume (not a flat cutout!)
    const coreHead = new CrossSection([horseOutline]).extrude(11.4 * s).rotate([90, 0, 0]).translate([0, 5.7 * s, 0]);
    const maneCrest = new CrossSection([horseOutline])
      .offset(-0.8 * s)
      .extrude(13.6 * s)
      .rotate([90, 0, 0])
      .translate([0, 6.8 * s, 0]);
    // Tapered inner muzzle & jaw bevel via intersecting with gentle elliptical barrel
    const snoutScale = Manifold.cylinder(36 * s, R * 0.92, R * 0.86, 28, false).translate([0.6 * s, 0, 14 * s]);
    const sculptedHead = Manifold.union([coreHead, maneCrest]).intersect(snoutScale);

    // Subtle sculpted eye dimples on both sides of the horse head
    const eyeL = Manifold.sphere(1.25 * s, 14).translate([4.4 * s, 5.8 * s, 36.8 * s]);
    const eyeR = Manifold.sphere(1.25 * s, 14).translate([4.4 * s, -5.8 * s, 36.8 * s]);
    piece = Manifold.union([pedestal, sculptedHead]).subtract(Manifold.union([eyeL, eyeR]));
  }

  // Optional underside tournament weight pocket (with 45° conical bridge-free ceiling!)
  if (p.weightPocket !== "none") {
    let pocketR = 0;
    let pocketH = 0;
    let pocketSides = 32;
    if (p.weightPocket === "coin_1ct" && baseD >= 20.5) {
      pocketR = 8.35; // Ø 16.7 mm for 16.25 mm coin
      pocketH = 2.0;
    } else if (p.weightPocket === "coin_2ct" && baseD >= 23.5) {
      pocketR = 9.6; // Ø 19.2 mm for 18.75 mm coin
      pocketH = 2.0;
    } else if (p.weightPocket === "m6_nut" && baseD >= 18) {
      pocketR = 6.0; // AF 10.4 mm hex
      pocketH = 5.2;
      pocketSides = 6;
    }
    if (pocketR > 0) {
      const cyl = Manifold.cylinder(pocketH + 0.5, pocketR, pocketR, pocketSides, false).translate([0, 0, -0.5]);
      const roof = Manifold.cylinder(pocketR * 0.55, pocketR, 0.2, pocketSides, false).translate([0, 0, pocketH]);
      piece = piece.subtract(Manifold.union([cyl, roof]));
    }
  }

  // Removable Keychain Base Caddy (3-prong spring-clip socket gripping the Staunton plinth bevel + thumb eject hole!)
  const cl = p.holderClearanceMm;
  const wall = 2.4;
  const innerR = R + cl;
  const outerR = innerR + wall;
  const caddyH = Math.max(7.2, 8.2 * s);

  let caddy = Manifold.cylinder(caddyH, outerR, outerR, 40, false);
  const socketCut = Manifold.cylinder(caddyH + 2, innerR, innerR, 40, false).translate([0, 0, wall]);
  const ejectHole = Manifold.cylinder(wall + 2, R * 0.52, R * 0.52, 28, false).translate([0, 0, -1]);
  caddy = caddy.subtract(Manifold.union([socketCut, ejectHole]));

  // 3 flex relief slots at 30°, 150°, 270° (keeping +Y at 90° solid for the keyring tab!)
  const flexCuts = [30, 150, 270].map((deg) =>
    Manifold.cube([outerR + 4, 2.2, caddyH + 2], false)
      .translate([0, -1.1, wall + 1.0])
      .rotate([0, 0, deg])
  );
  caddy = caddy.subtract(Manifold.union(flexCuts));

  // Subtle inward 45° snap-retention lip around the upper socket rim (clicks over the plinth bevel!)
  const lipH = 1.6;
  const lipIn = 0.45;
  const lipProfile: Array<[number, number]> = [
    [innerR + 0.4, caddyH - lipH],
    [innerR - lipIn, caddyH - lipH * 0.55],
    [innerR - lipIn, caddyH - lipH * 0.3],
    [innerR + 0.4, caddyH],
  ];
  const snapRing = Manifold.revolve([lipProfile], 40).subtract(Manifold.union(flexCuts));
  const loop = buildKeyringTab(Manifold, CrossSection, outerR - 0.5, Math.min(6.4, caddyH * 0.72), 5.2, 2.8);
  const holder = Manifold.union([caddy, snapRing, loop]);

  return { body: piece, holder };
}

/* ----------------------------------------------------------------------------
 * Family 3: Exact-Spec Shopping Cart Token + Quick-Release C-Clip Caddy
 * -------------------------------------------------------------------------- */

const COIN_SPECS: Record<CoinStandard, { d: number; h: number; label: string }> = {
  eur_1: { d: 23.25, h: 2.33, label: "1 €" },
  eur_2: { d: 25.75, h: 2.2, label: "2 €" },
  eur_50ct: { d: 24.25, h: 2.38, label: "0,50 €" },
};

function buildShoppingToken(
  Manifold: any,
  CrossSection: any,
  p: Gadgets3dParameters
): { body: any; accent: any | null; holder: any } {
  const spec = COIN_SPECS[p.coinStandard];
  const R = spec.d / 2;
  const H = spec.h;

  // Slightly beveled coin disc (stays strictly within official coin dimensions!)
  const coinProfile: Array<[number, number]> = [
    [R - 0.22, 0],
    [R, 0.22],
    [R, H - 0.22],
    [R - 0.22, H],
  ];
  let coin = revolveLatheProfile(Manifold, coinProfile, 48);

  // Subtle perimeter recessed inner ring so raised rim mimics real European coin feel
  const recessD = 0.42;
  const ringGroove = Manifold.cylinder(recessD + 0.2, R - 1.35, R - 1.35, 44, false)
    .subtract(Manifold.cylinder(recessD + 0.4, R - 2.25, R - 2.25, 44, false).translate([0, 0, -0.1]))
    .translate([0, 0, H - recessD]);
  coin = coin.subtract(ringGroove);

  // Center motif: either monogram text or curated CC0 icon (flush multicolor inlay or recessed!)
  let motifPolys: Array<Array<[number, number]>> = [];
  if (p.monogramText.trim()) {
    const txt = p.monogramText.trim().slice(0, 4);
    const fontMm = txt.length <= 2 ? 9.5 : txt.length === 3 ? 7.2 : 5.8;
    const built = buildTextContoursMm(txt, fontMm);
    if (built.polygons.length > 0) {
      const bw = built.boundsMm.maxX - built.boundsMm.minX;
      const bh = built.boundsMm.maxY - built.boundsMm.minY;
      const ox = -(built.boundsMm.minX + bw / 2);
      const oy = -(built.boundsMm.minY + bh / 2);
      motifPolys = built.polygons.map((poly) => poly.map(([x, y]) => [x + ox, y + oy] as [number, number]));
    }
  } else if (p.iconId && p.iconId !== "none") {
    const icon = getCuratedVectorIcon(p.iconId);
    if (icon) motifPolys = scaleIconPolygonsMm(icon, (R - 3.6) * 1.45);
  }

  let accentSolid: any | null = null;
  if (motifPolys.length > 0) {
    const inlayDepth = 0.55;
    const motifSolid = CrossSection.evenOdd(motifPolys).extrude(inlayDepth + 0.05).translate([0, 0, H - inlayDepth]);
    const motifClean = motifSolid.intersect(Manifold.cylinder(H, R - 2.6, R - 2.6, 36, false));
    coin = coin.subtract(motifClean);
    if (p.inlayAccent) {
      accentSolid = motifClean;
    }
  }

  // Quick-Release Horseshoe C-Clip Caddy (snaps coin securely, pops out with one thumb push!)
  const cl = p.holderClearanceMm;
  const innerR = R + cl;
  const wall = 2.5;
  const outerR = innerR + wall;
  const floorH = 1.25;
  const slotH = H + 0.35;
  const lipH = 1.15;
  const totalH = floorH + slotH + lipH;

  let caddy = Manifold.cylinder(totalH, outerR, outerR, 44, false);
  // Inner coin pocket
  const pocket = Manifold.cylinder(slotH, innerR, innerR, 44, false).translate([0, 0, floorH]);
  // Upper viewing/retention window (leaves 1.4 mm retention lip overlapping the coin rim!)
  const topOpen = Manifold.cylinder(lipH + 1, innerR - 1.35, innerR - 1.35, 40, false).translate([0, 0, floorH + slotH - 0.1]);
  // Bottom thumb push-out cutout
  const thumbCut = Manifold.cylinder(floorH + 1, innerR - 2.8, innerR - 2.8, 36, false).translate([0, 0, -0.5]);
  // Front (-Y) snap-out mouth (width = 0.84 * coinD so coin clicks cleanly past the two rounded spring tips!)
  const mouthW = spec.d * 0.84;
  const frontMouth = Manifold.cube([mouthW, outerR + 4, totalH + 2], false).translate([-mouthW / 2, -outerR - 2, -1]);
  caddy = caddy.subtract(Manifold.union([pocket, topOpen, thumbCut, frontMouth]));
  // Smooth rounded bullnose caps on the two C-clip spring tips for ergonomic thumb click-in/out
  const tipX = mouthW / 2 + wall * 0.48;
  const tipY = -Math.sqrt(Math.max(1, (innerR + wall * 0.5) ** 2 - tipX ** 2));
  const tipL = Manifold.cylinder(totalH, wall * 0.52, wall * 0.52, 20, false).translate([-tipX, tipY, 0]);
  const tipR = Manifold.cylinder(totalH, wall * 0.52, wall * 0.52, 20, false).translate([tipX, tipY, 0]);
  const loop = buildKeyringTab(Manifold, CrossSection, outerR - 0.5, totalH, 5.2, 2.8);
  const holder = Manifold.union([caddy, tipL, tipR, loop]);

  return { body: coin, accent: accentSolid, holder };
}

/* ----------------------------------------------------------------------------
 * Family 4: Real Working Pea-less 3D Acoustic Whistle + Snap-On Clip Holster
 * -------------------------------------------------------------------------- */

function buildWhistle(Manifold: any, CrossSection: any, p: Gadgets3dParameters): { body: any; holder: any } {
  // Prints flat on its side on Z = 0 -> internal windway & chamber are vertical walls, 100% support-free!
  const L = p.sizeMm;
  const W = p.whistleWidthMm;
  const wall = 2.0;

  const chR = Math.min(11.5, Math.max(8.5, L * 0.21));
  const chX = L * 0.26;
  const chY = 0;
  const mpX0 = -L * 0.48;
  const mpHalfY = 4.4;

  // Outer silhouette: acoustic barrel unioned with smooth tapered mouthpiece
  const barrel = Manifold.cylinder(W, chR, chR, 36, false).translate([chX, chY, 0]);
  const bodyPoly: Array<[number, number]> = [
    [mpX0, -mpHalfY],
    [chX, -chR],
    [chX, chR],
    [mpX0, mpHalfY],
  ];
  let whistle = Manifold.union([barrel, new CrossSection([bodyPoly]).extrude(W)]);

  // Soft rear lanyard ear only when standalone (in removable_holder mode, the holster carries the keyring!)
  if (p.carryMode === "standalone") {
    const ear = Manifold.cylinder(W, 4.4, 4.4, 24, false).translate([chX + chR + 1.8, 0, 0]);
    const earBridge = Manifold.cube([5.5, 8.2, W], false).translate([chX + chR - 2.0, -4.1, 0]);
    const earHole = Manifold.cylinder(W + 2, 2.3, 2.3, 20, false).translate([chX + chR + 1.8, 0, -1]);
    whistle = Manifold.union([whistle, ear, earBridge]).subtract(earHole);
  }

  // Acoustic interior cavities (strictly z = wall .. W - wall so both side walls are sealed!)
  const innerZ0 = wall;
  const innerH = W - 2 * wall;
  const inR = chR - wall;

  // 1) Cylindrical acoustic resonance chamber
  const chamber = Manifold.cylinder(innerH, inR, inR, 36, false).translate([chX, chY, innerZ0]);

  // 2) Precision straight air windway channel (1.9 mm tall, aligned near -Y front edge -> aimed at 45° labium!)
  const windwayY0 = -mpHalfY + wall;
  const windwayLen = chX - inR + 2.8 - mpX0;
  const windway = Manifold.cube([windwayLen + 2, 1.9, innerH], false).translate([mpX0 - 1.5, windwayY0, innerZ0]);

  // 3) Fipple exhaust window opening cleanly forward (-Y) with sharp 45° labium splitting edge!
  const winX0 = chX - inR * 0.65;
  const winW = 4.6;
  const fipplePoly: Array<[number, number]> = [
    [winX0 - 0.5, -(chR + 4)],
    [winX0 + winW + 3.2, -(chR + 4)],   // 45° sloped labium ramp
    [winX0 + winW, windwayY0 + 1.7],     // sharp labium tip meets chamber edge!
    [winX0, windwayY0 + 1.7],
  ];
  const fippleCut = new CrossSection([fipplePoly]).extrude(innerH).translate([0, 0, innerZ0]);

  whistle = whistle.subtract(Manifold.union([chamber, windway, fippleCut]));

  // Optional engraved monogram on the top flat face (Z = W, shallow 0.45 mm -> never pierces 2.0 mm wall!)
  if (p.monogramText.trim()) {
    const built = buildTextContoursMm(p.monogramText.trim().slice(0, 8), 5.6);
    if (built.polygons.length > 0) {
      const bw = built.boundsMm.maxX - built.boundsMm.minX;
      const bh = built.boundsMm.maxY - built.boundsMm.minY;
      const ox = chX - (built.boundsMm.minX + bw / 2);
      const oy = -(built.boundsMm.minY + bh / 2);
      const centered = built.polygons.map((poly) => poly.map(([x, y]) => [x + ox, y + oy] as [number, number]));
      const engrave = CrossSection.evenOdd(centered).extrude(0.8).translate([0, 0, W - 0.45]);
      whistle = whistle.subtract(engrave);
    }
  }

  // Removable Snap-On Keychain Holster Clip (slips over the mouthpiece cleanly and pops off instantly!)
  const cl = p.holderClearanceMm;
  const hWall = 2.2;
  const clipLen = 16;
  const clipInW = W + 2 * cl;
  const clipInH = mpHalfY * 2 + 2 * cl + 1.2;
  const clipOutX = clipLen;
  const clipOutY = clipInH + 2 * hWall;
  const clipOutZ = clipInW + hWall; // open on top +Z so whistle slides in easily & stays flat on Z=0!

  let holster = new CrossSection([roundedRectPoly(clipOutX, clipOutY, 2.2, 8)]).extrude(clipOutZ);
  // Inner cradle channel matching mouthpiece cross-section
  const cradleCut = Manifold.cube([clipOutX + 2, clipInH, clipInW + 2], false).translate([
    -clipOutX / 2 - 1,
    -clipInH / 2,
    hWall,
  ]);
  // Front retention notch & snap flex window
  const frontOpen = Manifold.cube([clipOutX * 0.52, clipOutY + 2, clipInW - 2.2], false).translate([
    -clipOutX * 0.26,
    -clipOutY / 2 - 1,
    hWall + 1.4,
  ]);
  holster = holster.subtract(Manifold.union([cradleCut, frontOpen]));
  const loop = buildKeyringTab(Manifold, CrossSection, clipOutY / 2 - 0.4, Math.min(7.0, clipOutZ * 0.55), 5.2, 2.8);
  const holder = Manifold.union([holster, loop]);

  return { body: whistle, holder };
}

/* ----------------------------------------------------------------------------
 * Family 5: Print-in-Place 3D Concentric Gyro Fidget + Removable C-Clip Caddy
 * -------------------------------------------------------------------------- */

function buildGyroFidget(
  Manifold: any,
  CrossSection: any,
  p: Gadgets3dParameters
): { body: any; accent: any | null; holder: any } {
  const outerR = p.sizeMm / 2;
  const H = p.gyroHeightMm;
  const cl = p.gyroClearanceMm;
  const rings = p.ringCount;
  const bulge = Math.min(1.25, H * 0.105); // spherical bearing interlock > clearance so rings never separate!
  const steps = 12;

  // Compute balanced ring wall thickness (>= 2.2 mm) + generous center hub medallion
  const minHubR = Math.max(5.2, outerR * 0.34);
  const avail = outerR - minHubR - rings * cl;
  const wallT = Math.max(2.2, avail / rings);
  const hubR = Math.max(4.5, outerR - rings * (wallT + cl));

  const barrelWallCurve = (rBase: number, dir: 1 | -1): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const z = t * H;
      const u = (t - 0.5) * 2; // -1..1
      const offset = bulge * (1 - u * u);
      pts.push([Math.max(0.3, rBase + offset), z]);
    }
    return dir === 1 ? pts : pts.reverse();
  };

  const parts: any[] = [];
  for (let i = 0; i < rings; i++) {
    const rOut = outerR - i * (wallT + cl) - bulge;
    const rIn = rOut - wallT;
    const outerSide = barrelWallCurve(rOut, 1);
    const innerSide = barrelWallCurve(rIn, -1);
    const ringPoly = [...outerSide, ...innerSide];
    parts.push(Manifold.revolve([ringPoly], 48));
  }

  // Center medallion hub with matching barrel outer rim so it swivels inside the innermost ring!
  const hubOuterBase = hubR - bulge;
  const hubProfile = barrelWallCurve(hubOuterBase, 1);
  let centerHub = revolveLatheProfile(Manifold, hubProfile, 44);

  // Subtle finger dimple or curated CC0 icon on top face of center hub
  let accentSolid: any | null = null;
  if (p.iconId && p.iconId !== "none") {
    const icon = getCuratedVectorIcon(p.iconId);
    if (icon) {
      const iconPolys = scaleIconPolygonsMm(icon, Math.max(5.5, hubOuterBase * 1.25));
      if (iconPolys.length > 0) {
        const iconSolid = new CrossSection(iconPolys).extrude(0.65).translate([0, 0, H - 0.6]);
        const iconClean = iconSolid.intersect(Manifold.cylinder(H + 1, hubOuterBase - 0.6, hubOuterBase - 0.6, 36, false));
        centerHub = centerHub.subtract(iconClean);
        if (p.inlayAccent) accentSolid = iconClean;
      }
    }
  }
  parts.push(centerHub);
  const gyroBody = Manifold.union(parts);

  // Removable Outer C-Clip Keychain Cradle (hugs the outermost gyro barrel with 225° snap wrap!)
  const hCl = p.holderClearanceMm;
  const clipInR = outerR + hCl;
  const clipWall = 2.6;
  const clipOutR = clipInR + clipWall;
  const clipH = Math.min(H, 10.5);

  let clip = Manifold.cylinder(clipH, clipOutR, clipOutR, 44, false);
  const bore = Manifold.cylinder(clipH + 2, clipInR, clipInR, 44, false).translate([0, 0, -1]);
  // Front (-Y) snap-entry opening (width = 1.62 * outerR -> snaps cleanly over outer ring!)
  const openW = outerR * 1.66;
  const openCut = Manifold.cube([openW, clipOutR + 4, clipH + 2], false).translate([-openW / 2, -clipOutR - 2, -1]);
  clip = clip.subtract(Manifold.union([bore, openCut]));
  // Rounded ergonomic tips on both C-clip arms
  const tipX = openW / 2 + clipWall * 0.45;
  const tipY = -Math.sqrt(Math.max(1, (clipInR + clipWall * 0.5) ** 2 - tipX ** 2));
  const tipL = Manifold.cylinder(clipH, clipWall * 0.52, clipWall * 0.52, 20, false).translate([-tipX, tipY, 0]);
  const tipR = Manifold.cylinder(clipH, clipWall * 0.52, clipWall * 0.52, 20, false).translate([tipX, tipY, 0]);
  const loop = buildKeyringTab(Manifold, CrossSection, clipOutR - 0.5, Math.min(7.0, clipH * 0.7), 5.4, 2.9);
  const holder = Manifold.union([clip, tipL, tipR, loop]);

  return { body: gyroBody, accent: accentSolid, holder };
}

/* ----------------------------------------------------------------------------
 * Family 6: 3D Pocket Smartphone Stand & Cable Winder + Removable Keychain Sleeve
 * -------------------------------------------------------------------------- */

function buildPocketStand(Manifold: any, CrossSection: any, p: Gadgets3dParameters): { body: any; holder: any } {
  // Prints flat on its side on Z = 0 -> 100% support-free!
  const L = p.sizeMm;
  const W = 14.0;
  const slotW = p.slotWidthMm;
  const tiltRad = (p.tiltAngleDeg * Math.PI) / 180;
  const dx = Math.cos(tiltRad);
  const dy = Math.sin(tiltRad);

  // Sculpted ergonomic stand silhouette in XY (base along y = 0, tall backrest at +X, front cradle at -X)
  const backH = 30;
  const frontLipH = 12.5;
  const grooveY = 6.2;
  const grooveFrontX = -L * 0.24;
  const grooveBackX = grooveFrontX + slotW / dy;
  // The rear shoulder must stay behind the backrest front face (spine >= 6 mm); for short stands or flat tilt angles
  // L·0.16 alone lies in front of it, the outline crosses itself and leaves a loose sliver (G11)
  const shoulderY = 26.5;
  const shoulderX = Math.max(L * 0.16, grooveBackX + dx * (shoulderY - grooveY) + 6.0);

  const profile: Array<[number, number]> = [
    [-L * 0.44, 0],                                        // front bottom toe
    [L * 0.48, 0],                                         // rear tail bottom
    [L * 0.48, 9.5],                                       // rear tail grip end (fits removable sleeve!)
    [L * 0.26, 12.5],                                      // rear cable wrap saddle start
    [shoulderX, shoulderY],                                // rear shoulder curve
    [grooveBackX + dx * (backH - grooveY) + 5.8, backH],   // backrest top rear
    [grooveBackX + dx * (backH - grooveY), backH],         // backrest top face
    [grooveBackX, grooveY],                                // phone slot back floor
    [grooveFrontX, grooveY],                               // phone slot front floor
    [grooveFrontX - dx * (frontLipH - grooveY) * 0.35, frontLipH], // front retention lip top
    [-L * 0.44, frontLipH - 2.2],                          // front lip bevel
  ];

  let stand = new CrossSection([profile]).extrude(W);

  // Cable-winder smooth wrap notch on the rear tail saddle (keeps backrest spine ≥ 6 mm rock-solid!)
  const cableNotch = Manifold.cylinder(W + 2, 3.2, 3.2, 24, false).translate([L * 0.34, 11.4, -1]);
  stand = stand.subtract(cableNotch);

  // Optional crisp engraved text on the flat top side (Z = W)
  if (p.monogramText.trim()) {
    const built = buildTextContoursMm(p.monogramText.trim().slice(0, 8), 5.2);
    if (built.polygons.length > 0) {
      const bw = built.boundsMm.maxX - built.boundsMm.minX;
      const bh = built.boundsMm.maxY - built.boundsMm.minY;
      const ox = L * 0.06 - (built.boundsMm.minX + bw / 2);
      const oy = 3.2 - (built.boundsMm.minY + bh / 2);
      const centered = built.polygons.map((poly) => poly.map(([x, y]) => [x + ox, y + oy] as [number, number]));
      const engrave = CrossSection.evenOdd(centered).extrude(0.8).translate([0, 0, W - 0.45]);
      stand = stand.subtract(engrave);
    }
  }

  // Removable Keychain Tail Sleeve (slides firmly over the 9.5 × 14 mm rear tail handle!)
  const cl = p.holderClearanceMm;
  const sWall = 2.2;
  const sleeveLen = 15.0;
  const tailY = 9.5 + 2 * cl;
  const tailZ = W + 2 * cl;
  const outY = tailY + 2 * sWall;
  const outZ = tailZ + sWall;

  let sleeve = new CrossSection([roundedRectPoly(sleeveLen, outY, 2.2, 8)]).extrude(outZ);
  const tailCavity = Manifold.cube([sleeveLen + 2, tailY, tailZ + 2], false).translate([
    -sleeveLen / 2 - 1,
    -tailY / 2,
    sWall,
  ]);
  // End-stop back cap on +X side of sleeve + inline keyring tab along +X for clean pull-off axis!
  const backCap = Manifold.cube([sWall, outY, outZ], false).translate([sleeveLen / 2 - sWall, -outY / 2, 0]);
  sleeve = Manifold.union([sleeve.subtract(tailCavity), backCap]);
  const loop = buildKeyringTab(Manifold, CrossSection, sleeveLen / 2 - 0.6, Math.min(7.2, outZ * 0.55), 5.2, 2.8).rotate([0, 0, -90]);
  const holder = Manifold.union([sleeve, loop]);

  return { body: stand, holder };
}

/* ----------------------------------------------------------------------------
 * Main Geometry Executor
 * -------------------------------------------------------------------------- */

async function executeGadgets3dGeometry(request: GeometryRequest): Promise<GeometryResult> {
  return withManifoldScope((wasm) => withTextFont(request.parameters?.textFontId, () => executeGadgets3dGeometrySync(request, wasm)));
}

function executeGadgets3dGeometrySync(request: GeometryRequest, mod: ManifoldWasm): GeometryResult {
  const started = Date.now();
  const p = normalizeGadgets3dParameters(request.parameters);
  const issues = validateGadgets3dParameters(request.parameters);
  const { Manifold, CrossSection } = mod;

  const parts: GeometryPart[] = [];
  let bodySolid: any = null;
  let accentSolid: any | null = null;
  let detailSolid: any | null = null;
  let ringWebMm: number | null = null;
  let holderSolid: any = null;
  let bodyName = "3D-Gadget";
  let accentName = "Akzent-Einlage";
  let holderName = "Herausnehmbarer Schlüsselanhänger-Halter";

  if (p.gadgetFamily === "dice_d6") {
    const res = buildDiceD6(Manifold, CrossSection, p);
    bodySolid = res.body;
    accentSolid = res.accent;
    holderSolid = res.holder;
    bodyName = p.diceStyle === "numerals" ? "Spielwürfel D6 (Ziffern)" : "Spielwürfel D6 (Augen)";
    accentName = "Würfel-Augen Einlage";
    holderName = "Herausnehmbarer Würfel-Snap-Käfig";
  } else if (p.gadgetFamily === "chess_piece") {
    const roleLabels: Record<ChessPieceRole, string> = {
      pawn: "Bauer",
      rook: "Turm",
      knight: "Springer",
      bishop: "Läufer",
      queen: "Dame",
      king: "König",
    };
    const res = buildChessPiece(Manifold, CrossSection, p);
    bodySolid = res.body;
    holderSolid = res.holder;
    bodyName = `Schachfigur ${roleLabels[p.chessRole]}`;
    holderName = "Abnehmbarer Schach-Sockel-Caddy";
  } else if (p.gadgetFamily === "shopping_token") {
    const res = buildShoppingToken(Manifold, CrossSection, p);
    bodySolid = res.body;
    accentSolid = res.accent;
    holderSolid = res.holder;
    bodyName = `Einkaufswagen-Chip (${COIN_SPECS[p.coinStandard].label})`;
    accentName = "Chip-Motiv Einlage";
    holderName = "Quick-Release Chip-Caddy";
  } else if (p.gadgetFamily === "whistle") {
    const res = buildWhistle(Manifold, CrossSection, p);
    bodySolid = res.body;
    holderSolid = res.holder;
    bodyName = "3D-Signalpfeife (Kugellos)";
    holderName = "Abnehmbarer Pfeifen-Clip";
  } else if (p.gadgetFamily === "gyro_fidget") {
    const res = buildGyroFidget(Manifold, CrossSection, p);
    bodySolid = res.body;
    accentSolid = res.accent;
    holderSolid = res.holder;
    bodyName = `Print-in-Place Gyro-Fidget (${p.ringCount} Ringe)`;
    accentName = "Gyro-Zentrum-Icon";
    holderName = "Abnehmbarer Gyro-C-Clip";
  } else if (p.gadgetFamily === "coin_slide") {
    const { coin, motif } = buildSlideCoin(mod, p, p.monogramText.trim().slice(0, 3), p.iconId);
    const slide = buildCoinSlideHolder(mod, p);
    bodySolid = coin;
    accentSolid = p.inlayAccent ? motif : null;
    holderSolid = slide.holder;
    ringWebMm = slide.webMm;
    bodyName = "Einkaufschip";
    accentName = "Motiv auf dem Chip";
    holderName = "Halter mit Rastschienen";
  } else if (p.gadgetFamily === "body") {
    const made = buildGadgetBody(mod, p.bodyKind, p.bodyScalePct / 100, p.carryMode === "standalone" ? null : p.ringMm);
    [bodySolid, accentSolid, detailSolid] = made.parts;
    bodyName = gadgetBody(p.bodyKind).label;
    accentName = "Zweite Farbe";
    if (made.components !== 1) {
      issues.push({
        code: "GADGET.BODY_SPLIT", severity: "blocker", fieldPaths: ["/parameters/bodyScalePct"],
        messageKey: "In dieser Größe zerfällt der Körper in einzelne Teile.", suggestedAction: "Eine andere Größe wählen.",
      });
    }
  } else {
    const res = buildPocketStand(Manifold, CrossSection, p);
    bodySolid = res.body;
    holderSolid = res.holder;
    bodyName = "Taschen-Handyständer & Kabelwickler";
    holderName = "Abziehbarer Schlüssel-Sleeve";
  }

  // Position parts cleanly on the Z=0 build plate with guaranteed >= 8 mm separation (0.000 mm³ overlap!)
  if (p.carryMode === "standalone" || p.carryMode === "fixed_ring") {
    const bb = mod.Manifold.union([bodySolid, accentSolid, detailSolid].filter(Boolean)).boundingBox();
    const shiftX = -(bb.min[0] + bb.max[0]) / 2;
    const shiftY = -(bb.min[1] + bb.max[1]) / 2;
    const shiftZ = -bb.min[2];
    const placedBody = bodySolid.translate([shiftX, shiftY, shiftZ]);
    // Cactus, cup and star stand on a foot in the second colour
    const onFoot = p.gadgetFamily === "body" && accentSolid && bodySolid.boundingBox().min[2] - bb.min[2] > 0.01;
    parts.push(
      buildGeometryPart("gadget_body", bodyName, onFoot ? "insert" : "body", extractSolidFromManifold(placedBody), p.materials.bodyHex, ["gadget_body"])
    );
    if (accentSolid && accentSolid.volume() > 0.05) {
      const placedAccent = accentSolid.translate([shiftX, shiftY, shiftZ]);
      parts.push(
        buildGeometryPart("gadget_accent", accentName, onFoot ? "body" : "insert", extractSolidFromManifold(placedAccent), p.materials.accentHex, ["gadget_accent"])
      );
    }
    if (detailSolid) {
      parts.push(
        buildGeometryPart("gadget_detail", "Dritte Farbe", "insert", extractSolidFromManifold(detailSolid.translate([shiftX, shiftY, shiftZ])), p.materials.detailHex!, ["gadget_detail"])
      );
    }
  } else if (p.carryMode === "holder_only") {
    const hb = holderSolid.boundingBox();
    const placedHolder = holderSolid.translate([-(hb.min[0] + hb.max[0]) / 2, -(hb.min[1] + hb.max[1]) / 2, -hb.min[2]]);
    parts.push(
      buildGeometryPart("gadget_holder", holderName, "body", extractSolidFromManifold(placedHolder), p.materials.holderHex, ["gadget_holder"])
    );
  } else {
    // Both side-by-side on Z=0 with explicit 8 mm gap -> zero collision, single print plate!
    const bb = bodySolid.boundingBox();
    const hb = holderSolid.boundingBox();
    const bodyW = bb.max[0] - bb.min[0];
    const holderW = hb.max[0] - hb.min[0];
    const gap = 8.0;
    const totalW = bodyW + gap + holderW;

    const bodyShiftX = -totalW / 2 - bb.min[0];
    const bodyShiftY = -(bb.min[1] + bb.max[1]) / 2;
    const bodyShiftZ = -bb.min[2];
    const placedBody = bodySolid.translate([bodyShiftX, bodyShiftY, bodyShiftZ]);

    const holderShiftX = -totalW / 2 + bodyW + gap - hb.min[0];
    const holderShiftY = -(hb.min[1] + hb.max[1]) / 2;
    const holderShiftZ = -hb.min[2];
    const placedHolder = holderSolid.translate([holderShiftX, holderShiftY, holderShiftZ]);

    parts.push(
      buildGeometryPart("gadget_body", bodyName, "body", extractSolidFromManifold(placedBody), p.materials.bodyHex, ["gadget_body"])
    );
    if (accentSolid && accentSolid.volume() > 0.05) {
      const placedAccent = accentSolid.translate([bodyShiftX, bodyShiftY, bodyShiftZ]);
      parts.push(
        buildGeometryPart("gadget_accent", accentName, "insert", extractSolidFromManifold(placedAccent), p.materials.accentHex, ["gadget_accent"])
      );
    }
    parts.push(
      buildGeometryPart("gadget_holder", holderName, "body", extractSolidFromManifold(placedHolder), p.materials.holderHex, ["gadget_holder"])
    );
  }

  // One-piece families must stay one solid (G11: the pocket stand used to leave a loose wedge behind); the gyro body is
  // deliberately several nested rings printed in place.
  // Colours divide a 3D body into several pieces; it was checked as a whole above.
  const onePieceBody = p.gadgetFamily !== "gyro_fidget" && p.gadgetFamily !== "body";
  const expectedComponents: Record<string, number> = { gadget_holder: 1, ...(onePieceBody ? { gadget_body: 1 } : {}) };
  const geomIssues = validateGeometryParts(parts, expectedComponents, request);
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
    : [p.sizeMm, p.sizeMm, p.sizeMm];

  const g2 = evaluatePrintabilityG2({
    parts,
    dimensionsMm: dims,
    printerId: p.printerProfileId,
    materialId: p.materialId,
    minWallMm: p.gadgetFamily === "gyro_fidget" ? 2.2 : 1.6,
    riskClass: "mechanical_non_structural",
    calibrationFixtureAvailable: p.gadgetFamily !== "body",
  });
  issues.push(...g2.issues);

  const inputDigest = computeInputDigest(p as unknown as Record<string, unknown>);
  return {
    requestId: request.requestId,
    revisionId: request.revisionId,
    inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: dims,
    issues,
    svgTopView: buildGadgetPreviewSvg(p),
    metadata: {
      gadgetFamily: p.gadgetFamily,
      carryMode: p.carryMode,
      ...(ringWebMm !== null ? { eyeWebMm: Math.round(ringWebMm * 100) / 100 } : {}),
      connectorId: p.carryMode === "standalone" || p.gadgetFamily === "coin_slide" || p.gadgetFamily === "body" ? null : "fnx.conn.gadget-snap-cage@1.0.0",
      qualityGates: g2.gate,
      riskNotice: RISK_CLASS_NOTICES.mechanical_non_structural,
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "3D-Gadget-Parameter gültig." },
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

export function buildGadgetPreviewSvg(p: Gadgets3dParameters): string {
  if (p.gadgetFamily === "body") {
    const { bodyHex, accentHex, detailHex } = { ...DEFAULT_GADGET_PARAMS.materials, ...p.materials };
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><path d="M120 24 168 48v48l-48 24-48-24V48z" fill="${bodyHex}" stroke="#64748b" stroke-width="2"/><path d="M72 64l48 24 48-24v14l-48 24-48-24z" fill="${accentHex}"/><circle cx="120" cy="24" r="9" fill="none" stroke="${p.carryMode === "standalone" ? "none" : detailHex}" stroke-width="5"/></svg>`;
  }
  const c1 = p.materials.bodyHex || "#DC2626";
  const c2 = p.materials.accentHex || "#F8FAFC";
  const c3 = p.materials.holderHex || "#1E293B";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="36" y="28" width="76" height="84" rx="14" fill="${c1}" stroke="#64748b" stroke-width="2"/><circle cx="74" cy="70" r="16" fill="${c2}"/><rect x="132" y="34" width="72" height="72" rx="14" fill="none" stroke="${c3}" stroke-width="8"/></svg>`;
}

export const GADGETS_3D_MANIFEST: ModuleManifest = {
  moduleId: GADGETS_3D_MODULE_ID,
  moduleVersion: GADGETS_3D_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/gadgets-3d/1.0.0/parameters.json",
  editorEntry: "internal://modules/gadgets-3d/editor",
  validateEntry: "internal://modules/gadgets-3d/validate",
  buildEntry: "internal://modules/gadgets-3d/build",
  templateProvider: "internal://modules/gadgets-3d/templates",
  moderationChecklistRef: "internal://checklists/gadgets-3d/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const GADGETS_3D_RELEASE: ModuleRelease = {
  releaseId: "gadgets-3d-1.1.0-r1",
  moduleId: GADGETS_3D_MODULE_ID,
  moduleVersion: GADGETS_3D_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-gadgets-3d-1.1.0-dice-chess-token-whistle-gyro-stand").digest("hex"),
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

export const GADGETS_3D_MODERATION_CHECKLIST = [
  { id: "g3d-support-free", label: "Alle 3D-Gadgets liegen flach auf dem Druckbett und sind ohne Stützstrukturen (≤45°) druckbar. Ausnahmen unter den 3D-Körpern tragen einen Hinweis.", required: true },
  { id: "g3d-holder-clearance", label: "Bei herausnehmbarem Halter: 0,00 mm³ Überlappung und realistisches Spiel (0,22–0,45 mm).", required: true },
  { id: "g3d-safe-monogram", label: "Monogramme & Symbole frei von verbotenen Zeichen und unlizenzierten Fremdmarken.", required: true },
];

export function createGadgets3dModuleImplementation(): RegisteredModuleImplementation {
  return {
    manifest: GADGETS_3D_MANIFEST,
    release: GADGETS_3D_RELEASE,
    supersedes: ["1.0.0"],
    defaultParameters: DEFAULT_GADGET_PARAMS as unknown as Record<string, unknown>,
    validateParameters(parameters) {
      return validateGadgets3dParameters(parameters);
    },
    buildGeometry(request) {
      return executeGadgets3dGeometry(request);
    },
    moderationChecklist: GADGETS_3D_MODERATION_CHECKLIST,
  };
}

export function registerGadgets3dModule(platform: ForgePlatform): void {
  platform.registry.register(createGadgets3dModuleImplementation());
  const now = "2026-12-16T17:30:00.000Z";
  let sort = 50;
  for (const tpl of CURATED_GADGET_TEMPLATES) {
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
        GADGETS_3D_MODULE_ID,
        GADGETS_3D_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.category,
        tpl.approximateDimensionsMm,
        buildGadgetPreviewSvg(tpl.parameters),
        JSON.stringify({ parameters: tpl.parameters }),
        sort++,
        now,
        now,
        now
      );
  }
}
