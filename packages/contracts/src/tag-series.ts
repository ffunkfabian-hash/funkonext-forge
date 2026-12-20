import type { TagLayer } from "./keychain-tags.js";

/** A column of a table, written into a text or a QR code as {Name}. Data such as {"id":5} in a code is none. */
export const SERIES_PLACEHOLDER = /\{([^{}":;,]{1,40})\}/g;

/** Column names count as equal without regard to case, accents and spaces around them. */
export const seriesKey = (name: string) => name.trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss");

type SeriesSource = { family?: unknown; word?: { text?: unknown }; layers?: unknown };

/** Everything on a key tag that a series can fill: the word itself, texts and QR codes. */
export function tagSeriesFields(p: SeriesSource): { texts: string[]; codes: string[]; placeholders: string[] } {
  const layers = (Array.isArray(p.layers) ? p.layers : []) as Array<Partial<TagLayer> | null>;
  const shown = layers.filter((l): l is Partial<TagLayer> => Boolean(l) && !l!.hidden);
  const texts = [
    ...(p.family !== "design" ? [String(p.word?.text ?? "")] : []),
    ...shown.filter((l) => l.qr === undefined && typeof l.text === "string").map((l) => l.text!),
  ];
  const codes = shown.filter((l) => typeof l.qr === "string").map((l) => l.qr!);
  const placeholders = [...new Set([...texts, ...codes].flatMap((t) => [...t.matchAll(SERIES_PLACEHOLDER)].map((m) => m[1]!.trim())))];
  return { texts, codes, placeholders };
}
