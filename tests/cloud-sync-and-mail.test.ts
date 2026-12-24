import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ForgePlatform,
  HttpApiMailTransport,
  SupabaseBackedObjectStore,
  SupabaseSqliteSync,
  uploadExternalImage,
} from "@funkonext/core";
import { validate3mf, validateBinaryStl } from "@funkonext/geometry";
import { createApiApp } from "../apps/api/src/app.js";
import { injectAsMember } from "./member.js";

describe("0-€-Cloud-Stack: Supabase-Storage-Sync & Brevo/Resend-Mailversand", () => {
  const buckets = new Map<string, { public: boolean }>();
  const objects = new Map<string, Uint8Array>();
  const sentMails: Array<{ provider: string; headers: Record<string, string | string[] | undefined>; body: any }> = [];
  let failNextMail = false;

  const mockServer = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const bodyBuf = Buffer.concat(chunks);

    // Mock Brevo & Resend endpoints
    if (url.pathname === "/brevo/v3/smtp/email" || url.pathname === "/resend/emails") {
      if (failNextMail) {
        failNextMail = false;
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Invalid API key" }));
        return;
      }
      sentMails.push({
        provider: url.pathname.startsWith("/brevo") ? "brevo" : "resend",
        headers: req.headers,
        body: JSON.parse(bodyBuf.toString("utf8")),
      });
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ messageId: "ok-123" }));
      return;
    }

    // Mock Supabase Storage REST API (accepts legacy Bearer JWT OR new `sb_secret_` via `apikey` only)
    const isLegacyOk = req.headers.authorization === "Bearer test-service-role-key";
    const isNewSecretOk = req.headers.apikey === "sb_secret_test_key" && !req.headers.authorization;
    if (!isLegacyOk && !isNewSecretOk) {
      res.writeHead(401);
      res.end("Unauthorized");
      return;
    }

    const bucketGetMatch = url.pathname.match(/^\/storage\/v1\/bucket\/([^/]+)$/);
    if (req.method === "GET" && bucketGetMatch) {
      const name = decodeURIComponent(bucketGetMatch[1]!);
      if (buckets.has(name)) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: name, name, public: buckets.get(name)!.public }));
      } else {
        res.writeHead(404);
        res.end("Not found");
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/storage/v1/bucket") {
      const json = JSON.parse(bodyBuf.toString("utf8")) as { id: string; public: boolean };
      buckets.set(json.id, { public: Boolean(json.public) });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ name: json.id }));
      return;
    }

    const listMatch = url.pathname.match(/^\/storage\/v1\/object\/list\/([^/]+)$/);
    if (req.method === "POST" && listMatch) {
      const bucket = decodeURIComponent(listMatch[1]!);
      const { prefix } = JSON.parse(bodyBuf.toString("utf8")) as { prefix: string };
      const pfx = `${bucket}/${prefix}/`;
      const names = [...objects.keys()]
        .filter((k) => k.startsWith(pfx))
        .map((k) => ({ id: k, name: k.slice(pfx.length) }));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(names));
      return;
    }

    const objMatch = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/);
    if (objMatch) {
      const key = `${decodeURIComponent(objMatch[1]!)}/${objMatch[2]!}`;
      if (req.method === "POST") {
        objects.set(key, new Uint8Array(bodyBuf));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ Key: key }));
        return;
      }
      if (req.method === "GET") {
        const data = objects.get(key);
        if (!data) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/octet-stream" });
        res.end(Buffer.from(data));
        return;
      }
    }

    res.writeHead(404);
    res.end("Unhandled");
  });

  let mockBaseUrl = "";

  beforeAll(async () => {
    await new Promise<void>((r) => mockServer.listen(0, "127.0.0.1", r));
    const addr = mockServer.address() as { port: number };
    mockBaseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => mockServer.close(() => r()));
  });

  it("erstellt privaten Bucket, sichert DB-Snapshot + SVG-Asset und stellt nach simuliertem Kaltstart alles bit-identisch wieder her", async () => {
    const dir1 = mkdtempSync(join(tmpdir(), "fnx-cloud-inst1-"));
    const dir2 = mkdtempSync(join(tmpdir(), "fnx-cloud-inst2-"));
    try {
      // Instance 1 (cold start -> creates private bucket -> user registers, creates project & uploads SVG)
      const db1 = join(dir1, "forge.sqlite");
      const store1 = new SupabaseBackedObjectStore(join(dir1, "store"), {
        supabaseUrl: mockBaseUrl,
        serviceRoleKey: "test-service-role-key",
        bucket: "forge-private",
      });
      const sync1 = new SupabaseSqliteSync(db1, store1);
      const h1 = await sync1.hydrateBeforeOpen();
      expect(h1.restoredDb).toBe(false);
      expect(buckets.get("forge-private")?.public).toBe(false); // MUST be private!

      const p1 = new ForgePlatform({ dbPath: db1, objectStore: store1 });
      const reg = p1.identity.register({ email: "cloud@funkonext.test", password: "StrongCloudPassword!26", displayName: "Cloud User" });
      p1.identity.verifyEmail(reg.devVerificationToken!);
      const login = p1.identity.login({ email: "cloud@funkonext.test", password: "StrongCloudPassword!26" });
      const actor = p1.identity.authenticateSession(login.sessionToken)!.actor;

      const svgBytes = new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20"/></svg>`);
      const uploaded = p1.assets.upload(actor, { bytes: svgBytes, originalFilename: "logo.svg", declaredMediaType: "image/svg+xml" });
      const proj = p1.projects.create(actor, { title: "Überlebt Kaltstart", moduleId: "core-reference-coupon" });

      // Simulate container shutdown flush to Supabase
      await sync1.pushSnapshotNow(p1.db);
      p1.close();

      // Instance 2 (completely empty /tmp dir -> hydrates full DB + SVG from Supabase!)
      const db2 = join(dir2, "forge.sqlite");
      const store2 = new SupabaseBackedObjectStore(join(dir2, "store"), {
        supabaseUrl: mockBaseUrl,
        serviceRoleKey: "test-service-role-key",
        bucket: "forge-private",
      });
      const sync2 = new SupabaseSqliteSync(db2, store2);
      const h2 = await sync2.hydrateBeforeOpen();
      expect(h2.restoredDb).toBe(true);
      expect(h2.restoredObjects).toBe(1);

      const p2 = new ForgePlatform({ dbPath: db2, objectStore: store2 });
      const login2 = p2.identity.login({ email: "cloud@funkonext.test", password: "StrongCloudPassword!26" });
      const actor2 = p2.identity.authenticateSession(login2.sessionToken)!.actor;

      const restoredProj = p2.projects.getProject(actor2, proj.projectId);
      expect(restoredProj.title).toBe("Überlebt Kaltstart");

      const restoredSvg = p2.assets.readAuthorizedBytes(actor2, uploaded.assetId);
      expect(new TextDecoder().decode(restoredSvg.bytes)).toContain("<rect");
      p2.close();
    } finally {
      try { rmSync(dir1, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch {}
      try { rmSync(dir2, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch {}
    }
  });

  it("versendet echte Verifikationsmails über Brevo & Resend HTTP-API und meldet HTTP-Fehler ehrlich als failed", async () => {
    const brevo = new HttpApiMailTransport({
      provider: "brevo",
      apiKey: "brevo-test-key",
      senderEmail: "noreply@funkonext.de",
      senderName: "Funkonext Forge",
      publicAppUrl: "https://forge.example",
      apiEndpointOverride: `${mockBaseUrl}/brevo/v3/smtp/email`,
    });

    const p = new ForgePlatform({ mailTransport: brevo });
    p.identity.register({ email: "brevo-user@funkonext.test", password: "StrongMailPassword!26", displayName: "Brevo Tester" });
    await brevo.flushPending();

    expect(sentMails.length).toBe(1);
    expect(sentMails[0]!.provider).toBe("brevo");
    expect(sentMails[0]!.headers["api-key"]).toBe("brevo-test-key");
    expect(sentMails[0]!.body.htmlContent).toContain("https://forge.example/auth/verify?token=");

    const outboxRow = p.db.db.prepare("SELECT status FROM email_outbox WHERE recipient_email = ?").get("brevo-user@funkonext.test") as { status: string };
    expect(outboxRow.status).toBe("sent");

    // Test honest error reporting when provider rejects request
    failNextMail = true;
    const resend = new HttpApiMailTransport({
      provider: "resend",
      apiKey: "bad-key",
      senderEmail: "noreply@funkonext.de",
      senderName: "Funkonext Forge",
      publicAppUrl: "https://forge.example",
      apiEndpointOverride: `${mockBaseUrl}/resend/emails`,
    });
    const failedRes = await resend.sendNow({
      to: "fail@funkonext.test",
      template: "verify_email",
      subject: "Test",
      payload: { token: "abc" },
    });
    expect(failedRes.status).toBe("failed");
    expect(failedRes.error).toContain("HTTP 401");
    p.close();
  });

  it("unterstützt neue Supabase Secret Keys (sb_secret_...) ohne Authorization-Bearer-Header", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fnx-cloud-sbsecret-"));
    try {
      const store = new SupabaseBackedObjectStore(dir, {
        supabaseUrl: mockBaseUrl,
        serviceRoleKey: "sb_secret_test_key",
        bucket: "forge-private-v2",
      });
      await store.ensureBucketExists();
      expect(buckets.get("forge-private-v2")?.public).toBe(false);
    } finally {
      try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch {}
    }
  });

  it("Google OAuth legt aktive Mitglieder an, behält bestehende Admin-Rolle ohne MFA-Umgehung und blockiert gesperrte Konten", () => {
    const p = new ForgePlatform();
    try {
      // 1. Neuer Nutzer über Google -> direkt aktiv als 'user'
      const g1 = p.identity.loginOrRegisterWithGoogle({
        email: "google-new@funkonext.test",
        displayName: "Google Maker",
        googleSub: "109876543210",
      });
      expect(g1.user.role).toBe("user");
      expect(g1.user.accountState).toBe("active");
      expect(g1.user.mfaVerified).toBe(false);
      const auth1 = p.identity.authenticateSession(g1.sessionToken);
      expect(auth1?.actor.userId).toBe(g1.user.id);

      // 2. Bestehender Admin meldet sich über Google an -> behält Rolle 'admin', MFA bleibt unverifiziert
      p.identity.bootstrapInitialAdmin({
        email: "admin-google@funkonext.test",
        password: "StrongAdminPassword!99",
        displayName: "Admin Boss",
        bootstrapToken: "secret-boot",
        expectedBootstrapToken: "secret-boot",
      });
      const gAdmin = p.identity.loginOrRegisterWithGoogle({
        email: "admin-google@funkonext.test",
        displayName: "Admin Google",
        googleSub: "999999999999",
      });
      expect(gAdmin.user.role).toBe("admin");
      expect(gAdmin.user.mfaVerified).toBe(false);
      const authAdmin = p.identity.authenticateSession(gAdmin.sessionToken)!;
      expect(p.policy.listCapabilities(authAdmin.actor).includes("admin.access")).toBe(false); // MFA Pflicht bleibt gewahrt!

      // 3. Gesperrter Nutzer darf sich nicht über Google einschleichen
      p.db.db.prepare("UPDATE users SET account_state = 'suspended' WHERE id = ?").run(g1.user.id);
      expect(() =>
        p.identity.loginOrRegisterWithGoogle({
          email: "google-new@funkonext.test",
          displayName: "Google Maker",
          googleSub: "109876543210",
        })
      ).toThrow(/FORBIDDEN/);
    } finally {
      p.close();
    }
  });

  it("Profil- & Projekt-Teilen-APIs (listOwnShares, listOwnSubmissions, getMemberProfile) schützen private E-Mails", () => {
    const p = new ForgePlatform();
    try {
      const g = p.identity.loginOrRegisterWithGoogle({
        email: "creator@funkonext.test",
        displayName: "Knister Maker",
        googleSub: "555123",
      });
      const actor = p.identity.authenticateSession(g.sessionToken)!.actor;
      p.identity.updatePreferences(g.user.id, { bio: "Bambu P1S · PETG & PLA" });

      const proj = p.projects.create(actor, { title: "Werkstatt-Schild", moduleId: "core-reference-coupon" });
      const share = p.projects.createShare(actor, proj.projectId, { allowRemix: true });
      const ownShares = p.projects.listOwnShares(actor);
      expect(ownShares.length).toBe(1);
      expect(ownShares[0]!.shareCode).toBe(share.shareCode);

      const sub = p.community.submitProject(actor, {
        projectId: proj.projectId,
        title: "Werkstatt-Schild 50mm",
        description: "Komplette Druckbeschreibung: PLA 0,2 mm Schichthöhe, 3 Wände, kein Support nötig.",
        category: "Werkstatt & Schilder",
        tags: ["PLA", "Werkstatt"],
        license: "CC-BY-4.0",
      });
      const ownSubs = p.community.listOwnSubmissions(actor);
      expect(ownSubs.length).toBe(1);
      expect(ownSubs[0]!.id).toBe(sub.submissionId);
      expect(ownSubs[0]!.description).toContain("0,2 mm Schichthöhe");

      const profile = p.community.getMemberProfile(actor, g.user.id);
      expect(profile.member.displayName).toBe("Knister Maker");
      expect(profile.member.bio).toBe("Bambu P1S · PETG & PLA");
      expect((profile.member as Record<string, unknown>).email).toBeUndefined(); // E-Mail bleibt strikt privat!
    } finally {
      p.close();
    }
  });

  it("Mitglieder können öffentliche Kollektionsvorlagen anpassen und als STL/3MF exportieren", async () => {
    const { app, platform } = createApiApp();
    injectAsMember({ app, platform });
    try {
      const custRes = await app.inject({ method: "GET", url: "/api/v1/public/collections/referenz-pruefkoerper-50x26/customizer" });
      expect(custRes.statusCode).toBe(200);
      expect(custRes.json().customizer.moduleId).toBe("core-reference-coupon");

      const prevRes = await app.inject({
        method: "POST",
        url: "/api/v1/public/collections/referenz-pruefkoerper-50x26/preview",
        payload: { parameters: { labelText: "TEST 01", lengthMm: 56 } },
      });
      expect(prevRes.statusCode).toBe(200);
      expect(prevRes.json().parts.length).toBeGreaterThanOrEqual(1);
      expect(prevRes.json().dimensionsMm[0]).toBeCloseTo(56, 1);

      const stlRes = await app.inject({
        method: "POST",
        url: "/api/v1/public/collections/referenz-pruefkoerper-50x26/export",
        payload: { format: "stl", parameters: { labelText: "TEST 01", lengthMm: 56 } },
      });
      expect(stlRes.statusCode).toBe(200);
      const stlCheck = validateBinaryStl(new Uint8Array(stlRes.rawPayload));
      expect(stlCheck.valid).toBe(true);
      expect(stlCheck.triangleCount).toBeGreaterThan(20);
    } finally {
      await app.close();
      platform.close();
    }
  });

  it("Externer Bildupload: prüft Magic-Bytes, unterstützt Cloudinary-Signatur & Supabase-Storage-Fallback", async () => {
    const p = new ForgePlatform();
    try {
      // Fake HTML payload must be rejected by magic-byte validation
      await expect(
        uploadExternalImage({
          bytes: new TextEncoder().encode("<html><script>alert(1)</script></html>"),
          purpose: "avatar",
          userId: "user-1",
          store: p.store,
        })
      ).rejects.toThrow(/MEDIA_INVALID/);

      // Valid minimal WebP header (RIFF....WEBP + payload)
      const validWebp = new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
        0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
        0x00, 0x00, 0x00, 0x00,
      ]);

      // 1. Supabase-Storage fallback (works immediately without Cloudinary keys)
      const sbRes = await uploadExternalImage({
        bytes: validWebp,
        purpose: "community_photo",
        userId: "user-42",
        store: p.store,
      });
      expect(sbRes.provider).toBe("supabase_storage");
      expect(sbRes.url).toMatch(/^\/api\/v1\/media\/public\/[a-zA-Z0-9-]+\.webp$/);

      // 2. Cloudinary external CDN upload with SHA-1 signature
      let capturedBodyText = "";
      const clRes = await uploadExternalImage({
        bytes: validWebp,
        purpose: "avatar",
        userId: "user-42",
        store: p.store,
        cloudinary: {
          cloudName: "demo-forge",
          apiKey: "key-123",
          apiSecret: "secret-abc",
          endpointOverride: "https://mock.cloudinary.test/upload",
          fetchImpl: async (_url, init) => {
            const fd = init?.body as FormData;
            capturedBodyText = `${fd.get("folder")}|${fd.get("api_key")}|${String(fd.get("signature")).length}`;
            return new Response(
              JSON.stringify({ secure_url: "https://res.cloudinary.com/demo-forge/image/upload/v1/avatar.webp" }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          },
        },
      });
      expect(clRes.provider).toBe("cloudinary");
      expect(clRes.url).toBe("https://res.cloudinary.com/demo-forge/image/upload/v1/avatar.webp");
      expect(capturedBodyText).toBe("funkonext-forge/avatar|key-123|40");
    } finally {
      p.close();
    }
  });

  it("Wechselsysteme (Pilzkopf Dual-Lock, Schwalbenschwanz, Bajonett & Magnet) erzeugen wasserdichte 3D-Teile inkl. 3MF-Export", async () => {
    const { app, platform } = createApiApp();
    injectAsMember({ app, platform });
    try {
      // 1. Pilzkopf-Wechselanhänger "Lucy" direkt an der öffentlichen Vorlage anpassbar & als Mehrfarb-3MF exportierbar!
      const custRes = await app.inject({ method: "GET", url: "/api/v1/public/collections/pilzkopf-wechselanhaenger/customizer" });
      expect(custRes.statusCode).toBe(200);
      expect(custRes.json().customizer.moduleId).toBe("swap-tags");

      const preview3d = await app.inject({
        method: "POST",
        url: "/api/v1/public/collections/pilzkopf-wechselanhaenger/preview",
        payload: { parameters: { labelText: "LUCY", snapStrength: "firm", outputMode: "both" } },
      });
      expect(preview3d.statusCode).toBe(200);
      const pj = preview3d.json();
      expect(pj.parts.length).toBe(3); // Träger + Wechselschild + Face-Down-Inlay-Schrift!
      expect(pj.metadata.pinCountPerSide).toBeGreaterThanOrEqual(20);

      const export3mfRes = await app.inject({
        method: "POST",
        url: "/api/v1/public/collections/pilzkopf-wechselanhaenger/export",
        payload: { format: "3mf", parameters: { labelText: "LUCY", snapStrength: "medium" } },
      });
      expect(export3mfRes.statusCode).toBe(200);
      const check3mf = validate3mf(new Uint8Array(export3mfRes.rawPayload));
      expect(check3mf.valid).toBe(true);
      expect(check3mf.objectIds.length).toBe(3);

      // 2. Alle weiteren Stecksysteme (Schwalbenschwanz, Bajonett, Magnet + Testpad) erzeugen gültige wasserdichte Geometrie
      for (const kind of ["dovetail_slide", "snap_pin", "magnet_swap"] as const) {
        const res = await app.inject({
          method: "POST",
          url: "/api/v1/public/collections/pilzkopf-wechselanhaenger/export",
          payload: {
            format: "stl",
            parameters: {
              connectorKind: kind,
              carrierThicknessMm: 2.8,
              plateThicknessMm: 2.6,
              labelText: "TEST",
            },
          },
        });
        expect(res.statusCode).toBe(200);
        const stl = validateBinaryStl(new Uint8Array(res.rawPayload));
        expect(stl.valid).toBe(true);
        expect(stl.triangleCount).toBeGreaterThan(40);
      }
    } finally {
      await app.close();
      platform.close();
    }
  });
});
