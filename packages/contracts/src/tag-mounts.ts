/**
 * Fastenings of a key tag: lugs at the edge, screw holes and pockets on the back. They are ordinary layers with the
 * role "fastener", so they stay editable; `mount` remembers what they are and where they belong.
 */
import { MAX_TAG_LAYERS, TAG_BOUNDS, tagLayerLoops, type TagLayer, type TagPoint } from "./keychain-tags.js";
import { tagLayerFromMm, tagSocket } from "./tag-rear.js";
import { cordClip, ellipse, roundedBox, slot } from "./tag-shapes.js";

export type TagMountKind =
  | "ring" | "strap" | "webbing" | "double" | "screw" | "holes" | "cord3" | "cord4" | "cable" | "magnet8" | "magnet12" | "adhesive";
export type TagMountPlace =
  | "left" | "right" | "both" | "top" | "bottom" | "vertical" | "top-left" | "top-right" | "top-pair" | "bottom-left" | "bottom-right" | "bottom-pair" | "corners" | "cross";
export interface TagMount {
  kind: TagMountKind;
  place: TagMountPlace;
  /** Moved along the edge, 100 = a quarter of the way round. */
  slide?: number;
  /** Turned by up to 45 degrees. */
  turn?: number;
  /** Holes only: material between hole and edge, and a fixed distance between the middles of two opposite holes. */
  marginMm?: number;
  spacingMm?: number;
}

interface MountType {
  id: TagMountKind;
  label: string;
  /** Lug beside the body, hole through it or pocket in its back. */
  type: "lug" | "hole" | "pocket";
  hint: string;
  depth?: number;
  loops: TagPoint[][];
}
const lug = (w: number, h: number, ...holes: Array<readonly [x: number, y: number, w: number, h: number]>): TagPoint[][] =>
  [roundedBox(w, h, 2.4), ...holes.map(([x, y, dw, dh]) => slot(dw, dh).map(([px, py]): TagPoint => [px + x, py + y]))];
/** Clips open away from the body, which lies on the left of every lug. */
const clip = (diameter: number, scale = 1): TagPoint[][] => [cordClip(diameter).map(([x, y]): TagPoint => [(x + 1) * scale, y * scale])];

export const TAG_MOUNTS: readonly MountType[] = [
  { id: "ring", label: "Außenöse Ø 6 mm", type: "lug", hint: "Für einen Schlüsselring, außen am Anhänger.", loops: lug(14, 12, [1.5, 0, 6, 6]) },
  { id: "strap", label: "Bandschlaufe 10 × 3,5 mm", type: "lug", hint: "Für ein schmales Band, einen Kabelbinder oder Klettband.", loops: lug(12, 16, [0.8, 0, 3.5, 10]) },
  { id: "webbing", label: "Gurtsteg 16 × 4 mm", type: "lug", hint: "Für Gurte und Taschenriemen bis 15 mm Breite.", loops: lug(13, 23, [1, 0, 4, 16]) },
  { id: "double", label: "Zweilochlasche, je Ø 4 mm", type: "lug", hint: "Zum Annähen, Nieten oder für zwei Kabelbinder.", loops: lug(12, 17, [1, -3.6, 4, 4], [1, 3.6, 4, 4]) },
  { id: "screw", label: "Schraublasche Ø 4,3 mm (M4)", type: "lug", hint: "Lasche für eine Schraube M4.", loops: lug(13, 12, [1.3, 0, 4.3, 4.3]) },
  { id: "holes", label: "Schraubenbohrungen im Anhänger", type: "hole", hint: "Durchgangslöcher für Schrauben M2 bis M6.", loops: [ellipse(1.7, 1.7)] },
  { id: "cord3", label: "Klickclip für Paracord Ø 3 mm", type: "lug", hint: "Die Schnur rastet seitlich ein. Aus PETG oder TPU hält der Clip länger als aus PLA.", loops: clip(3) },
  { id: "cord4", label: "Klickclip für Paracord Ø 4 mm", type: "lug", hint: "Die Schnur rastet seitlich ein. Aus PETG oder TPU hält der Clip länger als aus PLA.", loops: clip(4) },
  { id: "cable", label: "Offener Kabelclip Ø 6 mm", type: "lug", hint: "Hält ein Ladekabel am Anhänger. Drucke zuerst eine Probe.", loops: clip(4, 1.5) },
  { id: "magnet8", label: "Magnettasche · Vorlage Ø 8 mm", type: "pocket", hint: "Runde Tasche auf der Rückseite für einen eingeklebten Magneten mit Ø 8 × 2 mm.", depth: 2.15, loops: [ellipse(4.15, 4.15)] },
  { id: "magnet12", label: "Magnettasche · Vorlage Ø 12 mm", type: "pocket", hint: "Runde Tasche auf der Rückseite für einen eingeklebten Magneten mit Ø 12 × 2 mm.", depth: 2.15, loops: [ellipse(6.15, 6.15)] },
  { id: "adhesive", label: "Klebepadtasche · Vorlage 16 × 10 mm", type: "pocket", hint: "Flache Tasche auf der Rückseite, in der ein Klebepad nicht verrutscht.", depth: 0.65, loops: [roundedBox(16.3, 10.3, 2)] },
];
export const tagMountType = (kind: TagMountKind) => TAG_MOUNTS.find((m) => m.id === kind)!;

type Side = "left" | "right" | "top" | "bottom";
const NORMALS: Record<Side, TagPoint> = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] };
/** Places with the points they consist of: a side of the body and how far from its middle, -1 to 1. */
export const TAG_MOUNT_PLACES: ReadonlyArray<{ id: TagMountPlace; label: string; points: ReadonlyArray<readonly [side: Side, offset: number]> }> = [
  { id: "left", label: "Links", points: [["left", 0]] },
  { id: "right", label: "Rechts", points: [["right", 0]] },
  { id: "both", label: "Links und rechts", points: [["left", 0], ["right", 0]] },
  { id: "top", label: "Oben", points: [["top", 0]] },
  { id: "bottom", label: "Unten", points: [["bottom", 0]] },
  { id: "vertical", label: "Oben und unten", points: [["top", 0], ["bottom", 0]] },
  { id: "top-left", label: "Oben links", points: [["top", -0.6]] },
  { id: "top-right", label: "Oben rechts", points: [["top", 0.6]] },
  { id: "top-pair", label: "Oben links und rechts", points: [["top", -0.6], ["top", 0.6]] },
  { id: "bottom-left", label: "Unten links", points: [["bottom", -0.6]] },
  { id: "bottom-right", label: "Unten rechts", points: [["bottom", 0.6]] },
  { id: "bottom-pair", label: "Unten links und rechts", points: [["bottom", -0.6], ["bottom", 0.6]] },
  { id: "corners", label: "Alle vier Ecken", points: [["top", -0.6], ["top", 0.6], ["bottom", -0.6], ["bottom", 0.6]] },
  { id: "cross", label: "Alle vier Seiten", points: [["left", 0], ["right", 0], ["top", 0], ["bottom", 0]] },
];
export const tagMountPlace = (id: TagMountPlace) => TAG_MOUNT_PLACES.find((p) => p.id === id)!;

/** Hole for a screw that passes through freely. */
export const TAG_SCREWS: ReadonlyArray<{ label: string; holeMm: number }> = [
  { label: "M2", holeMm: 2.4 }, { label: "M2,5", holeMm: 2.9 }, { label: "M3", holeMm: 3.4 }, { label: "M4", holeMm: 4.5 }, { label: "M5", holeMm: 5.5 }, { label: "M6", holeMm: 6.6 },
];
export const TAG_MOUNT_BOUNDS = {
  slide: { min: -100, max: 100, step: 1 },
  turn: { min: -45, max: 45, step: 5 },
  marginMm: { min: 1.2, max: 15, step: 0.1 },
  spacingMm: { min: 8, max: 100, step: 1 },
  holeMm: { min: 1.8, max: 12, step: 0.1 },
  pocketMm: { min: 3, max: 55, step: 0.1 },
  pocketDepthMm: { min: 0.3, max: 5, step: 0.05 },
} as const;
/** A little more than the width below which the generator warns about the material around a hole. */
export const TAG_HOLE_MARGIN = 2.6;
/** The tags taken over from the Keychain Forge do not say it; this is what they were made with. */
const OLD_HOLE_MARGIN = 2.4;

const round = (v: number) => Math.round(v * 10_000) / 10_000;

/** Reads the place of a fastening from stored or foreign data. */
export function normalizeTagMount(raw: unknown): TagMount | undefined {
  const v = raw as Partial<Record<keyof TagMount, unknown>> | null;
  if (typeof v !== "object" || v === null) return undefined;
  const kind = TAG_MOUNTS.find((m) => m.id === v.kind)?.id;
  const place = TAG_MOUNT_PLACES.find((p) => p.id === v.place)?.id;
  if (!kind || !place) return undefined;
  const number = (key: "slide" | "turn" | "marginMm" | "spacingMm") => {
    const n = v[key];
    const { min, max } = TAG_MOUNT_BOUNDS[key];
    return typeof n === "number" && Number.isFinite(n) && n !== 0 ? { [key]: round(Math.min(max, Math.max(min, n))) } : {};
  };
  return { kind, place, ...number("slide"), ...number("turn"), ...number("marginMm"), ...number("spacingMm") };
}

/* ---- Where a fastening sits ---- */

const areaOf = (loop: readonly TagPoint[]) => loop.reduce((sum, [x, y], i) => {
  const [nx, ny] = loop[(i + 1) % loop.length]!;
  return sum + x * ny - y * nx;
}, 0);
const outerLoop = (loops: readonly TagPoint[][]): TagPoint[] => {
  const outer = loops.reduce((best, loop) => (Math.abs(areaOf(loop)) > Math.abs(areaOf(best)) ? loop : best), [] as TagPoint[]);
  return areaOf(outer) < 0 ? [...outer].reverse() : outer;
};
const boxOf = (loop: readonly TagPoint[]) => loop.reduce(
  (b, [x, y]) => ({ x0: Math.min(b.x0, x), x1: Math.max(b.x1, x), y0: Math.min(b.y0, y), y1: Math.max(b.y1, y) }),
  { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
);

/** Point where a line through the body meets its side. */
function sidePoint(outline: readonly TagPoint[], side: Side, offset: number): TagPoint | null {
  const { x0, x1, y0, y1 } = boxOf(outline);
  const [nx, ny] = NORMALS[side];
  const [along, across] = nx ? [1, 0] as const : [0, 1] as const;
  const at = nx ? (y0 + y1 + (y1 - y0) * offset) / 2 : (x0 + x1 + (x1 - x0) * offset) / 2;
  const sign = nx || ny;
  let outer = -Infinity;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length]!;
    const [a, b] = [p[along], q[along]];
    if (at < Math.min(a, b) || at > Math.max(a, b)) return;
    const [c, d] = [p[across], q[across]];
    outer = Math.max(outer, a === b ? Math.max(sign * c, sign * d) : sign * (c + ((d - c) * (at - a)) / (b - a)));
  });
  if (!Number.isFinite(outer)) return null;
  return nx ? [outer * sign, at] : [at, outer * sign];
}

/** The point of the outline `slide` further round, with the direction that leads away from the body there. */
function edgePoint(outline: readonly TagPoint[], from: TagPoint, slide: number, reach = 0.6): { at: TagPoint; normal: TagPoint; corner: boolean } | null {
  const edges: Array<{ x: number; y: number; ux: number; uy: number; span: number; start: number }> = [];
  let [length, nearest, start] = [0, Infinity, 0];
  outline.forEach(([x, y], i) => {
    const [ex, ey] = outline[(i + 1) % outline.length]!;
    const span = Math.hypot(ex - x, ey - y);
    if (span < 1e-5) return;
    const [ux, uy] = [(ex - x) / span, (ey - y) / span];
    const along = Math.min(span, Math.max(0, (from[0] - x) * ux + (from[1] - y) * uy));
    const distance = Math.hypot(from[0] - x - along * ux, from[1] - y - along * uy);
    if (distance < nearest) [nearest, start] = [distance, length + along];
    edges.push({ x, y, ux, uy, span, start: length });
    length += span;
  });
  if (!length) return null;
  const wrap = (v: number) => ((v % length) + length) % length;
  const target = wrap(start + (slide * length) / 400);
  const sample = (v: number): TagPoint => {
    const s = wrap(v);
    const edge = edges.find((e) => s < e.start + e.span) ?? edges[edges.length - 1]!;
    return [edge.x + (s - edge.start) * edge.ux, edge.y + (s - edge.start) * edge.uy];
  };
  let [at, [dx, dy], corner] = [sample(target), [0, 0], false];
  edges.forEach((edge, i) => {
    const prior = edges[(i || edges.length) - 1]!;
    const gap = Math.abs(target - edge.start);
    if (!corner && Math.min(gap, length - gap) <= Math.min(0.8, prior.span * 0.35, edge.span * 0.35) && prior.ux * edge.ux + prior.uy * edge.uy < Math.SQRT1_2) {
      [at, dx, dy, corner] = [[edge.x, edge.y], prior.ux + edge.ux, prior.uy + edge.uy, true];
    }
  });
  if (!corner) {
    const [before, after] = [sample(target - reach), sample(target + reach)];
    [dx, dy] = [after[0] - before[0], after[1] - before[1]];
  }
  const size = Math.hypot(dx, dy);
  return size < 1e-5 ? null : { at, normal: [dy / size, -dx / size], corner };
}

/**
 * Where the `index`-th point of a fastening sits on a body with this outline in mm; null if the body has no such side.
 * On a `bumpy` outline, such as that of letters, a lug follows the rough direction instead of every curve.
 */
export function tagMountPose(loops: readonly TagPoint[][], layer: Pick<TagLayer, "w" | "h">, mount: TagMount, index: number, bumpy = false): { x: number; y: number; angle: number } | null {
  const outline = outerLoop(loops);
  if (outline.length < 3) return null;
  const { x0, x1, y0, y1 } = boxOf(outline);
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const { type } = tagMountType(mount.kind);
  if (type === "pocket") return { x: round(cx), y: round(cy), angle: 0 };
  const point = tagMountPlace(mount.place).points[index];
  if (!point) return null;
  const [side, offset] = point;
  const [nx, ny] = NORMALS[side];
  if (type === "hole" && mount.spacingMm) return { x: round(cx + (nx * mount.spacingMm) / 2), y: round(cy + (ny * mount.spacingMm) / 2), angle: 0 };
  const from = sidePoint(outline, side, offset);
  if (!from) return null;
  const slide = mount.slide ?? 0;
  const edge = (type === "lug" && !bumpy) || slide ? edgePoint(outline, from, slide, bumpy ? layer.h / 2 : undefined) : null;
  const [at, normal] = edge ? [edge.at, edge.normal] : [from, NORMALS[side]];
  if (type === "hole") {
    const inset = layer.w / 2 + (mount.marginMm ?? TAG_HOLE_MARGIN);
    return { x: round(at[0] - normal[0] * inset), y: round(at[1] - normal[1] * inset), angle: 0 };
  }
  const angle = (Math.atan2(normal[1], normal[0]) * 180) / Math.PI + (mount.turn ?? 0);
  const overlap = Math.min(edge?.corner ? 3.25 : 2.6, layer.w * 0.27, (nx ? x1 - x0 : y1 - y0) * 0.22);
  const a = (angle * Math.PI) / 180;
  return {
    x: round(at[0] + (Math.cos(a) * layer.w) / 2 - normal[0] * overlap),
    y: round(at[1] + (Math.sin(a) * layer.w) / 2 - normal[1] * overlap),
    angle: round(((angle % 360) + 360) % 360),
  };
}

/* ---- Fastenings of a tag ---- */

export const isTagMount = (l: TagLayer) => l.role === "fastener";
const isPocket = (kind: TagMountKind) => tagMountType(kind).type === "pocket";

/** Layer whose outline the fastenings sit on. */
const mountBase = (layers: readonly TagLayer[]) =>
  layers.find((l) => l.role === "base" && l.op === "add" && l.path && !l.hidden) ?? layers.find((l) => l.op === "add" && l.path && !l.hidden && !isTagMount(l));

/** Outlines of a layer in mm on the sheet. */
export function tagLayerOutline(l: TagLayer): TagPoint[][] {
  const a = (l.angle * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return tagLayerLoops(l).map((loop) => loop.map(([px, py]): TagPoint => {
    const [x, y] = [(px * l.w) / 2, (py * l.h) / 2];
    return [l.x + x * c - y * s, l.y + x * s + y * c];
  }));
}

/** All points of one kind of fastening. Several tags of the former Keychain Forge carry them without `mount`; it is added when their place is found. */
export interface TagMountState {
  kind: TagMountKind;
  /** Null when its layers were moved by hand or do not say where they belong. */
  place: TagMountPlace | null;
  layers: TagLayer[];
}

const kindOf = (l: TagLayer): TagMountKind | null => l.mount?.kind ?? TAG_MOUNTS.find((m) => l.name.startsWith(m.label))?.id ?? null;

export function tagMountState(layers: readonly TagLayer[], word = false): TagMountState | null {
  const found = layers.filter((l) => isTagMount(l) && !l.hidden);
  const kind = found.map(kindOf).find(Boolean);
  if (!kind) return null;
  const mounts = found.filter((l) => kindOf(l) === kind);
  const base = mountBase(layers);
  const outline = word || !base ? null : tagLayerOutline(base);
  const sitsAt = (place: TagMountPlace) => mounts.length === (isPocket(kind) ? 1 : tagMountPlace(place).points.length) && mounts.every((l, i) => {
    if (word) return l.mount?.place === place;
    const pose = outline && tagMountPose(outline, l, { marginMm: OLD_HOLE_MARGIN, ...l.mount, kind, place }, i);
    return Boolean(pose) && Math.hypot(pose!.x - l.x, pose!.y - l.y) < 0.02 && Math.abs(((pose!.angle - l.angle + 540) % 360) - 180) < 0.05;
  });
  const known = mounts[0]!.mount?.place;
  const place = known ? (sitsAt(known) ? known : null) : TAG_MOUNT_PLACES.find((p) => sitsAt(p.id))?.id ?? null;
  const margin = tagMountType(kind).type === "hole" ? { marginMm: OLD_HOLE_MARGIN } : {};
  return { kind, place, layers: place ? mounts.map((l) => (l.mount ? l : { ...l, mount: { kind, place, ...margin } })) : mounts };
}

export interface TagMountSettings {
  kind: TagMountKind;
  place?: TagMountPlace;
  /** Diameter of the holes, or size and depth of the pocket. */
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  marginMm?: number;
  spacingMm?: number;
  /** One value for each point of the place. */
  slides?: readonly number[];
  turns?: readonly number[];
}

const showEye = (layers: readonly TagLayer[], shown: boolean) => layers.map((l) => {
  if (l.role !== "bore") return l;
  const { hidden: _h, ...rest } = l;
  return shown ? rest : { ...rest, hidden: true };
});

/** A pocket and a socket for a part on the back would take each other's room. */
export const canUseTagMount = (layers: readonly TagLayer[], kind: TagMountKind) => !isPocket(kind) || !tagSocket(layers);

/**
 * Puts a fastening on the tag in place of the one it has, or takes it off. The ring opening makes room for it and comes
 * back when it is taken off. Null without a body or without room for the layers. On a tag whose shape follows a text,
 * the generator finds the places, because only it knows the outline.
 */
export function setTagMount(layers: readonly TagLayer[], settings: TagMountSettings | null, word = false): TagLayer[] | null {
  const old = tagMountState(layers, word);
  const rest = layers.filter((l) => !isTagMount(l));
  if (!settings) return showEye(rest, true);
  const base = mountBase(layers);
  if ((!base && !word) || !canUseTagMount(layers, settings.kind)) return null;
  const { kind, place = "left" } = settings;
  const { type, label, loops, depth = 0.8 } = tagMountType(kind);
  const count = type === "pocket" ? 1 : tagMountPlace(place).points.length;
  if (rest.length + count > MAX_TAG_LAYERS) return null;
  const outline = base && !word ? tagLayerOutline(base) : null;
  const size = { w: settings.widthMm, h: kind === "adhesive" ? settings.heightMm : settings.widthMm };
  const spacing = place === "both" || place === "vertical" ? settings.spacingMm : undefined;
  const made = Array.from({ length: count }, (_, i) => {
    const mount: TagMount = {
      kind, place,
      ...(type !== "pocket" && !spacing && settings.slides?.[i] ? { slide: settings.slides[i] } : {}),
      ...(type === "lug" && settings.turns?.[i] ? { turn: settings.turns[i] } : {}),
      ...(type === "hole" ? { marginMm: settings.marginMm ?? TAG_HOLE_MARGIN, ...(spacing ? { spacingMm: spacing } : {}) } : {}),
    };
    const layer = tagLayerFromMm(`mount-${i + 1}`, count > 1 ? `${label} ${i + 1}` : label, type === "lug" ? "add" : type === "hole" ? "cut" : "engrave", loops, {
      role: "fastener", fixed: true, mount,
      ...(type === "lug" ? { joint: true } : {}),
      ...(type === "pocket" ? { back: true, depth: settings.depthMm ?? depth } : {}),
    });
    if (type !== "lug") Object.assign(layer, { w: round(size.w ?? layer.w), h: round(size.h ?? layer.h) });
    return { ...layer, ...(outline ? tagMountPose(outline, layer, mount, i) : { x: 0, y: 0, angle: 0 }) };
  });
  // Choosing the first fastening closes the ring opening. Whoever opened it again keeps it
  const first = !old && rest.some((l) => l.role === "bore" && !l.hidden);
  const others = first ? showEye(rest, false) : rest;
  const used = new Set(others.map((l) => l.id));
  for (const l of made) for (let n = 2; used.has(l.id); n++) l.id = `${l.id.replace(/-x\d+$/, "")}-x${n}`;
  return [...others, ...made];
}

/** Puts fastenings back to the edge after the body was changed. Those that were moved by hand stay where they are. */
export function dockTagMounts(before: readonly TagLayer[], after: readonly TagLayer[]): TagLayer[] {
  const state = tagMountState(before);
  const base = mountBase(after);
  if (!state?.place || !base) return [...after];
  const outline = tagLayerOutline(base);
  const order = new Map(state.layers.map((l, i) => [l.id, i]));
  return after.map((l) => {
    const i = order.get(l.id);
    const mount = i === undefined ? undefined : state.layers[i]!.mount;
    const pose = mount && tagMountPose(outline, l, mount, i!);
    return pose ? { ...l, mount, ...pose } : l;
  });
}

/** Opens the ring opening again when the last fastening that had taken its place was deleted. */
export function freeTagEye(before: readonly TagLayer[], after: readonly TagLayer[]): TagLayer[] {
  const gone = before.some(isTagMount) && !after.some(isTagMount) && !after.some((l) => l.role === "bore" && !l.hidden);
  return gone ? showEye(after, true) : [...after];
}

/** Thickness a pocket on the back needs, including everything that is let into the front. */
export function tagMountThickness(layers: readonly TagLayer[], frontMm = 0): number {
  const pockets = layers.filter((l) => isTagMount(l) && l.back && l.op === "engrave" && !l.hidden);
  if (!pockets.length) return 0;
  const front = Math.max(frontMm, ...layers.filter((l) => !l.hidden && !l.back && (l.op === "inset" || l.op === "engrave")).map((l) => l.depth));
  return Math.min(TAG_BOUNDS.thicknessMm.max, Math.ceil((Math.max(...pockets.map((l) => l.depth)) + front + 0.4) * 5 - 1e-6) / 5);
}
