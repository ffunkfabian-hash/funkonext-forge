import QRCode from "qrcode";
import jsQR from "jsqr";
import type { StructuredIssue } from "@funkonext/contracts";

export interface QrGeometryInput {
  id: string;
  payloadKind: "text" | "https_url";
  payload: string;
  errorCorrection: "L" | "M" | "Q" | "H";
  frame: { xMm: number; yMm: number; widthMm: number; heightMm: number; rotationDeg: number };
  nozzleMm?: number;
  fieldPathPrefix: string;
}

export interface QrGeometryBuildResult {
  moduleCountN: number;
  quietZoneModules: 4;
  moduleWidthMm: number;
  polygons: Array<Array<[number, number]>>;
  digitalDecodePassed: boolean;
  decodedPayload: string | null;
  issues: StructuredIssue[];
}

/**
 * Generates exact square QR modules with mandatory 4-module quiet zone on every side (DENSO WAVE [L4]),
 * then rasterizes the ACTUAL generated geometric squares into an independent bitmap and decodes with jsQR (Abnahme #13 & #14).
 */
export function buildAndVerifyQrGeometry(input: QrGeometryInput): QrGeometryBuildResult {
  const issues: StructuredIssue[] = [];
  const quietZoneModules = 4 as const;

  if (Math.abs(input.frame.widthMm - input.frame.heightMm) > 1e-4) {
    issues.push({
      code: "LABEL.QR_NOT_SQUARE",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/frame`],
      messageKey: "errors.label.qrNotSquare",
      suggestedAction: "QR-Blöcke müssen quadratisch sein (widthMm === heightMm).",
    });
  }

  const normalizedRot = ((input.frame.rotationDeg % 360) + 360) % 360;
  if (![0, 90, 180, 270].includes(normalizedRot)) {
    issues.push({
      code: "LABEL.QR_ROTATION_INVALID",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/frame/rotationDeg`],
      messageKey: "errors.label.qrRotationInvalid",
      suggestedAction: "QR-Codes dürfen in Version 1 nur in 90°-Schritten gedreht werden.",
    });
  }

  if (input.payloadKind === "https_url") {
    try {
      const parsed = new URL(input.payload);
      if (parsed.protocol !== "https:") throw new Error("not https");
    } catch {
      issues.push({
        code: "LABEL.QR_INVALID_HTTPS_URL",
        severity: "blocker",
        fieldPaths: [`${input.fieldPathPrefix}/payload`],
        messageKey: "errors.label.qrInvalidUrl",
        suggestedAction: "Gib eine gültige https://-URL an.",
      });
    }
  }

  if (!input.payload.length) {
    issues.push({
      code: "LABEL.QR_EMPTY_PAYLOAD",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/payload`],
      messageKey: "errors.label.qrEmpty",
    });
  }

  if (issues.some((i) => i.severity === "blocker")) {
    return {
      moduleCountN: 0,
      quietZoneModules,
      moduleWidthMm: 0,
      polygons: [],
      digitalDecodePassed: false,
      decodedPayload: null,
      issues,
    };
  }

  const qr = QRCode.create(input.payload, { errorCorrectionLevel: input.errorCorrection });
  const N = qr.modules.size;
  const totalModules = N + quietZoneModules * 2; // N + 8 per Section 12 & DENSO WAVE
  const moduleWidthMm = input.frame.widthMm / totalModules;

  const minRecommendedModuleMm = Math.max((input.nozzleMm ?? 0.4) * 1.15, 0.45);
  if (moduleWidthMm < minRecommendedModuleMm) {
    issues.push({
      code: "LABEL.QR_MODULE_TOO_SMALL",
      severity: moduleWidthMm < 0.32 ? "blocker" : "warning",
      fieldPaths: [`${input.fieldPathPrefix}/frame`, `${input.fieldPathPrefix}/payload`],
      messageKey: "errors.label.qrModuleTooSmall",
      messageParams: {
        moduleCountN: N,
        moduleWidthMm: Number(moduleWidthMm.toFixed(3)),
        minMm: Number(minRecommendedModuleMm.toFixed(2)),
      },
      suggestedAction: "Vergrößere die QR-Fläche, verkürze den Inhalt oder wähle eine niedrigere Fehlerkorrekturstufe.",
    });
  }

  // Generate square module polygons in local QR frame (centered, RH_Z_UP: row 0 is top -> +Y)
  const rad = (normalizedRot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const polygons: Array<Array<[number, number]>> = [];
  const localSquares: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      if (!qr.modules.get(row, col)) continue;
      const x0 = -input.frame.widthMm / 2 + (quietZoneModules + col) * moduleWidthMm;
      const x1 = x0 + moduleWidthMm;
      const yTop = input.frame.heightMm / 2 - (quietZoneModules + row) * moduleWidthMm;
      const yBot = yTop - moduleWidthMm;
      localSquares.push({ x0, y0: yBot, x1, y1: yTop });

      const corners: Array<[number, number]> = [
        [x0, yBot],
        [x1, yBot],
        [x1, yTop],
        [x0, yTop],
      ];
      polygons.push(
        corners.map(([px, py]): [number, number] => [
          px * cos - py * sin + input.frame.xMm,
          px * sin + py * cos + input.frame.yMm,
        ])
      );
    }
  }

  // Independent digital readback test from a bitmap rasterized out of the actual geometric squares! (Abnahme #13)
  const pxPerModule = 4;
  const imgSize = totalModules * pxPerModule;
  const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
  rgba.fill(255); // White quiet zone & background

  for (const sq of localSquares) {
    const u0 = Math.round(((sq.x0 + input.frame.widthMm / 2) / input.frame.widthMm) * imgSize);
    const u1 = Math.round(((sq.x1 + input.frame.widthMm / 2) / input.frame.widthMm) * imgSize);
    const v0 = Math.round(((input.frame.heightMm / 2 - sq.y1) / input.frame.heightMm) * imgSize);
    const v1 = Math.round(((input.frame.heightMm / 2 - sq.y0) / input.frame.heightMm) * imgSize);
    for (let py = Math.max(0, v0); py < Math.min(imgSize, v1); py++) {
      for (let px = Math.max(0, u0); px < Math.min(imgSize, u1); px++) {
        const idx = (py * imgSize + px) * 4;
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 255;
      }
    }
  }

  const decoded = jsQR(rgba, imgSize, imgSize, { inversionAttempts: "dontInvert" });
  const decodedPayload = decoded?.data ?? null;
  const digitalDecodePassed = decodedPayload === input.payload;

  if (!digitalDecodePassed) {
    issues.push({
      code: "LABEL.QR_DECODE_FAILED",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/payload`, `${input.fieldPathPrefix}/frame`],
      messageKey: "errors.label.qrDecodeFailed",
      suggestedAction: "Der digitale Rücklesetest aus der Geometrie ist fehlgeschlagen. Prüfe Nutzlast und Größe.",
    });
  }

  return {
    moduleCountN: N,
    quietZoneModules,
    moduleWidthMm: Number(moduleWidthMm.toFixed(4)),
    polygons,
    digitalDecodePassed,
    decodedPayload,
    issues,
  };
}
