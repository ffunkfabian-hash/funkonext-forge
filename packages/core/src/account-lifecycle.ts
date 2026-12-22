import type { ForgeDatabase } from "./db.js";
import { ACCOUNT_DELETION_GRACE_DAYS, type IdentityService } from "./identity.js";
import type { AuthActor, PolicyService } from "./policy.js";
import type { AuditService } from "./services-platform.js";
import type { ObjectStore } from "./storage.js";

type Row = Record<string, unknown>;

/** Stands in for a deleted team member where a record must keep a decider (moderation decisions, appeals). */
export const DELETED_USER_ID = "deleted-user";

/** Everything a member owns or wrote: section name in the export, table, column holding the member id. */
const PERSONAL_DATA: Array<[section: string, table: string, column: string]> = [
  ["sessions", "sessions", "user_id"],
  ["projects", "projects", "owner_id"],
  ["projectShares", "project_shares", "owner_id"],
  ["assets", "assets", "owner_id"],
  ["uploadedImages", "media_uploads", "owner_id"],
  ["referenceObjects", "reference_objects", "owner_id"],
  ["printProfiles", "print_profiles", "owner_id"],
  ["stylePresets", "style_presets", "owner_id"],
  ["exportJobs", "export_jobs", "owner_id"],
  ["batchJobs", "batch_jobs", "owner_id"],
  ["fitTests", "fit_tests", "owner_id"],
  ["printJournal", "print_journal", "owner_id"],
  ["communitySubmissions", "community_submissions", "author_id"],
  ["communityPosts", "community_posts", "author_id"],
  ["communityComments", "community_comments", "author_id"],
  ["communityReactions", "community_reactions", "user_id"],
  ["communityMakes", "community_makes", "author_id"],
  ["communityReports", "community_reports", "reporter_id"],
  ["collections", "user_collections", "owner_id"],
  ["collectionLikes", "user_collection_likes", "user_id"],
  ["catalogLikes", "catalog_likes", "user_id"],
  ["savedItems", "saved_items", "user_id"],
  ["following", "user_follows", "follower_id"],
  ["followers", "user_follows", "followee_id"],
  ["restrictions", "community_restrictions", "user_id"],
  ["appeals", "moderation_appeals", "appellant_id"],
  ["notifications", "notifications", "user_id"],
  ["tickets", "support_tickets", "user_id"],
  ["rightsConfirmations", "rights_confirmations", "user_id"],
  ["safetyEvents", "safety_events", "actor_user_id"],
  ["activityLog", "audit_logs", "actor_id"],
];

/** Rows that belong to a member only through a parent record. */
const DEPENDENT_DATA: Array<[section: string, sql: string]> = [
  [
    "moderationDecisions",
    `SELECT d.id, c.case_type, c.category, c.target_id, d.action, d.effect, d.author_message, d.created_at
     FROM moderation_decisions d JOIN moderation_cases c ON c.id = d.case_id WHERE c.subject_author_id = ? AND d.action != 'dismiss'`,
  ],
  ["projectRevisions", "SELECT r.* FROM project_revisions r JOIN projects p ON p.id = r.project_id WHERE p.owner_id = ?"],
  ["collectionItems", "SELECT i.* FROM user_collection_items i JOIN user_collections c ON c.id = i.collection_id WHERE c.owner_id = ?"],
  [
    "referenceObjectRevisions",
    "SELECT r.* FROM reference_object_revisions r JOIN reference_objects o ON o.id = r.reference_object_id WHERE o.owner_id = ?",
  ],
  [
    "printProfileRevisions",
    "SELECT r.* FROM print_profile_revisions r JOIN print_profiles p ON p.id = r.print_profile_id WHERE p.owner_id = ?",
  ],
];

/** Secrets and internal team notes never leave the server. */
const WITHHELD_COLUMNS = new Set([
  "password_hash",
  "mfa_secret",
  "mfa_recovery_hashes_json",
  "mfa_pending_secret",
  "mfa_pending_recovery_json",
  "token_hash",
  "csrf_token",
  "storage_key",
  "artifact_storage_key",
  "internal_note",
  "internal_notes_json",
  // Who on the team decided something
  "original_decider_id",
  "decided_by",
  "issued_by",
  "issued_by_role",
]);

const DAY_MS = 24 * 3600_000;

/** How long technical records are kept. The privacy policy states these periods: change both together. */
export const RETENTION_DAYS = {
  /** Expired or revoked sessions, used or expired e-mail links, log of sent e-mails */
  signInRecords: 30,
  /** Shortened IP hash in the safety log and in takedown reports */
  ipHash: 90,
  safetyEvents: 365,
  /** Counted from the decision. Open reports stay. */
  closedTakedownReports: 3 * 365,
  /** ZIP files of finished batches, as long as single exports */
  batchArchives: 7,
} as const;

/** An uploaded photo waits this long for the post or print report it was meant for. */
const UNUSED_IMAGE_DAYS = 7;

const LOCAL_MEDIA_RX = /^\/api\/v1\/media\/public\/([a-zA-Z0-9-]+)\.(?:webp|png|jpg)$/;

function toExportRow(row: Row): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (WITHHELD_COLUMNS.has(key)) continue;
    if (key.endsWith("_json") && typeof value === "string") {
      try {
        out[key.slice(0, -"_json".length)] = JSON.parse(value);
        continue;
      } catch {
        // Not valid JSON: hand out the stored text unchanged
      }
    }
    out[key] = value;
  }
  return out;
}

/** Data export (Art. 15/20 GDPR) and final deletion (Art. 17 GDPR) of member accounts. */
export class AccountLifecycleService {
  /** Removes images that live at an external provider. Set by the API when one is configured. */
  public deleteExternalImage: ((url: string) => Promise<void>) | null = null;

  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly store: ObjectStore,
    private readonly identity: IdentityService,
    private readonly audit: AuditService
  ) {}

  public exportOwnData(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    const userId = actor.userId!;
    const user = this.db.db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as Row;
    const sections: Record<string, Row[]> = {};
    for (const [section, table, column] of PERSONAL_DATA) {
      sections[section] = this.all(`SELECT * FROM ${table} WHERE ${column} = ?`, userId).map(toExportRow);
    }
    for (const [section, sql] of DEPENDENT_DATA) {
      sections[section] = this.all(sql, userId).map(toExportRow);
    }
    const files = [
      ...this.all("SELECT id, original_filename AS name FROM assets WHERE owner_id = ?", userId).map((a) => ({
        name: String(a.name),
        downloadPath: `/api/v1/assets/${a.id}/content`,
      })),
      ...this.imageUrlsOf(userId).map((url) => ({ name: url.split("/").pop() || "bild", downloadPath: url })),
    ];
    this.audit.record(actor, {
      action: "privacy.data_export",
      resourceType: "user",
      resourceId: userId,
      summary: "Kontodatenexport erzeugt",
    });
    return { exportedAt: new Date().toISOString(), user: toExportRow(user), files, ...sections };
  }

  /** Purges every account whose withdrawal period has ended. Safe to call as often as you like. */
  public async purgeDueAccounts(now = new Date()): Promise<{ purged: number }> {
    const cutoff = new Date(now.getTime() - ACCOUNT_DELETION_GRACE_DAYS * 24 * 3600_000).toISOString();
    const due = this.all(
      "SELECT id FROM users WHERE account_state IN ('deletion_pending', 'suspended') AND deletion_requested_at IS NOT NULL AND deletion_requested_at <= ?",
      cutoff
    );
    let purged = 0;
    for (const { id } of due) {
      try {
        await this.purgeAccount(String(id));
        purged++;
      } catch (err) {
        console.error(`[privacy] Konto ${String(id)} konnte nicht gelöscht werden:`, err);
      }
    }
    return { purged };
  }

  /** Deletes technical records whose retention period is over. Safe to call as often as you like. */
  public purgeExpiredRecords(now = new Date()): { deleted: number } {
    const before = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
    const signIn = before(RETENTION_DAYS.signInRecords);
    const ipHash = before(RETENTION_DAYS.ipHash);
    const downloads = this.all(
      "SELECT id, artifact_storage_key AS k FROM export_jobs WHERE expires_at <= ? AND artifact_storage_key IS NOT NULL",
      now.toISOString()
    );
    const archives = this.all(
      "SELECT id, artifact_storage_key AS k FROM batch_jobs WHERE created_at <= ? AND artifact_storage_key IS NOT NULL",
      before(RETENTION_DAYS.batchArchives)
    );
    let deleted = 0;
    this.db.transaction(() => {
      const run = (sql: string, ...args: string[]) => Number(this.db.db.prepare(sql).run(...args).changes);
      deleted += run("DELETE FROM sessions WHERE expires_at < ?1 OR revoked_at < ?1", signIn);
      deleted += run("DELETE FROM auth_tokens WHERE expires_at < ?1 OR used_at < ?1", signIn);
      deleted += run("DELETE FROM email_outbox WHERE created_at < ?", signIn);
      deleted += run("DELETE FROM safety_events WHERE created_at < ?", before(RETENTION_DAYS.safetyEvents));
      deleted += run(
        "DELETE FROM takedown_reports WHERE status != 'open' AND updated_at < ?",
        before(RETENTION_DAYS.closedTakedownReports)
      );
      for (const { id } of downloads) deleted += run("UPDATE export_jobs SET artifact_storage_key = NULL WHERE id = ?", String(id));
      for (const { id } of archives) deleted += run("UPDATE batch_jobs SET artifact_storage_key = NULL WHERE id = ?", String(id));
      run("UPDATE safety_events SET ip_hash = '' WHERE ip_hash != '' AND created_at < ?", ipHash);
      run("UPDATE takedown_reports SET ip_hash = '' WHERE ip_hash != '' AND created_at < ?", ipHash);
    });
    for (const { k } of [...downloads, ...archives]) this.store.delete(String(k));
    return { deleted };
  }

  /** Deletes uploaded images that were never published, for example because the member left the form. */
  public async purgeUnusedImages(now = new Date()): Promise<{ removed: number }> {
    const unused = this.all(
      `DELETE FROM media_uploads WHERE created_at < ?
          AND url NOT IN (SELECT avatar_url FROM users UNION SELECT cover_image_url FROM community_submissions
                          UNION SELECT cover_image_url FROM community_posts UNION SELECT photo_url FROM community_makes)
       RETURNING url`,
      new Date(now.getTime() - UNUSED_IMAGE_DAYS * DAY_MS).toISOString()
    );
    for (const { url } of unused) await this.removeImage(String(url));
    return { removed: unused.length };
  }

  /** Every file a record mentions, for tidying up the external storage. */
  public storedFiles(): { keys: Set<string>; since: string } {
    const keys = [
      ...this.all("SELECT storage_key AS k FROM assets"),
      ...this.all("SELECT artifact_storage_key AS k FROM export_jobs"),
      ...this.all("SELECT artifact_storage_key AS k FROM batch_jobs"),
    ].flatMap((r) => (r.k ? [String(r.k)] : []));
    const images = this.all(
      `SELECT url FROM media_uploads UNION SELECT avatar_url FROM users UNION SELECT cover_image_url FROM community_submissions
       UNION SELECT cover_image_url FROM community_posts UNION SELECT photo_url FROM community_makes`
    ).flatMap(({ url }) => {
      const local = LOCAL_MEDIA_RX.exec(String(url));
      return local ? [`public-media/${local[1]}`] : [];
    });
    return { keys: new Set([...keys, ...images]), since: String(this.all("SELECT MIN(applied_at) AS t FROM _migrations")[0]!.t) };
  }

  private async purgeAccount(userId: string): Promise<void> {
    this.identity.assertNotLastUsableAdmin(userId);
    const user = this.db.db.prepare("SELECT email, pending_email FROM users WHERE id = ?").get(userId) as {
      email: string;
      pending_email: string | null;
    };

    const storageKeys = [
      ...this.all("SELECT storage_key AS k FROM assets WHERE owner_id = ?", userId),
      ...this.all("SELECT artifact_storage_key AS k FROM export_jobs WHERE owner_id = ?", userId),
      ...this.all("SELECT artifact_storage_key AS k FROM batch_jobs WHERE owner_id = ?", userId),
    ].flatMap((r) => (r.k ? [String(r.k)] : []));
    const images = this.imageUrlsOf(userId);

    this.db.transaction(() => {
      const run = (sql: string, ...args: string[]) => this.db.db.prepare(sql).run(...args);
      const likedPosts = this.all("SELECT DISTINCT post_id AS id FROM community_reactions WHERE user_id = ?", userId);
      const likedCollections = this.all("SELECT collection_id AS id FROM user_collection_likes WHERE user_id = ?", userId);

      // Bookmarks that would point into the void. Other members' own print reports stay: they wrote them.
      const gone = `(SELECT id FROM community_posts WHERE author_id = ?1 UNION SELECT id FROM user_collections WHERE owner_id = ?1)`;
      run(`DELETE FROM saved_items WHERE item_type != 'catalog_model' AND target_id IN ${gone}`, userId);
      run(`DELETE FROM user_collection_items WHERE item_type = 'community_post' AND target_id IN ${gone}`, userId);

      // Team records keep the decision, not the person
      const decided = this.db.db
        .prepare(
          `SELECT EXISTS (SELECT 1 FROM moderation_decisions WHERE actor_id = ?1)
               OR EXISTS (SELECT 1 FROM community_restrictions WHERE issued_by = ?1)
               OR EXISTS (SELECT 1 FROM moderation_appeals WHERE original_decider_id = ?1) AS yes`
        )
        .get(userId) as { yes: number };
      if (decided.yes) {
        this.ensureDeletedUser();
        run("UPDATE moderation_decisions SET actor_id = ? WHERE actor_id = ?", DELETED_USER_ID, userId);
        run("UPDATE community_restrictions SET issued_by = ? WHERE issued_by = ?", DELETED_USER_ID, userId);
        run("UPDATE moderation_appeals SET original_decider_id = ? WHERE original_decider_id = ?", DELETED_USER_ID, userId);
      }
      for (const [table, column] of [
        ["reference_standards", "created_by"],
        ["public_catalog_entries", "published_by"],
        ["moderation_cases", "assigned_to"],
        ["moderation_appeals", "decided_by"],
        ["support_tickets", "assigned_to"],
        ["platform_settings", "updated_by"],
        ["translations_overrides", "updated_by"],
        ["audit_logs", "actor_id"],
      ] as const) {
        run(`UPDATE ${table} SET ${column} = NULL WHERE ${column} = ?`, userId);
      }
      run(
        `UPDATE moderation_cases SET subject_author_id = NULL,
                case_state = CASE WHEN case_state = 'decided' THEN case_state ELSE 'closed' END WHERE subject_author_id = ?`,
        userId
      );
      for (const [table, column] of [
        ["support_tickets", "messages_json"],
        ["support_tickets", "internal_notes_json"],
        ["community_submissions", "snapshot_json"],
        ["community_posts", "snapshot_json"],
        ["project_shares", "allowed_recipient_ids_json"],
        ["audit_logs", "metadata_json"],
        ["audit_logs", "resource_id"],
      ] as const) {
        run(`UPDATE ${table} SET ${column} = replace(${column}, ?1, ?2) WHERE instr(${column}, ?1) > 0`, userId, DELETED_USER_ID);
      }
      run("DELETE FROM domain_events WHERE aggregate_id = ?1 OR instr(payload_json, ?1) > 0", userId);
      run("DELETE FROM notifications WHERE instr(COALESCE(link, ''), ?) > 0", userId);
      run("DELETE FROM email_outbox WHERE recipient_email IN (?, ?)", user.email, user.pending_email ?? user.email);
      run("DELETE FROM users WHERE id = ?", userId);

      for (const { id } of likedPosts) {
        run(
          "UPDATE community_posts SET likes_count = (SELECT COUNT(*) FROM community_reactions WHERE post_id = ?1 AND reaction = 'like') WHERE id = ?1",
          String(id)
        );
      }
      for (const { id } of likedCollections) {
        run(
          "UPDATE user_collections SET likes_count = (SELECT COUNT(*) FROM user_collection_likes WHERE collection_id = ?1) WHERE id = ?1",
          String(id)
        );
      }
    });

    // Files last: if one fails, the account is gone anyway and nothing points to the file any more
    for (const key of storageKeys) this.store.delete(key);
    for (const url of images) await this.removeImage(url);
  }

  /** Deletes the file behind an uploaded image, whether it is stored here or at the external provider. */
  public async removeImage(url: string): Promise<void> {
    const local = LOCAL_MEDIA_RX.exec(url);
    if (local) this.store.delete(`public-media/${local[1]}`);
    else await this.deleteExternalImage?.(url).catch((err) => console.error("[privacy] Externes Bild nicht gelöscht:", err));
  }

  /** Images the member uploaded, skipping any that other members' content refers to. */
  private imageUrlsOf(userId: string): string[] {
    return this.all(
      `WITH mine(url) AS (
         SELECT url FROM media_uploads WHERE owner_id = ?1
         UNION SELECT avatar_url FROM users WHERE id = ?1
         UNION SELECT cover_image_url FROM community_submissions WHERE author_id = ?1
         UNION SELECT cover_image_url FROM community_posts WHERE author_id = ?1
         UNION SELECT photo_url FROM community_makes WHERE author_id = ?1
       )
       SELECT url FROM mine WHERE url != ''
         AND url NOT IN (SELECT url FROM media_uploads WHERE owner_id != ?1)
         AND url NOT IN (SELECT avatar_url FROM users WHERE id != ?1)
         AND url NOT IN (SELECT cover_image_url FROM community_submissions WHERE author_id != ?1)
         AND url NOT IN (SELECT cover_image_url FROM community_posts WHERE author_id != ?1)
         AND url NOT IN (SELECT photo_url FROM community_makes WHERE author_id != ?1)`,
      userId
    ).map((r) => String(r.url));
  }

  private ensureDeletedUser(): void {
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT OR IGNORE INTO users (id, email, display_name, password_hash, role, account_state, created_at, updated_at)
         VALUES (?, 'deleted-user@invalid', 'Gelöschtes Mitglied', '', 'user', 'suspended', ?, ?)`
      )
      .run(DELETED_USER_ID, now, now);
  }

  private all(sql: string, ...args: string[]): Row[] {
    return this.db.db.prepare(sql).all(...args) as Row[];
  }
}
