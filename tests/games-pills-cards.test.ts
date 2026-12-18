import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DRAWING_STARTERS,
  FIGURE_STARTERS,
  MAX_DRAWING_AREAS,
  MAX_DRAWING_POINTS,
  MAX_FIGURE_PARTS,
  buildContactPayload,
  contactFromTexts,
  modelNotice,
  normalizeDrawing,
  normalizeFigureParts,
  parseContactPayload,
  simplifyStroke,
  type GeometryPart,
  type GeometryResult,
} from "@funkonext/contracts";
import { CURATED_VECTOR_ICONS, getManifoldWasm } from "@funkonext/geometry";
import {
  CURATED_BUSINESS_CARD_TEMPLATES,
  CURATED_GAME_TEMPLATES,
  CURATED_PILL_TEMPLATES,
  dieLabels,
  dominoTiles,
  gameParams,
} from "@funkonext/module-labels";
import { createApiApp } from "../apps/api/src/app.js";
import { SYMBOL_OPTIONS } from "../apps/web/src/symbol-options.js";

describe("Spiele, Pillendosen und Visitenkarten", () => {
  let api: ReturnType<typeof createApiApp>;
  let wasm: Awaited<ReturnType<typeof getManifoldWasm>>;
  const handles: Array<{ delete(): void }> = [];

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
    wasm = await getManifoldWasm();
  });
  afterAll(async () => {
    for (const h of handles) h.delete();
    await api.app.close();
    api.platform.close();
  });

  const build = (moduleId: string, parameters: unknown) =>
    api.platform.geometry.execute({
      revisionId: `neu-${Math.random()}`, purpose: "export", moduleId, moduleVersion: "1.1.0", qualityProfile: "standard",
      parameters: parameters as Record<string, unknown>,
    }) as Promise<GeometryResult>;
  const codes = (r: GeometryResult, ...severities: string[]) => r.issues.filter((i) => severities.includes(i.severity)).map((i) => i.code);
  const keep = <T extends { delete(): void }>(h: T): T => {
    handles.push(h);
    return h;
  };
  const solid = (part: GeometryPart) => {
    const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(part.mesh!.positions), triVerts: new Uint32Array(part.mesh!.indices) });
    mesh.merge();
    return keep(new wasm.Manifold(mesh));
  };
  const part = (r: GeometryResult, id: string) => r.parts.find((p) => p.partId === id)!;

  it("jede neue Vorlage baut dicht, ohne Sperre und ohne überschnittene Farben", async () => {
    const all = [
      ...CURATED_GAME_TEMPLATES.map((t) => ["tabletop-games", t.slug, t.parameters] as const),
      ...CURATED_PILL_TEMPLATES.map((t) => ["organizer-systems", t.slug, t.parameters] as const),
      ...CURATED_BUSINESS_CARD_TEMPLATES.map((t) => ["labels", t.slug, t.parameters] as const),
    ];
    const bad: string[] = [];
    for (const [moduleId, slug, parameters] of all) {
      const r = await build(moduleId, parameters);
      const found = codes(r, "blocker", "error").concat(codes(r, "warning").filter((c) => c.startsWith("CORE.")));
      if (found.length > 0) bad.push(`${slug}: ${found.join(", ")}`);
      const solids = r.parts.map(solid);
      solids.forEach((s, i) => {
        if (String(s.status()) !== "NoError" || s.volume() <= 0) bad.push(`${slug}: ${r.parts[i]!.partId} ist nicht dicht`);
        for (const other of solids.slice(i + 1)) if (keep(s.intersect(other)).volume() > 0.05) bad.push(`${slug}: Teile überschneiden sich`);
      });
    }
    expect(bad).toEqual([]);
  }, 240_000);

  it("Würfel: gegenüberliegende Seiten ergeben beim W6 sieben und beim W20 einundzwanzig", () => {
    for (const [kind, sum] of [["d6", 7], ["d8", 9], ["d12", 13], ["d20", 21]] as const) {
      const faces = dieLabels(kind, 24);
      expect(faces.length).toBe(sum - 1);
      for (const face of faces) {
        const opposite = faces.find((f) => f.normal.reduce((s: number, v: number, i: number) => s + v * face.normal[i]!, 0) < -0.99)!;
        expect(Number.parseInt(face.text, 10) + Number.parseInt(opposite.text, 10), `${kind} ${face.text}`).toBe(sum);
      }
    }
  });

  it("die Symbolauswahl bietet genau die Symbole an, die es gibt", () => {
    expect(SYMBOL_OPTIONS.map(([id]) => id).sort()).toEqual(CURATED_VECTOR_ICONS.map((i) => i.id).sort());
  });

  it("ein Dominospiel hat 28 verschiedene Steine", () => {
    const tiles = dominoTiles();
    expect(new Set(tiles.map(([a, b]) => [a, b].sort().join("|"))).size).toBe(28);
    expect(tiles.length).toBe(28);
  });

  it("eigene Figuren: Baukasten und alle Zeichnungen bauen, eine leere Zeichnung sperrt den Download", async () => {
    for (const s of FIGURE_STARTERS) {
      const r = await build("tabletop-games", gameParams({ gameFamily: "game_figure", figureKind: "stack", figureParts: s.parts }));
      expect(codes(r, "blocker", "error"), s.id).toEqual([]);
    }
    for (const s of DRAWING_STARTERS) {
      const r = await build("tabletop-games", gameParams({ gameFamily: "game_figure", figureKind: "drawn", motifSource: "drawing", drawing: s.drawing }));
      expect(codes(r, "blocker", "error"), s.id).toEqual([]);
    }
    const empty = await build("tabletop-games", gameParams({ gameFamily: "game_figure", figureKind: "drawn", motifSource: "drawing", drawing: { mirror: false, foot: false, areas: [] } }));
    expect(codes(empty, "blocker")).toContain("GAME.DRAWING_EMPTY");
  }, 60_000);

  it("eigene Figuren: unbrauchbare Eingaben werden begrenzt statt übernommen", () => {
    const parts = normalizeFigureParts([{ shape: "__proto__", bottomMm: 1e9, topMm: Number.NaN, heightMm: -5 }, null, "x", ...Array(40).fill({ shape: "ball", bottomMm: 10 })]);
    expect(parts.length).toBeLessThanOrEqual(MAX_FIGURE_PARTS);
    expect(parts[0]).toEqual({ shape: "round", bottomMm: 60, topMm: 60, heightMm: 1, accent: false });
    const drawing = normalizeDrawing({ areas: Array(99).fill({ kind: "evil", points: Array(999).fill([500, -500]) }) });
    expect(drawing.areas.length).toBe(MAX_DRAWING_AREAS);
    expect(drawing.areas[0]!.points.length).toBe(MAX_DRAWING_POINTS);
    expect(drawing.areas[0]!.points[0]).toEqual([100, 0]);
    expect(drawing.areas[0]!.kind).toBe("fill");
    const circle = Array.from({ length: 300 }, (_, i): [number, number] => [50 + 30 * Math.cos(i / 48), 50 + 30 * Math.sin(i / 48)]);
    expect(simplifyStroke(circle).length).toBeLessThan(30);
  });

  it("Pillendose: der Deckel gleitet in die Führung und lässt sich nicht nach oben abheben", async () => {
    const r = await build("organizer-systems", { ...CURATED_PILL_TEMPLATES[1]!.parameters, pillDays: 1 });
    const box = solid(part(r, "organizer_body"));
    const lid = solid(part(r, "organizer_lids"));
    const [b, l] = [box.boundingBox(), lid.boundingBox()];
    const placed = (pull: number, lift: number) =>
      keep(keep(lid.translate([(b.min[0] + b.max[0] - l.min[0] - l.max[0]) / 2, b.min[1]! - l.min[1]! - pull, b.max[2]! - 2.2 - l.min[2]! + lift])).intersect(box)).volume();
    expect(placed(0, 0)).toBeLessThan(0.01);
    expect(placed(0, 0.8)).toBeGreaterThan(5);
    expect(placed(0, 1.6)).toBeGreaterThan(5);
  });

  it("Pillendose: Größen von 1 × 7 bis 4 × 7, große auf zwei Platten, Tage und Zeiten auf den Deckeln", async () => {
    for (let pillRows = 1; pillRows <= 4; pillRows++) {
      const p = { organizerFamily: "pill_box", pillRows };
      const first = await build("organizer-systems", p);
      expect(codes(first, "blocker", "error")).toEqual([]);
      const plates = (first.metadata as any).pillPlate.plates;
      expect(plates).toBe(pillRows === 4 ? 2 : 1);
      const lids = plates === 2 ? await build("organizer-systems", { ...p, pillPlate: 2 }) : first;
      expect(solid(part(lids, "organizer_lids")).decompose().map(keep).length).toBe(7);
      expect(part(lids, "organizer_label").volumeMm3).toBeGreaterThan(20);
    }
    const wild = await build("organizer-systems", { organizerFamily: "pill_box", pillRows: 99, pillTimes: ["x", {}], pillDayLabels: "1,".repeat(500), pillCellMm: -4 });
    expect(wild.parts.length).toBeGreaterThan(0);
  }, 60_000);

  it("Pillenteiler: Klinge und Oberteil berühren das Unterteil nicht, die Schneide reicht bis unter die Tablette", async () => {
    const r = await build("organizer-systems", CURATED_PILL_TEMPLATES.find((t) => t.slug.startsWith("pillenteiler"))!.parameters);
    const base = solid(part(r, "organizer_body"));
    const cap = keep(solid(part(r, "organizer_lids")).rotate([180, 0, 0]));
    const [b, c] = [base.boundingBox(), cap.boundingBox()];
    const mid = (box: typeof b, axis: 0 | 1) => (box.min[axis]! + box.max[axis]!) / 2;
    const closed = keep(cap.translate([mid(b, 0) - mid(c, 0), mid(b, 1) - mid(c, 1), 3 - c.min[2]!]));
    expect(keep(closed.intersect(base)).volume()).toBeLessThan(0.01);
    // Blade of 62 × 19 × 0.65 mm, pushed all the way into its slot
    const edgeZ = closed.boundingBox().max[2]! - 2.4 - 19;
    const profile = keep(new wasm.CrossSection([[[-31, 0], [31, 0], [17, 19], [-17, 19]]]));
    const blade = keep(keep(keep(profile.extrude(0.65)).rotate([90, 0, 0])).translate([mid(b, 0), mid(b, 1) + 0.325, edgeZ]));
    expect(keep(blade.intersect(base)).volume()).toBeLessThan(0.01);
    expect(keep(blade.intersect(closed)).volume()).toBeLessThan(0.01);
    // Nothing of the base lies above the edge where the tablet sits, and the edge is hidden inside the cap
    expect(edgeZ).toBeLessThan(3 + 8.8);
    expect(edgeZ - closed.boundingBox().min[2]!).toBeGreaterThanOrEqual(7.9);
  });

  it("Hinweise: Pillendose und Pillenteiler nennen Kinder, Beipackzettel und Apotheke", () => {
    expect(modelNotice("organizer-systems", "Pillendose 2 × 7")).toMatch(/nicht kindersicher.*Apotheke/);
    expect(modelNotice("organizer-systems", "Pillenteiler Blau")).toMatch(/scharf.*Beipackzettel/);
  });

  it("Visitenkarte: der Kontakt übersteht Sonderzeichen und wird aus dem gedruckten Code gelesen", async () => {
    const contact = { name: "Zoë Müller; Söhne", job: "Bau: Holz, Metall", phone: "+49301234567", email: "zoe@example.com", website: "https://example.com/a?b=1,2" };
    const payload = buildContactPayload({ ...contact, phone: "+49 30 / 123-4567", website: "example.com/a?b=1,2" });
    expect(parseContactPayload(payload)).toEqual(contact);
    expect(buildContactPayload({ name: "Nur Name" })).toBe("MECARD:N:Nur Name;;");
    expect(parseContactPayload("https://example.com").name).toBe("");

    const p = structuredClone(CURATED_BUSINESS_CARD_TEMPLATES[0]!.parameters);
    p.qrBlocks[0]!.payload = payload;
    const r = await build("labels", p);
    expect(codes(r, "blocker", "error")).toEqual([]);
    const check = (r.metadata as any).qrChecks[0];
    expect(check).toMatchObject({ digitalDecodePassed: true, decodedPayload: payload });
    expect(check.moduleWidthMm).toBeGreaterThan(0.46);
  });

  it("Visitenkarte: übernimmt Name, Beruf und Kontaktwege aus den Texten", () => {
    expect(contactFromTexts(["Alex\nBeispiel", "Design", "+49 30 1234567\nalex@example.com\nwww.example.com"])).toEqual({
      name: "Alex Beispiel", job: "Design", phone: "+49 30 1234567", email: "alex@example.com", website: "www.example.com",
    });
    expect(contactFromTexts(["Alex Beispiel\nDesign"])).toMatchObject({ name: "Alex Beispiel", job: "Design" });
    expect(contactFromTexts([])).toMatchObject({ name: "", job: "" });
  });
});
