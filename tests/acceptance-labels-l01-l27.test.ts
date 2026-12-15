import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPPORTED_LOCALES, translate } from "@funkonext/contracts";
import { ForgePlatform, generateTotpCode } from "@funkonext/core";
import { parseSafeSvgGeometry } from "@funkonext/geometry";
import {
  CURATED_LABEL_TEMPLATES,
  LABELS_MODERATION_CHECKLIST,
  computeCountersinkDepthMm,
  previewLabelsCsvBatch,
  registerLabelsModule,
  runLabelsCsvBatch,
  validateLabelsParameters,
  type LabelParameters,
} from "@funkonext/module-labels";
import { createApiApp } from "../apps/api/src/app.js";

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function makeTempEnv() {
  const dir = mkdtempSync(join(tmpdir(), "fnx-labels-acc-"));
  return {
    dir,
    dbPath: join(dir, "forge.sqlite"),
    storageDir: join(dir, "store"),
  };
}

const VALID_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><g transform="translate(2,2)"><rect x="2" y="2" width="32" height="32"/><circle cx="18" cy="18" r="8"/></g></svg>`;
const VALID_SHIELD_OUTLINE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><path d="M10 0 L90 0 L100 30 L90 60 L10 60 L0 30 Z"/></svg>`;
const DISCONNECTED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><rect x="0" y="0" width="20" height="20"/><rect x="70" y="0" width="20" height="20"/></svg>`;

describe("Masterprompt 02 — Beschriftungen & Schilder (Abnahme L01–L27)", () => {
  const env = makeTempEnv();
  let platform: ForgePlatform;
  let api: ReturnType<typeof createApiApp>;

  let aliceActor: any;
  let bobActor: any;
  let modActor: any;
  let adminActor: any;

  let aliceCookie = "";
  let aliceCsrf = "";
  let bobCookie = "";
  let bobCsrf = "";
  let modCookie = "";

  beforeAll(async () => {
    process.env.FORGE_ADMIN_BOOTSTRAP_TOKEN = "labels-bootstrap-secret-2026";
    api = createApiApp({ dbPath: env.dbPath, storageDir: env.storageDir });
    platform = api.platform;

    // Create Admin + MFA
    const boot = platform.identity.bootstrapInitialAdmin({
      email: "admin-lbl@funkonext.test",
      password: "AdminStrongPassword!2026",
      displayName: "Admin Labels",
      bootstrapToken: "labels-bootstrap-secret-2026",
      expectedBootstrapToken: "labels-bootstrap-secret-2026",
    });
    const adminLogin1 = platform.identity.login({ email: "admin-lbl@funkonext.test", password: "AdminStrongPassword!2026" });
    const adminMfa = platform.identity.enrollMfa(boot.userId);
    platform.identity.verifyAndActivateMfa(boot.userId, adminLogin1.sessionId, generateTotpCode(adminMfa.secret));
    const adminLogin2 = platform.identity.login({
      email: "admin-lbl@funkonext.test",
      password: "AdminStrongPassword!2026",
      totpCode: generateTotpCode(adminMfa.secret),
    });
    adminActor = platform.identity.authenticateSession(adminLogin2.sessionToken)!.actor;

    // Create Alice, Bob, Moderator
    const mkUser = async (email: string, name: string) => {
      const reg = platform.identity.register({ email, password: "UserStrongPassword!2026", displayName: name });
      platform.identity.verifyEmail(reg.devVerificationToken!);
      const loginRes = await api.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email, password: "UserStrongPassword!2026" },
      });
      const cookie = loginRes.headers["set-cookie"] as string;
      const body = loginRes.json();
      const sessionToken = cookie.split(";")[0]!.split("=")[1]!;
      const actor = platform.identity.authenticateSession(sessionToken)!.actor;
      return { userId: reg.userId, actor, cookie: cookie.split(";")[0]!, csrf: body.csrfToken as string };
    };

    const a = await mkUser("alice-lbl@funkonext.test", "Alice Labels");
    aliceActor = a.actor;
    aliceCookie = a.cookie;
    aliceCsrf = a.csrf;

    const b = await mkUser("bob-lbl@funkonext.test", "Bob Labels");
    bobActor = b.actor;
    bobCookie = b.cookie;
    bobCsrf = b.csrf;

    const mReg = platform.identity.register({
      email: "mod-lbl@funkonext.test",
      password: "ModStrongPassword!2026",
      displayName: "Mod Labels",
    });
    platform.identity.verifyEmail(mReg.devVerificationToken!);
    platform.admin.setUserRole(adminActor, { targetUserId: mReg.userId, role: "moderator", reason: "Labels-Moderation" });
    const mLogin1 = platform.identity.login({ email: "mod-lbl@funkonext.test", password: "ModStrongPassword!2026" });
    const mMfa = platform.identity.enrollMfa(mReg.userId);
    platform.identity.verifyAndActivateMfa(mReg.userId, mLogin1.sessionId, generateTotpCode(mMfa.secret));
    const mLoginRes = await api.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "mod-lbl@funkonext.test", password: "ModStrongPassword!2026", totpCode: generateTotpCode(mMfa.secret) },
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

  it("L01 & L09: Erhabenes Flaches Schild (80×28×2,4 + 0,6 mm) -> exakte 3,0 mm Gesamthöhe, 2 getrennte Körper, STL + 3MF-Export", async () => {
    const workshop = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    const proj = platform.projects.create(aliceActor, {
      title: "Werkstattschild L01",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      parameters: workshop as unknown as Record<string, unknown>,
    });

    const geo = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "export",
      parameters: workshop as unknown as Record<string, unknown>,
    });

    expect(geo.checks.geometry.status).toBe("passed");
    expect(geo.parts.map((p) => p.partId)).toEqual(["plate", "marking"]);
    expect(geo.parts[0]!.boundsMm.max[2]).toBeCloseTo(2.4, 2);
    expect(geo.parts[1]!.boundsMm.min[2]).toBeCloseTo(2.4, 2);
    expect(geo.parts[1]!.boundsMm.max[2]).toBeCloseTo(3.0, 2);
    expect(geo.dimensionsMm[2]).toBeCloseTo(3.0, 2);

    const stlJob = await platform.exports.createAndRunExport(aliceActor, { projectId: proj.projectId, format: "stl" });
    expect(stlJob.status).toBe("succeeded");
    const stlDl = platform.exports.downloadExport(aliceActor, stlJob.jobId);
    expect(stlDl.bytes.byteLength).toBeGreaterThan(1000);

    const threemfJob = await platform.exports.createAndRunExport(aliceActor, { projectId: proj.projectId, format: "3mf" });
    expect(threemfJob.status).toBe("succeeded");
    const mfDl = platform.exports.downloadExport(aliceActor, threemfJob.jobId);
    const entries = unzipSync(mfDl.bytes);
    const modelXml = strFromU8(entries["3D/3dmodel.model"]!);
    expect(modelXml).toContain('unit="millimeter"');
    expect(modelXml).toContain('name="plate"');
    expect(modelXml).toContain('name="marking"');
  });

  it("L02: Umlaute, Akzente, kombinierende Zeichen, Mehrzeiligkeit & wörtliche HTML-Zeichenkette ohne Ausführung", async () => {
    const params = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    params.mounting = { kind: "adhesive" };
    params.size = { widthMm: 140, heightMm: 46, thicknessMm: 2.4 };
    params.textBlocks[0]!.text = "ÄÖÜß e\u0301à\n<script>alert(1)</script>";
    params.textBlocks[0]!.fontSizeMm = 8;
    params.textBlocks[0]!.minFontSizeMm = 4;
    params.textBlocks[0]!.frame = { xMm: 0, yMm: 0, widthMm: 124, heightMm: 34, rotationDeg: 0 };

    const geo = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: params as unknown as Record<string, unknown>,
    });

    expect(geo.checks.geometry.status).toBe("passed");
    expect(geo.parts.length).toBe(2);
    expect(geo.svgTopView).toBeTruthy();
    expect(geo.svgTopView!).not.toContain("<script>");
  });

  it("L03: Fehlende Schrift oder fehlende Glyphen -> harter Blocker ohne Systemfont-Fallback", async () => {
    const missingFont = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    missingFont.textBlocks[0]!.fontAssetId = "font-nicht-existent-arial";
    const r1 = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: missingFont as unknown as Record<string, unknown>,
    });
    expect(r1.checks.geometry.status).toBe("failed");
    expect(r1.issues.some((i) => i.code === "LABEL.FONT_NOT_AVAILABLE" && i.severity === "blocker")).toBe(true);

    const missingGlyph = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    missingGlyph.textBlocks[0]!.text = "TEST 🚀";
    const r2 = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: missingGlyph as unknown as Record<string, unknown>,
    });
    expect(r2.checks.geometry.status).toBe("failed");
    expect(r2.issues.some((i) => i.code === "LABEL.FONT_GLYPH_MISSING" && i.severity === "blocker")).toBe(true);
  });

  it("L04: shrink_to_fit verkleinert proportional bis minFontSizeMm und blockiert bei echtem Überlauf", async () => {
    const shrinkParams = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    shrinkParams.textBlocks[0]!.text = "WERKSTATT-LAGER";
    shrinkParams.textBlocks[0]!.fontSizeMm = 11;
    shrinkParams.textBlocks[0]!.fitMode = "shrink_to_fit";
    shrinkParams.textBlocks[0]!.minFontSizeMm = 3.5;

    const r1 = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: shrinkParams as unknown as Record<string, unknown>,
    });
    expect(r1.checks.geometry.status).toBe("passed");
    const resolvedMeta = (r1.metadata?.resolvedTextBlocks as any[])[0];
    expect(resolvedMeta.resolvedFontSizeMm).toBeLessThan(11);
    expect(resolvedMeta.resolvedFontSizeMm).toBeGreaterThanOrEqual(3.5);

    const overflowParams = clone(shrinkParams);
    overflowParams.textBlocks[0]!.text = "EXTREM LANGER TEXT DER SELBST BEI MINDESTSCHRIFT NICHT IN DEN RAHMEN PASST";
    overflowParams.textBlocks[0]!.minFontSizeMm = 7.5;
    const r2 = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: overflowParams as unknown as Record<string, unknown>,
    });
    expect(r2.checks.geometry.status).toBe("failed");
    expect(r2.issues.some((i) => i.code === "LABEL.TEXT_OVERFLOW")).toBe(true);
  });

  it("L05: Sicheres SVG-Import-Subset + Importbericht + Ablehnung gefährlicher/nicht unterstützter SVGs", async () => {
    const okRep = parseSafeSvgGeometry(VALID_LOGO_SVG);
    expect(okRep.ok).toBe(true);
    expect(okRep.converted.length).toBeGreaterThanOrEqual(2);
    expect(okRep.rejected.length).toBe(0);

    for (const bad of [
      `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>`,
      `<svg xmlns="http://www.w3.org/2000/svg" onload="fetch('https://evil.example')"><rect width="10" height="10"/></svg>`,
      `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>`,
      `<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg><rect width="10" height="10"/></svg>`,
      `<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/a.png" width="10" height="10"/></svg>`,
      `<svg xmlns="http://www.w3.org/2000/svg"><text x="0" y="10">Hallo</text></svg>`,
    ]) {
      const rep = parseSafeSvgGeometry(bad);
      expect(rep.ok).toBe(false);
      expect(rep.rejected.length).toBeGreaterThan(0);
    }
  });

  it("L06 & L07: Gravur, bündige Einlage, Verlust feiner Einlage-Komponenten & kombinierte Restbodenstärke", async () => {
    // 1. Engraved sign -> exact plate height
    const engraved = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    engraved.marking = { mode: "engraved", depthMm: 0.7 };
    const rEng = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: engraved as unknown as Record<string, unknown>,
    });
    expect(rEng.checks.geometry.status).toBe("passed");
    expect(rEng.parts.map((p) => p.partId)).toEqual(["plate"]);
    expect(rEng.dimensionsMm[2]).toBeCloseTo(2.4, 2);

    // 2. Flush inlay valid (door template) -> plate + inlay flush at Z = thicknessMm
    const door = clone(CURATED_LABEL_TEMPLATES[1]!.parameters);
    const rInlay = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: door as unknown as Record<string, unknown>,
    });
    expect(rInlay.checks.geometry.status).toBe("passed");
    expect(rInlay.parts.map((p) => p.partId)).toEqual(["plate", "inlay"]);
    expect(rInlay.parts[1]!.boundsMm.max[2]).toBeCloseTo(door.size.thicknessMm, 2);

    // 3. Flush inlay with huge clearanceNormalMm -> destroys thin glyph strokes -> LABEL.INLAY_COMPONENT_LOST
    const brokenInlay = clone(door);
    brokenInlay.marking = { mode: "flush_inlay", depthMm: 0.8, clearanceNormalMm: 1.8 };
    const rLost = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: brokenInlay as unknown as Record<string, unknown>,
    });
    expect(rLost.checks.geometry.status).toBe("failed");
    expect(rLost.issues.some((i) => i.code === "LABEL.INLAY_COMPONENT_LOST")).toBe(true);

    // 4. Combined front depth + rear magnet pocket leaves < 0.6 mm -> LABEL.RESIDUAL_WALL_TOO_THIN
    const thinResidual = clone(door);
    thinResidual.size.thicknessMm = 3.0;
    thinResidual.marking = { mode: "flush_inlay", depthMm: 1.0, clearanceNormalMm: 0.15 };
    thinResidual.mounting = { kind: "magnet", pockets: [{ xMm: -40, yMm: 0, diameterMm: 8, depthMm: 1.7 }] };
    const vThin = validateLabelsParameters(thinResidual);
    expect(vThin.valid).toBe(false);
    expect(vThin.issues.some((i) => i.code === "LABEL.RESIDUAL_WALL_TOO_THIN")).toBe(true);
  });

  it("L08: Befestigungs-Kollisionen (Schraube/Senkung & Einschubhalter-Lippe auf Text/QR) werden blockiert", () => {
    const holeCollision = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    holeCollision.mounting = { kind: "screw", holes: [{ xMm: 0, yMm: 0, diameterMm: 4, countersink: { diameterMm: 8, angleDeg: 90 } }] };
    const v1 = validateLabelsParameters(holeCollision);
    expect(v1.valid).toBe(false);
    expect(v1.issues.some((i) => i.code === "LABEL.MOUNT_CONTENT_COLLISION")).toBe(true);

    const lipCollision = clone(CURATED_LABEL_TEMPLATES[3]!.parameters);
    lipCollision.textBlocks[0]!.frame = { xMm: -36, yMm: 0, widthMm: 16, heightMm: 12, rotationDeg: 0 };
    const v2 = validateLabelsParameters(lipCollision);
    expect(v2.valid).toBe(false);
    expect(v2.issues.some((i) => i.code === "LABEL.MOUNT_CONTENT_COLLISION")).toBe(true);
  });

  it("L10 & L27: Einsteckhalter, Tischständer (75°, Schlitztiefe entlang Einschubachse) & Senkkegeltiefe", async () => {
    // Insert holder
    const insertParams = clone(CURATED_LABEL_TEMPLATES[3]!.parameters);
    const rIns = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: insertParams as unknown as Record<string, unknown>,
    });
    expect(rIns.checks.geometry.status).toBe("passed");
    expect(rIns.parts.map((p) => p.partId)).toContain("plate");
    expect(rIns.parts.map((p) => p.partId)).toContain("holder");

    // Desk stand at 75°: blockHeight === baseThicknessMm + slotDepthMm * sin(75°) (Abnahme #27!)
    const deskParams = clone(CURATED_LABEL_TEMPLATES[4]!.parameters);
    const rDesk = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: deskParams as unknown as Record<string, unknown>,
    });
    expect(rDesk.checks.geometry.status).toBe("passed");
    const standPart = rDesk.parts.find((p) => p.partId === "stand")!;
    expect(standPart).toBeTruthy();
    const expectedStandHeight = 4.0 + 9.0 * Math.sin((75 * Math.PI) / 180);
    expect(standPart.boundsMm.max[2]).toBeCloseTo(expectedStandHeight, 1);

    // Countersink depth formula with full opening angle α = 90°: h = (8 - 4) / (2 * tan(45°)) = 2.0 mm (Abnahme #27!)
    expect(computeCountersinkDepthMm(4, 8, 90)).toBeCloseTo(2.0, 5);
    const csSign = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    csSign.size.thicknessMm = 3.2;
    csSign.marking = { mode: "raised", heightMm: 1.2 };
    csSign.mounting = {
      kind: "screw",
      holes: [
        { xMm: -32, yMm: 0, diameterMm: 4, countersink: { diameterMm: 8, angleDeg: 90 } },
        { xMm: 32, yMm: 0, diameterMm: 4, countersink: { diameterMm: 8, angleDeg: 90 } },
      ],
    };
    const rCs = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: csSign as unknown as Record<string, unknown>,
    });
    expect(rCs.checks.geometry.status).toBe("passed");
    expect(rCs.parts[0]!.boundsMm.max[2]).toBeCloseTo(3.2, 2);
  });

  it("L11: Alle 6 Konturformen (rectangle, rounded_rectangle, circle, ellipse, hexagon, custom_svg) + Ablehnung getrennter Konturen", async () => {
    const base = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    base.mounting = { kind: "adhesive" };
    base.textBlocks[0]!.text = "OK";
    base.textBlocks[0]!.frame = { xMm: 0, yMm: 0, widthMm: 22, heightMm: 12, rotationDeg: 0 };

    const svgOk = platform.assets.upload(aliceActor, {
      bytes: new TextEncoder().encode(VALID_SHIELD_OUTLINE_SVG),
      originalFilename: "shield.svg",
      declaredMediaType: "image/svg+xml",
    });
    const svgBad = platform.assets.upload(aliceActor, {
      bytes: new TextEncoder().encode(DISCONNECTED_SVG),
      originalFilename: "two-parts.svg",
      declaredMediaType: "image/svg+xml",
    });

    const cases: Array<{ outline: LabelParameters["outline"]; w: number; h: number }> = [
      { outline: { kind: "rectangle" }, w: 60, h: 30 },
      { outline: { kind: "rounded_rectangle", cornerRadiusMm: 4 }, w: 60, h: 30 },
      { outline: { kind: "circle" }, w: 44, h: 44 },
      { outline: { kind: "ellipse" }, w: 60, h: 36 },
      { outline: { kind: "hexagon" }, w: 50, h: Number((50 * (Math.sqrt(3) / 2)).toFixed(2)) },
      { outline: { kind: "custom_svg", assetId: svgOk.assetId }, w: 60, h: 36 },
    ];

    for (const c of cases) {
      const p = clone(base);
      p.outline = c.outline;
      p.size = { widthMm: c.w, heightMm: c.h, thicknessMm: 2.4 };
      const res = await platform.geometry.execute({
        actorUserId: aliceActor.userId,
        purpose: "validation",
        moduleId: "labels",
        moduleVersion: "1.0.0",
        qualityProfile: "preview",
        parameters: p as unknown as Record<string, unknown>,
      });
      expect(res.checks.geometry.status).toBe("passed");
    }

    const badOutline = clone(base);
    badOutline.outline = { kind: "custom_svg", assetId: svgBad.assetId };
    const rBad = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: badOutline as unknown as Record<string, unknown>,
    });
    expect(rBad.checks.geometry.status).toBe("failed");
    expect(rBad.issues.some((i) => i.code === "LABEL.CUSTOM_OUTLINE_DISCONNECTED")).toBe(true);
  });

  it("L12: Schablone für 'A B O' blockiert unverbundene Inseln ohne Stege und verbindet sie mit Stegen zu 1 Körper", async () => {
    const noBridges = clone(CURATED_LABEL_TEMPLATES[6]!.parameters);
    noBridges.stencil!.automaticBridges = false;
    noBridges.stencil!.manualBridges = [];

    const rFail = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: noBridges as unknown as Record<string, unknown>,
    });
    expect(rFail.checks.geometry.status).toBe("failed");
    expect(rFail.issues.some((i) => i.code === "LABEL.STENCIL_ISLAND_UNCONNECTED")).toBe(true);

    const withBridges = clone(CURATED_LABEL_TEMPLATES[6]!.parameters);
    withBridges.stencil!.automaticBridges = true;
    const rOk = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: withBridges as unknown as Record<string, unknown>,
    });
    expect(rOk.checks.geometry.status).toBe("passed");
    expect(rOk.parts.map((p) => p.partId)).toEqual(["stencil_plate"]);
    expect((rOk.metadata?.stencilAutoBridgeCount as number) || 0).toBeGreaterThanOrEqual(3);
  });

  it("L13 & L14: QR-Code mit 4-Modul-Ruhezone, digitalem jsQR-Rücklesetest & Blockern bei Verstößen", async () => {
    const qrSign = clone(CURATED_LABEL_TEMPLATES[5]!.parameters);
    const rOk = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: qrSign as unknown as Record<string, unknown>,
    });
    expect(rOk.checks.geometry.status).toBe("passed");
    const chk = (rOk.metadata?.qrChecks as any[])[0];
    expect(chk.quietZoneModules).toBe(4);
    expect(chk.digitalDecodePassed).toBe(true);
    expect(chk.decodedPayload).toBe("https://funkonext.example/docs");
    expect(chk.moduleWidthMm).toBeCloseTo(36 / (chk.moduleCountN + 8), 3);
    // Honest separation: digital test NEVER claims physical print scan passed
    expect(rOk.checks.slicer.status).toBe("not_run");
    expect(rOk.checks.physical_print.status).toBe("not_run");

    // #13: Unicode text QR & dense long URL QR both decode cleanly with intact 4-module quiet zone
    const unicodeQr = clone(qrSign);
    unicodeQr.qrBlocks[0]!.payloadKind = "text";
    unicodeQr.qrBlocks[0]!.payload = "Werkstatt ÄÖÜ 123";
    const rUniQr = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: unicodeQr as unknown as Record<string, unknown>,
    });
    expect(rUniQr.checks.geometry.status).toBe("passed");
    expect((rUniQr.metadata?.qrChecks as any[])[0].digitalDecodePassed).toBe(true);
    expect((rUniQr.metadata?.qrChecks as any[])[0].decodedPayload).toBe("Werkstatt ÄÖÜ 123");

    const denseQr = clone(qrSign);
    denseQr.size = { widthMm: 120, heightMm: 64, thicknessMm: 2.6 };
    denseQr.qrBlocks[0]!.payloadKind = "https_url";
    denseQr.qrBlocks[0]!.payload = "https://funkonext.example/docs/machines/cnc-mill-04/maintenance?rev=2026-12&lang=de&checklist=full";
    denseQr.qrBlocks[0]!.frame = { xMm: -26, yMm: 0, widthMm: 52, heightMm: 52, rotationDeg: 0 };
    denseQr.textBlocks[0]!.frame = { xMm: 28, yMm: 0, widthMm: 46, heightMm: 28, rotationDeg: 0 };
    const rDenseQr = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "standard",
      parameters: denseQr as unknown as Record<string, unknown>,
    });
    expect(rDenseQr.checks.geometry.status).toBe("passed");
    expect((rDenseQr.metadata?.qrChecks as any[])[0].moduleCountN).toBeGreaterThanOrEqual(33);
    expect((rDenseQr.metadata?.qrChecks as any[])[0].digitalDecodePassed).toBe(true);
    expect((rDenseQr.metadata?.qrChecks as any[])[0].decodedPayload).toBe(denseQr.qrBlocks[0]!.payload);

    // Quiet zone violation (text overlaps QR)
    const overlap = clone(qrSign);
    overlap.textBlocks[0]!.frame.xMm = -10;
    const rOverlap = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: overlap as unknown as Record<string, unknown>,
    });
    expect(rOverlap.checks.geometry.status).toBe("failed");
    expect(rOverlap.issues.some((i) => i.code === "LABEL.QR_QUIET_ZONE_VIOLATION")).toBe(true);

    // Invalid rotation 45° & forbidden engraved mode
    const badRot = clone(qrSign);
    badRot.qrBlocks[0]!.frame.rotationDeg = 45;
    const rRot = await platform.geometry.execute({
      actorUserId: aliceActor.userId,
      purpose: "validation",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: badRot as unknown as Record<string, unknown>,
    });
    expect(rRot.issues.some((i) => i.code === "LABEL.QR_ROTATION_INVALID")).toBe(true);

    const badMode = clone(qrSign);
    badMode.marking = { mode: "engraved", depthMm: 0.6 };
    expect(validateLabelsParameters(badMode).issues.some((i) => i.code === "LABEL.QR_MODE_FORBIDDEN")).toBe(true);
  });

  it("L15 & L16: CSV-Serie (BOM, Quotes, Re-Import mit Override-Erhalt, Teilfehler-Isolation, Formelschutz, Batch-ZIP)", async () => {
    const base = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    base.mounting = { kind: "adhesive" };
    base.textBlocks[0]!.frame = { xMm: 0, yMm: 0, widthMm: 68, heightMm: 18, rotationDeg: 0 };
    const proj = platform.projects.create(aliceActor, {
      title: "CSV-Werkstatt-Serie",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      parameters: base as unknown as Record<string, unknown>,
    });

    // UTF-8 BOM + semicolon + quoted embedded semicolon + embedded newline + duplicate name collision + formula cell + empty required content + broken glyph row
    const csv =
      "\uFEFFCode;Text;Menge\n" +
      'A1;"SCHRAUBEN; M4";2\n' +
      'A1;"DÜBEL\n6MM";1\n' +
      'F1;"=SUM(A1:A2)";1\n' +
      'EMPTY;"";1\n' +
      'BAD;"FEHLER 🚀";1\n';

    const mapping = {
      columns: {
        Code: "filename" as const,
        Text: "text:text-main" as const,
        Menge: "quantity" as const,
      },
    };

    // Idempotent re-import preserving manual override on row F1
    const preview = previewLabelsCsvBatch({
      baseParameters: base,
      csvText: csv,
      mapping,
      format: "stl",
      rowKeyColumn: "Code",
      manualOverrides: [{ rowKey: "F1", parameterPatch: { textById: { "text-main": "MANUELL OK" } } }],
    });
    expect(preview.delimiter).toBe(";");
    expect(preview.rows[0]!.filename).toBe("A1.stl");
    expect(preview.rows[1]!.filename).toBe("A1_2.stl"); // collision-free!
    expect(preview.rows[1]!.parameters.textBlocks[0]!.text).toBe("DÜBEL\n6MM"); // embedded newline preserved!
    expect(preview.rows[2]!.hasManualOverride).toBe(true);
    expect(preview.rows[2]!.parameters.textBlocks[0]!.text).toBe("MANUELL OK");
    // Formula neutralization in spreadsheet export
    expect(preview.rows[2]!.safeExportRow["Text"]).toBe("'=SUM(A1:A2)");
    // Empty required text flagged as invalid
    expect(preview.rows[3]!.status).toBe("invalid");
    expect(preview.rows[3]!.issues.some((i) => i.code === "LABEL.CSV_REQUIRED_CONTENT_EMPTY")).toBe(true);

    const batch = await runLabelsCsvBatch(platform, aliceActor, {
      projectId: proj.projectId,
      title: "Werkstatt Serie Test",
      format: "stl",
      csvText: csv,
      mapping,
      rowKeyColumn: "Code",
      manualOverrides: [{ rowKey: "F1", parameterPatch: { textById: { "text-main": "MANUELL OK" } } }],
    });
    expect(batch.succeededCount).toBe(3);
    expect(batch.failedCount).toBe(2); // Partial error isolation: EMPTY + BAD failed, 3 valid rows succeeded!

    const zipDl = platform.batches.downloadBatch(aliceActor, batch.batchId);
    const files = unzipSync(zipDl.bytes);
    expect(files["batch-manifest.json"]).toBeTruthy();
    expect(files["items/A1.stl"]).toBeTruthy();
    expect(files["items/A1_2.stl"]).toBeTruthy();
    expect(files["items/F1.stl"]).toBeTruthy();
  });

  it("L17: Passprobe (prismatic / normal_offset) für Einlage & Einschubhalter, Ablehnung negativen Spiels, Übernahme als Revision", async () => {
    const insertParams = clone(CURATED_LABEL_TEMPLATES[3]!.parameters);
    const pp = platform.printProfiles.create(aliceActor, {
      name: "Bambu PLA 0.4",
      printerName: "Bambu A1",
      buildVolumeMm: [256, 256, 256],
      nozzleMm: 0.4,
      layerHeightMm: 0.2,
      materialName: "PLA Matte",
      orientation: "flat_z0",
    });
    const proj = platform.projects.create(aliceActor, {
      title: "Einsteckschild Passprobe",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      parameters: insertParams as unknown as Record<string, unknown>,
      printProfileRevisionId: pp.revisionId,
    });

    const fitTest = await platform.fitTests.create(aliceActor, {
      projectId: proj.projectId,
      featureId: "insert-holder-slot",
      printProfileRevisionId: pp.revisionId,
      fitDefinition: {
        kind: "prismatic",
        matingRole: "female",
        clearance: { basis: "normal_offset", valueMm: 0.2 },
        axialClearanceMm: 0.5,
        profileRef: { profileId: "insert-sign-outline", profileRevisionId: "v1" },
      },
      variants: [
        {
          id: "var-tight",
          label: "Eng (-0,05 mm)",
          delta: { parameterPath: "/parameters/mounting/clearanceNormalMm", quantity: "clearance", basis: "normal_offset", valueMm: -0.05 },
        },
        {
          id: "var-loose",
          label: "Locker (+0,10 mm)",
          delta: { parameterPath: "/parameters/mounting/clearanceNormalMm", quantity: "clearance", basis: "normal_offset", valueMm: 0.1 },
        },
      ],
    });

    platform.fitTests.recordPrintedResult(aliceActor, fitTest.fitTestId, {
      selectedVariantId: "var-loose",
      resultStatus: "passed",
      resultNotes: "Gleitet sauber im Halter",
    });
    const applied = platform.fitTests.applyVariantAsNewRevision(aliceActor, fitTest.fitTestId, "var-loose");
    const updatedProj = platform.projects.getProject(aliceActor, proj.projectId);
    const latestRev = updatedProj.revisions.find((r) => r.revisionId === applied.revisionId)!;
    expect((latestRev.parameters as any).mounting.clearanceNormalMm).toBeCloseTo(0.3, 4);

    // #11: Flush inlay shared fit group (/parameters/marking/clearanceNormalMm) + material change invalidating previous test
    const doorParams = clone(CURATED_LABEL_TEMPLATES[1]!.parameters);
    const ppPetg = platform.printProfiles.create(aliceActor, {
      name: "Bambu PETG 0.4",
      printerName: "Bambu A1",
      buildVolumeMm: [256, 256, 256],
      nozzleMm: 0.4,
      layerHeightMm: 0.2,
      materialName: "PETG",
      orientation: "flat_z0",
    });
    const doorProj = platform.projects.create(aliceActor, {
      title: "Türschild Einlage Passprobe",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      parameters: doorParams as unknown as Record<string, unknown>,
      printProfileRevisionId: pp.revisionId,
    });
    const inlayFit = await platform.fitTests.create(aliceActor, {
      projectId: doorProj.projectId,
      featureId: "flush-inlay-group",
      printProfileRevisionId: pp.revisionId,
      fitDefinition: {
        kind: "prismatic",
        matingRole: "male",
        clearance: { basis: "normal_offset", valueMm: 0.15 },
        axialClearanceMm: 0,
        profileRef: { profileId: "inlay-group-all", profileRevisionId: "v1" },
      },
      variants: [
        {
          id: "inlay-plus",
          label: "+0,05 mm (0,20 mm/Seite · 0,40 mm gesamt)",
          delta: { parameterPath: "/parameters/marking/clearanceNormalMm", quantity: "clearance", basis: "normal_offset", valueMm: 0.05 },
        },
      ],
    });
    const appliedInlay = platform.fitTests.applyVariantAsNewRevision(aliceActor, inlayFit.fitTestId, "inlay-plus");
    const updatedDoor = platform.projects.getProject(aliceActor, doorProj.projectId);
    const latestDoorRev = updatedDoor.revisions.find((r) => r.revisionId === appliedInlay.revisionId)!;
    expect((latestDoorRev.parameters as any).marking.clearanceNormalMm).toBeCloseTo(0.2, 4);
    // Changing material/print profile marks old fit test as needing recheck
    const transferAfterMatChange = platform.fitTests.checkTransferability(inlayFit.fitTestId, {
      printProfileRevisionId: ppPetg.revisionId,
      orientation: "flat_z0",
    });
    expect(transferAfterMatChange.status).toBe("needs_recheck");

    // #17 & #18: Aborted geometry preview & competing CAS save conflict on labels project
    const ac = new AbortController();
    ac.abort();
    await expect(
      platform.geometry.execute(
        {
          actorUserId: aliceActor.userId,
          purpose: "preview",
          moduleId: "labels",
          moduleVersion: "1.0.0",
          qualityProfile: "preview",
          parameters: doorParams as unknown as Record<string, unknown>,
        },
        ac.signal
      )
    ).rejects.toThrow(/GEOMETRY_ABORTED/);

    expect(() =>
      platform.projects.saveRevision(aliceActor, doorProj.projectId, {
        expectedRevisionCounter: 1, // stale, already at 2 after applyVariantAsNewRevision!
        parameters: doorParams as unknown as Record<string, unknown>,
      })
    ).toThrow(/REVISION_CONFLICT/);

    // #26: Unknown engine version on labels is rejected explicitly
    await expect(
      platform.geometry.execute({
        actorUserId: aliceActor.userId,
        purpose: "export",
        moduleId: "labels",
        moduleVersion: "0.9.0-legacy",
        qualityProfile: "export",
        parameters: doorParams as unknown as Record<string, unknown>,
      })
    ).rejects.toThrow(/ENGINE_UNAVAILABLE/);

    // Reject negative effective clearance
    await expect(
      platform.fitTests.create(aliceActor, {
        projectId: proj.projectId,
        featureId: "insert-holder-slot",
        fitDefinition: {
          kind: "prismatic",
          matingRole: "female",
          clearance: { basis: "normal_offset", valueMm: 0.1 },
          axialClearanceMm: 0.5,
          profileRef: { profileId: "insert-sign-outline", profileRevisionId: "v1" },
        },
        variants: [
          {
            id: "var-neg",
            label: "Negativ",
            delta: { parameterPath: "/parameters/mounting/clearanceNormalMm", quantity: "clearance", basis: "normal_offset", valueMm: -0.25 },
          },
        ],
      })
    ).rejects.toThrow();
  });

  it("L18, L19 & L20: Alle 7 Startvorlagen bauen valide, portabler Projektexport inkl. SVG-Logo & Schrift-Manifest in anderes Konto importierbar", async () => {
    expect(CURATED_LABEL_TEMPLATES.length).toBe(7);
    for (const tpl of CURATED_LABEL_TEMPLATES) {
      const geo = await platform.geometry.execute({
        actorUserId: aliceActor.userId,
        purpose: "validation",
        moduleId: "labels",
        moduleVersion: "1.0.0",
        qualityProfile: "preview",
        parameters: tpl.parameters as unknown as Record<string, unknown>,
      });
      expect(geo.checks.geometry.status).toBe("passed");
      expect(geo.parts.length).toBeGreaterThan(0);
    }

    // Create labels project with custom SVG logo by Alice, export portable package, import into Bob's account
    const svgUpload = platform.assets.upload(aliceActor, {
      bytes: new TextEncoder().encode(VALID_LOGO_SVG),
      originalFilename: "atelier-logo.svg",
      declaredMediaType: "image/svg+xml",
    });
    const withLogo = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    withLogo.mounting = { kind: "adhesive" };
    withLogo.logoBlocks = [{ id: "logo-1", assetId: svgUpload.assetId, frame: { xMm: -28, yMm: 0, widthMm: 14, heightMm: 14, rotationDeg: 0 } }];
    withLogo.textBlocks[0]!.frame = { xMm: 10, yMm: 0, widthMm: 46, heightMm: 14, rotationDeg: 0 };

    const aliceProj = platform.projects.create(aliceActor, {
      title: "Logo-Schild Portabel",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      parameters: withLogo as unknown as Record<string, unknown>,
    });
    const pkg = platform.projects.exportTransferPackage(aliceActor, aliceProj.projectId);
    expect(pkg.completeness).toBe("complete");
    expect(pkg.assets.length).toBe(1);
    expect(pkg.dependencies.fonts[0]!.fontId).toBe("font-dejavu-sans-bold");

    const bobImport = platform.projects.importTransferPackage(bobActor, pkg);
    const bobProj = platform.projects.getProject(bobActor, bobImport.projectId);
    const bobRev = bobProj.revisions[0]!;
    // Remapped to Bob's own private assetId!
    expect((bobRev.parameters as any).logoBlocks[0].assetId).not.toBe(svgUpload.assetId);

    const bobGeo = await platform.geometry.execute({
      actorUserId: bobActor.userId,
      purpose: "export",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: bobRev.parameters,
    });
    expect(bobGeo.checks.geometry.status).toBe("passed");
  });

  it("L21 & L22: Strikte Gast-Isolation & Fremd-Asset-Sperre (CORE.ASSET_FORBIDDEN)", async () => {
    // Guest sees public catalog projection ONLY (no recipe/parameters!)
    const pubRes = await api.app.inject({ method: "GET", url: "/api/v1/public/collections" });
    expect(pubRes.statusCode).toBe(200);
    const pubItems = pubRes.json().items as any[];
    expect(pubItems.some((c) => c.slug === "werkstatt-beschriftung-80x28")).toBe(true);
    for (const c of pubItems) {
      expect(c.parameters).toBeUndefined();
      expect(c.recipeSnapshot).toBeUndefined();
    }

    // Guest blocked from ALL member labels endpoints
    for (const url of ["/api/v1/labels/fonts", "/api/v1/labels/templates"]) {
      const r = await api.app.inject({ method: "GET", url });
      expect([401, 403]).toContain(r.statusCode);
    }

    // Bob cannot use Alice's private SVG assetId
    const aliceSvg = platform.assets.upload(aliceActor, {
      bytes: new TextEncoder().encode(VALID_LOGO_SVG),
      originalFilename: "secret-alice.svg",
      declaredMediaType: "image/svg+xml",
    });

    const stolen = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    stolen.logoBlocks = [{ id: "logo-stolen", assetId: aliceSvg.assetId, frame: { xMm: 0, yMm: 0, widthMm: 10, heightMm: 10, rotationDeg: 0 } }];
    expect(() =>
      platform.projects.create(bobActor, {
        title: "Fremdes Logo Versuch",
        moduleId: "labels",
        moduleVersion: "1.0.0",
        parameters: stolen as unknown as Record<string, unknown>,
      })
    ).toThrow(/ASSET_FORBIDDEN/);

    const rStealGeo = await platform.geometry.execute({
      actorUserId: bobActor.userId,
      purpose: "preview",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      qualityProfile: "preview",
      parameters: stolen as unknown as Record<string, unknown>,
    });
    expect(rStealGeo.checks.geometry.status).toBe("failed");
    expect(rStealGeo.issues.some((i) => i.code === "CORE.ASSET_FORBIDDEN")).toBe(true);

    const rStealReport = await api.app.inject({
      method: "POST",
      url: "/api/v1/labels/svg-report",
      headers: { cookie: bobCookie, "x-csrf-token": bobCsrf },
      payload: { assetId: aliceSvg.assetId },
    });
    expect(rStealReport.statusCode).toBe(403);
  });

  it("L23, L24, L25 & L26: Moderation-Checkliste & Snapshot, Konformitätsprüfung & Admin-Toggle, Referenzobjekt-Versionierung & 5 Sprachen", async () => {
    // L24: Conformance check + Admin toggle
    const conf = await platform.registry.runConformanceCheck("labels", "1.0.0");
    expect(conf.passed).toBe(true);

    // L23: Moderation checklist endpoint + submission snapshot isolation
    const chkRes = await api.app.inject({
      method: "GET",
      url: "/api/v1/moderation/checklist/labels",
      headers: { cookie: modCookie },
    });
    expect(chkRes.statusCode).toBe(200);
    expect(chkRes.json().items.length).toBe(LABELS_MODERATION_CHECKLIST.length);

    const proj = platform.projects.create(aliceActor, {
      title: "Community Werkstattschild",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      parameters: CURATED_LABEL_TEMPLATES[0]!.parameters as unknown as Record<string, unknown>,
    });
    const sub = platform.community.submitProject(aliceActor, {
      projectId: proj.projectId,
      title: "Community Werkstattschild",
      description: "Geprüfte Vorlage für Werkstattregale",
      category: "beschriftungen",
      license: "CC-BY-4.0",
    });

    // Author edits project AFTER submission -> must not alter frozen submission snapshot
    const edited = clone(CURATED_LABEL_TEMPLATES[0]!.parameters);
    edited.textBlocks[0]!.text = "GEÄNDERT";
    platform.projects.saveRevision(aliceActor, proj.projectId, {
      expectedRevisionCounter: 1,
      parameters: edited as unknown as Record<string, unknown>,
    });

    const queue = platform.moderation.listQueue(modActor);
    const modCase = queue.find((c: any) => c.target_id === sub.submissionId)!;
    const dec = platform.moderation.decideSubmission(modActor, String(modCase.id), {
      expectedVersionCounter: Number(modCase.version_counter),
      action: "approve",
      authorMessage: "Alle Labels-Prüfpunkte erfüllt.",
      internalNote: "QR/Text/Geometrie geprüft.",
    });
    expect(dec.postId).toBeTruthy();

    const remix = platform.community.remixPost(bobActor, dec.postId!);
    const remixProj = platform.projects.getProject(bobActor, remix.projectId);
    expect((remixProj.revisions[0]!.parameters as any).textBlocks[0].text).toBe("WERKSTATT");

    // L25: Reference object revision isolation on labels project
    const refObj = platform.referenceObjects.create(aliceActor, {
      name: "Briefkasten-Schildfach",
      measurementSchemaId: "mailbox_slot_v1",
      measuredValues: { slotWidthMm: 92, slotHeightMm: 34 },
      measurementMethod: "Messschieber",
      uncertaintyMm: 0.2,
    });
    const refProj = platform.projects.create(aliceActor, {
      title: "Briefkastenschild",
      moduleId: "labels",
      moduleVersion: "1.0.0",
      parameters: CURATED_LABEL_TEMPLATES[3]!.parameters as unknown as Record<string, unknown>,
      referenceObjectRevisionIds: [refObj.revisionId],
    });
    const revBefore = platform.projects.getRevisionRow(refProj.revisionId);
    platform.referenceObjects.createRevision(aliceActor, refObj.referenceObjectId, {
      measuredValues: { slotWidthMm: 95, slotHeightMm: 36 },
      measurementMethod: "Messschieber Nachmessung",
      uncertaintyMm: 0.1,
    });
    const revAfter = platform.projects.getRevisionRow(refProj.revisionId);
    expect(revAfter.dependencyManifest.referenceObjects[0]!.snapshot.measuredValues.slotWidthMm).toBe(92);
    expect(revAfter.inputDigest).toBe(revBefore.inputDigest);

    // L24: Admin disable & re-enable labels@1.0.0
    platform.admin.toggleModuleRelease(adminActor, "labels", "1.0.0", false);
    expect(() =>
      platform.projects.create(aliceActor, {
        title: "Deaktiviert-Test",
        moduleId: "labels",
        moduleVersion: "1.0.0",
      })
    ).toThrow(/MODULE_UNAVAILABLE/);
    platform.admin.toggleModuleRelease(adminActor, "labels", "1.0.0", true);
    expect(() => registerLabelsModule(platform)).not.toThrow();

    // L26: All 5 locales contain complete labels translations
    for (const loc of SUPPORTED_LOCALES) {
      expect(translate(loc, "nav.createLabels")).not.toBe("nav.createLabels");
      expect(translate(loc, "labels.family.stencil")).not.toBe("labels.family.stencil");
      expect(translate(loc, "labels.term.clearanceNormal")).not.toBe("labels.term.clearanceNormal");
      expect(translate(loc, "labels.term.quietZone")).not.toBe("labels.term.quietZone");
    }
  });
});
