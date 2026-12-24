import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CABINET_LABEL_RELIEF_MM, applyTagSocket, craftFlatKind, encodeTagPath, isTagRelief, newCabinetItem, piecesFor, readCabinetFile, setTagMount, flatTagThickness, writeCabinetFile,
  type CabinetPlan, type GeometryPart, type GeometryResult, type TagLayer, type TagPoint,
} from "@funkonext/contracts";
import { contrastRatio, getManifoldWasm, withManifoldScope } from "@funkonext/geometry";
import {
  CURATED_BRICK_TEMPLATES, CURATED_CRAFT_TEMPLATES, CURATED_DIN_SIGN_TEMPLATES, CURATED_KEYCHAIN_TEMPLATES, CURATED_ORGANIZER_TEMPLATES, CURATED_SWAP_TAG_TEMPLATES,
  DEFAULT_TAG_PARAMS, buildCabinetSolid, buildKeychainCatalog,
} from "@funkonext/module-labels";
import { createApiApp } from "../apps/api/src/app.js";

type Params = Record<string, any>;
const VERSIONS: Record<string, string> = { "keychain-tags": "1.2.0", "core-reference-coupon": "1.0.0" };

describe("Mit und ohne Relief", () => {
  let api: ReturnType<typeof createApiApp>;
  let wasm: Awaited<ReturnType<typeof getManifoldWasm>>;

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
    wasm = await getManifoldWasm();
  });
  afterAll(async () => {
    await api.app.close();
    api.platform.close();
  });

  const build = (moduleId: string, parameters: Params) =>
    api.platform.geometry.execute({
      revisionId: `relief-${Math.random()}`, purpose: "export", moduleId, moduleVersion: VERSIONS[moduleId] ?? "1.1.0",
      qualityProfile: "standard", parameters,
    } as never) as Promise<GeometryResult>;
  const codes = (r: GeometryResult, ...severities: string[]) => r.issues.filter((i) => severities.includes(i.severity)).map((i) => i.code);
  const top = (p: GeometryPart) => p.boundsMm.max[2];
  const height = (r: GeometryResult) => Math.max(...r.parts.map(top)) - Math.min(...r.parts.map((p) => p.boundsMm.min[2]));
  const inserts = (r: GeometryResult) => r.parts.filter((p) => p.role === "insert");

  /** Open or empty parts and volume that two colours share. */
  const faults = (r: GeometryResult): string[] => {
    const solids = r.parts.map((p) => {
      const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(p.mesh!.positions), triVerts: new Uint32Array(p.mesh!.indices) });
      mesh.merge();
      return new wasm.Manifold(mesh);
    });
    const found: string[] = [];
    solids.forEach((s, i) => {
      if (String(s.status()) !== "NoError" || s.volume() <= 0) found.push(`${r.parts[i]!.partId} ist nicht dicht`);
      for (let k = i + 1; k < solids.length; k++) {
        const shared = s.intersect(solids[k]!);
        if (shared.volume() > 0.05) found.push(`${r.parts[i]!.partId} und ${r.parts[k]!.partId} teilen sich ${shared.volume().toFixed(2)} mm³`);
        shared.delete();
      }
    });
    solids.forEach((s) => s.delete());
    return found;
  };

  /** Builds every template twice; without relief nothing may get worse. */
  async function compare(moduleId: string, templates: ReadonlyArray<{ slug: string; parameters: unknown }>, check?: (raised: GeometryResult, flat: GeometryResult, slug: string, bad: string[]) => void) {
    const bad: string[] = [];
    for (const t of templates) {
      const raised = await build(moduleId, t.parameters as Params);
      const flat = await build(moduleId, { ...(t.parameters as Params), flatMarking: true });
      const known = codes(raised, "blocker", "error", "warning");
      const added = codes(flat, "blocker", "error", "warning").filter((c) => !known.includes(c));
      if (added.length > 0) bad.push(`${t.slug}: ${added.join(", ")}`);
      for (const fault of faults(flat)) bad.push(`${t.slug}: ${fault}`);
      if (height(flat) > height(raised) + 1e-3) bad.push(`${t.slug}: höher als mit Relief`);
      check?.(raised, flat, t.slug, bad);
    }
    expect(bad).toEqual([]);
  }

  it("Schilder: jede Vorlage hat ohne Relief genau die Dicke der Platte und behält alle Farbteile", async () => {
    await compare("din-signs", CURATED_DIN_SIGN_TEMPLATES, (raised, flat, slug, bad) => {
      const plate = flat.parts.find((p) => p.partId === "sign_plate")!;
      const marks = flat.parts.filter((p) => p.partId !== "sign_plate");
      if (marks.length === 0 || flat.parts.length !== raised.parts.length) bad.push(`${slug}: Teile fehlen`);
      for (const p of marks) if (Math.abs(top(p) - top(plate)) > 1e-3) bad.push(`${slug}: ${p.partId} ist nicht bündig`);
    });
  }, 240_000);

  it("Organizer, Wechselschilder und Steine: jede Vorlage baut ohne Relief dicht und ohne überschnittene Farben", async () => {
    await compare("organizer-systems", CURATED_ORGANIZER_TEMPLATES);
    await compare("swap-tags", CURATED_SWAP_TAG_TEMPLATES);
    await compare("brick-builder", CURATED_BRICK_TEMPLATES);
  }, 240_000);

  it("Stempel und Handwerk: Schilder behalten ihr Motiv, Druckflächen werden glatt, Relief-Werkzeuge bleiben unverändert", async () => {
    await compare("stamp-craft", CURATED_CRAFT_TEMPLATES, (raised, flat, slug, bad) => {
      const p = CURATED_CRAFT_TEMPLATES.find((t) => t.slug === slug)!.parameters as Params;
      const kind = craftFlatKind(p.craftKind, p.outputMode);
      if (kind === null && flat.inputDigest !== raised.inputDigest) bad.push(`${slug}: verändert sich, obwohl es keine Wahl gibt`);
      if (kind === "inlay" && inserts(flat).length !== inserts(raised).length) bad.push(`${slug}: Schrift oder Motiv fehlt`);
    });
  }, 240_000);

  it("Schlüsselanhänger: jede Vorlage bleibt ohne Relief in der Dicke des Körpers und behält ihre Farben", async () => {
    const templates = CURATED_KEYCHAIN_TEMPLATES.map((t) => {
      const p = { ...DEFAULT_TAG_PARAMS, ...(t.parameters as Params) } as Params;
      return { slug: t.slug, parameters: p };
    });
    await compare("keychain-tags", templates, (raised, flat, slug, bad) => {
      const thickness = Number(templates.find((t) => t.slug === slug)!.parameters.thicknessMm);
      if (height(flat) > Math.max(thickness, 0) + 1e-3 && height(flat) > height(raised) - 0.19) bad.push(`${slug}: noch ${height(flat).toFixed(2)} mm hoch`);
      const colors = (r: GeometryResult) => new Set(r.parts.map((p) => p.colorHex)).size;
      if (colors(flat) < colors(raised)) bad.push(`${slug}: Farbe fehlt`);
    });
  }, 600_000);

  it("Rückseitenteile und Steckpassprobe behalten ihre Zapfen", async () => {
    const parts = buildKeychainCatalog().filter((e) => /rueckseite-|steckpassprobe-/.test(e.slug));
    expect(parts.length).toBeGreaterThanOrEqual(16);
    let pins = 0;
    for (const e of parts) {
      const layers = e.parameters.layers as TagLayer[];
      if (layers.some(isTagRelief)) continue;
      const [raised, flat] = [await build("keychain-tags", e.parameters), await build("keychain-tags", { ...e.parameters, flatMarking: true })];
      expect(height(flat), e.slug).toBeCloseTo(height(raised), 3);
      expect(flat.parts.map((p) => p.volumeMm3), e.slug).toEqual(raised.parts.map((p) => p.volumeMm3));
      if (layers.some((l) => l.op === "relief")) pins++;
    }
    expect(pins).toBeGreaterThanOrEqual(16);
  }, 120_000);

  it("Ohne die Wahl bleibt alles beim Alten, und nur „ohne Relief“ wird gespeichert", async () => {
    for (const [moduleId, t] of [
      ["din-signs", CURATED_DIN_SIGN_TEMPLATES[0]!], ["organizer-systems", CURATED_ORGANIZER_TEMPLATES[0]!], ["swap-tags", CURATED_SWAP_TAG_TEMPLATES[0]!],
      ["brick-builder", CURATED_BRICK_TEMPLATES[0]!], ["stamp-craft", CURATED_CRAFT_TEMPLATES[0]!],
    ] as const) {
      const plain = await build(moduleId, t.parameters as unknown as Params);
      for (const value of [false, "true", 1, null]) expect((await build(moduleId, { ...t.parameters, flatMarking: value })).inputDigest, `${moduleId} ${value}`).toBe(plain.inputDigest);
      expect((await build(moduleId, { ...t.parameters, flatMarking: true })).inputDigest, moduleId).not.toBe(plain.inputDigest);
    }
  }, 60_000);

  it("Magnettaschen: das Motiv trifft auch bei der dünnsten Platte nicht auf die Taschen", async () => {
    for (const plateThicknessMm of [1.6, 2, 2.6, 4]) {
      const r = await build("din-signs", { ...CURATED_DIN_SIGN_TEMPLATES[0]!.parameters, mountingKind: "magnet_pockets", plateThicknessMm, flatMarking: true });
      expect(codes(r, "blocker", "error"), String(plateThicknessMm)).toEqual([]);
      expect(faults(r), String(plateThicknessMm)).toEqual([]);
      for (const p of r.parts.filter((q) => q.partId !== "sign_plate")) {
        expect(top(p)).toBeCloseTo(top(r.parts[0]!), 3);
        expect(p.boundsMm.size[2]).toBeGreaterThanOrEqual(0.199);
      }
    }
  });

  it("gleiche Farbe für Fläche und Motiv wird ohne Relief gemeldet, mit Relief nicht", async () => {
    const one = "#112233";
    const cases: Array<[string, Params, string]> = [
      ["din-signs", { ...CURATED_DIN_SIGN_TEMPLATES[0]!.parameters, materials: { plateHex: one, symbolHex: one } }, "SIGN.FLAT_SAME_COLOR"],
      ["organizer-systems", { ...CURATED_ORGANIZER_TEMPLATES[0]!.parameters, materials: { bodyHex: one, labelHex: one } }, "ORG.FLAT_SAME_COLOR"],
      ["swap-tags", { ...CURATED_SWAP_TAG_TEMPLATES.find((t) => t.slug === "magnet-wechselanhaenger")!.parameters, materials: { carrierHex: one, plateHex: one, textHex: one } }, "LABEL.FLAT_SAME_COLOR"],
      ["stamp-craft", { ...CURATED_CRAFT_TEMPLATES.find((t) => t.slug === "pflanzenschild-tomate")!.parameters, materials: { primaryHex: one, secondaryHex: one, accentHex: one } }, "CRAFT.FLAT_SAME_COLOR"],
      ["core-reference-coupon", { ...coupon, colorHex: one, accentColorHex: one }, "CORE.FLAT_SAME_COLOR"],
    ];
    for (const [moduleId, parameters, code] of cases) {
      expect(codes(await build(moduleId, parameters), "warning"), moduleId).not.toContain(code);
      expect(codes(await build(moduleId, { ...parameters, flatMarking: true }), "warning").filter((c) => c === code), moduleId).toEqual([code]);
    }
  });

  it("Fliesen: die feste Schriftfarbe weicht ohne Relief aus, wenn sie auf dem Stein nicht zu sehen wäre", async () => {
    const tile = CURATED_BRICK_TEMPLATES.find((t) => t.slug === "klemmbaustein-beschriftete-fliese")!.parameters as unknown as Params;
    const ink = async (colorHex: string, extra: Params = {}) =>
      inserts(await build("brick-builder", { ...tile, singleBrick: { ...tile.singleBrick, colorHex }, ...extra }))[0]!.colorHex!;
    expect(await ink("#F8FAFC")).toBe("#F8FAFC");
    expect(await ink("#2563EB", { flatMarking: true })).toBe("#F8FAFC");
    for (const colorHex of ["#F8FAFC", "#FFFFFF", "#EAB308", "#F97316", "#808080"]) {
      expect(contrastRatio(await ink(colorHex, { flatMarking: true }), colorHex), colorHex).toBeGreaterThanOrEqual(2);
    }

    // In a set every tile gets a colour that stands out from itself
    const bricks = ["#F8FAFC", "#1E293B", "#F97316"].map((colorHex, i) => ({ id: `t${i}`, kind: "labeled_tile", studsX: 2, studsY: 2, platesH: 1, x: i * 3, y: 0, z: 0, rotationDeg: 0, colorHex, labelText: "A" }));
    const set = { ...tile, mode: "assembly_set", bricks };
    expect(inserts(await build("brick-builder", set)).map((p) => p.colorHex)).toEqual(["#F97316"]);
    const flat = await build("brick-builder", { ...set, flatMarking: true });
    expect(faults(flat)).toEqual([]);
    expect(inserts(flat).map((p) => p.colorHex)).toEqual(["#F97316", "#1E293B"]);
  });

  const coupon: Params = {
    lengthMm: 60, widthMm: 26, heightMm: 5, holeDiameterMm: 6, labelText: "Anna", labelDepthMm: 0.8, includeHardwareReference: false, colorHex: "#2A3B4C", accentColorHex: "#E87A3E",
  };

  it("fast gleiche Farben, einfarbige Anhänger und sehr dünne Farbe über Taschen werden gemeldet, Stempel ohne Relief haben keinen Abdruck", async () => {
    const sign = { ...CURATED_DIN_SIGN_TEMPLATES[0]!.parameters, flatMarking: true };
    const colored = async (plateHex: string, mark: string) => codes(await build("din-signs", { ...sign, materials: { plateHex, borderHex: mark, symbolHex: mark } }), "warning");
    expect(await colored("#FFFFFF", "#F8FAFC")).toContain("SIGN.FLAT_SAME_COLOR");
    expect(await colored("#D32F2F", "#2E7D32")).not.toContain("SIGN.FLAT_SAME_COLOR");
    const word = { ...DEFAULT_TAG_PARAMS, ...(CURATED_KEYCHAIN_TEMPLATES.find((t) => t.parameters.family === "word")!.parameters as Params) };
    expect(codes(await build("keychain-tags", { ...word, flatMarking: true }), "warning")).not.toContain("TAG.FLAT_SAME_COLOR");
    expect(codes(await build("keychain-tags", { ...word, colors: ["#112233", "#F2B84B", "#112233"], word: { ...word.word, border: true }, flatMarking: true }), "warning")).toContain("TAG.FLAT_SAME_COLOR");
    const plain = { ...word, colors: ["#112233", "#112233", "#112233"] };
    expect(codes(await build("keychain-tags", { ...plain, flatMarking: true }), "warning")).toContain("TAG.FLAT_SAME_COLOR");
    expect(codes(await build("keychain-tags", plain), "warning")).not.toContain("TAG.FLAT_SAME_COLOR");
    const magnet = CURATED_SWAP_TAG_TEMPLATES.find((t) => t.slug === "magnet-wechselanhaenger")!.parameters as unknown as Params;
    for (const [plateThicknessMm, told] of [[2.6, true], [2.9, false]] as const) {
      expect(codes(await build("swap-tags", { ...magnet, plateThicknessMm, flatMarking: true }), "info").includes("LABEL.FLAT_SHALLOW"), String(plateThicknessMm)).toBe(told);
    }
    const shallow = await build("swap-tags", { ...magnet, magnetDepthMm: 1, plateThicknessMm: 1.5, flatMarking: true });
    expect(shallow.issues.find((i) => i.code === "LABEL.FLAT_SHALLOW")!.suggestedAction).toContain("2,3 mm");
    expect(codes(await build("swap-tags", { ...magnet, magnetDepthMm: 1, plateThicknessMm: 2.3, flatMarking: true }), "info")).not.toContain("LABEL.FLAT_SHALLOW");
    for (const [plateThicknessMm, told] of [[1.6, true], [2, false]] as const) {
      expect(codes(await build("din-signs", { ...sign, mountingKind: "magnet_pockets", plateThicknessMm }), "info").includes("SIGN.FLAT_SHALLOW"), String(plateThicknessMm)).toBe(told);
    }
    const stamp = CURATED_CRAFT_TEMPLATES.find((t) => t.slug === "makers-mark-handstempel-rund")!.parameters as unknown as Params;
    const [head, preview] = [await build("stamp-craft", { ...stamp, flatMarking: true }), await build("stamp-craft", { ...stamp, flatMarking: true, previewImpression: true })];
    expect(preview.inputDigest).toBe(head.inputDigest);
  });

  it("Einfacher Anhänger: ohne Relief genau so dick wie der Körper", async () => {
    const [raised, flat] = [await build("core-reference-coupon", coupon), await build("core-reference-coupon", { ...coupon, flatMarking: true })];
    expect(height(raised)).toBeCloseTo(5.8, 3);
    expect(height(flat)).toBeCloseTo(5, 3);
    expect(flat.parts.map((p) => p.partId)).toEqual(raised.parts.map((p) => p.partId));
    expect(flat.parts[1]!.boundsMm.size[2]).toBeCloseTo(0.6, 3);
    expect(faults(flat)).toEqual([]);
  });

  it("Schlüsselanhänger: Aufsätze, QR-Codes und Taschen auf der Rückseite vertragen sich mit der glatten Front", async () => {
    const box: TagPoint[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const layer = (id: string, op: TagLayer["op"], w: number, h: number, extra: Partial<TagLayer> = {}): TagLayer =>
      ({ id, name: id, op, path: encodeTagPath([box]), x: 0, y: 0, w, h, angle: 0, depth: 0.8, ...extra });
    const plate = layer("body", "add", 60, 30, { role: "base" });
    const tag = (layers: TagLayer[], extra: Params = {}) => ({ ...DEFAULT_TAG_PARAMS, family: "design", thicknessMm: 3.8, layers, flatMarking: true, ...extra });

    // A dome, and two overlapping reliefs of which the higher one wins
    for (const layers of [
      [plate, layer("dome", "relief", 20, 12, { solid: "dome", depth: 3 })],
      [plate, layer("high", "relief", 20, 12, { depth: 2, material: 1 }), layer("low", "relief", 30, 6, { depth: 0.8, material: 2 })],
      [plate, layer("code", "relief", 22, 22, { qr: "https://example.org", material: 2 })],
    ]) {
      const r = await build("keychain-tags", tag(layers));
      expect(codes(r, "blocker", "error"), layers[1]!.id).toEqual([]);
      expect(faults(r), layers[1]!.id).toEqual([]);
      expect(height(r), layers[1]!.id).toBeCloseTo(3.8, 3);
      expect(r.parts.length, layers[1]!.id).toBeGreaterThan(1);
      if (layers[1]!.id === "high") expect(r.parts.find((p) => p.partId === "tag_color_2")!.volumeMm3).toBeCloseTo(20 * 12 * 0.6, 0);
    }

    const round = Array.from({ length: 48 }, (_, i): TagPoint => [Math.cos((i * Math.PI) / 24), Math.sin((i * Math.PI) / 24)]);
    const motif = layer("motif", "relief", 30, 14, { path: encodeTagPath([round]) });
    const magnet = setTagMount([plate, motif], { kind: "magnet8" })!;
    const thicknessMm = Math.max(2, flatTagThickness({ family: "design", layers: magnet }));
    expect(codes(await build("keychain-tags", tag(magnet, { thicknessMm })), "blocker", "error", "warning")).toEqual([]);
    const word = DEFAULT_TAG_PARAMS.word;
    for (const fastening of ["glue", "screw", "press"] as const) {
      const [raised, flat] = [undefined, true as const].map((flatMarking) => applyTagSocket({ family: "design", word, layers: [plate, motif], thicknessMm: 1.6, flatMarking }, fastening)!);
      expect(flat!.thicknessMm).toBeGreaterThanOrEqual(raised!.thicknessMm);
      expect(codes(await build("keychain-tags", tag(flat!.layers, { thicknessMm: flat!.thicknessMm })), "blocker", "error", "warning"), fastening).toEqual([]);
    }
  });

  it("Schrankschild: ohne Relief ist die Schrift vertieft, die Datei behält die Wahl und alte Dateien bleiben gleich", async () => {
    const measure = (flat: boolean) => withManifoldScope((w) => {
      const item = newCabinetItem("label", 1, { label: "Schrauben", h: 3, ...(flat ? { flatMarking: true as const } : {}) });
      const plan: CabinetPlan = { schema: 1, name: "Test", room: { w: 600, d: 400, h: 200, clearance: 2, snap: 10 }, printer: "generic-300", margin: 5, groupSlots: false, items: [item], nextId: 2 };
      const piece = piecesFor(item, plan)[0]!;
      const solid = buildCabinetSolid(w, item, piece)!;
      const box = solid.boundingBox();
      return { top: box.max[2] as number, planned: piece.h, volume: solid.volume() as number, plan, item };
    });
    const [raised, flat] = [await measure(false), await measure(true)];
    expect(raised.top).toBeCloseTo(3 + CABINET_LABEL_RELIEF_MM, 3);
    expect(flat.top).toBeCloseTo(3, 3);
    for (const m of [raised, flat]) expect(m.planned).toBeCloseTo(m.top, 3);
    expect(flat.volume).toBeLessThan(flat.item.w * flat.item.d * 3);

    const [old, kept] = [writeCabinetFile(raised.plan), writeCabinetFile(flat.plan)];
    expect(old).not.toContain("flatMarking");
    const read = readCabinetFile(kept);
    expect(read.ok && read.plan.items[0]!.flatMarking).toBe(true);
  });
});
