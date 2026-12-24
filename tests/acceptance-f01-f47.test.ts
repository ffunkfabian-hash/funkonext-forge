import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  CORE_CONTRACT_VERSION,
  applyFitDeltaToFitDefinition,
  computeCylindricalTargetDiameterMm,
  computeInputDigest,
  formatLocalizedNumber,
  parseLocalizedLengthMm,
  translate,
  validateModuleManifest,
  type FitDefinition,
  type ModuleManifest,
} from "@funkonext/contracts";
import {
  DEFAULT_REFERENCE_COUPON_PARAMS,
  REFERENCE_COUPON_MODULE_ID,
  REFERENCE_COUPON_VERSION,
  validate3mf,
  validateBinaryStl,
} from "@funkonext/geometry";
import {
  ForgeDatabase,
  ForgePlatform,
  UnavailableMailTransport,
  UnavailableObjectStore,
  generateTotpCode,
  sanitizeInternalReturnTarget,
} from "@funkonext/core";
import { createApiApp } from "../apps/api/src/app.js";

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  return arr.map((c) => c.split(";")[0]!).join("; ");
}

async function setupUsers(platform: ForgePlatform) {
  const adminBoot = platform.identity.bootstrapInitialAdmin({
    email: "admin@funkonext.test",
    password: "AdminStrongPassword123!",
    displayName: "Admin Eins",
    bootstrapToken: "boot-secret",
    expectedBootstrapToken: "boot-secret",
  });
  const adminLogin = platform.identity.login({
    email: "admin@funkonext.test",
    password: "AdminStrongPassword123!",
    totpCode: generateTotpCode(adminBoot.totpSecret),
  });
  const adminActor = platform.identity.authenticateSession(adminLogin.sessionToken)!.actor;

  const regAlice = platform.identity.register({ email: "alice@funkonext.test", password: "AlicePassword123!", displayName: "Alice" });
  platform.identity.verifyEmail(regAlice.devVerificationToken!);
  const aliceLogin = platform.identity.login({ email: "alice@funkonext.test", password: "AlicePassword123!" });
  const aliceActor = platform.identity.authenticateSession(aliceLogin.sessionToken)!.actor;

  const regBob = platform.identity.register({ email: "bob@funkonext.test", password: "BobPassword123!", displayName: "Bob" });
  platform.identity.verifyEmail(regBob.devVerificationToken!);
  const bobLogin = platform.identity.login({ email: "bob@funkonext.test", password: "BobPassword123!" });
  const bobActor = platform.identity.authenticateSession(bobLogin.sessionToken)!.actor;

  const regMod1 = platform.identity.register({ email: "mod1@funkonext.test", password: "ModOnePassword123!", displayName: "Mod Eins" });
  platform.identity.verifyEmail(regMod1.devVerificationToken!);
  platform.admin.setUserRole(adminActor, { targetUserId: regMod1.userId, role: "moderator", reason: "Teamaufnahme" });
  const mod1Mfa = platform.identity.enrollMfa(regMod1.userId);
  const mod1Pre = platform.identity.login({ email: "mod1@funkonext.test", password: "ModOnePassword123!" });
  platform.identity.verifyAndActivateMfa(regMod1.userId, mod1Pre.sessionId, generateTotpCode(mod1Mfa.secret));
  const mod1Actor = platform.identity.authenticateSession(mod1Pre.sessionToken)!.actor;

  const regMod2 = platform.identity.register({ email: "mod2@funkonext.test", password: "ModTwoPassword123!", displayName: "Mod Zwei" });
  platform.identity.verifyEmail(regMod2.devVerificationToken!);
  platform.admin.setUserRole(adminActor, { targetUserId: regMod2.userId, role: "moderator", reason: "Zweiter Prüfer" });
  const mod2Mfa = platform.identity.enrollMfa(regMod2.userId);
  const mod2Pre = platform.identity.login({ email: "mod2@funkonext.test", password: "ModTwoPassword123!" });
  platform.identity.verifyAndActivateMfa(regMod2.userId, mod2Pre.sessionId, generateTotpCode(mod2Mfa.secret));
  const mod2Actor = platform.identity.authenticateSession(mod2Pre.sessionToken)!.actor;

  return { adminBoot, adminActor, adminLogin, aliceActor, aliceLogin, bobActor, bobLogin, mod1Actor, mod1Mfa, mod2Actor };
}

describe("Funkonext Forge Fundament — Verbindliche Abnahmeszenarien F01–F47", () => {
  it("F01–F07: Isolierung, Gast-Projektion, Schutzgrenzen, Rückkehrziel, kein pauschaler Admin-Zugriff & sofortiger Rollenentzug", async () => {
    const { app, platform } = createApiApp();
    const { adminActor, aliceActor, bobActor, mod1Actor } = await setupUsers(platform);

    // F02: Public guest projection has no editable recipe/mesh/private fields
    const pubList = await app.inject({ method: "GET", url: "/api/v1/public/collections" });
    expect(pubList.statusCode).toBe(200);
    const pubJson = pubList.json();
    expect(pubJson.items.length).toBeGreaterThanOrEqual(1);
    expect(pubJson.items[0].recipe_snapshot_json).toBeUndefined();
    expect(pubJson.items[0].parameters).toBeUndefined();

    // F03: Guest calling protected project/export/community endpoints is rejected (401)
    expect((await app.inject({ method: "GET", url: "/api/v1/projects" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/v1/community/posts" })).statusCode).toBe(401);

    // F04: Safe internal return target blocks open redirects & opens public template as private copy after register/verify
    expect(sanitizeInternalReturnTarget("https://evil.example/phish")).toBeNull();
    expect(sanitizeInternalReturnTarget("//evil.example")).toBeNull();
    for (const path of ["/collections/referenz-pruefkoerper-50x26", "/collections/a?anpassen=1", "/schrank", "/schrank?projekt=p-1", "/paracord?modus=frei"]) {
      expect(sanitizeInternalReturnTarget(path)).toBe(path);
    }

    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: "newbie@funkonext.test", password: "NewbiePassword123!", displayName: "Neuling", role: "admin" }, // F05 role manipulation attempt
    });
    expect(reg.statusCode).toBe(201);
    const regBody = reg.json();
    expect(regBody.accountState).toBe("pending_verification");

    // Unverified user cannot create projects yet
    const preLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "newbie@funkonext.test", password: "NewbiePassword123!" },
    });
    const preCookie = extractCookie(preLogin.headers["set-cookie"]);
    const preCsrf = preLogin.json().csrfToken;
    expect(preLogin.json().user.role).toBe("user"); // F05: client role="admin" strictly ignored
    const blockedCreate = await app.inject({
      method: "POST",
      url: "/api/v1/projects/from-public/referenz-pruefkoerper-50x26",
      headers: { cookie: preCookie, "x-csrf-token": preCsrf },
    });
    expect(blockedCreate.statusCode).toBe(403);

    // Verify email -> now copying public template into own private workspace succeeds!
    await app.inject({ method: "POST", url: "/api/v1/auth/verify-email", payload: { token: regBody.devVerificationToken } });
    const okCopy = await app.inject({
      method: "POST",
      url: "/api/v1/projects/from-public/referenz-pruefkoerper-50x26",
      headers: { cookie: preCookie, "x-csrf-token": preCsrf },
    });
    expect(okCopy.statusCode).toBe(201);

    // F06: Neither Bob, Moderator, nor Admin can open Alice's private project without explicit share
    const aliceProj = platform.projects.create(aliceActor, { title: "Alices Geheimprojekt", moduleId: REFERENCE_COUPON_MODULE_ID });
    expect(() => platform.projects.getProject(bobActor, aliceProj.projectId)).toThrow(/CORE\.FORBIDDEN_OWNERSHIP/);
    expect(() => platform.projects.getProject(mod1Actor, aliceProj.projectId)).toThrow(/CORE\.FORBIDDEN_OWNERSHIP/);
    expect(() => platform.projects.getProject(adminActor, aliceProj.projectId)).toThrow(/CORE\.FORBIDDEN_OWNERSHIP/);

    // F07: Immediate role revocation blocks further team access even on existing actor/session
    expect(platform.moderation.listQueue(mod1Actor)).toBeInstanceOf(Array);
    platform.admin.setUserRole(adminActor, { targetUserId: mod1Actor.userId!, role: "user", reason: "Rechteentzug" });
    expect(() => platform.moderation.listQueue(mod1Actor)).toThrow(/CORE\.FORBIDDEN_ROLE/);

    await app.close();
    platform.close();
  });

  it("F08–F10: Verifikation, Passwort-Reset ohne MFA-Entfernung, Letzter-Admin-Schutz & Modul-Konformität", async () => {
    const platform = new ForgePlatform();
    const { adminBoot, adminActor, mod1Actor, mod1Mfa } = await setupUsers(platform);

    // F08: Password reset preserves MFA, single-use recovery code works once and fails on reuse
    const resetReq = platform.identity.requestPasswordReset("mod1@funkonext.test");
    platform.identity.confirmPasswordReset(resetReq.devResetToken!, "BrandNewModPass123!");
    expect(() => platform.identity.confirmPasswordReset(resetReq.devResetToken!, "AnotherPass123!")).toThrow(/CORE\.TOKEN_USED/);
    const recCode = mod1Mfa.recoveryCodes[0]!;
    const loginWithRecovery = platform.identity.login({
      email: "mod1@funkonext.test",
      password: "BrandNewModPass123!",
      recoveryCode: recCode,
    });
    expect(loginWithRecovery.user.mfaEnabled).toBe(true);
    expect(loginWithRecovery.user.mfaVerified).toBe(true);
    expect(() =>
      platform.identity.login({ email: "mod1@funkonext.test", password: "BrandNewModPass123!", recoveryCode: recCode })
    ).toThrow(/CORE\.MFA_INVALID_CODE/);

    // F09: Last usable admin cannot be demoted, suspended, or deleted
    expect(() =>
      platform.admin.setUserRole(adminActor, { targetUserId: adminBoot.userId, role: "user", reason: "Versehen" })
    ).toThrow(/CORE\.LAST_ADMIN_PROTECTED/);
    expect(() => platform.admin.setAccountState(adminActor, adminBoot.userId, "suspended", "Versehen")).toThrow(
      /CORE\.LAST_ADMIN_PROTECTED/
    );
    expect(() => platform.identity.requestAccountDeletion(adminBoot.userId)).toThrow(/CORE\.LAST_ADMIN_PROTECTED/);

    // F10 & F46: Conformance check on internal reference module + manifest schema fixtures for future labels/spare-parts
    const conf = await platform.registry.runConformanceCheck(REFERENCE_COUPON_MODULE_ID, REFERENCE_COUPON_VERSION);
    expect(conf.passed).toBe(true);

    const labelsFixture: ModuleManifest = {
      moduleId: "labels",
      moduleVersion: "1.0.0",
      compatibleCoreRange: ">=1.0.0 <2.0.0",
      schemaVersion: "1.0.0",
      parameterSchemaRef: "internal://schemas/labels-parameters.json",
      editorEntry: "internal://modules/labels/editor",
      validateEntry: "internal://modules/labels/validate",
      buildEntry: "internal://modules/labels/build",
      templateProvider: "internal://modules/labels/templates",
      moderationChecklistRef: "internal://checklists/labels",
      supportedExports: ["stl", "3mf", "forge-project-json"],
    };
    const spareFixture: ModuleManifest = {
      ...labelsFixture,
      moduleId: "spare-parts",
      parameterSchemaRef: "internal://schemas/spare-parts-parameters.json",
      editorEntry: "internal://modules/spare-parts/editor",
      validateEntry: "internal://modules/spare-parts/validate",
      buildEntry: "internal://modules/spare-parts/build",
      templateProvider: "internal://modules/spare-parts/templates",
      moderationChecklistRef: "internal://checklists/spare-parts",
    };
    expect(validateModuleManifest(labelsFixture).valid).toBe(true);
    expect(validateModuleManifest(spareFixture).valid).toBe(true);
    // Reject arbitrary external JS URL in manifest (Section 6)
    expect(validateModuleManifest({ ...labelsFixture, buildEntry: "https://evil.example/code.js" }).valid).toBe(false);

    platform.close();
  });

  it("F11–F15: Dezimalkomma, Einheiten, Vorschau=Export, Referenzkörper, Abbruch & Geometriefehler", async () => {
    const platform = new ForgePlatform();
    const { aliceActor } = await setupUsers(platform);

    // F11: German decimal comma, empty vs 0, reject unit strings & silent clamping
    expect(parseLocalizedLengthMm("12,35", "/lengthMm", { required: true, min: 10, max: 100 }).value).toBe(12.35);
    expect(parseLocalizedLengthMm("", "/optionalMm", { required: false }).value).toBeNull();
    expect(parseLocalizedLengthMm("0", "/zeroMm", { required: true, min: 0, max: 10 }).value).toBe(0);
    expect(parseLocalizedLengthMm("12 mm", "/lengthMm").ok).toBe(false);
    expect(parseLocalizedLengthMm("999", "/lengthMm", { min: 10, max: 100 }).issue?.code).toBe("CORE.NUMBER_ABOVE_MAX");
    expect(formatLocalizedNumber(12.5, "de")).toBe("12,5");
    expect(formatLocalizedNumber(12.5, "en")).toBe("12.5");

    // F12 & F13: Preview & Export have identical dimensions and valid manifold solids with inner contours ("AÖB 01")
    const proj = platform.projects.create(aliceActor, { title: "Prüfkörper", moduleId: REFERENCE_COUPON_MODULE_ID });
    const prev = await platform.geometry.execute({
      revisionId: proj.revisionId,
      purpose: "preview",
      moduleId: REFERENCE_COUPON_MODULE_ID,
      moduleVersion: REFERENCE_COUPON_VERSION,
      qualityProfile: "preview",
      parameters: DEFAULT_REFERENCE_COUPON_PARAMS as unknown as Record<string, unknown>,
    });
    const exp = await platform.geometry.execute({
      revisionId: proj.revisionId,
      purpose: "export",
      moduleId: REFERENCE_COUPON_MODULE_ID,
      moduleVersion: REFERENCE_COUPON_VERSION,
      qualityProfile: "export",
      parameters: DEFAULT_REFERENCE_COUPON_PARAMS as unknown as Record<string, unknown>,
    });
    expect(prev.dimensionsMm).toEqual(exp.dimensionsMm);
    expect(exp.checks.geometry.status).toBe("passed");
    expect(exp.checks.physical_print.status).toBe("not_run"); // Preview never fakes physical print!

    // F14: AbortSignal cleanly discards superseded geometry request
    const ac = new AbortController();
    ac.abort();
    await expect(
      platform.geometry.execute(
        {
          purpose: "preview",
          moduleId: REFERENCE_COUPON_MODULE_ID,
          moduleVersion: REFERENCE_COUPON_VERSION,
          qualityProfile: "preview",
          parameters: DEFAULT_REFERENCE_COUPON_PARAMS as unknown as Record<string, unknown>,
        },
        ac.signal
      )
    ).rejects.toThrow(/CORE\.GEOMETRY_ABORTED/);

    // F15: Geometry wall-too-thin produces structured blocker and no fake export
    const badGeo = await platform.geometry.execute({
      purpose: "validation",
      moduleId: REFERENCE_COUPON_MODULE_ID,
      moduleVersion: REFERENCE_COUPON_VERSION,
      qualityProfile: "preview",
      parameters: { ...DEFAULT_REFERENCE_COUPON_PARAMS, widthMm: 10, holeDiameterMm: 9.5 },
    });
    expect(badGeo.checks.geometry.status).toBe("failed");
    expect(badGeo.issues[0]?.code).toBe("CORE.WALL_TOO_THIN");

    platform.close();
  });

  it("F16–F26: CAS-Konflikt, Revision-Restore, Frozen-Dependencies, Portabler Export/Import, STL/3MF, Engine-Fehlend, Idempotenz & Serie", async () => {
    const platform = new ForgePlatform();
    const { aliceActor, bobActor } = await setupUsers(platform);

    const style = platform.styles.create(aliceActor, { name: "Werkstatt Warm", tokens: { primary: "#2A3B4C" } });
    const asset = platform.assets.upload(aliceActor, {
      bytes: strToU8('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'),
      originalFilename: "logo.svg",
      declaredMediaType: "image/svg+xml",
    });

    const proj = platform.projects.create(aliceActor, {
      title: "Werkstatt-Schild",
      moduleId: REFERENCE_COUPON_MODULE_ID,
      stylePresetRevisionId: style.revisionId,
      assetRefs: [{ assetId: asset.assetId, sha256: asset.sha256, mediaType: asset.mediaType }],
    });

    // F16: Two tabs saving against revisionCounter 1 -> second gets 409 CORE.REVISION_CONFLICT with both states preserved
    const tab1 = platform.projects.saveRevision(aliceActor, proj.projectId, {
      expectedRevisionCounter: 1,
      parameters: { ...DEFAULT_REFERENCE_COUPON_PARAMS, lengthMm: 60 },
      milestoneLabel: "Tab 1",
    });
    expect(tab1.revisionCounter).toBe(2);
    expect(() =>
      platform.projects.saveRevision(aliceActor, proj.projectId, {
        expectedRevisionCounter: 1,
        parameters: { ...DEFAULT_REFERENCE_COUPON_PARAMS, lengthMm: 75 },
      })
    ).toThrow(/CORE\.REVISION_CONFLICT/);

    // F19: Restoring revision 1 creates NEW revision #3 without overwriting history
    const restored = platform.projects.restoreRevision(aliceActor, proj.projectId, proj.revisionId);
    expect(restored.revisionCounter).toBe(3);
    const fullProj = platform.projects.getProject(aliceActor, proj.projectId);
    expect(fullProj.revisions.length).toBe(3);
    expect(fullProj.revisions[0]!.parameters.lengthMm).toBe(50);

    // F20: Updating style preset does NOT mutate frozen snapshot of existing revision
    platform.styles.update(aliceActor, style.stylePresetId, { primary: "#FF0000" });
    const rev1 = platform.projects.getRevisionRow(proj.projectId, proj.revisionId);
    expect((rev1.dependencyManifest.stylePresetSnapshot as any).tokens.primary).toBe("#2A3B4C");

    // F21 & F22: Portable ProjectTransferPackage roundtrip into a completely fresh platform instance + reject unknown schema
    const pkg = platform.projects.exportTransferPackage(aliceActor, proj.projectId, proj.revisionId);
    expect(pkg.completeness).toBe("complete");
    expect(pkg.assets.length).toBe(1);

    const freshPlatform = new ForgePlatform();
    const freshUsers = await setupUsers(freshPlatform);
    const imported = freshPlatform.projects.importTransferPackage(freshUsers.bobActor, pkg);
    const importedProj = freshPlatform.projects.getProject(freshUsers.bobActor, imported.projectId);
    expect(importedProj.ownerId).toBe(freshUsers.bobActor.userId); // Ownership remapped cleanly!
    expect(importedProj.revisions[0]!.parameters.lengthMm).toBe(50);
    expect(importedProj.revisions[0]!.assetRefs[0]!.assetId).not.toBe(asset.assetId); // Brand-new private asset ID!

    // F22: Unknown format/schema version or manipulated hash is rejected cleanly
    expect(() => freshPlatform.projects.importTransferPackage(freshUsers.bobActor, { ...pkg, formatVersion: "9.9.9" })).toThrow(
      /CORE\.IMPORT_SCHEMA_INVALID/
    );
    expect(() =>
      freshPlatform.projects.importTransferPackage(freshUsers.bobActor, {
        ...pkg,
        assets: [{ ...pkg.assets[0]!, data: Buffer.from("tampered").toString("base64") }],
      })
    ).toThrow(/CORE\.IMPORT_HASH_MISMATCH/);

    // F23 & F25: Real binary STL & real 3MF Core Spec 1.2.3 + idempotency + hardware_reference excluded
    const job3mfA = await platform.exports.createAndRunExport(aliceActor, {
      projectId: proj.projectId,
      format: "3mf",
      idempotencyKey: "idem-3mf-1",
    });
    const job3mfB = await platform.exports.createAndRunExport(aliceActor, {
      projectId: proj.projectId,
      format: "3mf",
      idempotencyKey: "idem-3mf-1",
    });
    expect(job3mfA.jobId).toBe(job3mfB.jobId); // Idempotency!
    const dl3mf = platform.exports.downloadExport(aliceActor, job3mfA.jobId);
    const rep3mf = validate3mf(dl3mf.bytes);
    expect(rep3mf.valid).toBe(true);
    expect(rep3mf.unit).toBe("millimeter");
    expect(rep3mf.objectNames).toEqual(["coupon-body", "coupon-label"]);
    expect(rep3mf.objectNames).not.toContain("ref-test-pin");

    const jobStl = await platform.exports.createAndRunExport(aliceActor, { projectId: proj.projectId, format: "stl" });
    const dlStl = platform.exports.downloadExport(aliceActor, jobStl.jobId);
    const repStl = validateBinaryStl(dlStl.bytes);
    expect(repStl.valid).toBe(true);
    expect(repStl.boundsMm.size).toEqual([50, 26, 5.8]);
    // Expired export artifact reports expiration cleanly while keeping job history
    expect(() => platform.exports.downloadExport(aliceActor, jobStl.jobId, new Date(Date.now() + 30 * 24 * 3600_000))).toThrow(
      /CORE\.EXPORT_EXPIRED/
    );

    // F24: Old unavailable engine version refuses silent recalculation with newer engine
    platform.db.db.prepare("UPDATE project_revisions SET module_version = '0.9.0' WHERE revision_id = ?").run(proj.revisionId);
    await expect(
      platform.exports.createAndRunExport(aliceActor, { projectId: proj.projectId, revisionId: proj.revisionId, format: "stl" })
    ).rejects.toThrow(/CORE\.ENGINE_UNAVAILABLE/);

    // F26: Batch with 1 failing variant isolates error and delivers valid variants + manifest
    const batch = await platform.batches.runBatch(aliceActor, {
      projectId: proj.projectId,
      baseRevisionId: restored.revisionId,
      title: "Werkstattserie",
      format: "3mf",
      variants: [
        { itemId: "ok-1", filename: "schild-01.3mf", parameterOverrides: { labelText: "LAGER 1" } },
        { itemId: "bad-2", filename: "schild-02.3mf", parameterOverrides: { widthMm: 10, holeDiameterMm: 9.6 } },
        { itemId: "ok-3", filename: "schild-03.3mf", parameterOverrides: { labelText: "LAGER 3" } },
      ],
    });
    expect(batch.status).toBe("succeeded");
    expect(batch.succeededCount).toBe(2);
    expect(batch.failedCount).toBe(1);
    expect(batch.items.find((i) => i.itemId === "bad-2")?.status).toBe("failed");

    freshPlatform.close();
    platform.close();
  });

  it("F27–F29: Referenzobjekt-Revision, radial/diametral Faktor 2, Material-Konflikt & Passproben-Übertragbarkeit", async () => {
    const platform = new ForgePlatform();
    const { aliceActor } = await setupUsers(platform);

    // F27: Reference object update creates new revision & lists dependent projects without mutating them
    const refObj = platform.referenceObjects.create(aliceActor, {
      name: "Metallstab 12 mm",
      description: "Privatfoto vom Wohnzimmerstuhl",
      measurementSchemaId: "cylindrical_rod_v1",
      measuredValues: { outerDiameterMm: 12.0 },
      measurementMethod: "Messschieber",
      uncertaintyMm: 0.05,
    });
    const proj = platform.projects.create(aliceActor, {
      title: "Stabkappe Test",
      moduleId: REFERENCE_COUPON_MODULE_ID,
      referenceObjectRevisionIds: [refObj.revisionId],
    });
    const refRev2 = platform.referenceObjects.createRevision(aliceActor, refObj.referenceObjectId, {
      measuredValues: { outerDiameterMm: 12.2 },
      measurementMethod: "Messschieber",
    });
    expect(refRev2.dependentProjects.length).toBe(1);
    expect(platform.projects.getRevisionRow(proj.projectId, proj.revisionId).referenceObjectRevisionIds).toEqual([refObj.revisionId]);

    // F28: Diametral vs radial clearance factor-2 equivalence (Section 12)
    const diamFit: FitDefinition = {
      kind: "cylindrical",
      matingRole: "female",
      clearance: { basis: "diametral", valueMm: 0.3 },
      axialClearanceMm: 0.2,
    };
    const radFit: FitDefinition = {
      kind: "cylindrical",
      matingRole: "female",
      clearance: { basis: "radial", valueMm: 0.15 },
      axialClearanceMm: 0.2,
    };
    expect(computeCylindricalTargetDiameterMm(12.0, diamFit).targetDiameterMm).toBe(12.3);
    expect(computeCylindricalTargetDiameterMm(12.0, radFit).targetDiameterMm).toBe(12.3);
    // Male plug subtracts clearance
    expect(
      computeCylindricalTargetDiameterMm(12.0, {
        kind: "cylindrical",
        matingRole: "male",
        clearance: { basis: "diametral", valueMm: 0.3 },
        axialClearanceMm: 0.2,
      }).targetDiameterMm
    ).toBe(11.7);

    // Mismatched delta basis rejected unless explicitly converted
    expect(() =>
      applyFitDeltaToFitDefinition(diamFit, {
        parameterPath: "/parameters/holeFit/clearance/valueMm",
        quantity: "clearance",
        basis: "radial",
        valueMm: 0.05,
      })
    ).toThrow(/CORE\.FIT_BASIS_MISMATCH/);

    // F29: Print profile & material validation + transferability check after profile change
    const profiles = platform.printProfiles.listAvailable(aliceActor);
    const p1 = profiles[0]!;
    const p2 = profiles[1]!;
    // Conflicting materialProfileRevisionId rejected!
    await expect(
      platform.fitTests.create(aliceActor, {
        projectId: proj.projectId,
        featureId: "holeFit",
        referenceObjectRevisionId: refObj.revisionId,
        printProfileRevisionId: String(p1.currentRevisionId),
        materialProfileRevisionId: "wrong-material-override",
        fitDefinition: diamFit,
        variants: [
          {
            id: "v1",
            label: "+0,10 mm",
            delta: { parameterPath: "/parameters/holeFit/clearance/valueMm", quantity: "clearance", basis: "diametral", valueMm: 0.1 },
          },
        ],
      })
    ).rejects.toThrow(/CORE\.MATERIAL_OVERRIDE_CONFLICT/);

    const ft = await platform.fitTests.create(aliceActor, {
      projectId: proj.projectId,
      featureId: "holeFit",
      referenceObjectRevisionId: refObj.revisionId,
      printProfileRevisionId: String(p1.currentRevisionId),
      materialProfileRevisionId: String(p1.materialProfileRevisionId),
      fitDefinition: diamFit,
      variants: [
        {
          id: "v1",
          label: "+0,10 mm",
          delta: { parameterPath: "/parameters/holeFit/clearance/valueMm", quantity: "clearance", basis: "diametral", valueMm: 0.1 },
        },
      ],
    });
    platform.fitTests.recordPrintedResult(aliceActor, ft.fitTestId, {
      selectedVariantId: "v1",
      resultStatus: "passed",
      resultNotes: "Sitzt sauber auf dem Stab.",
    });
    const applied = platform.fitTests.applyVariantAsNewRevision(aliceActor, ft.fitTestId, "v1");
    expect(applied.effectiveValueMm).toBe(0.4);
    expect(applied.revisionCounter).toBe(2);

    const transferAfterProfileChange = platform.fitTests.checkTransferability(ft.fitTestId, {
      printProfileRevisionId: String(p2.currentRevisionId),
    });
    expect(transferAfterProfileChange.transferable).toBe(false);
    expect(transferAfterProfileChange.status).toBe("needs_recheck");

    platform.close();
  });

  it("F30–F39 & F47: Einreichungs-Snapshot, Rückzug, Moderations-Konflikt, Selbstmoderation, getrennte Notizen, 24h-Cap, Support-Share & Privacy-Remix", async () => {
    const platform = new ForgePlatform();
    const { adminActor, aliceActor, bobActor, mod1Actor, mod2Actor } = await setupUsers(platform);

    // Private reference object with private description that must NEVER leak into community or remix (F47)
    const refObj = platform.referenceObjects.create(aliceActor, {
      name: "Privatobjekt Wohnzimmertisch",
      description: "GEHEIME PRIVATNOTIZ UND ADRESSE",
      measurementSchemaId: "cylindrical_rod_v1",
      measuredValues: { outerDiameterMm: 12.0 },
      measurementMethod: "Messschieber",
      uncertaintyMm: 0.05,
    });
    const proj = platform.projects.create(aliceActor, {
      title: "Community-Referenz",
      moduleId: REFERENCE_COUPON_MODULE_ID,
      referenceObjectRevisionIds: [refObj.revisionId],
    });

    // F30: Submit immutable snapshot, then edit project privately -> snapshot unchanged
    const sub = platform.community.submitProject(aliceActor, {
      projectId: proj.projectId,
      title: "Saubere Referenzvorlage",
      description: "Getestete Geometrie",
      category: "werkstatt",
      license: "CC-BY-4.0",
    });
    platform.projects.saveRevision(aliceActor, proj.projectId, {
      expectedRevisionCounter: 1,
      parameters: { ...DEFAULT_REFERENCE_COUPON_PARAMS, lengthMm: 120 },
    });
    const subRow = platform.db.db.prepare("SELECT snapshot_json FROM community_submissions WHERE id = ?").get(sub.submissionId) as {
      snapshot_json: string;
    };
    expect(JSON.parse(subRow.snapshot_json).parameters.lengthMm).toBe(50);
    expect(subRow.snapshot_json).not.toContain("GEHEIME PRIVATNOTIZ");
    expect(subRow.snapshot_json).not.toContain(refObj.referenceObjectId);

    // F34: Self-moderation blocked even for moderator/admin
    const modOwnProj = platform.projects.create(mod1Actor, { title: "Mod Eigener Entwurf", moduleId: REFERENCE_COUPON_MODULE_ID });
    const modOwnSub = platform.community.submitProject(mod1Actor, {
      projectId: modOwnProj.projectId,
      title: "Mod Beitrag",
      description: "Test",
      category: "werkstatt",
      license: "CC-BY-4.0",
    });
    expect(() =>
      platform.moderation.decideSubmission(mod1Actor, modOwnSub.caseId, {
        expectedVersionCounter: 1,
        action: "approve",
        authorMessage: "OK",
      })
    ).toThrow(/CORE\.SELF_MODERATION_FORBIDDEN/);

    // F32: Withdrawing a submission blocks subsequent approval
    platform.community.withdrawSubmission(mod1Actor, modOwnSub.submissionId);
    expect(() =>
      platform.moderation.decideSubmission(mod2Actor, modOwnSub.caseId, {
        expectedVersionCounter: 1,
        action: "approve",
        authorMessage: "Zu spät",
      })
    ).toThrow(/CORE\.SUBMISSION_WITHDRAWN/);

    // F33, F35 & F38: Conflict detection + internalNote hidden from author + recommendation != public guest catalog
    const decided = platform.moderation.decideSubmission(mod1Actor, sub.caseId, {
      expectedVersionCounter: 1,
      action: "approve",
      authorMessage: "Willkommen in der Community!",
      internalNote: "INTERNE MOD-NOTIZ GEHEIM",
      recommendPublicCatalog: true,
    });
    expect(decided.postId).toBeTruthy();
    // Second moderator with stale expectedVersionCounter=1 hits conflict!
    expect(() =>
      platform.moderation.decideSubmission(mod2Actor, sub.caseId, {
        expectedVersionCounter: 1,
        action: "reject",
        authorMessage: "Abgelehnt",
      })
    ).toThrow(/CORE\.MODERATION_CONFLICT/);

    // F35: Author notification & visible decision NEVER expose internalNote
    const authorNotifs = platform.notifications.listOwn(aliceActor) as Array<{ body: string }>;
    expect(authorNotifs.some((n) => n.body.includes("Willkommen"))).toBe(true);
    expect(authorNotifs.some((n) => n.body.includes("INTERNE MOD-NOTIZ"))).toBe(false);
    const authorDec = platform.moderation.getAuthorVisibleDecision(decided.decisionId) as Record<string, unknown>;
    expect(authorDec.internal_note).toBeUndefined();

    // F38: Moderator recommendation did NOT publish to public guest catalog!
    expect(platform.catalog.listPublicCollections().some((c) => c.title === "Saubere Referenzvorlage")).toBe(false);

    // F47: Bob remixes Alice's post -> gets reproducible measurement snapshot, zero access to Alice's private ref object
    const remix = platform.community.remixPost(bobActor, decided.postId!);
    expect(remix.remixedRefRevisionIds.length).toBe(1);
    const bobObjects = platform.referenceObjects.listOwn(bobActor);
    expect(bobObjects[0]!.measuredValues.outerDiameterMm).toBe(12.0);
    expect(JSON.stringify(bobObjects)).not.toContain("GEHEIME PRIVATNOTIZ");

    // F34 Appeal conflict: original decider (mod1) cannot decide appeal; independent mod2 can
    const appeal = platform.moderation.fileAppeal(aliceActor, decided.decisionId, "Bitte prüfen");
    expect(() =>
      platform.moderation.decideAppeal(mod1Actor, appeal.appealId, { outcome: "upheld", decisionNote: "Selbst geprüft" })
    ).toThrow(/CORE\.APPEAL_CONFLICT_OF_INTEREST/);
    expect(
      platform.moderation.decideAppeal(mod2Actor, appeal.appealId, { outcome: "upheld", decisionNote: "Unabhängig bestätigt" }).outcome
    ).toBe("upheld");

    // F36 & F37: 24h moderator cap across chained restrictions + timestamp expiry independent of cron + private workspace untouched
    const t0 = new Date("2026-12-15T10:00:00.000Z");
    platform.moderation.issueRestriction(mod1Actor, {
      targetUserId: bobActor.userId!,
      caseKey: "case-spam-42",
      scopes: ["community_comment"],
      durationHours: 16,
      reason: "Erste Verwarnung",
      startsAt: t0,
    });
    // Chaining another 12h (total span 28h > 24h) by another moderator is BLOCKED!
    expect(() =>
      platform.moderation.issueRestriction(mod2Actor, {
        targetUserId: bobActor.userId!,
        caseKey: "case-spam-42",
        scopes: ["community_comment"],
        durationHours: 12,
        reason: "Verlängerung",
        startsAt: new Date("2026-12-16T02:00:00.000Z"),
      })
    ).toThrow(/CORE\.RESTRICTION_CAP_EXCEEDED/);
    // During active restriction: comments blocked, private projects STILL allowed!
    expect(platform.policy.authorize(bobActor, "community.comment", { restrictionScope: "community_comment", now: new Date("2026-12-15T15:00:00.000Z") }).allowed).toBe(false);
    expect(platform.policy.authorize(bobActor, "project.write.own", { now: new Date("2026-12-15T15:00:00.000Z") }).allowed).toBe(true);
    // After expiry timestamp: automatically lifted even without any background expiry job!
    expect(platform.policy.authorize(bobActor, "community.comment", { restrictionScope: "community_comment", now: new Date("2026-12-16T03:00:00.000Z") }).allowed).toBe(true);

    // F39: Support ticket scoped project share grants temporary read to admin, revocation removes it immediately
    const ticket = platform.support.createTicket(aliceActor, {
      category: "geometry",
      subject: "Hilfe bei Projekt",
      body: "Bitte Revision 1 ansehen",
      shareProjectId: proj.projectId,
      shareRevisionId: proj.revisionId,
    });
    expect(platform.projects.getProject(adminActor, proj.projectId, { revisionId: proj.revisionId }).id).toBe(proj.projectId);
    platform.projects.revokeShare(aliceActor, ticket.projectShareId!);
    expect(() => platform.projects.getProject(adminActor, proj.projectId, { revisionId: proj.revisionId })).toThrow(
      /CORE\.FORBIDDEN_OWNERSHIP/
    );

    platform.close();
  });

  it("F40–F45: Cache-Schutz, SVG/ZIP-Sicherheit, 5 Sprachen, DSGVO-Export, Backup/Restore & fehlende Mail/Storage-Dienste", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "fnx-forge-test-"));
    try {
      const dbFile = path.join(tmpDir, "forge.sqlite");
      const backupFile = path.join(tmpDir, "backup.sqlite");
      const { app, platform } = createApiApp({ dbPath: dbFile, storageDir: path.join(tmpDir, "store") });
      const { aliceActor, aliceLogin } = await setupUsers(platform);

      // F40: Private API responses always emit Cache-Control: private, no-store
      const meRes = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { cookie: `fnx_session=${aliceLogin.sessionToken}` },
      });
      expect(meRes.headers["cache-control"]).toContain("private");
      expect(meRes.headers["cache-control"]).toContain("no-store");

      // F41: Unsafe SVG (<script>, onload, external href) & Path-Traversal ZIP rejected
      expect(() =>
        platform.assets.upload(aliceActor, {
          bytes: strToU8('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>'),
          originalFilename: "evil.svg",
        })
      ).toThrow(/CORE\.ASSET_REJECTED/);

      const evilZip = zipSync({ "../escape.txt": strToU8("pwn") });
      expect(() =>
        platform.assets.upload(aliceActor, { bytes: evilZip, originalFilename: "evil.zip", declaredMediaType: "application/zip" })
      ).toThrow(/CORE\.ASSET_REJECTED/);

      // F42: All 5 locales provide non-empty UI labels
      for (const loc of ["de", "en", "fr", "es", "nl"] as const) {
        expect(translate(loc, "nav.home").length).toBeGreaterThan(0);
        expect(translate(loc, "nav.collections").length).toBeGreaterThan(0);
        expect(translate(loc, "collections.customize").length).toBeGreaterThan(0);
      }

      // F44: GDPR account data export + backup & restore verification preserving account state
      const gdpr = platform.accounts.exportOwnData(aliceActor);
      expect((gdpr.user as any).email).toBe("alice@funkonext.test");
      platform.identity.requestAccountDeletion(aliceActor.userId!);
      platform.db.backupTo(backupFile);
      expect(existsSync(backupFile)).toBe(true);
      await app.close();
      platform.close();

      const restoredDb = ForgeDatabase.restoreFrom(backupFile, path.join(tmpDir, "restored.sqlite"));
      const restoredAlice = restoredDb.db
        .prepare("SELECT account_state FROM users WHERE email = ?")
        .get("alice@funkonext.test") as { account_state: string };
      expect(restoredAlice.account_state).toBe("deletion_pending");
      restoredDb.close();

      // F45: Unavailable mail & storage report truthful failures (never fake success)
      const brokenPlatform = new ForgePlatform({
        objectStore: new UnavailableObjectStore(),
        mailTransport: new UnavailableMailTransport(),
      });
      const brokenReg = brokenPlatform.identity.register({
        email: "failmail@funkonext.test",
        password: "FailMailPassword123!",
        displayName: "Fail",
      });
      expect(brokenReg.mailDeliveryStatus).toBe("failed");
      expect(brokenReg.mailError).toContain("Kein produktiver E-Mail-Versand");
      brokenPlatform.close();
    } finally {
      try {
        rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {}
    }
  });
});
