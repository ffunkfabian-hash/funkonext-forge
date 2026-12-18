import { libraryShape } from "@funkonext/contracts";

/**
 * Reine Funktionen für die vereinfachten Felder des freien Editors (Schilder und Ersatzteile).
 * Sie ändern genau die Pfade, die der jeweilige Generator liest.
 */
type Params = Record<string, any>;

const round2 = (n: number) => Number(n.toFixed(2));

function scaledFrame(frame: any, fx: number, fy: number, square: boolean) {
  const f = Math.min(fx, fy);
  return {
    ...frame,
    xMm: round2(frame.xMm * fx),
    yMm: round2(frame.yMm * fy),
    widthMm: round2(frame.widthMm * (square ? f : fx)),
    heightMm: round2(frame.heightMm * (square ? f : fy)),
  };
}

/** Abstand eines Lochs zum Rand bleibt gleich, wenn das Schild größer oder kleiner wird. */
function keepEdgeDistance(pos: number, oldSize: number, newSize: number): number {
  if (pos === 0) return 0;
  return round2(Math.sign(pos) * Math.max(0, Math.abs(pos) + (newSize - oldSize) / 2));
}

type Point = [number, number];

/** Umriss der Außenform in mm, soweit sie nicht das ganze Rechteck füllt. */
function outlinePoints({ outline, size }: Params): Point[] | null {
  const [a, b] = [size.widthMm / 2, size.heightMm / 2];
  if (outline?.kind === "circle" || outline?.kind === "ellipse") {
    return Array.from({ length: 48 }, (_, i): Point => [a * Math.cos((i * Math.PI) / 24), (outline.kind === "circle" ? a : b) * Math.sin((i * Math.PI) / 24)]);
  }
  if (outline?.kind === "hexagon") return [[a, 0], [a / 2, b], [-a / 2, b], [-a, 0], [-a / 2, -b], [a / 2, -b]];
  const loop = outline?.kind === "shape" ? libraryShape(outline.shapeId)?.loops[0] : undefined;
  return loop ? loop.map(([x, y]): Point => [(x / 50 - 1) * a, (y / 50 - 1) * b]) : null;
}

/** Abstand eines Punkts zum Umriss; außerhalb negativ. */
function depthInside(x: number, y: number, outline: Point[]): number {
  let inside = false;
  let nearest = Infinity;
  outline.forEach(([bx, by], i) => {
    const [ax, ay] = outline[(i || outline.length) - 1]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
    nearest = Math.min(nearest, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  });
  return inside ? nearest : -nearest;
}

/**
 * Löcher und Magnettaschen, die außerhalb der Außenform oder zu nah an ihrem Rand lägen, rücken an die nächste
 * Stelle mit genug Material, möglichst neben Text, Logo und QR-Code. Die übrigen bleiben, wo sie sind.
 */
function fitOpenings(params: Params): Params {
  const key = params.mounting?.pockets ? "pockets" : "holes";
  const openings: any[] = params.mounting?.[key] ?? [];
  const outline = openings.length ? outlinePoints(params) : null;
  if (!outline) return params;
  const radius = (o: any) => Math.max(o.diameterMm, o.countersink?.diameterMm ?? 0) / 2;
  // Taschen liegen auf der Rückseite, dort stört kein Inhalt
  const content: any[] = key === "pockets" ? [] : ["textBlocks", "logoBlocks", "qrBlocks"].flatMap((k) => (params[k] ?? []).map((b: any) => b.frame));
  const onContent = (x: number, y: number, r: number) =>
    content.some((f) => Math.hypot(Math.max(0, Math.abs(x - f.xMm) - f.widthMm / 2), Math.max(0, Math.abs(y - f.yMm) - f.heightMm / 2)) < r + 0.85);

  const steps = 40;
  const [dx, dy] = [params.size.widthMm / 2 / steps, params.size.heightMm / 2 / steps];
  const places: Array<{ x: number; y: number; depth: number }> = [];
  for (let i = -steps; i <= steps; i++) {
    for (let k = -steps; k <= steps; k++) {
      const depth = depthInside(i * dx, k * dy, outline);
      if (depth > 0) places.push({ x: i * dx, y: k * dy, depth });
    }
  }
  const done = openings.filter((o) => depthInside(o.xMm, o.yMm, outline) >= radius(o) + 0.96); // like the generator, which forgives a sliver
  const placed = openings.map((o) => {
    if (done.includes(o)) return o;
    const r = radius(o);
    const free = places.filter((p) => p.depth >= r + 1.1 && done.every((other) => Math.hypot(p.x - other.xMm, p.y - other.yMm) >= r + radius(other) + 1));
    const clear = free.filter((p) => !onContent(p.x, p.y, r));
    const far = (p: { x: number; y: number }) => Math.hypot(p.x - o.xMm, p.y - o.yMm);
    const best = (clear.length ? clear : free).reduce<{ x: number; y: number } | null>((a, p) => (a && far(a) <= far(p) ? a : p), null);
    if (!best) return o;
    const moved = { ...o, xMm: round2(best.x), yMm: round2(best.y) };
    done.push(moved);
    return moved;
  });
  return { ...params, mounting: { ...params.mounting, [key]: placed } };
}

/**
 * Neue Schildgröße: Text, Logo und QR-Code wachsen mit, Bohrungen behalten ihren Randabstand.
 * Gerechnet wird immer ab der Vorlage (`base`), damit sich beim Tippen keine Rundungen aufaddieren.
 */
export function resizeLabel(current: Params, base: Params, change: { widthMm?: number; heightMm?: number }): Params {
  const next = structuredClone(current);
  let widthMm = change.widthMm ?? current.size.widthMm;
  let heightMm = change.heightMm ?? current.size.heightMm;
  if (current.outline?.kind === "circle") {
    widthMm = heightMm = change.widthMm ?? change.heightMm ?? widthMm;
  } else if (current.outline?.kind === "hexagon") {
    if (change.heightMm !== undefined) widthMm = round2(heightMm / (Math.sqrt(3) / 2));
    heightMm = round2(widthMm * (Math.sqrt(3) / 2));
  }
  next.size = { ...next.size, widthMm, heightMm };

  const fx = widthMm / base.size.widthMm;
  const fy = heightMm / base.size.heightMm;
  const f = Math.min(fx, fy);
  next.textBlocks = (current.textBlocks ?? []).map((block: any, i: number) => {
    const b = base.textBlocks?.[i];
    if (!b) return block;
    const fontSizeMm = round2(b.fontSizeMm * f);
    const minFontSizeMm = typeof b.minFontSizeMm === "number" ? Math.min(b.minFontSizeMm, fontSizeMm) : b.minFontSizeMm;
    return { ...block, fontSizeMm, minFontSizeMm, frame: scaledFrame(b.frame, fx, fy, false) };
  });
  if (current.shapeBlocks) {
    next.shapeBlocks = current.shapeBlocks.map((block: any, i: number) => {
      const b = base.shapeBlocks?.[i];
      return b ? { ...block, frame: scaledFrame(b.frame, fx, fy, false) } : block;
    });
  }
  for (const key of ["logoBlocks", "qrBlocks"] as const) {
    next[key] = (current[key] ?? []).map((block: any, i: number) => {
      const b = base[key]?.[i];
      return b ? { ...block, frame: scaledFrame(b.frame, fx, fy, true) } : block;
    });
  }
  for (const key of ["holes", "pockets"] as const) {
    if (!Array.isArray(base.mounting?.[key]) || !next.mounting) continue;
    next.mounting[key] = base.mounting[key].map((h: any) => ({
      ...h,
      xMm: keepEdgeDistance(h.xMm, base.size.widthMm, widthMm),
      yMm: keepEdgeDistance(h.yMm, base.size.heightMm, heightMm),
    }));
  }
  return fitOpenings(next);
}

/** Außenform: eine Grundform oder eine Form aus der Bibliothek (`shape:<id>`). Regelmäßige Formen geben die Höhe vor. */
export function setLabelOutline(current: Params, choice: string): Params {
  const { widthMm, heightMm } = current.size;
  const height = (v: number) => round2(Math.min(300, Math.max(12, v)));
  if (choice.startsWith("shape:")) {
    const shape = libraryShape(choice.slice(6));
    if (!shape) return current;
    return fitOpenings({ ...current, outline: { kind: "shape", shapeId: shape.id }, size: { ...current.size, heightMm: height(widthMm / shape.ratio) } });
  }
  const size = { ...current.size, heightMm: choice === "circle" ? widthMm : choice === "hexagon" ? height(widthMm * (Math.sqrt(3) / 2)) : heightMm };
  const outline = choice === "rounded_rectangle" ? { kind: choice, cornerRadiusMm: Math.min(3, Math.floor(Math.min(widthMm, heightMm) / 2 - 1)) } : { kind: choice };
  return fitOpenings({ ...current, size, outline });
}

/** Freie Kennung: Nach dem Löschen eines Teils darf die nächste keine vorhandene treffen. */
export function freeBlockId(blocks: Array<{ id: string }>, prefix: string): string {
  let n = blocks.length + 1;
  while (blocks.some((b) => b.id === `${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** QR-Inhalt: eine https-Adresse bleibt ein Link, alles andere wird als Text gespeichert. */
export function setLabelQr(current: Params, index: number, payload: string): Params {
  const next = structuredClone(current);
  const block = next.qrBlocks?.[index];
  if (!block) return current;
  block.payload = payload;
  block.payloadKind = /^https:\/\/\S+$/i.test(payload.trim()) ? "https_url" : "text";
  return next;
}

export interface SparePartField {
  path: string[];
  label: string;
  min: number;
  max: number;
  step: number;
}

const SOURCE_FIELDS: Array<[key: string, female: string, male: string, min: number, max: number]> = [
  ["diameterMm", "Durchmesser von Stab oder Welle", "Durchmesser der Öffnung", 2, 180],
  ["flatHeightMm", "Höhe über der Abflachung", "Höhe über der Abflachung", 1, 150],
  ["widthMm", "Breite des Profils", "Breite der Öffnung", 3, 200],
  ["heightMm", "Höhe des Profils", "Höhe der Öffnung", 3, 200],
];

const BODY_FIELDS: Array<[key: string, label: string, min: number, max: number, step: number]> = [
  ["holeCenterDistanceMm", "Abstand der Bohrungen (Mitte zu Mitte)", 18, 240, 0.5],
  ["holeDiameterMm", "Durchmesser der Bohrungen", 2, 20, 0.1],
  ["spacerHeightMm", "Höhe", 1, 180, 0.5],
  ["outerDiameterMm", "Außendurchmesser", 4, 200, 0.5],
  ["totalHeightMm", "Gesamthöhe", 8, 100, 0.5],
  ["lengthMm", "Länge", 4, 200, 0.5],
  ["wallThicknessMm", "Wandstärke", 0.8, 20, 0.2],
  ["endThicknessMm", "Bodenstärke", 0.6, 30, 0.2],
  ["flangeOverhangMm", "Überstand des Rands", 0, 30, 0.5],
  ["soleThicknessMm", "Dicke der Sohle", 1, 40, 0.5],
  ["gripWidthMm", "Griffbreite", 6, 50, 0.5],
  ["gripThicknessMm", "Griffdicke", 5, 35, 0.5],
];

/** Felder, die dieses Ersatzteil tatsächlich besitzt. */
export function sparePartFields(params: Params): SparePartField[] {
  const fields: SparePartField[] = [];
  const iface = params.interface;
  const male = iface?.fitDefinition?.matingRole === "male";
  for (const [key, female, maleLabel, min, max] of SOURCE_FIELDS) {
    if (typeof iface?.source?.[key] === "number") {
      const label = params.family === "spacer" && key === "diameterMm" ? "Durchmesser der Schraube" : male ? maleLabel : female;
      fields.push({ path: ["interface", "source", key], label, min, max, step: 0.1 });
    }
  }
  // Durchgehende Hülsen haben statt der Einstecktiefe eine eigene Länge.
  if (typeof iface?.engagementDepthMm === "number" && typeof params.body?.lengthMm !== "number") {
    fields.push({ path: ["interface", "engagementDepthMm"], label: "Einstecktiefe", min: 2, max: 150, step: 0.5 });
  }
  if (typeof iface?.fitDefinition?.clearance?.valueMm === "number") {
    const perSide = iface.fitDefinition.clearance.basis !== "diametral";
    fields.push({
      path: ["interface", "fitDefinition", "clearance", "valueMm"],
      label: perSide ? "Spiel je Seite" : "Spiel im Durchmesser",
      min: 0,
      max: 3,
      step: 0.05,
    });
  }
  for (const [key, label, min, max, step] of BODY_FIELDS) {
    if (typeof params.body?.[key] === "number") fields.push({ path: ["body", key], label, min, max, step });
  }
  return fields;
}

export function readPath(params: Params, path: string[]): any {
  return path.reduce<any>((cur, key) => cur?.[key], params);
}

export function setSparePartValue(current: Params, path: string[], value: number): Params {
  const next = structuredClone(current);
  const parent = readPath(next, path.slice(0, -1));
  if (!parent) return current;
  parent[path[path.length - 1]!] = value;
  // Die verfügbare Länge des Gegenstücks muss mindestens so groß sein wie die gewünschte Einstecktiefe.
  if (path[path.length - 1] === "engagementDepthMm") {
    const source = next.interface?.source;
    const gap = Number(next.interface?.fitDefinition?.axialClearanceMm) || 0;
    for (const key of ["availableLengthMm", "availableDepthMm"]) {
      if (typeof source?.[key] === "number" && source[key] < value + gap) source[key] = round2(value + gap);
    }
  }
  return next;
}
