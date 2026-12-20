/** Groups of the symbol library, which is searched on the server; see packages/geometry/src/symbols.ts. */
export const SYMBOL_GROUPS: ReadonlyArray<{ label: string; groups: readonly string[] }> = [
  { label: "Emojis", groups: ["Smileys", "Menschen", "Tiere & Natur", "Essen & Trinken", "Reisen", "Freizeit", "Gegenstände", "Zeichen", "Flaggen"] },
  {
    label: "Piktogramme",
    groups: [
      "Alltag", "Bearbeiten", "Bilder", "Dateien", "Einkauf", "Freizeit", "Geräte", "Hinweise", "Inhalte", "Karten", "Kommunikation", "Mathematik",
      "Medien", "Meldungen", "Navigation", "Orte", "Schalter", "Suche", "Technik", "Wohnen",
    ],
  },
];

/** One drawing of the symbol library as it is sent to the design window. */
export interface SymbolEntry {
  id: string;
  label: string;
  /** Natural width : height. */
  ratio: number;
  /** Outlines divided by "|", points by a space, in thousandths of a box from -1 to 1 with y upwards. Filled even-odd. */
  path: string;
}

/** Outlines of a symbol in a box of 100 × 100 units, like the shapes of the shape library. */
export const symbolLoops = (path: string): Array<Array<[number, number]>> =>
  path.split("|").map((loop) => loop.split(" ").map((point) => point.split(",").map((v) => (Number(v) + 1000) / 20) as [number, number]));
