import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DRAWING_STARTERS,
  MAX_DRAWING_AREAS,
  OUTLINE_SHAPES,
  SHAPE_LIBRARY,
  SPECIAL_CHARACTERS,
  SYMBOL_GROUPS,
  normalizeDrawing,
  symbolLoops,
  type GameDrawing,
  type GeometryPart,
  type GeometryResult,
} from "@funkonext/contracts";
import { FONT_SAMPLE_FILE, SYMBOLS_PER_PAGE, combineOutlines, drawFontSamples, listFontChoices, listSymbols, parseOutlineShapes, searchSymbols, textOutlines } from "@funkonext/geometry";
import { CURATED_BUSINESS_CARD_TEMPLATES, CURATED_LABEL_TEMPLATES } from "@funkonext/module-labels";
import { createApiApp } from "../apps/api/src/app.js";
import {
  alignFrames,
  boundsOf,
  circlePattern,
  distributeFrames,
  drawingAdapter,
  gridPattern,
  labelAdapter,
  mapLoops,
  normalAngle,
  resizeFrame,
  retypeDrawingText,
  snapBounds,
  strokeOutline,
  type Frame,
  type Point,
} from "../apps/web/src/design-model.js";
import { freeBlockId, resizeLabel, setLabelOutline } from "../apps/web/src/guest-parameters.js";
import { estimateMaterial, planColors } from "../packages/ui/src/print-help.js";
import { memberHeaders } from "./member.js";

const SQUARE: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
const frame = (x: number, y: number, width: number, height: number, rotation = 0): Frame => ({ x, y, width, height, rotation });
const area = (loops: Point[][]) => Math.abs(loops.reduce((sum, l) => sum + l.reduce((s, [x, y], i) => { const [u, v] = l[(i + 1) % l.length]!; return s + (x * v - u * y) / 2; }, 0), 0));
const close = (f: Frame, g: Frame) => (Object.keys(g) as Array<keyof Frame>).forEach((k) => expect(f[k], k).toBeCloseTo(g[k], 4));

describe("Zeichenfenster: Rechnen mit Rahmen", () => {
  it("lässt beim Ziehen an einer Ecke die gegenüberliegende stehen, auch gedreht", () => {
    close(resizeFrame(frame(0, 0, 10, 10), 1, 1, [15, 5], false), frame(5, 0, 20, 10));
    const turned = resizeFrame(frame(0, 0, 10, 10, 90), 1, 0, [0, 15], false);
    close(turned, frame(0, 5, 20, 10, 90));
    const even = resizeFrame(frame(0, 0, 20, 10), 1, 1, [30, 5], true);
    expect(even.width / even.height).toBeCloseTo(2);
    // Über die andere Seite hinaus gezogen bleibt eine Mindestgröße
    expect(resizeFrame(frame(0, 0, 10, 10), 1, 0, [-50, 0], false).width).toBe(0.5);
  });

  it("richtet aus und verteilt gleichmäßig", () => {
    const frames = new Map([["a", frame(0, 0, 10, 10)], ["b", frame(13, 4, 4, 4)], ["c", frame(40, 8, 10, 10)]]);
    expect([...alignFrames(frames, "left", { x0: -5, y0: -5, x1: 45, y1: 13 }).values()].map((f) => f.x - f.width / 2)).toEqual([-5, -5, -5]);
    const spread = distributeFrames(frames, "x");
    expect([spread.get("a")!.x, spread.get("b")!.x, spread.get("c")!.x]).toEqual([0, 20, 40]);
  });

  it("rastet an Kanten und Mitte ein, sonst am Raster", () => {
    const sheet = { x0: -50, y0: -20, x1: 50, y1: 20 };
    const near = snapBounds({ x0: -4.6, y0: 3, x1: 5.4, y1: 9 }, [sheet], 1, null);
    expect(near.dx).toBeCloseTo(-0.4);
    expect(near.x).toEqual([0]);
    expect(near.dy).toBe(0);
    expect(snapBounds({ x0: 11.2, y0: 8, x1: 14, y1: 12 }, [sheet], 0.5, 5).dx).toBeCloseTo(-1.2);
  });

  it("legt Reihen und Kreise an", () => {
    expect(gridPattern(3, 2, 10, 5).map((p) => p(frame(0, 0, 1, 1))).map((f) => [f.x, f.y])).toEqual([[10, 0], [20, 0], [0, -5], [10, -5], [20, -5]]);
    const ring = circlePattern(4, [0, 0]).map((p) => p(frame(0, 10, 2, 2)));
    expect(ring).toHaveLength(3);
    close(ring[0]!, frame(10, 0, 2, 2, -90));
    expect(normalAngle(270)).toBe(-90);
    expect(normalAngle(-180)).toBe(180);
  });

  it("macht aus einer Linie eine Fläche mit der gewählten Breite", () => {
    const line = strokeOutline([[0, 0], [20, 0]], 4);
    const b = boundsOf([line]);
    expect([b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v))).toEqual([-2, -2, 22, 2]);
    expect(area([line])).toBeGreaterThan(80 + 11);
    expect(strokeOutline([[0, 0], [0, 0]], 4)).toEqual([]);
  });
});

describe("Zeichenfenster: Zeichnungen der Spielobjekte", () => {
  const adapter = drawingAdapter(true);
  const start: GameDrawing = { ...structuredClone(DRAWING_STARTERS[0]!.drawing), areas: [], mirror: false };
  const add = (value: GameDrawing, f: Frame) => adapter.addShape(value, { name: "Rechteck", loops: [SQUARE] }, f)!;

  it("schiebt Teile ans Blatt heran, statt sie zu stauchen", () => {
    const { value, id } = add(start, frame(50, 50, 20, 10));
    const moved = adapter.elements(adapter.setFrames(value, new Map([[id, frame(98, 50, 20, 10)]])))[0]!;
    close(moved.frame, frame(90, 50, 20, 10));
    // Größer als das Blatt: gleichmäßig verkleinert
    const huge = adapter.elements(adapter.setFrames(value, new Map([[id, frame(50, 50, 200, 100)]])))[0]!;
    expect(huge.frame.width / huge.frame.height).toBeCloseTo(2);
  });

  it("verdoppelt, gruppiert, ordnet und spiegelt", () => {
    let value = add(add(start, frame(20, 20, 10, 10)).value, frame(60, 60, 20, 20)).value;
    value = adapter.setGroup(value, ["a0", "a1"], 1);
    const copy = adapter.copy(value, value, ["a0", "a1"], [(f) => ({ ...f, x: f.x + 5 })]);
    expect(copy.ids).toEqual(["a2", "a3"]);
    expect(adapter.elements(copy.value).map((e) => e.group)).toEqual([1, 1, 2, 2]);
    const front = adapter.order(value, ["a0"], "front");
    expect(adapter.elements(front).map((e) => e.frame.width)).toEqual([20, 10]);
    const flipped = adapter.elements(adapter.flip(value, ["a0"], "x", [50, 50]))[0]!;
    expect(flipped.frame.x).toBeCloseTo(80);
    expect(adapter.remove(value, ["a0"]).areas).toHaveLength(1);
  });

  it("lehnt mehr Teile ab, als eine Zeichnung tragen darf", () => {
    let value = start;
    for (let i = 0; i < MAX_DRAWING_AREAS; i++) value = add(value, frame(50, 50, 5, 5)).value;
    expect(adapter.addShape(value, { name: "x", loops: [SQUARE] }, frame(50, 50, 5, 5))).toBeNull();
    expect(adapter.copy(value, value, ["a0"], [(f) => f])).toEqual({ value, ids: [] });
  });

  it("übersteht Speichern und Laden unverändert", () => {
    const text = { value: "Ö", fontId: "font-dejavu-sans-bold" };
    let value = adapter.addText(start, text.value, text.fontId, { name: "Ö", loops: [SQUARE, SQUARE.map(([x, y]): Point => [x / 2 + 25, y / 2 + 25])], ratio: 1 }, frame(50, 50, 30, 30))!.value;
    value = adapter.setTone(add(value, frame(20, 20, 10, 10)).value, ["a1"], "accent");
    expect(normalizeDrawing(JSON.parse(JSON.stringify(value)))).toEqual(value);
    const wide = retypeDrawingText(value, "a0", text, { ...text, value: "ÖÖ" }, { loops: [SQUARE], ratio: 2 })!;
    close(adapter.elements(wide)[0]!.frame, frame(50, 50, 60, 30));
    // Ein Motiv hat keine zweite Farbe
    expect(drawingAdapter(false).setTone(value, ["a0"], "accent").areas[0]!.kind).toBe("fill");
  });
});

describe("Zeichenfenster: Schilder", () => {
  const card = () => structuredClone(CURATED_BUSINESS_CARD_TEMPLATES[0]!.parameters) as Record<string, any>;

  it("vergrößert Text an der Ecke samt Schrift, an der Seite nur den Rahmen", () => {
    const params = card();
    const t = params.textBlocks[0];
    const adapter = labelAdapter([]);
    const f = adapter.elements(params).find((e) => e.id === t.id)!.frame;
    const bigger = new Map([[t.id, { ...f, width: f.width * 1.5, height: f.height * 1.5 }]]);
    expect(adapter.setFrames(params, bigger, { scaleText: true }).textBlocks[0].fontSizeMm).toBeCloseTo(t.fontSizeMm * 1.5, 1);
    expect(adapter.setFrames(params, bigger).textBlocks[0].fontSizeMm).toBe(t.fontSizeMm);
    expect(params).toEqual(card());
  });

  it("zeigt gezogenen Text sofort an der neuen Stelle", () => {
    const params = card();
    const t = params.textBlocks[0];
    const adapter = labelAdapter([{ id: t.id, frame: t.frame, loops: [[[t.frame.xMm, t.frame.yMm], [t.frame.xMm + 1, t.frame.yMm], [t.frame.xMm, t.frame.yMm + 1]]] }]);
    const f = adapter.elements(params).find((e) => e.id === t.id)!.frame;
    const moved = adapter.setFrames(params, new Map([[t.id, { ...f, x: f.x + 3 }]]));
    expect(adapter.elements(moved).find((e) => e.id === t.id)!.loops[0]![0]![0]).toBeCloseTo(t.frame.xMm + 3);
  });

  it("vergibt nie eine Kennung doppelt", () => {
    const adapter = labelAdapter([]);
    const shape = { name: "Rechteck", loops: [SQUARE] };
    const one = adapter.addShape(card(), shape, frame(0, 0, 5, 5))!;
    const two = adapter.addShape(one.value, shape, frame(0, 0, 5, 5))!;
    const again = adapter.addShape(adapter.remove(two.value, [one.id]), shape, frame(0, 0, 5, 5))!;
    expect(again.id).not.toBe(two.id);
    expect(freeBlockId([{ id: "qr-2" }], "qr")).toBe("qr-3");
  });

  it("behält Verschobenes, wenn sich die Schildgröße ändert", () => {
    const base = card();
    base.textBlocks[0].frame.xMm = 10;
    base.shapeBlocks = [{ id: "shape-1", name: "x", loops: [SQUARE], smooth: false, knockout: false, frame: { xMm: 20, yMm: 0, widthMm: 4, heightMm: 4, rotationDeg: 0 } }];
    const next = resizeLabel(base, base, { widthMm: base.size.widthMm * 2 });
    expect(next.textBlocks[0].frame.xMm).toBe(20);
    expect(next.shapeBlocks[0].frame.xMm).toBe(40);
  });

  it("dreht und spiegelt Umrisse richtig herum", () => {
    const loops = mapLoops([SQUARE], frame(50, 50, 100, 100), frame(0, 0, 20, 10, 90));
    const b = boundsOf(loops);
    expect([b.x1 - b.x0, b.y1 - b.y0].map((v) => Math.round(v))).toEqual([10, 20]);
  });
});

describe("Formen, Schriften und Schnittstellen", () => {
  it("kennt nur gültige Formen mit eindeutigen Namen", () => {
    expect(SHAPE_LIBRARY.length).toBeGreaterThan(100);
    expect(new Set(SHAPE_LIBRARY.map((s) => s.id)).size).toBe(SHAPE_LIBRARY.length);
    for (const s of SHAPE_LIBRARY) {
      const b = boundsOf(s.loops);
      expect([b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v)), s.id).toEqual([0, 0, 100, 100]);
    }
  });

  it("verbindet, schneidet, rundet und umrandet", async () => {
    const a = [SQUARE];
    const b = [SQUARE.map(([x, y]): Point => [x + 50, y])];
    const sum = async (...args: Parameters<typeof combineOutlines>) => (await combineOutlines(...args))!.reduce((n, s) => n + area(s), 0);
    expect(await sum("union", [a, b])).toBeCloseTo(15000, -1);
    expect(await sum("subtract", [a, b])).toBeCloseTo(5000, -1);
    expect(await sum("intersect", [a, b])).toBeCloseTo(5000, -1);
    expect(await sum("exclude", [a, b])).toBeCloseTo(10000, -1);
    const round = await sum("round", [a], 10);
    expect(round).toBeLessThan(10000);
    expect(round).toBeGreaterThan(9850);
    expect(await sum("outline", [a], 4)).toBeGreaterThan(1500);
    expect(await combineOutlines("intersect", [a, [SQUARE.map(([x, y]): Point => [x + 500, y])]])).toEqual([]);
    expect(await combineOutlines("split", [[SQUARE, b[0]!.map(([x, y]): Point => [x + 100, y])]])).toHaveLength(2);
    for (const bad of [null, [], [[]], [[[[0, 0], [1, 1]]]], [[[[0, 0], [1, 1], [NaN, 2]]]], [[[[0, 0], [1, 1], [5000, 2]]]]]) expect(parseOutlineShapes(bad)).toBeNull();
  });

  it("zeichnet jede Schrift mit Umlauten und alle Sonderzeichen", () => {
    const fonts = listFontChoices();
    expect(new Set(fonts.map((f) => f.family)).size).toBe(44);
    expect(fonts.filter((f) => f.sample)).toHaveLength(44);
    expect(JSON.parse(readFileSync(FONT_SAMPLE_FILE, "utf8"))).toEqual(drawFontSamples());
    // These ids are stored in projects and must never change their style
    for (const id of ["montserrat", "poppins", "fredoka", "nunito", "oswald", "barlow-condensed", "caveat", "playfair-display", "dejavu-sans-bold", "dejavu-serif-bold", "dejavu-mono-bold"]) {
      expect(fonts.find((f) => f.fontAssetId === `font-${id}`), id).toMatchObject({ bold: true, italic: false });
    }
    expect(fonts.find((f) => f.fontAssetId === "font-dejavu-sans")).toMatchObject({ bold: false, italic: false });
    const seen = new Set<string>();
    for (const f of fonts) {
      const drawn = textOutlines("ÄÖÜäöüß€é 123", f.fontAssetId)!;
      expect(drawn.missing, f.fontAssetId).toEqual([]);
      seen.add(JSON.stringify(drawn.loops[0]));
    }
    expect(seen.size).toBe(fonts.length);
    for (const set of SPECIAL_CHARACTERS) {
      for (const c of set.characters) expect(textOutlines(c, "font-dejavu-sans-bold")!.missing, c).toEqual([]);
    }
  });
});

describe("Symbolbibliothek", () => {
  it("enthält nur vollständige Zeichnungen in bekannten Gruppen, ohne Firmenlogos", () => {
    const symbols = listSymbols();
    expect(symbols.length).toBeGreaterThan(3400);
    expect(new Set(symbols.map((s) => s.id)).size).toBe(symbols.length);
    expect([...new Set(symbols.map((s) => s.group))].sort()).toEqual(SYMBOL_GROUPS.flatMap(({ label, groups }) => groups.map((g) => `${label}: ${g}`)).sort());
    for (const s of symbols) {
      const loops = symbolLoops(s.path);
      const b = boundsOf(loops);
      for (const v of [b.x0, b.y0]) expect(Math.abs(v), s.id).toBeLessThan(1);
      for (const v of [b.x1, b.y1]) expect(Math.abs(v - 100), s.id).toBeLessThan(1);
      expect(loops.every((l) => l.length >= 3), s.id).toBe(true);
      expect(s.ratio, s.id).toBeGreaterThan(0);
    }
    expect(symbols.filter((s) => /\bchrome(book)?\b|youtube|android|google|gmail|iphone|whatsapp/i.test(`${s.label} ${s.words.join(" ")}`)).map((s) => s.id)).toEqual([]);
    expect(symbols.filter((s) => /^s-(apple|facebook|whatsapp|tiktok|paypal|reddit|.*bluetooth.*|adobe|usb.*|duo|g-translate|polymer|flutter-dash)$/.test(s.id))).toEqual([]);
  });

  it("findet Symbole über deutsche und englische Wörter und das Zeichen selbst", () => {
    const first = (query: string) => searchSymbols({ query }).items[0]?.label;
    expect(first("hund")).toBe("Hund");
    expect(searchSymbols({ query: "dog" }).items.map((s) => s.label)).toContain("Hund");
    expect(first("🚀")).toBe("Rakete");
    expect(first("❤️")).toMatch(/Herz/);
    expect(first("schluessel")).toBe(first("schlüssel"));
    expect(first("maedchen")).toBe(first("mädchen"));
    expect(searchSymbols({ query: "qqqq" })).toEqual({ total: 0, items: [] });
    expect(searchSymbols({ query: "!" }).total).toBe(0);
    const group = { group: "Emojis: Tiere & Natur" };
    const { total, items } = searchSymbols(group);
    expect(items).toHaveLength(SYMBOLS_PER_PAGE);
    const last = searchSymbols({ ...group, offset: Math.floor(total / SYMBOLS_PER_PAGE) * SYMBOLS_PER_PAGE }).items;
    expect(last).toHaveLength(total % SYMBOLS_PER_PAGE);
  });
});

describe("Gestaltete Modelle", () => {
  let api: ReturnType<typeof createApiApp>;
  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
  });
  afterAll(async () => {
    await api.app.close();
    api.platform.close();
  });
  const build = (moduleId: string, parameters: unknown, qualityProfile = "preview") =>
    api.platform.geometry.execute({
      revisionId: `design-${Math.random()}`, purpose: "export", moduleId, moduleVersion: moduleId === "core-reference-coupon" ? "1.0.0" : "1.1.0", qualityProfile: qualityProfile as "preview",
      parameters: parameters as Record<string, unknown>,
    }) as Promise<GeometryResult>;
  const blockers = (r: GeometryResult) => r.issues.filter((i) => i.severity === "blocker").map((i) => i.code);
  const volume = (r: GeometryResult, role?: string) => r.parts.filter((p) => !role || p.role === role).reduce((n, p) => n + p.volumeMm3, 0);

  const sign = () => {
    const p = structuredClone(CURATED_LABEL_TEMPLATES.find((t) => t.parameters.marking.mode === "raised" && t.parameters.family === "flat_sign")!.parameters) as Record<string, any>;
    return { ...p, mounting: { kind: "none" }, layout: { ...p.layout, border: null }, textBlocks: [], logoBlocks: [], qrBlocks: [], outline: { kind: "rectangle" }, size: { widthMm: 80, heightMm: 60, thicknessMm: 3 }, marking: { mode: "raised", heightMm: 1 } } as Record<string, any>;
  };
  const shape = (id: string, x: number, w: number, extra = {}) => ({ id, name: id, loops: [SQUARE], smooth: false, knockout: false, frame: { xMm: x, yMm: 0, widthMm: w, heightMm: 10, rotationDeg: 0 }, ...extra });

  it("druckt Formen in genau der Größe ihres Rahmens und spart Ausschnitte aus", async () => {
    const plain = await build("labels", { ...sign(), shapeBlocks: [shape("a", 0, 20)] });
    expect(blockers(plain)).toEqual([]);
    const cut = await build("labels", { ...sign(), shapeBlocks: [shape("a", 0, 20), shape("b", 0, 5, { knockout: true })] });
    expect(volume(plain) - 80 * 60 * 3).toBeCloseTo(20 * 10 * 1, 0);
    expect(volume(plain) - volume(cut)).toBeCloseTo(5 * 10 * 1, 0);
    expect((plain.metadata!.designItems as any[]).map((d) => d.id)).toEqual(["a"]);
    expect(boundsOf(plain.metadata!.designOutline as Point[][])).toEqual({ x0: -40, y0: -30, x1: 40, y1: 30 });
  });

  it("meldet Formen über dem Rand", async () => {
    expect(blockers(await build("labels", { ...sign(), shapeBlocks: [shape("a", 38, 20)] })).length).toBeGreaterThan(0);
  });

  it("baut aus jeder Außenform eine druckbare Platte", async () => {
    for (const s of OUTLINE_SHAPES) {
      const params = setLabelOutline(sign(), `shape:${s.id}`);
      const r = await build("labels", { ...params, shapeBlocks: [] });
      expect(blockers(r), s.id).toEqual([]);
      expect(r.parts.every((p) => p.manifold), s.id).toBe(true);
      expect(r.dimensionsMm[0], s.id).toBeCloseTo(80, 0);
    }
  }, 60_000);

  it("setzt die gewählte Schrift in jedem Generator mit Text", async () => {
    const samples: Array<[string, Record<string, unknown>]> = [
      ["core-reference-coupon", { lengthMm: 60, widthMm: 26, heightMm: 5, holeDiameterMm: 6, labelText: "Anna", labelDepthMm: 0.8, includeHardwareReference: false, colorHex: "#2A3B4C", accentColorHex: "#E87A3E" }],
      ["swap-tags", { labelText: "Anna" }],
      ["gadgets-3d", { gadgetFamily: "whistle", monogramText: "SOS" }],
      ["tabletop-games", { gameFamily: "poker_chip", valueText: "25" }],
      ["din-signs", { captionText: "ACHTUNG" }],
      ["organizer-systems", { organizerFamily: "gridfinity_bin", labelText: "M3" }],
      ["stamp-craft", { primaryText: "Danke" }],
      ["hinge-box", { lidText: "Anna" }],
      ["brick-builder", { mode: "single_brick", singleBrick: { kind: "labeled_tile", studsX: 6, studsY: 2, platesH: 1, labelText: "ANNA", colorHex: "#CC0000" } }],
    ];
    const mesh = (r: GeometryResult) => JSON.stringify(r.parts.map((p) => [p.volumeMm3.toFixed(3), p.mesh?.vertexCount]));
    for (const [moduleId, parameters] of samples) {
      const plain = await build(moduleId, parameters);
      const other = await build(moduleId, { ...parameters, textFontId: "font-pacifico" });
      const unknown = await build(moduleId, { ...parameters, textFontId: "font-gibt-es-nicht" });
      expect(blockers(other), moduleId).toEqual(blockers(plain));
      expect(mesh(other), moduleId).not.toBe(mesh(plain));
      expect(mesh(unknown), moduleId).toBe(mesh(plain));
    }
  }, 60_000);

  it("schlägt den Farbwechsel nur vor, wenn er geht", async () => {
    const raised = await build("labels", { ...sign(), shapeBlocks: [shape("a", 0, 20)] });
    const plan = planColors(raised.parts);
    expect(plan.kind).toBe("swap");
    if (plan.kind === "swap") expect(plan.swaps.map((s) => s.atMm)).toEqual([3]);
    const flush = await build("labels", { ...sign(), marking: { mode: "flush_inlay", depthMm: 0.8, clearanceNormalMm: 0.1 }, shapeBlocks: [shape("a", 0, 20)] });
    expect(planColors(flush.parts)).toEqual({ kind: "mixed", apart: false });
  });

  it("schätzt Material zwischen Hohlkörper und Vollkörper", () => {
    const cube = (color: string, x: number, size: number): GeometryPart => {
      const positions = [0, 1].flatMap((z) => [0, 1].flatMap((y) => [0, 1].flatMap((i) => [x + i * size, y * size, z * size])));
      const indices = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
      return { partId: color, nameKey: "", role: "body", meshRef: "", colorHex: color, transform: [], boundsMm: { min: [x, 0, 0], max: [x + size, size, size], size: [size, size, size] }, materialRegionIds: [], volumeMm3: size ** 3, manifold: true, mesh: { positions, indices, vertexCount: 8, triangleCount: 12 } };
    };
    const [full] = estimateMaterial([cube("#ff0000", 0, 20)], "PLA", 100, 20);
    expect(full!.grams).toBeCloseTo(8 * 1.24);
    expect(full!.euros).toBeCloseTo(full!.grams * 0.02);
    expect(full!.metres).toBeCloseTo(8000 / (Math.PI * 0.875 ** 2) / 1000);
    const [light] = estimateMaterial([cube("#ff0000", 0, 20)], "PLA", 0, 20);
    expect(light!.grams).toBeCloseTo((2400 * 0.85 * 1.24) / 1000);
    expect(planColors([cube("#ff0000", 0, 20)])).toEqual({ kind: "single" });
    expect(planColors([cube("#ff0000", 0, 20), cube("#00ff00", 30, 20)])).toEqual({ kind: "mixed", apart: true });
    expect(estimateMaterial([], "PLA", 15, 20)).toEqual([]);
  });

  it("antwortet Mitgliedern auf Text und Verbinden und weist Unsinn ab", async () => {
    const headers = memberHeaders(api);
    const post = (url: string, payload: unknown) => api.app.inject({ method: "POST", url: `/api/v1/public/design/${url}`, headers, payload: payload as object });
    const text = await post("text", { text: "Grüße", fontId: "font-lobster" });
    expect(text.statusCode).toBe(200);
    expect(text.json().ratio).toBeGreaterThan(1);
    expect((await post("text", { text: "  " })).statusCode).toBe(422);
    expect((await post("text", { text: "漢" })).json().message).toContain("漢");
    expect((await post("combine", { operation: "union", shapes: [[SQUARE]] })).json().shapes).toHaveLength(1);
    expect((await post("combine", { operation: "explode", shapes: [[SQUARE]] })).statusCode).toBe(422);
    expect((await post("combine", { operation: "union", shapes: "x" })).statusCode).toBe(422);
    const fonts = await api.app.inject({ method: "GET", url: "/api/v1/public/fonts" });
    expect(fonts.json().items[0]).toMatchObject({ fontAssetId: expect.any(String), sample: { d: expect.any(String) } });
  });
});
