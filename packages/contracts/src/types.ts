export const CORE_CONTRACT_VERSION = "1.0.0" as const;
export const CORE_UNITS = "mm" as const;
export const CORE_COORDINATE_SYSTEM = "RH_Z_UP" as const;

export type StoredRole = "user" | "moderator" | "admin";
export type SessionRole = "guest" | StoredRole;
export type AccountState = "pending_verification" | "active" | "suspended" | "deletion_pending";

export type LocaleCode = "de" | "en" | "fr" | "es" | "nl";
export const SUPPORTED_LOCALES: readonly LocaleCode[] = ["de", "en", "fr", "es", "nl"] as const;
export type ThemeMode = "system" | "light" | "dark";

export type Capability =
  | "public.browse"
  | "support.contact"
  | "account.manage.own"
  | "project.read.own"
  | "project.write.own"
  | "project.export.own"
  | "library.manage.own"
  | "objects.manage.own"
  | "profiles.manage.own"
  | "fittests.manage.own"
  | "batches.manage.own"
  | "share.manage.own"
  | "community.read"
  | "community.contribute"
  | "community.comment"
  | "community.react"
  | "community.report"
  | "submission.create.own"
  | "submission.review"
  | "community.hide"
  | "community.restrict.temporary"
  | "community.restrict.extended"
  | "appeal.review"
  | "catalog.recommend.public"
  | "catalog.publish.public"
  | "moderation.access"
  | "admin.access"
  | "role.manage"
  | "account.suspend"
  | "module.manage"
  | "standards.manage"
  | "support.manage"
  | "translations.manage"
  | "system.configure"
  | "operations.manage"
  | "privacy.manage"
  | "audit.read.moderation"
  | "audit.read.all";

export type IssuePrefix = "CORE" | "LABEL" | "SPARE" | "BOX" | "CRAFT" | "BRICK" | "SWAP" | "GADGET" | "SIGN" | "ORG" | "GAME" | "TAG" | "CABINET";
export type IssueSeverity = "blocker" | "warning" | "info";

export interface StructuredIssue {
  code: `${IssuePrefix}.${string}`;
  severity: IssueSeverity;
  fieldPaths: string[];
  messageKey: string;
  messageParams?: Record<string, string | number | boolean>;
  suggestedAction?: string;
}

export type VerificationArea = "schema" | "geometry" | "slicer" | "physical_print";
export type VerificationStatus = "not_run" | "passed" | "failed" | "inconclusive";

export interface VerificationRecord {
  area: VerificationArea;
  status: VerificationStatus;
  verifier?: string | null;
  toolVersion?: string | null;
  inputDigest?: string | null;
  verifiedAt?: string | null;
  notes?: string | null;
}

export type SourceKind =
  | "platform_defined"
  | "user_measured"
  | "manufacturer_documented"
  | "standard_documented";

export type SourceVerificationStatus = "not_applicable" | "unverified" | "verified" | "disputed";

export interface ReferenceStandardEntry {
  stableId: string;
  revisionId: string;
  sourceKind: SourceKind;
  sourceVerificationStatus: SourceVerificationStatus;
  title: string;
  editionOrVersion: string;
  sourceUrlOrProof: string;
  scope: string;
  parameters: Record<string, number | string | boolean>;
  units: "mm";
  rightsNote: string;
  createdAt: string;
}

export type MatingRole = "female" | "male";
export type CylindricalClearanceBasis = "diametral" | "radial";
export type PrismaticClearanceBasis = "normal_offset";
export type ClearanceBasis = CylindricalClearanceBasis | PrismaticClearanceBasis;

export interface CylindricalFitDefinition {
  kind: "cylindrical";
  /** Spare part templates carry it along. */
  schemaVersion?: string;
  matingRole: MatingRole;
  clearance: {
    basis: CylindricalClearanceBasis;
    valueMm: number;
  };
  axialClearanceMm: number;
}

export interface PrismaticFitDefinition {
  kind: "prismatic";
  /** Spare part templates carry it along. */
  schemaVersion?: string;
  matingRole: MatingRole;
  clearance: {
    basis: PrismaticClearanceBasis;
    valueMm: number;
  };
  axialClearanceMm: number;
  profileRef: {
    profileId: string;
    profileRevisionId: string;
  };
}

export type FitDefinition = CylindricalFitDefinition | PrismaticFitDefinition;

export interface FitTestDelta {
  parameterPath: string;
  quantity: "clearance";
  basis: ClearanceBasis;
  valueMm: number;
}

export interface FitTestVariant {
  id: string;
  label: string;
  delta: FitTestDelta;
  resolvedTargetMm?: number;
}

export type ExportFormat = "stl" | "3mf" | "stl-zip" | "forge-project-json" | "forge-project-zip";

export interface ModuleManifest {
  moduleId: string;
  moduleVersion: string;
  compatibleCoreRange: string;
  schemaVersion: string;
  parameterSchemaRef: string;
  editorEntry: string;
  validateEntry: string;
  buildEntry: string;
  templateProvider: string;
  moderationChecklistRef: string;
  supportedExports: ExportFormat[];
  internalOnly?: boolean;
}

export interface ModuleRelease {
  releaseId: string;
  moduleId: string;
  moduleVersion: string;
  coreContractVersion: string;
  schemaVersion: string;
  buildHash: string;
  engineVersion: string;
  libraryVersions: Record<string, string>;
  qualityProfiles: Record<string, { circularSegments: number; curveToleranceMm: number }>;
  enabled: boolean;
  publishedAt: string;
}

export interface AssetReference {
  assetId: string;
  sha256: string;
  mediaType: string;
  role?: string;
}

export interface ProjectRevision {
  projectId: string;
  revisionId: string;
  parentRevisionId: string | null;
  coreContractVersion: string;
  moduleId: string;
  moduleVersion: string;
  schemaVersion: string;
  units: "mm";
  coordinateSystem: "RH_Z_UP";
  parameters: Record<string, unknown>;
  assetRefs: AssetReference[];
  referenceObjectRevisionIds: string[];
  stylePresetRevisionId: string | null;
  printProfileRevisionId: string | null;
  createdAt: string;
}

export interface DependencyManifest {
  moduleRelease: {
    moduleId: string;
    moduleVersion: string;
    schemaVersion: string;
    engineVersion: string;
    buildHash: string;
  };
  fonts: Array<{
    fontId: string;
    version: string;
    sha256: string;
    license: string;
    redistributable: boolean;
  }>;
  templates: Array<{ templateId: string; revisionId: string }>;
  standards: Array<{ stableId: string; revisionId: string; snapshot: ReferenceStandardEntry }>;
  referenceObjects: Array<{
    referenceObjectId: string;
    revisionId: string;
    snapshot: {
      measurementSchemaId: string;
      measuredValues: Record<string, number>;
      measurementMethod: string;
      uncertaintyMm: number | null;
      sourceKind: SourceKind;
    };
  }>;
  stylePresetSnapshot: Record<string, unknown> | null;
  printProfileSnapshot: Record<string, unknown> | null;
  libraries: Record<string, string>;
}

export interface ProjectTransferPackage {
  formatId: "funkonext.forge.project-transfer";
  formatVersion: "1.0.0";
  packageKind: "portable-json" | "archive-manifest";
  completeness: "complete" | "incomplete";
  missingDependencies: string[];
  projectMeta: {
    title: string;
    tags: string[];
    sourceExportedAt: string;
  };
  revision: ProjectRevision;
  dependencies: DependencyManifest;
  assets: Array<{
    assetId: string;
    sha256: string;
    mediaType: string;
    originalFilename: string;
    encoding: "base64" | "relative-path";
    data?: string;
    relativePath?: string;
  }>;
}

export type GeometryPurpose = "preview" | "validation" | "export" | "fit_test";
export type PartRole = "body" | "insert" | "hardware_reference" | "fit_coupon";
export type QualityProfileName = "preview" | "standard" | "export";

export interface GeometryRequest {
  requestId: string;
  revisionId?: string;
  workingCopyToken?: string;
  actorUserId?: string;
  purpose: GeometryPurpose;
  moduleId: string;
  moduleVersion: string;
  engineVersion: string;
  qualityProfile: QualityProfileName;
  parameters: Record<string, unknown>;
  inputDigest: string;
}

export interface MeshData {
  positions: number[];
  indices: number[];
  vertexCount: number;
  triangleCount: number;
}

export interface GeometryPart {
  partId: string;
  nameKey: string;
  role: PartRole;
  meshRef: string;
  colorHex?: string;
  transform: number[]; // 4x4 column-major matrix in RH_Z_UP mm
  boundsMm: {
    min: [number, number, number];
    max: [number, number, number];
    size: [number, number, number];
  };
  materialRegionIds: string[];
  volumeMm3: number;
  manifold: boolean;
  mesh?: MeshData;
  /** What the material estimate reads off the mesh; comes instead of it where the mesh is not handed out. */
  figures?: PartFigures;
}

export interface PartFigures {
  /** Null if it is not known */
  surfaceMm2: number | null;
  /** Heights at which the part has material */
  heights: Array<[from: number, to: number]>;
}

export interface GeometryResult {
  requestId: string;
  revisionId?: string;
  workingCopyToken?: string;
  inputDigest: string;
  engineVersion: string;
  parts: GeometryPart[];
  dimensionsMm: [number, number, number];
  issues: StructuredIssue[];
  checks: Record<VerificationArea, VerificationRecord>;
  svgTopView?: string;
  metadata?: Record<string, unknown>;
  durationMs: number;
}

export type JobState =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancel_requested"
  | "cancelled";

export type SubmissionState =
  | "submitted"
  | "in_review"
  | "changes_requested"
  | "approved"
  | "rejected"
  | "withdrawn"
  | "superseded";

export type PublicationState =
  | "unpublished"
  | "published"
  | "hidden"
  | "withdrawn"
  | "archived";

export type ModerationCaseState =
  | "open"
  | "claimed"
  | "in_review"
  | "awaiting_author"
  | "escalated"
  | "decided"
  | "closed";

export type AppealState = "submitted" | "in_review" | "upheld" | "overturned" | "closed";

export type SupportTicketState = "open" | "in_progress" | "waiting_user" | "resolved" | "closed";

export type RestrictionScope = "community_post" | "community_comment" | "community_submit";

export type DomainEventType =
  | "ProjectRevisionCreated"
  | "ExportCompleted"
  | "SubmissionReviewed"
  | "PublicationChanged"
  | "RoleChanged"
  | "RestrictionApplied"
  | "AppealDecided";

export interface DomainEvent<T = Record<string, unknown>> {
  eventId: string;
  eventType: DomainEventType;
  contractVersion: typeof CORE_CONTRACT_VERSION;
  occurredAt: string;
  aggregateId: string;
  payload: T;
}

export interface ReferenceCouponParameters {
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  holeDiameterMm: number;
  holeFit?: CylindricalFitDefinition;
  labelText: string;
  /** Font of the label; without one the default font is used. */
  textFontId?: string;
  labelDepthMm: number;
  /** Label level with the surface instead of raised. */
  flatMarking?: boolean;
  includeHardwareReference: boolean;
  colorHex: string;
  accentColorHex: string;
}
