import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as contracts from "@funkonext/contracts";
import * as geometry from "@funkonext/geometry";
import * as labels from "@funkonext/module-labels";
import { createApiApp } from "../apps/api/src/app.js";

/*
 * Geometry audit findings G1–G11, K2 and F6. Every test here failed on the state before the fix; together they pin
 * the generator behaviour the slicer, the printer and the user rely on.
 */

const CURATED: Array<[string, string]> = [
  ["CURATED_SWAP_TAG_TEMPLATES", "swap-tags"],
  ["CURATED_CRAFT_TEMPLATES", "stamp-craft"],
  ["CURATED_HINGE_BOX_TEMPLATES", "hinge-box"],
  ["CURATED_BRICK_TEMPLATES", "brick-builder"],
  ["CURATED_GADGET_TEMPLATES", "gadgets-3d"],
  ["CURATED_DIN_SIGN_TEMPLATES", "din-signs"],
  ["CURATED_ORGANIZER_TEMPLATES", "organizer-systems"],
  ["CURATED_LABEL_TEMPLATES", "labels"],
  ["CURATED_GAME_TEMPLATES", "tabletop-games"],
];

type Part = contracts.GeometryPart;
type Result = contracts.GeometryResult;
type Template = { templateId: string; approximateDimensionsMm?: string; title?: string; summary?: string; parameters: Record<string, unknown> };

function curatedTemplates(): Array<{ moduleId: string; template: Template }> {
  const out: Array<{ moduleId: string; template: Template }> = [];
  for (const [key, moduleId] of CURATED) {
    for (const template of ((labels as Record<string, unknown>)[key] as Template[] | undefined) ?? []) out.push({ moduleId, template });
  }
  return out;
}

describe("Geometry findings G1–G11, K2, F6", () => {
  const dir = mkdtempSync(join(tmpdir(), "fnx-geometry-findings-"));
  let api: ReturnType<typeof createApiApp>;
  let wasm: Awaited<ReturnType<typeof geometry.getManifoldWasm>>;
  const handles: Array<{ delete(): void }> = [];

  const build = (moduleId: string, parameters: Record<string, unknown>, qualityProfile: "preview" | "standard" = "standard") =>
    api.platform.geometry.execute({
      revisionId: `findings-${Math.random()}`,
      purpose: "export",
      moduleId,
      moduleVersion: "1.0.0",
      qualityProfile,
      parameters,
    }) as Promise<Result>;

  const solid = (part: Part) => {
    const mesh = new wasm.Mesh({
      numProp: 3,
      vertProperties: new Float32Array(part.mesh!.positions),
      triVerts: new Uint32Array(part.mesh!.indices),
    });
    mesh.merge();
    const m = new wasm.Manifold(mesh);
    handles.push(m);
    return m;
  };
  const keep = <T extends { delete(): void }>(h: T): T => {
    handles.push(h);
    return h;
  };
  const printable = (r: Result) => r.parts.filter((p) => p.mesh && p.role !== "hardware_reference");
  const codes = (r: Result, severity?: string) => r.issues.filter((i) => !severity || i.severity === severity).map((i) => i.code);
  const template = (key: string, id: string) =>
    (((labels as Record<string, unknown>)[key] as Template[]).find((t) => t.templateId === id) as Template).parameters;

  beforeAll(async () => {
    api = createApiApp({ dbPath: join(dir, "forge.sqlite"), storageDir: join(dir, "store") });
    await api.app.ready();
    wasm = await geometry.getManifoldWasm();
  });

  afterAll(async () => {
    for (const h of handles) h.delete();
    await api.app.close();
    api.platform.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("F6: parameter bounds live in contracts and the generators clamp to them", async () => {
    const c = contracts as Record<string, any>;
    for (const name of [
      "SWAP_TAG_PARAMETER_BOUNDS",
      "HINGE_BOX_PARAMETER_BOUNDS",
      "STAMP_CRAFT_PARAMETER_BOUNDS",
      "BRICK_BUILDER_PARAMETER_BOUNDS",
      "GADGET_SIZE_BOUNDS",
      "GADGET_PARAMETER_BOUNDS",
      "DIN_SIGN_PARAMETER_BOUNDS",
      "ORGANIZER_PARAMETER_BOUNDS",
      "GAME_PARAMETER_BOUNDS",
    ]) {
      expect(c[name], name).toBeTypeOf("object");
    }
    const dinMax = c.DIN_SIGN_PARAMETER_BOUNDS.widthMm.max as number;
    const res = await build("din-signs", { signKind: "prohibition", pictogram: "no_smoking", widthMm: dinMax + 400, heightMm: 120 });
    expect(res.dimensionsMm[0]).toBeCloseTo(dinMax, 1);
    const tilt = c.GADGET_PARAMETER_BOUNDS.tiltAngleDeg as { min: number; max: number };
    expect(tilt.min).toBeLessThan(tilt.max);
  });

  it("G1: touching colour bodies are one 3MF object with components; separate parts stay separate items", async () => {
    const sign = await build("din-signs", template("CURATED_DIN_SIGN_TEMPLATES", "tpl-din-warn-heisse-duese"));
    const signReport = geometry.validate3mf(
      geometry.export3mf(sign.parts, { title: "G1", engineVersion: "t", inputDigest: sign.inputDigest })
    ) as ReturnType<typeof geometry.validate3mf> & { buildItemCount?: number; assemblies?: Array<{ componentCount: number }> };
    expect(signReport.valid).toBe(true);
    expect(signReport.objectNames).toEqual(["sign_plate", "sign_relief"]);
    expect(signReport.buildItemCount).toBe(1);
    expect(signReport.assemblies?.map((a) => a.componentCount)).toEqual([2]);

    const swap = await build("swap-tags", (labels.CURATED_SWAP_TAG_TEMPLATES as unknown as Template[])[0]!.parameters);
    const swapReport = geometry.validate3mf(
      geometry.export3mf(swap.parts, { title: "G1", engineVersion: "t", inputDigest: swap.inputDigest })
    ) as ReturnType<typeof geometry.validate3mf> & { buildItemCount?: number };
    expect(swapReport.valid).toBe(true);
    // Carrier and plate are laid out apart on the bed, the inlay text sits in the plate
    expect(swapReport.buildItemCount).toBe(2);
  });

  it("G2: text that does not fit wraps or blocks, it never runs over the plate", async () => {
    const rescue = await build("din-signs", {
      signKind: "rescue",
      pictogram: "exit_arrow",
      widthMm: 92,
      heightMm: 60,
      includeCaption: true,
      captionText: "NOTAUSGANG ÜBER TREPPENHAUS NORD",
      subText: "IM BRANDFALL KEINEN AUFZUG BENUTZEN",
    });
    const plate = rescue.parts.find((p) => p.partId === "sign_plate")!;
    const relief = rescue.parts.find((p) => p.partId === "sign_relief")!;
    expect(relief.boundsMm.max[0]).toBeLessThanOrEqual(plate.boundsMm.max[0] + 0.01);
    expect(relief.boundsMm.min[0]).toBeGreaterThanOrEqual(plate.boundsMm.min[0] - 0.01);

    const tiny = await build("din-signs", {
      signKind: "warning",
      pictogram: "hot_surface",
      widthMm: 45,
      heightMm: 45,
      includeCaption: true,
      captionText: "ACHTUNG HEISSE OBERFLÄCHE AM DRUCKKOPF",
      subText: "",
    });
    expect(codes(tiny, "blocker")).toContain("SIGN.TEXT_OVERFLOW");

    const tag = await build("organizer-systems", {
      ...template("CURATED_ORGANIZER_TEMPLATES", "tpl-org-cable-tag-usbc"),
      labelText: "NETZTEIL DRUCKER WERKSTATT LINKS",
    });
    const tagBody = tag.parts[0]!;
    const fitsInside = printable(tag).every((p) => p.boundsMm.max[0] <= tagBody.boundsMm.max[0] + 0.01 && p.boundsMm.min[0] >= tagBody.boundsMm.min[0] - 0.01);
    expect(fitsInside || codes(tag, "blocker").includes("ORG.TEXT_OVERFLOW")).toBe(true);
  });

  it("G3: mounting holes and their countersinks keep the relief clear", async () => {
    for (const countersinkHoles of [false, true]) {
      for (const widthMm of [52, 72, 92]) {
        const res = await build("din-signs", {
          signKind: "warning",
          pictogram: "hot_surface",
          widthMm,
          heightMm: widthMm,
          includeCaption: true,
          captionText: "HEISSE DÜSE",
          subText: "3D-DRUCKER LÄUFT",
          mountingKind: "corner_holes",
          holeDiameterMm: 8,
          countersinkHoles,
        });
        const relief = solid(res.parts.find((p) => p.partId === "sign_relief")!);
        const holes = [...(res.svgTopView ?? "").matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/g)].map((m) => [
          Number(m[1]),
          -Number(m[2]),
          Number(m[3]),
        ]);
        expect(holes.length).toBeGreaterThan(0);
        const sink = countersinkHoles ? 2.0 : 0;
        for (const [x, y, r] of holes) {
          const keepOut = keep(wasm.Manifold.cylinder(20, r! + sink, r! + sink, 48).translate([x!, y!, -5]));
          expect(keep(relief.intersect(keepOut)).volume(), `w=${widthMm} sink=${countersinkHoles}`).toBeLessThan(0.02);
        }
      }
    }
  });

  it("G4: chess crowns rest on the piece for every size; one-piece gadgets stay one solid", async () => {
    const floating: string[] = [];
    for (const chessRole of ["pawn", "rook", "knight", "bishop", "queen", "king"]) {
      for (let sizeMm = 18; sizeMm <= 36; sizeMm += 1) {
        const res = await build("gadgets-3d", { gadgetFamily: "chess_piece", chessRole, sizeMm, carryMode: "standalone", weightPocket: "none" });
        const solids = printable(res).map(solid);
        const union = solids.length === 1 ? solids[0]! : keep(wasm.Manifold.union(solids));
        for (const c of union.decompose().map((x) => keep(x))) {
          if (c.boundingBox().min[2] > 0.05 && c.volume() > 0.001) floating.push(`${chessRole} ${sizeMm}`);
        }
        const body = res.parts.find((p) => p.partId === "gadget_body")!;
        if (solid(body).decompose().map((c) => keep(c)).length !== 1) floating.push(`${chessRole} ${sizeMm}: Körper zerfällt`);
      }
    }
    expect(floating).toEqual([]);
  }, 120_000);

  it("G5: Gridfinity bin seats on the 45° baseplate profile without overlap, also on larger magnet plates", async () => {
    const bin = await build("organizer-systems", { organizerFamily: "gridfinity_bin", unitsX: 2, unitsY: 1, heightUnits: 3, magnetHoles: true, labelText: "" });
    for (const [ux, uy, magnetHoles] of [
      [2, 2, false],
      [3, 3, true],
    ] as const) {
      const plateRes = await build("organizer-systems", { organizerFamily: "gridfinity_baseplate", unitsX: ux, unitsY: uy, magnetHoles });
      const plate = solid(plateRes.parts[0]!);
      const bin0 = solid(bin.parts[0]!);
      const pb = plate.boundingBox();
      const bb = bin0.boundingBox();
      const top = pb.max[2];
      const px = (-(ux - 1) / 2) * 42 + 21;
      const py = (-(uy - 1) / 2) * 42;
      const overlapAt = (z: number) => {
        const moved = keep(bin0.translate([px - (bb.min[0] + bb.max[0]) / 2, py - (bb.min[1] + bb.max[1]) / 2, z - bb.min[2]]));
        return keep(moved.intersect(plate)).volume();
      };
      let lo = top - 8;
      let hi = top + 1;
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2;
        if (overlapAt(mid) > 0.001) lo = mid;
        else hi = mid;
      }
      // Standard: the bin's 5 mm foot sits in the pocket, its body floor lands just above the plate top
      const nominalSeat = top + 0.05 - 5.0;
      expect(hi - nominalSeat, `${ux}x${uy}`).toBeLessThanOrEqual(0.3);
      expect(hi - nominalSeat, `${ux}x${uy}`).toBeGreaterThanOrEqual(-0.05);
      expect(overlapAt(hi)).toBeLessThan(0.001);
      // A 45° flank: 0.1 mm lower already collides along the full perimeter
      expect(overlapAt(hi - 0.1)).toBeGreaterThan(5);
    }
  });

  it("G6: no curated template or default has overlapping colour bodies or floating solids", async () => {
    const jobs: Array<[string, string, Record<string, unknown>]> = curatedTemplates().map(({ moduleId, template: t }) => [moduleId, t.templateId, t.parameters]);
    for (const release of api.platform.registry.listAllReleases()) {
      jobs.push([release.moduleId, "DEFAULT", api.platform.registry.get(release.moduleId)!.defaultParameters]);
    }
    const problems: string[] = [];
    for (const [moduleId, id, parameters] of jobs) {
      const res = await build(moduleId, parameters);
      const parts = printable(res);
      const solids = parts.map(solid);
      for (let i = 0; i < solids.length; i++) {
        for (let j = i + 1; j < solids.length; j++) {
          const v = keep(solids[i]!.intersect(solids[j]!)).volume();
          // brick-set-penholder clamps studs into tubes on purpose: 0.016 mm³ stays below this limit
          if (v > 0.05) problems.push(`${id}: ${parts[i]!.partId}∩${parts[j]!.partId}=${v.toFixed(3)}`);
        }
      }
      const union = solids.length === 1 ? solids[0]! : keep(wasm.Manifold.union(solids));
      for (const c of union.decompose().map((x) => keep(x))) {
        if (c.boundingBox().min[2] > 0.05 && c.volume() > 0.001) problems.push(`${id}: schwebt ab z=${c.boundingBox().min[2].toFixed(2)}`);
      }
      const shared = res.issues.filter((i) => ["CORE.PARTS_OVERLAP", "CORE.PART_FLOATING", "CORE.LOOSE_FRAGMENT", "CORE.PART_COMPONENT_COUNT"].includes(i.code));
      for (const i of shared) problems.push(`${moduleId}/${id}: ${i.code}`);
    }
    expect(problems).toEqual([]);
  }, 240_000);

  it("G6: the shared assembly check reports overlap, floating and loose fragments", () => {
    const check = (geometry as Record<string, any>).checkPartAssembly as typeof geometry.checkPartAssembly;
    expect(check).toBeTypeOf("function");
    const part = (partId: string, m: InstanceType<typeof wasm.Manifold>): Part =>
      geometry.buildGeometryPart(partId, partId, "body", geometry.extractSolidFromManifold(m), "#888888", [partId]);
    const base = keep(wasm.Manifold.cube([20, 20, 2]));
    const overlapping = keep(wasm.Manifold.cube([5, 5, 2]).translate([2, 2, 1]));
    const floating = keep(wasm.Manifold.cube([4, 4, 1]).translate([40, 0, 3]));
    const crumb = keep(wasm.Manifold.cube([0.5, 0.5, 0.5]).translate([60, 0, 0]));
    const report = check(wasm, [part("a", base), part("b", overlapping), part("c", floating), part("d", crumb)]);
    expect(report.overlaps.map((o) => `${o.a}/${o.b}`)).toEqual(["a/b"]);
    expect(report.floating.length).toBe(1);
    expect(report.fragments.length).toBe(1);
  });

  it("G7: the cookie motif stays on the stamp face, also for wide motifs", async () => {
    for (const params of [
      template("CURATED_CRAFT_TEMPLATES", "craft-cookie-heart"),
      { ...template("CURATED_CRAFT_TEMPLATES", "craft-cookie-heart"), shape: "circle", diameterOrWidthMm: 50, lengthOrHeightMm: 50, primaryText: "WEIHNACHTEN" },
    ]) {
      const res = await build("stamp-craft", params);
      const stamp = solid(res.parts.find((p) => p.partId === "cookie_inner_stamp")!);
      const face = keep(stamp.slice(1.5));
      const relief = keep(stamp.slice(3.0 + 0.6));
      const allowed = keep(face.offset(-0.9, "Round", 2, 16));
      const outside = keep(relief.subtract(allowed));
      expect(outside.area(), JSON.stringify(params.shape)).toBeLessThan(0.05);
    }
  });

  it("G8: roller studs are embedded in the sleeve and stand out exactly the relief height", async () => {
    const params = template("CURATED_CRAFT_TEMPLATES", "craft-roller-honeycomb");
    const res = await build("stamp-craft", params);
    const sleevePart = res.parts.find((p) => p.partId === "pattern_roller_sleeve")!;
    const sleeve = solid(sleevePart);
    expect(sleeve.decompose().map((c) => keep(c)).length).toBe(1);
    const cx = (sleevePart.boundsMm.min[0] + sleevePart.boundsMm.max[0]) / 2;
    const cy = (sleevePart.boundsMm.min[1] + sleevePart.boundsMm.max[1]) / 2;
    let rMax = 0;
    const pos = sleevePart.mesh!.positions;
    for (let i = 0; i < pos.length; i += 3) rMax = Math.max(rMax, Math.hypot(pos[i]! - cx, pos[i + 1]! - cy));
    const outerR = (params.diameterOrWidthMm as number) / 2;
    expect(rMax - outerR).toBeCloseTo(params.reliefDepthMm as number, 1);
  });

  it("G9: the QR readback uses the printed colours and polarity", async () => {
    const qr = geometry.buildAndVerifyQrGeometry as unknown as (input: Record<string, unknown>) => ReturnType<typeof geometry.buildAndVerifyQrGeometry>;
    const base = {
      id: "q",
      payloadKind: "text",
      payload: "WIFI:T:WPA;S:Gast;P:Hallo2026!;;",
      errorCorrection: "M",
      frame: { xMm: 0, yMm: 0, widthMm: 30, heightMm: 30, rotationDeg: 0 },
      nozzleMm: 0.4,
      fieldPathPrefix: "/q",
    };
    const similar = qr({ ...base, colors: { moduleHex: "#334155", backgroundHex: "#1E293B" } });
    expect(similar.issues.map((i) => `${i.code}:${i.severity}`)).toContain("LABEL.QR_LOW_CONTRAST:blocker");
    const inverted = qr({ ...base, colors: { moduleHex: "#F8FAFC", backgroundHex: "#1E293B" } });
    expect(inverted.issues.map((i) => `${i.code}:${i.severity}`)).toContain("LABEL.QR_INVERTED_POLARITY:warning");

    // Default info colours are light symbols on a dark plate: the code must still come out dark-on-light
    const wifi = await build("din-signs", { signKind: "info", pictogram: "wifi", wifiQrEnabled: true, wifiSsid: "Gast", wifiPassword: "Hallo2026!", widthMm: 80, heightMm: 60 });
    expect(codes(wifi).filter((c) => c.startsWith("LABEL.QR"))).toEqual([]);
    const check = (wifi.metadata as { wifiQrCheck?: { polarity?: string; digitalDecodePassed?: boolean } }).wifiQrCheck;
    expect(check?.digitalDecodePassed).toBe(true);
    expect(check?.polarity).toBe("dark_modules_open_in_light_field");

    const tpl = await build("din-signs", template("CURATED_DIN_SIGN_TEMPLATES", "tpl-hinweis-wlan-3d-qr"));
    expect(codes(tpl).filter((c) => c.startsWith("LABEL.QR"))).toEqual([]);

    const unreadable = await build("din-signs", {
      signKind: "info",
      pictogram: "wifi",
      wifiQrEnabled: true,
      wifiSsid: "Gast",
      wifiPassword: "Hallo2026!",
      widthMm: 80,
      heightMm: 60,
      materials: { plateHex: "#1E293B", borderHex: "#1E293B", symbolHex: "#334155" },
    });
    expect(codes(unreadable, "blocker")).toContain("LABEL.QR_LOW_CONTRAST");
  });

  it("G10: pictogram codes are correct or absent, and texts only claim to be based on the standard", () => {
    const byId = new Map(labels.DIN_PICTOGRAM_SPECS.map((s) => [s.id, s.code]));
    expect(byId.get("no_entry")).not.toBe("P006");
    expect(byId.get("keep_locked")).toBe("M028");
    expect(byId.get("trash_bin")).toBe("M030");
    expect(byId.get("exit_arrow_left")).toBe("E001");
    expect(byId.get("exit_arrow")).toBe("E002");
    expect(byId.get("arrow_up")).toBe("");
    for (const t of labels.CURATED_DIN_SIGN_TEMPLATES as unknown as Template[]) {
      const text = `${t.title} ${t.summary}`;
      if (/ISO[ -]?7010|DIN 4844/.test(text)) expect(text, t.templateId).toMatch(/angelehnt an/);
      expect(text, t.templateId).not.toMatch(/\(P006\)|Stopp-Hand/);
    }
  });

  it("G10: no-entry is its own person figure, not the old hand", async () => {
    const res = await build("din-signs", { signKind: "prohibition", pictogram: "no_entry", widthMm: 90, heightMm: 90, includeCaption: false }, "preview");
    const symbol = solid(res.parts.find((p) => p.partId === "sign_symbol")!);
    const bb = symbol.boundingBox();
    // A standing person has two separate legs near the bottom; the old flat hand had one palm there
    const y = bb.min[1] + 0.15 * (bb.max[1] - bb.min[1]);
    const band = keep(wasm.Manifold.cube([200, 0.4, 20], true).translate([0, y, 0]));
    expect(keep(symbol.intersect(band)).decompose().map((c) => keep(c)).length).toBe(2);
  });

  it("G11: numbers are parsed with comma, clamped, and silent raises are reported", async () => {
    const c = contracts as Record<string, any>;
    expect(c.clampNum("2,4", 1, 0, 10)).toBe(2.4);
    expect(c.clampNum("", 5, 0, 10)).toBe(5);
    expect(c.clampNum("abc", 5, 0, 10)).toBe(5);
    expect(c.clampNum(99, 5, 0, 10)).toBe(10);

    const swap = await build("swap-tags", { ...(labels.CURATED_SWAP_TAG_TEMPLATES as unknown as Template[]).find((t) => t.parameters.connectorKind === "magnet_swap" || /magnet/.test(t.templateId))!.parameters, magnetDepthMm: -5 });
    expect(codes(swap, "blocker")).toContain("LABEL.SWAP_MAGNET_DEPTH_RANGE");

    const stand = await build("gadgets-3d", { gadgetFamily: "pocket_stand", sizeMm: 54, tiltAngleDeg: 56, carryMode: "standalone" });
    expect(solid(stand.parts.find((p) => p.partId === "gadget_body")!).decompose().map((x) => keep(x)).length).toBe(1);

    const info = await build("din-signs", { signKind: "info", pictogram: "info_i", widthMm: 60, heightMm: 30, includeCaption: true, captionText: "HINWEIS" });
    expect(info.issues.filter((i) => i.code === "SIGN.SIZE_RAISED").length).toBeGreaterThan(0);
    const rescue = await build("din-signs", { signKind: "rescue", pictogram: "first_aid", widthMm: 92, heightMm: 50, includeCaption: true, captionText: "ERSTE HILFE" });
    expect(rescue.issues.some((i) => i.code === "SIGN.SIZE_RAISED")).toBe(true);

    // The text field switch of info signs is honoured: without it there is no caption relief below the symbol
    const withText = await build("din-signs", { signKind: "info", pictogram: "info_i", widthMm: 110, heightMm: 56, includeCaption: true, captionText: "WICHTIGER HINWEIS" });
    const without = await build("din-signs", { signKind: "info", pictogram: "info_i", widthMm: 110, heightMm: 56, includeCaption: false, captionText: "WICHTIGER HINWEIS" });
    const vol = (r: Result) => r.parts.find((p) => p.partId === "sign_symbol")!.volumeMm3;
    expect(vol(without)).toBeLessThan(vol(withText) * 0.9);
  });

  it("K2: stated template dimensions match the built model", async () => {
    const wrong: string[] = [];
    for (const { moduleId, template: t } of curatedTemplates()) {
      if (!t.approximateDimensionsMm) continue;
      const res = await build(moduleId, t.parameters);
      const measure = t.approximateDimensionsMm.slice(0, t.approximateDimensionsMm.indexOf("mm"));
      const stated = measure.replace(/,/g, ".").match(/\d+(\.\d+)?/g)!.map(Number);
      const [x, y, z] = res.dimensionsMm;
      const expected = stated.length === 2 ? [x, z] : [x, y, z];
      if (stated.length === 2 && Math.abs(x - y) > 0.1) wrong.push(`${t.templateId}: Ø-Angabe, aber ${x}×${y}`);
      const ok = stated.length === expected.length && stated.every((v, i) => Math.abs(v - expected[i]!) <= 0.15);
      if (!ok) wrong.push(`${t.templateId}: „${t.approximateDimensionsMm}“ ≠ ${res.dimensionsMm.map((v) => v.toFixed(1)).join(" × ")}`);
    }
    expect(wrong).toEqual([]);
  }, 240_000);
});
