export interface ParsedCsvRow {
  rowKey: string;
  rowIndex: number;
  cells: Record<string, string>;
}

export interface ParsedCsvResult {
  delimiter: "," | ";" | "\t";
  headers: string[];
  rows: ParsedCsvRow[];
  hasBom: boolean;
}

/** Upper limit for one batch, counted in finished files (rows times quantity). */
export const MAX_BATCH_FILES = 500;
const MAX_CSV_CHARS = 1_000_000;
/** Every row holds a cell for every column, so a wide table grows with the product of both. */
const MAX_CSV_COLUMNS = 100;
const MAX_CSV_HEADER_CHARS = 200;

function assertHeaderSize(headers: string[]): void {
  if (headers.length > MAX_CSV_COLUMNS) {
    throw new Error(`CORE.BATCH_TOO_LARGE: Die Tabelle hat ${headers.length} Spalten, höchstens ${MAX_CSV_COLUMNS} sind möglich.`);
  }
  if (headers.some((h) => h.length > MAX_CSV_HEADER_CHARS)) {
    throw new Error(`CORE.BATCH_TOO_LARGE: Eine Spaltenüberschrift ist länger als ${MAX_CSV_HEADER_CHARS} Zeichen. Steht in der ersten Zeile die Überschrift?`);
  }
}

export function assertBatchSize(fileCount: number): void {
  if (fileCount <= MAX_BATCH_FILES) return;
  const err = new Error(
    `CORE.BATCH_TOO_LARGE: Eine Serie darf höchstens ${MAX_BATCH_FILES} Dateien erzeugen (angefordert: ${fileCount}). Bitte teile sie auf.`
  );
  (err as Error & { statusCode?: number }).statusCode = 400;
  throw err;
}

/** Parses a CSV for a batch and rejects oversized tables before any row is processed. */
export function parseBatchCsv(rawText: string): ParsedCsvResult {
  const text = String(rawText ?? "");
  if (text.length > MAX_CSV_CHARS) {
    throw new Error("CORE.BATCH_TOO_LARGE: Die CSV-Datei ist größer als 1 MB. Bitte teile sie auf.");
  }
  const parsed = parseCsvTable(text, undefined, assertHeaderSize);
  assertBatchSize(parsed.rows.length);
  return parsed;
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 BOM, auto delimiter detection (comma/semicolon/tab),
 * quoted fields, escaped quotes, embedded delimiters, and embedded newlines (Section 20, Abnahme #15).
 */
export function parseCsvTable(
  rawText: string,
  explicitDelimiter?: "," | ";" | "\t",
  checkHeaders?: (headers: string[]) => void
): ParsedCsvResult {
  const hasBom = rawText.charCodeAt(0) === 0xfeff;
  const text = hasBom ? rawText.slice(1) : rawText;

  // Detect delimiter from first unquoted line
  let delimiter: "," | ";" | "\t" = explicitDelimiter ?? ",";
  if (!explicitDelimiter) {
    const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
    const counts: Array<["," | ";" | "\t", number]> = [
      [";", (firstLine.match(/;/g) ?? []).length],
      [",", (firstLine.match(/,/g) ?? []).length],
      ["\t", (firstLine.match(/\t/g) ?? []).length],
    ];
    counts.sort((a, b) => b[1] - a[1]);
    if (counts[0]![1] > 0) delimiter = counts[0]![0];
  }

  const rawRows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = "";
      } else if (ch === "\r" && text[i + 1] === "\n") {
        row.push(field);
        rawRows.push(row);
        row = [];
        field = "";
        i++;
      } else if (ch === "\n" || ch === "\r") {
        row.push(field);
        rawRows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rawRows.push(row);
  }

  const nonEmpty = rawRows.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) {
    return { delimiter, headers: [], rows: [], hasBom };
  }

  const headers = nonEmpty[0]!.map((h, idx) => h.trim() || `spalte_${idx + 1}`);
  checkHeaders?.(headers);
  const rows: ParsedCsvRow[] = nonEmpty.slice(1).map((vals, idx) => {
    const cells: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      cells[headers[c]!] = vals[c] ?? "";
    }
    return {
      rowKey: `row-${idx + 1}`,
      rowIndex: idx + 1,
      cells,
    };
  });

  return { delimiter, headers, rows, hasBom };
}

/**
 * Generates collision-free sanitized filenames for batch exports (Section 20, Abnahme #15).
 */
export function makeCollisionFreeFilename(base: string, ext: string, used: Set<string>): string {
  const clean =
    base
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "schild";
  let candidate = `${clean}.${ext}`;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${clean}_${suffix}.${ext}`;
    suffix++;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Neutralizes spreadsheet formula injection (CSV export for Office apps ONLY — never alters printed label text!).
 */
export function neutralizeSpreadsheetFormulaCell(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}
