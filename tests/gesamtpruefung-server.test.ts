import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CURATED_SPARE_PART_TEMPLATES } from "@funkonext/module-spare-parts";
import {
  ForgeDatabase,
  describeError,
  generateTotpCode,
  validateSvgContent,
  validateZipSafety,
  withTimeout,
} from "../packages/core/src/index.js";
import { LocalCompute, ThreadedCompute, type ComputeTasks } from "../apps/api/src/compute.js";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { injectSeoIntoHtml, resolveRouteSeo } from "../apps/api/src/seo.js";
import { injectAsMember } from "./member.js";

const PASSWORD = "Password1234!";
const DAY = 24 * 3600_000;
const ROOT = resolve(import.meta.dirname, "..");

type Session = { cookies: Record<string, string>; headers: Record<string, string>; userId: string };

describe("Gesamtprüfung: Server", () => {
  let api: ApiAppResult;
  let staff: Session;
  let author: Session;
  let reader: Session;

  const call = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, s?: Session, payload?: unknown, headers: Record<string, string> = {}) => {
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
  const row = (sql: string, ...args: string[]) => ({ ...(api.platform.db.db.prepare(sql).get(...args) as Record<string, unknown>) });
  const run = (sql: string, ...args: Array<string | number>) => api.platform.db.db.prepare(sql).run(...args);

  const member = async (name: string): Promise<Session> => {
    const email = `${name}@gesamt.test`;
    const reg = await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName: name });
    await call("POST", "/auth/verify-email", undefined, { token: reg.body.devVerificationToken });
    const res = await api.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
    return {
      cookies: { fnx_session: res.cookies.find((c) => c.name === "fnx_session")!.value },
      headers: { "x-csrf-token": res.json().csrfToken },
      userId: res.json().user.id,
    };
  };

  const project = async (s: Session, title = "Anhänger", labelText = "A") => {
    const moduleId = "organizer-systems";
    const res = await call("POST", "/projects", s, {
      title,
      moduleId,
      moduleVersion: "1.0.0",
      parameters: { ...api.platform.registry.get(moduleId)!.defaultParameters, organizerFamily: "cable_tag", labelText },
    });
    expect(res.status).toBe(201);
    return res.body as { projectId: string; revisionId: string };
  };

  const submit = async (s: Session, projectId: string, title = "Kabelschild") => {
    const res = await call("POST", "/community/submissions", s, {
      projectId,
      title,
      description: "Für die Werkbank",
      category: "Werkstatt & Schilder",
      license: "CC-BY-4.0",
      rightsConfirmed: true,
    });
    expect(res.status).toBe(201);
    return res.body as { submissionId: string; caseId: string };
  };

  const decide = (caseId: string, action: string) =>
    call("POST", `/moderation/cases/${caseId}/decide`, staff, {
      expectedVersionCounter: row("SELECT version_counter AS v FROM moderation_cases WHERE id = ?", caseId).v,
      action,
      authorMessage: "Hinweis",
    });

  const publish = async (title: string) => {
    const { projectId } = await project(author);
    const { submissionId, caseId } = await submit(author, projectId, title);
    expect((await decide(caseId, "approve")).status).toBe(200);
    return { postId: String(row("SELECT id FROM community_posts WHERE submission_id = ?", submissionId).id), submissionId, caseId };
  };
  const visible = async (postId: string) =>
    ((await call("GET", "/community/posts", reader)).body.items as Array<{ id: string }>).some((p) => p.id === postId);
  const report = async (targetType: string, targetId: string) => {
    const res = await call("POST", "/community/reports", reader, { targetType, targetId, reason: "Unpassend", details: "Bitte ansehen" });
    expect(res.status).toBe(201);
    return String(res.body.caseId);
  };

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
    staff = await member("team");
    const { secret } = (await call("POST", "/auth/mfa/enroll", staff)).body;
    expect((await call("POST", "/auth/mfa/verify", staff, { code: generateTotpCode(secret) })).status).toBe(200);
    run("UPDATE users SET role = 'admin' WHERE id = ?", staff.userId);
    author = await member("autor");
    reader = await member("leser");
  });
  afterAll(async () => {
    await api.app.close();
    api.platform.close();
  });

  describe("Fehlermeldungen", () => {
    it("meldet Programmfehler als 500 ohne Einzelheiten und schreibt sie ohne Eingaben ins Log", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const broken = vi.spyOn(api.platform.projects, "create").mockImplementation(() => {
        throw new TypeError("Cannot read properties of undefined (reading 'x')");
      });
      try {
        const res = await call("POST", "/projects", author, { title: "Geheimer Titel", moduleId: "labels" });
        expect([res.status, res.body.code]).toEqual([500, "CORE.INTERNAL_ERROR"]);
        expect(res.body.message).not.toContain("properties");
        const line = log.mock.calls.flat().join(" ");
        expect(line).toContain(res.body.requestId);
        expect(line).toContain("TypeError");
        expect(line).not.toContain("Geheimer Titel");
      } finally {
        broken.mockRestore();
        log.mockRestore();
      }
    });

    it("gibt auch zu Codes ohne eigenen Text einen deutschen Satz", async () => {
      expect(describeError(new Error("CORE.PROJECT_NOT_FOUND"))).toMatchObject({ code: "CORE.PROJECT_NOT_FOUND", expected: true });
      const res = await call("GET", "/projects/gibt-es-nicht", author);
      expect([res.status, res.body.code]).toEqual([404, "CORE.PROJECT_NOT_FOUND"]);
      expect(res.body.message).toMatch(/^Dieses Projekt/);
    });

    it("nennt fehlende und ungültige Angaben auf Deutsch, Gästen aber zuerst die Anmeldung", async () => {
      const missing = await call("POST", "/projects", author, { title: "Ohne Modul" });
      expect([missing.status, missing.body.code]).toEqual([400, "CORE.VALIDATION_FAILED"]);
      expect(missing.body.message).toBe("Es fehlt noch eine Angabe: „moduleId“.");
      expect(missing.body.issues[0].fieldPaths).toEqual(["/moduleId"]);

      const { projectId } = await project(author);
      const wrong = await call("POST", `/projects/${projectId}/exports`, author, { format: "exe" });
      expect([wrong.status, wrong.body.message]).toEqual([400, "Die Angabe „format“ ist ungültig."]);
      expect((await call("POST", "/projects", undefined, {})).status).toBe(401);
      expect((await call("POST", "/auth/login", undefined, {})).body.message).toContain("E-Mail-Adresse");
    });

    it("beantwortet unlesbare Anfragen auf Deutsch", async () => {
      const res = await call("POST", "/auth/login", undefined, "{kaputt", { "content-type": "application/json" });
      expect([res.status, res.body.message]).toEqual([400, "Die Anfrage ließ sich nicht lesen."]);
      const big = await call("POST", "/auth/login", undefined, { email: "x".repeat(20_000) });
      expect([big.status, big.body.message]).toEqual([413, "Die Datei oder Anfrage ist zu groß."]);
    });
  });

  describe("Seiten für Suchmaschinen", () => {
    const template = readFileSync(join(ROOT, "apps/web/index.html"), "utf8");

    it("übernimmt Sonderzeichen aus der Adresse wörtlich und nimmt unbekannte Kategorien nicht auf", () => {
      const seo = resolveRouteSeo(api.platform, "/collections?category=%24%27%24%27", "https://forge.test");
      expect(seo.robots).toContain("noindex");
      expect(seo.title).not.toContain("$'");
      const html = injectSeoIntoHtml(template, { ...seo, title: "A $' B $& C", description: "$`" });
      expect(html).toContain("<title>A $' B $&amp; C</title>");
      expect(html.match(/<\/head>/g)).toHaveLength(1);
      expect(resolveRouteSeo(api.platform, "/collections?category=all", "https://forge.test").robots).toMatch(/^index/);
    });

    it("begrenzt die Anfragen an Katalog und Sitemap, lässt normales Blättern aber zu", async () => {
      const own = createApiApp();
      await own.app.ready();
      try {
        const get = async (url: string, host = "forge.test") => (await own.app.inject({ method: "GET", url, headers: { host } })).statusCode;
        const codes: number[] = [];
        for (let i = 0; i < 601; i++) codes.push(await get("/api/v1/public/share-qr.svg?path=/"));
        expect(codes.slice(0, 600).every((c) => c === 200)).toBe(true);
        expect(codes[600]).toBe(429);
        const maps: number[] = [];
        for (let i = 0; i < 21; i++) maps.push(await get("/sitemap.xml", `h${i}.test`));
        expect([maps[19], maps[20]]).toEqual([200, 429]);
        expect(await get("/sitemap.xml", "h19.test")).toBe(200);
      } finally {
        await own.app.close();
        own.platform.close();
      }
    });

    it("schreibt die eingestellte Adresse in den QR-Code, nicht die der Anfrage", async () => {
      process.env.PUBLIC_APP_URL = "https://forge.test";
      try {
        const [a, b] = await Promise.all(["eins.test", "zwei.test"].map((host) => call("GET", "/public/share-qr.svg?path=/x", undefined, undefined, { host })));
        expect(a!.res.body).toBe(b!.res.body);
        expect(a!.res.headers["cache-control"]).toMatch(/^private/);
      } finally {
        delete process.env.PUBLIC_APP_URL;
      }
    });
  });

  describe("Community und Moderation", () => {
    it("blendet einen Beitrag aus und zeigt ihn wieder, mit Protokoll und nur für das Team", async () => {
      const { postId } = await publish("Zum Ausblenden");
      expect(await visible(postId)).toBe(true);
      const set = (s: Session, state: string) => call("POST", `/moderation/posts/${postId}/visibility`, s, { state, reason: "Prüfung" });
      expect((await set(reader, "hidden")).status).toBe(403);
      expect((await set(staff, "hidden")).body).toMatchObject({ id: postId, publicationState: "hidden" });
      expect(await visible(postId)).toBe(false);
      expect(row("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'moderation.post.hidden' AND resource_id = ?", postId).n).toBe(1);
      expect((await set(staff, "published")).status).toBe(200);
      expect(await visible(postId)).toBe(true);
      const list = (await call("GET", "/moderation/posts", staff)).body.items as Array<{ id: string }>;
      expect(list.map((p) => p.id)).toContain(postId);
      expect((await call("GET", "/moderation/posts", reader)).status).toBe(403);
    });

    it("entscheidet Meldungen, auch über Kommentare, und nur einmal", async () => {
      const { postId } = await publish("Gemeldet");
      const caseId = await report("post", postId);
      const resolveCase = (id: string, action: string) => call("POST", `/moderation/cases/${id}/resolve`, staff, { action, expectedVersionCounter: 1 });
      expect((await resolveCase(caseId, "hide")).body).toMatchObject({ caseState: "decided", action: "hide" });
      expect(await visible(postId)).toBe(false);
      expect((await resolveCase(caseId, "dismiss")).status).toBe(409);

      const other = await publish("Mit Kommentar");
      const comment = await call("POST", `/community/posts/${other.postId}/comments`, author, { body: "Mein Kommentar" });
      const commentCase = await report("comment", comment.body.commentId ?? comment.body.id);
      expect((await resolveCase(commentCase, "hide")).status).toBe(200);
      expect(row("SELECT hidden_at FROM community_comments WHERE post_id = ?", other.postId).hidden_at).toBeTruthy();
    });

    it("hält sich an die Zuständigkeit eines Moderators, auch bei Beiträgen und Meldungen", async () => {
      const helper = await member("moderation");
      const { secret } = (await call("POST", "/auth/mfa/enroll", helper)).body;
      expect((await call("POST", "/auth/mfa/verify", helper, { code: generateTotpCode(secret) })).status).toBe(200);
      const scope = (modules: string[]) => run("UPDATE users SET role = 'moderator', moderator_scopes_json = ? WHERE id = ?", JSON.stringify({ modules }), helper.userId);
      const { postId, caseId } = await publish("Fremdes Modul");
      const reportCase = await report("post", postId);
      const show = () => call("POST", `/moderation/posts/${postId}/visibility`, helper, { state: "published" });
      const hide = () => call("POST", `/moderation/cases/${reportCase}/resolve`, helper, { action: "hide", expectedVersionCounter: 1 });

      scope(["labels"]);
      expect((await hide()).status).toBe(403);
      expect((await call("POST", `/moderation/cases/${reportCase}/resolve`, helper, { action: "dismiss", expectedVersionCounter: 1 })).status).toBe(403);
      expect((await call("POST", `/moderation/cases/${reportCase}/claim`, helper, {})).status).toBe(403);
      expect(await visible(postId)).toBe(true);
      expect((await decide(caseId, "reject")).status).toBe(200);
      expect((await show()).status).toBe(403);
      expect(await visible(postId)).toBe(false);

      const model = row("SELECT slug FROM public_catalog_entries WHERE module_id = 'brick-builder' LIMIT 1").slug;
      const modelCase = await report("catalog_model", String(model));
      const dismiss = () => call("POST", `/moderation/cases/${modelCase}/resolve`, helper, { action: "dismiss", expectedVersionCounter: 1 });
      expect((await dismiss()).status).toBe(403);
      scope(["brick-builder"]);
      expect((await dismiss()).status).toBe(200);

      scope(["organizer-systems"]);
      expect((await show()).status).toBe(200);
      expect(await visible(postId)).toBe(true);
    });

    it("lässt eine Rechtsmeldung offen, wenn der Beitrag ausgeblendet wird", async () => {
      const { postId } = await publish("Mit Rechtsmeldung");
      const notice = await call("POST", "/public/takedown-reports", undefined, {
        reporterName: "Erika Muster", reporterEmail: "erika@pruefung.test", targetUrlOrSlug: postId, reasonCategory: "copyright",
        description: "Das ist meine eigene Zeichnung und sie wurde ohne Erlaubnis verwendet.", goodFaithConfirmed: true,
      });
      expect(notice.status).toBe(201);
      const hidden = await call("POST", `/moderation/posts/${postId}/visibility`, staff, { state: "hidden" });
      expect(hidden.status).toBe(200);
      expect(row("SELECT case_state FROM moderation_cases WHERE target_id = ? AND category LIKE 'takedown:%'", postId).case_state).not.toBe("decided");
      const own = row("SELECT c.category, c.subject_author_id FROM moderation_decisions d JOIN moderation_cases c ON c.id = d.case_id WHERE d.id = ?", hidden.body.decisionId);
      expect(own).toMatchObject({ category: "post", subject_author_id: author.userId });
    });

    it("lässt Beitrag und Einreichung beim Weitergeben eines Falls übereinstimmen", async () => {
      const { postId, submissionId, caseId } = await publish("Weitergegeben");
      expect((await decide(caseId, "escalate")).status).toBe(200);
      expect(await visible(postId)).toBe(true);
      expect(row("SELECT submission_state FROM community_submissions WHERE id = ?", submissionId).submission_state).toBe("approved");
    });

    it("nimmt leere Anfragen und leere Verweise an, statt mit einem Serverfehler zu enden", async () => {
      expect((await call("POST", "/labels/svg-report", author)).status).toBeLessThan(500);
      const ticket = await call("POST", "/support/tickets", author, { category: "Frage", subject: "Hallo", body: "Eine Frage", shareProjectId: null });
      expect(ticket.status).toBe(201);
    });

    it("nimmt einen Beitrag bei Rücknahme und nachträglicher Ablehnung aus der Ansicht", async () => {
      const withdrawn = await publish("Zurückgezogen");
      expect((await call("POST", `/community/submissions/${withdrawn.submissionId}/withdraw`, author)).status).toBe(200);
      expect(await visible(withdrawn.postId)).toBe(false);
      expect((await call("POST", `/moderation/posts/${withdrawn.postId}/visibility`, staff, { state: "published" })).status).toBe(409);

      const rejected = await publish("Abgelehnt");
      expect((await decide(rejected.caseId, "reject")).status).toBe(200);
      expect(await visible(rejected.postId)).toBe(false);
    });

    it("zeigt dem Team den Inhalt eines Falls, ohne die Meldenden zu nennen", async () => {
      const { projectId } = await project(author, "Quelle", "Alt");
      const { caseId } = await submit(author, projectId, "Fall mit Inhalt");
      const parameters = { ...api.platform.registry.get("organizer-systems")!.defaultParameters, organizerFamily: "cable_tag", labelText: "Neu" };
      expect((await call("POST", `/projects/${projectId}/revisions`, author, { expectedRevisionCounter: 1, parameters })).status).toBeLessThan(300);

      const detail = await call("GET", `/moderation/cases/${caseId}`, staff);
      expect(detail.status).toBe(200);
      expect(Object.keys(detail.body).sort()).toEqual(
        ["authorId", "authorName", "caseId", "caseState", "caseType", "createdAt", "isOwn", "kind", "moduleId", "moduleVersion", "parameters", "publicationState", "reports", "text", "title", "versionCounter"]
      );
      expect(detail.body).toMatchObject({
        caseId, caseType: "submission", kind: "submission", versionCounter: 1, title: "Fall mit Inhalt", text: "Für die Werkbank",
        authorId: author.userId, authorName: "autor", isOwn: false, moduleId: "organizer-systems", moduleVersion: "1.1.0", publicationState: null, reports: [],
      });
      // As handed in, not as the project looks now
      expect(detail.body.parameters.labelText).toBe("Alt");

      const { postId } = await publish("Beitrag im Fall");
      const postCase = await call("GET", `/moderation/cases/${await report("post", postId)}`, staff);
      expect(postCase.body).toMatchObject({ caseType: "report", kind: "post", title: "Beitrag im Fall", publicationState: "published", moduleId: "organizer-systems" });
      expect(postCase.body.reports).toEqual([{ reason: "Unpassend", details: "Bitte ansehen", createdAt: expect.any(String) }]);
      expect(postCase.res.body).not.toContain(reader.userId);
      expect(postCase.res.body).not.toContain("@gesamt.test");

      const comment = await call("POST", `/community/posts/${postId}/comments`, staff, { body: "Kommentar vom Team" });
      const commentCase = await call("GET", `/moderation/cases/${await report("comment", comment.body.commentId ?? comment.body.id)}`, staff);
      expect(commentCase.body).toMatchObject({ kind: "comment", text: "Kommentar vom Team", isOwn: true, moduleId: null, parameters: null });

      expect((await call("GET", `/moderation/cases/${caseId}`, reader)).status).toBe(403);
      const unknown = await call("GET", "/moderation/cases/unbekannt", staff);
      expect([unknown.status, unknown.body.code]).toEqual([404, "CORE.CASE_NOT_FOUND"]);
    });

    it("berechnet das Modell eines Falls aus dem eingereichten Stand, auch mit eigenen Messwerten des Mitglieds", async () => {
      const { projectId } = await project(author);
      const { caseId } = await submit(author, projectId);
      const preview = await call("POST", `/moderation/cases/${caseId}/preview`, staff);
      expect(preview.status).toBe(200);
      expect(preview.body.parts.length).toBeGreaterThan(0);
      expect(preview.body.inputDigest).toBeTruthy();
      expect((await call("POST", `/moderation/cases/${caseId}/preview`, reader)).status).toBe(403);

      const shaft = api.platform.referenceObjects.create(api.platform.identity.authenticateSession(author.cookies.fnx_session!)!.actor, {
        name: "Privater Stab",
        measurementSchemaId: "spare-parts.round-shaft.v1",
        measuredValues: { outerDiameterMm: 12, availableLengthMm: 18 },
        measurementMethod: "Messschieber",
        uncertaintyMm: 0.05,
      });
      const parameters = structuredClone(CURATED_SPARE_PART_TEMPLATES[0]!.parameters) as unknown as { interface: { source: unknown } };
      parameters.interface.source = { kind: "reference_object", referenceObjectRevisionId: shaft.revisionId, diameterKey: "outerDiameterMm", availableLengthKey: "availableLengthMm" };
      const measured = await call("POST", "/projects", author, {
        title: "Kappe", moduleId: "spare-parts", parameters, referenceObjectRevisionIds: [shaft.revisionId],
      });
      const own = await submit(author, measured.body.projectId, "Kappe nach Maß");
      const cap = await call("POST", `/moderation/cases/${own.caseId}/preview`, staff);
      expect(cap.body.issues.filter((i: { severity: string }) => i.severity === "blocker")).toEqual([]);
      expect(cap.body.parts.length).toBeGreaterThan(0);

      const { postId } = await publish("Nur Kommentar");
      const comment = await call("POST", `/community/posts/${postId}/comments`, author, { body: "Ohne Modell" });
      const none = await call("POST", `/moderation/cases/${await report("comment", comment.body.commentId ?? comment.body.id)}/preview`, staff);
      expect([none.status, none.body.message]).toEqual([404, "Zu diesem Fall gibt es kein 3D-Modell."]);
    });

    it("prüft den Titel einer Kollektion auch beim Ändern und hebt eine Prüfung nicht von selbst auf", async () => {
      const created = await call("POST", "/community/collections", author, { title: "Werkstatt", visibility: "public", rightsConfirmed: true });
      expect(created.status).toBe(201);
      const id = String(created.body.id ?? created.body.collectionId);
      const patch = (body: object) => call("PATCH", `/community/collections/${id}`, author, body);
      expect((await patch({ title: "x" })).body.code).toBe("CORE.COLLECTION_TITLE_INVALID");
      run("UPDATE user_collections SET moderation_status = 'hidden' WHERE id = ?", id);
      expect((await patch({ title: "Werkstatt neu", rightsConfirmed: true })).status).toBe(200);
      expect((await patch({ visibility: "private" })).status).toBe(200);
      expect((await patch({ visibility: "public", rightsConfirmed: true })).status).toBe(200);
      expect(row("SELECT moderation_status AS s FROM user_collections WHERE id = ?", id).s).toBe("hidden");
    });

    it("begrenzt Kommentare und Einsprüche und beachtet Einschränkungen auch bei Nachdrucken", async () => {
      const { postId } = await publish("Für Grenzen");
      const say = (body: string) => call("POST", `/community/posts/${postId}/comments`, author, { body });
      expect((await say("   ")).body.code).toBe("CORE.COMMENT_INVALID");
      expect((await say("a".repeat(2001))).body.code).toBe("CORE.COMMENT_INVALID");

      const hidden = await call("POST", `/moderation/posts/${postId}/visibility`, staff, { state: "hidden" });
      const appeal = (s: Session) => call("POST", "/community/appeals", s, { decisionId: hidden.body.decisionId, reason: "Bitte noch einmal prüfen" });
      expect((await appeal(reader)).status).toBe(404);
      expect((await appeal(author)).status).toBe(201);
      expect((await appeal(author)).status).toBe(409);

      const limited = await member("eingeschraenkt");
      const { postId: open } = await publish("Zum Nachdrucken");
      const restriction = { targetUserId: limited.userId, caseKey: "k", scopes: ["community_post"], durationHours: 1, reason: "Test" };
      expect((await call("POST", "/moderation/restrictions", staff, restriction)).status).toBe(201);
      expect((await call("POST", "/community/makes", limited, { targetType: "community_post", targetId: open })).status).toBe(403);
    });
  });

  describe("Projekte und Dateien", () => {
    it("nimmt nur echte Ablaufdaten an und vergleicht sie einheitlich", async () => {
      const { projectId } = await project(author);
      const share = (expiresAt: unknown) => call("POST", `/projects/${projectId}/shares`, author, { expiresAt });
      expect((await share("morgen")).body.code).toBe("CORE.SHARE_EXPIRY_INVALID");
      expect((await share("2030-01-01T02:00:00+02:00")).body.expiresAt).toBe("2030-01-01T00:00:00.000Z");
      expect((await share(null)).body.expiresAt).toBeNull();
    });

    it("liefert beim Öffnen nur die aktuelle Version vollständig", async () => {
      const { projectId, revisionId } = await project(author, "Lang", "Erste");
      const parameters = { ...api.platform.registry.get("organizer-systems")!.defaultParameters, organizerFamily: "cable_tag", labelText: "Zweite" };
      await call("POST", `/projects/${projectId}/revisions`, author, { expectedRevisionCounter: 1, parameters });
      const { project: opened } = (await call("GET", `/projects/${projectId}`, author)).body;
      expect(opened.revisions.map((r: { revisionNumber: number }) => r.revisionNumber)).toEqual([2, 1]);
      expect(opened.revisions[0].parameters.labelText).toBe("Zweite");
      expect(opened.revisions[1]).toMatchObject({ revisionId, createdAt: expect.any(String) });
      expect(opened.revisions[1].parameters).toBeUndefined();
      const old = await call("POST", `/projects/${projectId}/geometry/preview`, author, { revisionId });
      expect([old.status, old.body.revisionId]).toEqual([200, revisionId]);
    });

    it("nimmt Druckprofile, Stile und Messwerte nur an, wenn sie dem Mitglied gehören und gültig sind", async () => {
      const profile = await call("POST", "/print-profiles", reader, {
        name: "Nur für mich", printerName: "Werkstattdrucker", buildVolumeMm: [200, 200, 200], nozzleMm: 0.4, layerHeightMm: 0.2, notes: "privat",
      });
      expect(profile.status).toBe(201);
      const using = (s: Session) =>
        call("POST", "/projects", s, { title: "Mit Profil", moduleId: "labels", printProfileRevisionId: profile.body.revisionId });
      expect((await using(author)).body.code).toBe("CORE.PRINT_PROFILE_FORBIDDEN");
      expect((await using(reader)).status).toBe(201);

      const object = await call("POST", "/objects", author, {
        name: "Stab", measurementSchemaId: "spare-parts.round-shaft.v1", measuredValues: { outerDiameterMm: 12, availableLengthMm: 18 }, measurementMethod: "Messschieber",
      });
      expect(object.status).toBe(201);
      const again = await call("POST", `/objects/${object.body.referenceObjectId}/revisions`, author, {
        measuredValues: { outerDiameterMm: -3, availableLengthMm: 18 }, measurementMethod: "Messschieber",
      });
      expect([again.status, again.body.code]).toEqual([400, "CORE.NUMBER_INVALID"]);
    });

    it("legt Passproben mit den Werten echter Ersatzteil-Vorlagen an und erklärt ungültige", async () => {
      for (const tpl of CURATED_SPARE_PART_TEMPLATES.filter((t) => t.parameters.interface)) {
        const { fitDefinition, featureId } = tpl.parameters.interface!;
        const created = await call("POST", "/projects", author, { title: tpl.title, moduleId: "spare-parts", parameters: tpl.parameters });
        const fit = (definition: unknown) =>
          call("POST", "/fit-tests", author, {
            projectId: created.body.projectId,
            featureId,
            fitDefinition: definition,
            variants: [-0.1, 0, 0.1].map((valueMm, i) => ({
              id: `v${i}`,
              label: `Variante ${i}`,
              delta: { parameterPath: "/parameters/interface/fitDefinition/clearance/valueMm", quantity: "clearance", basis: fitDefinition.clearance.basis, valueMm },
            })),
          });
        const ok = await fit(fitDefinition);
        expect([tpl.slug, ok.status, ok.body.message]).toEqual([tpl.slug, 201, undefined]);
        const bad = await fit({ ...fitDefinition, axialClearanceMm: -9 });
        expect([bad.status, bad.body.code]).toEqual([400, "CORE.FIT_DEFINITION_INVALID"]);
        expect(bad.body.message).not.toMatch(/[{}[\]]/);
        expect(bad.body.issues.length).toBeGreaterThan(0);
      }
    });

    it("liefert Dateien mit Umlauten und Anführungszeichen im Namen aus, ohne sie als Seite auszuführen", async () => {
      const boundary = "x";
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
      const payload = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="Größe 😀.svg"\r\nContent-Type: image/svg+xml\r\n\r\n${svg}\r\n--${boundary}--\r\n`;
      const up = await call("POST", "/assets", author, payload, { "content-type": `multipart/form-data; boundary=${boundary}`, "x-rights-confirmed": "true" });
      expect(up.status).toBe(201);
      const id = String(up.body.assetId ?? up.body.id);
      run("UPDATE assets SET original_filename = ? WHERE id = ?", 'Größe "1"\r\n😀.svg', id);
      const file = await call("GET", `/assets/${id}/content`, author);
      expect(file.status).toBe(200);
      expect(file.res.headers["content-disposition"]).toBe(`inline; filename="Groe 1.svg"; filename*=UTF-8''Gr%C3%B6%C3%9Fe%20%221%22%F0%9F%98%80.svg`);
      expect(file.res.headers["content-security-policy"]).toContain("sandbox");
      expect(file.res.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("prüft Zeichnungen auch mit Namensraum-Präfix und Archive vor dem Entpacken", () => {
      const check = (inner: string) => validateSvgContent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg">${inner}</svg>`).ok;
      expect(["<rect/>", "<s:script>1</s:script>", "<s:foreignObject/>"].map(check)).toEqual([true, false, false]);

      const zip = zipSync({ "gross.bin": new Uint8Array(120 * 1024 * 1024) }, { level: 1 });
      const before = process.memoryUsage().arrayBuffers;
      const checked = validateZipSafety(zip);
      expect(checked.issues.map((i) => i.code)).toEqual(["CORE.ARCHIVE_TOO_LARGE"]);
      expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(60 * 1024 * 1024);
      expect(validateZipSafety(zipSync({ "a.txt": strToU8("a") })).ok).toBe(true);
    });

    it("hinterlässt nach einem abgebrochenen Import keine Dateien", async () => {
      const { projectId } = await project(author);
      const exported = await call("POST", `/projects/${projectId}/exports`, author, { format: "forge-project-json" });
      const pkg = (await call("GET", `/exports/${exported.body.jobId}/download`, author)).res.json();
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
      const { createHash } = await import("node:crypto");
      pkg.assets = [{ assetId: "alt", sha256: createHash("sha256").update(svg).digest("hex"), mediaType: "image/svg+xml", originalFilename: "a.svg", encoding: "base64", data: svg.toString("base64") }];
      const count = () => row("SELECT (SELECT COUNT(*) FROM assets) AS a, (SELECT COUNT(*) FROM projects) AS p");
      const before = count();
      const failing = vi.spyOn(api.platform.projects as unknown as { buildDependencyManifest: () => unknown }, "buildDependencyManifest").mockImplementation(() => {
        throw new Error("CORE.TEST_ABORT: Abbruch");
      });
      try {
        expect((await call("POST", "/projects/import", author, pkg)).body.code).toBe("CORE.TEST_ABORT");
      } finally {
        failing.mockRestore();
      }
      expect(count()).toEqual(before);
      expect((await call("POST", "/projects/import", author, pkg)).status).toBe(201);
    });

    it("lässt einen gescheiterten Export mit demselben Schlüssel neu laufen und beendet unterbrochene", async () => {
      const { projectId } = await project(author);
      const start = () => call("POST", `/projects/${projectId}/exports`, author, { format: "stl", idempotencyKey: "gleich" });
      const first = (await start()).body.jobId;
      expect((await start()).body.jobId).toBe(first);
      run("UPDATE export_jobs SET status = 'running' WHERE id = ?", first);
      expect(api.platform.exports.failInterruptedJobs()).toBe(1);
      expect(row("SELECT status FROM export_jobs WHERE id = ?", first).status).toBe("failed");
      const second = await start();
      expect(second.body.jobId).not.toBe(first);
      expect(second.body.status).toBe("succeeded");
    });

    it("baut eine Serie weiter, wenn ein einzelnes Teil scheitert, und löscht ihr Archiv nach sieben Tagen", async () => {
      const { projectId } = await project(author);
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const real = api.platform.geometry.runner;
      api.platform.geometry.runner = (request, data) => {
        if (request.parameters.labelText === "kaputt") throw new RangeError("Absturz");
        return real(request, data);
      };
      let batch;
      try {
        batch = await call("POST", "/batches", author, {
          projectId, title: "Serie", format: "stl",
          variants: ["gut", "kaputt", "besser"].map((labelText, i) => ({ itemId: `${i}`, filename: `${i}.stl`, parameterOverrides: { labelText } })),
        });
      } finally {
        api.platform.geometry.runner = real;
        log.mockRestore();
      }
      expect(batch.body.items.map((i: { status: string }) => i.status)).toEqual(["succeeded", "failed", "succeeded"]);
      const url = `/batches/${batch.body.batchId}/download`;
      expect((await call("GET", url, author)).status).toBe(200);
      api.platform.accounts.purgeExpiredRecords(new Date(Date.now() + 8 * DAY));
      const gone = await call("GET", url, author);
      expect(gone.body.code).toBe("CORE.BATCH_EXPIRED");
    });

    it("begrenzt Berechnungen je Mitglied und nicht je Anschluss", async () => {
      const busy = await member("fleissig");
      const { projectId } = await project(busy);
      const preview = (s: Session, id: string) => call("POST", `/projects/${id}/geometry/preview`, s, {});
      let last = 200;
      for (let i = 0; i < 500 && last === 200; i++) last = (await preview(busy, projectId)).status;
      expect(last).toBe(429);
      expect((await preview(author, (await project(author)).projectId)).status).toBe(200);
    });
  });

  describe("Datenbank und Betrieb", () => {
    const inDir = async (work: (dir: string) => void | Promise<void>) => {
      const dir = mkdtempSync(join(tmpdir(), "fnx-gesamt-"));
      try {
        await work(dir);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("aktualisiert eine alte Datenbank: Suchindizes, unlesbare Ablaufdaten enden", () =>
      inDir((dir) => {
        const file = join(dir, "alt.sqlite");
        const old = new ForgeDatabase(file);
        old.db.exec(`
          PRAGMA foreign_keys = OFF;
          DELETE FROM _migrations WHERE id LIKE '013%';
          DROP INDEX idx_projects_owner;
          INSERT INTO project_shares (id, project_id, revision_id, owner_id, share_code, expires_at, created_at) VALUES
            ('kaputt', 'p', 'r', 'o', 'c1', 'morgen', ''), ('gut', 'p', 'r', 'o', 'c2', '2099-01-01T00:00:00.000Z', '');
        `);
        old.close();
        const db = new ForgeDatabase(file);
        const all = (sql: string) => (db.db.prepare(sql).all() as object[]).map((r) => ({ ...r }));
        expect(all("SELECT id, revoked_at IS NOT NULL AS ended FROM project_shares ORDER BY id")).toEqual([{ id: "gut", ended: 0 }, { id: "kaputt", ended: 1 }]);
        expect(JSON.stringify(all("EXPLAIN QUERY PLAN SELECT * FROM projects WHERE owner_id = 'x'"))).toContain("idx_projects_owner");
        expect(all("PRAGMA busy_timeout")).toEqual([{ timeout: 5000 }]);
        db.close();
      }));

    it("sichert die offene Datenbank und stellt sie ohne Reste der alten wieder her", () =>
      inDir((dir) => {
        const file = join(dir, "live.sqlite");
        const copy = join(dir, "sicherung.sqlite");
        const live = new ForgeDatabase(file);
        const setting = (db: ForgeDatabase) => (db.db.prepare("SELECT value_json AS v FROM platform_settings WHERE key = 'k'").get() as { v: string }).v;
        live.db.exec("INSERT INTO platform_settings (key, version, value_json, updated_at) VALUES ('k', 1, '\"gesichert\"', '')");
        const res = spawnSync(process.execPath, ["--import", "tsx", "apps/api/src/backup.ts", copy], {
          cwd: ROOT, encoding: "utf8", env: { ...process.env, FORGE_DB_PATH: file },
        });
        expect([res.status, res.stderr]).toEqual([0, ""]);
        live.db.exec("UPDATE platform_settings SET value_json = '\"danach\"' WHERE key = 'k'");
        const wal = readFileSync(`${file}-wal`);
        live.close();
        // What a killed server leaves behind
        writeFileSync(`${file}-wal`, wal);
        const restored = ForgeDatabase.restoreFrom(copy, file);
        expect(setting(restored)).toBe('"gesichert"');
        restored.close();
      }));

    it("startet den Worker auch auf Windows", () =>
      inDir((dir) => {
        const res = spawnSync(process.execPath, ["--import", "tsx", "apps/worker/src/worker.ts"], {
          cwd: ROOT, encoding: "utf8", timeout: 12_000, env: { ...process.env, FORGE_DB_PATH: join(dir, "w.sqlite"), FORGE_STORAGE_DIR: join(dir, "store") },
        });
        expect(res.stdout).toContain("[worker]");
      }));

    it("ersetzt den Rechen-Thread nach einem Absturz des Geometrie-Kerns, ohne Wartende zu verlieren", () =>
      inDir(async (dir) => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        // The real thread, but with a module that crashes on demand
        const entry = join(dir, "thread.mts");
        const load = (file: string) => JSON.stringify(pathToFileURL(join(ROOT, file)).href);
        writeFileSync(
          entry,
          `const { ModuleRegistry } = await import(${load("packages/core/src/index.ts")});
           const get = ModuleRegistry.prototype.get;
           let builds = 0;
           ModuleRegistry.prototype.get = function (...args) {
             const impl = get.apply(this, args);
             return impl && { ...impl, buildGeometry: async (request) => {
               if (request.parameters.crash) throw new WebAssembly.RuntimeError(request.parameters.crash);
               return { builds: ++builds };
             } };
           };
           await import(${load("apps/api/src/compute-worker.ts")});`
        );
        const compute = new ThreadedCompute(1, {} as ComputeTasks, { entry: pathToFileURL(entry) });
        const build = (parameters: object) => compute.run("build", [{ moduleId: "labels", parameters: { geheim: "Text", ...parameters } } as never, null]);
        try {
          expect(await build({})).toEqual({ builds: 1 });
          for (const crash of ["Aborted(). Build with -sASSERTIONS for more info.", "memory access out of bounds"]) {
            const [bad, ...waiting] = await Promise.allSettled([build({ crash }), build({}), build({})]);
            expect((bad as PromiseRejectedResult).reason).toMatchObject({ statusCode: 500, message: expect.stringMatching(/^CORE\.GEOMETRY_FAILED: Die Berechnung/) });
            // Counting starts over: a new thread
            expect(waiting.map((w) => (w as PromiseFulfilledResult<unknown>).value)).toEqual([{ builds: 1 }, { builds: 2 }]);
          }
          const lines = log.mock.calls.flat().join("\n");
          expect(lines).toContain("Geometrie-Kern abgestürzt (build labels): memory access out of bounds");
          expect(lines).not.toContain("geheim");
        } finally {
          await compute.close();
          log.mockRestore();
        }
      }));

    it("bittet ohne Rechen-Thread nach mehreren Abstürzen einmal um einen Neustart", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const restart = vi.fn();
      const own = createApiApp({ onKernelBroken: restart });
      injectAsMember(own);
      await own.app.ready();
      try {
        const labels = own.platform.registry.get("labels")!;
        labels.buildGeometry = async () => {
          throw new WebAssembly.RuntimeError("Aborted()");
        };
        const url = "/api/v1/public/collections/visitenkarte-nfc/preview";
        const answers = [];
        for (let i = 0; i < 4; i++) {
          answers.push((await own.app.inject({ method: "POST", url, payload: { parameters: { size: { widthMm: 80 + i, heightMm: 50, thicknessMm: 2 } } } })));
          expect(restart).toHaveBeenCalledTimes(i < 2 ? 0 : 1);
        }
        expect(answers.map((a) => [a.statusCode, a.json().code])).toEqual(Array(4).fill([500, "CORE.GEOMETRY_FAILED"]));
        const refusing = new LocalCompute({ combine: async () => { throw new TypeError("kein Absturz"); } } as unknown as ComputeTasks, restart);
        await expect(refusing.run("combine", [] as never)).rejects.toThrow("kein Absturz");
      } finally {
        await own.app.close();
        own.platform.close();
        log.mockRestore();
      }
    });

    it("wartet nicht unbegrenzt auf fremde Dienste", async () => {
      const silent = ((_url: string, init: RequestInit) =>
        new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason)))) as unknown as typeof fetch;
      await expect(withTimeout(silent, 30)("https://dienst.test")).rejects.toThrow(/timeout/i);
    });
  });
});
