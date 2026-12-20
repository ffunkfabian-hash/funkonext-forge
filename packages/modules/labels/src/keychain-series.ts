/** One key tag per line of a table: names, numbers and QR codes take the place of the texts in the design. */
import { MAX_TAG_QR, MAX_TAG_TEXT, SERIES_PLACEHOLDER, seriesKey, tagSeriesFields, type KeychainTagParameters, type StructuredIssue, type TagLayer } from "@funkonext/contracts";
import { DEFAULT_FONT_ID } from "@funkonext/geometry";
import { normalizeKeychainTagParameters, validateKeychainTagParameters } from "./keychain-tags.js";

export type TagSeriesTarget = "text" | "qr" | "column";

/** The design is checked once; a line changes nothing but its texts. */
export function prepareTagSeries(raw: Record<string, unknown>) {
  const base = normalizeKeychainTagParameters(raw);
  const baseIssues = validateKeychainTagParameters(raw).filter((i) => i.code !== "TAG.TEXT_EMPTY");
  const { texts, codes, placeholders } = tagSeriesFields(base);
  const used = new Set(placeholders.map(seriesKey));

  return (cells: Record<string, string>, mapping: Record<string, string>): { parameters: Record<string, unknown>; label: string; issues: StructuredIssue[] } => {
    const issues: StructuredIssue[] = [...baseIssues];
    const block = (code: string, messageKey: string, suggestedAction: string) => {
      if (!issues.some((i) => i.messageKey === messageKey)) issues.push({ code: `TAG.${code}`, severity: "blocker", fieldPaths: ["/parameters/layers"], messageKey, suggestedAction });
    };
    const tidy = (v: string | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
    const columns = new Map(Object.entries(cells).map(([name, v]) => [seriesKey(name), tidy(v)]));
    // Columns that no text of the design asks for by name go where they belong
    const spare = (target: TagSeriesTarget) => Object.keys(mapping).find((name) => mapping[name] === target && !used.has(seriesKey(name)));
    const [textColumn, codeColumn] = [spare("text"), spare("qr")];
    let [text, code] = [textColumn && tidy(cells[textColumn]), codeColumn && tidy(cells[codeColumn])];
    if (textColumn && !text) block("SERIES_TEXT_MISSING", `In der Spalte „${textColumn}“ steht nichts.`, "Text ergänzen oder die Zeile löschen.");
    if (codeColumn && !code) block("SERIES_TEXT_MISSING", `In der Spalte „${codeColumn}“ steht nichts.`, "Inhalt des QR-Codes ergänzen oder die Zeile löschen.");
    const open = (list: string[]) => list.some((t) => !t.match(SERIES_PLACEHOLDER));
    if (!used.size && !((textColumn && open(texts)) || (codeColumn && open(codes)))) {
      block(
        "SERIES_NO_FIELD", "Keine Spalte der Tabelle passt zu diesem Anhänger.",
        texts.length || codes.length ? "Eine Spalte „Name“ oder „QR“ anlegen oder Spaltennamen wie {Nummer} in den Text des Anhängers schreiben." : "Dem Anhänger zuerst einen Text oder QR-Code geben."
      );
    }

    const shown: string[] = [];
    /** New content of one field; undefined if the line does not change it. */
    const fill = (old: string, kind: "text" | "qr"): string | undefined => {
      let next: string | undefined;
      if (old.match(SERIES_PLACEHOLDER)) {
        next = old.replace(SERIES_PLACEHOLDER, (_all, name: string) => {
          const value = columns.get(seriesKey(name));
          if (value === undefined) block("SERIES_COLUMN_MISSING", `Der Anhänger braucht die Spalte „${name.trim()}“, in der Tabelle fehlt sie.`, "Spalte ergänzen oder den Platzhalter aus dem Text nehmen.");
          return value ?? "";
        });
        if (kind === "text") next = tidy(next);
      } else if (kind === "text" && text) [next, text] = [text, undefined];
      else if (kind === "qr" && code) [next, code] = [code, undefined];
      if (next === undefined) return undefined;
      const max = kind === "text" ? MAX_TAG_TEXT : MAX_TAG_QR;
      if (next.length > max) block("SERIES_TEXT_TOO_LONG", `„${next.slice(0, 24)}…“ hat ${next.length} Zeichen, höchstens ${max} sind möglich.`, "Text kürzen.");
      if (next) shown.push(next);
      return next;
    };

    const parameters: KeychainTagParameters = { ...base };
    if (base.family === "word") {
      const next = fill(base.word.text, "text");
      if (next !== undefined) parameters.word = { ...base.word, text: next };
      if (!parameters.word.text.trim()) block("TEXT_EMPTY", "Für diese Zeile bleibt der Text leer.", "Mindestens ein Zeichen eintragen.");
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
      return { ...rest, text: next, fontId: l.fontId ?? DEFAULT_FONT_ID };
    });
    if (!shown.length && !issues.some((i) => i.severity === "blocker")) block("TEXT_EMPTY", "Für diese Zeile bleibt der Text leer.", "Mindestens ein Zeichen eintragen.");
    return { parameters: parameters as unknown as Record<string, unknown>, label: shown.join(" · ").slice(0, 80), issues };
  };
}
