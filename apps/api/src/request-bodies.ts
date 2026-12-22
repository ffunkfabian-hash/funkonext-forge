import type { FastifyInstance, FastifyRequest } from "fastify";
import { SUPPORTED_LOCALES, type StructuredIssue } from "@funkonext/contracts";
import { invalidInput } from "@funkonext/core";

/**
 * What a request has to bring along at least. The services check meaning and limits of their own; this makes sure that
 * they get a value where they rely on one, and values the database knows where it only takes certain ones.
 */
type Schema = Record<string, unknown>;

const any: Schema = {};
const id: Schema = { type: "string", minLength: 1, maxLength: 200 };
const idOrNull: Schema = { type: ["string", "null"], maxLength: 200 };
const text = (maxLength: number): Schema => ({ type: "string", maxLength });
const textOrEmpty = (maxLength: number): Schema => ({ type: "string", maxLength, default: "" });
const needed = (maxLength: number): Schema => ({ type: "string", minLength: 1, maxLength });
const flag: Schema = { type: "boolean" };
const count: Schema = { type: "integer", minimum: 0 };
const positive: Schema = { type: "number", exclusiveMinimum: 0 };
const record: Schema = { type: "object" };
const oneOf = (...values: string[]): Schema => ({ enum: values });
const list = (items: Schema, maxItems = 500): Schema => ({ type: "array", items, maxItems });

const body = (required: Record<string, Schema>, optional: Record<string, Schema> = {}): Schema => ({
  type: "object",
  required: Object.keys(required),
  properties: { ...required, ...optional },
});
/** For requests that may also come without a body. */
const maybe = (optional: Record<string, Schema>): Schema => ({ type: ["object", "null"], properties: optional });

const locale = oneOf(...SUPPORTED_LOCALES);
const verdict = oneOf("passed", "failed", "inconclusive");
const quality = oneOf("preview", "standard", "export");
const sourceKind = oneOf("platform_defined", "user_measured", "manufacturer_documented", "standard_documented");
const tags = list(text(80), 50);
const projectLinks = {
  assetRefs: list(body({ assetId: id, sha256: text(100) })),
  referenceObjectRevisionIds: list(id),
  stylePresetRevisionId: idOrNull,
  printProfileRevisionId: idOrNull,
  moduleVersion: text(40),
};
const measurements = {
  description: text(5000),
  uncertaintyMm: { type: ["number", "null"] },
  evidenceAssetIds: list(id),
};
const customizer = maybe({ parameters: { type: ["object", "null"] } });
const collectionItem = { itemType: oneOf("catalog_model", "community_post"), targetId: id };
const csvRun = { projectId: id, csvText: text(5_000_000), mapping: record };

const BODIES: Record<string, Schema> = {
  "POST /api/v1/public/collections/:slug/preview": customizer,
  "POST /api/v1/public/collections/:slug/export": customizer,
  "POST /api/v1/public/collections/:slug/plotter": customizer,

  "POST /api/v1/auth/bootstrap-admin": body({ email: any, password: any, displayName: needed(200), bootstrapToken: text(1000) }),
  "POST /api/v1/auth/register": body({ email: any, password: any }, { displayName: textOrEmpty(200), locale }),
  "POST /api/v1/auth/verify-email": body({ token: needed(500) }),
  "POST /api/v1/auth/resend-verification": body({ email: any }),
  "POST /api/v1/auth/login": body({ email: any, password: any }, { totpCode: text(100), recoveryCode: text(100) }),
  "POST /api/v1/auth/password/reset-request": body({ email: any }),
  "POST /api/v1/auth/password/reset-confirm": body({ token: needed(500), newPassword: any }),
  "POST /api/v1/auth/mfa/verify": body({ code: needed(100) }),
  "PATCH /api/v1/auth/preferences": body({}, { displayName: text(200), bio: text(5000), locale, theme: oneOf("system", "light", "dark") }),

  "POST /api/v1/projects": body(
    { title: text(300), moduleId: id },
    { parameters: record, folder: text(200), tags, sourceOrigin: { type: ["object", "null"] }, ...projectLinks }
  ),
  "PATCH /api/v1/projects/:projectId": body(
    {},
    { title: text(300), folder: text(200), tags, favorite: flag, archived: flag, trashed: flag }
  ),
  "POST /api/v1/projects/:projectId/revisions": body(
    { expectedRevisionCounter: count, parameters: record },
    { milestoneLabel: { type: ["string", "null"], maxLength: 300 }, isAutosave: flag, ...projectLinks }
  ),
  "POST /api/v1/projects/:projectId/geometry/preview": maybe({
    parameters: { type: ["object", "null"] },
    revisionId: idOrNull,
    shareCode: idOrNull,
    qualityProfile: quality,
  }),
  "POST /api/v1/projects/:projectId/exports": body(
    { format: oneOf("stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip") },
    { revisionId: idOrNull, qualityProfile: quality, idempotencyKey: idOrNull, acceptedWarnings: list(text(200)) }
  ),
  "POST /api/v1/projects/:projectId/shares": maybe({
    revisionId: idOrNull,
    allowRemix: flag,
    purpose: oneOf("member_share", "support_access"),
    supportTicketId: idOrNull,
  }),

  "POST /api/v1/objects": body(
    { name: needed(200), measurementSchemaId: id, measuredValues: record, measurementMethod: needed(200) },
    { ...measurements, sourceKind }
  ),
  "POST /api/v1/objects/:objectId/revisions": body({ measuredValues: record, measurementMethod: needed(200) }, measurements),
  "POST /api/v1/print-profiles": body(
    {
      name: needed(200),
      printerName: needed(200),
      buildVolumeMm: { type: "array", items: positive, minItems: 3, maxItems: 3 },
      nozzleMm: positive,
      layerHeightMm: positive,
    },
    {
      materialProfileRevisionId: idOrNull,
      materialName: { type: ["string", "null"], maxLength: 200 },
      orientation: text(100),
      supportsRequired: flag,
      notes: text(5000),
    }
  ),
  "POST /api/v1/fit-tests": body(
    { projectId: id, featureId: id, fitDefinition: record, variants: list(record, 50) },
    {
      basisRevisionId: idOrNull,
      referenceObjectRevisionId: idOrNull,
      printProfileRevisionId: idOrNull,
      materialProfileRevisionId: idOrNull,
      orientation: text(100),
    }
  ),
  "POST /api/v1/fit-tests/:fitTestId/result": body(
    { selectedVariantId: id, resultStatus: verdict },
    { resultNotes: textOrEmpty(5000), photoAssetIds: list(id) }
  ),
  "POST /api/v1/fit-tests/:fitTestId/apply": body({ variantId: id }),
  "POST /api/v1/batches": body(
    {
      projectId: id,
      title: text(300),
      format: oneOf("stl", "3mf"),
      // How many are allowed is up to the batch service, which names the limit
      variants: list(body({ itemId: id, filename: needed(300), parameterOverrides: record }), 100_000),
    },
    { baseRevisionId: idOrNull, plates: flag }
  ),
  "POST /api/v1/journal": body(
    { title: text(300), outcome: verdict },
    {
      projectId: idOrNull,
      revisionId: idOrNull,
      printProfileRevisionId: idOrNull,
      orientation: text(100),
      reworkNotes: text(5000),
      notes: text(5000),
      photoAssetIds: list(id),
    }
  ),
  "POST /api/v1/labels/svg-report": maybe({ assetId: idOrNull, svgText: { type: ["string", "null"] } }),
  "POST /api/v1/labels/batches/csv-preview": body(csvRun, { baseRevisionId: idOrNull }),
  "POST /api/v1/labels/batches/csv-run": body(csvRun, { baseRevisionId: idOrNull, title: text(300) }),
  "POST /api/v1/projects/:id/csv-batch/preview": body({ csvText: text(5_000_000) }, { baseRevisionId: idOrNull }),
  "POST /api/v1/projects/:id/csv-batch/run": body({ csvText: text(5_000_000) }, { baseRevisionId: idOrNull }),

  "POST /api/v1/community/saved/toggle": body({ itemType: oneOf("catalog_model", "community_post", "user_collection"), targetId: id }),
  "POST /api/v1/community/collections": body({ title: any }, { description: text(20_000), category: text(200), tags }),
  "PATCH /api/v1/community/collections/:collectionId": body({}, { description: text(20_000), category: needed(200) }),
  "POST /api/v1/community/collections/:collectionId/items": body(collectionItem, { note: text(5000) }),
  "DELETE /api/v1/community/collections/:collectionId/items": body(collectionItem),
  "POST /api/v1/community/submissions": body(
    { projectId: id, title: needed(300), description: text(20_000), category: needed(200), license: needed(200) },
    { revisionId: idOrNull, submissionKind: oneOf("model_recipe", "make_photo"), tags, coverImageUrl: text(2000) }
  ),
  "POST /api/v1/community/posts/:postId/comments": body({ body: any }),
  "POST /api/v1/community/reports": body(
    { targetType: oneOf("post", "comment", "profile", "collection", "catalog_model", "make"), targetId: id, reason: needed(500) },
    { details: text(5000) }
  ),
  "POST /api/v1/community/appeals": body({ decisionId: id, reason: any }),
  "POST /api/v1/support/tickets": body(
    { category: needed(200), subject: needed(300), body: needed(20_000) },
    { shareProjectId: idOrNull, shareRevisionId: idOrNull }
  ),
  "POST /api/v1/support/tickets/:ticketId/messages": body({ body: needed(20_000) }),
  "POST /api/v1/notifications/read-all": maybe({ upTo: { type: ["string", "null"], maxLength: 40 } }),

  "POST /api/v1/moderation/cases/:caseId/decide": body(
    { expectedVersionCounter: count, action: oneOf("approve", "request_changes", "reject", "escalate"), authorMessage: text(5000) },
    { internalNote: text(5000), recommendPublicCatalog: flag, ruleVersion: text(40), checklist: record }
  ),
  "POST /api/v1/moderation/cases/:caseId/resolve": body(
    { expectedVersionCounter: count, action: oneOf("hide", "dismiss") },
    { authorMessage: text(500), internalNote: text(2000) }
  ),
  "POST /api/v1/moderation/posts/:postId/visibility": body({ state: oneOf("hidden", "published") }, { reason: text(500) }),
  "POST /api/v1/moderation/restrictions": body({
    targetUserId: id,
    caseKey: id,
    scopes: { ...list(oneOf("community_post", "community_comment", "community_submit"), 3), minItems: 1 },
    // Ten years: longer ones are a suspension, and a date far beyond that is none anymore
    durationHours: { ...positive, maximum: 87_600 },
    reason: needed(2000),
  }),
  "POST /api/v1/moderation/appeals/:appealId/decide": body(
    { outcome: oneOf("upheld", "overturned"), decisionNote: text(5000) },
    { internalNote: text(5000) }
  ),
  "POST /api/v1/moderation/user-collections/:collectionId/moderate": body(
    { status: oneOf("approved", "hidden", "under_review") },
    { reason: text(5000) }
  ),

  "POST /api/v1/admin/users/:userId/role": body(
    { role: oneOf("user", "moderator", "admin") },
    { reason: textOrEmpty(2000), moderatorScopes: body({ modules: list(id), languages: list(id), categories: list(id) }) }
  ),
  "POST /api/v1/admin/users/:userId/state": body(
    { state: oneOf("active", "suspended", "deletion_pending") },
    { reason: textOrEmpty(2000) }
  ),
  "POST /api/v1/admin/modules/:moduleId/:moduleVersion/toggle": body({ enabled: flag }),
  "POST /api/v1/admin/standards": body({}),
  "POST /api/v1/admin/catalog/public": body(
    {
      slug: id,
      templateId: id,
      moduleId: id,
      moduleVersion: needed(40),
      title: needed(300),
      summary: text(5000),
      useCase: text(5000),
      category: needed(200),
      approximateDimensionsMm: text(200),
      previewSvg: any,
      parameters: record,
      license: needed(200),
    },
    { status: oneOf("draft", "published", "withdrawn") }
  ),
  "POST /api/v1/admin/support/tickets/:ticketId/reply": body(
    {},
    { status: oneOf("in_progress", "waiting_user", "resolved", "closed"), publicReply: text(20_000), internalNote: text(5000), seenMessages: count }
  ),
  "PUT /api/v1/admin/settings/:key": body({}),
  "PUT /api/v1/admin/translations": body({ locale, key: id, value: text(20_000) }),
};

/** Fields a member fills in, by the name they see. All others are named as the request spells them. */
const FIELD_NAMES: Record<string, string> = {
  email: "E-Mail-Adresse",
  password: "Passwort",
  newPassword: "neues Passwort",
  displayName: "Anzeigename",
  title: "Titel",
  name: "Name",
  subject: "Betreff",
  body: "Nachricht",
  category: "Kategorie",
  description: "Beschreibung",
  reason: "Begründung",
  license: "Lizenz",
  printerName: "Drucker",
  buildVolumeMm: "Bauraum",
  nozzleMm: "Düsengröße",
  layerHeightMm: "Schichthöhe",
  measuredValues: "Messwerte",
  measurementMethod: "Messmethode",
  csvText: "Tabelle",
  code: "Code",
};

interface SchemaError {
  keyword: string;
  instancePath: string;
  params?: { missingProperty?: string; limit?: number };
}

export function isBodyError(err: unknown): err is Error & { validation: SchemaError[] } {
  return Array.isArray((err as { validation?: unknown }).validation);
}

/** Turns what the schema check found into one sentence for the member; `issues` names the fields for the surface. */
export function describeBodyError(err: { validation: SchemaError[] }): Error {
  const first = err.validation[0]!;
  const path = first.keyword === "required" ? `${first.instancePath}/${first.params?.missingProperty ?? ""}` : first.instancePath;
  const field = path.split("/").filter((part) => part && !/^\d+$/.test(part)).pop();
  const shown = field ? `„${FIELD_NAMES[field] ?? field}“` : "";
  const missing = first.keyword === "required" || (first.keyword === "minLength" && first.params?.limit === 1);
  const message = !shown
    ? "In der Anfrage fehlen die nötigen Angaben."
    : missing
      ? `Es fehlt noch eine Angabe: ${shown}.`
      : first.keyword === "maxLength"
        ? `Die Angabe ${shown} ist zu lang (höchstens ${first.params?.limit} Zeichen).`
        : `Die Angabe ${shown} ist ungültig.`;
  const issue: StructuredIssue = { code: "CORE.VALIDATION_FAILED", severity: "blocker", fieldPaths: [path || "/"], messageKey: message };
  return invalidInput(`CORE.VALIDATION_FAILED: ${message}`, [issue]);
}

const FOR_GUESTS = /^\/api\/v1\/(?:public\/|auth\/(?:login|register|verify-email|resend-verification|password|bootstrap-admin))/;

/** Checks the bodies above, but only after sign-in and CSRF token: who may not do something gets to hear that first. */
export function registerBodySchemas(app: FastifyInstance): void {
  const unused = new Set(Object.keys(BODIES));
  app.addHook("onRoute", (route) => {
    for (const method of [route.method].flat()) {
      const key = `${method} ${route.url}`;
      if (!BODIES[key]) continue;
      unused.delete(key);
      route.schema = { ...route.schema, body: BODIES[key] };
      route.attachValidation = true;
    }
  });
  app.addHook("onReady", async () => {
    if (unused.size) throw new Error(`Prüfung für unbekannte Route: ${[...unused].join(", ")}`);
  });
}

/** To be called at the end of the preHandler hook. */
export function assertBody(req: FastifyRequest): void {
  if (!req.validationError) return;
  if (!req.actor.userId && !FOR_GUESTS.test(req.url)) {
    throw Object.assign(new Error("CORE.AUTH_REQUIRED: Anmeldung erforderlich."), { statusCode: 401 });
  }
  throw req.validationError;
}
