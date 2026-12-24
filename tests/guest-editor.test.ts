import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createApiApp } from "../apps/api/src/app.js";
import {
  clearGuestDraft,
  clearGuestDraftMemory,
  clearPendingSave,
  interruptPendingSave,
  loadGuestDraft,
  peekReturnTarget,
  readPendingSave,
  rememberReturnTarget,
  saveGuestDraft,
  setPendingSave,
  takeReturnTarget,
} from "../apps/web/src/guest-draft.js";
import { readPath, resizeLabel, setLabelQr, setSparePartValue, sparePartFields } from "../apps/web/src/guest-parameters.js";
import {
  PRINTER_CHOICES,
  accountStateLabel,
  boxShapeLabel,
  categoryLabel,
  customPrinterProfileId,
  dimensionsText,
  evaluatePrintabilityG2,
  issueUserText,
  mmText,
  moduleLabel,
  parseCustomPrinter,
  partLabel,
  publicText,
  resolvePrinterProfileId,
} from "../packages/contracts/src/index.js";
import { describeNumberCorrection } from "../packages/ui/src/helpers.js";

class FakeStorage {
  private map = new Map<string, string>();
  constructor(private readonly broken = false) {}
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { if (this.broken) throw new Error("blocked"); return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { if (this.broken) throw new Error("quota"); this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const draft = (n: number) => ({ moduleId: "labels", moduleVersion: "1.0.0", parameters: { n } });

describe("Zwischenstand im freien Editor", () => {
  beforeEach(() => clearGuestDraftMemory());

  it("bleibt erhalten und verfällt nach 7 Tagen", () => {
    const s = new FakeStorage();
    saveGuestDraft("a", draft(1), s, 0);
    expect(loadGuestDraft("a", undefined, s, 6 * DAY)?.parameters).toEqual({ n: 1 });
    expect(loadGuestDraft("a", undefined, s, 8 * DAY)).toBeNull();
    expect(s.length).toBe(0);
  });

  it("gilt nicht für einen anderen Generatorstand und übersteht kaputte Einträge", () => {
    const s = new FakeStorage();
    saveGuestDraft("a", draft(1), s, 0);
    expect(loadGuestDraft("a", { moduleId: "labels", moduleVersion: "1.0.0" }, s, 1)).not.toBeNull();
    expect(loadGuestDraft("a", { moduleId: "labels", moduleVersion: "2.0.0" }, s, 1)).toBeNull();
    s.setItem("fnx-draft:guest:b", "{kaputt");
    expect(loadGuestDraft("b", undefined, s, 1)).toBeNull();
  });

  it("behält höchstens fünf Vorlagen, die ältesten fallen weg", () => {
    const s = new FakeStorage();
    for (let i = 0; i < 8; i++) saveGuestDraft(`v${i}`, draft(i), s, i);
    expect(s.length).toBe(5);
    expect(loadGuestDraft("v2", undefined, s, 10)).toBeNull();
    expect(loadGuestDraft("v7", undefined, s, 10)?.parameters).toEqual({ n: 7 });
  });

  it("geht auch bei gesperrtem Browser-Speicher nicht verloren, solange die Seite offen ist", () => {
    const s = new FakeStorage(true);
    saveGuestDraft("a", draft(3), s, 0);
    expect(loadGuestDraft("a", undefined, s, 1)?.parameters).toEqual({ n: 3 });
    clearGuestDraft("a", s);
    expect(loadGuestDraft("a", undefined, s, 1)).toBeNull();
  });

  it("speichert nach der Anmeldung nur im selben Tab ohne Rückfrage, und nur 30 Minuten lang", () => {
    const s = new FakeStorage();
    const tab = new FakeStorage();
    setPendingSave("a", "Kabelhalter", s, tab, 0);
    expect(readPendingSave(s, tab, HOUR / 4)).toEqual({ slug: "a", title: "Kabelhalter", sameVisit: true });
    expect(readPendingSave(s, new FakeStorage(), HOUR / 4)).toEqual({ slug: "a", title: "Kabelhalter", sameVisit: false });
    expect(readPendingSave(s, tab, HOUR)?.sameVisit).toBe(false);
    interruptPendingSave(tab);
    expect(readPendingSave(s, tab, HOUR / 4)?.sameVisit).toBe(false);
  });

  it("merkt sich die Seite vor der Anmeldung einmal, einen Tag lang und nur ohne Kontodaten", () => {
    const s = new FakeStorage();
    for (const path of ["/collections/a?anpassen=1", "/schrank", "/paracord?modus=frei"]) {
      rememberReturnTarget(path, s, 0);
      expect(peekReturnTarget(s, 23 * HOUR)).toBe(path);
      expect(takeReturnTarget(s, 23 * HOUR)).toBe(path);
      expect(takeReturnTarget(s, 23 * HOUR)).toBeNull();
    }
    rememberReturnTarget("/schrank", s, 0);
    expect(takeReturnTarget(s, 25 * HOUR)).toBeNull();
    for (const path of ["/app/projects/p?shareCode=FF-1", "//evil.example", "/collectionsx", "https://evil.example/schrank"]) {
      rememberReturnTarget("/schrank", s, 0);
      rememberReturnTarget(path, s, 0);
      expect(takeReturnTarget(s, 1), path).toBeNull();
    }
  });

  it("der Speicherwunsch verfällt nach 24 Stunden und ist nach dem Einlösen weg", () => {
    const s = new FakeStorage();
    const tab = new FakeStorage();
    setPendingSave("a", "", s, tab, 0);
    clearPendingSave(s, tab);
    expect(readPendingSave(s, tab, 1)).toBeNull();
    setPendingSave("a", "", s, tab, 0);
    expect(readPendingSave(s, tab, 25 * HOUR)).toBeNull();
    expect(s.length + tab.length).toBe(0);
  });
});

const label = () => ({
  outline: { kind: "rounded_rect", cornerRadiusMm: 3 },
  size: { widthMm: 80, heightMm: 40, thicknessMm: 3 },
  textBlocks: [{ id: "t", fontSizeMm: 10, minFontSizeMm: 4, frame: { xMm: 10, yMm: 5, widthMm: 60, heightMm: 20 } }],
  logoBlocks: [],
  qrBlocks: [{ payload: "https://a.de", payloadKind: "https_url", frame: { xMm: 0, yMm: 0, widthMm: 20, heightMm: 20 } }],
  mounting: { kind: "screw", holes: [{ xMm: -36, yMm: 0, diameterMm: 4 }] },
});

describe("Schild vergrößern", () => {
  it("Text und QR-Code wachsen mit, Löcher behalten ihren Randabstand", () => {
    const base = label();
    const next = resizeLabel(base, base, { widthMm: 160, heightMm: 80 });
    expect(next.textBlocks[0].fontSizeMm).toBe(20);
    expect(next.textBlocks[0].frame).toEqual({ xMm: 20, yMm: 10, widthMm: 120, heightMm: 40 });
    expect(next.qrBlocks[0].frame.widthMm).toBe(next.qrBlocks[0].frame.heightMm);
    expect(next.mounting.holes[0].xMm).toBe(-76); // weiterhin 4 mm vom Rand
    expect(base.size.widthMm).toBe(80);
  });

  it("hin und zurück ergibt wieder exakt die Vorlage", () => {
    const base = label();
    let p = resizeLabel(base, base, { widthMm: 137 });
    p = resizeLabel(p, base, { widthMm: 33 });
    p = resizeLabel(p, base, { widthMm: 80 });
    expect(p).toEqual(base);
  });

  it("runde Schilder bleiben rund, Sechsecke behalten ihr Seitenverhältnis", () => {
    const round = { ...label(), outline: { kind: "circle" }, size: { widthMm: 60, heightMm: 60, thicknessMm: 3 } };
    expect(resizeLabel(round, round, { widthMm: 90 }).size).toMatchObject({ widthMm: 90, heightMm: 90 });
    const hex = { ...label(), outline: { kind: "hexagon" }, size: { widthMm: 60, heightMm: 51.96, thicknessMm: 3 } };
    expect(resizeLabel(hex, hex, { widthMm: 100 }).size).toMatchObject({ widthMm: 100, heightMm: 86.6 });
  });

  it("QR-Inhalt: https-Adresse bleibt Link, anderes wird Text", () => {
    expect(setLabelQr(label(), 0, "https://forge.de/x").qrBlocks[0].payloadKind).toBe("https_url");
    expect(setLabelQr(label(), 0, "Lager 3").qrBlocks[0].payloadKind).toBe("text");
    expect(setLabelQr(label(), 0, "https://a b").qrBlocks[0].payloadKind).toBe("text");
  });
});

describe("Ersatzteil-Felder", () => {
  const cap = {
    family: "cap",
    interface: {
      source: { diameterMm: 12, availableLengthMm: 18 },
      engagementDepthMm: 18,
      fitDefinition: { matingRole: "female", axialClearanceMm: 0.5, clearance: { basis: "diametral", valueMm: 0.3 } },
    },
    body: { wallThicknessMm: 2 },
  };

  it("zeigt nur Felder, die es gibt, und jeder Pfad führt zu einer Zahl", () => {
    const fields = sparePartFields(cap);
    expect(fields.map((f) => f.label)).toEqual(["Durchmesser von Stab oder Welle", "Einstecktiefe", "Spiel im Durchmesser", "Wandstärke"]);
    for (const f of fields) expect(typeof readPath(cap, f.path)).toBe("number");
  });

  it("eine größere Einstecktiefe zieht die verfügbare Länge mit", () => {
    const next = setSparePartValue(cap, ["interface", "engagementDepthMm"], 30);
    expect(next.interface.engagementDepthMm).toBe(30);
    expect(next.interface.source.availableLengthMm).toBe(30.5);
    expect(cap.interface.source.availableLengthMm).toBe(18);
  });
});

describe("Anzeigenamen statt technischer Kennungen", () => {
  it("übersetzt Module, Formen, Kontostatus und Bauteile", () => {
    expect(moduleLabel("hinge-box")).toBe("Klappbox");
    expect(moduleLabel("unbekannt")).toBe("3D-Modell");
    expect(categoryLabel("Hinge Boxes (Klappboxen)")).toBe("Klappboxen");
    expect(boxShapeLabel("rounded_rect")).toBe("Klassisch");
    expect(accountStateLabel("active")).toBe("Aktiv");
    expect(partLabel({ nameKey: "parts.label.plate", role: "body" })).toBe("Schildplatte");
    expect(partLabel({ nameKey: "brick_color_1", role: "insert" })).toBe("Zweite Farbe");
    expect(partLabel({ nameKey: "Deckel (aufgeklappt)", role: "body" })).toBe("Deckel (aufgeklappt)");
  });

  it("schreibt Maße mit Komma und entfernt Kennungen aus Beschreibungen", () => {
    expect(dimensionsText("80 × 28 × 2.4 mm")).toBe("80 × 28 × 2,4 mm");
    expect(mmText(12.300000001)).toBe("12,3");
    expect(mmText(undefined)).toBe("–");
    expect(publicText("Mit Scharnier (fnx.conn.hinge-knuckle@1.0) fertig.")).toBe("Mit Scharnier fertig.");
  });

  it("nennt bei der Korrektur einer Zahl den Grund", () => {
    expect(describeNumberCorrection("500", 50, 20, 260, "mm")).toBe("500 mm ist zu groß, auf 260 mm gesetzt.");
    expect(describeNumberCorrection("1", 50, 20, 260, "mm")).toBe("1 mm ist zu klein, auf 20 mm gesetzt.");
    expect(describeNumberCorrection("50", 50, 20, 260, "mm")).toBeNull();
  });

  it("Ersatzteil-Befunde ohne eigenen Text bekommen einen verständlichen Satz", () => {
    const text = issueUserText({ code: "SPARE.NONPOSITIVE_WALL", messageKey: "errors.spare.nonpositiveWall" });
    expect(text).toContain("Wand");
    expect(text).not.toContain("errors.");
  });
});

describe("Anpassung eines Gasts als Projekt übernehmen", () => {
  async function member() {
    const { app, platform } = createApiApp();
    const email = "gast-editor@funkonext.test";
    const password = "GastEditor123!";
    const reg = await app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { email, password, displayName: "Gast" } });
    await app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token: reg.json().devVerificationToken } });
    const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
    const setCookie = login.headers["set-cookie"];
    const cookie = String(Array.isArray(setCookie) ? setCookie[0] : setCookie).split(";")[0]!;
    return { app, platform, headers: { cookie, "x-csrf-token": login.json().csrfToken as string } };
  }

  it("speichert die übergebenen Werte, ohne Werte die Vorlage, und lehnt Unsinn ab", async () => {
    const { app, platform, headers } = await member();
    const url = "/api/v1/projects/from-public/hinge-box-klassisch";
    const open = async (res: { json: () => any }) => {
      const project = (await app.inject({ method: "GET", url: `/api/v1/projects/${res.json().projectId}`, headers })).json().project;
      return project.revisions.find((r: any) => r.revisionId === project.currentRevisionId).parameters;
    };

    const plain = await app.inject({ method: "POST", url, headers });
    expect(plain.statusCode).toBe(201);
    const template = await open(plain);

    const custom = await app.inject({ method: "POST", url, headers, payload: { parameters: { ...template, widthMm: 71 } } });
    expect(custom.statusCode).toBe(201);
    expect(template.widthMm).not.toBe(71);
    expect((await open(custom)).widthMm).toBe(71);

    for (const parameters of [null, "x", [1]]) {
      expect((await app.inject({ method: "POST", url, headers, payload: { parameters } })).statusCode).toBe(400);
    }
    await app.close();
    platform.close();
  });

  it("der Prüfkörper steht nie vorne in der Liste", async () => {
    const { app, platform } = await member();
    for (const sort of ["recommended", "newest", "popular", "top"]) {
      const res = platform.catalog.queryPublicCollections({ page: 1, limit: 12, sort: sort as any });
      expect(res.items.map((i: any) => i.slug)).not.toContain("referenz-pruefkoerper-50x26");
    }
    await app.close();
    platform.close();
  });
});

describe("Druckerwahl unabhängig vom Hersteller", () => {
  const part = {
    partId: "p", nameKey: "p", role: "body" as const, meshRef: "m", colorHex: "#000000",
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], materialRegionIds: ["body"], volumeMm3: 1, manifold: true,
    boundsMm: { min: [0, 0, 0], max: [1, 1, 1], size: [1, 1, 1] }, mesh: { positions: [], indices: [], vertexCount: 3, triangleCount: 1 },
  } as any;
  const check = (printerId: any, size: [number, number, number]) => evaluatePrintabilityG2({ parts: [part], dimensionsMm: size, printerId });

  it("ohne Angabe gilt der kleinste gängige Bauraum, nicht ein bestimmtes Gerät", () => {
    expect(check(undefined, [170, 170, 20]).gate).toMatchObject({ printerProfileId: "universal-180", g2Printability: "passed" });
    expect(check("gibt-es-nicht", [200, 100, 20]).gate.g2Printability).toBe("failed");
    expect(check("__proto__", [200, 100, 20]).gate.printerProfileId).toBe("universal-180");
  });

  it("eigene Maße gelten für jeden Drucker, auch gedreht und in der Höhe", () => {
    const id = customPrinterProfileId(235, 400, 250);
    expect(id).toBe("custom:235x400x250");
    expect(check(id, [390, 230, 20]).gate.g2Printability).toBe("passed");
    expect(check(id, [397, 230, 20]).gate.g2Printability).toBe("failed");
    expect(check(id, [100, 100, 247]).gate.g2Printability).toBe("failed");
  });

  it("begrenzt eigene Maße und lehnt unsinnige Kennungen ab", () => {
    expect(customPrinterProfileId(5, 99999, Number.NaN)).toBe("custom:80x1000x180");
    for (const bad of ["custom:", "custom:10x10x10", "custom:200x200", "custom:200x200x200;x", "custom:9999x200x200", 42, null]) {
      expect(parseCustomPrinter(bad)).toBeNull();
      expect(resolvePrinterProfileId(bad)).toBe("universal-180");
    }
  });

  it("ältere Projekte behalten ihren Drucker, die Auswahl nennt ihn nicht mehr als eigenes Profil", () => {
    expect(resolvePrinterProfileId("bambu-p1s")).toBe("bambu-p1s");
    expect(PRINTER_CHOICES.map((c) => c.id)).not.toContain("bambu-p1s");
    expect(PRINTER_CHOICES[0]!.id).toBe("universal-180");
  });

  it("alle Generatoren mit Bauraumprüfung übernehmen die eigene Größe", async () => {
    const { app, platform } = createApiApp();
    const id = customPrinterProfileId(400, 400, 400);
    for (const moduleId of ["hinge-box", "stamp-craft", "brick-builder", "gadgets-3d", "din-signs", "organizer-systems", "tabletop-games"]) {
      const result = await platform.geometry.execute({
        revisionId: `test:${moduleId}`, purpose: "preview", moduleId, moduleVersion: "1.0.0", qualityProfile: "preview",
        parameters: { printerProfileId: id },
      });
      expect((result.metadata as any)?.qualityGates?.printerProfileId, moduleId).toBe(id);
    }
    await app.close();
    platform.close();
  });

  it("System-Profile gibt es für mehrere Hersteller, auch in bestehenden Datenbanken nur einmal", () => {
    const { platform } = createApiApp();
    const names = (platform.db.db.prepare("SELECT name FROM print_profiles WHERE is_system_preset = 1").all() as Array<{ name: string }>).map((r) => r.name);
    expect(names.some((n) => n.includes("Prusa"))).toBe(true);
    expect(names.some((n) => n.includes("Creality"))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
    platform.close();
  });
});

describe("Mitgelieferte Vorlagen in bestehenden Datenbanken", () => {
  it("übernimmt geänderte Texte und Werte, lässt vom Admin bearbeitete Einträge aber in Ruhe", async () => {
    const dir = mkdtempSync(join(tmpdir(), "forge-refresh-"));
    const options = { dbPath: join(dir, "db.sqlite"), storageDir: join(dir, "store") };
    try {
      const first = createApiApp(options);
      const db = first.platform.db.db;
      const old = JSON.stringify({ parameters: { printerProfileId: "bambu-a1-mini" } });
      db.prepare("UPDATE public_catalog_entries SET title = 'Alt', recipe_snapshot_json = ? WHERE slug IN ('hinge-box-klassisch','hinge-box-herz')").run(old);
      db.prepare("UPDATE public_catalog_entries SET status = 'withdrawn', updated_at = '2027-01-01T00:00:00.000Z' WHERE slug = 'hinge-box-herz'").run();
      await first.app.close();
      first.platform.close();

      const second = createApiApp(options);
      const row = (slug: string) =>
        second.platform.db.db.prepare("SELECT title, status, recipe_snapshot_json AS recipe FROM public_catalog_entries WHERE slug = ?").get(slug) as any;
      expect(row("hinge-box-klassisch").title).not.toBe("Alt");
      expect(JSON.parse(row("hinge-box-klassisch").recipe).parameters.printerProfileId).toBe("universal-180");
      expect(row("hinge-box-herz")).toMatchObject({ title: "Alt", status: "withdrawn", recipe: old });
      const left = second.platform.db.db.prepare("SELECT COUNT(*) n FROM public_catalog_entries WHERE recipe_snapshot_json LIKE '%bambu%'").get() as { n: number };
      expect(left.n).toBe(1);
      await second.app.close();
      second.platform.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it("Namen aus fremden Daten ergeben immer Text", () => {
  for (const key of ["constructor", "__proto__", "toString"]) {
    expect(moduleLabel(key)).toBe("3D-Modell");
    expect(boxShapeLabel(key)).toBe("Klappbox");
    expect(accountStateLabel(key)).toBe("Eingeschränkt");
    expect(typeof partLabel({ nameKey: key, role: key })).toBe("string");
  }
});
