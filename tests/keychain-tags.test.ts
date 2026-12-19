import { readFileSync } from "node:fs";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import {
  decodeTagPath, encodeTagPath, normalizeTagLayers, scaleTagLayers, tagCirclePath,
  type GeometryRequest, type KeychainTagParameters, type TagLayer, type TagWord,
} from "../packages/contracts/src/index.js";
import { groupTouchingParts } from "../packages/geometry/src/index.js";
import { evaluateContentSafety, extractUserTextFromParameters } from "../packages/core/src/index.js";
import { createApiApp } from "../apps/api/src/app.js";
import {
  CURATED_KEYCHAIN_TEMPLATES, DEFAULT_TAG_PARAMS, executeKeychainTagGeometry, listKeychainDesigns, normalizeKeychainTagParameters,
} from "../packages/modules/labels/src/index.js";
import { addTagCode, setTagText, tagAdapter, tagBodyBounds } from "../apps/web/src/keychain-adapter.js";

const build = (parameters: unknown, purpose: "preview" | "export" = "preview") =>
  executeKeychainTagGeometry({
    requestId: "t", revisionId: "t", purpose, moduleId: "keychain-tags", moduleVersion: "1.1.0", qualityProfile: "standard", parameters,
  } as unknown as GeometryRequest);
const codes = (r: Awaited<ReturnType<typeof build>>) => r.issues.map((i) => i.code);
const volume = (r: Awaited<ReturnType<typeof build>>) => r.parts.reduce((sum, p) => sum + p.volumeMm3, 0);
const word = (w: Partial<TagWord>, rest: Partial<KeychainTagParameters> = {}) => ({ ...DEFAULT_TAG_PARAMS, ...rest, word: { ...DEFAULT_TAG_PARAMS.word, ...w } });
const layer = (id: string, op: TagLayer["op"], w: number, h: number, rest: Partial<TagLayer> = {}): TagLayer => ({
  id, name: id, op, path: tagCirclePath(), w, h, x: 0, y: 0, angle: 0, depth: 1, ...rest,
});
const design = (...layers: TagLayer[]) => ({ ...DEFAULT_TAG_PARAMS, family: "design" as const, layers });
const SQUARE = "-10000,-10000 10000,-10000 10000,10000 -10000,10000";

describe("Anhänger aus der Keychain Forge", () => {
  // Volume, size and number of colours, computed once with the original generator
  const reference = JSON.parse(readFileSync(new URL("./fixtures/keychain-reference.json", import.meta.url), "utf8")) as Record<string, [number, number, number, number, number]>;
  const designs = listKeychainDesigns();

  it("übernimmt 1.051 Entwürfe mit eindeutigen Adressen und lesbaren Namen", () => {
    expect(designs.length).toBe(1051);
    expect(new Set(designs.map((d) => d.slug)).size).toBe(designs.length);
    expect(new Set(designs.map((d) => d.title)).size).toBe(designs.length);
    expect(designs.filter((d) => /\b(Settings|Keyboard|Playlist|Filter \d|Battery|Arrow)\b/.test(d.title)).map((d) => d.title)).toEqual([]);
  });

  it("baut dieselben Körper wie das Original (Stichprobe über alle Gruppen)", async () => {
    const wrong: string[] = [];
    for (let i = 0; i < designs.length; i += 9) {
      const d = designs[i]!;
      const expected = reference[d.formerId];
      if (!expected) continue;
      const r = await build(d.parameters());
      const [vol, x, y, z, colors] = expected;
      const off = Math.max(...r.dimensionsMm.map((v, axis) => Math.abs(v - [x, y, z][axis]!)));
      if (Math.abs(volume(r) - vol) / vol > 0.004 || off > 0.06 || r.parts.length !== colors || codes(r).some((c) => c.startsWith("CORE."))) {
        wrong.push(`${d.title}: ${volume(r).toFixed(0)} statt ${vol} mm³, ${r.dimensionsMm} statt ${[x, y, z]}, ${codes(r)}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("liest die gespeicherten Entwürfe unverändert zurück", () => {
    for (const d of designs.filter((_, i) => i % 40 === 0)) {
      const p = d.parameters();
      expect(normalizeKeychainTagParameters(JSON.parse(JSON.stringify(p))).layers.length, d.title).toBe(p.layers.length);
    }
  });
});

describe("Anhänger mit Schriftzug", () => {
  it.each(CURATED_KEYCHAIN_TEMPLATES.map((t) => [t.title, t] as const))("%s: ohne Mängel, der Anhänger ist ein Stück", async (_title, t) => {
    const r = await build(t.parameters, "export");
    expect(r.issues.filter((i) => i.severity !== "info").map((i) => `${i.code} ${i.messageKey}`)).toEqual([]);
    // The part for the back is printed beside the tag
    expect(groupTouchingParts(r.parts).length).toBe(t.parameters.rearModule === "none" ? 1 : 2);
    const label = t.approximateDimensionsMm.replace(/ mm.*/, "").split(" × ").map((v) => Number(v.replace(",", ".")));
    r.dimensionsMm.forEach((v, axis) => expect(Math.abs(v - label[axis]!), t.approximateDimensionsMm).toBeLessThan(0.1));
  });

  it.each(["contour", "capsule", "plate"] as const)("Grundform %s trägt Umlaute, i-Punkte und getrennte Wörter", async (base) => {
    for (const eye of ["left", "top", "none"] as const) {
      const r = await build(word({ text: "Süße Mia & Ida", base, eye }), "export");
      expect(r.issues.filter((i) => i.severity !== "info").map((i) => i.code), eye).toEqual([]);
      expect(groupTouchingParts(r.parts).length, eye).toBe(1);
    }
  });

  it("sperrt leeren Text und fremde Schriftzeichen", async () => {
    expect(codes(await build(word({ text: "  " })))).toContain("TAG.TEXT_EMPTY");
    const r = await build(word({ text: "漢字" }));
    expect(r.issues.some((i) => i.severity === "blocker")).toBe(true);
  });
});

describe("Freie Ebenen", () => {
  it("Loch, Einlage, Gravur und Relief ergeben die erwarteten Volumen", async () => {
    const body = layer("a", "add", 60, 40, { path: SQUARE });
    const flat = { ...design(body), bevelMm: 0, thicknessMm: 4 };
    expect(volume(await build(flat))).toBeCloseTo(60 * 40 * 4, 0);
    const cut = await build({ ...flat, layers: [body, layer("b", "cut", 10, 10, { path: SQUARE })] });
    expect(volume(cut)).toBeCloseTo((60 * 40 - 100) * 4, 0);
    const inset = await build({ ...flat, layers: [body, layer("b", "inset", 10, 10, { path: SQUARE, depth: 0.6 })] });
    expect(volume(inset)).toBeCloseTo(60 * 40 * 4, 0);
    expect(inset.parts[1]!.volumeMm3).toBeCloseTo(60, 0);
    for (const back of [false, true]) {
      const engraved = await build({ ...flat, layers: [body, layer("b", "engrave", 10, 10, { path: SQUARE, depth: 0.6, ...(back ? { back } : {}) })] });
      expect(volume(engraved)).toBeCloseTo(60 * 40 * 4 - 60, 0);
      expect(engraved.dimensionsMm).toEqual([60, 40, 4]);
    }
    const relief = await build({ ...flat, layers: [body, layer("b", "relief", 10, 10, { path: SQUARE, depth: 1.5 })] });
    expect(relief.dimensionsMm[2]).toBe(5.5);
  });

  it("der eingefügte QR-Code lässt sich vom Anhänger ablesen", async () => {
    const r = await build(design(layer("a", "add", 60, 40, { path: SQUARE }), {
      id: "qr", name: "QR", op: "inset", qr: "https://example.org", color: "#F8FAFC", ink: "#15232D", w: 26, h: 26, x: 8, y: 0, angle: 0, depth: 0.8,
    }), "export");
    expect(r.issues.filter((i) => i.severity === "blocker").map((i) => i.messageKey)).toEqual([]);
    const squares = (r.metadata!.designItems as Array<{ loops: Array<Array<[number, number]>> }>)[0]!.loops.slice(1);
    // Draws the squares that are printed and lets a QR reader look at the picture
    const px = 330;
    const image = new Uint8ClampedArray(px * px * 4).fill(255);
    for (let row = 0; row < px; row++) {
      for (let col = 0; col < px; col++) {
        const [x, y] = [8 - 13 + ((col + 0.5) / px) * 26, 13 - ((row + 0.5) / px) * 26];
        let dark = false;
        for (const loop of squares) {
          loop.forEach(([ax, ay], i) => {
            const [bx, by] = loop[(i + 1) % loop.length]!;
            if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) dark = !dark;
          });
        }
        if (dark) image.fill(0, (row * px + col) * 4, (row * px + col) * 4 + 3);
      }
    }
    expect((jsQR as any)(image, px, px)?.data).toBe("https://example.org");
  });

  it("warnt, wenn ein QR-Code verdeckt oder zu blass ist", async () => {
    const body = layer("a", "add", 60, 40, { path: SQUARE });
    const code = { id: "qr", name: "QR", op: "inset" as const, qr: "https://example.org", color: "#F8FAFC", ink: "#15232D", w: 26, h: 26, x: 8, y: 0, angle: 0, depth: 0.8 };
    const found = async (...more: TagLayer[]) => codes(await build(design(body, ...more))).filter((c) => c.startsWith("TAG.QR"));
    expect(await found(code)).toEqual([]);
    expect(await found(code, layer("r", "relief", 8, 8, { x: 8 }))).toEqual(["TAG.QR_COVERED"]);
    expect(await found({ ...code, x: 25 })).toEqual(["TAG.QR_COVERED"]);
    expect(await found({ ...code, color: "#15232D", ink: "#F8FAFC" })).toEqual(["TAG.QR_CONTRAST"]);
    expect(await found(code, layer("r", "inset", 12, 12, { x: 8 }))).toEqual(["TAG.QR_COVERED"]);
    expect(await found(layer("r", "inset", 12, 12, { x: 8 }), code)).toEqual([]);
    expect(await found(code, { ...code, id: "qr2", x: 2 })).toEqual(["TAG.QR_COVERED"]);
    expect(await found(layer("r", "relief", 40, 34, { x: 8, path: SQUARE, depth: 0.6 }), { ...code, op: "relief", depth: 1.2 })).toEqual([]);
    const ringed = { ...design(body, layer("o", "cut", 5, 5, { x: -12, role: "bore" }), code), eyeClearanceMm: 8 };
    expect(codes(await build(ringed))).toContain("TAG.QR_COVERED");
    const overWord = { ...word({ base: "plate" }), layers: [{ ...code, x: 0 }] };
    expect(codes(await build(overWord))).toContain("TAG.QR_COVERED");
    // A code cannot be a hole or lie on the back
    for (const odd of [{ op: "cut" }, { op: "engrave", back: true }, { op: "relief", solid: "dome" }]) {
      const r = await build(design(body, { ...code, ...odd } as TagLayer));
      expect(codes(r).filter((c) => c.startsWith("TAG.QR")), JSON.stringify(odd)).toEqual([]);
      expect(r.parts.length).toBe(3);
    }
  });

  it("warnt bei dünnen Ösen, sperrt zerfallende Körper und fehlende Grundform", async () => {
    const body = layer("a", "add", 60, 40);
    const eye = (x: number) => layer("b", "cut", 6, 6, { x, role: "bore" });
    expect(codes(await build(design(body, eye(-20))))).not.toContain("TAG.EYE_THIN");
    expect(codes(await build(design(body, eye(-26))))).toContain("TAG.EYE_WEAK");
    expect(codes(await build(design(layer("a", "add", 20, 20, { x: -20 }), layer("b", "add", 20, 20, { x: 20 }))))).toContain("TAG.BODY_SPLIT");
    expect(codes(await build(design(layer("a", "relief", 20, 20))))).toContain("TAG.NO_BODY");
  });

  it("misst den Steg auch zu gewöhnlichen Löchern und zum Rand", async () => {
    const body = layer("a", "add", 60, 40, { path: SQUARE });
    const eye = layer("b", "cut", 6, 6, { x: -20, role: "bore" });
    expect(codes(await build(design(body, eye)))).toEqual([]);
    expect(codes(await build(design(body, eye, layer("c", "cut", 6, 6, { x: -13.7 }))))).toContain("TAG.EYE_WEAK");
    expect(codes(await build(design(body, eye, layer("c", "cut", 6, 6, { x: -25 }))))).toContain("TAG.EYE_THIN");
    expect(codes(await build(design(body, layer("c", "cut", 6, 6, { x: 26.7 }))))).toContain("TAG.BODY_THIN");
    expect(codes(await build(design(body, layer("c", "cut", 6, 6, { x: 60, role: "bore" }))))).toContain("TAG.EYE_WEAK");
  });

  it("lange Texte passen samt Rand und Öse auf das Druckbett, unsichtbare sind leer", async () => {
    for (const base of ["contour", "capsule", "plate"] as const) {
      const r = await build(word({ text: "W".repeat(30), base, heightMm: 30, underline: true }));
      expect(codes(r), base).toContain("TAG.TEXT_SHRUNK");
      expect(r.issues.filter((i) => i.severity === "blocker"), base).toEqual([]);
    }
    expect(codes(await build(word({ text: "\u200B" })))).toContain("TAG.TEXT_EMPTY");
  });

  it("gekürzte Texte enden nie mitten in einem Emoji", () => {
    const [l] = normalizeTagLayers([{ op: "inset", qr: "a".repeat(399) + "😀" }]);
    expect(l!.qr).toBe("a".repeat(399));
    expect(normalizeKeychainTagParameters({ word: { text: "a".repeat(39) + "😀" } }).word.text).toBe("a".repeat(39));
  });

  it("fremde Daten führen zu Meldungen, nie zu einem Absturz", async () => {
    const star = encodeTagPath([Array.from({ length: 3000 }, (_, i): [number, number] => [Math.cos(i * 2.4), Math.sin(i * 2.4)])]);
    const cases: unknown[] = [
      {}, { family: "design" }, { family: "design", layers: "x" }, { family: "design", layers: [null, 5, {}, { op: "add", path: "1,2" }] },
      design(layer("a", "add", 60, 40, { path: star })), design({ ...layer("a", "add", NaN, Infinity), x: -1e9 }),
      design(layer("a", "add", 60, 40), layer("b", "cut", 200, 200)), { ...DEFAULT_TAG_PARAMS, colors: ["rot"], word: null, thicknessMm: "4" },
      design(...Array.from({ length: 200 }, (_, i) => layer(`x${i}`, "add", 10, 10))),
    ];
    for (const c of cases) {
      const r = await build(c);
      expect(Array.isArray(r.issues)).toBe(true);
      expect(r.parts.length > 0 || r.issues.some((i) => i.severity === "blocker"), JSON.stringify(c).slice(0, 120)).toBe(true);
    }
    expect(normalizeTagLayers([{ op: "add", path: "a,b c,d e,f" }, { op: "constructor", path: SQUARE }])).toEqual([]);
  }, 30_000);

  it("lehnt überladene Entwürfe sofort ab, statt den Server minutenlang zu beschäftigen", async () => {
    const wave = encodeTagPath([Array.from({ length: 400 }, (_, i): [number, number] => {
      const [a, r] = [(i * Math.PI) / 200, 0.8 + 0.2 * Math.sin((i * Math.PI) / 5)];
      return [r * Math.cos(a), r * Math.sin(a)];
    })]);
    const body = layer("a", "add", 100, 100, { path: wave });
    const crowds = [
      (i: number) => layer(`x${i}`, "cut", 5, 5, { path: wave, role: "bore", x: (i % 10) * 6 - 27, y: Math.floor(i / 10) * 6 - 15 }),
      (i: number) => layer(`x${i}`, "inset", 98, 98, { path: wave, angle: i * 3, depth: 0.2 + i * 0.05 }),
      (i: number): TagLayer => ({ ...layer(`x${i}`, "relief", 90, 10, { y: i - 30, angle: i }), path: undefined, text: "W@&%".repeat(10) }) as TagLayer,
    ];
    for (const one of crowds) {
      const started = Date.now();
      expect(codes(await build(design(body, ...Array.from({ length: 59 }, (_, i) => one(i)))))).toContain("TAG.TOO_INTRICATE");
      expect(Date.now() - started).toBeLessThan(5000);
    }
    const perforated = encodeTagPath(Array.from({ length: 576 }, (_, i) => [[0, 0], [1, 0], [0, 1]].map(([x, y]): [number, number] => [((i % 24) + x! * 0.5) / 12 - 1, (Math.floor(i / 24) + y! * 0.5) / 12 - 1])));
    const started = Date.now();
    expect(codes(await build(design(body, layer("p", "cut", 60, 60, { path: perforated, role: "bore" }))))).toContain("TAG.TOO_INTRICATE");
    expect(codes(await build(design(body, layer("p", "cut", 60, 60, { path: perforated }))))).not.toContain("TAG.TOO_INTRICATE");
    expect(Date.now() - started).toBeLessThan(8000);
    const domes = (n: number) => Array.from({ length: n }, (_, i) => layer(`d${i}`, "relief", 90 - i, 90 - i, { solid: "dome", depth: 5, color: `#0000${(16 + i).toString(16)}` }));
    expect(codes(await build(design(body, ...domes(30))))).toContain("TAG.TOO_INTRICATE");
    expect(codes(await build(design(body, ...domes(6))))).not.toContain("TAG.TOO_INTRICATE");
    const many = Array.from({ length: 39 }, (_, i) => layer(`x${i}`, "relief", 8, 8, { x: (i % 8) * 10 - 35, y: Math.floor(i / 8) * 10 - 20 }));
    expect(codes(await build(design(body, ...many)))).not.toContain("TAG.TOO_INTRICATE");
  }, 30_000);

  it("beim Vergrößern behalten Öse und Skalen ihr Maß", () => {
    const [body, eye] = scaleTagLayers([layer("a", "add", 60, 40), layer("b", "cut", 6, 6, { x: -20, role: "bore" })], 1.5);
    expect([body!.w, body!.h, eye!.w, eye!.x]).toEqual([90, 60, 6, -30]);
  });
});

describe("Gestaltungsfenster für Anhänger", () => {
  const adapter = tagAdapter([]);
  const start = design(layer("base", "add", 60, 40, { path: SQUARE, role: "base" })) as Record<string, any>;
  const triangle = { name: "Dreieck", loops: [[[0, 0], [100, 0], [50, 100]] as Array<[number, number]>] };

  it("setzt, verschiebt, kopiert, spiegelt und ordnet Formen", async () => {
    const added = adapter.addShape(start, triangle, { x: 5, y: 2, width: 12, height: 10, rotation: 30 })!;
    const made = adapter.elements(added.value).find((e) => e.id === added.id)!;
    expect([made.tone, made.frame]).toEqual(["relief", { x: 5, y: 2, width: 12, height: 10, rotation: 30 }]);
    const flipped = adapter.flip(added.value, [added.id], "x", [0, 0]);
    expect(flipped.layers[1]).toMatchObject({ x: -5, angle: -30 });
    expect(decodeTagPath(adapter.flip(flipped, [added.id], "x", [0, 0]).layers[1].path)).toEqual(decodeTagPath(added.value.layers[1].path));
    const copied = adapter.copy(added.value, added.value, [added.id], [(f) => ({ ...f, x: f.x + 10 })]);
    expect(copied.value.layers.map((l: TagLayer) => l.x)).toEqual([0, 5, 15]);
    expect(adapter.order(copied.value, copied.ids, "back").layers[0].id).toBe(copied.ids[0]);
    expect((await build(copied.value)).issues.filter((i) => i.severity === "blocker")).toEqual([]);
  });

  it("wechselt die Aufgabe einer Form und zurück, ohne die Öse oder Farben zu verlieren", () => {
    const { value, id } = adapter.addShape(start, triangle, { x: 0, y: 0, width: 10, height: 10, rotation: 0 }, "cut")!;
    expect(value.layers[1].op).toBe("cut");
    const back = adapter.setTone(value, [id], "back").layers[1];
    expect([back.op, back.back, back.depth]).toEqual(["engrave", true, 0.6]);
    const relief = adapter.setTone({ ...value, layers: [start.layers[0], { ...value.layers[1], op: "relief", material: 0 }] }, [id], "inset").layers[1];
    expect([relief.op, relief.material]).toEqual(["inset", 0]);
  });

  it("gesetzter Text bleibt änderbar", async () => {
    const t = adapter.addText(start, "AB", "font-fredoka", { ...triangle, ratio: 2 }, { x: 0, y: 0, width: 30, height: 15, rotation: 0 })!;
    expect(t.value.layers[1]).toMatchObject({ text: "AB", w: 20, h: 10 });
    const changed = setTagText(t.value, t.id, { text: "Öl" }, "font-fredoka");
    expect(changed.layers[1].path).toBeUndefined();
    const r = await build(changed);
    expect(r.issues.filter((i) => i.severity === "blocker")).toEqual([]);
    const drawn = r.metadata!.designItems as any[];
    expect(tagAdapter(drawn).elements(changed).find((e) => e.id === t.id)!.loops.length).toBeGreaterThan(0);
  });

  it("„Runde Linien“ lässt sich ein- und wieder ausschalten", async () => {
    const { value, id } = adapter.addShape(start, triangle, { x: 0, y: 0, width: 20, height: 20, rotation: 0 })!;
    const read = (v: Record<string, any>) => adapter.elements(v).find((e) => e.id === id)!;
    const sharp = read(value);
    let round = value;
    for (let i = 0; i < 3; i++) round = adapter.setPoints(round, id, read(round).points!, true);
    expect([read(round).smooth, read(round).points!.flat().length]).toEqual([true, 3]);
    expect(read(round).loops.flat().length).toBe(24);
    const drawn = Math.max(...read(round).loops.flat().map(([x]) => x));
    expect(drawn).toBeCloseTo(read(round).frame.x + read(round).frame.width / 2, 1);
    expect(volume(await build(round))).toBeGreaterThan(volume(await build(value)) + 10);
    const back = read(adapter.setPoints(round, id, read(round).points!, false));
    back.points!.flat().forEach((p, i) => p.forEach((v, axis) => expect(v).toBeCloseTo(sharp.points!.flat()[i]![axis]!, 1)));
    expect(back.smooth).toBe(false);
  });

  it("sehr aufwendige Formen bleiben in den Grenzen des Generators", async () => {
    const dots = Array.from({ length: 700 }, (_, i): Array<[number, number]> => {
      const [x, y] = [(i % 30) * 1.5 - 22, Math.floor(i / 30) * 1.2 - 14];
      return Array.from({ length: 20 }, (_, k) => [x + 0.4 * Math.cos((k * Math.PI) / 10), y + 0.4 * Math.sin((k * Math.PI) / 10)]);
    });
    const { value, id } = adapter.addShape(start, triangle, { x: 0, y: 0, width: 10, height: 10, rotation: 0 })!;
    const made = adapter.replace(value, [id], [dots], "Punkte")!;
    expect(normalizeTagLayers(made.value.layers).length).toBe(2);
  });

  it("ein neuer QR-Code landet auf einer freien Stelle", async () => {
    const add = (params: any, bounds: any) => adapter.copy(params, addTagCode(params, bounds), addTagCode(params, bounds).layers.map((l) => l.id), [(f) => f]).value;
    const busy = { ...start, layers: [start.layers[0], layer("o", "cut", 5, 5, { x: -24, role: "bore" }), layer("m", "relief", 14, 14, { x: -8 })] };
    expect(codes(await build(add(busy, tagBodyBounds(busy.layers))))).toEqual([]);
    for (const base of ["contour", "capsule", "plate"] as const) {
      for (const text of ["Mia", "Längerer Name", "jL"]) {
        const named = word({ base, text });
        const outline = ((await build(named)).metadata!.designOutline as Array<Array<[number, number]>>).flat();
        const [xs, ys] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
        const r = await build(add(named, { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }));
        expect(codes(r).filter((c) => /QR|SPLIT|THIN|CORE/.test(c)), `${base} ${text}`).toEqual([]);
        expect(groupTouchingParts(r.parts).length).toBe(1);
      }
    }
  }, 30_000);

  it("Grundkörper-Maß folgt Drehung und Größe", () => {
    const b = tagBodyBounds([layer("a", "add", 60, 20, { angle: 90 })]);
    expect([Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)]).toEqual([20, 60]);
  });
});

describe("Anhänger im Katalog", () => {
  it("die Inhaltsprüfung liest Texte und Namen, aber keine Koordinaten", () => {
    const hits = (params: unknown) => evaluateContentSafety(extractUserTextFromParameters(params)).matches.map((m) => m.category);
    expect(listKeychainDesigns().filter((d) => hits(d.parameters()).length > 0).map((d) => d.title)).toEqual([]);
    expect(hits({ path: "1488" + ",0 5,5 0,5" })).toEqual([]);
    for (const key of ["text", "name", "qr"]) expect(hits({ layers: [{ [key]: "1488" }] }).length, key).toBeGreaterThan(0);
    expect(hits({ path: "Sieg 1488" }).length).toBeGreaterThan(0);
  });

  it("stehen in einer eigenen Kategorie und lassen sich als Gast öffnen", async () => {
    const { app } = createApiApp();
    const list = (await app.inject({ method: "GET", url: `/api/v1/public/collections?category=${encodeURIComponent("Schlüsselanhänger")}&limit=5` })).json();
    expect(list.items.length).toBe(5);
    const detail = await app.inject({ method: "GET", url: "/api/v1/public/collections/anhaenger-adler/customizer" });
    expect(detail.statusCode).toBe(200);
    await app.close();
  });
});
