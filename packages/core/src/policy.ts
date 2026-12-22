import type {
  AccountState,
  Capability,
  RestrictionScope,
  SessionRole,
  StoredRole,
} from "@funkonext/contracts";
import { germanDateTime } from "./dates.js";
import type { ForgeDatabase } from "./db.js";

export interface AuthActor {
  userId: string | null;
  role: SessionRole;
  accountState: AccountState | null;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  moderatorScopes: {
    modules: string[];
    languages: string[];
    categories: string[];
  };
}

export const GUEST_ACTOR: AuthActor = {
  userId: null,
  role: "guest",
  accountState: null,
  mfaEnabled: false,
  mfaVerified: false,
  moderatorScopes: { modules: [], languages: [], categories: [] },
};

const ROLE_CAPABILITIES: Record<SessionRole, ReadonlySet<Capability>> = {
  guest: new Set<Capability>(["public.browse"]),
  user: new Set<Capability>([
    "public.browse",
    "support.contact",
    "account.manage.own",
    "project.read.own",
    "project.write.own",
    "project.export.own",
    "library.manage.own",
    "objects.manage.own",
    "profiles.manage.own",
    "fittests.manage.own",
    "batches.manage.own",
    "share.manage.own",
    "community.read",
    "community.contribute",
    "community.comment",
    "community.react",
    "community.report",
    "submission.create.own",
  ]),
  moderator: new Set<Capability>([
    "public.browse",
    "support.contact",
    "account.manage.own",
    "project.read.own",
    "project.write.own",
    "project.export.own",
    "library.manage.own",
    "objects.manage.own",
    "profiles.manage.own",
    "fittests.manage.own",
    "batches.manage.own",
    "share.manage.own",
    "community.read",
    "community.contribute",
    "community.comment",
    "community.react",
    "community.report",
    "submission.create.own",
    "moderation.access",
    "submission.review",
    "community.hide",
    "community.restrict.temporary",
    "appeal.review",
    "catalog.recommend.public",
    "audit.read.moderation",
  ]),
  admin: new Set<Capability>([
    "public.browse",
    "support.contact",
    "account.manage.own",
    "project.read.own",
    "project.write.own",
    "project.export.own",
    "library.manage.own",
    "objects.manage.own",
    "profiles.manage.own",
    "fittests.manage.own",
    "batches.manage.own",
    "share.manage.own",
    "community.read",
    "community.contribute",
    "community.comment",
    "community.react",
    "community.report",
    "submission.create.own",
    "moderation.access",
    "submission.review",
    "community.hide",
    "community.restrict.temporary",
    "community.restrict.extended",
    "appeal.review",
    "catalog.recommend.public",
    "catalog.publish.public",
    "admin.access",
    "role.manage",
    "account.suspend",
    "module.manage",
    "standards.manage",
    "support.manage",
    "translations.manage",
    "system.configure",
    "operations.manage",
    "privacy.manage",
    "audit.read.moderation",
    "audit.read.all",
  ]),
};

const PRIVILEGED_CAPABILITIES = new Set<Capability>([
  "moderation.access",
  "submission.review",
  "community.hide",
  "community.restrict.temporary",
  "community.restrict.extended",
  "appeal.review",
  "catalog.recommend.public",
  "catalog.publish.public",
  "admin.access",
  "role.manage",
  "account.suspend",
  "module.manage",
  "standards.manage",
  "support.manage",
  "translations.manage",
  "system.configure",
  "operations.manage",
  "privacy.manage",
  "audit.read.moderation",
  "audit.read.all",
]);

export interface PolicyDecision {
  allowed: boolean;
  code?: string;
  reason?: string;
}

export interface PolicyContext {
  ownerId?: string;
  resourceId?: string;
  revisionId?: string;
  shareCode?: string;
  supportTicketId?: string;
  restrictionScope?: RestrictionScope;
  moduleScope?: string;
  now?: Date;
}

export class PolicyService {
  constructor(private readonly db: ForgeDatabase) {}

  public listCapabilities(actor: AuthActor): Capability[] {
    if (actor.role === "guest") return ["public.browse"];
    if (actor.accountState === "pending_verification") {
      return ["public.browse", "support.contact", "account.manage.own"];
    }
    if (actor.accountState === "suspended" || actor.accountState === "deletion_pending") {
      return ["public.browse", "support.contact", "account.manage.own"];
    }
    const base = [...ROLE_CAPABILITIES[actor.role]];
    if (!actor.mfaEnabled || !actor.mfaVerified) {
      return base.filter((cap) => !PRIVILEGED_CAPABILITIES.has(cap));
    }
    return base;
  }

  public hasActiveRestriction(userId: string, scope: RestrictionScope, now = new Date()): { active: boolean; endsAt?: string; reason?: string } {
    const nowIso = now.toISOString();
    // Timestamp-based enforcement: never relies on an expiry cron job (Section 20, F36)
    const rows = this.db.db
      .prepare(
        `SELECT scopes_json, ends_at, reason FROM community_restrictions
         WHERE user_id = ? AND revoked_at IS NULL AND starts_at <= ? AND ends_at > ?`
      )
      .all(userId, nowIso, nowIso) as Array<{ scopes_json: string; ends_at: string; reason: string }>;

    for (const row of rows) {
      const scopes = JSON.parse(row.scopes_json) as string[];
      if (scopes.includes(scope)) {
        return { active: true, endsAt: row.ends_at, reason: row.reason };
      }
    }
    return { active: false };
  }

  public authorize(actor: AuthActor, capability: Capability, ctx: PolicyContext = {}): PolicyDecision {
    if (capability === "public.browse") {
      return { allowed: true };
    }

    if (actor.role === "guest" || !actor.userId) {
      return { allowed: false, code: "CORE.AUTH_REQUIRED", reason: "Anmeldung erforderlich." };
    }

    // Re-check live user state/role from DB to immediately enforce revocations/suspensions (Section 13, F07)
    const live = this.db.db
      .prepare("SELECT role, account_state, mfa_enabled, moderator_scopes_json FROM users WHERE id = ?")
      .get(actor.userId) as
      | { role: StoredRole; account_state: AccountState; mfa_enabled: number; moderator_scopes_json: string }
      | undefined;

    if (!live) {
      return { allowed: false, code: "CORE.ACCOUNT_NOT_FOUND", reason: "Konto existiert nicht mehr." };
    }

    const effectiveRole: StoredRole = live.role;
    const accountState: AccountState = live.account_state;
    const mfaEnabled = Boolean(live.mfa_enabled);

    if (accountState === "pending_verification") {
      if (capability === "support.contact" || capability === "account.manage.own") {
        return { allowed: true };
      }
      return {
        allowed: false,
        code: "CORE.EMAIL_VERIFICATION_REQUIRED",
        reason: "Bitte bestätige zuerst deine E-Mail-Adresse.",
      };
    }

    if (accountState === "suspended") {
      if (capability === "support.contact" || capability === "account.manage.own") {
        return { allowed: true };
      }
      return {
        allowed: false,
        code: "CORE.ACCOUNT_SUSPENDED",
        reason: "Dein Konto ist aktuell gesperrt. Nutze Kontohilfe oder lege Einspruch ein.",
      };
    }

    if (accountState === "deletion_pending") {
      if (capability === "support.contact" || capability === "account.manage.own") {
        return { allowed: true };
      }
      return {
        allowed: false,
        code: "CORE.ACCOUNT_DELETION_PENDING",
        reason: "Für dieses Konto läuft eine Löschanfrage. Widerrufe sie im Kontobereich, um weiterzuarbeiten.",
      };
    }

    if (!ROLE_CAPABILITIES[effectiveRole].has(capability)) {
      return {
        allowed: false,
        code: "CORE.FORBIDDEN_ROLE",
        reason: "Für diese Aktion fehlt die erforderliche Berechtigung.",
      };
    }

    // Privileged moderator/admin actions strictly require active + verified MFA (Section 14, F08)
    if (PRIVILEGED_CAPABILITIES.has(capability)) {
      if (!mfaEnabled || !actor.mfaVerified) {
        return {
          allowed: false,
          code: "CORE.MFA_REQUIRED",
          reason: "Privilegierte Team-Aktionen erfordern eine eingerichtete und verifizierte Zwei-Faktor-Authentifizierung (MFA).",
        };
      }
    }

    // Scoped moderator module check when applicable
    if (effectiveRole === "moderator" && ctx.moduleScope && (capability === "submission.review" || capability === "appeal.review")) {
      const scopes = JSON.parse(live.moderator_scopes_json) as { modules?: string[] };
      if (scopes.modules && scopes.modules.length > 0 && !scopes.modules.includes(ctx.moduleScope)) {
        return {
          allowed: false,
          code: "CORE.FORBIDDEN_SCOPE",
          reason: `Dieser Moderator ist nicht für das Modul '${ctx.moduleScope}' zuständig.`,
        };
      }
    }

    // Community restriction check — leaves private projects & exports untouched! (Section 20, F36)
    if (ctx.restrictionScope) {
      const restr = this.hasActiveRestriction(actor.userId, ctx.restrictionScope, ctx.now);
      if (restr.active) {
        return {
          allowed: false,
          code: "CORE.COMMUNITY_RESTRICTED",
          reason: `Befristete Community-Einschränkung bis ${germanDateTime(restr.endsAt!)}: ${restr.reason}`,
        };
      }
    }

    // Strict ownership enforcement — admin/moderator have NO blanket access to foreign private projects (Section 13, F05, F06)
    if (ctx.ownerId && ctx.ownerId !== actor.userId) {
      if (capability === "project.read.own" && ctx.resourceId) {
        if (this.listSharedRevisionIds(actor, ctx.resourceId, ctx.revisionId, ctx.shareCode, ctx.now).length > 0) {
          return { allowed: true };
        }
      }
      return {
        allowed: false,
        code: "CORE.FORBIDDEN_OWNERSHIP",
        reason: "Kein Zugriff auf fremde private Inhalte ohne gültige Freigabe.",
      };
    }

    return { allowed: true };
  }

  public assert(actor: AuthActor, capability: Capability, ctx: PolicyContext = {}): void {
    const decision = this.authorize(actor, capability, ctx);
    if (!decision.allowed) {
      const err = new Error(`${decision.code || "CORE.FORBIDDEN"}: ${decision.reason || "Zugriff verweigert."}`);
      (err as Error & { statusCode?: number; code?: string }).statusCode =
        decision.code === "CORE.AUTH_REQUIRED" ? 401 : 403;
      (err as Error & { code?: string }).code = decision.code || "CORE.FORBIDDEN";
      throw err;
    }
  }

  /**
   * Revisions of a foreign project this actor may read through valid shares: the one behind `shareCode` first,
   * then the most recently shared. A share covers exactly its own revision, never the project's current one.
   */
  public listSharedRevisionIds(
    actor: AuthActor,
    projectId: string,
    revisionId?: string,
    shareCode?: string,
    now = new Date()
  ): string[] {
    if (!actor.userId) return [];
    const nowIso = now.toISOString();
    const rows = this.db.db
      .prepare(
        `SELECT * FROM project_shares
         WHERE project_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY created_at DESC, rowid DESC`
      )
      .all(projectId, nowIso) as Array<{
      id: string;
      revision_id: string;
      share_code: string;
      allowed_recipient_ids_json: string;
      purpose: string;
      support_ticket_id: string | null;
    }>;

    const byCode: string[] = [];
    const byGrant: string[] = [];
    for (const share of rows) {
      if (revisionId && share.revision_id !== revisionId) continue;
      if (shareCode && share.share_code === shareCode) {
        byCode.push(share.revision_id);
        continue;
      }
      if (share.purpose === "support_access" && this.authorize(actor, "support.manage").allowed) {
        // Only if actor has verified MFA and share is bound to a ticket
        if (actor.mfaEnabled && actor.mfaVerified && share.support_ticket_id) {
          byGrant.push(share.revision_id);
          continue;
        }
      }
      const allowedRecipients = JSON.parse(share.allowed_recipient_ids_json) as string[];
      if (allowedRecipients.includes(actor.userId)) byGrant.push(share.revision_id);
    }
    return [...new Set([...byCode, ...byGrant])];
  }
}
