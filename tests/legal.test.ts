import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { modelNotice } from "../packages/contracts/src/index.js";
import { RateLimiter } from "../packages/core/src/rate-limit.js";
import { RETENTION_DAYS } from "../packages/core/src/account-lifecycle.js";
import { normalizeCatalogSubcategory } from "../packages/core/src/services-platform.js";
import { createApiApp } from "../apps/api/src/app.js";
import { getParametricCatalogLibrary } from "../apps/api/src/catalog-library.js";
import { LICENSE_LIST_FILE, LICENSE_TEXT_FILE, collectLicenses } from "../scripts/generate-licenses.js";

const DAY = 24 * 3600_000;
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const privacyPage = read("apps/web/src/LegalPages.tsx");

describe("Rechtstexte stimmen mit dem Code überein", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("Lizenztexte und Versionen entsprechen den installierten Paketen (sonst: npm run licenses)", () => {
    const { text, list } = collectLicenses();
    expect(read(LICENSE_TEXT_FILE)).toBe(text);
    expect(read(LICENSE_LIST_FILE)).toBe(list);
    for (const notice of ["Meta Platforms", "three.js authors", "Bitstream", "Apache License"]) expect(text).toContain(notice);
  });

  it("nennt die Löschfristen, die der Server anwendet", () => {
    expect(RETENTION_DAYS).toEqual({ signInRecords: 30, ipHash: 90, safetyEvents: 365, closedTakedownReports: 3 * 365, batchArchives: 7 });
    for (const period of ["Gelöscht 30 Tage nach Ablauf", "Gelöscht nach 30 Tagen", "nach 90 Tagen gelöscht", "nach 12 Monaten", "drei Jahre nach der Entscheidung", "ZIP-Archive von Serien werden schon nach 7 Tagen gelöscht"]) {
      expect(privacyPage).toContain(period);
    }
  });

  it("löscht abgelaufene Einträge, behält gültige und offene", async () => {
    const { platform } = createApiApp();
    const db = platform.db.db;
    const at = (days: number) => new Date(Date.now() - days * DAY).toISOString();
    db.prepare(
      "INSERT INTO users (id, email, display_name, password_hash, role, account_state, locale, theme, created_at, updated_at) VALUES ('u1', 'u1@legal.test', 'U', 'x', 'user', 'active', 'de', 'system', ?, ?)"
    ).run(at(500), at(500));
    const session = db.prepare(
      "INSERT INTO sessions (id, user_id, token_hash, csrf_token, created_at, expires_at, revoked_at) VALUES (?, 'u1', ?, 'c', ?, ?, ?)"
    );
    session.run("valid", "t1", at(1), at(-6), null);
    session.run("just-expired", "t2", at(17), at(10), null);
    session.run("expired", "t3", at(40), at(33), null);
    session.run("revoked", "t4", at(36), at(29), at(31));
    const mail = db.prepare(
      "INSERT INTO email_outbox (id, recipient_email, template, subject, payload_json, created_at, updated_at) VALUES (?, 'a@legal.test', 't', 's', '{}', ?, ?)"
    );
    mail.run("new", at(29), at(29));
    mail.run("old", at(31), at(31));
    const event = db.prepare(
      "INSERT INTO safety_events (id, ip_hash, surface, severity, category, matched_rule, created_at) VALUES (?, 'abc', 's', 'blocked', 'c', 'r', ?)"
    );
    event.run("new", at(89));
    event.run("no-ip", at(91));
    event.run("old", at(366));
    const report = db.prepare(
      "INSERT INTO takedown_reports (id, reference_code, reporter_name, reporter_email, target_url_or_slug, reason_category, description, status, ip_hash, created_at, updated_at) VALUES (?, ?, 'N', 'n@legal.test', 'x', 'trademark', 'd', ?, 'abc', ?, ?)"
    );
    report.run("open-old", "R1", "open", at(1200), at(1200));
    report.run("closed-recent", "R2", "resolved", at(1200), at(1000));
    report.run("closed-old", "R3", "rejected", at(1200), at(1100));

    platform.accounts.purgeExpiredRecords();

    const ids = (table: string) => (db.prepare(`SELECT id FROM ${table} ORDER BY id`).all() as Array<{ id: string }>).map((r) => r.id);
    expect(ids("sessions")).toEqual(["just-expired", "valid"]);
    expect(ids("email_outbox")).toEqual(["new"]);
    expect(ids("safety_events")).toEqual(["new", "no-ip"]);
    expect(ids("takedown_reports")).toEqual(["closed-recent", "open-old"]);
    expect(db.prepare("SELECT id FROM safety_events WHERE ip_hash != ''").all()).toEqual([{ id: "new" }]);
    expect(db.prepare("SELECT id FROM takedown_reports WHERE ip_hash != ''").all()).toEqual([]);
    expect(platform.accounts.purgeExpiredRecords()).toEqual({ deleted: 0 });
    platform.close();
  });

  it("vergisst IP-Adressen im Arbeitsspeicher auch ohne weitere Anfragen", () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter(5, 60_000, "X");
    limiter.hit("203.0.113.7");
    const stored = () => (limiter as unknown as { hits: Map<string, number[]> }).hits.size;
    vi.advanceTimersByTime(30_000);
    expect(stored()).toBe(1);
    vi.advanceTimersByTime(90_000);
    expect(stored()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("meldet genau die eingeschalteten Dienste", async () => {
    for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET", "RESEND_API_KEY", "BREVO_API_KEY"]) {
      vi.stubEnv(key, "");
    }
    const { app, platform } = createApiApp();
    const services = async () => (await app.inject("/api/v1/public/services")).json();
    expect(await services()).toEqual({ googleLogin: false, cloudinary: false, resend: false });
    vi.stubEnv("GOOGLE_CLIENT_ID", "a");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "b");
    vi.stubEnv("RESEND_API_KEY", "c");
    expect(await services()).toEqual({ googleLogin: true, cloudinary: false, resend: true });
    vi.stubEnv("BREVO_API_KEY", "d");
    expect((await services()).resend).toBe(false);
    await app.close();
    platform.close();
  });

  it("nennt Skådis nur als Verwendungszweck und Normen nur als Vorlage", async () => {
    const { app, platform } = createApiApp();
    for (const e of getParametricCatalogLibrary()) {
      expect(e.title, e.slug).not.toMatch(/^Skådis/);
      if (/skådis/i.test(e.title)) expect(modelNotice(e.moduleId, e.title), e.slug).toContain("keine Verbindung zu IKEA");
      expect(e.subcategory ?? "", e.slug).not.toMatch(/\bDIN\b/);
      if (/^(Warn|Verbots|Gebots|Rettungs|Brandschutz)/.test(e.subcategory ?? "")) {
        expect(modelNotice(e.moduleId, e.title), e.slug).toContain("kein normgeprüftes Schild");
      }
    }
    expect(normalizeCatalogSubcategory("DIN Warnschilder", "Beschriftungen & Schilder")).toBe("Warnschilder");

    const count = async (sub: string) =>
      (await app.inject(`/api/v1/public/collections?subcategory=${encodeURIComponent(sub)}&limit=1`)).json().total;
    for (const [before, now] of [["DIN Warnschilder", "Warnschilder"], ["Skådis Ablagen", "Ablagen für IKEA Skådis"]] as const) {
      expect(await count(now)).toBeGreaterThan(0);
      expect(await count(before)).toBe(await count(now));
    }
    // The model page shows the list entry when it has one, so both need the module
    const detail = (await app.inject("/api/v1/public/collections/skadis-universal-j-haken-verstaerkt")).json().item;
    const listed = (await app.inject("/api/v1/public/collections?q=Universal-J-Haken&limit=24")).json().items;
    expect(listed.length).toBeGreaterThan(0);
    for (const item of [detail, ...listed]) expect(modelNotice(item.moduleId, item.title), item.slug).toContain("IKEA");
    await app.close();
    platform.close();
  });
});
