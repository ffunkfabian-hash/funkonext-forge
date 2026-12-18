/**
 * Back of a key tag: a socket and the parts that fit into it. Both consist of ordinary layers, so they stay editable
 * and the generator treats them like everything else.
 */
import { TAG_WORD_BOUNDS, encodeTagPath, tagLayerLoops, type TagLayer, type TagPoint, type TagWord } from "./keychain-tags.js";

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
export const PRESS_CLEARANCE = { min: -0.3, max: 0.3, step: 0.05, initial: -0.1 } as const;

const round = (v: number) => Math.round(v * 10_000) / 10_000;
const ellipse = (rx: number, ry: number, y = 0, steps = 64): TagPoint[] =>
  Array.from({ length: steps }, (_, i) => [rx * Math.cos((i * 2 * Math.PI) / steps), y + ry * Math.sin((i * 2 * Math.PI) / steps)]);
const roundedBox = (w: number, h: number, radius: number, y = 0): TagPoint[] => {
  const r = Math.min(radius, w / 2, h / 2);
  return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], corner) =>
    Array.from({ length: 13 }, (_, i): TagPoint => {
      const a = ((corner + i / 12) * Math.PI) / 2;
      return [sx * (w / 2 - r) + r * Math.cos(a), y + sy * (h / 2 - r) + r * Math.sin(a)];
    }));
};
const slot = (w: number, h: number, y = 0) => roundedBox(w, h, Math.min(w, h) / 2, y);
const pair = (diameter: number) => [-OFFSET, OFFSET].map((y) => ellipse(diameter / 2, diameter / 2, y));

const boundsOf = (loops: TagPoint[][]) => {
  const [xs, ys] = [0, 1].map((k) => loops.flatMap((loop) => loop.map((p) => p[k]!)));
  return { x0: Math.min(...xs!), x1: Math.max(...xs!), y0: Math.min(...ys!), y1: Math.max(...ys!) };
};

/** A layer from outlines in mm. */
function layer(id: string, name: string, op: TagLayer["op"], loops: TagPoint[][], rest: Partial<TagLayer> = {}): TagLayer {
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
/** Middle and size of the body, in the direction it is turned. */
export function tagBasePlace(layers: readonly TagLayer[]): TagPlace | null {
  const base = layers.find((l) => l.role === "base" && l.op === "add" && l.path && !l.hidden) ?? layers.find((l) => l.op === "add" && l.path && !l.hidden);
  if (!base) return null;
  const b = boundsOf(tagLayerLoops(base).map((loop) => loop.map(([x, y]): TagPoint => [(x * base.w) / 2, (y * base.h) / 2])));
  const a = (base.angle * Math.PI) / 180;
  const [mx, my] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  return {
    x: round(base.x + mx * Math.cos(a) - my * Math.sin(a)), y: round(base.y + mx * Math.sin(a) + my * Math.cos(a)),
    angle: base.angle, w: b.x1 - b.x0, h: b.y1 - b.y0,
  };
}

/** Puts a socket into the back, changes it or takes it out. An existing one keeps its place. */
export function setTagSocket(layers: readonly TagLayer[], fastening: TagFastening | null, at: TagPlace, clearance: number = PRESS_CLEARANCE.initial): TagLayer[] {
  const rest = layers.filter((l) => !isSocketLayer(l));
  if (!fastening) return rest;
  const old = tagSocket(layers);
  // Bolts and pins sit one above the other; a tag that is too low for that gets them side by side
  const turned = fastening !== "glue" && at.h < PAIR_HEIGHT && at.w >= PAIR_HEIGHT;
  const pose = old ? { x: old.x, y: old.y, angle: old.angle } : { x: at.x, y: at.y, angle: at.angle + (turned ? 90 : 0) };
  // One group, so the sheet moves all of it together
  const group = old?.group ?? Math.max(0, ...layers.map((l) => l.group ?? 0)) + 1;
  const common = { ...pose, group, back: true, fixed: true };
  const hole = PIN.diameter + Math.min(PRESS_CLEARANCE.max, Math.max(PRESS_CLEARANCE.min, clearance));
  return [
    ...rest,
    layer("module-socket", "Aufnahme", "engrave", [slot(SOCKET.w, SOCKET.h)], { ...common, role: "module-socket", depth: SOCKET.depth }),
    ...(fastening === "screw" ? [layer("module-insert", "Löcher für M3-Einsätze", "engrave", pair(INSERT.diameter), { ...common, role: "module-insert", depth: INSERT.depth })] : []),
    ...(fastening === "press" ? [layer("module-press-hole", "Stecklöcher", "engrave", pair(hole), { ...common, role: "module-press-hole", depth: PIN.holeDepth })] : []),
  ];
}

/** Lettering whose body follows the letters is too narrow for a socket: gives it a full back and enough height. */
export function fitWordToSocket(word: TagWord, fastening: TagFastening): TagWord {
  const height = fastening === "glue" ? 11 : 21;
  const marginMm = Math.min(TAG_WORD_BOUNDS.marginMm.max, Math.max(word.marginMm, Math.ceil((height - word.heightMm) * 5) / 10));
  return { ...word, base: word.base === "contour" ? "capsule" : word.base, marginMm };
}

/* ---- Part for the socket ---- */

/** Clip for a round cord of 4 mm, open to the top; `foot` is where it starts. */
function cordClip(foot: number): TagPoint[] {
  const [back, tip, chamber, throat] = [6, 4, 2.24, 1.56];
  const height = chamber + 1.85;
  const inside = Math.asin(throat / chamber);
  const arc = (rx: number, ry: number, from: number, to: number) =>
    Array.from({ length: 48 }, (_, i): TagPoint => {
      const a = from + ((to - from) * i) / 47;
      return [rx * Math.cos(a), ry * Math.sin(a)];
    });
  const outline: TagPoint[] = [
    [tip, throat + 0.55], [tip, throat + 1.75], ...arc(back, height, Math.PI / 2, 1.5 * Math.PI),
    [tip, -throat - 1.75], [tip, -throat - 0.55], ...arc(chamber, chamber, -inside, -2 * Math.PI + inside),
  ];
  return outline.map(([x, y]) => [-y, x + back + foot]);
}

export interface RearModuleModel { thicknessMm: number; bevelMm: number; layers: TagLayer[] }

/** `spanMm` is the height of the tag the part sits behind; straps and loops have to look out beyond it. */
export function rearModuleModel(kind: RearModuleKind, fastening: TagFastening, spanMm: number): RearModuleModel {
  const fitted = fastening !== "glue";
  const span = Math.min(180, Math.max(fitted ? PAIR_HEIGHT : 14, spanMm));
  const wings = kind === "ties" || kind === "webbing";
  // Height below the middle that carries the fastening
  const shoulder = fitted ? 28 : 16;
  // The cap of the keyhole must not run into the head of the upper bolt
  const height = kind === "magnet" ? shoulder : wings ? span + 19 : Math.max(span * 0.5, kind === "hanger" && fitted ? 15 : 0) + (kind === "hanger" ? (fitted ? 29 : 25) : fitted ? 21 : 17);
  const middle = wings || kind === "magnet" ? 0 : (height - shoulder) / 2;
  const top = middle + height / 2;
  const part = (role: string) => ({ role: `module-${role}`, fixed: true });
  const layers = [
    layer("module-body", "Träger", "add", [roundedBox(kind === "webbing" ? 26 : 23, height, 2.1, middle)], { role: "base", fixed: true }),
    layer("module-key", "Zentrierzapfen", "relief", [slot(SOCKET.w - 0.4, SOCKET.h - 0.4)], { ...part("key"), depth: SOCKET.depth - 0.18, material: 0 }),
  ];
  if (wings) {
    const [w, h] = kind === "ties" ? [8, 3.5] : [16, 4];
    for (const [id, y] of [["upper", height / 2 - 5], ["lower", 5 - height / 2]] as const) layers.push(layer(id, "Banddurchlass", "cut", [slot(w, h, y)], part("pass")));
  }
  if (kind === "cord") layers.push(layer("cord-clip", "Clip", "add", [cordClip(top - 2.2)], part("clip")));
  if (kind === "magnet") layers.push(layer("magnet-pocket", "Tasche für den Magneten", "engrave", [ellipse(5.15, 5.15)], { ...part("magnet"), back: true, depth: 2.15 }));
  if (kind === "hanger") {
    const y = top - 9;
    layers.push(layer("keyhole", "Schlüsselloch", "cut", [ellipse(3.8, 3.8, y - 2), roundedBox(4.4, 8, 2, y + 2)], { ...part("keyhole"), merge: true }));
  }
  if (fastening === "screw") {
    layers.push(
      layer("module-screws", "Löcher für M3", "cut", pair(BOLT.hole), part("screw")),
      layer("module-heads", "Senkungen für M3-Linsenköpfe", "engrave", pair(BOLT.head), { ...part("counterbore"), back: true, depth: BOLT.headDepth })
    );
  }
  if (fastening === "press") {
    const arc = Math.acos(PIN.gap / PIN.diameter);
    const half = Array.from({ length: 25 }, (_, i): TagPoint => {
      const a = arc * (i / 12 - 1);
      return [(Math.cos(a) * PIN.diameter) / 2, (Math.sin(a) * PIN.diameter) / 2];
    });
    [-OFFSET, OFFSET].forEach((y, i) => {
      for (const side of [1, -1]) {
        layers.push(layer(`module-pin-${i * 2 + (side > 0 ? 1 : 2)}`, "Steckzapfen", "relief", [half.map(([px, py]) => [side * px, y + side * py])], {
          ...part("pin"), solid: "bevel", depth: PIN.length, material: 0,
        }));
      }
    });
  }
  return { thicknessMm: fastening === "screw" ? BOLT.plate : 3.8, bevelMm: 0.25, layers };
}
