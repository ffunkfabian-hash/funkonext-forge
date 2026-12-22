import type { StructuredIssue } from "@funkonext/contracts";
import {
  makeCollisionFreeFilename,
  neutralizeSpreadsheetFormulaCell,
  evaluateContentSafety,
  extractUserTextFromParameters,
  newContentCheckRun,
  parseBatchCsv,
  type AuthActor,
  type ForgePlatform,
} from "@funkonext/core";
import { validateLabelsParameters } from "./schema.js";
import type { LabelParameters } from "./types.js";

export type CsvColumnTarget =
  | `text:${string}`
  | `qr:${string}`
  | "size.widthMm"
  | "size.heightMm"
  | "filename"
  | "quantity"
  | "ignore";

export interface CsvBatchMapping {
  columns: Record<string, CsvColumnTarget>;
  defaultFormat?: "stl" | "3mf";
}

export interface CsvManualOverride {
  rowKey: string;
  parameterPatch: Partial<{
    textById: Record<string, string>;
    qrById: Record<string, string>;
    widthMm: number;
    heightMm: number;
    quantity: number;
    filenameLabel: string;
  }>;
}

export interface CsvBatchPreviewRow {
  rowIndex: number;
  rowKey: string;
  filename: string;
  quantity: number;
  status: "valid" | "invalid";
  hasManualOverride: boolean;
  issues: StructuredIssue[];
  parameters: LabelParameters;
  safeExportRow: Record<string, string>;
}

export interface CsvBatchPreviewResult {
  delimiter: "," | ";" | "\t";
  headers: string[];
  totalRows: number;
  validCount: number;
  invalidCount: number;
  rows: CsvBatchPreviewRow[];
  spreadsheetSafeCsv: string;
}

function cloneParams(base: LabelParameters): LabelParameters {
  return JSON.parse(JSON.stringify(base)) as LabelParameters;
}

function escapeCsvCell(val: string): string {
  if (/[",\r\n]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}

/**
 * Parses a CSV table, applies explicit column mappings + preserved manual overrides (idempotent re-import — Abnahme #15 & #16),
 * generates collision-free filenames, and validates every single row independently.
 */
export function previewLabelsCsvBatch(input: {
  baseParameters: LabelParameters;
  csvText: string;
  mapping: CsvBatchMapping;
  format?: "stl" | "3mf";
  manualOverrides?: CsvManualOverride[];
  rowKeyColumn?: string;
}): CsvBatchPreviewResult {
  const parsed = parseBatchCsv(input.csvText);
  const ext = input.format ?? input.mapping.defaultFormat ?? "stl";
  const usedNames = new Set<string>();
  const overrideMap = new Map<string, CsvManualOverride>();
  for (const ov of input.manualOverrides ?? []) {
    overrideMap.set(ov.rowKey, ov);
  }

  const rows: CsvBatchPreviewRow[] = [];
  const checked = newContentCheckRun();

  for (let idx = 0; idx < parsed.rows.length; idx++) {
    const rawRow = parsed.rows[idx]!;
    const cells = rawRow.cells;
    const rowKey =
      input.rowKeyColumn && cells[input.rowKeyColumn]
        ? String(cells[input.rowKeyColumn]).trim()
        : rawRow.rowKey;
    const manual = overrideMap.get(rowKey);

    const params = cloneParams(input.baseParameters);
    const issues: StructuredIssue[] = [];
    let quantity = 1;
    let labelHint = rowKey;
    let hasExplicitFilename = false;

    for (const [col, target] of Object.entries(input.mapping.columns)) {
      if (target === "ignore") continue;
      const cell = cells[col] ?? "";
      if (target.startsWith("text:")) {
        const blockId = target.slice("text:".length);
        const tb = params.textBlocks.find((b) => b.id === blockId);
        if (tb) {
          tb.text = cell;
          if (!hasExplicitFilename && labelHint === rowKey && cell.trim()) labelHint = cell.trim();
        }
      } else if (target.startsWith("qr:")) {
        const blockId = target.slice("qr:".length);
        const qb = params.qrBlocks.find((b) => b.id === blockId);
        if (qb) qb.payload = cell;
      } else if (target === "size.widthMm" && cell.trim() !== "") {
        const n = Number(cell.replace(",", "."));
        if (!Number.isFinite(n) || n <= 0) {
          issues.push({
            code: "LABEL.CSV_NUMBER_INVALID",
            severity: "blocker",
            fieldPaths: ["/parameters/size/widthMm"],
            messageKey: "errors.label.csvNumberInvalid",
            messageParams: { column: col, value: cell },
          });
        } else {
          params.size.widthMm = n;
        }
      } else if (target === "size.heightMm" && cell.trim() !== "") {
        const n = Number(cell.replace(",", "."));
        if (!Number.isFinite(n) || n <= 0) {
          issues.push({
            code: "LABEL.CSV_NUMBER_INVALID",
            severity: "blocker",
            fieldPaths: ["/parameters/size/heightMm"],
            messageKey: "errors.label.csvNumberInvalid",
            messageParams: { column: col, value: cell },
          });
        } else {
          params.size.heightMm = n;
        }
      } else if (target === "quantity" && cell.trim() !== "") {
        const q = Number.parseInt(cell, 10);
        if (!Number.isFinite(q) || q < 1 || q > 500) {
          issues.push({
            code: "LABEL.CSV_QUANTITY_INVALID",
            severity: "blocker",
            fieldPaths: ["/batch/quantity"],
            messageKey: "errors.label.csvQuantityInvalid",
            messageParams: { value: cell },
          });
        } else {
          quantity = q;
        }
      } else if (target === "filename" && cell.trim() !== "") {
        labelHint = cell.trim();
        hasExplicitFilename = true;
      }
    }

    // Apply preserved manual overrides on top of re-imported CSV row (Abnahme #15)
    if (manual) {
      if (manual.parameterPatch.textById) {
        for (const [id, txt] of Object.entries(manual.parameterPatch.textById)) {
          const tb = params.textBlocks.find((b) => b.id === id);
          if (tb) tb.text = txt;
        }
      }
      if (manual.parameterPatch.qrById) {
        for (const [id, payload] of Object.entries(manual.parameterPatch.qrById)) {
          const qb = params.qrBlocks.find((b) => b.id === id);
          if (qb) qb.payload = payload;
        }
      }
      if (typeof manual.parameterPatch.widthMm === "number") params.size.widthMm = manual.parameterPatch.widthMm;
      if (typeof manual.parameterPatch.heightMm === "number") params.size.heightMm = manual.parameterPatch.heightMm;
      if (typeof manual.parameterPatch.quantity === "number") quantity = manual.parameterPatch.quantity;
      if (manual.parameterPatch.filenameLabel) labelHint = manual.parameterPatch.filenameLabel;
    }

    // Check mapped required text/QR fields are non-empty after overrides (Abnahme #15)
    for (const [col, target] of Object.entries(input.mapping.columns)) {
      if (target.startsWith("text:")) {
        const blockId = target.slice("text:".length);
        const tb = params.textBlocks.find((b) => b.id === blockId);
        if (tb && tb.text.trim().length === 0) {
          issues.push({
            code: "LABEL.CSV_REQUIRED_CONTENT_EMPTY",
            severity: "blocker",
            fieldPaths: [`/parameters/textBlocks/${params.textBlocks.indexOf(tb)}/text`],
            messageKey: "errors.label.csvRequiredEmpty",
            messageParams: { column: col, rowIndex: idx + 1 },
            suggestedAction: "Pflichttextspalte darf nicht leer sein.",
          });
        }
      } else if (target.startsWith("qr:")) {
        const blockId = target.slice("qr:".length);
        const qb = params.qrBlocks.find((b) => b.id === blockId);
        if (qb && qb.payload.trim().length === 0) {
          issues.push({
            code: "LABEL.CSV_REQUIRED_CONTENT_EMPTY",
            severity: "blocker",
            fieldPaths: [`/parameters/qrBlocks/${params.qrBlocks.indexOf(qb)}/payload`],
            messageKey: "errors.label.csvRequiredEmpty",
            messageParams: { column: col, rowIndex: idx + 1 },
            suggestedAction: "Pflicht-QR-Spalte darf nicht leer sein.",
          });
        }
      }
    }

    const val = validateLabelsParameters(params);
    issues.push(...val.issues);
    issues.push(...evaluateContentSafety(extractUserTextFromParameters(params), checked).issues);

    const filename = makeCollisionFreeFilename(labelHint, ext, usedNames);

    // Formula-injection-safe export row for CSV summary export (Abnahme #16)
    const safeExportRow: Record<string, string> = {};
    for (const h of parsed.headers) {
      safeExportRow[h] = neutralizeSpreadsheetFormulaCell(cells[h] ?? "");
    }
    safeExportRow["_filename"] = neutralizeSpreadsheetFormulaCell(filename);
    safeExportRow["_quantity"] = String(quantity);

    rows.push({
      rowIndex: idx + 1,
      rowKey,
      filename,
      quantity,
      status: issues.some((i) => i.severity === "blocker") ? "invalid" : "valid",
      hasManualOverride: Boolean(manual),
      issues,
      parameters: params,
      safeExportRow,
    });
  }

  const outHeaders = [...parsed.headers, "_filename", "_quantity"];
  const csvLines = [
    outHeaders.map((h) => escapeCsvCell(neutralizeSpreadsheetFormulaCell(h))).join(","),
    ...rows.map((r) => outHeaders.map((h) => escapeCsvCell(r.safeExportRow[h] ?? "")).join(",")),
  ];

  return {
    delimiter: parsed.delimiter,
    headers: parsed.headers,
    totalRows: rows.length,
    validCount: rows.filter((r) => r.status === "valid").length,
    invalidCount: rows.filter((r) => r.status === "invalid").length,
    rows,
    spreadsheetSafeCsv: csvLines.join("\n"),
  };
}

/**
 * Executes a validated CSV batch through the shared Core BatchService (Section 17, Abnahme #15 & #16).
 */
export async function runLabelsCsvBatch(
  platform: ForgePlatform,
  actor: AuthActor,
  input: {
    projectId: string;
    baseRevisionId?: string;
    title: string;
    format: "stl" | "3mf";
    csvText: string;
    mapping: CsvBatchMapping;
    manualOverrides?: CsvManualOverride[];
    rowKeyColumn?: string;
  }
) {
  const proj = platform.projects.openProject(actor, input.projectId);
  const rev = platform.projects.getAccessibleRevision(proj, input.baseRevisionId);
  const revId = rev.revisionId;
  if (rev.moduleId !== "labels") {
    throw new Error("LABEL.BATCH_WRONG_MODULE: CSV-Seriendienst für Schilder erfordert ein labels-Projekt.");
  }

  const preview = previewLabelsCsvBatch({
    baseParameters: rev.parameters as unknown as LabelParameters,
    csvText: input.csvText,
    mapping: input.mapping,
    format: input.format,
    manualOverrides: input.manualOverrides,
    rowKeyColumn: input.rowKeyColumn,
  });

  const batchResult = await platform.batches.runBatch(actor, {
    projectId: input.projectId,
    baseRevisionId: revId,
    title: input.title,
    format: input.format,
    variants: preview.rows.map((r) => ({
      itemId: r.rowKey,
      filename: r.filename,
      parameterOverrides: r.parameters as unknown as Record<string, unknown>,
    })),
  });

  return {
    ...batchResult,
    previewSummary: {
      delimiter: preview.delimiter,
      totalRows: preview.totalRows,
      validCount: preview.validCount,
      invalidCount: preview.invalidCount,
      spreadsheetSafeCsv: preview.spreadsheetSafeCsv,
    },
  };
}
