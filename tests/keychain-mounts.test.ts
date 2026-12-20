import { describe, expect, it } from "vitest";
import {
  DEFAULT_TAG_WORD, TAG_MOUNTS, TAG_MOUNT_PLACES, applyTagSocket, canAddTagSocket, canUseTagMount, dockTagMounts, encodeTagPath, normalizeTagEdges, normalizeTagLayers, normalizeTagMount, resolveTagEdges,
  scaleTagEdges, scaleTagLayers, setTagEdges, setTagMount, tagEdgeLimit, tagEdgeRuns, tagMountState, tagMountThickness, tagSocket,
  type GeometryResult, type TagEdge, type TagLayer, type TagPoint,
} from "@funkonext/contracts";
import { evaluateContentSafety, extractUserTextFromParameters } from "@funkonext/core";
import { DEFAULT_TAG_PARAMS, createKeychainTagsModuleImplementation, normalizeKeychainTagParameters } from "@funkonext/module-labels";
import { listKeychainDesigns } from "../packages/modules/labels/src/keychain-designs.js";
import { tagAdapter } from "../apps/web/src/keychain-adapter.js";

const module = createKeychainTagsModuleImplementation();
const build = (parameters: object): Promise<GeometryResult> => Promise.resolve(module.buildGeometry({
  requestId: "t", revisionId: "t", purpose: "export", moduleId: "keychain-tags", moduleVersion: module.manifest.moduleVersion, qualityProfile: "standard",
  parameters: { ...DEFAULT_TAG_PARAMS, ...parameters },
} as never));
const volume = (r: GeometryResult) => r.parts.reduce((sum, p) => sum + p.volumeMm3!, 0);
const codes = (r: GeometryResult) => r.issues.map((i) => i.code.replace("TAG.", ""));
const outlineOf = (r: GeometryResult) => (r.metadata as { designOutline: TagPoint[][] }).designOutline;

const box: TagPoint[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const round = Array.from({ length: 64 }, (_, i): TagPoint => [Math.cos((i * Math.PI) / 32), Math.sin((i * Math.PI) / 32)]);
const layer = (id: string, op: TagLayer["op"], w: number, h: number, extra: Partial<TagLayer> = {}): TagLayer =>
  ({ id, name: id, op, path: encodeTagPath([extra.role === "bore" ? round : box]), x: 0, y: 0, w, h, angle: 0, depth: 0.8, ...extra });
const plate = layer("body", "add", 60, 30, { role: "base" });
const eye = layer("eye", "cut", 6, 6, { role: "bore", x: -24 });
const fastenings = (layers: readonly TagLayer[]) => layers.filter((l) => l.role === "fastener");

describe("Befestigungen am Anhänger", () => {
  it("erkennt die Befestigungen der übernommenen Vorlagen samt ihrer Position", () => {
    const found = listKeychainDesigns().flatMap((d) => {
      const state = tagMountState(normalizeTagLayers((d.parameters() as { layers: unknown }).layers));
      return state ? [`${d.slug}: ${state.kind} ${state.place}`] : [];
    });
    expect(found).toEqual([
      "anhaenger-doppellasche-links-und-rechts: ring both", "anhaenger-bandsteg-oben-links-und-rechts: strap top-pair", "anhaenger-vierpunkt-schild-m3: holes corners",
      "anhaenger-schraubschild-m4-beidseitig: holes both", "anhaenger-schraubschild-m5-oben-und-unten: holes vertical", "anhaenger-klebemarke-24-12-mm: adhesive left",
      "anhaenger-magnetmarke-10-mm: magnet12 left", "anhaenger-magnetmarke-8-mm: magnet8 left", "anhaenger-gurtstege-oben-und-unten: webbing vertical",
      "anhaenger-gurtschild-werkzeug: strap top", "anhaenger-wandschild-schraubadapter: holes both",
    ]);
  });

  it("jede Befestigung sitzt an jeder Position fest am Körper, mit freier Öffnung", async () => {
    const wrong: string[] = [];
    for (const { id, type } of TAG_MOUNTS) {
      for (const place of type === "pocket" ? TAG_MOUNT_PLACES.slice(0, 1) : TAG_MOUNT_PLACES) {
        const layers = setTagMount([plate], { kind: id, place: place.id })!;
        expect(normalizeTagLayers(layers)).toEqual(layers);
        const r = await build({ family: "design", layers, thicknessMm: Math.max(3.8, tagMountThickness(layers)) });
        if (codes(r).length || r.parts.length !== 1 || tagMountState(layers)?.place !== place.id) wrong.push(`${id} ${place.id}: ${codes(r)}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it("setzt Laschen auch an einen Schriftzug, der den Buchstaben folgt", async () => {
    const word = { ...DEFAULT_TAG_WORD, base: "contour", eye: "none" };
    const plain = await build({ family: "word", word, layers: [] });
    const layers = setTagMount([], { kind: "ring", place: "both" }, true)!;
    const r = await build({ family: "word", word, layers });
    expect(codes(r)).toEqual([]);
    expect(r.dimensionsMm[0]! - plain.dimensionsMm[0]!).toBeGreaterThan(20);
    // The generator finds the place, so the design window does not offer them for moving
    expect(tagAdapter([]).elements({ family: "word", layers, colors: ["#000000", "#111111", "#222222"] } as never)).toEqual([]);
  });

  it("schließt die Öse für die erste Befestigung und öffnet sie beim Abwählen wieder", () => {
    const open = (layers: readonly TagLayer[]) => layers.some((l) => l.role === "bore" && !l.hidden);
    const lugs = setTagMount([plate, eye], { kind: "ring", place: "left" })!;
    expect(open(lugs)).toBe(false);
    const kept = setTagMount(lugs.map((l) => (l.id === "eye" ? eye : l)), { kind: "strap", place: "right" })!;
    expect([open(kept), fastenings(kept).length]).toEqual([true, 1]);
    expect(setTagMount(lugs, null)).toEqual([plate, eye]);
  });

  it("wandert beim Ändern der Breite mit dem Rand mit, aber nicht nach dem Verschieben von Hand", () => {
    const layers = setTagMount([plate], { kind: "ring", place: "right" })!;
    const wide = dockTagMounts(layers, scaleTagLayers(layers, 1.5));
    const [before, after] = [fastenings(layers)[0]!, fastenings(wide)[0]!];
    expect(after.x - before.x).toBeCloseTo(15, 2);
    expect([after.w, after.h]).toEqual([before.w, before.h]);
    const moved = layers.map((l) => (l.role === "fastener" ? { ...l, y: 5 } : l));
    expect(tagMountState(moved)?.place).toBeNull();
    expect(dockTagMounts(moved, moved)).toEqual(moved);
  });

  it("öffnet die Öse wieder, wenn die letzte Befestigung im Gestaltungsfenster gelöscht wird", () => {
    const adapter = tagAdapter([]);
    const value = { ...DEFAULT_TAG_PARAMS, family: "design", layers: setTagMount([plate, eye], { kind: "ring", place: "both" })! } as never;
    const ids = fastenings((value as { layers: TagLayer[] }).layers).map((l) => l.id);
    const one = adapter.remove(value, [ids[0]!]) as { layers: TagLayer[] };
    expect(one.layers.find((l) => l.id === "eye")?.hidden).toBe(true);
    expect((adapter.remove(one as never, [ids[1]!]) as { layers: TagLayer[] }).layers).toEqual([plate, eye]);
  });

  it("übernommene Vorlagen ohne gemerkte Position behalten beim Ändern der Breite ihren Randabstand", async () => {
    for (const slug of ["anhaenger-schraubschild-m4-beidseitig", "anhaenger-doppellasche-links-und-rechts", "anhaenger-vierpunkt-schild-m3"]) {
      const params = listKeychainDesigns().find((d) => d.slug === slug)!.parameters() as { layers: TagLayer[] };
      const layers = dockTagMounts(params.layers, scaleTagLayers(params.layers, 0.75));
      const state = tagMountState(layers)!;
      expect(state.place, slug).toBe(tagMountState(params.layers)!.place);
      expect(codes(await build({ ...params, layers })).filter((c) => /^EYE|THIN|COVERED/.test(c)), slug).toEqual(codes(await build(params)).filter((c) => /^EYE|THIN|COVERED/.test(c)));
    }
  });

  it("Taschen sitzen am Schriftzug mittig, egal wo die Öse ist", async () => {
    for (const side of ["none", "left", "top"]) {
      for (const kind of ["magnet8", "adhesive"] as const) {
        const word = { ...DEFAULT_TAG_WORD, text: "Fabelhaft", base: "capsule", eye: side };
        expect(codes(await build({ family: "word", word, thicknessMm: 5, layers: setTagMount([], { kind }, true)! })).filter((c) => c.startsWith("POCKET")), `${kind} ${side}`).toEqual([]);
      }
    }
  });

  it("hält bei Schraubenlöchern Randabstand und Mittenabstand ein", () => {
    const at = (settings: object) => fastenings(setTagMount([plate], { kind: "holes", place: "both", widthMm: 3.4, ...settings })!).map((l) => l.x);
    expect(at({ marginMm: 3 })).toEqual([-25.3, 25.3]);
    expect(at({ spacingMm: 32 })).toEqual([-16, 16]);
  });

  it("Tasche und Aufnahme auf der Rückseite schließen sich aus", () => {
    const pocket = setTagMount([plate], { kind: "magnet8" })!;
    expect(tagMountThickness(pocket)).toBeGreaterThan(2.15);
    expect(canAddTagSocket(pocket, "glue")).toBe(false);
    const params = applyTagSocket({ ...DEFAULT_TAG_PARAMS, family: "design", layers: [plate] } as never, "glue") as { layers: TagLayer[] } | null;
    expect(tagSocket(params!.layers)).toBeTruthy();
    expect([canUseTagMount(params!.layers, "magnet8"), canUseTagMount(params!.layers, "ring")]).toEqual([false, true]);
  });

  it("meldet eine verdeckte Öffnung und begrenzt fremde Angaben", async () => {
    const layers = setTagMount([plate], { kind: "ring", place: "right" })!;
    const covered = layers.map((l) => (l.role === "fastener" ? { ...l, x: 25 } : l));
    expect(codes(await build({ family: "design", layers: covered }))).toContain("MOUNT_COVERED");
    expect(normalizeTagMount({ kind: "ring", place: "left", slide: 1e9, turn: Number.NaN, marginMm: "x" })).toEqual({ kind: "ring", place: "left", slide: 100 });
    // Names of kinds, places and edges must never trip the check for texts
    const stored = { layers: TAG_MOUNTS.flatMap(({ id }) => TAG_MOUNT_PLACES.flatMap((p) => fastenings(setTagMount([plate], { kind: id, place: p.id })!))), edges: [{ on: "outer", side: "bottom", kind: "chamfer", sizeMm: 1 }] };
    expect(evaluateContentSafety(extractUserTextFromParameters(stored)).matches).toEqual([]);
    for (const bad of [null, 3, {}, { kind: "constructor", place: "left" }, { kind: "ring", place: "toString" }]) expect(normalizeTagMount(bad)).toBeUndefined();
  });
});

describe("Einzelne Kanten des Anhängers", () => {
  const flat = { family: "design", thicknessMm: 4, bevelMm: 0, bodyProfile: "flat", layers: [layer("body", "add", 40, 20, { role: "base" })] };
  const removed = async (edges: TagEdge[]) => volume(await build(flat)) - volume(await build({ ...flat, edges }));

  it("teilt den Umriss an Ecken und am Übergang zu Rundungen", async () => {
    const runs = tagEdgeRuns(outlineOf(await build({ ...flat, layers: [...flat.layers, { ...eye, x: 0 }] })));
    expect(runs.map((r) => `${r.label} ${r.lengthMm.toFixed(0)}`)).toEqual([
      "Außenrand, Kante 1 20", "Außenrand, Kante 2 40", "Außenrand, Kante 3 20", "Außenrand, Kante 4 40", "Öffnung 1, umlaufend 19",
    ]);
  });

  it("trägt genau das ab, was Radius und Fase verlangen", async () => {
    for (const size of [1, 2]) {
      // Along the rim the section, less what the corners count twice
      expect(Math.abs((await removed([{ on: "outer", side: "top", kind: "chamfer", sizeMm: size }])) / (60 * size ** 2 - (4 * size ** 3) / 3) - 1)).toBeLessThan(0.01);
      expect(Math.abs((await removed([{ on: "outer", side: "top", kind: "round", sizeMm: size }])) / (120 * size ** 2 * (1 - Math.PI / 4)) - 1)).toBeLessThan(0.07);
    }
    expect(await removed([{ on: [0, 10], side: "bottom", kind: "chamfer", sizeMm: 1 }])).toBeCloseTo(20, 0);
  });

  it("merkt sich einen ganzen Rand als solchen und nimmt einzelne Kanten davon aus", async () => {
    const runs = tagEdgeRuns(outlineOf(await build(flat)));
    const all = setTagEdges(runs, [], new Set([0, 1, 2, 3]), "top", "round", 1);
    expect(all).toEqual([{ on: "outer", side: "top", kind: "round", sizeMm: 1 }]);
    const without = setTagEdges(runs, all, new Set([1]), "top", "none", 1);
    expect(resolveTagEdges(runs, without, "top").treatments.map((t) => t?.kind)).toEqual(["round", undefined, "round", "round"]);
    expect(setTagEdges(runs, without, new Set([0, 1, 2, 3]), "top", "none", 1)).toEqual([]);
    const other = setTagEdges(runs, without, new Set([2]), "bottom", "chamfer", 0.6);
    expect(resolveTagEdges(runs, other, "bottom").treatments.filter(Boolean)).toEqual([{ kind: "chamfer", sizeMm: 0.6, whole: false }]);
    expect(resolveTagEdges(runs, other, "top")).toEqual(resolveTagEdges(runs, without, "top"));
  });

  it("findet eine einzelne Kante nach dem Ändern der Breite wieder", async () => {
    const edges: TagEdge[] = [{ on: [20, 0], side: "top", kind: "round", sizeMm: 1 }];
    const wide = { ...flat, layers: scaleTagLayers(flat.layers, 1.5) };
    expect(codes(await build({ ...wide, edges: scaleTagEdges(edges, 1.5) }))).not.toContain("EDGE_GONE");
    expect(codes(await build({ ...wide, edges }))).toContain("EDGE_GONE");
  });

  it("unterscheidet eine Öffnung in der Mitte vom Außenrand", async () => {
    const disc = { ...flat, layers: [layer("disc", "add", 40, 40, { role: "base", path: encodeTagPath([round]) }), { ...eye, x: 0, w: 8, h: 8 }] };
    const plain = await build(disc);
    const runs = tagEdgeRuns(outlineOf(plain));
    const hole = runs.findIndex((r) => r.rim === "holes");
    expect(runs.map((r) => r.at)).toEqual([[0, 0], [0, 0]]);
    const edges: TagEdge[] = [{ on: runs[hole]!.at, rim: "holes", side: "top", kind: "chamfer", sizeMm: 1 }];
    expect(resolveTagEdges(runs, edges, "top").treatments.map(Boolean)).toEqual(runs.map((r) => r.rim === "holes"));
    // Ring of a triangle around the hole: 2π · (4 + 1/3) / 2
    expect(Math.abs((volume(plain) - volume(await build({ ...disc, edges }))) / 13.6 - 1)).toBeLessThan(0.05);
  });

  it("wirkt auch zusätzlich zu Profil und Fase des ganzen Körpers", async () => {
    const edges: TagEdge[] = [{ on: "outer", side: "top", kind: "round", sizeMm: 2 }];
    for (const change of [{ bevelMm: 0.6 }, { bodyProfile: "stepped" }, { bodyProfile: "faceted" }, { bodyProfile: "chamfer" }, { bodyProfile: "dome" }]) {
      const plate60 = { ...flat, ...change, layers: [plate] };
      expect(volume(await build(plate60)) - volume(await build({ ...plate60, edges })), JSON.stringify(change)).toBeGreaterThan(80);
    }
  });

  it("sagt, wenn eine Kante ein Motiv am Rand abschneidet", async () => {
    const line = layer("line", "relief", 39, 0.6, { y: 9 });
    const edges: TagEdge[] = [{ on: "outer", side: "top", kind: "round", sizeMm: 1.5 }];
    expect(codes(await build({ ...flat, layers: [...flat.layers, line], edges }))).toContain("EDGE_MOTIF");
    expect(codes(await build({ ...flat, layers: [...flat.layers, { ...line, y: 0 }], edges }))).not.toContain("EDGE_MOTIF");
  });

  it("begrenzt den Aufwand für verschlungene Umrisse", async () => {
    const star = (n: number) => layer("star", "add", 60, 60, { role: "base", path: encodeTagPath([Array.from({ length: n }, (_, i): TagPoint => {
      const [a, r] = [(i * 2 * Math.PI) / n, i % 2 ? 0.8 : 1];
      return [r * Math.cos(a), r * Math.sin(a)];
    })]) });
    const edges = (["top", "bottom"] as const).map((side): TagEdge => ({ on: "outer", side, kind: "round", sizeMm: 3 }));
    expect(codes(await build({ ...flat, thicknessMm: 8, layers: [star(1000)] }))).toEqual([]);
    const start = performance.now();
    expect(codes(await build({ ...flat, thicknessMm: 8, layers: [star(1000)], edges }))).toContain("TOO_INTRICATE");
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("teilt die Stufen unter Kanten mit verschiedenen Maßen auf", async () => {
    const n = 80;
    const path = encodeTagPath([Array.from({ length: n }, (_, i): TagPoint => {
      const [a, r] = [(i * 2 * Math.PI) / n, i % 2 ? 0.97 : 1];
      return [r * Math.cos(a), r * Math.sin(a)];
    })]);
    const big = { ...flat, thicknessMm: 8, layers: [layer("star", "add", 120, 120, { role: "base", path })] };
    const plain = await build(big);
    const edges = tagEdgeRuns(outlineOf(plain)).flatMap((r, i) => (["top", "bottom"] as const).map((side): TagEdge =>
      ({ on: r.at, rim: r.rim, side, kind: i % 2 ? "round" : "chamfer", sizeMm: Math.round((0.2 + i * 0.035) * 100) / 100 })));
    expect(edges).toHaveLength(160);
    const r = await build({ ...big, edges });
    expect(volume(r)).toBeLessThan(volume(plain) - 100);
    // With steps of their own there were several hundred slabs, too many to calculate
    expect(codes(r)).not.toContain("TOO_INTRICATE");
    expect(r.parts).toHaveLength(1);
  });

  it("verkleinert zu große Maße, der Körper bleibt ganz", async () => {
    const narrow = [layer("body", "add", 40, 4, { role: "base" }), layer("head", "add", 14, 14, { x: -18, joint: true })];
    const edges = (["top", "bottom"] as const).map((side): TagEdge => ({ on: "outer", side, kind: "round", sizeMm: 3 }));
    const r = await build({ ...flat, layers: narrow, edges });
    expect(codes(r)).toContain("EDGE_REDUCED");
    expect(r.parts).toHaveLength(1);
    expect(r.dimensionsMm[2]).toBeCloseTo(4, 2);
    expect(tagEdgeLimit({ lengthMm: 40, closed: false }, 2)).toBe(1.6);
    // A short piece limits only itself, not the rim it belongs to
    expect([tagEdgeLimit({ lengthMm: 1, closed: false }, 4), tagEdgeLimit({ lengthMm: 1, closed: false }, 4, true)]).toEqual([0.4, 3]);
  });

  it("nimmt nur gültige Angaben an, alte Anhänger bleiben unverändert", async () => {
    expect(normalizeTagEdges("x")).toEqual([]);
    expect(normalizeTagEdges([null, { on: "outer", side: "left", kind: "round" }, { on: "outer", side: "top", kind: "none" }, { on: [Number.NaN, 1], side: "top", kind: "round" },
      { on: [1, 2], side: "top", kind: "chamfer", sizeMm: 99 }, { on: "holes", side: "bottom", kind: "round", sizeMm: "x" }]))
      .toEqual([{ on: [1, 2], side: "top", kind: "chamfer", sizeMm: 3 }, { on: "holes", side: "bottom", kind: "round", sizeMm: 1 }]);
    expect(normalizeTagEdges(Array.from({ length: 5000 }, () => ({ on: "outer", side: "top", kind: "round", sizeMm: 1 })))).toHaveLength(160);
    const { edges: _e, ...old } = DEFAULT_TAG_PARAMS;
    expect(normalizeKeychainTagParameters(old as never).edges).toEqual([]);
  });
});
