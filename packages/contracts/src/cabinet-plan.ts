/**
 * Schrank Forge: Plan eines Schubladen- oder Schrankfachs mit gedruckten Modulen.
 *
 * Nachbau der Schrank Forge aus Keychain Forge 1.39–1.44. Der Quelltext des Originals ist verloren; Format, Modultypen,
 * Maße und Texte stammen aus den Abnahmeunterlagen (Pläne `plan.schrank.json`, Druckpakete mit Stückliste, Druckanleitung
 * und STLs, Browsertests und Bildschirmfotos). Wo nur Bilder Auskunft geben, steht es am Wert.
 *
 * Koordinaten des Plans: Millimeter im Innenraum (Schrankmaß minus Randspiel auf jeder Seite), Nullpunkt hinten links,
 * x nach rechts, y nach vorn. Jedes Modul belegt im Plan ein Feld `w × d`; das gedruckte Teil ist auf jeder Seite
 * 0,5 mm kleiner (aus den Stücklisten: Feld 150 × 120 → Teil 149 × 119 an Schrankposition Randspiel + x + 0,5).
 *
 * Reine Logik ohne Abhängigkeiten: Browser und Server rechnen damit dieselben Prüfungen, Kacheln und Druckplatten.
 */
import { CABINET_LABEL_NOTDEF_POINTS, CABINET_LABEL_POINT_RUNS } from "./cabinet-label-costs.js";
import { getPrinterProfile, resolvePrinterProfileId, type PrinterProfileId } from "./platform-foundation.js";
import type { GeometryPart } from "./types.js";

export const CABINET_FILE_SCHEMA = 1 as const;
export const CABINET_FILE_EXTENSION = ".schrank.json" as const;
/** Größte Projektdatei, die gelesen wird. Ein Plan mit allen Modulen hat rund 20 KB. */
export const MAX_CABINET_FILE_BYTES = 256 * 1024;
export const MAX_CABINET_ITEMS = 60;
export const MAX_CABINET_LABEL_CHARS = 24;
export const MAX_CABINET_NAME_CHARS = 60;
/**
 * Höchstens so viele gedruckte Teile (Module plus Kacheln der Bodenmatte) je Plan. Der größte Plan aus den
 * Abnahmeunterlagen („mini-mit-boden“, 1.39) hat 21 Teile; 200 lässt fast zehnmal so viel Raum, hält ein Druckpaket
 * aber unter wenigen Sekunden. Ohne Grenze ließe eine große Bodenmatte auf einem winzigen Bett Tausende Kacheln entstehen.
 */
export const MAX_CABINET_PIECES = 200;
/**
 * Höchstens so viele Dreiecke haben alle Teile eines Plans zusammen (`cabinetTriangleEstimate`). Die Grenze gilt für den
 * Plan und damit gleich für 3D-Montage und Druckpaket: ein Plan, der sich ansehen, aber nicht drucken ließe (oder
 * umgekehrt), wäre nicht zu erklären, und das Paket enthält den Plan zum Wiederöffnen. Gemessen kostet ein Plan an der
 * Grenze den Rechen-Thread 0,7 s je 3D-Montage und 1,6 s je Druckpaket; die Montage ist 5,5 MB groß (komprimiert
 * 0,5 MB), das Paket 2,9 MB. Ohne Grenze ergaben 59 Fächer-, Mulden- und Schildmodule 660.000 Dreiecke und ein
 * einziges Schild aus 24 verschnörkelten Zeichen 341.000. Die Archivpläne und Vorlagen liegen unter 9.000.
 */
export const MAX_CABINET_TRIANGLES = 150_000;
/** Viertelkreise der Ecken mit 6 Abschnitten, Mulden mit 36 wie im Original (STL „Rundteile“: Ecken alle 15°, Mulden alle 10°). */
export const CABINET_ARC_STEPS = 6;
export const CABINET_CIRCLE_SEGMENTS = 36;
/** Kleinstes nutzbares Druckbett (je Seite, nach Abzug des Rands). Darunter werden aus Bodenmatten zu viele Kacheln. */
export const MIN_CABINET_BED_MM = 100;

/** Aus den Stücklisten: 150 mm Feld → 149 mm Teil. */
export const CABINET_PART_INSET_MM = 0.5;
/** Fuge zwischen zwei Bodenkacheln (aus den Kachelpositionen der Stückliste „mini-mit-boden“). */
export const CABINET_TILE_GAP_MM = 0.35;
/** Abstand der Teile auf einer Druckplatte (aus den 3MF-Platten: 174 → 177 mm). */
export const CABINET_PLATE_GAP_MM = 3;
/** Boden des Verbindungsclips (aus den STLs der Clip-Passprobe). */
export const CABINET_CLIP_FLOOR_MM = 2.4;
/** Die Schrift steht 0,8 mm über dem Schild (aus der STL „Schild“: 3 → 3,8 mm). */
export const CABINET_LABEL_RELIEF_MM = 0.8;
/** Spiele der Clip-Passprobe (aus der Stückliste der Passprobe). */
export const CABINET_CLIP_PROBE_PLAYS = [0.2, 0.35, 0.5, 0.7] as const;

export type CabinetModuleType =
  | "tray"
  | "compartments"
  | "bin"
  | "channel"
  | "bottles"
  | "cables"
  | "divider"
  | "liner"
  | "label"
  | "clip";

export type CabinetCategory = "Behälter" | "Halter" | "Zubehör";
export type CabinetField = "wall" | "cols" | "rows" | "hole" | "label" | "play";

export interface CabinetRoom {
  /** Innenbreite des Schrankfachs (mm). */
  w: number;
  /** Innentiefe (mm). */
  d: number;
  /** Lichte Höhe (mm). */
  h: number;
  /** Randspiel zu den Schrankwänden, je Seite (mm). */
  clearance: number;
  /** Raster beim Ziehen und mit den Pfeiltasten (mm). */
  snap: number;
}

export interface CabinetItem {
  id: number;
  type: CabinetModuleType;
  name: string;
  w: number;
  d: number;
  h: number;
  x: number;
  y: number;
  turn: boolean;
  /** Farbe 0–3 (im Original „AMS-Slot“ S1–S4). */
  slot: number;
  wall: number;
  cols: number;
  rows: number;
  hole: number;
  label: string;
  /** Text of a label cut into its smooth top instead of raised; every part has one colour only. */
  flatMarking?: true;
  play: number;
}

export interface CabinetPlan {
  schema: typeof CABINET_FILE_SCHEMA;
  name: string;
  room: CabinetRoom;
  /** Druckerprofil der Funkonext Forge. Alte Dateien schreiben „mini“ oder „a1“. */
  printer: PrinterProfileId;
  /** Rand je Seite auf der Druckplatte (mm). */
  margin: number;
  /** Druckplatten nach Farbe trennen („Filamentwechsel: nach Farbe gruppieren“). */
  groupSlots: boolean;
  items: CabinetItem[];
  nextId: number;
}

export interface CabinetModuleInfo {
  type: CabinetModuleType;
  label: string;
  summary: string;
  category: CabinetCategory;
  /** Felder, die das Modul nutzt, in der Reihenfolge der Eigenschaften. */
  fields: CabinetField[];
  defaults: Pick<CabinetItem, "w" | "d" | "h" | "wall" | "cols" | "rows" | "hole" | "label" | "play">;
  /** Woher die Form stammt. */
  source: string;
}

const BASE = { wall: 2.4, cols: 3, rows: 2, hole: 32, label: "VORRAT", play: 0.4 } as const;

/** Die zehn Modultypen in der Reihenfolge der Bibliothek (Bildschirmfotos 1.39 und 1.44). */
export const CABINET_MODULES: readonly CabinetModuleInfo[] = [
  {
    type: "tray", label: "Schale", summary: "Offenes Fach", category: "Behälter", fields: ["wall"],
    defaults: { ...BASE, w: 100, d: 120, h: 35 },
    source: "STL „Alltag“, „Zubehör“, „Probe A“",
  },
  {
    type: "compartments", label: "Fächerbox", summary: "Variables Innenraster", category: "Behälter", fields: ["wall", "cols", "rows"],
    defaults: { ...BASE, w: 150, d: 120, h: 34 },
    source: "STL „Kleinteile“, „Reserve“",
  },
  {
    type: "bin", label: "Griffbox", summary: "Abgesenkte Vorderseite", category: "Behälter", fields: ["wall"],
    defaults: { ...BASE, w: 120, d: 120, h: 62 },
    source: "STL „Vorrat“",
  },
  {
    type: "channel", label: "Langschale", summary: "Für Besteck und Werkzeuge", category: "Behälter", fields: ["wall"],
    defaults: { ...BASE, w: 80, d: 170, h: 30 },
    source: "STL „Werkzeug“",
  },
  {
    type: "bottles", label: "Rundhalter", summary: "Runde Mulden nach Maß", category: "Halter", fields: ["wall", "cols", "rows", "hole"],
    defaults: { ...BASE, w: 130, d: 90, h: 27, cols: 2, rows: 1 },
    source: "STL „Rundteile“",
  },
  {
    type: "cables", label: "Kabelkamm", summary: "Offene Führungen", category: "Halter", fields: ["wall", "cols", "hole"],
    defaults: { ...BASE, w: 130, d: 40, h: 20, cols: 5, hole: 6 },
    source: "STL „Kabel“",
  },
  {
    type: "divider", label: "Trennsteg", summary: "Freistehend mit Fuß", category: "Halter", fields: ["wall"],
    defaults: { ...BASE, w: 120, d: 30, h: 40 },
    source: "nachgebaut nach Bild (kein STL im Archiv)",
  },
  {
    type: "liner", label: "Bodenmatte", summary: "Wird bei Bedarf gekachelt", category: "Zubehör", fields: [],
    defaults: { ...BASE, w: 456, d: 356, h: 3 },
    source: "STL „Schrankboden 1/12“ bis „12/12“",
  },
  {
    type: "label", label: "Schild", summary: "Mit eigenem Text", category: "Zubehör", fields: ["label"],
    defaults: { ...BASE, w: 80, d: 28, h: 3, label: "SCHILD" },
    source: "STL „Schild“",
  },
  {
    type: "clip", label: "Verbindungsclip", summary: "Für zwei gleiche Schalenränder", category: "Zubehör", fields: ["wall", "play"],
    defaults: { ...BASE, w: 22, d: 13.6, h: 7.4 },
    source: "STL „Clip Spiel 0,2 mm“ bis „0,7 mm“",
  },
];

export const CABINET_MODULE_TYPES = CABINET_MODULES.map((m) => m.type);
const MODULES_BY_TYPE = new Map(CABINET_MODULES.map((m) => [m.type, m] as const));
export function cabinetModule(type: CabinetModuleType): CabinetModuleInfo {
  return MODULES_BY_TYPE.get(type)!;
}
export const isCabinetModuleType = (v: unknown): v is CabinetModuleType =>
  typeof v === "string" && MODULES_BY_TYPE.has(v as CabinetModuleType);

/** Farben der Druckplatten (aus den 3MF-Dateien der Druckpakete). Im Original hießen sie AMS-Slots S1–S4. */
export const CABINET_COLORS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: "Salbei", hex: "#679286" },
  { name: "Ocker", hex: "#D7A45F" },
  { name: "Sand", hex: "#D9C8A9" },
  { name: "Schiefer", hex: "#738390" },
];
export const cabinetColorText = (slot: number) => `Farbe ${slot + 1}`;

/** Grenzen, die eine Datei oder Eingabe einhalten muss. Alles darüber hinaus ist ein Fehler, kein Hinweis. */
export const CABINET_BOUNDS = {
  room: { w: [50, 2000], d: [50, 2000], h: [10, 1000], clearance: [0, 20], snap: [1, 100] },
  margin: [0, 30],
  item: {
    w: [10, 2000], d: [10, 2000], h: [1, 500], x: [-2000, 4000], y: [-2000, 4000],
    wall: [1.2, 6], cols: [1, 12], rows: [1, 8], hole: [2, 150], play: [0.1, 1.2],
  },
} as const;

/** Mindestmaße, unter denen ein Modul nicht mehr sinnvoll druckt (eigene Festlegung, im Original unbekannt). */
const MIN_CELL_MM = 8;
const MIN_WEB_MM = 1.2;

// ---------------------------------------------------------------------------------------------------------------
// Vorlagen

type ItemSeed = Partial<CabinetItem> & Pick<CabinetItem, "type" | "name" | "w" | "d" | "h" | "x" | "y">;

export interface CabinetTemplate {
  id: string;
  title: string;
  /** Unter dem Titel in der Vorlagenliste. */
  note: string;
  source: string;
  plan: () => CabinetPlan;
}

function planFrom(name: string, room: Partial<CabinetRoom> & Pick<CabinetRoom, "w" | "d" | "h">, printer: PrinterProfileId, seeds: ItemSeed[]): CabinetPlan {
  const items = seeds.map((s, i) => newCabinetItem(s.type, i + 1, s));
  return {
    schema: CABINET_FILE_SCHEMA,
    name,
    room: { clearance: 2, snap: 10, ...room },
    printer,
    margin: 5,
    groupSlots: false,
    items,
    nextId: items.length + 1,
  };
}

/**
 * Sechs Vorlagen (Bildschirmfoto „Druck vorbereiten“ 1.39). „Alltag & Kleinteile“ ist der Plan aus Abnahme 1.41;
 * von den übrigen sind nur Titel, Modulzahl und „A1 für große Teile“ überliefert, ihr Inhalt ist nachgebaut.
 */
export const CABINET_TEMPLATES: readonly CabinetTemplate[] = [
  {
    id: "everyday", title: "Alltag & Kleinteile", note: "8 Module", source: "plan.schrank.json (Abnahme 1.41)",
    plan: () => planFrom("Alltag & Kleinteile", { w: 460, d: 360, h: 105 }, "universal-180", [
      { type: "compartments", name: "Kleinteile", w: 150, d: 120, h: 34, x: 20, y: 20, slot: 0 },
      { type: "bin", name: "Vorrat", w: 120, d: 120, h: 62, x: 190, y: 20, slot: 1 },
      { type: "tray", name: "Alltag", w: 100, d: 120, h: 35, x: 330, y: 20, slot: 2 },
      { type: "channel", name: "Werkzeug", w: 80, d: 170, h: 30, x: 20, y: 160, slot: 1 },
      { type: "tray", name: "Zubehör", w: 160, d: 70, h: 35, x: 120, y: 160, slot: 0 },
      { type: "cables", name: "Kabel", w: 130, d: 40, h: 20, x: 300, y: 170, slot: 3, cols: 5, hole: 6 },
      { type: "compartments", name: "Reserve", w: 160, d: 80, h: 34, x: 120, y: 250, slot: 2, rows: 1 },
      { type: "bottles", name: "Rundteile", w: 130, d: 90, h: 27, x: 300, y: 240, slot: 0, cols: 2, rows: 1 },
    ]),
  },
  {
    id: "kitchen", title: "Küche & Besteck", note: "7 Module · großes Druckbett", source: "nachgebaut nach Bild (nur Titel und Modulzahl überliefert)",
    plan: () => planFrom("Küche & Besteck", { w: 560, d: 480, h: 90 }, "generic-256", [
      { type: "channel", name: "Gabeln", w: 90, d: 240, h: 55, x: 0, y: 0, slot: 0 },
      { type: "channel", name: "Messer", w: 90, d: 240, h: 55, x: 90, y: 0, slot: 0 },
      { type: "channel", name: "Löffel", w: 90, d: 240, h: 55, x: 180, y: 0, slot: 0 },
      { type: "channel", name: "Teelöffel", w: 80, d: 240, h: 55, x: 270, y: 0, slot: 2 },
      { type: "tray", name: "Kochlöffel", w: 200, d: 240, h: 55, x: 350, y: 0, slot: 1 },
      { type: "bottles", name: "Gewürze", w: 240, d: 200, h: 60, x: 0, y: 260, slot: 3, cols: 4, rows: 3, hole: 44 },
      { type: "compartments", name: "Helfer", w: 240, d: 200, h: 55, x: 260, y: 260, slot: 2, cols: 3, rows: 2 },
    ]),
  },
  {
    id: "desk", title: "Schreibtisch & Kabel", note: "6 Module", source: "nachgebaut nach Bild (nur Titel und Modulzahl überliefert)",
    plan: () => planFrom("Schreibtisch & Kabel", { w: 460, d: 360, h: 80 }, "universal-180", [
      { type: "channel", name: "Stifte", w: 70, d: 170, h: 30, x: 0, y: 0, slot: 0 },
      { type: "compartments", name: "Büroklammern", w: 120, d: 120, h: 30, x: 80, y: 0, slot: 2, cols: 2, rows: 2 },
      { type: "tray", name: "Notizen", w: 160, d: 120, h: 30, x: 210, y: 0, slot: 1 },
      { type: "bin", name: "Kopfhörer", w: 150, d: 150, h: 60, x: 80, y: 130, slot: 0 },
      { type: "cables", name: "Ladekabel", w: 160, d: 40, h: 20, x: 240, y: 140, slot: 3, cols: 6, hole: 6 },
      { type: "cables", name: "Netzteile", w: 160, d: 40, h: 20, x: 240, y: 190, slot: 3, cols: 4, hole: 10 },
    ]),
  },
  {
    id: "bath", title: "Bad & Pflege", note: "5 Module", source: "nachgebaut nach Bild (nur Titel und Modulzahl überliefert)",
    plan: () => planFrom("Bad & Pflege", { w: 400, d: 300, h: 120 }, "universal-180", [
      { type: "bottles", name: "Fläschchen", w: 160, d: 110, h: 40, x: 0, y: 0, slot: 0, cols: 3, rows: 2, hole: 30 },
      { type: "tray", name: "Kosmetik", w: 150, d: 110, h: 45, x: 170, y: 0, slot: 2 },
      { type: "compartments", name: "Haarspangen", w: 120, d: 110, h: 30, x: 0, y: 120, slot: 1, cols: 3, rows: 2 },
      { type: "channel", name: "Zahnpflege", w: 80, d: 170, h: 35, x: 130, y: 120, slot: 0 },
      { type: "bin", name: "Reserve", w: 160, d: 150, h: 80, x: 220, y: 120, slot: 3 },
    ]),
  },
  {
    id: "workbench", title: "Werkbank & Schrauben", note: "7 Module · großes Druckbett", source: "nachgebaut nach Bild (nur Titel und Modulzahl überliefert)",
    plan: () => planFrom("Werkbank & Schrauben", { w: 600, d: 500, h: 110 }, "generic-256", [
      { type: "compartments", name: "Schrauben", w: 240, d: 160, h: 40, x: 0, y: 0, slot: 0, cols: 4, rows: 3 },
      { type: "compartments", name: "Muttern", w: 240, d: 160, h: 40, x: 250, y: 0, slot: 0, cols: 4, rows: 2 },
      { type: "bottles", name: "Bits", w: 160, d: 80, h: 30, x: 0, y: 170, slot: 3, cols: 8, rows: 3, hole: 8 },
      { type: "channel", name: "Schraubendreher", w: 100, d: 240, h: 35, x: 170, y: 170, slot: 1 },
      { type: "tray", name: "Zangen", w: 200, d: 240, h: 40, x: 280, y: 170, slot: 1 },
      { type: "bin", name: "Kleinkram", w: 160, d: 160, h: 70, x: 0, y: 260, slot: 2 },
      { type: "label", name: "Schild", w: 100, d: 30, h: 3, x: 494, y: 0, slot: 3, label: "WERKBANK" },
    ]),
  },
  {
    id: "blank", title: "Leerer Schrank", note: "0 Module", source: "Browsertest 1.39 („Leerer Schrank“)",
    plan: () => planFrom("Leerer Schrank", { w: 460, d: 360, h: 105 }, "universal-180", []),
  },
];

export function cabinetTemplate(id: string): CabinetPlan {
  return (CABINET_TEMPLATES.find((t) => t.id === id) ?? CABINET_TEMPLATES[0]!).plan();
}

export const DEFAULT_CABINET_PLAN: CabinetPlan = CABINET_TEMPLATES[0]!.plan();

/** Ein neues Modul mit den Vorgaben seines Typs; `over` überschreibt einzelne Werte. */
export function newCabinetItem(type: CabinetModuleType, id: number, over: Partial<CabinetItem> = {}): CabinetItem {
  const info = cabinetModule(type);
  return {
    id,
    type,
    name: info.label,
    x: 0,
    y: 0,
    turn: false,
    slot: 0,
    ...info.defaults,
    ...over,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Datei lesen und schreiben

export type CabinetReadResult = { ok: true; plan: CabinetPlan; notes: string[] } | { ok: false; error: string };

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Findet Schlüssel, mit denen eine Datei Objekte des Programms verändern könnte. */
function hasForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > 6 || value === null || typeof value !== "object") return false;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKey((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

/** Alte Druckerkennungen der Keychain Forge: A1 mini (180 mm) und A1 (256 mm), jetzt herstellerunabhängig. */
const LEGACY_PRINTERS: Record<string, PrinterProfileId> = { mini: "universal-180", a1: "generic-256" };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

class PlanError extends Error {}

function num(source: Record<string, unknown>, key: string, [min, max]: readonly [number, number], what: string, integer = false): number {
  const v = source[key];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new PlanError(`${what}: „${key}“ ist keine Zahl.`);
  if (v < min || v > max) throw new PlanError(`${what}: „${key}“ muss zwischen ${fmt(min)} und ${fmt(max)} liegen.`);
  if (integer && !Number.isInteger(v)) throw new PlanError(`${what}: „${key}“ muss eine ganze Zahl sein.`);
  return v;
}

function text(source: Record<string, unknown>, key: string, max: number, what: string, fallback?: string): string {
  const v = source[key] ?? fallback;
  if (typeof v !== "string") throw new PlanError(`${what}: „${key}“ ist kein Text.`);
  // Steuerzeichen und Zeilenumbrüche gehören in keinen Namen
  const clean = v.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (clean.length > max) throw new PlanError(`${what}: „${key}“ ist länger als ${max} Zeichen.`);
  return clean;
}

const fmt = (v: number) => String(Number(v.toFixed(2))).replace(".", ",");

/**
 * Prüft einen Plan aus einer Datei, dem Browserspeicher oder einer Anfrage. Ein Fehler lässt alles unverändert;
 * es wird nichts still begrenzt. Fehlende Werte neuerer Felder bekommen die Vorgabe ihres Typs.
 */
export function parseCabinetPlan(raw: unknown): CabinetReadResult {
  try {
    if (!isRecord(raw)) throw new PlanError("Die Datei enthält keinen Schrankplan.");
    if (hasForbiddenKey(raw)) throw new PlanError("Die Datei enthält unzulässige Schlüssel.");
    if (raw.schema !== CABINET_FILE_SCHEMA) throw new PlanError("Unbekanntes Format: erwartet wird ein Schrankplan mit „schema“: 1.");
    const notes: string[] = [];
    const name = text(raw, "name", MAX_CABINET_NAME_CHARS, "Projektname", "Schrankplan") || "Schrankplan";
    if (!isRecord(raw.room)) throw new PlanError("Schrankmaße fehlen.");
    const R = CABINET_BOUNDS.room;
    const room: CabinetRoom = {
      w: num(raw.room, "w", R.w, "Schrankmaß"),
      d: num(raw.room, "d", R.d, "Schrankmaß"),
      h: num(raw.room, "h", R.h, "Schrankmaß"),
      clearance: raw.room.clearance === undefined ? 2 : num(raw.room, "clearance", R.clearance, "Schrankmaß"),
      snap: raw.room.snap === undefined ? 10 : num(raw.room, "snap", R.snap, "Schrankmaß"),
    };
    if (room.w - 2 * room.clearance < 20 || room.d - 2 * room.clearance < 20) throw new PlanError("Schrankmaß: Das Randspiel lässt keinen Innenraum übrig.");
    const rawPrinter = raw.printer ?? "universal-180";
    let printer: PrinterProfileId;
    if (typeof rawPrinter === "string" && Object.hasOwn(LEGACY_PRINTERS, rawPrinter)) printer = LEGACY_PRINTERS[rawPrinter]!;
    else {
      printer = resolvePrinterProfileId(rawPrinter);
      if (printer !== rawPrinter) notes.push("Das Druckerprofil der Datei ist unbekannt; gewählt ist „Alle gängigen Drucker“.");
    }
    const margin = raw.margin === undefined ? 5 : num(raw, "margin", CABINET_BOUNDS.margin, "Plattenrand");
    if (raw.groupSlots !== undefined && typeof raw.groupSlots !== "boolean") throw new PlanError("„groupSlots“ muss ja oder nein sein.");
    if (!Array.isArray(raw.items)) throw new PlanError("Die Liste der Module fehlt.");
    if (raw.items.length > MAX_CABINET_ITEMS) throw new PlanError(`Ein Plan hat höchstens ${MAX_CABINET_ITEMS} Module.`);
    const ids = new Set<number>();
    const items = raw.items.map((entry, i) => {
      const what = `Modul ${i + 1}`;
      if (!isRecord(entry)) throw new PlanError(`${what} ist kein Modul.`);
      if (!isCabinetModuleType(entry.type)) throw new PlanError(`${what}: unbekannter Modultyp „${String(entry.type).slice(0, 30)}“.`);
      const B = CABINET_BOUNDS.item;
      const d = cabinetModule(entry.type).defaults;
      const opt = (key: keyof typeof B, integer = false) =>
        entry[key] === undefined ? (d as unknown as Record<string, number>)[key]! : num(entry, key, B[key], what, integer);
      const id = num(entry, "id", [1, 1_000_000], what, true);
      if (ids.has(id)) throw new PlanError(`${what}: Die Nummer ${id} kommt doppelt vor.`);
      ids.add(id);
      if (entry.turn !== undefined && typeof entry.turn !== "boolean") throw new PlanError(`${what}: „turn“ muss ja oder nein sein.`);
      const item: CabinetItem = {
        id,
        type: entry.type,
        name: text(entry, "name", MAX_CABINET_NAME_CHARS, what, cabinetModule(entry.type).label) || cabinetModule(entry.type).label,
        w: num(entry, "w", B.w, what),
        d: num(entry, "d", B.d, what),
        h: num(entry, "h", B.h, what),
        x: num(entry, "x", B.x, what),
        y: num(entry, "y", B.y, what),
        turn: entry.turn === true,
        slot: entry.slot === undefined ? 0 : num(entry, "slot", [0, CABINET_COLORS.length - 1], what, true),
        wall: opt("wall"),
        cols: opt("cols", true),
        rows: opt("rows", true),
        hole: opt("hole"),
        label: text(entry, "label", MAX_CABINET_LABEL_CHARS, what, d.label),
        ...(entry.type === "label" && entry.flatMarking === true ? { flatMarking: true as const } : {}),
        play: opt("play"),
      };
      return item;
    });
    const maxId = items.reduce((m, it) => Math.max(m, it.id), 0);
    const nextId = typeof raw.nextId === "number" && Number.isInteger(raw.nextId) && raw.nextId > maxId && raw.nextId <= 2_000_000 ? raw.nextId : maxId + 1;
    const plan: CabinetPlan = { schema: CABINET_FILE_SCHEMA, name, room, printer, margin, groupSlots: raw.groupSlots === true, items, nextId };
    const bed = cabinetBed(plan);
    if (bed.w < MIN_CABINET_BED_MM - 1e-6 || bed.d < MIN_CABINET_BED_MM - 1e-6) {
      throw new PlanError(
        `Druckbett: Mit ${String(margin).replace(".", ",")} mm Rand bleiben nur ${mmText(bed.w)} × ${mmText(bed.d)} mm nutzbar. Nötig sind mindestens ${MIN_CABINET_BED_MM} × ${MIN_CABINET_BED_MM} mm; wähle einen kleineren Rand oder ein größeres Druckerprofil.`
      );
    }
    // Stacked accents overlap and cut each other; the estimate counts outline points, not those crossings
    for (const item of plan.items) {
      if (/[\p{Mn}\p{Me}]{3}/u.test(item.label)) {
        throw new PlanError(`„${item.name}“: Höchstens zwei Akzente oder Zeichen dürfen auf einem Buchstaben übereinander stehen.`);
      }
    }
    const pieces = cabinetPieceCount(plan);
    if (pieces > MAX_CABINET_PIECES) {
      throw new PlanError(
        `Der Plan ergäbe ${pieces} Druckteile, erlaubt sind höchstens ${MAX_CABINET_PIECES}. Meist liegt das an einer großen Bodenmatte, die auf diesem Druckbett in viele Kacheln zerfällt: Matte verkleinern, weniger Matten oder ein größeres Druckerprofil wählen.`
      );
    }
    const tooDetailed = cabinetTriangleProblem(plan);
    if (tooDetailed) throw new PlanError(tooDetailed.message);
    return { ok: true, plan, notes };
  } catch (err) {
    if (err instanceof PlanError) return { ok: false, error: err.message };
    throw err;
  }
}

/** Liest den Text einer `.schrank.json`. */
export function readCabinetFile(textContent: string): CabinetReadResult {
  if (typeof textContent !== "string" || !textContent.trim()) return { ok: false, error: "Die Datei ist leer." };
  if (textContent.length > MAX_CABINET_FILE_BYTES) return { ok: false, error: "Die Datei ist zu groß für einen Schrankplan." };
  let raw: unknown;
  try {
    raw = JSON.parse(textContent.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, error: "Die Datei ist kein gültiges JSON." };
  }
  return parseCabinetPlan(raw);
}

/** Schreibt den Plan im Format der Keychain Forge (`schema: 1`). */
export function writeCabinetFile(plan: CabinetPlan): string {
  const { schema, name, room, printer, margin, groupSlots, items, nextId } = plan;
  return JSON.stringify(
    {
      schema, name, room: { w: room.w, d: room.d, h: room.h, clearance: room.clearance, snap: room.snap },
      printer, margin, groupSlots,
      items: items.map((it) => ({
        id: it.id, type: it.type, name: it.name, w: it.w, d: it.d, h: it.h, x: it.x, y: it.y, turn: it.turn, slot: it.slot,
        wall: it.wall, cols: it.cols, rows: it.rows, hole: it.hole, label: it.label, play: it.play,
        ...(it.flatMarking ? { flatMarking: true } : {}),
      })),
      nextId,
    },
    null,
    2
  );
}

export function cabinetFileName(plan: CabinetPlan): string {
  const base = plan.name
    .replace(/[ÄäÖöÜü]/g, (c) => ({ Ä: "Ae", ä: "ae", Ö: "Oe", ö: "oe", Ü: "Ue", ü: "ue" })[c]!)
    .replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Schrankplan";
  return `${base}${CABINET_FILE_EXTENSION}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Maße im Plan

export const cabinetInterior = (room: CabinetRoom) => ({ w: room.w - 2 * room.clearance, d: room.d - 2 * room.clearance });

/** Fläche, die das Modul im Plan belegt (gedreht: Breite und Tiefe getauscht). */
export const footprint = (it: CabinetItem) => (it.turn ? { w: it.d, d: it.w } : { w: it.w, d: it.d });

/** Nutzbare Fläche einer Druckplatte: Druckbett des Profils minus Rand je Seite, nie mehr als das Profil hergibt. */
export function cabinetBed(plan: Pick<CabinetPlan, "printer" | "margin">) {
  const profile = getPrinterProfile(plan.printer);
  const [nw, nd, nh] = profile.nominalVolumeMm;
  const [uw, ud, uh] = profile.usableVolumeMm;
  return {
    name: profile.name,
    nominal: [nw, nd] as const,
    w: Math.min(uw, nw - 2 * plan.margin),
    d: Math.min(ud, nd - 2 * plan.margin),
    h: uh,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Teile

/** Ein gedrucktes Teil: ein Modul oder eine Kachel der Bodenmatte. Maße in Druckrichtung, Position im Schrank. */
export interface CabinetPiece {
  /** „Teil-ID“ der Stückliste: Modulnummer und laufende Nummer, z. B. „10-3“. */
  pieceId: string;
  itemId: number;
  type: CabinetModuleType;
  name: string;
  w: number;
  d: number;
  /** Höhe des gedruckten Teils (beim Schild mit Schrift). */
  h: number;
  /** Ecke hinten links im Schrank, vom Schrankrand gemessen (Stückliste „Schrank X/Y“). */
  x: number;
  y: number;
  turn: boolean;
  slot: number;
  col?: number;
  row?: number;
}

const mmText = (v: number) => String(Number(v.toFixed(1))).replace(".", ",");

/** Wie viele Teile ein Plan ergibt, ohne sie anzulegen (Kacheln der Bodenmatten mitgezählt). */
export function cabinetPieceCount(plan: Pick<CabinetPlan, "items" | "printer" | "margin">): number {
  const bed = cabinetBed(plan);
  let count = 0;
  for (const it of plan.items) {
    if (it.type !== "liner") {
      count += 1;
      continue;
    }
    const fp = footprint(it);
    const tiles = linerTiles(fp.w - 2 * CABINET_PART_INSET_MM, fp.d - 2 * CABINET_PART_INSET_MM, bed);
    count += tiles.cols * tiles.rows;
  }
  return count;
}

/** Kacheln einer Bodenmatte: so wenige, wie aufs Druckbett passen, alle gleich groß, mit 0,35 mm Fuge. */
export function linerTiles(partW: number, partD: number, bed: { w: number; d: number }) {
  const cols = Math.max(1, Math.ceil((partW + CABINET_TILE_GAP_MM) / (bed.w + CABINET_TILE_GAP_MM) - 1e-9));
  const rows = Math.max(1, Math.ceil((partD + CABINET_TILE_GAP_MM) / (bed.d + CABINET_TILE_GAP_MM) - 1e-9));
  return {
    cols,
    rows,
    w: (partW - (cols - 1) * CABINET_TILE_GAP_MM) / cols,
    d: (partD - (rows - 1) * CABINET_TILE_GAP_MM) / rows,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Dreiecke

let labelPointTable: Map<number, number> | null = null;

/**
 * Konturpunkte der Schrift eines Schilds, ohne die Schrift zu laden: je Zeichen aus der Tabelle in
 * `cabinet-label-costs.ts` (gemessen an der Schrift des Servers). Zeichen ohne Glyphe zeichnet der Server als Kästchen.
 * Bei Schriften, die Zeichen verbinden (Arabisch), weicht die Summe um wenige Prozent ab.
 */
export function cabinetLabelPoints(label: string): number {
  if (!labelPointTable) {
    labelPointTable = new Map();
    for (const run of CABINET_LABEL_POINT_RUNS.split(";")) {
      const [start, values] = run.split(":");
      let codePoint = parseInt(start!, 36);
      for (const v of values!.split(",")) labelPointTable.set(codePoint++, parseInt(v, 36));
    }
  }
  let points = 0;
  for (const ch of label.trim().normalize("NFC")) points += labelPointTable.get(ch.codePointAt(0)!) ?? CABINET_LABEL_NOTDEF_POINTS;
  return points;
}

/** Punkte je abgerundetem Rechteck: vier Viertelkreise. Jeder Punkt eines Umrisses ergibt vier Dreiecke (Wand, Deckel, Boden). */
const ROUNDED_RECT_POINTS = 4 * (CABINET_ARC_STEPS + 1);
/** Quader mit runden Ecken: 2 Dreiecke je Punkt an der Wand, Deckel und Boden je Punkte − 2. */
const BLOCK_TRIANGLES = 4 * ROUNDED_RECT_POINTS - 4;
/** Ein gerader Schnitt durch den Körper (Schlitz, Steg, Griffausschnitt). Reicht der Griffausschnitt bis in die runden Ecken, kommen 4 dazu. */
const CUT_TRIANGLES = 16;
const CORNER_CUT_TRIANGLES = 4;

/**
 * Dreiecke aller Teile eines Moduls, aus seinen Werten gerechnet statt gebaut. Für jeden Typ an den gebauten Teilen
 * nachgemessen (`tests/cabinet-geometry.test.ts`): Schale, Langschale, Mulden, Matte, Steg und Clip genau; Griffbox, Kamm
 * und Schild höchstens wenige Dreiecke je Schnitt oder Buchstabe darüber; Fächerboxen mit sehr vielen Fächern bis ein
 * Promille darunter. Ein Modul mit falschen Werten wird nicht gebaut und zählt nicht. `labelPoints` zählt die
 * Konturpunkte eines Schilds; der Server nimmt dafür die Schrift.
 */
export function cabinetItemTriangles(
  item: CabinetItem,
  plan: Pick<CabinetPlan, "printer" | "margin">,
  labelPoints: (label: string) => number = cabinetLabelPoints
): number {
  if (cabinetModuleProblem(item)) return 0;
  switch (item.type) {
    case "tray":
    case "channel":
      return BLOCK_TRIANGLES + 4 * ROUNDED_RECT_POINTS;
    case "compartments":
      return BLOCK_TRIANGLES + 4 * ROUNDED_RECT_POINTS * item.cols * item.rows;
    case "bin":
      return BLOCK_TRIANGLES + 4 * ROUNDED_RECT_POINTS + CUT_TRIANGLES + CORNER_CUT_TRIANGLES;
    case "bottles":
      return BLOCK_TRIANGLES + 4 * CABINET_CIRCLE_SEGMENTS * item.cols * item.rows;
    case "cables":
      return BLOCK_TRIANGLES + CUT_TRIANGLES * item.cols;
    case "divider":
    case "clip":
      return BLOCK_TRIANGLES + CUT_TRIANGLES;
    case "liner": {
      const fp = footprint(item);
      const tiles = linerTiles(fp.w - 2 * CABINET_PART_INSET_MM, fp.d - 2 * CABINET_PART_INSET_MM, cabinetBed(plan));
      return BLOCK_TRIANGLES * tiles.cols * tiles.rows;
    }
    case "label":
      return BLOCK_TRIANGLES + 4 * labelPoints(item.label);
  }
}

/** Dreiecke aller Teile des Plans, ohne sie zu bauen. */
export function cabinetTriangleEstimate(plan: Pick<CabinetPlan, "items" | "printer" | "margin">, labelPoints: (label: string) => number = cabinetLabelPoints): number {
  let total = 0;
  for (const it of plan.items) total += cabinetItemTriangles(it, plan, labelPoints);
  return total;
}

/** Dreiecke einzelner Teile, für eine einzelne Datei des Druckpakets. Die Kacheln einer Matte sind gleich. */
export function cabinetPieceTriangles(plan: Pick<CabinetPlan, "items" | "printer" | "margin">, pieceIds: readonly string[]): number {
  let total = 0;
  for (const pieceId of pieceIds) {
    const item = plan.items.find((it) => it.id === Number(pieceId.split("-")[0]));
    if (item) total += item.type === "liner" ? BLOCK_TRIANGLES : cabinetItemTriangles(item, plan);
  }
  return total;
}

const countText = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ".");

/**
 * Der Satz, mit dem ein zu fein gegliederter Plan abgelehnt wird, oder null. Nennt das Modul, das am meisten braucht.
 * `limit` und `labelPoints` setzt nur der Server, der die Schilder mit der Schrift nachzählt.
 */
export function cabinetTriangleProblem(
  plan: Pick<CabinetPlan, "items" | "printer" | "margin">,
  limit: number = MAX_CABINET_TRIANGLES,
  labelPoints: (label: string) => number = cabinetLabelPoints
): { total: number; heaviest: CabinetItem; message: string } | null {
  let total = 0;
  let heaviest: CabinetItem | null = null;
  let most = 0;
  for (const it of plan.items) {
    const n = cabinetItemTriangles(it, plan, labelPoints);
    total += n;
    if (n > most) [heaviest, most] = [it, n];
  }
  if (total <= limit || !heaviest) return null;
  const advice =
    heaviest.type === "label" ? "Schildtexte kürzen oder Zeichen mit weniger Rundungen wählen"
    : heaviest.type === "compartments" || heaviest.type === "bottles" ? "weniger Fächer oder Mulden wählen"
    : heaviest.type === "liner" ? "Matte verkleinern oder ein größeres Druckerprofil wählen"
    : "Module entfernen";
  return {
    total,
    heaviest,
    message: `Der Plan ergäbe ${countText(total)} Dreiecke, für 3D-Montage und Druckpaket sind höchstens ${countText(MAX_CABINET_TRIANGLES)} erlaubt. Am meisten braucht „${heaviest.name}“ (${countText(most)}): ${advice}, sonst den Plan auf zwei Pläne aufteilen.`,
  };
}

/** Die Teile eines Moduls; eine Bodenmatte zerfällt in Kacheln. */
export function piecesFor(item: CabinetItem, plan: Pick<CabinetPlan, "room" | "printer" | "margin">): CabinetPiece[] {
  const inset = CABINET_PART_INSET_MM;
  const w = item.w - 2 * inset;
  const d = item.d - 2 * inset;
  const x = plan.room.clearance + item.x + inset;
  const y = plan.room.clearance + item.y + inset;
  const base = { itemId: item.id, type: item.type, slot: item.slot, turn: item.turn };
  if (item.type === "liner") {
    const fp = footprint(item);
    const tiles = linerTiles(fp.w - 2 * inset, fp.d - 2 * inset, cabinetBed(plan));
    const pieces: CabinetPiece[] = [];
    const total = tiles.cols * tiles.rows;
    for (let r = 0; r < tiles.rows; r++) {
      for (let c = 0; c < tiles.cols; c++) {
        const n = r * tiles.cols + c + 1;
        pieces.push({
          ...base,
          turn: false,
          pieceId: `${item.id}-${n}`,
          name: total > 1 ? `${item.name} ${n}/${total}` : item.name,
          w: tiles.w,
          d: tiles.d,
          h: item.h,
          x: x + c * (tiles.w + CABINET_TILE_GAP_MM),
          y: y + r * (tiles.d + CABINET_TILE_GAP_MM),
          col: c + 1,
          row: r + 1,
        });
      }
    }
    return pieces;
  }
  const h = item.type === "label" && !item.flatMarking ? item.h + CABINET_LABEL_RELIEF_MM : item.h;
  return [{ ...base, pieceId: `${item.id}-1`, name: item.name, w, d, h, x, y }];
}

// ---------------------------------------------------------------------------------------------------------------
// Prüfungen

export type CabinetProblemKind = "module" | "bounds" | "overlap" | "bed" | "height" | "support";

export interface CabinetProblem {
  itemId: number;
  kind: CabinetProblemKind;
  message: string;
}

const rectsOverlap = (a: { x: number; y: number; w: number; d: number }, b: { x: number; y: number; w: number; d: number }) =>
  a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.d - 1e-6 && b.y < a.y + a.d - 1e-6;

/** Was mit den Werten eines Moduls selbst nicht stimmt, unabhängig vom Platz im Schrank. */
export function cabinetModuleProblem(item: CabinetItem): string | null {
  const pw = item.w - 2 * CABINET_PART_INSET_MM;
  const pd = item.d - 2 * CABINET_PART_INSET_MM;
  const inner = (n: number, size: number) => (size - 2 * item.wall - (n - 1) * item.wall) / n;
  switch (item.type) {
    case "tray":
    case "channel":
    case "bin":
    case "compartments": {
      const cols = item.type === "compartments" ? item.cols : 1;
      const rows = item.type === "compartments" ? item.rows : 1;
      if (item.h < item.wall + 3) return `Zu flach: Bei ${fmt(item.wall)} mm Boden braucht das Modul mindestens ${fmt(item.wall + 3)} mm Höhe.`;
      if (inner(cols, pw) < MIN_CELL_MM || inner(rows, pd) < MIN_CELL_MM)
        return `Die Fächer werden schmaler als ${MIN_CELL_MM} mm. Weniger Fächer, dünnere Wand oder ein größeres Modul wählen.`;
      return null;
    }
    case "bottles": {
      if (item.h < item.wall + 3) return `Zu flach: Bei ${fmt(item.wall)} mm Boden braucht das Modul mindestens ${fmt(item.wall + 3)} mm Höhe.`;
      const cell = Math.min(pw / item.cols, pd / item.rows);
      if (item.hole > cell - MIN_WEB_MM)
        return `Die Mulden (Ø ${fmt(item.hole)} mm) passen nicht in ihr Feld von ${fmt(cell)} mm. Weniger Mulden oder kleinerer Durchmesser.`;
      if (item.hole < 4) return "Mulden unter 4 mm Durchmesser druckt keine Düse sauber.";
      return null;
    }
    case "cables": {
      if (item.h < item.wall + 3) return `Zu flach: Bei ${fmt(item.wall)} mm Boden braucht der Kamm mindestens ${fmt(item.wall + 3)} mm Höhe.`;
      const pitch = pw / item.cols;
      if (item.hole > 22) return "Führungen breiter als 22 mm sind eine Schale, kein Kamm.";
      if (pitch - item.hole < 2) return `Zwischen den Führungen bleiben weniger als 2 mm. Weniger Führungen oder schmalere wählen.`;
      return null;
    }
    case "divider":
      if (pd < 3 * item.wall) return `Der Fuß muss mindestens ${fmt(3 * item.wall + 1)} mm tief sein, sonst kippt der Steg.`;
      if (item.h < item.wall + 5) return `Ein Steg unter ${fmt(item.wall + 5)} mm Höhe trennt nichts.`;
      return null;
    case "liner":
      if (item.h < 1 || item.h > 10) return "Eine Bodenmatte ist 1 bis 10 mm dick.";
      return null;
    case "label":
      // Only accents, variation selectors or joiners leave nothing to print
      if (!/[^\s\p{M}\p{Cf}]/u.test(item.label)) return "Das Schild braucht einen Text.";
      if (item.h < 1.2 || item.h > 10) return "Ein Schild ist 1,2 bis 10 mm dick.";
      if (pd < 6 || pw < 10) return "Das Schild ist zu klein für eine lesbare Schrift.";
      return null;
    case "clip": {
      const slot = 2 * item.wall + 2 * CABINET_PART_INSET_MM + item.play;
      if ((pd - slot) / 2 < MIN_WEB_MM)
        return `Für ${fmt(item.wall)} mm Wand muss der Clip mindestens ${fmt(slot + 2 * MIN_WEB_MM + 1)} mm tief sein.`;
      if (item.h < CABINET_CLIP_FLOOR_MM + 2) return `Der Clip braucht mindestens ${fmt(CABINET_CLIP_FLOOR_MM + 2)} mm Höhe, damit er greift.`;
      return null;
    }
  }
}

/**
 * Alle Prüfungen des Plans: Modulwerte, Innenraum, Überlappung, Druckbett, lichte Höhe und Auflage auf der Bodenmatte.
 * Ein Modul mit Problem fehlt im Druckpaket (nur nach Bestätigung als Teilpaket).
 */
export function checkCabinetPlan(plan: CabinetPlan): CabinetProblem[] {
  const problems: CabinetProblem[] = [];
  const interior = cabinetInterior(plan.room);
  const bed = cabinetBed(plan);
  const rect = (it: CabinetItem) => ({ x: it.x, y: it.y, ...footprint(it) });
  const liners = plan.items.filter((it) => it.type === "liner");
  const nameOf = (it: CabinetItem) => `${it.name} · ${it.id}`;
  for (const it of plan.items) {
    const add = (kind: CabinetProblemKind, message: string) => problems.push({ itemId: it.id, kind, message });
    const moduleProblem = cabinetModuleProblem(it);
    if (moduleProblem) add("module", moduleProblem);
    const r = rect(it);
    const outX = Math.max(0, -r.x, r.x + r.w - interior.w);
    const outY = Math.max(0, -r.y, r.y + r.d - interior.d);
    if (outX > 1e-6 || outY > 1e-6) add("bounds", `Ragt ${fmt(Math.max(outX, outY))} mm über den Innenraum (${fmt(interior.w)} × ${fmt(interior.d)} mm) hinaus.`);
    const others = plan.items.filter((o) => o !== it && (o.type === "liner") === (it.type === "liner") && rectsOverlap(r, rect(o)));
    if (others.length) add("overlap", `Überlappt ${others.map(nameOf).join(", ")}.`);
    for (const piece of piecesFor(it, plan)) {
      const fits = (piece.w <= bed.w && piece.d <= bed.d) || (piece.d <= bed.w && piece.w <= bed.d);
      if (!fits || piece.h > bed.h) {
        add("bed", `Passt nicht aufs Druckbett (${fmt(bed.w)} × ${fmt(bed.d)} mm nutzbar). Kleiner machen oder ein größeres Druckbett wählen.`);
        break;
      }
    }
    if (it.type === "liner") {
      if (it.h > plan.room.h) add("height", `Höher als die lichte Schrankhöhe (${fmt(plan.room.h)} mm).`);
      continue;
    }
    const under = liners.filter((l) => rectsOverlap(r, rect(l)));
    const floor = under.reduce((m, l) => Math.max(m, l.h), 0);
    const top = floor + piecesFor(it, plan)[0]!.h;
    if (top > plan.room.h + 1e-6)
      add("height", `Mit ${floor ? `${fmt(floor)} mm Bodenmatte ` : ""}${fmt(top)} mm hoch, höher als die lichte Schrankhöhe (${fmt(plan.room.h)} mm).`);
    if (under.length) {
      const covered = under.some((l) => {
        const lr = rect(l);
        return r.x >= lr.x - 1e-6 && r.y >= lr.y - 1e-6 && r.x + r.w <= lr.x + lr.w + 1e-6 && r.y + r.d <= lr.y + lr.d + 1e-6;
      });
      if (!covered && under.length < 2) add("support", "Steht nur teilweise auf der Bodenmatte und kippelt. Ganz auf die Matte oder ganz daneben stellen.");
      if (under.length > 1 && new Set(under.map((l) => l.h)).size > 1) add("support", "Steht auf Bodenmatten verschiedener Dicke und kippelt.");
    }
  }
  // Auch ungeprüft übergebene Pläne nennen die Teile-Obergrenze (geöffnete Dateien lehnt schon parseCabinetPlan ab)
  const total = cabinetPieceCount(plan);
  if (total > MAX_CABINET_PIECES) {
    for (const liner of plan.items.filter((it) => it.type === "liner")) {
      problems.push({ itemId: liner.id, kind: "bed", message: `Der Plan ergäbe ${total} Druckteile, erlaubt sind höchstens ${MAX_CABINET_PIECES}. Matte verkleinern oder ein größeres Druckerprofil wählen.` });
    }
  }
  const tooDetailed = cabinetTriangleProblem(plan);
  if (tooDetailed) problems.push({ itemId: tooDetailed.heaviest.id, kind: "module", message: tooDetailed.message });
  return problems;
}

/** Eine Bodenmatte über den ganzen Innenraum („Boden auslegen“); ersetzt vorhandene Matten. */
export function layCabinetLiner(plan: CabinetPlan, thickness = 3): CabinetPlan {
  const interior = cabinetInterior(plan.room);
  const items = plan.items.filter((it) => it.type !== "liner");
  const liner = newCabinetItem("liner", plan.nextId, { name: "Schrankboden", w: interior.w, d: interior.d, h: thickness });
  return { ...plan, items: [...items, liner], nextId: plan.nextId + 1 };
}

/** Zusammenfassung für die Kopfzeile: Module ohne Matte und Anteil der belegten Fläche. */
export function cabinetSummary(plan: CabinetPlan) {
  const interior = cabinetInterior(plan.room);
  const modules = plan.items.filter((it) => it.type !== "liner");
  const area = modules.reduce((s, it) => s + it.w * it.d, 0);
  return { modules: modules.length, usedPercent: Math.round((100 * area) / (interior.w * interior.d)), interior };
}

/** Nächste freie Stelle für ein neues Modul, im Raster von links hinten zeilenweise gesucht. */
export function freeCabinetSpot(plan: CabinetPlan, w: number, d: number): { x: number; y: number } {
  const interior = cabinetInterior(plan.room);
  const step = Math.max(1, plan.room.snap);
  const taken = plan.items.filter((it) => it.type !== "liner").map((it) => ({ x: it.x, y: it.y, ...footprint(it) }));
  for (let y = 0; y + d <= interior.d + 1e-6; y += step) {
    for (let x = 0; x + w <= interior.w + 1e-6; x += step) {
      if (!taken.some((t) => rectsOverlap({ x, y, w, d }, t))) return { x, y };
    }
  }
  return { x: 0, y: 0 };
}

// ---------------------------------------------------------------------------------------------------------------
// Druckplatten

export interface CabinetPlacement {
  pieceId: string;
  /** Ecke vorn links des belegten Felds auf dem Druckbett, vom Bettrand gemessen (mm). */
  x: number;
  y: number;
  /** Um 90° gedreht, damit es passt. */
  turned: boolean;
  /** Belegte Breite und Tiefe auf dem Bett. */
  w: number;
  d: number;
}

export interface CabinetPlate {
  index: number;
  slot: number | null;
  placements: CabinetPlacement[];
}

/**
 * Verteilt die Teile auf Druckplatten: größte zuerst, regalweise, jedes Teil auf die erste Platte, auf der es Platz hat;
 * nach Farbe getrennt, wenn der Plan es verlangt. Teile, die nicht aufs Bett passen, bleiben weg.
 */
export function packCabinetPlates(pieces: CabinetPiece[], plan: Pick<CabinetPlan, "printer" | "margin" | "groupSlots">): CabinetPlate[] {
  const bed = cabinetBed(plan);
  const gap = CABINET_PLATE_GAP_MM;
  type Shelf = { y: number; d: number; x: number };
  type Open = { plate: CabinetPlate; shelves: Shelf[] };
  const open: Open[] = [];
  const sorted = [...pieces].sort(
    (a, b) =>
      (plan.groupSlots ? a.slot - b.slot : 0) ||
      Math.max(b.w, b.d) - Math.max(a.w, a.d) ||
      b.w * b.d - a.w * a.d ||
      a.pieceId.localeCompare(b.pieceId, "de", { numeric: true })
  );
  const place = (o: Open, p: CabinetPiece): boolean => {
    const options = [
      { w: p.w, d: p.d, turned: false },
      { w: p.d, d: p.w, turned: true },
    ].filter((s) => s.w <= bed.w + 1e-6 && s.d <= bed.d + 1e-6);
    // In ein bestehendes Regal: dort, wo am wenigsten Höhe verloren geht
    let best: { shelf: Shelf; s: (typeof options)[number]; waste: number } | null = null;
    for (const shelf of o.shelves) {
      for (const s of options) {
        if (s.d <= shelf.d + 1e-6 && shelf.x + s.w <= bed.w + 1e-6) {
          const waste = shelf.d - s.d;
          if (!best || waste < best.waste) best = { shelf, s, waste };
        }
      }
    }
    if (best) {
      o.plate.placements.push({ pieceId: p.pieceId, x: best.shelf.x, y: best.shelf.y, turned: best.s.turned, w: best.s.w, d: best.s.d });
      best.shelf.x += best.s.w + gap;
      return true;
    }
    // Neues Regal: die flachere Lage, damit mehr Regale passen
    const top = o.shelves.reduce((m, s) => Math.max(m, s.y + s.d + gap), 0);
    const fresh = options.filter((s) => top + s.d <= bed.d + 1e-6).sort((a, b) => a.d - b.d)[0];
    if (!fresh) return false;
    const shelf: Shelf = { y: top, d: fresh.d, x: fresh.w + gap };
    o.shelves.push(shelf);
    o.plate.placements.push({ pieceId: p.pieceId, x: 0, y: top, turned: fresh.turned, w: fresh.w, d: fresh.d });
    return true;
  };
  for (const p of sorted) {
    const fits = (p.w <= bed.w && p.d <= bed.d) || (p.d <= bed.w && p.w <= bed.d);
    if (!fits) continue;
    const group = plan.groupSlots ? p.slot : null;
    if (open.some((o) => o.plate.slot === group && place(o, p))) continue;
    const o: Open = { plate: { index: open.length + 1, slot: group, placements: [] }, shelves: [] };
    open.push(o);
    place(o, p);
  }
  // Auf die Mitte des Betts rücken, unter Wahrung des Rands
  for (const { plate } of open) {
    const usedW = Math.max(...plate.placements.map((q) => q.x + q.w));
    const usedD = Math.max(...plate.placements.map((q) => q.y + q.d));
    const ox = Math.max(plan.margin, (bed.nominal[0] - usedW) / 2);
    const oy = Math.max(plan.margin, (bed.nominal[1] - usedD) / 2);
    for (const q of plate.placements) {
      q.x = Number((q.x + ox).toFixed(3));
      q.y = Number((q.y + oy).toFixed(3));
    }
  }
  return open.map((o) => o.plate);
}

// ---------------------------------------------------------------------------------------------------------------
// Druckpaket

export interface CabinetKit {
  pieces: CabinetPiece[];
  plates: CabinetPlate[];
  /** Module, die wegen eines Problems fehlen. */
  missing: Array<{ itemId: number; name: string; reasons: string[] }>;
  problems: CabinetProblem[];
}

/** Teile, Platten und fehlende Module eines Plans. */
export function cabinetKit(plan: CabinetPlan): CabinetKit {
  const problems = checkCabinetPlan(plan);
  const bad = new Map<number, string[]>();
  for (const p of problems) bad.set(p.itemId, [...(bad.get(p.itemId) ?? []), p.message]);
  const pieces = plan.items.filter((it) => !bad.has(it.id)).flatMap((it) => piecesFor(it, plan));
  const plates = packCabinetPlates(pieces, plan);
  const missing = plan.items.filter((it) => bad.has(it.id)).map((it) => ({ itemId: it.id, name: it.name, reasons: bad.get(it.id)! }));
  return { pieces, plates, missing, problems };
}

const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
const mm2 = (v: number) => String(Number(v.toFixed(2))).replace(".", ",");

/** Dateiname eines Teils im Paket, z. B. „10-3-F1-Schrankboden-3-12.stl“. */
export function cabinetPieceFileName(piece: CabinetPiece): string {
  const name = piece.name.normalize("NFC").replace(/[\\/:*?"<>|,.\s]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "Teil";
  return `${piece.pieceId}-F${piece.slot + 1}-${name}.stl`;
}

/** Stückliste wie im Original (Semikolon, Dezimalkomma, BOM), Spalte „Slot“ heißt jetzt „Farbe“. */
export function cabinetBomCsv(plan: CabinetPlan, kit: CabinetKit = cabinetKit(plan)): string {
  const plateOf = new Map<string, number>();
  for (const plate of kit.plates) for (const q of plate.placements) plateOf.set(q.pieceId, plate.index);
  const header = ["Platte", "Modul", "Teil-ID", "Typ", "Farbe", "Farbname", "Breite (mm)", "Tiefe (mm)", "Höhe (mm)", "Schrank X (mm)", "Schrank Y (mm)", "Im Plan gedreht", "Kachelspalte", "Kachelreihe"];
  const rows = kit.pieces
    .map((p) => ({ p, plate: plateOf.get(p.pieceId) ?? 0 }))
    .sort((a, b) => a.plate - b.plate)
    .map(({ p, plate }) =>
      [plate || "", p.name, p.pieceId, cabinetModule(p.type).label, p.slot + 1, CABINET_COLORS[p.slot]!.name, mm2(p.w), mm2(p.d), mm2(p.h), mm2(p.x), mm2(p.y), p.turn ? "Ja" : "Nein", p.col ?? "", p.row ?? ""]
        .map(csvCell)
        .join(";")
    );
  return `\uFEFF${[header.map(csvCell).join(";"), ...rows].join("\r\n")}\r\n`;
}

/** Druckanleitung ohne Bindung an einen Hersteller. */
export function cabinetInstructions(plan: CabinetPlan, kit: CabinetKit = cabinetKit(plan), partial = false): string {
  const bed = cabinetBed(plan);
  const lines: string[] = [];
  if (partial && kit.missing.length) {
    lines.push("TEILPAKET – Diese Module fehlen in den Druckdateien und der Stückliste:");
    for (const m of kit.missing) lines.push(`- ${m.itemId} · ${m.name}: ${m.reasons.join(" ")}`);
    lines.push("Der Projektplan enthält weiterhin alle Module.", "");
  }
  lines.push(
    `Funkonext Forge · Schrank Forge · ${plan.name}`,
    `${bed.name} · ${mm2(bed.w)} × ${mm2(bed.d)} mm nutzbar · ${mm2(plan.margin)} mm Rand je Seite`,
    `${kit.pieces.length} Teile auf ${kit.plates.length} Druckplatten${plan.groupSlots ? ", nach Farbe getrennt" : ""}`,
    "",
    "1. Im Slicer den Drucker und die montierte Düse wählen.",
    "2. Pro Druckplatte eine 3MF als Geometrie importieren. STLs sind einzeln verfügbar.",
    "3. Farbe 1–4 den eigenen Filamenten zuordnen. Die Farbnamen sind Planungshilfen;",
    "   Druckprofil und Filament wählst du im Slicer.",
    "4. Bahnvorschau, Sperrflächen und ggf. Reinigungsturm prüfen. Platte bei Bedarf neu anordnen.",
    "5. Bodenmatten nach X- und Y-Position in der Stückliste auslegen. Der Nullpunkt ist hinten links.",
    "6. Zwei gleich hohe und dicke, gerade Schalenränder nebeneinanderstellen. Den gedruckten",
    "   Verbindungsclip umdrehen und auf die beiden Ränder stecken. Vorher die Passprobe drucken.",
    ""
  );
  return lines.join("\r\n");
}

/**
 * Plan der Clip-Passprobe: zwei Probeschalen nebeneinander und vier Clips mit 0,2 bis 0,7 mm Spiel, alle für die
 * Wandstärke `wall` (aus `clip-passprobe.zip`: Schalen 44 × 35 × 14, Clips 22 × 13,6 × 7,4 bei 2,4 mm Wand).
 */
export function cabinetClipProbe(plan: Pick<CabinetPlan, "printer" | "margin">, wall = 2.4): CabinetPlan {
  const clipD = Number((4 * wall + 4).toFixed(2));
  const items: CabinetItem[] = [
    newCabinetItem("tray", 1, { name: "Probe A", w: 44, d: 35, h: 14, x: 0, y: 0, wall }),
    newCabinetItem("tray", 2, { name: "Probe B", w: 44, d: 35, h: 14, x: 44, y: 0, wall }),
    ...CABINET_CLIP_PROBE_PLAYS.map((play, i) =>
      newCabinetItem("clip", 3 + i, { name: `Clip Spiel ${mm2(play)} mm`, w: 22, d: clipD, h: 7.4, x: i * 23, y: 40, slot: i, wall, play })
    ),
  ];
  return {
    schema: CABINET_FILE_SCHEMA,
    name: "Clip-Passprobe",
    room: { w: 460, d: 360, h: 105, clearance: 2, snap: 10 },
    printer: plan.printer,
    margin: plan.margin,
    groupSlots: false,
    items,
    nextId: items.length + 1,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Lage im Schrank (3D-Montage)

/** Wie hoch ein Modul steht: auf einer Bodenmatte, die es ganz trägt, um deren Dicke. */
export function cabinetLift(plan: CabinetPlan): Map<number, number> {
  const lift = new Map<number, number>();
  for (const liner of plan.items.filter((it) => it.type === "liner")) {
    const mat = { x: liner.x, y: liner.y, ...footprint(liner) };
    for (const it of plan.items) {
      if (it.type === "liner") continue;
      const f = footprint(it);
      const inside = it.x >= mat.x - 1e-6 && it.y >= mat.y - 1e-6 && it.x + f.w <= mat.x + mat.w + 1e-6 && it.y + f.d <= mat.y + mat.d + 1e-6;
      if (inside) lift.set(it.id, Math.max(lift.get(it.id) ?? 0, liner.h));
    }
  }
  return lift;
}

/**
 * Wo ein Teil in der 3D-Montage steht. Gebaut wird es mit der Vorderkante auf y = 0; im Schrank zählt x nach rechts,
 * y nach hinten (der Plan zählt von hinten nach vorn, daher negativ) und z nach oben. Gedreht heißt: erst um 90° um z
 * drehen, dann verschieben.
 */
export function cabinetPiecePlacement(piece: CabinetPiece, lift = 0): { turned: boolean; x: number; y: number; z: number } {
  return piece.turn
    ? { turned: true, x: piece.x + piece.d, y: -(piece.y + piece.w), z: lift }
    : { turned: false, x: piece.x, y: -(piece.y + piece.d), z: lift };
}

/** Holt die Punkte eines Teils aus der 3D-Montage zurück in die Drucklage (Ecke vorn links unten im Ursprung). */
export function cabinetPrintPositions(positions: readonly number[], piece: CabinetPiece, lift = 0): number[] {
  const at = cabinetPiecePlacement(piece, lift);
  const out = new Array<number>(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]! - at.x;
    const y = positions[i + 1]! - at.y;
    // Umkehrung von (x, y) → (−y, x)
    out[i] = at.turned ? y : x;
    out[i + 1] = at.turned ? -x : y;
    out[i + 2] = positions[i + 2]! - at.z;
  }
  return out;
}

/** Teile vom Server (schon an ihrem Platz im Schrank) plus der Schrankboden als durchscheinende Fläche. */
export function withCabinetFloor(plan: CabinetPlan, parts: GeometryPart[]): GeometryPart[] {
  const placed = parts.filter((p) => p.mesh);
  const w = plan.room.w;
  const d = plan.room.d;
  // Die Teile zählen vom Schrankrand aus (Randspiel inklusive), der Boden reicht deshalb über den ganzen Schrank
  const [x0, x1, y0, y1, z0, z1] = [0, w, -d, 0, -0.8, 0];
  placed.push({
    partId: "schrank",
    nameKey: "Schrankboden (Ansicht)",
    role: "hardware_reference",
    meshRef: "schrank",
    colorHex: "#94a3b8",
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    materialRegionIds: [],
    volumeMm3: w * d * 0.8,
    manifold: true,
    mesh: {
      positions: [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1],
      indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
      vertexCount: 8,
      triangleCount: 12,
    },
    boundsMm: { min: [x0, y0, z0], max: [x1, y1, z1], size: [w, d, 0.8] },
  });
  return placed;
}
