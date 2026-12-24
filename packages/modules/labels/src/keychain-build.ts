/**
 * Builds a key tag from its layers. The model is cut into slabs between all heights where something changes; in each
 * slab the outlines are combined flat and divided among the colours. That keeps every part closed and free of overlaps.
 */
import {
  FLAT_MARKING_DEPTH_MM,
  MAX_LAYER_LOOPS,
  MAX_LAYER_POINTS,
  MAX_TAG_TOTAL_POINTS,
  encodeTagPath,
  getPrinterProfile,
  isTagRelief,
  looksAlike,
  mmText,
  resolveTagEdges,
  tagEdgeLimit,
  tagFixBasis,
  tagEdgeRuns,
  tagLayerLoops,
  tagMountPose,
  tagMountType,
  tagWordHeight,
  type KeychainTagParameters,
  type StructuredIssue,
  type TagFix,
  type TagLayer,
  type TagOperation,
  type TagPoint,
} from "@funkonext/contracts";
import { DEFAULT_FONT_ID, buildAndVerifyQrGeometry, buildTextContoursMm, contrastRatio, createShapeGuard, outlinesTooTangled, relativeLuminance } from "@funkonext/geometry";

type Loops = TagPoint[][];

/** What a 0.4 mm nozzle needs. */
export const TAG_PRINT = { layer: 0.2, wall: 1.2, detail: 0.8, web: 2.5, edge: 1.2 } as const;
const MIN_WEB = 1.2;
/** A crowded template has 1,300 corners on 11 levels. Far beyond that a build would block a small server for minutes. */
const MAX_CORNERS = 10_000;
const MAX_CORNERS_ON_LEVELS = 60_000;
/** Points of all treated edges times the steps they are made of: room for a long name along its letters. */
const MAX_EDGE_WORK = 40_000;
const MAX_FITTED_HOLES = 16;
/** One layer can hold hundreds of outlines, and every fitted hole is measured against all the others. */
const MAX_BORE_OUTLINES = 32;
/** Raised bodies are cut out of every other colour in 3D, which takes far more time and memory. Templates have up to 5. */
const MAX_RAISED = 12;
const MAX_RAISED_CORNERS = 700;
const ARC = 64;
const EMPTY_AREA = 1e-4;
/** Points closer to the line than this (mm) are left out; no printer shows them and they cost a lot of time. */
const SMOOTH = 0.012;
const DEFAULT_MATERIAL: Partial<Record<TagOperation, number>> = { inset: 1, region: 1, relief: 2 };
/** Wall around the blind holes of a module socket. */
const SOCKET_WALLS: Record<string, number> = { "module-insert": 1.895, "module-press-hole": 1.195 };
/** Slope of the body per profile, as a share of the largest inset at a share `u` of the height. */
const BODY_SLOPE: Record<string, (u: number, steepFrom: number) => number> = {
  dome: (u) => 1 - Math.sqrt(Math.max(0, 1 - u * u)),
  pillow: (u) => (u < 0.42 ? 0 : 1 - Math.sqrt(Math.max(0, 1 - ((u - 0.42) / 0.58) ** 2))),
  faceted: (u) => (u < 0.35 ? 0 : u < 0.68 ? ((u - 0.35) / 0.33) * 0.55 : 0.55 + 0.45 * ((u - 0.68) / 0.32)),
  stepped: (u) => (u < 0.45 ? 0 : u < 0.76 ? 0.48 : 1),
  chamfer: (u, from) => (u <= from ? 0 : (u - from) / (1 - from)),
};

/** A layer seen from above. */
interface Flat {
  section: any;
  op: TagOperation;
  depth: number;
  order: number;
  solid?: boolean;
  code?: boolean;
  layer?: TagLayer;
}

const MAX_FIXES = 4;
/** Layers the editor or a fastening places itself stay where they are. */
const movable = (l: TagLayer) => !l.mount && !l.fixed && !l.role?.startsWith("module-") && l.role !== "fastener";

interface Shape {
  section: any;
  depth: number;
  material: number;
}

export interface TagBuild {
  /** One solid per colour that is used, in the order of `colors`. */
  solids: Array<{ index: number; hex: string; solid: any }>;
  /** Outline of the body with all openings, for the design sheet. */
  outline: Loops;
  /** Outlines of texts, QR codes and everything else the sheet cannot draw itself, by layer id. */
  drawn: Array<{ id: string; frame: ReturnType<typeof frameOf>; loops: Loops }>;
  /** Layers made from the text of a "word" tag. */
  generated: Array<{ id: string; loops: Loops; tone: "body" | "area" | "motif" | "cut" }>;
  /** Openings for a ring or a screw. */
  bores: Loops;
  /** Narrowest ring of material around an opening. */
  webMm: number | null;
  /** Changes that remove a problem for the printer. */
  fixes: TagFix[];
}

export type TagIssue = (code: string, severity: StructuredIssue["severity"], field: string, text: string, action?: string) => void;

const frameOf = (l: TagLayer) => ({ x: l.x, y: l.y, width: l.w, height: l.h, rotation: l.angle });

const polygonsOf = (section: any): Loops => section.toPolygons() as Loops;

const signedArea = (loop: TagPoint[]) => loop.reduce((sum, [x, y], i) => {
  const [px, py] = loop[(i || loop.length) - 1]!;
  return sum + px * y - py * x;
}, 0) / 2;

/** Closest points of two outlines; distance 0 is only reported for outlines that touch, not for one inside the other. */
export function closestPoints(a: Loops, b: Loops): { distance: number; from: TagPoint; to: TagPoint } {
  let best = { distance: Infinity, from: [0, 0] as TagPoint, to: [0, 0] as TagPoint };
  const scan = (points: Loops, edges: Loops, swap: boolean) => {
    for (const loop of edges) {
      loop.forEach(([bx, by], i) => {
        const [ax, ay] = loop[(i || loop.length) - 1]!;
        const [dx, dy] = [bx - ax, by - ay];
        const length = dx * dx + dy * dy || 1e-12;
        for (const other of points) {
          for (const [x, y] of other) {
            const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length));
            const on: TagPoint = [ax + dx * t, ay + dy * t];
            const distance = Math.hypot(x - on[0], y - on[1]);
            if (distance < best.distance) best = swap ? { distance, from: on, to: [x, y] } : { distance, from: [x, y], to: on };
          }
        }
      });
    }
  };
  scan(a, b, false);
  scan(b, a, true);
  return best;
}

export function buildKeychainTag(wasm: any, p: KeychainTagParameters, add: TagIssue): TagBuild | null {
  const { Manifold, CrossSection } = wasm;
  const none = () => CrossSection.square([1, 1]).translate([1000, 1000]).intersect(CrossSection.square([1, 1]));
  const isEmpty = (s: any) => s.area() < EMPTY_AREA;
  const join = (sections: any[]) => (sections.length === 0 ? none() : sections.length === 1 ? sections[0] : CrossSection.union(sections));
  const grow = (s: any, by: number, sharp = false) => (Math.abs(by) < 1e-6 || isEmpty(s) ? s : s.offset(by, sharp ? "Miter" : "Round", sharp ? 5 : 2, ARC).simplify(SMOOTH));
  const pieces = (s: any): any[] => (isEmpty(s) ? [] : s.decompose().filter((c: any) => !isEmpty(c)));
  const filled = (s: any) => {
    const outer = polygonsOf(s).filter((loop) => signedArea(loop) > 0);
    return outer.length ? CrossSection.nonZero(outer) : none();
  };
  /** Runs of the outline as a paper-thin area that can be widened. */
  const linesOf = (lines: TagPoint[][]) => {
    const half = 0.002;
    return CrossSection.nonZero(lines.flatMap((line) => line.slice(1).map(([bx, by], i): TagPoint[] => {
      const [ax, ay] = line[i]!;
      const length = Math.hypot(bx - ax, by - ay) || 1;
      const [tx, ty] = [((bx - ax) / length) * half, ((by - ay) / length) * half];
      const [nx, ny] = [-ty, tx];
      return [[ax - tx - nx, ay - ty - ny], [bx + tx - nx, by + ty - ny], [bx + tx + nx, by + ty + ny], [ax - tx + nx, ay - ty + ny]];
    })));
  };
  const covers = (outer: any, inner: any, slack = 0.003) => inner.subtract(outer).area() < slack;
  /** Lines narrower than a nozzle, which a printer leaves out. */
  const isFine = (s: any) => s.subtract(grow(grow(s, -0.2), 0.24)).decompose().some((c: any) => c.area() > 0.35);

  /* ---- Shapes that may not be printed ---- */

  const guard = createShapeGuard(wasm);
  /** Drawings to look at once they are known to be small enough; coloured parts on top count as `paint`. */
  const guarded: Array<{ op: TagOperation | "paint"; section: any; name: string }> = [];
  const refuse = (name: string | null) => add("SHAPE_BLOCKED", "blocker", "layers",
    name ? `„${name}“ ist ein gesperrtes Motiv.` : "Einige Teile ergeben zusammen ein gesperrtes Motiv.",
    "Entferne oder ersetze es, um weiterzugestalten.");

  /* ---- Changes that remove a problem ---- */

  const fixes: TagFix[] = [];
  const offer = (code: string, layer: TagLayer, label: string, change: TagFix["change"] | null) => {
    if (change && fixes.length < MAX_FIXES && !fixes.some((f) => f.layerId === layer.id)) fixes.push({ code, layerId: layer.id, label, change, was: tagFixBasis(layer, change) });
  };
  /** The nearest place, on a grid of at least half a millimetre, where the section lies within the room. */
  const spot = (layer: TagLayer, section: any, room: any, slack = 0.003): TagFix["change"] | null => {
    if (isEmpty(room)) return null;
    const [r, s] = [room.bounds(), section.bounds()];
    const from = [r.min[0] - s.min[0] + layer.x, r.min[1] - s.min[1] + layer.y];
    const to = [r.max[0] - s.max[0] + layer.x, r.max[1] - s.max[1] + layer.y];
    if (from[0]! > to[0]! || from[1]! > to[1]!) return null;
    const step = Math.max(0.5, Math.ceil(Math.max(to[0]! - from[0]!, to[1]! - from[1]!) / 20) / 2);
    const places: TagPoint[] = [];
    for (let x = Math.ceil(from[0]! / step) * step; x <= to[0]! + 1e-9; x += step) {
      for (let y = Math.ceil(from[1]! / step) * step; y <= to[1]! + 1e-9; y += step) places.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
    }
    const away = ([x, y]: TagPoint) => Math.hypot(x - layer.x, y - layer.y);
    const found = places.filter((q) => away(q) > 0.01).sort((a, b) => away(a) - away(b)).slice(0, 600)
      .find(([x, y]) => covers(room, section.translate([x - layer.x, y - layer.y]), slack));
    return found ? { x: found[0], y: found[1] } : null;
  };
  /** The outline of a drawn layer, widened just enough that no line is too fine for the nozzle. */
  const thicken = (layer: TagLayer, section: any): TagFix["change"] | null => {
    for (const pad of [0.08, 0.14, 0.2, 0.26]) {
      const wider = grow(section, pad);
      if (isFine(wider)) continue;
      const loops = polygonsOf(wider.translate([-layer.x, -layer.y]).rotate(-layer.angle).simplify(0.01));
      const all = loops.flat();
      const halfW = all.reduce((m, [x]) => Math.max(m, Math.abs(x)), 0);
      const halfH = all.reduce((m, [, y]) => Math.max(m, Math.abs(y)), 0);
      if (!loops.length || all.length > MAX_LAYER_POINTS || loops.length > MAX_LAYER_LOOPS || !(halfW > 0.05 && halfH > 0.05)) return null;
      return {
        path: encodeTagPath(loops.map((loop) => loop.map(([x, y]): TagPoint => [x / halfW, y / halfH]))),
        w: Math.round(halfW * 2000) / 1000, h: Math.round(halfH * 2000) / 1000, merge: false, smooth: false,
      };
    }
    return null;
  };
  const drawn: TagBuild["drawn"] = [];
  const generated: TagBuild["generated"] = [];

  const colors = [...p.colors] as string[];
  const colorIndex = (hex: string) => {
    const known = colors.indexOf(hex);
    return known >= 0 ? known : colors.push(hex) - 1;
  };

  /* ---- Outlines of the layers ---- */

  let unknownCharacters = false;
  const textSection = (text: string, fontId: string | undefined, field: string) => {
    const t = buildTextContoursMm(text, 20, { fontId: fontId ?? DEFAULT_FONT_ID, curveSteps: 5, fieldPath: field });
    if (t.missingCharacters.length) {
      unknownCharacters = true;
      add("TEXT_CHARACTERS", "blocker", field, `Diese Zeichen gibt es in der Schrift nicht: ${t.missingCharacters.join(" ")}`, "Zeichen entfernen oder eine andere Schrift wählen.");
    }
    return t.polygons.length ? { section: CrossSection.evenOdd(t.polygons), width: t.boundsMm.width, height: t.boundsMm.height } : null;
  };

  let points = 0;
  let corners = 0;
  const outlines: Loops = [];
  const tooMuch = () => add("TOO_INTRICATE", "blocker", "layers", "Der Anhänger hat zu viele Teile, Aufsätze oder Überschneidungen, um ihn zu berechnen.", "Einige Teile löschen oder einfachere Formen verwenden.");
  const layerSection = (layer: TagLayer, at: string): { section: any; ink?: any } | null => {
    const place = (s: any) => s.rotate(layer.angle).translate([layer.x, layer.y]);
    if (layer.qr !== undefined) {
      const size = Math.min(layer.w, layer.h);
      const code = buildAndVerifyQrGeometry({
        id: layer.id, payloadKind: "text", payload: layer.qr, errorCorrection: "M", fieldPathPrefix: at,
        frame: { xMm: 0, yMm: 0, widthMm: size, heightMm: size, rotationDeg: 0 },
      });
      for (const issue of code.issues) {
        const text = issue.code === "LABEL.QR_EMPTY_PAYLOAD" ? "Der QR-Code hat noch keinen Inhalt." : "Die Felder des QR-Codes sind für den Druck zu klein.";
        add("QR", issue.severity, "layers", text, "Inhalt kürzen oder den Code vergrößern.");
      }
      const square = place(CrossSection.square([size, size], true));
      drawn.push({ id: layer.id, frame: frameOf(layer), loops: [...polygonsOf(square), ...code.polygons.map((loop) => polygonsOf(place(CrossSection.nonZero([loop])))[0]!)] });
      return { section: square, ...(code.polygons.length ? { ink: place(CrossSection.nonZero(code.polygons)) } : {}) };
    }
    if (layer.path) {
      const loops = tagLayerLoops(layer);
      points += loops.reduce((n, l) => n + l.length, 0);
      if (points > MAX_TAG_TOTAL_POINTS || outlinesTooTangled(loops)) {
        add("TOO_INTRICATE", "blocker", "layers", `„${layer.name}“ ist zu verschlungen, um es zu berechnen.`, "Form vereinfachen oder entfernen.");
        return null;
      }
      const section = layer.merge ? CrossSection.union(loops.map((l) => CrossSection.evenOdd([l]))) : CrossSection.evenOdd(loops);
      return { section: place(section.scale([layer.w / 2, layer.h / 2])) };
    }
    if (!layer.text?.trim()) return null;
    const text = textSection(layer.text.trim(), layer.fontId, at);
    if (!text) return null;
    const k = Math.min(layer.w / text.width, layer.h / text.height);
    const section = place(text.section.scale([k, k]));
    drawn.push({ id: layer.id, frame: frameOf(layer), loops: polygonsOf(section) });
    return { section };
  };

  const codes: Flat[] = [];
  /** Everything that can hide a QR code. */
  const marks: Flat[] = [];
  const groups: Record<TagOperation, Shape[]> = { add: [], cut: [], intersect: [], region: [], inset: [], engrave: [], relief: [] };
  const pockets: Array<{ section: any; depth: number; name: string; wall: number; head: boolean }> = [];
  const raised: Array<{ layer: TagLayer; section: any; material: number }> = [];
  const bores: any[] = [];
  const joints: any[] = [];
  const bolts: any[] = [];
  const lugs: Array<{ name: string; section: any }> = [];
  /** Outline of a "word" tag without gaps between the letters. Only here it is known, so fastenings find their place here. */
  let wordEdge: any = null;
  /** The same without the eye: holes and pockets belong to the middle of the body itself. */
  let wordBody: any = null;
  const decoration: Array<{ name: string; section: any; points: number; layer?: TagLayer }> = [];
  /** Openings drawn as layers, which a change can move or hide. */
  const cutLayers: Array<{ layer: TagLayer; section: any }> = [];
  const thickness = p.thicknessMm;
  /** Without relief: what was raised, let into the front. It still covers everything else; of two, the higher one wins. */
  const sunk: Array<Shape & { order: number }> = [];
  const sunkOrder = (raisedMm: number, i: number) => 1000 * (1 + raisedMm) + i;
  const sunkDepth = Math.min(FLAT_MARKING_DEPTH_MM, thickness - 0.6);

  /* ---- A body that follows the text ---- */

  if (p.family === "word") {
    const w = p.word;
    const text = w.text.trim() ? textSection(w.text.trim(), w.fontId, "word/text") : null;
    if (!text) {
      if (!unknownCharacters) add("TEXT_EMPTY", "blocker", "word/text", "Gib einen Text ein.");
      return null;
    }
    const bed = Math.max(...getPrinterProfile(p.printerProfileId).usableVolumeMm.slice(0, 2));
    const k = tagWordHeight(w, text.width / text.height, bed) / text.height;
    if (k * text.height < w.heightMm - 0.05) {
      add("TEXT_SHRUNK", "info", "word/heightMm", `Der Text ist sehr lang und wird deshalb ${mmText(Math.round(k * text.height * 10) / 10)} mm hoch.`);
    }
    const [tw, th] = [text.width * k, text.height * k];
    const bar = Math.max(0.8, th * 0.075);
    const strokes = [
      ...(w.underline ? [CrossSection.square([tw, bar], true).translate([0, -th / 2 - bar * 1.4])] : []),
      ...(w.strike ? [CrossSection.square([tw, bar], true)] : []),
    ];
    const face = join([text.section.scale([k, k]), ...strokes]).simplify(SMOOTH);
    if (guard.blocked(face)) {
      refuse("Schriftzug");
      return null;
    }
    guarded.push({ op: "relief", section: face, name: "Schriftzug" });
    const low = -th / 2 - (w.underline ? bar * 1.9 : 0);
    const middle = (low + th / 2) / 2;
    const height = th / 2 - low;
    let body: any;
    if (w.base === "capsule") {
      const r = height / 2 + w.marginMm;
      const end = CrossSection.circle(r, 96);
      body = CrossSection.hull([end.translate([-tw / 2, middle]), end.translate([tw / 2, middle])]);
    } else if (w.base === "plate") {
      body = grow(CrossSection.square([tw, height], true).translate([0, middle]), w.marginMm);
    } else {
      body = filled(grow(face, w.marginMm).simplify(0.01));
      // Letters and dots that stand apart are linked by a bar along the shortest way
      for (let rest = pieces(body); rest.length > 1; rest = pieces(body)) {
        rest.sort((a, b) => b.area() - a.area());
        const links = rest.slice(1).map((part) => ({ part, way: closestPoints(polygonsOf(rest[0]), polygonsOf(part)) }));
        const { way } = links.sort((a, b) => a.way.distance - b.way.distance)[0]!;
        const dot = CrossSection.circle(0.9, 24);
        body = filled(body.add(CrossSection.hull([dot.translate(way.from), dot.translate(way.to)])));
      }
    }
    const mounted = p.layers.some((l) => l.mount && !l.hidden);
    if (mounted) wordBody = filled(grow(grow(body, 12), -12));
    let hole: any = null;
    if (w.eye !== "none") {
      const radius = w.eyeMm / 2 + 2.6;
      const box = body.bounds();
      const side: TagPoint = w.eye === "left" ? [box.min[0], middle] : [0, box.max[1]];
      const { to: edge } = closestPoints([[side, side, side]], polygonsOf(body));
      const centre: TagPoint = w.eye === "left" ? [edge[0] - radius * 0.65, edge[1]] : [edge[0], edge[1] + radius * 0.65];
      body = filled(body.add(CrossSection.circle(radius + 0.07, 96).translate(centre)));
      hole = CrossSection.circle(w.eyeMm / 2, 72).translate(centre);
      groups.cut.push({ section: hole, depth: 0, material: 0 });
      bores.push(hole);
      generated.push({ id: "word-eye", loops: polygonsOf(hole), tone: "cut" });
    }
    groups.add.push({ section: body, depth: 0, material: 0 });
    if (mounted) wordEdge = filled(grow(grow(body, 12), -12));
    if (w.border) {
      const line = grow(body, -0.28).subtract(grow(body, -Math.min(1.34, w.marginMm * 0.82)));
      groups.inset.push({ section: line, depth: Math.min(0.6, thickness - 0.6), material: 1 });
      marks.push({ section: line, op: "inset", depth: 0.6, order: -1 });
      generated.unshift({ id: "word-border", loops: polygonsOf(line), tone: "area" });
    }
    if (p.flatMarking) {
      sunk.push({ section: face, depth: sunkDepth, material: 2, order: sunkOrder(1, -1) });
      marks.push({ section: face, op: "inset", depth: sunkDepth, order: sunkOrder(1, -1) });
    } else {
      groups.relief.push({ section: face, depth: 1, material: 2 });
      marks.push({ section: face, op: "relief", depth: 1, order: -1 });
    }
    decoration.push({ name: "Schriftzug", section: face, points: 0 });
    generated.push({ id: "word-text", loops: polygonsOf(face), tone: "motif" });
  }

  /* ---- Sorting the layers by what they do ---- */

  const placed = p.layers.map((layer, i): TagLayer => {
    if (!wordEdge || !layer.mount || layer.hidden) return layer;
    const before = p.layers.slice(0, i).filter((l) => l.mount && !l.hidden && l.mount.place === layer.mount!.place).length;
    const pose = tagMountPose(polygonsOf(tagMountType(layer.mount.kind).type === "lug" ? wordEdge : wordBody), layer, layer.mount, before, p.word.base === "contour");
    return pose ? { ...layer, ...pose } : layer;
  });
  placed.forEach((layer, i) => {
    if (layer.hidden || corners > MAX_CORNERS) return;
    const made = layerSection(layer, `layers/${i}`);
    if (!made || isEmpty(made.section)) return;
    const { section } = made;
    corners += section.numVert() + (made.ink?.numVert() ?? 0);
    outlines.push(...polygonsOf(section), ...(made.ink ? polygonsOf(made.ink) : []));
    const { role } = layer;
    const flattened = Boolean(p.flatMarking) && isTagRelief(layer);
    const op = flattened ? "inset" : layer.op;
    const depth = flattened ? sunkDepth : layer.depth;
    const order = flattened ? sunkOrder(layer.depth, i) : i;
    const material = layer.color ? colorIndex(layer.color) : layer.material ?? DEFAULT_MATERIAL[layer.op] ?? 0;
    const wall = SOCKET_WALLS[role ?? ""] ?? 0;
    const floor = wall ? 0.8 : 0.4;
    // The squares of a QR code are random and no drawing
    if (layer.qr === undefined) guarded.push({ op: op === "add" && material !== 0 ? "paint" : layer.op, section, name: layer.name });
    if (op === "cut" && (role === "bore" || role === "attachment" || role === "fastener")) bores.push(section);
    if (op === "cut") cutLayers.push({ layer, section });
    if (op === "cut" && role === "module-screw") bolts.push(section);
    if (op === "add" && role === "fastener") {
      lugs.push({ name: layer.name, section });
      // Between two letters the edge can lie further in than the lug reaches
      if (wordEdge && layer.mount && tagMountType(layer.mount.kind).type === "lug") {
        const root = CrossSection.square([10, layer.h]).translate([-layer.w / 2 - 8, -layer.h / 2]).rotate(layer.angle).translate([layer.x, layer.y]);
        groups.add.push({ section: wordEdge.intersect(root), depth: 0, material: 0 });
      }
    }
    if (op === "add" && layer.joint) {
      const [left, right] = [-layer.w / 2, -layer.w / 2 + Math.min(4.4, layer.w * 0.3)];
      const height = layer.h / 2 + 1.8;
      joints.push(CrossSection.nonZero([[[left - 2.4, -height], [right, -height], [right, height], [left - 2.4, height]]]).rotate(layer.angle).translate([layer.x, layer.y]));
    }
    let used: number = depth;
    if ((op === "inset" || op === "engrave") && depth > thickness - floor) {
      if (wall || role === "module-socket") {
        add("POCKET_FLOOR", "blocker", "thicknessMm", `„${layer.name}“ braucht einen Anhänger von mindestens ${mmText(Math.ceil((depth + floor) * 5 - 1e-6) / 5)} mm Dicke und fehlt deshalb.`, "Anhänger dicker machen.");
        return;
      }
      used = Math.max(0, Math.round((thickness - floor) * 1000) / 1000);
      add("FLOOR_TOO_THIN", "warning", "thicknessMm", `„${layer.name}“ reicht zu tief: Darunter müssen mindestens ${mmText(floor)} mm stehen bleiben.`, "Anhänger dicker machen oder die Tiefe verringern.");
      if (used < 0.2) return;
    }
    if (op === "engrave" && layer.back) {
      pockets.push({ section, depth: used, name: layer.name, wall, head: role === "module-counterbore" });
      return;
    }
    const flat: Flat = { section, op, depth: used, order, solid: op === "relief" && Boolean(layer.solid), code: Boolean(made.ink), layer };
    if (op !== "add" && op !== "intersect") marks.push(flat);
    if (layer.op === "relief" || op === "engrave") {
      decoration.push({ name: layer.name, section, points: section.numVert(), layer });
    }
    if (op === "relief" && layer.solid) {
      raised.push({ layer, section, material });
      return;
    }
    const put = (shape: Shape) => (flattened ? sunk.push({ ...shape, order }) : groups[op].push(shape));
    put({ section, depth: used, material });
    if (made.ink) {
      const ink = colorIndex(layer.ink ?? "#15232D");
      codes.push(flat);
      if (relativeLuminance(colors[ink]!) > relativeLuminance(colors[material]!) || contrastRatio(colors[ink]!, colors[material]!) < 4.5) {
        add("QR_CONTRAST", "warning", "layers", "Die Farben des QR-Codes unterscheiden sich zu wenig, viele Handys lesen ihn so nicht.", "Dunkle Felder auf hellem Grund verwenden.");
      }
      put({ section: made.ink, depth: used, material: ink });
      // Raised squares can be told apart by touch and stay readable when only one colour is printed
      if (op === "inset" && !p.flatMarking) groups.relief.push({ section: made.ink, depth: 0.4, material: ink });
    }
  });

  groups.inset.push(...sunk.sort((a, b) => a.order - b.order));

  const raisedCorners = raised.reduce((n, r) => n + CrossSection.hull([r.section]).numVert(), 0);
  if (raised.length > MAX_RAISED || raisedCorners > MAX_RAISED_CORNERS || corners > MAX_CORNERS || bores.length + pockets.length > MAX_FITTED_HOLES || bores.reduce((n, b) => n + b.numContour(), 0) > MAX_BORE_OUTLINES || outlinesTooTangled(outlines)) {
    tooMuch();
    return null;
  }

  // Looked at only now that the drawing is known to be small enough, so a tangle of lines costs no time
  for (const { section, name } of guarded) {
    if (guard.blocked(section, true)) {
      refuse(name);
      return null;
    }
  }
  // Shapes of several layers can only together form a forbidden one
  const marked = guarded.filter((g) => g.op !== "add" && g.op !== "intersect");
  const together = [
    ...(["cut", "inset", "engrave", "region", "relief", "paint"] as const).map((op) => guarded.filter((g) => g.op === op)),
    ...(new Set(marked.map((g) => g.op)).size > 1 ? [marked] : []),
  ].filter((list) => list.length > 1);
  for (const list of together) {
    const all = join(list.map((g) => g.section));
    // Lines crossing each other many times make far more corners than they have themselves
    if (all.numVert() > MAX_CORNERS) {
      tooMuch();
      return null;
    }
    if (guard.blocked(all, list.every((g) => g.op === "cut"))) {
      refuse(null);
      return null;
    }
  }

  /* ---- Body ---- */

  if (!groups.add.length) {
    add("NO_BODY", "blocker", "layers", "Dem Anhänger fehlt der Grundkörper.", "Eine Form als „Körper“ hinzufügen.");
    return null;
  }
  let base = join(groups.add.map((s) => s.section));
  if (joints.length) {
    const closed = grow(grow(base, 1.35), -1.35);
    base = base.add(closed.subtract(base).intersect(join(joints)));
  }
  for (const s of groups.intersect) base = base.intersect(s.section);
  for (const { name, section } of lugs) {
    const opening = CrossSection.hull([section]).subtract(section);
    if (opening.intersect(base).area() > 0.1) {
      add("MOUNT_COVERED", "warning", "layers", `Die Öffnung von „${name}“ ist teilweise verdeckt.`, "Eine andere Position wählen oder die Befestigung am Rand verschieben.");
    }
  }
  const cuts = join(groups.cut.map((s) => s.section));
  const body = base.subtract(cuts).simplify(p.family === "word" ? SMOOTH : 0.0005);
  const bodyPieces = pieces(body);
  if (!bodyPieces.length || body.area() < 1) {
    add("NO_BODY", "blocker", "layers", "Vom Grundkörper bleibt nichts übrig.", "Durchbrüche verkleinern oder entfernen.");
    return null;
  }
  if (guard.blocked(body, true)) {
    refuse("Grundkörper");
    return null;
  }
  /** All openings except the one of this section. */
  const otherCuts = (section: any) => join(groups.cut.filter((s) => s.section !== section).map((s) => s.section));
  /** Where an opening could go: inside the body, the width of a wall away from every other part. */
  const openingRoom = (section: any, gap: number) => {
    const others = [...marks.filter((m) => m.section !== section).map((m) => m.section), ...pockets.map((m) => m.section), ...lugs.map((l) => l.section)];
    const room = grow(base.subtract(otherCuts(section)), -gap);
    return others.length ? room.subtract(grow(join(others), gap)) : room;
  };
  if (bodyPieces.length > 1) {
    add("BODY_SPLIT", "blocker", "layers", `Der Grundkörper zerfällt in ${bodyPieces.length} Teile.`, "Formen verbinden oder den Durchbruch verkleinern.");
    const culprit = cutLayers.find(({ layer, section }) => movable(layer) && layer.role !== "bore" && pieces(base.subtract(otherCuts(section))).length === 1);
    if (culprit) offer("BODY_SPLIT", culprit.layer, `„${culprit.layer.name}“ ausblenden`, { hidden: true });
  }

  const shaped = p.bodyProfile !== "flat";
  const sharp = ["faceted", "chamfer", "stepped"].includes(p.bodyProfile);
  let bevel = Math.min(p.bevelMm, thickness / 4);
  while (bevel > 0.05 && pieces(grow(body, -bevel)).length !== bodyPieces.length) bevel *= 0.65;
  let maxInset = 0;
  if (shaped) {
    for (let inset = Math.min(thickness * 0.42, 4.2); inset > 0.25; inset *= 0.75) {
      const outer = grow(base, -inset, sharp);
      const top = outer.subtract(cuts);
      if (pieces(top).length === 1 && top.area() >= body.area() * 0.25 && (isEmpty(cuts) || covers(outer, grow(cuts, 0.9)))) {
        maxInset = inset;
        break;
      }
    }
    if (!maxInset) add("PROFILE_NO_ROOM", "info", "bodyProfile", "Für diese Wölbung ist die Form zu schmal, sie bleibt flach.", "Eine größere Grundform oder weniger Durchbrüche wählen.");
  }
  const steepFrom = Math.max(0.45, 1 - Math.min(maxInset, thickness * 0.45) / thickness);
  const insetAt = (z: number) => {
    if (shaped && maxInset) return maxInset * BODY_SLOPE[p.bodyProfile]!(Math.min(1, Math.max(0, z / thickness)), steepFrom);
    return bevel > 0.05 ? Math.max(0, bevel - Math.min(z, thickness - z)) : 0;
  };

  /* ---- Single edges with a radius or a chamfer ---- */

  const round = (v: number) => Math.round(v * 1000) / 1000;
  const tidy = (loops: Loops): Loops => loops.map((loop) => loop.map(([x, y]): TagPoint => [round(x), round(y)]));
  const outline = tidy(polygonsOf(body));
  /** Edges of one side with the same treatment. Whole outlines are widened as areas, the rest as lines: both take one step each. */
  interface EdgeGroup { side: "top" | "bottom"; kind: "round" | "chamfer"; size: number; profiled: boolean; points: number; outer: any; holes: any; line: any }
  const edgeGroups: EdgeGroup[] = [];
  const edgeSteps = (size: number) => Math.min(15, Math.max(2, Math.ceil(size / TAG_PRINT.layer)));
  /** Width that is taken away beside an edge, `d` mm below the face. */
  const edgeWidth = (e: EdgeGroup, d: number) =>
    d >= e.size ? 0 : e.kind === "chamfer" ? e.size - d : e.size - Math.sqrt(Math.max(0, e.size ** 2 - (e.size - d) ** 2));
  /** Takes the edges away from a section at the height z. They start where the profile of the whole body ends. */
  const treated = (section: any, z: number, side?: "top" | "bottom") => {
    const strips = edgeGroups.flatMap((e) => {
      const cut = side && e.side !== side ? 0 : edgeWidth(e, e.side === "top" ? thickness - z : z);
      if (cut <= 0.01) return [];
      const width = cut + (e.profiled ? insetAt(z) : 0);
      return [
        ...(e.outer ? [grow(e.outer, 0.01).subtract(grow(e.outer, -width))] : []),
        ...(e.holes ? [grow(e.holes, width)] : []),
        ...(e.line ? [grow(e.line, width)] : []),
      ];
    });
    // Every step becomes a slab of its own, so it gets only the points a printer can show
    return strips.length ? section.subtract(join(strips)).simplify(0.03) : section;
  };
  if (p.edges.length) {
    const edgeRuns = tagEdgeRuns(outline);
    const [top, bottom] = [resolveTagEdges(edgeRuns, p.edges, "top"), resolveTagEdges(edgeRuns, p.edges, "bottom")];
    if (top.lost + bottom.lost > 0) {
      add("EDGE_GONE", "info", "edges", "Eine bearbeitete Kante gibt es nach der letzten Änderung nicht mehr.", "Die Kante unter „Einzelne Kanten“ neu auswählen.");
    }
    let shortened = false;
    const sorted = new Map<string, { side: "top" | "bottom"; kind: "round" | "chamfer"; size: number; profiled: boolean; runs: typeof edgeRuns }>();
    edgeRuns.forEach((run, i) => {
      if (!top.treatments[i] && !bottom.treatments[i]) return;
      // Both sides together have to leave something of the wall between them
      const shared = top.treatments[i] && bottom.treatments[i] ? thickness * 0.45 : Infinity;
      // Only the rim of the body has the profile, cut-outs go straight through
      const half = run.points[Math.floor(run.points.length / 2)]!;
      const before = run.points[Math.floor(run.points.length / 2) - 1]!;
      const spot = CrossSection.square([0.02, 0.02], true).translate([(half[0] + before[0]) / 2, (half[1] + before[1]) / 2]);
      const profiled = isEmpty(cuts) || spot.intersect(cuts).area() < 1e-6;
      for (const [side, t] of [["top", top.treatments[i]], ["bottom", bottom.treatments[i]]] as const) {
        if (!t) continue;
        const limit = Math.min(shared, tagEdgeLimit(run, thickness, t.whole));
        if (t.sizeMm > limit + 0.051) shortened = true;
        const size = round(Math.min(t.sizeMm, limit));
        if (size < 0.1) continue;
        const key = [side, t.kind, size, profiled].join();
        const group = sorted.get(key) ?? { side, kind: t.kind, size, profiled, runs: [] };
        group.runs.push(run);
        sorted.set(key, group);
      }
    });
    const pointsOf = (runs: typeof edgeRuns) => runs.reduce((n, r) => n + r.points.length, 20);
    const work = [...sorted.values()].reduce((sum, g) => sum + pointsOf(g.runs) * edgeSteps(g.size), 0);
    if (work > MAX_EDGE_WORK) {
      tooMuch();
      return null;
    }
    for (const { runs, ...group } of sorted.values()) {
      const whole = (rim: "outer" | "holes") => runs.filter((r) => r.rim === rim && runs.filter((o) => o.loop === r.loop).length === edgeRuns.filter((o) => o.loop === r.loop).length);
      const area = (rim: "outer" | "holes") => {
        const loops = new Map<number, TagPoint[]>();
        for (const r of whole(rim)) loops.set(r.loop, [...(loops.get(r.loop) ?? []), ...(r.closed ? r.points : r.points.slice(0, -1))]);
        return loops.size ? CrossSection.nonZero([...loops.values()].map((l) => (signedArea(l) < 0 ? [...l].reverse() : l))) : null;
      };
      const complete = new Set([...whole("outer"), ...whole("holes")]);
      const lines = runs.filter((r) => !complete.has(r)).map((r) => r.points);
      // Lines cost more than whole outlines: they are widened to both sides
      edgeGroups.push({ ...group, points: pointsOf(runs) + 2 * lines.reduce((n, l) => n + l.length, 0), outer: area("outer"), holes: area("holes"), line: lines.length ? linesOf(lines) : null });
    }
    // Where two edges meet in a narrow place nothing would be left of the face between them
    for (const side of ["top", "bottom"] as const) {
      const own = edgeGroups.filter((e) => e.side === side);
      const z = side === "top" ? thickness : 0;
      const inset = insetAt(z);
      const face = inset > 0.02 ? grow(base, -inset, sharp && shaped).subtract(cuts) : body;
      for (let tries = 0; own.length && tries < 12; tries++) {
        const left = treated(face, z, side);
        if (left.area() > face.area() * 0.2 && pieces(left).length <= pieces(face).length) break;
        shortened = true;
        for (const e of own) e.size *= 0.75;
      }
    }
    if (shortened) add("EDGE_REDUCED", "info", "edges", "Ein Radius oder eine Fase ist größer als der Platz an der Kante und wird deshalb kleiner.", "Ein kleineres Maß wählen oder den Anhänger dicker machen.");
  }

  /* ---- Free ring around the openings ---- */

  let keepout: any = null;
  if (p.eyeClearanceMm > 0) {
    const openings = join([filled(body).subtract(body), ...bores]);
    if (!isEmpty(openings)) keepout = grow(openings, p.eyeClearanceMm + bevel);
  }
  const plainSafety = grow(base, -Math.max(0.15, bevel, insetAt(thickness))).subtract(cuts);
  const safety = treated(plainSafety, thickness, "top");
  const motifSpace = keepout ? safety.subtract(keepout) : safety;
  if (safety !== plainSafety && [...groups.inset, ...groups.engrave, ...groups.relief].some(({ section }) => {
    const before = section.intersect(plainSafety).area();
    return before > EMPTY_AREA && section.intersect(safety).area() < before * 0.5;
  })) {
    add("EDGE_MOTIF", "info", "edges", "Eine bearbeitete Kante schneidet ein Motiv am Rand ganz oder zum größten Teil weg.", "Ein kleineres Maß wählen oder das Motiv weiter in die Mitte schieben.");
  }
  for (const op of ["inset", "engrave", "relief"] as const) {
    groups[op] = groups[op].map((s) => ({ ...s, section: s.section.intersect(motifSpace) })).filter((s) => !isEmpty(s.section));
  }

  /* ---- Pockets on the back ---- */

  const usedPockets = pockets.filter((pocket) => {
    const around = pocket.head ? body.add(join(bolts).intersect(base)) : body;
    const plainRoom = grow(around, -Math.max(0.15, bevel, TAG_PRINT.edge));
    const room = edgeGroups.some((e) => e.side === "bottom") ? plainRoom.intersect(grow(treated(around, 0, "bottom"), -TAG_PRINT.edge)) : plainRoom;
    const others = pockets.filter((o) => o !== pocket).map((o) => polygonsOf(o.section));
    const outline = polygonsOf(pocket.section);
    const tight = pocket.wall > 0 && (closestPoints(outline, polygonsOf(body)).distance < pocket.wall || others.some((o) => closestPoints(outline, o).distance < pocket.wall));
    if (!covers(room, pocket.section) || tight) {
      add("POCKET_NO_ROOM", "blocker", "layers", `„${pocket.name}“ hat auf der Rückseite nicht genug Material ringsum und fehlt deshalb.`, p.family === "word" ? "Schrift oder Rand um die Schrift vergrößern oder „Geklebt“ wählen." : "Grundform vergrößern oder die Tasche verkleinern.");
      return false;
    }
    const floor = pocket.wall ? 0.8 : 0.4;
    const above = [...groups.inset, ...groups.engrave].filter((s) => pocket.depth + s.depth > thickness - floor + 0.001 && pocket.section.intersect(s.section).area() > 0.001);
    if (above.length) {
      const needed = Math.ceil((pocket.depth + Math.max(...above.map((s) => s.depth)) + floor) * 5 - 1e-6) / 5;
      add("POCKET_FLOOR", "blocker", "thicknessMm", `Zwischen „${pocket.name}“ und der Vorderseite bleiben weniger als ${mmText(floor)} mm, die Tasche fehlt deshalb.`, `Anhänger mindestens ${mmText(needed)} mm dick machen.`);
      return false;
    }
    return true;
  });

  /* ---- Slabs ---- */

  // A hair wider: a colour that ends exactly on the edge of the body would leave paper-thin remains of the body colour
  const free = (s: Shape): Shape => {
    const section = grow(s.section, 0.05, true);
    return { ...s, section: keepout ? section.subtract(keepout) : section };
  };
  const areas = [...(groups.add.some((s) => s.material) ? groups.add : []), ...groups.region].map(free);
  const levels = new Set<number>([0, thickness]);
  if (shaped && maxInset) for (let i = 1; i < 8; i++) levels.add(round((thickness * i) / 8));
  else if (bevel > 0.05) {
    const steps = Math.min(4, Math.max(1, Math.ceil(bevel / TAG_PRINT.layer)));
    for (let i = 1; i <= steps; i++) {
      levels.add(round((i * bevel) / steps));
      levels.add(round(thickness - (i * bevel) / steps));
    }
  }
  for (const op of ["inset", "engrave"] as const) for (const s of groups[op]) levels.add(round(thickness - s.depth));
  for (const pocket of usedPockets) levels.add(round(pocket.depth));
  for (const side of ["top", "bottom"] as const) {
    const sizes = [...new Set(edgeGroups.filter((e) => e.side === side).map((e) => round(e.size)))];
    if (!sizes.length) continue;
    const size = Math.max(...sizes);
    const steps = edgeSteps(size);
    // Edges of different sizes share their steps, one print layer each: steps of their own would cut the whole tag into ever more slabs
    for (let i = 1; i <= steps; i++) {
      const depth = sizes.length === 1 ? (i * size) / steps : Math.min(size, i * TAG_PRINT.layer);
      levels.add(round(side === "top" ? thickness - depth : depth));
    }
  }
  for (const s of groups.relief) levels.add(round(thickness + s.depth));
  const heights = [...levels].sort((a, b) => a - b);
  // Depths of engravings and pockets add steps to the edges as well
  const edgeWork = edgeGroups.reduce((sum, e) => sum + e.points * heights.filter((z) => z <= thickness && (e.side === "top" ? thickness - z : z) < e.size).length, 0);
  if (corners * heights.length > MAX_CORNERS_ON_LEVELS || edgeWork > MAX_EDGE_WORK) {
    tooMuch();
    return null;
  }

  /** Later shapes lie on top of earlier ones; what is left over belongs to the body. */
  const divide = (whole: any, shapes: Shape[], rest: boolean): Map<number, any> => {
    const parts = new Map<number, any[]>();
    const give = (index: number, section: any) => {
      if (!isEmpty(section)) parts.set(index, [...(parts.get(index) ?? []), section]);
    };
    let left = whole;
    for (const s of [...shapes].reverse()) {
      if (isEmpty(left)) break;
      const part = left.intersect(s.section);
      if (isEmpty(part)) continue;
      give(s.material, part);
      left = left.subtract(part);
    }
    if (rest) give(0, left);
    return new Map([...parts].map(([index, list]) => [index, join(list)]));
  };

  const runs = new Map<number, Array<{ section: any; from: number; to: number }>>();
  const engraved = join(groups.engrave.map((s) => s.section));
  heights.slice(1).forEach((top, i) => {
    const bottom = heights[i]!;
    const z = (bottom + top) / 2;
    let parts: Map<number, any>;
    if (z < thickness) {
      const inset = insetAt(z);
      let whole = inset > 0.02 ? grow(base, -inset, sharp && shaped).subtract(cuts) : body;
      whole = treated(whole, z);
      const taken = [...groups.engrave.filter((s) => thickness - s.depth < z), ...usedPockets.filter((s) => z < s.depth)];
      if (taken.length) whole = whole.subtract(join(taken.map((s) => s.section)));
      parts = divide(whole, [...areas, ...groups.inset.filter((s) => thickness - s.depth < z)], true);
    } else {
      const shapes = groups.relief.filter((s) => thickness + s.depth > z);
      parts = divide(join(shapes.map((s) => s.section)).subtract(engraved), shapes, false);
    }
    for (const [index, section] of parts) {
      const list = runs.get(index) ?? [];
      const last = list[list.length - 1];
      if (last && last.to === bottom && Math.abs(last.section.area() - section.area()) < 1e-3 && section.subtract(last.section).area() < 1e-3) last.to = top;
      else list.push({ section, from: bottom, to: top });
      runs.set(index, list);
    }
  });
  const solids = new Map<number, any>(
    [...runs].map(([index, list]) => [index, Manifold.union(list.map((r) => r.section.extrude(r.to - r.from).translate([0, 0, r.from])))])
  );

  /* ---- Raised bodies ---- */

  for (const { layer, section, material } of raised) {
    let solid = raisedBody(wasm, layer, section).translate([0, 0, thickness]);
    const room = layer.op === "relief" ? motifSpace.subtract(engraved) : motifSpace;
    if (!covers(safety, section, 0.02)) {
      add("SOLID_OVER_EDGE", "warning", "layers", `„${layer.name}“ ragt über den Rand oder eine Öffnung und wird dort abgeschnitten.`, "Weiter in die Mitte schieben oder verkleinern.");
      if (movable(layer)) offer("SOLID_OVER_EDGE", layer, `„${layer.name}“ verschieben`, spot(layer, section, safety, 0.02));
    }
    solid = solid.intersect(room.extrude(layer.depth + 1).translate([0, 0, thickness]));
    if (solid.isEmpty()) continue;
    for (const [index, other] of solids) if (index !== material) solids.set(index, other.subtract(solid));
    solids.set(material, solids.has(material) ? solids.get(material).add(solid) : solid);
  }

  /* ---- What to look out for when printing ---- */

  const hides = (m: Flat, code: Flat) => {
    if (m.op === "cut" || m.op === "engrave" || m.solid || m.code) return true;
    const later = m.order > code.order;
    if (m.op === "relief") return code.op !== "relief" || m.depth > code.depth || (m.depth === code.depth && later);
    if (m.op === "inset") return code.op === "region" || (code.op === "inset" && later);
    return code.op === "region" && later;
  };
  for (const code of codes) {
    if (marks.some((m) => m !== code && hides(m, code) && !isEmpty(m.section.intersect(code.section))) || !covers(motifSpace, code.section, 0.02)) {
      add("QR_COVERED", "warning", "layers", "Ein anderes Teil oder der Rand verdeckt den QR-Code, dann lässt er sich nicht scannen.", "Den Code auf eine freie Fläche schieben.");
      if (code.layer && movable(code.layer)) {
        const hiding = marks.filter((m) => m !== code && hides(m, code));
        const room = hiding.length ? motifSpace.subtract(join(hiding.map((m) => m.section))) : motifSpace;
        offer("QR_COVERED", code.layer, `„${code.layer.name}“ verschieben`, spot(code.layer, code.section, room, 0.02));
      }
    }
  }

  let webMm: number | null = null;
  if (bores.length) {
    const rim = polygonsOf(base);
    // Openings that run into each other count as one
    const openings = pieces(cuts).filter((s) => !isEmpty(s.intersect(base)))
      .map((s) => ({ s, loops: polygonsOf(s), bore: bores.some((b) => !isEmpty(b.intersect(s))) }));
    const webs = openings.filter((o) => o.bore).map((o) => Math.min(
      covers(base, o.s) ? closestPoints(o.loops, rim).distance : 0,
      ...openings.filter((other) => other !== o).map((other) => closestPoints(o.loops, other.loops).distance)
    ));
    // An eye beside the body holds nothing
    webMm = bores.some((b) => isEmpty(b.intersect(base))) ? 0 : Math.min(...webs);
    if (webMm < TAG_PRINT.web - 0.005) {
      const code = webMm < MIN_WEB ? "EYE_WEAK" : "EYE_THIN";
      add(code, "warning", "layers",
        webMm < 0.005 ? "Eine Öse ist zum Rand hin offen." : `Neben einer Öse bleiben nur ${mmText(Math.round(webMm * 10) / 10)} mm Material stehen.`,
        `Öffnung verkleinern oder verschieben, bis ringsum ${mmText(TAG_PRINT.web)} mm bleiben.`);
      for (const { layer, section } of cutLayers) {
        if (!movable(layer) || !bores.includes(section)) continue;
        const room = openingRoom(section, TAG_PRINT.web);
        if (!covers(room, section)) offer(code, layer, `„${layer.name}“ verschieben`, spot(layer, section, room));
      }
    }
  }
  // A wall of nominal width measures a little less between the corners of round openings
  const core = grow(body, -TAG_PRINT.wall / 2 + 0.03);
  // Where a wall is thinner than that, its opening runs into the edge or into the next opening
  const holes = (s: any) => polygonsOf(s).filter((loop) => signedArea(loop) < -EMPTY_AREA).length;
  if (pieces(core).length > bodyPieces.length || isEmpty(core) || holes(core) < holes(body)) {
    add("BODY_THIN", "warning", "layers", `Der Grundkörper ist an einer Stelle schmaler als ${mmText(TAG_PRINT.wall)} mm und kann dort brechen.`, "Durchbrüche verkleinern oder die Form verbreitern.");
    for (const { layer, section } of cutLayers) {
      if (!movable(layer) || bores.includes(section)) continue;
      const room = openingRoom(section, TAG_PRINT.wall);
      if (!covers(room, section)) offer("BODY_THIN", layer, `„${layer.name}“ verschieben`, spot(layer, section, room));
    }
  }
  const fine = decoration.filter(({ section, points: n }) => n <= 3000 && isFine(section));
  if (fine.length) {
    add("DETAIL_FINE", "info", "layers", `Feine Linien in ${fine.slice(0, 3).map((f) => `„${f.name}“`).join(", ")} sind schmaler als die Düse und können im Druck fehlen.`, "Motiv vergrößern oder mit einer feineren Düse drucken.");
    for (const { layer, section } of fine) {
      if (layer?.path && layer.qr === undefined && movable(layer)) offer("DETAIL_FINE", layer, `„${layer.name}“ verstärken`, thicken(layer, section));
    }
  }

  const bodies = [...solids].filter(([, s]) => !s.isEmpty() && s.volume() > 1e-3).sort(([a], [b]) => a - b).map(([index, solid]) => ({ index, hex: colors[index]!, solid }));
  if (sunk.length > 0 && bodies.every((b) => looksAlike(b.hex, bodies[0]!.hex))) {
    add("FLAT_SAME_COLOR", "warning", "colors", "Ohne Relief sind Schrift und Motiv nur an ihrer Farbe zu erkennen, der ganze Anhänger hat aber fast dieselbe Farbe.", "Eine andere Farbe für Schrift und Motiv wählen oder mit Relief drucken.");
  } else if (p.flatMarking && p.family === "word" && looksAlike(p.colors[0], p.colors[2])) {
    add("FLAT_SAME_COLOR", "warning", "colors", "Ohne Relief sind Schrift und Motiv nur an ihrer Farbe zu erkennen, hier haben sie aber fast dieselbe Farbe wie die Fläche.", "Eine andere Farbe für Schrift und Motiv wählen oder mit Relief drucken.");
  }

  return {
    solids: bodies,
    outline,
    bores: bores.flatMap(polygonsOf),
    drawn: drawn.map((d) => ({ ...d, loops: tidy(d.loops) })),
    generated: generated.map((g) => ({ ...g, loops: tidy(g.loops) })),
    webMm,
    fixes,
  };
}

/** A raised body on the plane z = 0. All of them are convex in plan; other outlines are filled up to their hull. */
function raisedBody(wasm: any, layer: TagLayer, section: any): any {
  const { Manifold, CrossSection } = wasm;
  const hull = CrossSection.hull([section]);
  const loop = (hull.toPolygons() as Loops)[0]!;
  const area = signedArea(loop);
  const centre = loop.reduce<TagPoint>((c, [x, y], i) => {
    const [px, py] = loop[(i || loop.length) - 1]!;
    const cross = px * y - py * x;
    return [c[0] + ((px + x) * cross) / (6 * area), c[1] + ((py + y) * cross) / (6 * area)];
  }, [0, 0]);
  const outline = loop.map(([x, y]): TagPoint => [x - centre[0], y - centre[1]]);
  const flat = CrossSection.nonZero([outline]);
  const h = layer.depth;
  const stack = (rings: Array<[rise: number, scale: number]>) =>
    Manifold.hull(rings.flatMap(([rise, scale]) => outline.map(([x, y]) => [x * scale, y * scale, h * rise])));
  const arc = (steps: number, scale: (a: number) => number): Array<[number, number]> =>
    Array.from({ length: steps + 1 }, (_, i) => [Math.sin((i * Math.PI) / (2 * steps)), scale((i * Math.PI) / (2 * steps))]);
  let solid: any;
  switch (layer.solid) {
    case "dome": solid = stack(arc(12, Math.cos)); break;
    case "pinched": solid = stack(arc(10, (a) => Math.max(0, Math.cos(a)) ** 0.65)); break;
    case "point": solid = stack([[0, 1], [1, 0]]); break;
    case "bevel": solid = stack([[0, 1], [0.65, 1], [1, 0.69]]); break;
    case "crystal": solid = stack([[0, 1], [0.45, 1], [0.82, 0.72], [1, 0.42]]); break;
    case "tiered": solid = Manifold.union([flat.extrude(h * 0.34), flat.scale([0.76, 0.76]).extrude(h * 0.68), flat.scale([0.52, 0.52]).extrude(h)]); break;
    case "twist": solid = flat.extrude(h, 20, 45, [0.55, 0.55]); break;
    default: solid = flat.extrude(h);
  }
  return solid.translate([centre[0], centre[1], 0]);
}
