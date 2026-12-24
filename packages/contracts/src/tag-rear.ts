/**
 * Back of a key tag: a socket and the parts that fit into it. Both consist of ordinary layers, so they stay editable
 * and the generator treats them like everything else.
 */
import { MAX_TAG_LAYERS, TAG_BOUNDS, TAG_WORD_BOUNDS, encodeTagPath, flatTagLayers, tagLayerLoops, type TagLayer, type TagPoint, type TagWord } from "./keychain-tags.js";
import { FLAT_MARKING_DEPTH_MM } from "./platform-foundation.js";
import { tagMountThickness } from "./tag-mounts.js";
import { cordClip, ellipse, roundedBox, slot } from "./tag-shapes.js";

export type TagFastening = "glue" | "screw" | "press";
export const TAG_FASTENINGS: ReadonlyArray<{ id: TagFastening; label: string; minThicknessMm: number; hint: string }> = [
  { id: "glue", label: "Geklebt", minThicknessMm: 2.6, hint: "Der Zapfen zentriert das Teil, ein Tropfen Kleber hält es." },
  { id: "screw", label: "Verschraubt (2 × M3)", minThicknessMm: 4.8, hint: "Für zwei kurze M3-Einschmelzmuttern (Ø 4 mm, 3 mm lang) und zwei Linsenkopfschrauben M3 × 4." },
  { id: "press", label: "Gesteckt, ohne Werkzeug", minThicknessMm: 4.4, hint: "Zwei geschlitzte Zapfen federn in die Löcher. Drucke zuerst eine Probe und passe das Spiel an." },
];
export type RearModuleKind = "ties" | "webbing" | "cord" | "magnet" | "hanger";
export const REAR_MODULES: ReadonlyArray<{ id: RearModuleKind; label: string; description: string }> = [
  { id: "ties", label: "Kabelbinder", description: "Zwei 8 × 3,5 mm große Durchlässe für Kabelbinder. Die Beschriftung bleibt vorn sichtbar." },
  { id: "webbing", label: "Gurt oder Klettband", description: "Zwei 16 × 4 mm große Schlitze für Klettbänder oder schmale Gurte." },
  { id: "cord", label: "Clip für Kabel, Ø 4 mm", description: "Offener Clip am Rand für eine dünne Leitung oder eine Paracord-Schnur." },
  { id: "magnet", label: "Magnet, Ø 10 × 2 mm", description: "Tasche für einen eingeklebten Magneten mit Ø 10 × 2 mm." },
  { id: "hanger", label: "Aufhängen an der Wand", description: "Schlüsselloch für einen Schraubenkopf bis 7,5 mm und einen Schaft bis 4,3 mm." },
];
export const isRearModule = (v: unknown): v is RearModuleKind => REAR_MODULES.some((m) => m.id === v);

const SOCKET = { w: 18.4, h: 8.4, depth: 1.35 };
/** Distance of both bolts or pins from the middle. */
const OFFSET = 9.5;
const INSERT = { diameter: 4, depth: 4 };
const BOLT = { hole: 3.4, head: 6.1, headDepth: 1.8, plate: 3.4 };
const PIN = { diameter: 5.1, length: 3.4, gap: 1.3, holeDepth: 3.6 };
/** Height the tag needs for the pair of bolts or pins; without that the socket alone has to fit. */
const PAIR_HEIGHT = 27;
/** Width they need when they sit side by side, with the edges of the tag. */
const PAIR_WIDTH = 28.4;
export const PRESS_CLEARANCE = { min: -0.3, max: 0.3, step: 0.05, initial: -0.1 } as const;

const round = (v: number) => Math.round(v * 10_000) / 10_000;
const pair = (diameter: number) => [-OFFSET, OFFSET].map((y) => ellipse(diameter / 2, diameter / 2, y));

const boundsOf = (loops: TagPoint[][]) => {
  const [xs, ys] = [0, 1].map((k) => loops.flatMap((loop) => loop.map((p) => p[k]!)));
  return { x0: Math.min(...xs!), x1: Math.max(...xs!), y0: Math.min(...ys!), y1: Math.max(...ys!) };
};

/** A layer from outlines in mm. */
export function tagLayerFromMm(id: string, name: string, op: TagLayer["op"], loops: TagPoint[][], rest: Partial<TagLayer> = {}): TagLayer {
  const b = boundsOf(loops);
  const [w, h, x, y] = [b.x1 - b.x0, b.y1 - b.y0, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  return {
    id, name, op, path: encodeTagPath(loops.map((loop) => loop.map(([px, py]) => [((px - x) * 2) / w, ((py - y) * 2) / h]))),
    w: round(w), h: round(h), x: round(x), y: round(y), angle: 0, depth: 0.8, ...rest,
  };
}

/* ---- Socket in the tag ---- */

const SOCKET_ROLES = new Set(["module-socket", "module-insert", "module-press-hole"]);
export const isSocketLayer = (l: TagLayer) => SOCKET_ROLES.has(l.role ?? "");
export const tagSocket = (layers: readonly TagLayer[]) => layers.find((l) => l.role === "module-socket" && !l.hidden);

export function tagFastening(layers: readonly TagLayer[]): TagFastening | null {
  if (!tagSocket(layers)) return null;
  const has = (role: string) => layers.some((l) => l.role === role && !l.hidden);
  return has("module-insert") ? "screw" : has("module-press-hole") ? "press" : "glue";
}

/** Play between pin and hole; negative means the pin is squeezed. */
export function tagPressClearance(layers: readonly TagLayer[]): number {
  const hole = layers.find((l) => l.role === "module-press-hole");
  return hole ? Math.round((hole.w - PIN.diameter) * 100) / 100 : PRESS_CLEARANCE.initial;
}

export interface TagPlace { x: number; y: number; angle: number; w: number; h: number }
/** Middle and size of the body, in the direction it is turned. If its largest text runs along another side, that one counts. */
export function tagBasePlace(layers: readonly TagLayer[]): TagPlace | null {
  const base = layers.find((l) => l.role === "base" && l.op === "add" && l.path && !l.hidden) ?? layers.find((l) => l.op === "add" && l.path && !l.hidden);
  if (!base) return null;
  const b = boundsOf(tagLayerLoops(base).map((loop) => loop.map(([x, y]): TagPoint => [(x * base.w) / 2, (y * base.h) / 2])));
  const a = (base.angle * Math.PI) / 180;
  const [mx, my] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const text = layers.filter((l) => l.text?.trim() && !l.hidden && !l.back).reduce<TagLayer | null>((best, l) => (best && best.w * best.h >= l.w * l.h ? best : l), null);
  const quarters = text ? Math.round((text.angle - base.angle) / 90) : 0;
  const [along, up] = quarters % 2 ? [b.y1 - b.y0, b.x1 - b.x0] : [b.x1 - b.x0, b.y1 - b.y0];
  return {
    x: round(base.x + mx * Math.cos(a) - my * Math.sin(a)), y: round(base.y + mx * Math.sin(a) + my * Math.cos(a)),
    angle: base.angle + quarters * 90, w: along, h: up,
  };
}

/** Puts a socket into the back, changes it or takes it out. An existing one keeps its place. */
export function setTagSocket(layers: readonly TagLayer[], fastening: TagFastening | null, at: TagPlace, clearance: number = PRESS_CLEARANCE.initial): TagLayer[] {
  const rest = layers.filter((l) => !isSocketLayer(l));
  if (!fastening) return rest;
  const old = tagSocket(layers);
  // Bolts and pins sit one above the other; a tag that is too low for that gets them side by side
  const angleFor = (f: TagFastening | null) => at.angle + (f !== "glue" && at.h < PAIR_HEIGHT && at.w > at.h ? 90 : 0);
  // Still as it was put: another fastening may need the other direction
  const before = tagFastening(layers);
  const untouched = old && fastening !== before && Math.hypot(old.x - at.x, old.y - at.y) < 0.05 && Math.abs(old.angle - angleFor(before)) < 0.05;
  const pose = old && !untouched ? { x: old.x, y: old.y, angle: old.angle } : { x: at.x, y: at.y, angle: angleFor(fastening) };
  // One group, so the sheet moves all of it together
  const group = old?.group ?? Math.max(0, ...layers.map((l) => l.group ?? 0)) + 1;
  const common = { ...pose, group, back: true, fixed: true };
  const hole = PIN.diameter + Math.min(PRESS_CLEARANCE.max, Math.max(PRESS_CLEARANCE.min, clearance));
  return [
    ...rest,
    tagLayerFromMm("module-socket", "Aufnahme", "engrave", [slot(SOCKET.w, SOCKET.h)], { ...common, role: "module-socket", depth: SOCKET.depth }),
    ...(fastening === "screw" ? [tagLayerFromMm("module-insert", "Löcher für M3-Einsätze", "engrave", pair(INSERT.diameter), { ...common, role: "module-insert", depth: INSERT.depth })] : []),
    ...(fastening === "press" ? [tagLayerFromMm("module-press-hole", "Stecklöcher", "engrave", pair(hole), { ...common, role: "module-press-hole", depth: PIN.holeDepth })] : []),
  ];
}

/** Floor that has to stay above a pocket, and the pockets as circles: the slot as a row of them. */
const POCKETS: Record<string, { floor: number; circles: ReadonlyArray<readonly [x: number, y: number, r: number]> }> = {
  "module-socket": { floor: 0.4, circles: [-5, -2.5, 0, 2.5, 5].map((x) => [x, 0, SOCKET.h / 2] as const) },
  "module-insert": { floor: 0.8, circles: [-OFFSET, OFFSET].map((y) => [0, y, INSERT.diameter / 2] as const) },
  "module-press-hole": { floor: 0.8, circles: [-OFFSET, OFFSET].map((y) => [0, y, PIN.diameter / 2] as const) },
};

/** Thickness the tag needs for its socket, including everything that is let into the front above it; `frontMm` for lettering that is no layer. */
export function tagSocketThickness(layers: readonly TagLayer[], frontMm = 0): number {
  const fastening = tagFastening(layers);
  if (!fastening) return 0;
  const front = layers.filter((l) => !l.hidden && (l.op === "inset" || (l.op === "engrave" && !l.back))).map((l) => {
    const b = l.path ? boundsOf(tagLayerLoops(l)) : { x0: -1, x1: 1, y0: -1, y1: 1 };
    const a = (-l.angle * Math.PI) / 180;
    return { l, a, x0: (b.x0 * l.w) / 2, x1: (b.x1 * l.w) / 2, y0: (b.y0 * l.h) / 2, y1: (b.y1 * l.h) / 2 };
  });
  let needed = TAG_FASTENINGS.find((f) => f.id === fastening)!.minThicknessMm;
  for (const pocket of layers.filter((l) => isSocketLayer(l) && !l.hidden)) {
    const { floor, circles } = POCKETS[pocket.role!]!;
    if (frontMm) needed = Math.max(needed, pocket.depth + frontMm + floor);
    const t = (pocket.angle * Math.PI) / 180;
    for (const [cx, cy, r] of circles) {
      const [px, py] = [pocket.x + cx * Math.cos(t) - cy * Math.sin(t), pocket.y + cx * Math.sin(t) + cy * Math.cos(t)];
      for (const { l, a, x0, x1, y0, y1 } of front) {
        const [dx, dy] = [px - l.x, py - l.y];
        const [x, y] = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
        if (x > x0 - r && x < x1 + r && y > y0 - r && y < y1 + r) needed = Math.max(needed, pocket.depth + l.depth + floor);
      }
    }
  }
  return Math.min(TAG_BOUNDS.thicknessMm.max, Math.ceil(needed * 5 - 1e-6) / 5);
}

/** Share of the bed lettering may use, however large the bed is. */
const MAX_WORD_WIDTH = 180;
/**
 * Height the text of a "word" tag is printed in. The whole tag has to fit on the bed, with its margin, its eye and
 * the round ends of a capsule, so long texts get smaller. `aspect` is the width of the text divided by its height.
 */
export function tagWordHeight(w: TagWord, aspect: number, bedMm: number): number {
  const ends = w.base === "capsule" ? (w.underline ? 1.15 : 1) : 0;
  const around = 2 * w.marginMm + (w.eye === "left" ? (w.eyeMm / 2 + 2.7) * 1.65 : 0) + (w.underline ? 1.6 : 0);
  return Math.min(w.heightMm, Math.max(10, Math.min(MAX_WORD_WIDTH, bedMm) - around) / (aspect + ends));
}

function tagWordBody(word: TagWord, aspect: number, bedMm: number): { w: number; h: number } {
  const h = tagWordHeight(word, aspect, bedMm);
  return { w: h * (aspect + (word.base === "capsule" ? 1 : 0)) + 2 * word.marginMm, h: h + 2 * word.marginMm };
}

/** Lettering whose body follows the letters is too narrow for a socket: gives it a full back and enough height. */
export function fitWordToSocket(word: TagWord, fastening: TagFastening, aspect = 0, bedMm = MAX_WORD_WIDTH): TagWord {
  const roomy = ({ w, h }: { w: number; h: number }) =>
    fastening === "glue" ? h >= 11 && (!aspect || w >= 21) : (h >= 21 && (!aspect || w >= PAIR_WIDTH)) || (h >= PAIR_WIDTH && w >= 21);
  const fitted = { ...word, base: word.base === "contour" ? "capsule" as const : word.base };
  while (fitted.marginMm < TAG_WORD_BOUNDS.marginMm.max && !roomy(tagWordBody(fitted, aspect, bedMm))) {
    fitted.marginMm = Math.round(fitted.marginMm * 10 + 1) / 10;
  }
  return fitted;
}

export interface TagRearState { family: "word" | "design"; word: TagWord; layers: readonly TagLayer[]; thicknessMm: number; flatMarking?: true }
/** Whether the socket can still be added: a tag has room for a limited number of layers. */
export const canAddTagSocket = (layers: readonly TagLayer[], fastening: TagFastening) =>
  !hasTagPocket(layers) && layers.filter((l) => !isSocketLayer(l)).length + (fastening === "glue" ? 1 : 2) <= MAX_TAG_LAYERS;
/** A pocket for a magnet or an adhesive pad already takes the middle of the back. */
export const hasTagPocket = (layers: readonly TagLayer[]) => layers.some((l) => l.role === "fastener" && l.op === "engrave" && l.back && !l.hidden);

/**
 * Sets, changes or removes the socket and adjusts the tag to it. `text` is the size of the lettering as it was
 * calculated last. Returns null when there is no body or no room for it.
 */
export function applyTagSocket(tag: TagRearState, fastening: TagFastening | null, options: { clearanceMm?: number; text?: { w: number; h: number } | null; bedMm?: number } = {}): Pick<TagRearState, "word" | "thicknessMm"> & { layers: TagLayer[] } | null {
  const { clearanceMm = tagPressClearance(tag.layers), text, bedMm } = options;
  const { thicknessMm } = tag;
  if (!fastening) return { word: tag.word, thicknessMm, layers: tag.layers.filter((l) => !isSocketLayer(l)) };
  if (!canAddTagSocket(tag.layers, fastening)) return null;
  let { word } = tag;
  let place = tagBasePlace(tag.layers);
  if (tag.family === "word") {
    const line = word.underline && text ? Math.max(1.52, text.h * 0.125) : 0;
    const aspect = text && text.h > line ? text.w / (text.h - line) : 0;
    word = fitWordToSocket(word, fastening, aspect, bedMm);
    place = { x: 0, y: 0, angle: 0, ...tagWordBody(word, aspect || 2.5, bedMm ?? MAX_WORD_WIDTH) };
  }
  if (!place) return null;
  const layers = setTagSocket(tag.layers, fastening, place, clearanceMm);
  return { word, layers, thicknessMm: Math.max(thicknessMm, tag.flatMarking ? flatTagThickness({ family: tag.family, layers }) : tagSocketThickness(layers)) };
}

/** Thickness a tag without relief needs, so its motif and the pockets on its back do not meet. */
export function flatTagThickness(tag: Pick<TagRearState, "family" | "layers">): number {
  const layers = flatTagLayers(tag.layers);
  const lettering = tag.family === "word" ? FLAT_MARKING_DEPTH_MM : 0;
  return Math.max(tagSocketThickness(layers, lettering), tagMountThickness(layers, lettering));
}

/* ---- Part for the socket ---- */

export interface RearModuleModel { thicknessMm: number; bevelMm: number; layers: TagLayer[] }

/**
 * `spanMm` is the height of the tag the part sits behind; straps and loops have to look out beyond it. With `across`
 * bolts or pins sit side by side, for a tag that is wide and low.
 */
export function rearModuleModel(kind: RearModuleKind, fastening: TagFastening, spanMm: number, across = false): RearModuleModel {
  const fitted = fastening !== "glue" && !across;
  const span = Math.min(180, Math.max(fitted ? PAIR_HEIGHT : across ? 20 : 14, spanMm));
  const wings = kind === "ties" || kind === "webbing";
  // Height below the middle that carries the fastening
  const shoulder = fitted ? 28 : across ? 22 : 16;
  // The cap of the keyhole must not run into the head of the upper bolt
  const height = kind === "magnet" ? shoulder : wings ? span + 19 : Math.max(span * 0.5, kind === "hanger" && fitted ? 15 : 0) + (kind === "hanger" ? (fitted ? 29 : across ? 28 : 25) : fitted ? 21 : across ? 20 : 17);
  const middle = wings || kind === "magnet" ? 0 : (height - shoulder) / 2;
  const top = middle + height / 2;
  const part = (role: string) => ({ role: `module-${role}`, fixed: true });
  const seated = (loops: TagPoint[][]) => (across ? loops.map((loop) => loop.map(([x, y]): TagPoint => [-y, x])) : loops);
  const layers = [
    tagLayerFromMm("module-body", "Träger", "add", [roundedBox(across ? 28 : kind === "webbing" ? 26 : 23, height, 2.1, middle)], { role: "base", fixed: true }),
    tagLayerFromMm("module-key", "Zentrierzapfen", "relief", seated([slot(SOCKET.w - 0.4, SOCKET.h - 0.4)]), { ...part("key"), depth: SOCKET.depth - 0.18, material: 0 }),
  ];
  if (wings) {
    const [w, h] = kind === "ties" ? [8, 3.5] : [16, 4];
    for (const [id, y] of [["upper", height / 2 - 5], ["lower", 5 - height / 2]] as const) layers.push(tagLayerFromMm(id, "Banddurchlass", "cut", [slot(w, h, y)], part("pass")));
  }
  if (kind === "cord") layers.push(tagLayerFromMm("cord-clip", "Clip", "add", [cordClip(4).map(([x, y]): TagPoint => [-y, x + 6 + top - 2.2])], part("clip")));
  if (kind === "magnet") layers.push(tagLayerFromMm("magnet-pocket", "Tasche für den Magneten", "engrave", [ellipse(5.15, 5.15)], { ...part("magnet"), back: true, depth: 2.15 }));
  if (kind === "hanger") {
    const y = top - 9;
    layers.push(tagLayerFromMm("keyhole", "Schlüsselloch", "cut", [ellipse(3.8, 3.8, y - 2), roundedBox(4.4, 8, 2, y + 2)], { ...part("keyhole"), merge: true }));
  }
  if (fastening === "screw") {
    layers.push(
      tagLayerFromMm("module-screws", "Löcher für M3", "cut", seated(pair(BOLT.hole)), part("screw")),
      tagLayerFromMm("module-heads", "Senkungen für M3-Linsenköpfe", "engrave", seated(pair(BOLT.head)), { ...part("counterbore"), back: true, depth: BOLT.headDepth })
    );
  }
  if (fastening === "press") layers.push(...pressPinLayers(seated));
  return { thicknessMm: fastening === "screw" ? BOLT.plate : 3.8, bevelMm: 0.25, layers };
}

/** The two slotted pins of a part that is plugged in, each as two halves that spring together. */
function pressPinLayers(seated: (loops: TagPoint[][]) => TagPoint[][] = (loops) => loops): TagLayer[] {
  const arc = Math.acos(PIN.gap / PIN.diameter);
  const half = Array.from({ length: 25 }, (_, i): TagPoint => {
    const a = arc * (i / 12 - 1);
    return [(Math.cos(a) * PIN.diameter) / 2, (Math.sin(a) * PIN.diameter) / 2];
  });
  return [-OFFSET, OFFSET].flatMap((y, i) => [1, -1].map((side) =>
    tagLayerFromMm(`module-pin-${i * 2 + (side > 0 ? 1 : 2)}`, "Steckzapfen", "relief", seated([half.map(([px, py]): TagPoint => [side * px, y + side * py])]), {
      role: "module-pin", fixed: true, solid: "bevel", depth: PIN.length, material: 0,
    })));
}

/* ---- Fit test for parts that are plugged in ---- */

/** Play of the five hole pairs of the gauge, numbered 1 to 5: around the usual value, within the range that can be set. */
export const PRESS_GAUGE_CLEARANCES = [-0.3, -0.2, -0.1, 0, 0.1] as const;

/**
 * A bar with five numbered hole pairs and a small plug with the same pins as the parts for the back. Whichever pair the
 * plug holds in best gives the play to set, printed in the same material and settings as the tag.
 */
export function pressGaugeModels(): { gauge: RearModuleModel; plug: RearModuleModel } {
  const gauge = [
    tagLayerFromMm("gauge-body", "Passleiste", "add", [roundedBox(52, 29, 2)], { role: "base", fixed: true }),
    ...PRESS_GAUGE_CLEARANCES.flatMap((clearance, i): TagLayer[] => {
      const x = (2 - i) * 10;
      const holes = pair(PIN.diameter + clearance).map((loop) => loop.map(([px, py]): TagPoint => [px + x, py]));
      const play = `${clearance > 0 ? "+" : ""}${clearance.toFixed(1).replace(".", ",")} mm`;
      return [
        tagLayerFromMm(`gauge-holes-${i + 1}`, `Stecklöcher ${i + 1}, Spiel ${play}`, "engrave", holes, { role: "gauge-holes", fixed: true, back: true, depth: PIN.holeDepth }),
        { id: `gauge-number-${i + 1}`, name: `Nummer ${i + 1}`, op: "engrave", path: "", text: String(i + 1), fontId: "font-oswald", w: 4, h: 5, x, y: 0, angle: 0, depth: 0.4, fixed: true },
      ];
    }),
  ];
  const plug = [tagLayerFromMm("plug-body", "Griffplatte", "add", [roundedBox(12, 29, 2)], { role: "base", fixed: true }), ...pressPinLayers()];
  return {
    gauge: { thicknessMm: TAG_FASTENINGS.find((f) => f.id === "press")!.minThicknessMm, bevelMm: 0.25, layers: gauge },
    plug: { thicknessMm: 3.8, bevelMm: 0.25, layers: plug },
  };
}
