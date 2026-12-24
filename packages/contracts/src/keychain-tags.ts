/**
 * Key tags built from layers: outlines that are added, cut, inlaid, engraved or raised.
 * Editor and generator share this file, so the sheet shows exactly the outlines that are printed.
 */
import { drawingOutline } from "./game-objects.js";
import type { TagEdge } from "./tag-edges.js";
import { normalizeTagMount, type TagMount } from "./tag-mounts.js";
import { FLAT_MARKING_DEPTH_MM, normalizeHex, type MaterialId, type PrinterProfileId } from "./platform-foundation.js";

export type TagPoint = [number, number];
/** What a layer does with its outline. */
export type TagOperation = "add" | "cut" | "intersect" | "region" | "inset" | "engrave" | "relief";
export const TAG_OPERATIONS: readonly TagOperation[] = ["add", "cut", "intersect", "region", "inset", "engrave", "relief"];
export type TagBodyProfile = "flat" | "pillow" | "faceted" | "dome" | "stepped" | "chamfer";
export const TAG_BODY_PROFILES: ReadonlyArray<{ id: TagBodyProfile; label: string }> = [
  { id: "flat", label: "Flach" },
  { id: "chamfer", label: "Breite Fase" },
  { id: "pillow", label: "Kissen" },
  { id: "dome", label: "Kuppel" },
  { id: "faceted", label: "Kristall" },
  { id: "stepped", label: "Stufen" },
];
export type TagSolidProfile = "flat" | "dome" | "point" | "bevel" | "crystal" | "tiered" | "pinched" | "twist";
export const TAG_SOLID_PROFILES: readonly TagSolidProfile[] = ["flat", "dome", "point", "bevel", "crystal", "tiered", "pinched", "twist"];

export interface TagLayer {
  id: string;
  name: string;
  op: TagOperation;
  /** "base", "bore" (ring opening), "fastener", "module-…" or free; only known roles change the model. */
  role?: string;
  /**
   * Outlines in a box from -1 to 1, as whole ten-thousandths: "x,y x,y x,y|x,y …". Text keeps thousands of templates
   * small in memory and in stored projects.
   */
  path?: string;
  /** The points of `path` are joined by curves instead of straight lines. */
  smooth?: boolean;
  /** Outlines are joined instead of being filled even-odd. */
  merge?: boolean;
  /** Text of this layer. It is set in `fontId` and fitted into the box; with a `path` the outlines are used as they are. */
  text?: string;
  fontId?: string;
  /** Content of a QR code that fills the box. */
  qr?: string;
  w: number;
  h: number;
  x: number;
  y: number;
  angle: number;
  /** Depth of inlays and engravings, height of reliefs. */
  depth: number;
  /** Which of the three colours. */
  material?: 0 | 1 | 2;
  /** Own colour instead of one of the three. */
  color?: string;
  /** Colour of the dark squares of a QR code. */
  ink?: string;
  /** Engraved from the back. */
  back?: boolean;
  /** Raised body instead of a flat relief. */
  solid?: TagSolidProfile;
  /** Keeps its size when the tag is scaled, e.g. a ruler or a screw hole. */
  fixed?: boolean;
  /** Rounds the corners where a lug meets the body. */
  joint?: boolean;
  hidden?: boolean;
  group?: number;
  /** Place of a fastening, see tag-mounts.ts. */
  mount?: TagMount;
}

export type TagWordBase = "contour" | "capsule" | "plate";
export type TagEyeSide = "left" | "top" | "none";
/** A tag whose shape follows a text. */
export interface TagWord {
  text: string;
  fontId: string;
  heightMm: number;
  base: TagWordBase;
  marginMm: number;
  border: boolean;
  underline: boolean;
  strike: boolean;
  eye: TagEyeSide;
  eyeMm: number;
}

export interface KeychainTagParameters {
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  family: "word" | "design";
  name: string;
  thicknessMm: number;
  bevelMm: number;
  bodyProfile: TagBodyProfile;
  /** Free ring around every opening without any decoration. */
  eyeClearanceMm: number;
  /** Everything raised lies level with the surface instead, in its own colour. */
  flatMarking?: true;
  /** Body, areas, motif. */
  colors: [string, string, string];
  word: TagWord;
  /** In a "word" tag these lie on top of the text. */
  layers: TagLayer[];
  /** Edges with a radius or a chamfer of their own, on top of `bevelMm`. */
  edges: TagEdge[];
  /** Part for the socket in the back (see tag-rear.ts), printed beside the tag. */
  rearModule: "none" | "ties" | "webbing" | "cord" | "magnet" | "hanger";
}

export const TAG_BOUNDS = {
  thicknessMm: { min: 1.2, max: 16, step: 0.2 },
  bevelMm: { min: 0, max: 1.2, step: 0.1 },
  eyeClearanceMm: { min: 0, max: 8, step: 0.5 },
} as const;
export const TAG_WORD_BOUNDS = {
  heightMm: { min: 6, max: 40, step: 0.5 },
  marginMm: { min: 1.4, max: 8, step: 0.1 },
  eyeMm: { min: 3, max: 15, step: 0.5 },
} as const;
export const TAG_DEPTH_BOUNDS = { min: 0.2, max: 5, step: 0.1 } as const;
export const MAX_TAG_LAYERS = 60;
export const MAX_TAG_TEXT = 40;
export const MAX_TAG_QR = 400;
export const MAX_LAYER_POINTS = 8000;
export const MAX_LAYER_LOOPS = 600;
export const MAX_TAG_TOTAL_POINTS = 24_000;
const SCALE = 10_000;

export function decodeTagPath(path: string): TagPoint[][] {
  return path.split("|").map((loop) =>
    loop.split(" ").map((pair): TagPoint => {
      const comma = pair.indexOf(",");
      return [Number(pair.slice(0, comma)) / SCALE, Number(pair.slice(comma + 1)) / SCALE];
    })
  );
}

/** Outlines of a layer as they are printed, in its box from -1 to 1. */
export const tagLayerLoops = (layer: Pick<TagLayer, "path" | "smooth">): TagPoint[][] =>
  decodeTagPath(layer.path ?? "").map((points) => drawingOutline({ points, smooth: layer.smooth === true }));

/** Points that become equal by rounding are dropped, and so are outlines that enclose nothing. */
export function encodeTagPath(loops: ReadonlyArray<ReadonlyArray<readonly [number, number]>>): string {
  return loops
    .map((loop) => {
      const pairs = loop.map(([x, y]) => `${Math.round(x * SCALE) || 0},${Math.round(y * SCALE) || 0}`);
      return pairs.filter((p, i) => p !== pairs[(i || pairs.length) - 1]);
    })
    .filter((pairs) => pairs.length >= 3)
    .map((pairs) => pairs.join(" "))
    .join("|");
}

/** Outline of a circle or, stretched, of an ellipse. */
export const tagCirclePath = () =>
  encodeTagPath([Array.from({ length: 56 }, (_, i): TagPoint => [Math.cos((i * Math.PI) / 28), Math.sin((i * Math.PI) / 28)])]);

/** Number of points, or 0 if the text is not a usable outline. */
export function tagPathPoints(path: string): number {
  if (path.length > MAX_LAYER_POINTS * 14) return 0;
  const loops = path.split("|");
  if (loops.length > MAX_LAYER_LOOPS) return 0;
  let points = 0;
  for (const loop of loops) {
    const pairs = loop.split(" ");
    if (pairs.length < 3 || !pairs.every((p) => /^-?\d{1,5},-?\d{1,5}$/.test(p))) return 0;
    points += pairs.length;
  }
  return points <= MAX_LAYER_POINTS ? points : 0;
}

/** Raised as decoration. Pins and keys of a module are raised too, but they have to fit into a socket. */
export const isTagRelief = (layer: TagLayer) => layer.op === "relief" && !layer.role?.startsWith("module-");

/** The layers as they are built without relief: what was raised lies level with the front (see `flatMarking`). */
export function flatTagLayers(layers: readonly TagLayer[]): TagLayer[] {
  return layers.map((l) => (isTagRelief(l) ? { ...l, op: "inset", depth: FLAT_MARKING_DEPTH_MM } : l));
}

/** Layers that were set in a font can be changed by typing. */
export const isTagText = (layer: TagLayer) => typeof layer.text === "string";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const number = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.round(Math.min(max, Math.max(min, n)) * 10_000) / 10_000;
};
/** Cutting may split an emoji in two; the half that is left is no valid character. */
const shorten = (v: string, max: number) => v.slice(0, max).replace(/\p{Surrogate}/gu, "");
/** A code has to lie on the front in one piece. */
const QR_OPERATIONS: readonly TagOperation[] = ["inset", "relief", "region"];
const FONT_ID = /^[a-z0-9-]{1,60}$/;
// eslint-disable-next-line no-control-regex
const line = (v: unknown, max: number) => (typeof v === "string" ? shorten(v.replace(/[\u0000-\u001f\u007f]+/g, " "), max) : "");
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Reads layers from stored or foreign data. Whatever is not usable is left out. */
export function normalizeTagLayers(raw: unknown): TagLayer[] {
  if (!Array.isArray(raw)) return [];
  const layers: TagLayer[] = [];
  const ids = new Set<string>();
  let total = 0;
  for (const entry of raw) {
    if (layers.length >= MAX_TAG_LAYERS || !isRecord(entry) || !TAG_OPERATIONS.includes(entry.op as TagOperation)) continue;
    const path = typeof entry.path === "string" ? entry.path : "";
    const points = path ? tagPathPoints(path) : 0;
    const text = typeof entry.text === "string" ? line(entry.text, MAX_TAG_TEXT) : undefined;
    const qr = typeof entry.qr === "string" ? shorten(entry.qr, MAX_TAG_QR) : undefined;
    if (!points && text === undefined && qr === undefined) continue;
    total += points;
    if (total > MAX_TAG_TOTAL_POINTS) break;
    let id = typeof entry.id === "string" && /^[\w-]{1,40}$/.test(entry.id) ? entry.id : `layer-${layers.length + 1}`;
    for (let n = 2; ids.has(id); n++) id = `${id.replace(/-\d+$/, "").slice(0, 34)}-${n}`;
    ids.add(id);
    const role = line(entry.role, 24);
    const mount = role === "fastener" ? normalizeTagMount(entry.mount) : undefined;
    const material = [0, 1, 2].includes(entry.material as number) ? (entry.material as 0 | 1 | 2) : undefined;
    const color = typeof entry.color === "string" ? normalizeHex(entry.color, "") : "";
    const ink = typeof entry.ink === "string" ? normalizeHex(entry.ink, "") : "";
    layers.push({
      id,
      name: line(entry.name, 60).trim() || "Form",
      op: qr !== undefined ? oneOf(entry.op, QR_OPERATIONS, "inset") : (entry.op as TagOperation),
      ...(role ? { role } : {}),
      ...(points ? { path } : {}),
      ...(points && entry.smooth === true ? { smooth: true } : {}),
      ...(entry.merge === true ? { merge: true } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(typeof entry.fontId === "string" && FONT_ID.test(entry.fontId) ? { fontId: entry.fontId } : {}),
      ...(qr !== undefined ? { qr } : {}),
      w: number(entry.w, 10, 0.15, 200),
      h: number(entry.h, 10, 0.15, 200),
      x: number(entry.x, 0, -150, 150),
      y: number(entry.y, 0, -150, 150),
      angle: number(entry.angle, 0, -360, 360),
      depth: number(entry.depth, 0.8, TAG_DEPTH_BOUNDS.min, TAG_DEPTH_BOUNDS.max),
      ...(material !== undefined ? { material } : {}),
      ...(color ? { color } : {}),
      ...(ink ? { ink } : {}),
      ...(entry.back === true && qr === undefined ? { back: true } : {}),
      ...(qr === undefined && TAG_SOLID_PROFILES.includes(entry.solid as TagSolidProfile) ? { solid: entry.solid as TagSolidProfile } : {}),
      ...(entry.fixed === true ? { fixed: true } : {}),
      ...(entry.joint === true ? { joint: true } : {}),
      ...(entry.hidden === true ? { hidden: true } : {}),
      ...(Number.isSafeInteger(entry.group) ? { group: entry.group as number } : {}),
      ...(mount ? { mount } : {}),
    });
  }
  return layers;
}

export const DEFAULT_TAG_WORD: TagWord = {
  text: "Fabelhaft", fontId: "font-fredoka", heightMm: 13, base: "contour", marginMm: 2.5,
  border: true, underline: false, strike: false, eye: "left", eyeMm: 6,
};

export function normalizeTagWord(raw: unknown): TagWord {
  const v = isRecord(raw) ? raw : {};
  const d = DEFAULT_TAG_WORD;
  const b = TAG_WORD_BOUNDS;
  return {
    text: typeof v.text === "string" ? line(v.text, MAX_TAG_TEXT) : d.text,
    fontId: typeof v.fontId === "string" && FONT_ID.test(v.fontId) ? v.fontId : d.fontId,
    heightMm: number(v.heightMm, d.heightMm, b.heightMm.min, b.heightMm.max),
    base: oneOf<TagWordBase>(v.base, ["contour", "capsule", "plate"], d.base),
    marginMm: number(v.marginMm, d.marginMm, b.marginMm.min, b.marginMm.max),
    border: typeof v.border === "boolean" ? v.border : d.border,
    underline: v.underline === true,
    strike: v.strike === true,
    eye: oneOf<TagEyeSide>(v.eye, ["left", "top", "none"], d.eye),
    eyeMm: number(v.eyeMm, d.eyeMm, b.eyeMm.min, b.eyeMm.max),
  };
}

/** A body that has to fit something else, such as a part for the back, keeps its size as a whole. */
export const hasFixedBody = (layers: readonly TagLayer[]) => layers.some((l) => l.role === "base" && l.op === "add" && l.fixed && !l.hidden);

/** Scales a tag without touching the ring opening, screw holes, scales and everything else that has to fit something. */
export function scaleTagLayers(layers: readonly TagLayer[], factor: number): TagLayer[] {
  if (hasFixedBody(layers)) return [...layers];
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return layers.map((l) => {
    const keeps = l.fixed || l.role === "bore" || l.role === "fastener" || l.role?.startsWith("module-");
    return { ...l, x: r(l.x * factor), y: r(l.y * factor), ...(keeps ? {} : { w: r(l.w * factor), h: r(l.h * factor) }) };
  });
}

/** A change to one layer that removes a problem for the printer; the editor offers it as a button. */
export interface TagFix {
  /** Code of the issue it removes, without the prefix. */
  code: string;
  layerId: string;
  label: string;
  change: Partial<Pick<TagLayer, "hidden" | "x" | "y" | "path" | "w" | "h" | "merge" | "smooth">>;
  /** What it replaces, a path by its stamp: once the layer was changed otherwise, the fix belongs to an earlier state. */
  was: Partial<Record<keyof TagFix["change"], string | number | boolean>>;
}

/** A short fingerprint of a path. */
export function tagPathStamp(path: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < path.length; i++) hash = Math.imul(hash ^ path.charCodeAt(i), 0x01000193);
  return `${path.length}:${(hash >>> 0).toString(36)}`;
}
const fixValue = (layer: TagLayer, key: string) => (key === "path" ? tagPathStamp(layer.path ?? "") : (layer as unknown as Record<string, string | number | boolean | undefined>)[key]);
/** The values of a layer that a change replaces. */
export function tagFixBasis(layer: TagLayer, change: TagFix["change"]): TagFix["was"] {
  return Object.fromEntries(Object.keys(change).map((key) => [key, fixValue(layer, key)]).filter(([, value]) => value !== undefined));
}
/** Whether a fix was found for the layer as it is now. */
export const tagFixFits = (layer: TagLayer | undefined, fix: TagFix): boolean =>
  Boolean(layer) && Object.entries(fix.was ?? {}).every(([key, value]) => fixValue(layer!, key) === value);

/** Steps by which the openings of a fit test grow, in mm. */
export const TAG_PROBE_STEPS = [0.1, 0.2, 0.3] as const;

/**
 * Width and height of the eye in mm, as the Paracord workshop compares them with two cords side by side. A turned
 * opening keeps its own sides, because only its long and short side count. Null if the tag has no eye.
 */
export function tagEyeOpening(p: Pick<KeychainTagParameters, "family" | "word" | "layers">): { width: number; height: number } | null {
  const bore = p.family === "word"
    ? (p.word.eye === "none" ? null : { w: p.word.eyeMm, h: p.word.eyeMm })
    : p.layers.find((l) => !l.hidden && l.op === "cut" && l.role === "bore" && l.path);
  if (!bore || !(bore.w > 0) || !(bore.h > 0)) return null;
  const r = (v: number) => Math.round(v * 100) / 100;
  return { width: r(bore.w), height: r(bore.h) };
}

/** Address of the Paracord workshop with the eye of a tag, or null if it has none. */
export function paracordWorkshopUrl(p: Pick<KeychainTagParameters, "family" | "word" | "layers" | "name">): string | null {
  const eye = tagEyeOpening(p);
  if (!eye) return null;
  const query = new URLSearchParams({ from: (String(p.name ?? "").trim() || "Schlüsselanhänger").slice(0, 75), eyeWidth: String(eye.width), eyeHeight: String(eye.height) });
  return `/paracord?${query.toString()}`;
}

/**
 * A strip with the opening of the eye three times: as set and twice a step larger, each marked with its size. Printed
 * on the same printer, it shows which size a key ring really goes through. Null if the tag has no eye.
 */
export function tagEyeProbe(p: Pick<KeychainTagParameters, "family" | "word" | "layers" | "thicknessMm" | "colors" | "printerProfileId" | "materialId" | "name">, step: number): Partial<KeychainTagParameters> | null {
  const bore = p.family === "word"
    ? (p.word.eye === "none" ? null : { path: tagCirclePath(), w: p.word.eyeMm, h: p.word.eyeMm, angle: 0, smooth: false })
    : p.layers.find((l) => !l.hidden && l.op === "cut" && l.role === "bore" && l.path);
  if (!bore || !(step > 0)) return null;
  const r = (v: number) => Math.round(v * 100) / 100;
  // Room for the largest opening; a turned one takes the room of its diagonal
  const quarter = Math.round(bore.angle / 90);
  const [w, h] = Math.abs(bore.angle - quarter * 90) > 1e-6 ? Array(2).fill(Math.hypot(bore.w, bore.h) + 2 * step)
    : quarter % 2 ? [bore.h + 2 * step, bore.w + 2 * step] : [bore.w + 2 * step, bore.h + 2 * step];
  const web = 3;
  const cell = Math.max(w + 2 * web, 12);
  const [width, height] = [r(3 * cell), r(web + h + 2 + 4 + web)];
  const corner = Math.min(3, height / 3);
  const plate = encodeTagPath([([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], at) =>
    Array.from({ length: 9 }, (_, i): TagPoint => {
      const a = ((at + i / 8) * Math.PI) / 2;
      return [sx * (1 - (2 * corner) / width) + (Math.cos(a) * 2 * corner) / width, sy * (1 - (2 * corner) / height) + (Math.sin(a) * 2 * corner) / height];
    }))]);
  const layers: TagLayer[] = [{ id: "probe-plate", name: "Passprobe", op: "add", role: "base", path: plate, w: width, h: height, x: 0, y: 0, angle: 0, depth: 0.8 }];
  [0, 1, 2].forEach((i) => {
    const x = r((i - 1) * cell);
    const grown = r(i * step);
    const size = grown ? `+${String(grown).replace(".", ",")}` : "0";
    layers.push(
      { id: `probe-hole-${i + 1}`, name: grown ? `Öffnung ${size} mm` : "Öffnung wie eingestellt", op: "cut", role: "bore", path: bore.path!, ...(bore.smooth ? { smooth: true } : {}), w: r(bore.w + grown), h: r(bore.h + grown), x, y: r(height / 2 - web - h / 2), angle: bore.angle, depth: 0.8 },
      { id: `probe-size-${i + 1}`, name: `Größe ${size}`, op: "engrave", text: size, w: r(cell - 4), h: 4, x, y: r(-height / 2 + web + 2), angle: 0, depth: 0.6 },
    );
  });
  return {
    printerProfileId: p.printerProfileId, materialId: p.materialId, family: "design", name: `Passprobe für ${p.name}`.slice(0, 80),
    thicknessMm: p.thicknessMm, bevelMm: 0.4, bodyProfile: "flat", eyeClearanceMm: 0, colors: p.colors, layers, rearModule: "none", edges: [],
  };
}
