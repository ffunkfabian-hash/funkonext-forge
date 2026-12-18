import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GADGET_BODIES, REAR_MODULES, SLIDE_GRIPS, TAG_FASTENINGS, fitWordToSocket, normalizeTagLayers, rearModuleModel, setTagSocket, tagBasePlace, tagFastening, tagPressClearance,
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

  it("stimmen in Volumen und Maßen mit dem Original überein und stehen auf dem Bett", async () => {
    const wrong: string[] = [];
    for (const b of GADGET_BODIES) for (const ring of ["none", "ring"]) {
      const r = await gadget({ gadgetFamily: "body", bodyKind: b.id, carryMode: ring === "none" ? "standalone" : "fixed_ring", ringMm: 4.6 });
      const row = reference.bodies[`${b.id}/${ring}`]!;
      // Flat rings reach down to the bed here, that adds up to 2 %
      const off = turned.has(b.id) ? Math.abs(volume(r) / row[0] - 1) > 0.06 : differs(r, row, ring === "none" ? 0.003 : 0.02);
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

  it("Werkzeuge behalten ihr Maß, unbekannte Formen fallen auf die erste zurück", () => {
    const p = (raw: object) => normalizeGadgets3dParameters({ gadgetFamily: "body", ...raw });
    expect(p({ bodyKind: "bit_driver", bodyScalePct: 200 }).bodyScalePct).toBe(100);
    expect(p({ bodyKind: "heart", bodyScalePct: 999 }).bodyScalePct).toBe(220);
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

  it("jedes Teil passt berührungsfrei in seine Aufnahme", async () => {
    const meshes = async (parameters: object) => (await tag(parameters)).parts.map((p) => p.mesh!);
    for (const f of TAG_FASTENINGS) {
      const plate = await meshes({ family: "design", thicknessMm: 4.8, bevelMm: 0, layers: setTagSocket(normalizeTagLayers([{ ...base[0]!, x: 0, y: 0, angle: 0 }]), f.id, { x: 0, y: 0, angle: 0, w: 60, h: 30 }, 0.1) });
      for (const m of REAR_MODULES) {
        const part = await meshes({ family: "design", ...rearModuleModel(m.id, f.id, 30) });
        const overlap = await withManifoldScope((wasm: any) => {
          const solid = (list: typeof plate) => wasm.Manifold.union(list.map((mesh) => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh.positions), triVerts: new Uint32Array(mesh.indices) }))));
          // The part lies with its outer side on the bed; put under the plate, its pins reach into the sockets
          const thick = f.id === "screw" ? 3.4 : 3.8;
          return solid(plate).intersect(solid(part).translate([0, 0, -thick])).volume();
        });
        expect(overlap, `${m.id}/${f.id}`).toBeLessThan(0.05);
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

  it("15 Teile stehen im Katalog", () => {
    const rear = buildKeychainCatalog().filter((e) => e.slug.startsWith("anhaenger-rueckseite-"));
    expect(rear).toHaveLength(15);
    expect(rear.every((e) => /^\d/.test(e.approximateDimensionsMm))).toBe(true);
  });
});
