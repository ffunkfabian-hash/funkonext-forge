import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractTextFromSvgBytes, generateTotpCode, validateSvgContent } from "@funkonext/core";
import { parseSafeSvgGeometry, withManifoldScope } from "@funkonext/geometry";
import { createApiApp } from "../apps/api/src/app.js";
import { memberHeaders } from "./member.js";

const PASSWORD = "Password1234!x";
const SIGN_SLUG_MODULE = "din-signs";

type Session = { cookie: string; csrf: string; userId: string };

describe("Angriffe auf Konto, Rechte und Verfügbarkeit", () => {
  const dir = mkdtempSync(join(tmpdir(), "fnx-security-"));
  const previousBootstrapToken = process.env.FORGE_ADMIN_BOOTSTRAP_TOKEN;
  let api: ReturnType<typeof createApiApp>;

  const call = async (method: "GET" | "POST" | "DELETE", url: string, session?: Session, payload?: object) => {
    const res = await api.app.inject({
      method,
      url: `/api/v1${url}`,
      headers: session ? { cookie: session.cookie, "x-csrf-token": session.csrf } : {},
      ...(payload ? { payload } : {}),
    });
    const isJson = String(res.headers["content-type"] ?? "").includes("json");
    return { status: res.statusCode, body: isJson ? (res.json() as any) : res.body, headers: res.headers };
  };

  const login = async (email: string, extra: object = {}): Promise<Session> => {
    const res = await call("POST", "/auth/login", undefined, { email, password: PASSWORD, ...extra });
    expect(res.status).toBe(200);
    const cookie = String(([] as string[]).concat(res.headers["set-cookie"] as string | string[])[0]).split(";")[0]!;
    return { cookie, csrf: res.body.csrfToken, userId: res.body.user.id };
  };

  const member = async (email: string): Promise<Session> => {
    const reg = await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName: email.split("@")[0] });
    await call("POST", "/auth/verify-email", undefined, { token: reg.body.devVerificationToken });
    return login(email);
  };

  const tag = (labelText: string) => ({ organizerFamily: "cable_tag", labelWidthMm: 46, labelHeightMm: 16, labelText });
  const createProject = async (owner: Session, text: string): Promise<{ projectId: string; revisionId: string }> => {
    const res = await call("POST", "/projects", owner, {
      title: text,
      moduleId: "organizer-systems",
      moduleVersion: "1.0.0",
      parameters: tag(text),
    });
    expect(res.status).toBe(201);
    return res.body;
  };

  beforeAll(async () => {
    process.env.FORGE_ADMIN_BOOTSTRAP_TOKEN = "security-test-bootstrap";
    api = createApiApp({ dbPath: join(dir, "forge.sqlite"), storageDir: join(dir, "store") });
    await api.app.ready();
  });

  afterAll(async () => {
    if (previousBootstrapToken === undefined) delete process.env.FORGE_ADMIN_BOOTSTRAP_TOKEN;
    else process.env.FORGE_ADMIN_BOOTSTRAP_TOKEN = previousBootstrapToken;
    await api.app.close();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may still hold the SQLite file
    }
  });

  describe("Zwei-Faktor-Anmeldung", () => {
    const email = "admin@security.test";
    let secret = "";
    let recoveryCodes: string[] = [];

    beforeAll(async () => {
      const boot = await call("POST", "/auth/bootstrap-admin", undefined, {
        email,
        password: PASSWORD,
        displayName: "Admin",
        bootstrapToken: "security-test-bootstrap",
      });
      secret = boot.body.totpSecret;
      recoveryCodes = boot.body.recoveryCodes;
    });

    it("lässt sich für Konten ohne MFA weiterhin direkt einrichten", async () => {
      const user = await member("mfa-neu@security.test");
      const enrolled = await call("POST", "/auth/mfa/enroll", user);
      expect(enrolled.status).toBe(200);
      const verified = await call("POST", "/auth/mfa/verify", user, { code: generateTotpCode(enrolled.body.secret) });
      expect(verified.body).toEqual({ mfaEnabled: true, mfaVerified: true });
    });

    it("lässt sich nicht allein mit dem Passwort austauschen", async () => {
      const attacker = await login(email);
      const enroll = await call("POST", "/auth/mfa/enroll", attacker);
      expect(enroll.status).toBe(403);
      expect(enroll.body.code).toBe("CORE.MFA_REQUIRED");
      expect(enroll.body.secret).toBeUndefined();
      expect((await call("GET", "/admin/users", attacker)).status).toBe(403);

      const owner = await login(email, { totpCode: generateTotpCode(secret) });
      expect((await call("GET", "/admin/users", owner)).status).toBe(200);
    });

    it("erlaubt das Erneuern nach Bestätigung per Wiederherstellungscode", async () => {
      const session = await login(email);
      expect((await call("POST", "/auth/mfa/verify", session, { code: recoveryCodes[0] })).status).toBe(200);
      const renewed = await call("POST", "/auth/mfa/enroll", session);
      expect(renewed.status).toBe(200);
      secret = renewed.body.secret;
      expect((await call("POST", "/auth/mfa/verify", session, { code: generateTotpCode(secret) })).status).toBe(200);
    });

    it("stoppt das Durchprobieren von Codes, auch über neue Sitzungen hinweg", async () => {
      const wrong = generateTotpCode(secret) === "000000" ? "111111" : "000000";
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++) {
        const session = await login(email);
        statuses.push((await call("POST", "/auth/mfa/verify", session, { code: wrong })).status);
        statuses.push((await call("POST", "/auth/login", undefined, { email, password: PASSWORD, totpCode: wrong })).status);
      }
      expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    });
  });

  it("entwertet beim ersten Google-Login alle Zugänge, die vor der Bestätigung gesetzt wurden", async () => {
    const email = "victim@security.test";
    await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName: "Fremd" });
    const { id: userId } = api.platform.db.db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string };
    const attacker = await login(email);
    expect((await call("POST", "/auth/mfa/enroll", attacker)).status).toBe(403);
    // Accounts from before that rule may still carry a stranger's second factor
    api.platform.db.db.prepare("UPDATE users SET mfa_enabled = 1, mfa_secret = 'JBSWY3DPEHPK3PXP' WHERE id = ?").run(userId);
    const reset = await call("POST", "/auth/password/reset-request", undefined, { email });

    const google = api.platform.identity.loginOrRegisterWithGoogle({ email, displayName: "Opfer", googleSub: "g-1" });
    expect(google.user.accountState).toBe("active");
    expect(google.user.mfaEnabled).toBe(false);
    expect(google.user.displayName).toBe("Opfer");
    expect(api.platform.identity.authenticateSession(google.sessionToken)?.actor.userId).toBe(userId);

    expect((await call("POST", "/auth/login", undefined, { email, password: PASSWORD })).status).toBe(401);
    expect((await call("GET", "/auth/sessions", attacker)).status).toBe(401);
    expect(
      (await call("POST", "/auth/password/reset-confirm", undefined, { token: reset.body.devResetToken, newPassword: PASSWORD })).status
    ).toBe(400);
  });

  it("bestätigt ein Konto nicht über Löschantrag und Abbruch", async () => {
    const email = "detour@security.test";
    await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName: "Fremd" });
    const attacker = await login(email);
    await call("POST", "/privacy/delete-request", attacker);
    await call("POST", "/privacy/delete-request", attacker);
    expect((await call("POST", "/privacy/delete-cancel", attacker)).body.accountState).toBe("pending_verification");
    expect((await call("GET", "/projects", attacker)).status).toBe(403);

    // Also when the victim signs in while the deletion request is still open
    await call("POST", "/privacy/delete-request", attacker);
    const google = api.platform.identity.loginOrRegisterWithGoogle({ email, displayName: "Opfer", googleSub: "g-3" });
    expect(google.user.accountState).toBe("active");
    expect((await call("GET", "/auth/sessions", attacker)).status).toBe(401);
    expect((await call("POST", "/auth/login", undefined, { email, password: PASSWORD })).status).toBe(401);
  });

  it("hebt eine Sperre nicht über Löschantrag und Abbruch auf, aktive Konten werden wieder aktiv", async () => {
    const email = "suspended@security.test";
    const before = await member(email);
    await call("POST", "/privacy/delete-request", before);
    expect((await call("POST", "/privacy/delete-cancel", before)).body.accountState).toBe("active");

    api.platform.db.db.prepare("UPDATE users SET account_state = 'suspended' WHERE id = ?").run(before.userId);
    const session = await login(email);
    await call("POST", "/privacy/delete-request", session);
    expect((await call("POST", "/privacy/delete-cancel", session)).body.accountState).toBe("suspended");
    expect((await call("GET", "/projects", session)).status).toBe(403);
  });

  it("behält bei bereits bestätigten Konten das Passwort nach einem Google-Login", async () => {
    await member("verified@security.test");
    api.platform.identity.loginOrRegisterWithGoogle({ email: "verified@security.test", displayName: "V", googleSub: "g-2" });
    await login("verified@security.test");
  });

  describe("Projektversionen und Freigaben", () => {
    let alice: Session;
    let bob: Session;
    let aliceProject: { projectId: string; revisionId: string };
    let bobProject: { projectId: string; revisionId: string };
    let secretRevisionId = "";

    beforeAll(async () => {
      alice = await member("alice@security.test");
      bob = await member("bob@security.test");
      aliceProject = await createProject(alice, "ALICE V1");
      bobProject = await createProject(bob, "BOB");
    });

    it("zeigt Empfängern nur die freigegebene Version, nicht den neueren Stand", async () => {
      const share = await call("POST", `/projects/${aliceProject.projectId}/shares`, alice, { revisionId: aliceProject.revisionId });
      const saved = await call("POST", `/projects/${aliceProject.projectId}/revisions`, alice, {
        parameters: tag("GEHEIM V2"),
        expectedRevisionCounter: 1,
      });
      expect(saved.status).toBe(201);
      secretRevisionId = saved.body.revisionId;

      const viaCode = await call("GET", `/projects/${aliceProject.projectId}?shareCode=${share.body.shareCode}`, bob);
      expect(viaCode.status).toBe(200);
      expect(viaCode.body.project.currentRevisionId).toBe(aliceProject.revisionId);
      expect(viaCode.body.project.revisionCounter).toBe(1);
      expect(viaCode.body.project.revisions.map((r: any) => r.parameters.labelText)).toEqual(["ALICE V1"]);
      expect(JSON.stringify(viaCode.body)).not.toContain(secretRevisionId);

      const direct = `/projects/${aliceProject.projectId}?shareCode=${share.body.shareCode}&revisionId=${secretRevisionId}`;
      expect((await call("GET", direct, bob)).status).toBe(403);

      expect((await call("DELETE", `/shares/${share.body.shareId}`, alice)).status).toBe(200);
      expect((await call("GET", `/projects/${aliceProject.projectId}?shareCode=${share.body.shareCode}`, bob)).status).toBe(403);
    });

    it("gibt namentlichen Empfängern auch in Vorschau und Transferpaket nur ihre Version", async () => {
      const project = await createProject(alice, "FREI");
      await call("POST", `/projects/${project.projectId}/shares`, alice, {
        revisionId: project.revisionId,
        allowedRecipientIds: [bob.userId],
      });
      const saved = await call("POST", `/projects/${project.projectId}/revisions`, alice, {
        parameters: tag("INTERN"),
        expectedRevisionCounter: 1,
      });
      const preview = (body: object) => call("POST", `/projects/${project.projectId}/geometry/preview`, bob, body);
      expect((await preview({})).body.revisionId).toBe(project.revisionId);
      expect((await preview({ revisionId: saved.body.revisionId })).status).toBe(404);

      const actor = api.platform.identity.authenticateSession(bob.cookie.split("=")[1])!.actor;
      const pkg = api.platform.projects.exportTransferPackage(actor, project.projectId);
      expect(pkg.revision.parameters.labelText).toBe("FREI");
    });

    it("verweigert fremde Versions-IDs über das eigene Projekt auf jedem Weg", async () => {
      const foreign = secretRevisionId;
      expect(foreign).not.toBe("");
      const own = bobProject.projectId;
      const csvText = "labelText\nTest";
      const attempts = {
        vorschau: await call("POST", `/projects/${own}/geometry/preview`, bob, { revisionId: foreign }),
        export: await call("POST", `/projects/${own}/exports`, bob, { revisionId: foreign, format: "stl" }),
        freigabe: await call("POST", `/projects/${own}/shares`, bob, { revisionId: foreign }),
        wiederherstellen: await call("POST", `/projects/${own}/restore/${foreign}`, bob),
        csvVorschau: await call("POST", `/projects/${own}/csv-batch/preview`, bob, { baseRevisionId: foreign, csvText }),
        csvLauf: await call("POST", `/projects/${own}/csv-batch/run`, bob, { baseRevisionId: foreign, csvText }),
        labelsVorschau: await call("POST", "/labels/batches/csv-preview", bob, { projectId: own, baseRevisionId: foreign, csvText, mapping: {} }),
        labelsLauf: await call("POST", "/labels/batches/csv-run", bob, { projectId: own, baseRevisionId: foreign, csvText, mapping: {}, title: "x", format: "stl" }),
        einreichung: await call("POST", "/community/submissions", bob, {
          projectId: own,
          revisionId: foreign,
          title: "Mein Design",
          description: "x",
          category: "organizer",
          license: "CC-BY-4.0",
          rightsConfirmed: true,
        }),
      };
      expect(Object.fromEntries(Object.entries(attempts).map(([k, r]) => [k, `${r.status} ${r.body.code}`]))).toEqual(
        Object.fromEntries(Object.keys(attempts).map((k) => [k, "404 CORE.REVISION_NOT_FOUND"]))
      );

      const actor = api.platform.identity.authenticateSession(bob.cookie.split("=")[1])!.actor;
      await expect(
        api.platform.batches.runBatch(actor, { projectId: own, baseRevisionId: foreign, title: "x", format: "stl", variants: [] })
      ).rejects.toThrow(/REVISION_NOT_FOUND/);
    });

    it("lässt die eigenen älteren Versionen weiter zu", async () => {
      const saved = await call("POST", `/projects/${bobProject.projectId}/revisions`, bob, {
        parameters: tag("BOB 2"),
        expectedRevisionCounter: 1,
      });
      expect(saved.status).toBe(201);
      const old = await call("POST", `/projects/${bobProject.projectId}/exports`, bob, { revisionId: bobProject.revisionId, format: "stl" });
      expect(old.status).toBe(201);
    });
  });

  describe("SVG-Import", () => {
    const N = 120_000;
    const fill = (s: string) => s.repeat(Math.ceil(N / s.length));
    const hostile: Record<string, string> = {
      "url( mit Leerzeichen": `<svg>url(${fill(" ")}x`,
      "offene svg-Tags": fill("<svg"),
      "endloser Tag-Name": `<svg><${fill("a")}`,
      "endloser Attributname": `<svg><a ${fill("a")}>`,
      "offene Transformationen": `<svg><g transform="${fill("scale(")}"/>`,
      "offene Titel": `<svg>${fill("<title>")}`,
      "offene Kommentare": `<svg>${fill("<!--")}`,
      "Klammern im Titel": `<svg><title>${fill("<")}</title>`,
    };

    it.each(Object.entries(hostile))("liest %s ohne Blockade", (_name, svg) => {
      const start = performance.now();
      parseSafeSvgGeometry(svg);
      validateSvgContent(svg);
      extractTextFromSvgBytes(new TextEncoder().encode(svg));
      // The old patterns needed 2 to 17 s each for this length
      expect(performance.now() - start).toBeLessThan(1000);
    });

    it("lehnt kleine SVGs mit massenhaft Kreuzungen in der Vorschau einer Vorlage schnell ab", async () => {
      const entry = api.platform.db.db
        .prepare("SELECT slug FROM public_catalog_entries WHERE module_id = ? AND status = 'published' LIMIT 1")
        .get(SIGN_SLUG_MODULE) as { slug: string } | undefined;
      let d = "M0 0";
      for (let i = 0; i < 500; i++) d += `L${(i * 7919) % 97} ${(i * 104729) % 89}`;
      const customSvg = `<svg><path d="${d}Z"/></svg>`;
      const member = memberHeaders(api);
      const start = performance.now();
      const res = await call("POST", `/public/collections/${entry!.slug}/preview`, { userId: "", cookie: member.cookie, csrf: member["x-csrf-token"] }, { parameters: { customSvg } });
      expect(performance.now() - start).toBeLessThan(5000);
      expect(res.status).toBe(200);
      expect(res.body.issues.map((i: any) => i.code)).toContain("LABEL.SVG_TOO_COMPLEX");
    });

    it("liest gültige SVGs samt Gruppen, Kommentaren und Titeln wie bisher", () => {
      const svg = `<?xml version="1.0"?><!-- Hinweis --><svg viewBox="0 0 10 10"><title>Logo <b>A</b></title><g transform='translate(1 2) scale(2)'><rect x="1" y='1' width="3" height="2"/></g><path d="M0 0L5 0 5 5Z" fill-rule="nonzero"></path></svg>`;
      const report = parseSafeSvgGeometry(svg);
      expect(report.ok).toBe(true);
      expect(report.fillRule).toBe("nonzero");
      expect(report.polygons).toHaveLength(2);
      expect(report.bounds).toMatchObject({ width: 9, height: 8 });
      expect(extractTextFromSvgBytes(new TextEncoder().encode(svg))).toEqual(["Logo  A", "Hinweis"]);
    });
  });

  describe("WASM-Speicher", () => {
    it("gibt auch Zwischenobjekte frei, bei Erfolg und bei Fehlern", async () => {
      const seen: unknown[] = [];
      const volume = await withManifoldScope(({ Manifold, CrossSection }) => {
        const cylinder = Manifold.cylinder(4, 3);
        const moved = cylinder.translate([1, 0, 0]);
        const section = new CrossSection([[[0, 0], [4, 0], [4, 4]]]);
        seen.push(cylinder, moved, section, section.extrude(2));
        return { mm3: moved.volume() };
      });
      expect(volume.mm3).toBeGreaterThan(50);
      await expect(
        withManifoldScope(({ Manifold }) => {
          seen.push(Manifold.cube([1, 1, 1]));
          throw new Error("Abbruch");
        })
      ).rejects.toThrow("Abbruch");
      expect(seen.map((s) => (s as { isDeleted(): boolean }).isDeleted())).toEqual(seen.map(() => true));
    });

    it("lässt nach einem Build in keinem Modul WASM-Objekte zurück", async () => {
      const build = (moduleId: string) =>
        api.platform.geometry.execute({
          purpose: "preview",
          moduleId,
          moduleVersion: "1.0.0",
          qualityProfile: "preview",
          parameters: api.platform.registry.get(moduleId)!.defaultParameters as Record<string, unknown>,
        });
      const modules = api.platform.registry.listAllReleases().map((r: { moduleId: string }) => r.moduleId);
      expect(modules.length).toBeGreaterThanOrEqual(10);

      // Every embind handle is created through Object.create with a `$$` record; nothing else in the app does that.
      const create = Object.create;
      const handles: Array<{ isDeleted(): boolean }> = [];
      const report: Record<string, { created: boolean; alive: number }> = {};
      Object.create = function (proto: object | null, props?: PropertyDescriptorMap) {
        const obj = props ? create(proto, props) : create(proto);
        if (props && "$$" in props) handles.push(obj);
        return obj;
      } as typeof Object.create;
      try {
        for (const moduleId of modules) {
          handles.length = 0;
          const res = await build(moduleId);
          expect(res.parts.length).toBeGreaterThan(0);
          report[moduleId] = { created: handles.length > 0, alive: handles.filter((h) => !h.isDeleted()).length };
        }
      } finally {
        Object.create = create;
      }
      expect(report).toEqual(Object.fromEntries(modules.map((m: string) => [m, { created: true, alive: 0 }])));
    });

    it("liefert bei gleichzeitigen Anfragen dieselben Ergebnisse wie nacheinander", async () => {
      const modules = ["din-signs", "gadgets-3d", "swap-tags", "stamp-craft", "core-reference-coupon"];
      const volumes = async (moduleId: string) => {
        const res = await api.platform.geometry.execute({
          purpose: "preview",
          moduleId,
          moduleVersion: "1.0.0",
          qualityProfile: "preview",
          parameters: api.platform.registry.get(moduleId)!.defaultParameters as Record<string, unknown>,
        });
        return res.parts.map((p) => [p.partId, p.volumeMm3]);
      };
      const single = [];
      for (const m of modules) single.push(await volumes(m));
      expect(await Promise.all(modules.map(volumes))).toEqual(single);
    });
  });
});
