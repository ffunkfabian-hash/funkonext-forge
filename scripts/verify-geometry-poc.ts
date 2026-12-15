import { computeInputDigest, computeCylindricalTargetDiameterMm } from "../packages/contracts/src/index.js";
import {
  DEFAULT_REFERENCE_COUPON_PARAMS,
  GEOMETRY_ENGINE_VERSION,
  REFERENCE_COUPON_MODULE_ID,
  REFERENCE_COUPON_VERSION,
  buildReferenceCouponGeometry,
  computeOffsetPrismaticContour,
  export3mf,
  exportBinaryStl,
  validate3mf,
  validateBinaryStl,
} from "../packages/geometry/src/index.js";

const params = { ...DEFAULT_REFERENCE_COUPON_PARAMS };
const digest = computeInputDigest({ moduleId: REFERENCE_COUPON_MODULE_ID, moduleVersion: REFERENCE_COUPON_VERSION, params });

// 1. Build preview & export from same normalized parameters (F12 & F13)
const previewRes = await buildReferenceCouponGeometry({
  requestId: "poc-preview",
  purpose: "preview",
  moduleId: REFERENCE_COUPON_MODULE_ID,
  moduleVersion: REFERENCE_COUPON_VERSION,
  engineVersion: GEOMETRY_ENGINE_VERSION,
  qualityProfile: "preview",
  parameters: params,
  inputDigest: digest,
});

const exportRes = await buildReferenceCouponGeometry({
  requestId: "poc-export",
  purpose: "export",
  moduleId: REFERENCE_COUPON_MODULE_ID,
  moduleVersion: REFERENCE_COUPON_VERSION,
  engineVersion: GEOMETRY_ENGINE_VERSION,
  qualityProfile: "export",
  parameters: params,
  inputDigest: digest,
});

if (previewRes.checks.geometry.status !== "passed" || exportRes.checks.geometry.status !== "passed") {
  throw new Error("Geometrie-PoC fehlgeschlagen: " + JSON.stringify(previewRes.issues));
}

// Verify exact dimensions match between preview and export (F12)
for (let i = 0; i < 3; i++) {
  if (Math.abs(previewRes.dimensionsMm[i]! - exportRes.dimensionsMm[i]!) > 0.05) {
    throw new Error(`Abweichung zwischen Vorschau und Export auf Achse ${i}`);
  }
}

// Verify hole boolean actually removed volume compared to solid cube
const bodyPart = exportRes.parts.find((p) => p.partId === "coupon-body");
const expectedCubeVol = params.lengthMm * params.widthMm * params.heightMm;
const holeTarget = computeCylindricalTargetDiameterMm(params.holeDiameterMm, params.holeFit!).targetDiameterMm;
const expectedHoleVol = Math.PI * (holeTarget / 2) ** 2 * params.heightMm;
const expectedBodyVol = expectedCubeVol - expectedHoleVol;
if (!bodyPart || Math.abs(bodyPart.volumeMm3 - expectedBodyVol) > 5) {
  throw new Error(`Bohrungs-Boolean ungenau: gemessen=${bodyPart?.volumeMm3} erwartet=${expectedBodyVol.toFixed(2)}`);
}

// Verify label text extruded cleanly with inner holes ("AÖB 01")
const labelPart = exportRes.parts.find((p) => p.partId === "coupon-label");
if (!labelPart || !labelPart.manifold || labelPart.volumeMm3 <= 1) {
  throw new Error("Schriftextrusion ungültig: " + JSON.stringify(labelPart));
}

// Verify hardware_reference exists in preview/parts but is EXCLUDED from STL and 3MF exports
const hasHardwareRef = exportRes.parts.some((p) => p.role === "hardware_reference");
if (!hasHardwareRef) throw new Error("hardware_reference Teil fehlt im PoC");

const stlBytes = exportBinaryStl(exportRes.parts);
const stlReport = validateBinaryStl(stlBytes);
if (!stlReport.valid) throw new Error("STL-Validierung fehlgeschlagen: " + stlReport.errors.join("; "));

const threeMfBytes = export3mf(exportRes.parts, {
  title: "Referenzkörper PoC",
  revisionId: "rev-poc-1",
  engineVersion: exportRes.engineVersion,
  inputDigest: digest,
});
const threeMfReport = validate3mf(threeMfBytes);
if (!threeMfReport.valid) throw new Error("3MF-Validierung fehlgeschlagen: " + threeMfReport.errors.join("; "));
if (threeMfReport.objectNames.includes("ref-test-pin")) {
  throw new Error("FEHLER: hardware_reference Teil ist im 3MF-Export gelandet!");
}

// Verify prismatic contour offset (normal_offset)
const rectLoop: Array<[number, number]> = [[-10, -5], [10, -5], [10, 5], [-10, 5]];
const prismaticFemale = await computeOffsetPrismaticContour(rectLoop, {
  kind: "prismatic",
  matingRole: "female",
  clearance: { basis: "normal_offset", valueMm: 0.25 },
  axialClearanceMm: 0.2,
  profileRef: { profileId: "rect-20x10", profileRevisionId: "rev-1" },
});
if (prismaticFemale.areaMm2 <= 200) {
  throw new Error("Prismatischer Female-Offset hat Kontur nicht erweitert: " + prismaticFemale.areaMm2);
}

console.log(
  JSON.stringify(
    {
      poc: "PASS",
      engine: exportRes.engineVersion,
      dimensionsMm: exportRes.dimensionsMm,
      bodyVolumeMm3: bodyPart.volumeMm3,
      expectedBodyVolumeMm3: Number(expectedBodyVol.toFixed(2)),
      labelVolumeMm3: labelPart.volumeMm3,
      stlTriangles: stlReport.triangleCount,
      stlSizeMm: stlReport.boundsMm.size,
      threeMfUnit: threeMfReport.unit,
      threeMfObjects: threeMfReport.objectNames,
      threeMfTriangles: threeMfReport.triangleCount,
      prismaticOffsetAreaMm2: prismaticFemale.areaMm2,
    },
    null,
    2
  )
);
