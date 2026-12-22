import type { StructuredIssue } from "@funkonext/contracts";
import {
  makeCollisionFreeFilename,
  neutralizeSpreadsheetFormulaCell,
  assertBatchSize,
  evaluateContentSafety,
  extractUserTextFromParameters,
  newContentCheckRun,
  parseBatchCsv,
  type AuthActor,
  type ForgePlatform,
} from "@funkonext/core";
import { DIN_PICTOGRAM_SPECS, findDinPictogram, type DinSignKind } from "./din-pictograms.js";
import { normalizeDinSignParams, validateDinSignParameters } from "./din-signs.js";
import { prepareTagSeries } from "./keychain-series.js";
import { normalizeOrganizerParams, validateOrganizerParameters } from "./organizer-systems.js";

export const CSV_BATCH_MODULES = ["organizer-systems", "din-signs", "keychain-tags"] as const;
export type GenericCsvModuleId = (typeof CSV_BATCH_MODULES)[number];
export const isCsvBatchModule = (id: string): id is GenericCsvModuleId => (CSV_BATCH_MODULES as readonly string[]).includes(id);

export interface GenericCsvPreviewRow {
  rowIndex: number;
  rowKey: string;
  filename: string;
  labelPreview: string;
  quantity: number;
  status: "valid" | "invalid";
  issues: StructuredIssue[];
  parameters: Record<string, unknown>;
}

export interface GenericCsvPreviewResult {
  moduleId: GenericCsvModuleId;
  delimiter: "," | ";" | "\t";
  headers: string[];
  detectedMapping: Record<string, string>;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  rows: GenericCsvPreviewRow[];
  /** Remarks on the table as a whole. */
  notes: string[];
  spreadsheetSafeCsv: string;
}

const DIN_COLOR_DEFAULTS: Record<DinSignKind, { plateHex: string; borderHex: string; symbolHex: string }> = {
  warning: { plateHex: "#FACC15", borderHex: "#111827", symbolHex: "#111827" },
  prohibition: { plateHex: "#F8FAFC", borderHex: "#DC2626", symbolHex: "#111827" },
  mandatory: { plateHex: "#1D4ED8", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
  rescue: { plateHex: "#15803D", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" },
  info: { plateHex: "#1E293B", borderHex: "#F97316", symbolHex: "#F8FAFC" },
};

function escapeCsvCell(val: string): string {
  if (/[",\r\n;]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}

function parseGermanNum(raw: string): number {
  return Number(raw.trim().replace(",", "."));
}

function autoDetectMapping(moduleId: GenericCsvModuleId, headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of headers) {
    const key = h
      .trim()
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "");
    // A number may well be printed on a key tag, so there it does not name the file
    if ((moduleId === "keychain-tags" ? /^(datei|dateiname|filename|slug)$/ : /^(nr|nummer|id|datei|filename|slug)$/).test(key)) {
      map[h] = "filename";
    } else if (/^(menge|qty|quantity|anzahl|stueck|stuck)$/.test(key)) {
      map[h] = "quantity";
    } else if (moduleId === "keychain-tags") {
      if (/^(name|namen|vorname|text|beschriftung|label|titel)$/.test(key)) map[h] = "text";
      else if (/^(qr|qr-code|qrcode|link|url|website|webseite)$/.test(key)) map[h] = "qr";
      else map[h] = "column";
    } else if (moduleId === "organizer-systems") {
      if (/^(text|beschriftung|label|kabel|fach|kiste|name|titel)$/.test(key)) {
        map[h] = "labelText";
      } else if (/^(breite|breite_mm|width|width_mm)$/.test(key)) {
        map[h] = "labelWidthMm";
      } else if (/^(hoehe|hohe|hoehe_mm|height|height_mm)$/.test(key)) {
        map[h] = "labelHeightMm";
      } else if (/^(kabel_mm|durchmesser|diameter|cable)$/.test(key)) {
        map[h] = "cableDiameterMm";
      } else {
        map[h] = "ignore";
      }
    } else {
      if (/^(haupttext|text|beschriftung|titel|caption|name)$/.test(key)) {
        map[h] = "captionText";
      } else if (/^(unterzeile|zusatz|subtext|sub|hinweis)$/.test(key)) {
        map[h] = "subText";
      } else if (/^(piktogramm|din|code|symbol|icon)$/.test(key)) {
        map[h] = "pictogram";
      } else if (/^(wlan|ssid|wifi|netzwerk)$/.test(key)) {
        map[h] = "wifiSsid";
      } else if (/^(passwort|password|key|pw)$/.test(key)) {
        map[h] = "wifiPassword";
      } else if (/^(breite|breite_mm|width|width_mm)$/.test(key)) {
        map[h] = "widthMm";
      } else if (/^(hoehe|hohe|hoehe_mm|height|height_mm)$/.test(key)) {
        map[h] = "heightMm";
      } else {
        map[h] = "ignore";
      }
    }
  }
  return map;
}

/**
 * Parses and validates a CSV batch for `organizer-systems` (e.g. cable tags & drawer/Eurobox label clips),
 * `din-signs` (DIN safety signs & WiFi QR signs) or `keychain-tags` (names, numbers and QR codes) with partial-error isolation and collision-free filenames.
 */
export function previewGenericCsvBatch(input: {
  moduleId: GenericCsvModuleId;
  baseParameters: Record<string, unknown>;
  csvText: string;
  format?: "stl" | "3mf";
  mapping?: Record<string, string>;
}): GenericCsvPreviewResult {
  const parsed = parseBatchCsv(input.csvText);
  const ext = input.format === "3mf" ? "3mf" : "stl";
  const detectedMapping =
    input.mapping && Object.keys(input.mapping).length > 0
      ? input.mapping
      : autoDetectMapping(input.moduleId, parsed.headers);

  const usedNames = new Set<string>();
  const rows: GenericCsvPreviewRow[] = [];
  const checked = newContentCheckRun();
  const tagRow = input.moduleId === "keychain-tags" ? prepareTagSeries(input.baseParameters, parsed.headers, detectedMapping) : null;

  for (let idx = 0; idx < parsed.rows.length; idx++) {
    const rawRow = parsed.rows[idx]!;
    const cells = rawRow.cells;
    const issues: StructuredIssue[] = [];
    let nextParams: Record<string, unknown> = tagRow ? {} : JSON.parse(JSON.stringify(input.baseParameters));
    let quantity = 1;
    let labelHint = rawRow.rowKey;
    let hasExplicitFilename = false;
    let labelPreview = "";

    for (const [col, target] of Object.entries(detectedMapping)) {
      if (target === "ignore") continue;
      const cell = (cells[col] ?? "").trim();

      if (target === "filename" && cell) {
        labelHint = cell;
        hasExplicitFilename = true;
      } else if (target === "quantity" && cell) {
        const q = Number.parseInt(cell, 10);
        if (!Number.isFinite(q) || q < 1 || q > 200) {
          issues.push({
            code: "CORE.CSV_QUANTITY_INVALID",
            severity: "blocker",
            fieldPaths: ["/batch/quantity"],
            messageKey: `Ungültige Menge "${cell}" (1–200 erlaubt).`,
          });
        } else {
          quantity = q;
        }
      } else if (input.moduleId === "organizer-systems") {
        if (target === "labelText") {
          nextParams.labelText = cell.slice(0, 28);
          labelPreview = cell.slice(0, 28);
          if (!hasExplicitFilename && cell) labelHint = cell;
        } else if ((target === "labelWidthMm" || target === "labelHeightMm" || target === "cableDiameterMm") && cell) {
          const n = parseGermanNum(cell);
          if (!Number.isFinite(n) || n <= 0) {
            issues.push({
              code: "ORG.CSV_NUMBER_INVALID",
              severity: "blocker",
              fieldPaths: [`/parameters/${target}`],
              messageKey: `Ungültiger Zahlenwert "${cell}" in Spalte "${col}".`,
            });
          } else {
            nextParams[target] = n;
          }
        }
      } else if (input.moduleId === "din-signs") {
        if (target === "captionText") {
          nextParams.captionText = cell.slice(0, 32);
          nextParams.includeCaption = true;
          labelPreview = cell.slice(0, 32);
          if (!hasExplicitFilename && cell) labelHint = cell;
        } else if (target === "subText") {
          nextParams.subText = cell.slice(0, 36);
        } else if (target === "pictogram" && cell) {
          const found = findDinPictogram(cell);
          if (!found) {
            issues.push({
              code: "SIGN.CSV_UNKNOWN_PICTOGRAM",
              severity: "blocker",
              fieldPaths: ["/parameters/pictogram"],
              messageKey: `Unbekanntes DIN-Piktogramm "${cell}" (z. B. W017, P002, M004, E003, F001, H004).`,
            });
          } else {
            nextParams.pictogram = found.id;
            const formerOwner = DIN_PICTOGRAM_SPECS.find(
              (s) => s.id !== found.id && s.legacyCodes?.some((code) => code.toLowerCase() === cell.toLowerCase())
            );
            if (formerOwner) {
              issues.push({
                code: "SIGN.CSV_CODE_REASSIGNED",
                severity: "warning",
                fieldPaths: ["/parameters/pictogram"],
                messageKey: `Code ${cell.toUpperCase()} bedeutet nach ISO 7010 „${found.label}“. Frühere Versionen druckten damit „${formerOwner.label}“: bitte die Richtung prüfen.`,
                messageParams: { code: cell.toUpperCase(), now: found.id, before: formerOwner.id },
                suggestedAction: `Für das frühere Zeichen „${formerOwner.id}“ in die Spalte schreiben.`,
              });
            }
            nextParams.signKind = found.group;
            const mat = { ...(DIN_COLOR_DEFAULTS[found.group] || DIN_COLOR_DEFAULTS.warning) };
            if (found.rescueColorHex) mat.plateHex = found.rescueColorHex;
            nextParams.materials = mat;
            // Portrait DIN combi-signs have aspect ~1:1.32; cap inherited landscape width when no width column is mapped
            const hasExplicitWidthCol = Object.values(detectedMapping).includes("widthMm");
            if (
              !hasExplicitWidthCol &&
              (found.group === "warning" || found.group === "prohibition" || found.group === "mandatory") &&
              Number(nextParams.widthMm ?? 92) > 112
            ) {
              nextParams.widthMm = 100;
            }
          }
        } else if (target === "wifiSsid" && cell) {
          nextParams.wifiQrEnabled = true;
          nextParams.wifiSsid = cell.slice(0, 64);
          if (!labelPreview) labelPreview = `WLAN: ${cell.slice(0, 24)}`;
          if (!hasExplicitFilename) labelHint = `wlan_${cell}`;
        } else if (target === "wifiPassword") {
          nextParams.wifiPassword = cell.slice(0, 64);
        } else if ((target === "widthMm" || target === "heightMm") && cell) {
          const n = parseGermanNum(cell);
          if (!Number.isFinite(n) || n < 36 || n > 220) {
            issues.push({
              code: "SIGN.CSV_NUMBER_INVALID",
              severity: "blocker",
              fieldPaths: [`/parameters/${target}`],
              messageKey: `Maß "${cell}" in "${col}" außerhalb 36–220 mm.`,
            });
          } else {
            nextParams[target] = n;
          }
        }
      }
    }

    if (tagRow) {
      const made = tagRow.row(cells);
      nextParams = made.parameters;
      issues.push(...made.issues);
      labelPreview = made.label;
      if (!hasExplicitFilename && made.filename) labelHint = made.filename;
    } else if (input.moduleId === "organizer-systems") {
      const normalized = normalizeOrganizerParams(nextParams);
      const fam = normalized.organizerFamily;
      if ((fam === "cable_tag" || fam === "drawer_label_clip") && !normalized.labelText.trim()) {
        issues.push({
          code: "ORG.CSV_EMPTY_LABEL",
          severity: "blocker",
          fieldPaths: ["/parameters/labelText"],
          messageKey: "Beschriftung darf bei Kabel-Markierfahnen / Kisten-Clips nicht leer sein.",
        });
      }
      issues.push(...validateOrganizerParameters(normalized as unknown as Record<string, unknown>));
      if (!labelPreview) labelPreview = normalized.labelText || fam;
    } else {
      const normalized = normalizeDinSignParams(nextParams);
      issues.push(...validateDinSignParameters(normalized as unknown as Record<string, unknown>));
      if (!labelPreview) labelPreview = normalized.captionText || normalized.pictogram;
    }

    issues.push(...evaluateContentSafety(extractUserTextFromParameters(nextParams), checked).issues);

    const filename = makeCollisionFreeFilename(labelHint, ext, usedNames);
    const hasBlocker = issues.some((i) => i.severity === "blocker");

    rows.push({
      rowIndex: rawRow.rowIndex,
      rowKey: rawRow.rowKey,
      filename,
      labelPreview,
      quantity,
      status: hasBlocker ? "invalid" : "valid",
      issues,
      parameters: nextParams,
    });
  }

  const safeLines: string[] = [
    ["Zeile", "Dateiname", "Vorschau", "Menge", "Status"].join(";"),
    ...rows.map((r) =>
      [
        String(r.rowIndex),
        r.filename,
        neutralizeSpreadsheetFormulaCell(r.labelPreview),
        String(r.quantity),
        r.status,
      ]
        .map(escapeCsvCell)
        .join(";")
    ),
  ];

  return {
    moduleId: input.moduleId,
    delimiter: parsed.delimiter,
    headers: parsed.headers,
    detectedMapping,
    totalRows: rows.length,
    validCount: rows.filter((r) => r.status === "valid").length,
    invalidCount: rows.filter((r) => r.status === "invalid").length,
    rows,
    notes: tagRow?.notes ?? [],
    spreadsheetSafeCsv: safeLines.join("\n"),
  };
}

/**
 * Runs a CSV batch for one of `CSV_BATCH_MODULES` via the shared Core BatchService,
 * isolating invalid rows and producing a downloadable ZIP + `batch-manifest.json`.
 */
export async function runGenericCsvBatch(
  platform: ForgePlatform,
  actor: AuthActor,
  input: {
    projectId: string;
    baseRevisionId?: string;
    title: string;
    format: "stl" | "3mf";
    csvText: string;
    mapping?: Record<string, string>;
    /** Adds ready print plates for the printer of the project (3MF only). */
    plates?: boolean;
  }
) {
  const proj = platform.projects.openProject(actor, input.projectId);
  const rev = platform.projects.getAccessibleRevision(proj, input.baseRevisionId);
  const baseRevId = rev.revisionId;
  if (!isCsvBatchModule(rev.moduleId)) {
    const err = new Error("CORE.BATCH_MODULE_UNSUPPORTED");
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const preview = previewGenericCsvBatch({
    moduleId: rev.moduleId,
    baseParameters: rev.parameters,
    csvText: input.csvText,
    format: input.format,
    mapping: input.mapping,
  });

  const validRows = preview.rows.filter((r) => r.status === "valid");
  assertBatchSize(validRows.reduce((sum, row) => sum + row.quantity, 0));
  const variants: Array<{ itemId: string; filename: string; parameterOverrides: Record<string, unknown> }> = [];
  for (const row of validRows) {
    for (let copy = 1; copy <= row.quantity; copy++) {
      const ext = input.format === "3mf" ? ".3mf" : ".stl";
      const stem = row.filename.endsWith(ext) ? row.filename.slice(0, -ext.length) : row.filename;
      // Laid out on plates, copies share one file
      const outName = row.quantity > 1 && !(input.plates && input.format === "3mf") ? `${stem}_x${copy}${ext}` : row.filename;
      variants.push({
        itemId: row.quantity > 1 ? `${row.rowKey}-c${copy}` : row.rowKey,
        filename: outName,
        parameterOverrides: row.parameters,
      });
    }
  }

  const batch = await platform.batches.runBatch(actor, {
    projectId: input.projectId,
    baseRevisionId: baseRevId,
    title: input.title,
    format: input.format,
    variants,
    plates: input.plates,
  });

  return {
    ...batch,
    previewSummary: {
      totalRows: preview.totalRows,
      validRows: preview.validCount,
      invalidRows: preview.invalidCount,
      generatedFiles: variants.length,
      notes: preview.notes,
    },
    invalidRowReports: preview.rows
      .filter((r) => r.status === "invalid")
      .map((r) => ({ rowIndex: r.rowIndex, rowKey: r.rowKey, filename: r.filename, issues: r.issues })),
    /** Printed, but not as the table may have meant it; remarks on the model itself are with the items. */
    rowRemarks: validRows
      .map((r) => ({ rowIndex: r.rowIndex, rowKey: r.rowKey, issues: r.issues.filter((i) => i.severity === "warning" && i.code.startsWith("TAG.SERIES_")) }))
      .filter((r) => r.issues.length > 0),
    spreadsheetSafeCsv: preview.spreadsheetSafeCsv,
  };
}
