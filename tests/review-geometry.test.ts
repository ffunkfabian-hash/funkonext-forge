import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as contracts from "@funkonext/contracts";
import * as geometry from "@funkonext/geometry";
import * as labels from "@funkonext/module-labels";

/*
 * Findings of the independent geometry review. Every test failed before the fix. The fits are checked against counter
 * parts built here from the published dimensions, not against constants of the generators.
 */

type Part = contracts.GeometryPart;
type Result = contracts.GeometryResult;
type Params = Record<string, unknown>;
/* eslint-disable @typescript-eslint/no-explicit-any */

const BUILDERS: Record<string, (request: contracts.GeometryRequest) => Promise<Result>> = {
  "swap-tags": labels.buildSwapTagGeometry,
  "stamp-craft": labels.buildStampCraftGeometry,
  "hinge-box": labels.buildHingeBoxGeometry,
  "brick-builder": labels.buildBrickBuilderGeometry,
  "din-signs": labels.buildDinSignGeometry,
  "organizer-systems": labels.executeOrganizerGeometry,
  "gadgets-3d": async (request) => labels.createGadgets3dModuleImplementation().buildGeometry(request),
};

const build = (moduleId: string, parameters: Params, qualityProfile: "preview" | "standard" = "standard") =>
  BUILDERS[moduleId]!({
    requestId: "review",
    revisionId: "review",
    purpose: "export",
    moduleId,
    moduleVersion: "1.0.0",
    qualityProfile,
    parameters,
  } as unknown as contracts.GeometryRequest);

const issueOf = (r: { issues: contracts.StructuredIssue[] }, code: string) => r.issues.find((i) => i.code === code);

let wasm: any;
let handles: any[] = [];
const keep = <T>(h: T): T => {
  handles.push(h);
  return h;
};
const solid = (part: Part): any => {
  const mesh = new wasm.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(part.mesh!.positions),
    triVerts: new Uint32Array(part.mesh!.indices),
  });
  mesh.merge();
  return keep(new wasm.Manifold(mesh));
};
const whole = (r: Result): any => keep(wasm.Manifold.union(r.parts.map(solid)));
const overlap = (a: any, b: any): number => keep(a.intersect(b)).volume();
const moved = (a: any, x: number, y: number, z: number): any => keep(a.translate([x, y, z]));
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): any =>
  keep(wasm.Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]));

/** Area of faces that look down at less than 40° to the horizontal and lie above `fromZ`. */
function overhangArea(m: any, fromZ: number): number {
  const { vertProperties: v, triVerts: t, numProp: n } = m.getMesh();
  let area = 0;
  for (let i = 0; i < t.length; i += 3) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((c) => v[t[i + k] * n + c] as number));
    const [a, b, c] = p as [number[], number[], number[]];
    if (Math.max(a[2]!, b[2]!, c[2]!) < fromZ) continue;
    const u = b.map((x, k) => x - a[k]!);
    const w = c.map((x, k) => x - a[k]!);
    const normal = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    const length = Math.hypot(...normal);
    if (length > 1e-9 && -normal[2]! / length > Math.cos((40 * Math.PI) / 180)) area += length / 2;
  }
  return area;
}

beforeAll(async () => {
  wasm = await geometry.getManifoldWasm();
});
afterAll(() => {
  for (const h of handles) h.delete();
  handles = [];
});

describe("1: Skådis parts fit the board and are held by it", () => {
  /** 5 mm board in front of which the part hangs: front face at y = 0, round-ended 5×15 slots every 40 mm, rows between offset by 20. */
  const board = () => {
    const slot = wasm.CrossSection.circle(2.5, 48);
    const slotPart = wasm.Manifold.hull([
      slot.extrude(7).translate([0, 5, 0]),
      slot.extrude(7).translate([0, -5, 0]),
    ]).rotate([90, 0, 0]).translate([0, 1, 0]);
    const slots: any[] = [];
    for (let row = -5; row <= 3; row++) {
      for (let col = -3; col <= 3; col++) slots.push(slotPart.translate([col * 40 + (row % 2 === 0 ? 0 : 20), 0, row * 20]));
    }
    return keep(wasm.Manifold.cube([240, 5, 180]).translate([-120, -5, -110]).subtract(wasm.Manifold.union(slots)));
  };

  const flat = (m: any) => {
    // Printed on its side: model x = depth, y = height, z = width
    const turned = keep(m.transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]));
    return turned;
  };
  const CASES: Array<[string, Params, (m: any) => any]> = [
    ["single_j", { organizerFamily: "skadis_hook", hookStyle: "single_j", hookLengthMm: 34 }, flat],
    ["double_fork", { organizerFamily: "skadis_hook", hookStyle: "double_fork", hookLengthMm: 36 }, flat],
    ["dual_slot_heavy", { organizerFamily: "skadis_hook", hookStyle: "dual_slot_heavy", hookLengthMm: 34 }, flat],
    ["ring_holder", { organizerFamily: "skadis_hook", hookStyle: "ring_holder", ringDiameterMm: 24 }, (m) => m],
    ["shelf 92×52", { organizerFamily: "skadis_shelf", shelfWidthMm: 92, shelfDepthMm: 52, shelfHeightMm: 42 }, (m) => keep(m.rotate([0, 0, 180]))],
    ["shelf 140×60", { organizerFamily: "skadis_shelf", shelfWidthMm: 140, shelfDepthMm: 60, shelfHeightMm: 50 }, (m) => keep(m.rotate([0, 0, 180]))],
  ];

  it.each(CASES)("%s", async (_name, parameters, hang) => {
    const r = await build("organizer-systems", { ...labels.DEFAULT_ORGANIZER_PARAMS, ...parameters });
    const part = hang(whole(r));
    const wall = board();
    const bb = part.boundingBox();
    // The first tongue, seen from behind, goes into the middle of a slot
    const rear = keep(part.intersect(box(bb.min[0] - 1, bb.max[0] + 1, bb.min[1] - 1, bb.min[1] + 1, bb.min[2] - 1, bb.max[2] + 1)));
    const tongue = rear.decompose().map(keep)[0].boundingBox();
    const slotX = -(tongue.min[0] + tongue.max[0]) / 2;
    const free = (x: number, y: number, z: number) => overlap(moved(part, x, y, z), wall) < 0.01;

    const seats: Array<[number, number, number]> = [];
    // Gravity: the lowest free position counts
    for (let tongueTop = -10; tongueTop <= 10 && seats.length === 0; tongueTop += 0.25) {
      for (let depth = 5; depth <= 11; depth += 0.25) {
        const at: [number, number, number] = [slotX, -bb.min[1] - depth, tongueTop - tongue.max[2]];
        if (!free(...at) || free(at[0], at[1], at[2] - 0.5) || free(at[0], at[1] + 1.5, at[2])) continue;
        seats.push(at);
        break;
      }
    }
    expect(seats.length, "kein freier Sitz, der nach unten und nach vorn hält").toBe(1);
    const [x, y, z] = seats[0]!;
    expect(free(x, y + 4, z), "lässt sich nach vorn abziehen").toBe(false);
    expect(free(x, y, z - 2), "rutscht nach unten").toBe(false);

    // Way in: push the lifted part into the slots, then lower it
    const ways = [6, 6.5, 7, 7.25, 7.5, 8, 8.5].filter(
      (lift) => [1, 3, 5, 7, 9, 11, 13].every((out) => free(x, y + out, z + lift)) && [0.25, 0.5, 0.75].every((f) => free(x, y, z + lift * f)) && free(x, y, z + lift)
    );
    expect(ways.length, "lässt sich nicht einhängen").toBeGreaterThan(0);
  });
});

describe("2: magnet pockets stay inside the plate", () => {
  it.each([[30, 20, 10], [40, 25, 12], [40, 30, 20], [60, 40, 20]])("%i × %i mm with Ø %i is refused", async (widthMm, lengthMm, magnetDiameterMm) => {
    const r = labels.validateSwapTagParameters({ ...labels.DEFAULT_SWAP_TAG_PARAMETERS, connectorKind: "magnet_swap", widthMm, lengthMm, magnetDiameterMm });
    const issue = issueOf(r, "LABEL.SWAP_MAGNET_TOO_LARGE");
    expect(issue?.severity).toBe("blocker");
    expect(issue?.fieldPaths).toContain("/parameters/lengthMm");
    // The length named in the message is enough, one millimetre less is not
    const named = Number(issue!.messageParams!.neededLengthMm);
    const at = (length: number) =>
      labels.validateSwapTagParameters({ ...labels.DEFAULT_SWAP_TAG_PARAMETERS, connectorKind: "magnet_swap", widthMm, lengthMm: length, magnetDiameterMm });
    expect(issueOf(at(named), "LABEL.SWAP_MAGNET_TOO_LARGE")).toBeUndefined();
    expect(issueOf(at(named - 1), "LABEL.SWAP_MAGNET_TOO_LARGE")).toBeDefined();

    // Tightest accepted size: the pockets leave the outline of the plate untouched
    const built = await build("swap-tags", { ...labels.DEFAULT_SWAP_TAG_PARAMETERS, connectorKind: "magnet_swap", widthMm, lengthMm: named, magnetDiameterMm, magnetDepthMm: 2, plateThicknessMm: 3, carrierThicknessMm: 3, labelText: "" });
    expect(built.issues.filter((i) => i.severity === "blocker")).toEqual([]);
    const plate = solid(built.parts.find((p) => p.partId === "plate_magnet")!);
    const { min, max } = plate.boundingBox();
    for (let z = min[2] + 0.2; z < max[2]; z += 0.4) {
      const outlines = keep(plate.slice(z)).toPolygons().filter((poly: any) => ringArea(poly) > 0);
      expect(outlines).toHaveLength(1);
      expect(Math.abs(ringArea(outlines[0]))).toBeGreaterThan((max[0] - min[0]) * (max[1] - min[1]) * 0.85);
    }
  });
});

function ringArea(poly: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x, y] = poly[i]!;
    const [u, v] = poly[(i + 1) % poly.length]!;
    a += x * v - u * y;
  }
  return a / 2;
}

describe("3: SVG import", () => {
  const read = (inner: string, root = "") => geometry.parseSafeSvgGeometry(`<svg viewBox="0 0 100 100" ${root}>${inner}</svg>`);
  const area = (r: ReturnType<typeof read>) => r.polygons.reduce((sum, poly) => sum + Math.abs(ringArea(poly as Array<[number, number]>)), 0);

  it("builds arcs, also with compact flags", () => {
    for (const d of ["M10 30a20 20 0 1 0 40 0a20 20 0 1 0-40 0z", "M10 30a20 20 0 1040 0 20 20 0 10-40 0z"]) {
      const r = read(`<path d="${d}"/>`);
      expect(r.ok).toBe(true);
      expect(area(r) / (Math.PI * 400)).toBeCloseTo(1, 1);
      expect(r.bounds.width).toBeCloseTo(40, 1);
    }
    expect(area(read(`<path d="M10 50A20 20 0 0 1 50 50Z"/>`)) / (Math.PI * 200)).toBeCloseTo(1, 1);
  });

  it("builds S and T like the written-out curves", () => {
    const same = (a: string, b: string) => expect(read(`<path d="${a}"/>`).polygons).toEqual(read(`<path d="${b}"/>`).polygons);
    same("M10 10C10 0 30 0 30 10S50 20 50 10V40H10z", "M10 10C10 0 30 0 30 10C30 20 50 20 50 10V40H10z");
    same("M10 10c0-10 20-10 20 0s20 10 20 0v30h-40z", "M10 10C10 0 30 0 30 10C30 20 50 20 50 10V40H10z");
    same("M10 10Q20 0 30 10T50 10V40H10z", "M10 10Q20 0 30 10Q40 20 50 10V40H10z");
    same("M10 10q10-10 20 0t20 0v30h-40z", "M10 10Q20 0 30 10Q40 20 50 10V40H10z");
  });

  it.each([
    ["defs", `<defs><rect width="50" height="50"/></defs>`],
    ["clipPath", `<clipPath id="c"><rect width="50" height="50"/></clipPath>`],
    ["mask", `<mask id="m"><rect width="50" height="50"/></mask>`],
    ["symbol", `<symbol id="s"><rect width="50" height="50"/></symbol>`],
    ["fill none", `<rect width="50" height="50" fill="none"/>`],
    ["fill none by style", `<rect width="50" height="50" style="fill: none"/>`],
    ["display none inherited", `<g style="display:none"><g><rect width="50" height="50"/></g></g>`],
    ["visibility hidden inherited", `<g visibility="hidden"><rect width="50" height="50"/></g>`],
    ["class", `<style>.hid{display:none}</style><rect class="hid" width="50" height="50"/>`],
    ["comment", `<!-- <rect width="50" height="50"/> -->`],
  ])("leaves out %s", (_name, hidden) => {
    const r = read(`${hidden}<rect width="10" height="10"/>`);
    expect(r.ok).toBe(true);
    expect(area(r)).toBeCloseTo(100, 5);
  });

  it("explains in German what it cannot build", () => {
    const lines = read(`<path d="M0 0H50V50" fill="none" stroke="#000"/>`);
    expect(lines.ok).toBe(false);
    expect(contracts.issueUserText(lines.issues[0]!)).toMatch(/Linie ohne Füllung/);
    const mixed = read(`<path d="M0 0H50V50" fill="none" stroke="#000"/><rect width="10" height="10"/>`);
    expect(mixed.ok).toBe(true);
    expect(mixed.issues.map((i) => i.severity)).toEqual(["warning"]);
    const use = read(`<defs><rect id="r" width="9" height="9"/></defs><use href="#r"/>`);
    expect(use.ok).toBe(false);
    expect(contracts.issueUserText(use.issues[0]!)).toMatch(/Verknüpfte Kopien/);
    const broken = read(`<path d="M0 0H10V10H0z M20 20 X"/>`);
    expect(broken.ok).toBe(true);
    expect(contracts.issueUserText(broken.issues[0]!)).toMatch(/beschädigt/);
  });

  it("starts the next outline where the closed one began", () => {
    expect(area(read('<path d="M50 50h40v40h-40z h-40v-40h40z"/>'))).toBeCloseTo(3200, 0);
    expect(area(read('<path d="M50 50h40v40h-40z l-40 0 0-40z"/>'))).toBeCloseTo(2400, 0);
  });

  it("takes percentages from the viewBox and leaves the backdrop out", () => {
    expect(area(read('<rect x="10%" y="10%" width="50%" height="20%"/>', 'width="20"'))).toBeCloseTo(1000, 0);
    expect(read('<circle cx="50%" cy="50%" r="40%"/>').bounds.width).toBeCloseTo(80, 0);
    const logo = read('<rect width="100%" height="100%" fill="#fff"/><rect x="10" y="10" width="20" height="20"/>');
    expect([logo.ok, area(logo)]).toEqual([true, 400]);
    expect(logo.issues.map((i) => i.severity)).toEqual(["warning"]);
    const plate = read('<rect width="100%" height="100%" rx="8"/>');
    expect([plate.ok, plate.bounds.width, plate.issues.length]).toEqual([true, 100, 0]);
    expect(geometry.parseSafeSvgGeometry('<svg width="100%"><circle cx="50%" cy="50%" r="10"/></svg>').bounds.width).toBeCloseTo(20, 0);
  });

  it("reads style sheets in their own order and without comments, CDATA and print rules", () => {
    const styled = (css: string, cls = "a b") => read(`<style>${css}</style><rect class="${cls}" width="20" height="20"/>`).ok;
    expect(styled(".a{fill:none}.b{fill:red}", "b a")).toBe(true);
    expect(styled(".b{fill:red}.a{fill:none}", "a b")).toBe(false);
    expect(styled(".a{fill:none}.b{fill:red}.a{fill:none}")).toBe(false);
    expect(styled("@media print{.a{fill:none}} @font-face{src:x} .b{fill:red}")).toBe(true);
    expect(styled("@media print{.a{fill:red}}.b{fill:none}")).toBe(false);
    expect(styled("@media screen{.a{fill:none}}")).toBe(false);
    expect(styled("@import 'x';.a{fill:none}")).toBe(false);
    expect(styled("<![CDATA[.a{fill:none}]]>")).toBe(false);
    expect(styled("/* {x} */.a{fill:none}/*.a{fill:red}*/")).toBe(false);
  });

  it("keeps hostile style sheets fast", () => {
    const t0 = performance.now();
    for (const css of ["{".repeat(1_500_000), "@media print{".repeat(120_000), "/*".repeat(700_000), ".a{fill:red}".repeat(100_000), " ".repeat(1_500_000)]) {
      read(`<style>${css}</style>${'<rect class="a a a a" width="9" height="9"/>'.repeat(5_000)}`);
    }
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  it("keeps hostile paths fast and limited", () => {
    const t0 = performance.now();
    const arcs = geometry.parseSafeSvgGeometry(`<svg><path d="M0 0${"a1 1 0 011 1".repeat(150_000)}"/></svg>`);
    expect(arcs.issues.map((i) => i.code)).toContain("LABEL.SVG_TOO_COMPLEX");
    for (const d of [`M0 0${" ".repeat(1_900_000)}X`, `M0 0L${"1".repeat(1_900_000)}`, `M0 0L${"1.".repeat(900_000)}`]) geometry.parseSafeSvgGeometry(`<svg><path d="${d}"/></svg>`);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe("4 and 9: bricks", () => {
  const brick = (singleBrick: Params, wallThicknessMm = 1.5) =>
    build("brick-builder", { ...labels.DEFAULT_BRICK_BUILDER_PARAMETERS, mode: "single_brick", wallThicknessMm, singleBrick: { kind: "brick", heightPlates: 3, colorHex: "#E11D48", ...singleBrick } });

  it.each([1.5, 1.8, 2.2])("wall %f mm: stacked bricks do not cut into each other", async (wall) => {
    for (const shape of [{ studsX: 2, studsY: 2 }, { studsX: 4, studsY: 2 }, { kind: "round", studsX: 1, studsY: 1 }, { kind: "round", studsX: 2, studsY: 2 }]) {
      const r = await brick(shape, wall);
      const m = whole(r);
      const height = m.boundingBox().max[2] - 1.64;
      expect(height).toBeCloseTo(9.6, 1);
      expect(overlap(m, moved(m, 0, 0, 9.6)), JSON.stringify(shape)).toBeLessThan(0.05);
    }
  });

  it.each([[1, 1], [2, 4], [3, 5], [4, 12]])("round %i×: %i studs on the grid inside the circle", async (size, studs) => {
    const m = whole(await brick({ kind: "round", studsX: size, studsY: size }));
    const { max } = m.boundingBox();
    expect(max[0]).toBeLessThanOrEqual(size * 4);
    const rings = keep(m.slice(max[2] - 0.5)).toPolygons().filter((poly: any) => ringArea(poly) > 5);
    expect(rings.length).toBe(studs);
    for (const ring of rings) {
      const cx = ring.reduce((s: number, p: number[]) => s + p[0]!, 0) / ring.length;
      expect(Math.abs(((cx / 8 + (size - 1) / 2) % 1 + 1.5) % 1 - 0.5)).toBeLessThan(0.05);
    }
  });
});

describe("5: characters without a glyph are reported once in every module", () => {
  it.each<[string, Params, string]>([
    ["swap-tags", { ...labels.DEFAULT_SWAP_TAG_PARAMETERS, labelText: "日本" }, "/parameters/labelText"],
    ["hinge-box", { ...labels.DEFAULT_HINGE_BOX_PARAMETERS, lidText: "日本" }, "/parameters/lidText"],
    ["stamp-craft", { ...labels.DEFAULT_STAMP_CRAFT_PARAMETERS, primaryText: "日本", secondaryText: "" }, "/parameters/primaryText"],
    ["brick-builder", { ...labels.DEFAULT_BRICK_BUILDER_PARAMETERS, mode: "single_brick", singleBrick: { kind: "labeled_tile", studsX: 4, studsY: 2, heightPlates: 1, colorHex: "#E11D48", labelText: "日本" } }, "/parameters/singleBrick/labelText"],
    ["organizer-systems", { ...labels.DEFAULT_ORGANIZER_PARAMS, organizerFamily: "cable_tag", labelText: "日本" }, "/parameters/labelText"],
    ["din-signs", { ...labels.DEFAULT_DIN_SIGN_PARAMS, captionText: "日本", subText: "" }, "/parameters/captionText"],
    ["gadgets-3d", { ...labels.DEFAULT_GADGET_PARAMS, gadgetFamily: "shopping_token", monogramText: "日本" }, "/parameters/monogramText"],
  ])("%s", async (moduleId, parameters, fieldPath) => {
    const r = await build(moduleId, parameters);
    const found = r.issues.filter((i) => i.code === "CORE.FONT_MISSING_GLYPHS");
    expect(found.map((i) => i.fieldPaths)).toEqual([[fieldPath]]);
    expect(contracts.issueUserText(found[0]!)).toMatch(/nicht/);
  });
});

describe("6: assembly check in the live preview", () => {
  it("also warns about floating parts in the preview of models below the triangle limit", () => {
    const cube = (id: string, z: number) => {
      const m = wasm.Manifold.cube([5, 5, 5]).translate([0, 0, z]);
      return geometry.buildGeometryPart(id, id, "body", geometry.extractSolidFromManifold(m), "#888888", [id]);
    };
    const parts = [cube("a", 0), cube("b", 9)];
    const preview = geometry.validateGeometryParts(parts, {}, { qualityProfile: "preview" }).map((i) => i.code);
    expect(preview).toEqual(geometry.validateGeometryParts(parts, {}, { qualityProfile: "standard" }).map((i) => i.code));
    expect(preview.length).toBeGreaterThan(0);
  });
});

describe("7 and 12: organizers", () => {
  const organizer = (parameters: Params) => build("organizer-systems", { ...labels.DEFAULT_ORGANIZER_PARAMS, ...parameters });

  it("label ledge and desk clamp print without supports", async () => {
    for (const [unitsX, heightUnits] of [[1, 2], [1, 3], [2, 4], [3, 6]]) {
      const r = await organizer({ organizerFamily: "gridfinity_bin", unitsX, unitsY: 1, heightUnits, labelTab: true, magnetHoles: false, labelText: "M3" });
      // Above the feet with their 0.5 mm gaps
      expect(overhangArea(whole(r), 5.5), `${unitsX}×1×${heightUnits}`).toBeLessThan(1);
      expect(issueOf(r, "ORG.SUPPORT_NEEDED")).toBeUndefined();
    }
    for (const deskThicknessMm of [14, 22, 38]) {
      for (const cableDiameterMm of [3.5, 6, 12]) {
        const r = await organizer({ organizerFamily: "cable_clip", mountStyle: "desk_clamp", slotCount: 3, deskThicknessMm, cableDiameterMm });
        expect(overhangArea(whole(r), 0.21)).toBeLessThan(1);
      }
    }
  });

  it("parts that need supports say so and are not called support-free", async () => {
    for (const hookStyle of ["single_j", "double_fork", "ring_holder", "dual_slot_heavy"]) {
      const r = await organizer({ organizerFamily: "skadis_hook", hookStyle });
      const needsSupport = overhangArea(whole(r), 0.21) > 10;
      expect(needsSupport, hookStyle).toBe(hookStyle !== "single_j");
      expect(issueOf(r, "ORG.SUPPORT_NEEDED") !== undefined, hookStyle).toBe(needsSupport);
      expect((r.metadata as any).supportFree, hookStyle).toBe(!needsSupport);
    }
  });

  it.each([["", false], ["", true], ["M3", false]])("bins stack in whole 7 mm units (label „%s“, magnets %s)", async (labelText, magnetHoles) => {
    for (const heightUnits of [3, 4]) {
      const m = whole(await organizer({ organizerFamily: "gridfinity_bin", unitsX: 2, unitsY: 1, heightUnits, labelTab: true, labelText, magnetHoles }));
      const { min, max } = m.boundingBox();
      expect(max[0] - min[0]).toBeCloseTo(83.5, 1);
      expect(overlap(m, moved(m, 0, 0, heightUnits * 7))).toBeLessThan(0.05);
      expect(overlap(m, moved(m, 0, 0, heightUnits * 7 - 0.15))).toBeGreaterThan(0.5);
      // The lip centres the upper bin: half a millimetre sideways is already blocked
      expect(overlap(m, moved(m, 0.5, 0, heightUnits * 7))).toBeGreaterThan(0.1);
    }
  });
});

describe("8, 10 and 11: stamps and moulds", () => {
  const craft = (parameters: Params) => ({ ...labels.DEFAULT_STAMP_CRAFT_PARAMETERS, ...parameters });

  it("roller patterns end with the roller", async () => {
    for (const rollerPattern of ["honeycomb", "brick_wall", "waves", "stars", "ribs", "text_repeat"]) {
      for (const lengthOrHeightMm of [64, 95, 130]) {
        const r = await build("stamp-craft", craft({ craftKind: "pattern_roller", outputMode: "sleeve_only", rollerPattern, lengthOrHeightMm, diameterOrWidthMm: 44 }));
        const { min, max } = solid(r.parts.find((p) => p.partId === "pattern_roller_sleeve")!).boundingBox();
        expect(min[2], `${rollerPattern} ${lengthOrHeightMm}`).toBeGreaterThanOrEqual(-0.001);
        expect(max[2] - min[2], `${rollerPattern} ${lengthOrHeightMm}`).toBeCloseTo(lengthOrHeightMm, 2);
      }
    }
  });

  it.each<[string, Params, string[]]>([
    ["roller 120×260", { craftKind: "pattern_roller", diameterOrWidthMm: 120, lengthOrHeightMm: 260 }, ["diameterOrWidthMm", "lengthOrHeightMm"]],
    ["clay mould 200/35", { craftKind: "clay_mold", diameterOrWidthMm: 200, depthOrThicknessMm: 35 }, ["diameterOrWidthMm", "depthOrThicknessMm"]],
    ["cookie cutter depth 35", { craftKind: "cookie_cutter", diameterOrWidthMm: 60, depthOrThicknessMm: 35 }, ["depthOrThicknessMm"]],
    ["door sign 280×120", { craftKind: "slide_door_sign", diameterOrWidthMm: 280, lengthOrHeightMm: 120 }, ["diameterOrWidthMm", "lengthOrHeightMm"]],
  ])("%s: limited sizes are reported", (_name, parameters, fields) => {
    const r = labels.validateStampCraftParameters(craft(parameters));
    const reported = r.issues.filter((i) => i.code === "CRAFT.PARAMETER_CLAMPED").flatMap((i) => i.fieldPaths);
    for (const field of fields) {
      expect(reported.filter((path) => path === `/parameters/${field}`), field).toHaveLength(1);
      expect((r.params as any)[field]).toBeLessThan(Number(parameters[field]));
    }
  });

  it("curated craft templates are neither limited nor refused", () => {
    for (const t of labels.CURATED_CRAFT_TEMPLATES) {
      const r = labels.validateStampCraftParameters(t.parameters as unknown as Params);
      expect(r.issues.filter((i) => ["CRAFT.PARAMETER_CLAMPED", "CRAFT.STAMP_TOO_SMALL"].includes(i.code)), t.templateId).toEqual([]);
    }
  });

  it.each([["circle", 16], ["hexagon", 16], ["heart", 22], ["rounded_rect", 16]])("%s %i mm: too small for the handle, the named size holds", async (shape, size) => {
    const at = (mm: number) => craft({ craftKind: "makers_mark", outputMode: "head_only", shape, diameterOrWidthMm: mm, lengthOrHeightMm: mm });
    const refused = labels.validateStampCraftParameters(at(size));
    const issue = issueOf(refused, "CRAFT.STAMP_TOO_SMALL");
    expect(refused.valid).toBe(false);
    const min = Number(issue!.messageParams!.minMm);
    expect(contracts.issueUserText(issue!)).toContain(`${min} mm`);
    const r = await build("stamp-craft", at(min));
    expect(issueOf(r, "CRAFT.STAMP_TOO_SMALL")).toBeUndefined();
    const head = solid(r.parts.find((p) => p.partId === "makers_mark_head")!);
    // At the height of the socket one closed ring: the outline and the socket
    const { max, min: low } = head.boundingBox();
    const rings = [1, 2, 3].map((dz) => keep(head.slice(low[2] + dz)).toPolygons().length);
    const ringsFromTop = [0.5, 1, 2].map((dz) => keep(head.slice(max[2] - dz)).toPolygons().length);
    expect([...rings, ...ringsFromTop].some((n) => n === 2)).toBe(true);
    expect(head.decompose().map(keep)).toHaveLength(1);
  });
});

describe("13: bayonet holds", () => {
  it.each([14, 16, 20, 28])("width %i mm: the play leaves the head its hold and the limit is reported", (widthMm) => {
    const r = labels.validateSwapTagParameters({ ...labels.DEFAULT_SWAP_TAG_PARAMETERS, connectorKind: "snap_pin", widthMm, lengthMm: 60, clearanceMm: 0.8 });
    const headR = Math.min(2.8, widthMm * 0.14);
    expect(headR - headR * 0.62 - r.params.clearanceMm).toBeGreaterThanOrEqual(0.35 - 1e-9);
    expect(r.issues.filter((i) => i.code === "LABEL.PARAMETER_CLAMPED").map((i) => i.fieldPaths)).toEqual([["/parameters/clearanceMm"]]);
    const normal = labels.validateSwapTagParameters({ ...labels.DEFAULT_SWAP_TAG_PARAMETERS, connectorKind: "snap_pin", widthMm, lengthMm: 60 });
    expect(issueOf(normal, "LABEL.PARAMETER_CLAMPED")).toBeUndefined();
  });
});

describe("13b: dovetail holds", () => {
  it.each([1.6, 2.2, 3])("plate %d mm: the widest play still leaves the plate its hold", async (plateThicknessMm) => {
    const raw = { ...labels.DEFAULT_SWAP_TAG_PARAMETERS, connectorKind: "dovetail_slide", plateThicknessMm, clearanceMm: 0.8, labelText: "" };
    const r = labels.validateSwapTagParameters(raw);
    const bevel = Math.min(1.4, Math.max(2.2, r.params.plateThicknessMm) * 0.55);
    expect(bevel - r.params.clearanceMm * 1.42).toBeGreaterThanOrEqual(0.35 - 0.01);
    expect(issueOf(r, "LABEL.PARAMETER_CLAMPED")).toBeDefined();
  });
});

describe("15: 3MF with control characters", () => {
  const CONTROL = String.fromCharCode(0, 7, 27, 0xfffe);
  // eslint-disable-next-line no-control-regex
  const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;

  it("writes valid XML and recognises invalid XML", () => {
    const part = geometry.buildGeometryPart("a", "a", "body", geometry.extractSolidFromManifold(wasm.Manifold.cube([5, 5, 5])), "#888888", ["a"]);
    const bytes = geometry.export3mf([part], { title: `Schild${CONTROL} „Öl“ 😀 & <b>\ttest`, engineVersion: `1${CONTROL}`, inputDigest: "0".repeat(64) });
    const files = unzipSync(bytes);
    const xml = strFromU8(files["3D/3dmodel.model"]!);
    expect(FORBIDDEN.test(xml)).toBe(false);
    expect(xml).toContain("Schild „Öl“ 😀 &amp; &lt;b&gt;\ttest");
    expect(geometry.validate3mf(bytes).errors).toEqual([]);

    const damaged = zipSync({ ...files, "3D/3dmodel.model": strToU8(xml.replace("Schild", `Schild${String.fromCharCode(7)}`)) });
    const report = geometry.validate3mf(damaged);
    expect(report.valid).toBe(false);
    expect(report.errors.join()).toContain("U+0007");
  });
});
