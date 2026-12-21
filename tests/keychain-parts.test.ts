import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GADGET_BODIES, REAR_MODULES, SLIDE_GRIPS, TAG_FASTENINGS, PRESS_GAUGE_CLEARANCES, applyTagSocket, fitWordToSocket, normalizeTagLayers, pressGaugeModels, rearModuleModel, scaleTagLayers, setTagSocket, tagBasePlace, tagFastening, tagPressClearance,
  type GeometryResult, type RearModuleKind, type SlideGrip, type TagFastening, type TagLayer,
} from "@funkonext/contracts";
import { withManifoldScope } from "@funkonext/geometry";
import {
  CURATED_GADGET_TEMPLATES, DEFAULT_GADGET_PARAMS, DEFAULT_TAG_PARAMS, buildKeychainCatalog, createGadgets3dModuleImplementation, createKeychainTagsModuleImplementation,
  normalizeGadgets3dParameters,
} from "@funkonext/module-labels";

type Row = [number, number, number, number];
/** Volume and outer size, computed once with the original generators. */
const reference = JSON.parse(readFileSync(new URL("./fixtures/keychain-parts-reference.json", import.meta.url), "utf8")) as Record<"rear" | "bodies" | "slides", Record<string, Row>>;

const run = (moduleId: string, parameters: object): Promise<GeometryResult> => {
  const module = moduleId === "gadgets-3d" ? createGadgets3dModuleImplementation() : createKeychainTagsModuleImplementation();
  return Promise.resolve(module.buildGeometry({ requestId: "t", revisionId: "t", purpose: "export", moduleId, moduleVersion: "1.1.0", qualityProfile: "standard", parameters } as never));
};
const gadget = (parameters: object) => run("gadgets-3d", { ...DEFAULT_GADGET_PARAMS, ...parameters });
const tag = (parameters: object) => run("keychain-tags", { ...DEFAULT_TAG_PARAMS, ...parameters });
const volume = (r: GeometryResult) => r.parts.reduce((sum, p) => sum + p.volumeMm3!, 0);
const faults = (r: GeometryResult) => r.issues.filter((i) => i.severity !== "info").map((i) => i.code);
const differs = (r: GeometryResult, [v, ...size]: Row, share: number) =>
  Math.abs(volume(r) / v - 1) > share || size.some((s, i) => Math.abs(s - r.dimensionsMm[i]!) > 0.11);

describe("Einkaufschip mit Schiebehalter", () => {
  it("baut denselben Halter wie das Original", async () => {
    const wrong: string[] = [];
    for (const [key, row] of Object.entries(reference.slides)) {
      const [d, t, side, above, ring, long, slideGrip] = key.split("/");
      const r = await gadget({
        gadgetFamily: "coin_slide", carryMode: "holder_only", coinDiameterMm: Number(d), coinThicknessMm: Number(t), coinSideClearanceMm: Number(side),
        coinTopClearanceMm: Number(above), ringMm: Number(ring), ringLengthMm: Number(long), slideGrip,
      });
      if (differs(r, row, 0.003) || faults(r).length) wrong.push(`${key}: ${volume(r).toFixed(0)} ${r.dimensionsMm} statt ${row} ${faults(r)}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("Chip und Halter berühren sich nur an den Rastnocken, die Schienen federn unterschiedlich stark", async () => {
    const overlap = async (slideGrip: SlideGrip) => {
      const p = normalizeGadgets3dParameters({ gadgetFamily: "coin_slide", slideGrip });
      const { buildCoinSlideHolder } = await import("../packages/modules/labels/src/gadget-coin-slide.js");
      return withManifoldScope((wasm: any) => {
        const { holder } = buildCoinSlideHolder(wasm, p);
        const coin = (x: number) => wasm.Manifold.cylinder(p.coinThicknessMm, p.coinDiameterMm / 2, p.coinDiameterMm / 2, 96).translate([x, 0, 1.6 + p.coinTopClearanceMm / 2]);
        return [holder.intersect(coin(0)).volume(), holder.intersect(coin(10)).volume()] as const;
      });
    };
    const passing: number[] = [];
    for (const grip of Object.keys(SLIDE_GRIPS) as SlideGrip[]) {
      const [seated, sliding] = await overlap(grip);
      expect(seated, grip).toBeLessThan(0.01);
      passing.push(sliding);
    }
    expect(passing[0]).toBeGreaterThan(0);
    expect(passing).toEqual([...passing].sort((a, b) => a - b));
  });

  it("fängt unsinnige Eingaben ab und meldet sie", async () => {
    const r = await gadget({ gadgetFamily: "coin_slide", coinDiameterMm: 400, coinThicknessMm: -2, ringMm: Number.NaN, slideGrip: "constructor", monogramText: "ABCDEF" });
    expect(r.issues.filter((i) => i.severity === "blocker")).toEqual([]);
    expect(r.issues.filter((i) => i.code === "GADGET.PARAMETER_CLAMPED" || i.messageParams?.field).length).toBeGreaterThanOrEqual(2);
    expect(r.parts.every((p) => p.manifold)).toBe(true);
  });
});

describe("3D-Körper", () => {
  // The dumbbell lies on a face instead of an edge here, the ball has its pentagons at the corners, where they belong
  const turned = new Set(["soccer_ball", "dumbbell"]);
  // The ears closed the ring of the cat, it sits 2.5 mm higher here
  const raised = new Set(["cat/ring"]);

  it("stimmen in Volumen und Maßen mit dem Original überein und stehen auf dem Bett", async () => {
    const wrong: string[] = [];
    for (const b of GADGET_BODIES) for (const ring of ["none", "ring"]) {
      const r = await gadget({ gadgetFamily: "body", bodyKind: b.id, carryMode: ring === "none" ? "standalone" : "fixed_ring", ringMm: 4.6 });
      const [v, x, y, z] = reference.bodies[`${b.id}/${ring}`]!;
      const row: Row = [v, x, y, z + (raised.has(`${b.id}/${ring}`) ? 2.5 : 0)];
      // Flat rings reach down to the bed here, that adds up to 2 %
      const off = turned.has(b.id) ? Math.abs(volume(r) / row[0] - 1) > 0.06 : differs(r, row, ring === "none" ? 0.003 : raised.has(`${b.id}/${ring}`) ? 0.03 : 0.02);
      const low = Math.min(...r.parts.map((p) => p.boundsMm.min[2]!));
      if (off || faults(r).length || Math.abs(low) > 0.01) wrong.push(`${b.id}/${ring}: ${volume(r).toFixed(0)} ${r.dimensionsMm} statt ${row} ${faults(r)} ${low}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("der Fußball besteht aus 12 gleichen Fünfecken und 20 Sechsecken", async () => {
    const r = await gadget({ gadgetFamily: "body", bodyKind: "soccer_ball", carryMode: "standalone" });
    const faces = new Map<string, number>();
    for (const part of r.parts) {
      const { positions: v, indices: t } = part.mesh!;
      for (let i = 0; i < t.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((d) => v[t[i + k]! * 3 + d]!)) as [number[], number[], number[]];
        const [p, q] = [b, c].map((e) => e.map((n, d) => n - a[d]!)) as [number[], number[]];
        const n = [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!];
        const area = Math.hypot(...n);
        const middle = r.dimensionsMm[2]! / 2;
        const distance = (n[0]! * a[0]! + n[1]! * a[1]! + n[2]! * (a[2]! - middle)) / area;
        // Only the outside, not the seams between the colours
        if (area < 0.02 || distance < 11.3) continue;
        const key = n.map((x) => Math.round((x / area) * 50) + 0).join();
        faces.set(key, (faces.get(key) ?? 0) + area / 2);
      }
    }
    const sizes = [...faces.values()].sort((x, y) => x - y);
    expect(sizes).toHaveLength(32);
    expect(sizes[11]! / sizes[0]!).toBeLessThan(1.01);
    // Same edges: a hexagon has 1.51 times the area of a pentagon
    expect(sizes[12]! / sizes[11]!).toBeCloseTo(1.51, 1);
    expect(sizes[31]! / sizes[12]!).toBeLessThan(1.01);
  });

  it("bleiben in jeder Größe und mit jeder Öse ein Stück", async () => {
    const wrong: string[] = [];
    for (const b of GADGET_BODIES) for (const [bodyScalePct, ringMm] of [[50, 8], [50, 3], [220, 3], [220, 8]]) {
      const r = await gadget({ gadgetFamily: "body", carryMode: "fixed_ring", bodyKind: b.id, bodyScalePct, ringMm });
      // A handle of 22 cm is too long for the bed, that message is right
      if (r.issues.some((i) => i.severity === "blocker" && i.code !== "CORE.BUILD_VOLUME_EXCEEDED")) wrong.push(`${b.id} ${bodyScalePct} % Ø ${ringMm}: ${faults(r)}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("haben in jeder Größe eine Öse, durch die ein Schlüsselring passt", async () => {
    const { buildGadgetBody } = await import("../packages/modules/labels/src/gadget-bodies.js");
    const closed: string[] = [];
    for (const { id } of GADGET_BODIES) for (const scale of [1, 1.5, 2.2]) for (const ring of [3, 4.6, 6.5]) {
      const blocked = await withManifoldScope((wasm: any) => {
        const { parts, hole } = buildGadgetBody(wasm, id, scale, ring);
        const solid = wasm.Manifold.union(parts.filter(Boolean));
        const { at: [x, y, z], axis } = hole!;
        if (axis === "z") return { mm3: solid.intersect(wasm.Manifold.cylinder(800, ring / 2 - 0.1, ring / 2 - 0.1, 24, true).translate([x, y, z])).volume() as number };
        // A key ring of 25 mm with the wire close to the top of the hole
        const r = Math.min(1, ring * 0.3) - 0.05;
        const circle = Array.from({ length: 12 }, (_, i) => [12 + r * Math.cos((i * Math.PI) / 6), r * Math.sin((i * Math.PI) / 6)]);
        const keyRing = wasm.Manifold.revolve([circle], 64).rotate([0, 90, 0]).translate([x, y, z + ring / 2 - r - 0.35 + 12]);
        return { mm3: solid.intersect(keyRing).volume() as number };
      });
      if (blocked.mm3 > 0.1) closed.push(`${id} ${Math.round(scale * 100)} % Ø ${ring}`);
    }
    expect(closed).toEqual([]);
  }, 120_000);

  it("Werkzeuge behalten ihr Maß, unbekannte Formen fallen auf die erste zurück", () => {
    const p = (raw: object) => normalizeGadgets3dParameters({ gadgetFamily: "body", ...raw });
    expect(p({ bodyKind: "bit_driver", bodyScalePct: 200 }).bodyScalePct).toBe(100);
    expect(p({ bodyKind: "heart", bodyScalePct: 999 }).bodyScalePct).toBe(220);
    expect(normalizeGadgets3dParameters({ gadgetFamily: "coin_slide", slideGrip: { toString: null } }).slideGrip).toBe("standard");
    expect(p({ bodyKind: "__proto__" }).bodyKind).toBe("spinning_top");
    expect(p({ carryMode: "removable_holder" }).carryMode).toBe("fixed_ring");
    expect(normalizeGadgets3dParameters({ gadgetFamily: "dice_d6", carryMode: "fixed_ring" }).carryMode).toBe("removable_holder");
  });

  it("alle 41 übernommenen Vorlagen sind fehlerfrei, ihre Maße stimmen", async () => {
    const taken = CURATED_GADGET_TEMPLATES.filter((t) => ["coin_slide", "body"].includes(t.parameters.gadgetFamily));
    expect(taken).toHaveLength(41);
    for (const t of taken) {
      const r = await gadget(t.parameters);
      expect(faults(r), t.slug).toEqual([]);
      expect(t.approximateDimensionsMm, t.slug).toContain(r.dimensionsMm.map((d) => String(Math.round(d * 10) / 10).replace(".", ",")).join(" × "));
    }
  }, 60_000);
});

describe("Rückseite der Anhänger", () => {
  it("Teile stimmen mit dem Original überein", async () => {
    const wrong: string[] = [];
    for (const [key, row] of Object.entries(reference.rear)) {
      const [kind, fastening, span] = key.split("/");
      const r = await tag({ family: "design", ...rearModuleModel(kind as RearModuleKind, fastening as TagFastening, Number(span)) });
      if (differs(r, row, 0.004) || faults(r).length) wrong.push(`${key}: ${volume(r).toFixed(0)} ${r.dimensionsMm} statt ${row} ${faults(r)}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  const base = normalizeTagLayers([{ id: "base", name: "Platte", op: "add", role: "base", path: "-10000,-10000 10000,-10000 10000,10000 -10000,10000", w: 60, h: 30, x: 3, y: 7, angle: 20 }]);
  const socket = (f: TagFastening, clearance?: number): TagLayer[] => normalizeTagLayers(setTagSocket(base, f, tagBasePlace(base)!, clearance));

  it("eine Aufnahme lässt sich setzen, wechseln, einstellen und entfernen", () => {
    const glue = socket("glue");
    expect(tagFastening(glue)).toBe("glue");
    expect(glue.find((l) => l.role === "module-socket")).toMatchObject({ x: 3, y: 7, angle: 20, back: true });
    const moved = glue.map((l) => (l.role === "module-socket" ? { ...l, x: 10 } : l));
    const press = setTagSocket(moved, "press", tagBasePlace(base)!, 0.15);
    expect(tagFastening(press)).toBe("press");
    expect(tagPressClearance(press)).toBe(0.15);
    expect(press.filter((l) => l.back).every((l) => l.x === 10)).toBe(true);
    expect(setTagSocket(press, null, tagBasePlace(base)!)).toEqual(base);
  });

  const square = "-10000,-10000 10000,-10000 10000,10000 -10000,10000";
  const textSize = (r: GeometryResult) => {
    const points = (r.metadata!.designGenerated as Array<{ id: string; loops: number[][][] }>).find((d) => d.id === "word-text")!.loops.flat();
    const [w, h] = [0, 1].map((k) => Math.max(...points.map((q) => q[k]!)) - Math.min(...points.map((q) => q[k]!)));
    return { w: w!, h: h! };
  };
  const problems = (r: GeometryResult) => r.issues.filter((i) => i.severity === "blocker").map((i) => `${i.code} ${i.messageKey}`);

  it("jeder Wechsel der Befestigung bleibt druckbar, auch bei Schriftzügen, flachen Platten und Feldern auf der Vorderseite", async () => {
    const plate = (w: number, h: number, angle = 0) => ({ family: "design" as const, layers: normalizeTagLayers([
      { id: "base", name: "Platte", op: "add", role: "base", path: square, w, h, x: 0, y: 0, angle },
      { id: "field", name: "Feld", op: "inset", path: square, w: w - 6, h: h - 6, x: 0, y: 0, angle, depth: 0.6 },
    ]) });
    const starts: Array<[string, Partial<typeof DEFAULT_TAG_PARAMS>]> = [
      ["flach", plate(60, 25)], ["hoch", plate(62, 32)], ["gedreht", plate(60, 25, 35)],
      ...["Luise", "Maximilian Mustermann"].flatMap((text) => (["contour", "plate"] as const).map((base): [string, Partial<typeof DEFAULT_TAG_PARAMS>] => [`${text}/${base}`, { word: { ...DEFAULT_TAG_PARAMS.word, text, base } }])),
    ];
    const wrong: string[] = [];
    for (const [name, start] of starts) for (const [from, to] of [["glue", "screw"], ["screw", "press"], ["press", "glue"]] as const) {
      let p = { ...DEFAULT_TAG_PARAMS, ...start };
      for (const next of [from, to]) {
        const text = p.family === "word" ? textSize(await tag(p)) : null;
        p = { ...p, ...applyTagSocket(p, next, { text, bedMm: 176 })! };
      }
      wrong.push(...problems(await tag({ ...p, rearModule: "magnet" })).map((e) => `${name} ${from}→${to} ${p.thicknessMm} mm: ${e}`));
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("zu dünn für die Aufnahme wird nicht gedruckt, die nötige Dicke steht in der Meldung", async () => {
    const r = await tag({ family: "design", thicknessMm: 3.4, layers: socket("press") });
    expect(problems(r).join()).toMatch(/TAG\.POCKET_FLOOR.*4,4 mm/);
  });

  it("nimmt keine Aufnahme an, wenn kein Platz für weitere Ebenen ist", () => {
    const full = (n: number) => ({ ...DEFAULT_TAG_PARAMS, family: "design" as const, layers: Array.from({ length: n }, (_, i) => ({ ...base[0]!, id: `l${i}` })) });
    expect(applyTagSocket(full(59), "screw")).toBeNull();
    expect(applyTagSocket(full(59), "glue")!.layers).toHaveLength(60);
    expect(applyTagSocket(full(60), "glue")).toBeNull();
  });

  it("Teile für die Rückseite lassen sich nicht in der Breite verstellen", () => {
    const { layers } = rearModuleModel("ties", "press", 30);
    expect(scaleTagLayers(layers, 0.8)).toEqual(layers);
  });

  it("richtet die Aufnahme nach der Schrift aus und lässt eine von Hand gedrehte stehen", async () => {
    const plate = (angle: number, textAngle: number, h = 40) => normalizeTagLayers([
      { id: "base", name: "Platte", op: "add", role: "base", path: square, w: 70, h, x: 0, y: 0, angle },
      { id: "text", name: "Text", op: "relief", path: "", text: "AB", w: 20, h: 10, x: 0, y: 0, angle: textAngle },
    ]);
    expect(tagBasePlace(plate(90, 0))).toMatchObject({ angle: 0, w: 40, h: 70 });
    for (const [layers, angle] of [[plate(90, 0), 0], [plate(0, 0), 180]] as const) {
      const p = applyTagSocket({ ...DEFAULT_TAG_PARAMS, family: "design", layers }, "glue")!;
      const turned = p.layers.map((l) => (l.role === "module-socket" ? { ...l, angle: l.angle + angle } : l));
      expect(faults(await tag({ ...p, family: "design", layers: turned, rearModule: "hanger" }))).toEqual([]);
    }
    const byHand = setTagSocket(plate(0, 0), "screw", tagBasePlace(plate(0, 0))!).map((l) => (l.back ? { ...l, angle: 90 } : l));
    expect(setTagSocket(byHand, "press", tagBasePlace(byHand)!).find((l) => l.role === "module-socket")!.angle).toBe(90);
  });

  it("ordnet Anhänger und Teil so an, dass beide aufs Bett passen", async () => {
    const layers = setTagSocket(normalizeTagLayers([{ id: "base", name: "Platte", op: "add", role: "base", path: square, w: 100, h: 80, x: 0, y: 0, angle: 0 }]), "glue", { x: 0, y: 0, angle: 0, w: 100, h: 80 });
    const r = await tag({ family: "design", layers, rearModule: "ties" });
    expect(problems(r)).toEqual([]);
    expect(Math.max(...r.dimensionsMm)).toBeLessThan(176);
  });

  it("Teile stehen bei Schriftzügen aufrecht, passen hinein und lassen die Öse links frei", async () => {
    const start = { ...DEFAULT_TAG_PARAMS, word: { ...DEFAULT_TAG_PARAMS.word, text: "Luise" } };
    const text = textSize(await tag(start));
    const codes = (r: GeometryResult) => r.issues.map((i) => i.code).filter((c) => c.startsWith("TAG."));
    for (const f of ["glue", "screw", "press"] as const) for (const { id: rearModule } of REAR_MODULES) {
      const p = { ...start, ...applyTagSocket(start, f, { text })!, rearModule };
      const r = await tag(p);
      expect(codes(r), `${f}/${rearModule}`).toEqual([]);
      const part = r.parts.find((x) => x.partId === "rear_module")!;
      expect(part.boundsMm.max[0]! - part.boundsMm.min[0]!, `${f}/${rearModule}`).toBeLessThan(28.1);
    }
    const top = { ...start, word: { ...start.word, eye: "top" as const } };
    expect(codes(await tag({ ...top, ...applyTagSocket(top, "glue", { text })!, rearModule: "ties" }))).toEqual(["TAG.REAR_COVERS_EYE"]);
    const layers = setTagSocket(normalizeTagLayers([{ ...base[0]!, angle: 0 }]), "glue", { x: 3, y: 7, angle: 90, w: 60, h: 30 });
    expect(codes(await tag({ family: "design", layers, rearModule: "hanger" }))).toEqual(["TAG.REAR_SIDEWAYS"]);
  });

  it("jedes Teil passt berührungsfrei in seine Aufnahme", async () => {
    const meshes = async (parameters: object) => (await tag(parameters)).parts.map((p) => p.mesh!);
    for (const f of TAG_FASTENINGS) {
      for (const m of REAR_MODULES) for (const h of [30, 22]) {
        const plate = await meshes({ family: "design", thicknessMm: 4.8, bevelMm: 0, layers: setTagSocket(normalizeTagLayers([{ ...base[0]!, x: 0, y: 0, angle: 0, h }]), f.id, { x: 0, y: 0, angle: 0, w: 60, h }, 0.1) });
        const r = await tag({ family: "design", ...rearModuleModel(m.id, f.id, h, h < 27 && f.id !== "glue") });
        expect(faults(r), `${m.id}/${f.id}/${h}`).toEqual([]);
        const part = r.parts.map((p) => p.mesh!);
        const overlap = await withManifoldScope((wasm: any) => {
          const solid = (list: typeof plate) => wasm.Manifold.union(list.map((mesh) => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh.positions), triVerts: new Uint32Array(mesh.indices) }))));
          // The part lies with its outer side on the bed; put under the plate, its pins reach into the sockets
          const thick = f.id === "screw" ? 3.4 : 3.8;
          return solid(plate).intersect(solid(part).translate([0, 0, -thick])).volume();
        });
        expect(overlap, `${m.id}/${f.id}/${h}`).toBeLessThan(0.05);
      }
    }
  }, 60_000);

  it("druckt das Teil neben dem Anhänger mit und meldet eine fehlende Aufnahme", async () => {
    for (const parameters of [{ family: "design", layers: socket("glue") }, { word: fitWordToSocket(DEFAULT_TAG_PARAMS.word, "glue"), layers: setTagSocket([], "glue", { x: 0, y: 0, angle: 0, w: 80, h: 18 }) }]) {
      const r = await tag({ ...parameters, thicknessMm: 4.8, rearModule: "ties" });
      expect(faults(r)).toEqual([]);
      const part = r.parts.find((p) => p.partId === "rear_module")!;
      const rest = r.parts.filter((p) => p !== part);
      const clear = rest.every((p) => part.boundsMm.min[0]! > p.boundsMm.max[0]! || part.boundsMm.max[1]! < p.boundsMm.min[1]!);
      expect(clear).toBe(true);
    }
    const without = await tag({ rearModule: "ties" });
    expect(without.parts.some((p) => p.partId === "rear_module")).toBe(false);
    expect(faults(without)).toContain("TAG.REAR_NO_SOCKET");
    expect((await tag({ rearModule: "toString" })).parts.length).toBeGreaterThan(0);
  });

  it("Steckpassprobe: der Prüfstecker klemmt in den engen Lochpaaren und steckt frei in den weiten", async () => {
    const { gauge, plug } = pressGaugeModels();
    const g = await tag({ family: "design", ...gauge });
    const p = await tag({ family: "design", ...plug });
    expect(faults(g)).toEqual([]);
    expect(faults(p)).toEqual([]);
    expect(g.parts.map((x) => x.boundsMm.size.map((v) => Math.round(v * 10) / 10))[0]).toEqual([52, 29, 4.4]);
    const overlaps = await withManifoldScope((wasm: any) => {
      const solid = (r: GeometryResult) => wasm.Manifold.union(r.parts.map(({ mesh }) => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh!.positions), triVerts: new Uint32Array(mesh!.indices) }))));
      const bar = solid(g);
      // Lying on its grip plate under the bar, the pins reach into the pair at (2 - i) · 10 mm
      return PRESS_GAUGE_CLEARANCES.map((_, i) => bar.intersect(solid(p).translate([(2 - i) * 10, 0, -plug.thicknessMm])).volume());
    });
    PRESS_GAUGE_CLEARANCES.forEach((c, i) => {
      if (c < 0) expect(overlaps[i], `Spiel ${c}`).toBeGreaterThan(0.05);
      else expect(overlaps[i], `Spiel ${c}`).toBeLessThan(0.05);
    });
    // The tighter the pair, the more the pins are squeezed
    for (let i = 1; i < overlaps.length; i++) expect(overlaps[i]!).toBeLessThanOrEqual(overlaps[i - 1]!);
    const kit = buildKeychainCatalog().filter((e) => e.slug.startsWith("anhaenger-steckpassprobe-"));
    expect(kit.map((e) => e.title)).toEqual(["Steckpassprobe, Passleiste", "Steckpassprobe, Prüfstecker"]);
  }, 60_000);

  it("15 Teile stehen im Katalog", () => {
    const rear = buildKeychainCatalog().filter((e) => e.slug.startsWith("anhaenger-rueckseite-"));
    expect(rear).toHaveLength(15);
    expect(rear.every((e) => /^\d/.test(e.approximateDimensionsMm))).toBe(true);
  });
});
