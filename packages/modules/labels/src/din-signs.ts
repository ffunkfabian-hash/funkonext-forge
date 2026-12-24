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
  CORE_CONTRACT_VERSION,
  DIN_SIGN_PARAMETER_BOUNDS,
  RISK_CLASS_NOTICES,
  clampToBounds,
  flatMarkingDepthMm,
  readFlatMarking,
  reportFlatMarkingColor,
  reportShallowFlatMarking,
  computeInputDigest,
  DEFAULT_PRINTER_PROFILE_ID,
  resolvePrinterProfileId,
  evaluatePrintabilityG2,
  readNum,
  reportClampedParameters,
} from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildAndVerifyQrGeometry,
  buildGeometryPart,
  buildWifiQrPayload,
  extractSolidFromManifold,
  sinkMarking,
  fitTextLinesInBox,
  reportMissingGlyphs,
  relativeLuminance,
  withManifoldScope,
  type ManifoldWasm,
  scaleSafeSvgPolygonsMm,
  validateGeometryParts,
  type WifiQrSecurity,
  withTextFont,
} from "@funkonext/geometry";
import {
  DIN_PICTOGRAM_SPECS,
  buildDinPictogramPolygons,
  type DinPictogramId,
  type DinSignKind,
} from "./din-pictograms.js";

export const DIN_SIGNS_MODULE_ID = "din-signs" as const;
export const DIN_SIGNS_MODULE_VERSION = "1.1.0" as const;
/** Smallest caption font size that still prints legibly with a 0.4 mm nozzle; below it text wraps or blocks. */
export const DIN_MIN_TEXT_SIZE_MM = 3.2;
/** Minimum plate sizes the layouts need; larger entries are kept, smaller ones are raised and reported. */
export const INFO_MIN_WIDTH_MM = 80;
export const INFO_MIN_HEIGHT_MM = 42;
export const RESCUE_MIN_HEIGHT_WITH_TEXT_MM = 62;

export type DinSignMounting = "none" | "corner_holes" | "magnet_pockets" | "hanging_top";

export interface DinSignParameters {
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  signKind: DinSignKind;
  pictogram: DinPictogramId;
  widthMm: number;
  heightMm: number;
  plateThicknessMm: number;
  reliefHeightMm: number;
  /** Border, pictogram and text level with the plate instead of raised. */
  flatMarking?: true;
  cornerRadiusMm: number;
  includeCaption: boolean;
  captionText: string;
  subText: string;
  mountingKind: DinSignMounting;
  holeDiameterMm: number;
  countersinkHoles?: boolean;
  magnetDiameterMm: number;
  /** Optional real scannable 3D WiFi QR code directly on the sign (especially for H004 / info signs) */
  wifiQrEnabled?: boolean;
  wifiSsid?: string;
  wifiPassword?: string;
  wifiSecurity?: WifiQrSecurity;
  wifiHidden?: boolean;
  /** Optional user-uploaded safe vector SVG logo replacing the standard pictogram */
  customSvg?: string;
  customSvgName?: string;
  materials: {
    plateHex: string;
    borderHex: string;
    symbolHex: string;
  };
}

export interface CuratedDinSignTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: "Beschriftungen & Schilder";
  subcategory:
    | "Warnschilder"
    | "Verbotsschilder"
    | "Gebotsschilder"
    | "Rettungs- & Brandschutzschilder"
    | "Hinweisschilder & Alltag";
  approximateDimensionsMm: string;
  publishToPublicCatalog: boolean;
  parameters: DinSignParameters;
}

export const DIN_PICTOGRAM_OPTIONS: Array<{ id: DinPictogramId; label: string; group: DinSignKind }> =
  DIN_PICTOGRAM_SPECS.map((s) => ({ id: s.id, label: s.label, group: s.group }));

export const DEFAULT_DIN_SIGN_PARAMS: DinSignParameters = {
  printerProfileId: DEFAULT_PRINTER_PROFILE_ID,
  materialId: "PLA",
  signKind: "warning",
  pictogram: "hot_surface",
  widthMm: 92,
  heightMm: 108,
  plateThicknessMm: 2.6,
  reliefHeightMm: 0.8,
  cornerRadiusMm: 5.0,
  includeCaption: true,
  captionText: "HEISSE DÜSE",
  subText: "3D-DRUCKER LÄUFT",
  mountingKind: "corner_holes",
  holeDiameterMm: 4.0,
  countersinkHoles: false,
  magnetDiameterMm: 6.2,
  materials: {
    plateHex: "#FACC15",
    borderHex: "#111827",
    symbolHex: "#111827",
  },
};

type Pt2 = [number, number];
type Poly2 = Pt2[];

function defaultMaterialsForKind(kind: DinSignKind): { plateHex: string; borderHex: string; symbolHex: string } {
  switch (kind) {
    case "warning":
      return { plateHex: "#FACC15", borderHex: "#111827", symbolHex: "#111827" };
    case "prohibition":
      return { plateHex: "#F8FAFC", borderHex: "#DC2626", symbolHex: "#111827" };
    case "mandatory":
      return { plateHex: "#1D4ED8", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" };
    case "rescue":
      return { plateHex: "#15803D", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" };
    case "info":
      return { plateHex: "#1E293B", borderHex: "#F97316", symbolHex: "#F8FAFC" };
  }
}

export function normalizeDinSignParams(raw: Record<string, unknown>): DinSignParameters {
  const validKinds: DinSignKind[] = ["warning", "prohibition", "mandatory", "rescue", "info"];
  const signKind = validKinds.includes(raw.signKind as DinSignKind) ? (raw.signKind as DinSignKind) : DEFAULT_DIN_SIGN_PARAMS.signKind;
  const validPicto = DIN_PICTOGRAM_OPTIONS.some((p) => p.id === raw.pictogram)
    ? (raw.pictogram as DinPictogramId)
    : DEFAULT_DIN_SIGN_PARAMS.pictogram;
  const validMount: DinSignMounting[] = ["none", "corner_holes", "magnet_pockets", "hanging_top"];
  const mountingKind = validMount.includes(raw.mountingKind as DinSignMounting)
    ? (raw.mountingKind as DinSignMounting)
    : DEFAULT_DIN_SIGN_PARAMS.mountingKind;
  const matDefaults = defaultMaterialsForKind(signKind);
  const rawMat = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;
  const rawWifiSec = String(raw.wifiSecurity ?? "WPA");
  const wifiSecurity: WifiQrSecurity = rawWifiSec === "WEP" || rawWifiSec === "nopass" ? rawWifiSec : "WPA";
  const customSvg = typeof raw.customSvg === "string" ? raw.customSvg.trim().slice(0, 120_500) : "";
  const customSvgName = typeof raw.customSvgName === "string" ? raw.customSvgName.trim().slice(0, 80) : "";

  return {
    printerProfileId: resolvePrinterProfileId(raw.printerProfileId),
    materialId: (raw.materialId as MaterialId) || "PLA",
    signKind,
    pictogram: validPicto,
    widthMm: clampToBounds(raw.widthMm, DEFAULT_DIN_SIGN_PARAMS.widthMm, DIN_SIGN_PARAMETER_BOUNDS.widthMm),
    heightMm: clampToBounds(raw.heightMm, DEFAULT_DIN_SIGN_PARAMS.heightMm, DIN_SIGN_PARAMETER_BOUNDS.heightMm),
    plateThicknessMm: clampToBounds(raw.plateThicknessMm, DEFAULT_DIN_SIGN_PARAMS.plateThicknessMm, DIN_SIGN_PARAMETER_BOUNDS.plateThicknessMm),
    reliefHeightMm: clampToBounds(raw.reliefHeightMm, DEFAULT_DIN_SIGN_PARAMS.reliefHeightMm, DIN_SIGN_PARAMETER_BOUNDS.reliefHeightMm),
    ...readFlatMarking(raw),
    cornerRadiusMm: clampToBounds(raw.cornerRadiusMm, DEFAULT_DIN_SIGN_PARAMS.cornerRadiusMm, DIN_SIGN_PARAMETER_BOUNDS.cornerRadiusMm),
    includeCaption: raw.includeCaption === undefined ? true : Boolean(raw.includeCaption),
    captionText: String(raw.captionText ?? "").trim().slice(0, 32),
    subText: String(raw.subText ?? "").trim().slice(0, 36),
    mountingKind,
    holeDiameterMm: clampToBounds(raw.holeDiameterMm, 4.0, DIN_SIGN_PARAMETER_BOUNDS.holeDiameterMm),
    countersinkHoles: Boolean(raw.countersinkHoles),
    magnetDiameterMm: clampToBounds(raw.magnetDiameterMm, 6.2, DIN_SIGN_PARAMETER_BOUNDS.magnetDiameterMm),
    wifiQrEnabled: Boolean(raw.wifiQrEnabled),
    wifiSsid: String(raw.wifiSsid ?? "").trim().slice(0, 64),
    wifiPassword: String(raw.wifiPassword ?? "").slice(0, 64),
    wifiSecurity,
    wifiHidden: Boolean(raw.wifiHidden),
    ...(customSvg ? { customSvg, customSvgName: customSvgName || "eigenes-logo.svg" } : {}),
    materials: {
      plateHex: normalizeHex(rawMat.plateHex, matDefaults.plateHex),
      borderHex: normalizeHex(rawMat.borderHex, matDefaults.borderHex),
      symbolHex: normalizeHex(rawMat.symbolHex, matDefaults.symbolHex),
    },
  };
}

export function validateDinSignParameters(raw: Record<string, unknown>): StructuredIssue[] {
  const issues: StructuredIssue[] = [];
  const p = normalizeDinSignParams(raw);
  issues.push(...reportClampedParameters(raw, p, DIN_SIGN_PARAMETER_BOUNDS, "SIGN.PARAMETER_CLAMPED", ["widthMm"]));
  if (p.mountingKind === "magnet_pockets" && p.plateThicknessMm < 2.6) {
    issues.push({
      code: "SIGN.MAGNET_PLATE_TOO_THIN",
      severity: "warning",
      fieldPaths: ["plateThicknessMm"],
      messageKey: "errors.sign.magnetPlateTooThin",
      suggestedAction: "Für rückseitige Magnettaschen mindestens 2,6 mm Grundplatte wählen (wird automatisch auf sichere Restwand begrenzt).",
    });
  }
  if (p.countersinkHoles && (p.mountingKind === "corner_holes" || p.mountingKind === "hanging_top") && p.plateThicknessMm < 2.2) {
    issues.push({
      code: "SIGN.COUNTERSINK_PLATE_TOO_THIN",
      severity: "warning",
      fieldPaths: ["plateThicknessMm"],
      messageKey: "errors.sign.countersinkPlateTooThin",
      suggestedAction: "Für 90°-Senkbohrungen mindestens 2,2 mm Plattenstärke wählen, damit genug Restwand bleibt.",
    });
  }
  if (p.wifiQrEnabled) {
    if (p.signKind === "warning" || p.signKind === "prohibition") {
      issues.push({
        code: "SIGN.QR_NOT_ON_SIGN_KIND",
        severity: "blocker",
        fieldPaths: ["/parameters/wifiQrEnabled", "/parameters/signKind"],
        messageKey: "Auf Warn- und Verbotszeichen lässt sich kein QR-Code scannen, weil das Dreieck oder der Schrägbalken stört. Schalte den QR-Code aus oder wähle ein Hinweisschild.",
      });
    }
    if (!p.wifiSsid) {
      issues.push({
        code: "SIGN.WIFI_NAME_MISSING",
        severity: "blocker",
        fieldPaths: ["/parameters/wifiSsid"],
        messageKey: "Für den WLAN-Code fehlt der Name des WLANs. Trage ihn genau so ein, wie er am Handy angezeigt wird.",
      });
    }
    // WPA: 8 to 63 characters, or the raw key as 64 hex digits
    const key = p.wifiPassword ?? "";
    if (p.wifiSecurity === "WPA" && !(key.length >= 8 && key.length <= 63) && !/^[0-9a-f]{64}$/i.test(key)) {
      issues.push({
        code: "SIGN.WIFI_PASSWORD_INVALID",
        severity: "blocker",
        fieldPaths: ["/parameters/wifiPassword"],
        messageKey: key
          ? "Ein WLAN-Passwort mit WPA hat 8 bis 63 Zeichen. Trage das Passwort vollständig ein."
          : "Für den WLAN-Code fehlt das Passwort. Trage es ein oder wähle „Offenes WLAN“, wenn es keines gibt.",
      });
    }
  }
  const enteredWidthMm = readNum(raw.widthMm) ?? p.widthMm;
  if (enteredWidthMm < DIN_SIGN_PARAMETER_BOUNDS.widthMm.min || enteredWidthMm > DIN_SIGN_PARAMETER_BOUNDS.widthMm.max) {
    issues.push({
      code: "SIGN.WIDTH_OUT_OF_RANGE",
      severity: "blocker",
      fieldPaths: ["widthMm"],
      messageKey: "errors.sign.widthOutOfRange",
      suggestedAction: "Schildbreite zwischen 45 mm und 220 mm wählen.",
    });
  }
  return issues;
}

// === 2D POLYGON PRIMITIVES (ALL CCW-WOUND) ===

function signedArea(poly: Poly2): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a * 0.5;
}

function ensureCCW(poly: Poly2): Poly2 {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly;
}

function ensureCW(poly: Poly2): Poly2 {
  return signedArea(poly) > 0 ? [...poly].reverse() : poly;
}

function rectPoly(cx: number, cy: number, w: number, h: number): Poly2 {
  const hw = w / 2;
  const hh = h / 2;
  return [
    [cx - hw, cy - hh],
    [cx + hw, cy - hh],
    [cx + hw, cy + hh],
    [cx - hw, cy + hh],
  ];
}

function roundedRectPoly(cx: number, cy: number, w: number, h: number, rRaw: number, segs = 8): Poly2 {
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.max(0.002, Math.min(rRaw, hw * 0.92, hh * 0.92));
  const corners: Array<[number, number, number, number]> = [
    [cx + hw - r, cy - hh + r, -Math.PI / 2, 0],
    [cx + hw - r, cy + hh - r, 0, Math.PI / 2],
    [cx - hw + r, cy + hh - r, Math.PI / 2, Math.PI],
    [cx - hw + r, cy - hh + r, Math.PI, Math.PI * 1.5],
  ];
  const pts: Poly2 = [];
  for (const [ox, oy, a0, a1] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      pts.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r]);
    }
  }
  return ensureCCW(pts);
}

function circlePoly(cx: number, cy: number, r: number, segs = 40): Poly2 {
  const pts: Poly2 = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return ensureCCW(pts);
}

function rotatedRectPoly(cx: number, cy: number, w: number, h: number, deg: number): Poly2 {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return rectPoly(0, 0, w, h).map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

/** Clean rounded stadium / capsule polygon connecting (x1,y1) -> (x2,y2) with outer radius r (used for integrated mounting lugs) */
function mountingLugPoly(x1: number, y1: number, x2: number, y2: number, r: number, capSegs = 12): Poly2 {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return circlePoly(x1, y1, r, 24);
  const baseAng = Math.atan2(dy, dx);
  const pts: Poly2 = [];
  for (let i = 0; i <= capSegs; i++) {
    const a = baseAng - Math.PI / 2 + (Math.PI * i) / capSegs;
    pts.push([x2 + Math.cos(a) * r, y2 + Math.sin(a) * r]);
  }
  for (let i = 0; i <= capSegs; i++) {
    const a = baseAng + Math.PI / 2 + (Math.PI * i) / capSegs;
    pts.push([x1 + Math.cos(a) * r, y1 + Math.sin(a) * r]);
  }
  return ensureCCW(pts);
}

/** Smoothly rounded equilateral triangle centered horizontally at cx, with bottom edge at yBottom and height h */
function roundedTrianglePoly(cx: number, yBottom: number, width: number, cornerR: number, segs = 10): Poly2 {
  const h = (width * Math.sqrt(3)) / 2;
  // Incircle / vertex fillet geometry: vertex center inset from corner along angle bisector by 2 * r
  const r = Math.max(0.4, Math.min(cornerR, width * 0.14));
  const vTop: Pt2 = [cx, yBottom + h];
  const vLeft: Pt2 = [cx - width / 2, yBottom];
  const vRight: Pt2 = [cx + width / 2, yBottom];

  // Center of each corner fillet circle (distance from vertex along inward bisector = r / sin(30°) = 2*r)
  const cTop: Pt2 = [vTop[0], vTop[1] - 2 * r];
  const cLeft: Pt2 = [vLeft[0] + r * Math.sqrt(3), vLeft[1] + r];
  const cRight: Pt2 = [vRight[0] - r * Math.sqrt(3), vRight[1] + r];

  const arcs: Array<[Pt2, number, number]> = [
    [cRight, -Math.PI / 2, Math.PI / 6],
    [cTop, Math.PI / 6, (5 * Math.PI) / 6],
    [cLeft, (5 * Math.PI) / 6, (3 * Math.PI) / 2],
  ];
  const pts: Poly2 = [];
  for (const [[ox, oy], a0, a1] of arcs) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      pts.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r]);
    }
  }
  return ensureCCW(pts);
}

export async function buildDinSignGeometry(req: GeometryRequest): Promise<GeometryResult> {
  return withManifoldScope((wasm) => withTextFont(req.parameters?.textFontId, () => buildDinSignGeometrySync(req, wasm)));
}

function buildDinSignGeometrySync(req: GeometryRequest, wasm: ManifoldWasm): GeometryResult {
  const started = Date.now();
  const p = normalizeDinSignParams(req.parameters);
  const issues = validateDinSignParameters(req.parameters);
  const inputDigest = computeInputDigest(p as unknown as Record<string, unknown>);

  // A code nobody can scan or connect with is not built at all; sizes out of range still show the limited sign
  if (issues.some((i) => /^SIGN\.(QR|WIFI)_/.test(i.code))) {
    return {
      requestId: req.requestId,
      revisionId: req.revisionId,
      inputDigest,
      engineVersion: GEOMETRY_ENGINE_VERSION,
      parts: [],
      dimensionsMm: [0, 0, 0],
      issues,
      checks: {
        schema: { area: "schema", status: "failed", notes: "Schild-Parameter ungültig." },
        geometry: { area: "geometry", status: "failed", notes: "Übersprungen." },
        slicer: { area: "slicer", status: "not_run", notes: "Noch nicht geslict." },
        physical_print: { area: "physical_print", status: "not_run", notes: "Noch nicht gedruckt." },
      },
      durationMs: Date.now() - started,
    };
  }

  const { Manifold, CrossSection } = wasm;

  const tBase = p.plateThicknessMm;
  const magnetPocketDepth = Math.min(2.1, Math.max(1.2, tBase - 0.8));
  // Without relief the motif starts inside the plate and ends a hair above it; what sticks out is cut off below
  const flatDepth = p.flatMarking ? flatMarkingDepthMm(p.mountingKind === "magnet_pockets" ? tBase - magnetPocketDepth : tBase) : 0;
  const zMark = tBase - flatDepth;
  const hRelief = p.flatMarking ? flatDepth + 0.05 : p.reliefHeightMm;
  const zTop = tBase + (p.flatMarking ? 0 : hRelief);

  const toManifold = (polys: Poly2[], zStart: number, height: number): any | null => {
    const valid = polys.filter((pl) => pl.length >= 3 && Math.abs(signedArea(pl)) > 0.01);
    if (!valid.length) return null;
    const cs = CrossSection.nonZero(valid.map(ensureCCW));
    const m = cs.extrude(height, 1);
    cs.delete();
    if (zStart !== 0) {
      const moved = m.translate([0, 0, zStart]);
      m.delete();
      return moved;
    }
    return m;
  };

  const subtractPolys = (posPolys: Poly2[], cutPolys: Poly2[], zStart: number, height: number): any | null => {
    let body = toManifold(posPolys, zStart, height);
    if (!body) return null;
    if (cutPolys.length > 0) {
      const cutM = toManifold(cutPolys, zStart - 0.1, height + 0.2);
      if (cutM) {
        const next = body.subtract(cutM);
        body.delete();
        cutM.delete();
        body = next;
      }
    }
    return body;
  };

  const parts: GeometryPart[] = [];
  const platePolys: Poly2[] = [];
  const borderRings: Array<{ outer: Poly2; inner?: Poly2 }> = [];
  const symbolAddPolys: Poly2[] = [];
  const symbolCutPolys: Poly2[] = [];
  const symbolOverlayPolys: Poly2[] = [];
  const holeCenters: Pt2[] = [];

  const hasCaption = p.includeCaption && (p.captionText.length > 0 || p.subText.length > 0);
  // The info sign falls back to "HINWEIS" when no text is entered, but honours a switched-off text field
  const infoShowsText = p.signKind === "info" && p.includeCaption;
  const rHole = p.holeDiameterMm / 2;
  // Countersink depth and the radius the drill occupies on the front face (bore or countersink rim)
  const sinkDepthMm = p.countersinkHoles ? Math.min(Math.max(0.6, tBase - 0.8), rHole * 0.85) : 0;
  const holeOuterRadiusMm = rHole + (p.countersinkHoles ? sinkDepthMm + 0.15 : 0);
  const lugR = rHole + Math.max(2.8, rHole * 0.72);
  const lugOutOffset = rHole + 1.8; // Keeps the entire hole >= 1.8 mm OUTSIDE the sign plate & border!

  /** Attaches a solid rounded mounting lug extending along unit vector (ux,uy) from an outer edge point (ex,ey) */
  const attachMountingLug = (ex: number, ey: number, ux: number, uy: number, outOffset = lugOutOffset) => {
    const hx = ex + ux * outOffset;
    const hy = ey + uy * outOffset;
    const ax = ex - ux * Math.max(4.0, lugR * 0.85);
    const ay = ey - uy * Math.max(4.0, lugR * 0.85);
    platePolys.push(mountingLugPoly(ax, ay, hx, hy, lugR, 14));
    holeCenters.push([hx, hy]);
  };


  // Reports a plate dimension the layout had to raise above the entered value (never silently)
  const reportRaisedSize = (field: "widthMm" | "heightMm", entered: number, used: number, reason: string) => {
    if (used <= entered + 0.05) return;
    const fmt = (n: number) => String(Number(n.toFixed(1))).replace(".", ",");
    issues.push({
      code: "SIGN.SIZE_RAISED",
      severity: "info",
      fieldPaths: [`/parameters/${field}`],
      messageKey: `${field === "widthMm" ? "Breite" : "Höhe"} wurde von ${fmt(entered)} mm auf ${fmt(used)} mm angehoben: ${reason}`,
      messageParams: { field, enteredMm: entered, usedMm: used },
      suggestedAction: `Mindestens ${fmt(used)} mm eintragen, dann entspricht das Schild genau der Eingabe.`,
    });
  };

  let pictoCx = 0;
  let pictoCy = 0;
  let pictoScale = 22;
  let captionCenterX = 0;
  let captionCenterY = 0;
  let captionBoxW = p.widthMm - 14;
  let captionBoxH = 22;
  let totalW = p.widthMm;
  let totalH = p.heightMm;

  if (p.signKind === "warning" || p.signKind === "prohibition" || p.signKind === "mandatory") {
    if (hasCaption) {
      // =========================================================================
      // DIN EN ISO 7010 / ASR A1.3 KOMBISCHILD (einheitliche Rechteck-Trägerplatte)
      // - Oben: Vollständiges, 100 % unverletztes Warndreieck / Verbots- / Gebotskreis
      // - Unten: Klar getrenntes Textfeld mit durchgängigem Sicherheitsrahmen
      // - 4 Eckbohrungen sitzen garantiert frei von Rahmen, Symbol & Text!
      // =========================================================================
      const w = p.widthMm;
      const h = Math.max(Math.round(w * (p.subText.length > 0 ? 1.32 : 1.24)), w + 24);
      const cr = Math.min(p.cornerRadiusMm, w * 0.085);
      platePolys.push(roundedRectPoly(0, 0, w, h, cr, 8));

      const frameInset = 2.0;
      const frameW = 2.0;
      const innerEdge = frameInset + frameW; // 4.0 mm from plate edge
      borderRings.push({
        outer: roundedRectPoly(0, 0, w - frameInset * 2, h - frameInset * 2, Math.max(1.2, cr - 1.2), 8),
        inner: ensureCW(roundedRectPoly(0, 0, w - innerEdge * 2, h - innerEdge * 2, Math.max(0.8, cr - 2.4), 8)),
      });

      const holeInset = Math.min(w * 0.2, Math.max(innerEdge + rHole + 2.4, 8.4));
      const hasCornerHoles = p.mountingKind === "corner_holes";

      const yInnerBot = -h / 2 + innerEdge;
      const yInnerTop = h / 2 - innerEdge;
      const capZoneH = Math.max(
        p.subText.length > 0 ? 25 : 19,
        Math.min(h * (p.subText.length > 0 ? 0.265 : 0.21), h - w * 0.72)
      );
      const yDiv = yInnerBot + capZoneH;
      const divW = 2.0;
      borderRings.push({
        outer: rectPoly(0, yDiv, w - innerEdge * 2 + 0.6, divW),
      });

      captionCenterX = 0;
      captionCenterY = (yInnerBot + yDiv - divW * 0.5) * 0.5;
      // Drill holes are kept clear per text line by fitTextLinesInBox, so the box itself spans the inner frame.
      captionBoxW = Math.max(0, w - (innerEdge + 2.0) * 2);
      captionBoxH = Math.max(12, capZoneH - divW - 4.0);

      // Upper symbol zone cleanly above divider and below top frame
      const symBot = yDiv + divW * 0.5 + 3.2;
      const symTop = yInnerTop - 3.0;
      const symZoneH = Math.max(24, symTop - symBot);
      const symZoneW = Math.max(24, w - innerEdge * 2 - 8.0);
      const symMidY = (symBot + symTop) * 0.5;

      if (p.signKind === "warning") {
        const triW = Math.min(symZoneW, (symZoneH * 2) / Math.sqrt(3));
        const triH = (triW * Math.sqrt(3)) / 2;
        const triYBottom = symMidY - triH * 0.5;
        const triCr = Math.max(1.6, Math.min(p.cornerRadiusMm * 0.85, triW * 0.085));
        const bandW = Math.max(3.2, triW * 0.062);

        const bOut = roundedTrianglePoly(0, triYBottom, triW, triCr, 10);
        const bIn = roundedTrianglePoly(
          0,
          triYBottom + bandW,
          triW - bandW * 2 * Math.sqrt(3),
          Math.max(0.8, triCr * 0.45),
          10
        );
        borderRings.push({ outer: bOut, inner: ensureCW(bIn) });

        pictoCx = 0;
        pictoCy = triYBottom + triH * 0.35;
        pictoScale = triW * 0.21;
      } else {
        // Prohibition / Mandatory full circular safety sign centered in upper field
        let symR = Math.min(symZoneW / 2, symZoneH / 2);
        if (hasCornerHoles) {
          // Guarantee >= 2.5 mm air between the circular safety ring and both top corner holes!
          const topHoleDist = Math.hypot(w / 2 - holeInset, h / 2 - holeInset - symMidY);
          symR = Math.min(symR, Math.max(10, topHoleDist - rHole - 2.6));
        }
        const ringW = p.signKind === "prohibition" ? Math.max(4.8, symR * 0.21) : Math.max(2.4, symR * 0.085);
        borderRings.push({
          outer: circlePoly(0, symMidY, symR, 48),
          inner: ensureCW(circlePoly(0, symMidY, symR - ringW, 48)),
        });
        if (p.signKind === "prohibition") {
          borderRings.push({
            outer: rotatedRectPoly(0, symMidY, (symR - ringW * 0.45) * 1.92, Math.max(4.0, ringW * 0.84), -45),
          });
        }
        pictoCx = 0;
        pictoCy = symMidY;
        pictoScale = (symR - ringW) * 0.72;
      }

      totalW = w;
      totalH = h;
      if (hasCornerHoles) {
        const hx = w / 2 - holeInset;
        const hy = h / 2 - holeInset;
        holeCenters.push([-hx, hy], [hx, hy], [-hx, -hy], [hx, -hy]);
      } else if (p.mountingKind === "hanging_top") {
        attachMountingLug(0, h / 2, 0, 1);
        totalH = h + lugOutOffset + lugR;
      } else if (p.mountingKind === "magnet_pockets") {
        holeCenters.push([-w * 0.28, h * 0.28], [w * 0.28, h * 0.28], [-w * 0.28, -h * 0.28], [w * 0.28, -h * 0.28]);
      }
    } else if (p.signKind === "warning") {
      // =========================================================================
      // REINES WARNDREIECK (ohne Text) — Bohrungen/Öse in echten Außen-Laschen!
      // =========================================================================
      const triW = p.widthMm;
      const triH = (triW * Math.sqrt(3)) / 2;
      const triYBottom = -triH * 0.44;
      const cr = Math.min(p.cornerRadiusMm, triW * 0.1);
      platePolys.push(roundedTrianglePoly(0, triYBottom, triW, cr, 10));

      const insetOuter = Math.max(1.8, triW * 0.025);
      const bandW = Math.max(3.4, triW * 0.056);
      const bOut = roundedTrianglePoly(0, triYBottom + insetOuter, triW - insetOuter * 2 * Math.sqrt(3), Math.max(1.2, cr * 0.72), 10);
      const bIn = roundedTrianglePoly(
        0,
        triYBottom + insetOuter + bandW,
        triW - (insetOuter + bandW) * 2 * Math.sqrt(3),
        Math.max(0.8, cr * 0.45),
        10
      );
      borderRings.push({ outer: bOut, inner: ensureCW(bIn) });

      pictoCx = 0;
      pictoCy = triYBottom + triH * 0.36;
      pictoScale = triW * 0.215;

      // Exact apex & lower-corner rounded outer edge points of roundedTrianglePoly
      const yApexEdge = triYBottom + triH - cr;
      const cLeftX = -triW / 2 + cr * Math.sqrt(3);
      const cLeftY = triYBottom + cr;
      const cRightX = triW / 2 - cr * Math.sqrt(3);
      const cRightY = triYBottom + cr;
      const cos30 = Math.sqrt(3) / 2;
      const sin30 = 0.5;

      const triLugOut = rHole + 0.8;
      totalW = triW;
      totalH = triH;
      if (p.mountingKind === "corner_holes") {
        // 3 symmetric 120° compact integrated outer mounting lugs — black triangle border stays 100 % UNTOUCHED!
        attachMountingLug(0, yApexEdge, 0, 1, triLugOut);
        attachMountingLug(cLeftX - cos30 * cr, cLeftY - sin30 * cr, -cos30, -sin30, triLugOut);
        attachMountingLug(cRightX + cos30 * cr, cRightY - sin30 * cr, cos30, -sin30, triLugOut);
        totalW = triW + (triLugOut + lugR) * 2;
        totalH = triH + (triLugOut + lugR) * 1.6;
      } else if (p.mountingKind === "hanging_top") {
        attachMountingLug(0, yApexEdge, 0, 1, triLugOut);
        totalH = triH + triLugOut + lugR;
      } else if (p.mountingKind === "magnet_pockets") {
        holeCenters.push([-triW * 0.22, triYBottom + triH * 0.28], [triW * 0.22, triYBottom + triH * 0.28], [0, triYBottom + triH * 0.62]);
      }
    } else {
      // =========================================================================
      // REINER VERBOTS- / GEBOTSKREIS (ohne Text) — Bohrungen/Öse in Außen-Laschen!
      // =========================================================================
      const diam = p.widthMm;
      const R = diam / 2;
      platePolys.push(circlePoly(0, 0, R, 52));

      const inset = Math.max(1.8, diam * 0.025);
      const ringW = p.signKind === "prohibition" ? Math.max(5.2, diam * 0.105) : Math.max(2.6, diam * 0.044);
      borderRings.push({ outer: circlePoly(0, 0, R - inset, 48), inner: ensureCW(circlePoly(0, 0, R - inset - ringW, 48)) });

      if (p.signKind === "prohibition") {
        borderRings.push({ outer: rotatedRectPoly(0, 0, (R - inset - ringW * 0.45) * 1.92, Math.max(4.4, ringW * 0.85), -45) });
      }

      pictoCx = 0;
      pictoCy = 0;
      pictoScale = (R - inset - ringW) * 0.68;

      totalW = diam;
      totalH = diam;
      if (p.mountingKind === "corner_holes") {
        // 2 symmetric top & bottom integrated mounting ears — red/white DIN ring stays 100 % UNTOUCHED!
        attachMountingLug(0, R, 0, 1);
        attachMountingLug(0, -R, 0, -1);
        totalH = diam + (lugOutOffset + lugR) * 2;
      } else if (p.mountingKind === "hanging_top") {
        attachMountingLug(0, R, 0, 1);
        totalH = diam + lugOutOffset + lugR;
      } else if (p.mountingKind === "magnet_pockets") {
        holeCenters.push([-R * 0.44, 0], [R * 0.44, 0]);
      }
    }
  } else if (p.signKind === "rescue") {
    const w = p.widthMm;
    const h = hasCaption ? Math.max(p.heightMm, RESCUE_MIN_HEIGHT_WITH_TEXT_MM) : Math.max(p.heightMm, w * 0.85);
    reportRaisedSize(
      "heightMm",
      p.heightMm,
      h,
      hasCaption ? "Rettungsschilder mit Text brauchen diese Höhe für Symbol und Schrift." : "das Rettungszeichen braucht ohne Text eine fast quadratische Fläche."
    );
    const cr = Math.min(p.cornerRadiusMm, Math.min(w, h) * 0.14);
    platePolys.push(roundedRectPoly(0, 0, w, h, cr, 8));

    const inset = 2.0;
    const frameW = 2.2;
    const innerEdge = inset + frameW; // 4.2 mm from edge
    borderRings.push({
      outer: roundedRectPoly(0, 0, w - inset * 2, h - inset * 2, Math.max(1.4, cr - 1.2), 7),
      inner: ensureCW(roundedRectPoly(0, 0, w - innerEdge * 2, h - innerEdge * 2, Math.max(0.8, cr - 2.6), 7)),
    });

    const hasCornerHoles = p.mountingKind === "corner_holes";
    const holeInset = Math.min(Math.min(w, h) * 0.22, Math.max(innerEdge + rHole + 2.4, 8.6));
    const safePadX = hasCornerHoles ? holeInset + rHole + 2.6 : innerEdge + 4.5;
    const safeW = Math.max(26, w - safePadX * 2);

    if (hasCaption && w >= h * 1.25) {
      const pictoZoneW = Math.min(h - innerEdge * 2 - 8, safeW * 0.34);
      pictoCx = -safeW / 2 + pictoZoneW * 0.5;
      pictoCy = 0;
      pictoScale = Math.min(pictoZoneW * 0.44, (h - innerEdge * 2 - 12) * 0.36);
      const textLeft = -safeW / 2 + pictoZoneW + 4.5;
      const textRight = w / 2 - innerEdge - 2.0;
      captionCenterX = (textLeft + textRight) * 0.5;
      captionCenterY = 0;
      captionBoxW = Math.max(0, textRight - textLeft);
      captionBoxH = h - innerEdge * 2 - 10;
    } else if (hasCaption) {
      pictoCx = 0;
      pictoCy = h * 0.15;
      pictoScale = Math.min(safeW * 0.28, (h - innerEdge * 2) * 0.24);
      captionCenterX = 0;
      captionCenterY = -h * 0.26;
      captionBoxW = Math.max(0, w - (innerEdge + 2.0) * 2);
      captionBoxH = Math.max(14, (h - innerEdge * 2) * 0.28);
    } else {
      pictoCx = 0;
      pictoCy = 0;
      pictoScale = Math.min(safeW, h - innerEdge * 2 - 8) * 0.34;
    }

    totalW = w;
    totalH = h;
    if (hasCornerHoles) {
      const mx = w / 2 - holeInset;
      const my = h / 2 - holeInset;
      holeCenters.push([-mx, my], [mx, my], [-mx, -my], [mx, -my]);
    } else if (p.mountingKind === "hanging_top") {
      attachMountingLug(0, h / 2, 0, 1);
      totalH = h + lugOutOffset + lugR;
    } else if (p.mountingKind === "magnet_pockets") {
      holeCenters.push([-w * 0.3, 0], [w * 0.3, 0]);
    }
  } else {
    // =========================================================================
    // HINWEISSCHILD & ALLTAG (inkl. 3D-WLAN-QR-Code & Custom SVG Logo)
    // =========================================================================
    const w = Math.max(p.widthMm, INFO_MIN_WIDTH_MM);
    const h = Math.max(p.heightMm, INFO_MIN_HEIGHT_MM);
    reportRaisedSize("widthMm", p.widthMm, w, "Hinweisschilder brauchen diese Breite für Symbol und Textfeld.");
    reportRaisedSize("heightMm", p.heightMm, h, "Hinweisschilder brauchen diese Höhe für Symbol und Textfeld.");
    const cr = Math.min(p.cornerRadiusMm, Math.min(w, h) * 0.18);
    platePolys.push(roundedRectPoly(0, 0, w, h, cr, 8));

    const inset = 2.0;
    const frameW = 2.2;
    const innerEdge = inset + frameW; // 4.2 mm from edge
    borderRings.push({
      outer: roundedRectPoly(0, 0, w - inset * 2, h - inset * 2, Math.max(1.2, cr - 1.2), 7),
      inner: ensureCW(roundedRectPoly(0, 0, w - innerEdge * 2, h - innerEdge * 2, Math.max(0.8, cr - 2.6), 7)),
    });

    const hasCornerHoles = p.mountingKind === "corner_holes";
    const holeInset = Math.min(Math.min(w, h) * 0.22, Math.max(innerEdge + rHole + 2.4, 8.6));
    const safePadX = hasCornerHoles ? holeInset + rHole + 2.6 : innerEdge + 3.5;
    const safeLeft = -w / 2 + safePadX;
    const safeRight = w / 2 - safePadX;
    const safeW = Math.max(36, safeRight - safeLeft);

    const innerH = h - innerEdge * 2 - 4.0;
    if (infoShowsText) {
      const iconZoneW = p.wifiQrEnabled
        ? Math.min(innerH - 2.0, safeW * 0.44)
        : Math.min(innerH * 0.80, safeW * 0.30);
      pictoCx = safeLeft + iconZoneW * 0.5;
      pictoCy = 0;
      pictoScale = p.wifiQrEnabled ? iconZoneW * 0.5 : iconZoneW * 0.37;

      const divX = safeLeft + iconZoneW + 3.2;
      borderRings.push({ outer: rectPoly(divX, 0, 1.6, Math.max(16, innerH - 6.0)) });

      const textLeft = divX + 3.6;
      const textRight = w / 2 - innerEdge - 2.0;
      captionCenterX = (textLeft + textRight) * 0.5;
      captionCenterY = 0;
      captionBoxW = Math.max(0, textRight - textLeft);
      captionBoxH = Math.max(18, innerH - 4.0);
    } else {
      // Without text field the symbol or QR code sits centred on the plate (no divider)
      const iconZoneW = p.wifiQrEnabled ? Math.min(innerH - 2.0, safeW) : Math.min(innerH * 0.8, safeW * 0.6);
      pictoCx = 0;
      pictoCy = 0;
      pictoScale = p.wifiQrEnabled ? iconZoneW * 0.5 : iconZoneW * 0.37;
    }

    totalW = w;
    totalH = h;
    if (hasCornerHoles) {
      const mx = w / 2 - holeInset;
      const my = h / 2 - holeInset;
      holeCenters.push([-mx, my], [mx, my], [-mx, -my], [mx, -my]);
    } else if (p.mountingKind === "hanging_top") {
      attachMountingLug(0, h / 2, 0, 1);
      totalH = h + lugOutOffset + lugR;
    } else if (p.mountingKind === "magnet_pockets") {
      holeCenters.push([-w * 0.32, 0], [w * 0.32, 0]);
    }
  }

  let wifiQrCheck: Record<string, unknown> | null = null;
  let svgImportReport: Record<string, unknown> | null = null;
  let customSvgPolys: Poly2[] | null = null;
  let customSvgFillRule: "evenodd" | "nonzero" = "evenodd";

  if (p.wifiQrEnabled) {
    const ssid = p.wifiSsid ?? "";
    const wifiPayload = buildWifiQrPayload({
      ssid,
      password: p.wifiPassword ?? "",
      security: p.wifiSecurity ?? "WPA",
      hidden: Boolean(p.wifiHidden),
    });
    const qrFrameMm = Math.max(22, Number((pictoScale * 1.96).toFixed(2)));
    // Phone cameras expect dark modules on a light surface (G9). When the symbol colour is the lighter one, the
    // code is printed as a light symbol-coloured field with the modules left open, so the darker plate shows through.
    const qrAsLightField = relativeLuminance(p.materials.symbolHex) > relativeLuminance(p.materials.plateHex);
    const qrRes = buildAndVerifyQrGeometry({
      id: "din-wifi-qr",
      payloadKind: "text",
      payload: wifiPayload,
      errorCorrection: "M",
      frame: { xMm: pictoCx, yMm: pictoCy, widthMm: qrFrameMm, heightMm: qrFrameMm, rotationDeg: 0 },
      nozzleMm: 0.4,
      fieldPathPrefix: "/parameters/wifiQr",
      colors: qrAsLightField
        ? { moduleHex: p.materials.plateHex, backgroundHex: p.materials.symbolHex }
        : { moduleHex: p.materials.symbolHex, backgroundHex: p.materials.plateHex },
    });
    issues.push(...qrRes.issues);
    if (qrAsLightField && qrRes.polygons.length > 0) {
      symbolAddPolys.push(rectPoly(pictoCx, pictoCy, qrFrameMm, qrFrameMm));
      for (const sq of qrRes.polygons) symbolCutPolys.push(ensureCCW(sq));
    } else {
      for (const sq of qrRes.polygons) {
        symbolAddPolys.push(ensureCCW(sq));
      }
    }
    wifiQrCheck = {
      ssid,
      security: p.wifiSecurity ?? "WPA",
      payloadLength: wifiPayload.length,
      moduleCountN: qrRes.moduleCountN,
      moduleWidthMm: qrRes.moduleWidthMm,
      quietZoneModules: qrRes.quietZoneModules,
      frameMm: qrFrameMm,
      digitalDecodePassed: qrRes.digitalDecodePassed,
      polarity: qrAsLightField ? "dark_modules_open_in_light_field" : "dark_modules_raised",
    };
  } else if (p.customSvg && p.customSvg.trim().length > 0) {
    const svgRes = scaleSafeSvgPolygonsMm({
      rawSvg: p.customSvg,
      targetBoxMm: pictoScale * 1.85,
      cx: pictoCx,
      cy: pictoCy,
      mirrorX: false,
      nozzleMm: 0.4,
      fieldPath: "/parameters/customSvg",
    });
    issues.push(...svgRes.issues);
    svgImportReport = {
      ok: svgRes.ok,
      filename: p.customSvgName || "eigenes-logo.svg",
      contourCount: svgRes.contourCount,
      minFeatureMm: svgRes.minFeatureMm,
      minRecommendedMm: svgRes.minRecommendedMm,
      imported: svgRes.report.imported,
      converted: svgRes.report.converted,
      rejected: svgRes.report.rejected,
    };
    if (svgRes.ok && svgRes.polygons.length > 0) {
      customSvgPolys = svgRes.polygons;
      customSvgFillRule = svgRes.fillRule;
      symbolAddPolys.push(...svgRes.polygons.map(ensureCCW));
    }
  } else {
    const picto = buildDinPictogramPolygons(p.pictogram, pictoCx, pictoCy, pictoScale);
    symbolAddPolys.push(...picto.add);
    symbolCutPolys.push(...picto.cut);
    symbolOverlayPolys.push(...picto.overlay);
  }

  // Text is fitted into the caption box and kept clear of every drill hole incl. its countersink (G2/G3): it shrinks
  // down to the minimum size, then wraps, and is reported as a blocker instead of running over QR, frame or holes.
  const drilled = p.mountingKind === "corner_holes" || p.mountingKind === "hanging_top";
  const textPolys: Poly2[] = [];
  const textKeepOuts = drilled ? holeCenters.map(([xMm, yMm]) => ({ xMm, yMm, radiusMm: holeOuterRadiusMm })) : [];
  const captionLines: Array<{ text: string; targetSizeMm: number; centerYMm: number; slotHeightMm: number }> = [];
  if (hasCaption || infoShowsText) {
    const mainTxt = p.captionText || (p.signKind === "info" ? "HINWEIS" : "");
    const subTxt = p.subText;
    if (mainTxt && subTxt) {
      const mainSize = Math.min(10.5, captionBoxH * 0.38);
      const subSize = Math.min(7.2, captionBoxH * 0.27);
      const lineOffset = Math.min(captionBoxH * 0.22, mainSize * 0.82);
      const slotH = captionBoxH / 2;
      captionLines.push({ text: mainTxt, targetSizeMm: mainSize, centerYMm: captionCenterY + lineOffset, slotHeightMm: slotH });
      captionLines.push({ text: subTxt, targetSizeMm: subSize, centerYMm: captionCenterY - lineOffset, slotHeightMm: slotH });
    } else if (mainTxt) {
      const mainSize = Math.min(11.5, captionBoxH * 0.54);
      captionLines.push({ text: mainTxt, targetSizeMm: mainSize, centerYMm: captionCenterY, slotHeightMm: captionBoxH });
    }
  }
  const fittedText = fitTextLinesInBox({
    lines: captionLines,
    centerXMm: captionCenterX,
    maxWidthMm: Math.max(0, captionBoxW),
    minSizeMm: DIN_MIN_TEXT_SIZE_MM,
    keepOuts: textKeepOuts,
    clearanceMm: 1.0,
  });
  const textField = (text: string) => (text === p.subText ? "/parameters/subText" : "/parameters/captionText");
  for (const line of captionLines) reportMissingGlyphs(issues, line.text, textField(line.text));
  for (const poly of fittedText.polygons) {
    if (poly.length >= 3) textPolys.push(poly);
  }
  for (const line of fittedText.lines) {
    if (line.fits) continue;
    const fmt = (n: number) => String(Number(n.toFixed(1))).replace(".", ",");
    issues.push({
      code: "SIGN.TEXT_OVERFLOW",
      severity: "blocker",
      fieldPaths: [textField(line.text)],
      messageKey: `Text „${line.text}“ passt nicht auf das Schild: bei ${fmt(DIN_MIN_TEXT_SIZE_MM)} mm Schrift braucht er ${fmt(line.neededWidthMm)} mm, frei sind ${fmt(line.availableWidthMm)} mm${textKeepOuts.length ? " (Rahmen und Bohrungen ausgenommen)" : ""}.`,
      messageParams: { text: line.text, neededWidthMm: line.neededWidthMm, availableWidthMm: line.availableWidthMm, minSizeMm: DIN_MIN_TEXT_SIZE_MM },
      suggestedAction: "Text kürzen, Schild breiter wählen oder kleinere Bohrungen bzw. Aufhängung ohne Eckbohrungen verwenden.",
    });
  }

  let baseM = toManifold(platePolys, 0, tBase);
  if (!baseM) {
    throw new Error("SIGN.EMPTY_GEOMETRY: Grundplatte konnte nicht erzeugt werden.");
  }

  if (holeCenters.length > 0 && (p.mountingKind === "corner_holes" || p.mountingKind === "hanging_top")) {
    const drillSolids: any[] = [];
    for (const [hx, hy] of holeCenters) {
      drillSolids.push(Manifold.cylinder(zTop + 2.0, rHole, rHole, 28).translate([hx, hy, -1.0]));
      if (p.countersinkHoles) {
        const sinkDepth = sinkDepthMm;
        // True 90° full-angle countersink cone (radius expands 1:1 with depth) on the front face
        drillSolids.push(
          Manifold.cylinder(sinkDepth + 0.15, rHole, rHole + sinkDepth + 0.15, 28).translate([hx, hy, tBase - sinkDepth])
        );
      }
    }
    const drillUnion = Manifold.union(drillSolids);
    drillSolids.forEach((d) => d.delete());
    const nextBase = baseM.subtract(drillUnion);
    baseM.delete();
    drillUnion.delete();
    baseM = nextBase;
  } else if (holeCenters.length > 0 && p.mountingKind === "magnet_pockets") {
    const rMag = p.magnetDiameterMm / 2;
    const pocketDepth = magnetPocketDepth;
    const pockets = holeCenters.map(([hx, hy]) => Manifold.cylinder(pocketDepth + 0.2, rMag, rMag, 28).translate([hx, hy, -0.1]));
    const pocketUnion = Manifold.union(pockets);
    pockets.forEach((d) => d.delete());
    const nextBase = baseM.subtract(pocketUnion);
    baseM.delete();
    pocketUnion.delete();
    baseM = nextBase;
  }

  let borderM: any | null = null;
  let holeBorderOverlapMm3 = 0;
  if (borderRings.length > 0) {
    const ringSolids: any[] = [];
    for (const r of borderRings) {
      const cs = r.inner ? CrossSection.evenOdd([r.outer, r.inner]) : CrossSection.nonZero([ensureCCW(r.outer)]);
      ringSolids.push(cs.extrude(hRelief, 1).translate([0, 0, zMark]));
      cs.delete();
    }
    borderM = ringSolids.length === 1 ? ringSolids[0]! : Manifold.union(ringSolids);
    if (ringSolids.length > 1) ringSolids.forEach((s) => s.delete());
    if (holeCenters.length > 0 && (p.mountingKind === "corner_holes" || p.mountingKind === "hanging_top")) {
      const checkR = holeOuterRadiusMm + 0.4;
      const drills = holeCenters.map(([hx, hy]) => Manifold.cylinder(zTop + 2.0, checkR, checkR, 20).translate([hx, hy, -1.0]));
      const drillUnion = Manifold.union(drills);
      drills.forEach((d) => d.delete());
      const overlap = borderM.intersect(drillUnion);
      holeBorderOverlapMm3 = Number(overlap.volume().toFixed(4));
      overlap.delete();
      if (holeBorderOverlapMm3 > 0.001) {
        const trimmed = borderM.subtract(drillUnion);
        borderM.delete();
        borderM = trimmed;
      }
      drillUnion.delete();
    }
  }

  let pictoM: any | null = null;
  if (customSvgPolys && customSvgPolys.length > 0) {
    const csSvg =
      customSvgFillRule === "evenodd"
        ? CrossSection.evenOdd(customSvgPolys)
        : CrossSection.nonZero(customSvgPolys.map(ensureCCW));
    pictoM = csSvg.extrude(hRelief, 1).translate([0, 0, zMark]);
    csSvg.delete();
  } else {
    pictoM = subtractPolys(symbolAddPolys, symbolCutPolys, zMark, hRelief);
    if (symbolOverlayPolys.length > 0) {
      const ovM = toManifold(symbolOverlayPolys, zMark, hRelief);
      if (ovM) {
        if (pictoM) {
          const merged = Manifold.union([pictoM, ovM]);
          pictoM.delete();
          ovM.delete();
          pictoM = merged;
        } else {
          pictoM = ovM;
        }
      }
    }
  }
  let textM: any | null = null;
  if (textPolys.length > 0) {
    const csT = CrossSection.evenOdd(textPolys);
    textM = csT.extrude(hRelief, 1).translate([0, 0, zMark]);
    csT.delete();
  }
  if (p.flatMarking) {
    const plate = baseM;
    const markings = [borderM, pictoM, textM].filter(Boolean);
    if (markings.length > 0) baseM = sinkMarking(plate, Manifold.union(markings)).body;
    [borderM, pictoM, textM] = [borderM, pictoM, textM].map((m) => m && sinkMarking(plate, m).marking);
    if (markings.length > 0) reportShallowFlatMarking(issues, "SIGN.FLAT_SHALLOW", "/parameters/plateThicknessMm", flatDepth, 2);
    if (borderM) reportFlatMarkingColor(issues, "SIGN.FLAT_SAME_COLOR", "/parameters/materials", p.materials.plateHex, p.materials.borderHex);
    if (pictoM || textM) reportFlatMarkingColor(issues, "SIGN.FLAT_SAME_COLOR", "/parameters/materials", p.materials.plateHex, p.materials.symbolHex);
  }
  parts.push(
    buildGeometryPart("sign_plate", "Schild-Grundplatte", "body", extractSolidFromManifold(baseM), p.materials.plateHex, ["sign_plate"])
  );

  const sameBorderAndSymbol = p.materials.borderHex.toUpperCase() === p.materials.symbolHex.toUpperCase();
  if (sameBorderAndSymbol) {
    const toMerge = [borderM, pictoM, textM].filter(Boolean);
    if (toMerge.length > 0) {
      const merged = toMerge.length === 1 ? toMerge[0]! : Manifold.union(toMerge);
      if (toMerge.length > 1) toMerge.forEach((m) => m.delete());
      if (merged.volume() > 0.05) {
        parts.push(
          buildGeometryPart("sign_relief", "Rahmen, Piktogramm & Text", "insert", extractSolidFromManifold(merged), p.materials.symbolHex, ["sign_relief"])
        );
      }
      merged.delete();
    }
  } else {
    if (borderM && borderM.volume() > 0.05) {
      parts.push(
        buildGeometryPart(
          "sign_border",
          p.signKind === "prohibition" ? "DIN-Verbotsring & Balken" : "DIN-Rahmen",
          "insert",
          extractSolidFromManifold(borderM),
          p.materials.borderHex,
          ["sign_border"]
        )
      );
    }
    const symList = [pictoM, textM].filter(Boolean);
    if (symList.length > 0) {
      let symMerged = symList.length === 1 ? symList[0]! : Manifold.union(symList);
      if (symList.length > 1) symList.forEach((m) => m.delete());
      // Guarantee 0.000 mm³ multi-color overlap with border/prohibition slash for clean AMS/MMU 3MF slicing!
      if (borderM) {
        const cleanSym = symMerged.subtract(borderM);
        symMerged.delete();
        symMerged = cleanSym;
      }
      if (symMerged.volume() > 0.05) {
        parts.push(
          buildGeometryPart("sign_symbol", "Piktogramm & Beschriftung", "insert", extractSolidFromManifold(symMerged), p.materials.symbolHex, ["sign_symbol"])
        );
      }
      symMerged.delete();
    }
    if (borderM) borderM.delete();
  }

  baseM.delete();

  const geomIssues = validateGeometryParts(parts, {}, req);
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
    : [totalW, totalH, zTop];

  const g2 = evaluatePrintabilityG2({
    parts,
    dimensionsMm: dims,
    printerId: p.printerProfileId,
    materialId: p.materialId,
    minWallMm: Math.min(tBase, 1.6),
    riskClass: "signage_non_certified",
    calibrationFixtureAvailable: false,
  });
  issues.push(...g2.issues);

  const svgHalfW = totalW * 0.58;
  const svgHalfH = totalH * 0.58;
  const polyToSvgPath = (poly: Poly2) =>
    poly.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${(-y).toFixed(1)}`).join(" ") + " Z";
  const svgTopView = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(-svgHalfW).toFixed(1)} ${(-svgHalfH).toFixed(1)} ${(svgHalfW * 2).toFixed(1)} ${(svgHalfH * 2).toFixed(1)}">`,
    ...platePolys.map((pl) => `<path d="${polyToSvgPath(pl)}" fill="${p.materials.plateHex}" stroke="#334155" stroke-width="0.6" />`),
    ...borderRings.map((r) =>
      r.inner
        ? `<path d="${polyToSvgPath(r.outer)} ${polyToSvgPath(r.inner)}" fill="${p.materials.borderHex}" fill-rule="evenodd" />`
        : `<path d="${polyToSvgPath(r.outer)}" fill="${p.materials.borderHex}" />`
    ),
    ...(customSvgPolys && customSvgPolys.length > 0
      ? [`<path d="${customSvgPolys.map(polyToSvgPath).join(" ")}" fill="${p.materials.symbolHex}" fill-rule="${customSvgFillRule}" />`]
      : symbolAddPolys.map((pl) => `<path d="${polyToSvgPath(pl)}" fill="${p.materials.symbolHex}" />`)),
    ...symbolCutPolys.map((pl) => `<path d="${polyToSvgPath(pl)}" fill="${p.materials.plateHex}" />`),
    ...symbolOverlayPolys.map((pl) => `<path d="${polyToSvgPath(pl)}" fill="${p.materials.symbolHex}" />`),
    textPolys.length ? `<path d="${textPolys.map(polyToSvgPath).join(" ")}" fill="${p.materials.symbolHex}" fill-rule="evenodd" />` : "",
    ...(p.mountingKind === "corner_holes" || p.mountingKind === "hanging_top"
      ? holeCenters.map(
          ([hx, hy]) =>
            `<circle cx="${hx.toFixed(2)}" cy="${(-hy).toFixed(2)}" r="${rHole.toFixed(2)}" fill="#ffffff" stroke="#475569" stroke-width="0.6" />`
        )
      : []),
    "</svg>",
  ].join("");

  return {
    requestId: req.requestId,
    revisionId: req.revisionId,
    inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: dims,
    issues,
    svgTopView,
    metadata: {
      signKind: p.signKind,
      pictogram: p.pictogram,
      mountingKind: p.mountingKind,
      holeCount: p.mountingKind === "corner_holes" || p.mountingKind === "hanging_top" ? holeCenters.length : 0,
      holeBorderOverlapMm3,
      countersinkHoles: Boolean(p.countersinkHoles),
      wifiQrEnabled: Boolean(p.wifiQrEnabled),
      ...(wifiQrCheck ? { wifiQrCheck } : {}),
      ...(svgImportReport ? { svgImportReport } : {}),
      colorCount: parts.length,
      supportFree: true,
      qualityGates: g2.gate,
      riskNotice: RISK_CLASS_NOTICES.signage_non_certified,
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "DIN-/Hinweisschild-Parameter gültig." },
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

// === 16 CURATED FLAGSHIP DIN / ISO-7010 & HINWEISSCHILDER TEMPLATES ===

export const CURATED_DIN_SIGN_TEMPLATES: CuratedDinSignTemplate[] = [
  // DIN Warnschilder (Gelb/Schwarz Dreieck)
  {
    templateId: "tpl-din-warn-heisse-duese",
    slug: "din-warnschild-heisse-duese-3d-drucker",
    title: "Warnschild „Heiße Düse · 3D-Drucker“ (angelehnt an ISO 7010 W017)",
    summary: "Klassisches gelb-schwarzes Warndreieck (angelehnt an ISO 7010) mit Hitze-Piktogramm und Textleiste für 3D-Drucker-Einhausungen.",
    useCase: "Werkstatt, 3D-Drucker-Regal & Maker-Space",
    category: "Beschriftungen & Schilder",
    subcategory: "Warnschilder",
    approximateDimensionsMm: "92 × 121 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_DIN_SIGN_PARAMS },
  },
  {
    templateId: "tpl-din-warn-spannung",
    slug: "din-warnschild-elektrische-spannung-w012",
    title: "Warnschild „Elektrische Spannung“ (angelehnt an ISO 7010 W012)",
    summary: "Gelbes Warndreieck mit Blitz-Piktogramm und Beschriftungsfeld für Sicherungskasten, Netzteil oder Schaltschrank.",
    useCase: "Elektroverteilung, Schaltschrank & Werkstatt",
    category: "Beschriftungen & Schilder",
    subcategory: "Warnschilder",
    approximateDimensionsMm: "92 × 121 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      pictogram: "electricity",
      captionText: "HOCHSPANNUNG",
      subText: "LEBENSGEFAHR",
    },
  },
  {
    templateId: "tpl-din-warn-laser",
    slug: "din-warnschild-laserstrahl-w004",
    title: "Warnschild „Warnung vor Laserstrahl“ (angelehnt an ISO 7010 W004)",
    summary: "Laser-Warnschild mit klarem 3D-Strahlen-Piktogramm für Lasergravierer & Werkstatt-Türen.",
    useCase: "Lasergravierer, CNC & Maker-Werkstatt",
    category: "Beschriftungen & Schilder",
    subcategory: "Warnschilder",
    approximateDimensionsMm: "92 × 121 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      pictogram: "laser",
      captionText: "LASERSTRAHL",
      subText: "SCHUTZBRILLE PFLICHT",
    },
  },
  {
    templateId: "tpl-din-warn-lipo-akku",
    slug: "din-warnschild-akku-ladestation-w026",
    title: "Warnschild „LiPo / Akku-Ladestation“ (angelehnt an ISO 7010 W026)",
    summary: "Kompaktes Warndreieck mit Akku-Piktogramm für RC-LiPo-Koffer, Werkzeug-Ladestationen und E-Bike-Ecken.",
    useCase: "Akku-Schrank, Garage & RC-Werkstatt",
    category: "Beschriftungen & Schilder",
    subcategory: "Warnschilder",
    approximateDimensionsMm: "86 × 114 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      widthMm: 86,
      pictogram: "battery",
      captionText: "AKKU-LADEPLATZ",
      subText: "NICHT UNBEAUFSICHTIGT",
      mountingKind: "magnet_pockets",
    },
  },
  {
    templateId: "tpl-din-warn-allgemein",
    slug: "din-warnschild-achtung-allgemein-w001",
    title: "Warnschild „Achtung Gefahr!“ (angelehnt an ISO 7010 W001)",
    summary: "Reines Warndreieck (angelehnt an ISO 7010) mit Ausrufezeichen ohne Textleiste — ideal für Maschinen, Kisten & Türen.",
    useCase: "Universal-Warnung, Maschinen & Lager",
    category: "Beschriftungen & Schilder",
    subcategory: "Warnschilder",
    approximateDimensionsMm: "93,8 × 82,5 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      widthMm: 88,
      pictogram: "exclamation",
      includeCaption: false,
      captionText: "",
      subText: "",
    },
  },

  // DIN Verbots- & Gebotsschilder (Roter Kreis + Blauer Kreis)
  {
    templateId: "tpl-din-verbot-rauchen",
    slug: "din-verbotsschild-rauchen-verboten-p002",
    title: "Verbotsschild „Rauchen verboten“ (angelehnt an ISO 7010 P002)",
    summary: "Runder Verbotskreis (angelehnt an ISO 7010) mit rotem Schrägbalken, schwarzem Zigaretten-Piktogramm und optionaler Textleiste.",
    useCase: "Eingang, Werkstatt, Garage & Balkon",
    category: "Beschriftungen & Schilder",
    subcategory: "Verbotsschilder",
    approximateDimensionsMm: "90 × 114 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "prohibition",
      pictogram: "no_smoking",
      widthMm: 90,
      captionText: "RAUCHEN VERBOTEN",
      subText: "",
      materials: { plateHex: "#F8FAFC", borderHex: "#DC2626", symbolHex: "#111827" },
    },
  },
  {
    templateId: "tpl-din-verbot-zutritt",
    slug: "din-verbotsschild-zutritt-verboten-p006",
    title: "Verbotsschild „Zutritt verboten“ (angelehnt an DIN 4844-2 D-P006)",
    summary: "Verbotsschild mit abwehrender Person (eigenes Symbol, angelehnt an D-P006 aus DIN 4844-2) für Technikräume, Lager und Privatbereiche.",
    useCase: "Technikraum, Lager & Privatbereich",
    category: "Beschriftungen & Schilder",
    subcategory: "Verbotsschilder",
    approximateDimensionsMm: "90 × 119 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "prohibition",
      pictogram: "no_entry",
      widthMm: 90,
      captionText: "ZUTRITT VERBOTEN",
      subText: "NUR FÜR BEFUGTE",
      materials: { plateHex: "#F8FAFC", borderHex: "#DC2626", symbolHex: "#111827" },
    },
  },
  {
    templateId: "tpl-din-verbot-nicht-beruehren",
    slug: "din-verbotsschild-nicht-beruehren-p010",
    title: "Verbotsschild „Nicht berühren“ (angelehnt an ISO 7010 P010)",
    summary: "Schützt 3D-Druckbett, frisch lackierte Teile oder Messen-Exponate vor versehentlichem Anfassen.",
    useCase: "3D-Drucker, Ausstellung & Messe",
    category: "Beschriftungen & Schilder",
    subcategory: "Verbotsschilder",
    approximateDimensionsMm: "84 × 108 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "prohibition",
      pictogram: "no_touch",
      widthMm: 84,
      captionText: "NICHT BERÜHREN",
      subText: "",
      materials: { plateHex: "#F8FAFC", borderHex: "#DC2626", symbolHex: "#111827" },
    },
  },
  {
    templateId: "tpl-din-gebot-schutzbrille",
    slug: "din-gebotsschild-schutzbrille-tragen-m004",
    title: "Gebotsschild „Schutzbrille tragen“ (angelehnt an ISO 7010 M004)",
    summary: "Klassisches blau-weißes Gebotsschild (angelehnt an ISO 7010) mit 3D-Brillen-Piktogramm für Fräse, Säge & Schleifplatz.",
    useCase: "Holz-, Metall- & Laser-Werkstatt",
    category: "Beschriftungen & Schilder",
    subcategory: "Gebotsschilder",
    approximateDimensionsMm: "90 × 119 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "mandatory",
      pictogram: "goggles",
      widthMm: 90,
      captionText: "SCHUTZBRILLE",
      subText: "IN DER WERKSTATT",
      materials: { plateHex: "#1D4ED8", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-din-gebot-gehoerschutz",
    slug: "din-gebotsschild-gehoerschutz-m003",
    title: "Gebotsschild „Gehörschutz tragen“ (angelehnt an ISO 7010 M003)",
    summary: "Rundes blaues Sicherheitsgebot mit Kopfhörer-Piktogramm für Kreissäge, Kompressor oder CNC-Fräse.",
    useCase: "Werkstatt, Garage & Maschinenraum",
    category: "Beschriftungen & Schilder",
    subcategory: "Gebotsschilder",
    approximateDimensionsMm: "90 × 119 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "mandatory",
      pictogram: "ear_protection",
      widthMm: 90,
      captionText: "GEHÖRSCHUTZ",
      subText: "TRAGEN",
      materials: { plateHex: "#1D4ED8", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
    },
  },

  // DIN Rettungs- & Brandschutzschilder (Grün & Feuerwehrrot)
  {
    templateId: "tpl-din-rettung-erste-hilfe",
    slug: "din-rettungsschild-erste-hilfe-e003",
    title: "Rettungsschild „Erste Hilfe“ (angelehnt an ISO 7010 E003)",
    summary: "Grünes Erste-Hilfe-Schild mit weißem Schweizer Kreuz & Rahmen für Verbandskasten und Werkstatt.",
    useCase: "Verbandskasten, Büro & Werkstatt",
    category: "Beschriftungen & Schilder",
    subcategory: "Rettungs- & Brandschutzschilder",
    approximateDimensionsMm: "110 × 68 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "rescue",
      pictogram: "first_aid",
      widthMm: 110,
      heightMm: 68,
      captionText: "ERSTE HILFE",
      subText: "VERBANDSKASTEN",
      materials: { plateHex: "#15803D", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-din-rettung-notausgang",
    slug: "din-rettungsschild-notausgang-pfeil-e001",
    title: "Rettungsschild „Notausgang →“ (angelehnt an ISO 7010 E002)",
    summary: "Querformatiges grünes Fluchtwegschild mit Richtungspfeil und klarer 3D-Beschriftung.",
    useCase: "Flur, Keller, Vereinsheim & Werkstatt",
    category: "Beschriftungen & Schilder",
    subcategory: "Rettungs- & Brandschutzschilder",
    approximateDimensionsMm: "130 × 64 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "rescue",
      pictogram: "exit_arrow",
      widthMm: 130,
      heightMm: 64,
      captionText: "NOTAUSGANG",
      subText: "FLUCHTWEG FREIHALTEN",
      materials: { plateHex: "#15803D", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-din-brandschutz-feuerloescher",
    slug: "din-brandschutzschild-feuerloescher-f001",
    title: "Brandschutzschild „Feuerlöscher“ (angelehnt an ISO 7010 F001)",
    summary: "Signalrotes Brandschutzschild mit weißem Feuerlöscher-Piktogramm für Garage, Heizungskeller & Werkstatt.",
    useCase: "Garage, Werkstatt & Treppenhaus",
    category: "Beschriftungen & Schilder",
    subcategory: "Rettungs- & Brandschutzschilder",
    approximateDimensionsMm: "110 × 68 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "rescue",
      pictogram: "fire_extinguisher",
      widthMm: 110,
      heightMm: 68,
      captionText: "FEUERLÖSCHER",
      subText: "STANDORT",
      materials: { plateHex: "#DC2626", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
    },
  },

  // Hinweisschilder & Alltag (Rechteckig Mehrfarbig)
  {
    templateId: "tpl-hinweis-keine-werbung",
    slug: "hinweisschild-keine-werbung-briefkasten",
    title: "Hinweisschild „Keine Werbung & Zeitungen“",
    summary: "Wetterfestes Briefkastenschild mit durchgestrichenem Umschlag-Piktogramm — flache Rückseite zum Aufkleben.",
    useCase: "Briefkasten & Haustür",
    category: "Beschriftungen & Schilder",
    subcategory: "Hinweisschilder & Alltag",
    approximateDimensionsMm: "110 × 44 × 3,2 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "info",
      pictogram: "no_ads",
      widthMm: 110,
      heightMm: 44,
      plateThicknessMm: 2.4,
      mountingKind: "none",
      captionText: "KEINE WERBUNG",
      subText: "UND KOSTENLOSE ZEITUNGEN",
      materials: { plateHex: "#1E293B", borderHex: "#F97316", symbolHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-hinweis-videoueberwachung",
    slug: "hinweisschild-videoueberwachung-grundstueck",
    title: "Hinweisschild „Videoüberwachung“",
    summary: "Rechteckiges Hinweisschild mit Kamera-Piktogramm und 4 Eckbohrungen für Hofeinfahrt, Garten oder Lager.",
    useCase: "Hofeinfahrt, Haustür & Gewerbe",
    category: "Beschriftungen & Schilder",
    subcategory: "Hinweisschilder & Alltag",
    approximateDimensionsMm: "130 × 56 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "info",
      pictogram: "camera",
      widthMm: 130,
      heightMm: 56,
      captionText: "VIDEOÜBERWACHUNG",
      subText: "PRIVATGRUNDSTÜCK",
      materials: { plateHex: "#1E3A8A", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-hinweis-bitte-nicht-stoeren",
    slug: "hinweisschild-bitte-nicht-stoeren-homeoffice",
    title: "Hinweisschild „Bitte nicht stören · Meeting“",
    summary: "Schickes Türschild mit Mond-Piktogramm für Homeoffice, Video-Calls oder Kinderzimmer — mit Aufhängeloch.",
    useCase: "Homeoffice, Büro & Zimmertür",
    category: "Beschriftungen & Schilder",
    subcategory: "Hinweisschilder & Alltag",
    approximateDimensionsMm: "126 × 60,6 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "info",
      pictogram: "moon",
      widthMm: 126,
      heightMm: 52,
      mountingKind: "hanging_top",
      captionText: "BITTE NICHT STÖREN",
      subText: "MEETING / AUFNAHME LÄUFT",
      materials: { plateHex: "#1E293B", borderHex: "#F97316", symbolHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-hinweis-wlan-3d-qr",
    slug: "hinweisschild-wlan-gaeste-3d-qr-code",
    title: "WLAN-Hinweisschild mit echtem 3D-QR-Code",
    summary: "Direkt scannbares Gäste-WLAN-Schild: SSID & Passwort eingeben → erzeugt geprüften 3D-WiFi-QR-Code inkl. Ruhezone & Rücklesetest.",
    useCase: "Gästezimmer, Ferienwohnung, Büro, Café & Werkstatt",
    category: "Beschriftungen & Schilder",
    subcategory: "Hinweisschilder & Alltag",
    approximateDimensionsMm: "148 × 72 × 3,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_DIN_SIGN_PARAMS,
      signKind: "info",
      pictogram: "wifi",
      widthMm: 148,
      heightMm: 72,
      mountingKind: "magnet_pockets",
      captionText: "GÄSTE-WLAN",
      subText: "EINFACH SCANNEN",
      wifiQrEnabled: true,
      wifiSsid: "Gaeste-WLAN",
      wifiPassword: "Willkommen2026",
      wifiSecurity: "WPA",
      wifiHidden: false,
      materials: { plateHex: "#F8FAFC", borderHex: "#1E293B", symbolHex: "#111827" },
    },
  },
];

export const DIN_SIGNS_MANIFEST: ModuleManifest = {
  moduleId: DIN_SIGNS_MODULE_ID,
  moduleVersion: DIN_SIGNS_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/din-signs/1.0.0/parameters.json",
  editorEntry: "internal://modules/din-signs/editor",
  validateEntry: "internal://modules/din-signs/validate",
  buildEntry: "internal://modules/din-signs/build",
  templateProvider: "internal://modules/din-signs/templates",
  moderationChecklistRef: "internal://checklists/din-signs/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const DIN_SIGNS_RELEASE: ModuleRelease = {
  releaseId: "din-signs-1.1.0-r1",
  moduleId: DIN_SIGNS_MODULE_ID,
  moduleVersion: DIN_SIGNS_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-din-signs-1.1.0-iso7010-warning-prohibition-mandatory-rescue-info").digest("hex"),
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

export function registerDinSignsModule(platform: ForgePlatform): void {
  const impl: RegisteredModuleImplementation = {
    manifest: DIN_SIGNS_MANIFEST,
    release: DIN_SIGNS_RELEASE,
    supersedes: ["1.0.0"],
    defaultParameters: DEFAULT_DIN_SIGN_PARAMS as unknown as Record<string, unknown>,
    validateParameters: validateDinSignParameters,
    buildGeometry: buildDinSignGeometry,
    moderationChecklist: [
      { id: "sign-clear", label: "Piktogramm & Beschriftung gut lesbar und ohne Überlappung", required: true },
      { id: "sign-legal", label: "Keine irreführende amtliche Kennzeichnung / kein Verstoß gegen Nutzungsbedingungen", required: true },
    ],
  };
  platform.registry.register(impl);

  const now = "2026-12-16T19:00:00.000Z";
  let sort = 18;
  for (const tpl of CURATED_DIN_SIGN_TEMPLATES) {
    if (!tpl.publishToPublicCatalog) continue;
    platform.db.db
      .prepare(
        `INSERT INTO public_catalog_entries
         (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CC0 1.0 (Frei nutzbar)', 'published', ?, ?, ?, ?)
         ${REFRESH_BUILTIN_CATALOG_ENTRY_SQL}`
      )
      .run(
        tpl.slug,
        tpl.templateId,
        `tpl-rev-${tpl.templateId}-1`,
        DIN_SIGNS_MODULE_ID,
        DIN_SIGNS_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.subcategory,
        tpl.approximateDimensionsMm,
        "",
        JSON.stringify({ parameters: tpl.parameters }),
        sort++,
        now,
        now,
        now
      );
  }
}
