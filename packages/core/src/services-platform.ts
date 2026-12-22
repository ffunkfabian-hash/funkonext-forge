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
  dimensionsText,
  publicText,
  validateReferenceStandardEntry,
} from "@funkonext/contracts";
import { renderIsometricModelPreviewSvg } from "@funkonext/geometry";

/** `key` comes from `thumbnailKey`; a changed model or generator therefore gets a new address. */
export function buildCatalogThumbnailUrl(slug: string, key: string): string {
  return `/api/v1/public/collections/${encodeURIComponent(slug)}/thumbnail.png?v=${key}`;
}

export function buildCommunityPostThumbnailUrl(postId: string, snapshotDigest: string): string {
  return `/api/v1/community/posts/${encodeURIComponent(postId)}/thumbnail.png?v=${thumbnailKey(snapshotDigest)}`;
}
import type { ForgeDatabase } from "./db.js";
import { extractUserTextFromParameters, type SafetyService } from "./content-guard.js";
import { germanDateTime } from "./dates.js";
import { invalidInput } from "./errors.js";
import type { IdentityService } from "./identity.js";
import type { AuthActor, PolicyService } from "./policy.js";
import type { ModuleRegistry } from "./registry.js";
import type { ProjectService, ReferenceObjectService, ReferenceSnapshot } from "./services-workspace.js";
import type { ObjectStore } from "./storage.js";
import { thumbnailKey } from "./render-fingerprint.js";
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

interface NotificationInput {
  kind: string;
  title: string;
  body: string;
  link?: string | null;
  /** The member it names. It disappears together with that member. */
  actorId?: string;
}

function insertNotification(db: ForgeDatabase, userId: string, input: NotificationInput, now = new Date().toISOString()): string {
  const id = randomUUID();
  db.db
    .prepare("INSERT INTO notifications (id, user_id, actor_id, kind, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, userId, input.actorId ?? null, input.kind, input.title, input.body, input.link ?? null, now);
  return id;
}

/** Earlier notifications about restrictions carry the date as the database stores it. */
const RAW_DATE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;

export class NotificationService {
  constructor(private readonly db: ForgeDatabase, private readonly policy: PolicyService) {}

  public notify(userId: string, input: NotificationInput) {
    return insertNotification(this.db, userId, input);
  }

  public listOwn(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    const rows = this.db.db
      .prepare("SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100")
      .all(actor.userId!) as Array<Record<string, unknown>>;
    return rows.map((r) => ({ ...r, body: String(r.body).replace(RAW_DATE, germanDateTime) }));
  }

  public countUnread(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    const row = this.db.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").get(actor.userId!) as { n: number };
    return { unread: Number(row.n) };
  }

  public markRead(actor: AuthActor, notificationId: string) {
    this.policy.assert(actor, "account.manage.own");
    this.db.db
      .prepare("UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL")
      .run(new Date().toISOString(), notificationId, actor.userId!);
    return { ok: true };
  }

  /** Marks everything as read. `upTo` is the newest one on the page: what arrived since then has not been seen yet. */
  public markAllRead(actor: AuthActor, upTo?: string | null) {
    this.policy.assert(actor, "account.manage.own");
    this.db.db
      .prepare("UPDATE notifications SET read_at = ?1 WHERE user_id = ?2 AND read_at IS NULL AND created_at <= COALESCE(?3, ?1)")
      .run(new Date().toISOString(), actor.userId!, upTo || null);
    return this.countUnread(actor);
  }
}

export interface VirtualCatalogEntry {
  slug: string;
  templateId: string;
  moduleId: string;
  moduleVersion: string;
  title: string;
  summary: string;
  useCase: string;
  category: string;
  subcategory?: string;
  approximateDimensionsMm: string;
  license: string;
  parameters: Record<string, unknown>;
  publishedAt: string;
}

export const REFERENCE_TEST_PIECE_SLUG = "referenz-pruefkoerper-50x26";

export const CANONICAL_CATALOG_CATEGORIES = [
  "3D-Körper & Gadgets",
  "Spiele & Würfel",
  "Schlüsselanhänger",
  "Beschriftungen & Schilder",
  "Ordnung, Gridfinity, Skådis & Kabel",
  "Kleine Ersatzteile",
  "Steck- & Wechselsysteme",
  "Stempel, Walzen & Craft",
  "Garten, Pflanzen & Barista",
  "Hinge Boxes (Klappboxen)",
  "Klemmbausteine & Sets",
  "Sport, Verein & Fan-Wappen",
] as const;

export const CATEGORY_SAMPLE_SLUGS: Record<string, string> = {
  "3D-Körper & Gadgets": "gadget-spielwuerfel-d6-snap-kaefig",
  "Spiele & Würfel": "spiel-pokerchip-klassisch",
  "Schlüsselanhänger": "anhaenger-eigener-schriftzug",
  "Beschriftungen & Schilder": "din-warnschild-heisse-duese-3d-drucker",
  "Ordnung, Gridfinity, Skådis & Kabel": "gridfinity-box-2x1-4u-beschriftet",
  "Kleine Ersatzteile": "bedienknopf-d-welle-6mm",
  "Steck- & Wechselsysteme": "pilzkopf-wechselanhaenger",
  "Stempel, Walzen & Craft": "makers-mark-handstempel-rund",
  "Garten, Pflanzen & Barista": "pflanzenschild-erdbeere",
  "Hinge Boxes (Klappboxen)": "hinge-box-klassisch",
  "Klemmbausteine & Sets": "klemmbaustein-set-stiftehalter",
  "Sport, Verein & Fan-Wappen": "verein-pokal-podest-schwarz-weiss-gruen",
};

export function normalizeCatalogCategory(rawCategory: string, moduleId?: string): string {
  const c = String(rawCategory || "").trim();
  if ((CANONICAL_CATALOG_CATEGORIES as readonly string[]).includes(c)) return c;
  if (moduleId === "tabletop-games") return "Spiele & Würfel";
  if (moduleId === "keychain-tags") return "Schlüsselanhänger";
  const low = c.toLowerCase();
  if (moduleId === "organizer-systems" || low.includes("gridfinity") || low.includes("skådis") || low.includes("skadis") || low.includes("kabel") || low.includes("ordnung") || low.includes("schubladen")) {
    return "Ordnung, Gridfinity, Skådis & Kabel";
  }
  if (moduleId === "din-signs" || low.includes("din ") || low.includes("warnschild") || low.includes("verbot") || low.includes("hinweisschild")) {
    return "Beschriftungen & Schilder";
  }
  if (moduleId === "gadgets-3d" || low.includes("3d-körper") || low.includes("gadget") || low.includes("würfel") || low.includes("schach") || low.includes("pfeife") || low.includes("gyro")) {
    return "3D-Körper & Gadgets";
  }
  if (moduleId === "spare-parts" || low.includes("kappen") || low.includes("stopfen") || low.includes("füße") || low.includes("distanz") || low.includes("knöpf") || low.includes("griff")) {
    return "Kleine Ersatzteile";
  }
  if (moduleId === "swap-tags" || low.includes("wechsel") || low.includes("steck")) {
    return "Steck- & Wechselsysteme";
  }
  if (moduleId === "hinge-box" || low.includes("hinge") || low.includes("klappbox")) {
    return "Hinge Boxes (Klappboxen)";
  }
  if (moduleId === "brick-builder" || low.includes("klemmbaustein")) {
    return "Klemmbausteine & Sets";
  }
  if (low.includes("pflanz") || low.includes("garten") || low.includes("barista") || low.includes("kakao")) {
    return "Garten, Pflanzen & Barista";
  }
  if (low.includes("stempel") || low.includes("walze") || low.includes("plätzchen") || low.includes("knet") || low.includes("craft")) {
    return "Stempel, Walzen & Craft";
  }
  if (low.includes("sport") || low.includes("verein") || low.includes("wappen") || low.includes("fan")) {
    return "Sport, Verein & Fan-Wappen";
  }
  return "Beschriftungen & Schilder";
}

/** Former subcategory names. Shared links and database entries may still carry them. */
const RENAMED_SUBCATEGORIES: Record<string, string> = {
  "DIN Warnschilder": "Warnschilder",
  "DIN Verbotsschilder": "Verbotsschilder",
  "DIN Gebotsschilder": "Gebotsschilder",
  "DIN Rettungs- & Brandschutzschilder": "Rettungs- & Brandschutzschilder",
  "Skådis Haken & Halter": "Haken für IKEA Skådis",
  "Skådis Ablagen": "Ablagen für IKEA Skådis",
};
const SIGN_SUBCATEGORIES = new Set([
  "Warnschilder",
  "Verbotsschilder",
  "Gebotsschilder",
  "Rettungs- & Brandschutzschilder",
  "Hinweisschilder & Alltag",
]);

function currentSubcategory(name: string): string {
  return Object.hasOwn(RENAMED_SUBCATEGORIES, name) ? RENAMED_SUBCATEGORIES[name]! : name;
}

/** Harmonizes flagship & virtual subcategory labels so every category presents crisp, duplicate-free subcategory filter chips. */
export function normalizeCatalogSubcategory(rawSub: string, category: string, slug = ""): string {
  const s = currentSubcategory(String(rawSub || "").trim());
  const sl = slug.toLowerCase();
  if (category === "Beschriftungen & Schilder") {
    if (s === "QR-Schilder" || s === "QR-Schild") return "QR-Schilder";
    if (s === "Tischschilder" || s === "Tischschild") return "Tischschilder";
    if (s === "Anhängeschilder & Nummern" || s === "Anhängeschild") return "Anhängeschilder";
    if (s === "Einsteckschild" || s === "Einsteckschilder") return "Einsteckschilder";
    if (s === "Türschild") return "Türschilder";
    if (s === "Schiebeschild" || s === "Schilder & Alltag") return "Schiebeschilder (Frei/Besetzt)";
    if (s === "Werkstatt-Schild" || s === "Flache Schilder" || s === "Fundament-Referenz") return "Werkstatt- & Flache Schilder";
    if (s === "Schablonen" || s === "Visitenkarten") return s;
    if (SIGN_SUBCATEGORIES.has(s)) return s;
    return "Werkstatt- & Flache Schilder";
  }
  if (category === "3D-Körper & Gadgets") {
    if (s === "3D-Körper & Gadgets") {
      if (sl.includes("wuerfel")) return "Spielwürfel D6";
      if (sl.includes("schach")) return "3D-Schachfiguren";
      if (sl.includes("chip")) return "Einkaufswagen-Chips";
      if (sl.includes("pfeife")) return "3D-Signalpfeifen";
      if (sl.includes("gyro")) return "Print-in-Place Gyro-Fidgets";
      if (sl.includes("staender")) return "Handyständer & Kabelwickler";
    }
    return s || "Spielwürfel D6";
  }
  if (category === "Spiele & Würfel") {
    if (s === category) {
      if (/eigen/.test(sl)) return "Selbst gestalten";
      if (/pokerchip/.test(sl)) return "Pokerchips";
      if (/steine|domino/.test(sl)) return "Spielsteine & Domino";
      if (/wuerfel-/.test(sl)) return "Würfel";
      if (/turm|staender|karten/.test(sl)) return "Spieltisch-Zubehör";
      if (/sortier/.test(sl)) return "Sortiereinsätze";
      return "Spielfiguren";
    }
    return s;
  }
  if (category === "Schlüsselanhänger") {
    if (s === category) return /eigen|rueckseite/.test(sl) ? "Selbst gestalten" : "Namen und Schriftzüge";
    return s;
  }
  if (category === "Steck- & Wechselsysteme") {
    if (s === "Steck- & Wechselsysteme" || s === "Einsteckschilder") {
      if (sl.includes("pilzkopf")) return "Pilzkopf Dual-Lock";
      if (sl.includes("schwalbenschwanz")) return "Schwalbenschwanz";
      if (sl.includes("bajonett")) return "Bajonett-Klick";
      if (sl.includes("magnet")) return "Magnet-System";
      return "Pilzkopf Dual-Lock";
    }
    return s;
  }
  if (category === "Stempel, Walzen & Craft") {
    if (s === "Stempel & Maker's Mark") return "Maker's Mark Stempel";
    if (s === "Plätzchen- & Knetformen") return sl.includes("knete") ? "Knete-Klappform" : "Ausstecher & Prägestempel";
    if (s === "Muster- & Strukturwalzen") return sl.includes("praege") ? "Prägeordner + Plotter" : "Musterwalze + Plotter";
    return s;
  }
  if (category === "Garten, Pflanzen & Barista") {
    if (s === "Barista & Schablonen") return "Barista-Schablone";
    if (s === "Pflanzen- & Hochbeet-Schilder") return "Hochbeet-Schild";
    return s;
  }
  if (category === "Hinge Boxes (Klappboxen)") {
    if (s === "Hinge Boxes (Klappboxen)") {
      if (sl.includes("herz")) return "Herz-Schmuckbox";
      if (sl.includes("rund")) return "Runde Münz- & Ringdose";
      if (sl.includes("sd")) return "SD- & microSD-Tresor";
      if (sl.includes("pille") || sl.includes("tage")) return "7-Tage Pillenbox";
      return "Alltags-Klappbox";
    }
    return s;
  }
  if (category === "Klemmbausteine & Sets") {
    if (s === "Klemmbausteine & Sets") {
      if (sl.includes("set")) return "Bauset (Mehrteilig)";
      if (sl.includes("platte")) return "Flach-Platte";
      if (sl.includes("fliese")) return "Glatte Fliese";
      return "Standard-Stein";
    }
    return s;
  }
  return s || category;
}

export class CatalogService {
  private virtualEntries: VirtualCatalogEntry[] = [];
  private virtualBySlug = new Map<string, VirtualCatalogEntry>();
  private searchTranslator: ((text: string) => string | null) | null = null;

  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly audit: AuditService
  ) {}

  /** Lets visitors search in another language: turns a German catalog text into theirs, null if it is unknown. */
  public setSearchTranslator(translate: (text: string) => string | null): void {
    this.searchTranslator = translate;
  }

  public registerVirtualCatalogEntries(entries: VirtualCatalogEntry[]): void {
    this.virtualEntries = entries.map((e) => ({ ...e, approximateDimensionsMm: dimensionsText(e.approximateDimensionsMm) }));
    this.virtualBySlug.clear();
    for (const e of this.virtualEntries) {
      this.virtualBySlug.set(e.slug, e);
    }
  }

  public registerStandard(actor: AuthActor, entry: Omit<ReferenceStandardEntry, "revisionId" | "createdAt">) {
    this.policy.assert(actor, "standards.manage");
    const revisionId = `std-rev-${randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const full: ReferenceStandardEntry = { ...entry, revisionId, createdAt: now };
    const check = validateReferenceStandardEntry(full);
    if (!check.valid) {
      throw invalidInput("CORE.STANDARD_INVALID: Der Eintrag ist unvollständig oder enthält ungültige Werte.", check.issues);
    }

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

  private rowThumbnailKey(recipeSnapshotJson: unknown): string {
    const recipe = JSON.parse(String(recipeSnapshotJson || "{}")) as { parameters?: unknown };
    return thumbnailKey(JSON.stringify(recipe.parameters ?? {}));
  }

  /** Cache key of a published model's preview picture, or null if there is no such model. */
  public getThumbnailKey(slug: string): string | null {
    const row = this.db.db
      .prepare("SELECT recipe_snapshot_json, status FROM public_catalog_entries WHERE slug = ?")
      .get(slug) as { recipe_snapshot_json: string; status: string } | undefined;
    if (row) return row.status === "published" ? this.rowThumbnailKey(row.recipe_snapshot_json) : null;
    const virtual = this.virtualBySlug.get(slug);
    return virtual ? thumbnailKey(JSON.stringify(virtual.parameters)) : null;
  }

  /** Address of a preview picture, without a cache key if the model does not exist. */
  public getThumbnailUrl(slug: string): string {
    return buildCatalogThumbnailUrl(slug, this.getThumbnailKey(slug) ?? "");
  }

  private renderRowPreview(r: Record<string, unknown>): string {
    try {
      const moduleId = String(r.module_id || "");
      const recipe = JSON.parse(String(r.recipe_snapshot_json || "{}")) as { parameters?: Record<string, unknown> };
      if (moduleId && recipe?.parameters) {
        return renderIsometricModelPreviewSvg(
          moduleId,
          recipe.parameters as Record<string, any>,
          String(r.approximate_dimensions_mm || "")
        );
      }
    } catch {}
    return String(r.preview_svg || "");
  }

  /**
   * Public guest projection: ONLY explicitly published public fields (NO editable parameters, NO meshes, NO private IDs! Section 15, F02).
   */
  public listPublicCollections() {
    const rows = this.db.db
      .prepare(
        `SELECT slug, module_id, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, published_at
         FROM public_catalog_entries WHERE status = 'published' ORDER BY sort_order ASC, published_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      slug: String(r.slug),
      title: publicText(String(r.title)),
      summary: publicText(String(r.summary)),
      useCase: publicText(String(r.use_case)),
      category: normalizeCatalogCategory(String(r.category), String(r.module_id)),
      subcategory: String(r.category),
      approximateDimensionsMm: dimensionsText(publicText(String(r.approximate_dimensions_mm))),
      thumbnailUrl: buildCatalogThumbnailUrl(String(r.slug), this.rowThumbnailKey(r.recipe_snapshot_json)),
      license: String(r.license),
      publishedAt: r.published_at ? String(r.published_at) : null,
    }));
  }

  public toggleCatalogLike(actor: AuthActor, slug: string) {
    this.policy.assert(actor, "community.react");
    const exists = this.getPublicCollectionDetail(slug);
    if (!exists) throw new Error("CORE.TEMPLATE_NOT_FOUND: Vorlage nicht gefunden.");
    const existing = this.db.db
      .prepare("SELECT 1 FROM catalog_likes WHERE slug = ? AND user_id = ?")
      .get(slug, actor.userId!);
    let active = false;
    this.db.transaction(() => {
      if (existing) {
        this.db.db.prepare("DELETE FROM catalog_likes WHERE slug = ? AND user_id = ?").run(slug, actor.userId!);
        active = false;
      } else {
        this.db.db
          .prepare("INSERT INTO catalog_likes (slug, user_id, created_at) VALUES (?, ?, ?)")
          .run(slug, actor.userId!, new Date().toISOString());
        active = true;
      }
    });
    const cnt = (this.db.db.prepare("SELECT COUNT(*) as cnt FROM catalog_likes WHERE slug = ?").get(slug) as { cnt: number }).cnt;
    return { slug, active, likesCount: cnt };
  }

  private getCatalogEngagementMaps(viewerUserId?: string) {
    const likeCounts = new Map<string, number>();
    for (const r of this.db.db.prepare("SELECT slug, COUNT(*) as cnt FROM catalog_likes GROUP BY slug").all() as Array<{ slug: string; cnt: number }>) {
      likeCounts.set(r.slug, Number(r.cnt));
    }
    const saveCounts = new Map<string, number>();
    for (const r of this.db.db
      .prepare("SELECT target_id as slug, COUNT(*) as cnt FROM saved_items WHERE item_type = 'catalog_model' GROUP BY target_id")
      .all() as Array<{ slug: string; cnt: number }>) {
      saveCounts.set(r.slug, Number(r.cnt));
    }
    const makeCounts = new Map<string, number>();
    for (const r of this.db.db
      .prepare("SELECT target_id as slug, COUNT(*) as cnt FROM community_makes WHERE target_type = 'catalog_model' AND moderation_status = 'approved' GROUP BY target_id")
      .all() as Array<{ slug: string; cnt: number }>) {
      makeCounts.set(r.slug, Number(r.cnt));
    }
    const likedByMe = new Set<string>();
    const savedByMe = new Set<string>();
    const preferredCategories = new Map<string, number>();

    if (viewerUserId) {
      for (const r of this.db.db.prepare("SELECT slug FROM catalog_likes WHERE user_id = ?").all(viewerUserId) as Array<{ slug: string }>) {
        likedByMe.add(r.slug);
      }
      for (const r of this.db.db
        .prepare("SELECT target_id as slug FROM saved_items WHERE user_id = ? AND item_type = 'catalog_model'")
        .all(viewerUserId) as Array<{ slug: string }>) {
        savedByMe.add(r.slug);
      }
      // Infer category affinity from the user's own projects!
      for (const r of this.db.db
        .prepare("SELECT module_id, COUNT(*) as cnt FROM projects WHERE owner_id = ? AND trashed_at IS NULL GROUP BY module_id")
        .all(viewerUserId) as Array<{ module_id: string; cnt: number }>) {
        const cat = normalizeCatalogCategory("", r.module_id);
        preferredCategories.set(cat, (preferredCategories.get(cat) || 0) + Number(r.cnt) * 3);
      }
    }
    return { likeCounts, saveCounts, makeCounts, likedByMe, savedByMe, preferredCategories };
  }

  /**
   * High-performance paginated & searchable public catalog spanning both DB flagship entries and 5,300+ virtual parametric models.
   * Supports sort modes: for_you (personalized), top (highest score), popular (beliebt), recommended (flagship showcase), newest.
   */
  public queryPublicCollections(opts?: {
    category?: string;
    subcategory?: string;
    q?: string;
    /** Also search the translated texts */
    translated?: boolean;
    sort?: "recommended" | "for_you" | "top" | "popular" | "newest";
    page?: number;
    /** At most 100, so that a request cannot fetch the whole catalog. "all" is for the server itself. */
    limit?: number | "all";
    viewerUserId?: string;
  }) {
    const dbAllRows = this.db.db
      .prepare(
        `SELECT slug, module_id, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, published_at
         FROM public_catalog_entries ORDER BY sort_order ASC, published_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const eng = this.getCatalogEngagementMaps(opts?.viewerUserId);
    const dbSlugSet = new Set<string>();
    const combined: Array<{
      slug: string;
      moduleId: string;
      title: string;
      summary: string;
      useCase: string;
      category: string;
      subcategory: string;
      approximateDimensionsMm: string;
      license: string;
      publishedAt: string | null;
      isFlagship: boolean;
      baseIndex: number;
      likesCount: number;
      savesCount: number;
      makesCount: number;
      thumbKey: () => string;
    }> = [];

    let idxCounter = 0;
    for (const r of dbAllRows) {
      const slug = String(r.slug);
      dbSlugSet.add(slug);
      if (String(r.status) !== "published") continue; // Respect withdrawn/draft DB entries (F05)
      const cat = normalizeCatalogCategory(String(r.category), String(r.module_id));
      const likesCount = eng.likeCounts.get(slug) || 0;
      const savesCount = eng.saveCounts.get(slug) || 0;
      const makesCount = eng.makeCounts.get(slug) || 0;
      if (eng.likedByMe.has(slug)) eng.preferredCategories.set(cat, (eng.preferredCategories.get(cat) || 0) + 5);
      if (eng.savedByMe.has(slug)) eng.preferredCategories.set(cat, (eng.preferredCategories.get(cat) || 0) + 4);
      combined.push({
        slug,
        moduleId: String(r.module_id),
        title: publicText(String(r.title)),
        summary: publicText(String(r.summary)),
        useCase: publicText(String(r.use_case)),
        category: cat,
        subcategory: normalizeCatalogSubcategory(String(r.category), cat, slug),
        approximateDimensionsMm: dimensionsText(publicText(String(r.approximate_dimensions_mm))),
        license: String(r.license),
        publishedAt: r.published_at ? String(r.published_at) : null,
        isFlagship: true,
        baseIndex: idxCounter++,
        likesCount,
        savesCount,
        makesCount,
        thumbKey: () => this.rowThumbnailKey(r.recipe_snapshot_json),
      });
    }

    for (const v of this.virtualEntries) {
      if (dbSlugSet.has(v.slug)) continue;
      const cat = normalizeCatalogCategory(v.category, v.moduleId);
      const likesCount = eng.likeCounts.get(v.slug) || 0;
      const savesCount = eng.saveCounts.get(v.slug) || 0;
      const makesCount = eng.makeCounts.get(v.slug) || 0;
      if (eng.likedByMe.has(v.slug)) eng.preferredCategories.set(cat, (eng.preferredCategories.get(cat) || 0) + 5);
      if (eng.savedByMe.has(v.slug)) eng.preferredCategories.set(cat, (eng.preferredCategories.get(cat) || 0) + 4);
      combined.push({
        slug: v.slug,
        moduleId: v.moduleId,
        title: v.title,
        summary: v.summary,
        useCase: v.useCase,
        category: cat,
        subcategory: normalizeCatalogSubcategory(v.subcategory || v.category, cat, v.slug),
        approximateDimensionsMm: v.approximateDimensionsMm,
        license: v.license,
        publishedAt: v.publishedAt,
        isFlagship: false,
        baseIndex: idxCounter++,
        likesCount,
        savesCount,
        makesCount,
        thumbKey: () => thumbnailKey(JSON.stringify(v.parameters)),
      });
    }

    const counts = new Map<string, number>();
    const subCountsByCat = new Map<string, Map<string, number>>();
    const firstSlugByCat = new Map<string, string>();
    for (const cat of CANONICAL_CATALOG_CATEGORIES) {
      counts.set(cat, 0);
      subCountsByCat.set(cat, new Map());
    }
    for (const item of combined) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
      if (!firstSlugByCat.has(item.category)) firstSlugByCat.set(item.category, item.slug);
      let subMap = subCountsByCat.get(item.category);
      if (!subMap) {
        subMap = new Map();
        subCountsByCat.set(item.category, subMap);
      }
      subMap.set(item.subcategory, (subMap.get(item.subcategory) || 0) + 1);
    }
    const categories = Array.from(counts.entries())
      .filter(([, c]) => c > 0)
      .map(([name, count]) => {
        const sampleSlug = CATEGORY_SAMPLE_SLUGS[name] || firstSlugByCat.get(name) || "";
        const subMap = subCountsByCat.get(name) || new Map<string, number>();
        const subcategories = Array.from(subMap.entries())
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "de"))
          .map(([subName, subCount]) => ({ name: subName, count: subCount }));
        return {
          name,
          count,
          sampleSlug,
          sampleThumbnailUrl: sampleSlug ? this.getThumbnailUrl(sampleSlug) : "",
          subcategories,
        };
      });

    const catFilter = (opts?.category || "").trim();
    const subFilter = currentSubcategory((opts?.subcategory || "").trim());
    const q = (opts?.q || "").trim().toLowerCase();
    const translate = opts?.translated ? this.searchTranslator : null;
    const filtered = combined.filter((item) => {
      if (catFilter && catFilter !== "all" && item.category !== catFilter) return false;
      if (subFilter && subFilter !== "all" && item.subcategory !== subFilter) return false;
      if (!q) return true;
      if (translate && [item.title, item.category, item.subcategory, item.summary, item.useCase].some((text) => translate(text)?.toLowerCase().includes(q))) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.useCase.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.subcategory.toLowerCase().includes(q) ||
        item.approximateDimensionsMm.toLowerCase().includes(q)
      );
    });

    const sort = opts?.sort || "recommended";
    if (sort === "top") {
      filtered.sort((a, b) => {
        const sa = a.likesCount * 4 + a.savesCount * 3 + a.makesCount * 5 + (a.isFlagship ? 2 : 0);
        const sb = b.likesCount * 4 + b.savesCount * 3 + b.makesCount * 5 + (b.isFlagship ? 2 : 0);
        if (sb !== sa) return sb - sa;
        return a.baseIndex - b.baseIndex;
      });
    } else if (sort === "popular") {
      filtered.sort((a, b) => {
        const sa = a.savesCount * 4 + a.makesCount * 6 + a.likesCount * 3 + (a.isFlagship ? 14 : 0);
        const sb = b.savesCount * 4 + b.makesCount * 6 + b.likesCount * 3 + (b.isFlagship ? 14 : 0);
        if (sb !== sa) return sb - sa;
        const cA = CANONICAL_CATALOG_CATEGORIES.indexOf(a.category as any);
        const cB = CANONICAL_CATALOG_CATEGORIES.indexOf(b.category as any);
        return ((a.baseIndex * 7) % 53) * 10 + cA - (((b.baseIndex * 7) % 53) * 10 + cB);
      });
    } else if (sort === "for_you") {
      filtered.sort((a, b) => {
        const affA = eng.preferredCategories.get(a.category) || 0;
        const affB = eng.preferredCategories.get(b.category) || 0;
        const scoreA = affA * 10 + a.likesCount * 3 + a.savesCount * 2 + a.makesCount * 4 + (a.isFlagship ? 12 : 0);
        const scoreB = affB * 10 + b.likesCount * 3 + b.savesCount * 2 + b.makesCount * 4 + (b.isFlagship ? 12 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        const catIdxA = CANONICAL_CATALOG_CATEGORIES.indexOf(a.category as any);
        const catIdxB = CANONICAL_CATALOG_CATEGORIES.indexOf(b.category as any);
        return (a.baseIndex % 40) * 10 + catIdxA - ((b.baseIndex % 40) * 10 + catIdxB);
      });
    } else if (sort === "newest") {
      filtered.sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || "") || b.baseIndex - a.baseIndex);
    } else if (sort === "recommended" && (!catFilter || catFilter === "all") && !q) {
      // Showcase diverse flagship 3D models across ALL 9 categories on Home & Page 1
      const heroOrder = new Map<string, number>([
        ["gadget-spielwuerfel-d6-snap-kaefig", 1],
        ["din-warnschild-heisse-duese-3d-drucker", 2],
        ["gridfinity-box-2x1-4u-beschriftet", 3],
        ["gadget-schachfigur-springer-caddy", 4],
        ["hinge-box-klassisch", 5],
        ["skadis-universal-j-haken-verstaerkt", 6],
        ["din-verbotsschild-rauchen-verboten-p002", 7],
        ["klemmbaustein-set-stiftehalter", 8],
        ["gadget-gyro-fidget-3-ringe-clip", 9],
        ["kabel-clip-4-fach-schraublaschen", 10],
        ["makers-mark-handstempel-rund", 11],
        ["pilzkopf-wechselanhaenger", 12],
        ["din-rettungsschild-erste-hilfe-e003", 13],
        ["gridfinity-grundplatte-3x3-magnet", 14],
        ["gadget-einkaufschip-1eur-quick-release", 15],
        ["pflanzenschild-erdbeere", 16],
        ["hinge-box-herz", 17],
        ["verein-pokal-podest-schwarz-weiss-gruen", 18],
        ["hinweisschild-keine-werbung-briefkasten", 19],
        ["skadis-ablagebox-92x52-beschriftet", 20],
        ["gadget-signalpfeife-akustik-holster", 21],
        ["plaetzchenform-herz-mit-stempel", 22],
        ["kisten-labelclip-eurobox-schrauben", 23],
        ["spiel-pokerchip-klassisch", 3.1],
        ["spiel-wuerfel-set-rollenspiel", 7.1],
        ["spiel-wuerfelturm-burg", 12.1],
        ["spiel-pokerchip-airless", 18.1],
        ["gadget-taschen-handystaender-kabelwickler", 24],
        ["klemmbaustein-basis-2x4", 25],
        ["bedienknopf-d-welle-6mm", 26],
        ["tuerschild-einlage-140x42", 27],
        ["din-gebotsschild-schutzbrille-tragen-m004", 28],
        ["kabel-markierfahne-3d-drucker-kabelbinder", 29],
        ["werkstatt-beschriftung-80x28", 30],
      ]);
      const catCounters = new Map<string, number>();
      const catRank = new Map<string, number>();
      for (const it of filtered) {
        const cIdx = CANONICAL_CATALOG_CATEGORIES.indexOf(it.category as any);
        const slot = catCounters.get(it.category) || 0;
        catCounters.set(it.category, slot + 1);
        catRank.set(it.slug, slot * 16 + (cIdx >= 0 ? cIdx : 8));
      }
      filtered.sort((a, b) => {
        const ha = heroOrder.get(a.slug);
        const hb = heroOrder.get(b.slug);
        if (ha !== undefined && hb !== undefined) return ha - hb;
        if (ha !== undefined) return -1;
        if (hb !== undefined) return 1;
        if (a.isFlagship !== b.isFlagship) return a.isFlagship ? -1 : 1;
        return (catRank.get(a.slug) ?? 0) - (catRank.get(b.slug) ?? 0);
      });
    }

    // The workshop's own test piece stays available, but never opens the list for visitors.
    const testPiece = filtered.findIndex((item) => item.slug === REFERENCE_TEST_PIECE_SLUG);
    if (testPiece >= 0) filtered.push(...filtered.splice(testPiece, 1));

    const total = filtered.length;
    const limit = opts?.limit === "all" ? Math.max(1, total) : Math.max(1, Math.min(100, Math.round(Number(opts?.limit) || 48)));
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.max(1, Math.min(totalPages, Math.round(Number(opts?.page) || 1)));
    const start = (page - 1) * limit;
    const slice = filtered.slice(start, start + limit);

    return {
      items: slice.map(({ thumbKey, isFlagship: _f, baseIndex: _i, ...meta }) => ({
        ...meta,
        thumbnailUrl: buildCatalogThumbnailUrl(meta.slug, thumbKey()),
        ...(opts?.viewerUserId
          ? {
              likedByMe: eng.likedByMe.has(meta.slug),
              savedByMe: eng.savedByMe.has(meta.slug),
            }
          : {}),
      })),
      total,
      totalAll: combined.length,
      page,
      limit,
      totalPages,
      categories,
      sort,
    };
  }

  /** Picks a genuinely random published catalog model (respects optional category, subcategory, search q & excludeSlug) */
  public getRandomPublicCollection(opts?: { category?: string; subcategory?: string; q?: string; translated?: boolean; excludeSlug?: string }) {
    const dbRows = this.db.db
      .prepare(
        `SELECT slug, module_id, title, summary, use_case, category, approximate_dimensions_mm
         FROM public_catalog_entries WHERE status = 'published'`
      )
      .all() as Array<Record<string, unknown>>;

    const seen = new Set<string>();
    const pool: Array<{
      slug: string;
      title: string;
      summary: string;
      useCase: string;
      category: string;
      subcategory: string;
      approximateDimensionsMm: string;
    }> = [];

    for (const r of dbRows) {
      const slug = String(r.slug);
      seen.add(slug);
      const cat = normalizeCatalogCategory(String(r.category), String(r.module_id));
      pool.push({
        slug,
        title: publicText(String(r.title)),
        summary: publicText(String(r.summary)),
        useCase: publicText(String(r.use_case)),
        category: cat,
        subcategory: normalizeCatalogSubcategory(String(r.category), cat, slug),
        approximateDimensionsMm: dimensionsText(publicText(String(r.approximate_dimensions_mm))),
      });
    }
    for (const v of this.virtualEntries) {
      if (seen.has(v.slug)) continue;
      const cat = normalizeCatalogCategory(v.category, v.moduleId);
      pool.push({
        slug: v.slug,
        title: v.title,
        summary: v.summary,
        useCase: v.useCase,
        category: cat,
        subcategory: normalizeCatalogSubcategory(v.subcategory || v.category, cat, v.slug),
        approximateDimensionsMm: v.approximateDimensionsMm,
      });
    }

    const catFilter = (opts?.category || "").trim();
    const subFilter = currentSubcategory((opts?.subcategory || "").trim());
    const q = (opts?.q || "").trim().toLowerCase();
    const translate = opts?.translated ? this.searchTranslator : null;
    const excl = (opts?.excludeSlug || "").trim();
    let matching = pool.filter((it) => {
      if (catFilter && catFilter !== "all" && it.category !== catFilter) return false;
      if (subFilter && subFilter !== "all" && it.subcategory !== subFilter) return false;
      if (!q) return true;
      if (translate && [it.title, it.category, it.subcategory, it.summary, it.useCase].some((text) => translate(text)?.toLowerCase().includes(q))) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.summary.toLowerCase().includes(q) ||
        it.useCase.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.subcategory.toLowerCase().includes(q)
      );
    });
    if (matching.length > 1 && excl) {
      matching = matching.filter((it) => it.slug !== excl);
    }
    if (matching.length === 0) return null;
    const picked = matching[Math.floor(Math.random() * matching.length)]!;
    return {
      ...picked,
      thumbnailUrl: this.getThumbnailUrl(picked.slug),
    };
  }

  public getPublicCollectionDetail(slug: string, viewerUserId?: string) {
    const likesCount = (
      this.db.db.prepare("SELECT COUNT(*) as cnt FROM catalog_likes WHERE slug = ?").get(slug) as { cnt: number }
    ).cnt;
    const savesCount = (
      this.db.db.prepare("SELECT COUNT(*) as cnt FROM saved_items WHERE item_type = 'catalog_model' AND target_id = ?").get(slug) as { cnt: number }
    ).cnt;
    const viewerFlags = viewerUserId
      ? {
          likedByMe: Boolean(
            this.db.db.prepare("SELECT 1 FROM catalog_likes WHERE slug = ? AND user_id = ?").get(slug, viewerUserId)
          ),
          savedByMe: Boolean(
            this.db.db
              .prepare("SELECT 1 FROM saved_items WHERE user_id = ? AND item_type = 'catalog_model' AND target_id = ?")
              .get(viewerUserId, slug)
          ),
        }
      : {};

    const dbRow = this.db.db
      .prepare(
        `SELECT slug, module_id, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, published_at
         FROM public_catalog_entries WHERE slug = ?`
      )
      .get(slug) as Record<string, unknown> | undefined;
    if (dbRow) {
      if (String(dbRow.status) !== "published") return null;
      const cat = normalizeCatalogCategory(String(dbRow.category), String(dbRow.module_id));
      return {
        slug: String(dbRow.slug),
        moduleId: String(dbRow.module_id),
        title: publicText(String(dbRow.title)),
        summary: publicText(String(dbRow.summary)),
        useCase: publicText(String(dbRow.use_case)),
        category: cat,
        subcategory: normalizeCatalogSubcategory(String(dbRow.category), cat, String(dbRow.slug)),
        approximateDimensionsMm: dimensionsText(publicText(String(dbRow.approximate_dimensions_mm))),
        thumbnailUrl: buildCatalogThumbnailUrl(String(dbRow.slug), this.rowThumbnailKey(dbRow.recipe_snapshot_json)),
        previewSvg: this.renderRowPreview(dbRow),
        license: String(dbRow.license),
        publishedAt: dbRow.published_at ? String(dbRow.published_at) : null,
        likesCount,
        savesCount,
        ...viewerFlags,
      };
    }
    const v = this.virtualBySlug.get(slug);
    if (!v) return null;
    const cat = normalizeCatalogCategory(v.category, v.moduleId);
    return {
      slug: v.slug,
      moduleId: v.moduleId,
      title: v.title,
      summary: v.summary,
      useCase: v.useCase,
      category: cat,
      subcategory: normalizeCatalogSubcategory(v.subcategory || v.category, cat, v.slug),
      approximateDimensionsMm: v.approximateDimensionsMm,
      thumbnailUrl: buildCatalogThumbnailUrl(v.slug, thumbnailKey(JSON.stringify(v.parameters))),
      previewSvg: renderIsometricModelPreviewSvg(v.moduleId, v.parameters as Record<string, any>, v.approximateDimensionsMm),
      license: v.license,
      publishedAt: v.publishedAt,
      likesCount,
      savesCount,
      ...viewerFlags,
    };
  }

  /**
   * Returns the published recipe snapshot for the stateless public collection customizer (guests + members).
   * Strictly limited to published catalog entries; never touches private projects or user data.
   */
  public getPublishedRecipeForPublicCustomizer(slug: string) {
    const row = this.db.db
      .prepare("SELECT slug, title, module_id, module_version, recipe_snapshot_json, status FROM public_catalog_entries WHERE slug = ?")
      .get(slug) as Record<string, unknown> | undefined;
    if (row) {
      if (String(row.status) !== "published") return null;
      const recipe = JSON.parse(String(row.recipe_snapshot_json)) as { parameters: Record<string, unknown> };
      return {
        slug: String(row.slug),
        title: String(row.title),
        moduleId: String(row.module_id),
        moduleVersion: String(row.module_version),
        parameters: recipe.parameters,
      };
    }
    const v = this.virtualBySlug.get(slug);
    if (!v) return null;
    return {
      slug: v.slug,
      title: v.title,
      moduleId: v.moduleId,
      moduleVersion: v.moduleVersion,
      parameters: structuredClone(v.parameters),
    };
  }

  /**
   * Copies a published public catalog entry as a private project for an authenticated active user (F04).
   */
  /** `parameters`: values changed in the guest editor; they pass the same checks as any other new project. */
  public copyPublicTemplateForMember(actor: AuthActor, slug: string, projects: ProjectService, parameters?: Record<string, unknown>) {
    this.policy.assert(actor, "project.write.own");
    const row = this.db.db
      .prepare("SELECT * FROM public_catalog_entries WHERE slug = ?")
      .get(slug) as Record<string, unknown> | undefined;
    if (row) {
      if (String(row.status) !== "published") {
        const err = new Error("CORE.TEMPLATE_WITHDRAWN: Diese Vorlage ist nicht mehr verfügbar oder wurde zurückgezogen.");
        (err as Error & { statusCode?: number }).statusCode = 404;
        throw err;
      }
      const recipe = JSON.parse(String(row.recipe_snapshot_json)) as { parameters: Record<string, unknown> };
      return projects.create(actor, {
        title: `${String(row.title)} (Kopie)`,
        moduleId: String(row.module_id),
        moduleVersion: String(row.module_version),
        parameters: parameters ?? recipe.parameters,
        sourceOrigin: {
          publicCatalogSlug: slug,
          templateId: String(row.template_id),
          templateRevisionId: String(row.template_revision_id),
        },
      });
    }
    const v = this.virtualBySlug.get(slug);
    if (!v) {
      const err = new Error("CORE.TEMPLATE_WITHDRAWN: Diese Vorlage ist nicht mehr verfügbar oder wurde zurückgezogen.");
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }
    return projects.create(actor, {
      title: `${v.title} (Kopie)`,
      moduleId: v.moduleId,
      moduleVersion: v.moduleVersion,
      parameters: parameters ?? structuredClone(v.parameters),
      sourceOrigin: {
        publicCatalogSlug: v.slug,
        templateId: v.templateId,
        templateRevisionId: `${v.templateId}-v1`,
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

const MAX_COMMENT_CHARS = 2000;
const MAX_APPEAL_CHARS = 4000;
const COMMENTS_PER_PAGE = 20;

const postPath = (postId: string) => `/app/community/posts/${encodeURIComponent(postId)}`;
const decisionPath = (decisionId: string) => `/app/decisions?id=${encodeURIComponent(decisionId)}`;
const OWN_COLLECTIONS_PATH = "/app/community?tab=saved";

function readCollectionTitle(raw: unknown): string {
  const title = String(raw ?? "").trim();
  if (title.length < 2 || title.length > 90) {
    throw new Error("CORE.COLLECTION_TITLE_INVALID: Titel der Kollektion muss zwischen 2 und 90 Zeichen lang sein.");
  }
  return title;
}

function openCollectionReview(db: ForgeDatabase, collectionId: string, ownerId: string, urgent: boolean, now: string): void {
  const open = db.db
    .prepare(
      `SELECT 1 FROM moderation_cases
       WHERE target_id = ? AND category = 'user_collection_review' AND case_state NOT IN ('decided', 'closed')`
    )
    .get(collectionId);
  if (open) return;
  db.db
    .prepare(
      `INSERT INTO moderation_cases (id, case_type, target_id, subject_author_id, category, priority, case_state, created_at, updated_at)
       VALUES (?, 'report', ?, ?, 'user_collection_review', ?, 'open', ?, ?)`
    )
    .run(randomUUID(), collectionId, ownerId, urgent ? "urgent" : "high", now, now);
}

export class CommunityService {
  constructor(
    private readonly db: ForgeDatabase,
    private readonly policy: PolicyService,
    private readonly projects: ProjectService,
    private readonly refObjects: ReferenceObjectService,
    private readonly store: ObjectStore,
    private readonly safety?: SafetyService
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
      rightsConfirmed?: boolean;
      requireRightsConfirmation?: boolean;
    }
  ) {
    this.policy.assert(actor, "submission.create.own", { restrictionScope: "community_submit" });
    if (this.safety && (input.requireRightsConfirmation || input.rightsConfirmed === false)) {
      this.safety.assertRightsConfirmed(input.rightsConfirmed, "die Community-Veröffentlichung");
    }
    const proj = this.projects.openProject(actor, input.projectId);
    if (proj.ownerId !== actor.userId) {
      throw new Error("CORE.FORBIDDEN_OWNERSHIP: Nur eigene Projekte dürfen eingereicht werden.");
    }
    const rev = this.projects.getAccessibleRevision(proj, input.revisionId);
    const sourceRevId = rev.revisionId;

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
    const safeCoverImageUrl = this.isUpload(rawCover, actor.userId!) ? rawCover : "";

    const submissionId = randomUUID();
    const caseId = randomUUID();
    const now = new Date().toISOString();

    const safetyResult = this.safety?.checkAndLog(
      actor,
      "community_submit",
      [input.title, input.description, ...(input.tags ?? []), ...extractUserTextFromParameters(scrubbedParameters)],
      { targetId: submissionId, logTrademark: true }
    );
    const casePriority = safetyResult?.requiresReview
      ? "urgent"
      : safetyResult?.hasTrademarkNotice
        ? "high"
        : "normal";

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
           VALUES (?, 'submission', ?, ?, ?, 'de', ?, ?, 'open', ?, ?)`
        )
        .run(caseId, submissionId, actor.userId!, rev.moduleId, input.category, casePriority, now, now);

      // The changes the moderation asked for are here, nobody waits for the earlier case any more
      this.db.db
        .prepare(
          `UPDATE moderation_cases SET case_state = 'closed', version_counter = version_counter + 1, updated_at = ?
           WHERE case_type = 'submission' AND case_state = 'awaiting_author'
             AND target_id IN (SELECT id FROM community_submissions WHERE project_id = ? AND author_id = ?)`
        )
        .run(now, input.projectId, actor.userId!);

      if (this.safety && input.rightsConfirmed === true) {
        this.safety.recordRightsConfirmation(actor, "community_submit", submissionId);
      }
    });

    return {
      submissionId,
      caseId,
      publicationRevisionId,
      snapshotDigest,
      submissionState: "submitted" as SubmissionState,
      priority: casePriority,
      safetyNotices: safetyResult?.issues || [],
    };
  }

  public withdrawSubmission(actor: AuthActor, submissionId: string) {
    const row = this.db.db
      .prepare("SELECT author_id, submission_state FROM community_submissions WHERE id = ?")
      .get(submissionId) as { author_id: string; submission_state: SubmissionState } | undefined;
    if (!row) throw new Error("CORE.SUBMISSION_NOT_FOUND");
    if (row.author_id !== actor.userId) throw new Error("CORE.FORBIDDEN_OWNERSHIP");
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.db
        .prepare("UPDATE community_submissions SET submission_state = 'withdrawn', version_counter = version_counter + 1, updated_at = ? WHERE id = ?")
        .run(now, submissionId);
      this.db.db
        .prepare("UPDATE moderation_cases SET case_state = 'closed', updated_at = ? WHERE target_id = ? AND case_type = 'submission'")
        .run(now, submissionId);
      const post = this.db.db
        .prepare("UPDATE community_posts SET publication_state = 'withdrawn', updated_at = ? WHERE submission_id = ? AND publication_state != 'withdrawn' RETURNING id")
        .get(now, submissionId) as { id: string } | undefined;
      if (post) emitEvent(this.db, "PublicationChanged", post.id, { postId: post.id, publicationState: "withdrawn" });
    });
    return { submissionState: "withdrawn" as SubmissionState };
  }

  public listOwnSubmissions(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    const rows = this.db.db
      .prepare(
        `SELECT s.*, p.title as project_title, p.module_id, cp.id as post_id, cp.publication_state
         FROM community_submissions s LEFT JOIN projects p ON p.id = s.project_id
         LEFT JOIN community_posts cp ON cp.submission_id = s.id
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
      postId: r.post_id ? String(r.post_id) : null,
      publicationState: r.publication_state ? String(r.publication_state) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  /**
   * Privacy-safe member profile view (only published community posts, public collections, print makes & public bio; NEVER private email or private projects).
   */
  public getMemberProfile(actor: AuthActor, targetUserId: string, catalog?: CatalogService) {
    this.policy.assert(actor, "community.read");
    const u = this.db.db
      .prepare("SELECT id, display_name, role, profile_bio, avatar_url, created_at, account_state FROM users WHERE id = ?")
      .get(targetUserId) as Record<string, unknown> | undefined;
    if (!u || u.account_state === "suspended") {
      throw new Error("CORE.ACCOUNT_NOT_FOUND: Mitgliederprofil nicht gefunden.");
    }
    const posts = this.listPublishedPosts(actor).filter((p) => p.authorId === targetUserId);
    const collections = this.listUserCollections(actor, { scope: "all" }, catalog).filter(
      (c) => c.ownerId === targetUserId && (c.visibility === "public" || targetUserId === actor.userId)
    );
    const makes = this.listMakes(actor, catalog, { authorId: targetUserId, limit: 30 }).items;
    const totalLikes =
      posts.reduce((acc, p) => acc + p.likesCount, 0) + collections.reduce((acc, c) => acc + c.likesCount, 0);
    const totalRemixes = posts.reduce((acc, p) => acc + p.remixesCount, 0);
    const followersCount = (
      this.db.db.prepare("SELECT COUNT(*) as cnt FROM user_follows WHERE followee_id = ?").get(targetUserId) as {
        cnt: number;
      }
    ).cnt;
    const followingCount = (
      this.db.db.prepare("SELECT COUNT(*) as cnt FROM user_follows WHERE follower_id = ?").get(targetUserId) as {
        cnt: number;
      }
    ).cnt;
    const followedByMe = Boolean(
      actor.userId &&
        actor.userId !== targetUserId &&
        this.db.db
          .prepare("SELECT 1 FROM user_follows WHERE follower_id = ? AND followee_id = ?")
          .get(actor.userId, targetUserId)
    );
    return {
      member: {
        id: String(u.id),
        displayName: String(u.display_name),
        role: String(u.role),
        bio: String(u.profile_bio || ""),
        avatarUrl: String(u.avatar_url || ""),
        createdAt: String(u.created_at),
      },
      followedByMe,
      stats: {
        publishedCount: posts.length,
        collectionsCount: collections.length,
        makesCount: makes.length,
        totalLikes,
        totalRemixes,
        followersCount: Number(followersCount),
        followingCount: Number(followingCount),
      },
      posts,
      collections,
      makes,
    };
  }

  public toggleFollowMaker(actor: AuthActor, targetUserId: string) {
    this.policy.assert(actor, "community.react");
    if (actor.userId === targetUserId) {
      throw new Error("CORE.FOLLOW_SELF_FORBIDDEN: Du kannst dir nicht selbst folgen.");
    }
    const target = this.db.db
      .prepare("SELECT id, display_name, account_state FROM users WHERE id = ?")
      .get(targetUserId) as { id: string; display_name: string; account_state: string } | undefined;
    if (!target || target.account_state !== "active") {
      throw new Error("CORE.ACCOUNT_NOT_FOUND: Maker-Profil nicht gefunden.");
    }
    const existing = this.db.db
      .prepare("SELECT 1 FROM user_follows WHERE follower_id = ? AND followee_id = ?")
      .get(actor.userId!, targetUserId);
    let following = false;
    this.db.transaction(() => {
      if (existing) {
        this.db.db
          .prepare("DELETE FROM user_follows WHERE follower_id = ? AND followee_id = ?")
          .run(actor.userId!, targetUserId);
        following = false;
      } else {
        this.db.db
          .prepare("INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)")
          .run(actor.userId!, targetUserId, new Date().toISOString());
        following = true;
      }
    });
    if (following) {
      const actorRow = this.db.db.prepare("SELECT display_name FROM users WHERE id = ?").get(actor.userId!) as { display_name: string } | undefined;
      const actorName = actorRow?.display_name || "Ein Maker";
      this.db.db
        .prepare("INSERT INTO notifications (id, user_id, kind, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(
          randomUUID(),
          targetUserId,
          "community.new_follower",
          "Neuer Follower in der Community",
          `${actorName} folgt jetzt deinen 3D-Modellen & Kollektionen.`,
          `/app/members/${actor.userId}`,
          new Date().toISOString()
        );
    }
    const followersCount = (
      this.db.db.prepare("SELECT COUNT(*) as cnt FROM user_follows WHERE followee_id = ?").get(targetUserId) as {
        cnt: number;
      }
    ).cnt;
    return { targetUserId, following, followersCount: Number(followersCount) };
  }

  public listTopMakers(actor: AuthActor, limit = 12) {
    this.policy.assert(actor, "community.read");
    const followedSet = new Set(
      (
        this.db.db
          .prepare("SELECT followee_id FROM user_follows WHERE follower_id = ?")
          .all(actor.userId!) as Array<{ followee_id: string }>
      ).map((r) => r.followee_id)
    );
    const rows = this.db.db
      .prepare(
        `SELECT
           u.id,
           u.display_name,
           u.profile_bio,
           u.avatar_url,
           u.created_at,
           (SELECT COUNT(*) FROM community_posts p WHERE p.author_id = u.id AND p.publication_state = 'published') as posts_count,
           (SELECT COALESCE(SUM(p.likes_count), 0) FROM community_posts p WHERE p.author_id = u.id AND p.publication_state = 'published') as post_likes,
           (SELECT COUNT(*) FROM user_collections c WHERE c.owner_id = u.id AND c.visibility = 'public' AND COALESCE(c.moderation_status,'approved') = 'approved') as cols_count,
           (SELECT COUNT(*) FROM community_makes m WHERE m.author_id = u.id AND m.moderation_status = 'approved') as makes_count,
           (SELECT COUNT(*) FROM user_follows f WHERE f.followee_id = u.id) as followers_count
         FROM users u
         WHERE u.account_state = 'active'`
      )
      .all() as Array<Record<string, unknown>>;

    return rows
      .map((r) => {
        const id = String(r.id);
        const publishedCount = Number(r.posts_count || 0);
        const collectionsCount = Number(r.cols_count || 0);
        const makesCount = Number(r.makes_count || 0);
        const totalLikes = Number(r.post_likes || 0);
        const followersCount = Number(r.followers_count || 0);
        const score = publishedCount * 6 + collectionsCount * 4 + makesCount * 5 + totalLikes * 2 + followersCount * 5;
        return {
          id,
          displayName: String(r.display_name),
          bio: String(r.profile_bio || ""),
          avatarUrl: String(r.avatar_url || ""),
          publishedCount,
          collectionsCount,
          makesCount,
          totalLikes,
          followersCount,
          followedByMe: followedSet.has(id),
          isSelf: id === actor.userId,
          score,
        };
      })
      .filter((m) => m.score > 0 || m.followedByMe)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(40, limit)))
      .map(({ score: _s, ...rest }) => rest);
  }

  public createMake(
    actor: AuthActor,
    catalog: CatalogService,
    input: {
      targetType: "catalog_model" | "community_post";
      targetId: string;
      printerName?: string;
      materialName?: string;
      nozzleMm?: number;
      fitRating?: "perfect" | "slightly_tight" | "slightly_loose" | "needs_tuning";
      printNote?: string;
      photoUrl?: string;
    }
  ) {
    this.policy.assert(actor, "community.contribute", { restrictionScope: "community_post" });
    const targetType = input.targetType === "community_post" ? "community_post" : "catalog_model";
    const targetId = String(input.targetId || "").trim();
    if (!targetId) throw new Error("CORE.TARGET_REQUIRED: Zielmodell fehlt.");

    let postAuthorId: string | null = null;
    let targetTitle = targetId;
    if (targetType === "catalog_model") {
      const catItem = catalog.getPublicCollectionDetail(targetId);
      if (!catItem) throw new Error("CORE.TEMPLATE_NOT_FOUND: Katalogmodell nicht gefunden.");
      targetTitle = catItem.title;
    } else {
      const post = this.db.db
        .prepare("SELECT id, author_id, title FROM community_posts WHERE id = ? AND publication_state = 'published'")
        .get(targetId) as { id: string; author_id: string; title: string } | undefined;
      if (!post) throw new Error("CORE.POST_NOT_FOUND: Community-Beitrag nicht gefunden.");
      postAuthorId = post.author_id;
      targetTitle = post.title;
    }

    const printerName = String(input.printerName ?? "").trim().slice(0, 60) || "3D-Drucker";
    const materialName = String(input.materialName || "PLA").trim().slice(0, 40) || "PLA";
    const nozzleRaw = Number(input.nozzleMm);
    const nozzleMm = Number.isFinite(nozzleRaw) ? Math.min(1.2, Math.max(0.15, nozzleRaw)) : 0.4;
    const validFits = ["perfect", "slightly_tight", "slightly_loose", "needs_tuning"] as const;
    const fitRating = validFits.includes(input.fitRating as any) ? input.fitRating! : "perfect";
    const printNote = String(input.printNote || "").trim().slice(0, 240);
    const photoUrl = String(input.photoUrl || "").trim().slice(0, 600);
    if (photoUrl && !this.isUpload(photoUrl, actor.userId!)) {
      throw new Error("CORE.INVALID_IMAGE_URL: Bitte lade dein Druckfoto hoch. Adressen anderer Websites sind nicht möglich.");
    }

    if (this.safety && printNote) {
      this.safety.checkAndLog(actor, "community_make", [printNote, printerName, materialName], { targetId });
    }

    const actorRow = this.db.db.prepare("SELECT display_name FROM users WHERE id = ?").get(actor.userId!) as { display_name: string } | undefined;
    const actorName = actorRow?.display_name || "Maker";

    const id = `make-${randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO community_makes (id, author_id, target_type, target_id, printer_name, material_name, nozzle_mm, fit_rating, print_note, photo_url, moderation_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?)`
      )
      .run(id, actor.userId!, targetType, targetId, printerName, materialName, nozzleMm, fitRating, printNote, photoUrl, now);

    if (postAuthorId && postAuthorId !== actor.userId) {
      const notification = {
        kind: "community.new_make",
        title: "Dein 3D-Modell wurde nachgedruckt!",
        body: `${actorName} hat „${targetTitle}“ auf ${printerName} (${materialName}) gedruckt.`,
        link: postPath(targetId),
        actorId: actor.userId!,
      };
      insertNotification(this.db, postAuthorId, notification, now);
    }

    return {
      id,
      authorId: actor.userId!,
      authorName: actorName,
      targetType,
      targetId,
      targetTitle,
      printerName,
      materialName,
      nozzleMm,
      fitRating,
      printNote,
      photoUrl,
      createdAt: now,
    };
  }

  /** Only pictures uploaded here are shown, and only their owner can attach them. */
  private isUpload(url: string, ownerId?: string): boolean {
    const row = this.db.db.prepare("SELECT owner_id FROM media_uploads WHERE url = ?").get(url) as { owner_id: string } | undefined;
    return Boolean(row && (!ownerId || row.owner_id === ownerId));
  }

  public deleteMake(actor: AuthActor, makeId: string) {
    this.policy.assert(actor, "community.read");
    const row = this.db.db
      .prepare("SELECT id, author_id, photo_url FROM community_makes WHERE id = ?")
      .get(makeId) as { id: string; author_id: string; photo_url: string } | undefined;
    if (!row) throw new Error("CORE.MAKE_NOT_FOUND: Nachdruck-Eintrag nicht gefunden.");
    const isModOrAdmin = actor.role === "admin" || actor.role === "moderator";
    if (row.author_id !== actor.userId && !isModOrAdmin) {
      throw new Error("CORE.FORBIDDEN: Nur eigene Nachdrucke dürfen gelöscht werden.");
    }
    this.db.db.prepare("DELETE FROM community_makes WHERE id = ?").run(makeId);
    return { deleted: true, id: makeId, photo: { ownerId: row.author_id, url: row.photo_url } };
  }

  public listMakes(
    actor: AuthActor,
    catalog?: CatalogService,
    opts?: {
      targetType?: "catalog_model" | "community_post";
      targetId?: string;
      authorId?: string;
      material?: string;
      fitRating?: string;
      limit?: number;
    }
  ) {
    this.policy.assert(actor, "community.read");
    const rows = this.db.db
      .prepare(
        `SELECT m.*, u.display_name as author_name
         FROM community_makes m
         JOIN users u ON u.id = m.author_id
         WHERE m.moderation_status = 'approved'
         ORDER BY m.created_at DESC
         LIMIT 300`
      )
      .all() as Array<Record<string, unknown>>;

    const filtered = rows.filter((r) => {
      if (opts?.targetType && String(r.target_type) !== opts.targetType) return false;
      if (opts?.targetId && String(r.target_id) !== opts.targetId) return false;
      if (opts?.authorId && String(r.author_id) !== opts.authorId) return false;
      if (opts?.material && opts.material !== "all" && String(r.material_name).toLowerCase() !== opts.material.toLowerCase()) {
        return false;
      }
      if (opts?.fitRating && opts.fitRating !== "all" && String(r.fit_rating) !== opts.fitRating) return false;
      return true;
    });

    const lim = Math.max(1, Math.min(120, opts?.limit || 40));
    const items = filtered.slice(0, lim).map((r) => {
      const targetType = String(r.target_type) as "catalog_model" | "community_post";
      const targetId = String(r.target_id);
      let targetTitle = targetId;
      let targetThumbnailUrl = "";
      let targetCategory = "";
      let targetExists: boolean;
      if (targetType === "catalog_model") {
        const d = catalog?.getPublicCollectionDetail(targetId);
        targetExists = Boolean(d);
        targetTitle = d?.title || targetId;
        targetThumbnailUrl = d?.thumbnailUrl ?? "";
        targetCategory = d?.category || "";
      } else {
        const found = this.db.db
          .prepare("SELECT title, category, cover_image_url, snapshot_digest, publication_state FROM community_posts WHERE id = ?")
          .get(targetId) as { title: string; category: string; cover_image_url: string; snapshot_digest: string; publication_state: string } | undefined;
        const p = found?.publication_state === "published" ? found : undefined;
        targetExists = Boolean(p);
        targetTitle = p ? p.title || targetId : !found ? "Gelöschter Beitrag" : "Nicht mehr veröffentlichter Beitrag";
        targetThumbnailUrl = p ? p.cover_image_url || buildCommunityPostThumbnailUrl(targetId, p.snapshot_digest) : "";
        targetCategory = p?.category || "";
      }
      return {
        id: String(r.id),
        authorId: String(r.author_id),
        authorName: String(r.author_name),
        targetType,
        targetId,
        targetTitle,
        targetThumbnailUrl,
        targetCategory,
        targetExists,
        printerName: String(r.printer_name),
        materialName: String(r.material_name),
        nozzleMm: Number(r.nozzle_mm),
        fitRating: String(r.fit_rating) as "perfect" | "slightly_tight" | "slightly_loose" | "needs_tuning",
        printNote: String(r.print_note || ""),
        // Addresses of other websites from earlier days would reveal the visitor's IP address to them
        photoUrl: this.isUpload(String(r.photo_url || "")) ? String(r.photo_url) : "",
        canDelete: String(r.author_id) === actor.userId || actor.role === "admin" || actor.role === "moderator",
        createdAt: String(r.created_at),
      };
    });

    const total = filtered.length;
    const perfectCount = filtered.filter((r) => String(r.fit_rating) === "perfect").length;
    const perfectPct = total > 0 ? Math.round((perfectCount / total) * 100) : null;
    return { items, total, perfectPct };
  }

  public listPublishedPosts(
    actor: AuthActor,
    opts?: {
      sort?: "for_you" | "top" | "recommended" | "newest" | "following" | "most_printed";
      category?: string;
      moduleId?: string;
      q?: string;
      postId?: string;
    }
  ) {
    this.policy.assert(actor, "community.read");
    const rows = this.db.db
      .prepare(
        `SELECT p.*, u.display_name as author_name,
                (SELECT COUNT(*) FROM community_comments c WHERE c.post_id = p.id AND c.hidden_at IS NULL) AS comments_count
         FROM community_posts p JOIN users u ON u.id = p.author_id
         WHERE p.publication_state = 'published' AND (?1 IS NULL OR p.id = ?1) ORDER BY p.created_at DESC`
      )
      .all(opts?.postId ?? null) as Array<Record<string, unknown>>;

    const likedSet = new Set(
      (
        this.db.db
          .prepare("SELECT post_id FROM community_reactions WHERE user_id = ? AND reaction = 'like'")
          .all(actor.userId!) as Array<{ post_id: string }>
      ).map((r) => r.post_id)
    );
    const savedSet = new Set(
      (
        this.db.db
          .prepare("SELECT target_id FROM saved_items WHERE user_id = ? AND item_type = 'community_post'")
          .all(actor.userId!) as Array<{ target_id: string }>
      ).map((r) => r.target_id)
    );
    const followedSet = new Set(
      (
        this.db.db
          .prepare("SELECT followee_id FROM user_follows WHERE follower_id = ?")
          .all(actor.userId!) as Array<{ followee_id: string }>
      ).map((r) => r.followee_id)
    );
    const saveCounts = new Map<string, number>();
    for (const r of this.db.db
      .prepare("SELECT target_id, COUNT(*) as cnt FROM saved_items WHERE item_type = 'community_post' GROUP BY target_id")
      .all() as Array<{ target_id: string; cnt: number }>) {
      saveCounts.set(r.target_id, Number(r.cnt));
    }
    const makesAgg = new Map<string, { total: number; perfect: number }>();
    for (const r of this.db.db
      .prepare(
        `SELECT target_id, COUNT(*) as cnt, SUM(CASE WHEN fit_rating = 'perfect' THEN 1 ELSE 0 END) as perf
         FROM community_makes
         WHERE target_type = 'community_post' AND moderation_status = 'approved'
         GROUP BY target_id`
      )
      .all() as Array<{ target_id: string; cnt: number; perf: number }>) {
      makesAgg.set(r.target_id, { total: Number(r.cnt), perfect: Number(r.perf || 0) });
    }

    // Build user affinity profile for "Für dich"
    const modAffinity = new Map<string, number>();
    const catAffinity = new Map<string, number>();
    for (const r of this.db.db
      .prepare("SELECT module_id, COUNT(*) as cnt FROM projects WHERE owner_id = ? AND trashed_at IS NULL GROUP BY module_id")
      .all(actor.userId!) as Array<{ module_id: string; cnt: number }>) {
      modAffinity.set(r.module_id, (modAffinity.get(r.module_id) || 0) + Number(r.cnt) * 3);
    }

    const mapped = rows.map((r) => {
      const id = String(r.id);
      const authorId = String(r.author_id);
      const moduleId = String(r.module_id);
      const category = String(r.category);
      const snapshot = JSON.parse(String(r.snapshot_json));
      const coverImageUrl = String(r.cover_image_url || "");
      if (likedSet.has(id)) {
        modAffinity.set(moduleId, (modAffinity.get(moduleId) || 0) + 5);
        catAffinity.set(category, (catAffinity.get(category) || 0) + 4);
      }
      if (savedSet.has(id)) {
        modAffinity.set(moduleId, (modAffinity.get(moduleId) || 0) + 4);
        catAffinity.set(category, (catAffinity.get(category) || 0) + 3);
      }
      const mk = makesAgg.get(id);
      const makesCount = mk?.total || 0;
      const perfectFitPct = mk && mk.total > 0 ? Math.round((mk.perfect / mk.total) * 100) : null;
      const originPostId = snapshot?.origin?.sourcePostId ? String(snapshot.origin.sourcePostId) : null;
      const originTitle = snapshot?.origin?.sourceTitle ? String(snapshot.origin.sourceTitle) : null;
      return {
        id,
        submissionId: String(r.submission_id),
        authorId,
        authorName: String(r.author_name),
        authorFollowedByMe: followedSet.has(authorId),
        moduleId,
        postKind: String(r.post_kind),
        title: String(r.title),
        description: String(r.description),
        category,
        tags: JSON.parse(String(r.tags_json)) as string[],
        license: String(r.license),
        coverImageUrl,
        thumbnailUrl: coverImageUrl || buildCommunityPostThumbnailUrl(id, String(r.snapshot_digest)),
        modelThumbnailUrl: buildCommunityPostThumbnailUrl(id, String(r.snapshot_digest)),
        snapshot,
        snapshotDigest: String(r.snapshot_digest),
        publicationState: String(r.publication_state) as PublicationState,
        publicCatalogRecommended: Boolean(r.public_catalog_recommended),
        likesCount: Number(r.likes_count),
        remixesCount: Number(r.remixes_count),
        savesCount: saveCounts.get(id) || 0,
        makesCount,
        commentsCount: Number(r.comments_count),
        perfectFitPct,
        originPostId,
        originTitle,
        likedByMe: likedSet.has(id),
        savedByMe: savedSet.has(id),
        createdAt: String(r.created_at),
      };
    });

    const catF = (opts?.category || "").trim();
    const modF = (opts?.moduleId || "").trim();
    const q = (opts?.q || "").trim().toLowerCase();
    const sort = opts?.sort || "newest";
    const filtered = mapped.filter((p) => {
      if (sort === "following" && !followedSet.has(p.authorId)) return false;
      if (catF && catF !== "all" && p.category !== catF) return false;
      if (modF && modF !== "all" && p.moduleId !== modF) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    if (sort === "top") {
      filtered.sort(
        (a, b) =>
          b.likesCount * 3 + b.makesCount * 5 + b.remixesCount * 4 + b.savesCount * 2 -
          (a.likesCount * 3 + a.makesCount * 5 + a.remixesCount * 4 + a.savesCount * 2)
      );
    } else if (sort === "most_printed") {
      filtered.sort((a, b) => b.makesCount - a.makesCount || b.likesCount - a.likesCount);
    } else if (sort === "recommended") {
      filtered.sort((a, b) => {
        const ra = (a.publicCatalogRecommended ? 40 : 0) + a.makesCount * 4 + a.likesCount * 2 + a.remixesCount * 3 + a.savesCount * 2;
        const rb = (b.publicCatalogRecommended ? 40 : 0) + b.makesCount * 4 + b.likesCount * 2 + b.remixesCount * 3 + b.savesCount * 2;
        return rb - ra;
      });
    } else if (sort === "for_you") {
      const nowMs = Date.now();
      const score = (p: (typeof filtered)[number]) => {
        const ageDays = Math.max(0, (nowMs - Date.parse(p.createdAt || "")) / 86_400_000);
        const freshness = Math.max(0, 14 - ageDays);
        return (
          (p.authorFollowedByMe ? 28 : 0) +
          (modAffinity.get(p.moduleId) || 0) * 6 +
          (catAffinity.get(p.category) || 0) * 5 +
          p.makesCount * 5 +
          p.likesCount * 3 +
          p.remixesCount * 4 +
          p.savesCount * 2 +
          (p.publicCatalogRecommended ? 15 : 0) +
          freshness
        );
      };
      filtered.sort((a, b) => score(b) - score(a));
    }
    return filtered;
  }

  public getPublishedPost(actor: AuthActor, postId: string) {
    const [post] = this.listPublishedPosts(actor, { postId });
    if (!post) throw new Error("CORE.POST_NOT_FOUND: Diesen Beitrag gibt es nicht mehr oder er ist gerade nicht sichtbar.");
    return post;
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
      .prepare("SELECT author_id, title FROM community_posts WHERE id = ? AND publication_state = 'published'")
      .get(postId) as { author_id: string; title: string } | undefined;
    if (!post) throw new Error("CORE.POST_NOT_FOUND: Diesen Beitrag gibt es nicht mehr oder er ist gerade nicht sichtbar.");
    const text = String(body ?? "").trim();
    if (!text || text.length > MAX_COMMENT_CHARS) {
      throw invalidInput(`CORE.COMMENT_INVALID: Ein Kommentar braucht zwischen 1 und ${MAX_COMMENT_CHARS} Zeichen.`);
    }
    this.safety?.checkAndLog(actor, "community_comment", [text], { targetId: postId });
    const id = randomUUID();
    const now = new Date().toISOString();
    const { display_name: authorName } = this.db.db.prepare("SELECT display_name FROM users WHERE id = ?").get(actor.userId!) as { display_name: string };
    this.db.transaction(() => {
      this.db.db
        .prepare("INSERT INTO community_comments (id, post_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(id, postId, actor.userId!, text, now);
      if (post.author_id === actor.userId) return;
      // One unread notification per person and post is enough, however much that person writes
      const link = postPath(postId);
      const waiting = this.db.db
        .prepare("SELECT 1 FROM notifications WHERE user_id = ? AND actor_id = ? AND kind = 'community.new_comment' AND link = ? AND read_at IS NULL")
        .get(post.author_id, actor.userId!, link);
      if (waiting) return;
      insertNotification(this.db, post.author_id, {
        kind: "community.new_comment",
        title: "Neuer Kommentar zu deinem Modell",
        body: `${authorName} hat „${post.title}“ kommentiert.`,
        link,
        actorId: actor.userId!,
      }, now);
    });
    return { commentId: id, createdAt: now, comment: { id, authorId: actor.userId!, authorName, body: text, createdAt: now, isOwn: true } };
  }

  /** Comments below a published post, newest first. `cursor` comes from the page before. */
  public listComments(actor: AuthActor, postId: string, cursor?: string) {
    this.policy.assert(actor, "community.read");
    if (!this.db.db.prepare("SELECT 1 FROM community_posts WHERE id = ? AND publication_state = 'published'").get(postId)) {
      throw new Error("CORE.POST_NOT_FOUND: Diesen Beitrag gibt es nicht mehr oder er ist gerade nicht sichtbar.");
    }
    const at = cursor ? cursor.indexOf("_") : -1;
    const [time, id] = cursor && at > 0 ? [cursor.slice(0, at), cursor.slice(at + 1)] : [null, null];
    const rows = this.db.db
      .prepare(
        `SELECT c.id, c.author_id, u.display_name, c.body, c.created_at
         FROM community_comments c JOIN users u ON u.id = c.author_id
         WHERE c.post_id = ?1 AND c.hidden_at IS NULL AND (?2 IS NULL OR (c.created_at, c.id) < (?2, ?3))
         ORDER BY c.created_at DESC, c.id DESC LIMIT ${COMMENTS_PER_PAGE + 1}`
      )
      .all(postId, time, id) as Array<{ id: string; author_id: string; display_name: string; body: string; created_at: string }>;
    const page = rows.slice(0, COMMENTS_PER_PAGE);
    const last = page[page.length - 1];
    const total = this.db.db.prepare("SELECT COUNT(*) AS n FROM community_comments WHERE post_id = ? AND hidden_at IS NULL").get(postId) as { n: number };
    const restriction = this.policy.hasActiveRestriction(actor.userId!, "community_comment");
    return {
      items: page.map((r) => ({
        id: r.id,
        authorId: r.author_id,
        authorName: r.display_name,
        body: r.body,
        createdAt: r.created_at,
        isOwn: r.author_id === actor.userId,
      })),
      total: Number(total.n),
      nextCursor: rows.length > page.length && last ? `${last.created_at}_${last.id}` : null,
      maxChars: MAX_COMMENT_CHARS,
      /** Set while this member may not write comments */
      restrictedUntil: restriction.active ? restriction.endsAt! : null,
    };
  }

  /** Members delete their own comments for good. Those of others are up to the moderation, which leaves a decision behind. */
  public deleteComment(actor: AuthActor, commentId: string) {
    this.policy.assert(actor, "account.manage.own");
    const row = this.db.db.prepare("SELECT author_id FROM community_comments WHERE id = ?").get(commentId) as { author_id: string } | undefined;
    if (!row) throw new Error("CORE.COMMENT_NOT_FOUND: Diesen Kommentar gibt es nicht mehr.");
    if (row.author_id !== actor.userId) throw new Error("CORE.FORBIDDEN_OWNERSHIP: Du kannst nur deine eigenen Kommentare löschen.");
    this.db.transaction(() => {
      this.db.db.prepare("DELETE FROM community_comments WHERE id = ?").run(commentId);
      this.db.db
        .prepare("UPDATE moderation_cases SET case_state = 'closed', updated_at = ? WHERE target_id = ? AND case_state != 'decided'")
        .run(new Date().toISOString(), commentId);
    });
    return { deleted: true, id: commentId };
  }

  public toggleReaction(actor: AuthActor, postId: string, reaction = "like") {
    this.policy.assert(actor, "community.react");
    const existing = this.db.db
      .prepare("SELECT 1 FROM community_reactions WHERE post_id = ? AND user_id = ? AND reaction = ?")
      .get(postId, actor.userId!, reaction);
    if (!existing && !this.db.db.prepare("SELECT 1 FROM community_posts WHERE id = ? AND publication_state = 'published'").get(postId)) {
      throw new Error("CORE.POST_NOT_FOUND");
    }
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

  public toggleSaveItem(
    actor: AuthActor,
    itemType: "catalog_model" | "community_post" | "user_collection",
    targetId: string
  ) {
    this.policy.assert(actor, "community.react");
    const existing = this.db.db
      .prepare("SELECT id FROM saved_items WHERE user_id = ? AND item_type = ? AND target_id = ?")
      .get(actor.userId!, itemType, targetId) as { id: string } | undefined;
    let active = false;
    this.db.transaction(() => {
      if (existing) {
        this.db.db.prepare("DELETE FROM saved_items WHERE id = ?").run(existing.id);
        active = false;
      } else {
        this.db.db
          .prepare("INSERT INTO saved_items (id, user_id, item_type, target_id, created_at) VALUES (?, ?, ?, ?, ?)")
          .run(randomUUID(), actor.userId!, itemType, targetId, new Date().toISOString());
        active = true;
      }
      if (itemType === "user_collection") {
        const cnt = (
          this.db.db
            .prepare("SELECT COUNT(*) as cnt FROM saved_items WHERE item_type = 'user_collection' AND target_id = ?")
            .get(targetId) as { cnt: number }
        ).cnt;
        this.db.db.prepare("UPDATE user_collections SET saves_count = ? WHERE id = ?").run(cnt, targetId);
      }
    });
    const savesCount = (
      this.db.db
        .prepare("SELECT COUNT(*) as cnt FROM saved_items WHERE item_type = ? AND target_id = ?")
        .get(itemType, targetId) as { cnt: number }
    ).cnt;
    return { itemType, targetId, active, savesCount };
  }

  public listSavedItems(actor: AuthActor, catalog: CatalogService) {
    this.policy.assert(actor, "community.read");
    const rows = this.db.db
      .prepare("SELECT item_type, target_id, created_at FROM saved_items WHERE user_id = ? ORDER BY created_at DESC")
      .all(actor.userId!) as Array<{ item_type: string; target_id: string; created_at: string }>;

    const catalogModels: Array<Record<string, unknown>> = [];
    const communityPosts: Array<Record<string, unknown>> = [];
    const userCollections: Array<Record<string, unknown>> = [];

    const allPosts = this.listPublishedPosts(actor);
    const postsById = new Map(allPosts.map((p) => [p.id, p]));
    const allCols = this.listUserCollections(actor, { scope: "all" }, catalog);
    const colsById = new Map(allCols.map((c) => [c.id, c]));

    for (const r of rows) {
      if (r.item_type === "catalog_model") {
        const d = catalog.getPublicCollectionDetail(r.target_id, actor.userId!);
        if (d) catalogModels.push({ ...d, savedAt: r.created_at });
      } else if (r.item_type === "community_post") {
        const p = postsById.get(r.target_id);
        if (p) communityPosts.push({ ...p, savedAt: r.created_at });
      } else if (r.item_type === "user_collection") {
        const c = colsById.get(r.target_id);
        if (c) userCollections.push({ ...c, savedAt: r.created_at });
      }
    }
    return { catalogModels, communityPosts, userCollections };
  }

  public createUserCollection(
    actor: AuthActor,
    input: {
      title: string;
      description?: string;
      category?: string;
      tags?: string[];
      visibility?: "private" | "public";
      rightsConfirmed?: boolean;
      requireRightsConfirmation?: boolean;
    }
  ) {
    const visibility = input.visibility === "private" ? "private" : "public";
    this.policy.assert(actor, "community.contribute", visibility === "public" ? { restrictionScope: "community_post" } : {});
    const title = readCollectionTitle(input.title);
    if (visibility === "public" && this.safety && (input.requireRightsConfirmation || input.rightsConfirmed === false)) {
      this.safety.assertRightsConfirmed(input.rightsConfirmed, "die Veröffentlichung deiner Kollektion");
    }

    const id = randomUUID();
    const desc = String(input.description || "").trim().slice(0, 1200);
    const safetyResult = this.safety?.checkAndLog(
      actor,
      "user_collection",
      [title, desc, input.category, ...(input.tags || [])],
      { targetId: id, logTrademark: visibility === "public" }
    );
    const needsModReview =
      visibility === "public" && Boolean(safetyResult?.requiresReview || safetyResult?.hasTrademarkNotice);
    const moderationStatus = needsModReview ? "under_review" : "approved";
    const moderationReason = needsModReview
      ? (safetyResult?.issues || []).map((i) => i.messageKey).join(" ").slice(0, 500)
      : "";

    const baseSlug = title
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 42);
    const slug = `${baseSlug || "kollektion"}-${id.slice(0, 6)}`;
    const now = new Date().toISOString();

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO user_collections (id, owner_id, slug, title, description, category, tags_json, visibility, moderation_status, moderation_reason, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          actor.userId!,
          slug,
          title,
          desc,
          String(input.category || "Allgemein").trim() || "Allgemein",
          JSON.stringify((input.tags || []).slice(0, 10)),
          visibility,
          moderationStatus,
          moderationReason,
          now,
          now
        );

      if (visibility === "public" && this.safety && input.rightsConfirmed === true) {
        this.safety.recordRightsConfirmation(actor, "user_collection_publish", id);
      }

      if (needsModReview) openCollectionReview(this.db, id, actor.userId!, Boolean(safetyResult?.requiresReview), now);
    });

    return {
      id,
      slug,
      title,
      visibility,
      moderationStatus,
      moderationReason,
      safetyNotices: safetyResult?.issues || [],
      createdAt: now,
    };
  }

  public updateUserCollection(
    actor: AuthActor,
    collectionId: string,
    input: {
      title?: string;
      description?: string;
      category?: string;
      visibility?: "private" | "public";
      rightsConfirmed?: boolean;
      requireRightsConfirmation?: boolean;
    }
  ) {
    this.policy.assert(actor, "community.contribute");
    const row = this.db.db
      .prepare("SELECT * FROM user_collections WHERE id = ?")
      .get(collectionId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.COLLECTION_NOT_FOUND: Nutzer-Kollektion nicht gefunden.");
    if (String(row.owner_id) !== actor.userId) {
      throw new Error("CORE.FORBIDDEN_OWNERSHIP: Nur eigene Kollektionen dürfen bearbeitet werden.");
    }
    const nextTitle = input.title !== undefined ? readCollectionTitle(input.title) : String(row.title);
    const nextDesc = input.description !== undefined ? input.description.trim().slice(0, 1200) : String(row.description);
    const nextCat = input.category !== undefined ? input.category.trim() : String(row.category);
    const nextVis = input.visibility === "private" || input.visibility === "public" ? input.visibility : String(row.visibility);
    const tags = JSON.parse(String(row.tags_json || "[]")) as string[];
    if (nextVis === "public") this.policy.assert(actor, "community.contribute", { restrictionScope: "community_post" });

    if (nextVis === "public" && String(row.visibility) !== "public" && this.safety && (input.requireRightsConfirmation || input.rightsConfirmed === false)) {
      this.safety.assertRightsConfirmed(input.rightsConfirmed, "die Veröffentlichung deiner Kollektion");
    }

    const safetyResult = this.safety?.checkAndLog(actor, "user_collection", [nextTitle, nextDesc, nextCat, ...tags], {
      targetId: collectionId,
      logTrademark: nextVis === "public",
    });
    const prevModStatus = String(row.moderation_status || "approved");
    // What the moderation has approved stays approved until somebody changes it. Only the moderation ends a review.
    const changed =
      nextTitle !== String(row.title) || nextDesc !== String(row.description) || nextCat !== String(row.category) || nextVis !== String(row.visibility);
    const flagged = Boolean(safetyResult?.requiresReview || safetyResult?.hasTrademarkNotice);
    // Renamed for a moment and published again would otherwise get around an open legal notice
    const noticed = nextVis === "public" && changed && legalNotices(this.db, "collection", [collectionId], nextTitle).some((n) => n.status === "open");
    const nextModStatus = prevModStatus === "approved" && nextVis === "public" && (flagged || noticed) && changed ? "under_review" : prevModStatus;
    const nextModReason =
      nextModStatus === "under_review" && flagged
        ? (safetyResult?.issues || []).map((i) => i.messageKey).join(" ").slice(0, 500)
        : String(row.moderation_reason || "");
    const now = new Date().toISOString();

    this.db.transaction(() => {
      this.db.db
        .prepare(
          "UPDATE user_collections SET title = ?, description = ?, category = ?, visibility = ?, moderation_status = ?, moderation_reason = ?, updated_at = ? WHERE id = ?"
        )
        .run(nextTitle, nextDesc, nextCat, nextVis, nextModStatus, nextModReason, now, collectionId);
      if (nextModStatus === "under_review" && nextVis === "public") {
        openCollectionReview(this.db, collectionId, actor.userId!, Boolean(safetyResult?.requiresReview), now);
      }
    });
    if (nextVis === "public" && this.safety && input.rightsConfirmed === true) {
      this.safety.recordRightsConfirmation(actor, "user_collection_publish", collectionId);
    }
    return {
      id: collectionId,
      title: nextTitle,
      description: nextDesc,
      category: nextCat,
      visibility: nextVis,
      moderationStatus: nextModStatus,
      safetyNotices: safetyResult?.issues || [],
    };
  }

  public deleteUserCollection(actor: AuthActor, collectionId: string) {
    this.policy.assert(actor, "community.contribute");
    const row = this.db.db.prepare("SELECT owner_id FROM user_collections WHERE id = ?").get(collectionId) as { owner_id: string } | undefined;
    if (!row) throw new Error("CORE.COLLECTION_NOT_FOUND");
    if (row.owner_id !== actor.userId && actor.role !== "admin") throw new Error("CORE.FORBIDDEN_OWNERSHIP");
    this.db.db.prepare("DELETE FROM user_collections WHERE id = ?").run(collectionId);
    this.db.db.prepare("DELETE FROM saved_items WHERE item_type = 'user_collection' AND target_id = ?").run(collectionId);
    return { deleted: true };
  }

  public addItemToUserCollection(
    actor: AuthActor,
    collectionId: string,
    input: { itemType: "catalog_model" | "community_post"; targetId: string; note?: string }
  ) {
    this.policy.assert(actor, "community.contribute");
    const row = this.db.db.prepare("SELECT owner_id FROM user_collections WHERE id = ?").get(collectionId) as { owner_id: string } | undefined;
    if (!row) throw new Error("CORE.COLLECTION_NOT_FOUND: Kollektion nicht gefunden.");
    if (row.owner_id !== actor.userId) throw new Error("CORE.FORBIDDEN_OWNERSHIP: Nur eigene Kollektionen dürfen erweitert werden.");
    this.safety?.checkAndLog(actor, "user_collection", [input.note], { targetId: collectionId });
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.db
      .prepare(
        `INSERT INTO user_collection_items (id, collection_id, item_type, target_id, note, added_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(collection_id, item_type, target_id) DO UPDATE SET note = excluded.note`
      )
      .run(id, collectionId, input.itemType, input.targetId, String(input.note || "").slice(0, 240), now);
    this.db.db.prepare("UPDATE user_collections SET updated_at = ? WHERE id = ?").run(now, collectionId);
    return { ok: true, collectionId, itemType: input.itemType, targetId: input.targetId };
  }

  public removeItemFromUserCollection(
    actor: AuthActor,
    collectionId: string,
    input: { itemType: "catalog_model" | "community_post"; targetId: string }
  ) {
    this.policy.assert(actor, "community.contribute");
    const row = this.db.db.prepare("SELECT owner_id FROM user_collections WHERE id = ?").get(collectionId) as { owner_id: string } | undefined;
    if (!row) throw new Error("CORE.COLLECTION_NOT_FOUND");
    if (row.owner_id !== actor.userId) throw new Error("CORE.FORBIDDEN_OWNERSHIP");
    this.db.db
      .prepare("DELETE FROM user_collection_items WHERE collection_id = ? AND item_type = ? AND target_id = ?")
      .run(collectionId, input.itemType, input.targetId);
    return { ok: true };
  }

  public toggleUserCollectionLike(actor: AuthActor, collectionId: string) {
    this.policy.assert(actor, "community.react");
    const col = this.db.db
      .prepare("SELECT id, owner_id, visibility FROM user_collections WHERE id = ?")
      .get(collectionId) as { id: string; owner_id: string; visibility: string } | undefined;
    if (!col || (col.visibility !== "public" && col.owner_id !== actor.userId)) {
      throw new Error("CORE.COLLECTION_NOT_FOUND");
    }
    const existing = this.db.db
      .prepare("SELECT 1 FROM user_collection_likes WHERE collection_id = ? AND user_id = ?")
      .get(collectionId, actor.userId!);
    let active = false;
    let likesCount = 0;
    this.db.transaction(() => {
      if (existing) {
        this.db.db.prepare("DELETE FROM user_collection_likes WHERE collection_id = ? AND user_id = ?").run(collectionId, actor.userId!);
        active = false;
      } else {
        this.db.db
          .prepare("INSERT INTO user_collection_likes (collection_id, user_id, created_at) VALUES (?, ?, ?)")
          .run(collectionId, actor.userId!, new Date().toISOString());
        active = true;
      }
      likesCount = (
        this.db.db.prepare("SELECT COUNT(*) as cnt FROM user_collection_likes WHERE collection_id = ?").get(collectionId) as { cnt: number }
      ).cnt;
      this.db.db.prepare("UPDATE user_collections SET likes_count = ? WHERE id = ?").run(likesCount, collectionId);
    });
    return { collectionId, active, likesCount };
  }

  private hydrateCollectionItem(
    actor: AuthActor,
    item: { item_type: string; target_id: string; note: string; added_at: string },
    catalog?: CatalogService
  ) {
    if (item.item_type === "catalog_model" && catalog) {
      const detail = catalog.getPublicCollectionDetail(item.target_id, actor.userId || undefined);
      if (!detail) return null;
      return {
        itemType: "catalog_model" as const,
        targetId: item.target_id,
        slug: detail.slug,
        title: detail.title,
        summary: detail.summary,
        category: detail.category,
        approximateDimensionsMm: detail.approximateDimensionsMm,
        thumbnailUrl: detail.thumbnailUrl,
        likesCount: detail.likesCount,
        likedByMe: Boolean((detail as any).likedByMe),
        savedByMe: Boolean((detail as any).savedByMe),
        note: item.note,
        addedAt: item.added_at,
      };
    }
    if (item.item_type === "community_post") {
      const p = this.db.db
        .prepare(
          `SELECT p.*, u.display_name as author_name FROM community_posts p JOIN users u ON u.id = p.author_id WHERE p.id = ? AND p.publication_state = 'published'`
        )
        .get(item.target_id) as Record<string, unknown> | undefined;
      if (!p) return null;
      const snap = JSON.parse(String(p.snapshot_json || "{}"));
      const cover = String(p.cover_image_url || "");
      const savedByMe = Boolean(
        this.db.db
          .prepare("SELECT 1 FROM saved_items WHERE user_id = ? AND item_type = 'community_post' AND target_id = ?")
          .get(actor.userId!, item.target_id)
      );
      const likedByMe = Boolean(
        this.db.db
          .prepare("SELECT 1 FROM community_reactions WHERE user_id = ? AND post_id = ? AND reaction = 'like'")
          .get(actor.userId!, item.target_id)
      );
      return {
        itemType: "community_post" as const,
        targetId: item.target_id,
        postId: item.target_id,
        title: String(p.title),
        summary: String(p.description),
        category: String(p.category),
        authorName: String(p.author_name),
        coverImageUrl: cover,
        thumbnailUrl: cover || buildCommunityPostThumbnailUrl(item.target_id, String(p.snapshot_digest)),
        likesCount: Number(p.likes_count),
        likedByMe,
        savedByMe,
        note: item.note,
        addedAt: item.added_at,
      };
    }
    return null;
  }

  public listUserCollections(
    actor: AuthActor,
    opts?: {
      scope?: "all" | "own" | "saved" | "following";
      sort?: "for_you" | "top" | "recommended" | "newest";
      category?: string;
      q?: string;
    },
    catalog?: CatalogService
  ) {
    this.policy.assert(actor, "community.read");
    const scope = opts?.scope || "all";
    const rows =
      scope === "own"
        ? (this.db.db
            .prepare(
              `SELECT c.*, u.display_name as owner_name FROM user_collections c JOIN users u ON u.id = c.owner_id WHERE c.owner_id = ? ORDER BY c.updated_at DESC`
            )
            .all(actor.userId!) as Array<Record<string, unknown>>)
        : (this.db.db
            .prepare(
              `SELECT c.*, u.display_name as owner_name FROM user_collections c JOIN users u ON u.id = c.owner_id WHERE (c.visibility = 'public' AND COALESCE(c.moderation_status, 'approved') = 'approved') OR c.owner_id = ? ORDER BY c.updated_at DESC`
            )
            .all(actor.userId!) as Array<Record<string, unknown>>);

    const likedSet = new Set(
      (
        this.db.db.prepare("SELECT collection_id FROM user_collection_likes WHERE user_id = ?").all(actor.userId!) as Array<{
          collection_id: string;
        }>
      ).map((r) => r.collection_id)
    );
    const savedSet = new Set(
      (
        this.db.db
          .prepare("SELECT target_id FROM saved_items WHERE user_id = ? AND item_type = 'user_collection'")
          .all(actor.userId!) as Array<{ target_id: string }>
      ).map((r) => r.target_id)
    );
    const followedSet = new Set(
      (
        this.db.db
          .prepare("SELECT followee_id FROM user_follows WHERE follower_id = ?")
          .all(actor.userId!) as Array<{ followee_id: string }>
      ).map((r) => r.followee_id)
    );

    const result = rows
      .filter((r) => {
        if (scope === "saved") return savedSet.has(String(r.id));
        if (scope === "following") return followedSet.has(String(r.owner_id));
        return true;
      })
      .map((r) => {
        const id = String(r.id);
        const ownerId = String(r.owner_id);
        const itemRows = this.db.db
          .prepare("SELECT item_type, target_id, note, added_at FROM user_collection_items WHERE collection_id = ? ORDER BY added_at DESC")
          .all(id) as Array<{ item_type: string; target_id: string; note: string; added_at: string }>;
        const previewItems = itemRows
          .slice(0, 4)
          .map((ir) => this.hydrateCollectionItem(actor, ir, catalog))
          .filter(Boolean);
        return {
          id,
          slug: String(r.slug),
          ownerId,
          ownerName: String(r.owner_name),
          ownerFollowedByMe: followedSet.has(ownerId),
          title: String(r.title),
          description: String(r.description),
          category: String(r.category),
          tags: JSON.parse(String(r.tags_json || "[]")) as string[],
          visibility: String(r.visibility) as "private" | "public",
          moderationStatus: String(r.moderation_status || "approved") as "approved" | "under_review" | "hidden",
          moderationReason: String(r.moderation_reason || ""),
          likesCount: Number(r.likes_count),
          savesCount: Number(r.saves_count),
          likedByMe: likedSet.has(id),
          savedByMe: savedSet.has(id),
          itemCount: itemRows.length,
          previewItems,
          createdAt: String(r.created_at),
          updatedAt: String(r.updated_at),
        };
      });

    const catF = (opts?.category || "").trim();
    const q = (opts?.q || "").trim().toLowerCase();
    const filtered = result.filter((c) => {
      if (catF && catF !== "all" && c.category !== catF) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    const sort = opts?.sort || "newest";
    if (sort === "top" || sort === "recommended" || sort === "for_you") {
      filtered.sort(
        (a, b) =>
          b.likesCount * 3 + b.savesCount * 4 + b.itemCount - (a.likesCount * 3 + a.savesCount * 4 + a.itemCount)
      );
    }
    return filtered;
  }

  public getUserCollectionDetail(actor: AuthActor, collectionId: string, catalog: CatalogService) {
    this.policy.assert(actor, "community.read");
    const r = this.db.db
      .prepare(
        `SELECT c.*, u.display_name as owner_name FROM user_collections c JOIN users u ON u.id = c.owner_id WHERE c.id = ? OR c.slug = ?`
      )
      .get(collectionId, collectionId) as Record<string, unknown> | undefined;
    const isStaff = actor.role === "admin" || actor.role === "moderator";
    const modStatus = String(r?.moderation_status || "approved");
    if (
      !r ||
      ((String(r.visibility) !== "public" || modStatus !== "approved") && String(r.owner_id) !== actor.userId && !isStaff)
    ) {
      throw new Error("CORE.COLLECTION_NOT_FOUND: Nutzer-Kollektion nicht gefunden.");
    }
    const id = String(r.id);
    const itemRows = this.db.db
      .prepare("SELECT item_type, target_id, note, added_at FROM user_collection_items WHERE collection_id = ? ORDER BY added_at DESC")
      .all(id) as Array<{ item_type: string; target_id: string; note: string; added_at: string }>;
    const items = itemRows.map((ir) => this.hydrateCollectionItem(actor, ir, catalog)).filter(Boolean);
    const likedByMe = Boolean(
      this.db.db.prepare("SELECT 1 FROM user_collection_likes WHERE collection_id = ? AND user_id = ?").get(id, actor.userId!)
    );
    const savedByMe = Boolean(
      this.db.db
        .prepare("SELECT 1 FROM saved_items WHERE user_id = ? AND item_type = 'user_collection' AND target_id = ?")
        .get(actor.userId!, id)
    );
    return {
      id,
      slug: String(r.slug),
      ownerId: String(r.owner_id),
      ownerName: String(r.owner_name),
      title: String(r.title),
      description: String(r.description),
      category: String(r.category),
      tags: JSON.parse(String(r.tags_json || "[]")) as string[],
      visibility: String(r.visibility) as "private" | "public",
      moderationStatus: modStatus as "approved" | "under_review" | "hidden",
      moderationReason: String(r.moderation_reason || ""),
      likesCount: Number(r.likes_count),
      savesCount: Number(r.saves_count),
      likedByMe,
      savedByMe,
      items,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public reportContent(
    actor: AuthActor,
    input: { targetType: "post" | "comment" | "profile" | "collection" | "catalog_model" | "make"; targetId: string; reason: string; details?: string },
    catalog: CatalogService
  ) {
    this.policy.assert(actor, "community.report");
    const now = new Date().toISOString();
    const existingCase = this.db.db
      .prepare(
        `SELECT id FROM moderation_cases
         WHERE case_type = 'report' AND target_id = ?1 AND (category = ?2 OR (?2 = 'collection' AND category = 'user_collection_review'))
           AND case_state NOT IN ('decided','closed')`
      )
      .get(input.targetId, input.targetType) as { id: string } | undefined;

    const caseId = existingCase?.id ?? randomUUID();
    // A report filed under the wrong kind would give the moderation a case it cannot act on
    const known =
      input.targetType === "catalog_model"
        ? catalog.getPublicCollectionDetail(input.targetId)
        : this.db.db.prepare(`SELECT 1 FROM ${REPORTABLE_TABLES[input.targetType]} WHERE id = ?`).get(input.targetId);
    if (!known) throw new Error("CORE.REPORT_TARGET_NOT_FOUND: Diesen Inhalt gibt es nicht mehr.");
    const ownReport = existingCase
      ? (this.db.db.prepare("SELECT id FROM community_reports WHERE case_id = ? AND reporter_id = ?").get(existingCase.id, actor.userId!) as { id: string } | undefined)
      : undefined;
    const reportId = ownReport?.id ?? randomUUID();
    let subjectAuthorId: string | null = null;
    if (input.targetType === "post") {
      const p = this.db.db.prepare("SELECT author_id FROM community_posts WHERE id = ?").get(input.targetId) as { author_id: string } | undefined;
      subjectAuthorId = p?.author_id ?? null;
    } else if (input.targetType === "comment") {
      const c = this.db.db.prepare("SELECT author_id FROM community_comments WHERE id = ?").get(input.targetId) as { author_id: string } | undefined;
      subjectAuthorId = c?.author_id ?? null;
    } else if (input.targetType === "collection") {
      const col = this.db.db.prepare("SELECT owner_id FROM user_collections WHERE id = ?").get(input.targetId) as { owner_id: string } | undefined;
      subjectAuthorId = col?.owner_id ?? null;
    } else if (input.targetType === "make") {
      const mk = this.db.db.prepare("SELECT author_id FROM community_makes WHERE id = ?").get(input.targetId) as { author_id: string } | undefined;
      subjectAuthorId = mk?.author_id ?? null;
    } else if (input.targetType === "profile") {
      subjectAuthorId = input.targetId;
    }

    const lowReason = String(input.reason || "").toLowerCase();
    const priority =
      lowReason.includes("verfassungsfeindlich") || lowReason.includes("extrem") || lowReason.includes("hass") || lowReason.includes("sicherheit")
        ? "urgent"
        : "normal";

    this.db.transaction(() => {
      if (!existingCase) {
        this.db.db
          .prepare(
            `INSERT INTO moderation_cases (id, case_type, target_id, subject_author_id, category, priority, case_state, created_at, updated_at)
             VALUES (?, 'report', ?, ?, ?, ?, 'open', ?, ?)`
          )
          .run(caseId, input.targetId, subjectAuthorId, input.targetType, priority, now, now);
      } else if (priority === "urgent") {
        this.db.db.prepare("UPDATE moderation_cases SET priority = 'urgent', updated_at = ? WHERE id = ? AND priority != 'urgent'").run(now, caseId);
      }
      // One member counts once per case, however often they write
      if (ownReport) {
        this.db.db.prepare("UPDATE community_reports SET reason = ?, details = ? WHERE id = ?").run(input.reason, input.details ?? "", reportId);
        return;
      }
      this.db.db
        .prepare(
          `INSERT INTO community_reports (id, reporter_id, target_type, target_id, reason, details, case_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(reportId, actor.userId!, input.targetType, input.targetId, input.reason, input.details ?? "", caseId, now);
    });
    return { reportId, caseId, priority };
  }
}

const REPORTABLE_TABLES = {
  post: "community_posts",
  comment: "community_comments",
  profile: "users",
  collection: "user_collections",
  make: "community_makes",
} as const;

/** What a report can be about and how the moderation takes it out of sight. */
const HIDE_REPORTED: Record<string, string> = {
  comment: "UPDATE community_comments SET hidden_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND hidden_at IS NULL",
  make: "UPDATE community_makes SET moderation_status = 'hidden' WHERE id = ? AND moderation_status != 'hidden'",
};

/** What a case shows of its content, by kind. Comments and makes are named after the model they belong to. */
const CASE_CONTENT: Record<string, string> = {
  submission: `SELECT s.title, s.description AS text, s.author_id, s.snapshot_json, p.publication_state AS state
               FROM community_submissions s LEFT JOIN community_posts p ON p.submission_id = s.id WHERE s.id = ?`,
  post: "SELECT title, description AS text, author_id, snapshot_json, publication_state AS state FROM community_posts WHERE id = ?",
  comment: `SELECT p.title, c.body AS text, c.author_id, CASE WHEN c.hidden_at IS NULL THEN 'published' ELSE 'hidden' END AS state
            FROM community_comments c JOIN community_posts p ON p.id = c.post_id WHERE c.id = ?`,
  make: `SELECT COALESCE(p.title, e.title) AS title, m.print_note AS text, m.author_id,
                CASE m.moderation_status WHEN 'hidden' THEN 'hidden' ELSE 'published' END AS state
         FROM community_makes m
         LEFT JOIN community_posts p ON m.target_type = 'community_post' AND p.id = m.target_id
         LEFT JOIN public_catalog_entries e ON m.target_type = 'catalog_model' AND e.slug = m.target_id
         WHERE m.id = ?`,
  collection: `SELECT title, description AS text, owner_id AS author_id,
                      CASE WHEN moderation_status = 'hidden' THEN 'hidden'
                           WHEN visibility = 'public' AND moderation_status = 'approved' THEN 'published' ELSE 'unpublished' END AS state
               FROM user_collections WHERE id = ?`,
  profile: "SELECT display_name AS title, profile_bio AS text, id AS author_id FROM users WHERE id = ?",
  catalog_model: "SELECT title, summary AS text FROM public_catalog_entries WHERE slug = ?",
};

/** The part of a frozen submission from which its model can be built. */
interface CommunitySnapshot {
  moduleId: string;
  moduleVersion: string;
  parameters: Record<string, unknown>;
  referenceObjectSnapshots?: ReferenceSnapshot[];
}

/** Decisions that take something away from the member, who may appeal against them. */
const ADVERSE_ACTIONS = new Set(["reject", "request_changes", "hide"]);
/** How a decision is stored that found its content hidden already. Overturning it alone brings nothing back. */
const ALREADY_HIDDEN = "already_hidden";

/** What becomes of the content once an appeal is granted. */
export type AppealEffect = "restored" | "review" | "resubmit" | "visible" | "still_hidden" | "gone";

const APPEAL_EFFECT_TEXTS: Record<AppealEffect, string> = {
  restored: "Dein Inhalt ist wieder sichtbar.",
  review: "Du hast den Inhalt seit der Entscheidung geändert. Das Team sieht ihn sich noch einmal an, danach ist er wieder sichtbar.",
  resubmit: "Du kannst dein Modell jetzt noch einmal einreichen.",
  visible: "Dein Inhalt ist sichtbar.",
  still_hidden: "Dein Inhalt bleibt vorerst ausgeblendet, weil es dazu noch eine andere Entscheidung oder eine Rechtsmeldung gibt.",
  gone: "Der Inhalt wurde inzwischen zurückgezogen oder gelöscht.",
};

/** Catalog models have a page of their own and are never content of a member. */
const CATALOG_PAGE = /\/collections\/[^/?#\s]+/;
const comparable = (text: string) => text.normalize("NFKC").toLocaleLowerCase("de").replace(/\s+/g, " ").trim();
/** Names an address or an id, so nobody has to guess from the title. */
const isAddress = (target: string) => /[/]|[0-9a-f]{8}-[0-9a-f]{4}-/i.test(target);
/** Whole words only: "Haken" is not meant by "Wandhaken". */
const hasWords = (text: string, words: string) => {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    if (!/[\p{L}\p{N}]$/u.test(text.slice(0, at)) && !/^[\p{L}\p{N}]/u.test(text.slice(at + words.length))) return true;
  }
  return false;
};

/**
 * Legal notices about this content that were not turned down. They name an address, an id or, as the form allows, just
 * the title. A title can belong to several things, so it only counts until somebody has read the notice and closed it.
 * One about a post covers what is written below it.
 */
function legalNotices(db: ForgeDatabase, kind: string, ids: string[], title: string): Array<{ reference_code: string; status: string }> {
  const more: Record<string, string> = {
    comment: "SELECT post_id AS id FROM community_comments WHERE id = ?",
    make: "SELECT target_id AS id FROM community_makes WHERE id = ? AND target_type = 'community_post'",
    collection: "SELECT slug AS id FROM user_collections WHERE id = ?",
  };
  const also = more[kind] ? (db.db.prepare(more[kind]!).get(ids[0]!) as { id: string } | undefined) : undefined;
  const names = [...ids, ...(also ? [also.id] : [])].map(comparable);
  const name = comparable(title);
  const notices = db.db
    .prepare("SELECT reference_code, status, target_url_or_slug AS target FROM takedown_reports WHERE status != 'rejected'")
    .all() as Array<{ reference_code: string; status: string; target: string }>;
  return notices.filter((n) => {
    const target = comparable(n.target);
    return names.some((id) => target.includes(id)) || (n.status === "open" && name !== "" && !isAddress(target) && hasWords(target, name));
  });
}

const isOpenAppeal = (state: unknown) => state === "submitted" || state === "in_review";

const alreadyDecided = () =>
  Object.assign(new Error("CORE.MODERATION_CONFLICT: Dieser Fall wurde inzwischen bearbeitet. Bitte lade die Liste neu."), { statusCode: 409 });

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
      .prepare(
        `SELECT c.*,
                COALESCE(s.title, p.title, uc.title, substr(cm.body, 1, 200), substr(mk.print_note, 1, 200)) AS target_title,
                COALESCE(p.id, sp.id) AS post_id,
                COALESCE(p.publication_state, sp.publication_state) AS post_state,
                (SELECT json_group_array(json_object('reason', r.reason, 'details', r.details, 'createdAt', r.created_at))
                   FROM community_reports r WHERE r.case_id = c.id) AS reports_json
         FROM moderation_cases c
         LEFT JOIN community_submissions s ON c.case_type = 'submission' AND s.id = c.target_id
         LEFT JOIN community_posts sp ON sp.submission_id = s.id
         LEFT JOIN community_posts p ON c.case_type = 'report' AND p.id = c.target_id
         LEFT JOIN user_collections uc ON uc.id = c.target_id
         LEFT JOIN community_comments cm ON cm.id = c.target_id
         LEFT JOIN community_makes mk ON mk.id = c.target_id
         ORDER BY c.created_at ASC`
      )
      .all() as Array<Record<string, unknown>>;
    return rows
      .filter((r) => {
        if (filters.caseType && r.case_type !== filters.caseType) return false;
        if (filters.state && r.case_state !== filters.state) return false;
        if (filters.moduleId && r.module_id !== filters.moduleId) return false;
        return true;
      })
      // Who reported something is nobody's business here, only why
      .map(({ reports_json, ...r }): Record<string, unknown> => ({
        ...r,
        // What others wrote can give them away, so nobody reads it about their own content
        reports: r.subject_author_id === actor.userId ? [] : JSON.parse(String(reports_json)),
      }));
  }

  /** What a case is about, so that nobody has to decide on something they have not seen. */
  public getCase(actor: AuthActor, caseId: string) {
    const { row, kind, content, snapshot } = this.loadCase(actor, caseId);
    const authorId = content?.author_id ?? row.subject_author_id;
    const isOwn = Boolean(authorId) && authorId === actor.userId;
    // Who reported something is nobody's business here, only why. About their own content nobody reads that either.
    const reports = isOwn ? [] : this.db.db
      .prepare("SELECT reason, details, created_at AS createdAt FROM community_reports WHERE case_id = ? ORDER BY created_at")
      .all(caseId) as Array<{ reason: string; details: string; createdAt: string }>;
    const author = authorId
      ? (this.db.db.prepare("SELECT display_name FROM users WHERE id = ?").get(String(authorId)) as { display_name: string } | undefined)
      : undefined;
    return {
      caseId,
      caseType: String(row.case_type),
      kind,
      caseState: String(row.case_state),
      versionCounter: Number(row.version_counter),
      createdAt: String(row.created_at),
      title: String(content?.title ?? ""),
      text: String(content?.text ?? ""),
      authorId: authorId ? String(authorId) : null,
      authorName: author?.display_name ?? "",
      isOwn,
      moduleId: snapshot?.moduleId ?? null,
      moduleVersion: snapshot?.moduleVersion ?? null,
      parameters: snapshot?.parameters ?? null,
      publicationState: content?.state ? String(content.state) : null,
      reports,
    };
  }

  /** The model a case is about, as it was handed in and with the rights of its author, whose files it may contain. */
  public getCaseModel(actor: AuthActor, caseId: string) {
    const { content, snapshot } = this.loadCase(actor, caseId);
    if (!content || !snapshot?.parameters) {
      throw Object.assign(new Error("CORE.CASE_WITHOUT_MODEL: Zu diesem Fall gibt es kein 3D-Modell."), { statusCode: 404 });
    }
    return { ...snapshot, authorId: String(content.author_id) };
  }

  private loadCase(actor: AuthActor, caseId: string) {
    this.policy.assert(actor, "moderation.access");
    const row = this.db.db.prepare("SELECT * FROM moderation_cases WHERE id = ?").get(caseId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.CASE_NOT_FOUND");
    const { kind, content } = this.contentOf(row);
    const snapshot = content?.snapshot_json ? (JSON.parse(String(content.snapshot_json)) as CommunitySnapshot) : null;
    return { row, kind, content, snapshot };
  }

  private contentOf(caseRow: Record<string, unknown>) {
    const kind =
      caseRow.case_type === "submission" ? "submission" : caseRow.category === "user_collection_review" ? "collection" : String(caseRow.category);
    const content = CASE_CONTENT[kind]
      ? (this.db.db.prepare(CASE_CONTENT[kind]!).get(String(caseRow.target_id)) as Record<string, unknown> | undefined)
      : undefined;
    return { kind, content };
  }

  /** Community posts in every state, those with open reports first. */
  public listPostsForModeration(actor: AuthActor) {
    this.policy.assert(actor, "moderation.access");
    const rows = this.db.db
      .prepare(
        `SELECT p.id, p.submission_id, p.title, p.category, p.module_id, p.author_id, u.display_name AS author_name, p.publication_state,
                p.created_at, p.updated_at,
                (SELECT COUNT(*) FROM community_reports r JOIN moderation_cases c ON c.id = r.case_id
                  WHERE r.target_id = p.id AND c.case_state NOT IN ('decided', 'closed')) AS open_reports
         FROM community_posts p JOIN users u ON u.id = p.author_id
         ORDER BY open_reports > 0 DESC, p.created_at DESC LIMIT 200`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      submissionId: String(r.submission_id),
      title: String(r.title),
      category: String(r.category),
      moduleId: String(r.module_id),
      authorId: String(r.author_id),
      authorName: String(r.author_name),
      publicationState: String(r.publication_state),
      openReports: Number(r.open_reports),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  /** Hides a published post or shows a hidden one again. A post its author has withdrawn stays withdrawn. */
  public setPostVisibility(actor: AuthActor, postId: string, input: { state: "hidden" | "published"; reason?: string }, reportCaseId?: string) {
    this.policy.assert(actor, "submission.review");
    const post = this.db.db
      .prepare("SELECT id, submission_id, author_id, title, module_id, snapshot_digest, publication_state FROM community_posts WHERE id = ?")
      .get(postId) as
      | { id: string; submission_id: string; author_id: string; title: string; module_id: string; snapshot_digest: string; publication_state: string }
      | undefined;
    if (!post) throw new Error("CORE.POST_NOT_FOUND");
    this.policy.assert(actor, "submission.review", { moduleScope: post.module_id });
    if (post.author_id === actor.userId) {
      throw new Error("CORE.SELF_MODERATION_FORBIDDEN: Eigene Beiträge dürfen nicht selbst moderiert werden.");
    }
    if (post.publication_state === "withdrawn") {
      throw Object.assign(new Error("CORE.POST_WITHDRAWN: Dieser Beitrag wurde vom Mitglied selbst zurückgezogen."), { statusCode: 409 });
    }
    const state = input.state === "hidden" ? "hidden" : "published";
    const reason = String(input.reason ?? "").trim().slice(0, 500);
    if (post.publication_state === state) return { id: postId, publicationState: state, reason, decisionId: null };

    if (state === "published") this.assertNoOpenNotice("post", [post.id, post.submission_id], post.title);

    const decisionId = randomUUID();
    const now = new Date().toISOString();
    this.db.transaction(() => {
      // The member may appeal against a decision, and decisions belong to a case
      const caseId = this.closeOrCreateCase(postId, post.author_id, "post", now, post.module_id, reportCaseId);
      this.applyPostState(postId, state, now);
      // Showing it again overrules an earlier rejection, otherwise the two would contradict each other
      if (state === "published") {
        this.db.db.prepare("UPDATE community_submissions SET submission_state = 'approved', updated_at = ? WHERE id = ?").run(now, post.submission_id);
      }
      this.recordDecision(actor, { decisionId, caseId, targetVersion: post.snapshot_digest, action: state === "hidden" ? "hide" : "show", effect: state, authorMessage: reason, now });
      this.notifications.notify(post.author_id, {
        kind: "post_moderation",
        title: `Beitrag „${post.title}“: ${state === "hidden" ? "Ausgeblendet" : "Wieder sichtbar"}`,
        body:
          reason ||
          (state === "hidden" ? "Dein Beitrag wurde durch die Moderation ausgeblendet." : "Dein Beitrag wurde geprüft und ist wieder in der Community sichtbar."),
        link: state === "hidden" ? decisionPath(decisionId) : postPath(postId),
      });
      this.audit.record(actor, {
        action: `moderation.post.${state}`,
        resourceType: "community_post",
        resourceId: postId,
        caseId,
        summary: `Beitrag '${post.title}' -> ${state}${reason ? ` (${reason})` : ""}`,
      });
    });
    return { id: postId, publicationState: state, reason, decisionId };
  }

  /** Decides a case that came from reports: takes the content out of sight or leaves it as it is. */
  public resolveReportCase(
    actor: AuthActor,
    caseId: string,
    input: { action: "hide" | "dismiss"; expectedVersionCounter: number; authorMessage?: string; internalNote?: string }
  ) {
    this.policy.assert(actor, "submission.review");
    const row = this.db.db.prepare("SELECT * FROM moderation_cases WHERE id = ? AND case_type = 'report'").get(caseId) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new Error("CORE.CASE_NOT_FOUND");
    this.policy.assert(actor, "submission.review", { moduleScope: this.moduleOfCase(row) });
    if (String(row.category).startsWith("takedown:")) {
      throw invalidInput("CORE.CASE_IS_TAKEDOWN: Diesen Fall schließt du über die Meldung unter „DSA-Meldungen“ ab.");
    }
    if (row.subject_author_id === actor.userId) {
      throw new Error("CORE.SELF_MODERATION_FORBIDDEN: Meldungen zu eigenen Inhalten dürfen nicht selbst entschieden werden.");
    }
    if (["decided", "closed"].includes(String(row.case_state)) || Number(row.version_counter) !== input.expectedVersionCounter) throw alreadyDecided();

    const targetId = String(row.target_id);
    const kind = row.category === "user_collection_review" ? "collection" : String(row.category);
    const hide = input.action === "hide";
    const message = String(input.authorMessage ?? "").trim().slice(0, 500);
    if (hide && !["post", "collection", ...Object.keys(HIDE_REPORTED)].includes(kind)) {
      throw invalidInput("CORE.CASE_NOTHING_TO_HIDE: Profile und Katalogmodelle lassen sich hier nicht ausblenden. Nutze dafür eine Einschränkung oder den Katalog.");
    }
    const post = kind === "post" ? (this.db.db.prepare("SELECT publication_state FROM community_posts WHERE id = ?").get(targetId) as { publication_state: string } | undefined) : undefined;
    const collection = kind === "collection" ? (this.db.db.prepare("SELECT moderation_status FROM user_collections WHERE id = ?").get(targetId) as { moderation_status: string } | undefined) : undefined;

    // These two carry their own notification, audit entry and decision
    if (hide && post?.publication_state === "published") {
      const { decisionId } = this.setPostVisibility(actor, targetId, { state: "hidden", reason: message }, caseId);
      if (input.internalNote) this.db.db.prepare("UPDATE moderation_decisions SET internal_note = ? WHERE id = ?").run(input.internalNote.slice(0, 2000), decisionId);
      return { caseId, action: input.action, caseState: "decided", decisionId };
    }
    const decisionId = randomUUID();
    const now = new Date().toISOString();
    const collectionChanges = collection && (hide ? collection.moderation_status !== "hidden" : collection.moderation_status === "under_review");
    if (collectionChanges) {
      this.moderateUserCollection(actor, targetId, { status: hide ? "hidden" : "approved", reason: message }, { decisionId, now });
    }

    this.db.transaction(() => {
      this.db.db
        .prepare("UPDATE moderation_cases SET case_state = 'decided', version_counter = version_counter + 1, updated_at = ? WHERE id = ?")
        .run(now, caseId);
      const changed = hide && HIDE_REPORTED[kind] ? Number(this.db.db.prepare(HIDE_REPORTED[kind]!).run(targetId).changes) : 0;
      this.recordDecision(actor, {
        decisionId,
        caseId,
        targetVersion: targetId,
        action: input.action,
        effect: !hide ? "none" : changed || collectionChanges ? "hidden" : ALREADY_HIDDEN,
        authorMessage: hide ? message : "",
        internalNote: input.internalNote,
        now,
      });
      if (changed && row.subject_author_id) {
        this.notifications.notify(String(row.subject_author_id), {
          kind: "content_moderation",
          title: kind === "comment" ? "Dein Kommentar wurde ausgeblendet" : "Dein Nachdruck wurde ausgeblendet",
          body: message || "Die Moderation hat den Inhalt nach einer Meldung ausgeblendet.",
          link: decisionPath(decisionId),
        });
      }
      this.audit.record(actor, {
        action: `moderation.report.${input.action}`,
        resourceType: "moderation_case",
        resourceId: caseId,
        caseId,
        summary: `Meldung zu ${kind} ${targetId} -> ${hide ? "ausgeblendet" : "kein Verstoß"}`,
      });
    });
    return { caseId, action: input.action, caseState: "decided", decisionId };
  }

  /** Cases from reports carry no module of their own: it is the one of the reported post, or of the post or model below the comment or print. */
  private moduleOfCase(row: Record<string, unknown>): string | undefined {
    if (row.module_id) return String(row.module_id);
    const found = this.db.db
      .prepare(
        `SELECT module_id FROM community_posts WHERE id = ?1
           OR id = (SELECT post_id FROM community_comments WHERE id = ?1)
           OR id = (SELECT target_id FROM community_makes WHERE id = ?1 AND target_type = 'community_post')
         UNION ALL
         SELECT module_id FROM public_catalog_entries WHERE slug = ?1
           OR slug = (SELECT target_id FROM community_makes WHERE id = ?1 AND target_type = 'catalog_model')
         LIMIT 1`
      )
      .get(String(row.target_id)) as { module_id: string } | undefined;
    return found?.module_id;
  }

  private applyPostState(postId: string, state: "published" | "hidden", now: string): void {
    this.db.db.prepare("UPDATE community_posts SET publication_state = ?, updated_at = ? WHERE id = ?").run(state, now, postId);
    emitEvent(this.db, "PublicationChanged", postId, { postId, publicationState: state });
  }

  private recordDecision(
    actor: AuthActor,
    d: { decisionId: string; caseId: string; targetVersion: string; action: string; effect: string; authorMessage: string; internalNote?: string; now: string }
  ): void {
    this.db.db
      .prepare(
        `INSERT INTO moderation_decisions (id, case_id, actor_id, target_version, rule_version, action, effect, author_message, internal_note, created_at)
         VALUES (?, ?, ?, ?, '1.0', ?, ?, ?, ?, ?)`
      )
      .run(d.decisionId, d.caseId, actor.userId!, d.targetVersion, d.action, d.effect, d.authorMessage, (d.internalNote ?? "").slice(0, 2000), d.now);
  }

  public claimCase(actor: AuthActor, caseId: string, leaseMinutes = 20) {
    this.policy.assert(actor, "submission.review");
    const row = this.db.db.prepare("SELECT * FROM moderation_cases WHERE id = ?").get(caseId) as Record<string, unknown> | undefined;
    if (!row) throw new Error("CORE.CASE_NOT_FOUND");
    this.policy.assert(actor, "submission.review", { moduleScope: this.moduleOfCase(row) });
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
      if (casRes.changes !== 1) throw alreadyDecided();

      const existingPost = this.db.db
        .prepare("SELECT id, publication_state FROM community_posts WHERE submission_id = ?")
        .get(String(sub.id)) as { id: string; publication_state: string } | undefined;
      // Handing on the case of a published post leaves it published, so the submission stays approved until the decision
      const staysPublished = input.action === "escalate" && existingPost?.publication_state === "published";
      if (existingPost && input.action === "approve") this.assertNoOpenNotice("submission", [String(sub.id), existingPost.id], String(sub.title));

      const nextSubState: SubmissionState =
        input.action === "approve" || staysPublished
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

      if (existingPost && (input.action === "reject" || input.action === "request_changes")) {
        if (existingPost.publication_state === "published") this.applyPostState(existingPost.id, "hidden", now);
      } else if (existingPost && input.action === "approve") {
        createdPostId = existingPost.id;
        this.db.db.prepare("UPDATE community_posts SET public_catalog_recommended = ? WHERE id = ?").run(input.recommendPublicCatalog ? 1 : 0, existingPost.id);
        this.applyPostState(existingPost.id, "published", now);
      } else if (input.action === "approve") {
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
        body: input.authorMessage.trim() || (input.action === "escalate" ? "Dein Modell wird noch einmal genauer geprüft." : "Die Moderation hat über dein Modell entschieden."),
        link: createdPostId ? postPath(createdPostId) : decisionPath(decisionId),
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
      startsAt?: Date | string;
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

    const starts = input.startsAt ? new Date(input.startsAt) : new Date();
    if (Number.isNaN(starts.getTime())) throw invalidInput("CORE.VALIDATION_FAILED: Der Beginn der Einschränkung ist kein gültiges Datum.");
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
      body: `${input.reason} (bis ${germanDateTime(ends.toISOString())}). Deine privaten Projekte und Exporte bleiben vollständig nutzbar.`,
      link: "/app/decisions",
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
      .prepare(
        `SELECT d.id, d.actor_id FROM moderation_decisions d JOIN moderation_cases c ON c.id = d.case_id
         WHERE d.id = ? AND c.subject_author_id = ?`
      )
      .get(decisionId, actor.userId!) as { id: string; actor_id: string } | undefined;
    if (!dec) throw new Error("CORE.DECISION_NOT_FOUND");
    const text = String(reason ?? "").trim();
    if (!text || text.length > MAX_APPEAL_CHARS) {
      throw invalidInput(`CORE.APPEAL_INVALID: Bitte begründe deinen Einspruch mit höchstens ${MAX_APPEAL_CHARS} Zeichen.`);
    }
    if (this.db.db.prepare("SELECT 1 FROM moderation_appeals WHERE decision_id = ? AND appellant_id = ?").get(decisionId, actor.userId!)) {
      throw Object.assign(new Error("CORE.APPEAL_ALREADY_FILED: Zu dieser Entscheidung hast du schon Einspruch eingelegt."), { statusCode: 409 });
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.db
      .prepare(
        `INSERT INTO moderation_appeals (id, appellant_id, decision_id, original_decider_id, reason, appeal_state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?)`
      )
      .run(id, actor.userId!, decisionId, dec.actor_id, text, now, now);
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
    const caseRow = this.caseOfDecision(String(row.decision_id));
    this.policy.assert(actor, "appeal.review", { moduleScope: this.moduleOfCase(caseRow) });
    if (!isOpenAppeal(row.appeal_state)) {
      throw Object.assign(new Error("CORE.APPEAL_ALREADY_DECIDED: Über diesen Einspruch wurde schon entschieden."), { statusCode: 409 });
    }
    if (String(row.appellant_id) === actor.userId || String(row.original_decider_id) === actor.userId) {
      throw new Error(
        "CORE.APPEAL_CONFLICT_OF_INTEREST: Einsprüche müssen von einer unabhängigen Person entschieden werden (weder Einspruchsteller noch ursprünglicher Entscheider)."
      );
    }
    const note = String(input.decisionNote ?? "").trim();
    if (!note) throw invalidInput("CORE.APPEAL_NOTE_REQUIRED: Bitte begründe deine Entscheidung. Das Mitglied liest diesen Text.");
    const now = new Date().toISOString();
    const overturned = input.outcome === "overturned";
    let effect: AppealEffect | null = null;

    this.db.transaction(() => {
      this.db.db
        .prepare(
          `UPDATE moderation_appeals SET appeal_state = ?, decided_by = ?, decision_note = ?, internal_note = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(input.outcome, actor.userId!, note, input.internalNote ?? "", now, appealId);
      if (overturned) {
        effect = this.effectOfAppeal(caseRow, String(row.decision_id));
        if (effect === "restored" || effect === "review") this.restoreContent(caseRow, effect, now);
      }

      this.notifications.notify(String(row.appellant_id), {
        kind: "appeal_decision",
        title: overturned ? "Dein Einspruch war erfolgreich" : "Dein Einspruch wurde abgelehnt",
        body: effect ? `${note}\n\n${APPEAL_EFFECT_TEXTS[effect]}` : note,
        link: decisionPath(String(row.decision_id)),
      });

      this.audit.record(actor, {
        action: `appeal.${input.outcome}`,
        resourceType: "moderation_appeal",
        resourceId: appealId,
        caseId: String(caseRow.id),
        summary: `Einspruch ${appealId} -> ${input.outcome}${effect === "restored" ? " (Inhalt wieder sichtbar)" : effect === "review" ? " (geänderter Inhalt in Prüfung)" : ""}`,
        metadata: effect ? { effect } : {},
      });
    });

    return { appealId, outcome: input.outcome, effect: effect as AppealEffect | null };
  }

  private caseOfDecision(decisionId: string): Record<string, unknown> {
    return this.db.db
      .prepare("SELECT c.* FROM moderation_cases c JOIN moderation_decisions d ON d.case_id = c.id WHERE d.id = ?")
      .get(decisionId) as Record<string, unknown>;
  }

  /** A published submission and its post are the same content, moderated under either id. */
  private targetIds(caseRow: Record<string, unknown>): string[] {
    const id = String(caseRow.target_id);
    const rows = this.db.db.prepare("SELECT id, submission_id FROM community_posts WHERE id = ?1 OR submission_id = ?1").all(id) as Array<{
      id: string;
      submission_id: string;
    }>;
    return [...new Set([id, ...rows.flatMap((r) => [r.id, r.submission_id])])];
  }

  /** Decisions on this content since the moderation last let it be seen, oldest first. */
  private decisionsInForce(targetIds: string[]) {
    const rows = this.db.db
      .prepare(
        `SELECT d.id, d.action, d.effect, d.actor_id, d.created_at,
                EXISTS (SELECT 1 FROM moderation_appeals a WHERE a.decision_id = d.id AND a.appeal_state = 'overturned') AS overturned
         FROM moderation_decisions d JOIN moderation_cases c ON c.id = d.case_id
         WHERE c.target_id IN (${targetIds.map(() => "?").join(", ")}) AND d.action != 'dismiss'
         ORDER BY d.created_at, d.rowid`
      )
      .all(...targetIds) as Array<{ id: string; action: string; effect: string; actor_id: string; created_at: string; overturned: number }>;
    return rows.slice(rows.findLastIndex((d) => d.action === "show" || d.action === "approve") + 1);
  }

  /**
   * What granting an appeal against this decision means for the content. It comes back only if this decision is the one
   * thing that still hides it: no other decision and no legal notice. What its author has changed since is reviewed first.
   */
  private effectOfAppeal(caseRow: Record<string, unknown>, decisionId: string): AppealEffect {
    const { kind, content } = this.contentOf(caseRow);
    if (!content) return "gone";
    if (kind === "submission") {
      const sub = this.db.db.prepare("SELECT submission_state FROM community_submissions WHERE id = ?").get(String(caseRow.target_id)) as { submission_state: string };
      if (sub.submission_state === "withdrawn") return "gone";
      if (!content.state) return ["rejected", "changes_requested"].includes(sub.submission_state) ? "resubmit" : "still_hidden";
    }
    if (content.state === "withdrawn" || content.state === "archived") return "gone";
    if (content.state === "published") return "visible";
    if (content.state !== "hidden") return "still_hidden";

    const ids = this.targetIds(caseRow);
    const decisions = this.decisionsInForce(ids);
    const at = decisions.findIndex((d) => d.id === decisionId);
    const freeOfOthers = decisions.every((d, i) => i === at || d.overturned || (d.action === "escalate" && i < at));
    const hiddenByThese = decisions.some((d) => ADVERSE_ACTIONS.has(d.action) && d.effect !== ALREADY_HIDDEN);
    if (at < 0 || !freeOfOthers || !hiddenByThese || legalNotices(this.db, kind, ids, String(content.title ?? "")).length > 0) return "still_hidden";
    if (kind === "collection") {
      // A private one is checked when it is published
      const col = this.db.db.prepare("SELECT visibility, updated_at FROM user_collections WHERE id = ?").get(ids[0]!) as { visibility: string; updated_at: string };
      if (col.visibility === "public" && col.updated_at > decisions[at]!.created_at) return "review";
    }
    return "restored";
  }

  /** Showing something again that somebody has filed an open legal notice about would settle that notice in passing. */
  private assertNoOpenNotice(kind: string, ids: string[], title: string): void {
    const open = legalNotices(this.db, kind, ids, title).find((n) => n.status === "open");
    if (!open) return;
    throw Object.assign(
      new Error(`CORE.LEGAL_NOTICE_OPEN: Dazu gibt es die offene Rechtsmeldung ${open.reference_code}. Schließ sie bitte zuerst unter „Rechtsmeldungen“ ab.`),
      { statusCode: 409 }
    );
  }

  /** Open legal notices that point to nothing we know, such as the address of a list, a profile or a few words. */
  private vagueNotices(): string[] {
    const rows = this.db.db.prepare("SELECT target_url_or_slug AS target FROM takedown_reports WHERE status = 'open' ORDER BY created_at").all() as Array<{ target: string }>;
    const known = this.db.db.prepare(
      `SELECT 1 FROM community_posts WHERE id = ?1 OR submission_id = ?1 UNION ALL SELECT 1 FROM community_comments WHERE id = ?1
       UNION ALL SELECT 1 FROM community_makes WHERE id = ?1 UNION ALL SELECT 1 FROM user_collections WHERE id = ?1 OR slug = ?1
       UNION ALL SELECT 1 FROM public_catalog_entries WHERE slug = ?1 LIMIT 1`
    );
    return rows
      .map((r) => r.target.trim())
      .filter((target) => !CATALOG_PAGE.test(target) && !target.split(/[\s/?#&=,;]+/).some((part) => part && known.get(part)));
  }

  /** Only for content that `effectOfAppeal` has found to be hidden by nothing else. */
  private restoreContent(caseRow: Record<string, unknown>, effect: "restored" | "review", now: string): void {
    const { kind } = this.contentOf(caseRow);
    const id = String(caseRow.target_id);
    if (kind === "comment") {
      this.db.db.prepare("UPDATE community_comments SET hidden_at = NULL WHERE id = ?").run(id);
    } else if (kind === "make") {
      this.db.db.prepare("UPDATE community_makes SET moderation_status = 'approved' WHERE id = ?").run(id);
    } else if (kind === "collection" && effect === "review") {
      this.db.db.prepare("UPDATE user_collections SET moderation_status = 'under_review', moderation_reason = '', updated_at = ? WHERE id = ?").run(now, id);
      openCollectionReview(this.db, id, String(caseRow.subject_author_id), false, now);
    } else if (kind === "collection") {
      this.db.db.prepare("UPDATE user_collections SET moderation_status = 'approved', moderation_reason = '', updated_at = ? WHERE id = ?").run(now, id);
    } else {
      const post = this.db.db.prepare("SELECT id, submission_id FROM community_posts WHERE id = ?1 OR submission_id = ?1").get(id) as { id: string; submission_id: string };
      this.applyPostState(post.id, "published", now);
      this.db.db.prepare("UPDATE community_submissions SET submission_state = 'approved', updated_at = ? WHERE id = ?").run(now, post.submission_id);
      this.db.db
        .prepare("UPDATE moderation_cases SET case_state = 'decided', version_counter = version_counter + 1, updated_at = ? WHERE id = ?")
        .run(now, String(caseRow.id));
    }
  }

  /** What the moderation decided about a member's content, without internal notes and without who reported or decided it. */
  public listOwnDecisions(actor: AuthActor) {
    this.policy.assert(actor, "account.manage.own");
    const rows = this.db.db
      .prepare(
        `SELECT c.case_type, c.category, c.target_id, d.id AS decision_id, d.action, d.author_message, d.created_at AS decided_at,
                a.appeal_state, a.reason, a.decision_note, a.created_at AS appealed_at, a.updated_at AS answered_at
         FROM moderation_decisions d JOIN moderation_cases c ON c.id = d.case_id
         LEFT JOIN moderation_appeals a ON a.decision_id = d.id AND a.appellant_id = ?1
         WHERE c.subject_author_id = ?1 AND d.action != 'dismiss'
         ORDER BY d.created_at DESC, d.rowid DESC LIMIT 100`
      )
      .all(actor.userId!) as Array<Record<string, unknown>>;
    const now = new Date().toISOString();
    const restrictions = this.db.db
      .prepare("SELECT id, scopes_json, reason, ends_at FROM community_restrictions WHERE user_id = ? AND revoked_at IS NULL AND ends_at > ? ORDER BY ends_at")
      .all(actor.userId!, now) as Array<{ id: string; scopes_json: string; reason: string; ends_at: string }>;
    return {
      items: rows.map((r) => {
        const { kind, content } = this.contentOf(r);
        const state = content?.state ? String(content.state) : null;
        const inForce = () => this.decisionsInForce(this.targetIds(r)).some((d) => d.id === r.decision_id);
        return {
          decisionId: String(r.decision_id),
          kind,
          title: String(content?.title ?? ""),
          text: kind === "comment" || kind === "make" ? String(content?.text ?? "") : "",
          contentState: content ? state ?? "unpublished" : "deleted",
          action: String(r.action),
          message: String(r.author_message),
          decidedAt: String(r.decided_at),
          canAppeal:
            ADVERSE_ACTIONS.has(String(r.action)) && !r.appeal_state && Boolean(content) && state !== "published" && state !== "withdrawn" && inForce(),
          appeal: r.appeal_state
            ? {
                state: isOpenAppeal(r.appeal_state) ? "open" : String(r.appeal_state),
                reason: String(r.reason),
                filedAt: String(r.appealed_at),
                answer: String(r.decision_note),
                answeredAt: isOpenAppeal(r.appeal_state) ? null : String(r.answered_at),
              }
            : null,
        };
      }),
      restrictions: restrictions.map((r) => ({ id: r.id, scopes: JSON.parse(r.scopes_json) as string[], reason: r.reason, endsAt: r.ends_at })),
      maxAppealChars: MAX_APPEAL_CHARS,
    };
  }

  /** Appeals this person is responsible for, open ones first. */
  public listAppeals(actor: AuthActor) {
    this.policy.assert(actor, "appeal.review");
    const rows = this.db.db
      .prepare(
        `SELECT c.*, a.id AS appeal_id, a.appellant_id, a.original_decider_id, a.reason, a.appeal_state, a.decision_note, a.created_at AS appealed_at,
                a.updated_at AS answered_at, d.id AS decision_id, d.action, d.author_message, d.internal_note, d.created_at AS decided_at,
                u.display_name AS appellant_name
         FROM moderation_appeals a
         JOIN moderation_decisions d ON d.id = a.decision_id
         JOIN moderation_cases c ON c.id = d.case_id
         JOIN users u ON u.id = a.appellant_id
         ORDER BY a.appeal_state IN ('submitted', 'in_review') DESC,
                  CASE WHEN a.appeal_state IN ('submitted', 'in_review') THEN a.created_at END, a.created_at DESC
         LIMIT 200`
      )
      .all() as Array<Record<string, unknown>>;
    const vagueNotices = this.vagueNotices();
    return rows
      .filter((r) => this.policy.authorize(actor, "appeal.review", { moduleScope: this.moduleOfCase(r) }).allowed)
      .map((r) => {
        const { kind, content } = this.contentOf(r);
        const open = isOpenAppeal(r.appeal_state);
        const conflict = r.appellant_id === actor.userId ? "appellant" : r.original_decider_id === actor.userId ? "decider" : null;
        const effectIfGranted = open ? this.effectOfAppeal(r, String(r.decision_id)) : null;
        return {
          appealId: String(r.appeal_id),
          state: open ? "open" : String(r.appeal_state),
          appellantName: String(r.appellant_name),
          reason: String(r.reason),
          filedAt: String(r.appealed_at),
          answer: String(r.decision_note),
          answeredAt: open ? null : String(r.answered_at),
          caseId: String(r.id),
          kind,
          title: String(content?.title ?? ""),
          text: String(content?.text ?? ""),
          hasModel: Boolean(content?.snapshot_json),
          contentState: content ? String(content.state ?? "unpublished") : "deleted",
          decision: {
            action: String(r.action),
            message: String(r.author_message),
            // Written for the team, not for the person it is about
            internalNote: conflict === "appellant" ? "" : String(r.internal_note),
            decidedAt: String(r.decided_at),
          },
          /** Why this person may not decide it */
          conflict,
          /** Allowed, because a small team may have nobody else, but worth knowing */
          alsoDecided:
            open && !conflict &&
            this.decisionsInForce(this.targetIds(r)).some((d) => ADVERSE_ACTIONS.has(d.action) && d.id !== r.decision_id && d.actor_id === actor.userId),
          effectIfGranted,
          /** Open legal notices that do not say clearly what they are about, so somebody has to read them first */
          vagueNotices: effectIfGranted === "restored" || effectIfGranted === "review" ? vagueNotices : [],
        };
      });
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

  public listUserCollectionsForModeration(actor: AuthActor) {
    this.policy.assert(actor, "moderation.access");
    return this.db.db
      .prepare(
        `SELECT c.id, c.slug, c.owner_id, u.display_name as owner_name, u.email as owner_email, c.title, c.description, c.category, c.visibility,
                COALESCE(c.moderation_status, 'approved') as moderation_status, COALESCE(c.moderation_reason, '') as moderation_reason,
                c.likes_count, c.saves_count, c.created_at, c.updated_at
         FROM user_collections c
         JOIN users u ON u.id = c.owner_id
         ORDER BY CASE COALESCE(c.moderation_status, 'approved') WHEN 'under_review' THEN 0 WHEN 'hidden' THEN 1 ELSE 2 END, c.updated_at DESC
         LIMIT 200`
      )
      .all();
  }

  /** `report` is given while a case is being decided, which then records the decision itself. */
  public moderateUserCollection(
    actor: AuthActor,
    collectionId: string,
    input: { status: "approved" | "hidden" | "under_review"; reason?: string },
    report?: { decisionId: string; now: string }
  ) {
    this.policy.assert(actor, "moderation.access");
    const row = this.db.db
      .prepare("SELECT id, owner_id, title, moderation_status FROM user_collections WHERE id = ?")
      .get(collectionId) as { id: string; owner_id: string; title: string; moderation_status: string } | undefined;
    if (!row) throw new Error("CORE.COLLECTION_NOT_FOUND: Nutzer-Kollektion nicht gefunden.");
    if (row.owner_id === actor.userId) {
      throw new Error("CORE.SELF_MODERATION_FORBIDDEN: Eigene Kollektionen dürfen nicht selbst moderiert werden.");
    }
    const nextStatus =
      input.status === "hidden" || input.status === "under_review" ? input.status : "approved";
    const reason = String(input.reason || "").trim().slice(0, 500);
    if (row.moderation_status === nextStatus) return { id: collectionId, moderationStatus: nextStatus, reason };
    if (nextStatus === "approved") this.assertNoOpenNotice("collection", [collectionId], row.title);
    const now = report?.now ?? new Date().toISOString();
    const decisionId = report?.decisionId ?? randomUUID();

    this.db.transaction(() => {
      this.db.db
        .prepare("UPDATE user_collections SET moderation_status = ?, moderation_reason = ?, updated_at = ? WHERE id = ?")
        .run(nextStatus, reason, now, collectionId);

      if (nextStatus !== "under_review") {
        // The member may appeal against a decision, and decisions belong to a case
        if (!report) {
          const caseId = this.closeOrCreateCase(collectionId, row.owner_id, "collection", now);
          this.recordDecision(actor, {
            decisionId,
            caseId,
            targetVersion: collectionId,
            action: nextStatus === "hidden" ? "hide" : "show",
            effect: nextStatus === "hidden" ? "hidden" : "published",
            authorMessage: reason,
            now,
          });
        }
        this.db.db
          .prepare(
            "UPDATE moderation_cases SET case_state = 'decided', updated_at = ? WHERE target_id = ? AND category = 'user_collection_review' AND case_state != 'decided'"
          )
          .run(now, collectionId);
      }

      this.notifications.notify(row.owner_id, {
        kind: "collection_moderation",
        title: `Kollektion „${row.title}“: ${nextStatus === "approved" ? "Freigegeben" : nextStatus === "hidden" ? "Ausgeblendet" : "Zur Prüfung markiert"}`,
        body:
          reason ||
          (nextStatus === "approved"
            ? "Deine Kollektion wurde geprüft und freigegeben."
            : nextStatus === "hidden"
              ? "Deine Kollektion wurde durch die Moderation ausgeblendet."
              : "Deine Kollektion wird noch einmal geprüft."),
        link: nextStatus === "hidden" ? decisionPath(decisionId) : OWN_COLLECTIONS_PATH,
      });

      this.audit.record(actor, {
        action: `moderation.user_collection.${nextStatus}`,
        resourceType: "user_collection",
        resourceId: collectionId,
        summary: `Nutzer-Kollektion '${row.title}' -> ${nextStatus}${reason ? ` (${reason})` : ""}`,
      });
    });

    return { id: collectionId, moderationStatus: nextStatus, reason };
  }

  /** Decides the open report about this content, or opens a decided one. Legal notices stay out of this: they are closed on their own. */
  private closeOrCreateCase(targetId: string, authorId: string, category: string, now: string, moduleId: string | null = null, reportCaseId?: string): string {
    const open = reportCaseId
      ? { id: reportCaseId }
      : (this.db.db
          .prepare(
            "SELECT id FROM moderation_cases WHERE case_type = 'report' AND target_id = ? AND category NOT LIKE 'takedown:%' AND case_state NOT IN ('decided', 'closed')"
          )
          .get(targetId) as { id: string } | undefined);
    if (open) {
      this.db.db.prepare("UPDATE moderation_cases SET case_state = 'decided', version_counter = version_counter + 1, updated_at = ? WHERE id = ?").run(now, open.id);
      return open.id;
    }
    const id = randomUUID();
    this.db.db
      .prepare(
        `INSERT INTO moderation_cases (id, case_type, target_id, subject_author_id, module_id, category, case_state, created_at, updated_at)
         VALUES (?, 'report', ?, ?, ?, ?, 'decided', ?, ?)`
      )
      .run(id, targetId, authorId, moduleId, category, now, now);
    return id;
  }
}

/** Open requests come first, those that wait for the team before those that wait for the member. */
const TICKET_ORDER = ["open", "in_progress", "waiting_user", "resolved", "closed"];
const MAX_TICKET_SUBJECT_CHARS = 200;
const MAX_TICKET_TEXT_CHARS = 5000;
/** Kept in one column and sent as a whole */
const MAX_TICKET_MESSAGES = 200;

const ticketMissing = () => new Error("CORE.TICKET_NOT_FOUND: Diese Anfrage gibt es nicht.");

function readTicketText(raw: unknown, what: string, maxChars: number): string {
  const text = String(raw ?? "").trim();
  if (!text) throw invalidInput(`CORE.TICKET_INVALID: Bitte fülle noch das Feld „${what}“ aus.`);
  if (text.length > maxChars) throw invalidInput(`CORE.TICKET_INVALID: „${what}“ ist zu lang (höchstens ${maxChars} Zeichen).`);
  return text;
}

/** The part of a request its member may see. Internal notes are not in it. */
function readTicket(row: Record<string, unknown>) {
  const messages = JSON.parse(String(row.messages_json)) as Array<{ authorRole: string; body: string; createdAt: string }>;
  return {
    id: String(row.id),
    category: String(row.category),
    subject: String(row.subject),
    status: String(row.status),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    sharedProject: row.shared_project_id ? { id: String(row.shared_project_id), title: String(row.shared_project_title) } : null,
    messages: messages.map((m) => ({ from: m.authorRole === "support" ? "support" : "member", body: m.body, createdAt: m.createdAt })),
  };
}

const TICKETS_WITH_PROJECT = `SELECT t.*, p.id AS shared_project_id, p.title AS shared_project_title, u.display_name AS member_name, u.email AS member_email
  FROM support_tickets t JOIN users u ON u.id = t.user_id
  LEFT JOIN project_shares s ON s.id = t.project_share_id AND s.revoked_at IS NULL
  LEFT JOIN projects p ON p.id = s.project_id`;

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
    const subject = readTicketText(input.subject, "Betreff", MAX_TICKET_SUBJECT_CHARS);
    const body = readTicketText(input.body, "Nachricht", MAX_TICKET_TEXT_CHARS);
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
        subject,
        body,
        projectShareId,
        JSON.stringify([{ authorRole: actor.role, body, createdAt: now }]),
        now,
        now
      );

    return { ticketId, projectShareId, status: "open" };
  }

  public listOwnTickets(actor: AuthActor) {
    this.policy.assert(actor, "support.contact");
    const rows = this.db.db.prepare(`${TICKETS_WITH_PROJECT} WHERE t.user_id = ? ORDER BY t.updated_at DESC`).all(actor.userId!) as Array<Record<string, unknown>>;
    return rows.map(readTicket);
  }

  /** The member writes again. A request that was answered or done is open again with that. */
  public replyAsMember(actor: AuthActor, ticketId: string, rawBody: unknown) {
    this.policy.assert(actor, "support.contact");
    const body = readTicketText(rawBody, "Nachricht", MAX_TICKET_TEXT_CHARS);
    const now = new Date().toISOString();
    this.db.transaction(() => {
      const row = this.db.db.prepare("SELECT status, messages_json FROM support_tickets WHERE id = ? AND user_id = ?").get(ticketId, actor.userId!) as
        | { status: string; messages_json: string }
        | undefined;
      if (!row) throw ticketMissing();
      if (row.status === "closed") {
        throw Object.assign(new Error("CORE.TICKET_CLOSED: Diese Anfrage ist abgeschlossen. Schreib uns dafür bitte eine neue."), { statusCode: 409 });
      }
      const messages = JSON.parse(row.messages_json) as unknown[];
      if (messages.length >= MAX_TICKET_MESSAGES) {
        throw Object.assign(new Error("CORE.TICKET_FULL: Dieser Verlauf ist voll. Schreib uns dafür bitte eine neue Anfrage."), { statusCode: 409 });
      }
      messages.push({ authorRole: actor.role, body, createdAt: now });
      const status = row.status === "waiting_user" || row.status === "resolved" ? "open" : row.status;
      this.db.db.prepare("UPDATE support_tickets SET status = ?, messages_json = ?, updated_at = ? WHERE id = ?").run(status, JSON.stringify(messages), now, ticketId);
    });
    const row = this.db.db.prepare(`${TICKETS_WITH_PROJECT} WHERE t.id = ?`).get(ticketId) as Record<string, unknown>;
    return { ticket: readTicket(row) };
  }

  public listAllTickets(actor: AuthActor) {
    this.policy.assert(actor, "support.manage");
    const rows = this.db.db.prepare(`${TICKETS_WITH_PROJECT} ORDER BY t.updated_at DESC`).all() as Array<Record<string, unknown>>;
    const names = new Map((this.db.db.prepare("SELECT id, display_name FROM users WHERE role != 'user'").all() as Array<{ id: string; display_name: string }>).map((u) => [u.id, u.display_name]));
    return rows
      .map((r) => ({
        ...readTicket(r),
        memberId: String(r.user_id),
        memberName: String(r.member_name),
        memberEmail: String(r.member_email),
        internalNotes: (JSON.parse(String(r.internal_notes_json)) as Array<{ actorId: string; note: string; createdAt: string }>).map((n) => ({
          authorName: names.get(n.actorId) ?? "Ehemaliges Teammitglied",
          note: n.note,
          createdAt: n.createdAt,
        })),
      }))
      .sort((a, b) => TICKET_ORDER.indexOf(a.status) - TICKET_ORDER.indexOf(b.status));
  }

  /** Answers a request with a new status, or only leaves a note for the team. `seenMessages` is how many messages the answer is based on. */
  public replyAsAdmin(
    actor: AuthActor,
    ticketId: string,
    input: { status?: "in_progress" | "waiting_user" | "resolved" | "closed"; publicReply?: string; internalNote?: string; seenMessages?: number }
  ) {
    this.policy.assert(actor, "support.manage");
    const reply = String(input.publicReply ?? "").trim();
    const note = String(input.internalNote ?? "").trim();
    if (reply ? !input.status : !note || input.status) {
      throw invalidInput("CORE.TICKET_REPLY_REQUIRED: Eine Antwort braucht einen Text und einen Stand. Eine interne Notiz ändert den Stand nicht.");
    }
    let status = input.status ?? "";
    const now = new Date().toISOString();
    this.db.transaction(() => {
      const row = this.db.db.prepare("SELECT * FROM support_tickets WHERE id = ?").get(ticketId) as Record<string, unknown> | undefined;
      if (!row) throw ticketMissing();
      const messages = JSON.parse(String(row.messages_json)) as Array<Record<string, unknown>>;
      if (input.seenMessages !== undefined && input.seenMessages !== messages.length) {
        throw Object.assign(new Error("CORE.TICKET_CONFLICT: Inzwischen ist eine neue Nachricht da. Lies sie bitte zuerst; dein Text bleibt stehen."), { statusCode: 409 });
      }
      if (reply) messages.push({ authorRole: "support", body: reply, createdAt: now });
      const internalNotes = JSON.parse(String(row.internal_notes_json)) as Array<Record<string, unknown>>;
      if (note) internalNotes.push({ actorId: actor.userId, note, createdAt: now });
      status ||= String(row.status);

      this.db.db
        .prepare("UPDATE support_tickets SET status = ?, messages_json = ?, internal_notes_json = ?, updated_at = ? WHERE id = ?")
        .run(status, JSON.stringify(messages), JSON.stringify(internalNotes), reply ? now : String(row.updated_at), ticketId);

      // Nobody needs the project any more once the request is done with
      if (status === "closed") {
        this.db.db.prepare("UPDATE project_shares SET revoked_at = ? WHERE support_ticket_id = ? AND revoked_at IS NULL").run(now, ticketId);
      }

      if (!reply) return;
      this.notifications.notify(String(row.user_id), {
        kind: "support_reply",
        title: `Antwort auf deine Anfrage „${String(row.subject)}“`,
        body: reply,
        link: `/app/support?id=${encodeURIComponent(ticketId)}`,
      });
    });
    return { ok: true, status };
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
         FROM users WHERE id != 'deleted-user' ORDER BY created_at DESC`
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
      this.db.db
        .prepare(
          // A suspension does not cancel a deletion the member has asked for
          `UPDATE users SET state_before_deletion = CASE WHEN ?1 != 'deletion_pending' THEN NULL
                                                         WHEN account_state = 'deletion_pending' THEN state_before_deletion
                                                         ELSE account_state END,
                            deletion_requested_at = CASE ?1 WHEN 'deletion_pending' THEN COALESCE(deletion_requested_at, ?2)
                                                            WHEN 'suspended' THEN deletion_requested_at END,
                            account_state = ?1, updated_at = ?2 WHERE id = ?3`
        )
        .run(state, now, targetUserId);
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
}
