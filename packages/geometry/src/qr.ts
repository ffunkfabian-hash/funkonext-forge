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
  /**
   * Printed colours of the modules and of the surface around them (G9). The readback test renders exactly these
   * luminances; without colours it assumes dark modules on a light surface (e.g. engraved or cut-out codes).
   */
  colors?: { moduleHex: string; backgroundHex: string };
}

/** Minimum luminance contrast ratio between modules and background that phone cameras read reliably. */
export const QR_MIN_CONTRAST_RATIO = 3;

const isHexColour = (hex: string) => /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.trim());

/** WCAG relative luminance of a #RRGGBB colour (0 = black, 1 = white). */
export function relativeLuminance(hex: string): number {
  const long = hex.trim().replace(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i, "$1$1$2$2$3$3");
  const m = /^#?([0-9a-f]{6})$/i.exec(long);
  if (!m) throw Object.assign(new Error(`CORE.VALIDATION_FAILED: „${hex.slice(0, 20)}“ ist keine gültige Farbe. Bitte die Farbe neu auswählen.`), { statusCode: 400 });
  const v = parseInt(m[1]!, 16);
  const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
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
      suggestedAction: "Ein QR-Code muss quadratisch sein. Stelle Breite und Höhe auf denselben Wert.",
    });
  }

  const normalizedRot = ((input.frame.rotationDeg % 360) + 360) % 360;
  if (![0, 90, 180, 270].includes(normalizedRot)) {
    issues.push({
      code: "LABEL.QR_ROTATION_INVALID",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/frame/rotationDeg`],
      messageKey: "errors.label.qrRotationInvalid",
      suggestedAction: "QR-Codes lassen sich nur in 90°-Schritten drehen.",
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

  for (const hex of Object.values(input.colors ?? {})) {
    if (isHexColour(hex)) continue;
    issues.push({
      code: "CORE.VALIDATION_FAILED",
      severity: "blocker",
      fieldPaths: ["/parameters/materials"],
      messageKey: "Eine Farbe des QR-Codes ist ungültig. Wähle die Farben neu aus.",
    });
    break;
  }

  // The library only throws when the content does not fit into the largest code
  let qr: ReturnType<typeof QRCode.create> | null = null;
  if (!issues.some((i) => i.severity === "blocker")) {
    try {
      qr = QRCode.create(input.payload, { errorCorrectionLevel: input.errorCorrection });
    } catch {
      issues.push({
        code: "LABEL.QR_TOO_LONG",
        severity: "blocker",
        fieldPaths: [`${input.fieldPathPrefix}/payload`],
        messageKey: "Der Inhalt ist zu lang für einen QR-Code. Kürze ihn oder wähle eine niedrigere Fehlerkorrektur.",
      });
    }
  }

  if (!qr) {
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
  // Rendered with the real printed luminances and polarity (G9): a white-on-black assumption hid unreadable codes.
  const moduleHex = input.colors?.moduleHex ?? "#000000";
  const backgroundHex = input.colors?.backgroundHex ?? "#FFFFFF";
  const toGray = (hex: string) => Math.round(Math.min(1, Math.max(0, relativeLuminance(hex))) ** (1 / 2.2) * 255);
  const moduleGray = toGray(moduleHex);
  const backgroundGray = toGray(backgroundHex);
  const pxPerModule = 4;
  const imgSize = totalModules * pxPerModule;
  const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = backgroundGray;
    rgba[i + 1] = backgroundGray;
    rgba[i + 2] = backgroundGray;
    rgba[i + 3] = 255;
  }

  for (const sq of localSquares) {
    const u0 = Math.round(((sq.x0 + input.frame.widthMm / 2) / input.frame.widthMm) * imgSize);
    const u1 = Math.round(((sq.x1 + input.frame.widthMm / 2) / input.frame.widthMm) * imgSize);
    const v0 = Math.round(((input.frame.heightMm / 2 - sq.y1) / input.frame.heightMm) * imgSize);
    const v1 = Math.round(((input.frame.heightMm / 2 - sq.y0) / input.frame.heightMm) * imgSize);
    for (let py = Math.max(0, v0); py < Math.min(imgSize, v1); py++) {
      for (let px = Math.max(0, u0); px < Math.min(imgSize, u1); px++) {
        const idx = (py * imgSize + px) * 4;
        rgba[idx] = moduleGray;
        rgba[idx + 1] = moduleGray;
        rgba[idx + 2] = moduleGray;
        rgba[idx + 3] = 255;
      }
    }
  }

  const contrast = contrastRatio(moduleHex, backgroundHex);
  const inverted = relativeLuminance(moduleHex) > relativeLuminance(backgroundHex);
  const decoded = contrast >= QR_MIN_CONTRAST_RATIO ? jsQR(rgba, imgSize, imgSize, { inversionAttempts: "dontInvert" }) : null;
  // Light modules on a dark surface only decode with inversion, which many phone cameras do not attempt
  const decodedInverted =
    !decoded && inverted && contrast >= QR_MIN_CONTRAST_RATIO ? jsQR(rgba, imgSize, imgSize, { inversionAttempts: "attemptBoth" }) : null;
  const decodedPayload = decoded?.data ?? decodedInverted?.data ?? null;
  const digitalDecodePassed = decodedPayload === input.payload;

  if (contrast < QR_MIN_CONTRAST_RATIO) {
    issues.push({
      code: "LABEL.QR_LOW_CONTRAST",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/colors`, "/parameters/materials"],
      messageKey: `QR-Code nicht lesbar: Modul- und Untergrundfarbe unterscheiden sich zu wenig (Kontrast ${contrast.toFixed(1).replace(".", ",")} : 1, nötig mindestens ${QR_MIN_CONTRAST_RATIO} : 1).`,
      messageParams: { contrastRatio: Number(contrast.toFixed(2)), minContrastRatio: QR_MIN_CONTRAST_RATIO, moduleHex, backgroundHex },
      suggestedAction: "Für die QR-Module eine deutlich dunklere Farbe als für den Untergrund wählen, z. B. Schwarz auf Weiß.",
    });
  } else if (inverted && digitalDecodePassed) {
    issues.push({
      code: "LABEL.QR_INVERTED_POLARITY",
      severity: "warning",
      fieldPaths: [`${input.fieldPathPrefix}/colors`, "/parameters/materials"],
      messageKey: "QR-Code ist invertiert (helle Module auf dunklem Grund): viele Handykameras und Scanner-Apps lesen ihn nicht.",
      messageParams: { moduleHex, backgroundHex },
      suggestedAction: "Farben tauschen, sodass dunkle Module auf hellem Untergrund liegen.",
    });
  }

  if (!digitalDecodePassed && contrast >= QR_MIN_CONTRAST_RATIO) {
    issues.push({
      code: "LABEL.QR_DECODE_FAILED",
      severity: "blocker",
      fieldPaths: [`${input.fieldPathPrefix}/payload`, `${input.fieldPathPrefix}/frame`],
      messageKey: "errors.label.qrDecodeFailed",
      suggestedAction: "Der QR-Code lässt sich nicht zurücklesen. Mach ihn größer oder kürze den Inhalt.",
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

/** Synchronous, pure-SVG QR renderer for Share Cards (zero external APIs, 100% GDPR-safe) */
export function renderShareQrSvg(payload: string): string {
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const qz = 3;
  const total = n + qz * 2;
  const rects: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) {
        rects.push(`M${c + qz},${r + qz}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff" rx="2"/><path d="${rects.join("")}" fill="#0f172a"/></svg>`;
}

export type WifiQrSecurity = "WPA" | "WEP" | "nopass";

export interface WifiQrInput {
  ssid: string;
  password?: string;
  security?: WifiQrSecurity;
  hidden?: boolean;
}

/** Escapes reserved WiFi QR characters (\ ; , " :) per ZXing / Android / iOS specification. */
function escapeWifiQrField(raw: string): string {
  return raw.replace(/([\\;,":])/g, "\\$1");
}

/**
 * Builds a standard smartphone-scannable WiFi QR payload string:
 * `WIFI:T:WPA;S:<ssid>;P:<password>;H:<hidden>;;`
 */
export function buildWifiQrPayload(input: WifiQrInput): string {
  const ssid = input.ssid.trim().slice(0, 64);
  const security: WifiQrSecurity = input.security === "WEP" || input.security === "nopass" ? input.security : "WPA";
  const password = security === "nopass" ? "" : (input.password ?? "").slice(0, 64);
  const parts = [`T:${security}`, `S:${escapeWifiQrField(ssid)}`];
  if (security !== "nopass" && password.length > 0) {
    parts.push(`P:${escapeWifiQrField(password)}`);
  }
  if (input.hidden) {
    parts.push("H:true");
  }
  return `WIFI:${parts.join(";")};;`;
}
