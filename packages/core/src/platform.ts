import { randomUUID } from "node:crypto";
import type { ReferenceCouponParameters } from "@funkonext/contracts";
import { validateReferenceCouponParameters } from "@funkonext/contracts";
import {
  DEFAULT_REFERENCE_COUPON_PARAMS,
  REFERENCE_COUPON_MANIFEST,
  REFERENCE_COUPON_RELEASE,
  buildReferenceCouponGeometry,
  validateReferenceCouponDomain,
} from "@funkonext/geometry";
import { AccountLifecycleService } from "./account-lifecycle.js";
import { ContentDeletionService } from "./content-deletion.js";
import { ForgeDatabase } from "./db.js";
import { SafetyService } from "./content-guard.js";
import { DevCapturedMailTransport, IdentityService, type MailTransport } from "./identity.js";
import { PolicyService } from "./policy.js";
import { ModuleRegistry } from "./registry.js";
import {
  AdminService,
  AuditService,
  CatalogService,
  CommunityService,
  ModerationService,
  NotificationService,
  SupportService,
} from "./services-platform.js";
import {
  AssetService,
  BatchService,
  ExportService,
  FitTestService,
  GeometryService,
  PrintJournalService,
  PrintProfileService,
  ProjectService,
  ReferenceObjectService,
  StyleService,
} from "./services-workspace.js";
import { LocalPrivateObjectStore, MemoryPrivateObjectStore, type ObjectStore } from "./storage.js";

export interface PlatformOptions {
  dbPath?: string;
  storageDir?: string;
  objectStore?: ObjectStore;
  mailTransport?: MailTransport;
}

export class ForgePlatform {
  public readonly db: ForgeDatabase;
  public readonly store: ObjectStore;
  public readonly registry: ModuleRegistry;
  public readonly policy: PolicyService;
  public readonly identity: IdentityService;
  public readonly audit: AuditService;
  public readonly safety: SafetyService;
  public readonly notifications: NotificationService;
  public readonly assets: AssetService;
  public readonly referenceObjects: ReferenceObjectService;
  public readonly printProfiles: PrintProfileService;
  public readonly styles: StyleService;
  public readonly geometry: GeometryService;
  public readonly accounts: AccountLifecycleService;
  public readonly deletion: ContentDeletionService;
  public readonly projects: ProjectService;
  public readonly exports: ExportService;
  public readonly fitTests: FitTestService;
  public readonly batches: BatchService;
  public readonly journal: PrintJournalService;
  public readonly catalog: CatalogService;
  public readonly community: CommunityService;
  public readonly moderation: ModerationService;
  public readonly support: SupportService;
  public readonly admin: AdminService;

  constructor(options: PlatformOptions = {}) {
    this.db = new ForgeDatabase(options.dbPath ?? ":memory:");
    this.store =
      options.objectStore ??
      (options.storageDir ? new LocalPrivateObjectStore(options.storageDir) : new MemoryPrivateObjectStore());

    this.registry = new ModuleRegistry(this.db);
    this.policy = new PolicyService(this.db);
    this.audit = new AuditService(this.db, this.policy);
    this.safety = new SafetyService(this.db, this.policy, this.audit);
    this.identity = new IdentityService(this.db, options.mailTransport ?? new DevCapturedMailTransport(), this.safety);
    this.accounts = new AccountLifecycleService(this.db, this.policy, this.store, this.identity, this.audit);
    this.deletion = new ContentDeletionService(this.db, this.policy, this.store, this.accounts, this.audit);
    this.notifications = new NotificationService(this.db, this.policy);
    this.assets = new AssetService(this.db, this.policy, this.store, this.safety);
    this.referenceObjects = new ReferenceObjectService(this.db, this.policy);
    this.printProfiles = new PrintProfileService(this.db, this.policy);
    this.styles = new StyleService(this.db, this.policy);
    this.geometry = new GeometryService(this.registry);
    this.projects = new ProjectService(this.db, this.policy, this.registry, this.store, this.safety);
    this.exports = new ExportService(this.db, this.policy, this.projects, this.geometry, this.registry, this.store);
    this.fitTests = new FitTestService(this.db, this.policy, this.projects, this.geometry);
    this.batches = new BatchService(this.db, this.policy, this.projects, this.geometry, this.store, this.safety);
    this.journal = new PrintJournalService(this.db, this.policy);
    this.catalog = new CatalogService(this.db, this.policy, this.audit);
    this.community = new CommunityService(this.db, this.policy, this.projects, this.referenceObjects, this.store, this.safety);
    this.moderation = new ModerationService(this.db, this.policy, this.notifications, this.audit);
    this.support = new SupportService(this.db, this.policy, this.projects, this.notifications);
    this.admin = new AdminService(this.db, this.policy, this.identity, this.registry, this.audit);

    this.registerBuiltInReferenceModule();
    this.seedDefaults();
  }

  private registerBuiltInReferenceModule(): void {
    this.registry.register({
      manifest: REFERENCE_COUPON_MANIFEST,
      release: REFERENCE_COUPON_RELEASE,
      defaultParameters: DEFAULT_REFERENCE_COUPON_PARAMS as unknown as Record<string, unknown>,
      validateParameters(params) {
        const schema = validateReferenceCouponParameters(params);
        if (!schema.valid) return schema.issues;
        return validateReferenceCouponDomain(schema.data as ReferenceCouponParameters);
      },
      buildGeometry: buildReferenceCouponGeometry,
      moderationChecklist: [
        { id: "completeness", label: "Angaben, Beschreibung und Lizenz vollständig", required: true },
        { id: "geometry-valid", label: "Geometrieprüfung ohne Blocker bestanden", required: true },
        { id: "rights-clear", label: "Keine Schutzrechts- oder Privatdatenverletzung", required: true },
      ],
    });
  }

  private seedDefaults(): void {
    const now = "2026-12-15T00:00:00.000Z";

    // Default platform settings (idempotent)
    const defaultSettings: Array<[string, Record<string, unknown>]> = [
      ["product_name", { value: "Funkonext Forge" }],
      ["allowed_locales", { locales: ["de", "en", "fr", "es", "nl"] }],
      ["moderator_max_restriction_hours", { hours: 24 }],
      ["upload_max_bytes", { bytes: 8 * 1024 * 1024 }],
    ];
    for (const [key, val] of defaultSettings) {
      this.db.db
        .prepare("INSERT OR IGNORE INTO platform_settings (key, version, value_json, updated_at) VALUES (?, 1, ?, ?)")
        .run(key, JSON.stringify(val), now);
    }

    // Default system print profiles for printers of several vendors; missing ones are added to existing databases too.
    {
      const presets = [
        {
          id: "preset-generic-pla",
          revId: "preset-rev-generic-pla-1",
          name: "Standard FDM · 0,4 mm Düse · PLA",
          printer: "Allgemeiner FDM-Drucker",
          vol: [220, 220, 220],
          nozzle: 0.4,
          layer: 0.2,
          matRevId: "mat-rev-pla-generic-1",
          matName: "PLA Standard",
        },
        {
          id: "preset-generic-petg",
          revId: "preset-rev-generic-petg-1",
          name: "Standard FDM · 0,4 mm Düse · PETG",
          printer: "Allgemeiner FDM-Drucker",
          vol: [220, 220, 220],
          nozzle: 0.4,
          layer: 0.2,
          matRevId: "mat-rev-petg-generic-1",
          matName: "PETG Standard",
        },
        {
          id: "preset-creality-ender3",
          revId: "preset-rev-creality-ender3-1",
          name: "Creality Ender-3 V3 SE · 0,4 mm · PLA",
          printer: "Creality Ender-3 V3 SE",
          vol: [220, 220, 250],
          nozzle: 0.4,
          layer: 0.2,
          matRevId: "mat-rev-pla-generic-1",
          matName: "PLA Standard",
        },
        {
          id: "preset-prusa-mk4",
          revId: "preset-rev-prusa-mk4-1",
          name: "Prusa MK4 · 0,4 mm · PLA",
          printer: "Prusa MK4",
          vol: [250, 210, 220],
          nozzle: 0.4,
          layer: 0.2,
          matRevId: "mat-rev-pla-generic-1",
          matName: "PLA Standard",
        },
        {
          id: "preset-bambu-a1mini",
          revId: "preset-rev-bambu-a1mini-1",
          name: "Bambu Lab A1 mini · 0,4 mm · PLA",
          printer: "Bambu Lab A1 mini",
          vol: [180, 180, 180],
          nozzle: 0.4,
          layer: 0.2,
          matRevId: "mat-rev-pla-bambu-1",
          matName: "PLA Basic",
        },
        {
          id: "preset-bambu-p1s",
          revId: "preset-rev-bambu-p1s-1",
          name: "Bambu Lab P1S · 0,4 mm · PETG",
          printer: "Bambu Lab P1S",
          vol: [256, 256, 256],
          nozzle: 0.4,
          layer: 0.2,
          matRevId: "mat-rev-petg-bambu-1",
          matName: "PETG HF",
        },
      ];
      const hasPreset = this.db.db.prepare("SELECT 1 FROM print_profiles WHERE id = ?");
      for (const p of presets) {
        if (hasPreset.get(p.id)) continue;
        this.db.db
          .prepare(
            "INSERT INTO print_profiles (id, owner_id, name, is_system_preset, current_revision_id, created_at, updated_at) VALUES (?, NULL, ?, 1, ?, ?, ?)"
          )
          .run(p.id, p.name, p.revId, now, now);
        this.db.db
          .prepare(
            `INSERT INTO print_profile_revisions (revision_id, print_profile_id, printer_name, build_volume_mm_json, nozzle_mm, layer_height_mm, material_profile_revision_id, material_name, orientation, supports_required, notes, version_number, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'flat_z0', 0, 'System-Ausgangsprofil (anpassbar, keine pauschale Passgarantie)', 1, ?)`
          )
          .run(p.revId, p.id, p.printer, JSON.stringify(p.vol), p.nozzle, p.layer, p.matRevId, p.matName, now);
      }
    }

    // Seed baseline standards register entries (Section 8)
    const stdCount = (this.db.db.prepare("SELECT COUNT(*) as cnt FROM reference_standards").get() as { cnt: number }).cnt;
    if (stdCount === 0) {
      this.db.db
        .prepare(
          `INSERT INTO reference_standards (revision_id, stable_id, source_kind, source_verification_status, title, edition_or_version, source_url_or_proof, scope, parameters_json, units, rights_note, created_at)
           VALUES (?, ?, 'platform_defined', 'not_applicable', ?, '1.0', 'internal://funkonext-forge/standards/core-coupon', ?, ?, 'mm', 'Plattformeigene Konvention', ?)`
        )
        .run(
          "std-rev-core-coupon-1",
          "fnx.core.reference-coupon.standard",
          "Referenz-Prüfkörper 50 × 26 mm",
          "Interner Prüfkörper für Fundament- und Exportabnahme",
          JSON.stringify({ lengthMm: 50, widthMm: 26, heightMm: 5, holeDiameterMm: 6 }),
          now
        );
    }

    // Seed public FAQ entries (multi-language baseline)
    const faqCount = (this.db.db.prepare("SELECT COUNT(*) as cnt FROM faq_entries").get() as { cnt: number }).cnt;
    if (faqCount === 0) {
      const faqs = [
        [
          "faq-free",
          "de",
          "Ist Funkonext Forge wirklich komplett kostenlos?",
          "Ja. Alle normalen Funktionen — einschließlich eigener Projekte, Versionen, Passproben sowie STL- und 3MF-Export — sind ohne Abo, Credits oder Wasserzeichen kostenlos.",
          1,
        ],
        [
          "faq-privacy",
          "de",
          "Sind meine Projekte standardmäßig privat?",
          "Ja. Jeder Entwurf, jedes Referenzobjekt und jedes Druckjournal bleibt zunächst privat. Erst durch deine bewusste Einreichung und eine unabhängige Moderationsprüfung erscheint ein Beitrag in der Mitglieder-Community.",
          2,
        ],
        [
          "faq-units",
          "de",
          "In welcher Einheit arbeitet die Plattform?",
          "Alle Längen werden intern eindeutig in Millimetern (mm) und im Koordinatensystem RH_Z_UP gespeichert. Ein deutsches Komma wird ohne stille Rundung übernommen.",
          3,
        ],
        [
          "faq-free-en",
          "en",
          "Is Funkonext Forge completely free?",
          "Yes. All standard creation, revision, fit-test, and STL/3MF export features are completely free with no paywalls, credits, or watermarks.",
          1,
        ],
      ] as const;
      for (const [id, locale, q, a, order] of faqs) {
        this.db.db
          .prepare("INSERT INTO faq_entries (id, locale, question, answer, sort_order, status, updated_at) VALUES (?, ?, ?, ?, ?, 'published', ?)")
          .run(id, locale, q, a, order, now);
      }
    }

    // Seed public catalog preview entry (strictly projected, no editor/mesh for guests)
    const catCount = (this.db.db.prepare("SELECT COUNT(*) as cnt FROM public_catalog_entries").get() as { cnt: number }).cnt;
    if (catCount === 0) {
      const previewSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 150" role="img" aria-label="Vorschau Referenz-Prüfkörper">
        <rect x="25" y="25" width="210" height="100" rx="10" fill="#2A3B4C" stroke="#0f172a" stroke-width="2"/>
        <circle cx="64" cy="75" r="16" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>
        <text x="148" y="81" text-anchor="middle" fill="#E87A3E" font-family="Segoe UI, sans-serif" font-weight="800" font-size="24">AÖB 01</text>
      </svg>`;
      this.db.db
        .prepare(
          `INSERT INTO public_catalog_entries (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', 1, ?, ?, ?)`
        )
        .run(
          "referenz-pruefkoerper-50x26",
          "tpl-core-reference-coupon",
          "tpl-rev-core-reference-1",
          REFERENCE_COUPON_MANIFEST.moduleId,
          REFERENCE_COUPON_MANIFEST.moduleVersion,
          "Referenz-Prüfkörper mit Bohrung & Prägung",
          "Kuratierte Referenzvorlage des gemeinsamen Fundaments zum Prüfen von Maßhaltigkeit, Passungsspiel und 3MF-Mehrfarbexport.",
          "Werkstatt-Kalibrierung, Passungsprüfung und Funktionsnachweis",
          "Fundament-Referenz",
          "ca. 50 × 26 × 5,8 mm",
          previewSvg,
          JSON.stringify({ parameters: DEFAULT_REFERENCE_COUPON_PARAMS }),
          "CC-BY-4.0",
          now,
          now,
          now
        );
    }
  }

  public listFaq(locale = "de") {
    const rows = this.db.db
      .prepare("SELECT id, locale, question, answer FROM faq_entries WHERE status = 'published' AND locale = ? ORDER BY sort_order ASC")
      .all(locale);
    if (rows.length > 0) return rows;
    return this.db.db
      .prepare("SELECT id, locale, question, answer FROM faq_entries WHERE status = 'published' AND locale = 'de' ORDER BY sort_order ASC")
      .all();
  }

  public close(): void {
    this.db.close();
  }
}

export function createDemoPlatform(options?: PlatformOptions): ForgePlatform {
  return new ForgePlatform(options);
}
