import type { AccountLifecycleService } from "./account-lifecycle.js";
import type { ForgeDatabase } from "./db.js";
import type { AuthActor, PolicyService } from "./policy.js";
import type { AuditService } from "./services-platform.js";
import type { ObjectStore } from "./storage.js";

type Row = Record<string, unknown>;

/** What disappears together with a project. The confirmation dialog shows exactly this. */
export interface ProjectDeletionPreview {
  title: string;
  revisions: number;
  downloads: number;
  activeShares: number;
  /** Uploaded files that no other project uses */
  files: string[];
  /** Community posts and submissions made from this project */
  communityPosts: string[];
}

export interface OwnFile {
  id: string;
  filename: string;
  mediaType: string;
  byteSize: number;
  createdAt: string;
  /** Projects that use the file in any version, including older ones */
  usedBy: Array<{ id: string; title: string }>;
}

const UUID_RX = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

function httpError(message: string, statusCode: number): Error {
  return Object.assign(new Error(message), { statusCode });
}

/** Permanent deletion of single projects and uploaded files by their owner (Art. 17 GDPR). */
export class ContentDeletionService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly store: ObjectStore,
    private readonly accounts: AccountLifecycleService,
    private readonly audit: AuditService
  ) {}

  public previewProject(actor: AuthActor, projectId: string): ProjectDeletionPreview {
    const project = this.ownProject(actor, projectId);
    const count = (sql: string) => Number(this.all(sql, projectId)[0]!.n);
    return {
      title: String(project.title),
      revisions: count("SELECT COUNT(*) AS n FROM project_revisions WHERE project_id = ?"),
      downloads:
        count("SELECT COUNT(*) AS n FROM export_jobs WHERE project_id = ? AND artifact_storage_key IS NOT NULL") +
        count("SELECT COUNT(*) AS n FROM batch_jobs WHERE project_id = ? AND artifact_storage_key IS NOT NULL"),
      activeShares: this.all(
        "SELECT id FROM project_shares WHERE project_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)",
        projectId,
        new Date().toISOString()
      ).length,
      files: this.filesOnlyUsedBy(actor.userId!, projectId).map((f) => String(f.original_filename)),
      communityPosts: this.all("SELECT title FROM community_submissions WHERE project_id = ? ORDER BY created_at", projectId).map((r) =>
        String(r.title)
      ),
    };
  }

  public async deleteProject(actor: AuthActor, projectId: string): Promise<{ deleted: true }> {
    this.ownProject(actor, projectId);
    const storageKeys: string[] = [];
    let images: string[] = [];

    this.db.transaction(() => {
      const run = (sql: string, ...args: string[]) => this.db.db.prepare(sql).run(...args);
      const submissions = this.all("SELECT id, cover_image_url FROM community_submissions WHERE project_id = ?", projectId);
      const posts = this.all(
        "SELECT id, cover_image_url FROM community_posts WHERE submission_id IN (SELECT id FROM community_submissions WHERE project_id = ?)",
        projectId
      );
      const files = this.filesOnlyUsedBy(actor.userId!, projectId);
      for (const row of [
        ...files.map((f) => f.storage_key),
        ...this.all("SELECT artifact_storage_key AS k FROM export_jobs WHERE project_id = ?", projectId).map((r) => r.k),
        ...this.all("SELECT artifact_storage_key AS k FROM batch_jobs WHERE project_id = ?", projectId).map((r) => r.k),
      ]) {
        if (row) storageKeys.push(String(row));
      }

      for (const { id } of posts) {
        const postId = String(id);
        // Bookmarks would point into the void. Print reports by other members stay: they wrote them.
        run("DELETE FROM saved_items WHERE item_type = 'community_post' AND target_id = ?", postId);
        run("DELETE FROM user_collection_items WHERE item_type = 'community_post' AND target_id = ?", postId);
        run("DELETE FROM community_posts WHERE id = ?", postId);
      }
      const now = new Date().toISOString();
      for (const id of [projectId, ...[...submissions, ...posts].map((r) => String(r.id))]) {
        run("UPDATE moderation_cases SET case_state = 'closed', updated_at = ? WHERE target_id = ? AND case_state != 'decided'", now, id);
        run("DELETE FROM notifications WHERE instr(COALESCE(link, ''), ?) > 0", id);
        run("DELETE FROM domain_events WHERE aggregate_id = ?1 OR instr(payload_json, ?1) > 0", id);
      }
      run(
        "UPDATE support_tickets SET project_share_id = NULL WHERE project_share_id IN (SELECT id FROM project_shares WHERE project_id = ?)",
        projectId
      );
      // Versions, shares, exports, series, fit tests and submissions follow through their foreign keys
      run("DELETE FROM projects WHERE id = ?", projectId);
      for (const file of files) run("DELETE FROM assets WHERE id = ?", String(file.id));

      images = [...new Set([...submissions, ...posts].map((r) => String(r.cover_image_url || "")))].filter((url) =>
        this.releaseImage(actor.userId!, url)
      );
      this.audit.record(actor, {
        action: "project.deleted",
        resourceType: "project",
        resourceId: projectId,
        summary: "Projekt endgültig gelöscht",
      });
    });

    // Files last: if one fails, nothing points to it any more
    for (const key of storageKeys) this.store.delete(key);
    for (const url of images) await this.accounts.removeImage(url);
    return { deleted: true };
  }

  public listFiles(actor: AuthActor): OwnFile[] {
    this.policy.assert(actor, "library.manage.own");
    const users = this.projectsByFile(actor.userId!);
    return this.all("SELECT * FROM assets WHERE owner_id = ? ORDER BY created_at DESC", actor.userId!).map((f) => ({
      id: String(f.id),
      filename: String(f.original_filename),
      mediaType: String(f.media_type),
      byteSize: Number(f.byte_size),
      createdAt: String(f.created_at),
      usedBy: users.get(String(f.id)) ?? [],
    }));
  }

  public deleteFile(actor: AuthActor, assetId: string): { deleted: true } {
    this.policy.assert(actor, "library.manage.own");
    const file = this.all("SELECT storage_key FROM assets WHERE id = ? AND owner_id = ?", assetId, actor.userId!)[0];
    if (!file) throw httpError("CORE.ASSET_NOT_FOUND: Diese Datei gibt es nicht mehr.", 404);
    const usedBy = this.projectsByFile(actor.userId!).get(assetId) ?? [];
    if (usedBy.length > 0) {
      const names = usedBy.map((p) => `„${p.title}“`).join(", ");
      throw httpError(`CORE.ASSET_IN_USE: Die Datei steckt noch in ${names}. Lösche zuerst das Projekt.`, 409);
    }
    this.db.transaction(() => {
      this.forgetFileReferences(assetId);
      this.db.db.prepare("DELETE FROM assets WHERE id = ?").run(assetId);
      this.audit.record(actor, { action: "asset.deleted", resourceType: "asset", resourceId: assetId, summary: "Datei endgültig gelöscht" });
    });
    this.store.delete(String(file.storage_key));
    return { deleted: true };
  }

  /** Only the owner may delete, whatever role or share link someone else has. Others learn nothing about the project. */
  private ownProject(actor: AuthActor, projectId: string): Row {
    this.policy.assert(actor, "project.write.own");
    const row = this.all("SELECT title FROM projects WHERE id = ? AND owner_id = ?", projectId, actor.userId!)[0];
    if (!row) throw httpError("CORE.PROJECT_NOT_FOUND: Dieses Projekt gibt es nicht mehr.", 404);
    return row;
  }

  /**
   * Which projects use which file. Own projects only: a remix can carry the ID along, but its owner has no right to
   * the file. Reads every version once, however many files there are.
   */
  private projectsByFile(ownerId: string): Map<string, Array<{ id: string; title: string }>> {
    const users = new Map<string, Array<{ id: string; title: string }>>();
    const revisions = this.db.db
      .prepare(
        `SELECT p.id, p.title, r.asset_refs_json || r.parameters_json AS text
         FROM projects p JOIN project_revisions r ON r.project_id = p.id WHERE p.owner_id = ? ORDER BY p.title, p.id`
      )
      .iterate(ownerId) as Iterable<Row>;
    for (const r of revisions) {
      for (const [fileId] of String(r.text).matchAll(UUID_RX)) {
        const list = users.get(fileId) ?? [];
        if (list[list.length - 1]?.id !== r.id) list.push({ id: String(r.id), title: String(r.title) });
        users.set(fileId, list);
      }
    }
    return users;
  }

  private filesOnlyUsedBy(ownerId: string, projectId: string): Row[] {
    const byFile = this.projectsByFile(ownerId);
    return this.all("SELECT id, storage_key, original_filename FROM assets WHERE owner_id = ?", ownerId).filter((file) => {
      const users = byFile.get(String(file.id)) ?? [];
      return users.length === 1 && users[0]!.id === projectId && this.recordsMentioning(String(file.id), projectId).length === 0;
    });
  }

  /** Measurements, fit tests and journal entries that name the file as a photo, except those that go with the project. */
  private recordsMentioning(assetId: string, exceptProjectId = ""): Array<{ table: string; key: string; column: string; row: Row }> {
    return (
      [
        ["reference_object_revisions", "revision_id", "evidence_asset_ids_json", ""],
        ["fit_tests", "id", "photo_asset_ids_json", " AND project_id != ?2"],
        ["print_journal", "id", "photo_asset_ids_json", ""],
      ] as const
    ).flatMap(([table, key, column, filter]) =>
      this.all(
        `SELECT ${key} AS id, ${column} AS ids FROM ${table} WHERE instr(${column}, ?1) > 0${filter}`,
        ...(filter ? [assetId, exceptProjectId] : [assetId])
      ).map((row) => ({ table, key, column, row }))
    );
  }

  private forgetFileReferences(assetId: string): void {
    for (const { table, key, column, row } of this.recordsMentioning(assetId)) {
      const ids = (JSON.parse(String(row.ids)) as string[]).filter((id) => id !== assetId);
      this.db.db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${key} = ?`).run(JSON.stringify(ids), String(row.id));
    }
  }

  /** Deletes an uploaded image that its owner has replaced or taken down, unless it is still shown elsewhere. */
  public async discardImage(ownerId: string, url: string): Promise<void> {
    if (this.releaseImage(ownerId, url)) await this.accounts.removeImage(url);
  }

  /** Gives up an uploaded photo unless it is still shown elsewhere. Returns whether its file may be deleted. */
  private releaseImage(ownerId: string, url: string): boolean {
    if (!url) return false;
    const mine = this.all("SELECT url FROM media_uploads WHERE url = ? AND owner_id = ?", url, ownerId).length > 0;
    const shown = this.all(
      `SELECT 1 FROM users WHERE avatar_url = ?1
       UNION ALL SELECT 1 FROM community_submissions WHERE cover_image_url = ?1
       UNION ALL SELECT 1 FROM community_posts WHERE cover_image_url = ?1
       UNION ALL SELECT 1 FROM community_makes WHERE photo_url = ?1`,
      url
    );
    if (!mine || shown.length > 0) return false;
    this.db.db.prepare("DELETE FROM media_uploads WHERE url = ?").run(url);
    return true;
  }

  private all(sql: string, ...args: string[]): Row[] {
    return this.db.db.prepare(sql).all(...args) as Row[];
  }
}
