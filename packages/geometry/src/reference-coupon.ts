import type {
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  ModuleManifest,
  ModuleRelease,
  ReferenceCouponParameters,
  StructuredIssue,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  computeCylindricalTargetDiameterMm,
  flatMarkingDepthMm,
  reportFlatMarkingColor,
  validateReferenceCouponParameters,
} from "@funkonext/contracts";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  extractSolidFromManifold,
  sinkMarking,
  withManifoldScope,
  type ManifoldWasm,
  validateGeometryParts,
} from "./kernel.js";
import { extrudeTextManifold, withTextFont, getBundledDefaultFont } from "./text.js";

export const REFERENCE_COUPON_MODULE_ID = "core-reference-coupon" as const;
export const REFERENCE_COUPON_VERSION = "1.0.0" as const;

export const REFERENCE_COUPON_MANIFEST: ModuleManifest = {
  moduleId: REFERENCE_COUPON_MODULE_ID,
  moduleVersion: REFERENCE_COUPON_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/reference-coupon-parameters.json",
  editorEntry: "internal://modules/core-reference-coupon/editor",
  validateEntry: "internal://modules/core-reference-coupon/validate",
  buildEntry: "internal://modules/core-reference-coupon/build",
  templateProvider: "internal://modules/core-reference-coupon/templates",
  moderationChecklistRef: "internal://checklists/core-reference-coupon",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: true,
};

export const REFERENCE_COUPON_RELEASE: ModuleRelease = {
  releaseId: "rel-core-reference-coupon-1.0.0",
  moduleId: REFERENCE_COUPON_MODULE_ID,
  moduleVersion: REFERENCE_COUPON_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: "core-ref-coupon-100-manifold4",
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: {
    "manifold-3d": "4.0.0",
    "opentype.js": "2.0.2",
    "dejavu-fonts-ttf": "2.37.3",
    fflate: "0.8.4",
  },
  qualityProfiles: {
    preview: { circularSegments: 32, curveToleranceMm: 0.15 },
    standard: { circularSegments: 48, curveToleranceMm: 0.08 },
    export: { circularSegments: 64, curveToleranceMm: 0.04 },
  },
  enabled: true,
  publishedAt: "2026-12-15T00:00:00.000Z",
};

export const DEFAULT_REFERENCE_COUPON_PARAMS: ReferenceCouponParameters = {
  lengthMm: 50,
  widthMm: 26,
  heightMm: 5,
  holeDiameterMm: 6,
  holeFit: {
    kind: "cylindrical",
    matingRole: "female",
    clearance: { basis: "diametral", valueMm: 0.3 },
    axialClearanceMm: 0.2,
  },
  labelText: "AÖB 01",
  labelDepthMm: 0.8,
  includeHardwareReference: true,
  colorHex: "#2A3B4C",
  accentColorHex: "#E87A3E",
};

export function validateReferenceCouponDomain(params: ReferenceCouponParameters): StructuredIssue[] {
  const issues: StructuredIssue[] = [];
  const effectiveHole =
    params.holeDiameterMm > 0 && params.holeFit
      ? computeCylindricalTargetDiameterMm(params.holeDiameterMm, params.holeFit).targetDiameterMm
      : params.holeDiameterMm;

  if (effectiveHole < 0) {
    issues.push({
      code: "CORE.HOLE_DIAMETER_NEGATIVE",
      severity: "blocker",
      fieldPaths: ["/parameters/holeDiameterMm"],
      messageKey: "errors.geometry.holeNegative",
      suggestedAction: "Durchmesser oder Spiel anpassen.",
    });
  }
  if (effectiveHole > 0) {
    const minWall = Math.min(params.widthMm - effectiveHole, params.lengthMm * 0.4 - effectiveHole) / 2;
    if (minWall < 1.2) {
      issues.push({
        code: "CORE.WALL_TOO_THIN",
        severity: "blocker",
        fieldPaths: ["/parameters/holeDiameterMm", "/parameters/widthMm"],
        messageKey: "errors.geometry.wallTooThin",
        messageParams: { minWallMm: Number(minWall.toFixed(2)), requiredMm: 1.2 },
        suggestedAction: "Breite vergrößern oder Bohrungsdurchmesser verkleinern (mind. 1,2 mm Wandstärke).",
      });
    }
  }
  return issues;
}

export async function buildReferenceCouponGeometry(req: GeometryRequest): Promise<GeometryResult> {
  return withManifoldScope((wasm) => withTextFont((req.parameters as { textFontId?: unknown })?.textFontId, () => buildReferenceCouponGeometrySync(req, wasm)));
}

function buildReferenceCouponGeometrySync(req: GeometryRequest, wasm: ManifoldWasm): GeometryResult {
  const started = performance.now();
  const schemaCheck = validateReferenceCouponParameters(req.parameters);
  const nowIso = new Date().toISOString();

  if (!schemaCheck.valid) {
    return {
      requestId: req.requestId,
      revisionId: req.revisionId,
      workingCopyToken: req.workingCopyToken,
      inputDigest: req.inputDigest,
      engineVersion: GEOMETRY_ENGINE_VERSION,
      parts: [],
      dimensionsMm: [0, 0, 0],
      issues: schemaCheck.issues,
      checks: {
        schema: { area: "schema", status: "failed", verifier: "ajv-2020", verifiedAt: nowIso },
        geometry: { area: "geometry", status: "not_run" },
        slicer: { area: "slicer", status: "not_run" },
        physical_print: { area: "physical_print", status: "not_run" },
      },
      durationMs: Math.round(performance.now() - started),
    };
  }

  const params = schemaCheck.data;
  const domainIssues = validateReferenceCouponDomain(params);
  if (domainIssues.some((i) => i.severity === "blocker")) {
    return {
      requestId: req.requestId,
      revisionId: req.revisionId,
      workingCopyToken: req.workingCopyToken,
      inputDigest: req.inputDigest,
      engineVersion: GEOMETRY_ENGINE_VERSION,
      parts: [],
      dimensionsMm: [params.lengthMm, params.widthMm, params.heightMm],
      issues: domainIssues,
      checks: {
        schema: { area: "schema", status: "passed", verifier: "ajv-2020", verifiedAt: nowIso },
        geometry: { area: "geometry", status: "failed", verifier: GEOMETRY_ENGINE_VERSION, verifiedAt: nowIso },
        slicer: { area: "slicer", status: "not_run" },
        physical_print: { area: "physical_print", status: "not_run" },
      },
      durationMs: Math.round(performance.now() - started),
    };
  }

  const segments = req.qualityProfile === "export" ? 64 : req.qualityProfile === "standard" ? 48 : 32;
  const curveSteps = req.qualityProfile === "export" ? 12 : 8;

  const effectiveHoleDiameterMm =
    params.holeDiameterMm > 0 && params.holeFit
      ? computeCylindricalTargetDiameterMm(params.holeDiameterMm, params.holeFit).targetDiameterMm
      : params.holeDiameterMm;

  // RH_Z_UP: centered XY, bottom at Z = 0
  const baseCube = wasm.Manifold.cube([params.lengthMm, params.widthMm, params.heightMm], true).translate([
    0,
    0,
    params.heightMm / 2,
  ]);

  let bodySolid = baseCube;
  const holeX = -params.lengthMm / 2 + Math.max(effectiveHoleDiameterMm / 2 + 3.5, 7);

  if (effectiveHoleDiameterMm > 0) {
    const holeCyl = wasm.Manifold.cylinder(
      params.heightMm + 2,
      effectiveHoleDiameterMm / 2,
      effectiveHoleDiameterMm / 2,
      segments,
      true
    ).translate([holeX, 0, params.heightMm / 2]);
    bodySolid = baseCube.subtract(holeCyl);
    baseCube.delete();
    holeCyl.delete();
  }

  const parts: GeometryPart[] = [];
  const allIssues: StructuredIssue[] = [...domainIssues];

  const bodyPart = (extracted: ReturnType<typeof extractSolidFromManifold>) =>
    buildGeometryPart(
      req.purpose === "fit_test" ? "coupon-fit-body" : "coupon-body",
      "parts.couponBody",
      req.purpose === "fit_test" ? "fit_coupon" : "body",
      extracted,
      params.colorHex,
      ["mat-primary"]
    );
  parts.push(bodyPart(extractSolidFromManifold(bodySolid)));

  // Optional label text, raised or level with the surface, using real opentype.js glyph outlines (preserving A/B/O/Ö/Ü inner holes)
  const trimmedLabel = params.labelText.trim();
  if (trimmedLabel.length > 0) {
    const usableWidth = Math.max(8, params.lengthMm - (effectiveHoleDiameterMm > 0 ? effectiveHoleDiameterMm + 12 : 8));
    const fontSize = Math.min(params.widthMm * 0.48, 10);
    const sink = params.flatMarking ? flatMarkingDepthMm(params.heightMm) : 0;
    const { manifold: textSolid, contours } = extrudeTextManifold(wasm, trimmedLabel, fontSize, params.flatMarking ? sink + 0.05 : params.labelDepthMm, {
      curveSteps,
      maxWidthMm: usableWidth,
      fieldPath: "/parameters/labelText",
    });
    allIssues.push(...contours.issues);
    if (textSolid) {
      const textOffsetX = effectiveHoleDiameterMm > 0 ? effectiveHoleDiameterMm * 0.45 + 2 : 0;
      let positionedText = textSolid.translate([textOffsetX, 0, params.heightMm - sink]);
      textSolid.delete();
      if (params.flatMarking) {
        const sunk = sinkMarking(bodySolid, positionedText);
        positionedText.delete();
        positionedText = sunk.marking;
        parts[0] = bodyPart(extractSolidFromManifold(sunk.body));
        sunk.body.delete();
        reportFlatMarkingColor(allIssues, "CORE.FLAT_SAME_COLOR", "/parameters/accentColorHex", params.colorHex, params.accentColorHex);
      }
      const textExtracted = extractSolidFromManifold(positionedText);
      parts.push(
        buildGeometryPart("coupon-label", "parts.couponLabel", "insert", textExtracted, params.accentColorHex, [
          "mat-accent",
        ])
      );
      positionedText.delete();
    }
  }

  bodySolid.delete();

  // Optional hardware_reference shaft/bolt (visible in preview, NEVER exported to STL/3MF)
  if (params.includeHardwareReference && params.holeDiameterMm > 0) {
    const refPin = wasm.Manifold.cylinder(
      params.heightMm + 4,
      params.holeDiameterMm / 2,
      params.holeDiameterMm / 2,
      Math.min(segments, 32),
      true
    ).translate([holeX, 0, params.heightMm / 2]);
    const refExtracted = extractSolidFromManifold(refPin);
    parts.push(
      buildGeometryPart(
        "ref-test-pin",
        "parts.hardwareReferencePin",
        "hardware_reference",
        refExtracted,
        "#94A3B8",
        ["mat-hardware-ref"]
      )
    );
    refPin.delete();
  }

  allIssues.push(...validateGeometryParts(parts, {}, req));
  const hasBlocker = allIssues.some((i) => i.severity === "blocker");

  // Compute combined printable bounds
  const printable = parts.filter((p) => p.role !== "hardware_reference");
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const p of printable) {
    minX = Math.min(minX, p.boundsMm.min[0]);
    minY = Math.min(minY, p.boundsMm.min[1]);
    minZ = Math.min(minZ, p.boundsMm.min[2]);
    maxX = Math.max(maxX, p.boundsMm.max[0]);
    maxY = Math.max(maxY, p.boundsMm.max[1]);
    maxZ = Math.max(maxZ, p.boundsMm.max[2]);
  }
  const dimensionsMm: [number, number, number] = Number.isFinite(minX)
    ? [
        Number((maxX - minX).toFixed(3)),
        Number((maxY - minY).toFixed(3)),
        Number((maxZ - minZ).toFixed(3)),
      ]
    : [params.lengthMm, params.widthMm, params.heightMm];

  // Crisp 2D millimeter top-view SVG from exact same normalized dimensions
  const pad = 6;
  const vbX = -params.lengthMm / 2 - pad;
  const vbY = -params.widthMm / 2 - pad;
  const vbW = params.lengthMm + pad * 2;
  const vbH = params.widthMm + pad * 2;
  const svgTopView = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" role="img" aria-label="2D Draufsicht in mm">
  <rect x="${-params.lengthMm / 2}" y="${-params.widthMm / 2}" width="${params.lengthMm}" height="${params.widthMm}" rx="1.2" fill="${params.colorHex}" stroke="#0f172a" stroke-width="0.35"/>
  ${
    effectiveHoleDiameterMm > 0
      ? `<circle cx="${holeX}" cy="0" r="${effectiveHoleDiameterMm / 2}" fill="#f8fafc" stroke="#0f172a" stroke-width="0.3"/>`
      : ""
  }
  ${
    trimmedLabel
      ? `<text x="${effectiveHoleDiameterMm > 0 ? effectiveHoleDiameterMm * 0.45 + 2 : 0}" y="0" text-anchor="middle" dominant-baseline="central" fill="${params.accentColorHex}" font-family="DejaVu Sans, sans-serif" font-weight="700" font-size="${Math.min(params.widthMm * 0.34, 7.5)}">${trimmedLabel.replace(/[<>&]/g, "")}</text>`
      : ""
  }
</svg>`;

  const fontMeta = getBundledDefaultFont().info;
  return {
    requestId: req.requestId,
    revisionId: req.revisionId,
    workingCopyToken: req.workingCopyToken,
    inputDigest: req.inputDigest,
    engineVersion: `${GEOMETRY_ENGINE_VERSION} (${fontMeta.fontId}@${fontMeta.version})`,
    parts,
    dimensionsMm,
    issues: allIssues,
    checks: {
      schema: {
        area: "schema",
        status: "passed",
        verifier: "ajv-2020",
        inputDigest: req.inputDigest,
        verifiedAt: nowIso,
      },
      geometry: {
        area: "geometry",
        status: hasBlocker ? "failed" : "passed",
        verifier: GEOMETRY_ENGINE_VERSION,
        inputDigest: req.inputDigest,
        verifiedAt: nowIso,
      },
      slicer: { area: "slicer", status: "not_run" },
      physical_print: { area: "physical_print", status: "not_run" },
    },
    svgTopView,
    durationMs: Math.round(performance.now() - started),
  };
}
