import type { GeometryPart, GeometryRequest, GeometryResult, StructuredIssue } from "@funkonext/contracts";
import { buildVolumeHint, computeCylindricalTargetDiameterMm, computePrismaticSignedOffsetMm, mmText } from "@funkonext/contracts";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  extractSolidFromManifold,
  withManifoldScope,
  type ManifoldWasm,
  validateGeometryParts,
} from "@funkonext/geometry";
import { validateSparePartsParameters } from "./schema.js";
import type { ResolvedReferenceMeasurement, SpareInterfaceSpec, SparePartsParameters } from "./types.js";

const WALL_LABELS: Record<string, string> = {
  wallThicknessMm: "Die Wand",
  hollowWallMm: "Die Wand",
  endThicknessMm: "Der Boden",
  flangeThicknessMm: "Der Rand",
  soleThicknessMm: "Die Sohle",
  padThicknessMm: "Die Auflage",
  gripWidthMm: "Der Griff",
  gripThicknessMm: "Der Griff",
};

/** A printed line is about 0.4 mm wide: thinner walls are left out, single ones break easily. Zero means there is none. */
function thinWallIssues(p: SparePartsParameters): StructuredIssue[] {
  return Object.entries(p.body).flatMap(([key, value]): StructuredIssue[] => {
    const label = WALL_LABELS[key];
    if (!label || typeof value !== "number" || value <= 0 || value >= 0.8) return [];
    const tooThin = value < 0.4;
    return [
      {
        code: "SPARE.WALL_TOO_THIN",
        severity: tooThin ? "blocker" : "warning",
        fieldPaths: [`/parameters/body/${key}`],
        messageKey: "errors.spare.wallTooThin",
        suggestedAction: `${label} ist nur ${mmText(value)} mm dick. ${tooThin ? "So dünn kann kein üblicher Drucker drucken. Nimm mindestens 0,8 mm." : "Ab 0,8 mm hält es deutlich besser."}`,
      },
    ];
  });
}

export type ReferenceObjectResolver = (
  referenceObjectRevisionId: string,
  actorUserId?: string
) =>
  | { ok: true; data: ResolvedReferenceMeasurement }
  | { ok: false; code: "CORE.REF_OBJECT_FORBIDDEN" | "CORE.REF_OBJECT_NOT_FOUND"; message: string };

function makeRectPoly(w: number, h: number): Array<[number, number]> {
  const hw = w / 2;
  const hh = h / 2;
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
}

function makeRoundedRectPoly(w: number, h: number, r: number, cornerSteps = 12): Array<[number, number]> {
  if (r <= 1e-4) return makeRectPoly(w, h);
  const cr = Math.min(r, w / 2 - 0.01, h / 2 - 0.01);
  const hw = w / 2;
  const hh = h / 2;
  const corners = [
    { cx: hw - cr, cy: -hh + cr, s: -Math.PI / 2, e: 0 },
    { cx: hw - cr, cy: hh - cr, s: 0, e: Math.PI / 2 },
    { cx: -hw + cr, cy: hh - cr, s: Math.PI / 2, e: Math.PI },
    { cx: -hw + cr, cy: -hh + cr, s: Math.PI, e: (3 * Math.PI) / 2 },
  ];
  const pts: Array<[number, number]> = [];
  for (const c of corners) {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = c.s + (c.e - c.s) * (i / cornerSteps);
      pts.push([c.cx + Math.cos(a) * cr, c.cy + Math.sin(a) * cr]);
    }
  }
  return pts;
}

function makeCirclePoly(diameterMm: number, segs: number): Array<[number, number]> {
  const r = diameterMm / 2;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

function buildDProfileSection(wasm: any, diameterMm: number, flatHeightMm: number, segs: number): any {
  const r = diameterMm / 2;
  const circle = wasm.CrossSection.evenOdd([makeCirclePoly(diameterMm, segs)]);
  const flatX = flatHeightMm - r; // Opposite circular edge at -r, flat plane at x = flatHeightMm - r
  const clipW = diameterMm * 2;
  const clipRect = wasm.CrossSection.evenOdd([
    [
      [flatX - clipW, -diameterMm],
      [flatX, -diameterMm],
      [flatX, diameterMm],
      [flatX - clipW, diameterMm],
    ],
  ]);
  const dSec = circle.intersect(clipRect);
  circle.delete();
  clipRect.delete();
  return dSec;
}

function sectionExtents(sec: any): { width: number; height: number; minX: number; maxX: number; minY: number; maxY: number } {
  const polys = sec.toPolygons() as Array<Array<[number, number]>>;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const poly of polys) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) return { width: 0, height: 0, minX: 0, maxX: 0, minY: 0, maxY: 0 };
  return { width: maxX - minX, height: maxY - minY, minX, maxX, minY, maxY };
}

function offsetSectionSafe(
  sec: any,
  deltaMm: number,
  segs: number,
  issues: StructuredIssue[],
  fieldPath: string
): any | null {
  const out = Math.abs(deltaMm) < 1e-6 ? sec.offset(0, "Round", 2.0, segs) : sec.offset(deltaMm, "Round", 2.0, segs);
  if (out.isEmpty() || out.area() < 0.25) {
    out.delete();
    issues.push({
      code: "SPARE.OFFSET_COLLAPSE",
      severity: "blocker",
      fieldPaths: [fieldPath],
      messageKey: "errors.spare.offsetCollapse",
      suggestedAction: "Das Konturspiel oder der Eckradius lässt das Profil kollabieren. Werte anpassen.",
    });
    return null;
  }
  const comps = out.decompose();
  const count = comps.length;
  for (const c of comps) c.delete();
  if (count !== 1) {
    out.delete();
    issues.push({
      code: "SPARE.OFFSET_COLLAPSE",
      severity: "blocker",
      fieldPaths: [fieldPath],
      messageKey: "errors.spare.offsetFragmented",
      suggestedAction: "Konturoffset zerfällt in mehrere getrennte Flächen. Spiel oder Grundmaß prüfen.",
    });
    return null;
  }
  return out;
}

/**
 * Builds a stepped linear loft (clean watertight tapered bevel) between two concentric 2D sections or radii.
 */
function buildRoundLeadInCone(
  wasm: any,
  rBottom: number,
  rTop: number,
  zBottom: number,
  heightMm: number,
  segs: number
): any {
  return wasm.Manifold.cylinder(heightMm, rBottom, rTop, segs, false).translate([0, 0, zBottom]);
}

function buildPrismaticTaperSlices(
  wasm: any,
  baseSec: any,
  startOffsetMm: number,
  endOffsetMm: number,
  zBottom: number,
  heightMm: number,
  segs: number,
  steps = 6
): any {
  const solids: any[] = [];
  const dz = heightMm / steps;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const off = startOffsetMm + (endOffsetMm - startOffsetMm) * t;
    const s = Math.abs(off) < 1e-6 ? baseSec : baseSec.offset(off, "Round", 2.0, segs);
    if (!s.isEmpty()) {
      solids.push(wasm.Manifold.extrude(s, dz + 0.015).translate([0, 0, zBottom + i * dz]));
    }
    if (s !== baseSec) s.delete();
  }
  if (solids.length === 0) return null;
  if (solids.length === 1) return solids[0]!;
  const merged = wasm.Manifold.union(solids);
  for (const s of solids) s.delete();
  return merged;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildSpareSvgDiagram(
  title: string,
  derived: Record<string, unknown>,
  colorHex: string,
  outlinePolys?: Array<Array<[number, number]>>,
  innerPolys?: Array<Array<[number, number]>>
): string {
  const toPath = (polys?: Array<Array<[number, number]>>) => {
    if (!polys?.length) return "";
    return polys
      .filter((p) => p.length >= 3)
      .map((poly) => poly.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${(-y).toFixed(2)}`).join(" ") + " Z")
      .join(" ");
  };

  let maxR = 16;
  for (const poly of outlinePolys ?? []) {
    for (const [x, y] of poly) maxR = Math.max(maxR, Math.abs(x), Math.abs(y));
  }
  const pad = Math.max(6, maxR * 0.45);
  const span = (maxR + pad) * 2;
  const captionParts: string[] = [];
  if (typeof derived.innerDiameterMm === "number") captionParts.push(`Innen-Ø ${mmText(derived.innerDiameterMm)} mm`);
  if (typeof derived.outerDiameterMm === "number") captionParts.push(`Außen-Ø ${mmText(derived.outerDiameterMm)} mm`);
  if (typeof derived.totalHeightMm === "number") captionParts.push(`Höhe ${mmText(derived.totalHeightMm)} mm`);
  if (typeof derived.straightFitZoneLengthMm === "number") captionParts.push(`Passzone ${mmText(derived.straightFitZoneLengthMm)} mm`);
  const caption = escapeXml(captionParts.join(" · ") || title);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(-maxR - pad).toFixed(2)} ${(-maxR - pad).toFixed(2)} ${span.toFixed(2)} ${span.toFixed(2)}" width="100%" height="100%" role="img" aria-label="${escapeXml(title)}">`,
    `<line x1="${(-maxR - pad * 0.6).toFixed(2)}" y1="0" x2="${(maxR + pad * 0.6).toFixed(2)}" y2="0" stroke="#cbd5e1" stroke-width="0.25" stroke-dasharray="1.5 1"/>`,
    `<line x1="0" y1="${(-maxR - pad * 0.6).toFixed(2)}" x2="0" y2="${(maxR + pad * 0.6).toFixed(2)}" stroke="#cbd5e1" stroke-width="0.25" stroke-dasharray="1.5 1"/>`,
    outlinePolys?.length ? `<path d="${toPath(outlinePolys)}" fill="${escapeXml(colorHex)}" fill-opacity="0.88" stroke="#0f172a" stroke-width="0.35"/>` : "",
    innerPolys?.length ? `<path d="${toPath(innerPolys)}" fill="#f8fafc" stroke="#334155" stroke-width="0.35"/>` : "",
    `<text x="0" y="${(maxR + pad * 0.72).toFixed(2)}" text-anchor="middle" font-size="${Math.max(2.2, maxR * 0.14).toFixed(2)}" font-family="sans-serif" fill="#475569">${caption}</text>`,
    `</svg>`,
  ].join("");
}

function resolveInterfaceMeasurement(
  iface: SpareInterfaceSpec,
  actorUserId: string | undefined,
  resolveRef: ReferenceObjectResolver | undefined,
  issues: StructuredIssue[]
): ResolvedReferenceMeasurement | null {
  if (iface.source.kind === "design_values") {
    const vals: Record<string, number> = {};
    if (iface.source.diameterMm !== undefined) vals.diameterMm = iface.source.diameterMm;
    if (iface.source.widthMm !== undefined) vals.widthMm = iface.source.widthMm;
    if (iface.source.heightMm !== undefined) vals.heightMm = iface.source.heightMm;
    if (iface.source.cornerRadiusMm !== undefined) vals.cornerRadiusMm = iface.source.cornerRadiusMm;
    if (iface.source.flatHeightMm !== undefined) vals.flatHeightMm = iface.source.flatHeightMm;
    if (iface.source.availableLengthMm !== undefined) vals.availableLengthMm = iface.source.availableLengthMm;
    if (iface.source.availableDepthMm !== undefined) vals.availableDepthMm = iface.source.availableDepthMm;
    if (iface.source.holeCenterDistanceMm !== undefined) vals.holeCenterDistanceMm = iface.source.holeCenterDistanceMm;
    if (iface.source.holeDiameterMm !== undefined) vals.holeDiameterMm = iface.source.holeDiameterMm;
    return {
      sourceKind: "design_values",
      referenceObjectRevisionId: null,
      measurementSchemaId: null,
      measuredValues: vals,
      measurementMethod: "Frei gewählte Konstruktionswerte (keine reale Objektmessung)",
      uncertaintyMm: null,
      isUserMeasured: false,
    };
  }

  if (!resolveRef) {
    issues.push({
      code: "SPARE.REFERENCE_RESOLVER_UNAVAILABLE",
      severity: "blocker",
      fieldPaths: ["/parameters/interface/source/referenceObjectRevisionId"],
      messageKey: "errors.spare.referenceResolverUnavailable",
    });
    return null;
  }

  const res = resolveRef(iface.source.referenceObjectRevisionId, actorUserId);
  if (!res.ok) {
    issues.push({
      code: res.code,
      severity: "blocker",
      fieldPaths: ["/parameters/interface/source/referenceObjectRevisionId"],
      messageKey: "errors.spare.referenceAccess",
      messageParams: { detail: res.message },
      suggestedAction: res.message,
    });
    return null;
  }
  return res.data;
}

function pickMeasuredNumber(
  ref: ResolvedReferenceMeasurement,
  source: SpareInterfaceSpec["source"],
  explicitKey: string | undefined,
  fallbacks: string[]
): number | undefined {
  if (source.kind === "reference_object") {
    const keys = explicitKey ? [explicitKey, ...fallbacks] : fallbacks;
    for (const k of keys) {
      const v = ref.measuredValues[k];
      if (typeof v === "number" && Number.isFinite(v)) return v;
    }
    return undefined;
  }
  for (const k of fallbacks) {
    const v = ref.measuredValues[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return undefined;
}

export async function buildSparePartsGeometry(
  req: GeometryRequest,
  resolveRef?: ReferenceObjectResolver
): Promise<GeometryResult> {
  return withManifoldScope((wasm) => buildSparePartsGeometrySync(req, resolveRef, wasm));
}

function buildSparePartsGeometrySync(
  req: GeometryRequest,
  resolveRef: ReferenceObjectResolver | undefined,
  wasm: ManifoldWasm
): GeometryResult {
  const start = performance.now();
  const validation = validateSparePartsParameters(req.parameters);
  const issues: StructuredIssue[] = [...validation.issues];

  const makeFailure = (meta: Record<string, unknown> = {}): GeometryResult => ({
    requestId: req.requestId,
    revisionId: req.revisionId,
    workingCopyToken: req.workingCopyToken,
    inputDigest: req.inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts: [],
    dimensionsMm: [0, 0, 0],
    issues,
    checks: {
      schema: {
        area: "schema",
        status: validation.valid ? "passed" : "failed",
        verifier: "ajv-2020-12",
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
      },
      geometry: {
        area: "geometry",
        status: "failed",
        verifier: "spare-parts-geometry-engine",
        toolVersion: GEOMETRY_ENGINE_VERSION,
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
      },
      slicer: { area: "slicer", status: "not_run" },
      physical_print: { area: "physical_print", status: "not_run" },
    },
    metadata: meta,
    durationMs: Math.round(performance.now() - start),
  });

  if (!validation.valid || !validation.data) return makeFailure();

  const p = validation.data;
  issues.push(...thinWallIssues(p));
  if (issues.some((i) => i.severity === "blocker")) return makeFailure();
  // Section 14, Abnahme #25: Tight chordal error budget on export (96 segments for cylindrical fits)
  const segs = req.qualityProfile === "export" ? 96 : req.qualityProfile === "standard" ? 72 : 48;
  const isFitCoupon = req.purpose === "fit_test";
  const bodyRole = isFitCoupon ? "fit_coupon" : "body";
  const bodyColor = p.colorHex ?? "#2563EB";
  const refColor = p.accentColorHex ?? "#94A3B8";

  const derived: Record<string, unknown> = {
    family: p.family,
    variant: p.variant,
    isFitCoupon,
  };
  let fitCouponNotes: string[] = [];

  const parts: GeometryPart[] = [];
  let svgOutline: Array<Array<[number, number]>> = [];
  let svgInner: Array<Array<[number, number]>> = [];

  const checkTessellationBudget = (fitDiameterMm: number) => {
    const chordalErrorMm = Number(((fitDiameterMm / 2) * (1 - Math.cos(Math.PI / segs))).toFixed(5));
    const minClearInscribedDiameterMm = Number((fitDiameterMm * Math.cos(Math.PI / segs)).toFixed(4));
    const budgetMm = req.qualityProfile === "export" ? 0.015 : 0.05;
    derived.tessellationBudget = {
      qualityProfile: req.qualityProfile,
      circularSegments: segs,
      nominalFitDiameterMm: Number(fitDiameterMm.toFixed(4)),
      minClearInscribedDiameterMm,
      chordalErrorMm,
      maxAllowedErrorMm: budgetMm,
      withinBudget: chordalErrorMm <= budgetMm,
    };
    if (chordalErrorMm > budgetMm) {
      issues.push({
        code: "SPARE.TESSELLATION_BUDGET_EXCEEDED",
        severity: "warning",
        fieldPaths: ["/parameters/interface"],
        messageKey: "warnings.spare.tessellationBudget",
        messageParams: { chordalErrorMm, budgetMm },
      });
    }
  };

  const recordUncertaintyRange = (ref: ResolvedReferenceMeasurement, clearanceMm: number, basis: "diametral" | "radial" | "normal_offset") => {
    derived.measurementProvenance = {
      sourceKind: ref.sourceKind,
      isUserMeasured: ref.isUserMeasured,
      measurementSchemaId: ref.measurementSchemaId,
      measurementMethod: ref.measurementMethod,
      uncertaintyMm: ref.uncertaintyMm,
    };
    if (ref.uncertaintyMm !== null && ref.uncertaintyMm > 0) {
      const effectiveDiametral = basis === "radial" ? clearanceMm * 2 : clearanceMm;
      derived.uncertaintyClearanceRangeMm = {
        basis: basis === "normal_offset" ? "normal_offset" : "diametral",
        nominalClearanceMm: Number(effectiveDiametral.toFixed(4)),
        minClearanceMm: Number((effectiveDiametral - ref.uncertaintyMm).toFixed(4)),
        maxClearanceMm: Number((effectiveDiametral + ref.uncertaintyMm).toFixed(4)),
        note: "Reine Messunsicherheit (nicht zum Spiel addiert; Druckabweichung separat).",
      };
    }
  };

  // ==================== 1. CAP & SLEEVE ====================
  if (p.family === "cap") {
    const ref = resolveInterfaceMeasurement(p.interface, req.actorUserId, resolveRef, issues);
    if (!ref) return makeFailure({ derived });

    const isRound = p.variant === "round_closed" || p.variant === "round_sleeve";
    const isSleeve = p.variant === "round_sleeve" || p.variant === "rounded_rect_sleeve";
    const axialClearance = p.interface.fitDefinition.axialClearanceMm;
    const engagementDepth = isSleeve ? p.body.lengthMm! : p.interface.engagementDepthMm!;
    const cavityDepth = isSleeve ? p.body.lengthMm! : engagementDepth + axialClearance;
    const endThick = isSleeve ? 0 : p.body.endThicknessMm!;
    const leadInLen = p.body.leadInAxialLengthMm;
    const leadInRad = (p.body.leadInAngleDeg * Math.PI) / 180;
    const leadInRadialDelta = leadInLen * Math.tan(leadInRad);
    const outerChamfer = p.body.outerEdgeChamferMm;
    const straightFitZone = engagementDepth - leadInLen;

    if (straightFitZone <= 0.5) {
      issues.push({
        code: "SPARE.FIT_ZONE_TOO_SHORT",
        severity: "blocker",
        fieldPaths: ["/parameters/body/leadInAxialLengthMm", "/parameters/interface/engagementDepthMm"],
        messageKey: "errors.spare.fitZoneTooShort",
        suggestedAction: "Einführfase lässt keine ausreichende gerade Passzone übrig.",
      });
      return makeFailure({ derived });
    }

    const effectiveCavityH = isFitCoupon ? Math.min(cavityDepth, 10) : cavityDepth;
    const effectiveEndThick = isFitCoupon && !isSleeve ? Math.min(endThick, 1.6) : endThick;
    const totalHeight = effectiveEndThick + effectiveCavityH;
    if (isFitCoupon) {
      fitCouponNotes = [
        isSleeve
          ? "Offene Hülsenprobe mit identischer Wandstärke, Profilkontur und Einführfase."
          : `Verkürzte Kappenprobe (${effectiveCavityH.toFixed(1)} mm statt ${cavityDepth.toFixed(1)} mm Kavität): Bodenanbindung erhalten; Längsnachgiebigkeit einer langen Kappe nur eingeschränkt repräsentiert.`,
      ];
    }

    if (isRound && p.interface.fitDefinition.kind === "cylindrical") {
      const refD = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.diameterKey : undefined, [
        "outerDiameterMm",
        "diameterMm",
      ]);
      if (refD === undefined) {
        issues.push({
          code: "SPARE.REFERENCE_INCOMPLETE",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/source"],
          messageKey: "errors.spare.missingDiameter",
          suggestedAction: "Außendurchmesser des Gegenstücks fehlt in den Messdaten.",
        });
        return makeFailure({ derived });
      }

      const fitCalc = computeCylindricalTargetDiameterMm(refD, p.interface.fitDefinition);
      const innerD = fitCalc.targetDiameterMm;
      const wall =
        p.body.dimensionDriver === "outer_diameter"
          ? (p.body.outerDiameterMm! - innerD) / 2
          : p.body.wallThicknessMm!;
      const outerD = innerD + 2 * wall;

      if (wall < 0.6 || wall - leadInRadialDelta - outerChamfer < 0.35) {
        issues.push({
          code: "SPARE.NONPOSITIVE_WALL",
          severity: "blocker",
          fieldPaths: ["/parameters/body/wallThicknessMm", "/parameters/body/outerDiameterMm", "/parameters/body/leadInAxialLengthMm"],
          messageKey: "errors.spare.nonpositiveWall",
          messageParams: {
            wallMm: Number(wall.toFixed(3)),
            entryResidualWallMm: Number((wall - leadInRadialDelta - outerChamfer).toFixed(3)),
          },
          suggestedAction: "Wandstärke oder Außen-Ø erhöhen bzw. Fasen verringern (Restwand am Eintritt zu dünn).",
        });
        return makeFailure({ derived });
      }

      derived.referenceDiameterMm = refD;
      derived.innerDiameterMm = Number(innerD.toFixed(4));
      derived.outerDiameterMm = Number(outerD.toFixed(4));
      derived.wallThicknessMm = Number(wall.toFixed(4));
      derived.cavityDepthMm = Number(cavityDepth.toFixed(4));
      derived.totalHeightMm = Number((endThick + cavityDepth).toFixed(4));
      derived.engagementDepthMm = Number(engagementDepth.toFixed(4));
      derived.straightFitZoneLengthMm = Number(straightFitZone.toFixed(4));
      derived.leadInRadialDeltaMm = Number(leadInRadialDelta.toFixed(4));
      derived.entryResidualWallMm = Number((wall - leadInRadialDelta - outerChamfer).toFixed(4));
      derived.clearanceBasis = p.interface.fitDefinition.clearance.basis;
      derived.effectiveDiametralClearanceMm = fitCalc.diametralClearanceMm;
      checkTessellationBudget(innerD);
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, p.interface.fitDefinition.clearance.basis);

      // Build outer cylinder with 45° outerEdgeChamfer at bottom & top
      let solid = wasm.Manifold.cylinder(totalHeight, outerD / 2, outerD / 2, segs, false);
      if (outerChamfer > 0.01 && outerChamfer < totalHeight / 3) {
        // Bottom 45° chamfer ring subtraction
        const outerWrap = wasm.Manifold.cylinder(outerChamfer + 0.05, outerD / 2 + 1, outerD / 2 + 1, segs, false).translate([0, 0, -0.025]);
        const botCone = wasm.Manifold.cylinder(outerChamfer + 0.05, outerD / 2 - outerChamfer - 0.025, outerD / 2 + 0.025, segs, false).translate([0, 0, -0.025]);
        const botCut = outerWrap.subtract(botCone);
        const next1 = solid.subtract(botCut);
        solid.delete(); outerWrap.delete(); botCone.delete(); botCut.delete();
        solid = next1;

        const topWrap = wasm.Manifold.cylinder(outerChamfer + 0.05, outerD / 2 + 1, outerD / 2 + 1, segs, false).translate([0, 0, totalHeight - outerChamfer - 0.025]);
        const topCone = wasm.Manifold.cylinder(outerChamfer + 0.05, outerD / 2 + 0.025, outerD / 2 - outerChamfer - 0.025, segs, false).translate([0, 0, totalHeight - outerChamfer - 0.025]);
        const topCut = topWrap.subtract(topCone);
        const next2 = solid.subtract(topCut);
        solid.delete(); topWrap.delete(); topCone.delete(); topCut.delete();
        solid = next2;
      }

      // Subtract inner bore (through for sleeve, blind starting at effectiveEndThick for closed cap)
      const boreZ0 = isSleeve ? -0.5 : effectiveEndThick;
      const boreH = isSleeve ? totalHeight + 1.0 : effectiveCavityH + 0.5;
      const bore = wasm.Manifold.cylinder(boreH, innerD / 2, innerD / 2, segs, false).translate([0, 0, boreZ0]);
      let next = solid.subtract(bore);
      solid.delete(); bore.delete();
      solid = next;

      // Female lead-in chamfer WIDENS the opening at entry Z = totalHeight (Abnahme #11 & #34!)
      if (leadInLen > 0.01) {
        const extra = 0.05;
        const cone = buildRoundLeadInCone(
          wasm,
          innerD / 2,
          innerD / 2 + leadInRadialDelta + extra * Math.tan(leadInRad),
          totalHeight - leadInLen,
          leadInLen + extra,
          segs
        );
        next = solid.subtract(cone);
        solid.delete(); cone.delete();
        solid = next;
      }

      // Optional relief slots (Section 8)
      if (p.body.relief.type === "slots") {
        const { count, widthMm, lengthMm } = p.body.relief;
        const circumference = Math.PI * innerD;
        if (count * widthMm >= circumference * 0.45 || lengthMm > effectiveCavityH - 1.0) {
          solid.delete();
          issues.push({
            code: "SPARE.RELIEF_SLOTS_INVALID",
            severity: "blocker",
            fieldPaths: ["/parameters/body/relief"],
            messageKey: "errors.spare.reliefInvalid",
            suggestedAction: "Entlastungsschlitze lassen zu wenig verbleibenden Umfang oder sind länger als die Kavität.",
          });
          return makeFailure({ derived });
        }
        derived.straightFitZoneSegmented = true;
        for (let si = 0; si < count; si++) {
          const deg = (si / count) * 360;
          const cutter = wasm.Manifold.cube([outerD + 2, widthMm, lengthMm + 0.5], true)
            .translate([outerD / 4, 0, totalHeight - lengthMm / 2 + 0.25])
            .rotate([0, 0, deg]);
          next = solid.subtract(cutter);
          solid.delete(); cutter.delete();
          solid = next;
        }
      }

      const ext = extractSolidFromManifold(solid);
      solid.delete();
      parts.push(buildGeometryPart(isSleeve ? "sleeve" : "cap", `parts.spare.${p.variant}`, bodyRole, ext, bodyColor, ["mat-primary"]));
      svgOutline = [makeCirclePoly(outerD, 48)];
      svgInner = [makeCirclePoly(innerD, 48)];

      // Optional hardware_reference shaft (excluded from STL/3MF — Abnahme #26!)
      if (p.includeCounterpartReference && !isFitCoupon) {
        const shaftSolid = wasm.Manifold.cylinder(engagementDepth + 6, refD / 2, refD / 2, 48, false).translate([
          0,
          0,
          effectiveEndThick + axialClearance,
        ]);
        const shaftExt = extractSolidFromManifold(shaftSolid);
        shaftSolid.delete();
        parts.push(buildGeometryPart("counterpart_shaft", "parts.spare.counterpart", "hardware_reference", shaftExt, refColor, ["mat-ref"]));
      }
    } else if (!isRound && p.interface.fitDefinition.kind === "prismatic") {
      // Prismatic rounded-rectangle cap/sleeve with true CrossSection.offset (Abnahme #8 & #9!)
      const refW = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.widthKey : undefined, ["outerWidthMm", "widthMm"]);
      const refH = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.heightKey : undefined, ["outerHeightMm", "heightMm"]);
      const refR = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.cornerRadiusKey : undefined, ["cornerRadiusMm"]) ?? 0;

      if (refW === undefined || refH === undefined) {
        issues.push({
          code: "SPARE.REFERENCE_INCOMPLETE",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/source"],
          messageKey: "errors.spare.missingRectDimensions",
        });
        return makeFailure({ derived });
      }
      if (refR >= Math.min(refW, refH) / 2) {
        issues.push({
          code: "SPARE.OFFSET_COLLAPSE",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/source"],
          messageKey: "errors.spare.invalidCornerRadius",
          suggestedAction: "Eckradius muss kleiner als die Hälfte der kürzeren Seite sein.",
        });
        return makeFailure({ derived });
      }

      const refSec = wasm.CrossSection.evenOdd([makeRoundedRectPoly(refW, refH, refR)]);
      const signedOff = computePrismaticSignedOffsetMm(p.interface.fitDefinition);
      const innerSec = offsetSectionSafe(refSec, signedOff, segs, issues, "/parameters/interface/fitDefinition/clearance/valueMm");
      if (!innerSec) {
        refSec.delete();
        return makeFailure({ derived });
      }
      const inExt = sectionExtents(innerSec);

      let outerSec: any;
      let wall: number;
      if (p.body.dimensionDriver === "outer_dimensions") {
        const wX = (p.body.outerWidthMm! - inExt.width) / 2;
        const wY = (p.body.outerHeightMm! - inExt.height) / 2;
        wall = Math.min(wX, wY);
        outerSec = wasm.CrossSection.evenOdd([makeRoundedRectPoly(p.body.outerWidthMm!, p.body.outerHeightMm!, Math.max(0, refR + Math.max(0, signedOff) + Math.max(0, wall)))]);
      } else {
        wall = p.body.wallThicknessMm!;
        outerSec = innerSec.offset(wall, "Round", 2.0, segs);
      }
      const outExt = sectionExtents(outerSec);

      if (wall < 0.6 || wall - leadInRadialDelta - outerChamfer < 0.35) {
        refSec.delete(); innerSec.delete(); outerSec.delete();
        issues.push({
          code: "SPARE.NONPOSITIVE_WALL",
          severity: "blocker",
          fieldPaths: ["/parameters/body/wallThicknessMm"],
          messageKey: "errors.spare.nonpositiveWall",
        });
        return makeFailure({ derived });
      }

      derived.innerWidthMm = Number(inExt.width.toFixed(4));
      derived.innerHeightMm = Number(inExt.height.toFixed(4));
      derived.outerWidthMm = Number(outExt.width.toFixed(4));
      derived.outerHeightMm = Number(outExt.height.toFixed(4));
      derived.wallThicknessMm = Number(wall.toFixed(4));
      derived.cavityDepthMm = Number(cavityDepth.toFixed(4));
      derived.totalHeightMm = Number((endThick + cavityDepth).toFixed(4));
      derived.straightFitZoneLengthMm = Number(straightFitZone.toFixed(4));
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, "normal_offset");

      let solid = wasm.Manifold.extrude(outerSec, totalHeight);
      if (outerChamfer > 0.01 && outerChamfer < totalHeight / 3) {
        // The outline is convex, so the hull around a narrower full-height and a wider shorter block has 45° edges
        const insetSec = outerSec.offset(-outerChamfer, "Miter", 2.0, segs);
        const inset = wasm.Manifold.extrude(insetSec, totalHeight);
        const middle = wasm.Manifold.extrude(outerSec, totalHeight - 2 * outerChamfer).translate([0, 0, outerChamfer]);
        solid.delete();
        solid = wasm.Manifold.hull([inset, middle]);
        insetSec.delete(); inset.delete(); middle.delete();
      }
      const boreZ0 = isSleeve ? -0.5 : effectiveEndThick;
      const boreH = isSleeve ? totalHeight + 1.0 : effectiveCavityH + 0.5;
      const bore = wasm.Manifold.extrude(innerSec, boreH).translate([0, 0, boreZ0]);
      let next = solid.subtract(bore);
      solid.delete(); bore.delete();
      solid = next;

      if (leadInLen > 0.01) {
        const leadCutter = buildPrismaticTaperSlices(wasm, innerSec, 0, leadInRadialDelta, totalHeight - leadInLen, leadInLen + 0.05, segs, 6);
        if (leadCutter) {
          next = solid.subtract(leadCutter);
          solid.delete(); leadCutter.delete();
          solid = next;
        }
      }

      svgOutline = outerSec.toPolygons() as Array<Array<[number, number]>>;
      svgInner = innerSec.toPolygons() as Array<Array<[number, number]>>;
      const ext = extractSolidFromManifold(solid);
      solid.delete();
      parts.push(buildGeometryPart(isSleeve ? "sleeve" : "cap", `parts.spare.${p.variant}`, bodyRole, ext, bodyColor, ["mat-primary"]));

      if (p.includeCounterpartReference && !isFitCoupon) {
        const refSolid = wasm.Manifold.extrude(refSec, engagementDepth + 6).translate([0, 0, effectiveEndThick + axialClearance]);
        const refExtracted = extractSolidFromManifold(refSolid);
        refSolid.delete();
        parts.push(buildGeometryPart("counterpart_profile", "parts.spare.counterpart", "hardware_reference", refExtracted, refColor, ["mat-ref"]));
      }
      refSec.delete(); innerSec.delete(); outerSec.delete();
    }
  }

  // ==================== 2. PLUG ====================
  else if (p.family === "plug") {
    const ref = resolveInterfaceMeasurement(p.interface, req.actorUserId, resolveRef, issues);
    if (!ref) return makeFailure({ derived });

    const isRound = p.variant === "round_plug";
    const engagementDepth = p.interface.engagementDepthMm!;
    const axialClearance = p.interface.fitDefinition.axialClearanceMm;
    const availDepth = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.availableDepthKey : undefined, [
      "availableDepthMm",
    ]);
    if (availDepth !== undefined && engagementDepth + axialClearance > availDepth + 1e-4) {
      issues.push({
        code: "SPARE.PLUG_EXCEEDS_AVAILABLE_DEPTH",
        severity: "blocker",
        fieldPaths: ["/parameters/interface/engagementDepthMm", "/parameters/interface/fitDefinition/axialClearanceMm"],
        messageKey: "errors.spare.plugTooDeep",
        messageParams: { requiredMm: Number((engagementDepth + axialClearance).toFixed(2)), availableMm: availDepth },
        suggestedAction: "Einstecktiefe + axialer Freiraum überschreiten die verfügbare Öffnungstiefe.",
      });
      return makeFailure({ derived });
    }

    const flangeT = p.body.flangeThicknessMm;
    const flangeOverhang = p.body.flangeOverhangMm;
    const leadInLen = p.body.leadInAxialLengthMm;
    const leadInRad = (p.body.leadInAngleDeg * Math.PI) / 180;
    const leadInDelta = leadInLen * Math.tan(leadInRad);
    const effectivePlugLen = isFitCoupon ? Math.min(engagementDepth, 10) : engagementDepth;
    const totalHeight = flangeT + effectivePlugLen;
    const straightFitZone = engagementDepth - leadInLen;
    if (straightFitZone <= 0.5) {
      issues.push({ code: "SPARE.FIT_ZONE_TOO_SHORT", severity: "blocker", fieldPaths: ["/parameters/body/leadInAxialLengthMm"], messageKey: "errors.spare.fitZoneTooShort" });
      return makeFailure({ derived });
    }

    if (isRound && p.interface.fitDefinition.kind === "cylindrical") {
      const refD = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.diameterKey : undefined, [
        "innerDiameterMm",
        "diameterMm",
      ]);
      if (refD === undefined) {
        issues.push({ code: "SPARE.REFERENCE_INCOMPLETE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.missingDiameter" });
        return makeFailure({ derived });
      }
      const fitCalc = computeCylindricalTargetDiameterMm(refD, p.interface.fitDefinition);
      const plugD = fitCalc.targetDiameterMm;
      const tipD = plugD - 2 * leadInDelta;
      if (plugD <= 1.0 || tipD <= 0.5) {
        issues.push({ code: "SPARE.OFFSET_COLLAPSE", severity: "blocker", fieldPaths: ["/parameters/interface/fitDefinition/clearance/valueMm"], messageKey: "errors.spare.offsetCollapse" });
        return makeFailure({ derived });
      }
      const flangeD = plugD + 2 * flangeOverhang;

      derived.referenceDiameterMm = refD;
      derived.plugOuterDiameterMm = Number(plugD.toFixed(4));
      derived.tipDiameterMm = Number(tipD.toFixed(4));
      derived.outerDiameterMm = Number((flangeT > 0 ? flangeD : plugD).toFixed(4));
      derived.engagementDepthMm = Number(engagementDepth.toFixed(4));
      derived.straightFitZoneLengthMm = Number(straightFitZone.toFixed(4));
      derived.totalHeightMm = Number((flangeT + engagementDepth).toFixed(4));
      checkTessellationBudget(plugD);
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, p.interface.fitDefinition.clearance.basis);

      // Male shaft (straight nominal zone + tapered tip — Abnahme #6 & #34!)
      const straightH = Math.max(0.1, effectivePlugLen - leadInLen);
      let plugSolid = wasm.Manifold.cylinder(straightH, plugD / 2, plugD / 2, segs, false).translate([0, 0, flangeT]);
      if (leadInLen > 0.01) {
        const tipCone = wasm.Manifold.cylinder(leadInLen, plugD / 2, tipD / 2, segs, false).translate([0, 0, flangeT + straightH]);
        const joined = plugSolid.add(tipCone);
        plugSolid.delete(); tipCone.delete();
        plugSolid = joined;
      }
      if (flangeT > 0.01) {
        const flange = wasm.Manifold.cylinder(flangeT, flangeD / 2, flangeD / 2, segs, false);
        const joined = plugSolid.add(flange);
        plugSolid.delete(); flange.delete();
        plugSolid = joined;
      }
      if (p.body.hollowWallMm) {
        const hollowD = plugD - 2 * p.body.hollowWallMm;
        if (hollowD > 1.0) {
          const core = wasm.Manifold.cylinder(effectivePlugLen - 1.0, hollowD / 2, hollowD / 2, segs, false).translate([0, 0, flangeT + 1.0]);
          const next = plugSolid.subtract(core);
          plugSolid.delete(); core.delete();
          plugSolid = next;
        }
      }

      const ext = extractSolidFromManifold(plugSolid);
      plugSolid.delete();
      parts.push(buildGeometryPart("plug", "parts.spare.round_plug", bodyRole, ext, bodyColor, ["mat-primary"]));
      svgOutline = [makeCirclePoly(flangeT > 0 ? flangeD : plugD, 48)];
      svgInner = [makeCirclePoly(plugD, 48)];

      if (p.includeCounterpartReference && !isFitCoupon) {
        // Reference sleeve showing the measured opening
        const outerR = wasm.Manifold.cylinder(engagementDepth + 2, refD / 2 + 3, refD / 2 + 3, 48, false).translate([0, 0, flangeT]);
        const hole = wasm.Manifold.cylinder(engagementDepth + 4, refD / 2, refD / 2, 48, false).translate([0, 0, flangeT - 1]);
        const ring = outerR.subtract(hole);
        outerR.delete(); hole.delete();
        const rExt = extractSolidFromManifold(ring);
        ring.delete();
        parts.push(buildGeometryPart("counterpart_opening", "parts.spare.counterpart", "hardware_reference", rExt, refColor, ["mat-ref"]));
      }
    } else if (!isRound && p.interface.fitDefinition.kind === "prismatic") {
      const refW = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.widthKey : undefined, ["innerWidthMm", "widthMm"]);
      const refH = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.heightKey : undefined, ["innerHeightMm", "heightMm"]);
      const refR = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.cornerRadiusKey : undefined, ["cornerRadiusMm"]) ?? 0;
      if (refW === undefined || refH === undefined) {
        issues.push({ code: "SPARE.REFERENCE_INCOMPLETE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.missingRectDimensions" });
        return makeFailure({ derived });
      }
      if (refR >= Math.min(refW, refH) / 2) {
        issues.push({ code: "SPARE.OFFSET_COLLAPSE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.invalidCornerRadius" });
        return makeFailure({ derived });
      }

      const refSec = wasm.CrossSection.evenOdd([makeRoundedRectPoly(refW, refH, refR)]);
      const signedOff = computePrismaticSignedOffsetMm(p.interface.fitDefinition);
      const plugSec = offsetSectionSafe(refSec, signedOff, segs, issues, "/parameters/interface/fitDefinition/clearance/valueMm");
      if (!plugSec) {
        refSec.delete();
        return makeFailure({ derived });
      }
      const plugExt = sectionExtents(plugSec);
      const flangeSec = flangeOverhang > 0 ? plugSec.offset(flangeOverhang, "Round", 2.0, segs) : plugSec;

      derived.plugWidthMm = Number(plugExt.width.toFixed(4));
      derived.plugHeightMm = Number(plugExt.height.toFixed(4));
      derived.engagementDepthMm = Number(engagementDepth.toFixed(4));
      derived.straightFitZoneLengthMm = Number(straightFitZone.toFixed(4));
      derived.totalHeightMm = Number((flangeT + engagementDepth).toFixed(4));
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, "normal_offset");

      const straightH = Math.max(0.1, effectivePlugLen - leadInLen);
      let plugSolid = wasm.Manifold.extrude(plugSec, straightH).translate([0, 0, flangeT]);
      if (leadInLen > 0.01) {
        const taper = buildPrismaticTaperSlices(wasm, plugSec, 0, -leadInDelta, flangeT + straightH, leadInLen, segs, 6);
        if (taper) {
          const joined = plugSolid.add(taper);
          plugSolid.delete(); taper.delete();
          plugSolid = joined;
        }
      }
      if (flangeT > 0.01) {
        const flange = wasm.Manifold.extrude(flangeSec, flangeT);
        const joined = plugSolid.add(flange);
        plugSolid.delete(); flange.delete();
        plugSolid = joined;
      }

      svgOutline = flangeSec.toPolygons() as Array<Array<[number, number]>>;
      svgInner = plugSec.toPolygons() as Array<Array<[number, number]>>;
      const ext = extractSolidFromManifold(plugSolid);
      plugSolid.delete();
      parts.push(buildGeometryPart("plug", "parts.spare.rounded_rect_plug", bodyRole, ext, bodyColor, ["mat-primary"]));
      if (flangeSec !== plugSec) flangeSec.delete();
      plugSec.delete();
      refSec.delete();
    }
  }

  // ==================== 3. FOOT / PROTECTIVE GLIDE ====================
  else if (p.family === "foot") {
    const ref = resolveInterfaceMeasurement(p.interface, req.actorUserId, resolveRef, issues);
    if (!ref) return makeFailure({ derived });

    const isRound = p.variant === "round_foot";
    const engagementDepth = p.interface.engagementDepthMm!;
    const axialClearance = p.interface.fitDefinition.axialClearanceMm;
    const cavityDepth = engagementDepth + axialClearance;
    const soleT = p.body.soleThicknessMm;
    const wall = p.body.wallThicknessMm;
    const extraW = p.body.soleExtraWidthMm;
    const leadInLen = p.body.leadInAxialLengthMm;
    const leadInRad = (p.body.leadInAngleDeg * Math.PI) / 180;
    const leadInDelta = leadInLen * Math.tan(leadInRad);
    const effectiveCavityH = isFitCoupon ? Math.min(cavityDepth, 10) : cavityDepth;
    const effectiveSoleT = isFitCoupon ? Math.min(soleT, 2.0) : soleT;
    const totalHeight = effectiveSoleT + effectiveCavityH;

    if (wall < 0.8 || wall - leadInDelta < 0.4) {
      issues.push({ code: "SPARE.NONPOSITIVE_WALL", severity: "blocker", fieldPaths: ["/parameters/body/wallThicknessMm"], messageKey: "errors.spare.nonpositiveWall" });
      return makeFailure({ derived });
    }

    let innerSec: any;
    let refSec: any;
    if (isRound && p.interface.fitDefinition.kind === "cylindrical") {
      const refD = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.diameterKey : undefined, ["outerDiameterMm", "diameterMm"]);
      if (refD === undefined) {
        issues.push({ code: "SPARE.REFERENCE_INCOMPLETE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.missingDiameter" });
        return makeFailure({ derived });
      }
      const fitCalc = computeCylindricalTargetDiameterMm(refD, p.interface.fitDefinition);
      refSec = wasm.CrossSection.evenOdd([makeCirclePoly(refD, segs)]);
      innerSec = wasm.CrossSection.evenOdd([makeCirclePoly(fitCalc.targetDiameterMm, segs)]);
      derived.innerDiameterMm = Number(fitCalc.targetDiameterMm.toFixed(4));
      derived.outerDiameterMm = Number((fitCalc.targetDiameterMm + 2 * wall).toFixed(4));
      derived.soleDiameterMm = Number((fitCalc.targetDiameterMm + 2 * (wall + extraW)).toFixed(4));
      checkTessellationBudget(fitCalc.targetDiameterMm);
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, p.interface.fitDefinition.clearance.basis);
    } else if (!isRound && p.interface.fitDefinition.kind === "prismatic") {
      const refW = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.widthKey : undefined, ["outerWidthMm", "widthMm"]);
      const refH = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.heightKey : undefined, ["outerHeightMm", "heightMm"]);
      const refR = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.cornerRadiusKey : undefined, ["cornerRadiusMm"]) ?? 0;
      if (refW === undefined || refH === undefined) {
        issues.push({ code: "SPARE.REFERENCE_INCOMPLETE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.missingRectDimensions" });
        return makeFailure({ derived });
      }
      refSec = wasm.CrossSection.evenOdd([makeRoundedRectPoly(refW, refH, refR)]);
      const signedOff = computePrismaticSignedOffsetMm(p.interface.fitDefinition);
      innerSec = offsetSectionSafe(refSec, signedOff, segs, issues, "/parameters/interface/fitDefinition/clearance/valueMm");
      if (!innerSec) {
        refSec.delete();
        return makeFailure({ derived });
      }
      const inExt = sectionExtents(innerSec);
      derived.innerWidthMm = Number(inExt.width.toFixed(4));
      derived.innerHeightMm = Number(inExt.height.toFixed(4));
      derived.soleWidthMm = Number((inExt.width + 2 * (wall + extraW)).toFixed(4));
      derived.soleHeightMm = Number((inExt.height + 2 * (wall + extraW)).toFixed(4));
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, "normal_offset");
    } else {
      return makeFailure({ derived });
    }

    const upperOuterSec = innerSec.offset(wall, "Round", 2.0, segs);
    const soleSec = extraW > 0 ? upperOuterSec.offset(extraW, "Round", 2.0, segs) : upperOuterSec;
    derived.soleThicknessMm = soleT;
    derived.cavityDepthMm = Number(cavityDepth.toFixed(4));
    derived.totalHeightMm = Number((soleT + cavityDepth).toFixed(4));
    derived.straightFitZoneLengthMm = Number((engagementDepth - leadInLen).toFixed(4));
    derived.flatGroundContactAreaMm2 = Number(soleSec.area().toFixed(2));

    const soleSolid = wasm.Manifold.extrude(soleSec, effectiveSoleT);
    const sleeveSolid = wasm.Manifold.extrude(upperOuterSec, effectiveCavityH + 0.2).translate([0, 0, effectiveSoleT - 0.2]);
    let footSolid = soleSolid.add(sleeveSolid);
    soleSolid.delete(); sleeveSolid.delete();

    const bore = wasm.Manifold.extrude(innerSec, effectiveCavityH + 0.5).translate([0, 0, effectiveSoleT]);
    let next = footSolid.subtract(bore);
    footSolid.delete(); bore.delete();
    footSolid = next;

    if (leadInLen > 0.01) {
      const lead = buildPrismaticTaperSlices(wasm, innerSec, 0, leadInDelta, totalHeight - leadInLen, leadInLen + 0.05, segs, 6);
      if (lead) {
        next = footSolid.subtract(lead);
        footSolid.delete(); lead.delete();
        footSolid = next;
      }
    }

    svgOutline = soleSec.toPolygons() as Array<Array<[number, number]>>;
    svgInner = innerSec.toPolygons() as Array<Array<[number, number]>>;
    const ext = extractSolidFromManifold(footSolid);
    footSolid.delete();
    parts.push(buildGeometryPart("foot", `parts.spare.${p.variant}`, bodyRole, ext, bodyColor, ["mat-primary"]));

    if (p.includeCounterpartReference && !isFitCoupon) {
      const refSolid = wasm.Manifold.extrude(refSec, engagementDepth + 6).translate([0, 0, effectiveSoleT + axialClearance]);
      const rExt = extractSolidFromManifold(refSolid);
      refSolid.delete();
      parts.push(buildGeometryPart("counterpart_leg", "parts.spare.counterpart", "hardware_reference", rExt, refColor, ["mat-ref"]));
    }

    if (soleSec !== upperOuterSec) soleSec.delete();
    upperOuterSec.delete(); innerSec.delete(); refSec.delete();
  }

  // ==================== 4. SPACER ====================
  else if (p.family === "spacer") {
    const h = p.body.spacerHeightMm;
    const isRound = p.variant === "round_spacer";
    let boreD: number | null = null;
    if (p.interface) {
      const ref = resolveInterfaceMeasurement(p.interface, req.actorUserId, resolveRef, issues);
      if (!ref) return makeFailure({ derived });
      const refD = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.diameterKey : undefined, [
        "outerDiameterMm",
        "innerDiameterMm",
        "diameterMm",
      ]);
      if (refD === undefined) {
        issues.push({ code: "SPARE.REFERENCE_INCOMPLETE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.missingDiameter" });
        return makeFailure({ derived });
      }
      if (p.interface.fitDefinition.kind === "cylindrical") {
        // Exact derived bore — ZERO hidden extra screw clearance! (Section 9)
        const derivedBore = computeCylindricalTargetDiameterMm(refD, p.interface.fitDefinition).targetDiameterMm;
        boreD = derivedBore;
        checkTessellationBudget(derivedBore);
        recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, p.interface.fitDefinition.clearance.basis);
      }
    }

    let outerSec: any;
    let minOuterSpan: number;
    if (isRound) {
      minOuterSpan = p.body.outerDiameterMm!;
      outerSec = wasm.CrossSection.evenOdd([makeCirclePoly(minOuterSpan, segs)]);
      derived.outerDiameterMm = minOuterSpan;
    } else {
      const w = p.body.outerWidthMm!;
      const hh = p.body.outerHeightMm!;
      const cr = p.body.cornerRadiusMm ?? 0;
      minOuterSpan = Math.min(w, hh);
      outerSec = wasm.CrossSection.evenOdd([makeRoundedRectPoly(w, hh, cr)]);
      derived.outerWidthMm = w;
      derived.outerHeightMm = hh;
    }

    if (boreD !== null && (minOuterSpan - boreD) / 2 < 0.8) {
      outerSec.delete();
      issues.push({ code: "SPARE.NONPOSITIVE_WALL", severity: "blocker", fieldPaths: ["/parameters/body"], messageKey: "errors.spare.nonpositiveWall" });
      return makeFailure({ derived });
    }

    const cb = p.body.counterbore;
    if (cb) {
      if (cb.depthMm >= h - 0.8 || cb.diameterMm >= minOuterSpan - 1.2) {
        outerSec.delete();
        issues.push({ code: "SPARE.NONPOSITIVE_WALL", severity: "blocker", fieldPaths: ["/parameters/body/counterbore"], messageKey: "errors.spare.counterboreInvalid" });
        return makeFailure({ derived });
      }
    }

    derived.totalHeightMm = h;
    derived.effectiveBearingHeightMm = cb ? Number((h - cb.depthMm).toFixed(4)) : h;
    if (boreD !== null) derived.innerDiameterMm = Number(boreD.toFixed(4));

    let solid = wasm.Manifold.extrude(outerSec, h);
    if (boreD !== null) {
      const bore = wasm.Manifold.cylinder(h + 1, boreD / 2, boreD / 2, segs, false).translate([0, 0, -0.5]);
      const next = solid.subtract(bore);
      solid.delete(); bore.delete();
      solid = next;
      svgInner = [makeCirclePoly(boreD, 48)];
    }
    if (cb) {
      const cbCyl = wasm.Manifold.cylinder(cb.depthMm + 0.2, cb.diameterMm / 2, cb.diameterMm / 2, segs, false).translate([0, 0, h - cb.depthMm]);
      const next = solid.subtract(cbCyl);
      solid.delete(); cbCyl.delete();
      solid = next;
    }

    svgOutline = outerSec.toPolygons() as Array<Array<[number, number]>>;
    outerSec.delete();
    const ext = extractSolidFromManifold(solid);
    solid.delete();
    parts.push(buildGeometryPart("spacer", `parts.spare.${p.variant}`, bodyRole, ext, bodyColor, ["mat-primary"]));
  }

  // ==================== 5. KNOB (ROUND & D-SHAFT) ====================
  else if (p.family === "knob") {
    const ref = resolveInterfaceMeasurement(p.interface, req.actorUserId, resolveRef, issues);
    if (!ref) return makeFailure({ derived });

    const isD = p.variant === "d_shaft_knob";
    const engagementDepth = p.interface.engagementDepthMm!;
    const axialClearance = p.interface.fitDefinition.axialClearanceMm;
    const cavityDepth = engagementDepth + axialClearance;
    const totalH = isFitCoupon ? Math.min(cavityDepth + 2.0, 12.0) : p.body.totalHeightMm;
    const floorT = totalH - (isFitCoupon ? Math.min(cavityDepth, 10.0) : cavityDepth);
    const outerD = p.body.outerDiameterMm;
    const leadInLen = p.body.leadInAxialLengthMm;
    const leadInRad = (p.body.leadInAngleDeg * Math.PI) / 180;
    const leadInDelta = leadInLen * Math.tan(leadInRad);

    if (floorT < 1.2) {
      issues.push({
        code: "SPARE.NONPOSITIVE_WALL",
        severity: "blocker",
        fieldPaths: ["/parameters/body/totalHeightMm", "/parameters/interface/engagementDepthMm"],
        messageKey: "errors.spare.knobFloorTooThin",
        suggestedAction: "Knopfhöhe muss mindestens 1,2 mm Boden über der Schaftaufnahme lassen.",
      });
      return makeFailure({ derived });
    }

    const refD = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.diameterKey : undefined, ["outerDiameterMm", "diameterMm"]);
    if (refD === undefined) {
      issues.push({ code: "SPARE.REFERENCE_INCOMPLETE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.missingDiameter" });
      return makeFailure({ derived });
    }

    let socketSec: any;
    let refSec: any;
    let socketMaxR: number;

    if (isD && p.interface.fitDefinition.kind === "prismatic") {
      // Abnahme #9 & #10: D-shaft REQUIRES flatHeightMm (never guessed!)
      const flatH = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.flatHeightKey : undefined, ["flatHeightMm"]);
      if (flatH === undefined || flatH <= refD / 2 + 0.2 || flatH >= refD - 0.1) {
        issues.push({
          code: "SPARE.REFERENCE_INCOMPLETE",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/source"],
          messageKey: "errors.spare.dShaftFlatRequired",
          suggestedAction: "Für eine D-Aufnahme ist flatHeightMm (Höhe über die Abflachung, zwischen R und D) verpflichtend.",
        });
        return makeFailure({ derived });
      }
      refSec = buildDProfileSection(wasm, refD, flatH, segs);
      const signedOff = computePrismaticSignedOffsetMm(p.interface.fitDefinition);
      socketSec = offsetSectionSafe(refSec, signedOff, segs, issues, "/parameters/interface/fitDefinition/clearance/valueMm");
      if (!socketSec) {
        refSec.delete();
        return makeFailure({ derived });
      }
      const sockExt = sectionExtents(socketSec);
      socketMaxR = Math.max(Math.abs(sockExt.minX), Math.abs(sockExt.maxX), Math.abs(sockExt.minY), Math.abs(sockExt.maxY));
      derived.referenceDiameterMm = refD;
      derived.referenceFlatHeightMm = flatH;
      derived.socketWidthMm = Number(sockExt.width.toFixed(4));
      derived.socketHeightMm = Number(sockExt.height.toFixed(4));
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, "normal_offset");
    } else if (!isD && p.interface.fitDefinition.kind === "cylindrical") {
      const fitCalc = computeCylindricalTargetDiameterMm(refD, p.interface.fitDefinition);
      refSec = wasm.CrossSection.evenOdd([makeCirclePoly(refD, segs)]);
      socketSec = wasm.CrossSection.evenOdd([makeCirclePoly(fitCalc.targetDiameterMm, segs)]);
      socketMaxR = fitCalc.targetDiameterMm / 2;
      derived.referenceDiameterMm = refD;
      derived.innerDiameterMm = Number(fitCalc.targetDiameterMm.toFixed(4));
      checkTessellationBudget(fitCalc.targetDiameterMm);
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, p.interface.fitDefinition.clearance.basis);
    } else {
      return makeFailure({ derived });
    }

    const effectiveOuterR = outerD / 2 - p.body.gripRibDepthMm;
    if (effectiveOuterR - socketMaxR < 1.2) {
      socketSec.delete(); refSec.delete();
      issues.push({
        code: "SPARE.NONPOSITIVE_WALL",
        severity: "blocker",
        fieldPaths: ["/parameters/body/outerDiameterMm", "/parameters/body/gripRibDepthMm"],
        messageKey: "errors.spare.knobWallTooThin",
        suggestedAction: "Knopf-Außendurchmesser vergrößern oder Rippentiefe verringern (mind. 1,2 mm Wand um Aufnahme).",
      });
      return makeFailure({ derived });
    }

    derived.outerDiameterMm = outerD;
    derived.totalHeightMm = p.body.totalHeightMm;
    derived.cavityDepthMm = Number(cavityDepth.toFixed(4));
    derived.floorThicknessMm = Number((p.body.totalHeightMm - cavityDepth).toFixed(4));
    derived.straightFitZoneLengthMm = Number((engagementDepth - leadInLen).toFixed(4));

    // Build knob body (bottom closed face at Z=0, socket entry at top Z=totalH for clean print orientation)
    let knobSolid = wasm.Manifold.cylinder(totalH, outerD / 2, outerD / 2, segs, false);

    // Decorative grip ribs & indicator mark STRICTLY OUTSIDE the socket (Abnahme #17!)
    if (!isFitCoupon && p.body.gripRibCount > 0 && p.body.gripRibDepthMm > 0.05) {
      for (let ri = 0; ri < p.body.gripRibCount; ri++) {
        const ang = (ri / p.body.gripRibCount) * Math.PI * 2;
        const ribR = Math.max(0.5, p.body.gripRibDepthMm);
        const cx = Math.cos(ang) * (outerD / 2 + ribR * 0.2);
        const cy = Math.sin(ang) * (outerD / 2 + ribR * 0.2);
        const flute = wasm.Manifold.cylinder(totalH - 1.5, ribR, ribR, 12, false).translate([cx, cy, 0.75]);
        const next = knobSolid.subtract(flute);
        knobSolid.delete(); flute.delete();
        knobSolid = next;
      }
    }
    if (!isFitCoupon && p.body.indicatorMark) {
      // Shallow decorative groove on closed face Z = 0 pointing toward +X (aligned with D-flat reference)
      const grooveLen = Math.max(2.5, outerD * 0.22);
      const groove = wasm.Manifold.cube([grooveLen, 1.2, 0.7], true).translate([outerD / 2 - grooveLen / 2 - 1.2, 0, 0.35]);
      const next = knobSolid.subtract(groove);
      knobSolid.delete(); groove.delete();
      knobSolid = next;
    }

    const effCav = totalH - floorT;
    const sockCut = wasm.Manifold.extrude(socketSec, effCav + 0.5).translate([0, 0, floorT]);
    let next = knobSolid.subtract(sockCut);
    knobSolid.delete(); sockCut.delete();
    knobSolid = next;

    if (leadInLen > 0.01) {
      const lead = buildPrismaticTaperSlices(wasm, socketSec, 0, leadInDelta, totalH - leadInLen, leadInLen + 0.05, segs, 6);
      if (lead) {
        next = knobSolid.subtract(lead);
        knobSolid.delete(); lead.delete();
        knobSolid = next;
      }
    }

    svgOutline = [makeCirclePoly(outerD, 48)];
    svgInner = socketSec.toPolygons() as Array<Array<[number, number]>>;
    const ext = extractSolidFromManifold(knobSolid);
    knobSolid.delete();
    parts.push(buildGeometryPart("knob", `parts.spare.${p.variant}`, bodyRole, ext, bodyColor, ["mat-primary"]));

    if (p.includeCounterpartReference && !isFitCoupon) {
      const shaftSolid = wasm.Manifold.extrude(refSec, engagementDepth + 6).translate([0, 0, floorT + axialClearance]);
      const rExt = extractSolidFromManifold(shaftSolid);
      shaftSolid.delete();
      parts.push(buildGeometryPart("counterpart_shaft", "parts.spare.counterpart", "hardware_reference", rExt, refColor, ["mat-ref"]));
    }
    socketSec.delete(); refSec.delete();
  }

  // ==================== 6. HANDLE (PUSH-ON & BRIDGE) ====================
  else if (p.family === "handle") {
    if (p.variant === "push_on_handle") {
      const ref = resolveInterfaceMeasurement(p.interface, req.actorUserId, resolveRef, issues);
      if (!ref) return makeFailure({ derived });
      const refD = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.diameterKey : undefined, ["outerDiameterMm", "diameterMm"]);
      if (refD === undefined || p.interface.fitDefinition.kind !== "cylindrical") {
        issues.push({ code: "SPARE.REFERENCE_INCOMPLETE", severity: "blocker", fieldPaths: ["/parameters/interface/source"], messageKey: "errors.spare.missingDiameter" });
        return makeFailure({ derived });
      }
      const fitCalc = computeCylindricalTargetDiameterMm(refD, p.interface.fitDefinition);
      const innerD = fitCalc.targetDiameterMm;
      const gripD = p.body.gripDiameterMm;
      const wall = (gripD - innerD) / 2;
      const engagementDepth = p.interface.engagementDepthMm!;
      const cavityDepth = engagementDepth + p.interface.fitDefinition.axialClearanceMm;
      const totalH = Math.max(p.body.gripLengthMm, cavityDepth + p.body.endThicknessMm);
      if (wall < 1.5) {
        issues.push({ code: "SPARE.NONPOSITIVE_WALL", severity: "blocker", fieldPaths: ["/parameters/body/gripDiameterMm"], messageKey: "errors.spare.nonpositiveWall" });
        return makeFailure({ derived });
      }

      derived.innerDiameterMm = Number(innerD.toFixed(4));
      derived.outerDiameterMm = gripD;
      derived.wallThicknessMm = Number(wall.toFixed(4));
      derived.totalHeightMm = Number(totalH.toFixed(4));
      derived.straightFitZoneLengthMm = Number((engagementDepth - p.body.leadInAxialLengthMm).toFixed(4));
      checkTessellationBudget(innerD);
      recordUncertaintyRange(ref, p.interface.fitDefinition.clearance.valueMm, p.interface.fitDefinition.clearance.basis);

      const effH = isFitCoupon ? Math.min(cavityDepth + 2.0, 12.0) : totalH;
      const boreZ0 = effH - (isFitCoupon ? Math.min(cavityDepth, 10.0) : cavityDepth);
      let solid = wasm.Manifold.cylinder(effH, gripD / 2, gripD / 2, segs, false);
      const bore = wasm.Manifold.cylinder(effH - boreZ0 + 0.5, innerD / 2, innerD / 2, segs, false).translate([0, 0, boreZ0]);
      let next = solid.subtract(bore);
      solid.delete(); bore.delete();
      solid = next;

      if (p.body.leadInAxialLengthMm > 0.01) {
        const delta = p.body.leadInAxialLengthMm * Math.tan((p.body.leadInAngleDeg * Math.PI) / 180);
        const cone = buildRoundLeadInCone(wasm, innerD / 2, innerD / 2 + delta, effH - p.body.leadInAxialLengthMm, p.body.leadInAxialLengthMm + 0.05, segs);
        next = solid.subtract(cone);
        solid.delete(); cone.delete();
        solid = next;
      }

      svgOutline = [makeCirclePoly(gripD, 48)];
      svgInner = [makeCirclePoly(innerD, 48)];
      const ext = extractSolidFromManifold(solid);
      solid.delete();
      parts.push(buildGeometryPart("handle", "parts.spare.push_on_handle", bodyRole, ext, bodyColor, ["mat-primary"]));
    } else if (p.variant === "bridge_handle") {
      // Abnahme #16: holeCenterDistanceMm and mounting pads stay 100% invariant when gripWidthMm/gripThicknessMm changes!
      let centerDist = p.body.holeCenterDistanceMm;
      let holeD = p.body.holeDiameterMm;
      if (p.interface) {
        const ref = resolveInterfaceMeasurement(p.interface, req.actorUserId, resolveRef, issues);
        if (!ref) return makeFailure({ derived });
        centerDist = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.holeCenterDistanceKey : undefined, [
          "holeCenterDistanceMm",
        ]) ?? centerDist;
        holeD = pickMeasuredNumber(ref, p.interface.source, p.interface.source.kind === "reference_object" ? p.interface.source.holeDiameterKey : undefined, [
          "holeDiameterMm",
        ]) ?? holeD;
      }

      const { padWidthMm, padLengthMm, padThicknessMm, gripClearanceHeightMm, gripWidthMm, gripThicknessMm } = p.body;
      const halfSpan = centerDist / 2;
      const totalLen = centerDist + padLengthMm;
      const totalH = gripClearanceHeightMm + gripThicknessMm;
      // The screws go through the whole handle, so each post stands around its hole with at least 2 mm of wall
      const postLen = Math.min(padLengthMm, Math.max(padLengthMm * 0.6, holeD + 4));

      derived.holeCenterDistanceMm = centerDist;
      derived.holeDiameterMm = holeD;
      derived.holePositionsXMm = [-halfSpan, halfSpan];
      derived.totalLengthMm = Number(totalLen.toFixed(4));
      derived.totalHeightMm = Number(totalH.toFixed(4));
      derived.gripClearanceHeightMm = gripClearanceHeightMm;
      derived.gripCrossSectionMm = [gripWidthMm, gripThicknessMm];

      const padL = wasm.Manifold.cube([padLengthMm, padWidthMm, padThicknessMm], true).translate([-halfSpan, 0, padThicknessMm / 2]);
      const padR = wasm.Manifold.cube([padLengthMm, padWidthMm, padThicknessMm], true).translate([halfSpan, 0, padThicknessMm / 2]);
      const riserH = totalH - padThicknessMm;
      const postL = wasm.Manifold.cube([postLen, gripWidthMm, riserH], true).translate([-halfSpan, 0, padThicknessMm + riserH / 2]);
      const postR = wasm.Manifold.cube([postLen, gripWidthMm, riserH], true).translate([halfSpan, 0, padThicknessMm + riserH / 2]);
      const topBarLen = centerDist + postLen;
      const topBar = wasm.Manifold.cube([topBarLen, gripWidthMm, gripThicknessMm], true).translate([0, 0, gripClearanceHeightMm + gripThicknessMm / 2]);

      let handleSolid = wasm.Manifold.union([padL, padR, postL, postR, topBar]);
      padL.delete(); padR.delete(); postL.delete(); postR.delete(); topBar.delete();

      // Drill exact vertical through-holes at X = ±holeCenterDistanceMm / 2
      for (const hx of [-halfSpan, halfSpan]) {
        const hole = wasm.Manifold.cylinder(totalH + 2, holeD / 2, holeD / 2, segs, false).translate([hx, 0, -1]);
        const next = handleSolid.subtract(hole);
        handleSolid.delete(); hole.delete();
        handleSolid = next;
      }

      svgOutline = [makeRectPoly(totalLen, Math.max(padWidthMm, gripWidthMm))];
      svgInner = [
        makeCirclePoly(holeD, 24).map(([x, y]): [number, number] => [x - halfSpan, y]),
        makeCirclePoly(holeD, 24).map(([x, y]): [number, number] => [x + halfSpan, y]),
      ];
      const ext = extractSolidFromManifold(handleSolid);
      handleSolid.delete();
      parts.push(buildGeometryPart("bridge_handle", "parts.spare.bridge_handle", bodyRole, ext, bodyColor, ["mat-primary"]));
    }
  }

  issues.push(...validateGeometryParts(parts, {}, req));

  // Compute overall bounds over printable parts (excluding hardware_reference so bounding dimensions reflect the real part!)
  const printableParts = parts.filter((pt) => pt.role !== "hardware_reference");
  const boundParts = printableParts.length ? printableParts : parts;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const part of boundParts) {
    minX = Math.min(minX, part.boundsMm.min[0]);
    minY = Math.min(minY, part.boundsMm.min[1]);
    minZ = Math.min(minZ, part.boundsMm.min[2]);
    maxX = Math.max(maxX, part.boundsMm.max[0]);
    maxY = Math.max(maxY, part.boundsMm.max[1]);
    maxZ = Math.max(maxZ, part.boundsMm.max[2]);
  }
  const dims: [number, number, number] = Number.isFinite(minX)
    ? [Number((maxX - minX).toFixed(3)), Number((maxY - minY).toFixed(3)), Number((maxZ - minZ).toFixed(3))]
    : [0, 0, 0];

  issues.push(...buildVolumeHint(dims));

  const hasBlockers = issues.some((i) => i.severity === "blocker");
  const svgTopView = buildSpareSvgDiagram(`${p.family} (${p.variant})`, derived, bodyColor, svgOutline, svgInner);

  return {
    requestId: req.requestId,
    revisionId: req.revisionId,
    workingCopyToken: req.workingCopyToken,
    inputDigest: req.inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts: hasBlockers ? [] : parts,
    dimensionsMm: hasBlockers ? [0, 0, 0] : dims,
    issues,
    checks: {
      schema: {
        area: "schema",
        status: "passed",
        verifier: "ajv-2020-12",
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
      },
      geometry: {
        area: "geometry",
        status: hasBlockers ? "failed" : "passed",
        verifier: "spare-parts-geometry-engine",
        toolVersion: GEOMETRY_ENGINE_VERSION,
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
      },
      slicer: { area: "slicer", status: "not_run" },
      physical_print: { area: "physical_print", status: "not_run" },
    },
    svgTopView,
    metadata: {
      derived,
      fitCouponNotes,
    },
    durationMs: Math.round(performance.now() - start),
  };
}
