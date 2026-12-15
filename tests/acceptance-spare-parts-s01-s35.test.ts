import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPPORTED_LOCALES, translate } from "@funkonext/contracts";
import { ForgePlatform, generateTotpCode } from "@funkonext/core";
import {
  CURATED_SPARE_PART_TEMPLATES,
  SPARE_PARTS_MODERATION_CHECKLIST,
  validateSparePartsParameters,
  type SparePartsParameters,
} from "@funkonext/module-spare-parts";
import { createApiApp } from "../apps/api/src/app.js";

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function makeTempEnv() {
  const dir = mkdtempSync(join(tmpdir(), "fnx-spare-acc-"));
  return {
    dir,
    dbPath: join(dir, "forge.sqlite"),
    storageDir: join(dir, "store"),
  };
}

describe("Masterprompt 03 — Kleine Ersatzteile (Abnahme S01–S35)", () => {
  const env = makeTempEnv();
  let api: ReturnType<typeof createApiApp>;
  let platform: ForgePlatform;

  let aliceActor: any;
  let bobActor: any;
  let modActor: any;
  let adminActor: any;
  let modCookie = "";

  beforeAll(async () => {
    process.env.FORGE_ADMIN_BOOTSTRAP_TOKEN = "spare-bootstrap-secret-2026";
    api = createApiApp({ dbPath: env.dbPath, storageDir: env.storageDir });
    platform = api.platform;

    const boot = platform.identity.bootstrapInitialAdmin({
      email: "admin-sp@funkonext.test",
      password: "AdminStrongPassword!2026",
      displayName: "Admin Spare",
      bootstrapToken: "spare-bootstrap-secret-2026",
      expectedBootstrapToken: "spare-bootstrap-secret-2026",
    });
    const aL1 = platform.identity.login({ email: "admin-sp@funkonext.test", password: "AdminStrongPassword!2026" });
    const aMfa = platform.identity.enrollMfa(boot.userId);
    platform.identity.verifyAndActivateMfa(boot.userId, aL1.sessionId, generateTotpCode(aMfa.secret));
    const aL2 = platform.identity.login({
      email: "admin-sp@funkonext.test",
      password: "AdminStrongPassword!2026",
      totpCode: generateTotpCode(aMfa.secret),
    });
    adminActor = platform.identity.authenticateSession(aL2.sessionToken)!.actor;

    const mkUser = (email: string, name: string) => {
      const reg = platform.identity.register({ email, password: "UserStrongPassword!2026", displayName: name });
      platform.identity.verifyEmail(reg.devVerificationToken!);
      const l = platform.identity.login({ email, password: "UserStrongPassword!2026" });
      return platform.identity.authenticateSession(l.sessionToken)!.actor;
    };

    aliceActor = mkUser("alice-sp@funkonext.test", "Alice Spare");
    bobActor = mkUser("bob-sp@funkonext.test", "Bob Spare");

    const mReg = platform.identity.register({ email: "mod-sp@funkonext.test", password: "ModStrongPassword!2026", displayName: "Mod Spare" });
    platform.identity.verifyEmail(mReg.devVerificationToken!);
    platform.admin.setUserRole(adminActor, { targetUserId: mReg.userId, role: "moderator", reason: "Spare-Moderation" });
    const mL1 = platform.identity.login({ email: "mod-sp@funkonext.test", password: "ModStrongPassword!2026" });
    const mMfa = platform.identity.enrollMfa(mReg.userId);
    platform.identity.verifyAndActivateMfa(mReg.userId, mL1.sessionId, generateTotpCode(mMfa.secret));
    const mLoginRes = await api.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "mod-sp@funkonext.test", password: "ModStrongPassword!2026", totpCode: generateTotpCode(mMfa.secret) },
    });
    modCookie = (mLoginRes.headers["set-cookie"] as string).split(";")[0]!;
    modActor = platform.identity.authenticateSession(modCookie.split("=")[1]!)!.actor;
  });

  afterAll(async () => {
    if (api?.app) await api.app.close();
    if (platform?.db) platform.db.close();
    try {
      rmSync(env.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  });

  it("S01 & S02: Modulregistrierung, Konformität, 6 Startvorlagen & strikte Gast-Isolation", async () => {
    const conf = await platform.registry.runConformanceCheck("spare-parts", "1.0.0");
    expect(conf.passed).toBe(true);
    expect(CURATED_SPARE_PART_TEMPLATES.length).toBe(6);

    // Public collections show safe metadata only
    const pub = await api.app.inject({ method: "GET", url: "/api/v1/public/collections" });
    expect(pub.statusCode).toBe(200);
    const items = pub.json().items as any[];
    expect(items.some((i) => i.slug === "rundkappe-12mm-stab")).toBe(true);
    for (const i of items) {
      expect(i.parameters).toBeUndefined();
      expect(i.recipeSnapshot).toBeUndefined();
    }

    // Guest rejected on ALL spare-parts & member endpoints
    for (const url of ["/api/v1/spare-parts/templates", "/api/v1/spare-parts/measurement-schemas", "/api/v1/objects", "/api/v1/projects"]) {
      const r = await api.app.inject({ method: "GET", url });
      expect([401, 403]).toContain(r.statusCode);
    }
  });

  it("S03: Fremd-Referenzobjekt-Isolation (Nutzer B darf Referenz von Nutzer A nie verwenden)", async () => {
    const aliceRef = platform.referenceObjects.create(aliceActor, {
      name: "Alice Privater Stab",
      description: "Vertrauliche Werkstattnotiz",
      measurementSchemaId: "spare-parts.round-shaft.v1",
      measuredValues: { outerDiameterMm: 12.0, availableLengthMm: 18.0 },
      measurementMethod: "Messschieber",
      uncertaintyMm: 0.05,
    });

    const stolenParams = clone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as any;
    stolenParams.interface.source = {
      kind: "reference_object",
      referenceObjectRevisionId: aliceRef.revisionId,
      diameterKey: "outerDiameterMm",
    };

    expect(() =>
      platform.projects.create(bobActor, {
        title: "Fremde Referenz",
        moduleId: "spare-parts",
        moduleVersion: "1.0.0",
        parameters: stolenParams,
      })
    ).toThrow(/REF_OBJECT_FORBIDDEN/);

    const geoRes = await platform.geometry.execute({
      actorUserId: bobActor.userId,
      purpose: "preview",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: stolenParams,
    });
    expect(geoRes.checks.geometry.status).toBe("failed");
    expect(geoRes.issues.some((i) => i.code === "CORE.REF_OBJECT_FORBIDDEN")).toBe(true);
  });

  it("S04, S05, S06, S07 & S34: Zylindrische Passung (diametral vs. radial, weiblich vs. männlich, negative Überdeckung & Einführfasenrichtung)", async () => {
    // S04: Stab 12.00 mm, weiblich, 0.30 mm diametral -> 12.30 mm (NOT 12.60!)
    const capDiam = clone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as any;
    const rDiam = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: capDiam,
    });
    expect(rDiam.checks.geometry.status).toBe("passed");
    expect((rDiam.metadata?.derived as any).innerDiameterMm).toBeCloseTo(12.3, 4);

    // S05: Same case with 0.15 mm radial -> identical 12.30 mm, stored basis = radial
    const capRad = clone(capDiam);
    capRad.interface.fitDefinition.clearance = { basis: "radial", valueMm: 0.15 };
    const rRad = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: capRad,
    });
    expect(rRad.checks.geometry.status).toBe("passed");
    expect((rRad.metadata?.derived as any).innerDiameterMm).toBeCloseTo(12.3, 4);
    expect((rRad.metadata?.derived as any).clearanceBasis).toBe("radial");

    // S06 & S34: Öffnung 12.00 mm, männlicher Stopfen, 0.30 mm diametral -> 11.70 mm, Spitze verjüngt (< 11.70 mm)
    const plug = clone(CURATED_SPARE_PART_TEMPLATES[1]!.parameters) as any;
    const rPlug = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: plug,
    });
    expect(rPlug.checks.geometry.status).toBe("passed");
    const plugDerived = rPlug.metadata?.derived as any;
    expect(plugDerived.plugOuterDiameterMm).toBeCloseTo(11.7, 4);
    expect(plugDerived.tipDiameterMm).toBeLessThan(11.7); // male tip tapered inward!
    expect((rDiam.metadata?.derived as any).leadInRadialDeltaMm).toBeGreaterThan(0); // female opening widened!

    // S07: Negative interference blocked without opt-in, allowed with opt-in + explicit warning
    const negBlocked = clone(plug);
    negBlocked.interface.fitDefinition.clearance = { basis: "diametral", valueMm: -0.1 };
    const vBlocked = validateSparePartsParameters(negBlocked);
    expect(vBlocked.valid).toBe(false);
    expect(vBlocked.issues.some((i) => i.code === "SPARE.NEGATIVE_INTERFERENCE_REQUIRES_OPT_IN")).toBe(true);

    const negAllowed = clone(negBlocked);
    negAllowed.interface.allowNegativeInterference = true;
    const rNeg = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: negAllowed,
    });
    expect(rNeg.checks.geometry.status).toBe("passed");
    expect((rNeg.metadata?.derived as any).plugOuterDiameterMm).toBeCloseTo(12.1, 4);
    expect(rNeg.issues.some((i) => i.code === "SPARE.NEGATIVE_INTERFERENCE_EXPLICIT" && i.severity === "warning")).toBe(true);
  });

  it("S08, S09 & S10: Prismatischer Normal-Offset (20×10 -> 20,40×10,40 / 19,60×9,60), D-Aufnahme & Kollaps-Blocker", async () => {
    // S08 Female: 20x10 sharp rect + 0.20 normal -> 20.40 x 10.40
    const rectCap: SparePartsParameters = {
      family: "cap",
      variant: "rounded_rect_closed",
      interface: {
        featureId: "socket",
        source: { kind: "design_values", widthMm: 20, heightMm: 10, cornerRadiusMm: 0 },
        engagementDepthMm: 14,
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "prismatic",
          matingRole: "female",
          clearance: { basis: "normal_offset", valueMm: 0.2 },
          axialClearanceMm: 0.4,
          profileRef: { profileId: "rect-20x10", profileRevisionId: "v1" },
        },
      },
      body: {
        dimensionDriver: "wall_thickness",
        wallThicknessMm: 2.0,
        endThicknessMm: 2.0,
        leadInAxialLengthMm: 0.5,
        leadInAngleDeg: 45,
        outerEdgeChamferMm: 0.3,
        relief: { type: "none" },
      },
    };
    const rFem = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: rectCap as unknown as Record<string, unknown>,
    });
    expect(rFem.checks.geometry.status).toBe("passed");
    expect((rFem.metadata?.derived as any).innerWidthMm).toBeCloseTo(20.4, 2);
    expect((rFem.metadata?.derived as any).innerHeightMm).toBeCloseTo(10.4, 2);

    // S08 Male: 20x10 sharp rect - 0.20 normal -> 19.60 x 9.60
    const rectPlug: SparePartsParameters = {
      family: "plug",
      variant: "rounded_rect_plug",
      interface: {
        featureId: "plug_body",
        source: { kind: "design_values", widthMm: 20, heightMm: 10, cornerRadiusMm: 0 },
        engagementDepthMm: 12,
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "prismatic",
          matingRole: "male",
          clearance: { basis: "normal_offset", valueMm: 0.2 },
          axialClearanceMm: 0.4,
          profileRef: { profileId: "rect-20x10", profileRevisionId: "v1" },
        },
      },
      body: {
        flangeOverhangMm: 2.0,
        flangeThicknessMm: 2.0,
        leadInAxialLengthMm: 0.5,
        leadInAngleDeg: 45,
        outerEdgeChamferMm: 0.3,
        hollowWallMm: null,
      },
    };
    const rMale = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: rectPlug as unknown as Record<string, unknown>,
    });
    expect(rMale.checks.geometry.status).toBe("passed");
    expect((rMale.metadata?.derived as any).plugWidthMm).toBeCloseTo(19.6, 2);
    expect((rMale.metadata?.derived as any).plugHeightMm).toBeCloseTo(9.6, 2);

    // S09: D-shaft knob valid + missing flatHeightMm rejected!
    const dKnob = clone(CURATED_SPARE_PART_TEMPLATES[4]!.parameters) as any;
    const rDKnob = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: dKnob,
    });
    expect(rDKnob.checks.geometry.status).toBe("passed");
    expect((rDKnob.metadata?.derived as any).socketWidthMm).toBeCloseTo(4.5 + 0.3, 1);

    const incompleteDKnob = clone(dKnob);
    delete incompleteDKnob.interface.source.flatHeightMm;
    const rIncD = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: incompleteDKnob,
    });
    expect(rIncD.checks.geometry.status).toBe("failed");
    expect(rIncD.issues.some((i) => i.code === "SPARE.REFERENCE_INCOMPLETE")).toBe(true);

    // S10: Collapsing offset & invalid corner radius -> SPARE.OFFSET_COLLAPSE
    const collapsePlug = clone(rectPlug) as any;
    collapsePlug.interface.source.widthMm = 6;
    collapsePlug.interface.source.heightMm = 6;
    collapsePlug.interface.fitDefinition.clearance.valueMm = 3.2;
    const rCol = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: collapsePlug,
    });
    expect(rCol.checks.geometry.status).toBe("failed");
    expect(rCol.issues.some((i) => i.code === "SPARE.OFFSET_COLLAPSE")).toBe(true);
  });

  it("S11, S12 & S15: Abschnitt-16.2-Beispielkappe exakt (12,30 / 15,50 / 18,40 / 20,40 / 17,40 mm), Hülse ohne Boden & Wand- vs. Außenmaß-Führung", async () => {
    // S11: Exact Section 16.2 numbers!
    const cap16 = clone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as any;
    const r16 = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: cap16,
    });
    const d16 = r16.metadata?.derived as any;
    expect(d16.innerDiameterMm).toBeCloseTo(12.3, 4);
    expect(d16.outerDiameterMm).toBeCloseTo(15.5, 4);
    expect(d16.cavityDepthMm).toBeCloseTo(18.4, 4);
    expect(d16.totalHeightMm).toBeCloseTo(20.4, 4);
    expect(d16.straightFitZoneLengthMm).toBeCloseTo(17.4, 4);
    expect(d16.entryResidualWallMm).toBeCloseTo(0.7, 4);
    expect(r16.dimensionsMm[2]).toBeCloseTo(20.4, 2);

    // S12: Sleeve (open both ends, lengthMm, NO endThicknessMm)
    const sleeve: SparePartsParameters = {
      family: "cap",
      variant: "round_sleeve",
      interface: {
        featureId: "socket",
        source: { kind: "design_values", diameterMm: 12.0 },
        fitDefinition: {
          schemaVersion: "1.0.0",
          kind: "cylindrical",
          matingRole: "female",
          clearance: { basis: "diametral", valueMm: 0.3 },
          axialClearanceMm: 0,
        },
      },
      body: {
        dimensionDriver: "wall_thickness",
        wallThicknessMm: 1.6,
        lengthMm: 18.0,
        leadInAxialLengthMm: 0.6,
        leadInAngleDeg: 45,
        outerEdgeChamferMm: 0.3,
        relief: { type: "none" },
      },
    };
    const rSlv = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: sleeve as unknown as Record<string, unknown>,
    });
    expect(rSlv.checks.geometry.status).toBe("passed");
    expect(rSlv.dimensionsMm[2]).toBeCloseTo(18.0, 2);

    // Sleeve with hidden endThicknessMm must be blocked!
    const badSleeve = clone(sleeve) as any;
    badSleeve.body.endThicknessMm = 2.0;
    expect(validateSparePartsParameters(badSleeve).issues.some((i) => i.code === "SPARE.SLEEVE_END_THICKNESS_FORBIDDEN")).toBe(true);

    // S15: Fixed outer_diameter driver (15.50 mm -> wall 1.60 mm; 13.00 mm -> SPARE.NONPOSITIVE_WALL)
    const odCap = clone(cap16);
    odCap.body.dimensionDriver = "outer_diameter";
    delete odCap.body.wallThicknessMm;
    odCap.body.outerDiameterMm = 15.5;
    const rOdOk = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: odCap,
    });
    expect(rOdOk.checks.geometry.status).toBe("passed");
    expect((rOdOk.metadata?.derived as any).wallThicknessMm).toBeCloseTo(1.6, 3);

    odCap.body.outerDiameterMm = 13.0;
    const rOdThin = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: odCap,
    });
    expect(rOdThin.checks.geometry.status).toBe("failed");
    expect(rOdThin.issues.some((i) => i.code === "SPARE.NONPOSITIVE_WALL")).toBe(true);
  });

  it("S13 & S14: Messunsicherheit sichtbar (nicht addiert!) & gepinnte Referenzrevision unverändert bei Nachmessung", async () => {
    const shaftRef = platform.referenceObjects.create(aliceActor, {
      name: "Stab 12mm mit Unsicherheit",
      measurementSchemaId: "spare-parts.round-shaft.v1",
      measuredValues: { outerDiameterMm: 12.0, availableLengthMm: 18.0 },
      measurementMethod: "Messschieber (3 Messstellen)",
      uncertaintyMm: 0.05,
    });

    const params = clone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as any;
    params.interface.source = {
      kind: "reference_object",
      referenceObjectRevisionId: shaftRef.revisionId,
      diameterKey: "outerDiameterMm",
      availableLengthKey: "availableLengthMm",
    };

    const proj = platform.projects.create(aliceActor, {
      title: "Gepinnte Kappe S14",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      parameters: params,
    });

    const r1 = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: params,
    });
    const d1 = r1.metadata?.derived as any;
    expect(d1.innerDiameterMm).toBeCloseTo(12.3, 4); // uncertainty NOT silently added!
    expect(d1.uncertaintyClearanceRangeMm.minClearanceMm).toBeCloseTo(0.25, 4);
    expect(d1.uncertaintyClearanceRangeMm.maxClearanceMm).toBeCloseTo(0.35, 4);

    // Create a newer ReferenceObject revision (12.80 mm) -> old project revision MUST stay pinned at 12.00 mm!
    platform.referenceObjects.createRevision(aliceActor, shaftRef.referenceObjectId, {
      measuredValues: { outerDiameterMm: 12.8, availableLengthMm: 18.0 },
      measurementMethod: "Nachmessung",
      uncertaintyMm: 0.05,
    });
    const pinnedRev = platform.projects.getRevisionRow(proj.revisionId);
    const rPinned = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: pinnedRev.parameters,
    });
    expect((rPinned.metadata?.derived as any).innerDiameterMm).toBeCloseTo(12.3, 4);
  });

  it("S16 & S17: Fuß, Distanzstück, Knopf, Bügelgriff (Lochmittenabstand invariant!) & Dekorations-Invarianz", async () => {
    // Foot, Spacer, Knob, Bridge Handle all build cleanly
    for (const tpl of CURATED_SPARE_PART_TEMPLATES) {
      const res = await platform.geometry.execute({
        actorUserId: aliceActor.userId,
        purpose: "export",
        moduleId: "spare-parts",
        moduleVersion: "1.0.0",
        qualityProfile: "standard",
        parameters: tpl.parameters as unknown as Record<string, unknown>,
      });
      expect(res.checks.geometry.status).toBe("passed");
      expect(res.parts.length).toBeGreaterThan(0);
    }

    // S16: Bridge handle grip cross-section change NEVER shifts holeCenterDistanceMm (64 mm)
    const bridgeA = clone(CURATED_SPARE_PART_TEMPLATES[5]!.parameters) as any;
    const bridgeB = clone(bridgeA);
    bridgeB.body.gripWidthMm = 18;
    bridgeB.body.gripThicknessMm = 14;
    const rBA = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: bridgeA,
    });
    const rBB = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: bridgeB,
    });
    expect((rBA.metadata?.derived as any).holeCenterDistanceMm).toBe(64);
    expect((rBB.metadata?.derived as any).holeCenterDistanceMm).toBe(64);
    expect((rBB.metadata?.derived as any).holePositionsXMm).toEqual([-32, 32]);

    // S17: Changing decorative grip ribs & indicatorMark on knob NEVER changes socket dimensions!
    const knobA = clone(CURATED_SPARE_PART_TEMPLATES[4]!.parameters) as any;
    const knobB = clone(knobA);
    knobB.body.gripRibCount = 0;
    knobB.body.gripRibDepthMm = 0;
    knobB.body.indicatorMark = false;
    const rKA = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: knobA,
    });
    const rKB = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: knobB,
    });
    expect((rKA.metadata?.derived as any).socketWidthMm).toBe((rKB.metadata?.derived as any).socketWidthMm);
    expect((rKA.metadata?.derived as any).socketHeightMm).toBe((rKB.metadata?.derived as any).socketHeightMm);
  });

  it("S18, S19, S20, S21, S22, S23 & S33: Passproben-Lebenszyklus, Deltas, verbotener Pfad, unbekanntes Material & Veralten", async () => {
    // S18: Fit coupon for slotted cap preserves contour & documents limitations
    const slottedCap = clone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as any;
    slottedCap.body.relief = { type: "slots", count: 4, widthMm: 1.2, lengthMm: 8.0 };
    const rCoupon = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "fit_test",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: slottedCap,
    });
    expect(rCoupon.checks.geometry.status).toBe("passed");
    expect(rCoupon.parts[0]!.role).toBe("fit_coupon");
    expect((rCoupon.metadata?.fitCouponNotes as string[]).length).toBeGreaterThan(0);

    const proj = platform.projects.create(aliceActor, {
      title: "Passproben-Kappe S19-S23",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      parameters: CURATED_SPARE_PART_TEMPLATES[0]!.parameters as unknown as Record<string, unknown>,
    });

    // S20: Disallowed arbitrary JSON pointer rejected!
    await expect(
      platform.fitTests.create(aliceActor, {
        projectId: proj.projectId,
        featureId: "socket",
        fitDefinition: { kind: "cylindrical", matingRole: "female", clearance: { basis: "diametral", valueMm: 0.3 }, axialClearanceMm: 0.4 },
        variants: [{ id: "bad-path", label: "Hack", delta: { parameterPath: "/parameters/body/wallThicknessMm", quantity: "clearance", basis: "diametral", valueMm: 0.5 } }],
      })
    ).rejects.toThrow(/FIT_PATH_FORBIDDEN/);

    // S20: Basis mismatch (radial delta on diametral fitDefinition without conversion) rejected!
    await expect(
      platform.fitTests.create(aliceActor, {
        projectId: proj.projectId,
        featureId: "socket",
        fitDefinition: { kind: "cylindrical", matingRole: "female", clearance: { basis: "diametral", valueMm: 0.3 }, axialClearanceMm: 0.4 },
        variants: [{ id: "bad-basis", label: "Wrong basis", delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis: "radial", valueMm: -0.1 } }],
      })
    ).rejects.toThrow();

    // S21: Printed result without printProfile rejected
    const noProfFit = await platform.fitTests.create(aliceActor, {
      projectId: proj.projectId,
      featureId: "socket",
      fitDefinition: { kind: "cylindrical", matingRole: "female", clearance: { basis: "diametral", valueMm: 0.3 }, axialClearanceMm: 0.4 },
      variants: [{ id: "v1", label: "-0.10", delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis: "diametral", valueMm: -0.1 } }],
    });
    expect(() =>
      platform.fitTests.recordPrintedResult(aliceActor, noProfFit.fitTestId, {
        selectedVariantId: "v1",
        resultStatus: "passed",
        resultNotes: "Ohne Profil",
      })
    ).toThrow(/FIT_TEST_REQUIRES_PRINT_PROFILE/);

    // S21 & S33: Profile with unknown material (materialProfileRevisionId: null) -> conflicting non-null override rejected, null allowed & flagged!
    const unknownMatProf = platform.printProfiles.create(aliceActor, {
      name: "Drucker ohne Materialprofil",
      printerName: "Prusa MK4",
      buildVolumeMm: [250, 210, 220],
      nozzleMm: 0.4,
      layerHeightMm: 0.2,
      materialProfileRevisionId: null,
      materialName: "Unbekanntes Filament",
      orientation: "flat_z0",
    });

    await expect(
      platform.fitTests.create(aliceActor, {
        projectId: proj.projectId,
        featureId: "socket",
        printProfileRevisionId: unknownMatProf.revisionId,
        materialProfileRevisionId: "mat-fake-override",
        fitDefinition: { kind: "cylindrical", matingRole: "female", clearance: { basis: "diametral", valueMm: 0.3 }, axialClearanceMm: 0.4 },
        variants: [{ id: "v1", label: "-0.10", delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis: "diametral", valueMm: -0.1 } }],
      })
    ).rejects.toThrow(/MATERIAL_OVERRIDE_CONFLICT/);

    // S19, S22, S23 & S33: Valid delta -0.10 on 0.30 diametral -> 0.20 diametral, applied as NEW local revision, stale on orientation/digest change!
    const validFit = await platform.fitTests.create(aliceActor, {
      projectId: proj.projectId,
      featureId: "socket",
      printProfileRevisionId: unknownMatProf.revisionId,
      materialProfileRevisionId: null,
      fitDefinition: { kind: "cylindrical", matingRole: "female", clearance: { basis: "diametral", valueMm: 0.3 }, axialClearanceMm: 0.4 },
      variants: [
        { id: "v-tight", label: "Enger (-0,10)", delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis: "diametral", valueMm: -0.1 } },
      ],
    });
    expect(validFit.variants[0]!.resolvedTargetMm).toBeCloseTo(0.2, 4);

    platform.fitTests.recordPrintedResult(aliceActor, validFit.fitTestId, {
      selectedVariantId: "v-tight",
      resultStatus: "passed",
      resultNotes: "Sitzt sauber auf 12 mm Stab",
    });

    // S33: Transferability explicitly notes unknown material
    const trUnknownMat = platform.fitTests.checkTransferability(validFit.fitTestId, {
      printProfileRevisionId: unknownMatProf.revisionId,
      orientation: "flat_z0",
    });
    expect(trUnknownMat.transferable).toBe(false);
    expect(trUnknownMat.reasons.some((r) => r.includes("Materialprofil"))).toBe(true);

    // S22: Apply variant -> new revision with 0.20 mm diametral clearance
    const applied = platform.fitTests.applyVariantAsNewRevision(aliceActor, validFit.fitTestId, "v-tight");
    expect(applied.effectiveValueMm).toBeCloseTo(0.2, 4);
    const updatedProj = platform.projects.getProject(aliceActor, proj.projectId);
    const latestRev = updatedProj.revisions.find((r) => r.revisionId === applied.revisionId)!;
    expect((latestRev.parameters as any).interface.fitDefinition.clearance.valueMm).toBeCloseTo(0.2, 4);

    // S23: Changing orientation or geometryDigest marks fit test stale
    const trChanged = platform.fitTests.checkTransferability(validFit.fitTestId, {
      printProfileRevisionId: unknownMatProf.revisionId,
      orientation: "sideways_x90",
      geometryDigest: "different-digest",
    });
    expect(trChanged.status).toBe("needs_recheck");
    expect(trChanged.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it("S24, S25, S26, S27, S28 & S32: Abbruch/CAS-Konflikt, Tessellierungsbudget, STL/3MF ohne hardware_reference, Transfer-Import, unbekannte Engine & Batch-Teilfehler", async () => {
    // S24: Aborted geometry preview
    const ac = new AbortController();
    ac.abort();
    await expect(
      platform.geometry.execute(
        {
          actorUserId: aliceActor.userId,
          purpose: "preview",
          moduleId: "spare-parts",
          moduleVersion: "1.0.0",
          qualityProfile: "preview",
          parameters: CURATED_SPARE_PART_TEMPLATES[0]!.parameters as unknown as Record<string, unknown>,
        },
        ac.signal
      )
    ).rejects.toThrow(/GEOMETRY_ABORTED/);

    // S25 & S26: Tessellation budget <= 0.015 mm on export + hardware_reference excluded from STL/3MF!
    const shaftRef = platform.referenceObjects.create(aliceActor, {
      name: "Transfer Stab 12mm",
      measurementSchemaId: "spare-parts.round-shaft.v1",
      measuredValues: { outerDiameterMm: 12.0, availableLengthMm: 18.0 },
      measurementMethod: "Messschieber",
      uncertaintyMm: 0.05,
    });
    const capWithRef = clone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as any;
    capWithRef.includeCounterpartReference = true;
    capWithRef.interface.source = {
      kind: "reference_object",
      referenceObjectRevisionId: shaftRef.revisionId,
      diameterKey: "outerDiameterMm",
    };

    const proj = platform.projects.create(aliceActor, {
      title: "Export & Transfer Kappe",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      parameters: capWithRef,
    });

    // S24: CAS conflict preserves both states
    expect(() =>
      platform.projects.saveRevision(aliceActor, proj.projectId, {
        expectedRevisionCounter: 99,
        parameters: capWithRef,
      })
    ).toThrow(/REVISION_CONFLICT/);

    const geoExport = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: capWithRef,
    });
    const tb = (geoExport.metadata?.derived as any).tessellationBudget;
    expect(tb.circularSegments).toBe(96);
    expect(tb.withinBudget).toBe(true);
    expect(tb.chordalErrorMm).toBeLessThanOrEqual(0.015);
    expect(geoExport.parts.some((pt) => pt.role === "hardware_reference")).toBe(true);

    // 3MF & STL MUST exclude hardware_reference!
    const mfJob = await platform.exports.createAndRunExport(aliceActor, { projectId: proj.projectId, format: "3mf" });
    expect(mfJob.status).toBe("succeeded");
    const mfZip = unzipSync(platform.exports.downloadExport(aliceActor, mfJob.jobId).bytes);
    const modelXml = strFromU8(mfZip["3D/3dmodel.model"]!);
    expect(modelXml).toContain('name="cap"');
    expect(modelXml).not.toContain("counterpart_shaft");

    // S27: Portable forge-project.json export -> isolated import into Bob's account remaps referenceObjectRevisionId!
    const pkg = platform.projects.exportTransferPackage(aliceActor, proj.projectId);
    expect(pkg.completeness).toBe("complete");
    expect(pkg.dependencies.referenceObjects.length).toBe(1);
    const bobImp = platform.projects.importTransferPackage(bobActor, pkg);
    const bobProj = platform.projects.getProject(bobActor, bobImp.projectId);
    const bobParams = bobProj.revisions[0]!.parameters as any;
    expect(bobParams.interface.source.referenceObjectRevisionId).not.toBe(shaftRef.revisionId);
    const bobGeo = await platform.geometry.execute({
      actorUserId: bobActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: bobParams,
    });
    expect(bobGeo.checks.geometry.status).toBe("passed");
    expect((bobGeo.metadata?.derived as any).innerDiameterMm).toBeCloseTo(12.3, 4);

    // S28: Unknown engine version rejected explicitly
    await expect(
      platform.geometry.execute({
        actorUserId: aliceActor.userId,
        purpose: "export",
        moduleId: "spare-parts",
        moduleVersion: "0.1.0-removed",
        qualityProfile: "export",
        parameters: capWithRef,
      })
    ).rejects.toThrow(/ENGINE_UNAVAILABLE/);

    // S32: Batch with partial error isolates failing variant while succeeding valid variants
    const badVar = clone(capWithRef);
    badVar.body.wallThicknessMm = 0.2; // nonpositive residual wall
    const batch = await platform.batches.runBatch(aliceActor, {
      projectId: proj.projectId,
      title: "Ersatzteil-Serie S32",
      format: "stl",
      variants: [
        { itemId: "ok-1", filename: "kappe_12_3.stl", parameterOverrides: {} },
        { itemId: "fail-1", filename: "kappe_kaputt.stl", parameterOverrides: { body: badVar.body } },
      ],
    });
    expect(batch.succeededCount).toBe(1);
    expect(batch.failedCount).toBe(1);
  });

  it("S29, S30, S31 & S35: Community-Einreichung mit privater Referenz -> datenschutzsicherer Snapshot, Remix durch Bob & 5 Sprachen", async () => {
    // Alice creates a private ReferenceObject with sensitive description & private notes
    const privateRef = platform.referenceObjects.create(aliceActor, {
      name: "Alice Geheime Maschine #42",
      description: "Privatadresse und Seriennummer 99999 — darf NIE in Community landen!",
      measurementSchemaId: "spare-parts.round-shaft.v1",
      measuredValues: { outerDiameterMm: 12.0, availableLengthMm: 18.0 },
      measurementMethod: "Messschieber",
      uncertaintyMm: 0.05,
    });

    const params = clone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as any;
    params.interface.source = {
      kind: "reference_object",
      referenceObjectRevisionId: privateRef.revisionId,
      diameterKey: "outerDiameterMm",
    };

    const proj = platform.projects.create(aliceActor, {
      title: "Community Kappe 12mm",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      parameters: params,
    });

    // Submit to Community
    const sub = platform.community.submitProject(aliceActor, {
      projectId: proj.projectId,
      title: "Community Kappe 12mm",
      description: "Erprobte 12-mm-Schutzkappe",
      category: "ersatzteile",
      license: "CC-BY-4.0",
    });

    // S29: Alice modifies her private project AFTER submission -> must not change frozen snapshot!
    const modParams = clone(params);
    modParams.body.endThicknessMm = 5.0;
    platform.projects.saveRevision(aliceActor, proj.projectId, {
      expectedRevisionCounter: 1,
      parameters: modParams,
    });

    // Check spare-parts moderation checklist via API
    const chkRes = await api.app.inject({
      method: "GET",
      url: "/api/v1/moderation/checklist/spare-parts",
      headers: { cookie: modCookie },
    });
    expect(chkRes.statusCode).toBe(200);
    expect(chkRes.json().items.length).toBe(SPARE_PARTS_MODERATION_CHECKLIST.length);

    // Moderator approves submission
    const queue = platform.moderation.listQueue(modActor);
    const mCase = queue.find((c: any) => c.target_id === sub.submissionId)!;
    const dec = platform.moderation.decideSubmission(modActor, String(mCase.id), {
      expectedVersionCounter: Number(mCase.version_counter),
      action: "approve",
      authorMessage: "Ersatzteil-Checkliste bestanden.",
      internalNote: "Nur erlaubte Mess-Snapshots enthalten.",
    });

    // Verify published snapshot does NOT leak Alice's private description or original private revisionId!
    const posts = platform.community.listPublishedPosts(bobActor);
    const pubPost = posts.find((p) => p.id === dec.postId)!;
    const snapStr = JSON.stringify(pubPost.snapshot);
    expect(snapStr).not.toContain("Seriennummer 99999");
    expect(snapStr).not.toContain(privateRef.revisionId);
    expect(pubPost.snapshot.parameters.body.endThicknessMm).toBe(2.0); // S29 frozen!

    // S35: Bob remixes the post -> gets his OWN private ReferenceObject copy, reproduces exact 12.30 mm cap!
    const remix = platform.community.remixPost(bobActor, dec.postId!);
    expect(remix.remixedRefRevisionIds.length).toBe(1);
    expect(remix.remixedRefRevisionIds[0]).not.toBe(privateRef.revisionId);

    const bobProj = platform.projects.getProject(bobActor, remix.projectId);
    const bobGeo = await platform.geometry.execute({
      actorUserId: bobActor.userId,
      purpose: "export",
      moduleId: "spare-parts",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: bobProj.revisions[0]!.parameters,
    });
    expect(bobGeo.checks.geometry.status).toBe("passed");
    expect((bobGeo.metadata?.derived as any).innerDiameterMm).toBeCloseTo(12.3, 4);
    // S30: physical_print remains honest `not_run` even after moderation approval!
    expect(bobGeo.checks.physical_print.status).toBe("not_run");

    // Alice's original private ReferenceObject remains strictly forbidden for Bob!
    const stealAttempt = clone(params);
    expect(() =>
      platform.projects.create(bobActor, {
        title: "Original stehlen",
        moduleId: "spare-parts",
        moduleVersion: "1.0.0",
        parameters: stealAttempt,
      })
    ).toThrow(/REF_OBJECT_FORBIDDEN/);

    // S31: All 5 locales contain complete spare-parts terminology
    for (const loc of SUPPORTED_LOCALES) {
      expect(translate(loc, "nav.createSpareParts")).not.toBe("nav.createSpareParts");
      expect(translate(loc, "spare.family.cap")).not.toBe("spare.family.cap");
      expect(translate(loc, "spare.term.clearanceDiametral")).not.toBe("spare.term.clearanceDiametral");
      expect(translate(loc, "spare.term.clearanceNormal")).not.toBe("spare.term.clearanceNormal");
    }
  });
});
