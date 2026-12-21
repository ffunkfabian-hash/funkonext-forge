import { PRESS_GAUGE_CLEARANCES, REAR_MODULES, TAG_FASTENINGS, encodeTagPath, pressGaugeModels, rearModuleModel, setTagSocket, tagCirclePath, type KeychainTagParameters, type TagLayer, type TagPoint, type TagWord } from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform, VirtualCatalogEntry } from "@funkonext/core";
import { listKeychainDesigns } from "./keychain-designs.js";
import {
  DEFAULT_TAG_PARAMS,
  KEYCHAIN_TAGS_MODULE_ID,
  KEYCHAIN_TAGS_MODULE_VERSION,
  buildTagPreviewSvg,
  createKeychainTagsModuleImplementation,
} from "./keychain-tags.js";

export const KEYCHAIN_CATEGORY = "Schlüsselanhänger" as const;
export const KEYCHAIN_WORD_SUBCATEGORY = "Namen und Schriftzüge" as const;
const OWN_SUBCATEGORY = "Selbst gestalten";

export interface CuratedKeychainTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  subcategory: string;
  approximateDimensionsMm: string;
  publishToPublicCatalog: boolean;
  parameters: KeychainTagParameters;
}

type TagOverrides = Partial<Omit<KeychainTagParameters, "word">> & { word?: Partial<TagWord> };
const tagParams = ({ word, ...rest }: TagOverrides): KeychainTagParameters => ({
  ...DEFAULT_TAG_PARAMS, ...rest, word: { ...DEFAULT_TAG_PARAMS.word, ...word },
});

function template(id: string, title: string, size: string, summary: string, useCase: string, overrides: TagOverrides, own = false): CuratedKeychainTemplate {
  return {
    templateId: `tag-${id}`, slug: `anhaenger-${id}`, title, summary, useCase, category: KEYCHAIN_CATEGORY,
    subcategory: own ? OWN_SUBCATEGORY : KEYCHAIN_WORD_SUBCATEGORY, approximateDimensionsMm: size, publishToPublicCatalog: true,
    parameters: tagParams({ name: title, ...overrides }),
  };
}

const layer = (id: string, name: string, op: TagLayer["op"], w: number, h: number, x: number, rest: Partial<TagLayer> = {}): TagLayer => ({
  id, name, op, path: tagCirclePath(), w, h, x, y: 0, angle: 0, depth: 0.8, ...rest,
});
/** Rounded plate, `r` given in the units of the box. */
const plate = (rx: number, ry: number) =>
  encodeTagPath([([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], corner) =>
    Array.from({ length: 13 }, (_, i): TagPoint => {
      const a = ((corner + i / 12) * Math.PI) / 2;
      return [sx * (1 - rx) + Math.cos(a) * rx, sy * (1 - ry) + Math.sin(a) * ry];
    }))]);

/** Starting points of the editor, shown first. */
export const CURATED_KEYCHAIN_TEMPLATES: CuratedKeychainTemplate[] = [
  template("eigener-schriftzug", "Eigener Schriftzug als Anhänger", "92,7 × 18 × 4,8 mm",
    "Name oder Wort eingeben, Schrift und Farben wählen. Die Grundform folgt den Buchstaben, die Öse sitzt von selbst richtig.",
    "Schlüssel, Rucksack, Geschenk", { colors: ["#26364E", "#77C8BF", "#FFF1D5"] }, true),
  template("eigene-form", "Eigenen Anhänger frei gestalten", "64 × 34 × 4 mm",
    "Leere Grundform mit Öse. Formen, Symbole, Texte und QR-Codes legst du im Gestaltungsfenster darauf.",
    "Eigene Ideen, Vereine, Geschenke", {
      family: "design", thicknessMm: 4, bevelMm: 0.5, eyeClearanceMm: 2, colors: ["#1E3A5F", "#F2B84B", "#FFF7E6"],
      layers: [
        layer("base", "Grundkörper", "add", 64, 34, 0, { role: "base", path: plate(0.28, 0.53) }),
        layer("eye", "Öse", "cut", 6, 6, -25, { role: "bore" }),
      ],
    }, true),
  template("schild-mit-rueckseite", "Schild mit Kabelhalter auf der Rückseite", "91 × 51 × 5,6 mm (2 Teile)",
    "Schild zum Beschriften, hinten mit Aufnahme. Daneben druckt das passende Teil für Kabelbinder. Gurt, Clip, Magnet und Wandhaken stehen ebenso zur Wahl.",
    "Kabel, Werkstatt, Regal, Wand", {
      family: "design", thicknessMm: 4.8, bevelMm: 0.5, rearModule: "ties", colors: ["#1E293B", "#38BDF8", "#F8FAFC"],
      layers: setTagSocket([
        layer("base", "Grundkörper", "add", 62, 32, 0, { role: "base", path: plate(0.16, 0.31) }),
        layer("frame", "Feld", "inset", 56, 26, 0, { path: plate(0.14, 0.3), depth: 0.6 }),
        layer("text", "Text", "relief", 46, 11, 0, { path: "", text: "NETZ", fontId: "font-oswald", depth: 0.8 }),
      ], "glue", { x: 0, y: 0, angle: 0, w: 62, h: 32 }),
    }, true),
  template("name-luise", "Namensanhänger Luise", "57,8 × 19 × 4,8 mm",
    "Runde Schrift auf einer Kontur, die den Buchstaben folgt. Name, Schrift und Farben sind frei wählbar.",
    "Kindergarten, Schulranzen, Geschenk", { colors: ["#BE185D", "#FBCFE8", "#FFF1F2"], word: { text: "Luise", heightMm: 14 } }),
  template("name-geschwungen", "Name in Schreibschrift", "61,5 × 21,6 × 4,8 mm",
    "Geschwungene Schrift in einem Zug, ringsum mit farbiger Linie.",
    "Geschenk, Hochzeit, Taschen", { colors: ["#1F2937", "#E5B567", "#FFFBEB"], word: { text: "Emilia", fontId: "font-pacifico", heightMm: 16, marginMm: 2.8 } }),
  template("schluessel-keller", "Schlüsselschild Keller", "60 × 16,4 × 4,8 mm",
    "Schmale Kapsel mit großer, gut lesbarer Schrift. Für jeden Schlüssel am Bund ein eigenes Wort.",
    "Schlüsselbund, Werkstatt, Vermietung", { colors: ["#334155", "#F97316", "#F8FAFC"], word: { text: "KELLER", fontId: "font-oswald", base: "capsule", heightMm: 10, marginMm: 3.2 } }),
  template("zimmer-nummer", "Zimmernummer mit Öse oben", "38,8 × 35,3 × 4,8 mm",
    "Kompakte Platte mit Nummer für Ferienwohnung, Spind oder Hotelzimmer.",
    "Ferienwohnung, Spind, Verein", { colors: ["#14532D", "#A7F3D0", "#F0FDF4"], word: { text: "204", fontId: "font-oswald", base: "plate", eye: "top", heightMm: 16, marginMm: 5 } }),
  template("team-wort", "Teamname auf der Platte", "73,5 × 18,5 × 4,8 mm",
    "Rechteckige Platte mit Unterstreichung, in den Farben deines Vereins.",
    "Verein, Trainingstasche, Fanartikel", { colors: ["#1D4ED8", "#FACC15", "#FFFFFF"], word: { text: "TEAM 24", base: "plate", heightMm: 10, marginMm: 3.5, underline: true } }),
];

const REAR_COLORS = ["#475569", "#94A3B8", "#F8FAFC"] as [string, string, string];
const REAR_SIZES: Record<string, string> = {
  "ties-glue": "23 × 49 × 5", "ties-screw": "23 × 49 × 4,6", "ties-press": "23 × 49 × 7,2",
  "webbing-glue": "26 × 49 × 5", "webbing-screw": "26 × 49 × 4,6", "webbing-press": "26 × 49 × 7,2",
  "cord-glue": "23 × 39,8 × 5", "cord-screw": "23 × 43,8 × 4,6", "cord-press": "23 × 43,8 × 7,2",
  "magnet-glue": "23 × 16 × 5", "magnet-screw": "23 × 28 × 4,6", "magnet-press": "23 × 28 × 7,2",
  "hanger-glue": "23 × 40 × 5", "hanger-screw": "23 × 44 × 4,6", "hanger-press": "23 × 44 × 7,2",
};
/** Parts for the socket in the back, each for gluing, screwing and plugging. */
const REAR_TEMPLATES: CuratedKeychainTemplate[] = REAR_MODULES.flatMap((m) => TAG_FASTENINGS.map((f) => ({
  ...template(`rueckseite-${m.id}-${f.id}`, `Rückseitenteil ${m.label}, ${f.label.charAt(0).toLowerCase()}${f.label.slice(1).replace(" (2 × M3)", " mit 2 × M3")}`, `${REAR_SIZES[`${m.id}-${f.id}`]} mm`,
    `${m.description} Passt zu Anhängern mit der Aufnahme „${f.label}“ ${f.id === "glue" ? "bis" : "von 27 bis"} etwa 30 mm Höhe. Für andere druckst du es im Editor des Anhängers passend mit. ${f.hint}`,
    "Kabel, Werkstatt, Regal, Wand", { family: "design", colors: REAR_COLORS, ...rearModuleModel(m.id, f.id, 30) }),
  subcategory: "Montage und Module",
})));
/** Fit test for parts that are plugged in: a bar with five hole pairs and a plug to try in them. */
const plays = PRESS_GAUGE_CLEARANCES.map((c, i) => `${i + 1}: ${c > 0 ? "+" : ""}${String(c).replace(".", ",")} mm`).join(", ");
const GAUGE_TEMPLATES: CuratedKeychainTemplate[] = (["gauge", "plug"] as const).map((part) => ({
  ...(part === "gauge"
    ? template("steckpassprobe-leiste", "Steckpassprobe, Passleiste", "52 × 29 × 4,4 mm",
      `Fünf nummerierte Lochpaare mit abgestuftem Spiel (${plays}). Drucke sie mit dem Prüfstecker im selben Material und mit denselben Einstellungen wie den Anhänger. Das Lochpaar, in dem der Stecker fest sitzt und sich noch von Hand lösen lässt, nennt das Spiel für „Gesteckt, ohne Werkzeug“.`,
      "Probedruck vor dem Anhänger", { family: "design", colors: REAR_COLORS, ...pressGaugeModels().gauge })
    : template("steckpassprobe-stecker", "Steckpassprobe, Prüfstecker", "12 × 29 × 7,2 mm",
      "Griffplatte mit denselben zwei Federzapfen wie die gesteckten Rückseitenteile. Gehört zur Passleiste der Steckpassprobe.",
      "Probedruck vor dem Anhänger", { family: "design", colors: REAR_COLORS, ...pressGaugeModels().plug })),
  subcategory: "Montage und Module",
}));

const libraryEntry = ({ publishToPublicCatalog: _p, parameters, ...tpl }: CuratedKeychainTemplate): VirtualCatalogEntry => ({
  ...tpl, moduleId: KEYCHAIN_TAGS_MODULE_ID, moduleVersion: KEYCHAIN_TAGS_MODULE_VERSION, license: "CC-BY-4.0",
  parameters: parameters as unknown as Record<string, unknown>, publishedAt: "2026-12-19T00:00:00.000Z",
});

/** Every design of the former Keychain Forge as a catalogue entry. */
export function buildKeychainCatalog(): VirtualCatalogEntry[] {
  return [...listKeychainDesigns().map((d): VirtualCatalogEntry => {
    const series = d.subcategory.startsWith("Motive: ") ? d.subcategory.slice(8) : "";
    const [x, y, z] = d.sizeMm.map((v) => String(Math.round(v * 10) / 10).replace(".", ","));
    return {
      slug: d.slug,
      templateId: d.templateId,
      moduleId: KEYCHAIN_TAGS_MODULE_ID,
      moduleVersion: KEYCHAIN_TAGS_MODULE_VERSION,
      title: /anhänger|^FORGE|^Industrial/i.test(d.title) ? d.title : `Anhänger ${d.title}`,
      summary: d.description || `Schlüsselanhänger mit dem Motiv „${d.title}“ in drei Farben. Größe, Farben und Form lassen sich anpassen, Texte und Symbole ergänzen.`,
      useCase: ["Schlüssel, Rucksack, Geschenk", series || d.series].filter(Boolean).join(", "),
      category: KEYCHAIN_CATEGORY,
      subcategory: d.subcategory,
      approximateDimensionsMm: `${x} × ${y} × ${z} mm`,
      license: "CC-BY-4.0",
      parameters: d.parameters() as unknown as Record<string, unknown>,
      publishedAt: "2026-12-18T00:00:00.000Z",
    };
  }), ...REAR_TEMPLATES.map(libraryEntry), ...GAUGE_TEMPLATES.map(libraryEntry)];
}

export function registerKeychainTagsModule(platform: ForgePlatform): void {
  platform.registry.register(createKeychainTagsModuleImplementation());
  const now = "2026-12-18T10:00:00.000Z";
  let sort = 240;
  for (const tpl of CURATED_KEYCHAIN_TEMPLATES) {
    platform.db.db
      .prepare(
        `INSERT INTO public_catalog_entries (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CC-BY-4.0', 'published', ?, ?, ?, ?)
         ${REFRESH_BUILTIN_CATALOG_ENTRY_SQL}`
      )
      .run(
        tpl.slug, tpl.templateId, `tpl-rev-${tpl.templateId}-1`, KEYCHAIN_TAGS_MODULE_ID, KEYCHAIN_TAGS_MODULE_VERSION,
        tpl.title, tpl.summary, tpl.useCase, tpl.category, tpl.approximateDimensionsMm,
        buildTagPreviewSvg(tpl.parameters), JSON.stringify({ parameters: tpl.parameters }), sort++, now, now, now
      );
  }
}
