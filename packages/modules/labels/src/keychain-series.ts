/** One key tag per line of a table: names, numbers and QR codes take the place of the texts in the design. */
import { MAX_TAG_QR, MAX_TAG_TEXT, SERIES_PLACEHOLDER, seriesKey, tagSeriesFields, type KeychainTagParameters, type StructuredIssue, type TagLayer } from "@funkonext/contracts";
import { DEFAULT_FONT_ID, missingTextCharacters } from "@funkonext/geometry";
import { normalizeKeychainTagParameters, validateKeychainTagParameters } from "./keychain-tags.js";

type FieldKind = "text" | "qr";
interface Field {
  literals: string[];
  /** Names between the literals. */
  names: string[];
}

/** Of several columns with a text the first of these replaces the text of the tag. */
const TEXT_COLUMNS = ["name", "namen", "text", "beschriftung", "label", "vorname", "titel"];
const LIMITS: Record<FieldKind, number> = { text: MAX_TAG_TEXT, qr: MAX_TAG_QR };
const MAX_NAMED_COLUMNS = 5;

const tidy = (v: string) => v.replace(/\s+/g, " ").trim();
const short = (v: string) => (v.length > 40 ? `${v.slice(0, 40)}…` : v);
const quoted = (names: string[]) => `${names.slice(0, MAX_NAMED_COLUMNS).map((n) => `„${short(n)}“`).join(", ")}${names.length > MAX_NAMED_COLUMNS ? " und weitere" : ""}`;

/** A name may hold spaces, "&" or "#", which would end or change a web address. */
function inAddress(value: string, before: string): string {
  if (!/^https?:\/\/[^/]+\//i.test(before)) return value;
  return before.includes("?") ? encodeURIComponent(value) : encodeURI(value).replace(/[?#]/g, encodeURIComponent);
}

/** The design and the headings are looked at once; a line changes nothing but the texts. */
export function prepareTagSeries(raw: Record<string, unknown>, headers: string[], mapping: Record<string, string>) {
  const base = normalizeKeychainTagParameters(raw);
  const baseIssues = validateKeychainTagParameters(raw).filter((i) => i.code !== "TAG.TEXT_EMPTY");
  const { texts, codes, placeholders } = tagSeriesFields(base);
  const used = new Set(placeholders.map(seriesKey));
  // Of equal headings the last one counts, as everywhere in these tables
  const columns = new Map(headers.map((h) => [seriesKey(h), h]));

  const spare = (target: FieldKind, fields: string[]): string | undefined => {
    if (!fields.some((t) => !t.match(SERIES_PLACEHOLDER))) return undefined;
    const rank = (h: string) => (TEXT_COLUMNS.indexOf(seriesKey(h)) + TEXT_COLUMNS.length) % TEXT_COLUMNS.length;
    return [...columns.values()].filter((h) => mapping[h] === target && !used.has(seriesKey(h))).sort((a, b) => rank(a) - rank(b))[0];
  };
  const spareColumns: Record<FieldKind, string | undefined> = { text: spare("text", texts), qr: spare("qr", codes) };

  const notes: string[] = [];
  const twice = [...new Set(headers.filter((h, i) => headers.findIndex((other) => seriesKey(other) === seriesKey(h)) !== i))];
  if (twice.length) notes.push(`Mehrfach vorhandene Überschrift ${quoted(twice)}: Es zählt nur die letzte Spalte.`);
  const idle = [...columns].filter(([key, h]) => ["text", "qr", "column"].includes(mapping[h] ?? "") && !used.has(key) && h !== spareColumns.text && h !== spareColumns.qr).map(([, h]) => h);
  if (idle.length && (used.size || spareColumns.text || spareColumns.qr)) {
    notes.push(`Nicht gedruckt ${idle.length === 1 ? "wird" : "werden"} ${quoted(idle)}. Schreibe den Spaltennamen in geschweiften Klammern in einen Text des Anhängers, wenn der Inhalt darauf soll.`);
  }

  const fields = new Map<string, Field>();
  const fieldOf = (old: string): Field => {
    let field = fields.get(old);
    if (!field) {
      // A split with one group returns literals and names in turn
      const pieces = old.split(SERIES_PLACEHOLDER);
      field = { literals: pieces.filter((_, i) => i % 2 === 0), names: pieces.filter((_, i) => i % 2 === 1).map((n) => n.trim()) };
      fields.set(old, field);
    }
    return field;
  };

  const row = (cells: Record<string, string>): { parameters: Record<string, unknown>; label: string; filename: string; issues: StructuredIssue[] } => {
    const issues: StructuredIssue[] = [...baseIssues];
    const report = (severity: "blocker" | "warning", code: string, messageKey: string, suggestedAction: string) => {
      if (!issues.some((i) => i.messageKey === messageKey)) issues.push({ code: `TAG.${code}`, severity, fieldPaths: ["/parameters/layers"], messageKey, suggestedAction });
    };
    const tooLong = (start: string, length: number, kind: FieldKind) =>
      report("blocker", "SERIES_TEXT_TOO_LONG", `„${start.slice(0, 24)}…“ hat ${length} Zeichen, höchstens ${LIMITS[kind]} sind möglich.`, "Text kürzen.");
    const values = new Map<string, string>();
    const cell = (header: string): string => {
      let value = values.get(header);
      if (value === undefined) values.set(header, (value = tidy(cells[header] ?? "")));
      return value;
    };

    const left = { ...spareColumns };
    for (const kind of ["text", "qr"] as const) {
      if (left[kind] && !cell(left[kind])) {
        report("blocker", "SERIES_TEXT_MISSING", `In der Spalte „${short(left[kind])}“ steht nichts.`, kind === "text" ? "Text ergänzen oder die Zeile löschen." : "Inhalt des QR-Codes ergänzen oder die Zeile löschen.");
      }
    }
    if (!used.size && !left.text && !left.qr) {
      report(
        "blocker", "SERIES_NO_FIELD", "Keine Spalte der Tabelle passt zu diesem Anhänger.",
        texts.length || codes.length ? "Eine Spalte „Name“ oder „QR“ anlegen oder Spaltennamen wie {Nummer} in den Text des Anhängers schreiben." : "Dem Anhänger zuerst einen Text oder QR-Code geben."
      );
    }

    const shown: string[] = [];
    const written: string[] = [];
    /** New content of one field; undefined if the line does not change it, empty if nothing is left to print. */
    const fill = (old: string, kind: FieldKind): string | undefined => {
      const { literals, names } = fieldOf(old);
      let next: string;
      if (names.length) {
        const inserted = names.map((name) => {
          const header = columns.get(seriesKey(name));
          if (header === undefined) report("blocker", "SERIES_COLUMN_MISSING", `Der Anhänger braucht die Spalte „${name}“, in der Tabelle fehlt sie.`, "Spalte ergänzen oder den Platzhalter aus dem Text nehmen.");
          return header === undefined ? "" : cell(header);
        });
        const blank = names.filter((_, i) => !inserted[i]);
        if (kind === "qr" && blank.length) {
          // Half an address leads nowhere
          report("warning", "SERIES_CODE_LEFT_OUT", `Der QR-Code fehlt auf diesem Anhänger, weil „${blank[0]}“ leer ist.`, "Zelle ausfüllen, wenn der Code gebraucht wird.");
          return "";
        }
        if (blank.length === names.length) return "";
        if (blank.length) report("warning", "SERIES_CELL_EMPTY", `„${blank[0]}“ ist leer, der übrige Text wird trotzdem gedruckt.`, "Zelle ausfüllen oder so lassen.");
        // Many placeholders times a long cell could become a text of many megabytes, so its length is known before it is built
        const length = literals.reduce((sum, l) => sum + l.length, 0) + inserted.reduce((sum, v) => sum + v.length, 0);
        if (length > 4 * LIMITS[kind]) {
          tooLong(inserted.find(Boolean) ?? "", length, kind);
          return undefined;
        }
        next = literals.reduce((text, literal, i) => text + (i ? (kind === "qr" ? inAddress(inserted[i - 1]!, text) : inserted[i - 1]!) : "") + literal, "");
        if (kind === "text") next = tidy(next);
      } else {
        const column = left[kind];
        if (!column || !cell(column)) return undefined;
        left[kind] = undefined;
        next = cell(column);
      }
      if (next.length > LIMITS[kind]) {
        tooLong(next, next.length, kind);
        return undefined;
      }
      if (next) shown.push(next);
      if (next && kind === "text") written.push(next);
      return next;
    };
    const checkLetters = (text: string, fontId: string) => {
      const missing = missingTextCharacters(text, fontId);
      if (missing.length) report("blocker", "TEXT_CHARACTERS", `Diese Zeichen gibt es in der Schrift nicht: ${missing.join(" ")}`, "Zeichen entfernen oder eine andere Schrift wählen.");
    };

    const parameters: KeychainTagParameters = { ...base };
    if (base.family === "word") {
      const next = fill(base.word.text, "text");
      if (next !== undefined) {
        parameters.word = { ...base.word, text: next };
        checkLetters(next, base.word.fontId);
      }
    }
    parameters.layers = base.layers.map((l): TagLayer => {
      if (l.hidden) return l;
      const isCode = l.qr !== undefined;
      if (!isCode && typeof l.text !== "string") return l;
      const next = fill(isCode ? l.qr! : l.text!, isCode ? "qr" : "text");
      if (next === undefined) return l;
      // Nothing to write, for example no number for this person
      if (!next) return { ...l, hidden: true };
      if (isCode) return { ...l, qr: next };
      const { path: _outline, ...rest } = l;
      const fontId = l.fontId ?? DEFAULT_FONT_ID;
      checkLetters(next, fontId);
      return { ...rest, text: next, fontId };
    });
    const blank = base.family === "word" ? !parameters.word.text.trim() : !shown.length;
    if (blank && !issues.some((i) => i.severity === "blocker")) report("blocker", "TEXT_EMPTY", "Für diese Zeile bleibt der Text leer.", "Mindestens ein Zeichen eintragen.");
    return { parameters: parameters as unknown as Record<string, unknown>, label: shown.join(" · ").slice(0, 80), filename: (written.length ? written : shown).join(" ").slice(0, 80), issues };
  };
  return { notes, row };
}
