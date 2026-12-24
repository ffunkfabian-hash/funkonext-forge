import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeTagPath, tagSeriesFields, type GeometryRequest, type TagLayer } from "../packages/contracts/src/index.js";
import { MAX_TRACED_POINTS, traceMask, tracePicture, traceSvg } from "../packages/geometry/src/index.js";
import { DEFAULT_TAG_PARAMS, executeKeychainTagGeometry, listKeychainDesigns, readForgeFile } from "../packages/modules/labels/src/index.js";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { pictureSize } from "../apps/web/src/picture-size.js";
import { memberHeaders } from "./member.js";

const build = (parameters: object) =>
  executeKeychainTagGeometry({
    requestId: "t", revisionId: "t", purpose: "export", moduleId: "keychain-tags", moduleVersion: "1.2.0", qualityProfile: "standard", parameters: { ...DEFAULT_TAG_PARAMS, ...parameters },
  } as unknown as GeometryRequest);

/** A design as the studio of the Keychain Forge saved it, made from one of the templates taken over from there. */
function oldDesign(title: string) {
  const design = listKeychainDesigns().find((d) => d.title === title)!;
  const p = design.parameters();
  return {
    design: p,
    document: {
      version: 1, name: p.name, thickness: p.thicknessMm, bevel: p.bevelMm, eyeClearance: p.eyeClearanceMm, colors: p.colors,
      layers: p.layers.map((l, i) => ({
        id: `l${i}`, name: l.name, op: l.op, loops: decodeTagPath(l.path!), w: l.w, h: l.h, x: l.x, y: l.y, angle: l.angle, depth: l.depth,
        ...(l.role ? { role: l.role } : {}), ...(l.material !== undefined ? { material: l.material } : {}), ...(l.color ? { color: l.color } : {}),
      })),
    },
  };
}
const file = (kind: string, payload: object, title = "Mein Anhänger") => JSON.stringify({ format: "keychain-forge", formatVersion: 1, kind, title, unit: "mm", assets: "forge-1.44", payload });
const shape = (l: TagLayer) => [l.op, l.path, l.w, l.h, l.x, l.y, l.angle, l.depth, l.role ?? null, l.material ?? null, l.color ?? null];

describe("Projektdateien der Keychain Forge", () => {
  it("öffnet Studio-Entwürfe Ebene für Ebene wie die übernommenen Vorlagen, auch im ältesten Format", async () => {
    for (const title of ["Dreisteg Graphit", "Vierpunkt Nachtblau"]) {
      const { design, document } = oldDesign(title);
      for (const raw of [file("studio", { document, mode: "editor" }), JSON.stringify(document)]) {
        const made = await readForgeFile(raw);
        expect(made).toMatchObject({ moduleId: "keychain-tags", notes: [] });
        const layers = (made.parameters as any).layers as TagLayer[];
        expect(layers.map(shape)).toEqual(design.layers.map(shape));
        expect(made.parameters).toMatchObject({ family: "design", thicknessMm: design.thicknessMm, colors: design.colors });
      }
    }
  });

  it("legt Farbflächen und erhabene QR-Muster als eigene Ebenen darüber", async () => {
    const { document } = oldDesign("Dreisteg Graphit");
    const square: Array<[number, number]> = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
    const qr = {
      id: "qr", name: "QR-Code", op: "inset", loops: [[[-1, -1], [1, -1], [1, 1], [-1, 1]]], w: 12, h: 12, x: 8, y: 0, angle: 0, depth: 0.6,
      color: "#FFFFFF", qrHeight: 0.4, qrSize: 21, faceColors: [{ color: "#15232d", loops: [square] }],
    };
    const at = (cx: number, size: number) => [square.map(([x, y]) => [cx + x * size, y * size])];
    // Two red areas side by side, a red one inside the right one, a green one in the middle
    const coloured = { ...document.layers[2], id: "farbe", faceColors: [
      { color: "#ff0000", loops: at(-0.5, 0.6) }, { color: "#FF0000", loops: at(0.5, 0.6) }, { color: "#ff0000", loops: at(0.5, 0.2) }, { color: "#00ff00", loops: at(0, 0.4) },
    ] };
    const made = await readForgeFile(file("studio", { document: { ...document, layers: [...document.layers.slice(0, 2), coloured, qr] } }));
    const layers = (made.parameters as any).layers as TagLayer[];
    expect(layers.map((l) => [l.op, l.color ?? null, l.depth])).toEqual([
      ["add", null, 0.8], ["cut", null, 0.8], ["relief", null, 1.35], ["relief", "#FF0000", 1.35], ["relief", "#FF0000", 1.35], ["relief", "#00FF00", 1.35],
      ["inset", "#FFFFFF", 0.6], ["inset", "#15232D", 0.6], ["relief", "#15232D", 0.4],
    ]);
    // Equal colours side by side share one layer; one inside the other would become a hole there
    expect([3, 4].map((i) => decodeTagPath(layers[i]!.path!).length)).toEqual([2, 1]);
    const parts = (await build(made.parameters)).parts.map((p) => p.colorHex);
    expect(parts).toEqual(expect.arrayContaining(["#FF0000", "#00FF00", "#FFFFFF", "#15232D"]));
  });

  it("füllt Buchstaben wie das alte Studio, auch wenn sie sich überlappen", async () => {
    const { document } = oldDesign("Dreisteg Graphit");
    const square = (cx: number): Array<[number, number]> => [[cx - 0.2, -0.5], [cx + 0.2, -0.5], [cx + 0.2, 0.5], [cx - 0.2, 0.5]];
    const ring = (cx: number): Array<Array<[number, number]>> => [square(cx), square(cx).map(([x, y]) => [cx + (x - cx) / 2, y / 2] as [number, number]).reverse()];
    // An O, a glyph of two overlapping strokes, a stroke that overlaps it and a second O
    const word = { ...document.layers[2], id: "wort", op: "relief", combine: "union", loops: [...ring(-0.6), square(0), square(0.15), square(0.3), ...ring(0.75)], glyphStarts: [0, 2, 4, 5] };
    const layers = ((await readForgeFile(file("studio", { document: { ...document, layers: [...document.layers.slice(0, 2), word] } }))).parameters as any).layers.slice(2) as TagLayer[];
    // Filled by winding and joined, as in the old studio: no hole where strokes overlap, the counters of the Os stay
    expect(layers).toHaveLength(1);
    expect(layers[0]).not.toHaveProperty("merge");
    const loops = decodeTagPath(layers[0]!.path!);
    expect(loops).toHaveLength(5);
    const xs = loops.map((l) => [Math.min(...l.map((p) => p[0])), Math.max(...l.map((p) => p[0]))].map((v) => Math.round(v * 100) / 100));
    expect(xs).toEqual(expect.arrayContaining([[-0.2, 0.5], [-0.8, -0.4], [-0.7, -0.5], [0.55, 0.95], [0.65, 0.85]]));
    const built = await build({ ...oldDesign("Dreisteg Graphit").design, layers: [...oldDesign("Dreisteg Graphit").design.layers.slice(0, 2), ...layers] });
    expect(built.issues.filter((i) => i.severity === "blocker")).toEqual([]);
    const knot = { ...word, loops: [Array.from({ length: 400 }, (_, i): [number, number] => [Math.cos(i * 2.39), Math.sin(i * 2.39)])], glyphStarts: [0] };
    await expect(readForgeFile(file("studio", { document: { ...document, layers: [...document.layers.slice(0, 2), knot] } }))).rejects.toThrow("zu oft");
    // All texts of a file share one budget: too many points are refused at once, and a few layers each just under the
    // limit of one drawing fail on their share of the search for crossings
    const zigzag = [...Array.from({ length: 4800 }, (_, i): [number, number] => [i % 2 ? 1.9 : -1.9, +(-1.9 + (3.8 * i) / 4800).toFixed(3)]), [-1.95, 1.9], [-1.95, -1.9]] as Array<[number, number]>;
    const many = Array.from({ length: 48 }, (_, i) => ({ ...word, id: `zz${i}`, loops: [zigzag], glyphStarts: [0] }));
    const started = Date.now();
    await expect(readForgeFile(file("studio", { document: { ...document, layers: [document.layers[0], ...many] } }))).rejects.toThrow("mehr als 24000 Punkte");
    const four = Array.from({ length: 4 }, (_, i) => ({ ...word, id: `zz${i}`, loops: [zigzag], glyphStarts: [0] }));
    await expect(readForgeFile(file("studio", { document: { ...document, layers: [document.layers[0], ...four] } }))).rejects.toThrow("zu oft");
    expect(Date.now() - started).toBeLessThan(3000);
    const bad = { ...word, glyphStarts: [0, 4, 3] };
    await expect(readForgeFile(file("studio", { document: { ...document, layers: [...document.layers.slice(0, 2), bad] } }))).rejects.toThrow("Zuordnung der Buchstaben");
  });

  it("dünnt sehr große Entwürfe aus, ohne kleine Formen zu verbiegen", async () => {
    const { document } = oldDesign("Dreisteg Graphit");
    const circle = (n: number, r = 0.9) => Array.from({ length: n }, (_, i): [number, number] => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
    const squares = Array.from({ length: 200 }, (_, i): Array<[number, number]> => {
      const [x, y] = [-0.9 + (i % 20) * 0.09, -0.9 + Math.floor(i / 20) * 0.09];
      return [[x, y], [x + 0.05, y], [x + 0.05, y + 0.05], [x, y + 0.05]];
    });
    for (const big of [5, 6]) {
      const extra = Array.from({ length: big }, (_, i) => ({ ...document.layers[2], id: `gross${i}`, loops: [circle(7000, 0.9 - i * 0.1)] }));
      const raw = file("studio", { document: { ...document, layers: [...document.layers, { ...document.layers[2], id: "qr", op: "inset", loops: squares }, ...extra] } });
      const made = await readForgeFile(raw);
      const layers = (made.parameters as any).layers as TagLayer[];
      expect(layers).toHaveLength(document.layers.length + 1 + big);
      expect(layers.reduce((n, l) => n + decodeTagPath(l.path!).flat().length, 0)).toBeLessThanOrEqual(24_000);
      expect(decodeTagPath(layers[document.layers.length]!.path!).every((l) => l.length === 4)).toBe(true);
      expect(made.notes).toEqual([expect.stringContaining("gröber")]);
    }
    // Many areas of one colour are spread over several layers
    const faces = Array.from({ length: 600 }, (_, i) => ({ color: "#ff0000", loops: [circle(100, 0.01).map(([x, y]) => [x - 0.9 + (i % 30) * 0.06, y - 0.9 + Math.floor(i / 30) * 0.09])] }));
    const painted = await readForgeFile(file("studio", { document: { ...document, layers: [...document.layers.slice(0, 2), { ...document.layers[2], faceColors: faces }] } }));
    const red = ((painted.parameters as any).layers as TagLayer[]).filter((l) => l.color === "#FF0000");
    expect(red.length).toBeGreaterThan(1);
    expect(red.reduce((n, l) => n + decodeTagPath(l.path!).length, 0)).toBe(600);
  });

  it("nennt, was es so nicht mehr gibt", async () => {
    const { document } = oldDesign("Dreisteg Graphit");
    const layers = [...document.layers, { ...document.layers[1], id: "lasche", mountKind: "ring", op: "cut" }];
    const made = await readForgeFile(file("studio", { document: { ...document, layers, edgeTreatments: [{ kind: "round", size: 1, layer: "l0", index: 2 }], sculpted3d: { kind: "heart" } } }));
    expect(made.notes).toEqual([
      expect.stringContaining("Befestigungen"), expect.stringContaining("Kanten"), expect.stringContaining("3D-Körper"),
    ]);
  });

  it("öffnet FORGE-Formen, Einkaufschips und Namensserien", async () => {
    const classic = await readForgeFile(file("classic", { settings: { model: "F-01", mode: "collection", length: 58, width: 33, thickness: 5.2, relief: 0.8, colors: ["#888D90", "#363B40", "#ED792A"] } }));
    const vector = listKeychainDesigns().find((d) => d.formerId === "F-01")!.parameters();
    expect(((classic.parameters as any).layers as TagLayer[]).map(shape)).toEqual(vector.layers.map(shape));
    // Length and width apart, the hole in its own size
    const sized = ((await readForgeFile(file("classic", { settings: { model: "F-01", length: 45, width: 25, hole: 7, holeWidth: 9, thickness: 5.2 } }))).parameters as any).layers as TagLayer[];
    const [body, bore, field] = [sized[0]!, sized[1]!, sized[2]!];
    expect([body.w, body.h]).toEqual([45, 25]);
    expect([bore.role, +bore.w.toFixed(2), +bore.h.toFixed(2), +bore.x.toFixed(2)]).toEqual(["bore", 7, 9, +((vector.layers[1]!.x * 45) / 58).toFixed(2)]);
    expect(+field.h.toFixed(3)).toBe(+((vector.layers[2]!.h * 25) / 33).toFixed(3));
    expect((await readForgeFile(file("classic", { settings: { model: "F-01", length: 58, holeShape: "slot", eyeFlare: 3, thickness: 5.2 } }))).notes).toEqual([expect.stringContaining("Langloch"), expect.stringContaining("Verbreiterung")]);
    expect((await readForgeFile(file("classic", { settings: { model: "F-07", mode: "seed", seed: 4711, length: 62, width: 30, thickness: 5.2 } }))).notes).toEqual([expect.stringContaining("Überrasch mich")]);

    const token = await readForgeFile(file("token", { settings: { diameter: 25.75, thickness: 2.2, eye: 5.9, eyeLength: 7, lateral: 0.33, vertical: 0.4, grip: "firm", holderColor: "#2b3b40", chipColor: "#f56673", initials: "AB", motifId: "EC-03" } }));
    expect(token).toMatchObject({
      moduleId: "gadgets-3d",
      parameters: { gadgetFamily: "coin_slide", coinDiameterMm: 25.75, coinThicknessMm: 2.2, ringMm: 5.9, ringLengthMm: 7, slideGrip: "firm", monogramText: "AB", iconId: "heart", materials: { bodyHex: "#F56673", holderHex: "#2B3B40" } },
    });

    const fields = { names: "Anna;;2\nBen", pattern: "", template: "capsule", font: "dmsans", bold: true, format: "3mf", baseColor: "#223344", textColor: "#ffeedd", width: 60, height: 30, thickness: 3.6, letterHeight: 11, module: 1, bedWidth: 256, bedHeight: 256 };
    const series = await readForgeFile(file("series", { fields }));
    // As before, rows without a number are counted
    expect(series).toMatchObject({ seriesCsv: "Name;QR;Anzahl;Nummer;Team;Datum\nAnna;;2;1;;\nBen;;;2;;", parameters: { family: "word", word: { text: "Anna", fontId: "font-dm-sans", base: "capsule", heightMm: 11 } } });
    const quoted = await readForgeFile(file("series", { fields: { ...fields, names: 'Name;Team\n"Müller; Anna";Blau', pattern: "Team {team}: {name}" } }));
    expect(quoted).toMatchObject({ seriesCsv: 'Name;QR;Anzahl;Nummer;Team;Datum\n"Müller; Anna";;;1;Blau;', parameters: { word: { text: "Team {Team}: {Name}" } } });
    // Numbers count lines, empty ones included, as before
    expect((await readForgeFile(file("series", { fields: { ...fields, names: "Name\nAnna\n\nBen" } }))).seriesCsv).toBe("Name;QR;Anzahl;Nummer;Team;Datum\nAnna;;;1;;\nBen;;;3;;");
    await expect(readForgeFile(file("series", { fields: { ...fields, names: 'Name;Farbe\nAnna;rot' } }))).rejects.toThrow("Spalten Name, QR");
    expect(((await readForgeFile(file("series", { fields: { ...fields, bold: false } }))).parameters as any).word.fontId).toBe("font-dm-sans-regular");
    expect((await readForgeFile(file("series", { fields: { ...fields, font: "forge-contrast" } }))).notes).toEqual(expect.arrayContaining([expect.stringContaining("DejaVu Sans")]));
    const { document } = oldDesign("Dreisteg Graphit");
    // The names go into a text right of the eye, as the old series wrote them onto the template
    // Texts of the template give way to the names, as in the old series
    const withText = { ...document, layers: [...document.layers, { ...document.layers[2], id: "alt", name: "Alter Text", role: "text" }] };
    const onTemplate = (await readForgeFile(file("series", { fields: { ...fields, template: "current" }, template: withText }))).parameters as any;
    expect(onTemplate.layers.map((l: TagLayer) => l.name)).not.toContain("Alter Text");
    // The label sits at 62 % of the body, measured on its outline as placed, also when the body is turned
    const turned = { ...document, layers: [{ ...document.layers[0], angle: 90 }, ...document.layers.slice(1)] };
    const label = ((await readForgeFile(file("series", { fields: { ...fields, template: "current" }, template: turned }))).parameters as any).layers.at(-1) as TagLayer;
    const turnedBody = document.layers[0]!;
    expect(+label.x.toFixed(2)).toBe(+(turnedBody.x - turnedBody.h / 2 + turnedBody.h * 0.62).toFixed(2));
    expect(onTemplate.layers).toHaveLength(document.layers.length + 1);
    expect(onTemplate.family).toBe("design");
    expect(tagSeriesFields(onTemplate).texts).toEqual(["Anna"]);
    expect(onTemplate.layers.at(-1)).toMatchObject({ name: "Serienbeschriftung", op: "relief", text: "Anna", material: 2, depth: 0.64 });
    expect((await build(onTemplate)).issues.filter((i) => i.severity === "blocker")).toEqual([]);
  });

  it("lehnt kaputte und fremde Dateien mit verständlicher Meldung ab", async () => {
    const { document } = oldDesign("Dreisteg Graphit");
    const bad = (raw: string) => expect(readForgeFile(raw)).rejects;
    await bad("{kein json").toThrow("kein gültiges JSON");
    await bad(JSON.stringify({ format: "funkonext" })).toThrow("keine Projektdatei der Keychain Forge");
    await bad(JSON.stringify({ format: "keychain-forge", formatVersion: 2 })).toThrow("Version");
    await bad(file("spiel", {})).toThrow("Art von Projekt");
    await bad(file("studio", { document: { ...document, layers: Array(51).fill(document.layers[0]) } })).toThrow("50 Ebenen");
    await bad(file("studio", { document: { ...document, layers: [{ ...document.layers[0], loops: [[[0, 0], [1, 1], [5, 0]]] }] } })).toThrow("„Grundkörper“ hat keine gültigen Umrisse");
    await bad(file("studio", { document: { ...document, layers: [{ ...document.layers[0], op: "eval" }] } })).toThrow("unbekannte Wirkung");
    await bad(file("studio", { document: { ...document, layers: [document.layers[1]] } })).toThrow("keinen Grundkörper");
    await bad(file("studio", { document: { ...document, layers: [{ ...document.layers[0], loops: [Array.from({ length: 8001 }, (_, i) => [Math.cos(i), Math.sin(i)])] }] } })).toThrow("8000 Punkte");
    await bad(" ".repeat(5_000_001)).toThrow("5 MB");
    await bad(file("token", { settings: { diameter: 99 } })).toThrow("Maße des Einkaufschips");
    // Keys that would reach the prototype are ignored
    const polluted = file("studio", { document }).replace('"version":1', '"__proto__":{"polluted":true},"version":1');
    await readForgeFile(polluted);
    expect(({} as any).polluted).toBeUndefined();
  });
});

describe("Bilder und SVG nachzeichnen", () => {
  const bitsOf = (on: (x: number, y: number) => boolean, w: number, h: number) => {
    const bits = new Uint8Array(Math.ceil((w * h) / 8));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) bits[(y * w + x) >> 3]! |= 1 << (7 - ((y * w + x) & 7));
    return bits;
  };

  it("zeichnet Außen- und Innenkanten nach, ohne dass sich Umrisse an Ecken kreuzen", () => {
    // Two squares that touch at one corner
    const mask = new Uint8Array(16).map((_, i) => ([0, 1, 4, 5, 10, 11, 14, 15].includes(i) ? 1 : 0));
    expect(traceMask(mask, 4, 4).map((l) => l.length)).toEqual([4, 4]);
    const ring = tracePicture(bitsOf((x, y) => Math.abs(Math.hypot(x - 40, y - 30) - 20) < 8, 80, 60), 80, 60);
    expect(ring).toMatchObject({ ratio: 1, loops: [expect.any(Array), expect.any(Array)] });
  });

  it("begrenzt Punkte, Bildgröße und Aufwand", () => {
    const noise = tracePicture(bitsOf((x, y) => ((x * 7919 + y * 104729) % 13) < 6, 320, 320), 320, 320);
    expect("loops" in noise && noise.loops.flat().length).toBeLessThanOrEqual(MAX_TRACED_POINTS);
    expect(tracePicture(new Uint8Array(12_801), 321, 320)).toEqual({ error: expect.stringContaining("320") });
    expect(tracePicture(new Uint8Array(10), 80, 80)).toEqual({ error: "Die Bilddaten sind unvollständig." });
    expect(tracePicture(new Uint8Array(800), 80, 80)).toEqual({ error: expect.stringContaining("keine Form") });
  });

  it("liest die Bildgröße aus dem Dateikopf, bevor ein Bild entpackt wird", () => {
    // A PNG of 100 000 × 70 000 pixels announces itself in its first bytes
    const png = new Uint8Array(40);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 1, 0x86, 0xa0, 0, 1, 0x11, 0x70]);
    expect(pictureSize(png)).toEqual([100_000, 70_000]);
    const gif = new Uint8Array(40);
    gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 123, 0, 45, 0]);
    expect(pictureSize(gif)).toEqual([123, 45]);
    const jpeg = new Uint8Array(40);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 45, 0, 123]);
    expect(pictureSize(jpeg)).toEqual([123, 45]);
    expect(pictureSize(new Uint8Array(40).fill(7))).toBeNull();
  });

  it("liest von SVG-Dateien nur die Formen", async () => {
    const frame = await traceSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path fill-rule="evenodd" d="M0 0H100V50H0Z M20 10H80V40H20Z"/></svg>');
    expect(frame).toMatchObject({ ratio: 2, loops: [expect.any(Array), expect.any(Array)] });
    expect(await traceSvg('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onload="x()" width="5" height="5"/></svg>')).toEqual({ error: expect.stringContaining("Skripte") });
    expect(await traceSvg("x".repeat(2_000_001))).toEqual({ error: expect.stringContaining("2 MB") });
  });
});

describe("Öffnen und Nachzeichnen über die Schnittstelle", () => {
  let api: ApiAppResult;
  let cookies: Record<string, string>;
  let headers: Record<string, string>;
  const call = (method: "GET" | "POST", url: string, payload?: object) => api.app.inject({ method, url: `/api/v1${url}`, cookies, headers, payload });

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
    const login = { email: "altdatei@example.test", password: "Password1234!" };
    const reg = await api.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...login, displayName: "Alt" } });
    await api.app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token: reg.json().devVerificationToken } });
    const res = await api.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: login });
    cookies = { fnx_session: res.cookies.find((c) => c.name === "fnx_session")!.value };
    headers = { "x-csrf-token": res.json().csrfToken };
  });
  afterAll(() => api.app.close());

  it("legt aus einer Projektdatei ein Projekt an und gibt die Namen einer Serie mit", async () => {
    const { document } = oldDesign("Dreisteg Graphit");
    const res = await call("POST", "/projects/import-keychain-forge", { text: file("studio", { document }, "Mein Dreisteg") });
    expect(res.statusCode).toBe(201);
    const { projectId, notes } = res.json();
    expect(notes).toEqual([]);
    const project = (await call("GET", `/projects/${projectId}`)).json().project;
    expect(project).toMatchObject({ title: "Mein Dreisteg", moduleId: "keychain-tags" });

    const fields = { names: "Name;Anzahl\nAnna;2", template: "rounded", font: "inter", baseColor: "#223344", textColor: "#FFEEDD", thickness: 3.6, letterHeight: 11 };
    expect((await call("POST", "/projects/import-keychain-forge", { text: file("series", { fields }) })).json()).toMatchObject({ seriesCsv: "Name;QR;Anzahl;Nummer;Team;Datum\nAnna;;2;1;;" });
    const broken = await call("POST", "/projects/import-keychain-forge", { text: "{}" });
    expect(broken.statusCode).toBe(422);
    expect(broken.json()).toMatchObject({ code: "PROJECT.FORGE_FILE_INVALID", message: "Das ist keine Projektdatei der Keychain Forge." });
    // Texts are checked as in any new project
    const rude = await call("POST", "/projects/import-keychain-forge", { text: file("studio", { document }, "Heil Hitler") });
    expect(rude.statusCode).toBeGreaterThanOrEqual(400);
    // Guests are turned away before anything is read
    const started = Date.now();
    const guest = await api.app.inject({ method: "POST", url: "/api/v1/projects/import-keychain-forge", payload: { text: file("studio", { document }) + " ".repeat(1_000_000) } });
    expect([guest.statusCode, Date.now() - started < 1000]).toEqual([401, true]);
    // A file up to 5 MB fits into a request, even with every character escaped; more is refused in German
    expect((await call("POST", "/projects/import-keychain-forge", { text: '"'.repeat(4_900_000) })).json()).toMatchObject({ code: "PROJECT.FORGE_FILE_INVALID" });
    const huge = await call("POST", "/projects/import-keychain-forge", { text: " ".repeat(10_100_000) });
    expect(huge.json()).toMatchObject({ message: "Die Datei oder Anfrage ist zu groß." });
  });

  it("zeichnet für Mitglieder Bilder und SVG-Dateien nach", async () => {
    const headers = memberHeaders(api);
    const bits = Buffer.from(new Uint8Array(32 * 32 / 8).map((_, i) => (i % 4 === 1 || i % 4 === 2 ? 0xff : 0))).toString("base64");
    const res = await api.app.inject({ method: "POST", url: "/api/v1/public/design/trace", headers, payload: { bits, width: 32, height: 32 } });
    expect(res.statusCode).toBe(200);
    // The middle half of every row is dark: a bar half as wide as high
    expect(res.json()).toMatchObject({ ratio: 0.5, loops: [expect.any(Array)] });
    const svg = await api.app.inject({ method: "POST", url: "/api/v1/public/design/trace", headers, payload: { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' } });
    expect(svg.json()).toMatchObject({ ratio: 1 });
    const wrong = await api.app.inject({ method: "POST", url: "/api/v1/public/design/trace", headers, payload: { bits: "A".repeat(20_000), width: 400, height: 400 } });
    expect(wrong.json()).toMatchObject({ code: "DESIGN.TRACE_FAILED" });
  });
});
