import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { ErrorObject } from "ajv";
import type { StructuredIssue } from "@funkonext/contracts";
import type { SparePartsParameters } from "./types.js";

const ajv = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true });
addFormats(ajv);

const fitDefinitionSchema = {
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "matingRole", "clearance", "axialClearanceMm"],
      properties: {
        schemaVersion: { const: "1.0.0" },
        kind: { const: "cylindrical" },
        matingRole: { enum: ["female", "male"] },
        clearance: {
          type: "object",
          additionalProperties: false,
          required: ["basis", "valueMm"],
          properties: {
            basis: { enum: ["diametral", "radial"] },
            valueMm: { type: "number", minimum: -1, maximum: 5 },
          },
        },
        axialClearanceMm: { type: "number", minimum: 0, maximum: 20 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "matingRole", "clearance", "axialClearanceMm"],
      properties: {
        schemaVersion: { const: "1.0.0" },
        kind: { const: "prismatic" },
        matingRole: { enum: ["female", "male"] },
        clearance: {
          type: "object",
          additionalProperties: false,
          required: ["basis", "valueMm"],
          properties: {
            basis: { const: "normal_offset" },
            valueMm: { type: "number", minimum: -1, maximum: 5 },
          },
        },
        axialClearanceMm: { type: "number", minimum: 0, maximum: 20 },
        profileRef: {
          type: "object",
          additionalProperties: false,
          required: ["profileId", "profileRevisionId"],
          properties: {
            profileId: { type: "string", minLength: 1 },
            profileRevisionId: { type: "string", minLength: 1 },
          },
        },
      },
    },
  ],
} as const;

const interfaceSourceSchema = {
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["kind", "referenceObjectRevisionId"],
      properties: {
        kind: { const: "reference_object" },
        referenceObjectRevisionId: { type: "string", minLength: 1, maxLength: 120 },
        diameterKey: { type: "string", minLength: 1 },
        widthKey: { type: "string", minLength: 1 },
        heightKey: { type: "string", minLength: 1 },
        cornerRadiusKey: { type: "string", minLength: 1 },
        flatHeightKey: { type: "string", minLength: 1 },
        availableLengthKey: { type: "string", minLength: 1 },
        availableDepthKey: { type: "string", minLength: 1 },
        holeCenterDistanceKey: { type: "string", minLength: 1 },
        holeDiameterKey: { type: "string", minLength: 1 },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["kind"],
      properties: {
        kind: { const: "design_values" },
        diameterMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
        widthMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
        heightMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
        cornerRadiusMm: { type: "number", minimum: 0, maximum: 120 },
        flatHeightMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
        availableLengthMm: { type: "number", exclusiveMinimum: 0, maximum: 300 },
        availableDepthMm: { type: "number", exclusiveMinimum: 0, maximum: 300 },
        holeCenterDistanceMm: { type: "number", exclusiveMinimum: 0, maximum: 300 },
        holeDiameterMm: { type: "number", exclusiveMinimum: 0, maximum: 60 },
      },
    },
  ],
} as const;

const interfaceSpecSchema = {
  type: "object",
  additionalProperties: false,
  required: ["featureId", "source", "fitDefinition"],
  properties: {
    featureId: { type: "string", minLength: 1, maxLength: 64 },
    source: interfaceSourceSchema,
    engagementDepthMm: { type: "number", exclusiveMinimum: 0, maximum: 200 },
    fitDefinition: fitDefinitionSchema,
    allowNegativeInterference: { type: "boolean" },
  },
} as const;

const reliefSchema = {
  oneOf: [
    { type: "object", additionalProperties: false, required: ["type"], properties: { type: { const: "none" } } },
    {
      type: "object",
      additionalProperties: false,
      required: ["type", "count", "widthMm", "lengthMm"],
      properties: {
        type: { const: "slots" },
        count: { type: "integer", minimum: 2, maximum: 8 },
        widthMm: { type: "number", exclusiveMinimum: 0, maximum: 12 },
        lengthMm: { type: "number", exclusiveMinimum: 0, maximum: 150 },
      },
    },
  ],
} as const;

const baseProps = {
  includeCounterpartReference: { type: "boolean" },
  colorHex: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
  accentColorHex: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
} as const;

export const sparePartsParametersSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/spare-parts-parameters.json",
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["family", "variant", "interface", "body"],
      properties: {
        ...baseProps,
        family: { const: "cap" },
        variant: { enum: ["round_closed", "round_sleeve", "rounded_rect_closed", "rounded_rect_sleeve"] },
        interface: interfaceSpecSchema,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["dimensionDriver", "leadInAxialLengthMm", "leadInAngleDeg", "outerEdgeChamferMm", "relief"],
          properties: {
            dimensionDriver: { enum: ["wall_thickness", "outer_diameter", "outer_dimensions"] },
            wallThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
            outerDiameterMm: { type: "number", exclusiveMinimum: 0, maximum: 300 },
            outerWidthMm: { type: "number", exclusiveMinimum: 0, maximum: 300 },
            outerHeightMm: { type: "number", exclusiveMinimum: 0, maximum: 300 },
            endThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
            lengthMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
            leadInAxialLengthMm: { type: "number", minimum: 0, maximum: 20 },
            leadInAngleDeg: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 90 },
            outerEdgeChamferMm: { type: "number", minimum: 0, maximum: 15 },
            relief: reliefSchema,
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["family", "variant", "interface", "body"],
      properties: {
        ...baseProps,
        family: { const: "plug" },
        variant: { enum: ["round_plug", "rounded_rect_plug"] },
        interface: interfaceSpecSchema,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["flangeOverhangMm", "flangeThicknessMm", "leadInAxialLengthMm", "leadInAngleDeg", "outerEdgeChamferMm"],
          properties: {
            flangeOverhangMm: { type: "number", minimum: 0, maximum: 40 },
            flangeThicknessMm: { type: "number", minimum: 0, maximum: 30 },
            leadInAxialLengthMm: { type: "number", minimum: 0, maximum: 20 },
            leadInAngleDeg: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 90 },
            outerEdgeChamferMm: { type: "number", minimum: 0, maximum: 15 },
            hollowWallMm: { type: ["number", "null"], exclusiveMinimum: 0, maximum: 30 },
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["family", "variant", "interface", "body"],
      properties: {
        ...baseProps,
        family: { const: "foot" },
        variant: { enum: ["round_foot", "rounded_rect_foot"] },
        interface: interfaceSpecSchema,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["wallThicknessMm", "soleThicknessMm", "soleExtraWidthMm", "leadInAxialLengthMm", "leadInAngleDeg", "outerEdgeChamferMm"],
          properties: {
            wallThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 30 },
            soleThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 50 },
            soleExtraWidthMm: { type: "number", minimum: 0, maximum: 40 },
            leadInAxialLengthMm: { type: "number", minimum: 0, maximum: 20 },
            leadInAngleDeg: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 90 },
            outerEdgeChamferMm: { type: "number", minimum: 0, maximum: 15 },
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["family", "variant", "interface", "body"],
      properties: {
        ...baseProps,
        family: { const: "spacer" },
        variant: { enum: ["round_spacer", "rect_spacer"] },
        interface: { oneOf: [{ type: "null" }, interfaceSpecSchema] },
        body: {
          type: "object",
          additionalProperties: false,
          required: ["spacerHeightMm", "outerEdgeChamferMm"],
          properties: {
            spacerHeightMm: { type: "number", exclusiveMinimum: 0, maximum: 200 },
            outerDiameterMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
            outerWidthMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
            outerHeightMm: { type: "number", exclusiveMinimum: 0, maximum: 250 },
            cornerRadiusMm: { type: "number", minimum: 0, maximum: 100 },
            outerEdgeChamferMm: { type: "number", minimum: 0, maximum: 15 },
            counterbore: {
              oneOf: [
                { type: "null" },
                {
                  type: "object",
                  additionalProperties: false,
                  required: ["diameterMm", "depthMm"],
                  properties: {
                    diameterMm: { type: "number", exclusiveMinimum: 0, maximum: 200 },
                    depthMm: { type: "number", exclusiveMinimum: 0, maximum: 180 },
                  },
                },
              ],
            },
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["family", "variant", "interface", "body"],
      properties: {
        ...baseProps,
        family: { const: "knob" },
        variant: { enum: ["round_shaft_knob", "d_shaft_knob"] },
        interface: interfaceSpecSchema,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["outerDiameterMm", "totalHeightMm", "gripRibCount", "gripRibDepthMm", "indicatorMark", "leadInAxialLengthMm", "leadInAngleDeg", "outerEdgeChamferMm"],
          properties: {
            outerDiameterMm: { type: "number", exclusiveMinimum: 0, maximum: 160 },
            totalHeightMm: { type: "number", exclusiveMinimum: 0, maximum: 120 },
            gripRibCount: { type: "integer", minimum: 0, maximum: 36 },
            gripRibDepthMm: { type: "number", minimum: 0, maximum: 6 },
            indicatorMark: { type: "boolean" },
            leadInAxialLengthMm: { type: "number", minimum: 0, maximum: 15 },
            leadInAngleDeg: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 90 },
            outerEdgeChamferMm: { type: "number", minimum: 0, maximum: 10 },
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["family", "variant", "interface", "body"],
      properties: {
        ...baseProps,
        family: { const: "handle" },
        variant: { const: "push_on_handle" },
        interface: interfaceSpecSchema,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["gripDiameterMm", "gripLengthMm", "endThicknessMm", "leadInAxialLengthMm", "leadInAngleDeg", "outerEdgeChamferMm"],
          properties: {
            gripDiameterMm: { type: "number", exclusiveMinimum: 0, maximum: 120 },
            gripLengthMm: { type: "number", exclusiveMinimum: 0, maximum: 220 },
            endThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
            leadInAxialLengthMm: { type: "number", minimum: 0, maximum: 15 },
            leadInAngleDeg: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 90 },
            outerEdgeChamferMm: { type: "number", minimum: 0, maximum: 10 },
          },
        },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      required: ["family", "variant", "interface", "body"],
      properties: {
        ...baseProps,
        family: { const: "handle" },
        variant: { const: "bridge_handle" },
        interface: { oneOf: [{ type: "null" }, interfaceSpecSchema] },
        body: {
          type: "object",
          additionalProperties: false,
          required: [
            "holeCenterDistanceMm",
            "holeDiameterMm",
            "padWidthMm",
            "padLengthMm",
            "padThicknessMm",
            "gripClearanceHeightMm",
            "gripWidthMm",
            "gripThicknessMm",
            "outerEdgeChamferMm",
          ],
          properties: {
            holeCenterDistanceMm: { type: "number", minimum: 18, maximum: 260 },
            holeDiameterMm: { type: "number", exclusiveMinimum: 0, maximum: 24 },
            padWidthMm: { type: "number", exclusiveMinimum: 0, maximum: 80 },
            padLengthMm: { type: "number", exclusiveMinimum: 0, maximum: 80 },
            padThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
            gripClearanceHeightMm: { type: "number", minimum: 8, maximum: 100 },
            gripWidthMm: { type: "number", exclusiveMinimum: 0, maximum: 60 },
            gripThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
            outerEdgeChamferMm: { type: "number", minimum: 0, maximum: 10 },
          },
        },
      },
    },
  ],
} as const;

const compiledValidator = ajv.compile(sparePartsParametersSchema);

function mapSchemaErrors(errors: ErrorObject[] | null | undefined): StructuredIssue[] {
  if (!errors?.length) return [];
  return errors.slice(0, 8).map((e) => ({
    code: "SPARE.SCHEMA_INVALID",
    severity: "blocker",
    fieldPaths: [e.instancePath || "/parameters"],
    messageKey: "errors.spare.schemaInvalid",
    messageParams: { detail: e.message || "Ungültige Parameter" },
    suggestedAction: "Prüfe die markierten Werte. Mindestens einer fehlt oder liegt außerhalb der Grenzen.",
  }));
}

export function validateSparePartsParameters(raw: unknown): {
  valid: boolean;
  data?: SparePartsParameters;
  issues: StructuredIssue[];
} {
  if (!compiledValidator(raw)) {
    return { valid: false, issues: mapSchemaErrors(compiledValidator.errors) };
  }
  const p = raw as SparePartsParameters;
  const issues: StructuredIssue[] = [];

  // Family/variant-specific semantic rules (Sections 7, 8, 9, 10)
  const checkInterfaceRules = (
    iface: NonNullable<SparePartsParameters["interface"]>,
    expectedRole: "female" | "male",
    expectedKind: "cylindrical" | "prismatic"
  ) => {
    if (iface.fitDefinition.matingRole !== expectedRole) {
      issues.push({
        code: "SPARE.MATING_ROLE_MISMATCH",
        severity: "blocker",
        fieldPaths: ["/parameters/interface/fitDefinition/matingRole"],
        messageKey: "errors.spare.matingRoleMismatch",
        suggestedAction: "Diese Form passt nicht zur gewählten Passung. Lege das Teil am besten aus einer Vorlage neu an.",
      });
    }
    if (iface.fitDefinition.kind !== expectedKind) {
      issues.push({
        code: "SPARE.CLEARANCE_BASIS_MISMATCH",
        severity: "blocker",
        fieldPaths: ["/parameters/interface/fitDefinition/kind"],
        messageKey: "errors.spare.clearanceBasisMismatch",
        suggestedAction: "Diese Form passt nicht zur gewählten Passung. Lege das Teil am besten aus einer Vorlage neu an.",
      });
    }
    // Negative interference rule (Section 7.1, Abnahme #7): ONLY allowed when explicitly opted-in for supported families
    const val = iface.fitDefinition.clearance.valueMm;
    if (val < 0) {
      const negativeAllowedFamilies = ["cap", "plug", "knob"];
      if (!negativeAllowedFamilies.includes(p.family) || !iface.allowNegativeInterference) {
        issues.push({
          code: "SPARE.NEGATIVE_INTERFERENCE_REQUIRES_OPT_IN",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/fitDefinition/clearance/valueMm", "/parameters/interface/allowNegativeInterference"],
          messageKey: "errors.spare.negativeInterferenceBlocked",
          suggestedAction:
            "Mit negativem Spiel wird das Teil enger als sein Gegenstück. Das geht nur bei Kappe, Stopfen und Knopf, und nur wenn du es in der erweiterten Ansicht erlaubst.",
        });
      } else if (val < -0.25) {
        issues.push({
          code: "SPARE.NEGATIVE_INTERFERENCE_EXCESSIVE",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/fitDefinition/clearance/valueMm"],
          messageKey: "errors.spare.negativeInterferenceTooLarge",
          suggestedAction: "So eng lässt sich das Teil nicht mehr aufstecken. Nimm höchstens 0,25 mm weniger als das Gegenstück.",
        });
      } else {
        issues.push({
          code: "SPARE.NEGATIVE_INTERFERENCE_EXPLICIT",
          severity: "warning",
          fieldPaths: ["/parameters/interface/fitDefinition/clearance/valueMm"],
          messageKey: "warnings.spare.negativeInterference",
          suggestedAction: "Das Teil ist enger als sein Gegenstück und soll klemmen. Drucke zuerst eine Passprobe.",
        });
      }
    }
  };

  if (p.family === "cap") {
    const isRound = p.variant === "round_closed" || p.variant === "round_sleeve";
    const isSleeve = p.variant === "round_sleeve" || p.variant === "rounded_rect_sleeve";
    checkInterfaceRules(p.interface, "female", isRound ? "cylindrical" : "prismatic");

    // Abnahme #12: Sleeve MUST NOT carry hidden endThicknessMm; closed cap MUST have endThicknessMm!
    if (isSleeve) {
      if (p.body.endThicknessMm !== undefined) {
        issues.push({
          code: "SPARE.SLEEVE_END_THICKNESS_FORBIDDEN",
          severity: "blocker",
          fieldPaths: ["/parameters/body/endThicknessMm"],
          messageKey: "errors.spare.sleeveNoBottom",
          suggestedAction: "Eine durchgehende Hülse hat keinen Boden. Wähle die geschlossene Kappe oder entferne die Bodenstärke.",
        });
      }
      if (p.body.lengthMm === undefined) {
        issues.push({
          code: "SPARE.SLEEVE_LENGTH_REQUIRED",
          severity: "blocker",
          fieldPaths: ["/parameters/body/lengthMm"],
          messageKey: "errors.spare.sleeveLengthRequired",
        });
      }
    } else {
      if (p.body.endThicknessMm === undefined) {
        issues.push({
          code: "SPARE.CAP_END_THICKNESS_REQUIRED",
          severity: "blocker",
          fieldPaths: ["/parameters/body/endThicknessMm"],
          messageKey: "errors.spare.capBottomRequired",
        });
      }
      if (p.interface.engagementDepthMm === undefined) {
        issues.push({
          code: "SPARE.ENGAGEMENT_DEPTH_REQUIRED",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/engagementDepthMm"],
          messageKey: "errors.spare.engagementRequired",
        });
      }
    }

    // Abnahme #15: Unambiguous dimensionDriver
    if (p.body.dimensionDriver === "wall_thickness" && p.body.wallThicknessMm === undefined) {
      issues.push({
        code: "SPARE.DRIVER_VALUE_MISSING",
        severity: "blocker",
        fieldPaths: ["/parameters/body/wallThicknessMm"],
        messageKey: "errors.spare.wallRequired",
      });
    }
    if (p.body.dimensionDriver === "outer_diameter" && p.body.outerDiameterMm === undefined) {
      issues.push({
        code: "SPARE.DRIVER_VALUE_MISSING",
        severity: "blocker",
        fieldPaths: ["/parameters/body/outerDiameterMm"],
        messageKey: "errors.spare.outerDiameterRequired",
      });
    }
    if (p.body.dimensionDriver === "outer_dimensions" && (p.body.outerWidthMm === undefined || p.body.outerHeightMm === undefined)) {
      issues.push({
        code: "SPARE.DRIVER_VALUE_MISSING",
        severity: "blocker",
        fieldPaths: ["/parameters/body/outerWidthMm", "/parameters/body/outerHeightMm"],
        messageKey: "errors.spare.outerDimensionsRequired",
      });
    }
  } else if (p.family === "plug") {
    const isRound = p.variant === "round_plug";
    checkInterfaceRules(p.interface, "male", isRound ? "cylindrical" : "prismatic");
    if (p.interface.engagementDepthMm === undefined) {
      issues.push({
        code: "SPARE.ENGAGEMENT_DEPTH_REQUIRED",
        severity: "blocker",
        fieldPaths: ["/parameters/interface/engagementDepthMm"],
        messageKey: "errors.spare.engagementRequired",
      });
    }
  } else if (p.family === "foot") {
    const isRound = p.variant === "round_foot";
    checkInterfaceRules(p.interface, "female", isRound ? "cylindrical" : "prismatic");
    if (p.interface.engagementDepthMm === undefined) {
      issues.push({
        code: "SPARE.ENGAGEMENT_DEPTH_REQUIRED",
        severity: "blocker",
        fieldPaths: ["/parameters/interface/engagementDepthMm"],
        messageKey: "errors.spare.engagementRequired",
      });
    }
  } else if (p.family === "spacer") {
    if (p.variant === "round_spacer" && p.body.outerDiameterMm === undefined) {
      issues.push({
        code: "SPARE.DRIVER_VALUE_MISSING",
        severity: "blocker",
        fieldPaths: ["/parameters/body/outerDiameterMm"],
        messageKey: "errors.spare.outerDiameterRequired",
      });
    }
    if (p.variant === "rect_spacer" && (p.body.outerWidthMm === undefined || p.body.outerHeightMm === undefined)) {
      issues.push({
        code: "SPARE.DRIVER_VALUE_MISSING",
        severity: "blocker",
        fieldPaths: ["/parameters/body/outerWidthMm", "/parameters/body/outerHeightMm"],
        messageKey: "errors.spare.outerDimensionsRequired",
      });
    }
    if (p.interface) {
      checkInterfaceRules(p.interface, "female", "cylindrical");
    }
  } else if (p.family === "knob") {
    const isD = p.variant === "d_shaft_knob";
    checkInterfaceRules(p.interface, "female", isD ? "prismatic" : "cylindrical");
    if (p.interface.engagementDepthMm === undefined) {
      issues.push({
        code: "SPARE.ENGAGEMENT_DEPTH_REQUIRED",
        severity: "blocker",
        fieldPaths: ["/parameters/interface/engagementDepthMm"],
        messageKey: "errors.spare.engagementRequired",
      });
    }
  } else if (p.family === "handle") {
    if (p.variant === "push_on_handle") {
      checkInterfaceRules(p.interface, "female", "cylindrical");
      if (p.interface.engagementDepthMm === undefined) {
        issues.push({
          code: "SPARE.ENGAGEMENT_DEPTH_REQUIRED",
          severity: "blocker",
          fieldPaths: ["/parameters/interface/engagementDepthMm"],
          messageKey: "errors.spare.engagementRequired",
        });
      }
    } else if (p.variant === "bridge_handle") {
      if (p.body.holeDiameterMm >= Math.min(p.body.padWidthMm, p.body.padLengthMm) - 2) {
        issues.push({
          code: "SPARE.NONPOSITIVE_WALL",
          severity: "blocker",
          fieldPaths: ["/parameters/body/holeDiameterMm", "/parameters/body/padWidthMm"],
          messageKey: "errors.spare.padTooSmallForHole",
          suggestedAction: "Um das Schraubloch muss rundum mindestens 1 mm Auflage bleiben. Mache das Loch kleiner.",
        });
      }
      if (p.body.gripWidthMm < p.body.holeDiameterMm + 2) {
        issues.push({
          code: "SPARE.NONPOSITIVE_WALL",
          severity: "blocker",
          fieldPaths: ["/parameters/body/gripWidthMm", "/parameters/body/holeDiameterMm"],
          messageKey: "errors.spare.gripTooNarrowForHole",
          suggestedAction: "Die Schraube geht durch den ganzen Griff. Mache ihn mindestens 2 mm breiter als das Loch.",
        });
      }
      if (p.body.padThicknessMm >= p.body.gripClearanceHeightMm) {
        issues.push({
          code: "SPARE.NONPOSITIVE_WALL",
          severity: "blocker",
          fieldPaths: ["/parameters/body/padThicknessMm", "/parameters/body/gripClearanceHeightMm"],
          messageKey: "errors.spare.padThickerThanGrip",
          suggestedAction: "Die Auflage ist höher als der Griff. Mache die Auflage dünner oder den Griff höher.",
        });
      }
      if (p.body.padLengthMm >= p.body.holeCenterDistanceMm - 2) {
        issues.push({
          code: "SPARE.NONPOSITIVE_WALL",
          severity: "blocker",
          fieldPaths: ["/parameters/body/padLengthMm", "/parameters/body/holeCenterDistanceMm"],
          messageKey: "errors.spare.padsOverlap",
        });
      }
    }
  }

  return { valid: !issues.some((i) => i.severity === "blocker"), data: p, issues };
}
