import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { ErrorObject, ValidateFunction } from "ajv";
import type {
  FitDefinition,
  FitTestVariant,
  ModuleManifest,
  ModuleRelease,
  ProjectRevision,
  ProjectTransferPackage,
  ReferenceCouponParameters,
  ReferenceStandardEntry,
  StructuredIssue,
} from "./types.js";

const ajv = new Ajv2020({
  strict: true,
  allErrors: true,
  allowUnionTypes: true,
});
addFormats(ajv);

export const fitDefinitionSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/fit-definition.json",
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "matingRole", "clearance", "axialClearanceMm"],
      properties: {
        kind: { const: "cylindrical" },
        schemaVersion: { type: "string", maxLength: 20 },
        matingRole: { enum: ["female", "male"] },
        clearance: {
          type: "object",
          additionalProperties: false,
          required: ["basis", "valueMm"],
          properties: {
            basis: { enum: ["diametral", "radial"] },
            valueMm: { type: "number", minimum: -2, maximum: 10 },
          },
        },
        axialClearanceMm: { type: "number", minimum: -2, maximum: 20 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "matingRole", "clearance", "axialClearanceMm", "profileRef"],
      properties: {
        kind: { const: "prismatic" },
        schemaVersion: { type: "string", maxLength: 20 },
        matingRole: { enum: ["female", "male"] },
        clearance: {
          type: "object",
          additionalProperties: false,
          required: ["basis", "valueMm"],
          properties: {
            basis: { const: "normal_offset" },
            valueMm: { type: "number", minimum: -2, maximum: 10 },
          },
        },
        axialClearanceMm: { type: "number", minimum: -2, maximum: 20 },
        profileRef: {
          type: "object",
          additionalProperties: false,
          required: ["profileId", "profileRevisionId"],
          properties: {
            profileId: { type: "string", minLength: 1, maxLength: 100 },
            profileRevisionId: { type: "string", minLength: 1, maxLength: 100 },
          },
        },
      },
    },
  ],
} as const;

export const fitTestVariantSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/fit-test-variant.json",
  type: "object",
  additionalProperties: false,
  required: ["id", "label", "delta"],
  properties: {
    id: { type: "string", minLength: 1, maxLength: 64 },
    label: { type: "string", minLength: 1, maxLength: 80 },
    resolvedTargetMm: { type: "number" },
    delta: {
      type: "object",
      additionalProperties: false,
      required: ["parameterPath", "quantity", "basis", "valueMm"],
      properties: {
        parameterPath: { type: "string", pattern: "^/parameters/[A-Za-z0-9_./-]+$" },
        quantity: { const: "clearance" },
        basis: { enum: ["diametral", "radial", "normal_offset"] },
        valueMm: { type: "number", minimum: -5, maximum: 5 },
      },
    },
  },
} as const;

export const moduleManifestSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/module-manifest.json",
  type: "object",
  additionalProperties: false,
  required: [
    "moduleId",
    "moduleVersion",
    "compatibleCoreRange",
    "schemaVersion",
    "parameterSchemaRef",
    "editorEntry",
    "validateEntry",
    "buildEntry",
    "templateProvider",
    "moderationChecklistRef",
    "supportedExports",
  ],
  properties: {
    moduleId: { type: "string", pattern: "^[a-z][a-z0-9-]{1,48}$" },
    moduleVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    compatibleCoreRange: { type: "string", minLength: 1, maxLength: 40 },
    schemaVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    parameterSchemaRef: { type: "string", pattern: "^internal://schemas/[a-z0-9._/-]+$" },
    editorEntry: { type: "string", pattern: "^internal://modules/[a-z0-9._/-]+$" },
    validateEntry: { type: "string", pattern: "^internal://modules/[a-z0-9._/-]+$" },
    buildEntry: { type: "string", pattern: "^internal://modules/[a-z0-9._/-]+$" },
    templateProvider: { type: "string", pattern: "^internal://modules/[a-z0-9._/-]+$" },
    moderationChecklistRef: { type: "string", pattern: "^internal://checklists/[a-z0-9._/-]+$" },
    supportedExports: {
      type: "array",
      minItems: 1,
      uniqueItems: true,
      items: { enum: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"] },
    },
    internalOnly: { type: "boolean" },
  },
} as const;

export const moduleReleaseSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/module-release.json",
  type: "object",
  additionalProperties: false,
  required: [
    "releaseId",
    "moduleId",
    "moduleVersion",
    "coreContractVersion",
    "schemaVersion",
    "buildHash",
    "engineVersion",
    "libraryVersions",
    "qualityProfiles",
    "enabled",
    "publishedAt",
  ],
  properties: {
    releaseId: { type: "string", minLength: 1, maxLength: 100 },
    moduleId: { type: "string", pattern: "^[a-z][a-z0-9-]{1,48}$" },
    moduleVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    coreContractVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    schemaVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    buildHash: { type: "string", minLength: 8, maxLength: 128 },
    engineVersion: { type: "string", minLength: 1, maxLength: 80 },
    libraryVersions: { type: "object", additionalProperties: { type: "string" } },
    qualityProfiles: {
      type: "object",
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        required: ["circularSegments", "curveToleranceMm"],
        properties: {
          circularSegments: { type: "integer", minimum: 8, maximum: 256 },
          curveToleranceMm: { type: "number", minimum: 0.005, maximum: 2 },
        },
      },
    },
    enabled: { type: "boolean" },
    publishedAt: { type: "string", format: "date-time" },
  },
} as const;

export const referenceStandardEntrySchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/reference-standard-entry.json",
  type: "object",
  additionalProperties: false,
  required: [
    "stableId",
    "revisionId",
    "sourceKind",
    "sourceVerificationStatus",
    "title",
    "editionOrVersion",
    "sourceUrlOrProof",
    "scope",
    "parameters",
    "units",
    "rightsNote",
    "createdAt",
  ],
  properties: {
    stableId: { type: "string", minLength: 2, maxLength: 80 },
    revisionId: { type: "string", minLength: 2, maxLength: 80 },
    sourceKind: {
      enum: ["platform_defined", "user_measured", "manufacturer_documented", "standard_documented"],
    },
    sourceVerificationStatus: { enum: ["not_applicable", "unverified", "verified", "disputed"] },
    title: { type: "string", minLength: 2, maxLength: 160 },
    editionOrVersion: { type: "string", minLength: 1, maxLength: 80 },
    sourceUrlOrProof: { type: "string", minLength: 1, maxLength: 400 },
    scope: { type: "string", minLength: 2, maxLength: 300 },
    parameters: {
      type: "object",
      additionalProperties: { type: ["number", "string", "boolean"] },
    },
    units: { const: "mm" },
    rightsNote: { type: "string", minLength: 2, maxLength: 300 },
    createdAt: { type: "string", format: "date-time" },
  },
} as const;

export const projectRevisionSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/project-revision.json",
  type: "object",
  additionalProperties: false,
  required: [
    "projectId",
    "revisionId",
    "parentRevisionId",
    "coreContractVersion",
    "moduleId",
    "moduleVersion",
    "schemaVersion",
    "units",
    "coordinateSystem",
    "parameters",
    "assetRefs",
    "referenceObjectRevisionIds",
    "stylePresetRevisionId",
    "printProfileRevisionId",
    "createdAt",
  ],
  properties: {
    projectId: { type: "string", minLength: 1, maxLength: 100 },
    revisionId: { type: "string", minLength: 1, maxLength: 100 },
    parentRevisionId: { type: ["string", "null"] },
    coreContractVersion: { type: "string", const: "1.0.0" },
    moduleId: { type: "string", pattern: "^[a-z][a-z0-9-]{1,48}$" },
    moduleVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    schemaVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    units: { const: "mm" },
    coordinateSystem: { const: "RH_Z_UP" },
    parameters: { type: "object" },
    assetRefs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["assetId", "sha256", "mediaType"],
        properties: {
          assetId: { type: "string", minLength: 1, maxLength: 100 },
          sha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
          mediaType: { type: "string", minLength: 3, maxLength: 100 },
          role: { type: "string", maxLength: 50 },
        },
      },
    },
    referenceObjectRevisionIds: { type: "array", items: { type: "string", minLength: 1 } },
    stylePresetRevisionId: { type: ["string", "null"] },
    printProfileRevisionId: { type: ["string", "null"] },
    createdAt: { type: "string", format: "date-time" },
  },
} as const;

export const projectTransferPackageSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/project-transfer-package.json",
  type: "object",
  additionalProperties: false,
  required: [
    "formatId",
    "formatVersion",
    "packageKind",
    "completeness",
    "missingDependencies",
    "projectMeta",
    "revision",
    "dependencies",
    "assets",
  ],
  properties: {
    formatId: { const: "funkonext.forge.project-transfer" },
    formatVersion: { const: "1.0.0" },
    packageKind: { enum: ["portable-json", "archive-manifest"] },
    completeness: { enum: ["complete", "incomplete"] },
    missingDependencies: { type: "array", items: { type: "string" } },
    projectMeta: {
      type: "object",
      additionalProperties: false,
      required: ["title", "tags", "sourceExportedAt"],
      properties: {
        title: { type: "string", minLength: 1, maxLength: 140 },
        tags: { type: "array", items: { type: "string", maxLength: 40 }, maxItems: 30 },
        sourceExportedAt: { type: "string", format: "date-time" },
      },
    },
    revision: projectRevisionSchema,
    dependencies: {
      type: "object",
      additionalProperties: false,
      required: [
        "moduleRelease",
        "fonts",
        "templates",
        "standards",
        "referenceObjects",
        "stylePresetSnapshot",
        "printProfileSnapshot",
        "libraries",
      ],
      properties: {
        moduleRelease: {
          type: "object",
          additionalProperties: false,
          required: ["moduleId", "moduleVersion", "schemaVersion", "engineVersion", "buildHash"],
          properties: {
            moduleId: { type: "string" },
            moduleVersion: { type: "string" },
            schemaVersion: { type: "string" },
            engineVersion: { type: "string" },
            buildHash: { type: "string" },
          },
        },
        fonts: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["fontId", "version", "sha256", "license", "redistributable"],
            properties: {
              fontId: { type: "string" },
              version: { type: "string" },
              sha256: { type: "string" },
              license: { type: "string" },
              redistributable: { type: "boolean" },
            },
          },
        },
        templates: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["templateId", "revisionId"],
            properties: { templateId: { type: "string" }, revisionId: { type: "string" } },
          },
        },
        standards: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["stableId", "revisionId", "snapshot"],
            properties: {
              stableId: { type: "string" },
              revisionId: { type: "string" },
              snapshot: referenceStandardEntrySchema,
            },
          },
        },
        referenceObjects: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["referenceObjectId", "revisionId", "snapshot"],
            properties: {
              referenceObjectId: { type: "string" },
              revisionId: { type: "string" },
              snapshot: {
                type: "object",
                additionalProperties: false,
                required: [
                  "measurementSchemaId",
                  "measuredValues",
                  "measurementMethod",
                  "uncertaintyMm",
                  "sourceKind",
                ],
                properties: {
                  measurementSchemaId: { type: "string" },
                  measuredValues: { type: "object", additionalProperties: { type: "number" } },
                  measurementMethod: { type: "string" },
                  uncertaintyMm: { type: ["number", "null"] },
                  sourceKind: {
                    enum: [
                      "platform_defined",
                      "user_measured",
                      "manufacturer_documented",
                      "standard_documented",
                    ],
                  },
                },
              },
            },
          },
        },
        stylePresetSnapshot: { type: ["object", "null"] },
        printProfileSnapshot: { type: ["object", "null"] },
        libraries: { type: "object", additionalProperties: { type: "string" } },
      },
    },
    assets: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["assetId", "sha256", "mediaType", "originalFilename", "encoding"],
        properties: {
          assetId: { type: "string" },
          sha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
          mediaType: { type: "string" },
          originalFilename: { type: "string" },
          encoding: { enum: ["base64", "relative-path"] },
          data: { type: "string" },
          relativePath: { type: "string" },
        },
      },
    },
  },
} as const;

export const referenceCouponParametersSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/reference-coupon-parameters.json",
  type: "object",
  additionalProperties: false,
  required: [
    "lengthMm",
    "widthMm",
    "heightMm",
    "holeDiameterMm",
    "labelText",
    "labelDepthMm",
    "includeHardwareReference",
    "colorHex",
    "accentColorHex",
  ],
  properties: {
    lengthMm: { type: "number", minimum: 12, maximum: 220 },
    widthMm: { type: "number", minimum: 10, maximum: 180 },
    heightMm: { type: "number", minimum: 2, maximum: 60 },
    holeDiameterMm: { type: "number", minimum: 0, maximum: 40 },
    holeFit: fitDefinitionSchema,
    labelText: { type: "string", maxLength: 24 },
    textFontId: { type: "string", maxLength: 80 },
    labelDepthMm: { type: "number", minimum: 0.2, maximum: 3 },
    flatMarking: { type: "boolean" },
    includeHardwareReference: { type: "boolean" },
    colorHex: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
    accentColorHex: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
  },
} as const;

function mapAjvErrors(errors: ErrorObject[] | null | undefined, codePrefix = "CORE"): StructuredIssue[] {
  if (!errors?.length) return [];
  return errors.map((err) => ({
    code: `${codePrefix}.SCHEMA_VALIDATION_FAILED` as `${"CORE" | "LABEL" | "SPARE"}.${string}`,
    severity: "blocker",
    fieldPaths: [err.instancePath || "/"],
    messageKey: "errors.schema.invalid",
    messageParams: {
      keyword: err.keyword,
      detail: err.message || "Ungültige Datenstruktur",
    },
    suggestedAction: "Bitte prüfe die markierten Felder und korrigiere den Wert.",
  }));
}

function makeValidator<T>(schema: object): (data: unknown) => { valid: true; data: T; issues: [] } | { valid: false; issues: StructuredIssue[] } {
  const fn: ValidateFunction = ajv.compile(schema);
  return (data: unknown) => {
    if (fn(data)) {
      return { valid: true, data: data as T, issues: [] };
    }
    return { valid: false, issues: mapAjvErrors(fn.errors) };
  };
}

export const validateFitDefinition = makeValidator<FitDefinition>(fitDefinitionSchema);
export const validateFitTestVariant = makeValidator<FitTestVariant>(fitTestVariantSchema);
export const validateModuleManifest = makeValidator<ModuleManifest>(moduleManifestSchema);
export const validateModuleRelease = makeValidator<ModuleRelease>(moduleReleaseSchema);
export const validateReferenceStandardEntry = makeValidator<ReferenceStandardEntry>(referenceStandardEntrySchema);
export const validateProjectRevision = makeValidator<ProjectRevision>(projectRevisionSchema);
export const validateProjectTransferPackage = makeValidator<ProjectTransferPackage>(projectTransferPackageSchema);
export const validateReferenceCouponParameters = makeValidator<ReferenceCouponParameters>(referenceCouponParametersSchema);
