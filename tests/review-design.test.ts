import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildContactPayload, normalizeDrawing, parseContactPayload, type GeometryResult } from "@funkonext/contracts";
import { CURATED_GAME_TEMPLATES, CURATED_LABEL_TEMPLATES, CURATED_ORGANIZER_TEMPLATES } from "@funkonext/module-labels";
import { combineOutlines, getManifoldWasm, outlinesTooTangled, textOutlines } from "@funkonext/geometry";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";

type Point = [number, number];
/** Repeatable "random" points. */
const scatter = (count: number): Point[] => {
  let seed = 7;
  const next = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 100;
  return Array.from({ length: count }, (): Point => [next(), next()]);
};
const comb = (count: number): Point[] => [
  ...Array.from({ length: count / 2 }, (_, i): Point[] => [[(i * 200) / count, 90], [(i * 200 + 100) / count, 10]]).flat(),
  [100, 0],
  [0, 0],
];
const rect = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

describe("Befunde der unabhängigen Prüfung: Zeichnen, Schilder, Spiele", () => {
  let api: ApiAppResult;
  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
    await getManifoldWasm();
  });
  afterAll(async () => {
    await api.app.close();
    api.platform.close();
  });

  const post = async (url: string, payload: object) => {
    const started = performance.now();
    const res = await api.app.inject({ method: "POST", url: `/api/v1/public/design/${url}`, payload });
    return { status: res.statusCode, code: res.json().code as string | undefined, ms: performance.now() - started };
  };
  const build = (moduleId: string, parameters: unknown) =>
    api.platform.geometry.execute({
      revisionId: "r", purpose: "preview", moduleId, moduleVersion: "1.1.0", qualityProfile: "preview", parameters: parameters as Record<string, unknown>,
    }) as Promise<GeometryResult>;
  const blockers = (r: GeometryResult) => r.issues.filter((i) => i.severity === "blocker").map((i) => i.code);

  describe("Rechenzeit", () => {
    it("lehnt verknotete und zu dichte Umrisse schnell ab", async () => {
      for (const [operation, loop, amount] of [["union", scatter(4000), 0], ["offset", comb(4000), 50], ["round", comb(4000), 5]] as const) {
        const res = await post("combine", { operation, shapes: [[loop]], amount });
        expect([res.status, res.code]).toEqual([422, "DESIGN.SHAPES_TOO_INTRICATE"]);
        expect(res.ms).toBeLessThan(400);
      }
      expect((await post("combine", { operation: "union", shapes: [[scatter(9000)]] })).code).toBe("DESIGN.SHAPES_INVALID");
    });

    it("lässt übliche Formen und lange Texte durch", async () => {
      const stripes = Array.from({ length: 40 }, (_, i) => [rect(i * 2.5, 0, 1.2, 100)]);
      const text = textOutlines("Herzlichen Glückwunsch zum Geburtstag", "font-dejavu-serif-bold")!.loops;
      expect(await combineOutlines("union", [...stripes, text])).toHaveLength(1);
      expect(await combineOutlines("offset", [text], 2)).not.toBeNull();
      expect(outlinesTooTangled([scatter(120)])).toBe(false);
    });

    it("schützt auch Schilder und Spielfiguren vor solchen Zeichnungen", async () => {
      const label = structuredClone(CURATED_LABEL_TEMPLATES[0]!.parameters) as unknown as Record<string, unknown>;
      const frame = { xMm: 0, yMm: 0, widthMm: 20, heightMm: 20, rotationDeg: 0 };
      label.shapeBlocks = Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, name: "x", loops: [scatter(400)], smooth: true, knockout: false, frame }));
      const game = CURATED_GAME_TEMPLATES.find((t) => t.parameters.gameFamily === "game_figure")!.parameters;
      const areas = Array.from({ length: 20 }, () => ({ kind: "fill", smooth: true, points: scatter(120) }));
      for (const [moduleId, parameters, code] of [
        ["labels", label, "LABEL.SHAPES_TOO_INTRICATE"],
        ["tabletop-games", { ...game, figureKind: "drawn", drawing: { mirror: true, foot: false, areas } }, "GAME.DRAWING_TOO_INTRICATE"],
      ] as const) {
        const started = performance.now();
        expect(blockers(await build(moduleId, parameters))).toContain(code);
        expect(performance.now() - started).toBeLessThan(1000);
      }
    });

    it("prüft Texte aus dem Zeichenfenster wie alle anderen Texte", async () => {
      expect((await post("text", { text: "Sieg Heil", fontId: "" })).code).toMatch(/^CORE\.SAFETY|^CORE\.CONTENT/);
      expect((await post("text", { text: "Hallo", fontId: "" })).status).toBe(200);
    });
  });

  describe("Schilder", () => {
    const base = () => {
      const t = CURATED_LABEL_TEMPLATES.find((x) => x.parameters.marking.mode === "raised" && x.parameters.family === "flat_sign")!;
      return {
        ...structuredClone(t.parameters),
        layout: { ...t.parameters.layout, border: null },
        textBlocks: [], logoBlocks: [], qrBlocks: [],
        size: { widthMm: 80, heightMm: 80, thicknessMm: 3 },
        shapeBlocks: [{ id: "a", name: "x", loops: [rect(0, 0, 100, 100)], smooth: false, knockout: false, frame: { xMm: 0, yMm: -4, widthMm: 8, heightMm: 8, rotationDeg: 0 } }],
      };
    };

    it("verlangt rund um Löcher und Magnettaschen Material, auch bei Sternen und Pfeilen", async () => {
      const outline = (shapeId: string) => ({ kind: "shape" as const, shapeId });
      const hanging = (xMm: number, yMm: number) => ({ family: "hanging_sign", mounting: { kind: "hanging", holes: [{ xMm, yMm, diameterMm: 5 }] } });
      const codes = async (shapeId: string, mounting: object) => blockers(await build("labels", { ...base(), outline: outline(shapeId), ...mounting }));
      expect(await codes("star-5", hanging(0, 22))).toEqual([]);
      expect(await codes("star-5", hanging(0, 33))).toEqual(["LABEL.HOLE_EDGE_TOO_CLOSE"]);
      expect(await codes("star-5", hanging(-34, 34))).toEqual(["LABEL.HOLE_EDGE_TOO_CLOSE"]);
      expect(await codes("arrow-right", hanging(-34, 34))).toEqual(["LABEL.HOLE_EDGE_TOO_CLOSE"]);
      const { family, mounting } = CURATED_LABEL_TEMPLATES.find((t) => t.parameters.mounting.kind === "magnet")!.parameters;
      const pocket = (mounting as { pockets: object[] }).pockets[0]!;
      const magnet = { family, mounting: { ...mounting, pockets: [{ ...pocket, xMm: 30, yMm: 30, depthMm: 1.2 }] } };
      expect(await codes("star-5", magnet)).toContain("LABEL.HOLE_EDGE_TOO_CLOSE");
    });

    it("erlaubt eine Form um QR-Code und Loch, wenn dort alles ausgespart ist", async () => {
      const qr = CURATED_LABEL_TEMPLATES.flatMap((t) => t.parameters.qrBlocks)[0]!;
      const frame = (size: number, yMm = 0) => ({ xMm: 0, yMm, widthMm: size, heightMm: size, rotationDeg: 0 });
      const shape = (id: string, knockout: boolean, size: number) => ({ id, name: "x", loops: [rect(0, 0, 100, 100)], smooth: false, knockout, frame: frame(size) });
      const sign = (cutout: boolean) => ({
        ...base(),
        size: { widthMm: 100, heightMm: 100, thicknessMm: 3 },
        outline: { kind: "rectangle" },
        mounting: { kind: "none" },
        qrBlocks: [{ ...qr, frame: frame(50) }],
        shapeBlocks: [shape("voll", false, 80), ...(cutout ? [shape("aus", true, 54)] : [])],
      });
      expect(blockers(await build("labels", sign(false)))).toContain("LABEL.QR_QUIET_ZONE_VIOLATION");
      expect(blockers(await build("labels", sign(true)))).toEqual([]);
    });
  });

  it("macht aus Kontaktdaten wählbare Nummern und ganze Zeichen", () => {
    const phone = (value: string) => parseContactPayload(buildContactPayload({ phone: value })).phone;
    expect(phone("+49 (0)30 1234567")).toBe("+49301234567");
    expect(phone("0049 (0) 30 1234567")).toBe("0049301234567");
    expect(phone("(030) 1234567")).toBe("0301234567");
    const name = parseContactPayload(buildContactPayload({ name: `${"a".repeat(59)}😀b` })).name;
    expect(name).toBe(`${"a".repeat(59)}😀`);
  });

  it("erkennt eine andere Schrift als anderes Modell und hält sie im Projekt fest", async () => {
    const parameters = CURATED_GAME_TEMPLATES.find((t) => t.parameters.gameFamily === "poker_chip")!.parameters as unknown as Record<string, unknown>;
    const digest = async (textFontId?: string) => (await build("tabletop-games", { ...parameters, textFontId })).inputDigest;
    const [standard, named, serif] = [await digest(), await digest("font-dejavu-sans-bold"), await digest("font-dejavu-serif-bold")];
    expect(named).toBe(standard);
    expect(serif).not.toBe(standard);

    const { identity, projects } = api.platform;
    const { userId } = identity.register({ email: "schrift@review.test", password: "Password1234!", displayName: "S" });
    api.platform.db.db.prepare("UPDATE users SET account_state = 'active' WHERE id = ?").run(userId);
    const actor = { userId, role: "user", accountState: "active", mfaVerified: false } as never;
    const { projectId } = projects.create(actor, {
      title: "Chip", moduleId: "tabletop-games", moduleVersion: "1.1.0", parameters: { ...parameters, textFontId: "font-dejavu-serif-bold" },
    } as never);
    const { json } = api.platform.db.db.prepare("SELECT dependency_manifest_json AS json FROM project_revisions WHERE project_id = ?").get(projectId) as { json: string };
    expect(JSON.parse(json).fonts.map((f: { fontId: string }) => f.fontId)).toEqual(["font-dejavu-serif-bold", "dejavu-sans-bold"]);
  });

  it("baut den Chip-Ständer für die tatsächliche Dicke beschwerter Chips", async () => {
    const rack = { ...CURATED_GAME_TEMPLATES.find((t) => t.parameters.gameFamily === "chip_rack")!.parameters, chipThicknessMm: 3 };
    const length = async (chipStyle: string) => (await build("tabletop-games", { ...rack, chipStyle })).dimensionsMm[1]!;
    expect(await length("weighted")).toBeGreaterThan((await length("solid")) + rack.chipsPerColumn * 0.3);
  });

  it("lässt den Schiebedeckel auch bei kleinstem Spiel über die Rastnase", async () => {
    const box = CURATED_ORGANIZER_TEMPLATES.find((t) => t.parameters.organizerFamily === "pill_box")!.parameters;
    /** Highest point above the lid's floor in the front strip, away from the side walls. */
    const bump = async (pillFitMm: number) => {
      const body = (await build("organizer-systems", { ...box, pillLayout: "block", pillFitMm })).parts.find((p) => p.partId === "organizer_body")!;
      const heights = new Set<number>();
      const floor = 1.4 + box.pillDepthMm;
      for (let i = 2; i < body.mesh!.positions.length; i += 3) {
        const z = body.mesh!.positions[i]!;
        const y = body.mesh!.positions[i - 1]! - body.boundsMm.min[1];
        if (y > 1 && y < 3.5 && z > floor + 0.02 && z < floor + 0.6) heights.add(z - floor);
      }
      return Math.max(...heights);
    };
    expect(await bump(0.1)).toBeLessThan(0.1 * (2.2 / 1.2));
    expect(await bump(0.3)).toBeCloseTo(0.34, 1);
  });

  it("glättet Formen mit wenigen Punkten wie bisher und behält jeden Punkt", () => {
    const drawing = normalizeDrawing({ areas: [{ kind: "fill", smooth: true, points: scatter(120) }] });
    expect(drawing.areas[0]!.points).toHaveLength(120);
  });
});
