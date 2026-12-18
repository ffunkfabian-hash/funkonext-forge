import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";

const PASSWORD = "Password1234!";
const PNG = new Uint8Array(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
);

describe("Projekte und Dateien endgültig löschen", () => {
  let api: ApiAppResult;
  type Session = { cookies: Record<string, string>; headers: Record<string, string>; userId: string };

  const call = async (method: "GET" | "POST" | "DELETE", url: string, s?: Session, payload?: unknown) => {
    const res = await api.app.inject({
      method,
      url: `/api/v1${url}`,
      cookies: s?.cookies,
      headers: s?.headers,
      payload: payload as object,
    });
    const json = String(res.headers["content-type"]).includes("json");
    return { status: res.statusCode, body: json ? res.json() : undefined };
  };

  const member = async (email: string): Promise<Session> => {
    const reg = await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName: "Mitglied" });
    await call("POST", "/auth/verify-email", undefined, { token: reg.body.devVerificationToken });
    const res = await api.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
    return {
      cookies: { fnx_session: res.cookies.find((c) => c.name === "fnx_session")!.value },
      headers: { "x-csrf-token": res.json().csrfToken },
      userId: res.json().user.id,
    };
  };

  const upload = (s: Session, originalFilename: string) => {
    const actor = api.platform.identity.authenticateSession(s.cookies.fnx_session!)!.actor;
    const { assetId, sha256 } = api.platform.assets.upload(actor, { bytes: PNG, originalFilename, declaredMediaType: "image/png" });
    return { assetId, sha256 };
  };

  const project = async (s: Session, title: string, assets: Array<{ assetId: string; sha256: string }> = []) => {
    const moduleId = "organizer-systems";
    const res = await call("POST", "/projects", s, {
      title,
      moduleId,
      moduleVersion: "1.0.0",
      parameters: { ...api.platform.registry.get(moduleId)!.defaultParameters, organizerFamily: "cable_tag", labelText: "A" },
      assetRefs: assets.map((a) => ({ ...a, role: "evidence" })),
    });
    expect(res.status).toBe(201);
    return res.body as { projectId: string; revisionId: string };
  };

  const rows = (sql: string, ...args: string[]) => api.platform.db.db.prepare(sql).all(...args) as Array<Record<string, unknown>>;

  /** Every table that still names the ID somewhere */
  const tablesNaming = (id: string) =>
    rows("SELECT name FROM sqlite_master WHERE type = 'table'")
      .map((t) => String(t.name))
      .filter((name) => JSON.stringify(rows(`SELECT * FROM ${name}`)).includes(id));

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
  });
  afterAll(async () => {
    await api.app.close();
  });

  it("entfernt ein Projekt samt Druckdateien, Freigaben, Beitrag und nur dort benutzten Dateien", async () => {
    const owner = await member("besitz@loeschen.test");
    const other = await member("leser@loeschen.test");
    const onlyHere = upload(owner, "nur-hier.png");
    const shared = upload(owner, "geteilt.png");
    const { projectId, revisionId } = await project(owner, "Weg damit", [onlyHere, shared]);
    const keep = await project(owner, "Bleibt", [shared]);

    expect((await call("POST", `/projects/${projectId}/exports`, owner, { format: "stl", revisionId })).status).toBe(201);
    const batch = await call("POST", `/projects/${projectId}/csv-batch/run`, owner, { csvText: "Text\nEins\nZwei" });
    expect(batch.status).toBe(201);
    // A help request with a share of the project has a foreign key without a delete rule
    const ticket = await call("POST", "/support/tickets", owner, {
      category: "Technik",
      subject: "Frage",
      body: "Warum?",
      shareProjectId: projectId,
      shareRevisionId: revisionId,
    });
    expect(ticket.body.projectShareId).toBeTruthy();
    expect((await call("POST", "/journal", owner, { projectId, revisionId, title: "Erster Druck", outcome: "passed" })).status).toBe(201);

    const submitted = await call("POST", "/community/submissions", owner, {
      projectId,
      title: "Mein Beitrag",
      description: "Schön",
      category: "Werkstatt & Schilder",
      license: "CC-BY-4.0",
      rightsConfirmed: true,
    });
    expect(submitted.status).toBe(201);
    const { submissionId } = submitted.body;
    const cover = api.platform.store.put("public-media", PNG);
    const coverUrl = `/api/v1/media/public/${cover.storageKey.split("/")[1]}.png`;
    const now = new Date().toISOString();
    const db = api.platform.db.db;
    db.prepare("INSERT INTO media_uploads (url, owner_id, purpose, created_at) VALUES (?, ?, 'community_photo', ?)").run(coverUrl, owner.userId, now);
    db.prepare("UPDATE community_submissions SET submission_state = 'approved', cover_image_url = ? WHERE id = ?").run(coverUrl, submissionId);
    db.prepare(
      `INSERT INTO community_posts (id, submission_id, author_id, module_id, post_kind, title, description, category, license, cover_image_url, snapshot_json, snapshot_digest, created_at, updated_at)
       VALUES ('post-weg', ?, ?, 'organizer-systems', 'model_recipe', 'Mein Beitrag', 'd', 'c', 'CC', ?, '{"parameters":{}}', 'x', ?, ?)`
    ).run(submissionId, owner.userId, coverUrl, now, now);
    expect((await call("POST", "/community/posts/post-weg/comments", other, { body: "Toll" })).status).toBeLessThan(300);
    expect((await call("POST", "/community/saved/toggle", other, { itemType: "community_post", targetId: "post-weg" })).status).toBeLessThan(300);

    const keys = [
      ...rows("SELECT artifact_storage_key AS k FROM export_jobs WHERE project_id = ?", projectId),
      ...rows("SELECT artifact_storage_key AS k FROM batch_jobs WHERE project_id = ?", projectId),
      ...rows("SELECT storage_key AS k FROM assets WHERE id = ?", onlyHere.assetId),
      { k: cover.storageKey },
    ].map((r) => String(r.k));
    expect(keys).toHaveLength(4);
    for (const key of keys) expect(api.platform.store.get(key)).not.toBeNull();

    const preview = await call("GET", `/projects/${projectId}/deletion-preview`, owner);
    expect(preview.body).toEqual({
      title: "Weg damit",
      revisions: 1,
      downloads: 2,
      activeShares: 1,
      files: ["nur-hier.png"],
      communityPosts: ["Mein Beitrag"],
    });

    expect((await call("DELETE", `/projects/${projectId}`, owner)).body).toEqual({ deleted: true });

    for (const key of keys) expect(api.platform.store.get(key)).toBeNull();
    expect(rows("PRAGMA foreign_key_check")).toEqual([]);
    // Only the log of the deletion itself may name the project
    expect(tablesNaming(projectId)).toEqual(["audit_logs"]);
    expect(tablesNaming("post-weg")).toEqual([]);
    expect(tablesNaming(onlyHere.assetId)).toEqual([]);
    expect((await call("GET", `/projects/${projectId}`, owner)).status).toBe(404);
    expect((await call("DELETE", `/projects/${projectId}`, owner)).status).toBe(404);

    expect((await call("GET", `/projects/${keep.projectId}`, owner)).status).toBe(200);
    expect((await call("GET", `/assets/${shared.assetId}/content`, owner)).status).toBe(200);
    expect((await call("GET", "/journal", owner)).body.items).toHaveLength(1);
    expect((await call("GET", "/support/tickets", owner)).body.items).toHaveLength(1);
    expect((await call("GET", "/community/saved", other)).status).toBe(200);
  });

  it("lässt weder Fremde noch Gäste löschen, auch nicht mit Freigabelink", async () => {
    const owner = await member("eigen@loeschen.test");
    const stranger = await member("fremd@loeschen.test");
    const file = upload(owner, "privat.png");
    const { projectId, revisionId } = await project(owner, "Geheim");
    const share = await call("POST", `/projects/${projectId}/shares`, owner, { revisionId, recipientUserId: stranger.userId });
    expect(share.status).toBe(201);

    for (const path of [`/projects/${projectId}`, `/assets/${file.assetId}`]) {
      const denied = await call("DELETE", path, stranger);
      expect(denied.status).toBe(404);
      expect(JSON.stringify(denied.body)).not.toMatch(/Geheim|privat\.png/);
      expect((await call("DELETE", path)).status).toBeGreaterThanOrEqual(401);
      // Without the CSRF token another website could trigger it
      expect((await call("DELETE", path, { ...owner, headers: {} })).status).toBe(403);
    }
    expect((await call("GET", `/projects/${projectId}/deletion-preview`, stranger)).status).toBe(404);
    expect((await call("GET", `/projects/${projectId}`, owner)).status).toBe(200);
    expect((await call("GET", `/assets/${file.assetId}/content`, owner)).status).toBe(200);
    expect((await call("GET", "/assets/usage", stranger)).body.items).toEqual([]);
  });

  it("löscht eine Datei erst, wenn kein Projekt sie mehr benutzt", async () => {
    const owner = await member("datei@loeschen.test");
    const used = upload(owner, "logo.png");
    const free = upload(owner, "rest.png");
    const { projectId, revisionId } = await project(owner, "Schild", [used]);
    const entry = { projectId, revisionId, title: "Druck", outcome: "passed", photoAssetIds: [free.assetId, used.assetId] };
    expect((await call("POST", "/journal", owner, entry)).status).toBe(201);

    const listed = (await call("GET", "/assets/usage", owner)).body.items as Array<{ filename: string; usedBy: Array<{ title: string }> }>;
    expect(Object.fromEntries(listed.map((f) => [f.filename, f.usedBy.map((p) => p.title)]))).toEqual({ "logo.png": ["Schild"], "rest.png": [] });

    const blocked = await call("DELETE", `/assets/${used.assetId}`, owner);
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain("„Schild“");

    const key = String(rows("SELECT storage_key AS k FROM assets WHERE id = ?", free.assetId)[0]!.k);
    expect((await call("DELETE", `/assets/${free.assetId}`, owner)).status).toBe(200);
    expect(api.platform.store.get(key)).toBeNull();
    expect(tablesNaming(free.assetId)).toEqual(["audit_logs"]);

    // The journal still shows the logo as a photo, so it survives its project and can then be deleted on its own
    expect((await call("DELETE", `/projects/${projectId}`, owner)).status).toBe(200);
    expect((await call("GET", `/assets/${used.assetId}/content`, owner)).status).toBe(200);
    expect((await call("DELETE", `/assets/${used.assetId}`, owner)).status).toBe(200);
    expect(rows("SELECT photo_asset_ids_json AS j FROM print_journal WHERE owner_id = ?", owner.userId)).toEqual([{ j: "[]" }]);
  });

  it("meldet es verständlich, wenn das Projekt während des Exports gelöscht wird, und lässt keine Datei liegen", async () => {
    const owner = await member("parallel@loeschen.test");
    const { projectId, revisionId } = await project(owner, "Parallel");
    const { store, geometry, deletion, identity } = api.platform;
    const actor = identity.authenticateSession(owner.cookies.fnx_session!)!.actor;
    const put = store.put;
    const written: string[] = [];
    store.put = (folder, bytes) => {
      const stored = put.call(store, folder, bytes);
      if (folder === "exports") written.push(stored.storageKey);
      return stored;
    };
    const build = geometry.execute;
    geometry.execute = async (...args) => {
      const result = await build.apply(geometry, args);
      await deletion.deleteProject(actor, projectId);
      return result;
    };
    try {
      const res = await call("POST", `/projects/${projectId}/exports`, owner, { format: "stl", revisionId });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe("CORE.PROJECT_NOT_FOUND");
    } finally {
      store.put = put;
      geometry.execute = build;
    }
    for (const key of written) expect(store.get(key)).toBeNull();
    expect(rows("PRAGMA foreign_key_check")).toEqual([]);
  });
});
