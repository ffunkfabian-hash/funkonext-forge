import { CURATED_VECTOR_ICONS } from "./vector-icons.js";

/**
 * Ready-made shapes of the design window, drawn for the Forge. Each one fills a box of 100 × 100 units with y upwards
 * and is stretched to the size it is placed at; `ratio` is its natural width : height.
 * Several loops form one shape with an even-odd fill, so inner loops are openings.
 */
export type ShapePoint = [number, number];
export type ShapeCategory = "Grundformen" | "Pfeile" | "Sterne & Banner" | "Sprechblasen" | "Zeichen" | "Technik" | "Symbole";

export interface LibraryShape {
  id: string;
  label: string;
  category: ShapeCategory;
  ratio: number;
  loops: ShapePoint[][];
}

const TAU = Math.PI * 2;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Points of a circular arc; angles in degrees, counter-clockwise from the right. */
function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps = Math.max(2, Math.ceil(Math.abs(to - from) / 9))): ShapePoint[] {
  return Array.from({ length: steps + 1 }, (_, i): ShapePoint => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
}
const ring = (cx: number, cy: number, r: number, steps = 40): ShapePoint[] => arc(cx, cy, r, r, 0, 360, steps).slice(0, -1);
const polygon = (n: number, startDeg = 90): ShapePoint[] =>
  Array.from({ length: n }, (_, i): ShapePoint => {
    const a = (startDeg * Math.PI) / 180 + (i * TAU) / n;
    return [Math.cos(a), Math.sin(a)];
  });
const star = (n: number, inner: number): ShapePoint[] =>
  Array.from({ length: n * 2 }, (_, i): ShapePoint => {
    const a = Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? inner : 1;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
const rect = (x0: number, y0: number, x1: number, y1: number): ShapePoint[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const rounded = (x0: number, y0: number, x1: number, y1: number, r: number): ShapePoint[] => [
  ...arc(x1 - r, y0 + r, r, r, -90, 0),
  ...arc(x1 - r, y1 - r, r, r, 0, 90),
  ...arc(x0 + r, y1 - r, r, r, 90, 180),
  ...arc(x0 + r, y0 + r, r, r, 180, 270),
];
/** Teeth as trapezoids between root and tip circle. */
const gear = (teeth: number, root: number): ShapePoint[] =>
  Array.from({ length: teeth }, (_, i) => {
    const p = 360 / teeth;
    const at = (deg: number, r: number): ShapePoint => {
      const a = ((90 + i * p + deg) * Math.PI) / 180;
      return [r * Math.cos(a), r * Math.sin(a)];
    };
    return [at(-p * 0.3, root), at(-p * 0.17, 1), at(p * 0.17, 1), at(p * 0.3, root)];
  }).flat();
const turn = (loop: ShapePoint[], deg: number): ShapePoint[] => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return loop.map(([x, y]): ShapePoint => [x * c - y * s, x * s + y * c]);
};
/** A wavy edge from x = 0 to 100. */
const wave = (y: number, height: number, reverse = false): ShapePoint[] => {
  const pts = Array.from({ length: 25 }, (_, i): ShapePoint => [(i * 100) / 24, y + height * Math.sin((i / 24) * TAU)]);
  return reverse ? pts.reverse() : pts;
};
const cloud = (cx: number, cy: number, rx: number, ry: number): ShapePoint[] =>
  Array.from({ length: 96 }, (_, i): ShapePoint => {
    const t = (i / 96) * TAU;
    const bump = 0.86 + 0.14 * Math.abs(Math.sin(t * 4.5 + 0.4 * Math.sin(t)));
    return [cx + rx * bump * Math.cos(t), cy + ry * bump * Math.sin(t)];
  });

/** Scales the loops to the 100 × 100 box and keeps their natural ratio. */
function shape(id: string, label: string, category: ShapeCategory, ...loops: ShapePoint[][]): LibraryShape {
  const all = loops.flat();
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  return {
    id, label, category,
    ratio: Math.round((w / h) * 1000) / 1000,
    loops: loops.map((l) => l.map(([x, y]): ShapePoint => [r2(((x - x0) / w) * 100), r2(((y - y0) / h) * 100)])),
  };
}

const arrow = (shaft: number, head: number, length: number): ShapePoint[] => [
  [0, -shaft], [length - head, -shaft], [length - head, -head], [length, 0], [length - head, head], [length - head, shaft], [0, shaft],
];
const doubleArrow: ShapePoint[] = [[0, 0], [28, -28], [28, -13], [72, -13], [72, -28], [100, 0], [72, 28], [72, 13], [28, 13], [28, 28]];

const BASICS: LibraryShape[] = [
  shape("rect", "Rechteck", "Grundformen", rect(0, 0, 150, 100)),
  shape("square", "Quadrat", "Grundformen", rect(0, 0, 1, 1)),
  shape("rounded", "Abgerundetes Rechteck", "Grundformen", rounded(0, 0, 150, 100, 20)),
  shape("pill", "Pillenform", "Grundformen", rounded(0, 0, 200, 80, 40)),
  shape("cut-corners", "Ecken abgeschrägt", "Grundformen", [[18, 0], [132, 0], [150, 18], [150, 82], [132, 100], [18, 100], [0, 82], [0, 18]]),
  shape("circle", "Kreis", "Grundformen", ring(0, 0, 1, 56)),
  shape("ellipse", "Ellipse", "Grundformen", arc(0, 0, 1.5, 1, 0, 360, 56).slice(0, -1)),
  shape("triangle", "Dreieck", "Grundformen", [[0, 0], [100, 0], [50, 86.6]]),
  shape("triangle-right", "Rechtwinkliges Dreieck", "Grundformen", [[0, 0], [100, 0], [0, 100]]),
  shape("diamond", "Raute", "Grundformen", polygon(4)),
  shape("parallelogram", "Parallelogramm", "Grundformen", [[0, 0], [115, 0], [150, 100], [35, 100]]),
  shape("trapezoid", "Trapez", "Grundformen", [[0, 0], [150, 0], [115, 100], [35, 100]]),
  shape("pentagon", "Fünfeck", "Grundformen", polygon(5)),
  shape("hexagon", "Sechseck", "Grundformen", polygon(6, 0)),
  shape("octagon", "Achteck", "Grundformen", polygon(8, 22.5)),
  shape("ring", "Ring", "Grundformen", ring(0, 0, 1, 56), ring(0, 0, 0.7, 48)),
  shape("frame", "Rahmen", "Grundformen", rect(0, 0, 150, 100), rect(14, 14, 136, 86)),
  shape("half-circle", "Halbkreis", "Grundformen", arc(0, 0, 1, 1, 0, 180)),
  shape("quarter-circle", "Viertelkreis", "Grundformen", [[0, 0], ...arc(0, 0, 1, 1, 0, 90)]),
  shape("pie", "Kreis mit Ausschnitt", "Grundformen", [[0, 0], ...arc(0, 0, 1, 1, 90, 360)]),
  shape("arch", "Bogen", "Grundformen", [...arc(0, 0, 1, 1, 0, 180), ...arc(0, 0, 0.62, 0.62, 180, 0)]),
  shape("egg", "Ei", "Grundformen", Array.from({ length: 56 }, (_, i): ShapePoint => { const t = (i / 56) * TAU; return [Math.cos(t) * (1 - 0.16 * Math.sin(t)), 1.28 * Math.sin(t)]; })),
  shape("drop", "Tropfen", "Grundformen", [[0, 2.1], ...arc(0, 0, 1, 1, 152, 388)]),
  shape("cross", "Kreuz", "Grundformen", [[33, 0], [67, 0], [67, 33], [100, 33], [100, 67], [67, 67], [67, 100], [33, 100], [33, 67], [0, 67], [0, 33], [33, 33]]),
  shape("cloud", "Wolke", "Grundformen", cloud(0, 0, 1.5, 1)),
  shape("wave", "Welle", "Grundformen", [...wave(0, 9), ...wave(60, 9, true)]),
  shape("shield", "Wappenschild", "Grundformen", [[0, 100], [0, 45], [8, 25], [25, 9], [45, 0], [65, 9], [82, 25], [90, 45], [90, 100], [45, 108]]),
];

const ARROWS: LibraryShape[] = [
  shape("arrow-right", "Pfeil nach rechts", "Pfeile", arrow(15, 34, 110)),
  shape("arrow-left", "Pfeil nach links", "Pfeile", turn(arrow(15, 34, 110), 180)),
  shape("arrow-up", "Pfeil nach oben", "Pfeile", turn(arrow(15, 34, 110), 90)),
  shape("arrow-down", "Pfeil nach unten", "Pfeile", turn(arrow(15, 34, 110), -90)),
  shape("arrow-both", "Pfeil links und rechts", "Pfeile", doubleArrow),
  shape("arrow-vertical", "Pfeil hoch und runter", "Pfeile", turn(doubleArrow, 90)),
  shape("arrow-turn", "Pfeil abbiegen", "Pfeile", [[0, 0], [22, 0], [22, 49], [62, 49], [62, 32], [100, 60], [62, 88], [62, 71], [0, 71]]),
  shape("arrow-uturn", "Pfeil wenden", "Pfeile", [[0, 0], [22, 0], [22, 60], ...arc(44, 60, 22, 22, 180, 0), [66, 42], [49, 42], [77, 8], [105, 42], [88, 42], [88, 60], ...arc(44, 60, 44, 44, 0, 180)]),
  shape("arrow-circle", "Kreispfeil", "Pfeile", [...arc(0, 0, 1, 1, 60, 350), ...arc(0, 0, 0.66, 0.66, 350, 60), [0.2, 0.36], [0.95, 0.42], [0.66, 1.13]]),
  shape("chevron", "Winkel", "Pfeile", [[0, 0], [45, 0], [80, 50], [45, 100], [0, 100], [35, 50]]),
  shape("pointer", "Wegweiser", "Pfeile", [[0, 0], [120, 0], [165, 50], [120, 100], [0, 100]]),
  shape("arrow-notched", "Pfeil mit Kerbe", "Pfeile", [[0, -18], [62, -18], [62, -40], [110, 0], [62, 40], [62, 18], [0, 18], [18, 0]]),
];

const STARS: LibraryShape[] = [
  shape("star-4", "Stern, 4 Zacken", "Sterne & Banner", star(4, 0.4)),
  shape("star-5", "Stern, 5 Zacken", "Sterne & Banner", star(5, 0.42)),
  shape("star-6", "Stern, 6 Zacken", "Sterne & Banner", star(6, 0.58)),
  shape("star-8", "Stern, 8 Zacken", "Sterne & Banner", star(8, 0.7)),
  shape("badge", "Siegel", "Sterne & Banner", star(20, 0.88)),
  shape("burst", "Explosion", "Sterne & Banner", Array.from({ length: 28 }, (_, i): ShapePoint => { const a = (i / 28) * TAU; const r = i % 2 ? 0.62 : 0.84 + 0.16 * Math.sin(i * 2.4); return [1.3 * r * Math.cos(a), r * Math.sin(a)]; })),
  shape("ribbon", "Banner", "Sterne & Banner", [[0, 18], [38, 18], [38, 0], [162, 0], [162, 18], [200, 18], [184, 42], [200, 66], [150, 66], [150, 48], [50, 48], [50, 66], [0, 66], [16, 42]]),
  shape("banner-wave", "Wehendes Banner", "Sterne & Banner", [...wave(0, 12), ...wave(46, 12, true)]),
  shape("pennant", "Wimpel", "Sterne & Banner", [[0, 0], [130, 45], [0, 90]]),
  shape("flag-swallow", "Fahne mit Kerbe", "Sterne & Banner", [[0, 0], [150, 0], [122, 42], [150, 84], [0, 84]]),
  shape("ticket", "Eintrittskarte", "Sterne & Banner", [[0, 0], [180, 0], ...arc(180, 45, 14, 14, 270, 90), [180, 90], [0, 90], ...arc(0, 45, 14, 14, 90, -90)]),
];

const BUBBLES: LibraryShape[] = [
  shape("speech-rect", "Sprechblase eckig", "Sprechblasen", [[0, 30], [25, 30], [22, 0], [58, 30], [150, 30], [150, 120], [0, 120]]),
  shape("speech-round", "Sprechblase rund", "Sprechblasen", [...arc(80, 70, 80, 52, -112, 232, 48), [14, -6]]),
  shape("speech-rounded", "Sprechblase abgerundet", "Sprechblasen", [[24, 0], [62, 30], ...arc(132, 48, 18, 18, -90, 0), ...arc(132, 102, 18, 18, 0, 90), ...arc(18, 102, 18, 18, 90, 180), ...arc(18, 48, 18, 18, 180, 270), [30, 30]]),
  shape("thought", "Gedankenblase", "Sprechblasen", cloud(80, 75, 80, 52), ring(30, 12, 10, 20), ring(10, -8, 5.5, 16)),
  shape("label-arrow", "Hinweis mit Pfeil", "Sprechblasen", [[0, 34], [58, 34], [58, 22], [44, 22], [70, 0], [96, 22], [82, 22], [82, 34], [140, 34], [140, 110], [0, 110]]),
];

const SIGNS: LibraryShape[] = [
  shape("plus", "Plus", "Zeichen", [[38, 0], [62, 0], [62, 38], [100, 38], [100, 62], [62, 62], [62, 100], [38, 100], [38, 62], [0, 62], [0, 38], [38, 38]]),
  shape("minus", "Minus", "Zeichen", rect(0, 0, 100, 24)),
  shape("times", "Mal", "Zeichen", turn([[-12, -60], [12, -60], [12, -12], [60, -12], [60, 12], [12, 12], [12, 60], [-12, 60], [-12, 12], [-60, 12], [-60, -12], [-12, -12]], 45)),
  shape("divide", "Geteilt", "Zeichen", rect(0, 38, 100, 60), ring(50, 84, 13, 24), ring(50, 14, 13, 24)),
  shape("equal", "Gleich", "Zeichen", rect(0, 0, 100, 22), rect(0, 42, 100, 64)),
  shape("not-equal", "Ungleich", "Zeichen", [[0, 18], [30, 18], [19, -4], [37, -12], [52, 18], [100, 18], [100, 38], [62, 38], [73, 60], [100, 60], [100, 80], [83, 80], [94, 102], [76, 110], [61, 80], [0, 80], [0, 60], [51, 60], [40, 38], [0, 38]]),
  shape("check", "Haken", "Zeichen", [[0, 38], [14, 52], [36, 30], [86, 84], [100, 70], [36, 0]]),
  shape("exclamation", "Ausrufezeichen", "Zeichen", [[8, 34], [26, 34], [34, 110], [0, 110]], ring(17, 12, 13, 28)),
  shape("heart", "Herz", "Zeichen", Array.from({ length: 60 }, (_, i): ShapePoint => { const t = (i / 60) * TAU; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; })),
  shape("bolt", "Blitz", "Zeichen", [[38, 0], [100, 62], [60, 62], [84, 110], [34, 110], [8, 48], [48, 48]]),
  shape("moon", "Mond", "Zeichen", [...arc(0, 0, 1, 1, 60, 300), ...arc(0.42, 0, 0.87, 0.87, 264, 96)]),
  shape("sun", "Sonne", "Zeichen", ring(0, 0, 0.52, 40), ...Array.from({ length: 8 }, (_, i) => turn([[0.66, -0.1], [1, 0], [0.66, 0.1]], i * 45))),
  shape("no", "Verboten", "Zeichen", ring(0, 0, 1, 56), turn([...arc(0, 0, 0.76, 0.76, 10, 170, 20)], 45), turn([...arc(0, 0, 0.76, 0.76, 190, 350, 20)], 45)),
  shape("brace", "Geschweifte Klammer", "Zeichen", [[40, 0], [24, 3], [17, 14], [17, 38], [13, 47], [0, 53], [0, 57], [13, 63], [17, 72], [17, 96], [24, 107], [40, 110], [40, 99], [33, 97], [29, 90], [29, 70], [25, 60], [15, 55], [25, 50], [29, 40], [29, 20], [33, 13], [40, 11]]),
];

const TECHNICAL: LibraryShape[] = [
  shape("slot", "Langloch", "Technik", rounded(0, 0, 260, 70, 35)),
  shape("washer", "Scheibe mit Bohrung", "Technik", ring(0, 0, 1, 56), ring(0, 0, 0.38, 40)),
  shape("gear-8", "Zahnrad, 8 Zähne", "Technik", gear(8, 0.76), ring(0, 0, 0.3, 32)),
  shape("gear-16", "Zahnrad, 16 Zähne", "Technik", gear(16, 0.84), ring(0, 0, 0.3, 32)),
  shape("nut", "Mutter", "Technik", polygon(6, 0), ring(0, 0, 0.52, 40)),
  shape("flange", "Platte mit 4 Löchern", "Technik", rounded(0, 0, 100, 100, 12), ...[[16, 16], [84, 16], [84, 84], [16, 84]].map(([x, y]) => ring(x!, y!, 6.5, 24))),
  shape("bolt-circle", "Lochkreis, 6 Löcher", "Technik", ring(0, 0, 1, 56), ...Array.from({ length: 6 }, (_, i) => ring(0.72 * Math.cos((i * TAU) / 6), 0.72 * Math.sin((i * TAU) / 6), 0.11, 20))),
  shape("angle", "Winkelprofil", "Technik", [[0, 0], [100, 0], [100, 20], [20, 20], [20, 100], [0, 100]]),
  shape("u-profile", "U-Profil", "Technik", [[0, 0], [100, 0], [100, 80], [82, 80], [82, 18], [18, 18], [18, 80], [0, 80]]),
  shape("t-profile", "T-Profil", "Technik", [[40, 0], [60, 0], [60, 62], [100, 62], [100, 82], [0, 82], [0, 62], [40, 62]]),
  shape("keyhole", "Schlüsselloch-Aufhängung", "Technik", [...arc(0, 0, 10, 10, 122, 418, 36), [5.3, 26], ...arc(0, 26, 5.3, 5.3, 0, 180), [-5.3, 26]]),
  shape("tag", "Anhänger mit Loch", "Technik", [[22, 0], [150, 0], [150, 70], [22, 70], [0, 48], [0, 22]], ring(20, 35, 7, 24)),
];

/** Icons are drawn between -1 and 1; the library stretches every shape to its own box. */
const REPLACED_ICONS = new Set(["heart", "star", "moon", "bolt", "no_entry_hobby", "anchor", "music_note"]); // Shapes or characters above look better
const ICONS: LibraryShape[] = CURATED_VECTOR_ICONS.filter((icon) => !REPLACED_ICONS.has(icon.id)).map((icon) => shape(`icon-${icon.id}`, icon.labelDe, "Symbole", ...icon.polygons));

export const SHAPE_LIBRARY: readonly LibraryShape[] = [...BASICS, ...ARROWS, ...STARS, ...BUBBLES, ...SIGNS, ...TECHNICAL, ...ICONS];
export const SHAPE_CATEGORIES: readonly ShapeCategory[] = ["Grundformen", "Pfeile", "Sterne & Banner", "Sprechblasen", "Zeichen", "Technik", "Symbole"];

const byId = new Map(SHAPE_LIBRARY.map((s) => [s.id, s]));
export const libraryShape = (id: string): LibraryShape | null => byId.get(id) ?? null;

/** Shapes that are one closed piece without openings and can therefore be the outline of a sign. */
export const OUTLINE_SHAPES: readonly LibraryShape[] = SHAPE_LIBRARY.filter((s) => s.loops.length === 1 && !["minus", "brace", "angle", "u-profile", "t-profile", "keyhole", "check", "arch"].includes(s.id));

/** Characters that are awkward to type; every one is drawn by the bundled default font. */
export const SPECIAL_CHARACTERS: ReadonlyArray<{ label: string; characters: string }> = [
  { label: "Häufig", characters: "♥♡★☆✓✗✔✘☺☹☎✉✂✎☀☁☂❄☕⚑⚓⚙⚠" },
  { label: "Pfeile", characters: "←→↑↓↔↕↖↗↘↙⇐⇒⇑⇓⇔↺↻➔➜➤" },
  { label: "Rechnen", characters: "±×÷=≠≈≤≥∞√∑π°%‰½¼¾²³µΩ" },
  { label: "Spiele", characters: "♠♣♥♦♔♕♖♗♘♙♚♛♜♝♞♟⚀⚁⚂⚃⚄⚅" },
  { label: "Musik und Sterne", characters: "♩♪♫♬♭♮♯☽☾♈♉♊♋♌♍♎♏♐♑♒♓" },
  { label: "Schrift", characters: "€£¥§©®™•…–—„“«»¿¡№" },
];
