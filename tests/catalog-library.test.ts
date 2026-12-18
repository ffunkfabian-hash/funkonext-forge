import { describe, expect, it } from "vitest";
import { PRINTER_CHOICES, getPrinterProfile, printerBedText, type GeometryPart } from "../packages/contracts/src/index.js";
import { groupTouchingParts, withManifoldScope } from "../packages/geometry/src/index.js";
import { createApiApp } from "../apps/api/src/app.js";
import { getParametricCatalogLibrary } from "../apps/api/src/catalog-library.js";
import { measureCatalogEntry } from "../apps/api/src/catalog-measure.js";
import { findDinPictogram, previewGenericCsvBatch, validateHingeBoxParameters } from "../packages/modules/labels/src/index.js";

const library = getParametricCatalogLibrary();
const numbers = (text: string) => (text.replace(/\(.*\)$/, "").replace(/,/g, ".").match(/\d+(\.\d+)?/g) ?? []).map(Number);

describe("Katalog: jeder Eintrag ist baubar und richtig beschriftet", () => {
  it("jeder Eintrag hat eine eindeutige Adresse und ein gemessenes Maß", () => {
    expect(new Set(library.map((e) => e.slug)).size).toBe(library.length);
    expect(new Set(library.map((e) => e.templateId)).size).toBe(library.length);
    const unmeasured = library.filter((e) => !/^(Ø \S+|\S+ × \S+) × \S+ mm( \(.+\))?$/.test(e.approximateDimensionsMm));
    expect(unmeasured.map((e) => `${e.slug}: ${e.approximateDimensionsMm}`)).toEqual([]);
  });

  it("Stichprobe quer durch alle Gruppen: keine Sperre, Maß stimmt auf 0,15 mm", async () => {
    const { platform } = createApiApp();
    const wrong: string[] = [];
    for (let i = 0; i < library.length; i += 29) {
      const entry = library[i]!;
      const { size, blockers } = await measureCatalogEntry(platform, entry);
      const label = numbers(entry.approximateDimensionsMm);
      const expected = label.length === 2 ? [label[0]!, label[0]!, label[1]!] : label;
      if (blockers.length > 0 || size.some((v, axis) => Math.abs(v - expected[axis]!) > 0.15)) {
        wrong.push(`${entry.slug}: ${entry.approximateDimensionsMm} statt ${size.join(" × ")} ${blockers.join(",")}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("nennt nur dann ein größeres Druckbett, wenn kein kleineres reicht", () => {
    const wrong: string[] = [];
    for (const entry of library) {
      if (!("printerProfileId" in entry.parameters)) continue;
      const label = numbers(entry.approximateDimensionsMm);
      const [x, y, z] = (label.length === 2 ? [label[0]!, label[0]!, label[1]!] : label) as [number, number, number];
      const fits = PRINTER_CHOICES.find(({ id }) => {
        const [w, d, h] = getPrinterProfile(id).usableVolumeMm;
        return z <= h && Math.min(x, y) <= Math.min(w, d) && Math.max(x, y) <= Math.max(w, d);
      });
      const note = entry.summary.includes(`Braucht ein Druckbett ab ${printerBedText(entry.parameters.printerProfileId)}`);
      if (entry.parameters.printerProfileId !== fits?.id || note !== (fits?.id !== "universal-180")) wrong.push(entry.slug);
    }
    expect(wrong).toEqual([]);
  });

  it("alle QR-Schilder und alle großen Modelle lassen sich exportieren", async () => {
    const { platform } = createApiApp();
    const special = library.filter(
      (e) => (e.parameters.qrBlocks as unknown[] | undefined)?.length || (e.parameters.printerProfileId ?? "universal-180") !== "universal-180"
    );
    expect(special.length).toBeGreaterThan(150);
    const faulty: string[] = [];
    for (const entry of special) {
      const result = await platform.geometry.execute({
        revisionId: `test:${entry.slug}`, purpose: "preview", moduleId: entry.moduleId, moduleVersion: entry.moduleVersion,
        qualityProfile: "preview", parameters: entry.parameters,
      });
      const issues = result.issues.filter((i) => i.severity === "blocker" || i.code === "LABEL.QR_INVERTED_POLARITY");
      if (issues.length > 0) faulty.push(`${entry.slug}: ${issues.map((i) => i.code).join(",")}`);
    }
    expect(faulty).toEqual([]);
  }, 60_000);

  it("berichtigte Piktogramm-Codes: alte Adressen und alte CSV-Codes bleiben gültig", () => {
    const slugs = new Set(library.map((e) => e.slug));
    for (const slug of ["din-p-p006-no-entry-text-none", "din-ef-e005-arrow-up-92x92-corner_holes", "din-m-m022-keep-locked-pur-corner_holes"]) {
      expect(slugs.has(slug), slug).toBe(true);
    }
    expect(library.filter((e) => /\(\s*·|\(\)/.test(e.title + e.summary)).map((e) => e.title)).toEqual([]);
    expect(findDinPictogram("P006")?.id).toBe("no_entry");
    expect(findDinPictogram("m025")?.id).toBe("trash_bin");
    expect(findDinPictogram("E001")?.id).toBe("exit_arrow_left");
    expect(findDinPictogram("")).toBeUndefined();
  });

  it("CSV mit E001 warnt, dass der Code früher die Gegenrichtung druckte", () => {
    const preview = previewGenericCsvBatch({
      moduleId: "din-signs", baseParameters: {}, csvText: "Piktogramm;Text\nE001;NOTAUSGANG\nE003;ERSTE HILFE\n",
    });
    expect(preview.rows[0]!.issues.map((i) => i.code)).toContain("SIGN.CSV_CODE_REASSIGNED");
    expect(preview.rows[1]!.issues.map((i) => i.code)).not.toContain("SIGN.CSV_CODE_REASSIGNED");
  });
});

/** Builds in export quality, where the assembly check runs, and returns all warnings about loose or colliding parts. */
async function assemblyFaults(moduleId: string, parameters: Record<string, unknown>) {
  const { platform } = createApiApp();
  const result = await platform.geometry.execute({
    revisionId: "test:assembly", purpose: "export", moduleId, moduleVersion: "1.0.0", qualityProfile: "standard", parameters,
  });
  return {
    result,
    codes: result.issues.map((i) => i.code),
    faults: result.issues.filter((i) => /CORE\.(PART|LOOSE|ASSEMBLY)/.test(i.code)).map((i) => `${i.code}: ${i.messageKey}`),
  };
}

/** Pieces of one part that are not connected to each other. */
async function pieces(part: GeometryPart): Promise<number> {
  const { count } = await withManifoldScope((wasm) => {
    const mesh = new wasm.Mesh({
      numProp: 3, vertProperties: new Float32Array(part.mesh!.positions), triVerts: new Uint32Array(part.mesh!.indices),
    });
    mesh.merge();
    return { count: new wasm.Manifold(mesh).decompose().length };
  });
  return count;
}

describe("Nichts fällt auseinander, schwebt oder ragt über", () => {
  const bySlug = (slug: string) => library.find((e) => e.slug === slug)!;

  it.each([
    "hinge-box-hexagon-wuerfelbox-strawberry",
    "verein-box-sieger-medaillenbox-star-2",
    "stempel-makers-mark-tomato-gift-tag-heart",
    "wechsel-dovetail-slide-autoschluessel",
    "klemmbaustein-set-leuchtturm-bauset-forge-orange",
  ])("%s: keine losen oder überschnittenen Teile", async (slug) => {
    const entry = bySlug(slug);
    expect((await assemblyFaults(entry.moduleId, entry.parameters)).faults).toEqual([]);
  });

  it.each(["smiley", "strawberry", "flower", "basketball"])("Schablone %s: ein Stück, Augen und Ringe werden gehalten", async (icon) => {
    const entry = bySlug(`barista-schablone-${icon}-82mm`);
    const { result } = await assemblyFaults(entry.moduleId, entry.parameters);
    expect(await pieces(result.parts[0]!)).toBe(1);
  });

  it.each([[4, 1], [1, 4], [1, 2]])("Technic-Balken %i×%i: Bohrung quer, Klemmstifte bleiben am Stein", async (studsX, studsY) => {
    const { result } = await assemblyFaults("brick-builder", { mode: "single_brick", singleBrick: { kind: "technic", studsX, studsY, platesH: 3 } });
    expect(await pieces(result.parts[0]!)).toBe(1);
  });

  it.each(["rounded_rect", "circle", "hexagon", "heart", "puzzle", "candy"])("Klappbox %s in zwei Hälften: Motiv sitzt im Deckel, zwei Druckobjekte", async (boxShape) => {
    const { result, faults } = await assemblyFaults("hinge-box", { boxShape, outputMode: "separate_halves", lidIconId: "star" });
    expect(faults).toEqual([]);
    expect(groupTouchingParts(result.parts).length).toBe(2);
  });

  it.each(["mushroom_lock", "dovetail_slide", "snap_pin", "magnet_swap"])("Wechselschild %s: zu langer Text sperrt den Export und ragt nie über", async (connectorKind) => {
    const { result, codes } = await assemblyFaults("swap-tags", {
      connectorKind, labelText: "M".repeat(28), carrierThicknessMm: 3, plateThicknessMm: 3,
    });
    expect(codes).toContain("LABEL.TEXT_OVERFLOW");
    const text = result.parts.find((p) => p.partId.endsWith("text"))!;
    const plate = result.parts.find((p) => p.partId.startsWith("plate") && p.role === "body")!;
    for (const axis of [0, 1]) {
      expect(text.boundsMm.min[axis]!).toBeGreaterThanOrEqual(plate.boundsMm.min[axis]!);
      expect(text.boundsMm.max[axis]!).toBeLessThanOrEqual(plate.boundsMm.max[axis]!);
    }
  });

  it("Gadgets: begrenzte und unlesbare Eingaben werden gemeldet", async () => {
    expect((await assemblyFaults("gadgets-3d", { gadgetFamily: "dice_d6", sizeMm: 999 })).codes).toContain("GADGET.PARAMETER_CLAMPED");
    expect((await assemblyFaults("gadgets-3d", { gadgetFamily: "dice_d6", sizeMm: "1.000,5" })).codes).toContain("GADGET.PARAMETER_CLAMPED");
    expect((await assemblyFaults("gadgets-3d", { gadgetFamily: "dice_d6", sizeMm: "18,5" })).codes).not.toContain("GADGET.PARAMETER_CLAMPED");
  });

  const SHAPES = ["rounded_rect", "circle", "hexagon", "heart", "puzzle", "candy"];

  /** Volume in mm³ where lid and base would occupy the same space with the lid folded by the given angle. */
  async function foldCollision(parameters: Record<string, unknown>, angles: number[]) {
    const { result, faults } = await assemblyFaults("hinge-box", parameters);
    const part = (id: string) => result.parts.find((p) => p.partId === id)!;
    const axisZ = Math.max(3.7, (Number(parameters.baseHeightMm) + Number(parameters.lidHeightMm)) / 2);
    const measured = await withManifoldScope((wasm) => {
      const solid = (p: GeometryPart) => {
        const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(p.mesh!.positions), triVerts: new Uint32Array(p.mesh!.indices) });
        mesh.merge();
        return new wasm.Manifold(mesh);
      };
      const base = solid(part("hinge_box_base"));
      const lid = solid(part("hinge_box_lid"));
      return {
        volumes: angles.map((deg) => lid.translate([0, 0, -axisZ]).rotate([deg, 0, 0]).translate([0, 0, axisZ]).intersect(base).volume()),
        pieces: [base.decompose().length, lid.decompose().length],
      };
    });
    return { ...measured, faults };
  }

  it.each(SHAPES)("Klappbox %s schließt bei jeder Höhe vollständig, ohne dass ein Teil im Weg ist", async (boxShape) => {
    for (const [baseHeightMm, lidHeightMm] of [[18, 10], [8, 5], [30, 6], [10, 24], [20, 20]]) {
      for (const [widthMm, depthMm] of [[62, 46], [24, 16], [160, 100]]) {
        const label = `${baseHeightMm}/${lidHeightMm} · ${widthMm}×${depthMm}`;
        const fold = await foldCollision({ boxShape, baseHeightMm, lidHeightMm, widthMm, depthMm, latchKind: "none", lidIconId: "star" }, [0, 60, 120, 170, 180]);
        expect(Math.max(...fold.volumes), label).toBeLessThan(0.05);
        expect(fold.pieces, label).toEqual([1, 1]);
        expect(fold.faults, label).toEqual([]);
      }
    }
  }, 60_000);

  it.each(SHAPES)("Klappbox %s: der Schnappverschluss rastet hinter der Nase ein", async (boxShape) => {
    const { volumes } = await foldCollision({ boxShape, baseHeightMm: 18, lidHeightMm: 10, widthMm: 62, depthMm: 46, latchKind: "snap_clip" }, [180, 178]);
    expect(volumes[0]!).toBeLessThan(0.05); // closed: nothing is squeezed
    expect(volumes[1]!).toBeGreaterThan(0.3); // slightly open: the bead has to bend past the catch
  });

  it.each([
    ["klein, engstes Spiel", { widthMm: 24, depthMm: 16, baseHeightMm: 8, lidHeightMm: 5, hingeClearanceMm: 0.22 }],
    ["üblich", { widthMm: 62, depthMm: 46, baseHeightMm: 18, lidHeightMm: 10, hingeClearanceMm: 0.35 }],
    ["breit", { widthMm: 124, depthMm: 46, baseHeightMm: 18, lidHeightMm: 10, hingeClearanceMm: 0.22 }],
    ["größte, engstes Spiel", { widthMm: 200, depthMm: 140, baseHeightMm: 80, lidHeightMm: 50, hingeClearanceMm: 0.22 }],
    ["größte, weitestes Spiel", { widthMm: 200, depthMm: 140, baseHeightMm: 80, lidHeightMm: 50, hingeClearanceMm: 0.6 }],
  ])("Scharnier (%s): kurze Glieder, volles Spiel in jeder Stellung, Deckel fällt nicht heraus", async (_name, size) => {
    const { app, platform } = createApiApp();
    const result = await platform.geometry.execute({
      revisionId: "test:hinge", purpose: "export", moduleId: "hinge-box", moduleVersion: "1.0.0", qualityProfile: "export",
      parameters: { boxShape: "rounded_rect", latchKind: "none", ...size },
    });
    const axisZ = Number(result.metadata!.hingeAxisZ);
    const clearance = size.hingeClearanceMm;
    const measured = await withManifoldScope((wasm) => {
      const solid = (id: string) => {
        const { mesh } = result.parts.find((part) => part.partId === id)!;
        const m = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh!.positions), triVerts: new Uint32Array(mesh!.indices) });
        m.merge();
        return new wasm.Manifold(m);
      };
      // Nur das Gelenk: Beim Schließen liegen die Ränder daneben planmäßig aufeinander
      const zone = wasm.Manifold.cylinder(400, 3.1, 3.1, 48).rotate([0, 90, 0]).translate([-200, 0, axisZ]);
      const base = solid("hinge_box_base").intersect(zone);
      const lid = solid("hinge_box_lid").intersect(zone);
      // Nur die Hülsen oberhalb der Bohrung: jedes Stück ist ein Glied
      const sleeves = lid.intersect(wasm.Manifold.cube([400, 2, 0.6]).translate([-200, -1, axisZ + 2.3])).decompose();
      const step = 2 * clearance + 0.3;
      return {
        lengths: sleeves.map((s) => { const b = s.boundingBox(); return b.max[0] - b.min[0]; }),
        gap: Math.min(...[0, 9, 27, 45, 63, 90, 117, 135, 180].map((deg) =>
          base.minGap(lid.translate([0, 0, -axisZ]).rotate([deg, 0, 0]).translate([0, 0, axisZ]), 1))),
        caught: [[step, 0, 0], [-step, 0, 0], [0, step, 0], [0, -step, 0], [0, 0, step], [0, 0, -step]]
          .map((v) => base.intersect(lid.translate(v as [number, number, number])).volume()),
      };
    });
    expect(Math.max(...measured.lengths)).toBeLessThanOrEqual(10);
    expect(measured.gap).toBeGreaterThanOrEqual(clearance - 0.002);
    expect(Math.min(...measured.caught)).toBeGreaterThan(0);
    await app.close();
    platform.close();
  }, 30_000);

  it("Ein viel höherer Deckel warnt vor einem schwachen Verschluss, Katalogboxen nicht", () => {
    const codes = (p: Record<string, unknown>) => validateHingeBoxParameters({ latchKind: "snap_clip", ...p }).issues.map((i) => i.code);
    expect(codes({ baseHeightMm: 8, lidHeightMm: 50, widthMm: 62, depthMm: 46 })).toContain("BOX.SNAP_FINGER_WEAK");
    expect(codes({ baseHeightMm: 18, lidHeightMm: 10, widthMm: 62, depthMm: 46 })).not.toContain("BOX.SNAP_FINGER_WEAK");
    const weak = library.filter((e) => e.moduleId === "hinge-box" && codes(e.parameters).includes("BOX.SNAP_FINGER_WEAK"));
    expect(weak.map((e) => e.slug)).toEqual([]);
  });

  it.each(["rounded_rect", "hexagon", "puzzle"])("Klappbox %s: bei dünnster Wand ragt der Verschluss nicht nach innen und bleibt fest verbunden", async (boxShape) => {
    for (const [baseHeightMm, lidHeightMm] of [[8, 5], [18, 20], [80, 50]]) {
      const size = { boxShape, baseHeightMm, lidHeightMm, widthMm: 62, depthMm: 46, wallThicknessMm: 1.2 };
      const volumeInside = async (latchKind: string) => {
        const { result } = await assemblyFaults("hinge-box", { ...size, latchKind });
        const axisZ = Number(result.metadata!.hingeAxisZ);
        return withManifoldScope((wasm) => ["hinge_box_base", "hinge_box_lid"].map((id) => {
          const part = result.parts.find((x) => x.partId === id)!;
          const m = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(part.mesh!.positions), triVerts: new Uint32Array(part.mesh!.indices) });
          m.merge();
          const solid = new wasm.Manifold(m);
          // Streifen direkt hinter der 1,2 mm dicken Vorderwand
          const front = 3.2 + 0.35 + 46;
          const strip = wasm.Manifold.cube([10, 1, 2 * axisZ]).translate([-5, id === "hinge_box_base" ? -front + 1.25 : front - 2.25, 2]);
          return { inside: solid.intersect(strip).volume(), pieces: solid.decompose().length };
        }));
      };
      const withLatch = await volumeInside("snap_clip");
      const without = await volumeInside("none");
      withLatch.forEach((m, i) => {
        expect(m.inside - without[i]!.inside, `${baseHeightMm}/${lidHeightMm} Teil ${i}`).toBeLessThan(0.05);
        expect(m.pieces).toBe(1);
      });
    }
  }, 30_000);

  it("Der Verschlussfinger bleibt bei üblichen Maßen elastisch, sonst kommt eine Warnung", async () => {
    const codes = async (baseHeightMm: number, lidHeightMm: number) =>
      (await assemblyFaults("hinge-box", { baseHeightMm, lidHeightMm, widthMm: 62, depthMm: 46, latchKind: "snap_clip" })).codes;
    expect(await codes(18, 10)).not.toContain("BOX.SNAP_FINGER_STRESS");
    expect(await codes(14, 5)).not.toContain("BOX.SNAP_FINGER_STRESS");
    expect(await codes(18, 5)).toContain("BOX.SNAP_FINGER_STRESS"); // 1,7 % quer zu den Schichten
    expect(await codes(45, 5)).toContain("BOX.SNAP_FINGER_STRESS");
    expect(await codes(50, 10)).toContain("BOX.SNAP_FINGER_STRESS");
    expect(await codes(25, 10)).not.toContain("BOX.SNAP_FINGER_STRESS");
    const stressed = library.filter((e) => e.moduleId === "hinge-box" && e.parameters.latchKind === "snap_clip")
      .filter((e) => validateHingeBoxParameters(e.parameters).issues.some((issue) => issue.code === "BOX.SNAP_FINGER_STRESS"));
    expect(stressed.map((e) => e.slug)).toEqual([]);
  });

  it.each(SHAPES)("Klappbox %s: Magnetsockel hängt nirgends flacher als 45° über", async (boxShape) => {
    for (const [baseHeightMm, lidHeightMm] of [[8, 5], [10, 12], [16, 9], [80, 50]]) {
      for (const wallThicknessMm of [1.2, 2, 3]) {
        const { result, faults } = await assemblyFaults("hinge-box", { boxShape, baseHeightMm, lidHeightMm, wallThicknessMm, widthMm: 62, depthMm: 46, latchKind: "magnet" });
        expect(faults).toEqual([]);
        for (const part of result.parts.filter((x) => x.partId === "hinge_box_base" || x.partId === "hinge_box_lid")) {
          const { positions, indices } = part.mesh!;
          let tooFlatMm2 = 0;
          for (let t = 0; t < indices.length; t += 3) {
            const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((c) => positions[indices[t + k]! * 3 + c]!)) as [number[], number[], number[]];
            // Nur der Sockel vorn in der Mitte; das Scharnier liegt auf der anderen Seite
            const side = part.partId === "hinge_box_base" ? -1 : 1;
            if ([p, q, r].some((v) => Math.abs(v[0]!) > 4.7 || side * v[1]! < 35)) continue;
            if (Math.max(p[2]!, q[2]!, r[2]!) < 0.21) continue;
            const u = q.map((v, c) => v - p[c]!);
            const w = r.map((v, c) => v - p[c]!);
            const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
            const len = Math.hypot(...n);
            if (len > 1e-6 && n[2]! < 0 && (Math.acos(-n[2]! / len) * 180) / Math.PI < 44.9) tooFlatMm2 += len / 2;
          }
          expect(tooFlatMm2, `${part.partId} ${baseHeightMm}/${lidHeightMm} Wand ${wallThicknessMm}`).toBeLessThan(0.4); // schmaler als eine Düsenbreite
        }
      }
    }
  }, 60_000);

  it.each(SHAPES)("Klappbox %s: Fächer ragen nicht durch die Außenwand", async (boxShape) => {
    const size = async (dividerLayout: string) => {
      const { result, faults } = await assemblyFaults("hinge-box", { boxShape, dividerLayout, widthMm: 80, depthMm: 60, baseHeightMm: 18, lidHeightMm: 10, latchKind: "none" });
      expect(faults, dividerLayout).toEqual([]);
      return result.parts.find((p) => p.partId === "hinge_box_base")!;
    };
    const solid = (wasm: any, p: GeometryPart) => {
      const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(p.mesh!.positions), triVerts: new Uint32Array(p.mesh!.indices) });
      mesh.merge();
      return new wasm.Manifold(mesh);
    };
    const open = await size("open");
    for (const layout of ["grid_2x2", "pill_7day", "sd_cards"]) {
      const divided = await size(layout);
      const { outside } = await withManifoldScope((wasm) => {
        const shell = solid(wasm, open);
        // Everything the open box covers from above, filled: dividers may only stand inside of it
        const filled = wasm.CrossSection.union(shell.project().toPolygons().filter((poly: number[][]) => poly.length > 2).map((poly: number[][]) => wasm.CrossSection.evenOdd([poly as Array<[number, number]>])));
        return { outside: solid(wasm, divided).subtract(wasm.Manifold.extrude(filled, 100, 1).translate([0, 0, -1])).volume() };
      });
      expect(outside, layout).toBeLessThan(0.5);
    }
  }, 30_000);

  it("Schablone mit vielen Innenteilen hält alle fest oder sperrt den Export", async () => {
    const grid = (n: number) => {
      let path = "";
      for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
        const [a, b] = [x * 9, y * 9];
        path += `M${a} ${b}h6v6h-6zM${a + 1.5} ${b + 1.5}v3h3v-3z`;
      }
      return `<svg viewBox="0 0 ${n * 9} ${n * 9}"><path fill-rule="evenodd" d="${path}"/></svg>`;
    };
    for (const n of [3, 8, 11]) {
      const { result, codes } = await assemblyFaults("stamp-craft", {
        craftKind: "barista_stencil", shape: "circle", diameterOrWidthMm: 240, depthOrThicknessMm: 1.2, primaryText: "", secondaryText: "", customSvg: grid(n),
      });
      const count = result.parts.length > 0 ? await pieces(result.parts[0]!) : 0;
      expect(count === 1 || codes.includes("CRAFT.STENCIL_LOOSE_ISLANDS"), `${n}×${n}: ${count} Stücke`).toBe(true);
      if (n <= 8) expect(count, `${n}×${n}`).toBe(1);
    }
  }, 30_000);

  it("Runde Steine mit ungleichen Seiten werden gemeldet und wie das kleinere Quadrat gebaut", async () => {
    const round = (studsX: number, studsY: number) => assemblyFaults("brick-builder", { mode: "single_brick", singleBrick: { kind: "round", studsX, studsY, platesH: 3 } });
    const uneven = await round(2, 3);
    const square = await round(2, 2);
    expect(uneven.codes).toContain("BRICK.ROUND_NOT_SQUARE");
    expect(square.codes).not.toContain("BRICK.ROUND_NOT_SQUARE");
    expect(uneven.result.parts[0]!.volumeMm3).toBeCloseTo(square.result.parts[0]!.volumeMm3, 3);
  });

  it.each([["hinge-box", "BOX"], ["swap-tags", "LABEL"], ["din-signs", "SIGN"]])("%s meldet eine unlesbare Breite", async (moduleId, prefix) => {
    for (const widthMm of ["abc", "1.000,5"]) {
      const { codes } = await assemblyFaults(moduleId, { widthMm });
      expect(codes.some((c) => c === `${prefix}.PARAMETER_UNREADABLE` || c === `${prefix}.PARAMETER_CLAMPED`), widthMm).toBe(true);
    }
    expect((await assemblyFaults(moduleId, { widthMm: "60,5" })).codes.filter((c) => /UNREADABLE|CLAMPED/.test(c))).toEqual([]);
  });
});
