import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ForgeDatabase, IdentityService, PolicyService, generateTotpCode, hashPassword } from "@funkonext/core";
import { accountTable, ensureLocalAccounts, refusal, type LocalAccount } from "../scripts/local-accounts.js";

describe("Testkonten beim lokalen Start", () => {
  let dir: string;
  let dbPath: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "forge-konten-"));
    dbPath = path.join(dir, "neu", "forge.sqlite");
    file = path.join(dir, "neu", "testkonten.json");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const signIn = (account: LocalAccount, withCode = true) => {
    const database = new ForgeDatabase(dbPath);
    try {
      const identity = new IdentityService(database);
      const session = identity.login({
        email: account.email,
        password: account.password,
        totpCode: withCode && account.totpSecret ? generateTotpCode(account.totpSecret) : undefined,
      });
      const { actor } = identity.authenticateSession(session.sessionToken)!;
      const policy = new PolicyService(database);
      return {
        role: session.user.role,
        moderates: policy.authorize(actor, "submission.review").allowed,
        administers: policy.authorize(actor, "admin.access").allowed,
      };
    } finally {
      database.close();
    }
  };

  it("legt Admin, Moderator und Mitglied an, die sich mit ihren Rechten anmelden können", () => {
    const [admin, moderator, user] = ensureLocalAccounts(dbPath, file);
    expect(signIn(admin!)).toEqual({ role: "admin", moderates: true, administers: true });
    expect(signIn(moderator!)).toEqual({ role: "moderator", moderates: true, administers: false });
    expect(signIn(user!)).toEqual({ role: "user", moderates: false, administers: false });
    // The second factor stays necessary
    expect(signIn(admin!, false)).toEqual({ role: "admin", moderates: false, administers: false });
  });

  it("lässt beim nächsten Start alles, wie es ist, auch ein geändertes Passwort", () => {
    const first = ensureLocalAccounts(dbPath, file);
    const database = new ForgeDatabase(dbPath);
    database.db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(hashPassword("selbst-gewaehlt-1"), first[2]!.email);
    database.close();
    expect(ensureLocalAccounts(dbPath, file)).toEqual(first);
    expect(signIn({ ...first[2]!, password: "selbst-gewaehlt-1" }).role).toBe("user");
  });

  it("vergibt neue Passwörter, wenn die Datei fehlt, und legt ein gelöschtes Konto wieder an", () => {
    const first = ensureLocalAccounts(dbPath, file);
    rmSync(file);
    const second = ensureLocalAccounts(dbPath, file);
    expect(second[0]!.password).not.toBe(first[0]!.password);
    expect(signIn(second[0]!).administers).toBe(true);
    expect(() => signIn(first[0]!)).toThrow("CORE.INVALID_CREDENTIALS");

    const database = new ForgeDatabase(dbPath);
    database.db.prepare("DELETE FROM users WHERE email = ?").run(second[1]!.email);
    database.close();
    expect(signIn(ensureLocalAccounts(dbPath, file)[1]!).moderates).toBe(true);
  });

  it("nennt eine unlesbare Datei, statt sie zu überschreiben", () => {
    ensureLocalAccounts(dbPath, file);
    writeFileSync(file, "{ kaputt");
    expect(() => ensureLocalAccounts(dbPath, file)).toThrow("nicht lesbar");
    expect(readFileSync(file, "utf8")).toBe("{ kaputt");
  });

  it("entsteht nie auf einem öffentlichen Server", () => {
    expect(refusal({ NODE_ENV: "production" })).toBeTruthy();
    expect(refusal({ RENDER: "true" })).toBeTruthy();
    expect(refusal({ SUPABASE_URL: "https://example.supabase.co" })).toBeTruthy();
    expect(refusal({})).toBeUndefined();
  });

  it("zeigt im Startfenster gültige Codes, aber keine Geheimnisse", () => {
    const accounts = ensureLocalAccounts(dbPath, file);
    const now = Date.now();
    const text = accountTable(accounts, now);
    for (const account of accounts) {
      expect(text).toContain(account.password);
      if (account.totpSecret) {
        expect(text).toContain(generateTotpCode(account.totpSecret, now));
        expect(text).not.toContain(account.totpSecret);
      }
    }
  });
});
