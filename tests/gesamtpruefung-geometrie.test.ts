import { describe, expect, it } from "vitest";
import { issueUserText, type GeometryRequest, type StructuredIssue } from "../packages/contracts/src/index.js";
import { buildAndVerifyQrGeometry, buildGeometryPart, checkPartAssembly, extractSolidFromManifold, getManifoldWasm, relativeLuminance, validateGeometryParts } from "../packages/geometry/src/index.js";
import * as labels from "../packages/modules/labels/src/index.js";

type Params = Record<string, any>;
const BUILDERS: Record<string, { build: (r: GeometryRequest) => Promise<any>; defaults: object }> = {
  "hinge-box": { build: labels.buildHingeBoxGeometry, defaults: labels.DEFAULT_HINGE_BOX_PARAMETERS },
  "din-signs": { build: labels.buildDinSignGeometry, defaults: labels.DEFAULT_DIN_SIGN_PARAMS },
  "brick-builder": { build: labels.buildBrickBuilderGeometry, defaults: labels.DEFAULT_BRICK_BUILDER_PARAMETERS },
  "stamp-craft": { build: labels.buildStampCraftGeometry, defaults: labels.DEFAULT_STAMP_CRAFT_PARAMETERS },
  "swap-tags": { build: labels.buildSwapTagGeometry, defaults: labels.DEFAULT_SWAP_TAG_PARAMETERS },
  "tabletop-games": { build: labels.executeTabletopGamesGeometry, defaults: labels.DEFAULT_GAME_PARAMS },
  labels: { build: (r) => labels.buildLabelsGeometry(r), defaults: {} },
};
const build = (moduleId: string, parameters: Params) =>
  BUILDERS[moduleId]!.build({
    requestId: "t", revisionId: "t", purpose: "export", moduleId, moduleVersion: "1.0.0", qualityProfile: "standard",
    parameters: { ...structuredClone(BUILDERS[moduleId]!.defaults), ...parameters },
  } as unknown as GeometryRequest);
const codes = (r: { issues: StructuredIssue[] }, severity?: string) => r.issues.filter((i) => !severity || i.severity === severity).map((i) => i.code);
const label = (id: string, change: (p: Params) => void = () => {}): Params => {
  const p = structuredClone(labels.CURATED_LABEL_TEMPLATES.find((t) => t.templateId === `tpl-label-${id}`)!.parameters) as Params;
  change(p);
  return p;
};
const wasm = await getManifoldWasm();
const solid = (part: { mesh?: { positions: number[]; indices: number[] } | null }) => {
  const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(part.mesh!.positions), triVerts: new Uint32Array(part.mesh!.indices) });
  mesh.merge();
  return new wasm.Manifold(mesh);
};
/** Every message a member can see: plain German, no parameter names. */
const expectReadable = (issues: StructuredIssue[]) => {
  for (const issue of issues) {
    const text = issueUserText(issue);
    expect(text).toMatch(/\s/);
    expect(text).not.toMatch(/[a-z]Mm\b|[a-z]_[a-z]|fitMode|===|Vertrag/);
  }
};

describe("Nr. 1: Klappbox mit zu dicker Wand", () => {
  it("endet zehnmal mit einer Sperre statt mit einem Absturz, danach bauen andere Vorlagen", async () => {
    for (let i = 0; i < 10; i++) {
      const r = await build("hinge-box", {
        boxShape: "heart", widthMm: 42, depthMm: 16, wallThicknessMm: 6, cornerRadiusMm: 4, latchKind: "snap_clip",
        dividerLayout: i % 2 ? "grid_2x1" : "pill_7day", outputMode: "print_in_place", lidText: "", lidIconId: "",
      });
      expect(codes(r, "blocker")).toEqual(["BOX.NO_INNER_SPACE"]);
      expect(r.parts).toHaveLength(0);
    }
    expect((await build("hinge-box", {})).parts.length).toBeGreaterThan(0);
    expect((await build("swap-tags", {})).parts.length).toBeGreaterThan(0);
  });
});

describe("Nr. 2 und 13: WLAN-Code auf Schildern", () => {
  const wifi = { wifiQrEnabled: true, wifiSsid: "Gast", wifiPassword: "Hallo2026!", wifiSecurity: "WPA" };

  it("sperrt den Code auf Warn- und Verbotszeichen, ohne die Schildart zu ändern", async () => {
    for (const [signKind, pictogram] of [["warning", "hot_surface"], ["prohibition", "no_entry"]]) {
      const r = await build("din-signs", { signKind, pictogram, ...wifi });
      expect(codes(r, "blocker"), signKind).toContain("SIGN.QR_NOT_ON_SIGN_KIND");
      expect(r.parts, signKind).toHaveLength(0);
      expectReadable(r.issues);
    }
    expect(codes(await build("din-signs", { signKind: "info", pictogram: "wifi", widthMm: 148, heightMm: 72, ...wifi }), "blocker")).toEqual([]);
  });

  it("sperrt fehlenden Namen und unmögliches Passwort", async () => {
    const info = { signKind: "info", pictogram: "wifi", widthMm: 148, heightMm: 72, ...wifi };
    const blockers = async (p: Params) => codes(await build("din-signs", { ...info, ...p }), "blocker");
    expect(await blockers({ wifiPassword: "" })).toContain("SIGN.WIFI_PASSWORD_INVALID");
    expect(await blockers({ wifiPassword: "kurz" })).toContain("SIGN.WIFI_PASSWORD_INVALID");
    expect(await blockers({ wifiSsid: " " })).toContain("SIGN.WIFI_NAME_MISSING");
    expect(await blockers({ wifiPassword: "", wifiSecurity: "nopass" })).toEqual([]);
    expect(await blockers({ wifiPassword: "ab12".repeat(16) })).toEqual([]);
  });
});

describe("Nr. 4 und 17: Klemmbausteine", () => {
  const brick = (b: Params, wallThicknessMm = 1.5) =>
    build("brick-builder", { mode: "single_brick", wallThicknessMm, studDiameterMm: 4.82, singleBrick: { colorHex: "#ff0000", labelText: "", ...b } });

  it("Schrägsteine bleiben in einem Stück", async () => {
    for (const [studsX, studsY, platesH] of [[2, 2, 1], [4, 4, 1], [1, 5, 3], [1, 2, 5], [1, 2, 6], [6, 6, 2], [3, 4, 2]]) {
      const r = await brick({ kind: "slope", studsX, studsY, platesH });
      expect(solid(r.parts[0]).decompose(), `${studsX}x${studsY}x${platesH}`).toHaveLength(1);
      expect(codes(r)).toEqual([]);
    }
  });

  it("runder Stein 2x1 lässt sich mit dicker Wand genauso stapeln wie 1x1", async () => {
    const stacked = async (studsX: number) => {
      const r = await brick({ kind: "round", studsX, studsY: 1, platesH: 3 }, 2.2);
      const s = solid(r.parts[0]);
      return s.intersect(s.translate([0, 0, r.parts[0].boundsMm.max[2] - 1.7])).volume();
    };
    expect(await stacked(2)).toBeCloseTo(await stacked(1), 2);
  });
});

describe("Nr. 5, 8, 9, 10 und 11: Schilder", () => {
  it("Nr. 5: Schablone mit einer 8 bekommt Stege", async () => {
    for (const text of ["8", "B", "80"]) {
      const r = await build("labels", label("stencil", (p) => { p.textBlocks[0].text = text; }));
      expect(codes(r, "blocker"), text).toEqual([]);
      expect(solid(r.parts[0]).decompose(), text).toHaveLength(1);
    }
  });

  it("Nr. 8: erhabener Rahmen im Halter oder im Schlitz wird gesperrt", async () => {
    for (const id of ["insert", "desk"]) {
      const r = await build("labels", label(id, (p) => { p.marking = { mode: "raised", heightMm: 0.8 }; p.layout.border = { widthMm: 1.5, insetMm: 1.5 }; }));
      expect(codes(r, "blocker"), id).toContain("LABEL.MOUNT_CONTENT_COLLISION");
      expect(r.issues.map(issueUserText).join(" "), id).toContain("Der Rahmen steht vor");
      expectReadable(r.issues);
    }
  });

  it("Nr. 9: erhabener Text im Schlitz des Standfußes wird gesperrt, vertiefter nur gemeldet", async () => {
    const low = (marking: Params) => label("desk", (p) => {
      p.marking = marking;
      p.textBlocks = p.textBlocks.slice(0, 1);
      p.textBlocks[0].frame.yMm = -p.size.heightMm / 2 + p.textBlocks[0].frame.heightMm / 2 + 1;
    });
    const raised = await build("labels", low({ mode: "raised", heightMm: 1 }));
    expect(codes(raised, "blocker")).toContain("LABEL.MOUNT_CONTENT_COLLISION");
    const engraved = await build("labels", low({ mode: "engraved", depthMm: 0.6 }));
    expect(codes(engraved, "blocker")).toEqual([]);
    expect(codes(engraved, "warning")).toContain("LABEL.MOUNT_CONTENT_HIDDEN");
    for (const id of ["insert", "desk"]) expect(codes(await build("labels", label(id)))).toEqual([]);
  });

  it("Nr. 10: der Schlitz schneidet den Standfuß nie durch", async () => {
    const stand = (thicknessMm: number, angleDeg: number) => build("labels", label("desk", (p) => { p.size.thicknessMm = thicknessMm; p.mounting.angleDeg = angleDeg; }));
    for (const [thickness, angle] of [[11, 45], [16, 60]] as const) {
      const r = await stand(thickness, angle);
      expect(codes(r, "blocker"), `${thickness}/${angle}`).toContain("LABEL.STAND_BASE_TOO_THIN");
      expectReadable(r.issues);
    }
    const ok = await stand(3, 60);
    expect(codes(ok, "blocker")).toEqual([]);
    expect(solid(ok.parts.find((p: { partId: string }) => p.partId === "stand")).decompose()).toHaveLength(1);
  });

  it("Nr. 11: große Schilder und Wechselschilder melden, dass sie nicht auf ein kleines Druckbett passen", async () => {
    const big = await build("labels", label("workshop", (p) => { p.outline = { kind: "rectangle" }; p.mounting = { kind: "none" }; p.size.widthMm = 300; p.size.heightMm = 300; }));
    expect(codes(big, "blocker")).toEqual([]);
    expect(codes(big, "warning")).toContain("CORE.BUILD_VOLUME_EXCEEDED");
    const tag = { widthMm: 30, holeKind: "none", outputMode: "both", labelText: "" };
    expect(codes(await build("swap-tags", { ...tag, lengthMm: 180 }), "warning")).toContain("CORE.BUILD_VOLUME_EXCEEDED");
    expect(codes(await build("swap-tags", { ...tag, lengthMm: 90 }))).not.toContain("CORE.BUILD_VOLUME_EXCEEDED");
  });

  it("Meldungen nennen keine Feldnamen", () => {
    const wrong = [
      label("workshop", (p) => { p.marking = { mode: "through_cut" }; }),
      label("stencil", (p) => { p.marking = { mode: "raised", heightMm: 0.6 }; }),
      label("workshop", (p) => { p.outline = { kind: "hexagon" }; }),
      label("workshop", (p) => { p.textBlocks[0].fitMode = "fixed"; p.textBlocks[0].minFontSizeMm = 4; }),
      label("workshop", (p) => { p.textBlocks[0].fitMode = "shrink_to_fit"; p.textBlocks[0].minFontSizeMm = null; }),
      label("qr", (p) => { p.marking = { mode: "engraved", depthMm: 0.6 }; }),
      label("desk", (p) => { p.mounting.baseDepthMm = 10; }),
      label("workshop", (p) => { p.mounting = structuredClone(label("desk").mounting); }),
      label("workshop", (p) => { p.size.widthMm = "breit"; }),
    ];
    for (const p of wrong) {
      const { issues } = labels.validateLabelsParameters(p);
      expect(issues.length).toBeGreaterThan(0);
      expectReadable(issues);
    }
  });
});

describe("Nr. 6: Ausgabe passend zum Produkt", () => {
  it("eine Ausgabe vom anderen Produkt fällt auf den vollen Umfang zurück", async () => {
    const ids = async (p: Params) => (await build("stamp-craft", p)).parts.map((x: { partId: string }) => x.partId).sort();
    expect(await ids({ craftKind: "pattern_roller", outputMode: "complete" })).toEqual(await ids({ craftKind: "pattern_roller", outputMode: "roller_with_handle" }));
    for (const outputMode of ["roller_with_handle", "sleeve_only", "embossing_folder"]) {
      expect(await ids({ craftKind: "makers_mark", outputMode }), outputMode).toEqual(await ids({ craftKind: "makers_mark", outputMode: "complete" }));
    }
    expect((await ids({ craftKind: "pattern_roller", outputMode: "sleeve_only" })).length).toBeLessThan((await ids({ craftKind: "pattern_roller", outputMode: "roller_with_handle" })).length);
  });
});

describe("Nr. 7: Prüfung vieler gleicher Teile", () => {
  const M = wasm.Manifold;
  const part = (id: string, solids: any[]) => buildGeometryPart(id, id, "body", extractSolidFromManifold(M.union(solids)), "#ffffff", [id]);

  it("zählt gleiche Teile so, als wäre jedes einzeln geprüft worden", () => {
    const at = Array.from({ length: 12 }, (_, i): [number, number, number] => [(i % 4) * 14.3 - 20, Math.floor(i / 4) * 13.7, 0]);
    const parts = [
      part("a", [...at.map((p) => M.cube([10, 10, 5]).translate(p)), ...at.slice(0, 3).map(([x, y]) => M.cube([2, 2, 1]).translate([x + 1, y + 1, 9]))]),
      part("b", at.map(([x, y], i) => M.cube([4, 4, 3]).translate([x + 3, y + 3, i === 5 ? 5 : 4]))),
    ];
    const r = checkPartAssembly(wasm, parts, { expectedComponentCounts: { a: 12, b: 12 } });
    expect(r.overlaps).toEqual([{ a: "a", b: "b", volumeMm3: 11 * 16 }]); // one of the twelve only rests on its cube
    expect(r.floating).toEqual(Array(3).fill({ minZMm: 9, volumeMm3: 4 }));
    expect(r.fragments).toEqual([]);
    expect(r.componentMismatches).toEqual([{ partId: "a", expected: 12, actual: 15 }]);
  });

  it("eine volle Platte mit 188 Würfeln ist in Sekunden fertig", async () => {
    const started = Date.now();
    const r = await build("tabletop-games", { gameFamily: "poly_dice", diceKind: "d4", diceSizeMm: 14, setCount: 188, iconId: "none", valueText: "", printerProfileId: "generic-300" });
    expect(codes(r).filter((c) => c.startsWith("CORE."))).toEqual([]);
    expect(Date.now() - started).toBeLessThan(15_000); // 40 s before, about 2 s now
  }, 60_000);

  it("verschluckt einen Absturz des Rechenkerns nicht", async () => {
    const box = part("a", [M.cube([5, 5, 5])]);
    const broken = part("b", [M.cube([5, 5, 5]).translate([20, 0, 0])]);
    const proto = Object.getPrototypeOf(M.cube([1, 1, 1]));
    const decompose = proto.decompose;
    proto.decompose = () => { throw new WebAssembly.RuntimeError("Aborted()"); };
    try {
      expect(() => validateGeometryParts([box, broken], {})).toThrow("Aborted");
      proto.decompose = () => { throw new Error("anderer Fehler"); };
      expect(validateGeometryParts([box, broken], {}).map((i) => i.code)).toEqual(["CORE.ASSEMBLY_CHECK_SKIPPED"]);
    } finally {
      proto.decompose = decompose;
    }
  });
});

describe("Nr. 12: QR-Codes", () => {
  const frame = { xMm: 0, yMm: 0, widthMm: 200, heightMm: 200, rotationDeg: 0 };
  const qr = (payload: string, colors?: { moduleHex: string; backgroundHex: string }) =>
    buildAndVerifyQrGeometry({ id: "q", payloadKind: "text", payload, errorCorrection: "H", frame, fieldPathPrefix: "/q", ...(colors ? { colors } : {}) });

  it("zu langer Inhalt wird gesperrt statt abzubrechen", async () => {
    expect(qr("ü€".repeat(350)).issues.map((i) => i.code)).toEqual(["LABEL.QR_TOO_LONG"]);
    const r = await build("labels", label("qr", (p) => { Object.assign(p.qrBlocks[0], { payloadKind: "text", payload: "ü€".repeat(350), errorCorrection: "H" }); }));
    expect(codes(r, "blocker")).toContain("LABEL.QR_TOO_LONG");
    expectReadable(r.issues);
  });

  it("eine ungültige Farbe ergibt eine Meldung mit Code", () => {
    expect(qr("Hallo", { moduleHex: "schwarz", backgroundHex: "#ffffff" }).issues.map((i) => i.code)).toEqual(["CORE.VALIDATION_FAILED"]);
    expect(() => relativeLuminance("schwarz")).toThrow(/^CORE\.VALIDATION_FAILED: /);
  });
});

describe("Nr. 14, 18 und 19: Wechselsysteme", () => {
  it("Nr. 14: keine Pilzköpfe neben stark gerundeten Ecken", async () => {
    for (const cornerRadiusMm of [12, 16, 20]) {
      const r = await build("swap-tags", { connectorKind: "mushroom_lock", snapStrength: "light", cornerRadiusMm, outputMode: "both", widthMm: 56, labelText: "" });
      expect(codes(r), `${cornerRadiusMm}`).not.toContain("CORE.PART_FLOATING");
      for (const part of r.parts) expect(solid(part).decompose(), `${part.partId} ${cornerRadiusMm}`).toHaveLength(1);
    }
  });

  it("Nr. 18: die Löcher für die Zentrierstifte gehen nicht durch dünne Schilder", async () => {
    const r = await build("swap-tags", { connectorKind: "magnet_swap", carrierThicknessMm: 4, plateThicknessMm: 1.5, magnetDepthMm: 1, labelText: "", outputMode: "both", holeKind: "none" });
    expect(codes(r, "blocker")).toEqual([]);
    const part = (id: string) => solid(r.parts.find((p: { partId: string }) => p.partId === id));
    expect(part("plate_magnet").genus()).toBe(0);
    const pinMm = part("carrier_magnet").boundingBox().max[2] - 4;
    expect(pinMm).toBeGreaterThan(0.4);
    expect(pinMm).toBeLessThan(0.9); // shorter than the hole
  });

  it("Nr. 19: Schrift und Stifte überschneiden sich auf dünnen Schildern nicht", async () => {
    for (const p of [
      { connectorKind: "mushroom_lock", snapStrength: "medium", labelText: "M3", textVertical: true },
      { connectorKind: "snap_pin", labelText: "AB", lengthMm: 180 },
    ]) {
      const r = await build("swap-tags", { ...p, plateThicknessMm: 0.8, outputMode: "plate_only" });
      expect(codes(r), p.connectorKind).not.toContain("CORE.PARTS_OVERLAP");
      expect(r.parts).toHaveLength(2);
    }
  });
});

describe("Bajonettverschluss auf kurzen Schildern", () => {
  const plain = { connectorKind: "snap_pin", labelText: "", holeKind: "none", widthMm: 30, clearanceMm: 0.25, carrierThicknessMm: 3, plateThicknessMm: 2 };
  /** Overlap of the turned plate with the carrier: pushed down by `slideMm`, lifted by `pullMm`. */
  const overlap = async (parameters: Params) => {
    const r = await build("swap-tags", { ...plain, ...parameters });
    expect(codes(r, "blocker")).toEqual([]);
    const [carrier, plate] = ["carrier_bayonet", "plate_bayonet"].map((id) => r.parts.find((p: any) => p.partId === id));
    const middle = (p: any) => (p.boundsMm.min[0] + p.boundsMm.max[0]) / 2;
    const base = solid(carrier).translate([-middle(carrier), 0, 0]);
    const turned = solid(plate).translate([-middle(plate), 0, 0]).rotate([0, 180, 0]).translate([0, 0, carrier.boundsMm.max[2] + 2.01]);
    return Object.assign((slideMm: number, pullMm: number) => turned.translate([0, -slideMm, pullMm]).intersect(base).volume(), {
      // Material between the lowest keyhole and the end of the carrier, measured along its middle
      rimMm: (() => {
        const { min } = base.boundingBox();
        const strip = wasm.Manifold.cube([0.1, 8, 0.1]).translate([-0.05, min[1], min[2] + 0.2]).intersect(base).decompose();
        return Math.min(...strip.map((piece: any) => piece.boundingBox()).filter((box: any) => box.min[1] < min[1] + 0.01).map((box: any) => box.max[1] - box.min[1]));
      })(),
    });
  };

  it("hält so fest wie auf einem langen, auch als Teststück", async () => {
    const full = (await overlap({ lengthMm: 80 }))(3.6, 0.8);
    expect(full).toBeGreaterThan(0.2);
    for (const parameters of [21, 25, 26, 27, 28, 30].map((lengthMm): Params => ({ lengthMm })).concat({ outputMode: "test_pad" })) {
      const at = await overlap(parameters);
      expect(at.rimMm, JSON.stringify(parameters)).toBeGreaterThan(0.75);
      expect(at(3.6, 0.8), JSON.stringify(parameters)).toBeGreaterThan(full * 0.97);
      for (const slide of [0, 1.8, 3.6]) expect(at(slide, 0), `${JSON.stringify(parameters)} bei ${slide}`).toBeLessThan(0.05);
    }
  });

  it("sperrt Schilder, auf denen er nicht halten kann", async () => {
    const r = await build("swap-tags", { ...plain, lengthMm: 18 });
    expect(codes(r, "blocker")).toEqual(["LABEL.SWAP_BAYONET_TOO_SHORT"]);
    expectReadable(r.issues);
    expect(codes(await build("swap-tags", { ...plain, outputMode: "test_pad", clearanceMm: 0.6 }), "blocker")).toEqual([]);
  });
});
