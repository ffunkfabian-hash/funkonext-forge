import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OPENAPI_SPEC } from "@funkonext/contracts";
import { ForgeDatabase, ForgePlatform, SupabaseBackedObjectStore, SupabaseSqliteSync } from "@funkonext/core";
import { getParametricCatalogLibrary } from "../apps/api/src/catalog-library.js";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { buildContentSecurityPolicy } from "../apps/api/src/seo.js";
import { svgDataUrl } from "../packages/ui/src/helpers.js";

const PASSWORD = "Password1234!";
const DAY = 24 * 3600_000;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Befunde der unabhängigen Prüfung: Server, Konten, Daten", () => {
  let api: ApiAppResult;
  type Session = { cookies: Record<string, string>; headers: Record<string, string>; userId: string };
  type Method = "GET" | "POST" | "DELETE";

  const call = async (method: Method, url: string, s?: Session, payload?: unknown, headers: Record<string, string> = {}) => {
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

  const member = async (email: string, displayName = "Mitglied"): Promise<Session> => {
    const reg = await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName });
    await call("POST", "/auth/verify-email", undefined, { token: reg.body.devVerificationToken });
    const { res, body } = await call("POST", "/auth/login", undefined, { email, password: PASSWORD });
    return {
      cookies: { fnx_session: res.cookies.find((c) => c.name === "fnx_session")!.value },
      headers: { "x-csrf-token": body.csrfToken },
      userId: body.user.id,
    };
  };

  const uploadImage = async (s: Session, purpose: string) => {
    const payload = Buffer.concat([
      Buffer.from('--b\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n'),
      PNG,
      Buffer.from("\r\n--b--\r\n"),
    ]);
    const res = await call("POST", `/media/upload?purpose=${purpose}`, s, payload, { "content-type": "multipart/form-data; boundary=b" });
    expect(res.status).toBe(201);
    return res.body.url as string;
  };

  const rows = (sql: string, ...args: string[]) => api.platform.db.db.prepare(sql).all(...args) as Array<Record<string, unknown>>;

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
  });
  afterAll(async () => {
    await api.app.close();
    api.platform.close();
  });

  describe("Anmeldung", () => {
    it("nimmt an den Anmeldeformularen nur kleine Anfragen und keine überlangen Angaben an", async () => {
      const huge = "a".repeat(64 * 1024);
      for (const url of ["login", "register", "resend-verification", "password/reset-request"]) {
        expect((await call("POST", `/auth/${url}`, undefined, { email: `${huge}@x.test`, password: PASSWORD, displayName: "x" })).status).toBe(413);
        const long = await call("POST", `/auth/${url}`, undefined, { email: `${"a".repeat(300)}@x.test`, password: PASSWORD, displayName: "x" });
        expect([long.status, long.body.code]).toEqual([400, "CORE.EMAIL_INVALID"]);
      }
      const { identity } = api.platform;
      expect(() => identity.login({ email: "x@x.test", password: huge })).toThrow(/PASSWORD_INVALID/);
      expect(() => identity.login({ email: { evil: 1 } as unknown as string, password: PASSWORD })).toThrow(/EMAIL_INVALID/);
    });

    it("entwertet mit dem ersten neuen Passwort auch alle älteren Links", async () => {
      const email = "zwei-links@review.test";
      await member(email);
      const ask = async () => (await call("POST", "/auth/password/reset-request", undefined, { email })).body.devResetToken as string;
      const [first, second] = [await ask(), await ask()];
      expect((await call("POST", "/auth/password/reset-confirm", undefined, { token: second, newPassword: "NeuesPasswort99" })).status).toBe(200);
      expect((await call("POST", "/auth/password/reset-confirm", undefined, { token: first, newPassword: "FremdesPasswort99" })).status).toBe(400);
    });

    it("sperrt niemanden aus, wenn andere ständig Links für seine Adresse anfordern", async () => {
      const email = "belagert@review.test";
      await member(email);
      const token = (await call("POST", "/auth/password/reset-request", undefined, { email })).body.devResetToken as string;
      for (let i = 0; i < 10; i++) expect(api.platform.identity.requestPasswordReset(email).ok).toBe(true);
      expect(rows("SELECT id FROM email_outbox WHERE recipient_email = ? AND template = 'reset_password'", email).length).toBeLessThanOrEqual(5);
      expect((await call("POST", "/auth/password/reset-confirm", undefined, { token, newPassword: "NeuesPasswort99" })).status).toBe(200);
    });

    it("schickt auch nach vielen fremden Anforderungen wieder einen Link, sobald der letzte abgelaufen ist", async () => {
      const email = "dauerhaft-belagert@review.test";
      await member(email);
      const { identity } = api.platform;
      const mails = () => rows("SELECT id FROM email_outbox WHERE recipient_email = ? AND template = 'reset_password'", email).length;
      const expire = () => api.platform.db.db.prepare("UPDATE auth_tokens SET expires_at = '2020-01-01' WHERE target_email = ?").run(email);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        for (let round = 0; round < 4; round++) {
          for (let i = 0; i < 5; i++) identity.requestPasswordReset(email);
          vi.setSystemTime(Date.now() + 16 * 60_000);
        }
        const before = mails();
        expect(before).toBeLessThanOrEqual(13);
        expire();
        const { devResetToken } = identity.requestPasswordReset(email) as { devResetToken?: string };
        expect(devResetToken).toBeTruthy();
        for (let i = 0; i < 5; i++) identity.requestPasswordReset(email);
        expect(mails()).toBe(before + 1);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("Bilder und Namen", () => {
    it("zeigt nur hier hochgeladene Druckfotos und löscht sie mit dem Nachdruck", async () => {
      const s = await member("foto@review.test");
      const other = await member("anderes-foto@review.test");
      const make = (photoUrl: string) =>
        call("POST", "/community/makes", s, { targetType: "catalog_model", targetId: "hinge-box-klassisch", photoUrl });
      for (const foreign of ["https://tracker.test/a.png", "https://res.cloudinary.com/fremd/a.png", await uploadImage(other, "community_photo")]) {
        expect((await make(foreign)).body.code).toBe("CORE.INVALID_IMAGE_URL");
      }
      const url = await uploadImage(s, "community_photo");
      const { id } = (await make(url)).body;
      const shown = async () =>
        (await call("GET", `/community/makes?authorId=${s.userId}`, s)).body.items.map((m: { photoUrl: string }) => m.photoUrl);
      expect(await shown()).toEqual([url]);
      const path = url.replace("/api/v1", "");
      expect((await call("GET", path)).status).toBe(200);

      // An address from before the rule stays in the record but is not shown any more
      api.platform.db.db.prepare("UPDATE community_makes SET photo_url = 'https://tracker.test/a.png' WHERE id = ?").run(id);
      expect(await shown()).toEqual([""]);
      api.platform.db.db.prepare("UPDATE community_makes SET photo_url = ? WHERE id = ?").run(url, id);

      expect((await call("DELETE", `/community/makes/${id}`, s)).body).toEqual({ deleted: true, id });
      expect((await call("GET", path)).status).toBe(404);
    });

    it("zeigt die 2D-Ansicht auch, wenn ein gekürzter Text mitten in einem Emoji endet", () => {
      expect(decodeURIComponent(svgDataUrl("<text>GARTEN\uD83D\u0008</text>").split(",")[1]!)).toBe("<text>GARTEN</text>");
      expect(decodeURIComponent(svgDataUrl("<text>\u{1F600}\n</text>").split(",")[1]!)).toBe("<text>\u{1F600}\n</text>");
    });

    it("räumt hochgeladene Fotos weg, die nach einer Woche nirgends gezeigt werden", async () => {
      const s = await member("liegengeblieben@review.test");
      const unused = (await uploadImage(s, "community_photo")).replace("/api/v1", "");
      const avatar = (await uploadImage(s, "avatar")).replace("/api/v1", "");
      const { accounts } = api.platform;
      await accounts.purgeUnusedImages();
      expect((await call("GET", unused)).status).toBe(200);
      await accounts.purgeUnusedImages(new Date(Date.now() + 8 * DAY));
      expect([(await call("GET", unused)).status, (await call("GET", avatar)).status]).toEqual([404, 200]);
    });

    it("entfernt das alte Profilbild, sobald ein neues da ist", async () => {
      const s = await member("bild@review.test");
      const first = (await uploadImage(s, "avatar")).replace("/api/v1", "");
      const second = (await uploadImage(s, "avatar")).replace("/api/v1", "");
      expect([(await call("GET", first)).status, (await call("GET", second)).status]).toEqual([404, 200]);
    });

    it("löscht mit einem Konto auch Benachrichtigungen, die seinen Namen nennen", async () => {
      const author = await member("autor@review.test");
      const maker = await member("drucker@review.test", "Maxi Muster");
      const now = new Date().toISOString();
      const db = api.platform.db.db;
      db.exec("PRAGMA foreign_keys = OFF");
      db.prepare(
        `INSERT INTO community_posts (id, submission_id, author_id, module_id, post_kind, title, description, category, tags_json, license, cover_image_url, snapshot_json, snapshot_digest, publication_state, created_at, updated_at)
         VALUES ('post-r', 'sub-r', ?, 'labels', 'model_recipe', 'Schild', '', 'Allgemein', '[]', 'CC0', '', '{}', 'd', 'published', ?, ?)`
      ).run(author.userId, now, now);
      db.exec("PRAGMA foreign_keys = ON");
      await call("POST", "/community/makes", maker, { targetType: "community_post", targetId: "post-r" });
      expect(JSON.stringify(rows("SELECT * FROM notifications WHERE user_id = ?", author.userId))).toContain("Maxi Muster");
      db.prepare("UPDATE users SET account_state = 'deletion_pending', deletion_requested_at = ? WHERE id = ?").run(
        new Date(Date.now() - 40 * DAY).toISOString(),
        maker.userId
      );
      expect(await api.platform.accounts.purgeDueAccounts()).toEqual({ purged: 1 });
      expect(rows("SELECT * FROM notifications WHERE user_id = ?", author.userId)).toEqual([]);
      db.prepare("DELETE FROM community_posts WHERE id = 'post-r'").run();
    });

    it("ordnet alte Benachrichtigungen und Bilder beim Update ihren Mitgliedern zu", () => {
      const dir = mkdtempSync(join(tmpdir(), "fnx-mig-"));
      try {
        const path = join(dir, "db.sqlite");
        const old = new ForgeDatabase(path);
        old.db.exec(`
          PRAGMA foreign_keys = OFF;
          DELETE FROM _migrations WHERE id LIKE '012%';
          DROP INDEX idx_project_revisions_project;
          DROP TABLE notifications;
          CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL,
            title TEXT NOT NULL, body TEXT NOT NULL, link TEXT, read_at TEXT, created_at TEXT NOT NULL);
        `);
        for (const [id, avatar] of [["a", "/api/v1/media/public/eins.webp"], ["b", "/api/v1/media/public/zwei.webp"], ["c", "/api/v1/media/public/zwei.webp"]]) {
          old.db
            .prepare("INSERT INTO users (id, email, display_name, password_hash, role, account_state, locale, avatar_url, created_at, updated_at) VALUES (?, ?, ?, '', 'user', 'active', 'de', ?, '', '')")
            .run(id!, `${id}@x.test`, `Name ${id}`, avatar!);
        }
        old.db.exec(`
          INSERT INTO community_makes (id, author_id, target_type, target_id, printer_name, material_name, nozzle_mm, fit_rating, print_note, photo_url, moderation_status, created_at)
            VALUES ('m', 'b', 'community_post', 'p', 'D', 'PLA', 0.4, 'perfect', '', '', 'approved', 'T1');
          INSERT INTO notifications VALUES ('n1', 'a', 'community.new_make', 't', 'Name b hat „Schild“ auf D (PLA) gedruckt.', NULL, NULL, 'T1');
          INSERT INTO notifications VALUES ('n2', 'a', 'community.new_make', 't', 'Name weg hat „Schild“ auf D (PLA) gedruckt.', NULL, NULL, 'T2');
        `);
        old.close();
        const db = new ForgeDatabase(path);
        const all = (sql: string) => (db.db.prepare(sql).all() as object[]).map((r) => ({ ...r }));
        expect(all("SELECT id, actor_id, body FROM notifications ORDER BY id")).toEqual([
          { id: "n1", actor_id: "b", body: "Name b hat „Schild“ auf D (PLA) gedruckt." },
          { id: "n2", actor_id: null, body: "Ein Mitglied hat „Schild“ auf D (PLA) gedruckt." },
        ]);
        expect(all("SELECT url, owner_id, purpose FROM media_uploads")).toEqual([
          { url: "/api/v1/media/public/eins.webp", owner_id: "a", purpose: "avatar" },
        ]);
        db.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe("Dateien", () => {
    it("findet die Projekte zu vielen Dateien in einem Durchgang", async () => {
      const s = await member("viele-dateien@review.test");
      const db = api.platform.db.db;
      const assets = Array.from({ length: 150 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
      const moduleId = "organizer-systems";
      const { projectId, revisionId } = (
        await call("POST", "/projects", s, {
          title: "Groß",
          moduleId,
          moduleVersion: "1.0.0",
          parameters: { ...api.platform.registry.get(moduleId)!.defaultParameters, organizerFamily: "cable_tag", labelText: "A" },
        })
      ).body;
      for (const id of assets) {
        db.prepare("INSERT INTO assets (id, owner_id, storage_key, original_filename, media_type, byte_size, sha256, created_at) VALUES (?, ?, ?, 'a.svg', 'image/svg+xml', 1, '', '')").run(id, s.userId, `assets/${id}`);
      }
      const columns = rows("SELECT * FROM project_revisions WHERE revision_id = ?", revisionId)[0]!;
      const names = Object.keys(columns);
      const insert = db.prepare(`INSERT INTO project_revisions (${names.join()}) VALUES (${names.map(() => "?").join()})`);
      for (let i = 0; i < 400; i++) {
        const row = {
          ...columns,
          revision_id: `rev-${i}`,
          ...(names.includes("revision_number") ? { revision_number: i + 2 } : {}),
          parameters_json: JSON.stringify({ filler: "x".repeat(20_000), svg: assets[i % 100] }),
        };
        insert.run(...(names.map((n) => (row as Record<string, unknown>)[n]) as string[]));
      }
      const started = performance.now();
      const files = api.platform.deletion.listFiles({ userId: s.userId, role: "user", mfaVerified: false, accountState: "active" } as never);
      expect(performance.now() - started).toBeLessThan(1000);
      expect(files.filter((f) => f.usedBy.length === 1 && f.usedBy[0]!.id === projectId)).toHaveLength(100);
      expect(files.filter((f) => f.usedBy.length === 0)).toHaveLength(50);
    });

    it("räumt abgelaufene Druckdateien weg und behält den Auftrag", async () => {
      const s = await member("ablauf@review.test");
      const moduleId = "organizer-systems";
      const { projectId, revisionId } = (
        await call("POST", "/projects", s, {
          title: "Ablauf",
          moduleId,
          moduleVersion: "1.0.0",
          parameters: { ...api.platform.registry.get(moduleId)!.defaultParameters, organizerFamily: "cable_tag", labelText: "A" },
        })
      ).body;
      const job = (await call("POST", `/projects/${projectId}/exports`, s, { revisionId, format: "stl" })).body;
      expect([job.status, job.error]).toEqual(["succeeded", null]);
      const { jobId } = job;
      const key = String(rows("SELECT artifact_storage_key AS k FROM export_jobs WHERE id = ?", jobId)[0]!.k);
      api.platform.accounts.purgeExpiredRecords();
      expect(api.platform.store.get(key)).not.toBeNull();
      api.platform.accounts.purgeExpiredRecords(new Date(Date.now() + 8 * DAY));
      expect(api.platform.store.get(key)).toBeNull();
      api.platform.db.db.prepare("UPDATE export_jobs SET expires_at = '2020-01-01' WHERE id = ?").run(jobId);
      expect((await call("GET", `/exports/${jobId}/download`, s)).body.code).toBe("CORE.EXPORT_EXPIRED");
    });
  });

  describe("Sicherung in der Cloud", () => {
    const cloud = (delay: (method: string, key: string) => Promise<void> | void = () => {}) => {
      const objects = new Map<string, { bytes: Uint8Array; created_at: string }>();
      const fetchImpl = (async (url: string, init: RequestInit = {}) => {
        const { pathname } = new URL(url);
        if (pathname.includes("/bucket/")) return new Response("{}");
        if (pathname.includes("/object/list/")) {
          const { prefix, offset } = JSON.parse(String(init.body));
          const found = [...objects].filter(([k]) => k.startsWith(`${prefix}/`));
          return Response.json(found.slice(offset).map(([k, o]) => ({ id: k, name: k.slice(prefix.length + 1), created_at: o.created_at })));
        }
        if (init.method === "DELETE") {
          for (const k of JSON.parse(String(init.body)).prefixes) {
            await delay("DELETE", k);
            objects.delete(k);
          }
          return new Response("[]");
        }
        const key = pathname.split("/object/forge/")[1]!;
        if (init.method === "POST") {
          const bytes = new Uint8Array(init.body as unknown as Buffer);
          await delay("POST", key);
          objects.set(key, { bytes, created_at: new Date().toISOString() });
          return new Response("{}");
        }
        const found = objects.get(key);
        return found ? new Response(Buffer.from(found.bytes)) : new Response('{"statusCode":"404"}', { status: 400 });
      }) as unknown as typeof fetch;
      const dir = mkdtempSync(join(tmpdir(), "fnx-cloud-"));
      dirs.push(dir);
      const store = new SupabaseBackedObjectStore(join(dir, "store"), { supabaseUrl: "https://s.test", serviceRoleKey: "sb_secret_x", bucket: "forge", fetchImpl });
      return { objects, store, dir, dbPath: join(dir, "db.sqlite") };
    };
    const dirs: string[] = [];
    afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

    it("wartet beim Beenden auf eine laufende Sicherung und schreibt danach den letzten Stand", async () => {
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      let held = false;
      const c = cloud((method, key) => {
        if (method !== "POST" || key !== "db/funkonext-forge.sqlite" || held) return;
        held = true;
        return gate;
      });
      const p = new ForgePlatform({ dbPath: c.dbPath, objectStore: c.store });
      const sync = new SupabaseSqliteSync(c.dbPath, c.store);
      const running = sync.pushSnapshotNow(p.db);
      await expect.poll(() => held).toBe(true);
      p.identity.register({ email: "letzte-sekunde@review.test", password: PASSWORD, displayName: "L" });
      let done = false;
      const last = [sync.pushSnapshotNow(p.db), sync.pushSnapshotNow(p.db)];
      void Promise.all(last).then(() => (done = true));
      await new Promise((r) => setTimeout(r, 50));
      expect(done).toBe(false);
      release();
      await Promise.all([running, ...last]);
      p.close();

      const fresh = join(c.dir, "wieder.sqlite");
      expect((await new SupabaseSqliteSync(fresh, c.store).hydrateBeforeOpen()).restoredDb).toBe(true);
      const restored = new ForgeDatabase(fresh);
      expect(restored.db.prepare("SELECT email FROM users WHERE email = 'letzte-sekunde@review.test'").all()).toHaveLength(1);
      restored.close();
    });

    it("lässt eine gelöschte Datei nicht durch einen langsamen Upload zurückkommen und versucht das Löschen erneut", async () => {
      let failures = 1;
      const c = cloud(async (method) => {
        if (method === "POST") await new Promise((r) => setTimeout(r, 80));
        else if (failures-- > 0) throw new Error("Netz weg");
      });
      const { storageKey } = c.store.put("assets", PNG);
      c.store.delete(storageKey);
      await c.store.flushPending();
      expect([...c.objects.keys()]).toEqual([]);
    });

    it("entfernt nur alte Dateien, die niemand mehr kennt", async () => {
      const c = cloud();
      const at = (days: number) => new Date(Date.now() - days * DAY).toISOString();
      const put = (key: string, days: number) => c.objects.set(key, { bytes: PNG, created_at: at(days) });
      put("assets/bekannt", 20);
      put("assets/verwaist", 20);
      put("assets/frisch", 2);
      put("assets/aelter-als-die-datenbank", 90);
      expect(await c.store.removeUnreferenced({ keys: new Set(["assets/bekannt"]), since: at(60) })).toEqual({ removed: 1 });
      expect([...c.objects.keys()].sort()).toEqual(["assets/aelter-als-die-datenbank", "assets/bekannt", "assets/frisch"]);
    });

    it("kennt jede Datei, auf die ein Eintrag verweist", async () => {
      const s = await member("bestand@review.test");
      const url = await uploadImage(s, "avatar");
      const key = `public-media/${/public\/([^.]+)\./.exec(url)![1]}`;
      expect(api.platform.store.get(key)).not.toBeNull();
      expect(api.platform.accounts.storedFiles().keys.has(key)).toBe(true);
    });
  });

  it("lässt aus keinem Feld eines Moduls fremdes HTML in Vorschau oder Farben", { timeout: 60_000 }, async () => {
    const payload = '#fff"/><img src=x onerror=alert(1)>';
    /** One variant per string anywhere in the parameters, with the payload in its place. */
    const variants = (value: unknown, put: (v: unknown) => unknown): unknown[] => {
      if (typeof value === "string") return [put(payload)];
      if (!value || typeof value !== "object") return [];
      return Object.entries(value).flatMap(([key, inner]) =>
        variants(inner, (v) => put(Array.isArray(value) ? value.map((x, i) => (String(i) === key ? v : x)) : { ...value, [key]: v }))
      );
    };
    const samples = new Map<string, Record<string, unknown>>();
    for (const entry of getParametricCatalogLibrary()) if (!samples.has(entry.moduleId)) samples.set(entry.moduleId, entry.parameters);
    expect(samples.size).toBeGreaterThanOrEqual(8);
    let checked = 0;
    for (const [moduleId, sample] of samples) {
      const impl = api.platform.registry.get(moduleId)!;
      for (const parameters of variants({ ...impl.defaultParameters, ...sample }, (v) => v)) {
        const result = await api.platform.geometry
          .execute({ revisionId: "x", purpose: "preview", moduleId, moduleVersion: impl.release.moduleVersion, qualityProfile: "preview", parameters: parameters as Record<string, unknown> })
          .catch(() => null);
        if (!result) continue;
        checked++;
        if (result.svgTopView) {
          expect(result.svgTopView, moduleId).toMatch(/^<svg [^>]*xmlns=/);
          expect(result.svgTopView, moduleId).not.toContain("<img");
        }
        for (const part of result.parts) expect(part.colorHex, moduleId).toMatch(/^#[0-9A-F]{6}$/i);
      }
    }
    expect(checked).toBeGreaterThan(60);
  });

  it("beschreibt im API-Vertrag genau die vorhandenen Endpunkte", () => {
    const source = read("../apps/api/src/app.ts");
    const routes = [...source.matchAll(/app\.(get|post|put|patch|delete)\("\/api\/v1([^"]+)"/g)].map(
      ([, method, url]) => `${method} ${url!.replace(/:(\w+)/g, "{$1}")}`
    );
    const contract = Object.entries(OPENAPI_SPEC.paths).flatMap(([url, methods]) => Object.keys(methods).map((m) => `${m} ${url}`));
    expect(routes.length).toBeGreaterThan(100);
    expect(contract.sort()).toEqual(routes.sort());
  });

  it("erlaubt der Seite nur eigene Skripte", () => {
    const html = read("../apps/web/index.html").replace(/\r\n/g, "\n");
    const policy = buildContentSecurityPolicy(html, "meine-wolke");
    const [, inline] = /<script>([\s\S]*?)<\/script>/.exec(html)!;
    const directives = Object.fromEntries(policy.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
    expect(directives["script-src"]).toEqual(["'self'", `'sha256-${createHash("sha256").update(inline!).digest("base64")}'`]);
    expect(directives["img-src"]).toContain("https://res.cloudinary.com/meine-wolke/");
    expect(buildContentSecurityPolicy(html)).not.toContain("cloudinary");
  });
});
