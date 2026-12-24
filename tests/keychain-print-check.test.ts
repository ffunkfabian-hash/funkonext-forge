import { describe, expect, it } from "vitest";
import { encodeTagPath, tagCirclePath, tagEyeProbe, tagFixFits, type GeometryRequest, type TagFix, type TagLayer, type TagPoint } from "../packages/contracts/src/index.js";
import { createShapeGuard, withManifoldScope } from "../packages/geometry/src/index.js";
import { CURATED_KEYCHAIN_TEMPLATES, DEFAULT_TAG_PARAMS, executeKeychainTagGeometry, listKeychainDesigns, tagTextRows } from "../packages/modules/labels/src/index.js";

const build = (parameters: object) =>
  executeKeychainTagGeometry({
    requestId: "t", revisionId: "t", purpose: "export", moduleId: "keychain-tags", moduleVersion: "1.2.0", qualityProfile: "standard", parameters: { ...DEFAULT_TAG_PARAMS, ...parameters },
  } as unknown as GeometryRequest);
const codes = (r: { issues: Array<{ code: string; severity: string }> }, ...severities: string[]) =>
  r.issues.filter((i) => !severities.length || severities.includes(i.severity)).map((i) => i.code);

// The empty tag to design freely: a plate with an eye on the left
const free = CURATED_KEYCHAIN_TEMPLATES.find((t) => t.parameters.family === "design")!.parameters as typeof DEFAULT_TAG_PARAMS;
const word = CURATED_KEYCHAIN_TEMPLATES.find((t) => t.parameters.family === "word")!.parameters as typeof DEFAULT_TAG_PARAMS;
const square = encodeTagPath([[[-1, -1], [1, -1], [1, 1], [-1, 1]]]);
const shape = (id: string, op: TagLayer["op"], path: string, w: number, h: number, x: number, y: number, rest: Partial<TagLayer> = {}): TagLayer =>
  ({ id, name: id, op, path, w, h, x, y, angle: 0, depth: 0.8, ...rest });

/** Arms of a hooked cross; each arm runs from the middle outwards and bends at its end. */
const turn = (points: number[][], quarter: number) => points.map(([x, y]): TagPoint => {
  const [c, s] = [Math.round(Math.cos((quarter * Math.PI) / 2)), Math.round(Math.sin((quarter * Math.PI) / 2))];
  return [x! * c - y! * s, x! * s + y! * c];
});
const arm = [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.6], [0.85, 0.6], [0.85, 1], [-0.2, 1]];
const arms = (...quarters: number[]) => encodeTagPath(quarters.map((q) => turn(arm, q)));
/** A hooked cross as one outline: half the width of its arms, how far its hooks reach, how thick they are. */
const cross = (half: number, reach: number, hook: number) =>
  encodeTagPath([0, 1, 2, 3].map((q) => turn([[-half, -half], [half, -half], [half, 1 - hook], [reach, 1 - hook], [reach, 1], [-half, 1]], q)));

describe("Gesperrte Motive", () => {
  it("lehnt ein Hakenkreuz ab, als Relief, als Durchbruch, gedreht und gespiegelt", async () => {
    for (const layer of [
      shape("m", "relief", arms(0, 1, 2, 3), 14, 14, 6, 0, { merge: true }),
      shape("m", "cut", arms(0, 1, 2, 3), 14, 14, 6, 0, { merge: true }),
      shape("m", "inset", arms(0, 1, 2, 3), 14, 12, 6, 0, { merge: true, angle: 37 }),
      shape("m", "engrave", encodeTagPath([0, 1, 2, 3].map((q) => turn(arm, q).map(([x, y]): TagPoint => [-x, y]))), 14, 14, 6, 0, { merge: true }),
    ]) {
      const r = await build({ ...free, layers: [...free.layers, layer] });
      expect(codes(r, "blocker")).toContain("TAG.SHAPE_BLOCKED");
      expect(r.parts).toHaveLength(0);
    }
  });

  it("erkennt es auch, wenn erst zwei Ebenen zusammen das Motiv ergeben", async () => {
    const half = shape("a", "relief", arms(0, 2), 14, 14, 6, 0, { merge: true });
    const other = shape("b", "relief", arms(1, 3), 14, 14, 6, 0, { merge: true });
    expect(codes(await build({ ...free, layers: [...free.layers, half] }), "blocker")).not.toContain("TAG.SHAPE_BLOCKED");
    const both = await build({ ...free, layers: [...free.layers, half, other] });
    expect(both.issues.find((i) => i.code === "TAG.SHAPE_BLOCKED")?.messageKey).toBe("Einige Teile ergeben zusammen ein gesperrtes Motiv.");
  });

  it("sperrt dasselbe ohne Relief, auch zwei Hälften über einem Farbfeld, das sie sonst verdecken würde", async () => {
    const field = shape("f", "inset", square, 18, 18, 6, 0, { merge: true });
    const halves = [arms(0, 2), arms(1, 3)].map((path, i) => shape(`h${i}`, "relief", path, 14, 14, 6, 0, { merge: true }));
    for (const layers of [[shape("m", "relief", arms(0, 1, 2, 3), 14, 14, 6, 0, { merge: true })], halves, [field, ...halves]]) {
      const r = await build({ ...free, flatMarking: true, layers: [...free.layers, ...layers] });
      expect(codes(r, "blocker"), layers.map((l) => l.id).join()).toContain("TAG.SHAPE_BLOCKED");
      expect(r.parts).toHaveLength(0);
    }
    expect(codes(await build({ ...free, flatMarking: true, layers: [...free.layers, field, halves[0]!] }), "blocker")).toEqual([]);
  });

  it("lehnt auch Hakenkreuze mit breiten Armen oder dicken Haken ab, die das Original sperrt", async () => {
    for (const [half, reach, hook] of [[0.3, 1, 0.3], [0.34, 1, 0.34], [0.2, 1, 0.6], [0.2, 1, 0.4]] as const) {
      const r = await build({ ...free, layers: [...free.layers, shape("m", "relief", cross(half, reach, hook), 14, 14, 6, 0, { merge: true })] });
      expect(codes(r, "blocker"), `${half}/${reach}/${hook}`).toContain("TAG.SHAPE_BLOCKED");
    }
  });

  it("erkennt Hälften als farbige Aufsätze und als Durchbruch neben einer Gravur", async () => {
    for (const [a, b] of [
      [shape("a", "add", arms(0, 2), 14, 14, 6, 0, { merge: true, color: "#D32F2F" }), shape("b", "add", arms(1, 3), 14, 14, 6, 0, { merge: true, color: "#D32F2F" })],
      [shape("a", "cut", arms(0, 2), 14, 14, 6, 0, { merge: true }), shape("b", "engrave", arms(1, 3), 14, 14, 6, 0, { merge: true })],
    ]) {
      expect(codes(await build({ ...free, layers: [...free.layers, a!] }), "blocker")).not.toContain("TAG.SHAPE_BLOCKED");
      expect(codes(await build({ ...free, layers: [...free.layers, a!, b!] }), "blocker")).toContain("TAG.SHAPE_BLOCKED");
    }
  });

  it("prüft verschlungene Linien erst, wenn sie klein genug zum Bauen sind", async () => {
    // Two sawteeth crossing each other thousands of times: the outline of both together is far too intricate
    const saw = (turned: number) => encodeTagPath([Array.from({ length: 7990 }, (_, i): TagPoint => {
      const a = (i / 7990) * 2 * Math.PI + turned;
      const r = (i % 2 ? 1.3 : 1) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) / 1.3;
      return [Math.cos(a) * r, Math.sin(a) * r];
    })]);
    const start = performance.now();
    const r = await build({ ...free, layers: [...free.layers, shape("a", "relief", saw(0.001), 20, 20, 5, 0, { depth: 0.6 }), shape("b", "engrave", saw(0.0015), 20, 20, 8, 0, { angle: 10, depth: 0.6 })] });
    expect(codes(r, "blocker")).toContain("TAG.TOO_INTRICATE");
    expect(performance.now() - start).toBeLessThan(8_000);
  }, 30_000);

  it("erkennt zwei Siegrunen nebeneinander, aber nicht eine allein", async () => {
    const bolt = encodeTagPath([[[-0.25, 1], [0.55, 1], [0.15, 0.1], [0.85, 0.1], [-0.45, -1], [-0.85, -1], [-0.15, -0.04], [-0.95, -0.04]]]);
    const one = shape("r1", "relief", bolt, 5, 12, 0, 0);
    expect(codes(await build({ ...free, layers: [...free.layers, one] }), "blocker")).not.toContain("TAG.SHAPE_BLOCKED");
    const two = await build({ ...free, layers: [...free.layers, one, { ...one, id: "r2", x: 7 }] });
    expect(codes(two, "blocker")).toContain("TAG.SHAPE_BLOCKED");
  });

  it("liest Texte nebeneinander zusammen, Texte auf verschiedenen Zeilen nicht", async () => {
    const text = (id: string, value: string, x: number, y: number): TagLayer => ({ id, name: id, op: "relief", text: value, w: 16, h: 6, x, y, angle: 0, depth: 0.8 });
    const row = [text("t1", "HEIL", -4, 0), text("t2", "HITLER", 14, 1)];
    expect(tagTextRows(row)).toEqual(["HEIL HITLER"]);
    expect(codes(await build({ ...free, layers: [...free.layers, ...row] }), "blocker")).toContain("CORE.CONTENT_BLOCKED");
    const apart = [text("t1", "Gute", -4, 8), text("t2", "Reise", 14, -8)];
    expect(tagTextRows(apart)).toEqual([]);
    expect(codes(await build({ ...free, layers: [...free.layers, ...apart] }), "blocker")).toEqual([]);
  });

  it("lässt Kreise, Sterne, Zahnräder und Schriften durch", async () => {
    await withManifoldScope((wasm) => {
      const { CrossSection } = wasm as any;
      const guard = createShapeGuard(wasm);
      const star = Array.from({ length: 10 }, (_, i): TagPoint => [Math.cos((i * Math.PI) / 5) * (i % 2 ? 4 : 10), Math.sin((i * Math.PI) / 5) * (i % 2 ? 4 : 10)]);
      const gear = CrossSection.union([CrossSection.circle(8, 48), ...Array.from({ length: 12 }, (_, i) => CrossSection.square([3, 3]).translate([-1.5, 7]).rotate(i * 30))]);
      const plus = CrossSection.union([CrossSection.square([20, 6], true), CrossSection.square([6, 20], true)]);
      for (const s of [CrossSection.circle(10, 64), CrossSection.nonZero([star]), gear, plus]) expect(guard.blocked(s, true)).toBe(false);
      return {};
    });
    const text = (fontId: string): TagLayer => ({ id: "t", name: "t", op: "relief", text: "Sphinx of black quartz, judge my vow! 0123456789 ÄÖÜß", fontId, w: 56, h: 6, x: 4, y: 0, angle: 0, depth: 0.8 });
    for (const fontId of ["font-dm-sans-regular", "font-dejavu-sans-bold", "font-lora-regular"]) {
      expect(codes(await build({ ...free, layers: [...free.layers, text(fontId)] }), "blocker")).toEqual([]);
    }
  });

  it("sperrt keinen Anhänger aus dem Katalog (Stichprobe; alle 1.059 prüft ein eigener Lauf)", async () => {
    const sample = listKeychainDesigns().filter((_, i) => i % 40 === 0);
    for (const design of sample) {
      expect(codes(await build(design.parameters()), "blocker"), design.title).not.toContain("TAG.SHAPE_BLOCKED");
    }
  }, 60_000);
});

describe("Druckprüfung mit Korrekturen", () => {
  const fixesOf = (r: Awaited<ReturnType<typeof build>>) => (r.metadata?.printFixes ?? []) as TagFix[];
  const bore = free.layers.find((l) => l.role === "bore")!;

  /** Builds, takes the offered change for `code`, builds again: the problem is gone and nothing new is wrong. */
  const repairs = async (layers: TagLayer[], code: string, label: string, extra: object = {}) => {
    const before = await build({ ...free, ...extra, layers });
    expect(codes(before)).toContain(`TAG.${code}`);
    const fix = fixesOf(before).find((f) => f.code === code)!;
    expect(fix?.label).toBe(label);
    const after = await build({ ...free, ...extra, layers: layers.map((l) => (l.id === fix.layerId ? { ...l, ...fix.change } : l)) });
    expect(codes(after)).not.toContain(`TAG.${code}`);
    const fresh = codes(after, "blocker", "warning").filter((c) => !codes(before).includes(c));
    expect(fresh).toEqual([]);
    return fix;
  };

  it("verschiebt eine Öse, die zu nah am Rand sitzt", async () => {
    const fix = await repairs(free.layers.map((l) => (l.id === bore.id ? { ...l, x: l.x - 3.2 } : l)), "EYE_WEAK", "„Öse“ verschieben");
    expect(Object.keys(fix.change)).toEqual(["x", "y"]);
  });

  it("verschiebt die Öse nicht in andere Teile hinein", async () => {
    const atEdge = free.layers.map((l) => (l.id === bore.id ? { ...l, x: -28.2 } : l));
    for (const [neighbour, extra] of [
      [shape("Kuppel", "relief", tagCirclePath(), 6, 6, -20.5, 0, { solid: "dome", depth: 2 }), {}],
      [{ ...shape("QR", "inset", "", 12, 12, -15, 0, { depth: 0.6 }), path: undefined, qr: "A" }, { thicknessMm: 4 }],
      [shape("Gravur", "engrave", tagCirclePath(), 6, 6, -20.5, 0, { depth: 0.6, back: true }), {}],
    ] as const) {
      await repairs([...atEdge, neighbour as TagLayer], "EYE_WEAK", "„Öse“ verschieben", extra);
    }
  });

  it("blendet nie die Öse aus und bietet einen Vorschlag nur für den Stand an, für den er gefunden wurde", async () => {
    const split = await build({ ...free, layers: free.layers.map((l) => (l.id === bore.id ? { ...l, x: 0, w: 40, h: 40 } : l)) });
    expect(codes(split)).toContain("TAG.BODY_SPLIT");
    expect(fixesOf(split).filter((f) => f.layerId === bore.id && f.change.hidden)).toEqual([]);
    const layers = free.layers.map((l) => (l.id === bore.id ? { ...l, x: l.x - 3.2 } : l));
    const fix = fixesOf(await build({ ...free, layers })).find((f) => f.code === "EYE_WEAK")!;
    const eye = layers.find((l) => l.id === bore.id)!;
    expect(tagFixFits(eye, fix)).toBe(true);
    expect(tagFixFits({ ...eye, x: eye.x + 1 }, fix)).toBe(false);
    const line = shape("Linie", "relief", square, 20, 0.25, 6, 0, { angle: 30 });
    const thicker = fixesOf(await build({ ...free, layers: [...free.layers, line] })).find((f) => f.code === "DETAIL_FINE")!;
    expect(tagFixFits(line, thicker)).toBe(true);
    expect(tagFixFits({ ...line, path: encodeTagPath([[[-1, -1], [1, -1], [0, 1]]]) }, thicker)).toBe(false);
  });

  it("verschiebt einen Durchbruch, neben dem der Rand zu schmal wird", async () => {
    await repairs([...free.layers, shape("Loch", "cut", tagCirclePath(), 6, 6, 26, 12)], "BODY_THIN", "„Loch“ verschieben");
  });

  it("blendet einen Durchbruch aus, der den Anhänger teilt", async () => {
    const fix = await repairs([...free.layers, shape("Schlitz", "cut", square, 2, 60, 10, 0)], "BODY_SPLIT", "„Schlitz“ ausblenden");
    expect(fix.change).toEqual({ hidden: true });
  });

  it("verstärkt eine Linie, die feiner als die Düse ist", async () => {
    const fix = await repairs([...free.layers, shape("Linie", "relief", square, 20, 0.25, 6, 0, { angle: 30 })], "DETAIL_FINE", "„Linie“ verstärken");
    expect(fix.change.h).toBeGreaterThan(0.4);
    expect(fix.change.h).toBeLessThan(1);
  });

  it("schiebt einen Aufsatz und einen QR-Code vom Rand weg", async () => {
    await repairs([...free.layers, shape("Kuppel", "relief", tagCirclePath(), 10, 10, 28, 0, { solid: "dome", depth: 2 })], "SOLID_OVER_EDGE", "„Kuppel“ verschieben");
    await repairs([...free.layers, { ...shape("QR", "inset", "", 22, 22, 20, 6, { depth: 0.6 }), path: undefined, qr: "https://example.org" }], "QR_COVERED", "„QR“ verschieben", { thicknessMm: 4 });
  });

  it("bietet nichts an, wenn alles passt, und nichts für Befestigungen und feste Teile", async () => {
    expect(fixesOf(await build(free))).toEqual([]);
    const fixed = free.layers.map((l) => (l.id === bore.id ? { ...l, x: l.x - 3.2, fixed: true } : l));
    const r = await build({ ...free, layers: fixed });
    expect(codes(r)).toContain("TAG.EYE_WEAK");
    expect(fixesOf(r)).toEqual([]);
  });
});

describe("Passprobe für die Öse", () => {
  it("legt die Öse dreimal an, wie eingestellt und zweimal größer, und baut ohne Einwände", async () => {
    for (const source of [free, word]) {
      const probe = tagEyeProbe(source, 0.2)!;
      const holes = (probe.layers as TagLayer[]).filter((l) => l.op === "cut");
      const size = source.family === "word" ? source.word.eyeMm : free.layers.find((l) => l.role === "bore")!.w;
      expect(holes.map((l) => l.w)).toEqual([size, size + 0.2, size + 0.4].map((v) => Math.round(v * 100) / 100));
      expect((probe.layers as TagLayer[]).filter((l) => l.text).map((l) => l.text)).toEqual(["0", "+0,2", "+0,4"]);
      const r = await build(probe);
      expect(codes(r, "blocker", "warning")).toEqual([]);
      expect(r.parts.length).toBeGreaterThan(0);
      expect(r.metadata?.eyeWebMm).toBeGreaterThanOrEqual(2.5);
    }
  });

  it("gibt es nur für Anhänger mit Öse", () => {
    expect(tagEyeProbe({ ...word, word: { ...word.word, eye: "none" } }, 0.2)).toBeNull();
    expect(tagEyeProbe({ ...free, layers: free.layers.filter((l) => l.role !== "bore") }, 0.2)).toBeNull();
  });
});
