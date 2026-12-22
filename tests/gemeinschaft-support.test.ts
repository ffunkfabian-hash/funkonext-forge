import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateTotpCode } from "../packages/core/src/index.js";
import { createApiApp, type ApiAppResult } from "../apps/api/src/app.js";
import { isKnownRoute } from "../packages/ui/src/helpers.js";

const PASSWORD = "Password1234!";
const DAY = 24 * 3600_000;

type Session = { cookies: Record<string, string>; headers: Record<string, string>; userId: string; name: string };
type Item = Record<string, any>;

describe("Gemeinschaft und Support", () => {
  let api: ApiAppResult;
  let admin: Session;
  let second: Session;
  let author: Session;
  let reader: Session;

  const call = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, s?: Session, payload?: unknown) => {
    const res = await api.app.inject({ method, url: `/api/v1${url}`, cookies: s?.cookies, headers: s?.headers, payload: payload as object });
    return { status: res.statusCode, body: res.json() as Item, text: res.body };
  };
  const row = (sql: string, ...args: string[]) => ({ ...(api.platform.db.db.prepare(sql).get(...args) as Item) });
  const run = (sql: string, ...args: Array<string | number>) => api.platform.db.db.prepare(sql).run(...args);

  const member = async (name: string): Promise<Session> => {
    const email = `${name}@gemeinschaft.test`;
    const reg = await call("POST", "/auth/register", undefined, { email, password: PASSWORD, displayName: name });
    await call("POST", "/auth/verify-email", undefined, { token: reg.body.devVerificationToken });
    const res = await api.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
    return {
      cookies: { fnx_session: res.cookies.find((c) => c.name === "fnx_session")!.value },
      headers: { "x-csrf-token": res.json().csrfToken },
      userId: res.json().user.id,
      name,
    };
  };
  const team = async (name: string, role: "admin" | "moderator", modules: string[] = []) => {
    const s = await member(name);
    const { secret } = (await call("POST", "/auth/mfa/enroll", s)).body;
    expect((await call("POST", "/auth/mfa/verify", s, { code: generateTotpCode(secret) })).status).toBe(200);
    run("UPDATE users SET role = ?, moderator_scopes_json = ? WHERE id = ?", role, JSON.stringify({ modules, languages: [], categories: [] }), s.userId);
    return s;
  };

  const submit = async (title: string, s = author) => {
    const moduleId = "organizer-systems";
    const created = await call("POST", "/projects", s, {
      title, moduleId, parameters: { ...api.platform.registry.get(moduleId)!.defaultParameters, organizerFamily: "cable_tag", labelText: "A" },
    });
    const res = await call("POST", "/community/submissions", s, {
      projectId: created.body.projectId, title, description: "Für die Werkbank", category: "Werkstatt & Schilder", license: "CC-BY-4.0", rightsConfirmed: true,
    });
    expect(res.status).toBe(201);
    return { projectId: String(created.body.projectId), submissionId: String(res.body.submissionId), caseId: String(res.body.caseId) };
  };
  const decide = async (caseId: string, action: string, extra: object = {}) => {
    const res = await call("POST", `/moderation/cases/${caseId}/decide`, admin, {
      expectedVersionCounter: row("SELECT version_counter AS v FROM moderation_cases WHERE id = ?", caseId).v, action, authorMessage: "Hinweis der Moderation", ...extra,
    });
    expect(res.status).toBe(200);
    return String(res.body.decisionId);
  };
  const publish = async (title: string, s = author) => {
    const sub = await submit(title, s);
    await decide(sub.caseId, "approve");
    return { ...sub, postId: String(row("SELECT id FROM community_posts WHERE submission_id = ?", sub.submissionId).id) };
  };
  const hidePost = async (postId: string, reason = "Bitte Titel ändern") => {
    const res = await call("POST", `/moderation/posts/${postId}/visibility`, admin, { state: "hidden", reason });
    expect(res.status).toBe(200);
    return String(res.body.decisionId);
  };
  const showPost = (postId: string) => call("POST", `/moderation/posts/${postId}/visibility`, admin, { state: "published" });
  /** Reports something and lets the moderation hide it. */
  const reportAndHide = async (targetType: string, targetId: string, internalNote = "") => {
    const report = await call("POST", "/community/reports", reader, { targetType, targetId, reason: "Unpassend", details: "Geheimer Hinweis" });
    const res = await call("POST", `/moderation/cases/${report.body.caseId}/resolve`, admin, {
      action: "hide", expectedVersionCounter: row("SELECT version_counter AS v FROM moderation_cases WHERE id = ?", report.body.caseId).v, authorMessage: "Verstößt gegen die Regeln", internalNote,
    });
    expect(res.status).toBe(200);
    return String(res.body.decisionId);
  };
  const appeal = async (decisionId: string, s = author) => {
    const res = await call("POST", "/community/appeals", s, { decisionId, reason: "Das war ein Missverständnis" });
    expect(res.status).toBe(201);
    return String(res.body.appealId);
  };
  const answer = (appealId: string, outcome: "upheld" | "overturned", s = second) =>
    call("POST", `/moderation/appeals/${appealId}/decide`, s, { outcome, decisionNote: "Noch einmal geprüft", internalNote: "NUR FÜRS TEAM" });
  /** Appeals and wins. Returns what became of the content. */
  const win = async (decisionId: string, s = author) => {
    const res = await answer(await appeal(decisionId, s), "overturned");
    expect(res.status).toBe(200);
    return String(res.body.effect);
  };
  const visible = async (postId: string) => (await call("GET", `/community/posts/${postId}`, reader)).status === 200;
  const comment = async (postId: string, body: string, s: Session) => {
    const res = await call("POST", `/community/posts/${postId}/comments`, s, { body });
    expect(res.status).toBe(201);
    return String(res.body.commentId);
  };
  const comments = async (postId: string, s = reader) => (await call("GET", `/community/posts/${postId}/comments`, s)).body;
  const notifications = async (s: Session) => (await call("GET", "/notifications", s)).body.items as Item[];

  beforeAll(async () => {
    api = createApiApp();
    await api.app.ready();
    admin = await team("leitung", "admin");
    second = await team("zweite", "admin");
    author = await member("autor");
    reader = await member("leser");
  });
  afterAll(async () => {
    await api.app.close();
    api.platform.close();
  });

  describe("Benachrichtigungen", () => {
    it("zählt ungelesene und markiert einzelne und alle, aber nur eigene", async () => {
      const s = await member("post");
      const add = (title: string) => api.platform.notifications.notify(s.userId, { kind: "test", title, body: "Text", link: "/app/community" });
      const first = add("Erste");
      add("Zweite");
      expect((await call("GET", "/notifications/unread", s)).body).toEqual({ unread: 2 });
      await call("POST", `/notifications/${first}/read`, reader);
      expect((await call("GET", "/notifications/unread", s)).body.unread).toBe(2);
      await call("POST", `/notifications/${first}/read`, s);
      const readAt = row("SELECT read_at FROM notifications WHERE id = ?", first).read_at;
      await call("POST", `/notifications/${first}/read`, s);
      expect(row("SELECT read_at FROM notifications WHERE id = ?", first).read_at).toBe(readAt);

      const upTo = (await notifications(s))[0]!.created_at;
      run("UPDATE notifications SET created_at = '2999-01-01T00:00:00.000Z' WHERE id = ?", add("Kam erst danach"));
      expect((await call("POST", "/notifications/read-all", s, { upTo })).body).toEqual({ unread: 1 });
      expect((await call("GET", "/notifications", s)).body.unread).toBe(1);
      expect((await call("POST", "/notifications/read-all", s)).body.unread).toBe(1);
      expect((await call("GET", "/notifications/unread")).status).toBe(401);
      expect(Object.keys((await notifications(s))[0]!).sort()).toEqual(["body", "created_at", "id", "kind", "link", "read_at", "title"]);
    });

    it("nennt das Ende einer Einschränkung lesbar, auch in früheren Nachrichten und beim Schreiben", async () => {
      const s = await member("gebremst");
      const { postId } = await publish("Ohne Kommentar");
      const res = await call("POST", "/moderation/restrictions", admin, { targetUserId: s.userId, caseKey: "k", scopes: ["community_comment"], durationHours: 24, reason: "Zu viel Werbung" });
      expect(res.status).toBe(201);
      api.platform.notifications.notify(s.userId, { kind: "community_restriction", title: "Alt", body: "Werbung (bis 2026-12-24T14:30:00.000Z)." });
      const items = await notifications(s);
      expect(items.map((n) => n.body).join(" ")).not.toMatch(/\d{4}-\d\d-\d\dT/);
      expect(items.find((n) => n.title === "Alt")!.body).toBe("Werbung (bis 24. Dezember 2026 um 15:30 Uhr).");

      const denied = await call("POST", `/community/posts/${postId}/comments`, s, { body: "Hallo" });
      expect([denied.status, denied.body.code]).toEqual([403, "CORE.COMMUNITY_RESTRICTED"]);
      expect(denied.body.message).not.toMatch(/\d{4}-\d\d-\d\dT/);
      expect((await comments(postId, s)).restrictedUntil).toBe(res.body.endsAt);
      expect((await comments(postId)).restrictedUntil).toBeNull();
      const own = (await call("GET", "/community/decisions/own", s)).body;
      expect(own.restrictions).toEqual([{ id: res.body.restrictionId, scopes: ["community_comment"], reason: "Zu viel Werbung", endsAt: res.body.endsAt }]);
    });
  });

  describe("Kommentare", () => {
    it("zeigt Kommentare seitenweise mit Name und Zeit, ohne interne Angaben", async () => {
      const { postId } = await publish("Viel besprochen");
      for (let i = 0; i < 45; i++) {
        run("INSERT INTO community_comments (id, post_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)", `c-${String(i).padStart(2, "0")}`, postId, reader.userId, `Nummer ${i}`,
          // Several within the same millisecond must neither be skipped nor shown twice
          `2026-01-01T00:00:00.${String(Math.floor(i / 10)).padStart(3, "0")}Z`);
      }
      const seen: string[] = [];
      let cursor: string | null = "";
      let pages = 0;
      while (cursor !== null) {
        const page: Item = (await call("GET", `/community/posts/${postId}/comments?cursor=${encodeURIComponent(cursor)}`, author)).body;
        expect(page.total).toBe(pages === 0 ? 45 : 44);
        seen.push(...page.items.map((c: Item) => c.body));
        cursor = page.nextCursor;
        // Deleting where the page ended does not break the next one
        if (pages++ === 0) run("DELETE FROM community_comments WHERE id = 'c-25'");
      }
      expect([pages, seen.length, new Set(seen).size, seen[0]]).toEqual([3, 45, 45, "Nummer 44"]);
      const { items } = await comments(postId, author);
      expect(items[0]).toEqual({ id: "c-44", authorId: reader.userId, authorName: "leser", body: "Nummer 44", createdAt: "2026-01-01T00:00:00.004Z", isOwn: false });
      const post = (await call("GET", `/community/posts/${postId}`, reader)).body.post;
      expect(post.commentsCount).toBe(44);
      expect((await call("GET", `/community/posts/${postId}/comments`)).status).toBe(401);
    });

    it("zeigt ausgeblendete Kommentare und die zu ausgeblendeten Beiträgen niemandem", async () => {
      const { postId } = await publish("Wird ausgeblendet");
      const bad = await comment(postId, "Werbung", author);
      await comment(postId, "Schönes Modell", reader);
      await reportAndHide("comment", bad);
      expect((await comments(postId)).items.map((c: Item) => c.body)).toEqual(["Schönes Modell"]);
      expect((await comments(postId)).total).toBe(1);
      await hidePost(postId);
      const gone = await call("GET", `/community/posts/${postId}/comments`, reader);
      expect([gone.status, gone.body.code]).toEqual([404, "CORE.POST_NOT_FOUND"]);
      expect((await call("GET", `/community/posts/${postId}`, reader)).status).toBe(404);
      expect((await call("POST", `/community/posts/${postId}/comments`, reader, { body: "Zu spät" })).status).toBe(404);
    });

    it("lässt nur eigene Kommentare löschen und schließt offene Meldungen dazu", async () => {
      const { postId } = await publish("Zum Aufräumen");
      const id = await comment(postId, "Vertippt", reader);
      const report = await call("POST", "/community/reports", author, { targetType: "comment", targetId: id, reason: "Unpassend" });
      expect((await call("DELETE", `/community/comments/${id}`, author)).status).toBe(403);
      expect((await call("DELETE", `/community/comments/${id}`, admin)).status).toBe(403);
      expect((await call("DELETE", `/community/comments/${id}`, reader)).status).toBe(200);
      expect((await call("DELETE", `/community/comments/${id}`, reader)).status).toBe(404);
      expect((await comments(postId)).items).toEqual([]);
      expect(row("SELECT case_state FROM moderation_cases WHERE id = ?", report.body.caseId).case_state).toBe("closed");
    });

    it("sagt dem Autor Bescheid, aber nicht bei jedem Satz und nicht bei sich selbst", async () => {
      const s = await member("urheber");
      const { postId } = await publish("Mit Echo", s);
      const about = async () => (await notifications(s)).filter((n) => n.kind === "community.new_comment");
      await comment(postId, "Von mir selbst", s);
      expect(await about()).toEqual([]);
      await comment(postId, "Erster", reader);
      await comment(postId, "Zweiter", reader);
      const [note, ...others] = await about();
      expect(others).toEqual([]);
      expect(note).toMatchObject({ body: "leser hat „Mit Echo“ kommentiert.", link: `/app/community/posts/${postId}` });
      await call("POST", `/notifications/${note!.id}/read`, s);
      await comment(postId, "Dritter", reader);
      expect(await about()).toHaveLength(2);
    });

    it("entfernt Kommentare und Nachrichten eines gelöschten Kontos", async () => {
      const s = await member("fluechtig");
      const { postId } = await publish("Bleibt stehen");
      await comment(postId, "Bin bald weg", s);
      run("UPDATE users SET account_state = 'deletion_pending', deletion_requested_at = ? WHERE id = ?", new Date(Date.now() - 60 * DAY).toISOString(), s.userId);
      expect((await api.platform.accounts.purgeDueAccounts()).purged).toBe(1);
      expect((await comments(postId)).items).toEqual([]);
      expect((await notifications(author)).some((n) => n.body.includes("fluechtig"))).toBe(false);
    });

    it("begrenzt, wie schnell jemand schreibt", async () => {
      const s = await member("vielschreiber");
      const { postId } = await publish("Beliebt");
      const codes: number[] = [];
      for (let i = 0; i < 21; i++) codes.push((await call("POST", `/community/posts/${postId}/comments`, s, { body: `Nr. ${i}` })).status);
      expect([codes[19], codes[20]]).toEqual([201, 429]);
    });
  });

  describe("Entscheidungen und Einsprüche", () => {
    it("zeigt dem Mitglied nur eigene Entscheidungen und nichts Internes", async () => {
      const s = await member("betroffen");
      const { postId } = await publish("Eigener Beitrag", s);
      const id = await comment(postId, "Mein eigener Satz", s);
      const decisionId = await reportAndHide("comment", id, "INTERNE NOTIZ");
      const own = await call("GET", "/community/decisions/own", s);
      const item = (own.body.items as Item[]).find((d) => d.decisionId === decisionId)!;
      expect(item).toEqual({
        decisionId, kind: "comment", title: "Eigener Beitrag", text: "Mein eigener Satz", contentState: "hidden", action: "hide",
        message: "Verstößt gegen die Regeln", decidedAt: expect.any(String), canAppeal: true, appeal: null,
      });
      for (const secret of ["INTERNE NOTIZ", "Geheimer Hinweis", "Unpassend", reader.userId, admin.userId, "leitung", "@gemeinschaft.test"]) expect(own.text).not.toContain(secret);
      expect((await call("GET", "/community/decisions/own", reader)).text).not.toContain(decisionId);
      expect((await call("POST", "/community/appeals", reader, { decisionId, reason: "Fremd" })).status).toBe(404);

      const note = (await notifications(s)).find((n) => n.kind === "content_moderation")!;
      expect(note.link).toBe(`/app/decisions?id=${decisionId}`);

      const appealId = await appeal(decisionId, s);
      expect((await call("POST", "/community/appeals", s, { decisionId, reason: "Noch einmal" })).status).toBe(409);
      expect((await answer(appealId, "upheld")).body).toEqual({ appealId, outcome: "upheld", effect: null });
      const after = await call("GET", "/community/decisions/own", s);
      expect((after.body.items as Item[]).find((d) => d.decisionId === decisionId)).toMatchObject({
        canAppeal: false, contentState: "hidden",
        appeal: { state: "upheld", reason: "Das war ein Missverständnis", answer: "Noch einmal geprüft", answeredAt: expect.any(String) },
      });
      for (const secret of ["NUR FÜRS TEAM", second.userId, "zweite"]) expect(after.text).not.toContain(secret);
      expect((await comments(postId)).items).toEqual([]);
    });

    it("lässt nur eine unabhängige Person entscheiden, genau einmal und mit Begründung", async () => {
      const { postId } = await publish("Streitfall");
      const appealId = await appeal(await hidePost(postId));
      const listed = async (s: Session) => ((await call("GET", "/moderation/appeals", s)).body.items as Item[]).find((a) => a.appealId === appealId)!;
      expect(await listed(second)).toMatchObject({
        state: "open", conflict: null, appellantName: "autor", reason: "Das war ein Missverständnis", kind: "post", title: "Streitfall", text: "Für die Werkbank",
        contentState: "hidden", hasModel: true, effectIfGranted: "restored", decision: { action: "hide", message: "Bitte Titel ändern" },
      });
      expect((await listed(admin)).conflict).toBe("decider");
      expect((await answer(appealId, "overturned", admin)).body.code).toBe("CORE.APPEAL_CONFLICT_OF_INTEREST");
      expect((await call("GET", "/moderation/appeals", reader)).status).toBe(403);
      expect((await answer(appealId, "overturned", reader)).status).toBe(403);
      expect((await call("POST", `/moderation/appeals/${appealId}/decide`, second, { outcome: "upheld", decisionNote: "  " })).body.code).toBe("CORE.APPEAL_NOTE_REQUIRED");
      expect(await visible(postId)).toBe(false);
      expect((await answer(appealId, "overturned")).status).toBe(200);
      expect((await answer(appealId, "upheld")).status).toBe(409);
      expect(await visible(postId)).toBe(true);
      expect((await listed(second))).toMatchObject({ state: "overturned", answer: "Noch einmal geprüft", effectIfGranted: null });
      expect(row("SELECT actor_id FROM audit_logs WHERE action = 'appeal.overturned' AND resource_id = ?", appealId).actor_id).toBe(second.userId);

      // Someone from the team who is affected cannot decide either
      const own = await publish("Vom Team", second);
      const ownAppeal = await appeal(await hidePost(own.postId), second);
      expect(((await call("GET", "/moderation/appeals", second)).body.items as Item[]).find((a) => a.appealId === ownAppeal)!.conflict).toBe("appellant");
      expect((await answer(ownAppeal, "overturned")).body.code).toBe("CORE.APPEAL_CONFLICT_OF_INTEREST");
    });

    it("hält sich an die Zuständigkeit für Module, auch bei Kommentaren", async () => {
      const outside = await team("fachfremd", "moderator", ["labels"]);
      const inside = await team("zustaendig", "moderator", ["organizer-systems"]);
      const { postId } = await publish("Modulgrenze");
      const appealId = await appeal(await reportAndHide("comment", await comment(postId, "Streitbar", author)));
      const ids = async (s: Session) => ((await call("GET", "/moderation/appeals", s)).body.items as Item[]).map((a) => a.appealId);
      expect(await ids(outside)).not.toContain(appealId);
      expect((await answer(appealId, "overturned", outside)).body.code).toBe("CORE.FORBIDDEN_SCOPE");
      expect(await ids(inside)).toContain(appealId);
      expect((await answer(appealId, "overturned", inside)).body.effect).toBe("restored");
    });

    it("macht Kommentar, Nachdruck, Kollektion und abgelehnten Beitrag wieder sichtbar", async () => {
      const { postId, submissionId, caseId } = await publish("Kommt zurück");
      const commentId = await comment(postId, "Zu Unrecht weg", author);
      expect(await win(await reportAndHide("comment", commentId))).toBe("restored");
      expect((await comments(postId)).items.map((c: Item) => c.id)).toContain(commentId);

      const make = await call("POST", "/community/makes", author, { targetType: "community_post", targetId: postId, printNote: "Gut" });
      expect(await win(await reportAndHide("make", make.body.id))).toBe("restored");
      expect(row("SELECT moderation_status AS s FROM community_makes WHERE id = ?", make.body.id).s).toBe("approved");

      const col = await call("POST", "/community/collections", author, { title: "Meine Werkstatt", visibility: "public", rightsConfirmed: true });
      const moderate = (status: string) => call("POST", `/moderation/user-collections/${col.body.id}/moderate`, admin, { status, reason: "Titel" });
      expect((await moderate("hidden")).status).toBe(200);
      const byModerator = row("SELECT d.id FROM moderation_decisions d JOIN moderation_cases c ON c.id = d.case_id WHERE c.target_id = ?", col.body.id);
      const collectionNote = (await notifications(author)).find((n) => n.kind === "collection_moderation")!;
      expect(collectionNote.link).toBe(`/app/decisions?id=${byModerator.id}`);
      expect(await win(String(byModerator.id))).toBe("restored");
      expect(row("SELECT moderation_status AS s FROM user_collections WHERE id = ?", col.body.id).s).toBe("approved");

      expect(await win(await decide(caseId, "reject"))).toBe("restored");
      expect(await visible(postId)).toBe(true);
      expect(row("SELECT submission_state AS s FROM community_submissions WHERE id = ?", submissionId).s).toBe("approved");
      expect((await notifications(author))[0]).toMatchObject({ kind: "appeal_decision", title: "Dein Einspruch war erfolgreich", body: "Noch einmal geprüft\n\nDein Inhalt ist wieder sichtbar." });
    });

    it("erklärt bei einer nie veröffentlichten Einsendung das neue Einreichen", async () => {
      const sub = await submit("Nie gezeigt");
      expect(await win(await decide(sub.caseId, "reject"))).toBe("resubmit");
      expect((await notifications(author))[0]!.body).toContain("Du kannst dein Modell jetzt noch einmal einreichen.");
      expect(row("SELECT COUNT(*) AS n FROM community_posts WHERE submission_id = ?", sub.submissionId).n).toBe(0);
    });

    it("lässt Inhalte ausgeblendet, die auch aus einem anderen Grund nicht zu sehen sind", async () => {
      // A second, later decision still stands. Only when both have fallen does the comment come back.
      const { postId } = await publish("Mehrfach");
      const commentId = await comment(postId, "Doppelt gemeldet", author);
      const first = await reportAndHide("comment", commentId);
      const later = await reportAndHide("comment", commentId);
      expect(await win(first)).toBe("still_hidden");
      expect((await comments(postId)).total).toBe(0);
      expect(await win(later)).toBe("restored");

      // The other way round the earlier decision, the one that hid it, still stands
      const again = await comment(postId, "Noch einmal doppelt", author);
      const cause = await reportAndHide("comment", again);
      expect(await win(await reportAndHide("comment", again))).toBe("still_hidden");
      expect(await win(cause)).toBe("restored");

      // An old decision that has long been lifted says nothing about the new one
      const post = await publish("Zweiter Anlauf");
      const old = await hidePost(post.postId);
      expect((await showPost(post.postId)).status).toBe(200);
      const current = await hidePost(post.postId, "Neuer Grund");
      const flags = ((await call("GET", "/community/decisions/own", author)).body.items as Item[]).filter((d) => [old, current].includes(d.decisionId));
      expect(flags.map((d) => [d.decisionId, d.canAppeal])).toEqual([[current, true], [old, false]]);
      expect(await win(old)).toBe("still_hidden");
      expect(await visible(post.postId)).toBe(false);

      // Handed on to the lead: that review is not over
      const handed = await publish("Weitergegeben");
      const rejected = await decide(handed.caseId, "reject");
      await decide(handed.caseId, "escalate");
      expect(await win(rejected)).toBe("still_hidden");
      expect(await visible(handed.postId)).toBe(false);
    });

    it("lässt Inhalte mit Rechtsmeldung, Rücknahme oder Löschung unangetastet", async () => {
      const notice = async (target: string) => {
        const res = await call("POST", "/public/takedown-reports", undefined, {
          reporterName: "Erika Muster", reporterEmail: "erika@pruefung.test", targetUrlOrSlug: target, reasonCategory: "copyright",
          description: "Das ist meine eigene Zeichnung und sie wurde ohne Erlaubnis verwendet.", goodFaithConfirmed: true,
        });
        expect(res.status).toBe(201);
        return String(row("SELECT id FROM takedown_reports WHERE target_url_or_slug = ?", target).id);
      };
      const legal = await publish("Mit Rechtsmeldung");
      await notice(`https://forge.test/app/community/posts/${legal.postId}`);
      expect(await win(await hidePost(legal.postId))).toBe("still_hidden");
      expect(await visible(legal.postId)).toBe(false);

      const cleared = await publish("Unbegründete Rechtsmeldung");
      const reportId = await notice(cleared.postId);
      expect((await call("POST", `/moderation/takedown-reports/${reportId}/resolve`, admin, { status: "rejected" })).status).toBe(200);
      expect(await win(await hidePost(cleared.postId))).toBe("restored");

      const withdrawn = await publish("Selbst zurückgezogen");
      const decision = await hidePost(withdrawn.postId);
      expect((await call("POST", `/community/submissions/${withdrawn.submissionId}/withdraw`, author)).status).toBe(200);
      expect(await win(decision)).toBe("gone");
      expect(row("SELECT publication_state AS s FROM community_posts WHERE id = ?", withdrawn.postId).s).toBe("withdrawn");

      const deleted = await publish("Gelöscht");
      const lost = await hidePost(deleted.postId);
      expect((await call("DELETE", `/projects/${deleted.projectId}`, author)).status).toBe(200);
      expect(((await call("GET", "/community/decisions/own", author)).body.items as Item[]).find((d) => d.decisionId === lost)).toMatchObject({ contentState: "deleted", canAppeal: false });
      expect(await win(lost)).toBe("gone");

      // Private stays private: only the block is lifted
      const col = await call("POST", "/community/collections", author, { title: "Nur für mich", visibility: "public", rightsConfirmed: true });
      const hidden = await reportAndHide("collection", col.body.id);
      expect((await call("PATCH", `/community/collections/${col.body.id}`, author, { visibility: "private" })).status).toBe(200);
      expect(await win(hidden)).toBe("restored");
      expect(row("SELECT visibility, moderation_status FROM user_collections WHERE id = ?", col.body.id)).toEqual({ visibility: "private", moderation_status: "approved" });
      expect(((await call("GET", "/community/collections", reader)).body.items as Item[]).some((c) => c.id === col.body.id)).toBe(false);
    });

    it("achtet auf Rechtsmeldungen, die nur den Titel nennen, und auf offene beim erneuten Zeigen", async () => {
      const notice = async (target: string) => {
        const res = await call("POST", "/public/takedown-reports", undefined, {
          reporterName: "Erika Muster", reporterEmail: "erika@pruefung.test", targetUrlOrSlug: target, reasonCategory: "copyright",
          description: "Das ist meine eigene Zeichnung und sie wurde ohne Erlaubnis verwendet.", goodFaithConfirmed: true,
        });
        expect(res.status).toBe(201);
        return String(row("SELECT id FROM takedown_reports WHERE target_url_or_slug = ?", target).id);
      };
      const post = await publish("Einhorn Haken");
      const id = await notice("der  EINHORN haken von autor");
      const decision = await hidePost(post.postId);
      const refused = await showPost(post.postId);
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe("CORE.LEGAL_NOTICE_OPEN");
      expect(await win(decision)).toBe("still_hidden");
      expect((await call("POST", `/moderation/takedown-reports/${id}/resolve`, admin, { status: "rejected" })).status).toBe(200);
      expect((await showPost(post.postId)).status).toBe(200);

      const col = await call("POST", "/community/collections", author, { title: "Drachen Werkstatt", visibility: "public", rightsConfirmed: true });
      const vague = await notice("irgendwas mit Drachen");
      const hidden = await reportAndHide("collection", col.body.id);
      const appealId = await appeal(hidden);
      const open = ((await call("GET", "/moderation/appeals", second)).body.items as Item[]).find((a) => a.appealId === appealId)!;
      expect(open).toMatchObject({ effectIfGranted: "restored", vagueNotices: ["irgendwas mit Drachen"] });
      await call("POST", `/moderation/takedown-reports/${vague}/resolve`, admin, { status: "rejected" });

      // Pages that show many things name none of them, a model page names another one
      const list = [await notice("https://forge.test/app/community"), await notice(`https://forge.test/app/members/${author.userId}`)];
      const other = await notice("https://forge.test/collections/wandhaken-gross");
      const hook = await publish("Haken");
      const hookHidden = await hidePost(hook.postId);
      const hookAppeal = await appeal(hookHidden);
      const seen = ((await call("GET", "/moderation/appeals", second)).body.items as Item[]).find((a) => a.appealId === hookAppeal)!;
      expect(seen).toMatchObject({ effectIfGranted: "restored", vagueNotices: ["https://forge.test/app/community", `https://forge.test/app/members/${author.userId}`] });
      expect((await showPost(hook.postId)).status).toBe(200);
      for (const id of [...list, other]) await call("POST", `/moderation/takedown-reports/${id}/resolve`, admin, { status: "rejected" });

      // Renaming does not get around it
      const pen = await call("POST", "/community/collections", author, { title: "Etwas anderes", visibility: "private" });
      const named = await notice("Pinguin Parade");
      expect((await call("PATCH", `/community/collections/${pen.body.id}`, author, { title: "Pinguin Parade", visibility: "public", rightsConfirmed: true })).body.moderationStatus).toBe("under_review");
      await call("POST", `/moderation/takedown-reports/${named}/resolve`, admin, { status: "rejected" });
    });

    it("prüft eine Kollektion neu, die seit der Entscheidung geändert wurde", async () => {
      const col = await call("POST", "/community/collections", author, { title: "Harmlos", visibility: "public", rightsConfirmed: true });
      const hidden = await reportAndHide("collection", col.body.id);
      // Both within the same millisecond would count as unchanged
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect((await call("PATCH", `/community/collections/${col.body.id}`, author, { title: "Ganz anders" })).status).toBe(200);
      expect(await win(hidden)).toBe("review");
      expect(row("SELECT moderation_status AS s FROM user_collections WHERE id = ?", col.body.id).s).toBe("under_review");
      expect(row("SELECT COUNT(*) AS n FROM moderation_cases WHERE target_id = ? AND category = 'user_collection_review' AND case_state = 'open'", col.body.id).n).toBe(1);
      expect(((await call("GET", "/community/collections", reader)).body.items as Item[]).some((c) => c.id === col.body.id)).toBe(false);
    });

    it("nimmt Meldungen nur zu dem an, was es gibt, zählt jedes Mitglied einmal und hebt die Dringlichkeit an", async () => {
      const { postId } = await publish("Gemeldet");
      const id = await comment(postId, "Hallo", author);
      const report = (targetType: string, targetId: string, reason = "Sonstiges", s = reader) => call("POST", "/community/reports", s, { targetType, targetId, reason });
      expect((await report("profile", id)).status).toBe(404);
      expect((await report("comment", "gibt-es-nicht")).status).toBe(404);
      expect((await report("catalog_model", "gibt-es-nicht")).status).toBe(404);
      const first = await report("comment", id);
      const again = await report("comment", id, "Verfassungsfeindlich / Hass");
      expect(again.body).toMatchObject({ caseId: first.body.caseId, reportId: first.body.reportId });
      expect(row("SELECT priority AS p FROM moderation_cases WHERE id = ?", first.body.caseId).p).toBe("urgent");
      expect(row("SELECT COUNT(*) AS n FROM community_reports WHERE case_id = ?", first.body.caseId).n).toBe(1);
      const many = await member("vielmelder");
      const states: number[] = [];
      for (let i = 0; i < 21; i++) states.push((await report("comment", id, "Sonstiges", many)).status);
      expect(states.filter((s) => s === 201)).toHaveLength(20);
      expect(states.at(-1)).toBe(429);
    });

    it("zeigt Betroffenen aus dem Team weder interne Notizen noch Meldetexte", async () => {
      const { postId } = await publish("Vom Team", second);
      const decision = await reportAndHide("post", postId, "INTERN ueber dich");
      await appeal(decision, second);
      const caseId = String(row("SELECT case_id AS c FROM moderation_decisions WHERE id = ?", decision).c);
      for (const path of ["/moderation/appeals", "/moderation/queue", `/moderation/cases/${caseId}`]) {
        const own = JSON.stringify(path.endsWith(caseId) ? (await call("GET", path, second)).body : ((await call("GET", path, second)).body.items as Item[]).filter((i) => i.id === caseId || i.caseId === caseId));
        expect(own).toContain(caseId);
        expect(own).not.toContain("INTERN ueber dich");
        expect(own).not.toContain("Geheimer Hinweis");
      }
    });

    it("schließt den alten Fall, wenn das überarbeitete Modell neu eingereicht wird", async () => {
      const sub = await submit("Erster Versuch");
      await decide(sub.caseId, "request_changes");
      const state = () => row("SELECT case_state AS s FROM moderation_cases WHERE id = ?", sub.caseId).s;
      expect(state()).toBe("awaiting_author");
      const again = await call("POST", "/community/submissions", author, { projectId: sub.projectId, title: "Zweiter Versuch", description: "Jetzt besser", category: "Alltag", license: "CC-BY-4.0", rightsConfirmed: true });
      expect(again.status).toBe(201);
      expect(state()).toBe("closed");
    });

    it("nennt im Datenexport die Entscheidungen, aber nicht, wer sie getroffen hat", async () => {
      const text = (await call("POST", "/privacy/export", author)).text;
      expect(JSON.parse(text).moderationDecisions.length).toBeGreaterThan(0);
      for (const secret of [admin.userId, second.userId, "NUR FÜRS TEAM"]) expect(text).not.toContain(secret);
    });

    it("lässt niemanden die eigene Kollektion freigeben", async () => {
      const col = await call("POST", "/community/collections", admin, { title: "Vom Team", visibility: "public", rightsConfirmed: true });
      expect((await call("POST", `/moderation/user-collections/${col.body.id}/moderate`, admin, { status: "hidden" })).status).toBe(403);
    });
  });

  describe("Support", () => {
    const create = async (s: Session, subject = "Frage zum Druck", extra: object = {}) => {
      const res = await call("POST", "/support/tickets", s, { category: "Technik", subject, body: "Es klemmt.", ...extra });
      expect(res.status).toBe(201);
      return String(res.body.ticketId);
    };
    const own = async (s: Session, id: string) => ((await call("GET", "/support/tickets", s)).body.items as Item[]).find((t) => t.id === id)!;
    const reply = (id: string, body: object, s = admin) => call("POST", `/admin/support/tickets/${id}/reply`, s, body);
    const write = (id: string, body: string, s: Session) => call("POST", `/support/tickets/${id}/messages`, s, { body });

    it("führt ein Gespräch, ohne interne Notizen zu zeigen", async () => {
      const id = await create(reader);
      expect((await reply(id, { internalNote: "GEHEIM: Kunde nervt" })).body.status).toBe("open");
      const res = await reply(id, { status: "waiting_user", publicReply: "Welcher Drucker?", internalNote: "GEHEIM 2" });
      expect(res.status).toBe(200);
      const ticket = await own(reader, id);
      expect(ticket).toMatchObject({ status: "waiting_user", sharedProject: null });
      expect(ticket.messages.map((m: Item) => [m.from, m.body])).toEqual([["member", "Es klemmt."], ["support", "Welcher Drucker?"]]);
      const note = (await notifications(reader)).filter((n) => n.kind === "support_reply");
      expect(note.map((n) => [n.body, n.link])).toEqual([["Welcher Drucker?", `/app/support?id=${id}`]]);

      const answered = await write(id, "Ein MK4.", reader);
      expect(answered.body.ticket).toMatchObject({ status: "open" });
      for (const res of [answered.text, (await call("GET", "/support/tickets", reader)).text, (await call("GET", "/notifications", reader)).text]) {
        expect(res).not.toContain("GEHEIM");
        expect(res).not.toMatch(/internal/i);
        expect(res).not.toContain(admin.userId);
      }
      const all = ((await call("GET", "/admin/support/tickets", second)).body.items as Item[]).find((t) => t.id === id)!;
      expect(all).toMatchObject({ memberName: "leser", memberEmail: "leser@gemeinschaft.test" });
      expect(all.internalNotes.map((n: Item) => [n.authorName, n.note])).toEqual([["leitung", "GEHEIM: Kunde nervt"], ["leitung", "GEHEIM 2"]]);
    });

    it("öffnet erledigte Anfragen wieder, geschlossene nicht", async () => {
      const id = await create(reader);
      await reply(id, { status: "resolved", publicReply: "Bitte sehr." });
      expect((await write(id, "Doch noch etwas", reader)).body.ticket.status).toBe("open");
      await reply(id, { status: "in_progress", publicReply: "Wir schauen." });
      expect((await write(id, "Danke", reader)).body.ticket.status).toBe("in_progress");
      await reply(id, { status: "closed", publicReply: "Erledigt." });
      const late = await write(id, "Noch da?", reader);
      expect([late.status, late.body.code]).toEqual([409, "CORE.TICKET_CLOSED"]);
      expect((await own(reader, id)).messages).toHaveLength(6);
    });

    it("lässt nur an eigene Anfragen heran", async () => {
      const id = await create(author);
      const foreign = await write(id, "Fremd", reader);
      expect([foreign.status, foreign.body.code]).toEqual([404, "CORE.TICKET_NOT_FOUND"]);
      expect(await own(reader, id)).toBeUndefined();
      expect((await call("POST", `/support/tickets/${id}/messages`, undefined, { body: "Gast" })).status).toBe(401);
      expect((await call("GET", "/admin/support/tickets", reader)).status).toBe(403);
      expect((await reply(id, { status: "closed", publicReply: "Nein" }, reader)).status).toBe(403);
      // Being on the team does not open other people's requests on the member side
      expect((await write(id, "Vom Team", admin)).status).toBe(404);
    });

    it("begrenzt Länge und Menge und verlangt zu jeder Antwort Text und Stand", async () => {
      const s = await member("gruendlich");
      const id = await create(s);
      expect((await write(id, "   ", s)).body.code).toBe("CORE.TICKET_INVALID");
      expect((await write(id, "a".repeat(5001), s)).status).toBe(400);
      expect((await call("POST", "/support/tickets", s, { category: "Technik", subject: " ", body: "Text" })).status).toBe(400);
      for (const bad of [{}, { status: "closed" }, { publicReply: "Ohne Stand" }, { status: "closed", internalNote: "Nur intern" }]) {
        expect((await reply(id, bad)).body.code).toBe("CORE.TICKET_REPLY_REQUIRED");
      }
      run("UPDATE support_tickets SET messages_json = ? WHERE id = ?", JSON.stringify(Array.from({ length: 200 }, () => ({ authorRole: "user", body: "x", createdAt: "2026-01-01T00:00:00.000Z" }))), id);
      expect((await write(id, "Noch eine", s)).body.code).toBe("CORE.TICKET_FULL");
      const codes: number[] = [];
      for (let i = 0; i < 16; i++) codes.push((await write(id, "Noch eine", s)).status);
      expect([codes[0], codes[15]]).toEqual([409, 429]);
    });

    it("antwortet nicht an einer neuen Nachricht vorbei und zeigt offene Anfragen zuerst", async () => {
      const s = await member("schnell");
      const waiting = await create(s, "Wartet auf uns");
      const done = await create(s, "Schon erledigt");
      await reply(done, { status: "resolved", publicReply: "Fertig" });
      await write(waiting, "Nachtrag", s);
      const stale = await reply(waiting, { status: "closed", publicReply: "Erledigt", seenMessages: 1 });
      expect([stale.status, stale.body.code]).toEqual([409, "CORE.TICKET_CONFLICT"]);
      expect((await own(s, waiting)).messages).toHaveLength(2);
      const states = ((await call("GET", "/admin/support/tickets", admin)).body.items as Item[]).map((t) => t.status);
      expect(states).toEqual([...states].sort((a, b) => ["open", "in_progress", "waiting_user", "resolved", "closed"].indexOf(a) - ["open", "in_progress", "waiting_user", "resolved", "closed"].indexOf(b)));
      expect(states[0]).toBe("open");
      expect(states.at(-1)).not.toBe("open");
    });

    it("nennt der Verwaltung das mitgeschickte Projekt, bis die Anfrage abgeschlossen ist", async () => {
      const { projectId } = await submit("Mitgeschickt");
      const id = await create(author, "Mit Projekt", { shareProjectId: projectId });
      const shared = async () => ((await call("GET", "/admin/support/tickets", admin)).body.items as Item[]).find((t) => t.id === id)!.sharedProject;
      expect(await shared()).toEqual({ id: projectId, title: "Mitgeschickt" });
      expect((await call("GET", `/projects/${projectId}`, admin)).status).toBe(200);
      const moderator = await team("nur-moderation", "moderator");
      expect((await call("GET", `/projects/${projectId}`, moderator)).status).toBe(403);
      expect((await reply(id, { status: "closed", publicReply: "Erledigt." })).status).toBe(200);
      expect(await shared()).toBeNull();
      expect((await call("GET", `/projects/${projectId}`, admin)).status).toBe(403);
    });
  });

  it("verweist in jeder Benachrichtigung auf eine Seite, die es gibt, und schreibt keine rohen Daten", async () => {
    const all = api.platform.db.db.prepare("SELECT DISTINCT kind, link, title || ' ' || body AS text FROM notifications WHERE link IS NOT NULL").all() as Array<{ kind: string; link: string; text: string }>;
    expect(new Set(all.map((n) => n.kind)).size).toBeGreaterThanOrEqual(8);
    for (const n of all) {
      expect(isKnownRoute(n.link.split("?")[0]!), `${n.kind}: ${n.link}`).toBe(true);
      if (n.kind !== "community_restriction" || !n.text.startsWith("Alt")) expect(n.text).not.toMatch(/\d{4}-\d\d-\d\dT/);
    }
  });
});
