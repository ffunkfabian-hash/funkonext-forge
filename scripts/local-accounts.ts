import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ForgeDatabase, encodeBase32, generateTotpCode, hashPassword } from "@funkonext/core";

export interface LocalAccount {
  role: "admin" | "moderator" | "user";
  name: string;
  email: string;
  password: string;
  /** Team accounts need a second factor. The start window shows its current code. */
  totpSecret?: string;
}

const WANTED = [
  { role: "admin", name: "Test-Admin", email: "admin@forge.test" },
  { role: "moderator", name: "Test-Moderator", email: "mod@forge.test" },
  { role: "user", name: "Test-Mitglied", email: "user@forge.test" },
] as const;

// Without characters that are easy to mix up when typing
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const newPassword = () =>
  Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");

/** Why the accounts must not be created here, or undefined on a computer used for trying things out. */
export function refusal(env: NodeJS.ProcessEnv): string | undefined {
  if (env.NODE_ENV === "production" || env.RENDER) return "Auf einem öffentlichen Server gibt es keine Testkonten.";
  if (env.SUPABASE_URL?.trim()) return "Mit Cloud-Sicherung gibt es keine Testkonten, sie kämen sonst auf den öffentlichen Server.";
  return undefined;
}

/**
 * Creates an admin, a moderator and a member for trying out the site on the own computer.
 * Their passwords are random and stand only in `file` beside the database. Existing accounts stay as they are,
 * unless that file is gone: then nobody could know their passwords, and they get new ones.
 */
export function ensureLocalAccounts(dbPath: string, file: string): LocalAccount[] {
  let known: LocalAccount[] = [];
  if (existsSync(file)) {
    try {
      known = JSON.parse(readFileSync(file, "utf8")) as LocalAccount[];
    } catch {
      throw new Error(`${file} ist nicht lesbar. Lösche die Datei, dann bekommen die Testkonten neue Passwörter.`);
    }
  }
  mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const database = new ForgeDatabase(dbPath);
  try {
    const accounts = WANTED.map((wanted): LocalAccount => {
      const row = database.db.prepare("SELECT id FROM users WHERE email = ?").get(wanted.email) as { id: string } | undefined;
      const before = known.find((account) => account.email === wanted.email);
      if (row && before) return before;

      const account: LocalAccount = {
        ...wanted,
        password: before?.password ?? newPassword(),
        ...(wanted.role === "user" ? {} : { totpSecret: before?.totpSecret ?? encodeBase32(randomBytes(20)) }),
      };
      const now = new Date().toISOString();
      const mfa = account.totpSecret ? 1 : 0;
      if (row) {
        database.db
          .prepare("UPDATE users SET password_hash = ?, mfa_enabled = ?, mfa_secret = ?, updated_at = ? WHERE id = ?")
          .run(hashPassword(account.password), mfa, account.totpSecret ?? null, now, row.id);
      } else {
        database.db
          .prepare(
            `INSERT INTO users (id, email, display_name, password_hash, role, account_state, mfa_enabled, mfa_secret, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
          )
          .run(randomUUID(), account.email, account.name, hashPassword(account.password), account.role, mfa, account.totpSecret ?? null, now, now);
      }
      return account;
    });
    if (JSON.stringify(accounts) !== JSON.stringify(known)) writeFileSync(file, `${JSON.stringify(accounts, null, 2)}\n`, { mode: 0o600 });
    return accounts;
  } finally {
    database.close();
  }
}

/** The table for the start window, with codes that are valid right now. */
export function accountTable(accounts: LocalAccount[], now = Date.now()): string {
  const rows = accounts.map((a) => [a.name, a.email, a.password, a.totpSecret ? generateTotpCode(a.totpSecret, now) : "nicht nötig"]);
  const all = [["Konto", "E-Mail", "Passwort", "Code"], ...rows];
  const width = [0, 1, 2, 3].map((i) => Math.max(...all.map((row) => row[i]!.length)));
  return all.map((row) => `  ${row.map((cell, i) => cell.padEnd(width[i]!)).join("   ").trimEnd()}`).join("\n");
}
