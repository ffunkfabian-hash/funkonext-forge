import { MAX_TAG_LAYERS, decodeTagPath, drawingOutline, encodeTagPath, isTagText, type TagLayer } from "@funkonext/contracts";
import {
  boundsOf, fitFrame, frameBounds, mapLoops, moveInList, normalAngle, placeShape, round2,
  type Bounds, type DesignAdapter, type DesignElement, type DrawnItems, type Frame, type Point,
} from "./design-model.js";

/** Operations of the design window on the layers of a key tag. */
type Params = Record<string, any>;

export const TAG_TONES = [
  { id: "relief", label: "Erhaben" },
  { id: "inset", label: "Bündig eingelegt" },
  { id: "engrave", label: "Vertieft" },
  { id: "region", label: "Durchgefärbt" },
  { id: "cut", label: "Loch" },
  { id: "add", label: "Grundkörper" },
  { id: "intersect", label: "Zuschnitt" },
  { id: "back", label: "Rückseite" },
] as const;
/** Bottom to top, the way the generator combines the layers. */
export const TAG_TONE_ORDER = ["add", "intersect", "region", "inset", "engrave", "relief", "cut", "back"];
const DEFAULT_DEPTH: Record<string, number> = { relief: 1, inset: 0.6, engrave: 0.6, back: 0.6 };
const DEFAULT_MATERIAL: Record<string, 0 | 1 | 2> = { relief: 2, inset: 1, region: 1 };

export const layerTone = (l: TagLayer) => (l.op === "engrave" && l.back ? "back" : l.op);
export const layerFrame = (l: TagLayer): Frame => ({ x: l.x, y: l.y, width: l.w, height: l.h, rotation: l.angle });
const withFrame = (l: TagLayer, f: Frame): TagLayer => {
  const size = (v: number) => round2(Math.min(200, Math.max(0.2, v)));
  return { ...l, x: round2(f.x), y: round2(f.y), w: size(f.width), h: size(f.height), angle: normalAngle(f.rotation) };
};
export const layerColor = (l: TagLayer, colors: readonly string[]) => l.color ?? colors[l.material ?? DEFAULT_MATERIAL[l.op] ?? 0]!;

/** From the box of 100 × 100 units of the design window to the box from -1 to 1 of a layer. */
const toPath = (loops: Point[][], smooth = false) =>
  encodeTagPath(loops.map((points) => drawingOutline({ points, smooth }).map(([x, y]): Point => [x / 50 - 1, y / 50 - 1])));
const fromPath = (path: string): Point[][] => decodeTagPath(path).map((l) => l.map(([x, y]): Point => [x * 50 + 50, y * 50 + 50]));

export function tagBodyBounds(layers: readonly TagLayer[]): Bounds {
  const body = layers.filter((l) => l.op === "add" && !l.hidden);
  return body.length ? frameBounds(body.map(layerFrame)) : boundsOf([]);
}

/** Gives a layer another job; its colour and depth follow unless they still fit. */
function toned<L extends Omit<TagLayer, "id">>(layer: L, tone: string): L {
  const { back: _b, material, solid, role, joint, ...rest } = layer;
  const op = (tone === "back" ? "engrave" : tone) as TagLayer["op"];
  const same = op === layer.op;
  return {
    ...rest,
    op,
    ...(tone === "back" ? { back: true } : {}),
    ...(material !== undefined && (same || (op in DEFAULT_MATERIAL && layer.op in DEFAULT_MATERIAL)) ? { material } : {}),
    ...(op === "relief" && solid ? { solid } : {}),
    ...(same && role ? { role } : {}),
    ...(same && joint ? { joint } : {}),
    depth: same ? layer.depth : DEFAULT_DEPTH[tone] ?? 0.8,
  } as L;
}

export function tagAdapter(drawn: DrawnItems): DesignAdapter<Params> {
  const drawnById = new Map(drawn.map((d) => [d.id, d]));
  const layersOf = (value: Params) => value.layers as TagLayer[];
  const edit = (value: Params, change: (layer: TagLayer) => TagLayer | null): Params => ({ ...value, layers: layersOf(value).flatMap((l) => change(l) ?? []) });
  const freeId = (layers: readonly TagLayer[]) => {
    const used = new Set(layers.map((l) => l.id));
    for (let i = layers.length + 1; ; i++) if (!used.has(`layer-${i}`)) return `layer-${i}`;
  };
  const push = (value: Params, layer: Omit<TagLayer, "id">): { value: Params; id: string } | null => {
    const layers = layersOf(value);
    if (layers.length >= MAX_TAG_LAYERS) return null;
    const id = freeId(layers);
    return { value: { ...value, layers: [...layers, { ...layer, id }] }, id };
  };
  /** Outlines the server drew for a text or code, carried along while its box changes. */
  const drawnLoops = (l: TagLayer): Point[][] => {
    const d = drawnById.get(l.id);
    if (!d) return [];
    const [from, to] = [d.frame as Frame, layerFrame(l)];
    const k = Math.min(to.width / from.width, to.height / from.height);
    return mapLoops(d.loops, from, { ...to, width: from.width * k, height: from.height * k });
  };
  const element = (l: TagLayer, colors: readonly string[]): DesignElement => {
    const loops = l.path ? placeShape(fromPath(l.path), layerFrame(l)) : drawnLoops(l);
    const text = isTagText(l);
    const code = l.qr !== undefined;
    return {
      id: l.id,
      kind: code ? "qr" : text ? "text" : "shape",
      label: code ? "QR-Code" : text ? `„${l.text}“` : l.name,
      frame: layerFrame(l),
      loops,
      tone: layerTone(l),
      ...(["relief", "inset", "region", "add"].includes(l.op) ? { fill: layerColor(l, colors) } : {}),
      keepRatio: code,
      ...(l.group !== undefined ? { group: l.group } : {}),
      // Outlines traced from a symbol have hundreds of points; handles for all of them would only cover the shape
      ...(l.path && !text && loops.reduce((n, p) => n + p.length, 0) <= 240 ? { points: loops, smooth: false } : {}),
      ...(text ? { text: { value: l.text!, fontId: l.fontId ?? "" } } : {}),
    };
  };
  const shapeLayer = (name: string, loops: Point[][], frame: Frame, tone: string, smooth = false): Omit<TagLayer, "id"> | null => {
    const path = toPath(loops, smooth);
    if (!path) return null;
    const { id: _id, ...layer } = withFrame({ id: "", name: name.slice(0, 60) || "Form", op: "relief", path, w: 1, h: 1, x: 0, y: 0, angle: 0, depth: 1 }, frame);
    return toned(layer, tone);
  };

  return {
    tones: TAG_TONES,
    maxElements: MAX_TAG_LAYERS,
    elements: (value) => layersOf(value).filter((l) => !l.hidden).map((l) => element(l, value.colors)),
    setFrames: (value, frames) => edit(value, (l) => (frames.has(l.id) ? withFrame(l, frames.get(l.id)!) : l)),
    copy: (value, source, ids, placements) => {
      let next = value;
      const made: string[] = [];
      let nextGroup = Math.max(0, ...layersOf(value).map((l) => l.group ?? 0)) + 1;
      for (const place of placements) {
        const groups = new Map<number, number>();
        for (const l of layersOf(source)) {
          if (!ids.includes(l.id)) continue;
          const { id: _id, group, ...placed } = withFrame(l, place(layerFrame(l)));
          if (group !== undefined && !groups.has(group)) groups.set(group, nextGroup++);
          const added = push(next, { ...placed, ...(group !== undefined ? { group: groups.get(group)! } : {}) });
          if (!added) return { value, ids: [] };
          next = added.value;
          made.push(added.id);
        }
      }
      return { value: next, ids: made };
    },
    remove: (value, ids) => edit(value, (l) => (ids.includes(l.id) ? null : l)),
    addShape: (value, shape, frame, tone = "relief") => {
      const layer = shapeLayer(shape.name, shape.loops, frame, tone, shape.smooth === true);
      return layer && push(value, layer);
    },
    addText: (value, text, fontId, outline, frame) => {
      const height = frame.height / 1.5;
      const layer = shapeLayer(text, outline.loops, { ...frame, height, width: height * outline.ratio }, "relief");
      return layer && push(value, { ...layer, text, fontId });
    },
    setTone: (value, ids, tone) =>
      edit(value, (l) => (ids.includes(l.id) && (l.qr === undefined || tone === "inset" || tone === "relief") ? toned(l, tone) : l)),
    setGroup: (value, ids, group) =>
      edit(value, (l) => {
        if (!ids.includes(l.id)) return l;
        const { group: _g, ...rest } = l;
        return group === null ? rest : { ...rest, group };
      }),
    order: (value, ids, step) => ({ ...value, layers: moveInList(layersOf(value), new Set(layersOf(value).filter((l) => ids.includes(l.id))), step) }),
    flip: (value, ids, axis, [cx, cy]) =>
      edit(value, (l) => {
        if (!ids.includes(l.id)) return l;
        const at = axis === "x" ? { x: round2(2 * cx - l.x) } : { y: round2(2 * cy - l.y) };
        // Letters and codes only change their place: mirrored they could not be read
        if (isTagText(l) || !l.path) return { ...l, ...at };
        const path = encodeTagPath(decodeTagPath(l.path).map((p) => p.map(([x, y]): Point => (axis === "x" ? [-x, y] : [x, -y]))));
        return { ...l, ...at, path, angle: normalAngle(-l.angle) };
      }),
    setPoints: (value, id, loops, smooth) =>
      edit(value, (l) => {
        if (l.id !== id) return l;
        const fitted = fitFrame(loops.map((points) => drawingOutline({ points, smooth })));
        const path = toPath(fitted.loops);
        return path ? withFrame({ ...l, path }, fitted.frame) : l;
      }),
    replace: (value, ids, shapes, name) => {
      const layers = layersOf(value);
      const lowest = layers.findIndex((l) => ids.includes(l.id));
      const first = layers[lowest];
      if (!first) return null;
      const rest = layers.filter((l) => !ids.includes(l.id));
      const made: TagLayer[] = [];
      for (const loops of shapes) {
        const fitted = fitFrame(loops);
        const layer = shapeLayer(name, fitted.loops, fitted.frame, layerTone(first));
        if (!layer || rest.length + made.length >= MAX_TAG_LAYERS) return null;
        const { material, color } = first;
        made.push({ ...layer, depth: first.depth, ...(material !== undefined ? { material } : {}), ...(color ? { color } : {}), id: freeId([...layers, ...made]) });
      }
      if (!made.length) return null;
      return { value: { ...value, layers: [...rest.slice(0, lowest), ...made, ...rest.slice(lowest)] }, ids: made.map((l) => l.id) };
    },
  };
}

/** Another text in the same box; the generator sets it in the chosen font. */
export function setTagText(params: Params, id: string, change: { text?: string; fontId?: string }, defaultFont: string): Params {
  return {
    ...params,
    layers: (params.layers as TagLayer[]).map((l) => {
      if (l.id !== id) return l;
      const { path: _p, ...rest } = l;
      return { ...rest, fontId: l.fontId ?? defaultFont, ...change };
    }),
  };
}
