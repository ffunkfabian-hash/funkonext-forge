/** Library of 3,500 drawings from Fluent Emoji and Material Icons. They are stored packed and unpacked on first use. */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { SymbolEntry } from "@funkonext/contracts";

type Row = [id: string, label: string, group: string, character: string, words: string, width: number, height: number, path: string];
interface LibrarySymbol extends SymbolEntry { group: string; character: string; name: string; words: string[] }

const plain = (text: string) => text.toLocaleLowerCase("de-DE").replace(/ß/g, "ss").normalize("NFKD").replace(/[\p{M}\uFE0E\uFE0F]/gu, "");
const wordsOf = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

let symbols: LibrarySymbol[] | null = null;
export function listSymbols(): readonly LibrarySymbol[] {
  symbols ??= (JSON.parse(gunzipSync(readFileSync(new URL("./symbols/symbol-library.json.gz", import.meta.url))).toString("utf8")) as Row[]).map(
    ([id, label, group, character, words, width, height, path]) => ({
      id, label, group, character: plain(character), name: plain(label), words: wordsOf(`${label} ${words}`), path, ratio: Math.round((width / height) * 1000) / 1000,
    })
  );
  return symbols;
}

/** How well a symbol fits the search, lower is better; null if one of the words does not occur. */
function rank(s: LibrarySymbol, query: string, terms: string[]): number | null {
  if (s.character && s.character === query) return 0;
  if (!terms.length || !terms.every((t) => s.words.some((w) => w.startsWith(t)))) {
    return terms.length && terms.every((t) => t.length > 2 && s.words.some((w) => w.includes(t))) ? 5 : null;
  }
  if (s.name === query) return 1;
  if (s.name.startsWith(query)) return 2;
  return terms.every((t) => s.words.includes(t)) ? 3 : 4;
}

export const SYMBOLS_PER_PAGE = 60;

/** One page of the library: everything that fits the words, or one group. */
export function searchSymbols({ query = "", group = "", offset = 0 }: { query?: string; group?: string; offset?: number }): { total: number; items: SymbolEntry[] } {
  const wanted = plain(query.trim());
  const terms = wordsOf(query).slice(0, 8);
  const found = wanted
    ? listSymbols()
        .flatMap((s) => { const r = rank(s, wanted, terms); return r === null ? [] : [{ s, r }]; })
        .sort((a, b) => a.r - b.r || a.s.name.length - b.s.name.length)
        .map(({ s }) => s)
    : listSymbols().filter((s) => s.group === group);
  return { total: found.length, items: found.slice(offset, offset + SYMBOLS_PER_PAGE).map(({ id, label, ratio, path }) => ({ id, label, ratio, path })) };
}
