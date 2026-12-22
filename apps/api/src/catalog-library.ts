import { readFileSync } from "node:fs";
import { DEFAULT_PRINTER_PROFILE_ID, PRINTER_CHOICES, PRINTER_PROFILES, printerBedText } from "@funkonext/contracts";
import type { VirtualCatalogEntry } from "@funkonext/core";
import { CURATED_VECTOR_ICONS, contrastRatio, relativeLuminance } from "@funkonext/geometry";
import {
  BRICK_BUILDER_MODULE_ID,
  CURATED_BRICK_TEMPLATES,
  CURATED_CRAFT_TEMPLATES,
  CURATED_DIN_SIGN_TEMPLATES,
  CURATED_GADGET_TEMPLATES,
  CURATED_HINGE_BOX_TEMPLATES,
  CURATED_BUSINESS_CARD_TEMPLATES,
  CURATED_LABEL_TEMPLATES,
  CURATED_ORGANIZER_TEMPLATES,
  CURATED_SWAP_TAG_TEMPLATES,
  DEFAULT_DIN_SIGN_PARAMS,
  DEFAULT_GADGET_PARAMS,
  DEFAULT_ORGANIZER_PARAMS,
  DIN_PICTOGRAM_SPECS,
  DIN_SIGNS_MODULE_ID,
  GADGETS_3D_MODULE_ID,
  HINGE_BOX_MODULE_ID,
  ORGANIZER_MODULE_ID,
  STAMP_CRAFT_MODULE_ID,
  SWAP_TAGS_MODULE_ID,
  TABLETOP_GAMES_MODULE_ID,
  buildKeychainCatalog,
  defaultPillTimes,
  type BrickPlacement,
  type CableMountStyle,
  type ChessPieceRole,
  type CoinStandard,
  type DinPictogramId,
  type DinSignMounting,
  type GadgetCarryMode,
  type OrganizerParameters,
  type SkadisHookStyle,
} from "@funkonext/module-labels";
import { buildGamesCatalog } from "./games-catalog.js";
import { CURATED_SPARE_PART_TEMPLATES } from "@funkonext/module-spare-parts";

/**
 * Deterministic Parametric Collection Library (4,800+ real printable 3D models — >= 500 per category).
 * Every single entry carries valid, schema-checked generator parameters cloned from verified base recipes,
 * renders a real 3D studio-lit PNG thumbnail on demand, opens directly in the free Guest Customizer,
 * and exports real watertight STL & 3MF geometry.
 */

const PUBLISHED_AT = "2026-12-16T00:00:00.000Z";
/** Current version of every generator used here (a test compares it with the installed releases). */
export const LIBRARY_MODULE_VERSION = "1.1.0";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

/** Ensure generated label parameters never fail LABEL.TEXT_OVERFLOW or LABEL.MOUNT_CONTENT_COLLISION */
function applySafeLabelText(p: Record<string, any>, text: string): void {
  const tb = p.textBlocks?.[0];
  if (!tb) return;
  tb.text = text;
  tb.minFontSizeMm = Math.min(Number(tb.minFontSizeMm) || 4.5, 3.0);
  if (p.qrBlocks?.length && tb.frame && p.size) {
    // The text sits right of the code: grow the plate to the right and move the code along, so its quiet zone stays free
    const delta = Math.max(0, Math.ceil(text.length * 4.4 - tb.frame.widthMm));
    tb.frame.widthMm += delta;
    p.size.widthMm += delta;
    for (const qr of p.qrBlocks) qr.frame.xMm -= delta / 2;
    return;
  }
  if (tb.frame && typeof tb.frame.widthMm === "number") {
    const needed = Math.max(tb.frame.widthMm, text.length * 4.4);
    if (needed > tb.frame.widthMm) {
      const delta = Math.ceil(needed - tb.frame.widthMm);
      tb.frame.widthMm += delta;
      if (p.size && typeof p.size.widthMm === "number") {
        const isHanging = p.mounting?.kind === "hanging" && Array.isArray(p.mounting.holes) && p.mounting.holes.length > 0;
        const margin = isHanging ? 30 : 24;
        p.size.widthMm = Math.max(p.size.widthMm, tb.frame.widthMm + margin);
        if (p.mounting?.kind === "screw" && Array.isArray(p.mounting.holes)) {
          const halfSpan = p.size.widthMm / 2 - 7;
          for (const h of p.mounting.holes) {
            if (typeof h.xMm === "number" && h.xMm !== 0) {
              h.xMm = h.xMm < 0 ? -halfSpan : halfSpan;
            }
          }
        } else if (isHanging) {
          const hole = p.mounting.holes[0]!;
          const holeR = (Number(hole.diameterMm) || 5) / 2;
          hole.xMm = Number((-p.size.widthMm / 2 + holeR + 4.5).toFixed(2));
          // Shift text frame safely right of hanging hole with >= 4 mm margin
          tb.frame.xMm = Number((hole.xMm + holeR + 4.0 + tb.frame.widthMm / 2).toFixed(2));
          // Ensure right edge of text frame still stays inside plate with >= 4 mm margin
          const rightEdge = tb.frame.xMm + tb.frame.widthMm / 2;
          if (rightEdge > p.size.widthMm / 2 - 4) {
            p.size.widthMm = Math.ceil((rightEdge + 4) * 2);
            hole.xMm = Number((-p.size.widthMm / 2 + holeR + 4.5).toFixed(2));
          }
        }
      }
    }
  }
}

const PALETTES = [
  { name: "Schiefer-Orange", a: "#1E293B", b: "#F97316", c: "#F8FAFC" },
  { name: "Marine-Weiß", a: "#1E3A8A", b: "#3B82F6", c: "#F8FAFC" },
  { name: "Waldgrün-Creme", a: "#14532D", b: "#22C55E", c: "#FEF9C3" },
  { name: "Graphit-Gold", a: "#18181B", b: "#EAB308", c: "#F8FAFC" },
  { name: "Terrakotta-Sand", a: "#9A3412", b: "#F59E0B", c: "#FFFBEB" },
  { name: "Beere-Rosé", a: "#881337", b: "#F43F5E", c: "#FFF1F2" },
  { name: "Petrol-Mint", a: "#134E4A", b: "#14B8A6", c: "#F0FDFA" },
  { name: "Creme-Anthrazit", a: "#F1ECE1", b: "#334155", c: "#EA580C" },
];

/** Below this luminance ratio a text or motif practically disappears in front of its plate. */
const MIN_LEGIBLE_CONTRAST = 2;
/** Dark modules on a light plate with this ratio scan reliably. */
const MIN_QR_CONTRAST = 4.5;

function pickByContrast(against: string, candidates: string[]): string {
  return [...candidates].sort((a, b) => contrastRatio(b, against) - contrastRatio(a, against))[0]!;
}

/** Palettes are combined freely with products, so colours that end up next to each other are checked here once. */
function ensureLegibleColors(entry: VirtualCatalogEntry): void {
  const m = entry.parameters.materials as Record<string, string> | undefined;
  if (!m) return;
  const swapIfTooClose = (front: string, back: string, spare: string) => {
    if (contrastRatio(m[front]!, m[back]!) >= MIN_LEGIBLE_CONTRAST) return;
    m[front] = pickByContrast(m[back]!, contrastRatio(m[spare]!, m[back]!) >= 3 ? [m[spare]!] : ["#0F172A", "#F8FAFC"]);
  };
  if (entry.moduleId === "labels") {
    if ((entry.parameters.qrBlocks as unknown[] | undefined)?.length) {
      // Phone cameras expect dark modules on a light plate
      const colors = [m.baseHex!, m.markingHex!, m.holderHex!].sort((a, b) => relativeLuminance(a) - relativeLuminance(b));
      m.markingHex = colors[0]!;
      m.baseHex = contrastRatio(colors[0]!, colors[2]!) >= MIN_QR_CONTRAST ? colors[2]! : "#F8FAFC";
    } else {
      swapIfTooClose("markingHex", "baseHex", "holderHex");
    }
  } else if (entry.moduleId === TABLETOP_GAMES_MODULE_ID) {
    swapIfTooClose("accentHex", "bodyHex", "accentHex");
  } else if (entry.moduleId === SWAP_TAGS_MODULE_ID) {
    swapIfTooClose("textHex", "plateHex", "carrierHex");
  } else if (entry.moduleId === HINGE_BOX_MODULE_ID) {
    swapIfTooClose("motifHex", "lidAccentHex", "boxHex");
  }
}

/**
 * Measured sizes of every entry: templateId -> [x, y, z, separately printed bodies].
 * Written by `npx tsx scripts/measure-catalog.ts`; tests/catalog-library.test.ts fails when geometry and file drift apart.
 */
const MEASURED: Record<string, [number, number, number, number]> = (() => {
  try {
    return JSON.parse(readFileSync(new URL("./catalog-dimensions.json", import.meta.url), "utf8"));
  } catch (err) {
    console.warn("[katalog] catalog-dimensions.json fehlt oder ist beschädigt, es gelten die ungefähren Maße:", err);
    return {};
  }
})();

function applyMeasuredSize(entry: VirtualCatalogEntry): void {
  const measured = MEASURED[entry.templateId];
  if (!measured) return;
  const [x, y, z, bodies] = measured;
  const mm = (v: number) => String(v).replace(".", ",");
  const round = entry.approximateDimensionsMm.startsWith("Ø") && bodies === 1 && x === y;
  const note = /\((?:\d+ Steine|offen)\)$/.exec(entry.approximateDimensionsMm)?.[0] ?? (bodies > 1 ? `(${bodies} Teile)` : "");
  entry.approximateDimensionsMm = `${round ? `Ø ${mm(x)}` : `${mm(x)} × ${mm(y)}`} × ${mm(z)} mm${note ? ` ${note}` : ""}`;

  if (!("printerProfileId" in entry.parameters)) return;
  const fits = PRINTER_CHOICES.find(({ id }) => {
    const [bedX, bedY, height] = PRINTER_PROFILES[id].usableVolumeMm;
    return z <= height && ((x <= bedX && y <= bedY) || (y <= bedX && x <= bedY));
  });
  if (fits && fits.id !== DEFAULT_PRINTER_PROFILE_ID) {
    entry.parameters.printerProfileId = fits.id;
    entry.summary = `${entry.summary} Braucht ein Druckbett ab ${printerBedText(fits.id)}.`;
  }
}

let cachedLibrary: VirtualCatalogEntry[] | null = null;

function buildLabelsCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Beschriftungen & Schilder";
  const baseWorkshop = CURATED_LABEL_TEMPLATES[0]!.parameters;
  const baseDoor = CURATED_LABEL_TEMPLATES[1]!.parameters;
  const baseHanging = CURATED_LABEL_TEMPLATES[2]!.parameters;
  const baseSlideIn = CURATED_LABEL_TEMPLATES[3]!.parameters;
  const baseDesk = CURATED_LABEL_TEMPLATES[4]!.parameters;
  const baseQr = CURATED_LABEL_TEMPLATES[5]!.parameters;
  const baseSlideSign = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "slide_door_sign")!.parameters;

  // 1. Workshop & Hardware Drawer Labels (160 items: real fastener, drill, cable & tool labels)
  const workshopItems = [
    "M2 SCHRAUBEN", "M2.5 SCHRAUBEN", "M3 SCHRAUBEN", "M4 SCHRAUBEN", "M5 SCHRAUBEN", "M6 SCHRAUBEN", "M8 SCHRAUBEN", "M10 SCHRAUBEN",
    "M3 MUTTERN", "M4 MUTTERN", "M5 MUTTERN", "M6 MUTTERN", "M8 MUTTERN", "M3 SCHEIBEN", "M4 SCHEIBEN", "M5 SCHEIBEN",
    "TORX T8", "TORX T10", "TORX T15", "TORX T20", "TORX T25", "TORX T30", "INBUS 1.5", "INBUS 2.0",
    "INBUS 2.5", "INBUS 3.0", "INBUS 4.0", "INBUS 5.0", "INBUS 6.0", "BOHRER 2-5", "BOHRER 6-10", "HOLZBOHRER",
    "METALLBOHRER", "STEINBOHRER", "SENKER", "GEWINDEBOHRER", "ZANGEN", "SCHRAUBENDREHER", "FEILEN", "SÄGEN",
    "LÖTZINN", "SCHRUMPFSCHLAUCH", "KABELBINDER", "WAGO KLEMMEN", "ADERENDHÜLSEN", "SICHERUNGEN", "BATTERIEN AA", "BATTERIEN AAA",
    "KNOPFZELLEN", "USB-C KABEL", "HDMI KABEL", "LAN KABEL", "NETZTEILE", "SD KARTEN", "ADAPTER", "KLEBSTOFF",
    "SEKUNDENKLEBER", "ISOLIERBAND", "SCHLEIFPAPIER", "DÜSEN 0.2", "DÜSEN 0.4", "DÜSEN 0.6", "DÜSEN 0.8", "ERSATZTEILE",
    "KUGELLAGER 608", "MAGNETE 6x2", "MAGNETE 8x3", "GEWINDEEINSÄTZE", "FEDERN", "O-RINGE", "SPLINTE", "NIETEN",
    "HOLZSCHRAUBEN", "DÜBEL 6mm", "DÜBEL 8mm", "DÜBEL 10mm", "NAGEL-SET", "REINIGER", "ÖL & FETT", "MESSWERKZEUG",
  ];
  const labelVariants = [
    { suffix: "Schraubschild", base: baseWorkshop, sub: "Werkstatt-Schild", w: 80, h: 26 },
    { suffix: "Einsteckschild", base: baseSlideIn, sub: "Einsteckschild", w: 74, h: 24 },
  ];
  for (let i = 0; i < workshopItems.length; i++) {
    const text = workshopItems[i]!;
    for (let v = 0; v < labelVariants.length; v++) {
      const lv = labelVariants[v]!;
      const pal = PALETTES[(i + v * 3) % PALETTES.length]!;
      const p = clone(lv.base);
      applySafeLabelText(p as unknown as Record<string, any>, text);
      p.materials = { baseHex: pal.a, markingHex: pal.c, holderHex: pal.b };
      entries.push({
        slug: `schild-werkstatt-${slugify(text)}-${slugify(lv.suffix)}`,
        templateId: `cat-lbl-ws-${i}-${v}`,
        moduleId: "labels",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${lv.suffix} „${text}“ (${pal.name})`,
        summary: `Klare Werkstatt-Beschriftung „${text}“ als ${lv.suffix} mit kontrastreicher 3D-Schrift (${lv.w} × ${lv.h} mm).`,
        useCase: "Werkstatt, Sortierkasten, Schublade & Lagerfach",
        category: cat,
        subcategory: lv.sub,
        approximateDimensionsMm: `${lv.w} × ${lv.h} × 3,0 mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 2. Room, Office, Door & Desk Signs (180 items)
  const roomNames = [
    "BÜRO", "HOMEOFFICE", "WERKSTATT", "3D-DRUCK", "KÜCHE", "BAD", "GÄSTE-WC", "KELLER", "GARAGE", "LAGER",
    "SPEISEKAMMER", "WASCHKÜCHE", "HEIZRAUM", "SERVERRAUM", "LABOR", "ATELIER", "STUDIO", "BESPRECHUNG", "EMPFANG", "ARCHIV",
    "KINDERZIMMER", "SCHLAFZIMMER", "WOHNZIMMER", "GÄSTEZIMMER", "FITNESS", "HOBBYRAUM", "MUSIKZIMMER", "BIBLIOTHEK", "DACHBODEN", "TERRASSE",
    "BALKON", "GARTENHAUS", "FAHRRADRAUM", "MÜLLRAUM", "POST", "PAKETE", "BRIEFKASTEN", "KLINGEL", "EINGANG", "AUSGANG",
    "GARDEROBE", "TEEKÜCHE", "PAUSE", "PRIVAT", "ZUTRITT", "TECHNIK", "ELEKTRO", "NETZWERK", "BACKUP", "DRUCKER",
    "SCANNER", "KASSE", "INFO", "SERVICE", "ABHOLUNG", "WARENEINGANG", "VERSAND", "QUALITÄT", "PROTOTYPEN", "MONTAGE",
  ];
  const signKinds = [
    { suffix: "Türschild Einlage", base: baseDoor, sub: "Türschild", dims: "140 × 42 × 4,0 mm" },
    { suffix: "Tischschild + Ständer", base: baseDesk, sub: "Tischschild", dims: "110 × 42 × 30 mm" },
    { suffix: "Anhänger-Schild", base: baseHanging, sub: "Anhängeschild", dims: "64 × 32 × 3,2 mm" },
  ];
  for (let i = 0; i < roomNames.length; i++) {
    const room = roomNames[i]!;
    for (let k = 0; k < signKinds.length; k++) {
      const sk = signKinds[k]!;
      const pal = PALETTES[(i + k * 2) % PALETTES.length]!;
      const p = clone(sk.base);
      applySafeLabelText(p as unknown as Record<string, any>, room);
      p.materials = { baseHex: pal.a, markingHex: pal.c, holderHex: pal.b };
      entries.push({
        slug: `schild-raum-${slugify(room)}-${slugify(sk.suffix)}`,
        templateId: `cat-lbl-rm-${i}-${k}`,
        moduleId: "labels",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${sk.suffix} „${room}“ (${pal.name})`,
        summary: `Parametrisches ${sk.suffix} für „${room}“ mit kontraststarker Mehrfarb-Beschriftung.`,
        useCase: "Zuhause, Büro, Homeoffice, Verein & Gewerbe",
        category: cat,
        subcategory: sk.sub,
        approximateDimensionsMm: sk.dims,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 3. Sliding Two-State Door Signs (100 items: real status pairs × color styles)
  const slidePairs: Array<[string, string, string]> = [
    ["FREI", "BESETZT", "Büro & Besprechungsraum"],
    ["KOMM REIN", "BITTE NICHT", "Homeoffice & Kinderzimmer"],
    ["OFFEN", "ZU", "Laden, Praxis & Studio"],
    ["SAUBER", "SCHMUTZIG", "Spülmaschine & Haushalt"],
    ["ANWESEND", "ABWESEND", "Arbeitsplatz & Büro"],
    ["IM CALL", "FREI", "Remote-Arbeit & Meeting"],
    ["DRUCK LÄUFT", "DRUCK FERTIG", "3D-Drucker & Werkstatt"],
    ["ON AIR", "OFF AIR", "Streaming, Podcast & Studio"],
    ["GEGESSEN", "HUNGRIG", "Haustier-Fütterung (Hund/Katze)"],
    ["VOLL", "LEER", "Lager, Vorrat & Kaffee"],
    ["GELADEN", "LADEN", "Werkzeug-Akkus & Powerbank"],
    ["AKTIV", "PAUSE", "Arbeitsstation & Maschine"],
    ["GEPRÜFT", "OFFEN", "Werkstatt & Qualitätskontrolle"],
    ["JA", "NEIN", "Alltag & Büro"],
    ["WACH", "SCHLÄFT", "Kinderzimmer & Baby"],
    ["ZURÜCK", "UNTERWEGS", "Büro & Empfang"],
    ["HEISS", "KALT", "Küche & Werkstatt"],
    ["EIN", "AUS", "Geräte-Hinweis"],
    ["START", "STOPP", "Werkstatt & Hobby"],
    ["HOME", "AWAY", "Eingang & Familie"],
  ];
  for (let i = 0; i < slidePairs.length; i++) {
    const [a, b, useCase] = slidePairs[i]!;
    for (let c = 0; c < 5; c++) {
      const pal = PALETTES[(i + c) % PALETTES.length]!;
      const p = clone(baseSlideSign);
      p.primaryText = a;
      p.secondaryText = b;
      p.materials = { primaryHex: pal.a, secondaryHex: c % 2 === 0 ? "#16A34A" : pal.b, accentHex: "#DC2626" };
      entries.push({
        slug: `schiebeschild-${slugify(a)}-${slugify(b)}-${c + 1}`,
        templateId: `cat-lbl-slide-${i}-${c}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Schiebeschild „${a} / ${b}“ · ${pal.name}`,
        summary: `Zweiteiliges Alltagsschild mit Schwalbenschwanz-Schieber für den Wechsel zwischen „${a}“ und „${b}“.`,
        useCase,
        category: cat,
        subcategory: "Schiebeschild",
        approximateDimensionsMm: "136 × 42 × 6,4 mm",
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 4. QR Code & Smart Home / Event Signs (80 items)
  const qrTopics = [
    "GÄSTE-WLAN", "SMART HOME", "PORTFOLIO", "INSTAGRAM", "WEBSITE", "SPEISEKARTE", "KONTAKT", "NOTFALL-INFO",
    "HAUSREGELN", "ANLEITUNG", "CHECK-IN", "WERKSTATT-WIKI", "ERSATZTEIL-LINK", "DRUCK-PROFIL", "PLAYLIST", "KALENDER",
    "VEREINS-INFO", "FEEDBACK", "SUPPORT", "VISITE",
  ];
  for (let i = 0; i < qrTopics.length; i++) {
    const topic = qrTopics[i]!;
    for (let v = 0; v < 4; v++) {
      const pal = PALETTES[(i + v * 2) % PALETTES.length]!;
      const p = clone(baseQr);
      applySafeLabelText(p as unknown as Record<string, any>, topic);
      p.materials = { baseHex: pal.a, markingHex: pal.c, holderHex: pal.b };
      entries.push({
        slug: `qr-schild-${slugify(topic)}-${v + 1}`,
        templateId: `cat-lbl-qr-${i}-${v}`,
        moduleId: "labels",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `QR-Schild „${topic}“ · ${pal.name}`,
        summary: `Funktionales 3D-QR-Schild „${topic}“ mit geschützter Ruhezone und Kontrast-Schrift.`,
        useCase: "Gäste-WLAN, Ferienwohnung, Büro, Messe & Smart Home",
        category: cat,
        subcategory: "QR-Schild",
        approximateDimensionsMm: "90 × 52 × 3,0 mm",
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 5. Business cards: 5 layouts × 5 further colour pairs, always dark on light so that phones read the code
  const cardColors = [
    ["Weiß und Petrol", "#F8FAFC", "#0F766E"], ["Sand und Espresso", "#F1E7D3", "#3F2A1D"], ["Hellblau und Marine", "#DBEAFE", "#1E3A8A"],
    ["Rosé und Beere", "#FCE7F3", "#831843"], ["Mint und Tanne", "#DCFCE7", "#14532D"],
  ] as const;
  for (const tpl of CURATED_BUSINESS_CARD_TEMPLATES) {
    for (const [name, baseHex, markingHex] of cardColors) {
      const p = clone(tpl.parameters);
      p.materials = { baseHex, markingHex, holderHex: "#475569" };
      entries.push({
        slug: `${tpl.slug}-${slugify(name)}`, templateId: `cat-lbl-${tpl.slug}-${slugify(name)}`, moduleId: "labels", moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${tpl.title} · ${name}`, summary: tpl.summary, useCase: tpl.useCase, category: cat, subcategory: "Visitenkarten",
        approximateDimensionsMm: "85 × 55 × 1,2 mm", license: "CC-BY-4.0", parameters: p as unknown as Record<string, unknown>, publishedAt: "2026-12-18T00:00:00.000Z",
      });
    }
  }

  return entries;
}

function buildSparePartsCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Kleine Ersatzteile";
  const baseCap = CURATED_SPARE_PART_TEMPLATES[0]!.parameters;
  const basePlug = CURATED_SPARE_PART_TEMPLATES[1]!.parameters;
  const baseFoot = CURATED_SPARE_PART_TEMPLATES[2]!.parameters;
  const baseSpacer = CURATED_SPARE_PART_TEMPLATES[3]!.parameters;
  const baseKnob = CURATED_SPARE_PART_TEMPLATES[4]!.parameters;
  const baseHandle = CURATED_SPARE_PART_TEMPLATES[5]!.parameters;
  const colors = ["#1E293B", "#334155", "#2563EB", "#0F766E", "#D97706", "#DC2626", "#475569", "#14532D"];

  // 1. Round End Caps & Through-Sleeves: 6mm..44mm × 2 depths × 2 variants (120 items)
  const capDiams = [6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 25, 26, 28, 30, 32, 35, 38, 40, 42, 44, 45, 48, 50, 52];
  for (let i = 0; i < capDiams.length; i++) {
    const d = capDiams[i]!;
    for (const [variant, label, depth] of [
      ["round_closed", "Schutzkappe kurz", 14],
      ["round_closed", "Schutzkappe lang", 24],
      ["round_sleeve", "Durchgangshülse kurz", 16],
      ["round_sleeve", "Durchgangshülse lang", 28],
    ] as const) {
      const p = clone(baseCap) as any;
      p.variant = variant;
      p.interface.source.diameterMm = d;
      p.interface.source.availableLengthMm = depth + 4;
      p.interface.engagementDepthMm = depth;
      if (variant === "round_sleeve") {
        delete p.body.endThicknessMm;
        p.body.lengthMm = depth;
      }
      p.colorHex = colors[(i + depth) % colors.length];
      entries.push({
        slug: `ersatzteil-${slugify(label)}-d${d}mm`,
        templateId: `cat-sp-cap-${d}-${slugify(label)}`,
        moduleId: "spare-parts",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${label} Ø ${d} mm (${depth} mm tief)`,
        summary: `Parametrische ${label} für Ø ${d} mm Rundstab/Rohr (0,30 mm diametrales Spiel, 0,6 mm Einführfase).`,
        useCase: "Stuhlbeine, Rundrohre, Gewindestangen & Rahmenenden",
        category: cat,
        subcategory: "Kappen & Hülsen",
        approximateDimensionsMm: `Ø ${(d + 3.5).toFixed(1)} × ${depth + 2} mm`,
        license: "CC-BY-4.0",
        parameters: p,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 2. Round Plugs with Flange: 8mm..50mm × 3 depths (90 items)
  const plugDiams = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 25, 26, 28, 30, 32, 34, 35, 36, 38, 40, 42, 45, 48, 50];
  for (let i = 0; i < plugDiams.length; i++) {
    const d = plugDiams[i]!;
    for (const depth of [10, 16, 22]) {
      const p = clone(basePlug) as any;
      p.interface.source.diameterMm = d;
      p.interface.source.availableDepthMm = depth + 4;
      p.interface.engagementDepthMm = depth;
      p.colorHex = colors[(i + depth) % colors.length];
      entries.push({
        slug: `ersatzteil-stopfen-d${d}mm-t${depth}mm`,
        templateId: `cat-sp-plug-${d}-${depth}`,
        moduleId: "spare-parts",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Rohr-Einsteckstopfen Ø ${d} mm (${depth} mm Einstecktiefe)`,
        summary: `Männlicher Blindstopfen für Ø ${d} mm Öffnungen mit 2 mm Überstandflansch und Einführfase.`,
        useCase: "Stahlrohre, Möbelbohrungen, Abdeckungen & Gehäuseöffnungen",
        category: cat,
        subcategory: "Stopfen",
        approximateDimensionsMm: `Ø ${d + 4} × ${depth + 2.4} mm`,
        license: "CC-BY-4.0",
        parameters: p,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 3. Furniture Feet & Glides (Rect profiles from 15x15 to 50x30 × 2 sole heights = 84 items)
  const rectProfiles: Array<[number, number]> = [
    [15, 15], [16, 16], [18, 18], [20, 10], [20, 15], [20, 20], [22, 22], [25, 15], [25, 20], [25, 25],
    [28, 28], [30, 15], [30, 20], [30, 25], [30, 30], [32, 32], [35, 20], [35, 25], [35, 35], [40, 20],
    [40, 25], [40, 30], [40, 40], [45, 25], [45, 45], [50, 25], [50, 30], [50, 40],
  ];
  for (let i = 0; i < rectProfiles.length; i++) {
    const [rw, rh] = rectProfiles[i]!;
    for (const sole of [3.5, 5.5, 8.0]) {
      const p = clone(baseFoot) as any;
      p.interface.source.widthMm = rw;
      p.interface.source.heightMm = rh;
      p.body.soleThicknessMm = sole;
      p.colorHex = colors[(i + Math.round(sole)) % colors.length];
      entries.push({
        slug: `ersatzteil-gleiter-${rw}x${rh}mm-sohle-${String(sole).replace(".", "_")}`,
        templateId: `cat-sp-foot-${rw}x${rh}-${sole}`,
        moduleId: "spare-parts",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Möbel-Schutzgleiter ${rw} × ${rh} mm (${sole} mm Sohle)`,
        summary: `Aufsteckfuß für ${rw} × ${rh} mm Vierkantrohr mit ${sole} mm verstärkter Bodensohle und 0,20 mm Seiten-Spiel.`,
        useCase: "Stuhlbeine, Tischgestelle, Regale & Werkbänke",
        category: cat,
        subcategory: "Füße & Schutzgleiter",
        approximateDimensionsMm: `${rw + 6} × ${rh + 6} × ${14 + sole} mm`,
        license: "CC-BY-4.0",
        parameters: p,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 4. Precision Spacers: M3..M12 bores × 12 heights (108 items)
  const bores: Array<{ label: string; bore: number; od: number }> = [
    { label: "M3", bore: 3.2, od: 8 },
    { label: "M4", bore: 4.2, od: 10 },
    { label: "M5", bore: 5.2, od: 12 },
    { label: "M6", bore: 6.2, od: 14 },
    { label: "M8", bore: 8.2, od: 18 },
    { label: "M10", bore: 10.2, od: 22 },
    { label: "M12", bore: 12.2, od: 26 },
    { label: "Ø 6,5", bore: 6.5, od: 16 },
    { label: "Ø 10,5", bore: 10.5, od: 24 },
  ];
  const spacerHeights = [3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 25, 30];
  for (let i = 0; i < bores.length; i++) {
    const b = bores[i]!;
    for (const sh of spacerHeights) {
      const p = clone(baseSpacer) as any;
      p.interface.source.diameterMm = b.bore;
      p.body.spacerHeightMm = sh;
      p.body.outerDiameterMm = b.od;
      p.colorHex = colors[(i + sh) % colors.length];
      entries.push({
        slug: `ersatzteil-distanzstueck-${slugify(b.label)}-h${sh}mm`,
        templateId: `cat-sp-sp-${i}-${sh}`,
        moduleId: "spare-parts",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Distanzstück ${b.label} (Höhe ${sh} mm · Außen-Ø ${b.od} mm)`,
        summary: `Abstandsring für ${b.label}-Durchgangsbohrung mit exakt ${sh} mm Funktionshöhe zwischen den Auflageflächen.`,
        useCase: "Platinen, Halterungen, 3D-Drucker-Mods & Gerätegehäuse",
        category: cat,
        subcategory: "Distanzstücke",
        approximateDimensionsMm: `Ø ${b.od} × ${sh} mm`,
        license: "CC-BY-4.0",
        parameters: p,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 5. Rotary Knobs for D-Shafts: 6mm / 6.35mm / 8mm × 5 outer diameters × 4 heights × 2 rib styles (60 items)
  const knobDiams = [16, 20, 24, 28, 34, 40];
  const knobShafts: Array<[number, number, string]> = [
    [6.0, 4.5, "6 mm D-Welle"],
    [6.35, 4.8, "6,35 mm (1/4\") D-Welle"],
    [8.0, 6.2, "8 mm D-Welle"],
  ];
  for (let i = 0; i < knobDiams.length; i++) {
    const od = knobDiams[i]!;
    for (const [sd, fh, slabel] of knobShafts) {
      for (const [kh, ribs] of [[14, 12], [18, 20], [22, 24]] as const) {
        const p = clone(baseKnob) as any;
        p.interface.source.diameterMm = sd;
        p.interface.source.flatHeightMm = fh;
        p.body.outerDiameterMm = od;
        p.body.totalHeightMm = kh;
        p.body.gripRibCount = ribs;
        p.colorHex = colors[(i + kh) % colors.length];
        entries.push({
          slug: `ersatzteil-drehknopf-d${od}mm-h${kh}-${slugify(slabel)}`,
          templateId: `cat-sp-knob-${od}-${sd}-${kh}`,
          moduleId: "spare-parts",
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Drehknopf Ø ${od} × ${kh} mm für ${slabel} (${ribs} Rippen)`,
          summary: `Griffiger Bedienknopf mit ${ribs} Riffelungen, Positionsmarkierung und echtem Normal-Offset auf ${slabel}.`,
          useCase: "Audio-Potis, Küchengeräte, Netzteile & Maschinenregler",
          category: cat,
          subcategory: "Knöpfe",
          approximateDimensionsMm: `Ø ${od} × ${kh} mm`,
          license: "CC-BY-4.0",
          parameters: p,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 6. Bridge Handles: hole pitches 32..160mm × 5 widths × 2 heights (64 items)
  const pitches = [32, 48, 56, 64, 72, 80, 96, 112, 128, 144, 160];
  for (let i = 0; i < pitches.length; i++) {
    const pitch = pitches[i]!;
    for (const [gw, gh, holeD, style] of [
      [10, 18, 3.4, "Schmal M3"],
      [12, 22, 4.4, "Standard M4"],
      [14, 26, 4.4, "Komfort M4"],
      [16, 28, 5.4, "Kraftgriff M5"],
      [12, 20, 4.4, "Flach M4"],
      [14, 24, 5.4, "Werkstatt M5"],
    ] as const) {
      const p = clone(baseHandle) as any;
      p.body.holeCenterDistanceMm = pitch;
      p.body.holeDiameterMm = holeD;
      p.body.gripWidthMm = gw;
      p.body.gripClearanceHeightMm = gh;
      p.colorHex = colors[(i + gh) % colors.length];
      entries.push({
        slug: `ersatzteil-buegelgriff-${pitch}mm-${slugify(style)}`,
        templateId: `cat-sp-hdl-${pitch}-${slugify(style)}`,
        moduleId: "spare-parts",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Bügelgriff ${pitch} mm Lochabstand (${style})`,
        summary: `Ergonomischer Bügelgriff mit exakt ${pitch} mm Lochmittenabstand, ${gh} mm Griffhöhe und ${gw} mm Breite.`,
        useCase: "Schubladen, Werkstatt-Schränke, Gehäuse & Klappen",
        category: cat,
        subcategory: "Einfache Griffe",
        approximateDimensionsMm: `${pitch + 16} × ${gw + 4} × ${gh + 10} mm`,
        license: "CC-BY-4.0",
        parameters: p,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  return entries;
}

function buildSwapTagsCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Steck- & Wechselsysteme";
  const baseSwap = CURATED_SWAP_TAG_TEMPLATES[0]!.parameters;

  const connectors: Array<{ kind: "mushroom_lock" | "dovetail_slide" | "snap_pin" | "magnet_swap"; label: string }> = [
    { kind: "mushroom_lock", label: "Pilzkopf Dual-Lock" },
    { kind: "dovetail_slide", label: "Schwalbenschwanz" },
    { kind: "snap_pin", label: "Bajonett-Klick" },
    { kind: "magnet_swap", label: "Magnet-System" },
  ];

  const motifs = [
    "HAUSSCHLÜSSEL", "AUTOSCHLÜSSEL", "KELLER", "GARAGE", "BÜRO", "WERKSTATT", "FAHRRAD", "BRIEFKASTEN",
    "KOFFER", "RUCKSACK", "SPORTTASCHE", "SCHULRANZEN", "KAMERA", "LAPTOP", "WERKZEUG", "SPIND",
    "HUND", "KATZE", "LUCY", "MAX", "LUNA", "BELLA", "MILO", "CHARLIE",
    "EMMA", "NOAH", "MIA", "LEON", "SOPHIE", "PAUL", "HANNA", "LUCA",
    "TEAM", "CREW", "VIP", "ADMIN", "GAST", "CHEF", "NOTFALL", "ERSTE HILFE",
    "FEUERWEHR", "VEREIN", "CAMPING", "REISE", "URLAUB", "FESTIVAL", "GYM", "SAUNA",
    "DRUCKER 1", "DRUCKER 2", "FILAMENT", "AKKU VOLL", "AKKU LEER", "ERSATZ", "TEST", "PROFI",
    "MAMA", "PAPA", "OMA", "OPA", "KIND", "BABY", "SCHULE", "KITA",
    "GARTEN", "TERRASSE", "BOOT", "MOTORRAD", "WOHNMOBIL", "ANHÄNGER", "TREKKING", "WANDERN",
    "MUSIK", "GITARRE", "GAMING", "STUDIO", "FOTO", "VIDEO", "DROHNE", "RC-CAR",
    "PLA", "PETG", "TPU", "ASA", "LAGER A", "LAGER B", "BOX 1", "BOX 2",
    "KÜCHE", "BAD", "FLUR", "SERVER", "NETZWERK", "WLAN", "SMART", "HOME",
    "NORD", "SÜD", "OST", "WEST", "EDITION", "CUSTOM", "FORGE", "CRAFT",
    "START", "ZIEL", "KLUB", "SPORT", "FUSSBALL", "TENNIS", "RAD", "LAUFEN",
    "KAFFEE", "TEE", "PAUSE", "LUNCH", "SNACK", "WATER", "POWER", "LIGHT",
    "KLEBEPAD", "MONTAGEPAD", "TESTPAD", "WECHSELPAD", "DUALPAD", "CLIP-TAG", "RING-TAG", "BAND-TAG",
  ];

  for (let i = 0; i < motifs.length; i++) {
    const labelText = motifs[i]!;
    for (let c = 0; c < connectors.length; c++) {
      const conn = connectors[c]!;
      const pal = PALETTES[(i + c * 2) % PALETTES.length]!;
      const isPad = labelText.includes("PAD");
      const p = clone(baseSwap);
      p.connectorKind = conn.kind;
      if (conn.kind === "magnet_swap") {
        p.carrierThicknessMm = 3.0;
        p.plateThicknessMm = 3.0;
      } else if (conn.kind === "snap_pin") {
        p.carrierThicknessMm = 2.4;
        p.plateThicknessMm = 1.8;
      } else if (conn.kind === "dovetail_slide") {
        p.carrierThicknessMm = 2.2;
        p.plateThicknessMm = 2.2;
      }
      p.labelText = isPad ? "" : labelText;
      p.holeKind = isPad ? "none" : i % 3 === 0 ? "slot" : i % 3 === 1 ? "single_hole" : "dual_hole";
      p.textVertical = i % 2 === 0 || labelText.length > 3; // longer words do not fit across the narrow plate
      p.widthMm = isPad ? 30 : 24 + (i % 3) * 4;
      p.lengthMm = isPad ? 50 : 76 + (i % 4) * 6;
      p.materials = { carrierHex: pal.a, plateHex: pal.b, textHex: pal.c };
      entries.push({
        slug: `wechsel-${slugify(conn.kind)}-${slugify(labelText)}`,
        templateId: `cat-sw-${c}-${i}`,
        moduleId: SWAP_TAGS_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${conn.label}: „${labelText}“ (${pal.name})`,
        summary: `Austauschbares ${conn.label}-Wechselsystem für „${labelText}“ – 100 % supportfrei in mm mit wiederverwendbarem Träger.`,
        useCase: "Schlüsselband, Rucksack, Koffer, Werkzeugkasten & Wechsel-Motive",
        category: cat,
        subcategory: conn.label,
        approximateDimensionsMm: `${p.widthMm} × ${p.lengthMm} mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  return entries;
}

function buildStampCraftCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Stempel, Walzen & Craft";
  const baseStamp = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "makers_mark")!.parameters;
  const baseCookie = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "cookie_cutter")!.parameters;
  const baseClay = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "clay_mold")!.parameters;
  const baseRoller = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "pattern_roller" && t.parameters.outputMode === "roller_with_handle")!.parameters;
  const baseFolder = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "pattern_roller" && t.parameters.outputMode === "embossing_folder")!.parameters;

  // 1. Maker's Mark Hand Stamps: 26 CC0 icons × 8 craft mottos & shapes (208 items)
  const stampMottos: Array<[string, string, "circle" | "rounded_rect" | "hexagon" | "heart", number]> = [
    ["HANDMADE", "WITH LOVE", "circle", 42],
    ["CERAMICS", "STUDIO", "circle", 36],
    ["SELF MADE", "EDITION", "hexagon", 44],
    ["ARTISAN", "CRAFT", "circle", 48],
    ["ORIGINAL", "BY ME", "rounded_rect", 46],
    ["BAKERY", "FRESH", "circle", 40],
    ["WORKSHOP", "CUSTOM", "hexagon", 42],
    ["GIFT TAG", "FOR YOU", "heart", 42],
  ];
  for (let icIdx = 0; icIdx < CURATED_VECTOR_ICONS.length; icIdx++) {
    const icon = CURATED_VECTOR_ICONS[icIdx]!;
    for (let m = 0; m < stampMottos.length; m++) {
      const [t1, t2, shape, size] = stampMottos[m]!;
      const pal = PALETTES[(icIdx + m) % PALETTES.length]!;
      const p = clone(baseStamp);
      p.shape = shape;
      p.diameterOrWidthMm = size;
      p.lengthOrHeightMm = size;
      p.primaryText = t1;
      p.secondaryText = t2;
      p.iconId = icon.id;
      p.materials = { primaryHex: pal.a, secondaryHex: pal.b, accentHex: pal.c };
      entries.push({
        slug: `stempel-makers-mark-${slugify(icon.id)}-${slugify(t1)}-${shape}`,
        templateId: `cat-sc-mm-${icIdx}-${m}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Maker's Mark Stempel „${icon.labelDe}“ · ${t1} (Ø ${size} mm)`,
        summary: `Ergonomischer Handstempel mit Bogenschrift „${t1} / ${t2}“, CC0-Motiv „${icon.labelDe}“ und Wechsel-Kupplung.`,
        useCase: "Ton, Keramik, Seife, Leder, Wachssiegel & Bastelteig",
        category: cat,
        subcategory: "Maker's Mark Stempel",
        approximateDimensionsMm: `Ø ${size} mm + Griff`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 2. Pattern Rollers & Paper Embossing Folders + 2D Plotter SVG/DXF (144 items)
  const patterns: Array<{ id: "honeycomb" | "brick_wall" | "waves" | "stars" | "ribs" | "text_repeat"; label: string }> = [
    { id: "honeycomb", label: "Wabenmuster" },
    { id: "brick_wall", label: "Mauerwerk" },
    { id: "waves", label: "Wellenstruktur" },
    { id: "stars", label: "Sternenmuster" },
    { id: "ribs", label: "Feinrippen" },
    { id: "text_repeat", label: "Schriftband" },
  ];
  const rollerConfigs = [
    { label: "Mini-Walze 26 mm", d: 26, l: 48, out: "roller_with_handle" },
    { label: "Standard-Walze 34 mm", d: 34, l: 64, out: "roller_with_handle" },
    { label: "Breit-Walze 44 mm", d: 44, l: 88, out: "roller_with_handle" },
    { label: "Wechselhülse 34 mm", d: 34, l: 64, out: "sleeve_only" },
  ];
  const cardFormats = [
    { label: "Visitenkarte 85×55", w: 85, h: 55, fold: false },
    { label: "Klapp-Visitenkarte", w: 85, h: 55, fold: true },
    { label: "Geschenkkarte 100×70", w: 100, h: 70, fold: false },
    { label: "Postkarte A6 148×105", w: 148, h: 105, fold: false },
    { label: "Klappkarte A6", w: 148, h: 105, fold: true },
    { label: "Quadratkarte 95×95", w: 95, h: 95, fold: true },
  ];
  for (let pi = 0; pi < patterns.length; pi++) {
    const pat = patterns[pi]!;
    for (let ri = 0; ri < rollerConfigs.length; ri++) {
      const rc = rollerConfigs[ri]!;
      for (let ci = 0; ci < 3; ci++) {
        const cf = cardFormats[(ri + ci) % cardFormats.length]!;
        const pal = PALETTES[(pi + ri + ci) % PALETTES.length]!;
        const p = clone(baseRoller);
        p.rollerPattern = pat.id;
        p.outputMode = rc.out;
        p.diameterOrWidthMm = rc.d;
        p.lengthOrHeightMm = rc.l;
        p.plotterCardWidthMm = cf.w;
        p.plotterCardHeightMm = cf.h;
        p.plotterFoldable = cf.fold;
        p.materials = { primaryHex: pal.b, secondaryHex: pal.a, accentHex: pal.c };
        entries.push({
          slug: `walze-${slugify(pat.id)}-${slugify(rc.label)}-${slugify(cf.label)}`,
          templateId: `cat-sc-rl-${pi}-${ri}-${ci}`,
          moduleId: STAMP_CRAFT_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Musterwalze ${pat.label} (${rc.label} + ${cf.label})`,
          summary: `Strukturwalze mit nahtlosem ${pat.label} inkl. 2D-Plotter-SVG/DXF für ${cf.label}.`,
          useCase: "Knete, Ton, Teig, Modellbau & Papier-Prägung mit Plotter",
          category: cat,
          subcategory: "Musterwalze + Plotter",
          approximateDimensionsMm: `Ø ${rc.d} × ${rc.l} mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
    for (let fi = 0; fi < cardFormats.length; fi++) {
      const cf = cardFormats[fi]!;
      for (const word of ["STUDIO", "DANKE"]) {
        const pal = PALETTES[(pi + fi) % PALETTES.length]!;
        const p = clone(baseFolder);
        p.rollerPattern = pat.id;
        p.primaryText = word;
        p.diameterOrWidthMm = cf.w;
        p.lengthOrHeightMm = cf.h;
        p.plotterCardWidthMm = cf.w;
        p.plotterCardHeightMm = cf.h;
        p.plotterFoldable = cf.fold;
        p.materials = { primaryHex: pal.a, secondaryHex: pal.b, accentHex: pal.c };
        entries.push({
          slug: `praegeordner-${slugify(pat.id)}-${slugify(cf.label)}-${slugify(word)}`,
          templateId: `cat-sc-ef-${pi}-${fi}-${word}`,
          moduleId: STAMP_CRAFT_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Papier-Prägeordner „${word}“ · ${pat.label} (${cf.label})`,
          summary: `2-teilige Trockenpräge-Klappform inkl. passendem 1:1 2D-Plotter-Schnittbogen (SVG & DXF) für ${cf.label}.`,
          useCase: "Schneideplotter wie Cricut oder Silhouette: erst plotten, dann blindprägen",
          category: cat,
          subcategory: "Prägeordner + Plotter",
          approximateDimensionsMm: `${cf.w} × ${cf.h} mm (Karte)`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 3. Cookie Cutters + Inner Detail Stamps (104 items: 26 icons × 4 shapes) & Clay Molds (78 items: 26 icons × 3 shapes)
  const shapes: Array<"circle" | "rounded_rect" | "hexagon" | "heart"> = ["circle", "rounded_rect", "hexagon", "heart"];
  const shapeNames: Record<string, string> = { circle: "Rund", rounded_rect: "Rechteck", hexagon: "Hexagon", heart: "Herz" };
  for (let i = 0; i < CURATED_VECTOR_ICONS.length; i++) {
    const icon = CURATED_VECTOR_ICONS[i]!;
    for (let s = 0; s < shapes.length; s++) {
      const sh = shapes[s]!;
      const pal = PALETTES[(i + s) % PALETTES.length]!;
      const p = clone(baseCookie);
      p.shape = sh;
      p.iconId = icon.id;
      p.primaryText = icon.labelDe.split(" ")[0]!.toUpperCase().slice(0, 10);
      p.diameterOrWidthMm = 60 + (s % 3) * 8;
      p.lengthOrHeightMm = 60 + (s % 3) * 8;
      p.materials = { primaryHex: pal.b, secondaryHex: pal.c, accentHex: pal.a };
      entries.push({
        slug: `ausstecher-${slugify(icon.id)}-${sh}`,
        templateId: `cat-sc-ck-${i}-${s}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Ausstecher + Prägestempel „${icon.labelDe}“ (${shapeNames[sh]})`,
        summary: `2-teiliges Ausstecher-Set mit ergonomischem Druckflansch und Innen-Prägestempel „${icon.labelDe}“.`,
        useCase: "Plätzchen, Fondant, Bastelteig & Salzteig (inkl. Hygiene-Hinweis)",
        category: cat,
        subcategory: "Ausstecher & Prägestempel",
        approximateDimensionsMm: `${p.diameterOrWidthMm} × ${p.lengthOrHeightMm} × 14 mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
    for (let s = 0; s < 3; s++) {
      const sh = shapes[s]!;
      const pal = PALETTES[(i + s + 3) % PALETTES.length]!;
      const p = clone(baseClay);
      p.shape = sh;
      p.iconId = icon.id;
      p.diameterOrWidthMm = 48 + s * 6;
      p.lengthOrHeightMm = 48 + s * 6;
      p.materials = { primaryHex: pal.a, secondaryHex: pal.b, accentHex: pal.c };
      entries.push({
        slug: `knetform-${slugify(icon.id)}-${sh}`,
        templateId: `cat-sc-cm-${i}-${s}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Knete-Klappform „${icon.labelDe}“ (${shapeNames[sh]} · 2-tlg.)`,
        summary: `Aufklappbare 2-Halbschalen-Knetform mit fertigem Scharnier und Motiv „${icon.labelDe}“.`,
        useCase: "Knete, Modelliermasse & Kreativ-Basteln",
        category: cat,
        subcategory: "Knete-Klappform",
        approximateDimensionsMm: `${p.diameterOrWidthMm * 2 + 12} × ${p.lengthOrHeightMm} × 12 mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  return entries;
}

function buildGardenBaristaCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Garten, Pflanzen & Barista";
  const basePlant = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "plant_marker")!.parameters;
  const baseBarista = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "barista_stencil")!.parameters;

  // 1. Real German Plants, Herbs, Veggies, Berries & Houseplants: 92 plants × 4 stake formats = 368 real markers!
  const plants: Array<[string, string, string]> = [
    ["Erdbeere", "strawberry", "Sonnig"], ["Walderdbeere", "strawberry", "Halbschatten"], ["Monatserdbeere", "strawberry", "Sonnig"],
    ["Tomate", "tomato", "Sonnig"], ["Cherry-Tomate", "tomato", "Süß"], ["Strauchtomate", "tomato", "Hochbeet"], ["Ochsenherz", "tomato", "Gewächshaus"], ["Cocktail-Tomate", "tomato", "Balkon"],
    ["Chili", "chili", "Scharf"], ["Jalapeño", "chili", "Mittel"], ["Habanero", "chili", "Sehr scharf"], ["Peperoni", "chili", "Mild"], ["Paprika Rot", "chili", "Sonnig"], ["Paprika Gelb", "chili", "Sonnig"], ["Spitzpaprika", "chili", "Süß"],
    ["Basilikum", "leaf_herb", "Sonnig"], ["Thai-Basilikum", "leaf_herb", "Aromatisch"], ["Rosmarin", "leaf_herb", "Trocken"], ["Thymian", "leaf_herb", "Sonnig"], ["Zitronenthymian", "leaf_herb", "Duftend"],
    ["Minze", "leaf_herb", "Feucht"], ["Pfefferminze", "leaf_herb", "Tee"], ["Marokko-Minze", "leaf_herb", "Frisch"], ["Petersilie", "leaf_herb", "Glatt"], ["Krause Petersilie", "leaf_herb", "Küchenkraut"],
    ["Schnittlauch", "leaf_herb", "Mehrjährig"], ["Koriander", "leaf_herb", "Würzig"], ["Salbei", "leaf_herb", "Heilkraut"], ["Oregano", "leaf_herb", "Mediterran"], ["Majoran", "leaf_herb", "Würzig"],
    ["Dill", "leaf_herb", "Gurkenkraut"], ["Estragon", "leaf_herb", "Fein"], ["Kerbel", "leaf_herb", "Halbschatten"], ["Liebstöckel", "leaf_herb", "Maggikraut"], ["Zitronenmelisse", "leaf_herb", "Tee"],
    ["Bärlauch", "leaf_herb", "Schatten"], ["Bohnenkraut", "leaf_herb", "Sonnig"], ["Rucola", "leaf_herb", "Würzig"], ["Spinat", "leaf_herb", "Frühjahr"], ["Feldsalat", "leaf_herb", "Winter"],
    ["Kopfsalat", "leaf_herb", "Frisch"], ["Pflücksalat", "leaf_herb", "Balkon"], ["Mangold", "leaf_herb", "Bunt"], ["Grünkohl", "leaf_herb", "Winterhart"], ["Brokkoli", "leaf_herb", "Hochbeet"],
    ["Karotte", "carrot", "Locker"], ["Möhre", "carrot", "Süß"], ["Radieschen", "carrot", "Schnell"], ["Rettich", "carrot", "Würzig"], ["Rote Bete", "carrot", "Erdig"],
    ["Pastinake", "carrot", "Winter"], ["Zwiebel", "carrot", "Sonnig"], ["Frühlingszwiebel", "carrot", "Frisch"], ["Knoblauch", "carrot", "Herbst"], ["Lauch", "carrot", "Hochbeet"],
    ["Kartoffel", "carrot", "Früh"], ["Süßkartoffel", "carrot", "Warm"], ["Fenchel", "carrot", "Aromatisch"], ["Sellerie", "carrot", "Nährstoff"], ["Kohlrabi", "carrot", "Zart"],
    ["Gurke", "water_drop", "Gießen"], ["Snackgurke", "water_drop", "Balkon"], ["Zucchini", "water_drop", "Sonnig"], ["Kürbis", "sun", "Hokkaido"], ["Butternut", "sun", "Herbst"],
    ["Erbse", "leaf_herb", "Zuckererbse"], ["Buschbohne", "leaf_herb", "Grün"], ["Stangenbohne", "leaf_herb", "Rankend"], ["Himbeere", "strawberry", "Sommer"], ["Blaubeere", "strawberry", "Sauer"],
    ["Brombeere", "strawberry", "Dornenlos"], ["Johannisbeere", "strawberry", "Rot"], ["Stachelbeere", "strawberry", "Süß"], ["Rhabarber", "leaf_herb", "Frühjahr"], ["Physalis", "sun", "Sonnig"],
    ["Lavendel", "flower", "Duftend"], ["Sonnenblume", "sun", "Hoch"], ["Rose", "flower", "Edelsorte"], ["Tulpe", "flower", "Frühling"], ["Narzisse", "flower", "Zwiebel"],
    ["Hortensie", "flower", "Halbschatten"], ["Geranie", "flower", "Balkon"], ["Ringelblume", "flower", "Heilblume"], ["Kapuzinerkresse", "flower", "Essbar"], ["Kamille", "flower", "Tee"],
    ["Orchidee", "flower", "Hell"], ["Monstera", "leaf_herb", "Zimmer"], ["Aloe Vera", "cactus", "Wenig Wasser"], ["Kaktus", "cactus", "Sonnig"], ["Sukkulente", "cactus", "Trocken"],
    ["Olivenbaum", "sun", "Mediterran"], ["Zitronenbaum", "sun", "Kübel"],
  ];

  const stakeTypes = [
    { suffix: "Topf-Stecker", w: 54, h: 30, stake: 60 },
    { suffix: "Hochbeet-Schild", w: 64, h: 36, stake: 90 },
    { suffix: "Gewächshaus-Schild", w: 72, h: 38, stake: 105 },
    { suffix: "Aussaat-Stecker", w: 58, h: 32, stake: 75 },
  ];

  for (let i = 0; i < plants.length; i++) {
    const [name, iconId, tip] = plants[i]!;
    for (let s = 0; s < stakeTypes.length; s++) {
      const st = stakeTypes[s]!;
      const pal = PALETTES[(i + s) % PALETTES.length]!;
      const p = clone(basePlant);
      p.primaryText = name;
      p.secondaryText = s === 3 ? "Aussaat 2026" : tip;
      p.iconId = iconId;
      p.diameterOrWidthMm = st.w;
      p.lengthOrHeightMm = st.h;
      p.stakeLengthMm = st.stake;
      p.materials = { primaryHex: pal.a, secondaryHex: pal.b, accentHex: pal.c };
      entries.push({
        slug: `pflanzenschild-${slugify(name)}-${slugify(st.suffix)}`,
        templateId: `cat-gb-pl-${i}-${s}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${st.suffix} „${name}“ (${tip})`,
        summary: `Wetterfestes 3D-${st.suffix} für ${name} mit CC0-Gartensymbol und ${st.stake} mm V-Erdspieß (PETG/ASA empfohlen).`,
        useCase: "Hochbeet, Kräutertopf, Balkon, Gemüsebeet & Gewächshaus",
        category: cat,
        subcategory: st.suffix,
        approximateDimensionsMm: `${st.w} × ${st.h + st.stake} × 3,2 mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 2. Barista Cocoa & Baking Stencils: 26 CC0 icons × 6 real cup/cake diameters = 156 stencils!
  const cupSizes: Array<{ label: string; d: number }> = [
    { label: "Espresso 68 mm", d: 68 },
    { label: "Flat White 82 mm", d: 82 },
    { label: "Cappuccino 92 mm", d: 92 },
    { label: "Latte Macchiato 105 mm", d: 105 },
    { label: "Jumbo-Tasse 120 mm", d: 120 },
    { label: "Kuchen/Torte 165 mm", d: 165 },
  ];
  for (let i = 0; i < CURATED_VECTOR_ICONS.length; i++) {
    const icon = CURATED_VECTOR_ICONS[i]!;
    for (let c = 0; c < cupSizes.length; c++) {
      const cs = cupSizes[c]!;
      const pal = PALETTES[(i + c) % PALETTES.length]!;
      const p = clone(baseBarista);
      p.iconId = icon.id;
      p.diameterOrWidthMm = cs.d;
      p.lengthOrHeightMm = cs.d;
      p.materials = { primaryHex: pal.a, secondaryHex: pal.b, accentHex: pal.c };
      entries.push({
        slug: `barista-schablone-${slugify(icon.id)}-${cs.d}mm`,
        templateId: `cat-gb-br-${i}-${c}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Barista-Schablone „${icon.labelDe}“ (${cs.label})`,
        summary: `Kakaopulver- & Puderzucker-Schablone mit Motiv „${icon.labelDe}“, Grifflasche und echten Schablonenstegen für Ø ${cs.d} mm.`,
        useCase: "Cappuccino, Latte Art, Kakao, Muffins & Kuchen-Deko",
        category: cat,
        subcategory: "Barista-Schablone",
        approximateDimensionsMm: `Ø ${cs.d} × 1,2 mm + Griff`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  return entries;
}

function buildHingeBoxesCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Hinge Boxes (Klappboxen)";
  const baseBox = CURATED_HINGE_BOX_TEMPLATES[0]!.parameters;

  const boxProfiles: Array<{
    name: string;
    shape: "rounded_rect" | "circle" | "hexagon" | "heart" | "puzzle" | "candy";
    w: number;
    d: number;
    bh: number;
    lh: number;
    div: "open" | "grid_2x1" | "grid_2x2" | "pill_7day" | "sd_cards";
    latch: "snap_clip" | "magnet" | "keychain_loop" | "none";
    useCase: string;
  }> = [
    { name: "Alltags-Klappbox", shape: "rounded_rect", w: 62, d: 46, bh: 18, lh: 10, div: "open", latch: "snap_clip", useCase: "Kopfhörer, Ladekabel & Kleinteile" },
    { name: "SD- & microSD-Tresor", shape: "rounded_rect", w: 72, d: 52, bh: 16, lh: 9, div: "sd_cards", latch: "snap_clip", useCase: "Kamera-SD-Karten, microSD & Adapter" },
    { name: "7-Tage Pillenbox", shape: "rounded_rect", w: 126, d: 38, bh: 16, lh: 8, div: "pill_7day", latch: "snap_clip", useCase: "Wochen-Tablettenbox & Reise-Medikamente" },
    { name: "4-Fach Schraubenbox", shape: "rounded_rect", w: 82, d: 58, bh: 20, lh: 10, div: "grid_2x2", latch: "snap_clip", useCase: "M2/M3/M4 Schrauben, Düsen & Elektronik" },
    { name: "2-Fach Reise-Box", shape: "rounded_rect", w: 74, d: 48, bh: 18, lh: 10, div: "grid_2x1", latch: "magnet", useCase: "Ohrstöpsel, SIM-Karten & USB-Sticks" },
    { name: "Schlüsselanhänger-Mini", shape: "rounded_rect", w: 42, d: 34, bh: 14, lh: 8, div: "open", latch: "keychain_loop", useCase: "Einkaufschip, Notfall-Pille & Münzen" },
    { name: "Magnet-Visitenkartenbox", shape: "rounded_rect", w: 96, d: 62, bh: 14, lh: 8, div: "open", latch: "magnet", useCase: "Visitenkarten, EC-Karten & Ausweise" },
    { name: "Runde Münz- & Ringdose", shape: "circle", w: 54, d: 54, bh: 16, lh: 9, div: "open", latch: "snap_clip", useCase: "Ringe, Münzen, Ohrstecker & Plektren" },
    { name: "Runde 2-Fach-Dose", shape: "circle", w: 62, d: 62, bh: 18, lh: 10, div: "grid_2x1", latch: "snap_clip", useCase: "Schmuck, Kopfhörer & Reise-Kleinteile" },
    { name: "Runde Schlüssel-Dose", shape: "circle", w: 44, d: 44, bh: 14, lh: 8, div: "open", latch: "keychain_loop", useCase: "Unterwegs-Pillbox & Münzhalter" },
    { name: "Hexagon-Würfelbox", shape: "hexagon", w: 66, d: 58, bh: 22, lh: 11, div: "open", latch: "magnet", useCase: "Tabletop-Würfel, Token & Spielsteine" },
    { name: "Hexagon-4-Fach-Box", shape: "hexagon", w: 74, d: 64, bh: 20, lh: 10, div: "grid_2x2", latch: "snap_clip", useCase: "Perlen, Kleinteile & Modellbau" },
    { name: "Herz-Schmuckbox", shape: "heart", w: 58, d: 56, bh: 16, lh: 9, div: "open", latch: "snap_clip", useCase: "Ringe, Ketten & kleine Geschenke" },
    { name: "Herz-Schlüsselbox", shape: "heart", w: 46, d: 44, bh: 14, lh: 8, div: "open", latch: "keychain_loop", useCase: "Geschenk-Anhänger & Erinnerungsbox" },
    { name: "Herz-Magnetbox", shape: "heart", w: 64, d: 60, bh: 18, lh: 10, div: "grid_2x1", latch: "magnet", useCase: "Ohrringe & Geschenkverpackung" },
    { name: "Puzzle-Klappbox", shape: "puzzle", w: 64, d: 60, bh: 18, lh: 10, div: "open", latch: "snap_clip", useCase: "Geschenkbox, Spielzubehör & Kleinkram" },
    { name: "Puzzle-2-Fach-Box", shape: "puzzle", w: 70, d: 64, bh: 18, lh: 10, div: "grid_2x1", latch: "snap_clip", useCase: "Sammelbox & Schreibtisch-Organizer" },
    { name: "Bonbon-Geschenkbox", shape: "candy", w: 76, d: 46, bh: 18, lh: 10, div: "open", latch: "snap_clip", useCase: "Süßigkeiten, Geldgeschenk & Mitgebsel" },
    { name: "Bonbon-Mini-Anhänger", shape: "candy", w: 62, d: 38, bh: 15, lh: 8, div: "open", latch: "keychain_loop", useCase: "Niedliche Mini-Taschenbox am Rucksack" },
    { name: "Näh- & Pflaster-Kit", shape: "rounded_rect", w: 80, d: 54, bh: 16, lh: 9, div: "grid_2x2", latch: "snap_clip", useCase: "Reise-Nähset, Sicherheitsnadeln & Pflaster" },
  ];

  // 20 real box profiles × 26 CC0 lid icons = 520 distinct Print-in-Place Hinge Boxes!
  for (let pi = 0; pi < boxProfiles.length; pi++) {
    const bp = boxProfiles[pi]!;
    for (let ii = 0; ii < CURATED_VECTOR_ICONS.length; ii++) {
      const icon = CURATED_VECTOR_ICONS[ii]!;
      const pal = PALETTES[(pi + ii) % PALETTES.length]!;
      const p = clone(baseBox);
      p.boxShape = bp.shape;
      p.widthMm = bp.w;
      p.depthMm = bp.d;
      p.baseHeightMm = bp.bh;
      p.lidHeightMm = bp.lh;
      p.dividerLayout = bp.div;
      p.latchKind = bp.latch;
      p.lidIconId = icon.id;
      p.lidText = "";
      p.materials = { boxHex: pal.c === "#F8FAFC" ? "#F1ECE1" : pal.c, lidAccentHex: pal.a, motifHex: pal.b };
      entries.push({
        slug: `hinge-box-${slugify(bp.name)}-${slugify(icon.id)}`,
        templateId: `cat-hb-${pi}-${ii}`,
        moduleId: HINGE_BOX_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${bp.name} „${icon.labelDe}“ (${bp.w} × ${bp.d} mm)`,
        summary: `Klappbox mit Deckelmotiv „${icon.labelDe}“ (${pal.name}). Wird aufgeklappt in einem Stück gedruckt, ohne Stützen.`,
        useCase: bp.useCase,
        category: cat,
        subcategory: bp.name,
        approximateDimensionsMm: `${bp.w} × ${bp.d * 2 + 10} × ${bp.bh} mm (offen)`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  return entries;
}

function buildBrickSetRecipes(): Array<{
  name: string;
  useCase: string;
  dims: string;
  bricks: BrickPlacement[];
}> {
  const sets: Array<{ name: string; useCase: string; dims: string; bricks: BrickPlacement[] }> = [];
  const colorThemes: Array<[string, string, string, string]> = [
    ["Forge Orange", "#1E293B", "#F97316", "#F8FAFC"],
    ["Ocean Blau", "#0F172A", "#2563EB", "#38BDF8"],
    ["Wald & Sand", "#14532D", "#16A34A", "#EAB308"],
    ["Retro Rot", "#18181B", "#DC2626", "#FACC15"],
    ["Violett Tech", "#1E1B4B", "#7C3AED", "#F472B6"],
    ["Mono Studio", "#111827", "#475569", "#F8FAFC"],
  ];

  // Helper generators for 10 distinct mechanical/structural 3D brick set architectures × 6 color themes = 60 real multi-brick sets!
  for (let ti = 0; ti < colorThemes.length; ti++) {
    const [tName, c1, c2, c3] = colorThemes[ti]!;

    // 1. Stiftehalter 6×6 (3 Stockwerke)
    sets.push({
      name: `Stiftehalter-Bauset (${tName})`,
      useCase: "Schreibtisch-Organizer für Stifte, Schere & Werkzeuge",
      dims: "48 × 48 × 32 mm (10 Steine)",
      bricks: [
        { id: "b0", kind: "plate", studsX: 6, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "w1n", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "w1s", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 5, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "w1w", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 0, y: 1, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "w1e", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 5, y: 1, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "w2n", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 4, rotationDeg: 0, colorHex: c1 },
        { id: "w2s", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 5, z: 4, rotationDeg: 0, colorHex: c1 },
        { id: "w2w", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 0, y: 1, z: 4, rotationDeg: 0, colorHex: c1 },
        { id: "w2e", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 5, y: 1, z: 4, rotationDeg: 0, colorHex: c1 },
        { id: "rim", kind: "tile", studsX: 6, studsY: 1, platesH: 1, x: 0, y: 0, z: 7, rotationDeg: 0, colorHex: c3 },
      ],
    });

    // 2. Smartphone-Ständer (geneigte Rückwand)
    sets.push({
      name: `Smartphone-Ständer Set (${tName})`,
      useCase: "Tischhalter für Handy im Hoch- und Querformat",
      dims: "48 × 64 × 24 mm (5 Steine)",
      bricks: [
        { id: "base", kind: "plate", studsX: 6, studsY: 8, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "lip", kind: "tile", studsX: 6, studsY: 1, platesH: 1, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "mid", kind: "brick", studsX: 6, studsY: 2, platesH: 3, x: 0, y: 5, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "top", kind: "slope", studsX: 6, studsY: 2, platesH: 3, x: 0, y: 5, z: 4, rotationDeg: 0, colorHex: c3 },
        { id: "side", kind: "plate", studsX: 6, studsY: 1, platesH: 1, x: 0, y: 7, z: 1, rotationDeg: 0, colorHex: c1 },
      ],
    });

    // 3. Visitenkarten-Ständer
    sets.push({
      name: `Visitenkarten-Ständer Set (${tName})`,
      useCase: "Schreibtisch, Messe & Empfang",
      dims: "64 × 32 × 22 mm (5 Steine)",
      bricks: [
        { id: "b", kind: "plate", studsX: 8, studsY: 4, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "f", kind: "tile", studsX: 8, studsY: 1, platesH: 1, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "r1", kind: "brick", studsX: 8, studsY: 1, platesH: 3, x: 0, y: 3, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "r2", kind: "brick", studsX: 8, studsY: 1, platesH: 3, x: 0, y: 3, z: 4, rotationDeg: 0, colorHex: c3 },
        { id: "s1", kind: "tile", studsX: 1, studsY: 2, platesH: 1, x: 0, y: 1, z: 1, rotationDeg: 0, colorHex: c3 },
      ],
    });

    // 4. Kabel-Kamm (4 Kabelslots)
    sets.push({
      name: `Schreibtisch-Kabelkamm (${tName})`,
      useCase: "Sortiert USB-C-, Lightning- & Ladekabel ordentlich am Tisch",
      dims: "64 × 24 × 13 mm (5 Steine)",
      bricks: [
        { id: "b", kind: "plate", studsX: 8, studsY: 3, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "p1", kind: "brick", studsX: 1, studsY: 2, platesH: 3, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "p2", kind: "brick", studsX: 1, studsY: 2, platesH: 3, x: 2, y: 0, z: 1, rotationDeg: 0, colorHex: c3 },
        { id: "p3", kind: "brick", studsX: 1, studsY: 2, platesH: 3, x: 5, y: 0, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "p4", kind: "brick", studsX: 1, studsY: 2, platesH: 3, x: 7, y: 0, z: 1, rotationDeg: 0, colorHex: c3 },
      ],
    });

    // 5. Mikro-Haus (Wände + Schrägdach)
    sets.push({
      name: `Mikro-Haus Bauset (${tName})`,
      useCase: "Deko-Architektur, Regal-Miniatur & Bauspaß",
      dims: "48 × 48 × 32 mm (7 Steine)",
      bricks: [
        { id: "b", kind: "plate", studsX: 6, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: "#16A34A" },
        { id: "w1", kind: "brick", studsX: 4, studsY: 4, platesH: 3, x: 1, y: 1, z: 1, rotationDeg: 0, colorHex: c3 },
        { id: "w2", kind: "brick", studsX: 4, studsY: 4, platesH: 3, x: 1, y: 1, z: 4, rotationDeg: 0, colorHex: c1 },
        { id: "r1", kind: "slope", studsX: 3, studsY: 2, platesH: 3, x: 1, y: 1, z: 7, rotationDeg: 0, colorHex: c2 },
        { id: "r2", kind: "slope", studsX: 4, studsY: 2, platesH: 3, x: 1, y: 3, z: 7, rotationDeg: 180, colorHex: c2 },
        { id: "chim", kind: "brick", studsX: 1, studsY: 2, platesH: 4, x: 4, y: 1, z: 7, rotationDeg: 0, colorHex: c1 },
      ],
    });

    // 6. Leuchtturm (gestapelte Rundsteine!)
    sets.push({
      name: `Leuchtturm-Bauset (${tName})`,
      useCase: "Maritime Schreibtisch-Miniatur aus Rundsteinen",
      dims: "32 × 32 × 45 mm (6 Steine)",
      bricks: [
        { id: "b", kind: "plate", studsX: 4, studsY: 4, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: "#2563EB" },
        { id: "t1", kind: "round", studsX: 2, studsY: 2, platesH: 3, x: 1, y: 1, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "t2", kind: "round", studsX: 2, studsY: 2, platesH: 3, x: 1, y: 1, z: 4, rotationDeg: 0, colorHex: c3 },
        { id: "t3", kind: "round", studsX: 2, studsY: 2, platesH: 3, x: 1, y: 1, z: 7, rotationDeg: 0, colorHex: c2 },
        { id: "t4", kind: "round", studsX: 2, studsY: 2, platesH: 3, x: 1, y: 1, z: 10, rotationDeg: 0, colorHex: "#FACC15" },
        { id: "cap", kind: "round", studsX: 2, studsY: 2, platesH: 1, x: 1, y: 1, z: 13, rotationDeg: 0, colorHex: c1 },
      ],
    });

    // 7. Stufen-Pyramide
    sets.push({
      name: `Stufen-Pyramide Set (${tName})`,
      useCase: "Geometrische Tisch-Skulptur & Ausstellungs-Sockel",
      dims: "48 × 48 × 26 mm (4 Steine)",
      bricks: [
        { id: "l1", kind: "brick", studsX: 6, studsY: 6, platesH: 3, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "l2", kind: "brick", studsX: 4, studsY: 4, platesH: 3, x: 1, y: 1, z: 3, rotationDeg: 0, colorHex: c2 },
        { id: "l3", kind: "brick", studsX: 2, studsY: 2, platesH: 3, x: 2, y: 2, z: 6, rotationDeg: 0, colorHex: c3 },
        { id: "top", kind: "tile", studsX: 2, studsY: 2, platesH: 1, x: 2, y: 2, z: 9, rotationDeg: 0, colorHex: c2 },
      ],
    });

    // 8. Brücke mit 2 Pfeilern
    sets.push({
      name: `Bogenbrücke-Bauset (${tName})`,
      useCase: "Modellbau-Brücke & Eisenbahn-Zubehör",
      dims: "64 × 24 × 24 mm (5 Steine)",
      bricks: [
        { id: "p1", kind: "brick", studsX: 2, studsY: 3, platesH: 3, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "p2", kind: "brick", studsX: 2, studsY: 3, platesH: 3, x: 6, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "deck", kind: "plate", studsX: 8, studsY: 3, platesH: 1, x: 0, y: 0, z: 3, rotationDeg: 0, colorHex: c2 },
        { id: "rail1", kind: "tile", studsX: 8, studsY: 1, platesH: 1, x: 0, y: 0, z: 4, rotationDeg: 0, colorHex: c3 },
        { id: "rail2", kind: "tile", studsX: 8, studsY: 1, platesH: 1, x: 0, y: 2, z: 4, rotationDeg: 0, colorHex: c3 },
      ],
    });

    // 9. Kleinteile-Sortierschale (Werkbank)
    sets.push({
      name: `Werkbank-Schale 6×8 (${tName})`,
      useCase: "Ablage für Schrauben, SD-Karten, Münzen & Schlüssel",
      dims: "48 × 64 × 13 mm (6 Steine)",
      bricks: [
        { id: "base", kind: "plate", studsX: 6, studsY: 8, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "n", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "s", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 7, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "w", kind: "brick", studsX: 1, studsY: 6, platesH: 3, x: 0, y: 1, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "e", kind: "brick", studsX: 1, studsY: 6, platesH: 3, x: 5, y: 1, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "div", kind: "brick", studsX: 4, studsY: 1, platesH: 3, x: 1, y: 4, z: 1, rotationDeg: 0, colorHex: c3 },
      ],
    });

    // 10. Ausstellungs-Sockel (Minifiguren / Modell-Podest)
    sets.push({
      name: `Ausstellungs-Podest (${tName})`,
      useCase: "Präsentationssockel für Figuren, Modelle & Sammlerstücke",
      dims: "64 × 48 × 16 mm (4 Steine)",
      bricks: [
        { id: "b1", kind: "plate", studsX: 8, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: c1 },
        { id: "s1", kind: "brick", studsX: 6, studsY: 4, platesH: 3, x: 1, y: 1, z: 1, rotationDeg: 0, colorHex: c2 },
        { id: "t1", kind: "tile", studsX: 6, studsY: 1, platesH: 1, x: 1, y: 1, z: 4, rotationDeg: 0, colorHex: c3 },
        { id: "lbl", kind: "labeled_tile", studsX: 4, studsY: 1, platesH: 1, x: 2, y: 0, z: 1, rotationDeg: 0, colorHex: c3, labelText: "FORGE" },
      ],
    });
  }

  return sets;
}

function buildBrickCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Klemmbausteine & Sets";
  const baseBrick = CURATED_BRICK_TEMPLATES[0]!.parameters;
  const brickColors: Array<[string, string]> = [
    ["Orange", "#F97316"], ["Anthrazit", "#1E293B"], ["Blau", "#2563EB"], ["Rot", "#DC2626"],
    ["Grün", "#16A34A"], ["Gelb", "#EAB308"], ["Weiß", "#F8FAFC"], ["Violett", "#7C3AED"],
  ];

  // 1. Complete Parametric Multi-Brick Assembly Sets (60 real sets FIRST in category!)
  const sets = buildBrickSetRecipes();
  for (let i = 0; i < sets.length; i++) {
    const s = sets[i]!;
    const p = clone(baseBrick);
    p.mode = "assembly_set";
    p.layoutMode = "assembled";
    p.bricks = s.bricks;
    entries.push({
      slug: `klemmbaustein-set-${slugify(s.name)}`,
      templateId: `cat-br-set-${i}`,
      moduleId: BRICK_BUILDER_MODULE_ID,
      moduleVersion: LIBRARY_MODULE_VERSION,
      title: s.name,
      summary: `Komplettes 8-mm-Bauset (${s.bricks.length} Steine) – im interaktiven Builder anpassbar, mit Stückliste (BOM) & Druckplatten-Export.`,
      useCase: s.useCase,
      category: cat,
      subcategory: "Bauset (Mehrteilig)",
      approximateDimensionsMm: s.dims,
      license: "CC-BY-4.0",
      parameters: p as unknown as Record<string, unknown>,
      publishedAt: PUBLISHED_AT,
    });
  }

  // 2. Systematic Single Bricks across all 7 kinds & 8 colors (400+ real printable bricks!)
  const specs: Array<{ kind: "brick" | "plate" | "tile" | "slope" | "round" | "technic"; label: string; sizes: Array<[number, number, number]> }> = [
    { kind: "brick", label: "Standard-Stein", sizes: [[1, 1, 3], [1, 2, 3], [1, 3, 3], [1, 4, 3], [1, 6, 3], [1, 8, 3], [2, 2, 3], [2, 3, 3], [2, 4, 3], [2, 6, 3], [2, 8, 3], [4, 4, 3], [4, 6, 3], [1, 2, 6], [2, 2, 6]] },
    { kind: "plate", label: "Flach-Platte", sizes: [[1, 1, 1], [1, 2, 1], [1, 4, 1], [1, 6, 1], [1, 8, 1], [2, 2, 1], [2, 4, 1], [2, 6, 1], [2, 8, 1], [4, 4, 1], [4, 6, 1], [6, 6, 1], [6, 8, 1], [8, 8, 1]] },
    { kind: "tile", label: "Glatte Fliese", sizes: [[1, 1, 1], [1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 6, 1], [1, 8, 1], [2, 2, 1], [2, 4, 1], [2, 6, 1]] },
    { kind: "slope", label: "Dachstein 45°", sizes: [[1, 2, 3], [2, 2, 3], [2, 3, 3], [2, 4, 3], [3, 2, 3], [4, 2, 3]] },
    { kind: "round", label: "Rundstein", sizes: [[1, 1, 3], [1, 1, 1], [2, 2, 3], [2, 2, 1], [4, 4, 3], [4, 4, 1]] },
    { kind: "technic", label: "Technic-Balken", sizes: [[1, 2, 3], [1, 4, 3], [1, 6, 3], [1, 8, 3], [1, 10, 3], [1, 12, 3]] },
  ];

  for (const sp of specs) {
    for (const [sx, sy, ph] of sp.sizes) {
      for (let ci = 0; ci < brickColors.length; ci++) {
        const [cName, hex] = brickColors[ci]!;
        const p = clone(baseBrick);
        p.mode = "single_brick";
        p.singleBrick = { kind: sp.kind, studsX: sx, studsY: sy, platesH: ph, colorHex: hex, labelText: "" };
        entries.push({
          slug: `baustein-${sp.kind}-${sx}x${sy}-p${ph}-${slugify(cName)}`,
          templateId: `cat-br-${sp.kind}-${sx}x${sy}-${ph}-${ci}`,
          moduleId: BRICK_BUILDER_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `${sp.label} ${sx}×${sy}${ph !== 3 && sp.kind === "brick" ? ` (Hoch ${ph}P)` : ""} · ${cName}`,
          summary: `Parametrischer 8-mm-${sp.label} (${sx} × ${sy} Noppen, ${ph} Platten Höhe) mit kalibrierbarem Noppen-Ø.`,
          useCase: "Ersatzstein, Eigenbau, Modellbau & Bauset-Erweiterung",
          category: cat,
          subcategory: sp.label,
          approximateDimensionsMm: `${sx * 8} × ${sy * 8} × ${(ph * 3.2).toFixed(1)} mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 3. Labeled Tiles A–Z, 0–9 & Workshop Keywords (44 items)
  const tileTexts = [
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""),
    ..."0123456789".split(""),
    "START", "STOP", "FORGE", "HOME", "VIP", "TEST", "OK", "PRO",
  ];
  for (let i = 0; i < tileTexts.length; i++) {
    const txt = tileTexts[i]!;
    const [cName, hex] = brickColors[i % brickColors.length]!;
    const sx = txt.length > 1 ? 4 : 2;
    const p = clone(baseBrick);
    p.mode = "single_brick";
    p.singleBrick = { kind: "labeled_tile", studsX: sx, studsY: 2, platesH: 1, colorHex: hex, labelText: txt };
    entries.push({
      slug: `baustein-fliese-text-${slugify(txt)}`,
      templateId: `cat-br-tile-${i}`,
      moduleId: BRICK_BUILDER_MODULE_ID,
      moduleVersion: LIBRARY_MODULE_VERSION,
      title: `Beschriftete Fliese „${txt}“ (${sx}×2 · ${cName})`,
      summary: `Mehrfarbige 8-mm-Fliese mit bündigem Aufdruck „${txt}“ für Namen, Schilder & Sets.`,
      useCase: "Namensschilder aus Klemmbausteinen, Nummerierung & Deko",
      category: cat,
      subcategory: "Beschriftete Fliese",
      approximateDimensionsMm: `${sx * 8} × 16 × 3,2 mm`,
      license: "CC-BY-4.0",
      parameters: p as unknown as Record<string, unknown>,
      publishedAt: PUBLISHED_AT,
    });
  }

  return entries;
}

function buildSportsClubsCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Sport, Verein & Fan-Wappen";
  const baseSwap = CURATED_SWAP_TAG_TEMPLATES[0]!.parameters;
  const baseBox = CURATED_HINGE_BOX_TEMPLATES[0]!.parameters;
  const baseStamp = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "makers_mark")!.parameters;
  const baseSlideSign = CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "slide_door_sign")!.parameters;
  const baseDoor = CURATED_LABEL_TEMPLATES[1]!.parameters;
  const baseQr = CURATED_LABEL_TEMPLATES[5]!.parameters;
  const baseBrick = CURATED_BRICK_TEMPLATES[0]!.parameters;

  // Neutral fan & club color combinations (100 % trademark-free generic color worlds!)
  const fanPalettes = [
    { name: "Schwarz-Weiß-Grün", a: "#111827", b: "#16A34A", c: "#F8FAFC" },
    { name: "Rot-Weiß", a: "#B91C1C", b: "#F8FAFC", c: "#111827" },
    { name: "Schwarz-Gelb", a: "#18181B", b: "#EAB308", c: "#18181B" },
    { name: "Königsblau-Weiß", a: "#1D4ED8", b: "#F8FAFC", c: "#1E3A8A" },
    { name: "Grün-Weiß", a: "#15803D", b: "#F8FAFC", c: "#14532D" },
    { name: "Rot-Schwarz", a: "#18181B", b: "#DC2626", c: "#F8FAFC" },
    { name: "Blau-Gelb", a: "#1E3A8A", b: "#FACC15", c: "#F8FAFC" },
    { name: "Weinrot-Gold", a: "#7F1D1D", b: "#D97706", c: "#FEF3C7" },
    { name: "Eisblau-Marine", a: "#0F172A", b: "#38BDF8", c: "#F8FAFC" },
    { name: "Schwarz-Rot-Gold", a: "#18181B", b: "#DC2626", c: "#FACC15" },
  ];

  const sportIcons = CURATED_VECTOR_ICONS.filter((ic) => ic.category === "sports_clubs" || ic.id === "football" || ic.id === "crown" || ic.id === "star");

  // 1. Club & Fan Interlocking Bag/Jersey Tags (180 items: numbers #1..#30 + roles/positions × connectors & fan colors)
  const fanLabels = [
    "KAPITÄN", "TORWART", "TRAINER", "CO-TRAINER", "STÜRMER", "ABWEHR", "MITTELFELD", "SCHIRI",
    "JUGEND", "HERREN", "DAMEN", "ALT-HERREN", "HEIMSPIEL", "AUSWÄRTS", "FANBLOCK", "STADION",
    "MEISTER", "POKALSIEGER", "TEAMGEIST", "FAIRPLAY", "VEREINSHEIM", "KREISLIGA", "E-SPORTS", "FITNESS",
    "RADSPORT", "TENNIS", "HANDBALL", "BASKETBALL", "VOLLEYBALL", "SCHWIMMEN", "LAUFTREFF", "SEGELCLUB",
    "MUSIKVEREIN", "FEUERWEHR", "SCHÜTZEN", "WANDERCLUB", "MOTORSPORT", "ANGELSPAß", "DART-CLUB", "SCHACH",
    "#1", "#2", "#3", "#4", "#5", "#6", "#7", "#8", "#9", "#10",
    "#11", "#12", "#13", "#14", "#15", "#17", "#18", "#19", "#20", "#21",
  ];
  const connKinds: Array<["mushroom_lock" | "dovetail_slide" | "snap_pin" | "magnet_swap", string]> = [
    ["mushroom_lock", "Pilzkopf-Taschenanhänger"],
    ["dovetail_slide", "Schwalbenschwanz-Tag"],
    ["magnet_swap", "Magnet-Spindtag"],
  ];
  for (let i = 0; i < fanLabels.length; i++) {
    const txt = fanLabels[i]!;
    for (let c = 0; c < connKinds.length; c++) {
      const [ck, cLabel] = connKinds[c]!;
      const pal = fanPalettes[(i + c * 3) % fanPalettes.length]!;
      const p = clone(baseSwap);
      p.connectorKind = ck;
      if (ck === "magnet_swap") {
        p.carrierThicknessMm = 3.0;
        p.plateThicknessMm = 3.0;
      } else if (ck === "snap_pin") {
        p.carrierThicknessMm = 2.4;
        p.plateThicknessMm = 1.8;
      } else if (ck === "dovetail_slide") {
        p.carrierThicknessMm = 2.2;
        p.plateThicknessMm = 2.2;
      }
      p.labelText = txt;
      p.holeKind = c === 2 ? "none" : "slot";
      p.textVertical = txt.length > 4;
      p.materials = { carrierHex: pal.a, plateHex: pal.b, textHex: pal.c };
      entries.push({
        slug: `verein-tag-${slugify(txt)}-${slugify(ck)}`,
        templateId: `cat-spclub-sw-${i}-${c}`,
        moduleId: SWAP_TAGS_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${cLabel} „${txt}“ (${pal.name})`,
        summary: `Wechsel-Anhänger „${txt}“ in ${pal.name} für Sporttasche, Kabinenspind oder Schlüsselbund – beliebig mit Vereinsnamen anpassbar.`,
        useCase: "Sporttasche, Vereins-Rucksack, Kabinenspind & Fan-Zubehör",
        category: cat,
        subcategory: "Fan- & Vereins-Wechselschild",
        approximateDimensionsMm: `${p.widthMm} × ${p.lengthMm} mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 2. Club & Fan Print-in-Place Hinge Boxes with CC0 Heraldic Crests & Sport Icons (150 items)
  const boxUses: Array<[string, "rounded_rect" | "hexagon" | "circle", "open" | "grid_2x1" | "grid_2x2", "snap_clip" | "magnet" | "keychain_loop"]> = [
    ["Vereins-Münz- & Chipbox", "circle", "open", "keychain_loop"],
    ["Schiedsrichter-Pfeifenbox", "rounded_rect", "grid_2x1", "snap_clip"],
    ["Sieger-Medaillenbox", "hexagon", "open", "magnet"],
    ["Fan-Klappbox (Stadion-Set)", "rounded_rect", "open", "snap_clip"],
    ["Vereins-Kleinteilebox (4-Fach)", "rounded_rect", "grid_2x2", "snap_clip"],
  ];
  for (let icIdx = 0; icIdx < sportIcons.length; icIdx++) {
    const icon = sportIcons[icIdx]!;
    for (let u = 0; u < boxUses.length; u++) {
      const [bName, shape, div, latch] = boxUses[u]!;
      for (let pi = 0; pi < 2; pi++) {
        const pal = fanPalettes[(icIdx + u * 2 + pi * 5) % fanPalettes.length]!;
        const p = clone(baseBox);
        p.boxShape = shape;
        p.dividerLayout = div;
        p.latchKind = latch;
        p.lidIconId = icon.id;
        p.materials = { boxHex: pal.a, lidAccentHex: pal.b, motifHex: pal.c };
        entries.push({
          slug: `verein-box-${slugify(bName)}-${slugify(icon.id)}-${pi + 1}`,
          templateId: `cat-spclub-hb-${icIdx}-${u}-${pi}`,
          moduleId: HINGE_BOX_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `${bName} „${icon.labelDe}“ · ${pal.name}`,
          summary: `Klappbox in ${pal.name} mit lizenzfreiem Motiv „${icon.labelDe}“ im Deckel. Wird in einem Stück gedruckt.`,
          useCase: "Vereinsfest, Kabine, Medaillen, Einkaufschips & Fan-Geschenk",
          category: cat,
          subcategory: "Vereins-Klappbox",
          approximateDimensionsMm: `${p.widthMm} × ${p.depthMm * 2 + 10} × ${p.baseHeightMm} mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 3. Club & Clubhouse Signs, Locker Doors, QR Schedules & Status Slide Signs (120 items)
  const clubRooms = [
    "HEIMKABINE", "GASTKABINE", "SCHIEDSRICHTER", "VEREINSHEIM", "VORSTAND", "PLATZWART",
    "GERÄTERAUM", "BALLRAUM", "KRAFTTRAINING", "JUGENDRAUM", "KIOSK", "EINGANG NORD",
    "EINGANG SÜD", "FAN-SHOP", "ERSTE HILFE", "PRESSE", "TRIKOT-LAGER", "POKALSCHRANK",
    "KABINE 1", "KABINE 2", "KABINE 3", "KABINE 4", "TENNISPLATZ 1", "TENNISPLATZ 2",
  ];
  for (let i = 0; i < clubRooms.length; i++) {
    const room = clubRooms[i]!;
    for (let v = 0; v < 3; v++) {
      const pal = fanPalettes[(i + v * 3) % fanPalettes.length]!;
      const p = clone(v === 2 ? baseQr : baseDoor);
      applySafeLabelText(p as unknown as Record<string, any>, room);
      p.materials = { baseHex: pal.a, markingHex: pal.c, holderHex: pal.b };
      entries.push({
        slug: `verein-schild-${slugify(room)}-${v === 2 ? "qr" : `v${v + 1}`}`,
        templateId: `cat-spclub-lb-${i}-${v}`,
        moduleId: "labels",
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${v === 2 ? "Vereins-QR-Schild" : "Vereins-Türschild"} „${room}“ (${pal.name})`,
        summary: `Robustes Vereinsheim- & Kabinenschild „${room}“ in ${pal.name} – Namen & Vereins-SVG frei anpassbar.`,
        useCase: "Sportheim, Kabinen, Sporthalle, Tennisanlage & Clubhaus",
        category: cat,
        subcategory: v === 2 ? "Vereins-QR-Schild" : "Vereins-Schild",
        approximateDimensionsMm: v === 2 ? "90 × 52 × 3,0 mm" : "140 × 42 × 4,0 mm",
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  const clubSlides: Array<[string, string]> = [
    ["HEIMSPIEL", "SPIELFREI"], ["TRAINING", "KEIN TRAINING"], ["KABINE FREI", "BELEGT"],
    ["PLATZ BESPIELBAR", "GESPERRT"], ["KIOSK OFFEN", "GESCHLOSSEN"], ["VEREINSHEIM AUF", "ZU"],
    ["ANPFIFF", "HALBZEIT"], ["SIEG", "REMIS"], ["SAUBER", "TRIKOTWÄSCHE"],
    ["HALLE FREI", "BELEGT"], ["ANMELDUNG OFFEN", "VOLL"], ["TURNIR LÄUFT", "PAUSE"],
  ];
  for (let i = 0; i < clubSlides.length; i++) {
    const [a, b] = clubSlides[i]!;
    for (let c = 0; c < 4; c++) {
      const pal = fanPalettes[(i + c * 2) % fanPalettes.length]!;
      const p = clone(baseSlideSign);
      p.primaryText = a;
      p.secondaryText = b;
      p.materials = { primaryHex: pal.a, secondaryHex: "#16A34A", accentHex: "#DC2626" };
      entries.push({
        slug: `verein-schiebeschild-${slugify(a)}-${slugify(b)}-${c + 1}`,
        templateId: `cat-spclub-sl-${i}-${c}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Vereins-Schiebeschild „${a} / ${b}“ (${pal.name})`,
        summary: `Zweiteiliges Vereins-Statusschild mit Schwalbenschwanz-Schieber für ${a} / ${b}.`,
        useCase: "Kabine, Sportplatz, Vereinsheim & Gerätehaus",
        category: cat,
        subcategory: "Vereins-Schiebeschild",
        approximateDimensionsMm: "136 × 42 × 6,4 mm",
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 4. Club Heraldic Stamps + Fan Brick Trophy Pedestals & Jersey Number Tiles (110 items)
  for (let i = 0; i < sportIcons.length; i++) {
    const icon = sportIcons[i]!;
    for (const [t1, t2, shape] of [
      ["VEREIN", "EST 2026", "circle"],
      ["CHAMPION", "TEAM", "hexagon"],
    ] as const) {
      const pal = fanPalettes[(i + t1.length) % fanPalettes.length]!;
      const p = clone(baseStamp);
      p.shape = shape;
      p.iconId = icon.id;
      p.primaryText = t1;
      p.secondaryText = t2;
      p.materials = { primaryHex: pal.a, secondaryHex: pal.b, accentHex: pal.c };
      entries.push({
        slug: `verein-stempel-${slugify(icon.id)}-${slugify(t1)}`,
        templateId: `cat-spclub-st-${i}-${t1}`,
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Vereins- & Wappen-Stempel „${icon.labelDe}“ (${t1})`,
        summary: `Handstempel mit Bogenschrift „${t1} / ${t2}“ & eigenem CC0-Wappen „${icon.labelDe}“ für Vereinsfeste, Kekse & Urkunden.`,
        useCase: "Vereinsfest, Backen, Urkunden, Einladungen & Fan-Deko",
        category: cat,
        subcategory: "Vereins-Stempel",
        approximateDimensionsMm: "Ø 42 mm + Griff",
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // Fan Brick Trophy Pedestals (10 fan color worlds × 4 set types = 40 sets) + Jersey Number Tiles #1..#36 (36 items)
  for (let i = 0; i < fanPalettes.length; i++) {
    const pal = fanPalettes[i]!;
    const pPod = clone(baseBrick);
    pPod.mode = "assembly_set";
    pPod.layoutMode = "assembled";
    pPod.bricks = [
      { id: "p0", kind: "plate", studsX: 8, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: pal.a },
      { id: "p1", kind: "brick", studsX: 6, studsY: 4, platesH: 3, x: 1, y: 1, z: 1, rotationDeg: 0, colorHex: pal.b },
      { id: "p2", kind: "brick", studsX: 4, studsY: 2, platesH: 3, x: 2, y: 2, z: 4, rotationDeg: 0, colorHex: pal.a },
      { id: "p3", kind: "tile", studsX: 4, studsY: 2, platesH: 1, x: 2, y: 2, z: 7, rotationDeg: 0, colorHex: "#EAB308" },
      { id: "p4", kind: "labeled_tile", studsX: 4, studsY: 1, platesH: 1, x: 2, y: 0, z: 1, rotationDeg: 0, colorHex: pal.c, labelText: "MEISTER" },
    ];
    entries.push({
      slug: `verein-pokal-podest-${slugify(pal.name)}`,
      templateId: `cat-spclub-br-pod-${i}`,
      moduleId: BRICK_BUILDER_MODULE_ID,
      moduleVersion: LIBRARY_MODULE_VERSION,
      title: `Klemmbaustein Pokal- & Trophäenpodest (${pal.name})`,
      summary: `5-teiliges Fan-Podest in ${pal.name} mit beschrifteter Meister-Fliese – im 3D-Builder beliebig mit Vereinsnamen anpassbar.`,
      useCase: "Pokal-Sockel, Fan-Regal, Schreibtisch & Vereins-Geschenk",
      category: cat,
      subcategory: "Fan-Klemmbaustein-Set",
      approximateDimensionsMm: "64 × 48 × 26 mm (5 Steine)",
      license: "CC-BY-4.0",
      parameters: pPod as unknown as Record<string, unknown>,
      publishedAt: PUBLISHED_AT,
    });

    const pHolder = clone(baseBrick);
    pHolder.mode = "assembly_set";
    pHolder.layoutMode = "assembled";
    pHolder.bricks = [
      { id: "b0", kind: "plate", studsX: 6, studsY: 6, platesH: 1, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: pal.a },
      { id: "n1", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 1, rotationDeg: 0, colorHex: pal.b },
      { id: "s1", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 5, z: 1, rotationDeg: 0, colorHex: pal.b },
      { id: "w1", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 0, y: 1, z: 1, rotationDeg: 0, colorHex: pal.b },
      { id: "e1", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 5, y: 1, z: 1, rotationDeg: 0, colorHex: pal.b },
      { id: "n2", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 0, z: 4, rotationDeg: 0, colorHex: pal.c },
      { id: "s2", kind: "brick", studsX: 6, studsY: 1, platesH: 3, x: 0, y: 5, z: 4, rotationDeg: 0, colorHex: pal.c },
      { id: "w2", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 0, y: 1, z: 4, rotationDeg: 0, colorHex: pal.c },
      { id: "e2", kind: "brick", studsX: 1, studsY: 4, platesH: 3, x: 5, y: 1, z: 4, rotationDeg: 0, colorHex: pal.c },
    ];
    entries.push({
      slug: `verein-stiftehalter-${slugify(pal.name)}`,
      templateId: `cat-spclub-br-pen-${i}`,
      moduleId: BRICK_BUILDER_MODULE_ID,
      moduleVersion: LIBRARY_MODULE_VERSION,
      title: `Fan-Farben Stiftehalter-Set (${pal.name})`,
      summary: `9-teiliges Klemmbaustein-Set im zweifarbigen Streifen-Look (${pal.name}) inkl. Druckplatten-Export & BOM.`,
      useCase: "Fan-Schreibtisch, Vereinsbüro & Kinderzimmer",
      category: cat,
      subcategory: "Fan-Klemmbaustein-Set",
      approximateDimensionsMm: "48 × 48 × 24 mm (9 Steine)",
      license: "CC-BY-4.0",
      parameters: pHolder as unknown as Record<string, unknown>,
      publishedAt: PUBLISHED_AT,
    });
  }

  for (let num = 1; num <= 36; num++) {
    const pal = fanPalettes[num % fanPalettes.length]!;
    const pTile = clone(baseBrick);
    pTile.mode = "single_brick";
    pTile.singleBrick = { kind: "labeled_tile", studsX: 2, studsY: 2, platesH: 1, colorHex: pal.a, labelText: `#${num}` };
    entries.push({
      slug: `verein-trikotfliese-nr-${num}`,
      templateId: `cat-spclub-br-nr-${num}`,
      moduleId: BRICK_BUILDER_MODULE_ID,
      moduleVersion: LIBRARY_MODULE_VERSION,
      title: `Trikotnummern-Fliese #${num} (2×2 · ${pal.name})`,
      summary: `Mehrfarbige 8-mm-Fliese mit Rückennummer #${num} für Fan-Mosaike, Podeste & Mannschafts-Aufstellungen.`,
      useCase: "Trikotnummer, Taktiktafel, Mannschafts-Mosaik & Sockel",
      category: cat,
      subcategory: "Trikotnummern-Fliese",
      approximateDimensionsMm: "16 × 16 × 3,8 mm",
      license: "CC-BY-4.0",
      parameters: pTile as unknown as Record<string, unknown>,
      publishedAt: PUBLISHED_AT,
    });
  }

  return entries;
}

function buildGadgets3dCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "3D-Körper & Gadgets";
  const base = DEFAULT_GADGET_PARAMS;
  for (const { publishToPublicCatalog, parameters, subcategory, ...tpl } of CURATED_GADGET_TEMPLATES) {
    if (publishToPublicCatalog) continue;
    entries.push({
      ...tpl, subcategory: subcategory!, moduleId: GADGETS_3D_MODULE_ID, moduleVersion: LIBRARY_MODULE_VERSION, license: "CC-BY-4.0",
      parameters: parameters as unknown as Record<string, unknown>, publishedAt: "2026-12-19T00:00:00.000Z",
    });
  }

  const palettes = [
    { name: "Casino-Rot", body: "#DC2626", accent: "#F8FAFC", holder: "#1E293B" },
    { name: "Kobalt-Blau", body: "#2563EB", accent: "#FDE047", holder: "#0F172A" },
    { name: "Smaragd-Grün", body: "#059669", accent: "#F8FAFC", holder: "#18181B" },
    { name: "Signal-Orange", body: "#EA580C", accent: "#FFFFFF", holder: "#1E293B" },
    { name: "Elfenbein-Gold", body: "#F1ECE1", accent: "#D97706", holder: "#1E293B" },
    { name: "Obsidian-Silber", body: "#1E293B", accent: "#E2E8F0", holder: "#EA580C" },
  ];

  // 1. Real 6-sided D6 Dice (pips + numerals, standalone + removable snap-cage): 6 sizes × 2 styles × 2 carry × 5 palettes = 120 items
  const diceSizes = [14, 16, 18, 20, 22, 25];
  for (const sz of diceSizes) {
    for (const style of ["pips", "numerals"] as const) {
      for (const carry of ["removable_holder", "standalone"] as GadgetCarryMode[]) {
        for (let pi = 0; pi < 5; pi++) {
          const pal = palettes[pi]!;
          const p = clone(base);
          p.gadgetFamily = "dice_d6";
          p.sizeMm = sz;
          p.diceStyle = style;
          p.carryMode = carry;
          p.inlayAccent = style === "pips";
          p.materials = { bodyHex: pal.body, accentHex: pal.accent, holderHex: pal.holder };
          const styleLabel = style === "pips" ? "Augen" : "Ziffern 1–6";
          const carryLabel = carry === "removable_holder" ? "+ Snap-Käfig" : "Pur";
          entries.push({
            slug: `gadget-wuerfel-d6-${sz}mm-${style}-${carry === "removable_holder" ? "kaefig" : "pur"}-${slugify(pal.name)}`,
            templateId: `cat-g3d-dice-${sz}-${style}-${carry}-${pi}`,
            moduleId: GADGETS_3D_MODULE_ID,
            moduleVersion: LIBRARY_MODULE_VERSION,
            title: `Spielwürfel D6 ${sz} mm (${styleLabel} · ${carryLabel} · ${pal.name})`,
            summary:
              carry === "removable_holder"
                ? `Echter ${sz}-mm-Würfel (Gegenseiten = 7) inklusive herausnehmbarem Snap-Fit-Schlüsselkäfig auf Z=0.`
                : `Echter ${sz}-mm-Spielwürfel (Gegenseiten = 7) mit supportfreien 46°-Kanten – sofort einsatzbereit.`,
            useCase: "Brettspiele, Reise-Würfel, Tabletop & EDC-Schlüsselanhänger",
            category: cat,
            subcategory: "Spielwürfel D6",
            approximateDimensionsMm: carry === "removable_holder" ? `${sz * 2 + 16} × ${sz + 14} × ${sz} mm` : `${sz} × ${sz} × ${sz} mm`,
            license: "CC-BY-4.0",
            parameters: p as unknown as Record<string, unknown>,
            publishedAt: PUBLISHED_AT,
          });
        }
      }
    }
  }

  // 2. Authentic 3D Staunton Chess Pieces (all 6 roles × 3 sizes × 2 carry × 4 editions = 144 items)
  const chessRoles: Array<{ id: ChessPieceRole; label: string; hMult: number }> = [
    { id: "pawn", label: "Bauer", hMult: 1.75 },
    { id: "rook", label: "Turm", hMult: 1.9 },
    { id: "knight", label: "Springer", hMult: 2.15 },
    { id: "bishop", label: "Läufer", hMult: 2.25 },
    { id: "queen", label: "Dame", hMult: 2.5 },
    { id: "king", label: "König", hMult: 2.85 },
  ];
  const chessEditions = [
    { name: "Turnier-Weiß", body: "#F1ECE1", accent: "#D97706", holder: "#1E293B" },
    { name: "Turnier-Schwarz", body: "#1E293B", accent: "#F8FAFC", holder: "#EA580C" },
    { name: "Königsblau", body: "#1D4ED8", accent: "#FDE047", holder: "#0F172A" },
    { name: "Smaragd-Edition", body: "#0F766E", accent: "#F8FAFC", holder: "#18181B" },
  ];
  for (const role of chessRoles) {
    for (const baseD of [20, 24, 28]) {
      for (const carry of ["removable_holder", "standalone"] as GadgetCarryMode[]) {
        for (let ei = 0; ei < chessEditions.length; ei++) {
          const ed = chessEditions[ei]!;
          const p = clone(base);
          p.gadgetFamily = "chess_piece";
          p.chessRole = role.id;
          p.sizeMm = baseD;
          p.carryMode = carry;
          p.weightPocket = baseD >= 24 && carry === "standalone" ? "coin_1ct" : "none";
          p.materials = { bodyHex: ed.body, accentHex: ed.accent, holderHex: ed.holder };
          const approxH = Math.round(baseD * role.hMult);
          entries.push({
            slug: `gadget-schach-${role.id}-d${baseD}mm-${carry === "removable_holder" ? "caddy" : "brett"}-${slugify(ed.name)}`,
            templateId: `cat-g3d-chess-${role.id}-${baseD}-${carry}-${ei}`,
            moduleId: GADGETS_3D_MODULE_ID,
            moduleVersion: LIBRARY_MODULE_VERSION,
            title: `Schachfigur ${role.label} Ø ${baseD} mm (${carry === "removable_holder" ? "+ Sockel-Caddy" : "Turnier"} · ${ed.name})`,
            summary:
              carry === "removable_holder"
                ? `Supportfreie 3D-Staunton-Figur (${role.label}) + abnehmbarer Schlüsselanhänger-Sockel zum echten Spielen auf dem Brett.`
                : `Supportfreie 3D-Staunton-Figur (${role.label}, ca. ${approxH} mm hoch)${baseD >= 24 ? " inkl. 1-Cent-Gewichtstasche im Boden" : ""}.`,
            useCase: "Komplettes 3D-Schachset, Ersatzfigur, Verein & Reise-Anhänger",
            category: cat,
            subcategory: "3D-Schachfiguren",
            approximateDimensionsMm: carry === "removable_holder" ? `${baseD * 2 + 16} × ${baseD + 14} × ${approxH} mm` : `Ø ${baseD} × ${approxH} mm`,
            license: "CC-BY-4.0",
            parameters: p as unknown as Record<string, unknown>,
            publishedAt: PUBLISHED_AT,
          });
        }
      }
    }
  }

  // 3. Shopping Cart Tokens (1€, 2€, 0.50€ × 20 icons × 2 carry = 120 items)
  const tokenIcons: Array<[string, string]> = [
    ["heart", "Herz"], ["star", "Stern"], ["paw", "Pfote"], ["bicycle", "Fahrrad"], ["football", "Fußball"],
    ["leaf", "Laubblatt"], ["coffee", "Kaffee"], ["music", "Musik"], ["crown", "Krone"], ["bolt", "Blitz"],
    ["anchor", "Anker"], ["mountain", "Berge"], ["flower", "Blume"], ["sun", "Sonne"], ["home", "Haus"],
    ["wrench", "Werkzeug"], ["trophy", "Pokal"], ["smile", "Smiley"], ["diamond", "Diamant"], ["shield", "Wappen"],
  ];
  const coins: Array<{ id: CoinStandard; label: string; d: number }> = [
    { id: "eur_1", label: "1 €", d: 23.25 },
    { id: "eur_2", label: "2 €", d: 25.75 },
    { id: "eur_50ct", label: "0,50 €", d: 24.25 },
  ];
  for (const c of coins) {
    for (let ii = 0; ii < tokenIcons.length; ii++) {
      const [iconId, iconLabel] = tokenIcons[ii]!;
      const pal = palettes[ii % palettes.length]!;
      for (const carry of ["removable_holder", "standalone"] as GadgetCarryMode[]) {
        const p = clone(base);
        p.gadgetFamily = "shopping_token";
        p.coinStandard = c.id;
        p.carryMode = carry;
        p.iconId = iconId;
        p.monogramText = "";
        p.inlayAccent = true;
        p.materials = { bodyHex: pal.body, accentHex: pal.accent, holderHex: pal.holder };
        entries.push({
          slug: `gadget-einkaufschip-${c.id}-${iconId}-${carry === "removable_holder" ? "caddy" : "chip"}`,
          templateId: `cat-g3d-tok-${c.id}-${iconId}-${carry}`,
          moduleId: GADGETS_3D_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Einkaufswagen-Chip ${c.label} „${iconLabel}“ (${carry === "removable_holder" ? "+ Quick-Release Caddy" : "Einzelchip"})`,
          summary: `Maßgenauer ${c.label}-Chip (Ø ${c.d} mm) mit 2-Farb-${iconLabel}-Einlage${carry === "removable_holder" ? " und herausdrückbarem Schlüssel-Caddy" : ""}.`,
          useCase: "Supermarkt-Einkaufswagen, Spind & Schlüsselbund",
          category: cat,
          subcategory: "Einkaufswagen-Chips",
          approximateDimensionsMm: carry === "removable_holder" ? `${Math.round(c.d * 2 + 16)} × ${Math.round(c.d + 12)} × 4,8 mm` : `Ø ${c.d} × 2,3 mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 4. Real Working Acoustic Whistles (3 sizes × 8 inscriptions × 2 carry = 48 items)
  const whistleWords = ["SOS", "SPORT", "TRAIL", "COACH", "CAMP", "HUND", "CREW", "SAFE"];
  for (const len of [46, 52, 58]) {
    for (let wi = 0; wi < whistleWords.length; wi++) {
      const word = whistleWords[wi]!;
      const pal = palettes[wi % palettes.length]!;
      for (const carry of ["removable_holder", "standalone"] as GadgetCarryMode[]) {
        const p = clone(base);
        p.gadgetFamily = "whistle";
        p.sizeMm = len;
        p.whistleWidthMm = len >= 56 ? 20 : 18;
        p.carryMode = carry;
        p.monogramText = word;
        p.materials = { bodyHex: pal.body, accentHex: pal.accent, holderHex: pal.holder };
        entries.push({
          slug: `gadget-signalpfeife-${len}mm-${slugify(word)}-${carry === "removable_holder" ? "holster" : "pur"}`,
          templateId: `cat-g3d-wh-${len}-${wi}-${carry}`,
          moduleId: GADGETS_3D_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `3D-Signalpfeife „${word}“ ${len} mm (${carry === "removable_holder" ? "+ Snap-Clip" : "Mit Öse"})`,
          summary: `Kugellose FDM-Akustikpfeife (${len} mm, 45°-Labium) mit Gravur „${word}“ – flach auf der Seite supportfrei druckbar.`,
          useCase: "Wandern, Sport, Hundetraining, Outdoor & Sicherheit",
          category: cat,
          subcategory: "3D-Signalpfeifen",
          approximateDimensionsMm: `${len} × 24 × ${p.whistleWidthMm} mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 5. Print-in-Place 3D Gyro Fidgets (2 & 3 rings × 3 sizes × 5 icons × 2 carry = 60 items)
  const gyroIcons: Array<[string, string]> = [
    ["bolt", "Blitz"], ["star", "Stern"], ["diamond", "Diamant"], ["sun", "Sonne"], ["smile", "Smiley"],
  ];
  for (const rc of [2, 3] as const) {
    for (const od of [38, 44, 52]) {
      for (let gi = 0; gi < gyroIcons.length; gi++) {
        const [ic, icLabel] = gyroIcons[gi]!;
        const pal = palettes[(gi + rc) % palettes.length]!;
        for (const carry of ["removable_holder", "standalone"] as GadgetCarryMode[]) {
          const p = clone(base);
          p.gadgetFamily = "gyro_fidget";
          p.ringCount = rc;
          p.sizeMm = od;
          p.gyroHeightMm = od >= 50 ? 13 : 11;
          p.gyroClearanceMm = 0.38;
          p.carryMode = carry;
          p.iconId = ic;
          p.inlayAccent = true;
          p.materials = { bodyHex: pal.body, accentHex: pal.accent, holderHex: pal.holder };
          entries.push({
            slug: `gadget-gyro-fidget-${rc}ring-d${od}mm-${ic}-${carry === "removable_holder" ? "clip" : "pur"}`,
            templateId: `cat-g3d-gyro-${rc}-${od}-${ic}-${carry}`,
            moduleId: GADGETS_3D_MODULE_ID,
            moduleVersion: LIBRARY_MODULE_VERSION,
            title: `Print-in-Place Gyro-Fidget ${rc} Ringe Ø ${od} mm „${icLabel}“ (${carry === "removable_holder" ? "+ C-Clip" : "Desk"})`,
            summary: `${rc} ineinander gelagerte Kugel-Ringe (0,38 mm Spiel) sofort drehbar ab Druckbett${carry === "removable_holder" ? " inkl. abnehmbarem Schlüssel-C-Clip" : ""}.`,
            useCase: "Fidget, Konzentration, Schreibtisch & Mitnehm-Gadget",
            category: cat,
            subcategory: "Print-in-Place Gyro-Fidgets",
            approximateDimensionsMm: carry === "removable_holder" ? `${od * 2 + 16} × ${od + 12} × ${p.gyroHeightMm} mm` : `Ø ${od} × ${p.gyroHeightMm} mm`,
            license: "CC-BY-4.0",
            parameters: p as unknown as Record<string, unknown>,
            publishedAt: PUBLISHED_AT,
          });
        }
      }
    }
  }

  // 6. Pocket Smartphone Stands & Cable Winders (3 slots × 2 tilts × 4 editions × 2 carry = 48 items)
  const standEditions = [
    { name: "Desk-Blau", text: "DESK", body: "#2563EB", holder: "#18181B" },
    { name: "Reise-Orange", text: "TRIP", body: "#EA580C", holder: "#1E293B" },
    { name: "Studio-Graphit", text: "PRO", body: "#334155", holder: "#F97316" },
    { name: "Wald-Grün", text: "CAMP", body: "#059669", holder: "#1E293B" },
  ];
  for (const slot of [10, 12, 14]) {
    for (const tilt of [60, 68]) {
      for (let si = 0; si < standEditions.length; si++) {
        const ed = standEditions[si]!;
        for (const carry of ["removable_holder", "standalone"] as GadgetCarryMode[]) {
          const p = clone(base);
          p.gadgetFamily = "pocket_stand";
          p.sizeMm = slot >= 14 ? 68 : 64;
          p.slotWidthMm = slot;
          p.tiltAngleDeg = tilt;
          p.carryMode = carry;
          p.monogramText = ed.text;
          p.materials = { bodyHex: ed.body, accentHex: "#F8FAFC", holderHex: ed.holder };
          entries.push({
            slug: `gadget-handystaender-${slot}mm-${tilt}deg-${slugify(ed.name)}-${carry === "removable_holder" ? "sleeve" : "pur"}`,
            templateId: `cat-g3d-st-${slot}-${tilt}-${si}-${carry}`,
            moduleId: GADGETS_3D_MODULE_ID,
            moduleVersion: LIBRARY_MODULE_VERSION,
            title: `Taschen-Handyständer ${slot} mm Schlitz (${tilt}° · ${ed.name}${carry === "removable_holder" ? " + Schlüssel-Sleeve" : ""})`,
            summary: `Kompakter 3D-Smartphone-Ständer mit ${slot} mm Hüllen-Aufnahme, Kabelwickler-Kerbe & ${tilt}° Blickwinkel – supportfrei auf der Seite gedruckt.`,
            useCase: "Bahnreise, Schreibtisch, Video-Calls & USB-C-Kabelwickler",
            category: cat,
            subcategory: "Handyständer & Kabelwickler",
            approximateDimensionsMm: `${p.sizeMm} × 30 × 14 mm`,
            license: "CC-BY-4.0",
            parameters: p as unknown as Record<string, unknown>,
            publishedAt: PUBLISHED_AT,
          });
        }
      }
    }
  }

  return entries;
}

function buildDinSignsCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Beschriftungen & Schilder";
  void CURATED_DIN_SIGN_TEMPLATES;
  const base = DEFAULT_DIN_SIGN_PARAMS;

  const infoPalettes = [
    { name: "Schiefer-Orange", plate: "#1E293B", border: "#F97316", sym: "#F8FAFC" },
    { name: "Marine-Weiß", plate: "#1E3A8A", border: "#F8FAFC", sym: "#F8FAFC" },
    { name: "Weiß-Anthrazit", plate: "#F8FAFC", border: "#1E293B", sym: "#0F172A" },
    { name: "Waldgrün-Creme", plate: "#14532D", border: "#FEF08A", sym: "#F8FAFC" },
  ];

  // Generate complete ASR A1.3 / DIN EN ISO 7010 inspired library covering ALL 104 original 3D pictograms!
  for (let idx = 0; idx < DIN_PICTOGRAM_SPECS.length; idx++) {
    const spec = DIN_PICTOGRAM_SPECS[idx]!;
    const cleanName = spec.label.replace(/^[A-Z0-9-]+\s*·\s*/, "").replace(/\s*\([^()]*(?:Normcode|eigener Code|ASR A1\.3)\)$/, "");
    // Addresses keep the code they were published with: links, likes and bookmarks refer to them
    const addressCode = spec.legacyCodes?.[0] ?? spec.code;
    const titleCode = spec.code ? `${spec.code} · ` : "";
    const origin = spec.code ? `${spec.code}, angelehnt an ASR A1.3 / ISO 7010` : "eigenes Symbol ohne Normcode";

    if (spec.group === "warning") {
      const variants: Array<{ withCap: boolean; mount: DinSignMounting; tag: string }> = [
        { withCap: true, mount: "corner_holes", tag: "Kombi mit Text · Schraublöcher" },
        { withCap: true, mount: "magnet_pockets", tag: "Kombi mit Text · Magnettaschen" },
        { withCap: false, mount: "corner_holes", tag: "Dreieck pur · Schraublöcher" },
      ];
      for (const v of variants) {
        const p = clone(base);
        p.signKind = "warning";
        p.pictogram = spec.id;
        p.widthMm = v.withCap ? 94 : 88;
        p.includeCaption = v.withCap;
        p.captionText = v.withCap ? spec.caption : "";
        p.subText = v.withCap ? spec.sub : "";
        p.mountingKind = v.mount;
        p.materials = { plateHex: "#FACC15", borderHex: "#111827", symbolHex: "#111827" };
        entries.push({
          slug: `din-w-${slugify(addressCode)}-${slugify(spec.id)}-${v.withCap ? "text" : "pur"}-${v.mount}`,
          templateId: `cat-din-w-${idx}-${v.withCap ? "t" : "p"}-${v.mount}`,
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Warnschild „${cleanName}“ (${titleCode}${v.tag})`,
          summary: `Gelb-schwarzes Warndreieck (${origin}, eigene CC0-3D-Vektorgrafik) — auch mehrfarbig druckbar.`,
          useCase: spec.useCase,
          category: cat,
          subcategory: "Warnschilder",
          approximateDimensionsMm: v.withCap ? "94 × 110 × 3,4 mm" : "88 × 76 × 3,4 mm",
          license: "CC0 1.0 (Frei nutzbar)",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    } else if (spec.group === "prohibition") {
      const variants: Array<{ withCap: boolean; mount: DinSignMounting; tag: string }> = [
        { withCap: true, mount: "corner_holes", tag: "Kombi-Schild · Schraublöcher" },
        { withCap: true, mount: "none", tag: "Kombi-Schild · Klebe-Rückseite" },
        { withCap: false, mount: "corner_holes", tag: "Rund pur" },
      ];
      for (const v of variants) {
        const p = clone(base);
        p.signKind = "prohibition";
        p.pictogram = spec.id;
        p.widthMm = 90;
        p.includeCaption = v.withCap;
        p.captionText = v.withCap ? spec.caption : "";
        p.subText = v.withCap ? spec.sub : "";
        p.mountingKind = v.mount;
        p.materials = { plateHex: "#F8FAFC", borderHex: "#DC2626", symbolHex: "#111827" };
        entries.push({
          slug: `din-p-${slugify(addressCode)}-${slugify(spec.id)}-${v.withCap ? "text" : "pur"}-${v.mount}`,
          templateId: `cat-din-p-${idx}-${v.withCap ? "t" : "p"}-${v.mount}`,
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Verbotsschild „${cleanName}“ (${titleCode}${v.tag})`,
          summary: `Weiß-rot-schwarzes Verbotsschild (${origin}) mit überlappungsfreiem 45°-Schrägbalken für sauberen Mehrfarb-3MF-Druck.`,
          useCase: spec.useCase,
          category: cat,
          subcategory: "Verbotsschilder",
          approximateDimensionsMm: v.withCap ? "90 × 114 × 3,4 mm" : "90 × 90 × 3,4 mm",
          license: "CC0 1.0 (Frei nutzbar)",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    } else if (spec.group === "mandatory") {
      const variants: Array<{ withCap: boolean; mount: DinSignMounting; tag: string }> = [
        { withCap: true, mount: "corner_holes", tag: "Kombi-Schild · Schraublöcher" },
        { withCap: true, mount: "magnet_pockets", tag: "Kombi-Schild · Magnettaschen" },
        { withCap: false, mount: "corner_holes", tag: "Rund pur" },
      ];
      for (const v of variants) {
        const p = clone(base);
        p.signKind = "mandatory";
        p.pictogram = spec.id;
        p.widthMm = 90;
        p.includeCaption = v.withCap;
        p.captionText = v.withCap ? spec.caption : "";
        p.subText = v.withCap ? spec.sub : "";
        p.mountingKind = v.mount;
        p.materials = { plateHex: "#1D4ED8", borderHex: "#F8FAFC", symbolHex: "#F8FAFC" };
        entries.push({
          slug: `din-m-${slugify(addressCode)}-${slugify(spec.id)}-${v.withCap ? "text" : "pur"}-${v.mount}`,
          templateId: `cat-din-m-${idx}-${v.withCap ? "t" : "p"}-${v.mount}`,
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Gebotsschild „${cleanName}“ (${titleCode}${v.tag})`,
          summary: `Blau-weißes Gebotsschild (${origin}) mit erhabenem 3D-Piktogramm für Werkstatt, Garage & Hobbyraum.`,
          useCase: spec.useCase,
          category: cat,
          subcategory: "Gebotsschilder",
          approximateDimensionsMm: v.withCap ? "90 × 114 × 3,4 mm" : "90 × 90 × 3,4 mm",
          license: "CC0 1.0 (Frei nutzbar)",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    } else if (spec.group === "rescue") {
      const hex = spec.rescueColorHex || "#15803D";
      const isFire = hex === "#DC2626";
      for (const fmt of [
        { w: 126, h: 64, tag: "Querformat", mount: "corner_holes" as DinSignMounting },
        { w: 92, h: 92, tag: "Quadrat", mount: "corner_holes" as DinSignMounting },
        { w: 126, h: 64, tag: "Querformat · Magnettaschen", mount: "magnet_pockets" as DinSignMounting },
      ]) {
        const p = clone(base);
        p.signKind = "rescue";
        p.pictogram = spec.id;
        p.widthMm = fmt.w;
        p.heightMm = fmt.h;
        p.includeCaption = true;
        p.captionText = spec.caption;
        p.subText = spec.sub;
        p.mountingKind = fmt.mount;
        p.materials = { plateHex: hex, borderHex: "#F8FAFC", symbolHex: "#F8FAFC" };
        entries.push({
          slug: `din-ef-${slugify(addressCode)}-${slugify(spec.id)}-${fmt.w}x${fmt.h}-${fmt.mount}`,
          templateId: `cat-din-r-${idx}-${fmt.w}-${fmt.mount}`,
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `${isFire ? "Brandschutzschild" : "Rettungsschild"} „${cleanName}“ (${titleCode}${fmt.tag})`,
          summary: `Kontrastreiches ${isFire ? "rot-weißes Brandschutzzeichen" : "grün-weißes Rettungszeichen"} (${origin}) im ${fmt.tag} — supportfrei & mehrfarbig.`,
          useCase: spec.useCase,
          category: cat,
          subcategory: "Rettungs- & Brandschutzschilder",
          approximateDimensionsMm: `${fmt.w} × ${fmt.h} × 3,4 mm`,
          license: "CC0 1.0 (Frei nutzbar)",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    } else {
      for (let pi = 0; pi < infoPalettes.length; pi++) {
        const pal = infoPalettes[pi]!;
        const p = clone(base);
        p.signKind = "info";
        p.pictogram = spec.id;
        p.widthMm = 128;
        p.heightMm = 52;
        p.includeCaption = true;
        p.captionText = spec.caption;
        p.subText = spec.sub;
        p.mountingKind = pi % 2 === 0 ? "corner_holes" : "none";
        p.materials = { plateHex: pal.plate, borderHex: pal.border, symbolHex: pal.sym };
        entries.push({
          slug: `hinweis-${slugify(addressCode)}-${slugify(spec.id)}-${slugify(pal.name)}`,
          templateId: `cat-din-i-${idx}-${pi}`,
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Hinweisschild „${cleanName}“ (${pal.name})`,
          summary: `Rechteckiges 3D-Hinweisschild mit Piktogramm, Rahmen und zweizeiligem Text (${pal.name}) — direkt im Text anpassbar.`,
          useCase: spec.useCase,
          category: cat,
          subcategory: "Hinweisschilder & Alltag",
          approximateDimensionsMm: "128 × 52 × 3,4 mm",
          license: "CC0 1.0 (Frei nutzbar)",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // Additional popular everyday notice slogans (20 extra ready-to-print German household/workshop signs)
  const extraNotices: Array<{ picto: DinPictogramId; caption: string; sub: string; title: string; use: string }> = [
    { picto: "moon", caption: "BABY SCHLÄFT", sub: "BITTE NICHT KLINGELN", title: "Baby schläft · Bitte leise", use: "Haustür & Kinderzimmer" },
    { picto: "parking", caption: "PRIVATPARKPLATZ", sub: "NUR FÜR BEWOHNER", title: "Privatparkplatz", use: "Stellplatz & Tiefgarage" },
    { picto: "info_i", caption: "SCHUHE AUSZIEHEN", sub: "VIELEN DANK!", title: "Bitte Schuhe ausziehen", use: "Flur & Wohnungseingang" },
    { picto: "info_i", caption: "LICHT AUSSCHALTEN", sub: "ENERGIE SPAREN", title: "Licht bitte ausschalten", use: "Keller, Garage & Vereinsheim" },
    { picto: "info_i", caption: "TÜR BITTE SCHLIESSEN", sub: "VIELEN DANK", title: "Tür bitte schließen", use: "Keller, Werkstatt & Gartenhaus" },
    { picto: "dog", caption: "ACHTUNG FREILAUF", sub: "TOR SCHLIESSEN", title: "Gartentor schließen (Hund)", use: "Gartenzaun & Terrasse" },
    { picto: "printer_3d", caption: "MAKER WERKSTATT", sub: "EIGENBAU & 3D-DRUCK", title: "Maker-Werkstatt Türschild", use: "Werkstatt & Hobbykeller" },
    { picto: "recycling", caption: "PLA · PETG · TPU", sub: "FILAMENT-RESTE", title: "Filament-Recycling-Box Schild", use: "3D-Druck-Werkstatt" },
  ];
  for (let ei = 0; ei < extraNotices.length; ei++) {
    const n = extraNotices[ei]!;
    for (let pi = 0; pi < 2; pi++) {
      const pal = infoPalettes[pi]!;
      const p = clone(base);
      p.signKind = "info";
      p.pictogram = n.picto;
      p.widthMm = 128;
      p.heightMm = 52;
      p.includeCaption = true;
      p.captionText = n.caption;
      p.subText = n.sub;
      p.mountingKind = pi === 0 ? "corner_holes" : "none";
      p.materials = { plateHex: pal.plate, borderHex: pal.border, symbolHex: pal.sym };
      entries.push({
        slug: `hinweis-extra-${slugify(n.title)}-${slugify(pal.name)}`,
        templateId: `cat-din-ie-${ei}-${pi}`,
        moduleId: DIN_SIGNS_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Hinweisschild „${n.title}“ (${pal.name})`,
        summary: `Rechteckiges 3D-Hinweisschild mit Piktogramm, Rahmen und zweizeiligem Text (${pal.name}).`,
        useCase: n.use,
        category: cat,
        subcategory: "Hinweisschilder & Alltag",
        approximateDimensionsMm: "128 × 52 × 3,4 mm",
        license: "CC0 1.0 (Frei nutzbar)",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  return entries;
}

function buildOrganizerCatalog(): VirtualCatalogEntry[] {
  const entries: VirtualCatalogEntry[] = [];
  const cat = "Ordnung, Gridfinity, Skådis & Kabel";
  void CURATED_ORGANIZER_TEMPLATES;
  const base = DEFAULT_ORGANIZER_PARAMS;

  const orgPalettes = [
    { name: "Schiefer-Orange", body: "#1E293B", label: "#F97316" },
    { name: "Graphit-Weiß", body: "#18181B", label: "#F8FAFC" },
    { name: "Marine-Gelb", body: "#1E3A8A", label: "#FACC15" },
    { name: "Petrol-Mint", body: "#134E4A", label: "#2DD4BF" },
    { name: "Waldgrün-Creme", body: "#14532D", label: "#FEF9C3" },
    { name: "Signal-Orange", body: "#EA580C", label: "#F8FAFC" },
  ];

  // 1. Gridfinity Boxen (144 models: sizes × heights × labels)
  const gfSizes: Array<[number, number, number, number]> = [
    [1, 1, 0, 0],
    [2, 1, 1, 0],
    [2, 1, 0, 0],
    [3, 1, 2, 0],
    [2, 2, 1, 1],
    [3, 2, 2, 1],
  ];
  const gfLabels = [
    "M2", "M3", "M4", "M5", "M6", "MUTTERN", "SCHEIBEN", "WAGO",
    "DÜSEN", "BITS", "SD-KARTEN", "BATTERIEN", "MAGNETE", "SICHERUNG", "KABELSCHUH", "ERSATZTEILE",
  ];
  let gfIdx = 0;
  for (const [ux, uy, dx, dy] of gfSizes) {
    for (const hu of [3, 4, 6]) {
      for (let li = 0; li < 8; li++) {
        const lbl = gfLabels[(gfIdx + li) % gfLabels.length]!;
        const pal = orgPalettes[(gfIdx + li) % orgPalettes.length]!;
        const p = clone(base);
        p.organizerFamily = "gridfinity_bin";
        p.unitsX = ux;
        p.unitsY = uy;
        p.heightUnits = hu;
        p.dividersX = dx;
        p.dividersY = dy;
        p.stackableLip = true;
        p.magnetHoles = li % 2 === 0;
        p.labelText = lbl;
        p.materials = { bodyHex: pal.body, labelHex: pal.label };
        const wMm = (ux * 42 - 0.5).toFixed(1).replace(".", ",");
        const dMm = (uy * 42 - 0.5).toFixed(1).replace(".", ",");
        const hMm = (hu * 7 + 3.4).toFixed(1).replace(".", ",");
        entries.push({
          slug: `gf-box-${ux}x${uy}-${hu}u-f${(dx + 1) * (dy + 1)}-${slugify(lbl)}-${gfIdx}-${li}`,
          templateId: `cat-org-gfb-${gfIdx}-${li}`,
          moduleId: ORGANIZER_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Gridfinity-Box ${ux}×${uy}×${hu}U „${lbl}“ (${(dx + 1) * (dy + 1)} ${(dx + 1) * (dy + 1) === 1 ? "Fach" : "Fächer"} · ${pal.name})`,
          summary: `Passgenaue 42-mm-Gridfinity-Sortierbox (${hu}U hoch) mit Stapellippe${p.magnetHoles ? ", 6×2-mm-Magnetlöchern" : ""} und mehrfarbigem Front-Label „${lbl}“.`,
          useCase: "Werkstatt-Schublade, Sortimentskasten & 3D-Druck-Zubehör",
          category: cat,
          subcategory: "Gridfinity Boxen",
          approximateDimensionsMm: `${wMm} × ${dMm} × ${hMm} mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
      gfIdx++;
    }
  }

  // 2. Gridfinity Grundplatten (48 models)
  const plateDims: Array<[number, number]> = [
    [2, 2], [3, 2], [3, 3], [4, 2], [4, 3], [4, 4], [5, 2], [5, 3],
  ];
  for (let pi = 0; pi < plateDims.length; pi++) {
    const [ux, uy] = plateDims[pi]!;
    for (const mag of [true, false]) {
      for (let ci = 0; ci < 3; ci++) {
        const pal = orgPalettes[(pi + ci) % orgPalettes.length]!;
        const p = clone(base);
        p.organizerFamily = "gridfinity_baseplate";
        p.unitsX = ux;
        p.unitsY = uy;
        p.magnetHoles = mag;
        p.materials = { bodyHex: pal.body, labelHex: pal.label };
        entries.push({
          slug: `gf-platte-${ux}x${uy}-${mag ? "magnet" : "leicht"}-${slugify(pal.name)}`,
          templateId: `cat-org-gfp-${pi}-${mag ? 1 : 0}-${ci}`,
          moduleId: ORGANIZER_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Gridfinity-Grundplatte ${ux}×${uy} (${mag ? "Magnet-Sockel" : "Leichtbau"} · ${pal.name})`,
          summary: `42-mm-Rasterplatte (${ux * 42} × ${uy * 42} mm) mit gefasten Zellensitzen${mag ? " und 6×2-mm-Magnetfassungen" : " in materialsparender Flachbauweise"}.`,
          useCase: "IKEA Alex Schublade, Werkbank & Schreibtisch",
          category: cat,
          subcategory: "Gridfinity Grundplatten",
          approximateDimensionsMm: `${ux * 42} × ${uy * 42} × ${mag ? "7,0" : "4,8"} mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 3. Skådis Haken & Halter (96 models)
  const skadisSpecs: Array<{ style: SkadisHookStyle; title: string; val: number; unit: string }> = [
    { style: "single_j", title: "Universal-J-Haken Kurz", val: 22, unit: "mm" },
    { style: "single_j", title: "Universal-J-Haken Standard", val: 34, unit: "mm" },
    { style: "single_j", title: "Universal-J-Haken Lang", val: 48, unit: "mm" },
    { style: "single_j", title: "Kopfhörer- / Kabel-Haken", val: 58, unit: "mm" },
    { style: "double_fork", title: "Zangen- & Scheren-Gabel", val: 32, unit: "mm" },
    { style: "double_fork", title: "Hammer- & Feilen-Gabel", val: 46, unit: "mm" },
    { style: "ring_holder", title: "Werkzeugring Klein", val: 16, unit: "mm Ø" },
    { style: "ring_holder", title: "Werkzeugring Mittel", val: 24, unit: "mm Ø" },
    { style: "ring_holder", title: "Werkzeugring Groß", val: 34, unit: "mm Ø" },
    { style: "ring_holder", title: "Sprühflaschen- / Kleber-Ring", val: 42, unit: "mm Ø" },
    { style: "dual_slot_heavy", title: "Schwerlast-Konsole Kompakt", val: 34, unit: "mm" },
    { style: "dual_slot_heavy", title: "Schwerlast-Konsole Tief", val: 52, unit: "mm" },
  ];
  for (let si = 0; si < skadisSpecs.length; si++) {
    const sp = skadisSpecs[si]!;
    for (let ci = 0; ci < orgPalettes.length; ci++) {
      const pal = orgPalettes[ci]!;
      const p = clone(base);
      p.organizerFamily = "skadis_hook";
      p.hookStyle = sp.style;
      p.hookLengthMm = sp.style === "ring_holder" ? 30 : sp.val;
      p.ringDiameterMm = sp.style === "ring_holder" ? sp.val : 22;
      p.materials = { bodyHex: pal.body, labelHex: pal.label };
      entries.push({
        slug: `skadis-haken-${slugify(sp.title)}-${sp.val}-${slugify(pal.name)}`,
        templateId: `cat-org-skh-${si}-${ci}`,
        moduleId: ORGANIZER_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `${sp.title} für IKEA Skådis (${sp.val} ${sp.unit} · ${pal.name})`,
        summary: `Lochwand-Halter, passend für IKEA Skådis (5×15-mm-Schlitze) — liegend druckbar für maximale Schichtfestigkeit ohne Stützstrukturen.`,
        useCase: "IKEA Skådis Lochwand, Werkzeuge, Kabel & Schreibtisch",
        category: cat,
        subcategory: "Haken für IKEA Skådis",
        approximateDimensionsMm: `${sp.val + 14} × 42 × ${sp.style === "dual_slot_heavy" ? 45 : sp.style === "double_fork" ? 21 : 12} mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 4. Skådis Ablagen (64 models)
  const shelfPresets = [
    { lbl: "WERKZEUG", w: 96, d: 52, h: 42 },
    { lbl: "STIFTE", w: 74, d: 48, h: 68 },
    { lbl: "DÜSEN", w: 84, d: 42, h: 32 },
    { lbl: "BITS", w: 88, d: 44, h: 34 },
    { lbl: "KLEBER", w: 92, d: 56, h: 56 },
    { lbl: "KABEL", w: 120, d: 58, h: 44 },
    { lbl: "ZANGEN", w: 112, d: 54, h: 52 },
    { lbl: "NOTIZEN", w: 108, d: 46, h: 48 },
    { lbl: "PINZETTEN", w: 72, d: 42, h: 58 },
    { lbl: "SD-KARTEN", w: 80, d: 40, h: 30 },
    { lbl: "SCHRAUBEN", w: 100, d: 52, h: 38 },
    { lbl: "FILAMENT", w: 130, d: 60, h: 46 },
    { lbl: "BATTERIEN", w: 94, d: 46, h: 40 },
    { lbl: "TAPE", w: 118, d: 62, h: 36 },
    { lbl: "LÖTZINN", w: 86, d: 50, h: 44 },
    { lbl: "ALLTAG", w: 110, d: 54, h: 42 },
  ];
  for (let si = 0; si < shelfPresets.length; si++) {
    const sh = shelfPresets[si]!;
    for (let ci = 0; ci < 4; ci++) {
      const pal = orgPalettes[(si + ci) % orgPalettes.length]!;
      const p = clone(base);
      p.organizerFamily = "skadis_shelf";
      p.shelfWidthMm = sh.w;
      p.shelfDepthMm = sh.d;
      p.shelfHeightMm = sh.h;
      p.labelText = sh.lbl;
      p.materials = { bodyHex: pal.body, labelHex: pal.label };
      entries.push({
        slug: `skadis-ablage-${slugify(sh.lbl)}-${sh.w}x${sh.d}-${slugify(pal.name)}`,
        templateId: `cat-org-sks-${si}-${ci}`,
        moduleId: ORGANIZER_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Ablagebox „${sh.lbl}“ für IKEA Skådis (${sh.w}×${sh.d} mm · ${pal.name})`,
        summary: `Einhängbare Lochwand-Box mit 40-mm-Doppelhaken und erhabener Front-Beschriftung „${sh.lbl}“. Die Haken brauchen Stützen vom Druckbett.`,
        useCase: "IKEA Skådis Wandregal, Büro & Maker-Arbeitsplatz",
        category: cat,
        subcategory: "Ablagen für IKEA Skådis",
        approximateDimensionsMm: `${sh.w} × ${sh.d + 8} × ${sh.h} mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 5. Kabel-Clips & Kämme (72 models)
  const cableDiams = [
    { d: 4.2, label: "Dünn / Ladekabel (Ø 4,2 mm)" },
    { d: 5.5, label: "USB-C / Netzteil (Ø 5,5 mm)" },
    { d: 7.2, label: "HDMI / LAN (Ø 7,2 mm)" },
    { d: 9.5, label: "Netzkabel / Schuko (Ø 9,5 mm)" },
  ];
  const clipMounts: Array<{ m: CableMountStyle; label: string }> = [
    { m: "adhesive_flat", label: "Klebebasis" },
    { m: "screw_tabs", label: "M4-Schraublaschen" },
    { m: "desk_clamp", label: "Tischklemme 22 mm" },
  ];
  for (let di = 0; di < cableDiams.length; di++) {
    const cd = cableDiams[di]!;
    for (const slots of [2, 3, 4, 5, 6]) {
      for (const cm of clipMounts) {
        if (slots === 6 && cm.m === "desk_clamp") continue;
        const pal = orgPalettes[(di + slots) % orgPalettes.length]!;
        const p = clone(base);
        p.organizerFamily = "cable_clip";
        p.slotCount = slots;
        p.cableDiameterMm = cd.d;
        p.mountStyle = cm.m;
        p.deskThicknessMm = 22;
        p.materials = { bodyHex: pal.body, labelHex: pal.label };
        const wApprox = Math.round(slots * (cd.d + 5.2) + (cm.m === "screw_tabs" ? 24 : 6));
        entries.push({
          slug: `kabel-clip-${slots}fach-${String(cd.d).replace(".", "p")}mm-${cm.m}`,
          templateId: `cat-org-cc-${di}-${slots}-${cm.m}`,
          moduleId: ORGANIZER_MODULE_ID,
          moduleVersion: LIBRARY_MODULE_VERSION,
          title: `Kabel-Clip ${slots}-fach · ${cd.label} (${cm.label})`,
          summary: `Snap-In-Kabelkamm für ${slots} Kabel (${cd.label}) mit ${cm.label} — hält USB-C, HDMI & Stromkabel rutschfest geordnet.`,
          useCase: "Schreibtisch, TV-Board, Werkbank & PC-Setup",
          category: cat,
          subcategory: "Kabel-Clips & Kämme",
          approximateDimensionsMm: `${wApprox} × ${Math.round(cd.d + 9)} × ${cm.m === "desk_clamp" ? 38 : Math.round(cd.d + 6)} mm`,
          license: "CC-BY-4.0",
          parameters: p as unknown as Record<string, unknown>,
          publishedAt: PUBLISHED_AT,
        });
      }
    }
  }

  // 6. Kabel-Markierer (72 models)
  const tagNames = [
    "3D-DRUCKER", "ROUTER", "MODEM", "SWITCH", "NAS SERVER", "MONITOR 1", "MONITOR 2", "PC NETZTEIL",
    "LAPTOP USB-C", "HDMI 1", "HDMI ARC", "PLAYSTATION", "XBOX", "FERNSEHER", "SOUNDBAR", "SUBWOOFER",
    "SCHREIBTISCH", "LED LICHT", "LADEGERÄT", "SMART HOME", "KAMERA", "WERKSTATT", "KOMPRESSOR", "LÖTSTATION",
  ];
  for (let ti = 0; ti < tagNames.length; ti++) {
    const tn = tagNames[ti]!;
    for (let ci = 0; ci < 3; ci++) {
      const pal = orgPalettes[(ti + ci) % orgPalettes.length]!;
      const p = clone(base);
      p.organizerFamily = "cable_tag";
      p.labelWidthMm = Math.max(46, Math.min(72, tn.length * 4.5 + 18));
      p.labelHeightMm = 18;
      p.labelText = tn;
      p.materials = { bodyHex: pal.body, labelHex: pal.label };
      entries.push({
        slug: `kabel-tag-${slugify(tn)}-${slugify(pal.name)}`,
        templateId: `cat-org-ct-${ti}-${ci}`,
        moduleId: ORGANIZER_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Kabel-Markierer „${tn}“ (${pal.name})`,
        summary: `Zweifarbige Kabel-Beschriftungsfahne mit zwei Kabelbinder-Schlitzen für klare Übersicht an Steckdosenleiste & Rack.`,
        useCase: "Steckdosenleiste, TV-Schrank, PC & Netzwerkschrank",
        category: cat,
        subcategory: "Kabel-Markierer",
        approximateDimensionsMm: `${Math.round(p.labelWidthMm)} × 18 × 3,2 mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // 7. Schubladen- & Kisten-Clips (72 models)
  const drawerLabels = [
    "SCHRAUBEN", "WERKZEUG", "PLA FILAMENT", "PETG FILAMENT", "TPU FLEX", "KABEL & ADAPTER",
    "ELEKTRONIK", "KLEINTEILE", "BOHRER & BITS", "KLEBSTOFF", "SCHLEIFPAPIER", "ERSATZTEILE",
    "GARTEN", "FAHRRAD", "AUTOZUBEHÖR", "CAMPING", "WEIHNACHTEN", "WINTERSACHEN",
    "BÜROBEDARF", "BASTELN", "SPIELZEUG", "VORRAT", "PUTZMITTEL", "WERKSTATT",
  ];
  const wallSizes = [
    { mm: 2.5, desc: "IKEA Samla / Dünnwand (2,5 mm)" },
    { mm: 3.4, desc: "Eurobox / Standardkiste (3,4 mm)" },
    { mm: 5.5, desc: "Regalbrett / Schublade (5,5 mm)" },
  ];
  for (let di = 0; di < drawerLabels.length; di++) {
    const dl = drawerLabels[di]!;
    for (let wi = 0; wi < wallSizes.length; wi++) {
      const ws = wallSizes[wi]!;
      const pal = orgPalettes[(di + wi) % orgPalettes.length]!;
      const p = clone(base);
      p.organizerFamily = "drawer_label_clip";
      p.clipWallThicknessMm = ws.mm;
      p.labelWidthMm = Math.max(54, Math.min(86, dl.length * 4.8 + 16));
      p.labelHeightMm = 22;
      p.labelText = dl;
      p.materials = { bodyHex: pal.body, labelHex: pal.label };
      entries.push({
        slug: `kisten-clip-${slugify(dl)}-${String(ws.mm).replace(".", "p")}mm`,
        templateId: `cat-org-dc-${di}-${wi}`,
        moduleId: ORGANIZER_MODULE_ID,
        moduleVersion: LIBRARY_MODULE_VERSION,
        title: `Kisten- & Schubladen-Clip „${dl}“ (${ws.desc})`,
        summary: `Aufsteckbarer U-Profil-Labelclip mit Klemmwulst für ${ws.desc} — ohne Kleben abnehmbar und sofort im Text anpassbar.`,
        useCase: "Eurobox, IKEA Samla, Kellerregal & Werkstatt-Schublade",
        category: cat,
        subcategory: "Schubladen- & Kisten-Clips",
        approximateDimensionsMm: `${Math.round(p.labelWidthMm)} × ${Math.round(ws.mm + 6)} × 22 mm`,
        license: "CC-BY-4.0",
        parameters: p as unknown as Record<string, unknown>,
        publishedAt: PUBLISHED_AT,
      });
    }
  }

  // Pill boxes: 1–4 times of day × 3 compartment sizes × 5 colours, day boxes, tablet splitter
  const pillColors = [["Petrol", "#0F766E"], ["Blau", "#1D4ED8"], ["Schiefer", "#334155"], ["Beere", "#BE123C"], ["Creme", "#F1ECE1"]] as const;
  const pillRowNames = ["einmal täglich", "morgens und abends", "morgens, mittags, abends", "morgens, mittags, abends, nachts"];
  const addPill = (id: string, title: string, summary: string, useCase: string, overrides: Partial<OrganizerParameters>, bodyHex: string) => {
    const p: OrganizerParameters = {
      ...clone(base), organizerFamily: "pill_box", materialId: "PETG", labelText: "", pillTimes: defaultPillTimes(overrides.pillRows ?? 1),
      ...overrides, materials: { bodyHex, labelHex: bodyHex === "#F1ECE1" ? "#1E293B" : "#F8FAFC" },
    };
    entries.push({
      slug: slugify(id), templateId: `cat-org-${slugify(id)}`, moduleId: ORGANIZER_MODULE_ID, moduleVersion: LIBRARY_MODULE_VERSION,
      title, summary, useCase, category: cat, subcategory: "Pillendosen & Teiler", approximateDimensionsMm: "140 × 90 × 18 mm",
      license: "CC-BY-4.0", parameters: p as unknown as Record<string, unknown>, publishedAt: "2026-12-18T00:00:00.000Z",
    });
  };
  for (const [color, hex] of pillColors) {
    for (let pillRows = 1; pillRows <= 4; pillRows++) {
      for (const [size, pillCellMm, pillDepthMm] of [["klein", 15, 12], ["mittel", 18, 14], ["groß", 21, 20]] as const) {
        addPill(`pillendose-${pillRows}x7-${size}-${color}`, `Pillendose ${pillRows} × 7 Tage ${size} ${color}`,
          `Mo bis So, ${pillRowNames[pillRows - 1]}. Jeder Tag hat einen Schiebedeckel, die Fächer sind ${pillCellMm} mm breit.`,
          "Tabletten und Vitamine für die Woche", { pillRows, pillCellMm, pillDepthMm }, hex);
      }
      addPill(`tagesboxen-${pillRows}-fach-${color}`, `Tagesboxen Mo–So mit ${pillRows === 1 ? "einem Fach" : `je ${pillRows} Fächern`} ${color}`,
        "Sieben einzelne Pillendosen. Unterwegs nimmst du nur den heutigen Tag mit.", "Unterwegs, Reise, Arbeit", { pillRows, pillLayout: "single" }, hex);
    }
    addPill(`pillenteiler-${color}`, `Pillenteiler für Trapezklingen ${color}`,
      "Teilt Tabletten mit einer gewöhnlichen Klinge aus dem Teppichmesser. Die Schneide sitzt tief im Oberteil.", "Tabletten halbieren, laut Beipackzettel teilbar",
      { organizerFamily: "pill_cutter", labelText: "TEILER" }, hex);
  }

  return entries;
}

/**
 * Builds and caches the complete 6,600+ real printable collection catalog (>= 500 per category across 11 categories).
 */
export function getParametricCatalogLibrary(): VirtualCatalogEntry[] {
  if (cachedLibrary) return cachedLibrary;
  cachedLibrary = [
    ...buildGadgets3dCatalog(),
    ...buildGamesCatalog(LIBRARY_MODULE_VERSION),
    ...buildKeychainCatalog(),
    ...buildDinSignsCatalog(),
    ...buildLabelsCatalog(),
    ...buildOrganizerCatalog(),
    ...buildSparePartsCatalog(),
    ...buildSwapTagsCatalog(),
    ...buildStampCraftCatalog(),
    ...buildGardenBaristaCatalog(),
    ...buildHingeBoxesCatalog(),
    ...buildBrickCatalog(),
    ...buildSportsClubsCatalog(),
  ];
  for (const entry of cachedLibrary) {
    ensureLegibleColors(entry);
    applyMeasuredSize(entry);
  }
  return cachedLibrary;
}
