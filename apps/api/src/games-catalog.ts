import type { VirtualCatalogEntry } from "@funkonext/core";
import { CURATED_VECTOR_ICONS } from "@funkonext/geometry";
import {
  GAMES_CATEGORY,
  TABLETOP_GAMES_MODULE_ID,
  gameParams,
  type ChipStyle,
  type EdgePattern,
  type FigureKind,
  type GameOverrides,
  type StoneStyle,
  type TabletopGamesParameters,
} from "@funkonext/module-labels";

type Colors = [string, string];

/** Usual colours of chip values, so a mixed set can be read at a glance. */
const CHIP_VALUES: Array<{ value: string; colorName: string; colors: Colors }> = [
  { value: "1", colorName: "Weiß", colors: ["#F8FAFC", "#1E293B"] },
  { value: "5", colorName: "Rot", colors: ["#B91C1C", "#F8FAFC"] },
  { value: "10", colorName: "Blau", colors: ["#1D4ED8", "#F8FAFC"] },
  { value: "25", colorName: "Grün", colors: ["#15803D", "#F8FAFC"] },
  { value: "50", colorName: "Orange", colors: ["#C2410C", "#F8FAFC"] },
  { value: "100", colorName: "Schwarz", colors: ["#0F172A", "#F8FAFC"] },
  { value: "500", colorName: "Violett", colors: ["#6D28D9", "#F8FAFC"] },
  { value: "1000", colorName: "Gelb", colors: ["#EAB308", "#1E293B"] },
];

const PIECE_COLORS: Array<{ name: string; colors: Colors }> = [
  { name: "Rot", colors: ["#DC2626", "#F8FAFC"] },
  { name: "Blau", colors: ["#2563EB", "#FDE68A"] },
  { name: "Grün", colors: ["#16A34A", "#F8FAFC"] },
  { name: "Gelb", colors: ["#EAB308", "#1E293B"] },
  { name: "Schwarz", colors: ["#1E293B", "#F59E0B"] },
];

const DICE_COLORS: Array<{ name: string; colors: Colors }> = [
  { name: "Violett-Gold", colors: ["#6D28D9", "#FDE68A"] },
  { name: "Rubin-Weiß", colors: ["#BE123C", "#F8FAFC"] },
  { name: "Ozean-Weiß", colors: ["#0369A1", "#F8FAFC"] },
  { name: "Petrol-Creme", colors: ["#0F766E", "#FEF9C3"] },
  { name: "Schwarz-Orange", colors: ["#18181B", "#FB923C"] },
  { name: "Elfenbein-Schwarz", colors: ["#F1ECE1", "#18181B"] },
  { name: "Waldgrün-Gold", colors: ["#14532D", "#FBBF24"] },
];

const CHIP_STYLES: Array<{ id: ChipStyle; name: string; slug: string; text: string }> = [
  { id: "solid", name: "Pokerchip", slug: "voll", text: "Voller Chip, Wert auf beiden Seiten." },
  { id: "weighted", name: "Beschwerter Pokerchip", slug: "beschwert", text: "Mit Fach für eine Stahlscheibe, die in einer Druckpause eingelegt wird." },
  { id: "airless", name: "Airless-Chip", slug: "airless", text: "Offenes Wabengitter, aus TPU federnd." },
];
const EDGES: Array<{ id: EdgePattern; name: string }> = [
  { id: "blocks", name: "Blöcke" },
  { id: "double", name: "Doppelstreifen" },
  { id: "triangles", name: "Dreiecke" },
];

const FIGURES: Array<{ id: FigureKind; name: string }> = [
  { id: "pawn", name: "Spielkegel" }, { id: "cone", name: "Spitzkegel" }, { id: "cylinder", name: "Zylinder" },
  { id: "barrel", name: "Fass" }, { id: "cube", name: "Klötzchen" }, { id: "castle", name: "Burgturm" },
  { id: "person", name: "Spielmännchen" }, { id: "cat", name: "Katze" }, { id: "dog", name: "Hund" },
  { id: "rabbit", name: "Hase" }, { id: "duck", name: "Ente" }, { id: "dino", name: "Dino" },
  { id: "house", name: "Haus" }, { id: "ship", name: "Segelschiff" }, { id: "tree", name: "Tannenbaum" },
  { id: "car", name: "Auto" }, { id: "rocket", name: "Rakete" },
];

const slugify = (s: string) =>
  s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const mm = (v: number) => String(v).replace(".", ",");

/** Chips, pieces, figures, dice and accessories. Sizes are replaced by the measured ones after building. */
export function buildGamesCatalog(moduleVersion: string): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const add = (
    id: string, subcategory: string, title: string, summary: string, useCase: string, size: string, overrides: GameOverrides
  ) => {
    const parameters: TabletopGamesParameters = gameParams(overrides);
    entries.push({
      slug: `spiele-${slugify(id)}`,
      templateId: `cat-game-${slugify(id)}`,
      moduleId: TABLETOP_GAMES_MODULE_ID,
      moduleVersion,
      title,
      summary,
      useCase,
      category: GAMES_CATEGORY,
      subcategory,
      approximateDimensionsMm: size,
      license: "CC-BY-4.0",
      parameters: parameters as unknown as Record<string, unknown>,
      publishedAt: "2026-12-18T00:00:00.000Z",
    });
  };

  // 1. Poker chips: 8 values × 3 styles × 3 edges, 8 plates of 16, 20 symbols × 3 styles
  for (const { value, colorName, colors } of CHIP_VALUES) {
    for (const style of CHIP_STYLES) {
      for (const edge of EDGES) {
        add(`pokerchip-${value}-${style.slug}-${edge.id}`, "Pokerchips",
          `${style.name} ${value} ${colorName} (${edge.name})`, `${style.text} Wert, Farben und Randmuster sind frei änderbar.`,
          "Pokerabend, Spielgeld, Belohnungssystem", "Ø 39 × 3,4 mm",
          {
            gameFamily: "poker_chip", chipStyle: style.id, valueText: value, edgePattern: edge.id, edgeSpots: edge.id === "blocks" ? 6 : 8, colors,
            ...(style.id === "weighted" ? { chipThicknessMm: 3.8 } : {}), ...(style.id === "airless" ? { materialId: "TPU_95A" as const } : {}),
          });
      }
    }
    add(`pokerchips-${value}-16er-platte`, "Pokerchips", `16 Pokerchips ${value} ${colorName} auf einer Platte`,
      "Eine Druckplatte voll gleicher Chips. Größere Mengen teilt die Forge auf mehrere Platten auf.",
      "Pokerset, Spielgeld", "165 × 165 × 3,4 mm", { gameFamily: "poker_chip", setCount: 16, valueText: value, colors });
  }
  CURATED_VECTOR_ICONS.slice(0, 40).filter((_, i) => i % 2 === 0).forEach((icon, i) => {
    for (const style of CHIP_STYLES) {
      const { name, colors } = PIECE_COLORS[i % PIECE_COLORS.length]!;
      add(`symbolchip-${icon.id}-${style.slug}`, "Pokerchips", `${style.name} mit Symbol ${icon.labelDe} (${name})`,
        `${style.text} Statt eines Werts trägt er ein Symbol.`, "Spielmarken, Vereinsfest, Getränkemarken", "Ø 39 × 3,4 mm",
        {
          gameFamily: "poker_chip", chipStyle: style.id, iconId: icon.id, edgePattern: EDGES[i % 3]!.id, edgeSpots: 8, colors,
          ...(style.id === "weighted" ? { chipThicknessMm: 3.8 } : {}), ...(style.id === "airless" ? { materialId: "TPU_95A" as const } : {}),
        });
    }
  });

  // 2. Draughts, mill, backgammon and dominoes
  const stones: Array<{ id: StoneStyle; name: string; sizes: Array<[number, number]>; text: string }> = [
    { id: "draughts", name: "Damestein", sizes: [[22, 6], [26, 7], [30, 8], [38, 10]], text: "Stapelbar: Ein Ring oben greift in die Nut darunter." },
    { id: "mill", name: "Mühlestein", sizes: [[16, 4], [20, 5], [25, 5], [30, 6]], text: "Flacher Stein mit eingelegten Ringen." },
    { id: "backgammon", name: "Backgammon-Stein", sizes: [[25, 7], [31, 9], [36, 9], [42, 11]], text: "Mit flacher Mulde, gut zu greifen und zu schieben." },
  ];
  for (const stone of stones) {
    for (const [d, t] of stone.sizes) {
      for (const { name, colors } of PIECE_COLORS) {
        add(`${stone.name}-${d}mm-${name}`, "Spielsteine & Domino", `${stone.name} Ø ${mm(d)} mm ${name}`,
          `${stone.text} Einzeln oder als Set für zwei Spieler.`, "Ersatzsteine, Reisespiel", `Ø ${mm(d)} × ${mm(t)} mm`,
          { gameFamily: "game_stone", stoneStyle: stone.id, stoneDiameterMm: d, stoneThicknessMm: t, ...(stone.id === "draughts" ? { iconId: "crown" } : {}), colors });
      }
    }
  }
  for (const { name, colors } of DICE_COLORS) {
    add(`dominospiel-28-${name}`, "Spielsteine & Domino", `Dominospiel mit 28 Steinen (${name})`,
      "Alle Steine von 0|0 bis 6|6 auf einer Druckplatte, die Augen in zweiter Farbe.", "Domino, Reisespiel", "169 × 158 × 7 mm",
      { gameFamily: "domino", dominoFullSet: true, colors });
  }

  // 3. Figures: 17 shapes × 2 sizes × 5 colours
  for (const figure of FIGURES) {
    for (const h of [24, 36]) {
      for (const { name, colors } of PIECE_COLORS) {
        const turned = ["pawn", "cone", "cylinder", "barrel", "cube", "castle"].includes(figure.id);
        add(`figur-${figure.id}-${h}mm-${name}`, "Spielfiguren", `Spielfigur ${figure.name} ${h} mm ${name}`,
          turned
            ? "Höhe und Fußbreite stellst du genau ein, auch als Ersatz für ein verlorenes Teil."
            : "Wird liegend gedruckt und danach aufgestellt. Höhe und Dicke stellst du frei ein.",
          "Ersatzfigur, eigene Brettspiele", `${Math.round(h * 0.8)} × ${h} × ${h === 24 ? 9 : 13} mm`,
          { gameFamily: "game_figure", figureKind: figure.id, figureHeightMm: h, footDiameterMm: h * 0.58, figureDepthMm: h === 24 ? 9 : 13, colors });
      }
    }
  }

  // 4. Dice: 7 kinds and the set, 2 sizes × 7 colours
  const dice = [
    ["d4", "W4", "Vierseitiger Würfel, gelesen wird die Zahl an der oberen Spitze."],
    ["d6", "W6", "Sechsseitiger Würfel mit Zahlen. Gegenüberliegende Seiten ergeben 7."],
    ["d8", "W8", "Achtseitiger Würfel. Gegenüberliegende Seiten ergeben 9."],
    ["d10", "W10", "Zehnseitiger Würfel mit 0 bis 9."],
    ["d10p", "W10 Zehner", "Zehnseitiger Würfel mit 00 bis 90 für Prozentwürfe."],
    ["d12", "W12", "Zwölfseitiger Würfel. Gegenüberliegende Seiten ergeben 13."],
    ["d20", "W20", "Zwanzigseitiger Würfel. Gegenüberliegende Seiten ergeben 21."],
    ["set7", "Würfelset mit 7 Würfeln", "W4, W6, W8, W10, Zehner-W10, W12 und W20 in einem Druck."],
  ] as const;
  for (const [kind, name, text] of dice) {
    for (const size of kind === "d4" || kind === "d6" ? [18, 24] : [22, 28]) {
      for (const palette of DICE_COLORS) {
        add(`wuerfel-${kind}-${size}mm-${palette.name}`, "Würfel", `${name} ${size} mm ${palette.name}`,
          `${text} Zahlen in zweiter Farbe oder vertieft.`, "Rollenspiel, Brettspiel, Geschenk", `${size} × ${size} × ${size} mm`,
          { gameFamily: "poly_dice", diceKind: kind, diceSizeMm: size, colors: palette.colors });
      }
    }
  }

  // 5. Accessories
  const table = "Spieltisch-Zubehör";
  for (const towerStyle of ["castle", "plain"] as const) {
    for (const die of [16, 20, 24]) {
      for (const { name, colors } of PIECE_COLORS.slice(0, 3)) {
        add(`wuerfelturm-${towerStyle}-${die}mm-${name}`, table, `Würfelturm ${towerStyle === "castle" ? "Burg" : "Schlicht"} für ${die}-mm-Würfel (${name})`,
          "Zwei Stufen und eine Rampe würfeln durch, die Schale fängt auf. Druckt ohne Stützen.", "Rollenspiel, Brettspielabend",
          `${die * 6} × ${die * 7} × ${die * 6} mm`, { gameFamily: "dice_tower", towerDiceMm: die, towerStyle, iconId: "shield_crest", colors });
      }
    }
  }
  for (const rackColumns of [1, 2, 3, 4]) {
    for (const chipsPerColumn of [10, 20, 25]) {
      add(`chip-staender-${rackColumns}x${chipsPerColumn}`, table, `Chip-Ständer für ${rackColumns * chipsPerColumn} Chips (${rackColumns} × ${chipsPerColumn})`,
        "Rinnen für stehende Chips. Durchmesser und Dicke passt du an deine Chips an.", "Pokerabend, Spielbank",
        `${rackColumns * 42} × ${chipsPerColumn * 4} × 19 mm`, { gameFamily: "chip_rack", rackColumns, chipsPerColumn, colors: ["#14532D", "#F8FAFC"] });
    }
  }
  for (const holderRows of [1, 2, 3]) {
    for (const holderLengthMm of [120, 160]) {
      for (const holderCurved of [true, false]) {
        add(`kartenhalter-${holderRows}-reihig-${holderLengthMm}mm-${holderCurved ? "gebogen" : "gerade"}`, table,
          `Kartenhalter ${holderRows === 1 ? "mit einer Reihe" : `mit ${holderRows} Reihen`}, ${holderLengthMm} mm ${holderCurved ? "gebogen" : "gerade"}`,
          "Hält das Kartenblatt aufrecht, gut für Kinderhände und für alle, denen das Halten schwerfällt.", "Kartenspiele, Familie, Senioren",
          `${holderLengthMm} × 40 × 21 mm`, { gameFamily: "card_holder", holderRows, holderLengthMm, holderCurved, colors: ["#7C3AED", "#F8FAFC"] });
      }
    }
  }
  const cards = [
    ["Poker", 63, 88], ["Bridge", 57, 89], ["Skat", 59, 91], ["Mini", 44, 67], ["Tarot", 70, 120],
  ] as const;
  for (const [format, cardWidthMm, cardHeightMm] of cards) {
    for (const cardCount of [32, 55, 80]) {
      add(`kartenbox-${format}-${cardCount}`, table, `Kartenbox ${format} für ${cardCount} Karten`,
        "Feste Box mit Steckdeckel und Griffmulde. Höhe und Breite kannst du an Kartenhüllen anpassen.", "Spielkarten, Sammelkarten, Reise",
        `${cardWidthMm * 2} × 25 × ${cardHeightMm} mm`,
        { gameFamily: "card_box", cardWidthMm, cardHeightMm, cardCount, valueText: format.toUpperCase(), colors: ["#1E3A8A", "#F8FAFC"] });
    }
  }

  // 6. Sorting inserts for common box sizes
  const boxes = [[100, 80], [120, 120], [150, 100], [170, 120], [170, 170]] as const;
  const grids = [[2, 1, ""], [2, 2, ""], [3, 2, "2:1:1"], [3, 3, ""], [4, 2, ""]] as const;
  for (const [w, d] of boxes) {
    for (const [cols, rows, columnRatio] of grids) {
      add(`sortiereinsatz-${w}x${d}-${cols}x${rows}`, "Sortiereinsätze", `Sortiereinsatz ${w} × ${d} mm mit ${cols * rows} Fächern`,
        "Fächer nach Maß, vorn abgerundet, damit sich kleine Teile leicht herausnehmen lassen. Große Einsätze lassen sich teilen.",
        "Brettspiel sortieren, Schublade", `${w} × ${d} × 35 mm`,
        { gameFamily: "box_insert", insertWidthMm: w, insertDepthMm: d, insertColumns: cols, insertRows: rows, columnRatio, colors: ["#475569", "#F8FAFC"] });
    }
  }
  return entries;
}
