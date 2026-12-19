/** Coin holders and 3D bodies taken over from the former Keychain Forge. */
import { SLIDE_COINS, SLIDE_GRIPS, gadgetBody, type GadgetBodyKind, type SlideGrip } from "@funkonext/contracts";
import type { CuratedGadgetTemplate, Gadgets3dParameters } from "./gadgets-3d.js";

const CATEGORY = "3D-Körper & Gadgets";

/** Name, coin, holder colour, coin colour, symbol, grip, play at the sides and above. */
const SLIDES: ReadonlyArray<[string, "eur_1" | "eur_2", string, string, string, SlideGrip, number, number]> = [
  ["Bernstein", "eur_1", "#513B2B", "#ECAA51", "crown", "light", 0.29, 0.35],
  ["Lagune", "eur_1", "#1D3856", "#56C8A8", "sailboat", "standard", 0.28, 0.35],
  ["Mohn", "eur_2", "#2B3B40", "#F56673", "heart", "standard", 0.33, 0.4],
  ["Nachtstern", "eur_2", "#282C56", "#F0D15D", "star", "firm", 0.38, 0.42],
  ["Morgentau", "eur_1", "#275146", "#CEE98C", "leaf_herb", "light", 0.27, 0.3],
  ["Eisblau", "eur_2", "#344262", "#D4E9FF", "snowflake", "standard", 0.32, 0.36],
  ["Kupferspur", "eur_1", "#404D52", "#E39257", "bolt", "firm", 0.39, 0.4],
  ["Kreide", "eur_2", "#455164", "#E7D7BD", "diamond_crest", "light", 0.35, 0.38],
  ["Wiesenwind", "eur_1", "#384C2D", "#CAD879", "butterfly", "standard", 0.28, 0.34],
  ["Magenta", "eur_2", "#50446F", "#FF92BD", "flower", "firm", 0.41, 0.46],
  ["Graphit", "eur_1", "#393C46", "#BECFE5", "shield_crest", "standard", 0.31, 0.38],
  ["Aprikose", "eur_2", "#60403C", "#FAC08D", "sun", "light", 0.28, 0.35],
];

const GROUPS = {
  play: ["Polyeder & Kreisel", "Spieltisch, Schreibtisch, Geschenk"],
  help: ["Praktische Helfer", "Einkauf, Werkstatt, Ordnung"],
  mini: ["Miniaturen", "Schlüssel, Regal, Geschenk"],
  sport: ["Sport & Pokale", "Verein, Training, Siegerehrung"],
} as const;

/** Body, group, three colours, what is special about it. */
const BODIES: ReadonlyArray<[GadgetBodyKind, keyof typeof GROUPS, [string, string, string], string]> = [
  ["spinning_top", "play", ["#1E3A8A", "#F59E0B", "#FEF3C7"], "Dreht sich auf der Spitze. Zum Spielen ohne Öse drucken."],
  ["grid_cube", "play", ["#111827", "#EF4444", "#3B82F6"], "Würfel mit neun Feldern je Seite und farbigen Kanten. Reines Schaustück, die Felder sind fest."],
  ["octahedron", "play", ["#312E81", "#818CF8", "#F8FAFC"], "Doppelpyramide aus acht Dreiecken mit farbigem Band."],
  ["dodecahedron", "play", ["#064E3B", "#34D399", "#ECFDF5"], "Körper aus zwölf Fünfecken mit farbigem Band."],
  ["icosahedron", "play", ["#4C1D95", "#C084FC", "#FAF5FF"], "Körper aus zwanzig Dreiecken mit farbigem Band."],
  ["bit_driver", "help", ["#1E293B", "#F59E0B", "#E2E8F0"], "Griffiger Knauf mit Sechskant-Aufnahme für ¼-Zoll-Bits. Für leichte Schrauben von Hand."],
  ["cart_key", "help", ["#1D4ED8", "#93C5FD", "#F8FAFC"], "Chip in der Größe einer 1-Euro-Münze mit festem Griff. Passt, wo der Griff vor dem Münzschlitz Platz hat."],
  ["bag_handle", "help", ["#0F766E", "#134E4A", "#CCFBF1"], "Breiter Griff für dünne Taschenhenkel, damit sie nicht in die Hand schneiden."],
  ["cable_spool", "help", ["#334155", "#38BDF8", "#F8FAFC"], "Kleine Spule für Ohrhörer und Ladekabel mit Kerbe für das Kabelende."],
  ["fidget_gear", "help", ["#1E293B", "#F97316", "#FED7AA"], "Zahnrad mit 14 Zähnen und Mulde für den Daumen."],
  ["knurled_capsule", "help", ["#27272A", "#EAB308", "#3F3F46"], "Griffiger Zylinder mit Rillen, als Anhänger oder Zuggriff. Innen massiv."],
  ["rocket", "mini", ["#F8FAFC", "#DC2626", "#1E293B"], "Rakete mit drei Flossen und Bullauge."],
  ["lighthouse", "mini", ["#F8FAFC", "#B91C1C", "#FACC15"], "Leuchtturm mit farbigem Ring und Laterne."],
  ["camera", "mini", ["#1F2937", "#D1D5DB", "#F59E0B"], "Kamera im alten Stil mit Objektiv und Sucher."],
  ["race_car", "mini", ["#DC2626", "#111827", "#38BDF8"], "Rennwagen mit Heckflügel, die Räder sind fest."],
  ["gamepad", "mini", ["#312E81", "#6366F1", "#F8FAFC"], "Controller mit Steuerkreuz, Tasten und zwei Sticks."],
  ["brilliant", "mini", ["#0284C7", "#7DD3FC", "#E0F2FE"], "Edelstein mit zwölf Facetten ringsum."],
  ["heart", "mini", ["#BE123C", "#FB7185", "#FFE4E6"], "Dickes Herz mit gestuftem Rand."],
  ["crown", "mini", ["#B45309", "#F59E0B", "#FEF08A"], "Krone mit sechs Zacken und Kugeln, innen offen."],
  ["cactus", "mini", ["#15803D", "#C2410C", "#F43F5E"], "Kaktus mit Blüte im Topf."],
  ["cat", "mini", ["#1E293B", "#F8FAFC", "#F472B6"], "Sitzende Katze mit eingerolltem Schwanz."],
  ["soccer_ball", "sport", ["#F8FAFC", "#F8FAFC", "#111827"], "Ball aus 12 Fünfecken und 20 Sechsecken, steht auf einer Fläche."],
  ["trophy", "sport", ["#D97706", "#1F2937", "#FDE047"], "Pokal mit zwei Henkeln auf dunklem Sockel."],
  ["dumbbell", "sport", ["#1E293B", "#94A3B8", "#EF4444"], "Hantel mit sechseckigen Gewichten."],
  ["kettlebell", "sport", ["#111827", "#EF4444", "#F8FAFC"], "Kugelhantel mit farbigem Griff."],
  ["knight_helmet", "mini", ["#475569", "#F59E0B", "#DC2626"], "Topfhelm mit Sehschlitz und Kamm."],
  ["podium", "sport", ["#1E3A8A", "#93C5FD", "#FACC15"], "Siegerpodest mit drei Stufen."],
  ["weight_plate", "sport", ["#18181B", "#D4D4D8", "#DC2626"], "Scheibe mit Griffrand und Bohrung."],
  ["star_award", "sport", ["#1E293B", "#475569", "#FACC15"], "Stern auf einem Sockel, als kleiner Preis."],
];
/** Outer sizes of the printed parts in mm. */
const SIZES: Record<string, string> = {
  bernstein: "66,2 × 28,2 × 5,8", lagune: "66,7 × 28,2 × 5,8", mohn: "72,1 × 30,8 × 5,7",
  nachtstern: "71,3 × 30,9 × 5,7", morgentau: "66,7 × 28,2 × 5,7", eisblau: "72,1 × 30,8 × 5,6",
  kupferspur: "66,4 × 28,4 × 5,8", kreide: "71,7 × 30,9 × 5,7", wiesenwind: "67,1 × 28,2 × 5,8",
  magenta: "71,4 × 31 × 5,7", graphit: "66,7 × 28,3 × 5,8", aprikose: "72 × 30,7 × 5,6",
  spinning_top: "29 × 28,9 × 31,9", grid_cube: "22,8 × 20 × 23,3", octahedron: "28,5 × 28,5 × 22,7",
  dodecahedron: "24 × 25,2 × 23,5", icosahedron: "22,1 × 23,8 × 21,7", bit_driver: "29,9 × 29 × 28,8",
  cart_key: "47,9 × 32 × 13", bag_handle: "95,5 × 26 × 14,2", cable_spool: "32,3 × 32 × 21,3",
  fidget_gear: "36,7 × 36 × 11,8", knurled_capsule: "20 × 20 × 35,1", rocket: "20,4 × 23,5 × 39,8",
  lighthouse: "22 × 22 × 40,3", camera: "42 × 28,6 × 17,5", race_car: "48,3 × 21,8 × 16",
  gamepad: "47 × 33,3 × 13,7", brilliant: "23,6 × 23,6 × 16,5", heart: "30,8 × 28,2 × 14,4",
  crown: "32,5 × 31 × 20,3", cactus: "23,2 × 21 × 37,1", cat: "21,8 × 18 × 34,4",
  soccer_ball: "24,9 × 24,5 × 26", trophy: "32,7 × 22,4 × 34,7", dumbbell: "38 × 20,4 × 17,7",
  kettlebell: "21,6 × 21,4 × 31,1", knight_helmet: "24,8 × 24,2 × 31,3", podium: "36 × 15,3 × 22,1",
  weight_plate: "34,5 × 32 × 9,5", star_award: "21,9 × 19 × 36,3",
};

export function takenOverGadgetTemplates(base: Gadgets3dParameters): CuratedGadgetTemplate[] {
  const common = { category: CATEGORY, publishToPublicCatalog: false };
  const slides = SLIDES.map(([name, coinId, holderHex, bodyHex, iconId, slideGrip, side, above], i): CuratedGadgetTemplate => {
    const coin = SLIDE_COINS.find((c) => c.id === coinId)!;
    const id = name.toLowerCase();
    const ringMm = 5 + (i % 3) * 0.45;
    return {
      ...common,
      templateId: `g3d-slide-${id}`, slug: `gadget-chip-schiebehalter-${id}`,
      title: `Einkaufschip mit Schiebehalter „${name}“ (${coin.label})`,
      summary: `Der Chip rastet zwischen zwei federnden Schienen ein und lässt sich vorn mit dem Daumen herausschieben. Haltekraft: ${SLIDE_GRIPS[slideGrip].label.toLowerCase()}. Auch eine echte Münze (${coin.label}) passt hinein.`,
      useCase: "Einkaufswagen, Spind, Schlüsselbund", subcategory: "Einkaufswagen-Chips",
      approximateDimensionsMm: `${SIZES[id]} mm (2 Teile)`,
      parameters: {
        ...base, gadgetFamily: "coin_slide", coinDiameterMm: coin.diameterMm, coinThicknessMm: coin.thicknessMm,
        coinSideClearanceMm: side, coinTopClearanceMm: above, slideGrip, ringMm, ringLengthMm: ringMm, iconId,
        materials: { bodyHex, accentHex: holderHex, holderHex, detailHex: base.materials.detailHex },
      },
    };
  });
  const bodies = BODIES.map(([kind, group, [bodyHex, accentHex, detailHex], summary]): CuratedGadgetTemplate => {
    const { label, fixedSize, printHint } = gadgetBody(kind);
    const id = kind.replace(/_/g, "-");
    return {
      ...common,
      templateId: `g3d-body-${id}`, slug: `gadget-3d-${id}`, title: `${label} als 3D-Anhänger`,
      summary: `${summary} ${printHint ? `${printHint} ` : ""}${fixedSize ? "Mit oder ohne Öse, in fester Größe." : "Mit oder ohne Öse, in der Größe von 50 bis 220 % verstellbar, soweit das Druckbett reicht."}`,
      useCase: GROUPS[group][1], subcategory: GROUPS[group][0], approximateDimensionsMm: `${SIZES[kind]} mm`,
      parameters: {
        ...base, gadgetFamily: "body", carryMode: "fixed_ring", bodyKind: kind, ringMm: 4.6, ringLengthMm: 4.6,
        materials: { bodyHex, accentHex, detailHex, holderHex: base.materials.holderHex },
      },
    };
  });
  return [...slides, ...bodies];
}
