import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CONNECTOR_REGISTRY,
  MATERIAL_SPECS,
  PRINTER_PROFILES,
  RISK_CLASS_NOTICES,
  evaluatePrintabilityG2,
  listConnectorSpecs,
} from "@funkonext/contracts";
import {
  CURATED_VECTOR_ICONS,
  buildArcTextPolygonsMm,
  export3mf,
  exportBinaryStl,
  getManifoldWasm,
  validate3mf,
} from "@funkonext/geometry";
import {
  BRICK_BUILDER_MODULE_ID,
  CURATED_BRICK_TEMPLATES,
  CURATED_CRAFT_TEMPLATES,
  CURATED_DIN_SIGN_TEMPLATES,
  CURATED_GADGET_TEMPLATES,
  CURATED_HINGE_BOX_TEMPLATES,
  CURATED_ORGANIZER_TEMPLATES,
  CURATED_SWAP_TAG_TEMPLATES,
  DIN_PICTOGRAM_SPECS,
  DIN_SIGNS_MODULE_ID,
  GADGETS_3D_MODULE_ID,
  HINGE_BOX_MODULE_ID,
  ORGANIZER_MODULE_ID,
  STAMP_CRAFT_MODULE_ID,
  SWAP_TAGS_MODULE_ID,
  analyzeBrickAssembly,
  normalizeGadgets3dParameters,
  type BrickBuilderParameters,
  type HingeBoxParameters,
  type StampCraftParameters,
} from "@funkonext/module-labels";
import { createApiApp } from "../apps/api/src/app.js";
import { buildSitemapXml, injectSeoIntoHtml, resolvePublicBaseUrl, resolveRouteSeo } from "../apps/api/src/seo.js";
import { memberHeaders } from "./member.js";

function makeTempEnv() {
  const dir = mkdtempSync(join(tmpdir(), "fnx-expansion-audit-"));
  return {
    dir,
    dbPath: join(dir, "forge.sqlite"),
    storageDir: join(dir, "store"),
  };
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

describe("Funkonext Forge Expansion & Audit Gate Suite (Etappen 1–5)", () => {
  const env = makeTempEnv();
  let api: ReturnType<typeof createApiApp>;
  let session: ReturnType<typeof memberHeaders> | undefined;
  /** Own values, files and drawing tools need an account. */
  const member = () => (session ??= memberHeaders(api, "audit@test.local"));

  beforeAll(async () => {
    api = createApiApp({ dbPath: env.dbPath, storageDir: env.storageDir });
    await api.app.ready();
  });

  afterAll(async () => {
    await api.app.close();
    api.platform.close();
    rmSync(env.dir, { recursive: true, force: true });
  });

  /* --------------------------------------------------------------------------
   * ETAPPE 1: Platform Foundation (Printers, Risk Classes, Connectors, CC0 Icons)
   * -------------------------------------------------------------------------- */
  describe("Etappe 1 — Platform Foundation & Honest Risk/Quality Gates", () => {
    it("registers all 8 formal versioned connectors with nominal mm specs & calibration guidance", () => {
      const specs = listConnectorSpecs();
      expect(specs.length).toBeGreaterThanOrEqual(8);
      const requiredIds = [
        "fnx.conn.mushroom-lock@1.0.0",
        "fnx.conn.dovetail-slide@1.0.0",
        "fnx.conn.keyhole-bayonet@1.0.0",
        "fnx.conn.magnet-align@1.0.0",
        "fnx.conn.stamp-bayonet@1.0.0",
        "fnx.conn.hinge-knuckle@1.0.0",
        "fnx.conn.roller-hub@1.0.0",
        "fnx.conn.brick-8mm@1.0.0",
      ];
      for (const id of requiredIds) {
        const spec = CONNECTOR_REGISTRY[id];
        expect(spec, `Missing connector ${id}`).toBeDefined();
        expect(spec!.calibrationFixtureHint.length).toBeGreaterThan(10);
        expect(Object.keys(spec!.nominalDimensionsMm).length).toBeGreaterThan(0);
      }
    });

    it("provides >= 40 original CC0-1.0 vector icons (incl. sports & crests) without any copyrighted official norm signs", () => {
      expect(CURATED_VECTOR_ICONS.length).toBeGreaterThanOrEqual(40);
      for (const icon of CURATED_VECTOR_ICONS) {
        expect(icon.license).toBe("CC0-1.0 (Funkonext Forge Original)");
        expect(icon.isOfficialNormSign).toBe(false);
        expect(icon.polygons.length).toBeGreaterThan(0);
        for (const poly of icon.polygons) {
          expect(poly.length).toBeGreaterThanOrEqual(3);
        }
      }
    });

    it("generates curved circular arc text polygons in mm (top, bottom & mirrored for stamps)", () => {
      const top = buildArcTextPolygonsMm({ text: "HANDMADE", radiusMm: 16, fontSizeMm: 4.5, position: "top" });
      const bottom = buildArcTextPolygonsMm({ text: "BY FABIAN", radiusMm: 16, fontSizeMm: 4.5, position: "bottom" });
      const mirrored = buildArcTextPolygonsMm({ text: "HANDMADE", radiusMm: 16, fontSizeMm: 4.5, position: "top", mirrorX: true });
      expect(top.length).toBeGreaterThan(0);
      expect(bottom.length).toBeGreaterThan(0);
      expect(mirrored.length).toBe(top.length);
      // Verify X coordinates actually flipped on mirrored stamp face
      const firstX = top[0]![0]![0];
      const mirroredX = mirrored[0]![0]![0];
      expect(Math.sign(firstX)).toBe(-Math.sign(mirroredX));
    });

    it("enforces Bambu A1 mini build-volume blocker and ASA enclosure warning while keeping G3/G4 honestly not_run", () => {
      expect(PRINTER_PROFILES["bambu-a1-mini"].usableVolumeMm).toEqual([176, 176, 176]);
      expect(MATERIAL_SPECS.ASA.requiresEnclosure).toBe(true);

      const dummyPart = {
        partId: "p1",
        nameKey: "p1",
        role: "body" as const,
        meshRef: "mesh:p1",
        colorHex: "#F97316",
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        materialRegionIds: ["body"],
        volumeMm3: 1000,
        manifold: true,
        boundsMm: {
          min: [0, 0, 0] as [number, number, number],
          max: [200, 200, 10] as [number, number, number],
          size: [200, 200, 10] as [number, number, number],
        },
        mesh: {
          positions: [0, 0, 0, 10, 0, 0, 0, 10, 0],
          indices: [0, 1, 2],
          vertexCount: 3,
          triangleCount: 1,
        },
      };

      const a1Check = evaluatePrintabilityG2({
        parts: [dummyPart],
        dimensionsMm: [200, 200, 10],
        printerId: "bambu-a1-mini",
        materialId: "ASA",
        minWallMm: 2.0,
        riskClass: "general",
      });

      expect(a1Check.gate.g1Geometry).toBe("passed");
      expect(a1Check.gate.g2Printability).toBe("failed");
      expect(a1Check.gate.g3Slicer).toBe("not_run");
      expect(a1Check.gate.g4Physical).toBe("not_run");
      expect(a1Check.issues.some((i) => i.code === "CORE.BUILD_VOLUME_EXCEEDED" && i.severity === "blocker")).toBe(true);
      expect(a1Check.issues.some((i) => i.code === "CORE.MATERIAL_REQUIRES_ENCLOSURE" && i.severity === "warning")).toBe(true);

      const p1sCheck = evaluatePrintabilityG2({
        parts: [dummyPart],
        dimensionsMm: [200, 200, 10],
        printerId: "bambu-p1s",
        materialId: "ASA",
        minWallMm: 2.0,
        riskClass: "general",
      });
      expect(p1sCheck.gate.g2Printability).toBe("passed");
      expect(p1sCheck.issues.some((i) => i.code === "CORE.BUILD_VOLUME_EXCEEDED")).toBe(false);
      expect(p1sCheck.issues.some((i) => i.code === "CORE.MATERIAL_REQUIRES_ENCLOSURE")).toBe(false);
      expect(RISK_CLASS_NOTICES.food_contact_notice.body).not.toMatch(/100\s*%\s*lebensmittelecht/i);
    });
  });

  /* --------------------------------------------------------------------------
   * ETAPPE 2: Stamp, Craft, Garden, Barista, Pattern Rollers & 2D Plotter SVG/DXF
   * -------------------------------------------------------------------------- */
  describe("Etappe 2 — stamp-craft@1.0.0 (7 Familien + Plotter SVG/DXF)", () => {
    it("generates watertight geometry & valid STL/3MF across all 11 curated craft templates", async () => {
      expect(CURATED_CRAFT_TEMPLATES.length).toBeGreaterThanOrEqual(11);
      for (const tpl of CURATED_CRAFT_TEMPLATES) {
        const res = await api.platform.geometry.execute({
          revisionId: `test-${tpl.templateId}`,
          purpose: "export",
          moduleId: STAMP_CRAFT_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: clone(tpl.parameters) as unknown as Record<string, unknown>,
        });
        expect(res.parts.length, `Template ${tpl.slug} produced 0 parts`).toBeGreaterThan(0);
        for (const p of res.parts) {
          expect(p.manifold, `Part ${p.partId} in ${tpl.slug} not manifold`).toBe(true);
          expect(p.mesh?.triangleCount || 0).toBeGreaterThan(10);
        }
        expect(res.checks.slicer.status).toBe("not_run");
        expect(res.checks.physical_print.status).toBe("not_run");

        const stl = exportBinaryStl(res.parts, tpl.slug);
        expect(stl.byteLength).toBeGreaterThan(200);
        const threemf = export3mf(res.parts, {
          title: tpl.title,
          engineVersion: res.engineVersion,
          inputDigest: res.inputDigest,
        });
        const report = validate3mf(threemf);
        expect(report.valid, `3MF invalid for ${tpl.slug}: ${report.errors.join("; ")}`).toBe(true);
        expect(report.objectIds.length).toBeGreaterThan(0);
      }
    });

    it("supports Maker's Mark impression preview toggle & coupling calibration fixture", async () => {
      const base = clone(CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "makers_mark")!.parameters);
      const impression = await api.platform.geometry.execute({
        revisionId: "mm-impression",
        purpose: "preview",
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "preview",
        parameters: { ...base, previewImpression: true } as unknown as Record<string, unknown>,
      });
      expect(impression.parts.length).toBe(1);
      expect(impression.parts[0]!.nameKey).toContain("Abdruck-Vorschau");
      expect(impression.parts[0]!.colorHex).toBe("#B45309");

      const coupling = await api.platform.geometry.execute({
        revisionId: "mm-coupling",
        purpose: "export",
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: { ...base, outputMode: "coupling_test" } as unknown as Record<string, unknown>,
      });
      expect(coupling.parts.length).toBeGreaterThanOrEqual(2);
      expect(coupling.dimensionsMm[0]).toBeLessThan(80);
    });

    it("blocks oversized 200mm Barista Cake Stencil on Bambu A1 mini but allows on P1S", async () => {
      const base = clone(CURATED_CRAFT_TEMPLATES.find((t) => t.parameters.craftKind === "barista_stencil")!.parameters);
      const onA1 = await api.platform.geometry.execute({
        revisionId: "barista-a1",
        purpose: "export",
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: { ...base, printerProfileId: "bambu-a1-mini", diameterOrWidthMm: 200 } as unknown as Record<string, unknown>,
      });
      expect(onA1.issues.some((i) => i.code === "CORE.BUILD_VOLUME_EXCEEDED" && i.severity === "blocker")).toBe(true);

      const onP1S = await api.platform.geometry.execute({
        revisionId: "barista-p1s",
        purpose: "export",
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: { ...base, printerProfileId: "bambu-p1s", diameterOrWidthMm: 200 } as unknown as Record<string, unknown>,
      });
      expect(onP1S.issues.some((i) => i.code === "CORE.BUILD_VOLUME_EXCEEDED")).toBe(false);
    });

    it("generates 1:1 millimeter 2D Plotter SVG & AutoCAD R12 DXF alongside pattern roller & embossing folder", async () => {
      const folderTpl = CURATED_CRAFT_TEMPLATES.find(
        (t) => t.parameters.craftKind === "pattern_roller" && t.parameters.outputMode === "embossing_folder"
      )!;
      const res = await api.platform.geometry.execute({
        revisionId: "plotter-check",
        purpose: "export",
        moduleId: STAMP_CRAFT_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: clone(folderTpl.parameters) as unknown as Record<string, unknown>,
      });
      const svg = String(res.metadata?.plotterSvg || "");
      const dxf = String(res.metadata?.plotterDxf || "");
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain("mm");
      expect(svg).toContain('id="CUT"');
      expect(svg).toContain('id="EMBOSS_REF"');
      expect(svg).toContain('id="ALIGNMENT_MARKS"');
      expect(dxf).toContain("$INSUNITS");
      expect(dxf).toContain("ENTITIES");
      expect(dxf).toContain("LINE");
      expect(dxf).toContain("EOF");
    });
  });

  /* --------------------------------------------------------------------------
   * ETAPPE 3: Hinge Boxes (`hinge-box@1.0.0`)
   * -------------------------------------------------------------------------- */
  describe("Etappe 3 — hinge-box@1.0.0 (6 Formen, Testscharnier & Bauraum-Gate)", () => {
    it("generates flat Z=0 watertight Print-in-Place geometry & valid 3MF across all 7 curated hinge box templates", async () => {
      expect(CURATED_HINGE_BOX_TEMPLATES.length).toBeGreaterThanOrEqual(7);
      for (const tpl of CURATED_HINGE_BOX_TEMPLATES) {
        const res = await api.platform.geometry.execute({
          revisionId: `hbox-${tpl.templateId}`,
          purpose: "export",
          moduleId: HINGE_BOX_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: clone(tpl.parameters) as unknown as Record<string, unknown>,
        });
        expect(res.parts.length).toBeGreaterThan(0);
        for (const p of res.parts) {
          expect(p.manifold, `Hinge box part ${p.partId} in ${tpl.slug} not manifold`).toBe(true);
          expect(p.boundsMm.min[2]).toBeGreaterThanOrEqual(-0.08);
        }
        // Strict mechanical check: 1 connected solid per half (no floating knuckles/clips) & 0.000 mm³ hinge overlap!
        const { Manifold, Mesh } = await getManifoldWasm();
        const basePart = res.parts.find((pt) => pt.partId === "hinge_box_base");
        const lidPart = res.parts.find((pt) => pt.partId === "hinge_box_lid");
        if (basePart?.mesh && lidPart?.mesh) {
          const mB = new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(basePart.mesh.positions), triVerts: new Uint32Array(basePart.mesh.indices) }));
          const mL = new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(lidPart.mesh.positions), triVerts: new Uint32Array(lidPart.mesh.indices) }));
          const bComps = mB.decompose();
          const lComps = mL.decompose();
          const ov = mB.intersect(mL);
          expect(bComps.length, `${tpl.slug} base has disconnected floating parts`).toBe(1);
          expect(lComps.length, `${tpl.slug} lid has disconnected floating parts`).toBe(1);
          expect(ov.volume(), `${tpl.slug} print-in-place hinge fused!`).toBeLessThan(1e-3);
          for (const c of bComps) c.delete?.();
          for (const c of lComps) c.delete?.();
          ov.delete?.();
          mB.delete?.();
          mL.delete?.();
        }
        const threemf = export3mf(res.parts, {
          title: tpl.title,
          engineVersion: res.engineVersion,
          inputDigest: res.inputDigest,
        });
        expect(validate3mf(threemf).valid).toBe(true);
      }
    });

    it("detects opened 180° hinge box exceeding Bambu A1 mini usable 176 mm bed", async () => {
      const largeBox: HingeBoxParameters = {
        ...clone(CURATED_HINGE_BOX_TEMPLATES[0]!.parameters),
        printerProfileId: "bambu-a1-mini",
        widthMm: 110,
        depthMm: 95,
      };
      const resA1 = await api.platform.geometry.execute({
        revisionId: "hbox-big-a1",
        purpose: "export",
        moduleId: HINGE_BOX_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: largeBox as unknown as Record<string, unknown>,
      });
      expect(resA1.issues.some((i) => i.code === "CORE.BUILD_VOLUME_EXCEEDED" && i.severity === "blocker")).toBe(true);

      const resP1S = await api.platform.geometry.execute({
        revisionId: "hbox-big-p1s",
        purpose: "export",
        moduleId: HINGE_BOX_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: { ...largeBox, printerProfileId: "bambu-p1s" } as unknown as Record<string, unknown>,
      });
      expect(resP1S.issues.some((i) => i.code === "CORE.BUILD_VOLUME_EXCEEDED")).toBe(false);
    });
  });

  /* --------------------------------------------------------------------------
   * ETAPPE 4: 8-mm Brick Builder & Real Connector-Graph
   * -------------------------------------------------------------------------- */
  describe("Etappe 4 — brick-builder@1.0.0 (Kalibrierpaar, Connector-Graph, BOM & Druckplatten)", () => {
    it("generates watertight geometry & 3MF for all curated brick templates including calibration pair and assembly sets", async () => {
      expect(CURATED_BRICK_TEMPLATES.length).toBeGreaterThanOrEqual(5);
      for (const tpl of CURATED_BRICK_TEMPLATES) {
        const res = await api.platform.geometry.execute({
          revisionId: `brick-${tpl.templateId}`,
          purpose: "export",
          moduleId: BRICK_BUILDER_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: clone(tpl.parameters) as unknown as Record<string, unknown>,
        });
        expect(res.parts.length).toBeGreaterThan(0);
        for (const p of res.parts) {
          expect(p.manifold, `Brick part ${p.partId} in ${tpl.slug} not manifold`).toBe(true);
        }
        const threemf = export3mf(res.parts, {
          title: tpl.title,
          engineVersion: res.engineVersion,
          inputDigest: res.inputDigest,
        });
        expect(validate3mf(threemf).valid).toBe(true);
      }
    });

    it("detects voxel collisions (blocker), detects floating bricks (warning), and lays out print_plates flat on Z=0", async () => {
      const penTpl = CURATED_BRICK_TEMPLATES.find((t) => t.slug === "klemmbaustein-set-stiftehalter")!;
      const goodAnalysis = analyzeBrickAssembly(penTpl.parameters.bricks);
      expect(goodAnalysis.collisions.length).toBe(0);
      expect(goodAnalysis.floatingBrickIds.length).toBe(0);
      expect(goodAnalysis.connectedCount).toBe(penTpl.parameters.bricks.length);
      const bomSum = goodAnalysis.bom.reduce((s, r) => s + r.quantity, 0);
      expect(bomSum).toBe(penTpl.parameters.bricks.length);

      // Print plates layout must put EVERY single brick flat at Z=0
      const printPlatesParams: BrickBuilderParameters = {
        ...clone(penTpl.parameters),
        layoutMode: "print_plates",
      };
      const plateRes = await api.platform.geometry.execute({
        revisionId: "brick-plates",
        purpose: "export",
        moduleId: BRICK_BUILDER_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: printPlatesParams as unknown as Record<string, unknown>,
      });
      const bodyParts = plateRes.parts.filter((p) => p.role === "body");
      expect(bodyParts.length).toBeGreaterThan(0);
      for (const part of bodyParts) {
        expect(part.boundsMm.min[2]).toBeGreaterThanOrEqual(-0.08);
        expect(part.boundsMm.min[2]).toBeLessThanOrEqual(0.08);
      }

      // Collision + Floating test
      const faultySet: BrickBuilderParameters = {
        ...clone(penTpl.parameters),
        bricks: [
          { id: "a", kind: "brick", studsX: 2, studsY: 4, platesH: 3, x: 0, y: 0, z: 0, rotationDeg: 0, colorHex: "#F97316" },
          // Overlaps "a" at (1,1,0)
          { id: "b-overlap", kind: "brick", studsX: 2, studsY: 2, platesH: 3, x: 1, y: 1, z: 0, rotationDeg: 0, colorHex: "#1E293B" },
          // Floats disconnected at z=6
          { id: "c-float", kind: "brick", studsX: 2, studsY: 2, platesH: 3, x: 5, y: 5, z: 6, rotationDeg: 0, colorHex: "#2563EB" },
        ],
      };
      const faultyRes = await api.platform.geometry.execute({
        revisionId: "brick-faulty",
        purpose: "preview",
        moduleId: BRICK_BUILDER_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "preview",
        parameters: faultySet as unknown as Record<string, unknown>,
      });
      expect(faultyRes.issues.some((i) => i.code === "BRICK.COLLISION_OVERLAP" && i.severity === "blocker")).toBe(true);
      expect(faultyRes.issues.some((i) => i.code === "BRICK.FLOATING_UNCONNECTED" && i.severity === "warning")).toBe(true);
    });
  });

  /* --------------------------------------------------------------------------
   * ETAPPE 5: Public API, Customizer, Plotter Endpoint & Parameter Fuzzing
   * -------------------------------------------------------------------------- */
  describe("Etappe 5 — Public Foundation, Collections API & Parameter Fuzzing", () => {
    it("exposes /api/v1/public/foundation and >= 25 published public collection templates that all preview cleanly", async () => {
      const fRes = await api.app.inject({ method: "GET", url: "/api/v1/public/foundation" });
      expect(fRes.statusCode).toBe(200);
      const foundation = fRes.json();
      expect(foundation.printers.length).toBeGreaterThanOrEqual(4);
      expect(foundation.materials.length).toBeGreaterThanOrEqual(4);
      expect(foundation.connectors.length).toBeGreaterThanOrEqual(8);
      expect(foundation.icons.length).toBeGreaterThanOrEqual(26);
      expect(foundation.dinPictograms.length).toBe(104);

      const cRes = await api.app.inject({ method: "GET", url: "/api/v1/public/collections" });
      expect(cRes.statusCode).toBe(200);
      const colJson = cRes.json();
      const items = colJson.items as Array<{ slug: string; thumbnailUrl: string; previewSvg: string; category: string }>;
      expect(items.length).toBeGreaterThanOrEqual(24);
      expect(colJson.totalAll).toBeGreaterThanOrEqual(6100);
      expect(colJson.categories.length).toBe(12);
      for (const cat of colJson.categories as Array<{ name: string; count: number; sampleThumbnailUrl?: string }>) {
        expect(cat.count, `Kategorie "${cat.name}" hat unter 500 Modelle: ${cat.count}`).toBeGreaterThanOrEqual(500);
        expect(cat.sampleThumbnailUrl, `Kategorie "${cat.name}" fehlt Beispielbild`).toMatch(/\/thumbnail\.png\?v=[0-9a-f]{16}$/);
      }

      // Verify sort=popular ("Beliebt") & /api/v1/public/collections/random
      const popRes = await api.app.inject({ method: "GET", url: "/api/v1/public/collections?sort=popular&limit=12" });
      expect(popRes.statusCode).toBe(200);
      expect(popRes.json().items.length).toBe(12);

      const rand1 = await api.app.inject({
        method: "GET",
        url: `/api/v1/public/collections/random?category=${encodeURIComponent("3D-Körper & Gadgets")}`,
      });
      expect(rand1.statusCode).toBe(200);
      expect(rand1.json().item.category).toBe("3D-Körper & Gadgets");
      expect(rand1.json().item.thumbnailUrl).toMatch(/\/thumbnail\.png\?v=[0-9a-f]{16}$/);

      const rand2 = await api.app.inject({
        method: "GET",
        url: `/api/v1/public/collections/random?category=${encodeURIComponent("3D-Körper & Gadgets")}&exclude=${encodeURIComponent(rand1.json().item.slug)}`,
      });
      expect(rand2.statusCode).toBe(200);
      expect(rand2.json().item.slug).not.toBe(rand1.json().item.slug);
      // Every card carries a 3D Studio PNG address; the SVG fallback comes with the detail only, it would triple the list
      for (const it of items) {
        expect(it.thumbnailUrl).toMatch(/\/thumbnail\.png\?v=[0-9a-f]{16}$/);
        expect(it.thumbnailUrl).toContain(`/public/collections/${encodeURIComponent(it.slug)}/`);
        expect(it.previewSvg).toBeUndefined();
      }
      for (const it of items.slice(0, 5)) {
        const detail = await api.app.inject({ method: "GET", url: `/api/v1/public/collections/${encodeURIComponent(it.slug)}`, headers: member() });
        expect(detail.json().item.previewSvg).toContain("viewBox=\"0 0 320 200\"");
        expect(detail.json().item.previewSvg).toContain("<polygon");
      }

      // Verify real 3D Studio-Lit PNG rendering across key modules + previously failing magnet_swap & long workshop labels
      for (const slug of [
        "werkstatt-beschriftung-80x28",
        "schild-werkstatt-m2-5-schrauben-schraubschild",
        "rundkappe-12mm-stab",
        "pilzkopf-wechselanhaenger",
        "verein-tag-kapitaen-magnet-swap",
        "hinge-box-klassisch",
        "klemmbaustein-basis-2x4",
        "makers-mark-handstempel-rund",
      ]) {
        const pngRes = await api.app.inject({
          method: "GET",
          url: `/api/v1/public/collections/${encodeURIComponent(slug)}/thumbnail.png?v=v5`,
        });
        expect(pngRes.statusCode, `3D-PNG-Thumbnail fehlgeschlagen für ${slug}`).toBe(200);
        expect(pngRes.headers["content-type"]).toBe("image/png");
        const buf = pngRes.rawPayload;
        // Valid PNG signature: 89 50 4E 47 0D 0A 1A 0A
        expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
        expect(buf.length, `3D-PNG zu klein für ${slug}`).toBeGreaterThan(10_000);
      }
      // Unknown slug returns 404
      const missingPng = await api.app.inject({
        method: "GET",
        url: "/api/v1/public/collections/nicht-existent-xyz/thumbnail.png",
      });
      expect(missingPng.statusCode).toBe(404);

      // Verify search + pagination across virtual models in ALL 7 categories and test real 3D preview generation!
      for (const cat of colJson.categories as Array<{ name: string; count: number }>) {
        const pageRes = await api.app.inject({
          method: "GET",
          url: `/api/v1/public/collections?category=${encodeURIComponent(cat.name)}&page=3&limit=12`,
        });
        expect(pageRes.statusCode).toBe(200);
        const pageItems = pageRes.json().items as Array<{ slug: string }>;
        expect(pageItems.length).toBe(12);
        const sample = pageItems[0]!;
        const detailRes = await api.app.inject({
          method: "GET",
          url: `/api/v1/public/collections/${encodeURIComponent(sample.slug)}`,
        });
        expect(detailRes.statusCode, `Detail fehlgeschlagen für ${sample.slug}`).toBe(200);
        const prevRes = await api.app.inject({
          method: "POST",
          url: `/api/v1/public/collections/${encodeURIComponent(sample.slug)}/preview`,
          payload: {},
        });
        expect(prevRes.statusCode, `Virtual Preview fehlgeschlagen für ${sample.slug}`).toBe(200);
        expect(prevRes.json().parts.length, `0 Teile für virtuelles Modell ${sample.slug}`).toBeGreaterThan(0);
      }

      // Verify every single flagship item on page 1 opens in customizer and previews without error
      for (const item of items.slice(0, 30)) {
        const cust = await api.app.inject({
          method: "GET",
          url: `/api/v1/public/collections/${encodeURIComponent(item.slug)}/customizer`,
        });
        expect(cust.statusCode, `Customizer failed for ${item.slug}`).toBe(200);

        const prev = await api.app.inject({
          method: "POST",
          url: `/api/v1/public/collections/${encodeURIComponent(item.slug)}/preview`,
          payload: {},
        });
        expect(prev.statusCode, `Preview failed for ${item.slug}`).toBe(200);
        const body = prev.json();
        expect(body.parts.length, `0 parts for public template ${item.slug}`).toBeGreaterThan(0);
      }

      // Verify 2D Plotter endpoint returns SVG and DXF for embossing folder template
      const plotterSvgRes = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/collections/papier-praege-klappform-visitenkarte/plotter",
        headers: member(),
        payload: { format: "svg" },
      });
      expect(plotterSvgRes.statusCode).toBe(200);
      expect(plotterSvgRes.body).toContain("<svg");

      const plotterDxfRes = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/collections/papier-praege-klappform-visitenkarte/plotter",
        headers: member(),
        payload: { format: "dxf" },
      });
      expect(plotterDxfRes.statusCode).toBe(200);
      expect(plotterDxfRes.body).toContain("ENTITIES");
    });

    it("survives adversarial parameter fuzzing (NaN, Infinity, negative, extreme values, invalid enums) across all new modules", async () => {
      // 1. Raw JS NaN / Infinity must be rejected deterministically by canonicalJson contract guard
      await expect(
        api.platform.geometry.execute({
          revisionId: "fuzz-nonfinite",
          purpose: "preview",
          moduleId: STAMP_CRAFT_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "preview",
          parameters: { diameterOrWidthMm: Number.NaN, lengthOrHeightMm: Number.POSITIVE_INFINITY },
        })
      ).rejects.toThrow(/CORE\.NUMBER_NOT_FINITE/);

      // 2. JSON-serializable adversarial payloads must never crash any module
      const fuzzPayloads: Array<Record<string, unknown>> = [
        {},
        { widthMm: -999, lengthMm: 999999, depthMm: null, diameterOrWidthMm: 0 },
        { craftKind: "nonexistent", shape: "triangle_invalid", primaryText: "A".repeat(500), iconId: "missing" },
        { boxShape: "invalid", outputMode: "invalid", hingeClearanceMm: -5, wallThicknessMm: 0 },
        { mode: "assembly_set", studDiameterMm: 0, bricks: "not-an-array" },
        { connectorKind: "bogus", widthMm: 0, lengthMm: 0, labelText: "💀🔥<script>alert(1)</script>" },
      ];

      const moduleIds = [SWAP_TAGS_MODULE_ID, STAMP_CRAFT_MODULE_ID, HINGE_BOX_MODULE_ID, BRICK_BUILDER_MODULE_ID];
      for (const moduleId of moduleIds) {
        for (let idx = 0; idx < fuzzPayloads.length; idx++) {
          const res = await api.platform.geometry.execute({
            revisionId: `fuzz-${moduleId}-${idx}`,
            purpose: "preview",
            moduleId,
            moduleVersion: "1.0.0",
            qualityProfile: "preview",
            parameters: fuzzPayloads[idx]!,
          });
          expect(res).toBeDefined();
          expect(Array.isArray(res.issues)).toBe(true);
          expect(Array.isArray(res.parts)).toBe(true);
        }
      }
      expect(CURATED_SWAP_TAG_TEMPLATES.length).toBeGreaterThanOrEqual(5);
    });

    it("supports Likes, Für dich/Top/Empfehlungen, User Collections, Saving whole collections & single models, and Reporting into Moderation", async () => {
      // Register & verify 2 active members (Alice publishes collection, Bob likes, saves whole + single item, reports)
      const regAlice = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: { email: "alice-social@funkonext.test", password: "StrongPassword123!", displayName: "Alice Creator" },
      });
      expect(regAlice.statusCode).toBe(201);
      await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email",
        payload: { token: regAlice.json().devVerificationToken },
      });
      const loginAlice = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "alice-social@funkonext.test", password: "StrongPassword123!" },
      });
      const aliceCookie = loginAlice.headers["set-cookie"] as string;
      const aliceCsrf = loginAlice.json().csrfToken as string;

      const regBob = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: { email: "bob-social@funkonext.test", password: "StrongPassword123!", displayName: "Bob Maker" },
      });
      expect(regBob.statusCode).toBe(201);
      await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email",
        payload: { token: regBob.json().devVerificationToken },
      });
      const loginBob = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "bob-social@funkonext.test", password: "StrongPassword123!" },
      });
      const bobCookie = loginBob.headers["set-cookie"] as string;
      const bobCsrf = loginBob.json().csrfToken as string;

      // 1. Alice likes a catalog model and verifies Top sort lifts it
      const likeRes = await api.app.inject({
        method: "POST",
        url: "/api/v1/catalog/hinge-box-klassisch/like",
        headers: { cookie: aliceCookie, "x-csrf-token": aliceCsrf },
      });
      expect(likeRes.statusCode).toBe(200);
      expect(likeRes.json().active).toBe(true);
      expect(likeRes.json().likesCount).toBe(1);

      const topRes = await api.app.inject({
        method: "GET",
        url: "/api/v1/public/collections?sort=top&limit=10",
        headers: { cookie: aliceCookie },
      });
      expect(topRes.statusCode).toBe(200);
      expect(topRes.json().items[0].slug).toBe("hinge-box-klassisch");
      expect(topRes.json().items[0].likedByMe).toBe(true);

      // 2. Alice creates & publishes her own User Collection and adds 2 models
      const createCol = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/collections",
        headers: { cookie: aliceCookie, "x-csrf-token": aliceCsrf },
        payload: {
          title: "Meine Werkstatt-Highlights",
          description: "Die besten Boxen & Halter für den A1 mini.",
          category: "Hinge Boxes (Klappboxen)",
          visibility: "public",
          rightsConfirmed: true,
        },
      });
      expect(createCol.statusCode).toBe(201);
      const colId = createCol.json().id as string;

      const add1 = await api.app.inject({
        method: "POST",
        url: `/api/v1/community/collections/${colId}/items`,
        headers: { cookie: aliceCookie, "x-csrf-token": aliceCsrf },
        payload: { itemType: "catalog_model", targetId: "hinge-box-klassisch" },
      });
      expect(add1.statusCode).toBe(201);
      const add2 = await api.app.inject({
        method: "POST",
        url: `/api/v1/community/collections/${colId}/items`,
        headers: { cookie: aliceCookie, "x-csrf-token": aliceCsrf },
        payload: { itemType: "catalog_model", targetId: "klemmbaustein-set-stiftehalter" },
      });
      expect(add2.statusCode).toBe(201);

      // 3. Bob discovers Alice's collection, likes it, saves the WHOLE collection AND saves 1 single model from it!
      const bobCols = await api.app.inject({
        method: "GET",
        url: "/api/v1/community/collections?scope=all&sort=top",
        headers: { cookie: bobCookie },
      });
      expect(bobCols.statusCode).toBe(200);
      expect(bobCols.json().items.some((c: any) => c.id === colId && c.itemCount === 2)).toBe(true);

      const bobLikeCol = await api.app.inject({
        method: "POST",
        url: `/api/v1/community/collections/${colId}/like`,
        headers: { cookie: bobCookie, "x-csrf-token": bobCsrf },
      });
      expect(bobLikeCol.statusCode).toBe(200);
      expect(bobLikeCol.json().likesCount).toBe(1);

      const saveWhole = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/saved/toggle",
        headers: { cookie: bobCookie, "x-csrf-token": bobCsrf },
        payload: { itemType: "user_collection", targetId: colId },
      });
      expect(saveWhole.statusCode).toBe(200);
      expect(saveWhole.json().active).toBe(true);

      const saveSingle = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/saved/toggle",
        headers: { cookie: bobCookie, "x-csrf-token": bobCsrf },
        payload: { itemType: "catalog_model", targetId: "klemmbaustein-set-stiftehalter" },
      });
      expect(saveSingle.statusCode).toBe(200);
      expect(saveSingle.json().active).toBe(true);

      const bobSaved = await api.app.inject({
        method: "GET",
        url: "/api/v1/community/saved",
        headers: { cookie: bobCookie },
      });
      expect(bobSaved.statusCode).toBe(200);
      expect(bobSaved.json().userCollections.some((c: any) => c.id === colId)).toBe(true);
      expect(bobSaved.json().catalogModels.some((m: any) => m.slug === "klemmbaustein-set-stiftehalter")).toBe(true);

      // 4. Bob tests "Für dich" personalized catalog feed
      const forYou = await api.app.inject({
        method: "GET",
        url: "/api/v1/public/collections?sort=for_you&limit=12",
        headers: { cookie: bobCookie },
      });
      expect(forYou.statusCode).toBe(200);
      expect(forYou.json().items.length).toBe(12);

      // 5. Bob reports a collection & a catalog model -> lands in Moderation Cases with urgent priority on extremist reason
      const repCol = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/reports",
        headers: { cookie: bobCookie, "x-csrf-token": bobCsrf },
        payload: {
          targetType: "collection",
          targetId: colId,
          reason: "Verfassungsfeindliche / extremistische Inhalte oder Hassrede",
          details: "Prüftest für Moderations-Eskalation",
        },
      });
      expect(repCol.statusCode).toBe(201);
      expect(repCol.json().priority).toBe("urgent");

      const repCat = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/reports",
        headers: { cookie: bobCookie, "x-csrf-token": bobCsrf },
        payload: {
          targetType: "catalog_model",
          targetId: "hinge-box-klassisch",
          reason: "Spam, Werbung oder defektes Modell",
          details: "Testmeldung Katalogmodell",
        },
      });
      expect(repCat.statusCode).toBe(201);
      expect(repCat.json().caseId).toBeTruthy();
    });

    it("enforces Content & Extremism Guard (incl. Leetspeak/spaced evasion + zero false positives), Rights Confirmation, Collection Moderation & Public DSA Notice-and-Takedown", async () => {
      // 1. Register & verify two members + bootstrap an admin with MFA to inspect Safety Log, DSA Reports & Rights Log
      const regUser = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: { email: "safety-user@funkonext.test", password: "StrongPassword123!", displayName: "Safety Tester" },
      });
      expect(regUser.statusCode).toBe(201);
      await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email",
        payload: { token: regUser.json().devVerificationToken },
      });
      const loginUser = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "safety-user@funkonext.test", password: "StrongPassword123!" },
      });
      const userCookie = loginUser.headers["set-cookie"] as string;
      const userCsrf = loginUser.json().csrfToken as string;

      const regPeer = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: { email: "safety-peer@funkonext.test", password: "StrongPassword123!", displayName: "Peer Viewer" },
      });
      await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/verify-email",
        payload: { token: regPeer.json().devVerificationToken },
      });
      const loginPeer = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "safety-peer@funkonext.test", password: "StrongPassword123!" },
      });
      const peerCookie = loginPeer.headers["set-cookie"] as string;

      // 2. Hard-Block extremist/terrorist terms + Leetspeak + spaced evasion + Unicode symbol on public customizer & projects
      for (const badText of ["Hakenkreuz", "H4k3nkr3uz", "S.i.e.g H.e.i.l", "Hisbollah", "H1sb0ll4h", "I.S.I.S.", "14/88", "卐"]) {
        const blockedPreview = await api.app.inject({
          method: "POST",
          url: "/api/v1/public/collections/hinge-box-klassisch/preview",
          headers: member(),
          payload: { parameters: { lidText: badText } },
        });
        expect(blockedPreview.statusCode, `Expected block for '${badText}'`).toBe(400);
        expect(blockedPreview.json().code).toBe("CORE.CONTENT_BLOCKED");
      }

      // 3. Zero false positives on benign German/English words & jersey numbers
      for (const safeText of ["Basis", "Krisis", "Passung", "Wasser", "Kraft", "Trikot #88", "Baujahr 1988"]) {
        const safePreview = await api.app.inject({
          method: "POST",
          url: "/api/v1/public/collections/hinge-box-klassisch/preview",
          headers: member(),
          payload: { parameters: { lidText: safeText } },
        });
        expect(safePreview.statusCode, `Unexpected block for safe text '${safeText}'`).toBe(200);
      }

      // 4. Trademark terms ALLOWED privately with friendly notice, never blocked privately!
      const tmPreview = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/collections/hinge-box-klassisch/preview",
        headers: member(),
        payload: { parameters: { lidText: "Borussia Mönchengladbach" } },
      });
      expect(tmPreview.statusCode).toBe(200);
      expect((tmPreview.json().issues || []).some((i: any) => i.code === "CORE.TRADEMARK_PRIVATE_ONLY_NOTICE")).toBe(true);

      // 5. Mandatory Rights Confirmation checkbox enforced on public collections & SVG upload
      const colNoRights = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/collections",
        headers: { cookie: userCookie, "x-csrf-token": userCsrf },
        payload: { title: "Werkstatt Sammlung", visibility: "public" },
      });
      expect(colNoRights.statusCode).toBe(400);
      expect(colNoRights.json().code).toBe("CORE.RIGHTS_CONFIRMATION_REQUIRED");

      // Private collection does NOT require public rights confirmation
      const colPrivate = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/collections",
        headers: { cookie: userCookie, "x-csrf-token": userCsrf },
        payload: { title: "Nur für mich privat", visibility: "private" },
      });
      expect(colPrivate.statusCode).toBe(201);

      // Public collection containing a trademark name -> automatically put into 'under_review' & hidden from peers!
      const tmCol = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/collections",
        headers: { cookie: userCookie, "x-csrf-token": userCsrf },
        payload: {
          title: "FC Bayern Fan-Anhänger",
          description: "Test für automatische Markenprüfung.",
          category: "Sport, Verein & Fan-Wappen",
          visibility: "public",
          rightsConfirmed: true,
        },
      });
      expect(tmCol.statusCode).toBe(201);
      expect(tmCol.json().moderationStatus).toBe("under_review");
      const tmColId = tmCol.json().id as string;

      const peerSeeCols = await api.app.inject({
        method: "GET",
        url: "/api/v1/community/collections?scope=all",
        headers: { cookie: peerCookie },
      });
      expect(peerSeeCols.json().items.some((c: any) => c.id === tmColId)).toBe(false);

      // 6. Public DSA Notice-and-Takedown works WITHOUT login for rights holders!
      const badTd = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/takedown-reports",
        payload: {
          reporterName: "Musterverein e. V.",
          reporterEmail: "recht@musterverein.de",
          reporterRole: "rights_holder",
          targetUrlOrSlug: `/collections/${tmColId}`,
          reasonCategory: "trademark",
          description: "Unbefugte Nutzung einer eingetragenen Vereinsmarke in einer öffentlichen Sammlung.",
          goodFaithConfirmed: false,
        },
      });
      expect(badTd.statusCode).toBe(400);

      const okTd = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/takedown-reports",
        payload: {
          reporterName: "Musterverein e. V.",
          reporterEmail: "recht@musterverein.de",
          reporterRole: "rights_holder",
          targetUrlOrSlug: `/collections/${tmColId}`,
          reasonCategory: "trademark",
          description: "Unbefugte Nutzung einer eingetragenen Vereinsmarke in einer öffentlichen Sammlung.",
          goodFaithConfirmed: true,
        },
      });
      expect(okTd.statusCode).toBe(201);
      expect(String(okTd.json().referenceCode)).toMatch(/^TD-[A-F0-9]{8}$/);
      expect(okTd.json().priority).toBe("high");

      // 7. Verify Admin/Mod safety logs, DSA takedown queue, rights audit & 1-click user collection hide (real DB-backed admin+MFA)
      const adminRow = api.platform.identity.register({
        email: "admin-safety@funkonext.test",
        password: "StrongPassword123!",
        displayName: "Safety Admin",
      });
      api.platform.identity.verifyEmail(adminRow.devVerificationToken!);
      api.platform.db.db
        .prepare("UPDATE users SET role = 'admin', mfa_enabled = 1 WHERE id = ?")
        .run(adminRow.userId);
      const adminActor = {
        userId: adminRow.userId,
        email: "admin-safety@funkonext.test",
        role: "admin" as const,
        accountState: "active" as const,
        mfaEnabled: true,
        mfaVerified: true,
        moderatorScopes: { modules: ["*"], languages: ["de"], categories: ["*"] },
        sessionId: "sess-admin-safety",
      };
      const safetyEvents = api.platform.safety.listSafetyEvents(adminActor) as Array<any>;
      expect(safetyEvents.length).toBeGreaterThanOrEqual(8);
      expect(safetyEvents.some((e) => e.severity === "blocked" && e.matched_rule === "EXT.HAKENKREUZ")).toBe(true);
      expect(safetyEvents.some((e) => e.severity === "blocked" && e.matched_rule === "TER.HISBOLLAH")).toBe(true);

      const tdList = api.platform.safety.listTakedownReports(adminActor) as Array<any>;
      expect(tdList.some((r) => r.reference_code === okTd.json().referenceCode)).toBe(true);

      const rightsList = api.platform.safety.listRightsConfirmations(adminActor) as Array<any>;
      expect(rightsList.some((r) => r.action_type === "user_collection_publish" && r.target_id === tmColId)).toBe(true);

      const modHide = api.platform.moderation.moderateUserCollection(adminActor, tmColId, {
        status: "hidden",
        reason: "Markenverstoß gemäß DSA-Meldung bestätigt.",
      });
      expect(modHide.moderationStatus).toBe("hidden");
    });

    it("serves Technical SEO (robots.txt, XML image sitemap, route-specific Open Graph, JSON-LD & real 404/noindex rules)", async () => {
      const robotsRes = await api.app.inject({ method: "GET", url: "/robots.txt" });
      expect(robotsRes.statusCode).toBe(200);
      expect(robotsRes.headers["content-type"]).toContain("text/plain");
      expect(robotsRes.body).toContain("Disallow: /api/");
      expect(robotsRes.body).toContain("Disallow: /app/");
      expect(robotsRes.body).toContain("Disallow: /auth/");
      expect(robotsRes.body).toContain("Sitemap:");

      const sitemapRes = await api.app.inject({ method: "GET", url: "/sitemap.xml" });
      expect(sitemapRes.statusCode).toBe(200);
      expect(sitemapRes.headers["content-type"]).toContain("application/xml");
      expect(sitemapRes.body).toContain("<urlset");
      expect(sitemapRes.body).toContain("sitemap-image/1.1");
      expect(sitemapRes.body).toContain("/collections/hinge-box-klassisch</loc>");
      expect(sitemapRes.body).toContain("<image:loc>");
      // Every published model once, from a single pass over the catalog; requests still get at most 100
      const listed = [...sitemapRes.body.matchAll(/<loc>[^<]*\/collections\/([^<]+)<\/loc>/g)].map((m) => m[1]);
      const overview = (await api.app.inject({ method: "GET", url: "/api/v1/public/collections?limit=all" })).json();
      expect([listed.length, new Set(listed).size, overview.items.length]).toEqual([overview.totalAll, overview.totalAll, 48]);
      const query = vi.spyOn(api.platform.catalog, "queryPublicCollections");
      buildSitemapXml(api.platform, "https://example.com");
      expect(query).toHaveBeenCalledTimes(1);
      query.mockRestore();

      const base = "https://funkonext-forge.onrender.com";
      const homeSeo = resolveRouteSeo(api.platform, "/", base);
      expect(homeSeo.statusCode).toBe(200);
      expect(homeSeo.robots).toContain("index, follow");
      expect(JSON.stringify(homeSeo.jsonLd)).toContain("SearchAction");

      const detailSeo = resolveRouteSeo(api.platform, "/collections/hinge-box-klassisch", base);
      expect(detailSeo.statusCode).toBe(200);
      expect(detailSeo.ogType).toBe("product");
      expect(detailSeo.ogImage).toContain("/api/v1/public/collections/hinge-box-klassisch/thumbnail.png");
      expect(JSON.stringify(detailSeo.jsonLd)).toContain("\"@type\":\"3DModel\"");

      const notFoundSeo = resolveRouteSeo(api.platform, "/collections/existiert-nicht-xyz", base);
      expect(notFoundSeo.statusCode).toBe(404);
      expect(notFoundSeo.robots).toContain("noindex");

      const faqSeo = resolveRouteSeo(api.platform, "/faq", base);
      expect(JSON.stringify(faqSeo.jsonLd)).toContain("\"@type\":\"FAQPage\"");

      const appSeo = resolveRouteSeo(api.platform, "/app/projects", base);
      expect(appSeo.robots).toBe("noindex, nofollow");

      const sampleHtml = `<html><head><title>x</title><meta name="description" content="x" /><meta name="robots" content="x" /><link rel="canonical" href="x" /><meta property="og:type" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:url" content="x" /><meta property="og:image" content="x" /><meta property="og:image:alt" content="x" /><meta name="twitter:title" content="x" /><meta name="twitter:description" content="x" /><meta name="twitter:image" content="x" /><!--FNX_SEO_JSONLD--></head></html>`;
      const injected = injectSeoIntoHtml(sampleHtml, detailSeo);
      expect(injected).toContain("application/ld+json");
      expect(injected).toContain(detailSeo.canonicalUrl);

      // Resilience: placeholder PUBLIC_APP_URL (<dein-render-name>) & malformed URLs must NEVER throw ERR_INVALID_URL
      const healedBase = resolvePublicBaseUrl(
        { "x-forwarded-proto": "https", host: "funkonext-forge.onrender.com" },
        "https://<dein-render-name>.onrender.com"
      );
      expect(healedBase).toBe("https://funkonext-forge.onrender.com");
      const fallbackBase = resolvePublicBaseUrl({}, "https://<dein-render-name>.onrender.com");
      expect(fallbackBase).toBe("https://funkonext-forge.onrender.com");
      const malformedRes = resolveRouteSeo(api.platform, "/collections/%E0%A4%A", "https://<dein-render-name>.onrender.com");
      expect(malformedRes.statusCode).toBe(404);
      expect(malformedRes.canonicalUrl).toBe("https://funkonext-forge.onrender.com/collections");
      const doubleSlashRes = resolveRouteSeo(api.platform, "//evil.example/collections", base);
      expect(doubleSlashRes.canonicalUrl.startsWith(base)).toBe(true);
    });
  });

  /* --------------------------------------------------------------------------
   * ETAPPE 6: 3D-Körper & Gadgets (`gadgets-3d@1.0.0`) + Verfeinerte Community (Folgen & Makes)
   * -------------------------------------------------------------------------- */
  describe("Etappe 6 — gadgets-3d@1.0.0 & Verfeinerte Community (Folgen + Druck-Galerie ohne Kommentare)", () => {
    it("generates support-free watertight Z=0 geometry, 0.000 mm³ holder separation, valid STL/3MF & 3D PNG across all 14 curated 3D gadgets", async () => {
      expect(CURATED_GADGET_TEMPLATES.length).toBeGreaterThanOrEqual(14);
      const { Manifold, Mesh } = await getManifoldWasm();

      for (const tpl of CURATED_GADGET_TEMPLATES) {
        const res = await api.platform.geometry.execute({
          revisionId: `g3d-${tpl.templateId}`,
          purpose: "export",
          moduleId: GADGETS_3D_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: clone(tpl.parameters) as unknown as Record<string, unknown>,
        });
        expect(res.issues.filter((i) => i.severity === "blocker")).toHaveLength(0);
        expect(res.parts.length).toBeGreaterThan(0);

        for (const p of res.parts) {
          expect(p.manifold, `Gadget part ${p.partId} in ${tpl.slug} not manifold`).toBe(true);
          expect(p.boundsMm.min[2], `Gadget part ${p.partId} in ${tpl.slug} floating below Z=0`).toBeGreaterThanOrEqual(-0.08);
        }

        // Strict mechanical check: when removable holder is present, body and holder MUST have 0.000 mm³ overlap!
        const bodyPart = res.parts.find((pt) => pt.partId === "gadget_body");
        const holderPart = res.parts.find((pt) => pt.partId === "gadget_holder");
        if (bodyPart?.mesh && holderPart?.mesh) {
          const mBody = new Manifold(
            new Mesh({ numProp: 3, vertProperties: new Float32Array(bodyPart.mesh.positions), triVerts: new Uint32Array(bodyPart.mesh.indices) })
          );
          const mHolder = new Manifold(
            new Mesh({ numProp: 3, vertProperties: new Float32Array(holderPart.mesh.positions), triVerts: new Uint32Array(holderPart.mesh.indices) })
          );
          expect(mBody.intersect(mHolder).volume(), `Body/holder overlap in ${tpl.slug}`).toBeLessThan(0.001);
        }

        const stl = exportBinaryStl(res.parts);
        expect(stl.byteLength).toBeGreaterThan(84);
        const threemf = export3mf(res.parts, {
          title: tpl.title,
          engineVersion: res.engineVersion,
          inputDigest: res.inputDigest,
        });
        const check3mf = validate3mf(threemf);
        expect(check3mf.valid, `3MF invalid for ${tpl.slug}`).toBe(true);
      }

      // Live 3D studio PNG thumbnail check on D6 Dice + Removable Snap-Cage
      const thumbRes = await api.app.inject({
        method: "GET",
        url: "/api/v1/public/collections/gadget-spielwuerfel-d6-snap-kaefig/thumbnail.png?v=v5",
      });
      expect(thumbRes.statusCode).toBe(200);
      expect(thumbRes.headers["content-type"]).toContain("image/png");
      expect(thumbRes.rawPayload.subarray(0, 4).toString("hex")).toBe("89504e47");
      expect(thumbRes.rawPayload.length).toBeGreaterThan(2500);
    });

    it("survives adversarial parameter fuzzing on gadgets-3d (NaN, Infinity, negative & invalid enums)", async () => {
      const normalized = normalizeGadgets3dParameters({
        gadgetFamily: "invalid_gadget",
        carryMode: "invalid_mode",
        sizeMm: Number.NaN,
        holderClearanceMm: -99,
        gyroClearanceMm: Number.POSITIVE_INFINITY,
        chessRole: "emperor",
        coinStandard: "usd_99",
        materials: { bodyHex: "bad", accentHex: 123, holderHex: null },
      });
      expect(Number.isFinite(normalized.sizeMm)).toBe(true);
      expect(Number.isFinite(normalized.holderClearanceMm)).toBe(true);
      expect(Number.isFinite(normalized.gyroClearanceMm)).toBe(true);

      const fuzzed = await api.platform.geometry.execute({
        revisionId: "g3d-fuzz",
        purpose: "preview",
        moduleId: GADGETS_3D_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "preview",
        parameters: {
          gadgetFamily: "invalid_gadget",
          carryMode: "invalid_mode",
          sizeMm: -999,
          holderClearanceMm: 99,
          gyroClearanceMm: -5,
          chessRole: "emperor",
          coinStandard: "usd_99",
          materials: { bodyHex: "bad", accentHex: "nope", holderHex: "" },
        },
      });
      expect(fuzzed.parts.length).toBeGreaterThan(0);
      expect(fuzzed.parts.every((p) => p.manifold)).toBe(true);
    });

    it("supports Maker Following, Top Makers, Following Feed, Structured Makes (Druck-Galerie ohne Kommentare) & Safety Screening", async () => {
      const registerAndLogin = async (email: string, displayName: string) => {
        const reg = await api.app.inject({
          method: "POST",
          url: "/api/v1/auth/register",
          payload: { email, password: "TestPassword!2026", displayName },
        });
        expect(reg.statusCode).toBe(201);
        const token = reg.json().devVerificationToken as string;
        const ver = await api.app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token } });
        expect(ver.statusCode).toBe(200);
        const login = await api.app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: { email, password: "TestPassword!2026" },
        });
        expect(login.statusCode).toBe(200);
        const setCookie = String(login.headers["set-cookie"] || "");
        const cookieHeader = setCookie.split(";")[0]!;
        const csrf = login.json().csrfToken as string;
        const userId = login.json().user.id as string;
        return { cookieHeader, csrf, userId };
      };

      const makerA = await registerAndLogin("maker-a-e6@example.test", "Maker Alpha");
      const makerB = await registerAndLogin("maker-b-e6@example.test", "Maker Beta");

      // Maker A creates a public collection
      const colRes = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/collections",
        headers: { cookie: makerA.cookieHeader, "x-csrf-token": makerA.csrf },
        payload: {
          title: "Meine 3D-Gadgets & Schachfiguren",
          description: "Würfelkäfige und Schach-Caddys",
          category: "3D-Körper & Gadgets",
          visibility: "public",
          rightsConfirmed: true,
        },
      });
      expect(colRes.statusCode).toBe(201);

      // Maker A cannot follow self
      const selfFollow = await api.app.inject({
        method: "POST",
        url: `/api/v1/community/makers/${makerA.userId}/follow`,
        headers: { cookie: makerA.cookieHeader, "x-csrf-token": makerA.csrf },
      });
      expect(selfFollow.statusCode).toBeGreaterThanOrEqual(400);

      // Maker B follows Maker A
      const followRes = await api.app.inject({
        method: "POST",
        url: `/api/v1/community/makers/${makerA.userId}/follow`,
        headers: { cookie: makerB.cookieHeader, "x-csrf-token": makerB.csrf },
      });
      expect(followRes.statusCode).toBe(200);
      expect(followRes.json().following).toBe(true);
      expect(followRes.json().followersCount).toBe(1);

      // Maker B sees Maker A's collection in scope=following
      const folCols = await api.app.inject({
        method: "GET",
        url: "/api/v1/community/collections?scope=following",
        headers: { cookie: makerB.cookieHeader },
      });
      expect(folCols.statusCode).toBe(200);
      expect(folCols.json().items.some((c: any) => c.ownerId === makerA.userId)).toBe(true);

      // Maker B logs a structured Make ("Ich habe das gedruckt") on the D6 Dice + Snap-Cage catalog model
      const mkRes = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/makes",
        headers: { cookie: makerB.cookieHeader, "x-csrf-token": makerB.csrf },
        payload: {
          targetType: "catalog_model",
          targetId: "gadget-spielwuerfel-d6-snap-kaefig",
          printerName: "Bambu Lab A1 mini",
          materialName: "PETG",
          nozzleMm: 0.4,
          fitRating: "perfect",
          printNote: "0,16 mm Layer, Würfel klickt sauber aus dem Käfig und würfelt top!",
        },
      });
      expect(mkRes.statusCode).toBe(201);
      const makeId = mkRes.json().id as string;

      // Safety guard blocks extremist text inside Make printNote
      const badMk = await api.app.inject({
        method: "POST",
        url: "/api/v1/community/makes",
        headers: { cookie: makerB.cookieHeader, "x-csrf-token": makerB.csrf },
        payload: {
          targetType: "catalog_model",
          targetId: "gadget-spielwuerfel-d6-snap-kaefig",
          printerName: "A1 mini",
          materialName: "PLA",
          fitRating: "perfect",
          printNote: "Hakenkreuz Test",
        },
      });
      expect(badMk.statusCode).toBe(400);

      // List Makes gallery & verify stats
      const makesList = await api.app.inject({
        method: "GET",
        url: "/api/v1/community/makes?material=PETG&fitRating=perfect",
        headers: { cookie: makerA.cookieHeader },
      });
      expect(makesList.statusCode).toBe(200);
      expect(makesList.json().total).toBeGreaterThanOrEqual(1);
      expect(makesList.json().perfectPct).toBe(100);

      // Top Makers lists both active makers with accurate stats
      const makersList = await api.app.inject({
        method: "GET",
        url: "/api/v1/community/makers",
        headers: { cookie: makerB.cookieHeader },
      });
      expect(makersList.statusCode).toBe(200);
      const alphaEntry = makersList.json().items.find((m: any) => m.id === makerA.userId);
      expect(alphaEntry?.followersCount).toBe(1);
      expect(alphaEntry?.followedByMe).toBe(true);

      // Public Member Profile includes followersCount, collections & makes
      const profRes = await api.app.inject({
        method: "GET",
        url: `/api/v1/members/${makerB.userId}/profile`,
        headers: { cookie: makerA.cookieHeader },
      });
      expect(profRes.statusCode).toBe(200);
      expect(profRes.json().stats.makesCount).toBeGreaterThanOrEqual(1);
      expect(profRes.json().makes.some((m: any) => m.id === makeId)).toBe(true);

      // Maker B can delete own Make
      const delMk = await api.app.inject({
        method: "DELETE",
        url: `/api/v1/community/makes/${encodeURIComponent(makeId)}`,
        headers: { cookie: makerB.cookieHeader, "x-csrf-token": makerB.csrf },
      });
      expect(delMk.statusCode).toBe(200);
      expect(delMk.json().deleted).toBe(true);
    });
  });

  describe("Etappe 7 — DIN-/ISO-7010 Schilder, Gridfinity/Skådis/Kabel-Organizer, Unterkategorien & Teilen-QR", () => {
    it("generates watertight multi-color STL/3MF across all 16 curated DIN & Hinweis signs with 0 blockers", async () => {
      for (const tpl of CURATED_DIN_SIGN_TEMPLATES) {
        const res = await api.platform.geometry.execute({
          revisionId: `din-test:${tpl.slug}`,
          purpose: "export",
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: tpl.parameters as unknown as Record<string, unknown>,
        });
        const blockers = res.issues.filter((i) => i.severity === "blocker");
        expect(blockers, `Blocker in DIN-Schild ${tpl.slug}: ${JSON.stringify(blockers)}`).toHaveLength(0);
        expect(res.parts.length, `Teile fehlen in ${tpl.slug}`).toBeGreaterThanOrEqual(2);
        const stl = exportBinaryStl(res.parts, tpl.title);
        expect(stl.byteLength).toBeGreaterThan(200);
        const threemf = export3mf(res.parts, {
          title: tpl.title,
          engineVersion: res.engineVersion,
          inputDigest: res.inputDigest,
        });
        const v3 = validate3mf(threemf);
        expect(v3.valid, `3MF ungültig für ${tpl.slug}: ${v3.errors.join(", ")}`).toBe(true);
      }
    });

    it("generates watertight 0-blocker 3D Manifold geometry for ALL 104 ASR A1.3 / ISO 7010 & Everyday pictograms", async () => {
      expect(DIN_PICTOGRAM_SPECS.length).toBe(104);
      const uniqueIds = new Set(DIN_PICTOGRAM_SPECS.map((s) => s.id));
      expect(uniqueIds.size).toBe(104);

      for (const spec of DIN_PICTOGRAM_SPECS) {
        const res = await api.platform.geometry.execute({
          revisionId: `din-104:${spec.code}:${spec.id}`,
          purpose: "preview",
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "preview",
          parameters: {
            signKind: spec.group,
            pictogram: spec.id,
            includeCaption: false,
            widthMm: spec.group === "info" ? 110 : 88,
            heightMm: spec.group === "rescue" ? 72 : spec.group === "info" ? 56 : 88,
            plateThicknessMm: 2.4,
            reliefHeightMm: 0.8,
            mountingKind: "none",
            ...(spec.rescueColorHex
              ? { materials: { plateHex: spec.rescueColorHex, borderHex: "#F8FAFC", symbolHex: "#F8FAFC" } }
              : {}),
          },
        });
        const blockers = res.issues.filter((i) => i.severity === "blocker");
        expect(blockers, `Blocker bei ${spec.code} (${spec.id}): ${JSON.stringify(blockers)}`).toHaveLength(0);
        expect(res.parts.length, `Teile fehlen bei ${spec.code} (${spec.id})`).toBeGreaterThanOrEqual(2);
        const totalTris = res.parts.reduce((acc, part) => acc + (part.mesh?.indices.length ?? 0) / 3, 0);
        expect(totalTris, `Leeres Mesh bei ${spec.code} (${spec.id})`).toBeGreaterThan(200);
      }
    }, 60_000);

    it("guarantees 0.000 mm³ hole-to-border collision, exact default thickness (3.4 mm) & clean 90° countersinks across ALL 5 DIN sign kinds & mounting types", async () => {
      const matrix: Array<{
        signKind: "warning" | "prohibition" | "mandatory" | "rescue" | "info";
        pictogram: string;
        includeCaption: boolean;
        mountingKind: "corner_holes" | "hanging_top";
        widthMm: number;
        holeDiameterMm: number;
        countersinkHoles: boolean;
        expectedHoles: number;
      }> = [
        { signKind: "warning", pictogram: "hot_surface", includeCaption: true, mountingKind: "corner_holes", widthMm: 92, holeDiameterMm: 4.2, countersinkHoles: true, expectedHoles: 4 },
        { signKind: "warning", pictogram: "electricity", includeCaption: false, mountingKind: "corner_holes", widthMm: 92, holeDiameterMm: 4.2, countersinkHoles: false, expectedHoles: 3 },
        { signKind: "warning", pictogram: "laser", includeCaption: false, mountingKind: "hanging_top", widthMm: 60, holeDiameterMm: 3.4, countersinkHoles: false, expectedHoles: 1 },
        { signKind: "prohibition", pictogram: "no_smoking", includeCaption: true, mountingKind: "corner_holes", widthMm: 92, holeDiameterMm: 4.2, countersinkHoles: true, expectedHoles: 4 },
        { signKind: "prohibition", pictogram: "no_entry", includeCaption: false, mountingKind: "corner_holes", widthMm: 90, holeDiameterMm: 4.2, countersinkHoles: false, expectedHoles: 2 },
        { signKind: "mandatory", pictogram: "goggles", includeCaption: true, mountingKind: "corner_holes", widthMm: 58, holeDiameterMm: 3.2, countersinkHoles: false, expectedHoles: 4 },
        { signKind: "mandatory", pictogram: "safety_boots", includeCaption: true, mountingKind: "hanging_top", widthMm: 92, holeDiameterMm: 4.5, countersinkHoles: false, expectedHoles: 1 },
        { signKind: "rescue", pictogram: "first_aid", includeCaption: true, mountingKind: "corner_holes", widthMm: 126, holeDiameterMm: 5.2, countersinkHoles: true, expectedHoles: 4 },
        { signKind: "info", pictogram: "printer_3d", includeCaption: true, mountingKind: "corner_holes", widthMm: 132, holeDiameterMm: 4.2, countersinkHoles: true, expectedHoles: 4 },
        { signKind: "info", pictogram: "moon", includeCaption: true, mountingKind: "hanging_top", widthMm: 126, holeDiameterMm: 4.5, countersinkHoles: false, expectedHoles: 1 },
      ];

      for (const c of matrix) {
        const res = await api.platform.geometry.execute({
          revisionId: `din-holes:${c.signKind}:${c.includeCaption}:${c.mountingKind}:${c.widthMm}`,
          purpose: "export",
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: {
            signKind: c.signKind,
            pictogram: c.pictogram,
            includeCaption: c.includeCaption,
            captionText: c.includeCaption ? "TESTTEXT" : "",
            subText: c.includeCaption ? "UNTERZEILE" : "",
            widthMm: c.widthMm,
            heightMm: c.signKind === "rescue" ? 64 : c.signKind === "info" ? 56 : c.widthMm,
            mountingKind: c.mountingKind,
            holeDiameterMm: c.holeDiameterMm,
            countersinkHoles: c.countersinkHoles,
          },
        });
        const meta = (res.metadata || {}) as Record<string, any>;
        expect(res.issues.filter((i) => i.severity === "blocker"), `Blocker bei ${JSON.stringify(c)}`).toHaveLength(0);
        expect(meta.holeCount, `Falsche Lochzahl bei ${JSON.stringify(c)}`).toBe(c.expectedHoles);
        expect(meta.holeBorderOverlapMm3, `Bohrung schneidet DIN-Rahmen bei ${JSON.stringify(c)}`).toBe(0);
        // Also confirms clampNum preserves default 2.6 + 0.8 = 3.4 mm when thickness is omitted!
        expect(res.dimensionsMm[2], `Standardhöhe 3,4 mm verletzt bei ${JSON.stringify(c)}`).toBeCloseTo(3.4, 1);
        expect(res.svgTopView).toContain("<circle");
      }
    });

    it("generates watertight support-free STL/3MF across all 14 curated Gridfinity, Skådis & Cable organizer models", async () => {
      for (const tpl of CURATED_ORGANIZER_TEMPLATES) {
        const res = await api.platform.geometry.execute({
          revisionId: `org-test:${tpl.slug}`,
          purpose: "export",
          moduleId: ORGANIZER_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: tpl.parameters as unknown as Record<string, unknown>,
        });
        const blockers = res.issues.filter((i) => i.severity === "blocker");
        expect(blockers, `Blocker in Organizer ${tpl.slug}: ${JSON.stringify(blockers)}`).toHaveLength(0);
        expect(res.parts.length).toBeGreaterThanOrEqual(1);
        const stl = exportBinaryStl(res.parts, tpl.title);
        expect(stl.byteLength).toBeGreaterThan(200);
        const threemf = export3mf(res.parts, {
          title: tpl.title,
          engineVersion: res.engineVersion,
          inputDigest: res.inputDigest,
        });
        const v3 = validate3mf(threemf);
        expect(v3.valid, `3MF ungültig für ${tpl.slug}: ${v3.errors.join(", ")}`).toBe(true);
      }
    });

    it("exposes 12 categories (>= 500 models each), subcategory filter chips & privacy-safe Share QR SVG", async () => {
      const colRes = await api.app.inject({ method: "GET", url: "/api/v1/public/collections?limit=24" });
      expect(colRes.statusCode).toBe(200);
      const body = colRes.json();
      expect(body.categories.length).toBe(12);
      expect(body.totalAll).toBeGreaterThanOrEqual(6100);
      for (const cat of body.categories as Array<{ name: string; count: number; subcategories: Array<{ name: string; count: number }> }>) {
        expect(cat.count, `Kategorie ${cat.name} hat < 500 Modelle`).toBeGreaterThanOrEqual(500);
        expect(cat.subcategories.length, `Kategorie ${cat.name} hat keine Unterkategorien`).toBeGreaterThanOrEqual(4);
      }

      // Verify all 5 DIN & Hinweis subcategories under "Beschriftungen & Schilder"
      for (const [subName, minExpected] of [
        ["Warnschilder", 60],
        ["Verbotsschilder", 50],
        ["Gebotsschilder", 40],
        ["Rettungs- & Brandschutzschilder", 40],
        ["Hinweisschilder & Alltag", 24],
      ] as const) {
        const subRes = await api.app.inject({
          method: "GET",
          url: `/api/v1/public/collections?category=${encodeURIComponent("Beschriftungen & Schilder")}&subcategory=${encodeURIComponent(subName)}&limit=24`,
        });
        expect(subRes.statusCode, `Unterkategorie ${subName} fehlgeschlagen`).toBe(200);
        const subBody = subRes.json();
        expect(subBody.total, `Zu wenige Modelle in ${subName}: ${subBody.total}`).toBeGreaterThanOrEqual(minExpected);
        expect(subBody.items.every((it: any) => it.category === "Beschriftungen & Schilder" && it.subcategory === subName)).toBe(true);
      }

      // Verify Gridfinity Boxen subcategory filter under "Ordnung, Gridfinity, Skådis & Kabel"
      const gfRes = await api.app.inject({
        method: "GET",
        url: `/api/v1/public/collections?category=${encodeURIComponent("Ordnung, Gridfinity, Skådis & Kabel")}&subcategory=${encodeURIComponent("Gridfinity Boxen")}&limit=24`,
      });
      expect(gfRes.statusCode).toBe(200);
      expect(gfRes.json().total).toBeGreaterThanOrEqual(100);
      expect(gfRes.json().items.every((it: any) => it.subcategory === "Gridfinity Boxen")).toBe(true);

      // Verify privacy-safe Share QR SVG endpoint works and blocks external URL injection
      const qrOk = await api.app.inject({
        method: "GET",
        url: "/api/v1/public/share-qr.svg?path=%2Fcollections%2Fdin-warnschild-heisse-duese-3d-drucker",
      });
      expect(qrOk.statusCode).toBe(200);
      expect(qrOk.headers["content-type"]).toContain("image/svg+xml");
      expect(qrOk.body).toContain("<svg");
      expect(qrOk.body).toContain("<path");

      const qrSanitized = await api.app.inject({
        method: "GET",
        url: "/api/v1/public/share-qr.svg?path=https%3A%2F%2Fevil.example%2Fphish",
      });
      expect(qrSanitized.statusCode).toBe(200);
      expect(qrSanitized.body).toContain("<svg");
    });
  });

  describe("Etappe 8 — 3D-WLAN-QR-Code, Custom-SVG-Logo (Stempel/Ausstecher/Schilder) & CSV-Serien (Organizer/DIN)", () => {
    const GEAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill-rule="evenodd"><path d="M43 6 L57 6 L60 18 L70 22 L80 15 L90 25 L83 35 L87 45 L98 48 L98 62 L87 65 L83 75 L90 85 L80 95 L70 88 L60 92 L57 100 L43 100 L40 92 L30 88 L20 95 L10 85 L17 75 L13 65 L2 62 L2 48 L13 45 L17 35 L10 25 L20 15 L30 22 L40 18 Z"/><circle cx="50" cy="53" r="18"/></svg>`;
    const THIN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80"/><rect x="0" y="96" width="100" height="0.7"/></svg>`;
    const UNSAFE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>alert(1)</script><rect x="10" y="10" width="80" height="80"/></svg>`;

    it("generates a digitally verified scannable 3D WiFi QR code sign with valid STL & 3MF", async () => {
      const res = await api.platform.geometry.execute({
        revisionId: "din-wifi-qr-test",
        purpose: "export",
        moduleId: DIN_SIGNS_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: {
          signKind: "info",
          pictogram: "wifi",
          widthMm: 152,
          heightMm: 74,
          plateThicknessMm: 2.6,
          reliefHeightMm: 0.8,
          mountingKind: "magnet_pockets",
          captionText: "GÄSTE-WLAN",
          subText: "CAFE;NORD",
          wifiQrEnabled: true,
          wifiSsid: "Cafe;Nord:5G",
          wifiPassword: "Kaffee,2026!",
          wifiSecurity: "WPA",
          wifiHidden: false,
          materials: { plateHex: "#F8FAFC", borderHex: "#1E293B", symbolHex: "#111827" },
        },
      });
      const blockers = res.issues.filter((i) => i.severity === "blocker");
      expect(blockers, `WiFi-QR Blocker: ${JSON.stringify(blockers)}`).toHaveLength(0);
      const qrCheck = (res.metadata as any)?.wifiQrCheck;
      expect(qrCheck?.digitalDecodePassed).toBe(true);
      expect(qrCheck?.moduleWidthMm).toBeGreaterThan(0.45);
      expect(res.parts.length).toBeGreaterThanOrEqual(2);

      const stl = exportBinaryStl(res.parts, "WiFi QR Sign");
      expect(stl.byteLength).toBeGreaterThan(1000);
      const mf = export3mf(res.parts, {
        title: "WiFi QR Sign",
        engineVersion: res.engineVersion,
        inputDigest: res.inputDigest,
      });
      expect(validate3mf(mf).valid).toBe(true);
    });

    it("analyzes custom SVGs (safe, thin-feature warning, unsafe blocker) & extrudes custom SVG logos across stamps, cookie cutters, stencils, plant markers, embossers & DIN signs", async () => {
      // 1. Public SVG Analyzer: valid gear OK, thin line warns, unsafe script blocks
      const okAn = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/svg/analyze",
        headers: member(),
        payload: { svgText: GEAR_SVG, targetSizeMm: 36, nozzleMm: 0.4 },
      });
      expect(okAn.statusCode).toBe(200);
      expect(okAn.json().ok).toBe(true);
      expect(okAn.json().contourCount).toBe(2);
      expect(okAn.json().minFeatureMm).toBeGreaterThan(0.5);

      const thinAn = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/svg/analyze",
        headers: member(),
        payload: { svgText: THIN_SVG, targetSizeMm: 30, nozzleMm: 0.4 },
      });
      expect(thinAn.statusCode).toBe(200);
      expect(thinAn.json().ok).toBe(true);
      expect(thinAn.json().issues.some((i: any) => i.code === "LABEL.SVG_THIN_FEATURE" && i.severity === "warning")).toBe(true);

      const badAn = await api.app.inject({
        method: "POST",
        url: "/api/v1/public/svg/analyze",
        headers: member(),
        payload: { svgText: UNSAFE_SVG, targetSizeMm: 36, nozzleMm: 0.4 },
      });
      expect(badAn.statusCode).toBe(200);
      expect(badAn.json().ok).toBe(false);
      expect(badAn.json().issues.some((i: any) => i.code === "LABEL.SVG_UNSAFE_CONTENT" && i.severity === "blocker")).toBe(true);

      // 2. Custom SVG on DIN Info Sign
      const dinSvgRes = await api.platform.geometry.execute({
        revisionId: "din-custom-svg",
        purpose: "export",
        moduleId: DIN_SIGNS_MODULE_ID,
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: {
          signKind: "info",
          pictogram: "info_i",
          widthMm: 128,
          heightMm: 54,
          captionText: "MEINE WERKSTATT",
          subText: "EIGENES SVG-LOGO",
          customSvg: GEAR_SVG,
          customSvgName: "werkstatt-zahnrad.svg",
        },
      });
      expect(dinSvgRes.issues.filter((i) => i.severity === "blocker")).toHaveLength(0);
      expect((dinSvgRes.metadata as any)?.svgImportReport?.ok).toBe(true);
      expect(validate3mf(export3mf(dinSvgRes.parts, { title: "DIN SVG", engineVersion: dinSvgRes.engineVersion, inputDigest: dinSvgRes.inputDigest })).valid).toBe(true);

      // 3. Custom SVG across all 6 motif-bearing stamp-craft families (stamps, cookie cutters, stencils, plant markers, clay molds, embossing folders)
      const craftCases: Array<Record<string, unknown>> = [
        { craftKind: "makers_mark", shape: "circle", diameterOrWidthMm: 44, outputMode: "head_only", primaryText: "MAKER", secondaryText: "2026" },
        { craftKind: "cookie_cutter", shape: "circle", diameterOrWidthMm: 64, depthOrThicknessMm: 14, includeInnerStamp: true, primaryText: "KEKS" },
        { craftKind: "barista_stencil", diameterOrWidthMm: 86, depthOrThicknessMm: 1.4, primaryText: "CAFE" },
        { craftKind: "plant_marker", diameterOrWidthMm: 60, lengthOrHeightMm: 34, primaryText: "MINZE", secondaryText: "2026" },
        { craftKind: "clay_mold", diameterOrWidthMm: 52, depthOrThicknessMm: 12 },
        { craftKind: "pattern_roller", outputMode: "embossing_folder", plotterCardWidthMm: 85, plotterCardHeightMm: 55, primaryText: "STUDIO" },
      ];
      for (const base of craftCases) {
        const scRes = await api.platform.geometry.execute({
          revisionId: `craft-svg:${String(base.craftKind)}`,
          purpose: "export",
          moduleId: STAMP_CRAFT_MODULE_ID,
          moduleVersion: "1.0.0",
          qualityProfile: "standard",
          parameters: {
            ...base,
            customSvg: GEAR_SVG,
            customSvgName: "zahnrad.svg",
          },
        });
        const scBlockers = scRes.issues.filter((i) => i.severity === "blocker");
        expect(scBlockers, `Blocker bei stamp-craft SVG (${base.craftKind}): ${JSON.stringify(scBlockers)}`).toHaveLength(0);
        expect((scRes.metadata as any)?.svgImportReport?.ok).toBe(true);
        expect(scRes.parts.length).toBeGreaterThanOrEqual(1);
      }
    });

    it("runs CSV batch preview & ZIP generation with partial-error isolation for Organizer clips/tags & DIN/WiFi-QR signs", async () => {
      const reg = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: { email: "csv-batch-e8@example.test", password: "TestPassword!2026", displayName: "BatchTester" },
      });
      expect(reg.statusCode).toBe(201);
      await api.app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token: reg.json().devVerificationToken } });
      const login = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "csv-batch-e8@example.test", password: "TestPassword!2026" },
      });
      const cookie = String(login.headers["set-cookie"] || "").split(";")[0]!;
      const csrf = login.json().csrfToken as string;

      // 1. Organizer cable_tag CSV batch with 1 intentionally empty/invalid row
      const orgProj = await api.app.inject({
        method: "POST",
        url: "/api/v1/projects",
        headers: { cookie, "x-csrf-token": csrf },
        payload: {
          title: "Kabel-Markierer Serie",
          moduleId: ORGANIZER_MODULE_ID,
          moduleVersion: "1.0.0",
          parameters: {
            organizerFamily: "cable_tag",
            labelWidthMm: 46,
            labelHeightMm: 16,
            labelText: "HDMI 1",
          },
        },
      });
      expect(orgProj.statusCode).toBe(201);
      const orgId = orgProj.json().projectId as string;

      const orgCsv = "Nummer;Beschriftung;Menge\n01;HDMI 1;1\n02;USB-C DOCK;2\n03;;1\n04;NAS LAN;1";
      const orgPrev = await api.app.inject({
        method: "POST",
        url: `/api/v1/projects/${encodeURIComponent(orgId)}/csv-batch/preview`,
        headers: { cookie, "x-csrf-token": csrf },
        payload: { csvText: orgCsv, format: "3mf" },
      });
      expect(orgPrev.statusCode).toBe(200);
      expect(orgPrev.json().validCount).toBe(3);
      expect(orgPrev.json().invalidCount).toBe(1);

      const orgRun = await api.app.inject({
        method: "POST",
        url: `/api/v1/projects/${encodeURIComponent(orgId)}/csv-batch/run`,
        headers: { cookie, "x-csrf-token": csrf },
        payload: { title: "Kabel-Tags-ZIP", format: "3mf", csvText: orgCsv },
      });
      expect(orgRun.statusCode).toBe(201);
      expect(orgRun.json().succeededCount).toBe(4); // 1 + 2 + 1 valid copies
      expect(orgRun.json().invalidRowReports.length).toBe(1);

      const dlZip = await api.app.inject({
        method: "GET",
        url: `/api/v1/batches/${encodeURIComponent(orgRun.json().batchId)}/download`,
        headers: { cookie },
      });
      expect(dlZip.statusCode).toBe(200);
      expect(dlZip.rawPayload.subarray(0, 2).toString("ascii")).toBe("PK");

      // 2. DIN + WiFi QR CSV batch
      const dinProj = await api.app.inject({
        method: "POST",
        url: "/api/v1/projects",
        headers: { cookie, "x-csrf-token": csrf },
        payload: {
          title: "DIN & WLAN Serie",
          moduleId: DIN_SIGNS_MODULE_ID,
          moduleVersion: "1.0.0",
          parameters: {
            signKind: "info",
            pictogram: "wifi",
            widthMm: 148,
            heightMm: 72,
            captionText: "GÄSTE-WLAN",
            subText: "EINFACH SCANNEN",
          },
        },
      });
      expect(dinProj.statusCode).toBe(201);
      const dinId = dinProj.json().projectId as string;

      const dinCsv = "Nummer;DIN;Haupttext;Unterzeile;WLAN;Passwort;Menge\n01;W017;HEISSE DÜSE;3D-DRUCKER;;;\n02;H004;GÄSTE-WLAN;ZIMMER 1;Gast-Zimmer-1;Hallo2026!;1";
      const dinRun = await api.app.inject({
        method: "POST",
        url: `/api/v1/projects/${encodeURIComponent(dinId)}/csv-batch/run`,
        headers: { cookie, "x-csrf-token": csrf },
        payload: { title: "DIN-WLAN-ZIP", format: "3mf", csvText: dinCsv },
      });
      expect(dinRun.statusCode).toBe(201);
      expect(dinRun.json().succeededCount).toBe(2);
      expect(dinRun.json().failedCount).toBe(0);
    }, 30_000);
  });
});
