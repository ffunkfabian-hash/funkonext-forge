import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MAX_SURPRISE_SEED, SURPRISE_CONTOURS, SURPRISE_PATTERNS, SURPRISE_SHAPES, normalizeTagLayers, readSurpriseOptions, readSurpriseSeed, tagCirclePath, tagSeriesFields,
  type GeometryPart, type GeometryRequest, type TagLayer,
} from "../packages/contracts/src/index.js";
import { PlatePacker, validate3mf, type FinishedPlate } from "../packages/geometry/src/index.js";
import {
  DEFAULT_TAG_PARAMS, executeKeychainTagGeometry, listKeychainDesigns, prepareTagSeries, previewGenericCsvBatch, surpriseTag,
} from "../packages/modules/labels/src/index.js";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";

const build = (parameters: object) =>
  executeKeychainTagGeometry({
    requestId: "t", revisionId: "t", purpose: "export", moduleId: "keychain-tags", moduleVersion: "1.2.0", qualityProfile: "standard", parameters: { ...DEFAULT_TAG_PARAMS, ...parameters },
  } as unknown as GeometryRequest);

describe("Überrasch mich", () => {
  it("ergibt mit derselben Nummer immer denselben Anhänger, auch wenn das Ergebnis festgehalten wird", async () => {
    for (const seed of [0, 1, 4711, MAX_SURPRISE_SEED]) {
      const first = await surpriseTag(seed);
      expect(await surpriseTag(seed)).toEqual(first);
      expect((await surpriseTag(seed, first.choices)).parameters).toEqual(first.parameters);
    }
    expect((await surpriseTag(1)).parameters).not.toEqual((await surpriseTag(2)).parameters);
  });

  it("ändert nur, was neu gewählt wird", async () => {
    const before = await surpriseTag(815);
    const palette = before.choices.palette === "carbon" ? "arctic" : "carbon";
    const after = await surpriseTag(815, { palette });
    expect(after.parameters.layers).toEqual(before.parameters.layers);
    expect(after.parameters.colors).not.toEqual(before.parameters.colors);
  });

  it("liefert für jede Grundform und jedes Muster einen druckbaren Anhänger ohne Meldung", async () => {
    const wrong: string[] = [];
    for (let i = 0; i < 96; i++) {
      const wish = { shape: SURPRISE_SHAPES[i % 32]![0], pattern: SURPRISE_PATTERNS[i % 9]![0], contour: SURPRISE_CONTOURS[(i >> 3) % 4]![0], holes: i % 7 };
      const made = await surpriseTag(i * 977, wish);
      const r = await build(made.parameters);
      expect(made.choices).toMatchObject({ shape: wish.shape, pattern: wish.pattern, contour: wish.contour });
      expect(normalizeTagLayers(made.parameters.layers)).toEqual(made.parameters.layers);
      if (r.issues.length || r.parts.length !== 3) wrong.push(`${JSON.stringify(wish)}: ${r.parts.length} Teile, ${r.issues.map((x) => x.code)}`);
      if (made.choices.holes < wish.holes && !made.notes.length) wrong.push(`${JSON.stringify(wish)}: fehlende Löcher ohne Hinweis`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("kennt dieselben Grundformen wie der Katalog und liest fremde Angaben vorsichtig", () => {
    const titles = new Map(listKeychainDesigns().map((d) => [d.formerId, d.title]));
    for (const [id, label] of SURPRISE_SHAPES) expect(titles.get(id)).toBe(`FORGE ${label}`);
    expect(readSurpriseOptions({ shape: "F-99", pattern: ["hex"], contour: "", holes: "7", eye: "__proto__" })).toEqual({});
    expect(readSurpriseOptions({ shape: "F-05", holes: "0" })).toEqual({ shape: "F-05", holes: 0 });
    expect([readSurpriseSeed("abc"), readSurpriseSeed(-5), readSurpriseSeed(1e12), readSurpriseSeed("12.4")]).toEqual([0, 0, MAX_SURPRISE_SEED, 12]);
  });
});

const layer = (id: string, op: TagLayer["op"], rest: Partial<TagLayer>): TagLayer => ({ id, name: id, op, w: 30, h: 8, x: 0, y: 0, angle: 0, depth: 0.8, ...rest });
const badge = (...layers: TagLayer[]) => ({ ...DEFAULT_TAG_PARAMS, family: "design" as const, layers: [layer("base", "add", { path: tagCirclePath(), w: 60, h: 34, role: "base" }), ...layers] }) as unknown as Record<string, unknown>;
const preview = (baseParameters: Record<string, unknown>, csvText: string) => previewGenericCsvBatch({ moduleId: "keychain-tags", baseParameters, csvText, format: "3mf" });

describe("Namensserie", () => {
  it("ersetzt ohne Platzhalter den ersten Text und den QR-Code", () => {
    const base = badge(layer("a", "relief", { text: "ALT", path: tagCirclePath() }), layer("b", "relief", { text: "bleibt" }), layer("q", "inset", { qr: "https://alt.example" }));
    const { rows } = preview(base, "Name;QR;Anzahl\nAnna;https://neu.example;3");
    const layers = rows[0]!.parameters.layers as TagLayer[];
    expect(rows[0]).toMatchObject({ status: "valid", quantity: 3, filename: "Anna_https_neu_example.3mf" });
    expect(layers.map((l) => l.text ?? l.qr)).toEqual([undefined, "Anna", "bleibt", "https://neu.example"]);
    // The old outlines would otherwise still be printed
    expect(layers[1]!.path).toBeUndefined();
  });

  it("füllt Platzhalter aus gleichnamigen Spalten und lässt leere Angaben weg", () => {
    const base = badge(layer("n", "relief", { text: "{name}" }), layer("t", "relief", { text: "{Team} Nr. {NUMMER}" }), layer("d", "relief", { text: "{Größe}" }));
    expect(tagSeriesFields(base).placeholders).toEqual(["name", "Team", "NUMMER", "Größe"]);
    const { rows } = preview(base, "Name;Nummer;Team;GRÖSSE\nAnna;7;Blau;M\nBen;8;Rot;");
    expect(rows.map((r) => r.status)).toEqual(["valid", "valid"]);
    const texts = (i: number) => (rows[i]!.parameters.layers as TagLayer[]).filter((l) => !l.hidden && l.text !== undefined).map((l) => l.text);
    expect(texts(0)).toEqual(["Anna", "Blau Nr. 7", "M"]);
    expect(texts(1)).toEqual(["Ben", "Rot Nr. 8"]);
  });

  it("erklärt, was an einer Zeile fehlt, statt etwas Falsches zu drucken", () => {
    const first = (base: Record<string, unknown>, csv: string) => preview(base, csv).rows[0]!.issues.filter((i) => i.severity === "blocker").map((i) => i.code);
    const named = badge(layer("n", "relief", { text: "X" }));
    expect(first(named, "Name\n\" \"\nBen")).toEqual([]);
    expect(first(named, "Name;Anzahl\n;1")).toEqual(["TAG.SERIES_TEXT_MISSING"]);
    expect(first(named, `Name\n${"A".repeat(41)}`)).toEqual(["TAG.SERIES_TEXT_TOO_LONG"]);
    expect(first(named, "Farbe\nrot")).toEqual(["TAG.SERIES_NO_FIELD"]);
    expect(first(badge(), "Name\nAnna")).toEqual(["TAG.SERIES_NO_FIELD"]);
    expect(first(badge(layer("n", "relief", { text: "{Team}" })), "Name\nAnna")).toContain("TAG.SERIES_COLUMN_MISSING");
    expect(first(named, "Name;Anzahl\nAnna;0")).toEqual(["CORE.CSV_QUANTITY_INVALID"]);
  });

  it("prüft 500 Zeilen eines aufwendigen Anhängers zügig", () => {
    const heavy = listKeychainDesigns().map((d) => d.parameters()).sort((a, b) => JSON.stringify(b.layers).length - JSON.stringify(a.layers).length)[0]!;
    const row = prepareTagSeries({ ...heavy, layers: [...heavy.layers, layer("n", "relief", { text: "{Name}" })] } as never);
    const started = Date.now();
    for (let i = 0; i < 500; i++) expect(row({ Name: `P${i}` }, { Name: "text" }).label).toBe(`P${i}`);
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

const block = (w: number, d: number, h = 3): GeometryPart[] => {
  const positions = new Float32Array([0, 0, 0, w, 0, 0, w, d, 0, 0, d, 0, 0, 0, h, w, 0, h, w, d, h, 0, d, h]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return [{
    partId: "block", nameKey: "block", role: "body", meshRef: "", colorHex: "#112233", transform: [], materialRegionIds: [], volumeMm3: w * d * h, manifold: true,
    boundsMm: { min: [0, 0, 0], max: [w, d, h], size: [w, d, h] }, mesh: { positions, indices, vertexCount: 8, triangleCount: 12 },
  } as unknown as GeometryPart];
};
/** Boxes on a plate as the slicer places them. */
const boxesOf = (bytes: Uint8Array, size: Record<string, [number, number]>) => {
  const xml = strFromU8(unzipSync(bytes)["3D/3dmodel.model"]!);
  return [...xml.matchAll(/<item objectid="(\d+)" transform="([^"]+)"/g)].map(([, id, t]) => {
    const m = t!.split(" ").map(Number);
    const at = ([x, y]: [number, number]) => [x * m[0]! + y * m[3]! + m[9]!, x * m[1]! + y * m[4]! + m[10]!];
    const [a, b] = [at([0, 0]), at(size[id!]!)];
    return { x0: Math.min(a[0]!, b[0]!), y0: Math.min(a[1]!, b[1]!), x1: Math.max(a[0]!, b[0]!), y1: Math.max(a[1]!, b[1]!) };
  });
};

describe("Druckplatten", () => {
  const bed = { nominalMm: [180, 180, 180], usableMm: [176, 176, 176] } as const;
  const meta = { title: "Serie", engineVersion: "1", inputDigest: "abc" };

  it("legt alles überlappungsfrei mit Abstand auf das Bett und beginnt bei Bedarf eine neue Platte", () => {
    const plates: FinishedPlate[] = [];
    const packer = new PlatePacker(bed, meta, (p) => plates.push(p));
    const [tag, long] = [block(60, 30), block(40, 170)];
    for (let i = 0; i < 12; i++) expect(packer.add(tag, `tag-${i}`)).toBe(true);
    expect(packer.add(long, "long")).toBe(true);
    packer.finish();
    packer.finish();
    expect(plates.map((p) => p.refs.length)).toEqual([10, 3]);
    expect(plates.flatMap((p) => p.refs)).toEqual([...Array.from({ length: 12 }, (_, i) => `tag-${i}`), "long"]);
    plates.forEach((plate, n) => {
      expect(validate3mf(plate.bytes)).toMatchObject({ valid: true, errors: [], buildItemCount: plate.refs.length, materialCount: 1 });
      const boxes = boxesOf(plate.bytes, { 2: [60, 30], 3: [40, 170] });
      for (const [i, a] of boxes.entries()) {
        expect(Math.min(a.x0, a.y0), `Platte ${n + 1}`).toBeGreaterThanOrEqual(2 - 1e-3);
        expect(Math.max(a.x1, a.y1), `Platte ${n + 1}`).toBeLessThanOrEqual(178 + 1e-3);
        for (const b of boxes.slice(i + 1)) expect(Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1)).toBeGreaterThanOrEqual(3 - 1e-3);
      }
    });
  });

  it("dreht, was nur quer passt, und lehnt zu Großes ab", () => {
    const plates: FinishedPlate[] = [];
    const packer = new PlatePacker({ nominalMm: [100, 250, 100], usableMm: [96, 246, 96] }, meta, (p) => plates.push(p));
    expect([packer.add(block(200, 50), "quer"), packer.add(block(300, 20), "lang"), packer.add(block(120, 120), "breit"), packer.add(block(20, 20, 99), "hoch")]).toEqual([true, false, false, false]);
    packer.finish();
    expect(plates[0]!.refs).toEqual(["quer"]);
    const [box] = boxesOf(plates[0]!.bytes, { 2: [200, 50] });
    expect([box!.x0, box!.y0, box!.x1, box!.y1].map((v) => Math.round(v))).toEqual([25, 25, 75, 225]);
  });
});

describe("Serie und Überraschung über die Schnittstelle", () => {
  let api: ApiAppResult;
  let cookies: Record<string, string>;
  let headers: Record<string, string>;
  const call = (method: "GET" | "POST", url: string, payload?: object) => api.app.inject({ method, url: `/api/v1${url}`, cookies, headers, payload });
  const create = async (parameters: object) => (await call("POST", "/projects", { title: "Anhänger", moduleId: "keychain-tags", parameters: { ...DEFAULT_TAG_PARAMS, ...parameters } })).json().projectId as string;

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
    const login = { email: "serie@example.test", password: "Password1234!" };
    const reg = await api.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...login, displayName: "Serie" } });
    await api.app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token: reg.json().devVerificationToken } });
    const res = await api.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: login });
    cookies = { fnx_session: res.cookies.find((c) => c.name === "fnx_session")!.value };
    headers = { "x-csrf-token": res.json().csrfToken };
  });
  afterAll(() => api.app.close());

  it("gibt Gästen denselben Zufallsanhänger wie der Rechenkern", async () => {
    const res = await api.app.inject({ method: "GET", url: "/api/v1/public/keychain-tags/surprise?seed=42&pattern=hex&holes=2&unsinn=1" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(JSON.parse(JSON.stringify(await surpriseTag(42, { pattern: "hex", holes: 2 }))));
  });

  it("baut aus einer Tabelle Einzelteile und Druckplatten, Kopien nur einmal", async () => {
    const id = await create({ word: { ...DEFAULT_TAG_PARAMS.word, text: "{Name}", heightMm: 10 } });
    const csvText = "Name;Anzahl\nAnna;3\nBen;1\n;1";
    const shown = (await call("POST", `/projects/${id}/csv-batch/preview`, { csvText, format: "3mf" })).json();
    expect(shown).toMatchObject({ validCount: 2, invalidCount: 1 });
    expect(shown.rows[0]).not.toHaveProperty("parameters");

    const run = await call("POST", `/projects/${id}/csv-batch/run`, { csvText, format: "3mf", title: "Verein", plates: true });
    expect(run.statusCode).toBe(201);
    const { batchId, succeededCount, manifest, invalidRowReports } = run.json();
    expect(succeededCount).toBe(4);
    expect(invalidRowReports).toHaveLength(1);
    expect(manifest.plates).toEqual([{ filename: "Druckplatte-01.3mf", itemIds: ["row-1-c1", "row-1-c2", "row-1-c3", "row-2"] }]);
    const files = unzipSync(new Uint8Array((await call("GET", `/batches/${batchId}/download`)).rawPayload));
    expect(Object.keys(files).sort()).toEqual(["Druckplatte-01.3mf", "batch-manifest.json", "items/Anna.3mf", "items/Ben.3mf"]);
    const plate = validate3mf(files["Druckplatte-01.3mf"]!);
    expect(plate).toMatchObject({ valid: true, buildItemCount: 4, materialCount: 3 });
    expect(plate.objectIds).toHaveLength(6);
  }, 60_000);

  it("lässt Serien ohne Druckplatten, wie sie waren", async () => {
    const id = await create({ word: { ...DEFAULT_TAG_PARAMS.word, heightMm: 10 } });
    const run = (await call("POST", `/projects/${id}/csv-batch/run`, { csvText: "Name;Anzahl\nAnna;2", format: "stl", plates: true })).json();
    const files = unzipSync(new Uint8Array((await call("GET", `/batches/${run.batchId}/download`)).rawPayload));
    expect(Object.keys(files).sort()).toEqual(["batch-manifest.json", "items/Anna_x1.stl", "items/Anna_x2.stl"]);
  }, 60_000);
});
