import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { AccountState, LocaleCode, StoredRole, ThemeMode } from "@funkonext/contracts";
import type { ForgeDatabase } from "./db.js";
import { evaluateContentSafety, type SafetyService } from "./content-guard.js";
import type { AuthActor } from "./policy.js";
import { RateLimiter } from "./rate-limit.js";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 5321 allows no longer address. */
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 256;

/** Everything typed into the sign-in forms is checked here before it is stored, hashed or counted. */
function readEmail(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > MAX_EMAIL_LENGTH) throw new Error("CORE.EMAIL_INVALID: Ungültige E-Mail-Adresse.");
  return raw.trim().toLowerCase();
}
function assertPassword(raw: unknown): asserts raw is string {
  if (typeof raw !== "string" || raw.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`CORE.PASSWORD_INVALID: Das Passwort darf höchstens ${MAX_PASSWORD_LENGTH} Zeichen lang sein.`);
  }
}

export function hashPassword(password: string): string {
  assertPassword(password);
  if (password.length < 10) {
    throw new Error("CORE.PASSWORD_TOO_SHORT: Das Passwort muss mindestens 10 Zeichen lang sein (OWASP-Richtlinie).");
  }
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }).toString("hex");
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived}`;
}

/** Time a member has to withdraw a deletion request before the account is purged for good. */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;

const UNKNOWN_USER_HASH = hashPassword(randomBytes(24).toString("hex"));

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, salt, hex] = parts;
  const derived = scryptSync(password, salt!, SCRYPT_KEYLEN, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  const expected = Buffer.from(hex!, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function decodeBase32(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secretBase32: string, timeMs = Date.now(), stepSec = 30): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timeMs / 1000 / stepSec);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    (((hmac[offset]! & 0x7f) << 24) |
      ((hmac[offset + 1]! & 0xff) << 16) |
      ((hmac[offset + 2]! & 0xff) << 8) |
      (hmac[offset + 3]! & 0xff)) %
    1_000_000;
  return String(code).padStart(6, "0");
}

export function verifyTotpCode(secretBase32: string, code: string, timeMs = Date.now()): boolean {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  for (const drift of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, timeMs + drift * 30_000);
    if (timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) return true;
  }
  return false;
}

/**
 * Validates internal return target to prevent open redirects (Section 14, F04).
 */
export function sanitizeInternalReturnTarget(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return null;
  if (/^\/[a-zA-Z0-9._/?=&%-]+$/.test(trimmed)) {
    const allowedPrefixes = ["/app", "/collections", "/faq", "/moderation", "/admin"];
    if (trimmed === "/" || allowedPrefixes.some((p) => trimmed.startsWith(p))) {
      return trimmed;
    }
  }
  return null;
}

export interface MailTransport {
  readonly mode: "dev_captured" | "smtp" | "http_api" | "unavailable";
  send(
    mail: { to: string; template: string; subject: string; payload: Record<string, unknown> },
    onSettled?: (result: { status: "sent" | "failed"; error?: string }) => void
  ): {
    status: "queued" | "sent" | "dev_captured" | "failed";
    error?: string;
  };
}

export class DevCapturedMailTransport implements MailTransport {
  public readonly mode = "dev_captured" as const;
  public send() {
    return { status: "dev_captured" as const };
  }
}

export interface HttpApiMailConfig {
  provider: "brevo" | "resend";
  apiKey: string;
  senderEmail: string;
  senderName: string;
  publicAppUrl: string;
  apiEndpointOverride?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Production 0-EUR transactional email transport supporting Brevo (EU/DE, 300/day free) and Resend (3,000/mo free)
 * via native Node 24 fetch — zero extra dependencies.
 */
export class HttpApiMailTransport implements MailTransport {
  public readonly mode = "http_api" as const;
  private readonly fetchFn: typeof fetch;
  private readonly pending = new Set<Promise<void>>();

  constructor(private readonly cfg: HttpApiMailConfig) {
    this.fetchFn = cfg.fetchImpl ?? fetch;
  }

  private renderBody(template: string, payload: Record<string, unknown>): { text: string; html: string } {
    const base = this.cfg.publicAppUrl.replace(/\/+$/, "");
    const token = typeof payload.token === "string" ? payload.token : "";
    if (template === "verify_email") {
      const link = `${base}/auth/verify?token=${encodeURIComponent(token)}`;
      return {
        text: `Willkommen bei Funkonext Forge!\n\nBitte bestätige deine E-Mail-Adresse über folgenden Link:\n${link}\n\nFalls der Link nicht klickbar ist, kopiere ihn in deinen Browser.\n\nFalls du dich nicht registriert hast, klicke den Link bitte nicht an. Du kannst diese E-Mail ignorieren.`,
        html: `<p>Willkommen bei <strong>Funkonext Forge</strong>!</p><p>Bitte bestätige deine E-Mail-Adresse mit einem Klick:</p><p><a href="${link}">${link}</a></p><p>Falls du dich nicht registriert hast, klicke den Link bitte nicht an. Du kannst diese E-Mail ignorieren.</p>`,
      };
    }
    if (template === "account_exists") {
      const link = `${base}/auth/login`;
      return {
        text: `Für diese E-Mail-Adresse gibt es bei Funkonext Forge bereits ein Konto.\n\nMelde dich hier an oder setze dort dein Passwort zurück:\n${link}\n\nFalls du dich nicht registrieren wolltest, kannst du diese E-Mail ignorieren.`,
        html: `<p>Für diese E-Mail-Adresse gibt es bei <strong>Funkonext Forge</strong> bereits ein Konto.</p><p>Melde dich hier an oder setze dort dein Passwort zurück:</p><p><a href="${link}">${link}</a></p><p>Falls du dich nicht registrieren wolltest, kannst du diese E-Mail ignorieren.</p>`,
      };
    }
    if (template === "reset_password") {
      const link = `${base}/auth/reset?token=${encodeURIComponent(token)}`;
      return {
        text: `Passwort zurücksetzen bei Funkonext Forge:\n\n${link}\n\nFalls du diese Anfrage nicht gestellt hast, kannst du diese E-Mail ignorieren.`,
        html: `<p>Passwort zurücksetzen bei <strong>Funkonext Forge</strong>:</p><p><a href="${link}">${link}</a></p>`,
      };
    }
    return {
      text: `Funkonext Forge Benachrichtigung (${template})`,
      html: `<p>Funkonext Forge Benachrichtigung (${template})</p>`,
    };
  }

  public async sendNow(mail: { to: string; template: string; subject: string; payload: Record<string, unknown> }): Promise<{
    status: "sent" | "failed";
    error?: string;
  }> {
    const { text, html } = this.renderBody(mail.template, mail.payload);
    try {
      const url =
        this.cfg.apiEndpointOverride ||
        (this.cfg.provider === "brevo"
          ? "https://api.brevo.com/v3/smtp/email"
          : "https://api.resend.com/emails");

      const headers: Record<string, string> =
        this.cfg.provider === "brevo"
          ? { "api-key": this.cfg.apiKey, "Content-Type": "application/json", Accept: "application/json" }
          : { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json" };

      const body =
        this.cfg.provider === "brevo"
          ? {
              sender: { name: this.cfg.senderName, email: this.cfg.senderEmail },
              to: [{ email: mail.to }],
              subject: mail.subject,
              textContent: text,
              htmlContent: html,
            }
          : {
              from: `${this.cfg.senderName} <${this.cfg.senderEmail}>`,
              to: [mail.to],
              subject: mail.subject,
              text,
              html,
            };

      const res = await this.fetchFn(url, { method: "POST", headers, body: JSON.stringify(body) });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { status: "failed", error: `${this.cfg.provider} HTTP ${res.status}: ${errText.slice(0, 200)}` };
      }
      return { status: "sent" };
    } catch (err) {
      return { status: "failed", error: err instanceof Error ? err.message : String(err) };
    }
  }

  public send(
    mail: { to: string; template: string; subject: string; payload: Record<string, unknown> },
    onSettled?: (result: { status: "sent" | "failed"; error?: string }) => void
  ) {
    const task = this.sendNow(mail)
      .then((res) => onSettled?.(res))
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
    return { status: "queued" as const };
  }

  public async flushPending(): Promise<void> {
    await Promise.all([...this.pending]);
  }
}

export class UnavailableMailTransport implements MailTransport {
  public readonly mode = "unavailable" as const;
  public send() {
    return {
      status: "failed" as const,
      error: "Kein produktiver E-Mail-Versand (SMTP/Provider) konfiguriert.",
    };
  }
}

function isNeverVerified(user: { account_state: AccountState; state_before_deletion: AccountState | null }): boolean {
  return (user.account_state === "deletion_pending" ? user.state_before_deletion : user.account_state) === "pending_verification";
}

export class IdentityService {
  // Each account has a tight limit per source address and a wider one overall against distributed guessing.
  // The wide one could be used to lock the owner out, so it does not apply to addresses from which the
  // owner has fully signed in since the last restart (kept in memory only).
  private readonly ownerSources = new Set<string>();
  private readonly loginPerSource = new RateLimiter(10, 5 * 60_000, "CORE.RATE_LIMIT_LOGIN");
  private readonly loginPerAccount = new RateLimiter(50, 5 * 60_000, "CORE.RATE_LIMIT_LOGIN");
  private readonly mfaPerSource = new RateLimiter(5, 15 * 60_000, "CORE.RATE_LIMIT_MFA");
  private readonly mfaPerAccount = new RateLimiter(20, 15 * 60_000, "CORE.RATE_LIMIT_MFA");
  private readonly verifyResend = new RateLimiter(3, 15 * 60_000, "CORE.RATE_LIMIT_RESEND");
  private readonly resetRequest = new RateLimiter(5, 15 * 60_000, "CORE.RATE_LIMIT_RESET");
  /** Both kinds together, so that nobody can flood a mailbox slowly either */
  private readonly linkMailsPerDay = new RateLimiter(12, 24 * 3600_000, "CORE.RATE_LIMIT_MAIL");
  private readonly existsNotice = new RateLimiter(3, 24 * 3600_000, "CORE.RATE_LIMIT_NOTICE");

  constructor(
    private readonly db: ForgeDatabase,
    public mailTransport: MailTransport = new DevCapturedMailTransport(),
    private readonly safety?: SafetyService
  ) {}

  /**
   * `token` goes to the mail provider only. It is never written to the outbox table, because whoever
   * reads that table could otherwise take over accounts.
   */
  private recordOutboxMail(to: string, template: string, subject: string, payload: Record<string, unknown>, token?: string) {
    const now = new Date().toISOString();
    const id = randomUUID();
    const delivery = this.mailTransport.send({ to, template, subject, payload: { ...payload, token } }, (settled) => {
      try {
        this.db.db
          .prepare("UPDATE email_outbox SET status = ?, error_message = ?, updated_at = ? WHERE id = ?")
          .run(settled.status, settled.error ?? null, new Date().toISOString(), id);
      } catch {}
    });
    this.db.db
      .prepare(
        `INSERT INTO email_outbox (id, recipient_email, template, subject, payload_json, status, error_message, attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(id, to, template, subject, JSON.stringify(payload), delivery.status, delivery.error ?? null, now, now);
    return { mailId: id, deliveryStatus: delivery.status, error: delivery.error };
  }

  /**
   * Controlled one-time admin bootstrap outside public self-registration (Section 14, F09).
   */
  public bootstrapInitialAdmin(input: { email: string; password: string; displayName: string; bootstrapToken: string; expectedBootstrapToken: string }) {
    if (!input.expectedBootstrapToken || input.bootstrapToken !== input.expectedBootstrapToken) {
      throw new Error("CORE.BOOTSTRAP_FORBIDDEN: Ungültiges Bootstrap-Token.");
    }
    const existingAdmin = this.db.db
      .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
      .get() as { id: string } | undefined;
    if (existingAdmin) {
      throw new Error("CORE.BOOTSTRAP_ALREADY_COMPLETED: Ein initialer Admin existiert bereits.");
    }
    const email = readEmail(input.email);
    const id = randomUUID();
    const now = new Date().toISOString();
    const secret = encodeBase32(randomBytes(20));
    const recoveryCodes = Array.from({ length: 6 }, () => randomBytes(4).toString("hex").toUpperCase());
    const recoveryHashes = recoveryCodes.map(hashOpaqueToken);

    this.db.db
      .prepare(
        `INSERT INTO users (id, email, display_name, password_hash, role, account_state, mfa_enabled, mfa_secret, mfa_recovery_hashes_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'admin', 'active', 1, ?, ?, ?, ?)`
      )
      .run(id, email, input.displayName.trim(), hashPassword(input.password), secret, JSON.stringify(recoveryHashes), now, now);

    return { userId: id, email, totpSecret: secret, recoveryCodes };
  }

  public register(input: { email: string; password: string; displayName: string; locale?: LocaleCode; role?: unknown }) {
    // Public registration strictly creates 'user' in 'pending_verification'; any client role field is ignored (F05, Section 14)
    const email = readEmail(input.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("CORE.EMAIL_INVALID: Ungültige E-Mail-Adresse.");
    }
    this.safety?.checkAndLog(null, "profile", [input.displayName]);
    const existing = this.db.db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      throw new Error("CORE.EMAIL_EXISTS: Für diese E-Mail existiert bereits ein Konto.");
    }
    const userId = randomUUID();
    const now = new Date().toISOString();
    const rawToken = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO users (id, email, display_name, password_hash, role, account_state, locale, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'user', 'pending_verification', ?, ?, ?)`
        )
        .run(userId, email, input.displayName.trim() || "Mitglied", hashPassword(input.password), input.locale || "de", now, now);

      this.db.db
        .prepare(
          `INSERT INTO auth_tokens (id, user_id, token_hash, purpose, target_email, created_at, expires_at)
           VALUES (?, ?, ?, 'verify_email', ?, ?, ?)`
        )
        .run(randomUUID(), userId, hashOpaqueToken(rawToken), email, now, expiresAt);
    });

    const mail = this.recordOutboxMail(
      email,
      "verify_email",
      "E-Mail bestätigen · Funkonext Forge",
      { verifyToken: this.mailTransport.mode === "dev_captured" ? rawToken : undefined, expiresAt },
      rawToken
    );

    return {
      userId,
      email,
      accountState: "pending_verification" as AccountState,
      mailDeliveryStatus: mail.deliveryStatus,
      mailError: mail.error,
      devVerificationToken: this.mailTransport.mode === "dev_captured" ? rawToken : undefined,
    };
  }

  /**
   * Registration as seen from outside: answers the same whether or not the address is already taken,
   * and tells only the owner of the mailbox that an account exists.
   */
  public registerPublic(input: Parameters<IdentityService["register"]>[0]) {
    try {
      const { userId: _userId, ...visible } = this.register(input);
      return visible;
    } catch (err) {
      if (!(err instanceof Error) || !err.message.startsWith("CORE.EMAIL_EXISTS")) throw err;
    }
    hashPassword(input.password);
    const email = readEmail(input.email);
    let mailDeliveryStatus: string = this.silentMailStatus();
    let mailError: string | undefined;
    try {
      this.existsNotice.hit(email);
      const mail = this.recordOutboxMail(email, "account_exists", "Du hast bereits ein Konto · Funkonext Forge", {});
      mailDeliveryStatus = mail.deliveryStatus;
      mailError = mail.error;
    } catch {
      // Enough notices for today; the caller must not be able to tell
    }
    return {
      email,
      accountState: "pending_verification" as AccountState,
      mailDeliveryStatus,
      mailError,
      devVerificationToken: undefined as string | undefined,
    };
  }

  /**
   * Counts a requested link, or returns false if this address has had enough of them. Strangers can use up the limit,
   * so it never applies while no earlier link of this kind is valid: the owner always has one that works.
   */
  private mayMail(limit: RateLimiter, email: string, purpose: "verify_email" | "reset_password"): boolean {
    const hasValidLink = () =>
      this.db.db
        .prepare("SELECT 1 FROM auth_tokens WHERE target_email = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?")
        .get(email, purpose, new Date().toISOString()) !== undefined;
    if (!limit.isBelow(email) || !this.linkMailsPerDay.isBelow(email)) return !hasValidLink();
    limit.hit(email);
    this.linkMailsPerDay.hit(email);
    return true;
  }

  /** The status a real mail would have had, so that "no such account" looks the same as "mail sent". */
  private silentMailStatus() {
    const mode = this.mailTransport.mode;
    return mode === "unavailable" ? "failed" : mode === "dev_captured" ? "dev_captured" : "queued";
  }

  public resendVerification(emailRaw: string) {
    const email = readEmail(emailRaw);
    const tooOften = !this.mayMail(this.verifyResend, email, "verify_email");
    const user = this.db.db
      .prepare("SELECT id, account_state FROM users WHERE email = ?")
      .get(email) as { id: string; account_state: AccountState } | undefined;
    // Beyond the limit the last link stays valid. An error would let strangers lock the owner out of this form.
    if (tooOften || !user || user.account_state !== "pending_verification") {
      const mailDeliveryStatus = this.silentMailStatus();
      return { ok: mailDeliveryStatus !== "failed", mailDeliveryStatus };
    }
    const rawToken = randomBytes(24).toString("hex");
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();
    this.db.db
      .prepare(
        `INSERT INTO auth_tokens (id, user_id, token_hash, purpose, target_email, created_at, expires_at)
         VALUES (?, ?, ?, 'verify_email', ?, ?, ?)`
      )
      .run(randomUUID(), user.id, hashOpaqueToken(rawToken), email, now, expiresAt);

    const mail = this.recordOutboxMail(
      email,
      "verify_email",
      "E-Mail erneut bestätigen · Funkonext Forge",
      { verifyToken: this.mailTransport.mode === "dev_captured" ? rawToken : undefined, expiresAt },
      rawToken
    );
    return {
      ok: mail.deliveryStatus !== "failed",
      mailDeliveryStatus: mail.deliveryStatus,
      devVerificationToken: this.mailTransport.mode === "dev_captured" ? rawToken : undefined,
    };
  }

  public verifyEmail(rawToken: string, now = new Date()) {
    const tokenHash = hashOpaqueToken(rawToken);
    const row = this.db.db
      .prepare("SELECT id, user_id, target_email, expires_at, used_at FROM auth_tokens WHERE token_hash = ? AND purpose = 'verify_email'")
      .get(tokenHash) as { id: string; user_id: string; target_email: string; expires_at: string; used_at: string | null } | undefined;

    if (!row) throw new Error("CORE.TOKEN_INVALID: Bestätigungslink ist ungültig.");
    if (row.used_at) throw new Error("CORE.TOKEN_USED: Bestätigungslink wurde bereits verwendet.");
    if (row.expires_at <= now.toISOString()) throw new Error("CORE.TOKEN_EXPIRED: Bestätigungslink ist abgelaufen.");

    const nowIso = now.toISOString();
    this.db.transaction(() => {
      this.db.db.prepare("UPDATE auth_tokens SET used_at = ? WHERE id = ?").run(nowIso, row.id);
      this.db.db
        .prepare(
          `UPDATE users SET account_state = 'active', mfa_enabled = 0, mfa_secret = NULL, mfa_recovery_hashes_json = '[]',
                            mfa_pending_secret = NULL, mfa_pending_recovery_json = '[]', updated_at = ?
           WHERE id = ? AND account_state = 'pending_verification'`
        )
        .run(nowIso, row.user_id);
      this.db.db
        .prepare(
          "UPDATE users SET state_before_deletion = 'active', updated_at = ? WHERE id = ? AND account_state = 'deletion_pending' AND state_before_deletion = 'pending_verification'"
        )
        .run(nowIso, row.user_id);
    });
    return { verified: true, userId: row.user_id };
  }

  public login(input: { email: string; password: string; totpCode?: string; recoveryCode?: string; userAgent?: string; ip?: string }) {
    const email = readEmail(input.email);
    assertPassword(input.password);
    const source = `${email}|${input.ip ?? ""}`;
    this.loginPerSource.assertBelow(source);
    if (!this.ownerSources.has(source)) this.loginPerAccount.assertBelow(email);

    const user = this.db.db
      .prepare(
        `SELECT id, email, display_name, password_hash, role, account_state, mfa_enabled, mfa_secret, mfa_recovery_hashes_json
         FROM users WHERE email = ?`
      )
      .get(email) as
      | {
          id: string;
          email: string;
          display_name: string;
          password_hash: string;
          role: StoredRole;
          account_state: AccountState;
          mfa_enabled: number;
          mfa_secret: string | null;
          mfa_recovery_hashes_json: string;
        }
      | undefined;

    // Unknown addresses cost the same time as known ones
    if (!verifyPassword(input.password, user?.password_hash ?? UNKNOWN_USER_HASH) || !user) {
      this.loginPerSource.hit(source);
      if (!this.ownerSources.has(source)) this.loginPerAccount.hit(email);
      const err = new Error("CORE.INVALID_CREDENTIALS: E-Mail oder Passwort ungültig.");
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }

    let mfaVerified = false;
    if (user.mfa_enabled && user.mfa_secret) {
      if (input.totpCode || input.recoveryCode) this.countMfaAttempt(user.id, email, input.ip);
      if (input.totpCode && verifyTotpCode(user.mfa_secret, input.totpCode)) {
        mfaVerified = true;
      } else if (input.recoveryCode) {
        const cleanHash = hashOpaqueToken(input.recoveryCode.trim().toUpperCase());
        const hashes = JSON.parse(user.mfa_recovery_hashes_json) as string[];
        const idx = hashes.indexOf(cleanHash);
        if (idx === -1) {
          throw new Error("CORE.MFA_INVALID_CODE: Ungültiger oder bereits benutzter Wiederherstellungscode.");
        }
        // Single-use recovery code consumption (F08)
        hashes.splice(idx, 1);
        this.db.db
          .prepare("UPDATE users SET mfa_recovery_hashes_json = ?, updated_at = ? WHERE id = ?")
          .run(JSON.stringify(hashes), new Date().toISOString(), user.id);
        mfaVerified = true;
      } else if (input.totpCode !== undefined) {
        throw new Error("CORE.MFA_INVALID_CODE: Ungültiger Bestätigungscode.");
      }
      if (mfaVerified) this.clearMfaAttempts(user.id, input.ip);
      // Note per Section 14: If MFA not yet verified during login, normal user features remain usable; privileged team actions remain blocked until MFA verified!
    }

    // The password alone does not prove the owner if there is a second factor
    if (input.ip && (!user.mfa_enabled || mfaVerified)) this.rememberOwnerSource(source);

    const sessionId = randomUUID();
    const sessionToken = randomBytes(32).toString("hex");
    const csrfToken = randomBytes(20).toString("hex");
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();

    this.db.db
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, csrf_token, mfa_verified, user_agent, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(sessionId, user.id, hashOpaqueToken(sessionToken), csrfToken, mfaVerified ? 1 : 0, input.userAgent || "", now, expiresAt);

    return {
      sessionId,
      sessionToken,
      csrfToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
        accountState: user.account_state,
        mfaEnabled: Boolean(user.mfa_enabled),
        mfaVerified,
      },
    };
  }

  /**
   * Signs in or creates a verified active member account after Google OAuth 2.0 callback.
   * Preserves existing role (never downgrades admin/moderator) and never bypasses MFA for team roles.
   */
  public loginOrRegisterWithGoogle(input: {
    email: string;
    displayName: string;
    googleSub: string;
    userAgent?: string;
  }) {
    const email = readEmail(input.email);
    if (!email || !email.includes("@")) {
      throw new Error("CORE.INVALID_CREDENTIALS: Google lieferte keine gültige E-Mail-Adresse.");
    }
    if (evaluateContentSafety([input.displayName]).blocked) input = { ...input, displayName: "Mitglied" };

    const now = new Date().toISOString();
    let user = this.db.db
      .prepare(
        `SELECT id, email, display_name, role, account_state, mfa_enabled, state_before_deletion
         FROM users WHERE email = ?`
      )
      .get(email) as
      | {
          id: string;
          email: string;
          display_name: string;
          role: StoredRole;
          account_state: AccountState;
          mfa_enabled: number;
          state_before_deletion: AccountState | null;
        }
      | undefined;

    if (user) {
      if (user.account_state === "suspended") {
        const err = new Error("CORE.FORBIDDEN: Dieses Konto ist derzeit gesperrt.");
        (err as Error & { statusCode?: number }).statusCode = 403;
        throw err;
      }
      if (isNeverVerified(user)) {
        const ownName = (input.displayName || email.split("@")[0] || "Mitglied").trim().slice(0, 60);
        this.claimUnverifiedAccount(user.id, hashPassword(randomBytes(24).toString("hex")), ownName, now);
        user = { ...user, display_name: ownName, account_state: "active", mfa_enabled: 0 };
      }
    } else {
      const userId = randomUUID();
      const safeName = (input.displayName || email.split("@")[0] || "Mitglied").trim().slice(0, 60);
      const randomPassHash = hashPassword(randomBytes(24).toString("hex"));
      this.db.db
        .prepare(
          `INSERT INTO users (id, email, display_name, password_hash, role, account_state, locale, theme, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'user', 'active', 'de', 'system', ?, ?)`
        )
        .run(userId, email, safeName, randomPassHash, now, now);
      user = {
        id: userId,
        email,
        display_name: safeName,
        role: "user",
        account_state: "active",
        mfa_enabled: 0,
        state_before_deletion: null,
      };
    }

    const sessionId = randomUUID();
    const sessionToken = randomBytes(32).toString("hex");
    const csrfToken = randomBytes(20).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();

    this.db.db
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, csrf_token, mfa_verified, user_agent, created_at, expires_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        sessionId,
        user.id,
        hashOpaqueToken(sessionToken),
        csrfToken,
        `google:${input.googleSub.slice(0, 12)} ${input.userAgent || ""}`.trim(),
        now,
        expiresAt
      );

    return {
      sessionId,
      sessionToken,
      csrfToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
        accountState: user.account_state,
        mfaEnabled: Boolean(user.mfa_enabled),
        mfaVerified: false,
      },
    };
  }

  public authenticateSession(sessionToken: string | undefined, now = new Date()): { actor: AuthActor; sessionId: string; csrfToken: string } | null {
    if (!sessionToken) return null;
    const tokenHash = hashOpaqueToken(sessionToken);
    const row = this.db.db
      .prepare(
        `SELECT s.id as session_id, s.csrf_token, s.mfa_verified, s.expires_at, s.revoked_at,
                u.id as user_id, u.role, u.account_state, u.mfa_enabled, u.moderator_scopes_json
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as
      | {
          session_id: string;
          csrf_token: string;
          mfa_verified: number;
          expires_at: string;
          revoked_at: string | null;
          user_id: string;
          role: StoredRole;
          account_state: AccountState;
          mfa_enabled: number;
          moderator_scopes_json: string;
        }
      | undefined;

    if (!row || row.revoked_at || row.expires_at <= now.toISOString()) return null;

    return {
      sessionId: row.session_id,
      csrfToken: row.csrf_token,
      actor: {
        userId: row.user_id,
        role: row.role,
        accountState: row.account_state,
        mfaEnabled: Boolean(row.mfa_enabled),
        mfaVerified: Boolean(row.mfa_verified),
        moderatorScopes: JSON.parse(row.moderator_scopes_json),
      },
    };
  }

  public revokeSession(userId: string, sessionId: string) {
    const now = new Date().toISOString();
    this.db.db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?")
      .run(now, sessionId, userId);
  }

  public revokeAllSessionsForUser(userId: string) {
    const now = new Date().toISOString();
    this.db.db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now, userId);
  }

  public listSessions(userId: string) {
    return this.db.db
      .prepare(
        `SELECT id, mfa_verified, user_agent, created_at, expires_at, revoked_at
         FROM sessions WHERE user_id = ? ORDER BY created_at DESC`
      )
      .all(userId);
  }

  public requestPasswordReset(emailRaw: string) {
    const email = readEmail(emailRaw);
    const tooOften = !this.mayMail(this.resetRequest, email, "reset_password");
    const user = this.db.db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
    if (tooOften || !user) {
      const mailDeliveryStatus = this.silentMailStatus();
      return { ok: mailDeliveryStatus !== "failed", mailDeliveryStatus };
    }
    const rawToken = randomBytes(24).toString("hex");
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
    this.db.db
      .prepare(
        `INSERT INTO auth_tokens (id, user_id, token_hash, purpose, target_email, created_at, expires_at)
         VALUES (?, ?, ?, 'reset_password', ?, ?, ?)`
      )
      .run(randomUUID(), user.id, hashOpaqueToken(rawToken), email, now, expiresAt);

    const mail = this.recordOutboxMail(
      email,
      "reset_password",
      "Passwort zurücksetzen · Funkonext Forge",
      { resetToken: this.mailTransport.mode === "dev_captured" ? rawToken : undefined, expiresAt },
      rawToken
    );
    return {
      ok: mail.deliveryStatus !== "failed",
      mailDeliveryStatus: mail.deliveryStatus,
      devResetToken: this.mailTransport.mode === "dev_captured" ? rawToken : undefined,
    };
  }

  /**
   * Resets password WITHOUT removing MFA (Section 14, F08). Revokes existing sessions.
   */
  public confirmPasswordReset(rawToken: string, newPassword: string, now = new Date()) {
    const tokenHash = hashOpaqueToken(rawToken);
    const row = this.db.db
      .prepare(
        `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.display_name, u.account_state, u.state_before_deletion
         FROM auth_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.purpose = 'reset_password'`
      )
      .get(tokenHash) as
      | {
          id: string;
          user_id: string;
          expires_at: string;
          used_at: string | null;
          display_name: string;
          account_state: AccountState;
          state_before_deletion: AccountState | null;
        }
      | undefined;

    if (!row) throw new Error("CORE.TOKEN_INVALID: Reset-Link ungültig.");
    if (row.used_at) throw new Error("CORE.TOKEN_USED: Reset-Link wurde bereits verwendet.");
    if (row.expires_at <= now.toISOString()) throw new Error("CORE.TOKEN_EXPIRED: Reset-Link ist abgelaufen.");

    const nowIso = now.toISOString();
    const newHash = hashPassword(newPassword);
    if (isNeverVerified(row)) {
      this.claimUnverifiedAccount(row.user_id, newHash, row.display_name, nowIso);
      return { ok: true, userId: row.user_id };
    }
    this.db.transaction(() => {
      // Older links must not work any more either: someone else may have read them
      this.db.db
        .prepare("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'reset_password' AND used_at IS NULL")
        .run(nowIso, row.user_id);
      // Explicitly keeps mfa_enabled & mfa_secret untouched!
      this.db.db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(newHash, nowIso, row.user_id);
      this.db.db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(nowIso, row.user_id);
    });
    return { ok: true, userId: row.user_id };
  }

  /**
   * Someone has just proven to own the address of an account that was never verified. Whoever registered it
   * may be a stranger, so every credential set before this point stops working.
   */
  private claimUnverifiedAccount(userId: string, passwordHash: string, displayName: string, now: string) {
    this.db.transaction(() => {
      this.db.db
        .prepare(
          `UPDATE users SET account_state = 'active', state_before_deletion = NULL, deletion_requested_at = NULL,
                            password_hash = ?, mfa_enabled = 0, mfa_secret = NULL, mfa_recovery_hashes_json = '[]',
                            mfa_pending_secret = NULL, mfa_pending_recovery_json = '[]',
                            display_name = ?, profile_bio = '', avatar_url = '', updated_at = ? WHERE id = ?`
        )
        .run(passwordHash, displayName, now, userId);
      this.db.db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now, userId);
      this.db.db.prepare("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(now, userId);
      this.db.db.prepare("UPDATE project_shares SET revoked_at = ? WHERE owner_id = ? AND revoked_at IS NULL").run(now, userId);
    });
  }

  /**
   * Issues a new TOTP secret, which takes effect with its first valid code. Once MFA is active, only a session
   * that already passed MFA may replace it; otherwise the password alone would be enough to swap the second factor.
   */
  public enrollMfa(userId: string, sessionId?: string) {
    const user = this.db.db.prepare("SELECT email, mfa_enabled, account_state FROM users WHERE id = ?").get(userId) as
      | { email: string; mfa_enabled: number; account_state: AccountState }
      | undefined;
    if (!user) throw new Error("CORE.ACCOUNT_NOT_FOUND");
    if (user.account_state !== "active") {
      const err = new Error("CORE.FORBIDDEN: MFA lässt sich erst einrichten, wenn deine E-Mail-Adresse bestätigt und dein Konto aktiv ist.");
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    if (user.mfa_enabled && !this.isMfaVerifiedSession(userId, sessionId)) {
      const err = new Error(
        "CORE.MFA_REQUIRED: MFA ist bereits aktiv. Bestätige diese Sitzung zuerst mit einem App- oder Wiederherstellungscode."
      );
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const secret = encodeBase32(randomBytes(20));
    const recoveryCodes = Array.from({ length: 8 }, () => randomBytes(4).toString("hex").toUpperCase());
    const hashes = recoveryCodes.map(hashOpaqueToken);
    this.db.db
      .prepare("UPDATE users SET mfa_pending_secret = ?, mfa_pending_recovery_json = ?, updated_at = ? WHERE id = ?")
      .run(secret, JSON.stringify(hashes), new Date().toISOString(), userId);
    const otpauthUrl = `otpauth://totp/Funkonext%20Forge:${encodeURIComponent(user.email)}?secret=${secret}&issuer=Funkonext%20Forge`;
    return { secret, otpauthUrl, recoveryCodes };
  }

  /** Without a limit, a 6-digit code can be guessed by anyone who knows the password. Login and session share it. */
  private countMfaAttempt(userId: string, email: string, ip = "") {
    this.mfaPerSource.hit(`${userId}|${ip}`);
    if (!this.ownerSources.has(`${email}|${ip}`)) this.mfaPerAccount.hit(userId);
  }

  private rememberOwnerSource(source: string) {
    this.ownerSources.delete(source);
    this.ownerSources.add(source);
    // A Set keeps insertion order, so this drops the source that has not signed in for the longest time
    if (this.ownerSources.size > 10_000) this.ownerSources.delete(this.ownerSources.values().next().value!);
  }

  private clearMfaAttempts(userId: string, ip = "") {
    this.mfaPerSource.reset(`${userId}|${ip}`);
    this.mfaPerAccount.reset(userId);
  }

  private isMfaVerifiedSession(userId: string, sessionId?: string): boolean {
    if (!sessionId) return false;
    const row = this.db.db
      .prepare("SELECT mfa_verified FROM sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?")
      .get(sessionId, userId, new Date().toISOString()) as { mfa_verified: number } | undefined;
    return Boolean(row?.mfa_verified);
  }

  public verifyAndActivateMfa(userId: string, sessionId: string, code: string, ip?: string) {
    const row = this.db.db
      .prepare("SELECT email, mfa_secret, mfa_recovery_hashes_json, mfa_pending_secret FROM users WHERE id = ?")
      .get(userId) as
      | { email: string; mfa_secret: string | null; mfa_recovery_hashes_json: string; mfa_pending_secret: string | null }
      | undefined;
    if (!row?.mfa_secret && !row?.mfa_pending_secret) {
      throw new Error("CORE.MFA_NOT_ENROLLED: MFA wurde noch nicht eingerichtet.");
    }
    this.countMfaAttempt(userId, row.email, ip);

    const activatesPending = row.mfa_pending_secret !== null && verifyTotpCode(row.mfa_pending_secret, code);
    let matched = activatesPending || (row.mfa_secret !== null && verifyTotpCode(row.mfa_secret, code));
    if (!matched) {
      const hash = hashOpaqueToken(code.trim().toUpperCase());
      const hashes = JSON.parse(row.mfa_recovery_hashes_json) as string[];
      const idx = hashes.indexOf(hash);
      if (idx !== -1) {
        hashes.splice(idx, 1);
        this.db.db
          .prepare("UPDATE users SET mfa_recovery_hashes_json = ? WHERE id = ?")
          .run(JSON.stringify(hashes), userId);
        matched = true;
      }
    }
    if (!matched) throw new Error("CORE.MFA_INVALID_CODE: Ungültiger MFA-Code.");
    this.clearMfaAttempts(userId, ip);

    const now = new Date().toISOString();
    this.db.transaction(() => {
      if (activatesPending) {
        this.db.db
          .prepare(
            `UPDATE users SET mfa_secret = mfa_pending_secret, mfa_recovery_hashes_json = mfa_pending_recovery_json,
                              mfa_pending_secret = NULL, mfa_pending_recovery_json = '[]' WHERE id = ?`
          )
          .run(userId);
      }
      this.db.db.prepare("UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?").run(now, userId);
      this.db.db.prepare("UPDATE sessions SET mfa_verified = 1 WHERE id = ? AND user_id = ?").run(sessionId, userId);
    });
    return { mfaEnabled: true, mfaVerified: true };
  }

  public updatePreferences(userId: string, prefs: { displayName?: string; locale?: LocaleCode; theme?: ThemeMode; bio?: string }) {
    const now = new Date().toISOString();
    const cur = this.db.db
      .prepare("SELECT display_name, locale, theme, profile_bio FROM users WHERE id = ?")
      .get(userId) as { display_name: string; locale: string; theme: string; profile_bio: string } | undefined;
    if (!cur) throw new Error("CORE.ACCOUNT_NOT_FOUND");
    this.safety?.checkAndLog({ userId } as AuthActor, "profile", [prefs.displayName, prefs.bio]);
    this.db.db
      .prepare("UPDATE users SET display_name = ?, locale = ?, theme = ?, profile_bio = ?, updated_at = ? WHERE id = ?")
      .run(
        prefs.displayName?.trim() || cur.display_name,
        prefs.locale || cur.locale,
        prefs.theme || cur.theme,
        prefs.bio ?? cur.profile_bio,
        now,
        userId
      );
    return { ok: true };
  }

  public requestAccountDeletion(userId: string) {
    this.assertNotLastUsableAdmin(userId);
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE users SET state_before_deletion = account_state, account_state = 'deletion_pending', deletion_requested_at = ?, updated_at = ?
         WHERE id = ? AND account_state != 'deletion_pending'`
      )
      .run(now, now, userId);
    return { accountState: "deletion_pending" as AccountState, ...this.getDeletionSchedule(userId) };
  }

  public getDeletionSchedule(userId: string) {
    const row = this.db.db
      .prepare("SELECT deletion_requested_at FROM users WHERE id = ? AND account_state = 'deletion_pending'")
      .get(userId) as { deletion_requested_at: string | null } | undefined;
    const deletionRequestedAt = row?.deletion_requested_at ?? null;
    return {
      deletionRequestedAt,
      deletionScheduledFor: deletionRequestedAt
        ? new Date(Date.parse(deletionRequestedAt) + ACCOUNT_DELETION_GRACE_DAYS * 24 * 3600_000).toISOString()
        : null,
    };
  }

  /** Returns the account to the state it had before, so this cannot lift a suspension or skip email verification. */
  public cancelAccountDeletion(userId: string) {
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE users SET account_state = COALESCE(state_before_deletion, 'active'), state_before_deletion = NULL,
                          deletion_requested_at = NULL, updated_at = ?
         WHERE id = ? AND account_state = 'deletion_pending'`
      )
      .run(now, userId);
    const row = this.db.db.prepare("SELECT account_state FROM users WHERE id = ?").get(userId) as { account_state: AccountState };
    return { accountState: row.account_state };
  }

  public assertNotLastUsableAdmin(targetUserId: string) {
    const target = this.db.db
      .prepare("SELECT role, account_state, mfa_enabled FROM users WHERE id = ?")
      .get(targetUserId) as { role: StoredRole; account_state: AccountState; mfa_enabled: number } | undefined;
    if (!target || target.role !== "admin") return;
    const otherAdmins = this.db.db
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin' AND account_state = 'active' AND mfa_enabled = 1 AND id != ?")
      .get(targetUserId) as { cnt: number };
    if (otherAdmins.cnt < 1) {
      throw new Error(
        "CORE.LAST_ADMIN_PROTECTED: Der letzte nutzbare Admin-Zugang (aktiv + MFA) darf nicht entfernt, herabgestuft oder gesperrt werden."
      );
    }
  }
}
