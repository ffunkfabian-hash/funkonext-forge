import { DRAWING_STARTERS, FIGURE_STARTERS } from "@funkonext/contracts";
import { REFRESH_BUILTIN_CATALOG_ENTRY_SQL } from "@funkonext/core";
import type { ForgePlatform } from "@funkonext/core";
import {
  DEFAULT_GAME_PARAMS,
  TABLETOP_GAMES_MODULE_ID,
  TABLETOP_GAMES_MODULE_VERSION,
  buildGamePreviewSvg,
  createTabletopGamesModuleImplementation,
  type TabletopGamesParameters,
} from "./tabletop-games.js";

export const GAMES_CATEGORY = "Spiele & Würfel" as const;

export interface CuratedGameTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  approximateDimensionsMm: string;
  publishToPublicCatalog: boolean;
  parameters: TabletopGamesParameters;
}

export type GameOverrides = Partial<Omit<TabletopGamesParameters, "materials">> & { colors?: [string, string] };

/** Complete parameters from a few differences; without a given text the piece stays unmarked. */
export function gameParams({ colors, ...rest }: GameOverrides): TabletopGamesParameters {
  return {
    ...DEFAULT_GAME_PARAMS,
    valueText: "",
    ...rest,
    materials: colors ? { bodyHex: colors[0], accentHex: colors[1] } : { ...DEFAULT_GAME_PARAMS.materials },
  };
}

function template(
  id: string, title: string, approximateDimensionsMm: string, summary: string, useCase: string, overrides: GameOverrides
): CuratedGameTemplate {
  return {
    templateId: `game-${id}`, slug: `spiel-${id}`, title, summary, useCase, category: GAMES_CATEGORY,
    approximateDimensionsMm, publishToPublicCatalog: true, parameters: gameParams(overrides),
  };
}

const stackOf = (id: string) => FIGURE_STARTERS.find((s) => s.id === id)!.parts;
const drawingOf = (id: string) => DRAWING_STARTERS.find((s) => s.id === id)!.drawing;

/** Starting points of the game piece editor, shown first. */
const OWN_GAME_TEMPLATES: CuratedGameTemplate[] = [
  template("eigene-figur-baukasten", "Eigene Figur aus Bausteinen bauen", "Ø 20 × 36,5 mm",
    "Scheiben, Kegel, Kugeln, Sterne und mehr übereinanderstapeln, jedes Teil in Breite, Höhe und Farbe einstellbar.",
    "Eigene Brettspiele, Ersatzfigur, Geschenk",
    { gameFamily: "game_figure", figureKind: "stack", figureParts: stackOf("guard"), colors: ["#2563EB", "#FDE68A"] }),
  template("eigene-figur-zeichnen", "Eigene Figur zeichnen", "22,9 × 36 × 12 mm",
    "Umriss freihändig oder Punkt für Punkt zeichnen, Augen und Muster in zweiter Farbe. Daraus wird eine stehende Figur.",
    "Eigene Brettspiele, Kinderzeichnung, Geschenk",
    { gameFamily: "game_figure", figureKind: "drawn", motifSource: "drawing", drawing: drawingOf("ghost"), figureHeightMm: 36, figureDepthMm: 12, colors: ["#F8FAFC", "#1E293B"] }),
  template("eigener-chip", "Eigenen Chip gestalten", "Ø 39 × 3,4 mm",
    "Dein gezeichnetes Motiv oder deine SVG-Datei auf beiden Seiten, dazu Randmuster, Farben und Größe nach Wunsch.",
    "Pokerabend, Vereinsfest, Getränkemarken",
    { gameFamily: "poker_chip", motifSource: "drawing", drawing: drawingOf("crown"), edgeSpots: 8, colors: ["#6D28D9", "#FDE68A"] }),
];

export const CURATED_GAME_TEMPLATES: CuratedGameTemplate[] = [
  ...OWN_GAME_TEMPLATES,
  template("pokerchip-klassisch", "Pokerchip mit Wert und Randmuster", "Ø 39 × 3,4 mm",
    "Chip in üblicher Casino-Größe. Wert, Symbol, Farben und Randmuster änderst du frei, der Wert steht auf beiden Seiten.",
    "Pokerabend, Spielgeld, Belohnungssystem",
    { gameFamily: "poker_chip", valueText: "25", colors: ["#B91C1C", "#F8FAFC"] }),
  template("pokerchip-beschwert", "Beschwerter Pokerchip mit Stahlscheibe", "Ø 39 × 3,8 mm",
    "Hohler Chip für eine Unterlegscheibe, die du in einer Druckpause einlegst. So wiegt er rund 10 g, etwa wie ein Casino-Chip.",
    "Pokerabend, Chips mit Gewicht",
    { gameFamily: "poker_chip", chipStyle: "weighted", chipThicknessMm: 3.8, valueText: "100", edgePattern: "double", edgeSpots: 8, colors: ["#0F172A", "#F8FAFC"] }),
  template("pokerchip-airless", "Airless-Chip mit offenem Wabengitter", "Ø 39 × 3,4 mm",
    "Offene Waben zwischen Rand und Mitte. Aus TPU gedruckt federt der Chip.",
    "Pokerabend, Blickfang, Geschenk",
    { gameFamily: "poker_chip", chipStyle: "airless", materialId: "TPU_95A", iconId: "star", colors: ["#EA580C", "#0F172A"] }),
  template("pokerchips-set-16", "16 Pokerchips auf einer Druckplatte", "165 × 165 × 3,4 mm",
    "Eine ganze Platte gleicher Chips in einem Druck. Die Anzahl wählst du selbst, große Sets teilt die Forge auf mehrere Platten auf.",
    "Pokerset, Spielgeld",
    { gameFamily: "poker_chip", setCount: 16, valueText: "10", colors: ["#1D4ED8", "#F8FAFC"] }),
  template("damesteine-set", "Damesteine für zwei Spieler (24 Stück)", "161,7 × 161,7 × 8 mm",
    "Je zwölf Steine in zwei Farben. Ein Ring oben greift in die Nut unten, so rutscht die Dame nicht.",
    "Dame, Ersatzsteine",
    { gameFamily: "game_stone", stoneStyle: "draughts", setCount: 24, twoPlayerSet: true, iconId: "crown", colors: ["#F1E3C6", "#4A2C1A"] }),
  template("muehlesteine-set", "Mühlesteine für zwei Spieler (18 Stück)", "89 × 112 × 5 mm",
    "Je neun flache Steine in zwei Farben mit eingelegten Ringen.",
    "Mühle, Reisespiel",
    { gameFamily: "game_stone", stoneStyle: "mill", stoneDiameterMm: 20, stoneThicknessMm: 5, setCount: 18, twoPlayerSet: true, colors: ["#F8FAFC", "#1E293B"] }),
  template("backgammonsteine", "Backgammon-Steine (15 Stück)", "133 × 133 × 9 mm",
    "Steine mit flacher Mulde, damit man sie gut greifen und schieben kann. Für die zweite Farbe einfach noch einmal drucken.",
    "Backgammon, Ersatzsteine",
    { gameFamily: "game_stone", stoneStyle: "backgammon", stoneDiameterMm: 31, stoneThicknessMm: 9, setCount: 15, colors: ["#7C2D12", "#FDE68A"] }),
  template("domino-set", "Komplettes Dominospiel (28 Steine)", "169 × 158 × 7 mm",
    "Alle 28 Steine von 0|0 bis 6|6 auf einer Druckplatte, die Augen in zweiter Farbe.",
    "Domino, Reisespiel",
    { gameFamily: "domino", dominoFullSet: true, colors: ["#F8FAFC", "#0F172A"] }),
  template("spielkegel", "Spielkegel nach Maß", "Ø 16 × 28 mm",
    "Klassischer Spielkegel. Verlorene Figur ersetzen: Höhe und Fuß einer vorhandenen Figur messen und eintragen.",
    "Ersatzfigur, Brettspiel",
    { gameFamily: "game_figure", figureKind: "pawn", colors: ["#16A34A", "#F8FAFC"] }),
  template("spielmaennchen-set", "Spielmännchen (8 Stück)", "76,2 × 59 × 10 mm",
    "Eigene Figurenform mit rundem Kopf. Wird liegend gedruckt und danach aufgestellt.",
    "Eigene Brettspiele, Zählfiguren",
    { gameFamily: "game_figure", figureKind: "person", setCount: 8, colors: ["#2563EB", "#FDE68A"] }),
  template("tierfigur-katze", "Spielfigur Katze", "25,3 × 32 × 12 mm",
    "Standfeste Tierfigur. Zur Wahl stehen auch Hund, Hase, Ente und Dino.",
    "Spielfigur, Dekoration, Geschenk",
    { gameFamily: "game_figure", figureKind: "cat", figureHeightMm: 32, figureDepthMm: 12, colors: ["#F59E0B", "#1E293B"] }),
  template("haus-spielstein", "Spielsteine Haus (10 Stück)", "61,2 × 89 × 12 mm",
    "Kleine Häuser mit Tür, Fenster und Dach in zweiter Farbe.",
    "Aufbauspiele, eigene Brettspiele",
    { gameFamily: "game_figure", figureKind: "house", figureHeightMm: 20, figureDepthMm: 12, setCount: 10, colors: ["#DC2626", "#F8FAFC"] }),
  template("segelschiff-figur", "Spielfigur Segelschiff", "32,6 × 32 × 10 mm",
    "Segelschiff mit Bullaugen, in jeder Größe. Dazu passen Auto, Rakete und Baum.",
    "Spielfigur, Handelsspiele",
    { gameFamily: "game_figure", figureKind: "ship", figureHeightMm: 32, colors: ["#0EA5E9", "#F8FAFC"] }),
  template("wuerfel-w20", "W20-Würfel mit zwanzig Seiten", "29,1 × 27,3 × 24 mm",
    "Zwanzigseitiger Würfel mit farbigen Zahlen. Gegenüberliegende Seiten ergeben zusammen 21.",
    "Rollenspiel, Brettspiel",
    { gameFamily: "poly_dice", diceKind: "d20", diceSizeMm: 24, colors: ["#6D28D9", "#FDE68A"] }),
  template("wuerfel-set-rollenspiel", "Rollenspiel-Würfelset (7 Würfel)", "89,4 × 86,6 × 24 mm",
    "W4, W6, W8, W10, Zehner-W10, W12 und W20 in einem Druck.",
    "Rollenspiel, Geschenk",
    { gameFamily: "poly_dice", diceKind: "set7", diceSizeMm: 24, colors: ["#0F766E", "#F8FAFC"] }),
  template("wuerfelturm-burg", "Würfelturm Burg mit Auffangschale", "115 × 130,2 × 125 mm",
    "Würfel oben hinein, zwei Stufen und eine Rampe würfeln sie durch. Der Turm steht in der Schale, so rollt nichts vom Tisch.",
    "Rollenspiel, Brettspielabend",
    { gameFamily: "dice_tower", iconId: "shield_crest", colors: ["#64748B", "#F59E0B"] }),
  template("chip-staender", "Chip-Ständer für 80 Pokerchips", "169,6 × 77,5 × 19,3 mm",
    "Vier Rinnen für je 20 Chips. Durchmesser und Dicke passt du an deine Chips an.",
    "Pokerabend, Spielbank",
    { gameFamily: "chip_rack", colors: ["#14532D", "#F8FAFC"] }),
  template("kartenhalter-gebogen", "Kartenhalter mit zwei Reihen", "157,4 × 44,8 × 21 mm",
    "Hält ein ganzes Kartenblatt aufrecht. Praktisch für Kinderhände und für alle, denen das Halten schwerfällt.",
    "Kartenspiele, Familie, Senioren",
    { gameFamily: "card_holder", colors: ["#7C3AED", "#F8FAFC"] }),
  template("kartenbox-poker", "Kartenbox für ein Pokerblatt", "146,8 × 23,4 × 71,1 mm",
    "Feste Box mit Steckdeckel für 55 Karten im Pokerformat. Skat, Bridge, Mini und Tarot sind ebenfalls wählbar.",
    "Spielkarten, Sammelkarten, Reise",
    { gameFamily: "card_box", valueText: "POKER", colors: ["#1E3A8A", "#F8FAFC"] }),
  template("sortiereinsatz", "Sortiereinsatz für Spieleschachteln", "160 × 120 × 35 mm",
    "Fächer genau nach deiner Schachtel. Vorn abgerundet, damit sich kleine Teile leicht herausnehmen lassen.",
    "Brettspiel sortieren, Schublade",
    { gameFamily: "box_insert", insertColumns: 3, insertRows: 2, columnRatio: "2:1:1", colors: ["#475569", "#F8FAFC"] }),
];

export function registerTabletopGamesModule(platform: ForgePlatform): void {
  platform.registry.register(createTabletopGamesModuleImplementation());
  const now = "2026-12-18T09:00:00.000Z";
  let sort = 200;
  for (const tpl of CURATED_GAME_TEMPLATES) {
    if (!tpl.publishToPublicCatalog) continue;
    platform.db.db
      .prepare(
        `INSERT INTO public_catalog_entries (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CC-BY-4.0', 'published', ?, ?, ?, ?)
         ${REFRESH_BUILTIN_CATALOG_ENTRY_SQL}`
      )
      .run(
        tpl.slug, tpl.templateId, `tpl-rev-${tpl.templateId}-1`, TABLETOP_GAMES_MODULE_ID, TABLETOP_GAMES_MODULE_VERSION,
        tpl.title, tpl.summary, tpl.useCase, tpl.category, tpl.approximateDimensionsMm,
        buildGamePreviewSvg(tpl.parameters), JSON.stringify({ parameters: tpl.parameters }), sort++, now, now, now
      );
  }
}
