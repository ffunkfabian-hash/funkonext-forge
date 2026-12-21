/**
 * Opens project files of the Keychain Forge (".forge.json"). Such files come from anywhere, so every value is checked
 * before it is used, and what has no counterpart here is named instead of being dropped without a word.
 */
import {
  MAX_LAYER_LOOPS, MAX_LAYER_POINTS, MAX_TAG_LAYERS, MAX_TAG_TOTAL_POINTS, TAG_BODY_PROFILES, TAG_SOLID_PROFILES,
  decodeTagPath, encodeTagPath, type KeychainTagParameters, type TagLayer, type TagOperation,
} from "@funkonext/contracts";
import { DEFAULT_FONT_ID, listCuratedFonts, outlinesTooTangled, withManifoldScope } from "@funkonext/geometry";
import { DEFAULT_TAG_PARAMS, normalizeKeychainTagParameters } from "./keychain-tags.js";
import { listKeychainDesigns } from "./keychain-designs.js";
import { DEFAULT_GADGET_PARAMS, type Gadgets3dParameters } from "./gadgets-3d.js";
import { takenOverGadgetTemplates } from "./gadget-templates.js";

export const MAX_FORGE_FILE_BYTES = 5_000_000;
/** Diameter of the hole of the FORGE shapes, as their templates have it. */
const NOMINAL_HOLE = 6;
/** What one drawing may cost in the search for crossings, shared by all texts of a file (as in outline-ops). */
const GLYPH_CROSSINGS = 5000;
const GLYPH_COMPARED_EDGES = 12_000_000;
/** As many layers as the old studio allowed. */
const MAX_OLD_LAYERS = 50;

export interface ForgeFileResult {
  moduleId: "keychain-tags" | "gadgets-3d";
  title: string;
  parameters: Record<string, unknown>;
  /** What could not be taken over as it was, in plain words. */
  notes: string[];
  /** Names of a series, ready for the series of the new project. */
  seriesCsv?: string;
}

/** The file cannot be opened; the message says why. */
export class ForgeFileError extends Error {}

type Point = [number, number];
type Loops = Point[][];
type Box = [x0: number, y0: number, x1: number, y1: number];
const boxOf = (loops: Loops): Box => {
  const [xs, ys] = [loops.flat().map((p) => p[0]), loops.flat().map((p) => p[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const overlap = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const OPERATIONS: readonly TagOperation[] = ["add", "cut", "intersect", "region", "inset", "engrave", "relief"];
/** Operations whose layers carry a colour, and with it areas of other colours. */
const COLOURED: readonly TagOperation[] = ["add", "region", "inset", "relief"];

const fail = (message: string): never => {
  throw new ForgeFileError(message);
};
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const hex = (v: unknown): v is string => typeof v === "string" && /^#[\da-f]{6}$/i.test(v);
const text = (v: unknown, max: number, fallback: string) => (typeof v === "string" && v.trim() ? v.trim().replace(/[\u0000-\u001f]/g, "").slice(0, max) : fallback);

function readLoops(raw: unknown, where: string): Loops {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_LAYER_LOOPS) fail(`${where} hat keine gültigen Umrisse.`);
  let points = 0;
  const loops = (raw as unknown[]).map((loop) => {
    if (!Array.isArray(loop) || loop.length < 3) fail(`${where} hat keine gültigen Umrisse.`);
    points += (loop as unknown[]).length;
    if (points > MAX_LAYER_POINTS) fail(`${where} hat mehr als ${MAX_LAYER_POINTS} Punkte.`);
    return (loop as unknown[]).map((p): Point => {
      if (!Array.isArray(p) || p.length !== 2 || !num(p[0], -2, 2) || !num(p[1], -2, 2)) fail(`${where} hat keine gültigen Umrisse.`);
      return [(p as number[])[0]!, (p as number[])[1]!];
    });
  });
  return loops;
}

/** Small outlines such as squares of a QR code or holes keep all their points. */
const KEPT_POINTS = 8;
/** Every n-th point of the larger outlines, evenly spread; at least KEPT_POINTS of each stay. */
const fewerPoints = (loop: Point[], step: number): Point[] => {
  const count = Math.max(Math.min(loop.length, KEPT_POINTS), Math.ceil(loop.length / step));
  return count >= loop.length ? loop : Array.from({ length: count }, (_, i) => loop[Math.floor((i * loop.length) / count)]!);
};

/** Leaves out points evenly until the tag stays within the limits of the generator. */
function thinned(layers: TagLayer[], loopsOf: Map<TagLayer, Loops>): TagLayer[] {
  const all = [...loopsOf.values()].flat();
  const count = (step: number) => all.reduce((n, l) => n + fewerPoints(l, step).length, 0);
  if (count(1) <= MAX_TAG_TOTAL_POINTS) return layers;
  let step = 2;
  while (count(step) > MAX_TAG_TOTAL_POINTS) {
    if (++step > 400) fail(`Der Entwurf hat zu viele einzelne Umrisse; ein Anhänger hier kann höchstens ${MAX_TAG_TOTAL_POINTS} Punkte haben.`);
  }
  return layers.map((l) => {
    const loops = loopsOf.get(l);
    return loops ? { ...l, path: encodeTagPath(loops.map((loop) => fewerPoints(loop, step))) } : l;
  });
}

/**
 * Letters of a text: the old studio filled each glyph by its winding and joined all glyphs. That is done here once, on
 * opening, so that the outlines read the same when the layer is filled even-odd.
 */
async function fillGlyphs(doc: unknown): Promise<void> {
  if (!isRecord(doc) || !Array.isArray(doc.layers)) return;
  const jobs: Array<{ layer: Record<string, unknown>; where: string; loops: Loops; glyphs: Loops[] }> = [];
  (doc.layers as unknown[]).slice(0, MAX_OLD_LAYERS).forEach((value, n) => {
    if (!isRecord(value) || value.glyphStarts === undefined) return;
    const where = `Die Ebene „${text(value.name, 55, `Ebene ${n + 1}`)}“`;
    const loops = readLoops(value.loops, where);
    const starts = value.glyphStarts;
    if (!Array.isArray(starts) || starts[0] !== 0 || starts.some((s, i) => !Number.isInteger(s) || s < 0 || s >= loops.length || (i > 0 && s <= starts[i - 1]))) {
      fail(`${where} enthält eine ungültige Zuordnung der Buchstaben.`);
    }
    const ends = [...(starts as number[]).slice(1), loops.length];
    jobs.push({ layer: value, where, loops, glyphs: (starts as number[]).map((start, i) => loops.slice(start, ends[i])) });
  });
  if (!jobs.length) return;
  // One budget for the whole file: a tag holds this many points anyway, and the search for crossings, which stops
  // early, shares the effort that a single drawing may take
  const total = jobs.reduce((n, j) => n + j.loops.reduce((m, l) => m + l.length, 0), 0);
  if (total > MAX_TAG_TOTAL_POINTS) fail(`Der Entwurf hat zu viel Text: Seine Schriftzüge haben zusammen mehr als ${MAX_TAG_TOTAL_POINTS} Punkte.`);
  for (const job of jobs) {
    const share = job.loops.reduce((m, l) => m + l.length, 0) / total;
    // Outlines that cross themselves again and again would keep the kernel busy for a long time
    if (outlinesTooTangled(job.loops, Math.max(50, Math.floor(GLYPH_CROSSINGS * share)), Math.floor(GLYPH_COMPARED_EDGES * share))) {
      fail(`${job.where} hat Umrisse, die sich zu oft kreuzen.`);
    }
  }
  // In millimetres of a tenth of the field, where the kernel computes exactly enough
  const SCALE = 1000;
  const { filled } = await withManifoldScope((wasm) => ({
    filled: jobs.map(({ glyphs }) => {
      const sections = glyphs.map((g) => wasm.CrossSection.nonZero(g.map((loop) => loop.map(([x, y]): Point => [x * SCALE, y * SCALE]))));
      return (wasm.CrossSection.union(sections).toPolygons() as Point[][]).map((loop) => loop.map(([x, y]): Point => [x / SCALE, y / SCALE]));
    }),
  }));
  jobs.forEach(({ layer }, i) => {
    layer.loops = filled[i];
    delete layer.glyphStarts;
    // Filled and joined already; joining each outline on its own would close the counters of an o
    delete layer.combine;
  });
}

/** A design of the studio: layers of outlines, as the tags here are made. */
function readDesign(doc: unknown, notes: Set<string>): KeychainTagParameters {
  if (!isRecord(doc) || !Array.isArray(doc.layers)) fail("Die Datei enthält keinen Entwurf.");
  const d = doc as Record<string, unknown>;
  if (!num(d.thickness, 1.2, 16) || !Array.isArray(d.colors) || d.colors.length !== 3 || !d.colors.every(hex)) {
    fail("Stärke oder Farben des Entwurfs fehlen oder sind ungültig.");
  }
  const raw = d.layers as unknown[];
  if (raw.length > MAX_OLD_LAYERS) fail(`Der Entwurf hat mehr als ${MAX_OLD_LAYERS} Ebenen.`);

  const layers: TagLayer[] = [];
  const loopsOf = new Map<TagLayer, Loops>();
  const push = (layer: TagLayer, loops: Loops) => {
    if (layers.length >= MAX_TAG_LAYERS) fail(`Mit seinen Farbflächen hätte der Entwurf mehr als ${MAX_TAG_LAYERS} Ebenen.`);
    layers.push(layer);
    loopsOf.set(layer, loops);
  };

  raw.forEach((value, n) => {
    if (!isRecord(value)) fail(`Ebene ${n + 1} ist ungültig.`);
    const l = value as Record<string, unknown>;
    const name = text(l.name, 55, `Ebene ${n + 1}`);
    const where = `Die Ebene „${name}“`;
    const op = l.op as TagOperation;
    if (!OPERATIONS.includes(op)) fail(`${where} hat eine unbekannte Wirkung.`);
    if (!num(l.w, 0.15, 200) || !num(l.h, 0.15, 200) || !num(l.x, -150, 150) || !num(l.y, -150, 150) || !num(l.angle, -360, 360) || !num(l.depth, 0.2, 5)) {
      fail(`${where} hat ungültige Maße.`);
    }
    const loops = readLoops(l.loops, where);
    const frame = { w: l.w as number, h: l.h as number, x: l.x as number, y: l.y as number, angle: l.angle as number, depth: l.depth as number };
    const back = op === "engrave" && l.face === "bottom";
    const hidden = l.hidden === true ? { hidden: true } : {};
    const role = typeof l.role === "string" && /^[a-z0-9-]{1,40}$/.test(l.role) ? l.role : undefined;
    if (l.mountKind !== undefined || l.moduleFastening !== undefined || role?.startsWith("module-")) {
      notes.add("Befestigungen und Aufnahmen für Rückseitenmodule sind als feste Formen übernommen. Neu verschieben lassen sie sich nicht; im Editor kannst du sie löschen und neu anbringen.");
    }
    if (l.outline !== undefined) notes.add(`„${name}“ war nur als Randlinie gezeichnet und ist jetzt eine volle Fläche.`);
    const solid = op === "relief" && TAG_SOLID_PROFILES.includes(l.solidProfile as never) ? (l.solidProfile as TagLayer["solid"]) : undefined;
    const material = Number.isInteger(l.material) && num(l.material, 0, 2) ? (l.material as 0 | 1 | 2) : undefined;
    const main: TagLayer = {
      id: `layer-${layers.length + 1}`, name, op, ...(role ? { role } : {}), path: encodeTagPath(loops),
      ...(l.combine === "union" ? { merge: true } : {}), ...frame,
      ...(material !== undefined ? { material } : {}), ...(hex(l.color) ? { color: (l.color as string).toUpperCase() } : {}),
      ...(back ? { back: true } : {}), ...(solid ? { solid } : {}), ...hidden,
    };
    push(main, loops);

    // Areas in other colours lie on top of the layer, a later one over an earlier one. Each area is filled even-odd
    // on its own, so neighbours of one colour share a layer only where they do not overlap.
    const faces = Array.isArray(l.faceColors) && COLOURED.includes(op) ? (l.faceColors as unknown[]).slice(0, 600) : [];
    const byColour: Array<[color: string, loops: Loops, boxes: Box[]]> = [];
    for (const face of faces) {
      if (!isRecord(face) || !hex(face.color)) fail(`${where} hat eine ungültige Farbfläche.`);
      const f = face as { color: string; loops: unknown };
      const color = f.color.toUpperCase();
      const own = readLoops(f.loops, where);
      const box = boxOf(own);
      const last = byColour.at(-1);
      const fits = (into: Loops) => into.length + own.length <= MAX_LAYER_LOOPS && [...into, ...own].reduce((s, loop) => s + loop.length, 0) <= MAX_LAYER_POINTS;
      if (last && last[0] === color && fits(last[1]) && !last[2].some((b) => overlap(b, box))) {
        last[1].push(...own);
        last[2].push(box);
      } else byColour.push([color, own, [box]]);
    }
    let k = 0;
    for (const [color, faceLoops] of byColour) {
      const face: TagLayer = { id: `layer-${layers.length + 1}`, name: `${name} · Farbe ${++k}`.slice(0, 60), op, path: encodeTagPath(faceLoops), ...frame, color, ...hidden };
      push(face, faceLoops);
    }
    // Raised dark squares of a QR code
    if (num(l.qrHeight, 0.2, 1.2) && byColour.length === 1) {
      const [color, faceLoops] = [...byColour][0]!;
      const raised: TagLayer = { id: `layer-${layers.length + 1}`, name: `${name} · erhaben`.slice(0, 60), op: "relief", path: encodeTagPath(faceLoops), ...frame, depth: l.qrHeight as number, color, ...hidden };
      push(raised, faceLoops);
    }
  });

  if (Array.isArray(d.edgeTreatments) && d.edgeTreatments.length) notes.add("Runde und abgeschrägte Kanten setzt du im Editor unter „Kanten“ neu, sie werden dort anders beschrieben.");
  if (d.sculpted3d !== undefined) notes.add("Der 3D-Körper des Entwurfs fehlt. 3D-Körper findest du in den Vorlagen unter „3D-Körper und Gadgets“.");

  const all = thinned(layers, loopsOf);
  if (all !== layers) notes.add("Der Entwurf hatte mehr Punkte, als ein Anhänger hier haben kann. Seine Umrisse sind etwas gröber geworden.");
  const bodyProfile = TAG_BODY_PROFILES.some((b) => b.id === d.bodyProfile) ? d.bodyProfile : "flat";
  const params = normalizeKeychainTagParameters({
    ...DEFAULT_TAG_PARAMS,
    family: "design",
    name: text(d.name, 60, "Schlüsselanhänger"),
    thicknessMm: d.thickness,
    bevelMm: num(d.bevel, 0, 1.2) ? d.bevel : 0,
    eyeClearanceMm: num(d.eyeClearance, 0, 8) ? d.eyeClearance : 0,
    bodyProfile,
    colors: (d.colors as string[]).map((c) => c.toUpperCase()),
    layers: all,
  });
  if (params.layers.length !== all.length) fail("Einige Ebenen des Entwurfs lassen sich nicht lesen.");
  if (!params.layers.some((l) => l.op === "add" && !l.hidden)) fail("Der Entwurf hat keinen Grundkörper.");
  return params;
}

/** The font of the same family, bold if the series was. */
function fontOf(old: unknown, notes: Set<string>, bold: boolean): string {
  const family = typeof old === "string" ? OLD_FONTS[old] : undefined;
  const found = family && listCuratedFonts().find((f) => f.family === family && f.bold === bold && !f.italic);
  if (!found) notes.add("Die Schrift der Serie gibt es hier nicht, sie ist durch DejaVu Sans ersetzt.");
  return found ? found.fontAssetId : DEFAULT_FONT_ID;
}
const OLD_FONTS: Record<string, string> = {
  alegreya: "Alegreya", asap: "Asap", atkinsonhyperlegiblenext: "Atkinson Hyperlegible Next", barlow: "Barlow", bitter: "Bitter",
  cabin: "Cabin", cormorantgaramond: "Cormorant Garamond", dmsans: "DM Sans", exo2: "Exo 2", firasans: "Fira Sans",
  fraunces: "Fraunces", grandstander: "Grandstander", inter: "Inter", jetbrainsmono: "JetBrains Mono", lora: "Lora",
  montserrat: "Montserrat", nunito: "Nunito", robotomono: "Roboto Mono", rubik: "Rubik", saira: "Saira",
  sourceserif4: "Source Serif 4", spacemono: "Space Mono", spectral: "Spectral", urbanist: "Urbanist", vollkorn: "Vollkorn", worksans: "Work Sans",
};

/** The cells of a line, read as the old series read them. */
function cellsOf(line: string, delimiter: string): string[] | null {
  const cells: string[] = [];
  let [cell, quoted] = ["", false];
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === delimiter && !quoted) {
      cells.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  if (quoted) return null;
  cells.push(cell.trim());
  return cells;
}

const OLD_COLUMNS: Record<string, string> = { name: "Name", qr: "QR", link: "QR", anzahl: "Anzahl", nummer: "Nummer", team: "Team", datum: "Datum" };
const COLUMNS = ["Name", "QR", "Anzahl", "Nummer", "Team", "Datum"];

/** Names, one per line, as a table with the columns Name, QR, Anzahl, Nummer, Team and Datum. As before, a row without a number counts. */
function seriesTable(names: string): { csv: string; first: string; codes: boolean } {
  // Like the old series, a missing number is the number of the line, empty lines included
  const lines = names.replace(/^\ufeff/, "").split(/\r?\n/).flatMap((line, i) => (line.trim() ? [{ line, at: i + 1 }] : []));
  if (!lines.length) return { csv: "", first: "", codes: false };
  const delimiter = lines[0]!.line.includes(";") ? ";" : ",";
  const head = cellsOf(lines[0]!.line, delimiter);
  const headed = head?.[0]?.toLowerCase() === "name";
  const columns = headed ? head!.map((h) => OLD_COLUMNS[h.toLowerCase()]) : COLUMNS;
  const data = headed ? lines.slice(1) : lines;
  const rows = data.map(({ line }) => cellsOf(line, delimiter));
  if (columns.some((c) => !c) || rows.some((r) => !r)) fail("Die Namensliste der Serie lässt sich nicht lesen. Erlaubt sind die Spalten Name, QR, Anzahl, Nummer, Team und Datum.");
  const quote = (v: string) => (/[;,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const records = rows.map((cells, i) => {
    const record = Object.fromEntries(columns.map((c, k) => [c, cells![k] ?? ""]));
    return { ...record, Nummer: record.Nummer || String(data[i]!.at - (headed ? 1 : 0)) } as Record<string, string>;
  });
  return {
    csv: [COLUMNS.join(";"), ...records.map((r) => COLUMNS.map((c) => quote(r[c] ?? "")).join(";"))].join("\n"),
    first: records[0]?.Name ?? "",
    codes: records.some((r) => r.QR),
  };
}

/** The old pattern of the lettering with the columns of the table, such as `Team {Team}: {Name}`. */
function seriesText(pattern: unknown, first: string): string {
  const old = typeof pattern === "string" ? pattern.trim() : "";
  const mapped = old.replace(/\{(name|number|team|date)\}/g, (_, key: string) => `{${({ name: "Name", number: "Nummer", team: "Team", date: "Datum" } as Record<string, string>)[key]}}`);
  // Only a name: the column "Name" fills it, and the editor shows the first one
  return !mapped || mapped === "{Name}" ? (first || "Name").slice(0, 40) : mapped.slice(0, 80);
}

function readSeries(payload: Record<string, unknown>, notes: Set<string>): Omit<ForgeFileResult, "title" | "moduleId"> {
  const f = payload.fields;
  if (!isRecord(f) || typeof f.names !== "string" || f.names.length > 40_000) fail("Die Einstellungen der Namensserie fehlen.");
  const fields = f as Record<string, unknown>;
  const { csv, first, codes } = seriesTable(fields.names as string);
  const lettering = seriesText(fields.pattern, first);
  if (csv) notes.add("Die Namen stehen unten unter „Namensserie“ bereit.");
  if (codes) notes.add("Für die QR-Codes der Serie fügst du im Editor eine QR-Ebene mit dem Inhalt {QR} ein.");
  const template = payload.template ?? (fields.template === "current" ? fail("Die Studio-Vorlage der Namensserie fehlt.") : undefined);
  if (template !== undefined) {
    const design = readDesign(template, notes);
    return { parameters: withSeriesLabel(design, lettering, fontOf(fields.font, notes, fields.bold === true), fields.letterHeight) as unknown as Record<string, unknown>, notes: [], seriesCsv: csv };
  }
  if (!num(fields.thickness, 2.4, 8) || !num(fields.letterHeight, 8, 19) || !hex(fields.baseColor) || !hex(fields.textColor)) {
    fail("Die Einstellungen der Namensserie sind ungültig.");
  }
  const params: KeychainTagParameters = {
    ...DEFAULT_TAG_PARAMS,
    family: "word",
    name: "Namensserie",
    thicknessMm: fields.thickness as number,
    colors: [(fields.baseColor as string).toUpperCase(), DEFAULT_TAG_PARAMS.colors[1], (fields.textColor as string).toUpperCase()],
    word: { ...DEFAULT_TAG_PARAMS.word, text: lettering, fontId: fontOf(fields.font, notes, fields.bold === true), heightMm: fields.letterHeight as number, base: fields.template === "capsule" ? "capsule" : "plate" },
  };
  notes.add("Die Größe der Anhänger richtet sich jetzt nach dem Namen.");
  return { parameters: normalizeKeychainTagParameters(params as unknown as Record<string, unknown>) as unknown as Record<string, unknown>, notes: [], seriesCsv: csv };
}

/**
 * The old series wrote each name onto the template, right of the eye at 62 % of the length, as a raised text in the
 * third colour. Here that is a text layer, which the series fills.
 */
function withSeriesLabel(design: KeychainTagParameters, lettering: string, fontId: string, height: unknown): KeychainTagParameters {
  // The bounds of the bodies as they are placed: scaled, turned the way the generator turns, moved
  const points = design.layers.filter((l) => l.op === "add" && !l.hidden && l.path).flatMap((l) => {
    const [c, s] = [Math.cos((l.angle * Math.PI) / 180), Math.sin((l.angle * Math.PI) / 180)];
    return decodeTagPath(l.path!).flat().map(([u, v]): Point => {
      const [px, py] = [(u * l.w) / 2, (v * l.h) / 2];
      return [l.x + px * c - py * s, l.y + px * s + py * c];
    });
  });
  const [x0, x1] = [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))];
  const x = x0 + (x1 - x0) * 0.62;
  const label: TagLayer = {
    id: `layer-${design.layers.length + 1}`, name: "Serienbeschriftung", op: "relief", text: lettering, fontId,
    w: Math.max(4, 2 * (x1 - x) - 4), h: Math.min(num(height, 4, 19) ? height : 10, (y1 - y0) * 0.6), x, y: (y0 + y1) / 2, angle: 0, depth: 0.64, material: 2,
  };
  const params = normalizeKeychainTagParameters({ ...design, layers: [...design.layers, label] } as unknown as Record<string, unknown>);
  if (params.layers.length !== design.layers.length + 1) fail("Die Vorlage der Serie hat keinen Platz für eine weitere Ebene.");
  return params;
}

/** One of the FORGE shapes with its old sizes; the patterns of the random shapes are made anew. */
function readClassic(payload: Record<string, unknown>, notes: Set<string>): Record<string, unknown> {
  const s = payload.settings;
  if (!isRecord(s)) fail("Die Einstellungen des FORGE-Anhängers fehlen.");
  const settings = s as Record<string, unknown>;
  const design = listKeychainDesigns().find((d) => d.formerId === settings.model);
  if (!design) fail("Diese FORGE-Form gibt es nicht.");
  const [length, width] = [settings.length ?? design!.sizeMm[0], settings.width ?? design!.sizeMm[1]];
  const hole = settings.hole ?? NOMINAL_HOLE;
  const holeWidth = settings.holeWidth ?? hole;
  if (!num(length, 20, 160) || !num(width, 10, 80) || !num(settings.thickness, 1.2, 8) || !num(hole, 3, 10) || !num(holeWidth, 3, 20)) fail("Die Maße des FORGE-Anhängers sind ungültig.");
  if (settings.holeShape === "slot") notes.add("Das Langloch ist als ovales Loch übernommen.");
  if (num(settings.eyeFlare, 0.01, 8)) notes.add("Die Verbreiterung der Öse gibt es hier nicht. Ist die Öse zu schmal, verbreitere die Außenkontur im Editor.");
  if (settings.mode === "seed") notes.add("Die Muster und Löcher aus dem alten Zufallsgenerator lassen sich nicht genau so wiederholen. Übernommen ist die Grundform; mit „Überrasch mich“ würfelst du neue Muster.");
  const base = design!.parameters();
  // Length and width were set apart, the hole keeps its own size
  const [fx, fy] = [(length as number) / design!.sizeMm[0], (width as number) / design!.sizeMm[1]];
  const relief = num(settings.relief, 0.2, 4) ? settings.relief : undefined;
  return {
    ...base,
    thicknessMm: settings.thickness,
    ...(Array.isArray(settings.colors) && settings.colors.length === 3 && settings.colors.every(hex) ? { colors: settings.colors.map((c: string) => c.toUpperCase()) } : {}),
    layers: base.layers.map((l) => ({
      ...l,
      x: l.x * fx, y: l.y * fy,
      ...(l.role === "bore" ? { w: (l.w * (hole as number)) / NOMINAL_HOLE, h: (l.h * (holeWidth as number)) / NOMINAL_HOLE } : { w: l.w * fx, h: l.h * fy }),
      ...(relief !== undefined && l.op === "relief" ? { depth: relief } : {}),
    })),
  };
}

/** The shopping chip in its holder with sprung rails. */
function readToken(payload: Record<string, unknown>): Record<string, unknown> {
  const s = payload.settings;
  if (!isRecord(s)) fail("Die Einstellungen des Einkaufschips fehlen.");
  const t = s as Record<string, unknown>;
  if (!num(t.diameter, 20, 29) || !num(t.thickness, 1.8, 3.2) || !num(t.eye, 4, 8) || !num(t.eyeLength, 4, 14) || !num(t.lateral, 0.18, 0.7) || !num(t.vertical, 0.2, 0.75)) {
    fail("Die Maße des Einkaufschips sind ungültig.");
  }
  if (!hex(t.holderColor) || !hex(t.chipColor) || !["light", "standard", "firm"].includes(t.grip as string)) fail("Farben oder Haltekraft des Einkaufschips sind ungültig.");
  const initials = typeof t.initials === "string" && /^[A-ZÄÖÜ0-9]{0,3}$/.test(t.initials) ? t.initials : "";
  const slides = takenOverGadgetTemplates(DEFAULT_GADGET_PARAMS).filter((g) => g.parameters.gadgetFamily === "coin_slide");
  const motif = typeof t.motifId === "string" ? /^EC-(\d{2})$/.exec(t.motifId) : null;
  const template = slides[motif ? Number(motif[1]) - 1 : 0] ?? slides[0]!;
  const p: Gadgets3dParameters = template.parameters;
  return {
    ...p,
    coinDiameterMm: t.diameter, coinThicknessMm: t.thickness, coinSideClearanceMm: t.lateral, coinTopClearanceMm: t.vertical,
    slideGrip: t.grip, ringMm: t.eye, ringLengthMm: Math.max(t.eye as number, t.eyeLength as number), monogramText: initials,
    inlayAccent: Boolean(initials || motif),
    materials: { ...p.materials, bodyHex: (t.chipColor as string).toUpperCase(), holderHex: (t.holderColor as string).toUpperCase(), accentHex: (t.holderColor as string).toUpperCase() },
  };
}

export async function readForgeFile(raw: string): Promise<ForgeFileResult> {
  if (raw.length > MAX_FORGE_FILE_BYTES) fail("Die Projektdatei ist größer als 5 MB.");
  let input: unknown;
  try {
    // Keys that would reach the prototype of an object are left out
    input = JSON.parse(raw, (key, value) => (key === "__proto__" || key === "constructor" || key === "prototype" ? undefined : value));
  } catch {
    fail("Die Datei enthält kein gültiges JSON.");
  }
  if (!isRecord(input)) fail("Das ist keine Projektdatei der Keychain Forge.");
  let file = input as Record<string, unknown>;
  // Files of the first versions held the design itself
  if (file.format !== "keychain-forge" && file.version === 1 && Array.isArray(file.layers)) {
    file = { format: "keychain-forge", formatVersion: 1, kind: "studio", title: file.name, payload: { document: file } };
  }
  if (file.format !== "keychain-forge") fail("Das ist keine Projektdatei der Keychain Forge.");
  if (file.formatVersion !== 1) fail("Diese Version der Projektdatei kennt die Funkonext Forge noch nicht.");
  if (!isRecord(file.payload)) fail("Die Projektdatei ist leer.");
  const payload = file.payload as Record<string, unknown>;
  const title = text(file.title, 80, "Schlüsselanhänger");
  const notes = new Set<string>();
  switch (file.kind) {
    case "studio":
      await fillGlyphs(payload.document);
      return { moduleId: "keychain-tags", title, parameters: readDesign(payload.document, notes) as unknown as Record<string, unknown>, notes: [...notes] };
    case "series": {
      // The old series wrote the names in place of the texts of its template
      if (isRecord(payload.template) && Array.isArray(payload.template.layers)) {
        payload.template = { ...payload.template, layers: payload.template.layers.filter((l) => !(isRecord(l) && (l.role === "text" || l.role === "typography"))) };
      }
      await fillGlyphs(payload.template);
      const made = readSeries(payload, notes);
      return { moduleId: "keychain-tags", title, ...made, notes: [...notes] };
    }
    case "classic":
      return { moduleId: "keychain-tags", title, parameters: readClassic(payload, notes), notes: [...notes] };
    case "token":
      return { moduleId: "gadgets-3d", title, parameters: readToken(payload), notes: [...notes] };
    default:
      return fail("Diese Art von Projekt kennt die Funkonext Forge nicht.");
  }
}
