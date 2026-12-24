import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ForgePlatform,
  HttpApiMailTransport,
  SupabaseBackedObjectStore,
  SupabaseSqliteSync,
  UnavailableMailTransport,
  deleteCloudinaryImage,
  evaluateContentSafety, newContentCheckRun,
  generateTotpCode,
} from "../packages/core/src/index.js";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { resolveRouteSeo } from "../apps/api/src/seo.js";
import { memberHeaders } from "./member.js";

const PASSWORD = "Password1234!";
const DAY = 24 * 3600_000;
const PNG = new Uint8Array(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
);

describe("Server-Befunde: Serien, Datenschutz, Filter, Limits, Cloud-Sync", () => {
  let api: ApiAppResult;
  type Session = { cookies: Record<string, string>; headers: Record<string, string>; userId: string };

  const call = async (
    method: "GET" | "POST" | "PATCH",
    url: string,
    s?: Session,
    payload?: unknown,
    headers: Record<string, string> = {}
  ) => {
    const res = await api.app.inject({
      method,
      url: `/api/v1${url}`,
      cookies: s?.cookies,
      headers: { ...s?.headers, ...headers },
      payload: payload as object,
    });
    const json = String(res.headers["content-type"]).includes("json") && !res.headers["content-encoding"];
    return { status: res.statusCode, body: json ? res.json() : undefined, res };
  };

  const login = async (email: string): Promise<Session> => {
    const res = await api.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
    return {
      cookies: { fnx_session: res.cookies.find((c) => c.name === "fnx_session")!.value },
      headers: { "x-csrf-token": res.json().csrfToken },
      userId: res.json().user.id,
    };
  };

  const member = async (email: string, displayName = "Mitglied") => {
    const reg = await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName });
    await call("POST", "/auth/verify-email", undefined, { token: reg.body.devVerificationToken });
    return login(email);
  };

  const project = async (s: Session) => {
    const moduleId = "organizer-systems";
    const res = await call("POST", "/projects", s, {
      title: "Serie",
      moduleId,
      moduleVersion: "1.0.0",
      parameters: { ...api.platform.registry.get(moduleId)!.defaultParameters, organizerFamily: "cable_tag", labelText: "A" },
    });
    expect(res.status).toBe(201);
    return res.body as { projectId: string; revisionId: string };
  };

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
  });
  afterAll(async () => {
    await api.app.close();
    api.platform.close();
  });

  describe("CSV-Serien (S6)", () => {
    it("lehnt übergroße Tabellen schon in der Vorschau ab und übergroße Mengen vor dem Bauen", async () => {
      const s = await member("batch-limit@server.test");
      const { projectId } = await project(s);
      const rows = (n: number, qty: number) => ["Text;Menge", ...Array.from({ length: n }, (_, i) => `T${i};${qty}`)].join("\n");

      const preview = await call("POST", `/projects/${projectId}/csv-batch/preview`, s, { csvText: rows(501, 1) });
      expect([preview.status, preview.body.code]).toEqual([400, "CORE.BATCH_TOO_LARGE"]);
      const started = performance.now();
      const run = await call("POST", `/projects/${projectId}/csv-batch/run`, s, { csvText: rows(3, 200) });
      expect([run.status, run.body.code]).toEqual([400, "CORE.BATCH_TOO_LARGE"]);
      expect(performance.now() - started).toBeLessThan(1500);
      const raw = await call("POST", "/batches", s, {
        projectId,
        title: "x",
        format: "stl",
        variants: Array.from({ length: 501 }, (_, i) => ({ itemId: `${i}`, filename: `${i}.stl`, parameterOverrides: {} })),
      });
      expect(raw.body.code).toBe("CORE.BATCH_TOO_LARGE");
    });

    it("liefert alle Exemplare, isoliert verbotene Zeilen und lässt je Mitglied nur eine Serie laufen", async () => {
      const s = await member("batch-run@server.test");
      const { projectId } = await project(s);
      const csvText = "Text;Menge\nKabel 1;3\nSieg Heil;1\nKabel 2;1";
      const results = await Promise.all(
        [1, 2].map(() => call("POST", `/projects/${projectId}/csv-batch/run`, s, { csvText }))
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 429]);
      const ok = results.find((r) => r.status === 201)!;
      expect(ok.body.succeededCount).toBe(4);
      expect(ok.body.previewSummary.invalidRows).toBe(1);

      const zip = await call("GET", `/batches/${ok.body.batchId}/download`, s);
      const files = Object.keys(unzipSync(new Uint8Array(zip.res.rawPayload)));
      expect(files.filter((f) => f.startsWith("items/"))).toHaveLength(4);

      // The raw endpoint must not be a way around the filter either
      const raw = await call("POST", "/batches", s, {
        projectId,
        title: "x",
        format: "stl",
        variants: ["gut", "Hakenkreuz", "auch gut"].map((labelText, i) => ({
          itemId: `${i}`,
          filename: "gleich.stl",
          parameterOverrides: { labelText },
        })),
      });
      const items = raw.body.items as Array<{ status: string; filename: string }>;
      expect(items.map((i) => i.status)).toEqual(["succeeded", "failed", "succeeded"]);
      expect(items[0]!.filename).not.toBe(items[2]!.filename);
    });

    it("blockiert andere Anfragen während einer Serie nicht", async () => {
      const s = await member("batch-yield@server.test");
      const { projectId } = await project(s);
      const csvText = ["Text", ...Array.from({ length: 40 }, (_, i) => `Nr ${i}`)].join("\n");
      let running = true;
      const batch = call("POST", `/projects/${projectId}/csv-batch/run`, s, { csvText }).finally(() => (running = false));
      let answered = 0;
      while (running) {
        await call("GET", "/health");
        // Injected requests never touch the event loop by themselves, real ones do
        await new Promise((resolve) => setImmediate(resolve));
        answered++;
      }
      expect((await batch).body.succeededCount).toBe(40);
      expect(answered).toBeGreaterThan(10);
    });
  });

  describe("Kontolöschung und Datenexport (S7)", () => {
    it("löscht Konto, Projekte, Dateien und Beiträge erst nach der Frist und hinterlässt nirgends die Nutzer-ID", async () => {
      const owner = await member("purge@server.test", "Petra Purge");
      const other = await member("bleibt@server.test", "Bleibt");
      const db = api.platform.db.db;
      const { projectId, revisionId } = await project(owner);
      const actor = api.platform.identity.authenticateSession(owner.cookies.fnx_session)!.actor;
      api.platform.assets.upload(actor, { bytes: PNG, originalFilename: "foto.png", declaredMediaType: "image/png" });
      const assetKey = (db.prepare("SELECT storage_key AS k FROM assets WHERE owner_id = ?").get(owner.userId) as { k: string }).k;
      expect((await call("POST", `/projects/${projectId}/exports`, owner, { format: "stl", revisionId })).status).toBe(201);
      const avatar = api.platform.store.put("public-media", PNG);
      db.prepare("UPDATE users SET avatar_url = ? WHERE id = ?").run(
        `/api/v1/media/public/${avatar.storageKey.split("/")[1]}.png`,
        owner.userId
      );

      const now = new Date().toISOString();
      const post = (id: string, author: string, proj: string) => {
        db.prepare(
          `INSERT INTO community_submissions (id, author_id, project_id, source_revision_id, publication_revision_id, title, description, category, license, snapshot_json, snapshot_digest, submission_state, created_at, updated_at)
           VALUES (?, ?, ?, 'r', 'r', 't', 'd', 'c', 'CC', '{}', ?, 'approved', ?, ?)`
        ).run(`sub-${id}`, author, proj, id, now, now);
        db.prepare(
          `INSERT INTO community_posts (id, submission_id, author_id, module_id, post_kind, title, description, category, license, snapshot_json, snapshot_digest, created_at, updated_at)
           VALUES (?, ?, ?, 'organizer-systems', 'model_recipe', 't', 'd', 'c', 'CC', '{"parameters":{}}', ?, ?, ?)`
        ).run(id, `sub-${id}`, author, id, now, now);
      };
      post("post-owner", owner.userId, projectId);
      post("post-other", other.userId, (await project(other)).projectId);
      expect((await call("POST", "/community/posts/post-other/reactions", owner, {})).status).toBe(200);
      expect((await call("POST", "/community/posts/post-other/comments", owner, { body: "Schön" })).status).toBeLessThan(300);
      expect((await call("POST", `/community/makers/${other.userId}/follow`, owner, {})).status).toBeLessThan(300);
      const make = { targetType: "community_post", targetId: "post-owner", printerName: "P", materialName: "PLA", nozzleMm: 0.4, fitRating: "perfect", printNote: "Fremder Nachdruck" };
      expect((await call("POST", "/community/makes", other, make)).status).toBeLessThan(300);
      expect((await call("POST", "/community/saved/toggle", other, { itemType: "community_post", targetId: "post-owner" })).status).toBeLessThan(300);

      const data = (await call("POST", "/privacy/export", owner)).body;
      expect(data.user.email).toBe("purge@server.test");
      expect(data.projectRevisions).toHaveLength(1);
      expect(data.communityPosts).toHaveLength(1);
      expect(data.communityComments[0].body).toBe("Schön");
      const photo = data.files.find((f: { name: string }) => f.name === "foto.png");
      expect((await call("GET", photo.downloadPath.replace("/api/v1", ""), owner)).status).toBe(200);
      expect(JSON.stringify(data)).not.toMatch(/password_hash|scrypt|token_hash|csrf|storage_key/);

      const request = (await call("POST", "/privacy/delete-request", owner)).body;
      expect(Date.parse(request.deletionScheduledFor) - Date.parse(request.deletionRequestedAt)).toBe(30 * DAY);
      expect((await call("GET", "/auth/me", owner)).body.user.deletionScheduledFor).toBe(request.deletionScheduledFor);

      expect(await api.platform.accounts.purgeDueAccounts(new Date(Date.now() + 29 * DAY))).toEqual({ purged: 0 });
      expect(await api.platform.accounts.purgeDueAccounts(new Date(Date.now() + 31 * DAY))).toEqual({ purged: 1 });

      expect(api.platform.store.get(assetKey)).toBeNull();
      expect(api.platform.store.get(avatar.storageKey)).toBeNull();
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      expect((db.prepare("SELECT likes_count AS n FROM community_posts WHERE id = 'post-other'").get() as { n: number }).n).toBe(0);
      const leftovers: string[] = [];
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>) {
        const text = JSON.stringify(db.prepare(`SELECT * FROM ${name}`).all());
        if (text.includes(owner.userId) || text.includes("purge@server.test") || text.includes("Petra Purge")) leftovers.push(name);
      }
      expect(leftovers).toEqual([]);
      expect((await call("GET", "/projects", owner)).status).toBe(401);
      expect((await call("GET", "/community/saved", other)).status).toBe(200);
      expect((await call("GET", "/community/posts", other)).status).toBe(200);
      // What others wrote about the deleted post is theirs
      const makes = (await call("GET", "/community/makes", other)).body.items as Array<{ printNote: string; targetTitle: string }>;
      expect(makes.find((m) => m.printNote === "Fremder Nachdruck")?.targetTitle).toBe("Gelöschter Beitrag");
    });

    it("hält einen Löschantrag auch aufrecht, wenn das Team das Konto sperrt", async () => {
      const s = await member("gesperrt@server.test");
      await call("POST", "/privacy/delete-request", s);
      const { platform } = api;
      const admin = { userId: null, role: "admin", accountState: "active", mfaEnabled: true, mfaVerified: true, moderatorScopes: [] };
      const original = platform.policy.assert;
      platform.policy.assert = (() => {}) as never;
      try {
        platform.admin.setAccountState(admin as never, s.userId, "suspended", "Test");
      } finally {
        platform.policy.assert = original;
      }
      expect(await platform.accounts.purgeDueAccounts(new Date(Date.now() + 31 * DAY))).toEqual({ purged: 1 });
    });

    it("löscht weder zurückgezogene Anträge noch den letzten Admin, Teamentscheidungen bleiben erhalten", async () => {
      const boot = api.platform.identity.bootstrapInitialAdmin({
        email: "chef@server.test",
        password: PASSWORD,
        displayName: "Chef",
        bootstrapToken: "t",
        expectedBootstrapToken: "t",
      });
      const db = api.platform.db.db;
      expect(() => api.platform.identity.requestAccountDeletion(boot.userId)).toThrow(/LAST_ADMIN/);
      db.prepare("UPDATE users SET account_state = 'deletion_pending', deletion_requested_at = '2020-01-01' WHERE id = ?").run(boot.userId);
      expect(await api.platform.accounts.purgeDueAccounts()).toEqual({ purged: 0 });
      db.prepare("UPDATE users SET account_state = 'active', deletion_requested_at = NULL WHERE id = ?").run(boot.userId);

      const undecided = await member("zurueck@server.test");
      await call("POST", "/privacy/delete-request", undecided);
      await call("POST", "/privacy/delete-cancel", undecided);
      const mod = await member("mod@server.test");
      const now = new Date().toISOString();
      db.prepare("INSERT INTO moderation_cases (id, case_type, target_id, created_at, updated_at) VALUES ('case-1', 'report', 'x', ?, ?)").run(now, now);
      db.prepare(
        "INSERT INTO moderation_decisions (id, case_id, actor_id, target_version, rule_version, action, effect, created_at) VALUES ('dec-1', 'case-1', ?, '1', '1', 'reject', 'none', ?)"
      ).run(mod.userId, now);
      await call("POST", "/privacy/delete-request", mod);
      expect(await api.platform.accounts.purgeDueAccounts(new Date(Date.now() + 31 * DAY))).toEqual({ purged: 1 });
      expect({ ...(db.prepare("SELECT actor_id FROM moderation_decisions WHERE id = 'dec-1'").get() as object) }).toEqual({
        actor_id: "deleted-user",
      });
      expect({ ...(db.prepare("SELECT account_state FROM users WHERE id = ?").get(undecided.userId) as object) }).toEqual({
        account_state: "active",
      });
    });

    it("löscht Cloudinary-Bilder nur aus dem eigenen Ordner", async () => {
      const calls: string[] = [];
      const cfg = {
        cloudName: "demo",
        apiKey: "k",
        apiSecret: "s",
        fetchImpl: (async (url: string, init: RequestInit) => {
          calls.push(`${url} ${(init.body as URLSearchParams).get("public_id")}`);
          return new Response("{}");
        }) as unknown as typeof fetch,
      };
      await deleteCloudinaryImage("https://res.cloudinary.com/demo/image/upload/v17/funkonext-forge/avatar/abc.webp", cfg);
      await deleteCloudinaryImage("https://res.cloudinary.com/demo/image/upload/v17/fremd/abc.webp", cfg);
      await deleteCloudinaryImage("https://evil.test/funkonext-forge/avatar/abc.webp", cfg);
      expect(calls).toEqual(["https://api.cloudinary.com/v1_1/demo/image/destroy funkonext-forge/avatar/abc"]);
    });
  });

  describe("Inhaltsfilter (S8)", () => {
    it.each([
      "Mein Kampfsport-Verein",
      "Mein Kampfhund",
      "White Powerbank",
      "Combat 18650 Akku",
      "Haken Kreuzschlitz M4",
      "1515",
      "Regal 15-15",
      "Blut und Ehrenamt",
      "Basis",
      "Wasser",
      "Passung H7",
    ])("lässt „%s“ zu", (text) => {
      expect(evaluateContentSafety([text]).blocked).toBe(false);
    });

    it.each([
      "Hakenkreuz",
      "H.A.K.E.N.K.R.E.U.Z",
      "H4k3nkr3uz",
      "Haken-Kreuze",
      "Hakenkreuzfahne",
      "S i e g  H e i l",
      "sieg-heil!",
      "xxsiegheilxx",
      "Mein Kampf",
      "Mein  Kampf 2",
      "White Power",
      "Combat 18",
      "1s1s",
      "I.S.I.S.",
      "h4m4s",
      "1488",
      "Waffen-SS",
      "Sieg Heillll",
      "Juden rausxxx",
    ])("blockiert „%s“", (text) => {
      expect(evaluateContentSafety([text]).blocked).toBe(true);
    });

    it("bleibt auch bei sehr vielen und sehr langen Texten schnell und lässt nichts ungeprüft", async () => {
      const headers = memberHeaders(api, "viel-text@test.local");
      const preview = (parameters: Record<string, unknown>) =>
        api.app.inject({ method: "POST", url: "/api/v1/public/collections/spiel-pokerchip-klassisch/preview", headers, payload: { parameters } });
      const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i.toString(36)}x`);
      const many = words(40_000);
      const started = Date.now();
      expect((await preview({ note: many })).statusCode).toBe(200);
      expect((await preview({ note: "ab c,".repeat(400_000) })).statusCode).toBe(200);
      expect((await preview({ note: [...many, "Sieg Heil"] })).json().code).toBe("CORE.CONTENT_BLOCKED");
      expect((await preview({ note: `${"ab c,".repeat(400_000)} Hakenkreuz` })).json().code).toBe("CORE.CONTENT_BLOCKED");
      // Repetitions are checked once and do not count
      expect((await preview({ note: Array.from({ length: 6 }, () => many).flat() })).statusCode).toBe(200);
      expect((await preview({ note: words(110_000) })).json().code).toBe("CORE.TOO_MUCH_TEXT");
      expect((await preview({ note: "ab c,".repeat(900_000) })).json().code).toBe("CORE.TOO_MUCH_TEXT");
      expect(Date.now() - started).toBeLessThan(12_000);
    }, 30_000);

    it("zählt Zeichen so, wie sie geprüft werden, und bleibt bei vielen Zufallstreffern schnell", () => {
      // One character of this kind stands for 18 letters
      const started = Date.now();
      expect(() => evaluateContentSafety(["\uFDFA".repeat(400_000)])).toThrow("CORE.TOO_MUCH_TEXT");
      const coincidences = ["sieg heilpraxis", "mein kampfsport", "white powerbank", "haken kreuzschlitz", "adolf hitlerisch", "juden rauschen", "blut undehrenamt"].join(", ");
      expect(evaluateContentSafety([`${coincidences} ${"ab c,".repeat(600_000)}`]).blocked).toBe(false);
      expect(Date.now() - started).toBeLessThan(5_000);
      // Accents and look-alikes are found across the pieces a long text is checked in
      for (const word of ["Hake\u0301nkreuz", "H\u0430kenkreuz", "Sieg Heil"]) {
        for (const filler of ["x ", "\u00e9", "\u{1F600}"]) {
          for (let shift = 0; shift < 14; shift++) {
            const text = `${filler.repeat(Math.floor(8_180 / filler.length))}${".".repeat(shift)} ${word}`;
            expect(evaluateContentSafety([text]).blocked, `${word} ${filler} ${shift}`).toBe(true);
          }
        }
      }
    });

    it("rechnet Texte, die sich mehrere Zeilen teilen, nur einmal und zählt sie zusammen", () => {
      const run = newContentCheckRun();
      const shared = "ab c,".repeat(200_000);
      for (let i = 0; i < 500; i++) expect(evaluateContentSafety([shared, `Zeile ${i}`], run).blocked).toBe(false);
      expect(evaluateContentSafety([shared, "Sieg Heil"], run).blocked).toBe(true);
      expect(run.characters).toBeLessThan(1_010_000);
      expect(() => evaluateContentSafety(["xy z,".repeat(700_000)], run)).toThrow("CORE.TOO_MUCH_TEXT");
    });

    it("prüft auch Profilnamen und Projekttitel", async () => {
      const reg = await call("POST", "/auth/register", undefined, { email: "boese@server.test", password: PASSWORD, displayName: "Sieg Heil" });
      expect(reg.body.code).toBe("CORE.CONTENT_BLOCKED");
      const s = await member("profil@server.test");
      expect((await call("PATCH", "/auth/preferences", s, { displayName: "Hakenkreuz" })).status).toBe(400);
      expect((await call("PATCH", "/auth/preferences", s, { bio: "Heil Hitler" })).status).toBe(400);
      expect((await call("PATCH", "/auth/preferences", s, { displayName: "Anna", bio: "Mein Kampfsport-Verein" })).status).toBe(200);
      const { projectId } = await project(s);
      expect((await call("PATCH", `/projects/${projectId}`, s, { title: "Hakenkreuz" })).status).toBe(400);
      const google = api.platform.identity.loginOrRegisterWithGoogle({ email: "g@server.test", displayName: "Sieg Heil", googleSub: "g" });
      expect(google.user.displayName).toBe("Mitglied");
    });
  });

  describe("Limits je Besucher (S9)", () => {
    const report = {
      reporterName: "Max",
      reporterEmail: "m@x.test",
      targetUrlOrSlug: "abc",
      reasonCategory: "trademark",
      description: "Ausreichend lange Beschreibung",
      goodFaithConfirmed: true,
    };

    it("zählt hinter dem Proxy je echter Adresse, vertraut dem Header aber nur nach ausdrücklicher Einstellung", async () => {
      const send = (ip: string) => call("POST", "/public/takedown-reports", undefined, report, { "cf-connecting-ip": ip });
      process.env.FORGE_CLIENT_IP_HEADER = "cf-connecting-ip";
      try {
        for (let i = 0; i < 12; i++) expect((await send("203.0.113.1")).status).toBe(201);
        expect((await send("203.0.113.1")).status).toBe(429);
        expect((await send("203.0.113.2")).status).toBe(201);
      } finally {
        delete process.env.FORGE_CLIENT_IP_HEADER;
      }
      for (let i = 0; i < 12; i++) await send(`198.51.100.${i}`);
      expect((await send("198.51.100.99")).status).toBe(429);
    });

    it("lässt sich von einer fremden Adresse nicht zum Aussperren benutzen, begrenzt Codeversuche aber insgesamt", async () => {
      const id = api.platform.identity;
      const s = await member("lockout@server.test");
      const { secret } = id.enrollMfa(s.userId);
      id.verifyAndActivateMfa(s.userId, "none", generateTotpCode(secret));
      const attempt = (ip: string, code = "000000") => {
        try {
          return id.login({ email: "lockout@server.test", password: PASSWORD, totpCode: code, ip }).user.mfaVerified ? "ok" : "no";
        } catch (err) {
          return (err as Error).message.split(":")[0];
        }
      };
      for (let i = 0; i < 5; i++) expect(attempt("attacker")).toBe("CORE.MFA_INVALID_CODE");
      expect(attempt("attacker")).toBe("CORE.RATE_LIMIT_MFA");
      expect(attempt("owner", generateTotpCode(secret))).toBe("ok");

      // Right password from the attacker's address must not earn the trust reserved for the owner's address
      const answers = Array.from({ length: 30 }, (_, i) => attempt(`bot-${i}`));
      expect(answers.filter((a) => a === "CORE.MFA_INVALID_CODE")).toHaveLength(20);
      expect(attempt("owner", generateTotpCode(secret))).toBe("ok");
    });

    it("lässt den Inhaber auch während eines verteilten Angriffs von seinem Anschluss aus hinein", async () => {
      const id = api.platform.identity;
      await member("verteilt@server.test");
      const attempt = (ip: string, password: string) => {
        try {
          id.login({ email: "verteilt@server.test", password, ip });
          return "ok";
        } catch (err) {
          return (err as Error).message.split(":")[0];
        }
      };
      expect(attempt("zuhause", PASSWORD)).toBe("ok");
      const answers = Array.from({ length: 80 }, (_, i) => attempt(`bot-${i}`, "falsch"));
      expect(answers.filter((a) => a === "CORE.INVALID_CREDENTIALS")).toHaveLength(50);
      expect(attempt("zuhause", PASSWORD)).toBe("ok");
      // Signing in often is not an attack
      for (let i = 0; i < 20; i++) expect(attempt("zuhause", PASSWORD)).toBe("ok");
    });

    it("behandelt ein IPv6-Netz wie einen einzelnen Besucher", async () => {
      process.env.FORGE_CLIENT_IP_HEADER = "cf-connecting-ip";
      try {
        const send = (ip: string) => call("POST", "/public/takedown-reports", undefined, report, { "cf-connecting-ip": ip });
        for (let i = 0; i < 12; i++) expect((await send(`2001:db8:1:2::${i + 1}`)).status).toBe(201);
        expect((await send("2001:db8:1:2:aaaa::1")).status).toBe(429);
        expect((await send("2001:db8:1:3::1")).status).toBe(201);
      } finally {
        delete process.env.FORGE_CLIENT_IP_HEADER;
      }
    });
  });

  describe("Zweiter Faktor und unbestätigte Konten", () => {
    it("lässt den alten Faktor gelten, bis der neue bestätigt ist", async () => {
      const id = api.platform.identity;
      const s = await member("wechsel@server.test");
      const enroll = async () => (await call("POST", "/auth/mfa/enroll", s)).body as { secret: string; recoveryCodes: string[] };
      const ok = (proof: { totpCode?: string; recoveryCode?: string }) => {
        try {
          return id.login({ email: "wechsel@server.test", password: PASSWORD, ip: "x", ...proof }).user.mfaVerified;
        } catch {
          return false;
        }
      };
      const first = await enroll();
      expect((await call("POST", "/auth/mfa/verify", s, { code: generateTotpCode(first.secret) })).status).toBe(200);

      const second = await enroll(); // ... and the member closes the dialog
      expect(ok({ totpCode: generateTotpCode(first.secret) })).toBe(true);
      expect(ok({ recoveryCode: first.recoveryCodes[0] })).toBe(true);
      expect(ok({ recoveryCode: second.recoveryCodes[0] })).toBe(false);

      expect((await call("POST", "/auth/mfa/verify", s, { code: generateTotpCode(second.secret) })).status).toBe(200);
      expect(ok({ recoveryCode: first.recoveryCodes[1] })).toBe(false);
      expect(ok({ recoveryCode: second.recoveryCodes[0] })).toBe(true);
    });

    it("gibt ein fremd registriertes Konto beim Passwort-Reset ohne alte Zugänge an den Inhaber der Adresse", async () => {
      const email = "opfer@server.test";
      await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName: "Fremd" });
      const attacker = await login(email);
      const db = api.platform.db.db;
      db.prepare("UPDATE users SET mfa_enabled = 1, mfa_secret = 'JBSWY3DPEHPK3PXP' WHERE email = ?").run(email);
      const reset = await call("POST", "/auth/password/reset-request", undefined, { email });
      const newPassword = "NeuesPasswort99";
      expect((await call("POST", "/auth/password/reset-confirm", undefined, { token: reset.body.devResetToken, newPassword })).status).toBe(200);
      expect((await call("GET", "/auth/sessions", attacker)).status).toBe(401);
      const session = api.platform.identity.login({ email, password: newPassword });
      expect([session.user.accountState, session.user.mfaEnabled]).toEqual(["active", false]);
    });
  });

  describe("Konten nicht erratbar, CORS geschlossen (K1), Mail-Links vollständig", () => {
    const mailbox = () => {
      const sent: Array<{ to: string; text: string }> = [];
      const transport = new HttpApiMailTransport({
        provider: "brevo",
        apiKey: "k",
        senderEmail: "a@b.test",
        senderName: "n",
        publicAppUrl: "https://forge.test",
        fetchImpl: (async (_url: string, init: RequestInit) => {
          const body = JSON.parse(String(init.body));
          sent.push({ to: body.to[0].email, text: body.textContent });
          return new Response("{}");
        }) as unknown as typeof fetch,
      });
      return { sent, transport };
    };

    it("antwortet bei vergebener und freier Adresse gleich", () => {
      for (const mailTransport of [mailbox().transport, new UnavailableMailTransport()]) {
        const p = new ForgePlatform({ mailTransport });
        const answer = () => JSON.stringify(p.identity.registerPublic({ email: "neu@mail.test", password: PASSWORD, displayName: "A" }));
        expect(answer()).toBe(answer());
        for (const ask of [(e: string) => p.identity.requestPasswordReset(e), (e: string) => p.identity.resendVerification(e)]) {
          expect(JSON.stringify(ask("gibtsnicht@mail.test"))).toBe(JSON.stringify(ask("neu@mail.test")));
        }
        p.close();
      }
    });

    it("verschickt funktionierende Links, ohne den Token in der Datenbank abzulegen", async () => {
      const { sent, transport } = mailbox();
      const p = new ForgePlatform({ mailTransport: transport });
      const input = { email: "klick@mail.test", password: PASSWORD, displayName: "K" };
      p.identity.registerPublic(input);
      p.identity.registerPublic(input);
      p.identity.requestPasswordReset(input.email);
      await transport.flushPending();
      const [verify, exists, reset] = sent.map((m) => m.text);
      const token = (text: string) => new URL(/https\S+/.exec(text)![0]).searchParams.get("token")!;
      expect(exists).toContain("bereits ein Konto");
      expect(p.identity.verifyEmail(token(verify!)).verified).toBe(true);
      expect(p.identity.confirmPasswordReset(token(reset!), "NeuesPasswort99").ok).toBe(true);
      const stored = JSON.stringify(p.db.db.prepare("SELECT * FROM email_outbox").all());
      expect(stored).not.toContain(token(verify!));
      expect(stored).not.toContain(token(reset!));
      p.close();
    });

    it("gibt fremden Websites keinen Zugriff mit Anmeldedaten", async () => {
      const evil = await call("GET", "/health", undefined, undefined, { origin: "https://evil.test" });
      expect(evil.res.headers["access-control-allow-origin"]).toBeUndefined();
      process.env.PUBLIC_APP_URL = "https://forge.test";
      try {
        const own = await call("GET", "/health", undefined, undefined, { origin: "https://forge.test" });
        expect(own.res.headers["access-control-allow-origin"]).toBe("https://forge.test");
      } finally {
        delete process.env.PUBLIC_APP_URL;
      }
    });
  });

  describe("Cache und Datenmenge (F2, F8)", () => {
    it("bindet Vorschaubilder an ihren Inhalt und hält veraltete Adressen nur kurz", async () => {
      const detail = async (slug: string) => (await call("GET", `/public/collections/${slug}`)).body.item.thumbnailUrl.replace("/api/v1", "") as string;
      const path = await detail("hinge-box-klassisch");
      const current = await call("GET", path);
      expect(current.res.headers["cache-control"]).toContain("immutable");
      for (const old of [path.replace(/v=.*/, "v=v5"), path.replace(/\?.*/, "")]) {
        expect((await call("GET", old)).res.headers["cache-control"]).toBe("public, max-age=300");
      }
      expect((await call("GET", path, undefined, undefined, { "if-none-match": String(current.res.headers.etag) })).status).toBe(304);

      const slug = "referenz-pruefkoerper-50x26";
      const before = await detail(slug);
      const oldTag = String((await call("GET", before)).res.headers.etag);
      api.platform.db.db
        .prepare("UPDATE public_catalog_entries SET recipe_snapshot_json = json_set(recipe_snapshot_json, '$.parameters.neu', 1) WHERE slug = ?")
        .run(slug);
      const after = await detail(slug);
      expect(after).not.toBe(before);
      expect((await call("GET", after, undefined, undefined, { "if-none-match": oldTag })).status).toBe(200);
    });

    it("liefert Kataloglisten ohne eingebettete SVGs und komprimiert, Anmeldedaten unkomprimiert", async () => {
      const list = await call("GET", "/public/collections?limit=48");
      expect(list.body.items[0].previewSvg).toBeUndefined();
      expect(list.res.rawPayload.length).toBeLessThan(80_000);
      const br = await call("GET", "/public/collections?limit=48", undefined, undefined, { "accept-encoding": "gzip, br" });
      expect(br.res.headers["content-encoding"]).toBe("br");
      expect(br.res.rawPayload.length).toBeLessThan(list.res.rawPayload.length / 3);
      expect(JSON.parse(brotliDecompressSync(br.res.rawPayload).toString())).toEqual(list.body);
      const s = await member("brotli@server.test");
      expect((await call("GET", "/auth/me", s, undefined, { "accept-encoding": "br" })).res.headers["content-encoding"]).toBeUndefined();
      const templates = (await call("GET", "/din-signs/templates", s)).body.items as Array<{ thumbnailUrl: string }>;
      expect(templates.every((t) => /\?v=[0-9a-f]{16}$/.test(t.thumbnailUrl))).toBe(true);
    });
  });

  it("meldet unbekannte Seiten als 404, alle Seiten der Oberfläche aber als 200", () => {
    const status = (path: string) => resolveRouteSeo(api.platform, path, "https://forge.test").statusCode;
    const app = readFileSync(new URL("../apps/web/src/App.tsx", import.meta.url), "utf8");
    const routes = [...app.matchAll(/route (?:===|\.startsWith\() ?"(\/[^"]*)"/g)].map((m) => m[1]!);
    for (const route of new Set([...routes, "/moderation", "/admin", "/admin/users"])) expect([route, status(route)]).toEqual([route, 200]);
    for (const route of ["/gibtsnicht", "/application", "/collections/gibtsnicht"]) expect([route, status(route)]).toEqual([route, 404]);
  });

  describe("Freigabe-Vorschau", () => {
    it("zeigt Inhabern des Codes die freigegebene Version, anderen nichts", async () => {
      const owner = await member("teilt@server.test");
      const guest = await member("schaut@server.test");
      const { projectId, revisionId } = await project(owner);
      const share = (await call("POST", `/projects/${projectId}/shares`, owner, { revisionId })).body;
      const ok = await call("POST", `/projects/${projectId}/geometry/preview`, guest, { shareCode: share.shareCode });
      expect(ok.status).toBe(200);
      expect(ok.body.parts.length).toBeGreaterThan(0);
      const stranger = await member("fremd@server.test");
      expect((await call("POST", `/projects/${projectId}/geometry/preview`, stranger, { shareCode: "falsch" })).status).toBe(403);
    });
  });

  describe("Cloud-Sync (S10)", () => {
    /** Behaves like Supabase Storage: pages of at most 1000 and HTTP 400 with a 404 body for missing objects. */
    const bucket = () => {
      const objects = new Map<string, Uint8Array>();
      let broken = false;
      const fetchImpl = (async (url: string, init: RequestInit = {}) => {
        const { pathname } = new URL(url);
        if (pathname.includes("/bucket/")) return new Response("{}");
        if (broken) return new Response('{"statusCode":"400","error":"InvalidRequest"}', { status: 400 });
        if (pathname.includes("/object/list/")) {
          const { prefix, limit, offset } = JSON.parse(String(init.body));
          const names = [...objects.keys()].filter((k) => k.startsWith(`${prefix}/`)).sort();
          return Response.json(
            names.slice(offset, offset + Math.min(limit, 1000)).map((k) => ({ id: k, name: k.slice(prefix.length + 1) }))
          );
        }
        if (init.method === "DELETE") {
          for (const k of JSON.parse(String(init.body)).prefixes) objects.delete(k);
          return new Response("[]");
        }
        const key = pathname.split("/object/forge/")[1]!;
        if (init.method === "POST") {
          objects.set(key, new Uint8Array(init.body as unknown as Buffer));
          return new Response("{}");
        }
        const data = objects.get(key);
        return data ? new Response(Buffer.from(data)) : new Response('{"statusCode":"404","error":"not_found"}', { status: 400 });
      }) as unknown as typeof fetch;
      return { objects, fetchImpl, setBroken: (value: boolean) => (broken = value) };
    };

    const dirs: string[] = [];
    const instance = (b: ReturnType<typeof bucket>) => {
      const dir = mkdtempSync(join(tmpdir(), "fnx-sync-"));
      dirs.push(dir);
      const store = new SupabaseBackedObjectStore(join(dir, "store"), {
        supabaseUrl: "https://s.test",
        serviceRoleKey: "sb_secret_x",
        bucket: "forge",
        fetchImpl: b.fetchImpl,
      });
      const dbPath = join(dir, "db.sqlite");
      return { store, dbPath, sync: new SupabaseSqliteSync(dbPath, store) };
    };
    afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

    it("stellt mehr als 1000 Dateien je Bereich wieder her", async () => {
      const b = bucket();
      for (let i = 0; i < 2100; i++) b.objects.set(`assets/${i}`, new Uint8Array([1]));
      const res = await instance(b).sync.hydrateBeforeOpen({ allowFreshDatabase: true });
      expect(res).toEqual({ restoredDb: false, restoredObjects: 2100 });
    });

    it("startet bei Speicherfehlern oder fehlender Datenbank nicht leer, sondern nimmt die Tagessicherung", async () => {
      const b = bucket();
      const first = instance(b);
      expect((await first.sync.hydrateBeforeOpen()).restoredDb).toBe(false);
      const p = new ForgePlatform({ dbPath: first.dbPath, objectStore: first.store });
      p.identity.register({ email: "cloud@server.test", password: PASSWORD, displayName: "C" });
      first.store.put("assets", PNG);
      await first.sync.pushSnapshotNow(p.db);
      p.close();

      b.setBroken(true);
      await expect(instance(b).sync.hydrateBeforeOpen()).rejects.toThrow(/CORE\.CLOUD_/);
      b.setBroken(false);

      b.objects.set("db/funkonext-forge.sqlite", new TextEncoder().encode("kaputt"));
      const restored = instance(b);
      expect((await restored.sync.hydrateBeforeOpen()).restoredDb).toBe(true);
      const p2 = new ForgePlatform({ dbPath: restored.dbPath, objectStore: restored.store });
      expect((p2.db.db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'cloud@server.test'").get() as { n: number }).n).toBe(1);
      p2.close();

      for (const key of [...b.objects.keys()]) if (key.startsWith("db")) b.objects.delete(key);
      await expect(instance(b).sync.hydrateBeforeOpen()).rejects.toThrow(/CLOUD_DB_MISSING/);
      expect((await instance(b).sync.hydrateBeforeOpen({ allowFreshDatabase: true })).restoredDb).toBe(false);
    });

    it("behält die Tagessicherungen der letzten sieben Tage, auch wenn es weniger als sieben sind", async () => {
      const b = bucket();
      const key = (daysAgo: number) => `db-history/${new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10)}.sqlite`;
      for (const daysAgo of [1, 6, 7, 30, 200]) b.objects.set(key(daysAgo), new Uint8Array([1]));
      const one = instance(b);
      const p = new ForgePlatform({ dbPath: one.dbPath, objectStore: one.store });
      await one.sync.pushSnapshotNow(p.db);
      p.close();
      expect([...b.objects.keys()].filter((k) => k.startsWith("db-history/")).sort()).toEqual([key(6), key(1), key(0)]);
    });
  });
});
