import { createHash } from "node:crypto";
import type {
  ClearanceBasis,
  CylindricalFitDefinition,
  FitDefinition,
  FitTestDelta,
  LocaleCode,
  PrismaticFitDefinition,
  StructuredIssue,
} from "./types.js";

export interface ParsedNumberResult {
  ok: boolean;
  value: number | null;
  issue?: StructuredIssue;
}

/**
 * Parses localized numeric inputs (e.g. German decimal comma "12,5") strictly into finite mm JSON numbers.
 * Distinguishes empty string (null) from numeric 0, rejects unit suffixes, NaN, Infinity, and never clamps silently.
 */
export function parseLocalizedLengthMm(
  raw: unknown,
  fieldPath: string,
  options: { required?: boolean; min?: number; max?: number } = {}
): ParsedNumberResult {
  if (raw === null || raw === undefined || raw === "") {
    if (options.required) {
      return {
        ok: false,
        value: null,
        issue: {
          code: "CORE.NUMBER_REQUIRED",
          severity: "blocker",
          fieldPaths: [fieldPath],
          messageKey: "errors.number.required",
          suggestedAction: "Bitte einen gültigen Wert in Millimetern eingeben.",
        },
      };
    }
    return { ok: true, value: null };
  }

  let num: number;
  if (typeof raw === "number") {
    num = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") {
      return parseLocalizedLengthMm(null, fieldPath, options);
    }
    // Reject unit strings like "12 mm" or "12cm" or scientific nonsense / letters
    if (/[a-zA-Zµμ°%]/.test(trimmed)) {
      return {
        ok: false,
        value: null,
        issue: {
          code: "CORE.UNIT_STRING_REJECTED",
          severity: "blocker",
          fieldPaths: [fieldPath],
          messageKey: "errors.number.unitStringRejected",
          messageParams: { input: trimmed },
          suggestedAction: "Gib nur die Zahl in Millimetern ohne Einheitenkürzel ein.",
        },
      };
    }
    // Accept either German comma decimal or dot decimal, no silent rounding
    let normalized = trimmed.replace(/\s+/g, "");
    const commaCount = (normalized.match(/,/g) ?? []).length;
    const dotCount = (normalized.match(/\./g) ?? []).length;
    if (commaCount > 1 || dotCount > 1 || (commaCount === 1 && dotCount === 1)) {
      return {
        ok: false,
        value: null,
        issue: {
          code: "CORE.NUMBER_INVALID_FORMAT",
          severity: "blocker",
          fieldPaths: [fieldPath],
          messageKey: "errors.number.invalidFormat",
          messageParams: { input: trimmed },
          suggestedAction: "Verwende ein eindeutiges Dezimalzeichen (Komma oder Punkt).",
        },
      };
    }
    normalized = normalized.replace(",", ".");
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) {
      return {
        ok: false,
        value: null,
        issue: {
          code: "CORE.NUMBER_INVALID_FORMAT",
          severity: "blocker",
          fieldPaths: [fieldPath],
          messageKey: "errors.number.invalidFormat",
          messageParams: { input: trimmed },
        },
      };
    }
    num = Number(normalized);
  } else {
    return {
      ok: false,
      value: null,
      issue: {
        code: "CORE.NUMBER_INVALID_TYPE",
        severity: "blocker",
        fieldPaths: [fieldPath],
        messageKey: "errors.number.invalidType",
      },
    };
  }

  if (!Number.isFinite(num)) {
    return {
      ok: false,
      value: null,
      issue: {
        code: "CORE.NUMBER_NOT_FINITE",
        severity: "blocker",
        fieldPaths: [fieldPath],
        messageKey: "errors.number.notFinite",
      },
    };
  }

  if (options.min !== undefined && num < options.min) {
    return {
      ok: false,
      value: null,
      issue: {
        code: "CORE.NUMBER_BELOW_MIN",
        severity: "blocker",
        fieldPaths: [fieldPath],
        messageKey: "errors.number.belowMin",
        messageParams: { value: num, min: options.min },
        suggestedAction: `Wert auf mindestens ${options.min} mm erhöhen.`,
      },
    };
  }

  if (options.max !== undefined && num > options.max) {
    return {
      ok: false,
      value: null,
      issue: {
        code: "CORE.NUMBER_ABOVE_MAX",
        severity: "blocker",
        fieldPaths: [fieldPath],
        messageKey: "errors.number.aboveMax",
        messageParams: { value: num, max: options.max },
        suggestedAction: `Wert auf höchstens ${options.max} mm verringern.`,
      },
    };
  }

  return { ok: true, value: Object.is(num, -0) ? 0 : num };
}

export function formatLocalizedNumber(value: number, locale: LocaleCode, maxDecimals = 2): string {
  const map: Record<LocaleCode, string> = {
    de: "de-DE",
    en: "en-US",
    fr: "fr-FR",
    es: "es-ES",
    nl: "nl-NL",
  };
  return new Intl.NumberFormat(map[locale], {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
    useGrouping: false,
  }).format(value);
}

/**
 * Canonical deterministic JSON serialization for inputDigest calculation.
 * Key order and -0 vs 0 never create random digest differences.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("CORE.NUMBER_NOT_FINITE: Kanonische Serialisierung erlaubt nur endliche Zahlen.");
    }
    return Object.is(value, -0) ? "0" : String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(record[k])).join(",") + "}";
  }
  throw new Error(`Unsupported value in canonicalJson: ${typeof value}`);
}

export function computeInputDigest(payload: unknown): string {
  return createHash("sha256").update(canonicalJson(payload), "utf8").digest("hex");
}

/**
 * Shared cylindrical fit equation (Section 12 & F28).
 * radial -> diametralClearance = 2 * radialValueMm.
 * female receiver: targetDiameter = measuredOuterMm + diametralClearance.
 * male plug: targetDiameter = measuredInnerMm - diametralClearance.
 */
export function resolveDiametralClearanceMm(clearance: CylindricalFitDefinition["clearance"]): number {
  return clearance.basis === "radial" ? clearance.valueMm * 2 : clearance.valueMm;
}

export function computeCylindricalTargetDiameterMm(
  measuredReferenceMm: number,
  fit: CylindricalFitDefinition
): { targetDiameterMm: number; diametralClearanceMm: number; radialClearanceMm: number } {
  const diametralClearanceMm = resolveDiametralClearanceMm(fit.clearance);
  const radialClearanceMm = diametralClearanceMm / 2;
  const targetDiameterMm =
    fit.matingRole === "female"
      ? measuredReferenceMm + diametralClearanceMm
      : measuredReferenceMm - diametralClearanceMm;
  return {
    targetDiameterMm: Number(targetDiameterMm.toFixed(6)),
    diametralClearanceMm: Number(diametralClearanceMm.toFixed(6)),
    radialClearanceMm: Number(radialClearanceMm.toFixed(6)),
  };
}

/**
 * Shared prismatic contour offset (Section 12).
 * female expands outer contour by +normalOffsetMm; male shrinks inner contour by -normalOffsetMm.
 */
export function computePrismaticSignedOffsetMm(fit: PrismaticFitDefinition): number {
  return fit.matingRole === "female" ? fit.clearance.valueMm : -fit.clearance.valueMm;
}

export function convertClearanceBasis(
  valueMm: number,
  fromBasis: ClearanceBasis,
  toBasis: ClearanceBasis
): number {
  if (fromBasis === toBasis) return valueMm;
  if (fromBasis === "radial" && toBasis === "diametral") return valueMm * 2;
  if (fromBasis === "diametral" && toBasis === "radial") return valueMm / 2;
  throw new Error(`CORE.FIT_BASIS_MISMATCH: Umrechnung zwischen ${fromBasis} und ${toBasis} ist unzulässig.`);
}

export function applyFitDeltaToFitDefinition(
  fit: FitDefinition,
  delta: FitTestDelta,
  options: { allowExplicitBasisConversion?: boolean } = {}
): { updatedFit: FitDefinition; convertedDeltaMm: number; baseValueMm: number; effectiveValueMm: number } {
  if (delta.quantity !== "clearance") {
    throw new Error("CORE.FIT_DELTA_UNSUPPORTED_QUANTITY");
  }
  const targetBasis = fit.clearance.basis;
  if (delta.basis !== targetBasis && !options.allowExplicitBasisConversion) {
    throw new Error(
      `CORE.FIT_BASIS_MISMATCH: Delta-Basis (${delta.basis}) passt nicht zur Zielbasis (${targetBasis}).`
    );
  }
  const convertedDeltaMm = convertClearanceBasis(delta.valueMm, delta.basis, targetBasis);
  const baseValueMm = fit.clearance.valueMm;
  const effectiveValueMm = Number((baseValueMm + convertedDeltaMm).toFixed(6));
  const updatedFit: FitDefinition =
    fit.kind === "cylindrical"
      ? {
          ...fit,
          clearance: { basis: fit.clearance.basis, valueMm: effectiveValueMm },
        }
      : {
          ...fit,
          clearance: { basis: fit.clearance.basis, valueMm: effectiveValueMm },
        };
  return { updatedFit, convertedDeltaMm, baseValueMm, effectiveValueMm };
}
