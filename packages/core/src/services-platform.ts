import { randomUUID } from "node:crypto";
import type {
  AccountState,
  LocaleCode,
  ModerationCaseState,
  PublicationState,
  ReferenceStandardEntry,
  RestrictionScope,
  StoredRole,
  SubmissionState,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  computeInputDigest,
  validateReferenceStandardEntry,
} from "@funkonext/contracts";
import type { ForgeDatabase } from "./db.js";
import type { IdentityService } from "./identity.js";
import type { AuthActor, PolicyService } from "./policy.js";
import type { ModuleRegistry } from "./registry.js";
import type { ProjectService, ReferenceObjectService } from "./services-workspace.js";
import type { ObjectStore } from "./storage.js";
import { sha256Hex } from "./storage.js";

function emitEvent(db: ForgeDatabase, eventType: string, aggregateId: string, payload: Record<string, unknown>) {
  db.db
    .prepare(
      `INSERT INTO domain_events (event_id, event_type, contract_version, aggregate_id, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(randomUUID(), eventType, CORE_CONTRACT_VERSION, aggregateId, JSON.stringify(payload), new Date().toISOString());
}

export class AuditService {
  constructor(private readonly db: ForgeDatabase, private readonly policy: PolicyService) {}

  public record(
    actor: AuthActor,
    input: { action: string; resourceType: string; resourceId: string; caseId?: string | null; summary: string; metadata?: Record<string, unknown> }
  ) {
    const id = randomUUID();
    this.db.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_id, actor_role, action, resource_type, resource_id, case_id, summary, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        actor.userId,
        actor.role,
        input.action,
        input.resourceType,
        input.resourceId,
        input.caseId ?? null,
        input.summary,
        JSON.stringify(input.metadata ?? {}),
        new Date().toISOString()
      );
    return id;
  }

  public query(
    actor: AuthActor,
    filters: { action?: string; resourceType?: string; caseId?: string; limit?: number } = {}
  ) {
    const isAdmin = this.policy.authorize(actor, "audit.read.all").allowed;
    if (!isAdmin) {
      this.policy.assert(actor, "audit.read.moderation");
    }
    const rows = this.db.db
      .prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?")
      .all(Math.min(filters.limit ?? 100, 500)) as Array<Record<string, unknown>>;

    return rows.filter((r) => {
      if (!isAdmin && !String(r.action).startsWith("moderation.") && !String(r.action).startsWith("appeal.")) {
        return false;
      }
      if (filters.action && r.action !== filters.action) return false;
      if (filters.resourceType && r.resource_type !== filters.resourceType) return false;
      if (filters.caseId && r.case_id !== filters.caseId) return false;
      return true;
    });
  }
}

export class NotificationService {
  constructor(private readonly db: ForgeDatabase, private readonly policy: PolicyService) {}

  public notify(userId: string, input: { kind: string; title: string; body: string; link?: string | null }) {
    const id = randomUUID();
    this.db.db
      .prepare(
        `INSERT INTO notifications (id, user_id, kind, title, body, link, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, userId, input.kind, input.title, input.body, input.link ?? null, new Date().toISOString());
    return id;
  }

  public listOwn(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    return this.db.db
      .prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100")
      .all(actor.userId!);
  }

  public markRead(actor: AuthActor, notificationId: string) {
    this.policy.assert(actor, "account.manage.own");
    this.db.db
      .prepare("UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?")
      .run(new Date().toISOString(), notificationId, actor.userId!);
    return { ok: true };
  }
}

export class CatalogService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly audit: AuditService
  ) {}

  public registerStandard(actor: AuthActor, entry: Omit<ReferenceStandardEntry, "revisionId" | "createdAt">) {
    this.policy.assert(actor, "standards.manage");
    const revisionId = `std-rev-${randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const full: ReferenceStandardEntry = { ...entry, revisionId, createdAt: now };
    const check = validateReferenceStandardEntry(full);
    if (!check.valid) throw new Error("CORE.STANDARD_INVALID: " + JSON.stringify(check.issues));

    this.db.db
      .prepare(
        `INSERT INTO reference_standards (revision_id, stable_id, source_kind, source_verification_status, title, edition_or_version, source_url_or_proof, scope, parameters_json, units, rights_note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        full.revisionId,
        full.stableId,
        full.sourceKind,
        full.sourceVerificationStatus,
        full.title,
        full.editionOrVersion,
        full.sourceUrlOrProof,
        full.scope,
        JSON.stringify(full.parameters),
        full.units,
        full.rightsNote,
        actor.userId,
        now
      );

    this.audit.record(actor, {
      action: "admin.standard.create",
      resourceType: "reference_standard",
      resourceId: revisionId,
      summary: `Referenzregister-Eintrag ${full.stableId} (${full.sourceKind}) angelegt`,
    });

    return full;
  }

  public listStandards() {
    const rows = this.db.db
      .prepare("SELECT * FROM reference_standards ORDER BY stable_id, created_at DESC")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      stableId: String(r.stable_id),
      revisionId: String(r.revision_id),
      sourceKind: String(r.source_kind),
      sourceVerificationStatus: String(r.source_verification_status),
      title: String(r.title),
      editionOrVersion: String(r.edition_or_version),
      sourceUrlOrProof: String(r.source_url_or_proof),
      scope: String(r.scope),
      parameters: JSON.parse(String(r.parameters_json)),
      units: "mm",
      rightsNote: String(r.rights_note),
      createdAt: String(r.created_at),
    }));
  }

  /**
   * Public guest projection: ONLY explicitly published public fields (NO editable parameters, NO meshes, NO private IDs! Section 15, F02).
   */
  public listPublicCollections() {
    const rows = this.db.db
      .prepare(
        `SELECT slug, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, license, published_at
         FROM public_catalog_entries WHERE status = 'published' ORDER BY sort_order ASC, published_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      slug: String(r.slug),
      title: String(r.title),
      summary: String(r.summary),
      useCase: String(r.use_case),
      category: String(r.category),
      approximateDimensionsMm: String(r.approximate_dimensions_mm),
      previewSvg: String(r.preview_svg),
      license: String(r.license),
      publishedAt: r.published_at ? String(r.published_at) : null,
    }));
  }

  public getPublicCollectionDetail(slug: string) {
    const r = this.db.db
      .prepare(
        `SELECT slug, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, license, published_at
         FROM public_catalog_entries WHERE slug = ? AND status = 'published'`
      )
      .get(slug) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      slug: String(r.slug),
      title: String(r.title),
      summary: String(r.summary),
      useCase: String(r.use_case),
      category: String(r.category),
      approximateDimensionsMm: String(r.approximate_dimensions_mm),
      previewSvg: String(r.preview_svg),
      license: String(r.license),
      publishedAt: r.published_at ? String(r.published_at) : null,
    };
  }

  /**
   * Returns the published recipe snapshot for the stateless public collection customizer (guests + members).
   * Strictly limited to status='published' catalog entries; never touches private projects or user data.
   */
  public getPublishedRecipeForPublicCustomizer(slug: string) {
    const row = this.db.db
      .prepare("SELECT slug, title, module_id, module_version, recipe_snapshot_json FROM public_catalog_entries WHERE slug = ? AND status = 'published'")
      .get(slug) as Record<string, unknown> | undefined;
    if (!row) return null;
    const recipe = JSON.parse(String(row.recipe_snapshot_json)) as { parameters: Record<string, unknown> };
    return {
      slug: String(row.slug),
      title: String(row.title),
      moduleId: String(row.module_id),
      moduleVersion: String(row.module_version),
      parameters: recipe.parameters,
    };
  }

  /**
   * Copies a published public catalog entry as a private project for an authenticated active user (F04).
   */
  public copyPublicTemplateForMember(actor: AuthActor, slug: string, projects: ProjectService) {
    this.policy.assert(actor, "project.write.own");
    const row = this.db.db
      .prepare("SELECT * FROM public_catalog_entries WHERE slug = ? AND status = 'published'")
      .get(slug) as Record<string, unknown> | undefined;
    if (!row) {
      const err = new Error("CORE.TEMPLATE_WITHDRAWN: Diese Vorlage ist nicht mehr verfügbar oder wurde zurückgezogen.");
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    const recipe = JSON.parse(String(row.recipe_snapshot_json)) as { parameters: Record<string, unknown> };
    return projects.create(actor, {
      title: `${String(row.title)} (Kopie)`,
      moduleId: String(row.module_id),
      moduleVersion: String(row.module_version),
      parameters: recipe.parameters,
      sourceOrigin: {
        publicCatalogSlug: slug,
        templateId: String(row.template_id),
        templateRevisionId: String(row.template_revision_id),
      },
    });
  }

  /**
   * Separate admin-only publication of a public catalog preview (Section 19 & 21, F38).
   */
  public publishPublicCatalogEntry(
    actor: AuthActor,
    input: {
      slug: string;
      templateId: string;
      moduleId: string;
      moduleVersion: string;
      title: string;
      summary: string;
      useCase: string;
      category: string;
      approximateDimensionsMm: string;
      previewSvg: string;
      parameters: Record<string, unknown>;
      license: string;
      status?: "draft" | "published" | "withdrawn";
    }
  ) {
    this.policy.assert(actor, "catalog.publish.public");
    const now = new Date().toISOString();
    const status = input.status ?? "published";
    const templateRevisionId = `tpl-rev-${randomUUID().slice(0, 10)}`;
    this.db.db
      .prepare(
        `INSERT INTO public_catalog_entries (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, published_by, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           template_revision_id = excluded.template_revision_id,
           title = excluded.title, summary = excluded.summary, use_case = excluded.use_case,
           category = excluded.category, approximate_dimensions_mm = excluded.approximate_dimensions_mm,
           preview_svg = excluded.preview_svg, recipe_snapshot_json = excluded.recipe_snapshot_json,
           license = excluded.license, status = excluded.status,
           published_by = excluded.published_by, published_at = excluded.published_at, updated_at = excluded.updated_at`
      )
      .run(
        input.slug,
        input.templateId,
        templateRevisionId,
        input.moduleId,
        input.moduleVersion,
        input.title,
        input.summary,
        input.useCase,
        input.category,
        input.approximateDimensionsMm,
        input.previewSvg,
        JSON.stringify({ parameters: input.parameters }),
        input.license,
        status,
        actor.userId,
        status === "published" ? now : null,
        now,
        now
      );

    this.audit.record(actor, {
      action: "admin.catalog.publish_public",
      resourceType: "public_catalog_entry",
      resourceId: input.slug,
      summary: `Öffentliche Kollektionsvorschau '${input.slug}' -> ${status}`,
    });

    return { slug: input.slug, status, templateRevisionId };
  }
}

export class CommunityService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly projects: ProjectService,
    private readonly refObjects: ReferenceObjectService,
    private readonly store: ObjectStore
  ) {}

  /**
   * Submits an immutable publication revision snapshot to moderation (Section 19, F30, F31, F47).
   * Private reference objects are scrubbed into privacy-safe snapshots (no private photos, notes, or original IDs).
   */
  public submitProject(
    actor: AuthActor,
    input: {
      projectId: string;
      revisionId?: string;
      submissionKind?: "model_recipe" | "make_photo";
      title: string;
      description: string;
      category: string;
      tags?: string[];
      license: string;
      coverImageUrl?: string;
    }
  ) {
    this.policy.assert(actor, "submission.create.own", { restrictionScope: "community_submit" });
    const proj = this.projects.getProject(actor, input.projectId);
    if (proj.ownerId !== actor.userId) {
      throw new Error("CORE.FORBIDDEN_OWNERSHIP: Nur eigene Projekte dürfen eingereicht werden.");
    }
    const sourceRevId = input.revisionId || proj.currentRevisionId;
    const rev = this.projects.getRevisionRow(sourceRevId);

    // Freeze asset hashes + verify bytes still match SHA-256 (F31)
    const frozenAssets: Array<{ snapshotAssetId: string; sha256: string; mediaType: string }> = [];
    for (const ref of rev.assetRefs) {
      const aRow = this.db.db
        .prepare("SELECT storage_key, sha256, media_type FROM assets WHERE id = ?")
        .get(ref.assetId) as { storage_key: string; sha256: string; media_type: string } | undefined;
      const bytes = aRow ? this.store.get(aRow.storage_key) : null;
      if (!aRow || !bytes || sha256Hex(bytes) !== ref.sha256) {
        throw new Error(`CORE.SUBMISSION_ASSET_INTEGRITY: Asset ${ref.assetId} fehlt oder wurde verändert.`);
      }
      frozenAssets.push({
        snapshotAssetId: `pub-asset-${randomUUID().slice(0, 12)}`,
        sha256: ref.sha256,
        mediaType: aRow.media_type,
      });
    }

    // F47 & Spare-Parts Section 17: Scrub private ReferenceObjects into publishable measurement-only snapshots
    // AND remap referenceObjectRevisionId references inside parameters to snapshotId (never leak private IDs!).
    const refIdToSnapshotId = new Map<string, string>();
    const publishableReferenceSnapshots: Array<NonNullable<ReturnType<ReferenceObjectService["buildPublishableSnapshot"]>>> = [];
    for (const revId of rev.referenceObjectRevisionIds) {
      const snap = this.refObjects.buildPublishableSnapshot(revId);
      if (snap) {
        refIdToSnapshotId.set(revId, snap.snapshotId);
        publishableReferenceSnapshots.push(snap);
      }
    }

    const remapIds = (val: unknown, map: Map<string, string>): unknown => {
      if (typeof val === "string") return map.get(val) ?? val;
      if (Array.isArray(val)) return val.map((x) => remapIds(x, map));
      if (val && typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) out[k] = remapIds(v, map);
        return out;
      }
      return val;
    };
    const scrubbedParameters = remapIds(rev.parameters, refIdToSnapshotId) as Record<string, unknown>;

    const publicationRevisionId = `pub-rev-${randomUUID().slice(0, 12)}`;
    const snapshot = {
      publicationRevisionId,
      moduleId: rev.moduleId,
      moduleVersion: rev.moduleVersion,
      schemaVersion: rev.schemaVersion,
      units: rev.units,
      coordinateSystem: rev.coordinateSystem,
      parameters: scrubbedParameters,
      frozenAssets,
      referenceObjectSnapshots: publishableReferenceSnapshots,
      // Explicitly NO private owner email, NO private ref-object description/photos/original ID!
    };
    const snapshotDigest = computeInputDigest(snapshot);

    const rawCover = (input.coverImageUrl || "").trim();
    const safeCoverImageUrl =
      rawCover && (rawCover.startsWith("https://res.cloudinary.com/") || rawCover.startsWith("/api/v1/media/public/"))
        ? rawCover
        : "";

    const submissionId = randomUUID();
    const caseId = randomUUID();
    const now = new Date().toISOString();

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO community_submissions (id, author_id, project_id, source_revision_id, publication_revision_id, submission_kind, title, description, category, tags_json, license, cover_image_url, snapshot_json, snapshot_digest, submission_state, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?)`
        )
        .run(
          submissionId,
          actor.userId!,
          input.projectId,
          sourceRevId,
          publicationRevisionId,
          input.submissionKind ?? "model_recipe",
          input.title.trim(),
          input.description.trim(),
          input.category,
          JSON.stringify(input.tags ?? []),
          input.license,
          safeCoverImageUrl,
          JSON.stringify(snapshot),
          snapshotDigest,
          now,
          now
        );

      this.db.db
        .prepare(
          `INSERT INTO moderation_cases (id, case_type, target_id, subject_author_id, module_id, language, category, priority, case_state, created_at, updated_at)
           VALUES (?, 'submission', ?, ?, ?, 'de', ?, 'normal', 'open', ?, ?)`
        )
        .run(caseId, submissionId, actor.userId!, rev.moduleId, input.category, now, now);
    });

    return { submissionId, caseId, publicationRevisionId, snapshotDigest, submissionState: "submitted" as SubmissionState };
  }

  public withdrawSubmission(actor: AuthActor, submissionId: string) {
    const row = this.db.db
      .prepare("SELECT author_id, submission_state FROM community_submissions WHERE id = ?")
      .get(submissionId) as { author_id: string; submission_state: SubmissionState } | undefined;
    if (!row) throw new Error("CORE.SUBMISSION_NOT_FOUND");
    if (row.author_id !== actor.userId) throw new Error("CORE.FORBIDDEN_OWNERSHIP");
    if (row.submission_state === "approved") {
      throw new Error("CORE.SUBMISSION_ALREADY_APPROVED: Verwende Rücknahme der Veröffentlichung.");
    }
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare("UPDATE community_submissions SET submission_state = 'withdrawn', version_counter = version_counter + 1, updated_at = ? WHERE id = ?")
        .run(now, submissionId);
      this.db.db
        .prepare("UPDATE moderation_cases SET case_state = 'closed', updated_at = ? WHERE target_id = ? AND case_type = 'submission'")
        .run(now, submissionId);
    });
    return { submissionState: "withdrawn" as SubmissionState };
  }

  public listOwnSubmissions(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    const rows = this.db.db
      .prepare(
        `SELECT s.*, p.title as project_title, p.module_id
         FROM community_submissions s LEFT JOIN projects p ON p.id = s.project_id
         WHERE s.author_id = ? ORDER BY s.created_at DESC LIMIT 100`
      )
      .all(actor.userId!) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      projectTitle: r.project_title ? String(r.project_title) : String(r.title),
      moduleId: r.module_id ? String(r.module_id) : "unknown",
      submissionKind: String(r.submission_kind),
      title: String(r.title),
      description: String(r.description),
      category: String(r.category),
      tags: JSON.parse(String(r.tags_json || "[]")),
      license: String(r.license),
      coverImageUrl: String(r.cover_image_url || ""),
      submissionState: String(r.submission_state) as SubmissionState,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  /**
   * Privacy-safe member profile view (only published community posts + public bio; NEVER private email or private projects).
   */
  public getMemberProfile(actor: AuthActor, targetUserId: string) {
    this.policy.assert(actor, "community.read");
    const u = this.db.db
      .prepare("SELECT id, display_name, role, profile_bio, avatar_url, created_at, account_state FROM users WHERE id = ?")
      .get(targetUserId) as Record<string, unknown> | undefined;
    if (!u || u.account_state === "suspended") {
      throw new Error("CORE.ACCOUNT_NOT_FOUND: Mitgliederprofil nicht gefunden.");
    }
    const posts = this.listPublishedPosts(actor).filter((p) => p.authorId === targetUserId);
    const totalLikes = posts.reduce((acc, p) => acc + p.likesCount, 0);
    const totalRemixes = posts.reduce((acc, p) => acc + p.remixesCount, 0);
    return {
      member: {
        id: String(u.id),
        displayName: String(u.display_name),
        role: String(u.role),
        bio: String(u.profile_bio || ""),
        avatarUrl: String(u.avatar_url || ""),
        createdAt: String(u.created_at),
      },
      stats: {
        publishedCount: posts.length,
        totalLikes,
        totalRemixes,
      },
      posts,
    };
  }

  public listPublishedPosts(actor: AuthActor) {
    this.policy.assert(actor, "community.read");
    const rows = this.db.db
      .prepare(
        `SELECT p.*, u.display_name as author_name
         FROM community_posts p JOIN users u ON u.id = p.author_id
         WHERE p.publication_state = 'published' ORDER BY p.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      submissionId: String(r.submission_id),
      authorId: String(r.author_id),
      authorName: String(r.author_name),
      moduleId: String(r.module_id),
      postKind: String(r.post_kind),
      title: String(r.title),
      description: String(r.description),
      category: String(r.category),
      tags: JSON.parse(String(r.tags_json)),
      license: String(r.license),
      coverImageUrl: String(r.cover_image_url || ""),
      snapshot: JSON.parse(String(r.snapshot_json)),
      snapshotDigest: String(r.snapshot_digest),
      publicationState: String(r.publication_state) as PublicationState,
      publicCatalogRecommended: Boolean(r.public_catalog_recommended),
      likesCount: Number(r.likes_count),
      remixesCount: Number(r.remixes_count),
      createdAt: String(r.created_at),
    }));
  }

  /**
   * Remixes a published community recipe into the member's own private workspace using ONLY the scrubbed public snapshots (F47).
   */
  public remixPost(actor: AuthActor, postId: string) {
    this.policy.assert(actor, "community.contribute");
    const post = this.db.db
      .prepare("SELECT * FROM community_posts WHERE id = ? AND publication_state = 'published'")
      .get(postId) as Record<string, unknown> | undefined;
    if (!post) throw new Error("CORE.POST_NOT_FOUND");
    if (post.post_kind !== "model_recipe") {
      throw new Error("CORE.REMIX_NOT_RECIPE: Nur Modell-Rezepte können geremixt werden.");
    }
    const snapshot = JSON.parse(String(post.snapshot_json)) as {
      moduleId: string;
      moduleVersion: string;
      parameters: Record<string, unknown>;
      referenceObjectSnapshots?: Array<{
        snapshotId: string;
        measurementSchemaId: string;
        measuredValues: Record<string, number>;
        measurementMethod: string;
        uncertaintyMm: number | null;
        sourceKind: "platform_defined" | "user_measured" | "manufacturer_documented" | "standard_documented";
      }>;
    };

    // Create new private ReferenceObject copies owned by the remixer from the scrubbed snapshot (F47, Abnahme #35)
    const newRefRevIds: string[] = [];
    const snapIdToNewRevId = new Map<string, string>();
    for (const refSnap of snapshot.referenceObjectSnapshots ?? []) {
      const createdRef = this.refObjects.create(actor, {
        name: `Remix-Referenz (${refSnap.measurementSchemaId})`,
        description: `Aus Community-Beitrag ${postId} übernommene Messwerte`,
        measurementSchemaId: refSnap.measurementSchemaId,
        measuredValues: refSnap.measuredValues,
        measurementMethod: refSnap.measurementMethod,
        uncertaintyMm: refSnap.uncertaintyMm,
        sourceKind: refSnap.sourceKind,
      });
      snapIdToNewRevId.set(refSnap.snapshotId, createdRef.revisionId);
      newRefRevIds.push(createdRef.revisionId);
    }

    const remapIds = (val: unknown): unknown => {
      if (typeof val === "string") return snapIdToNewRevId.get(val) ?? val;
      if (Array.isArray(val)) return val.map(remapIds);
      if (val && typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) out[k] = remapIds(v);
        return out;
      }
      return val;
    };
    const remappedParams = remapIds(snapshot.parameters) as Record<string, unknown>;

    const created = this.projects.create(actor, {
      title: `${String(post.title)} (Remix)`,
      moduleId: snapshot.moduleId,
      moduleVersion: snapshot.moduleVersion,
      parameters: remappedParams,
      referenceObjectRevisionIds: newRefRevIds,
      sourceOrigin: {
        remixedFromPostId: postId,
        sourceAuthorId: String(post.author_id),
        license: String(post.license),
      },
    });

    this.db.db.prepare("UPDATE community_posts SET remixes_count = remixes_count + 1 WHERE id = ?").run(postId);
    return { ...created, remixedRefRevisionIds: newRefRevIds };
  }

  public addComment(actor: AuthActor, postId: string, body: string) {
    this.policy.assert(actor, "community.comment", { restrictionScope: "community_comment" });
    const post = this.db.db
      .prepare("SELECT id FROM community_posts WHERE id = ? AND publication_state = 'published'")
      .get(postId);
    if (!post) throw new Error("CORE.POST_NOT_FOUND");
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.db
      .prepare("INSERT INTO community_comments (id, post_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, postId, actor.userId!, body.trim(), now);
    return { commentId: id, createdAt: now };
  }

  public toggleReaction(actor: AuthActor, postId: string, reaction = "like") {
    this.policy.assert(actor, "community.react");
    const existing = this.db.db
      .prepare("SELECT 1 FROM community_reactions WHERE post_id = ? AND user_id = ? AND reaction = ?")
      .get(postId, actor.userId!, reaction);
    let active: boolean;
    this.db.transaction(() => {
      if (existing) {
        this.db.db
          .prepare("DELETE FROM community_reactions WHERE post_id = ? AND user_id = ? AND reaction = ?")
          .run(postId, actor.userId!, reaction);
        active = false;
      } else {
        this.db.db
          .prepare("INSERT INTO community_reactions (post_id, user_id, reaction, created_at) VALUES (?, ?, ?, ?)")
          .run(postId, actor.userId!, reaction, new Date().toISOString());
        active = true;
      }
      const cnt = (
        this.db.db.prepare("SELECT COUNT(*) as cnt FROM community_reactions WHERE post_id = ?").get(postId) as { cnt: number }
      ).cnt;
      this.db.db.prepare("UPDATE community_posts SET likes_count = ? WHERE id = ?").run(cnt, postId);
    });
    return { active: active! };
  }

  public reportContent(actor: AuthActor, input: { targetType: "post" | "comment" | "profile"; targetId: string; reason: string; details?: string }) {
    this.policy.assert(actor, "community.report");
    const reportId = randomUUID();
    const now = new Date().toISOString();
    // Group multiple reports on the same target into one open moderation case (Section 20)
    const existingCase = this.db.db
      .prepare("SELECT id FROM moderation_cases WHERE case_type = 'report' AND target_id = ? AND case_state NOT IN ('decided','closed')")
      .get(input.targetId) as { id: string } | undefined;

    const caseId = existingCase?.id ?? randomUUID();
    let subjectAuthorId: string | null = null;
    if (input.targetType === "post") {
      const p = this.db.db.prepare("SELECT author_id FROM community_posts WHERE id = ?").get(input.targetId) as { author_id: string } | undefined;
      subjectAuthorId = p?.author_id ?? null;
    } else if (input.targetType === "comment") {
      const c = this.db.db.prepare("SELECT author_id FROM community_comments WHERE id = ?").get(input.targetId) as { author_id: string } | undefined;
      subjectAuthorId = c?.author_id ?? null;
    } else {
      subjectAuthorId = input.targetId;
    }

    this.db.transaction(() => {
      if (!existingCase) {
        this.db.db
          .prepare(
            `INSERT INTO moderation_cases (id, case_type, target_id, subject_author_id, category, priority, case_state, created_at, updated_at)
             VALUES (?, 'report', ?, ?, ?, 'normal', 'open', ?, ?)`
          )
          .run(caseId, input.targetId, subjectAuthorId, input.targetType, now, now);
      }
      this.db.db
        .prepare(
          `INSERT INTO community_reports (id, reporter_id, target_type, target_id, reason, details, case_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(reportId, actor.userId!, input.targetType, input.targetId, input.reason, input.details ?? "", caseId, now);
    });
    return { reportId, caseId };
  }
}

export class ModerationService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService
  ) {}

  public listQueue(actor: AuthActor, filters: { caseType?: string; state?: string; moduleId?: string } = {}) {
    this.policy.assert(actor, "moderation.access");
    const rows = this.db.db
      .prepare("SELECT * FROM moderation_cases ORDER BY created_at ASC")
      .all() as Array<Record<string, unknown>>;
    return rows.filter((r) => {
      if (filters.caseType && r.case_type !== filters.caseType) return false;
      if (filters.state && r.case_state !== filters.state) return false;
      if (filters.moduleId && r.module_id !== filters.moduleId) return false;
      return true;
    });
  }

  public claimCase(actor: AuthActor, caseId: string, leaseMinutes = 20) {
    this.policy.assert(actor, "submission.review");
    const row = this.db.db.prepare("SELECT * FROM moderation_cases WHERE id = ?").get(caseId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.CASE_NOT_FOUND");
    const now = new Date();
    if (row.assigned_to && row.assigned_to !== actor.userId && row.lock_expires_at && String(row.lock_expires_at) > now.toISOString()) {
      throw new Error("CORE.CASE_LOCKED: Fall ist aktuell durch eine andere Person in Bearbeitung.");
    }
    const lockUntil = new Date(now.getTime() + leaseMinutes * 60_000).toISOString();
    this.db.db
      .prepare("UPDATE moderation_cases SET assigned_to = ?, case_state = 'claimed', lock_expires_at = ?, updated_at = ? WHERE id = ?")
      .run(actor.userId!, lockUntil, now.toISOString(), caseId);
    return { caseId, assignedTo: actor.userId!, lockExpiresAt: lockUntil };
  }

  /**
   * Conflict-safe submission decision with self-moderation lock, withdrawal re-check, CAS version check,
   * and strictly separated internal/author/reporter communication (Section 20, F30–F35, F38).
   */
  public decideSubmission(
    actor: AuthActor,
    caseId: string,
    input: {
      expectedVersionCounter: number;
      action: "approve" | "request_changes" | "reject" | "escalate";
      authorMessage: string;
      internalNote?: string;
      recommendPublicCatalog?: boolean;
      ruleVersion?: string;
      checklist?: Record<string, boolean>;
    }
  ) {
    const cRow = this.db.db.prepare("SELECT * FROM moderation_cases WHERE id = ?").get(caseId) as Record<string, unknown> | undefined;
    if (!cRow || cRow.case_type !== "submission") throw new Error("CORE.CASE_NOT_FOUND");

    // Re-check rights immediately before effect (F07)
    this.policy.assert(actor, "submission.review", { moduleScope: cRow.module_id ? String(cRow.module_id) : undefined });

    const sub = this.db.db
      .prepare("SELECT * FROM community_submissions WHERE id = ?")
      .get(String(cRow.target_id)) as Record<string, unknown> | undefined;
    if (!sub) throw new Error("CORE.SUBMISSION_NOT_FOUND");

    // F34: Self-moderation forbidden (for BOTH moderators AND admins!)
    if (String(sub.author_id) === actor.userId) {
      throw new Error("CORE.SELF_MODERATION_FORBIDDEN: Eigene Einreichungen dürfen nicht selbst moderiert werden.");
    }

    // F32: Never publish a withdrawn submission!
    if (String(sub.submission_state) === "withdrawn") {
      throw new Error("CORE.SUBMISSION_WITHDRAWN: Die Einreichung wurde vom Autor zurückgezogen und kann nicht veröffentlicht werden.");
    }

    // F33: Optimistic concurrency check against conflicting decisions!
    if (Number(cRow.version_counter) !== input.expectedVersionCounter) {
      const err = new Error(
        `CORE.MODERATION_CONFLICT: Fall wurde zwischenzeitlich bereits bearbeitet (erwartet Stand ${input.expectedVersionCounter}, aktuell ${cRow.version_counter}).`
      );
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }

    const decisionId = randomUUID();
    let createdPostId: string | null = null;
    const now = new Date().toISOString();

    this.db.transaction(() => {
      // Re-verify inside transaction
      const freshSub = this.db.db
        .prepare("SELECT submission_state FROM community_submissions WHERE id = ?")
        .get(String(sub.id)) as { submission_state: SubmissionState };
      if (freshSub.submission_state === "withdrawn") {
        throw new Error("CORE.SUBMISSION_WITHDRAWN: Einreichung wurde parallel zurückgezogen.");
      }

      const casRes = this.db.db
        .prepare("UPDATE moderation_cases SET case_state = ?, version_counter = version_counter + 1, updated_at = ? WHERE id = ? AND version_counter = ?")
        .run(
          input.action === "escalate" ? "escalated" : input.action === "request_changes" ? "awaiting_author" : "decided",
          now,
          caseId,
          input.expectedVersionCounter
        );
      if (casRes.changes !== 1) throw new Error("CORE.MODERATION_CONFLICT");

      const nextSubState: SubmissionState =
        input.action === "approve"
          ? "approved"
          : input.action === "request_changes"
            ? "changes_requested"
            : input.action === "reject"
              ? "rejected"
              : "in_review";

      this.db.db
        .prepare("UPDATE community_submissions SET submission_state = ?, version_counter = version_counter + 1, updated_at = ? WHERE id = ?")
        .run(nextSubState, now, String(sub.id));

      this.db.db
        .prepare(
          `INSERT INTO moderation_decisions (id, case_id, actor_id, target_version, rule_version, action, effect, author_message, reporter_message, internal_note, checklist_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`
        )
        .run(
          decisionId,
          caseId,
          actor.userId!,
          String(sub.publication_revision_id),
          input.ruleVersion ?? "1.0",
          input.action,
          nextSubState,
          input.authorMessage,
          input.internalNote ?? "",
          JSON.stringify(input.checklist ?? {}),
          now
        );

      if (input.action === "approve") {
        createdPostId = randomUUID();
        const snap = JSON.parse(String(sub.snapshot_json)) as { moduleId: string };
        // F38: publicCatalogRecommended ONLY flags recommendation — NEVER publishes to public guest catalog!
        this.db.db
          .prepare(
            `INSERT INTO community_posts (id, submission_id, author_id, module_id, post_kind, title, description, category, tags_json, license, cover_image_url, snapshot_json, snapshot_digest, publication_state, public_catalog_recommended, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?)`
          )
          .run(
            createdPostId,
            String(sub.id),
            String(sub.author_id),
            snap.moduleId,
            String(sub.submission_kind),
            String(sub.title),
            String(sub.description),
            String(sub.category),
            String(sub.tags_json),
            String(sub.license),
            String(sub.cover_image_url || ""),
            String(sub.snapshot_json),
            String(sub.snapshot_digest),
            input.recommendPublicCatalog ? 1 : 0,
            now,
            now
          );
        emitEvent(this.db, "PublicationChanged", createdPostId, { postId: createdPostId, publicationState: "published" });
      }

      emitEvent(this.db, "SubmissionReviewed", String(sub.id), {
        submissionId: String(sub.id),
        decisionId,
        action: input.action,
        nextSubState,
      });

      // F35: Author receives ONLY authorMessage — NEVER internalNote!
      this.notifications.notify(String(sub.author_id), {
        kind: "submission_decision",
        title: `Prüfentscheidung zu „${String(sub.title)}“`,
        body: input.authorMessage,
        link: "/app/community",
      });

      this.audit.record(actor, {
        action: `moderation.submission.${input.action}`,
        resourceType: "community_submission",
        resourceId: String(sub.id),
        caseId,
        summary: `Einreichung ${String(sub.id)} -> ${nextSubState}`,
      });
    });

    return { decisionId, postId: createdPostId, action: input.action };
  }

  /**
   * Issues a temporary community restriction; enforces cumulative 24h moderator cap across chained/parallel restrictions on same caseKey (Section 20, F36 & F37).
   */
  public issueRestriction(
    actor: AuthActor,
    input: {
      targetUserId: string;
      caseKey: string;
      scopes: RestrictionScope[];
      durationHours: number;
      reason: string;
      startsAt?: Date;
    }
  ) {
    const isAdmin = this.policy.authorize(actor, "community.restrict.extended").allowed;
    if (!isAdmin) {
      this.policy.assert(actor, "community.restrict.temporary");
    }

    const target = this.db.db
      .prepare("SELECT role FROM users WHERE id = ?")
      .get(input.targetUserId) as { role: StoredRole } | undefined;
    if (!target) throw new Error("CORE.ACCOUNT_NOT_FOUND");
    if (!isAdmin && target.role !== "user") {
      throw new Error("CORE.MOD_CANNOT_RESTRICT_TEAM: Maßnahmen gegen Teammitglieder müssen administrativ eskaliert werden.");
    }

    const starts = input.startsAt ?? new Date();
    const ends = new Date(starts.getTime() + input.durationHours * 3600_000);

    // Check configured moderator max restriction hours (default 24h) across ALL restrictions for same (user_id, case_key) (F37!)
    const capSetting = this.db.db
      .prepare("SELECT value_json FROM platform_settings WHERE key = 'moderator_max_restriction_hours'")
      .get() as { value_json: string } | undefined;
    const maxHours = capSetting ? Number((JSON.parse(capSetting.value_json) as { hours: number }).hours) : 24;

    if (!isAdmin) {
      const earliest = this.db.db
        .prepare(
          `SELECT MIN(starts_at) as first_start FROM community_restrictions
           WHERE user_id = ? AND case_key = ? AND revoked_at IS NULL`
        )
        .get(input.targetUserId, input.caseKey) as { first_start: string | null };

      const anchorMs = earliest.first_start ? Math.min(new Date(earliest.first_start).getTime(), starts.getTime()) : starts.getTime();
      const totalSpanHours = (ends.getTime() - anchorMs) / 3600_000;
      if (totalSpanHours > maxHours + 1e-6) {
        throw new Error(
          `CORE.RESTRICTION_CAP_EXCEEDED: Moderatoren-Obergrenze von ${maxHours} Stunden für Sachverhalt '${input.caseKey}' überschritten (gesamt ${totalSpanHours.toFixed(1)} h). Bitte an Admin eskalieren.`
        );
      }
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO community_restrictions (id, user_id, case_key, scopes_json, reason, issued_by, issued_by_role, starts_at, ends_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.targetUserId,
        input.caseKey,
        JSON.stringify(input.scopes),
        input.reason,
        actor.userId!,
        actor.role,
        starts.toISOString(),
        ends.toISOString(),
        now
      );

    this.notifications.notify(input.targetUserId, {
      kind: "community_restriction",
      title: "Befristete Community-Einschränkung",
      body: `${input.reason} (bis ${ends.toISOString()}). Deine privaten Projekte und Exporte bleiben vollständig nutzbar.`,
      link: "/app/community",
    });

    this.audit.record(actor, {
      action: "moderation.restriction.issue",
      resourceType: "community_restriction",
      resourceId: id,
      summary: `Community-Einschränkung (${input.scopes.join(",")}) bis ${ends.toISOString()}`,
    });

    return { restrictionId: id, startsAt: starts.toISOString(), endsAt: ends.toISOString() };
  }

  public fileAppeal(actor: AuthActor, decisionId: string, reason: string) {
    this.policy.assert(actor, "account.manage.own");
    const dec = this.db.db
      .prepare("SELECT id, actor_id FROM moderation_decisions WHERE id = ?")
      .get(decisionId) as { id: string; actor_id: string } | undefined;
    if (!dec) throw new Error("CORE.DECISION_NOT_FOUND");
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO moderation_appeals (id, appellant_id, decision_id, original_decider_id, reason, appeal_state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?)`
      )
      .run(id, actor.userId!, decisionId, dec.actor_id, reason.trim(), now, now);
    return { appealId: id, appealState: "submitted" };
  }

  /**
   * Independent appeal decision: blocks both self-review and original decider (Section 20, F34).
   */
  public decideAppeal(
    actor: AuthActor,
    appealId: string,
    input: { outcome: "upheld" | "overturned"; decisionNote: string; internalNote?: string }
  ) {
    this.policy.assert(actor, "appeal.review");
    const row = this.db.db
      .prepare("SELECT * FROM moderation_appeals WHERE id = ?")
      .get(appealId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.APPEAL_NOT_FOUND");
    if (String(row.appellant_id) === actor.userId || String(row.original_decider_id) === actor.userId) {
      throw new Error(
        "CORE.APPEAL_CONFLICT_OF_INTEREST: Einsprüche müssen von einer unabhängigen Person entschieden werden (weder Einspruchsteller noch ursprünglicher Entscheider)."
      );
    }
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `UPDATE moderation_appeals SET appeal_state = ?, decided_by = ?, decision_note = ?, internal_note = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(input.outcome, actor.userId!, input.decisionNote, input.internalNote ?? "", now, appealId);

    this.notifications.notify(String(row.appellant_id), {
      kind: "appeal_decision",
      title: `Einspruchsentscheidung: ${input.outcome === "overturned" ? "Stattgegeben" : "Aufrechterhalten"}`,
      body: input.decisionNote,
      link: "/app/community",
    });

    this.audit.record(actor, {
      action: `appeal.${input.outcome}`,
      resourceType: "moderation_appeal",
      resourceId: appealId,
      summary: `Einspruch ${appealId} -> ${input.outcome}`,
    });

    return { appealId, outcome: input.outcome };
  }

  public getAuthorVisibleDecision(decisionId: string) {
    // Guarantees internal_note and reporter_message are NEVER leaked to author views (F35)
    return this.db.db
      .prepare(
        `SELECT id, case_id, target_version, rule_version, action, effect, author_message, created_at
         FROM moderation_decisions WHERE id = ?`
      )
      .get(decisionId);
  }
}

export class SupportService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly projects: ProjectService,
    private readonly notifications: NotificationService
  ) {}

  public createTicket(
    actor: AuthActor,
    input: { category: string; subject: string; body: string; shareProjectId?: string; shareRevisionId?: string }
  ) {
    this.policy.assert(actor, "support.contact");
    const ticketId = randomUUID();
    const now = new Date().toISOString();
    let projectShareId: string | null = null;

    if (input.shareProjectId) {
      const share = this.projects.createShare(actor, input.shareProjectId, {
        revisionId: input.shareRevisionId,
        purpose: "support_access",
        supportTicketId: ticketId,
      });
      projectShareId = share.shareId;
    }

    this.db.db
      .prepare(
        `INSERT INTO support_tickets (id, user_id, category, subject, body, status, project_share_id, messages_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`
      )
      .run(
        ticketId,
        actor.userId!,
        input.category,
        input.subject.trim(),
        input.body.trim(),
        projectShareId,
        JSON.stringify([{ authorRole: actor.role, body: input.body.trim(), createdAt: now }]),
        now,
        now
      );

    return { ticketId, projectShareId, status: "open" };
  }

  public listOwnTickets(actor: AuthActor) {
    this.policy.assert(actor, "support.contact");
    return this.db.db
      .prepare(
        `SELECT id, category, subject, body, status, priority, project_share_id, messages_json, created_at, updated_at
         FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC`
      )
      .all(actor.userId!);
  }

  public listAllTickets(actor: AuthActor) {
    this.policy.assert(actor, "support.manage");
    return this.db.db.prepare("SELECT * FROM support_tickets ORDER BY updated_at DESC").all();
  }

  public replyAsAdmin(
    actor: AuthActor,
    ticketId: string,
    input: { status: "in_progress" | "waiting_user" | "resolved" | "closed"; publicReply: string; internalNote?: string }
  ) {
    this.policy.assert(actor, "support.manage");
    const row = this.db.db.prepare("SELECT * FROM support_tickets WHERE id = ?").get(ticketId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.TICKET_NOT_FOUND");
    const now = new Date().toISOString();
    const messages = JSON.parse(String(row.messages_json)) as Array<Record<string, unknown>>;
    messages.push({ authorRole: "support", body: input.publicReply, createdAt: now });
    const internalNotes = JSON.parse(String(row.internal_notes_json)) as Array<Record<string, unknown>>;
    if (input.internalNote) internalNotes.push({ actorId: actor.userId, note: input.internalNote, createdAt: now });

    this.db.db
      .prepare("UPDATE support_tickets SET status = ?, messages_json = ?, internal_notes_json = ?, updated_at = ? WHERE id = ?")
      .run(input.status, JSON.stringify(messages), JSON.stringify(internalNotes), now, ticketId);

    this.notifications.notify(String(row.user_id), {
      kind: "support_reply",
      title: `Antwort zu Ticket „${String(row.subject)}“`,
      body: input.publicReply,
      link: "/app/support",
    });

    return { ok: true, status: input.status };
  }
}

export class AdminService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly identity: IdentityService,
    private readonly registry: ModuleRegistry,
    private readonly audit: AuditService
  ) {}

  public listUsers(actor: AuthActor, query = "") {
    this.policy.assert(actor, "role.manage");
    const rows = this.db.db
      .prepare(
        `SELECT id, email, display_name, role, account_state, mfa_enabled, moderator_scopes_json, created_at, updated_at
         FROM users ORDER BY created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const q = query.trim().toLowerCase();
    return rows.filter((r) => !q || String(r.email).toLowerCase().includes(q) || String(r.display_name).toLowerCase().includes(q));
  }

  public setUserRole(
    actor: AuthActor,
    input: { targetUserId: string; role: StoredRole; reason: string; moderatorScopes?: { modules: string[]; languages: string[]; categories: string[] } }
  ) {
    this.policy.assert(actor, "role.manage");
    const target = this.db.db
      .prepare("SELECT role FROM users WHERE id = ?")
      .get(input.targetUserId) as { role: StoredRole } | undefined;
    if (!target) throw new Error("CORE.ACCOUNT_NOT_FOUND");
    if (target.role === "admin" && input.role !== "admin") {
      this.identity.assertNotLastUsableAdmin(input.targetUserId);
    }
    const now = new Date().toISOString();
    this.db.db
      .prepare("UPDATE users SET role = ?, moderator_scopes_json = ?, updated_at = ? WHERE id = ?")
      .run(
        input.role,
        JSON.stringify(input.moderatorScopes ?? { modules: [], languages: [], categories: [] }),
        now,
        input.targetUserId
      );
    emitEvent(this.db, "RoleChanged", input.targetUserId, { targetUserId: input.targetUserId, oldRole: target.role, newRole: input.role });
    this.audit.record(actor, {
      action: "admin.role.change",
      resourceType: "user",
      resourceId: input.targetUserId,
      summary: `Rolle ${target.role} -> ${input.role}: ${input.reason}`,
    });
    return { userId: input.targetUserId, role: input.role };
  }

  public setAccountState(actor: AuthActor, targetUserId: string, state: AccountState, reason: string) {
    this.policy.assert(actor, "account.suspend");
    if (state !== "active") {
      this.identity.assertNotLastUsableAdmin(targetUserId);
    }
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db.prepare("UPDATE users SET account_state = ?, updated_at = ? WHERE id = ?").run(state, now, targetUserId);
      if (state === "suspended") {
        this.identity.revokeAllSessionsForUser(targetUserId);
      }
    });
    this.audit.record(actor, {
      action: "admin.account.state",
      resourceType: "user",
      resourceId: targetUserId,
      summary: `Kontostatus -> ${state}: ${reason}`,
    });
    return { userId: targetUserId, accountState: state };
  }

  public toggleModuleRelease(actor: AuthActor, moduleId: string, moduleVersion: string, enabled: boolean) {
    this.policy.assert(actor, "module.manage");
    this.registry.setReleaseEnabled(moduleId, moduleVersion, enabled);
    this.audit.record(actor, {
      action: "admin.module.toggle",
      resourceType: "module_release",
      resourceId: `${moduleId}@${moduleVersion}`,
      summary: `Modul-Release ${moduleId}@${moduleVersion} -> ${enabled ? "aktiviert" : "deaktiviert"}`,
    });
    return { moduleId, moduleVersion, enabled };
  }

  public updateSetting(actor: AuthActor, key: string, value: Record<string, unknown>) {
    this.policy.assert(actor, "system.configure");
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO platform_settings (key, version, value_json, updated_by, updated_at)
         VALUES (?, 1, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET version = version + 1, value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), actor.userId, now);
    this.audit.record(actor, {
      action: "admin.setting.update",
      resourceType: "platform_setting",
      resourceId: key,
      summary: `Einstellung '${key}' aktualisiert`,
    });
    return { key, value };
  }

  public listSettings(actor: AuthActor) {
    this.policy.assert(actor, "system.configure");
    return this.db.db.prepare("SELECT * FROM platform_settings ORDER BY key").all();
  }

  public setTranslationOverride(actor: AuthActor, locale: LocaleCode, key: string, value: string) {
    this.policy.assert(actor, "translations.manage");
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO translations_overrides (locale, key, value, status, updated_by, updated_at)
           VALUES (?, ?, ?, 'verified', ?, ?)
           ON CONFLICT(locale, key) DO UPDATE SET value = excluded.value, status = 'verified', updated_by = excluded.updated_by, updated_at = excluded.updated_at`
        )
        .run(locale, key, value, actor.userId, now);
      // Updating source German text marks other locales for that key as needs_review (Section 21)
      if (locale === "de") {
        this.db.db
          .prepare("UPDATE translations_overrides SET status = 'needs_review' WHERE key = ? AND locale != 'de'")
          .run(key);
      }
    });
    return { locale, key, value };
  }

  public getOperationsSummary(actor: AuthActor) {
    this.policy.assert(actor, "operations.manage");
    const jobCounts = this.db.db
      .prepare("SELECT status, COUNT(*) as count FROM export_jobs GROUP BY status")
      .all();
    const outboxPending = (
      this.db.db.prepare("SELECT COUNT(*) as cnt FROM domain_events WHERE processed_at IS NULL").get() as { cnt: number }
    ).cnt;
    const mailCounts = this.db.db
      .prepare("SELECT status, COUNT(*) as count FROM email_outbox GROUP BY status")
      .all();
    return { jobCounts, outboxPending, mailCounts };
  }

  public exportOwnAccountData(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    const userId = actor.userId!;
    const user = this.db.db
      .prepare("SELECT id, email, display_name, role, account_state, locale, theme, mfa_enabled, created_at FROM users WHERE id = ?")
      .get(userId);
    const projects = this.db.db.prepare("SELECT * FROM projects WHERE owner_id = ?").all(userId);
    const referenceObjects = this.db.db.prepare("SELECT * FROM reference_objects WHERE owner_id = ?").all(userId);
    const printJournal = this.db.db.prepare("SELECT * FROM print_journal WHERE owner_id = ?").all(userId);
    const tickets = this.db.db.prepare("SELECT id, category, subject, status, created_at FROM support_tickets WHERE user_id = ?").all(userId);
    this.audit.record(actor, {
      action: "privacy.data_export",
      resourceType: "user",
      resourceId: userId,
      summary: "Kontodatenexport erzeugt",
    });
    return { exportedAt: new Date().toISOString(), user, projects, referenceObjects, printJournal, tickets };
  }
}
