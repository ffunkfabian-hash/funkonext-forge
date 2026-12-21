import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import {
  CABINET_COLORS,
  CABINET_MODULES,
  CABINET_TEMPLATES,
  cabinetBed,
  cabinetBomCsv,
  cabinetClipProbe,
  cabinetInstructions,
  MAX_CABINET_PIECES,
  MIN_CABINET_BED_MM,
  cabinetKit,
  cabinetPieceCount,
  cabinetLift,
  cabinetPiecePlacement,
  cabinetPrintPositions,
  cabinetModuleProblem,
  checkCabinetPlan,
  layCabinetLiner,
  parseCabinetPlan,
  linerTiles,
  newCabinetItem,
  packCabinetPlates,
  piecesFor,
  readCabinetFile,
  writeCabinetFile,
  type CabinetPlan,
} from "@funkonext/contracts";

/** Schrank Forge: Planlogik, Dateiformat, Prüfungen, Kacheln und Druckplatten gegen die Abnahmeunterlagen 1.39–1.41. */
const fixture = (name: string) => readFileSync(new URL(`./fixtures/cabinet/${name}`, import.meta.url), "utf8");
const load = (name: string): CabinetPlan => {
  const read = readCabinetFile(fixture(name));
  if (!read.ok) throw new Error(read.error);
  return read.plan;
};
const csvRows = (csv: string) =>
  csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((line) => line.split(";").map((cell) => cell.replace(/^"|"$/g, "")));

describe("Schrank Forge: Dateiformat", () => {
  it("öffnet beide Archivpläne und die Pläne der Druckpakete", () => {
    const drawer = load("schublade-42.schrank.json");
    assert.equal(drawer.name, "Schublade 42");
    assert.deepEqual(drawer.room, { w: 460, d: 360, h: 105, clearance: 2, snap: 10 });
    assert.equal(drawer.printer, "universal-180", "„mini“ wird zum herstellerunabhängigen 180-mm-Profil");
    assert.equal(drawer.items.length, 8);
    assert.equal(drawer.nextId, 9);
    assert.deepEqual(drawer.items.map((it) => it.type), ["compartments", "bin", "tray", "channel", "tray", "cables", "compartments", "bottles"]);

    const office = load("buero-werkbank.schrank.json");
    assert.equal(office.name, "Büro & Werkbank");
    assert.equal(office.printer, "generic-256", "„a1“ wird zum 256-mm-Profil");
    assert.equal(office.items.at(-1)!.type, "label");
    assert.equal(office.items.at(-1)!.label, "BÜRO");

    const floor = load("mini-mit-boden.schrank.json");
    assert.equal(floor.groupSlots, true);
    assert.equal(floor.items.at(-1)!.type, "liner");
    assert.equal(load("clip-passprobe.schrank.json").items.filter((it) => it.type === "clip").length, 4);
  });

  it("schreibt dasselbe Format zurück, das sich wieder öffnen lässt", () => {
    const plan = load("schublade-42.schrank.json");
    const text = writeCabinetFile(plan);
    const raw = JSON.parse(text);
    assert.equal(raw.schema, 1);
    assert.deepEqual(Object.keys(raw), ["schema", "name", "room", "printer", "margin", "groupSlots", "items", "nextId"]);
    assert.deepEqual(Object.keys(raw.items[0]), ["id", "type", "name", "w", "d", "h", "x", "y", "turn", "slot", "wall", "cols", "rows", "hole", "label", "play"]);
    const again = readCabinetFile(text);
    assert.ok(again.ok);
    assert.deepEqual(again.plan, plan);
    // Die Felder der alten Datei bleiben Wert für Wert erhalten
    const original = JSON.parse(fixture("schublade-42.schrank.json"));
    assert.deepEqual(raw.items, original.items);
    assert.deepEqual(raw.room, original.room);
  });

  it("lehnt manipulierte und kaputte Dateien mit einem verständlichen Satz ab", () => {
    const good = JSON.parse(fixture("schublade-42.schrank.json"));
    const variant = (change: (raw: any) => void) => {
      const raw = structuredClone(good);
      change(raw);
      return readCabinetFile(JSON.stringify(raw));
    };
    const rejected = (result: ReturnType<typeof readCabinetFile>, pattern: RegExp) => {
      assert.equal(result.ok, false);
      if (!result.ok) assert.match(result.error, pattern);
    };
    rejected(readCabinetFile(fixture("schublade-42.schrank.json").replace('"schema": 1,', '"schema": 1, "__proto__": { "polluted": true },')), /unzulässige Schlüssel/);
    rejected(readCabinetFile(fixture("schublade-42.schrank.json").replace('"id": 1,', '"id": 1, "constructor": { "prototype": {} },')), /unzulässige Schlüssel/);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    rejected(readCabinetFile(fixture("schublade-42.schrank.json").replace('"w": 150', '"w": NaN')), /kein gültiges JSON/);
    rejected(variant((raw) => (raw.items[0].w = "NaN")), /keine Zahl/);
    rejected(variant((raw) => (raw.items[0].h = 1e308)), /zwischen/);
    rejected(variant((raw) => (raw.room.w = 1e9)), /zwischen/);
    rejected(variant((raw) => (raw.room.d = -5)), /zwischen/);
    rejected(variant((raw) => (raw.items[2].cols = 2.5)), /ganze Zahl/);
    rejected(variant((raw) => (raw.items[1].type = "rocket")), /unbekannter Modultyp/);
    rejected(variant((raw) => (raw.items[1].id = 1)), /doppelt/);
    rejected(variant((raw) => (raw.schema = 2)), /Unbekanntes Format/);
    rejected(variant((raw) => (raw.items = Array.from({ length: 61 }, (_, i) => ({ ...good.items[0], id: i + 1 })))), /höchstens 60/);
    rejected(variant((raw) => (raw.items[0].name = "x".repeat(200))), /länger als/);
    rejected(variant((raw) => (raw.room.clearance = 20) && (raw.room.w = 50)), /Randspiel|zwischen/);
    rejected(readCabinetFile("[]"), /keinen Schrankplan/);
    rejected(readCabinetFile(""), /leer/);
    rejected(readCabinetFile(`{${" ".repeat(300_000)}}`), /zu groß/);
    // Fehlende neuere Felder bekommen die Vorgabe ihres Typs, unbekannte Drucker die Vorgabe mit Hinweis
    const lean = variant((raw) => {
      delete raw.items[0].play;
      delete raw.items[0].label;
      raw.printer = "unbekannt-9000";
    });
    assert.ok(lean.ok);
    assert.equal(lean.plan.items[0]!.play, 0.4);
    assert.equal(lean.plan.printer, "universal-180");
    assert.equal(lean.notes.length, 1);
  });
});

describe("Schrank Forge: Obergrenzen gegen Überlast", () => {
  const mats = (n: number, printer: string, margin: number, size = 1996) => ({
    schema: 1, name: "Matten", room: { w: 2000, d: 2000, h: 100, clearance: 2, snap: 10 }, printer, margin, groupSlots: false,
    items: Array.from({ length: n }, (_, i) => newCabinetItem("liner", i + 1, { w: size, d: size, h: 3 })), nextId: n + 1,
  });

  it("verlangt ein nutzbares Druckbett von mindestens 100 × 100 mm", () => {
    assert.equal(MIN_CABINET_BED_MM, 100);
    const tiny = parseCabinetPlan(mats(1, "custom:80x80x80", 30));
    assert.equal(tiny.ok, false);
    if (!tiny.ok) assert.match(tiny.error, /Mit 30 mm Rand bleiben nur 20 × 20 mm nutzbar\. Nötig sind mindestens 100 × 100 mm/);
    assert.equal(parseCabinetPlan(mats(1, "custom:110x110x100", 5, 1000)).ok, true, "110-mm-Bett mit 5 mm Rand: genau 100 mm");
    assert.equal(parseCabinetPlan(mats(1, "custom:110x110x100", 6, 1000)).ok, false);
  });

  it("lehnt Schilder mit mehr als zwei übereinander gestapelten Akzenten ab", () => {
    const sign = (label: string) => ({
      schema: 1, name: "Schild", room: { w: 400, d: 300, h: 100, clearance: 2, snap: 10 }, printer: "universal-180", margin: 5, groupSlots: false,
      items: [newCabinetItem("label", 1, { label })], nextId: 2,
    });
    // 23 combining marks on one letter cut each other and nearly double the triangles the estimate expects
    const stacked = parseCabinetPlan(sign("M" + Array.from({ length: 23 }, (_, i) => String.fromCodePoint(0x300 + i)).join("")));
    assert.equal(stacked.ok, false);
    if (!stacked.ok) assert.match(stacked.error, /Höchstens zwei Akzente/);
    assert.equal(parseCabinetPlan(sign("M\u0300\u0301")).ok, true, "zwei Akzente sind erlaubt");
    assert.equal(parseCabinetPlan(sign("Ĝ\u0323 Ä ö ß")).ok, true);
  });

  it("behandelt Schilder nur aus unsichtbaren Zeichen wie leere Schilder", () => {
    for (const label of ["\uFE0F", " \uFE0F ", "\u200D", "\u0301", "\uFE0E\uFE0F", "\u{E0100}"]) {
      assert.equal(cabinetModuleProblem(newCabinetItem("label", 1, { label })), "Das Schild braucht einen Text.", JSON.stringify(label));
    }
    for (const label of ["A\uFE0F", "♥\uFE0F", "Ä"]) assert.equal(cabinetModuleProblem(newCabinetItem("label", 1, { label })), null, label);
  });

  it("lehnt Pläne mit mehr als 200 Druckteilen ab, Kacheln mitgezählt", () => {
    assert.equal(MAX_CABINET_PIECES, 200);
    const one = parseCabinetPlan(mats(1, "universal-180", 5));
    assert.ok(one.ok);
    if (one.ok) {
      assert.equal(cabinetPieceCount(one.plan), 144, "12 × 12 Kacheln auf 170 mm");
      assert.equal(cabinetKit(one.plan).pieces.length, 144);
    }
    const three = parseCabinetPlan(mats(3, "universal-180", 5));
    assert.equal(three.ok, false);
    if (!three.ok) assert.match(three.error, /ergäbe 432 Druckteile, erlaubt sind höchstens 200/);
    // Auch ein Plan, der nicht durch die Datei kam, nennt die Grenze und lässt die Matten aus dem Druck
    const raw = { ...one.ok ? one.plan : ({} as CabinetPlan), items: [...(one.ok ? one.plan.items : []), newCabinetItem("liner", 2, { w: 1996, d: 1996, h: 3 })], nextId: 3 };
    assert.ok(checkCabinetPlan(raw).some((p) => p.kind === "bed" && /288 Druckteile/.test(p.message)));
    assert.equal(cabinetKit(raw).pieces.length, 0);
    // Die Archivpläne zählen wie ihr Kit
    for (const name of ["schublade-42.schrank.json", "buero-werkbank.schrank.json", "mini-mit-boden.schrank.json", "clip-passprobe.schrank.json"]) {
      const plan = load(name);
      assert.equal(cabinetPieceCount(plan), cabinetKit(plan).pieces.length, name);
    }
    assert.equal(cabinetPieceCount(load("mini-mit-boden.schrank.json")), 21, "größter Archivplan");
  });
});

describe("Schrank Forge: Module und Vorlagen", () => {
  it("bietet zehn Modultypen und sechs Vorlagen wie das Original", () => {
    assert.deepEqual(
      CABINET_MODULES.map((m) => `${m.label} · ${m.summary}`),
      [
        "Schale · Offenes Fach", "Fächerbox · Variables Innenraster", "Griffbox · Abgesenkte Vorderseite",
        "Langschale · Für Besteck und Werkzeuge", "Rundhalter · Runde Mulden nach Maß", "Kabelkamm · Offene Führungen",
        "Trennsteg · Freistehend mit Fuß", "Bodenmatte · Wird bei Bedarf gekachelt", "Schild · Mit eigenem Text",
        "Verbindungsclip · Für zwei gleiche Schalenränder",
      ]
    );
    for (const m of CABINET_MODULES) assert.equal(cabinetModuleProblem(newCabinetItem(m.type, 1)), null, m.label);
    assert.deepEqual(
      CABINET_TEMPLATES.map((t) => [t.title, t.plan().items.length]),
      [["Alltag & Kleinteile", 8], ["Küche & Besteck", 7], ["Schreibtisch & Kabel", 6], ["Bad & Pflege", 5], ["Werkbank & Schrauben", 7], ["Leerer Schrank", 0]]
    );
    for (const t of CABINET_TEMPLATES) assert.deepEqual(checkCabinetPlan(t.plan()), [], t.title);
    // „Alltag & Kleinteile“ ist der Plan aus Abnahme 1.41
    const archived = load("schublade-42.schrank.json");
    assert.deepEqual(CABINET_TEMPLATES[0]!.plan().items, archived.items);
    assert.equal(CABINET_COLORS.length, 4);
  });

  it("findet Überlappung, Innenraum, Druckbett, Höhe, Auflage und fehlerhafte Module", () => {
    const plan = load("schublade-42.schrank.json");
    assert.deepEqual(checkCabinetPlan(plan), []);
    const kinds = (p: CabinetPlan) => checkCabinetPlan(p).map((x) => `${x.itemId}:${x.kind}`);

    // Das Teilpaket aus Abnahme 1.41: Kleinteile 171 mm breit überlappt den Vorrat
    const wide = structuredClone(plan);
    wide.items[0]!.w = 171;
    assert.deepEqual(kinds(wide), ["1:overlap", "2:overlap"]);
    assert.match(checkCabinetPlan(wide)[0]!.message, /Überlappt Vorrat · 2/);

    const outside = structuredClone(plan);
    outside.items[2]!.x = 380;
    assert.ok(kinds(outside).includes("3:bounds"));
    assert.match(checkCabinetPlan(outside).find((x) => x.kind === "bounds")!.message, /Ragt 24 mm über den Innenraum \(456 × 356 mm\)/);

    const tall = structuredClone(plan);
    tall.items[0]!.h = 120;
    assert.deepEqual(kinds(tall), ["1:height"]);
    assert.match(checkCabinetPlan(tall)[0]!.message, /lichte Schrankhöhe \(105 mm\)/);

    const huge = structuredClone(plan);
    huge.items = [newCabinetItem("tray", 1, { w: 200, d: 120 })];
    assert.deepEqual(kinds(huge), ["1:bed"]);
    assert.match(checkCabinetPlan(huge)[0]!.message, /170 × 170 mm nutzbar/);
    huge.printer = "generic-256";
    assert.deepEqual(kinds(huge), []);

    const broken = structuredClone(plan);
    broken.items[0]!.cols = 12;
    broken.items[0]!.wall = 6;
    assert.deepEqual(kinds(broken), ["1:module"]);

    // Bodenmatte: Gesamthöhe zählt die Matte mit, halb auf der Matte kippelt
    const floor = layCabinetLiner(plan);
    assert.deepEqual(checkCabinetPlan(floor), []);
    const raised = structuredClone(floor);
    raised.items[1]!.h = 103;
    assert.deepEqual(kinds(raised), ["2:height"]);
    assert.match(checkCabinetPlan(raised)[0]!.message, /3 mm Bodenmatte 106 mm hoch/);
    const partly = structuredClone(plan);
    partly.items.push(newCabinetItem("liner", 9, { w: 100, d: 100, h: 3, x: 0, y: 0 }));
    assert.ok(kinds(partly).includes("1:support"));
  });

  it("kachelt die Bodenmatte wie im Paket „mini-mit-boden“", () => {
    const plan = load("mini-mit-boden.schrank.json");
    assert.deepEqual(cabinetBed(plan), { name: "Alle gängigen Drucker (ab 180 × 180 mm)", nominal: [180, 180], w: 170, d: 170, h: 176 });
    const liner = plan.items.find((it) => it.type === "liner")!;
    const tiles = piecesFor(liner, plan);
    assert.equal(tiles.length, 12);
    assert.deepEqual(linerTiles(565, 355, { w: 170, d: 170 }).cols, 4);
    const original = csvRows(fixture("mini-mit-boden-stueckliste.csv"));
    const head = original[0]!;
    const col = (name: string) => head.indexOf(name);
    for (const tile of tiles) {
      const row = original.find((r) => r[col("Teil-ID")] === tile.pieceId)!;
      assert.ok(row, tile.pieceId);
      assert.equal(row[col("Modul")], tile.name);
      const mm = (v: number) => String(Number(v.toFixed(2))).replace(".", ",");
      assert.deepEqual(
        [mm(tile.w), mm(tile.d), mm(tile.h), mm(tile.x), mm(tile.y), String(tile.col), String(tile.row)],
        [row[col("Breite (mm)")], row[col("Tiefe (mm)")], row[col("Höhe (mm)")], row[col("Schrank X (mm)")], row[col("Schrank Y (mm)")], row[col("Kachelspalte")], row[col("Kachelreihe")]],
        tile.pieceId
      );
    }
    // Auf dem großen Druckbett reichen weniger Kacheln, und jede passt aufs Bett
    const big = { ...plan, printer: "generic-256" as const };
    const bigTiles = piecesFor(liner, big);
    assert.equal(bigTiles.length, 6);
    for (const t of bigTiles) assert.ok(t.w <= cabinetBed(big).w && t.d <= cabinetBed(big).d);
  });

  it("schreibt die Stückliste mit denselben Maßen und Positionen wie das Original", () => {
    const plan = load("mini-mit-boden.schrank.json");
    const ours = csvRows(cabinetBomCsv(plan));
    const original = csvRows(fixture("mini-mit-boden-stueckliste.csv"));
    assert.deepEqual(ours[0], ["Platte", "Modul", "Teil-ID", "Typ", "Farbe", "Farbname", "Breite (mm)", "Tiefe (mm)", "Höhe (mm)", "Schrank X (mm)", "Schrank Y (mm)", "Im Plan gedreht", "Kachelspalte", "Kachelreihe"]);
    assert.equal(ours.length, original.length);
    // Spalten ohne „Platte“: Die Platten verteilt die Übernahme selbst
    const key = (r: string[]) => r.slice(1).join("|");
    assert.deepEqual(ours.slice(1).map(key).sort(), original.slice(1).map(key).sort());
    assert.ok(cabinetBomCsv(plan).startsWith("\uFEFF"));
  });

  it("verteilt alle Teile ohne Überschneidung auf Druckplatten des gewählten Profils", () => {
    for (const plan of [load("schublade-42.schrank.json"), load("buero-werkbank.schrank.json"), layCabinetLiner(load("schublade-42.schrank.json")), load("mini-mit-boden.schrank.json")]) {
      const kit = cabinetKit(plan);
      const bed = cabinetBed(plan);
      const placed = kit.plates.flatMap((p) => p.placements.map((q) => q.pieceId));
      assert.deepEqual([...placed].sort(), kit.pieces.map((p) => p.pieceId).sort(), "jedes Teil genau einmal");
      for (const plate of kit.plates) {
        if (plan.groupSlots) {
          const slots = new Set(plate.placements.map((q) => kit.pieces.find((p) => p.pieceId === q.pieceId)!.slot));
          assert.equal(slots.size, 1, "nach Farbe getrennt");
        }
        for (const q of plate.placements) {
          const piece = kit.pieces.find((p) => p.pieceId === q.pieceId)!;
          assert.deepEqual(q.turned ? [q.w, q.d] : [q.d, q.w], q.turned ? [piece.d, piece.w] : [piece.d, piece.w]);
          assert.ok(q.x >= plan.margin - 1e-6 && q.y >= plan.margin - 1e-6, "Rand links/vorn");
          assert.ok(q.x + q.w <= bed.nominal[0] - plan.margin + 1e-6 && q.y + q.d <= bed.nominal[1] - plan.margin + 1e-6, "Rand rechts/hinten");
          for (const o of plate.placements) {
            if (o === q) continue;
            const apart = q.x + q.w + 3 - 1e-6 <= o.x || o.x + o.w + 3 - 1e-6 <= q.x || q.y + q.d + 3 - 1e-6 <= o.y || o.y + o.d + 3 - 1e-6 <= q.y;
            assert.ok(apart, `${q.pieceId} und ${o.pieceId} mit 3 mm Abstand`);
          }
        }
      }
    }
    // Wie im Original: das A1-Paket „Büro & Werkbank“ auf drei Platten
    assert.equal(cabinetKit(load("buero-werkbank.schrank.json")).plates.length, 3);
    // Ein Teil, das nicht aufs Bett passt, bleibt weg
    const plan = load("schublade-42.schrank.json");
    assert.deepEqual(packCabinetPlates([{ ...piecesFor(plan.items[0]!, plan)[0]!, w: 400 }], plan), []);
  });

  it("nennt fehlende Module in der Druckanleitung eines Teilpakets, ohne Herstellerbindung", () => {
    const plan = load("schublade-42.schrank.json");
    plan.items[0]!.w = 171;
    const kit = cabinetKit(plan);
    assert.deepEqual(kit.missing.map((m) => m.name), ["Kleinteile", "Vorrat"]);
    assert.equal(kit.pieces.length, 6);
    const text = cabinetInstructions(plan, kit, true);
    assert.match(text, /^TEILPAKET – Diese Module fehlen in den Druckdateien und der Stückliste:\r\n- 1 · Kleinteile: Überlappt Vorrat · 2\.\r\n- 2 · Vorrat/);
    assert.match(text, /Der Projektplan enthält weiterhin alle Module\./);
    assert.doesNotMatch(text, /Bambu|AMS|A1/);
    assert.match(text, /Farbe 1–4 den eigenen Filamenten zuordnen/);
    assert.doesNotMatch(cabinetInstructions(load("schublade-42.schrank.json")), /TEILPAKET/);
  });

  it("baut die Clip-Passprobe wie das Archivpaket", () => {
    const probe = cabinetClipProbe({ printer: "generic-256", margin: 5 }, 2.4);
    const archived = load("clip-passprobe.schrank.json");
    assert.deepEqual(probe.items, archived.items);
    assert.deepEqual(cabinetKit(probe).missing, []);
    const thick = cabinetClipProbe({ printer: "universal-180", margin: 5 }, 4);
    assert.deepEqual(cabinetKit(thick).missing, [], "auch für dickere Wände greift der Clip");
  });

  it("stellt Module in der 3D-Montage auf die Bodenmatte und holt sie für den Druck zurück", () => {
    const plan = layCabinetLiner(load("schublade-42.schrank.json"));
    const lift = cabinetLift(plan);
    assert.equal(lift.get(1), 3);
    assert.equal(lift.get(plan.items.at(-1)!.id), undefined);
    const piece = { ...piecesFor(plan.items[2]!, plan)[0]!, turn: true };
    const at = cabinetPiecePlacement(piece, 3);
    assert.deepEqual(at, { turned: true, x: piece.x + piece.d, y: -(piece.y + piece.w), z: 3 });
    // Ecke vorn links unten im Druck → im Schrank gedreht; zurück ergibt wieder den Ursprung
    const local = [0, 0, 0, piece.w, piece.d, 10];
    const placed = [at.x - local[1]!, at.y + local[0]!, local[2]! + 3, at.x - local[4]!, at.y + local[3]!, local[5]! + 3];
    assert.deepEqual(cabinetPrintPositions(placed, piece, 3).map((v) => Number(v.toFixed(9))), local);
  });
});
