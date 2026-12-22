/**
 * Übersetzung der Oberfläche. Der deutsche Text ist zugleich der Schlüssel: Im Code stehen weiter gewöhnliche
 * deutsche Texte, und die JSX-Laufzeit in packages/ui/src/i18n schlägt sie beim Zeichnen nach. Damit werden auch
 * Texte erfasst, die aus Modulen oder vom Server kommen. Auf Deutsch ist kein Wörterbuch geladen und nichts passiert.
 *
 * Wechselnde Teile stehen im Schlüssel als {0}, {1} …: "Noch {0} Teile" -> "{0} parts left".
 */
export type TextDictionary = Record<string, string>;

interface Pattern {
  /** The fixed parts in reading order, with a changing part between each two of them */
  fixed: string[];
  text: string;
  /** Longest fixed part. A text without it cannot match, which is the cheapest thing to find out. */
  anchor: string;
  weight: number;
  /** Has a single word of its own, such as "{0} prüfen", and would fit many sentences that people write. */
  isWeak: boolean;
  /** Knows a whole list such as "Rund · {0} mm" */
  isList: boolean;
}

const LETTER = /\p{L}/u;
const SLOT = /(\{\d\})/;
/** How deep parts of a text are looked up again, such as a color inside a title inside a list. */
const MAX_DEPTH = 4;
const MAX_CACHE = 20_000;
/** Longer texts are looked up as a whole only. The interface has none with changing parts, members may write such. */
const MAX_PATTERN_CHARS = 1000;
/** How many patterns may fit while one text is looked up. Keeps texts that were made to take long from doing so. */
const MAX_MATCHES = 200;
/** What a weak pattern takes in at most, unless it is a text of its own. */
const MAX_WEAK_WORDS = 6;

/** Zierde am Rand, etwa "🔖 Speichern" oder "Loslegen →". */
const DECORATION = /^((?:[\p{Extended_Pictographic}\uFE0F\u200D←+✓✕]+ )?)(.*?)((?: [→←↗])?)$/su;

const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();
/** "12,5" and "0,125", but not "8,139": that is a number the browser has already written in English. */
const DECIMAL_COMMA = /((?<!\d)0|\d(?!,\d{3}(?!\d))),(?=\d)/;

const MONTHS: Record<string, string> = {
  Januar: "January", Februar: "February", März: "March", April: "April", Mai: "May", Juni: "June",
  Juli: "July", August: "August", September: "September", Oktober: "October", November: "November", Dezember: "December",
};
const DATE = new RegExp(`^(?:(\\d{1,2})\\. )?(${Object.keys(MONTHS).join("|")}) (\\d{4})(?: um (\\d{1,2}:\\d{2}) Uhr)?$`, "u");

/** "12,5" -> "12.5", "6.612" -> "6,612", "24. Dezember 2026" -> "December 24, 2026"; alles andere bleibt, wie es ist. */
function localValue(text: string): string {
  if (/^[-+−]?\d+,\d+$/.test(text)) return text.replace(DECIMAL_COMMA, "$1.");
  if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(text)) return text.replaceAll(".", ",");
  const date = DATE.exec(text);
  if (!date) return text;
  const [, day, month, year, time] = date;
  return `${MONTHS[month!]} ${day ? `${day}, ` : ""}${year}${time ? ` at ${time}` : ""}`;
}

function toPattern(key: string, text: string): Pattern {
  const parts = squeeze(key).split(SLOT);
  const order = parts.filter((part) => SLOT.test(part)).map((part) => Number(part[1]));
  const fixed = parts.filter((_, i) => i % 2 === 0);
  return {
    fixed,
    // Values are found in reading order, the key may number them differently
    text: text.replace(/\{(\d)\}/g, (_, n) => `{${order.indexOf(Number(n))}}`),
    anchor: fixed.reduce((longest, part) => (part.length > longest.length ? part : longest), ""),
    weight: fixed.join("").length,
    // Quotation marks say clearly enough where the name starts and ends
    isWeak: !/„\{\d\}“/.test(key) && (fixed.join(" ").match(/\p{L}{2,}/gu) ?? []).length <= 1,
    isList: fixed.some((part) => part.includes(" · ")),
  };
}

/**
 * The changing parts of a text, or null if the pattern does not fit. Every fixed part is taken where it occurs first.
 * Deliberately no regular expression: with several open ends its time grows out of hand on texts made for that.
 */
function matchPattern({ fixed }: Pattern, text: string): string[] | null {
  const first = fixed[0]!;
  const last = fixed.at(-1)!;
  const end = text.length - last.length;
  if (end < first.length || !text.startsWith(first) || !text.endsWith(last)) return null;
  const values: string[] = [];
  let at = first.length;
  for (const part of fixed.slice(1, -1)) {
    const next = text.indexOf(part, at);
    if (next < 0 || next + part.length > end) return null;
    values.push(text.slice(at, next));
    at = next + part.length;
  }
  values.push(text.slice(at, end));
  return values;
}

const isSentence = (text: string) => /[.!?…] /.test(text) || text.split(" ").length > MAX_WEAK_WORDS;

export class TextTranslator {
  private readonly exact = new Map<string, string>();
  private readonly patterns: Pattern[] = [];
  private readonly cache = new Map<string, string | null>();
  /** Known texts that still have an unknown name inside */
  private readonly partial = new Set<string>();
  private matches = 0;

  constructor(...dictionaries: TextDictionary[]) {
    for (const dictionary of dictionaries) {
      for (const [key, text] of Object.entries(dictionary)) {
        if (SLOT.test(key)) this.patterns.push(toPattern(key, text));
        else this.exact.set(squeeze(key), text);
      }
    }
    // The most specific pattern wins
    this.patterns.sort((a, b) => b.weight - a.weight);
  }

  /** Übersetzter Text, oder null, wenn er nicht bekannt ist. Leerraum am Rand bleibt erhalten. */
  public translate(text: string): string | null {
    this.matches = 0;
    const hit = this.find(squeeze(text), 0);
    return hit === null ? null : `${/^\s*/.exec(text)![0]}${hit}${/\s*$/.exec(text)![0]}`;
  }

  private find(text: string, depth: number): string | null {
    if (!LETTER.test(text)) return null;
    const known = this.cache.get(text);
    if (known !== undefined) return known;
    let result = this.exact.get(text) ?? null;
    if (result === null && depth < MAX_DEPTH && text.length <= MAX_PATTERN_CHARS) {
      result = this.withoutDecoration(text, depth) ?? (text.includes(" · ") ? this.fromList(text, depth) : this.fromPattern(text, depth, false));
    }
    // Sizes such as "92,7 × 18 × 4,8 mm" need no dictionary
    if (result === null && !/\p{L}{3}/u.test(text) && DECIMAL_COMMA.test(text)) result = text.replace(new RegExp(DECIMAL_COMMA, "g"), "$1.");
    if (result === null && DATE.test(text)) result = localValue(text);
    if (this.cache.size >= MAX_CACHE) {
      this.cache.clear();
      this.partial.clear();
    }
    // Below the first level a text may only be unknown because the depth ran out
    if (result !== null || depth === 0) this.cache.set(text, result);
    return result;
  }

  private withoutDecoration(text: string, depth: number): string | null {
    const [, before = "", core = "", after = ""] = /^(\()([^()]*)(\))$/.exec(text) ?? DECORATION.exec(text) ?? [];
    if (!before && !after) return null;
    const hit = this.find(core, depth + 1);
    if (this.partial.has(core)) this.partial.add(text);
    return hit === null ? null : `${before}${hit}${after}`;
  }

  /**
   * The first pattern whose parts are all known. "Grundplatte 3×3 teilen" fits "Grundplatte {0}×{1}" as well, but only
   * "{0} teilen" leaves nothing over. Without such a pattern the first one that fits wins, its unknown part is a name.
   */
  private fromPattern(text: string, depth: number, listsOnly: boolean): string | null {
    let withName: { text: string; names: string[] } | null = null;
    for (const pattern of this.patterns) {
      if (listsOnly && !pattern.isList) continue;
      if (!text.includes(pattern.anchor)) continue;
      const found = matchPattern(pattern, text);
      if (!found) continue;
      // Only a size follows after these signs, never half a sentence
      if (found.some((value, i) => /[Ø×] ?$/.test(pattern.fixed[i]!) && /\p{L}{3}/u.test(value))) continue;
      if (++this.matches > MAX_MATCHES) break;
      const values = found.map((value) => this.find(value.trim(), depth + 1) ?? localValue(value));
      // "8.139 druckbare" is half a sentence and no value, another entry fits better
      if (values.some((value, i) => value === found[i] && (/^[\d.,]+ \p{Ll}{3}/u.test(value) || pattern.isWeak && isSentence(value)))) continue;
      const names = values.filter((value, i) => value === found[i] && LETTER.test(value));
      const result = pattern.text.replace(/\{(\d)\}/g, (_, n) => values[Number(n)] ?? "");
      if (!names.some((name) => /\p{L}{3}/u.test(name)) && !found.some((value) => this.partial.has(value.trim()))) return result;
      withName ??= { text: result, names };
    }
    if (!withName) return null;
    this.partial.add(text);
    withName.names.forEach(noteMissing);
    return withName.text;
  }

  /** Listen wie "Rund · Magnet · 40 mm" bestehen aus Texten, die einzeln bekannt sind. */
  private fromList(text: string, depth: number): string | null {
    const whole = this.fromPattern(text, depth, true);
    if (whole !== null) return whole;
    // A list in brackets belongs to the entry in front of it
    const parts = text.split(/ · (?![^(]*\))/);
    if (parts.length === 1) return this.fromPattern(text, depth, false);
    const translated = parts.map((part) => this.find(part.trim(), depth + 1));
    if (parts.some((part, i) => this.partial.has(part.trim()) || translated[i] === null && LETTER.test(part))) this.partial.add(text);
    if (parts.every((part, i) => translated[i] !== null || !LETTER.test(part))) return translated.map((part, i) => part ?? localValue(parts[i]!)).join(" · ");
    // Part of it is unknown: a pattern such as "Vorlage {0}" can still cover the whole text
    const pattern = this.fromPattern(text, depth, false);
    if (pattern !== null) return pattern;
    return translated.every((part) => part === null) ? null : translated.map((part, i) => part ?? localValue(parts[i]!)).join(" · ");
  }
}

let active: TextTranslator | null = null;
let formatLocale = "de-DE";

/** Schaltet die Oberfläche auf ein Wörterbuch um; null heißt Deutsch. */
export function setActiveTranslator(translator: TextTranslator | null, locale = "de-DE"): void {
  active = translator;
  formatLocale = translator ? locale : "de-DE";
}

export const isTranslating = () => active !== null;
/** Sprache für Zahlen und Daten in der Oberfläche, zum Beispiel für `toLocaleDateString`. */
export const textLocale = () => formatLocale;

/** Merkt sich fehlende Texte, wenn eine Prüfung `globalThis.__fnxMissingTexts = new Set()` gesetzt hat. */
function noteMissing(text: string): void {
  const missing = (globalThis as { __fnxMissingTexts?: Set<string> }).__fnxMissingTexts;
  if (missing && LETTER.test(text)) missing.add(squeeze(text));
}

/** Übersetzt einen ganzen Text; unbekannte Texte bleiben deutsch. Nötig nur außerhalb von JSX, etwa für den Seitentitel. */
export function tr(text: string): string {
  if (!active) return text;
  const hit = active.translate(text);
  if (hit === null) noteMissing(text);
  return hit ?? text;
}

/**
 * Übersetzt benachbarte Textstücke eines Elements. React zerlegt `Noch {n} Teile` in drei Stücke; gesucht wird zuerst
 * der längste zusammenhängende Text, danach der Rest links und rechts davon. Die Anzahl der Stücke bleibt gleich,
 * damit React beim Wechsel der Sprache dieselben Stellen wiederfindet.
 */
export function translatePieces(pieces: ReadonlyArray<string | number>): Array<string | number | null> {
  if (!active || pieces.length === 0) return [...pieces];
  for (let length = pieces.length; length > 0; length -= 1) {
    for (let start = 0; start + length <= pieces.length; start += 1) {
      const slice = pieces.slice(start, start + length);
      if (!slice.some((piece) => typeof piece === "string" && LETTER.test(piece))) continue;
      const hit = active.translate(slice.join(""));
      if (hit === null) continue;
      return [
        ...translatePieces(pieces.slice(0, start)),
        hit,
        ...Array.from({ length: length - 1 }, () => null),
        ...translatePieces(pieces.slice(start + length)),
      ];
    }
  }
  noteMissing(pieces.join(""));
  return pieces.map((piece) => (typeof piece === "string" ? localValue(piece) : piece));
}
