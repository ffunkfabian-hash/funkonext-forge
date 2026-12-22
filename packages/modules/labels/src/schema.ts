import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { ErrorObject } from "ajv";
import { OUTLINE_SHAPES, drawingOutline, mmText, type StructuredIssue } from "@funkonext/contracts";
import type { LabelParameters } from "./types.js";

const ajv = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true });
addFormats(ajv);

const frameSchema = {
  type: "object",
  additionalProperties: false,
  required: ["xMm", "yMm", "widthMm", "heightMm", "rotationDeg"],
  properties: {
    xMm: { type: "number", minimum: -300, maximum: 300 },
    yMm: { type: "number", minimum: -300, maximum: 300 },
    widthMm: { type: "number", exclusiveMinimum: 0, maximum: 400 },
    heightMm: { type: "number", exclusiveMinimum: 0, maximum: 400 },
    rotationDeg: { type: "number", minimum: -360, maximum: 360 },
  },
} as const;

export const labelsParametersSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://funkonext.forge/schemas/1.0.0/labels-parameters.json",
  type: "object",
  additionalProperties: false,
  required: ["family", "outline", "size", "layout", "marking", "textBlocks", "logoBlocks", "qrBlocks", "mounting", "stencil"],
  properties: {
    family: { enum: ["flat_sign", "insert_sign", "desk_sign", "hanging_sign", "stencil"] },
    outline: {
      oneOf: [
        { type: "object", additionalProperties: false, required: ["kind"], properties: { kind: { const: "rectangle" } } },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "cornerRadiusMm"],
          properties: { kind: { const: "rounded_rectangle" }, cornerRadiusMm: { type: "number", minimum: 0, maximum: 100 } },
        },
        { type: "object", additionalProperties: false, required: ["kind"], properties: { kind: { const: "circle" } } },
        { type: "object", additionalProperties: false, required: ["kind"], properties: { kind: { const: "ellipse" } } },
        { type: "object", additionalProperties: false, required: ["kind"], properties: { kind: { const: "hexagon" } } },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "assetId"],
          properties: { kind: { const: "custom_svg" }, assetId: { type: "string", minLength: 1, maxLength: 120 } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "shapeId"],
          properties: { kind: { const: "shape" }, shapeId: { enum: OUTLINE_SHAPES.map((s) => s.id) } },
        },
      ],
    },
    size: {
      type: "object",
      additionalProperties: false,
      required: ["widthMm", "heightMm", "thicknessMm"],
      properties: {
        widthMm: { type: "number", exclusiveMinimum: 0, maximum: 350 },
        heightMm: { type: "number", exclusiveMinimum: 0, maximum: 350 },
        thicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
      },
    },
    layout: {
      type: "object",
      additionalProperties: false,
      required: ["safeMarginMm", "border"],
      properties: {
        safeMarginMm: { type: "number", minimum: 0, maximum: 60 },
        border: {
          oneOf: [
            { type: "null" },
            {
              type: "object",
              additionalProperties: false,
              required: ["widthMm", "insetMm"],
              properties: {
                widthMm: { type: "number", exclusiveMinimum: 0, maximum: 20 },
                insetMm: { type: "number", minimum: 0, maximum: 30 },
              },
            },
          ],
        },
      },
    },
    marking: {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["mode", "heightMm"],
          properties: { mode: { const: "raised" }, heightMm: { type: "number", exclusiveMinimum: 0, maximum: 10 } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["mode", "depthMm"],
          properties: { mode: { const: "engraved" }, depthMm: { type: "number", exclusiveMinimum: 0, maximum: 15 } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["mode", "depthMm", "clearanceNormalMm"],
          properties: {
            mode: { const: "flush_inlay" },
            depthMm: { type: "number", exclusiveMinimum: 0, maximum: 15 },
            clearanceNormalMm: { type: "number", minimum: 0, maximum: 3 },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["mode"],
          properties: { mode: { const: "through_cut" } },
        },
      ],
    },
    shapeBlocks: {
      type: "array",
      maxItems: 60,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "loops", "smooth", "knockout", "frame"],
        properties: {
          id: { type: "string", minLength: 1, maxLength: 64 },
          name: { type: "string", maxLength: 60 },
          loops: {
            type: "array",
            minItems: 1,
            maxItems: 120,
            items: {
              type: "array",
              minItems: 3,
              maxItems: 400,
              items: { type: "array", minItems: 2, maxItems: 2, items: { type: "number", minimum: -1, maximum: 101 } },
            },
          },
          smooth: { type: "boolean" },
          knockout: { type: "boolean" },
          group: { type: "integer" },
          frame: frameSchema,
        },
      },
    },
    textBlocks: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "id",
          "text",
          "fontAssetId",
          "fontSizeMm",
          "letterSpacingMm",
          "lineHeightFactor",
          "horizontalAlign",
          "verticalAlign",
          "wrapMode",
          "fitMode",
          "minFontSizeMm",
          "languageTag",
          "direction",
          "frame",
        ],
        properties: {
          id: { type: "string", minLength: 1, maxLength: 64 },
          text: { type: "string", maxLength: 400 },
          fontAssetId: { type: "string", minLength: 1, maxLength: 120 },
          fontSizeMm: { type: "number", exclusiveMinimum: 0, maximum: 150 },
          letterSpacingMm: { type: "number", minimum: -5, maximum: 20 },
          lineHeightFactor: { type: "number", minimum: 0.7, maximum: 3 },
          horizontalAlign: { enum: ["left", "center", "right"] },
          verticalAlign: { enum: ["top", "center", "bottom"] },
          wrapMode: { enum: ["explicit", "word"] },
          fitMode: { enum: ["fixed", "shrink_to_fit"] },
          minFontSizeMm: { type: ["number", "null"] },
          languageTag: { type: "string", minLength: 2, maxLength: 35 },
          direction: { enum: ["auto", "ltr", "rtl"] },
          knockout: { type: "boolean" },
          group: { type: "integer" },
          frame: frameSchema,
        },
      },
    },
    logoBlocks: {
      type: "array",
      maxItems: 10,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "assetId", "frame"],
        properties: {
          id: { type: "string", minLength: 1, maxLength: 64 },
          assetId: { type: "string", minLength: 1, maxLength: 120 },
          group: { type: "integer" },
          frame: frameSchema,
        },
      },
    },
    qrBlocks: {
      type: "array",
      maxItems: 4,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "payloadKind", "payload", "errorCorrection", "frame"],
        properties: {
          id: { type: "string", minLength: 1, maxLength: 64 },
          payloadKind: { enum: ["text", "https_url"] },
          payload: { type: "string", maxLength: 800 },
          errorCorrection: { enum: ["L", "M", "Q", "H"] },
          group: { type: "integer" },
          frame: frameSchema,
        },
      },
    },
    mounting: {
      oneOf: [
        { type: "object", additionalProperties: false, required: ["kind"], properties: { kind: { const: "none" } } },
        { type: "object", additionalProperties: false, required: ["kind"], properties: { kind: { const: "adhesive" } } },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "holes"],
          properties: {
            kind: { const: "screw" },
            holes: {
              type: "array",
              minItems: 1,
              maxItems: 16,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["xMm", "yMm", "diameterMm", "countersink"],
                properties: {
                  xMm: { type: "number" },
                  yMm: { type: "number" },
                  diameterMm: { type: "number", exclusiveMinimum: 0, maximum: 30 },
                  countersink: {
                    oneOf: [
                      { type: "null" },
                      {
                        type: "object",
                        additionalProperties: false,
                        required: ["diameterMm", "angleDeg"],
                        properties: {
                          diameterMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
                          angleDeg: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 180 },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "pockets"],
          properties: {
            kind: { const: "magnet" },
            pockets: {
              type: "array",
              minItems: 1,
              maxItems: 12,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["xMm", "yMm", "diameterMm", "depthMm"],
                properties: {
                  xMm: { type: "number" },
                  yMm: { type: "number" },
                  diameterMm: { type: "number", exclusiveMinimum: 0, maximum: 40 },
                  depthMm: { type: "number", exclusiveMinimum: 0, maximum: 20 },
                },
              },
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "clearanceNormalMm", "railOverlapMm", "wallMm", "backThicknessMm"],
          properties: {
            kind: { const: "insert_holder" },
            clearanceNormalMm: { type: "number", minimum: 0, maximum: 3 },
            railOverlapMm: { type: "number", exclusiveMinimum: 0, maximum: 20 },
            wallMm: { type: "number", exclusiveMinimum: 0, maximum: 15 },
            backThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 15 },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "angleDeg", "baseDepthMm", "baseThicknessMm", "slotDepthMm", "clearanceNormalMm", "wallMm"],
          properties: {
            kind: { const: "stand" },
            angleDeg: { type: "number", exclusiveMinimum: 0, maximum: 90 },
            baseDepthMm: { type: "number", exclusiveMinimum: 0, maximum: 200 },
            baseThicknessMm: { type: "number", exclusiveMinimum: 0, maximum: 30 },
            slotDepthMm: { type: "number", exclusiveMinimum: 0, maximum: 60 },
            clearanceNormalMm: { type: "number", minimum: 0, maximum: 3 },
            wallMm: { type: "number", exclusiveMinimum: 0, maximum: 20 },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["kind", "holes"],
          properties: {
            kind: { const: "hanging" },
            holes: {
              type: "array",
              minItems: 1,
              maxItems: 8,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["xMm", "yMm", "diameterMm"],
                properties: {
                  xMm: { type: "number" },
                  yMm: { type: "number" },
                  diameterMm: { type: "number", exclusiveMinimum: 0, maximum: 30 },
                },
              },
            },
          },
        },
      ],
    },
    stencil: {
      oneOf: [
        { type: "null" },
        {
          type: "object",
          additionalProperties: false,
          required: ["bridgeWidthMm", "automaticBridges", "manualBridges"],
          properties: {
            bridgeWidthMm: { type: "number", exclusiveMinimum: 0, maximum: 20 },
            automaticBridges: { type: "boolean" },
            manualBridges: {
              type: "array",
              maxItems: 40,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "from", "to", "widthMm"],
                properties: {
                  id: { type: "string", minLength: 1, maxLength: 64 },
                  from: {
                    type: "object",
                    additionalProperties: false,
                    required: ["xMm", "yMm"],
                    properties: { xMm: { type: "number" }, yMm: { type: "number" } },
                  },
                  to: {
                    type: "object",
                    additionalProperties: false,
                    required: ["xMm", "yMm"],
                    properties: { xMm: { type: "number" }, yMm: { type: "number" } },
                  },
                  widthMm: { type: "number", exclusiveMinimum: 0, maximum: 20 },
                },
              },
            },
          },
        },
      ],
    },
    materials: {
      type: "object",
      additionalProperties: false,
      required: ["baseHex", "markingHex", "holderHex"],
      properties: {
        baseHex: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        markingHex: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        holderHex: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
      },
    },
  },
} as const;

const compiledValidator = ajv.compile(labelsParametersSchema);

function mapSchemaErrors(errors: ErrorObject[] | null | undefined): StructuredIssue[] {
  if (!errors?.length) return [];
  return errors.map((e) => ({
    code: "LABEL.SCHEMA_INVALID",
    severity: "blocker",
    fieldPaths: [e.instancePath || "/parameters"],
    messageKey: "errors.label.schemaInvalid",
    messageParams: { detail: e.message || "Ungültige Parameter" },
    suggestedAction: "Prüfe die markierten Felder: Ein Wert fehlt oder ist nicht erlaubt.",
  }));
}

export function computeCountersinkDepthMm(holeDiameterMm: number, countersinkDiameterMm: number, fullAngleDeg: number): number {
  const halfRad = ((fullAngleDeg / 2) * Math.PI) / 180;
  return (countersinkDiameterMm - holeDiameterMm) / (2 * Math.tan(halfRad));
}

/** Material that must remain between the slot of a desk stand and the table. */
const MIN_STAND_FLOOR_MM = 0.6;

export function validateLabelsParameters(raw: unknown): { valid: boolean; data?: LabelParameters; issues: StructuredIssue[] } {
  if (!compiledValidator(raw)) {
    return { valid: false, issues: mapSchemaErrors(compiledValidator.errors) };
  }
  const p = raw as LabelParameters;
  const issues: StructuredIssue[] = [];

  // 1. Family <-> Mounting & Marking compatibility (Section 4, 13, 14, 15)
  const allowedMountings: Record<LabelParameters["family"], string[]> = {
    flat_sign: ["none", "adhesive", "screw", "magnet"],
    insert_sign: ["insert_holder"],
    desk_sign: ["stand"],
    hanging_sign: ["hanging"],
    stencil: ["none", "screw"],
  };
  if (!allowedMountings[p.family].includes(p.mounting.kind)) {
    issues.push({
      code: "LABEL.MOUNTING_FAMILY_MISMATCH",
      severity: "blocker",
      fieldPaths: ["/parameters/family", "/parameters/mounting/kind"],
      messageKey: "errors.label.mountingFamilyMismatch",
      suggestedAction: "Diese Befestigung passt nicht zu dieser Art von Schild. Wähle eine andere Befestigung oder eine andere Schildart.",
    });
  }

  if (p.family === "stencil") {
    if (p.marking.mode !== "through_cut") {
      issues.push({
        code: "LABEL.STENCIL_REQUIRES_THROUGH_CUT",
        severity: "blocker",
        fieldPaths: ["/parameters/marking/mode"],
        messageKey: "errors.label.stencilThroughCut",
        suggestedAction: "Bei einer Schablone wird die Beschriftung immer ganz durchgeschnitten. Ändere die Beschriftungsart oder die Schildart.",
      });
    }
    if (!p.stencil) {
      issues.push({
        code: "LABEL.STENCIL_CONFIG_REQUIRED",
        severity: "blocker",
        fieldPaths: ["/parameters/stencil"],
        messageKey: "errors.label.stencilConfigRequired",
      });
    }
    if (p.layout.border !== null) {
      issues.push({
        code: "LABEL.STENCIL_BORDER_FORBIDDEN",
        severity: "blocker",
        fieldPaths: ["/parameters/layout/border"],
        messageKey: "errors.label.stencilBorderForbidden",
        suggestedAction: "Eine Schablone kann keinen Rahmen haben. Schalte den Rahmen aus.",
      });
    }
  } else {
    if (p.marking.mode === "through_cut") {
      issues.push({
        code: "LABEL.THROUGH_CUT_ONLY_STENCIL",
        severity: "blocker",
        fieldPaths: ["/parameters/marking/mode"],
        messageKey: "errors.label.throughCutOnlyStencil",
      });
    }
    if (p.stencil !== null) {
      issues.push({
        code: "LABEL.STENCIL_CONFIG_ONLY_FOR_STENCIL",
        severity: "blocker",
        fieldPaths: ["/parameters/stencil"],
        messageKey: "errors.label.stencilConfigForbidden",
      });
    }
  }

  const shapePoints = (p.shapeBlocks ?? []).reduce((n, b) => n + b.loops.reduce((m, l) => m + drawingOutline({ points: l, smooth: b.smooth }).length, 0), 0);
  if (shapePoints > 20000) {
    issues.push({
      code: "LABEL.TOO_MANY_POINTS",
      severity: "blocker",
      fieldPaths: ["/parameters/shapeBlocks"],
      messageKey: "Die Formen auf dem Schild haben zusammen zu viele Punkte.",
      suggestedAction: "Lösche einige Formen oder verwende einfachere.",
    });
  }

  // 2. Outline rules (Section 7)
  if (p.outline.kind === "circle" && Math.abs(p.size.widthMm - p.size.heightMm) > 1e-4) {
    issues.push({
      code: "LABEL.CIRCLE_ASPECT_MISMATCH",
      severity: "blocker",
      fieldPaths: ["/parameters/size/widthMm", "/parameters/size/heightMm"],
      messageKey: "errors.label.circleAspect",
      suggestedAction: "Bei einem Kreis müssen Breite und Höhe identisch sein.",
    });
  }
  if (p.outline.kind === "hexagon") {
    const expectedH = p.size.widthMm * (Math.sqrt(3) / 2);
    if (Math.abs(p.size.heightMm - expectedH) > 0.2) {
      issues.push({
        code: "LABEL.HEXAGON_ASPECT_MISMATCH",
        severity: "blocker",
        fieldPaths: ["/parameters/size/heightMm"],
        messageKey: "errors.label.hexagonAspect",
        suggestedAction: `Bei einem Sechseck hängt die Höhe von der Breite ab. Stelle die Höhe auf ${mmText(expectedH)} mm.`,
      });
    }
  }
  if (p.outline.kind === "rounded_rectangle" && p.outline.cornerRadiusMm >= Math.min(p.size.widthMm, p.size.heightMm) / 2) {
    issues.push({
      code: "LABEL.CORNER_RADIUS_TOO_LARGE",
      severity: "blocker",
      fieldPaths: ["/parameters/outline/cornerRadiusMm"],
      messageKey: "errors.label.cornerRadiusTooLarge",
      suggestedAction: "Eckradius muss kleiner als die Hälfte der kürzeren Plattenseite sein.",
    });
  }
  if (p.family === "insert_sign" && p.outline.kind !== "rectangle" && p.outline.kind !== "rounded_rectangle") {
    issues.push({
      code: "LABEL.HOLDER_FIT_INVALID",
      severity: "blocker",
      fieldPaths: ["/parameters/outline/kind"],
      messageKey: "errors.label.insertHolderOutline",
      suggestedAction: "Ein Einschubhalter geht nur mit rechteckigen Schildern. Wähle als Form ein Rechteck, auch mit runden Ecken.",
    });
  }

  // 3. TextBlock fitMode <-> minFontSizeMm rules (Section 9)
  p.textBlocks.forEach((tb, idx) => {
    if (tb.fitMode === "fixed" && tb.minFontSizeMm !== null) {
      issues.push({
        code: "LABEL.TEXT_FIT_MODE_INVALID",
        severity: "blocker",
        fieldPaths: [`/parameters/textBlocks/${idx}/minFontSizeMm`],
        messageKey: "errors.label.minFontMustBeNull",
        suggestedAction: "Bei fester Schriftgröße gibt es keine kleinste Schriftgröße. Lösche diesen Wert oder lass die Schrift automatisch verkleinern.",
      });
    }
    if (tb.fitMode === "shrink_to_fit" && (tb.minFontSizeMm === null || tb.minFontSizeMm <= 0 || tb.minFontSizeMm > tb.fontSizeMm)) {
      issues.push({
        code: "LABEL.TEXT_FIT_MODE_INVALID",
        severity: "blocker",
        fieldPaths: [`/parameters/textBlocks/${idx}/minFontSizeMm`],
        messageKey: "errors.label.minFontRequired",
        suggestedAction: "Die kleinste Schriftgröße muss größer als 0 und höchstens so groß wie die Schriftgröße sein.",
      });
    }
  });

  // 4. QR allowed marking modes (Section 12)
  if (p.qrBlocks.length > 0 && p.marking.mode !== "raised" && p.marking.mode !== "flush_inlay") {
    issues.push({
      code: "LABEL.QR_MODE_FORBIDDEN",
      severity: "blocker",
      fieldPaths: ["/parameters/marking/mode", "/parameters/qrBlocks"],
      messageKey: "errors.label.qrModeForbidden",
      suggestedAction: "QR-Codes gehen nur mit erhabener oder bündig eingelegter Beschriftung. Ändere die Beschriftungsart oder entferne den QR-Code.",
    });
  }

  // 5. Residual wall check combining front engraving/inlay + rear magnet pockets (Abnahme #7!)
  const frontDepth = p.marking.mode === "engraved" || p.marking.mode === "flush_inlay" ? p.marking.depthMm : 0;
  const minResidualMm = 0.6;
  if (frontDepth > 0 && p.size.thicknessMm - frontDepth < minResidualMm) {
    issues.push({
      code: "LABEL.RESIDUAL_WALL_TOO_THIN",
      severity: "blocker",
      fieldPaths: ["/parameters/marking/depthMm", "/parameters/size/thicknessMm"],
      messageKey: "errors.label.residualWallTooThin",
      messageParams: { remainingMm: Number((p.size.thicknessMm - frontDepth).toFixed(2)), requiredMm: minResidualMm },
      suggestedAction: "Plattendicke vergrößern oder Gravur-/Einlagentiefe verringern (mind. 0,6 mm Restboden).",
    });
  }

  if (p.mounting.kind === "magnet") {
    p.mounting.pockets.forEach((pocket, idx) => {
      const remainingAlone = p.size.thicknessMm - pocket.depthMm;
      const remainingCombined = p.size.thicknessMm - pocket.depthMm - frontDepth;
      if (remainingAlone < minResidualMm || remainingCombined < minResidualMm) {
        issues.push({
          code: "LABEL.RESIDUAL_WALL_TOO_THIN",
          severity: "blocker",
          fieldPaths: [`/parameters/mounting/pockets/${idx}/depthMm`, "/parameters/marking/depthMm", "/parameters/size/thicknessMm"],
          messageKey: "errors.label.residualWallCombined",
          messageParams: {
            remainingMm: Number(remainingCombined.toFixed(2)),
            requiredMm: minResidualMm,
          },
          suggestedAction: "Vorderseitige Tiefe + rückseitige Magnettasche lassen zu wenig Restboden stehen. Plattendicke erhöhen oder Tiefen reduzieren.",
        });
      }
    });
  }

  // 6. Screw holes & countersink validation (Section 14, Abnahme #8 & #27)
  const contentRects = [
    ...p.textBlocks.map((b, i) => ({ path: `/parameters/textBlocks/${i}/frame`, frame: b.frame, kind: "text" })),
    ...p.logoBlocks.map((b, i) => ({ path: `/parameters/logoBlocks/${i}/frame`, frame: b.frame, kind: "logo" })),
    ...p.qrBlocks.map((b, i) => ({ path: `/parameters/qrBlocks/${i}/frame`, frame: b.frame, kind: "qr" })),
  ];

  const checkHoleCollisions = (holes: Array<{ xMm: number; yMm: number; diameterMm: number; countersink?: { diameterMm: number; angleDeg: number } | null }>, basePath: string) => {
    holes.forEach((h, idx) => {
      const outerR = Math.max(h.diameterMm, h.countersink?.diameterMm ?? 0) / 2;
      if (Math.abs(h.xMm) + outerR + 1.0 > p.size.widthMm / 2 || Math.abs(h.yMm) + outerR + 1.0 > p.size.heightMm / 2) {
        issues.push({
          code: "LABEL.HOLE_EDGE_TOO_CLOSE",
          severity: "blocker",
          fieldPaths: [`${basePath}/${idx}`],
          messageKey: "errors.label.holeEdge",
          suggestedAction: "Mindestens 1,0 mm Randabstand um Bohrung/Senkung einhalten.",
        });
      }
      if (h.countersink) {
        if (h.countersink.diameterMm <= h.diameterMm) {
          issues.push({
            code: "LABEL.COUNTERSINK_INVALID",
            severity: "blocker",
            fieldPaths: [`${basePath}/${idx}/countersink/diameterMm`],
            messageKey: "errors.label.countersinkDiameter",
            suggestedAction: "Senkdurchmesser D muss größer als Bohrungsdurchmesser d sein.",
          });
        } else {
          const csDepth = computeCountersinkDepthMm(h.diameterMm, h.countersink.diameterMm, h.countersink.angleDeg);
          if (csDepth > p.size.thicknessMm - 0.3) {
            issues.push({
              code: "LABEL.RESIDUAL_WALL_TOO_THIN",
              severity: "blocker",
              fieldPaths: [`${basePath}/${idx}/countersink`, "/parameters/size/thicknessMm"],
              messageKey: "errors.label.countersinkTooDeep",
              messageParams: { countersinkDepthMm: Number(csDepth.toFixed(2)), thicknessMm: p.size.thicknessMm },
              suggestedAction: "Senkkegeltiefe überschreitet die nutzbare Plattendicke.",
            });
          }
        }
      }
      // Check collision against content & QR quiet zone (Abnahme #8)
      for (const c of contentRects) {
        const halfW = c.frame.widthMm / 2;
        const halfH = c.frame.heightMm / 2;
        const nearestX = Math.max(c.frame.xMm - halfW, Math.min(h.xMm, c.frame.xMm + halfW));
        const nearestY = Math.max(c.frame.yMm - halfH, Math.min(h.yMm, c.frame.yMm + halfH));
        const dist = Math.hypot(h.xMm - nearestX, h.yMm - nearestY);
        if (dist < outerR + 0.8) {
          issues.push({
            code: "LABEL.MOUNT_CONTENT_COLLISION",
            severity: "blocker",
            fieldPaths: [`${basePath}/${idx}`, c.path],
            messageKey: "errors.label.mountContentCollision",
            suggestedAction: "Ein Schraubloch liegt zu nah am Text oder QR-Code. Vergrößere das Schild oder verkleinere den Inhalt.",
          });
        }
      }
    });
  };

  if (p.mounting.kind === "screw") checkHoleCollisions(p.mounting.holes, "/parameters/mounting/holes");
  if (p.mounting.kind === "hanging") checkHoleCollisions(p.mounting.holes, "/parameters/mounting/holes");

  // 7. Insert holder railOverlap collision check against content (Abnahme #8 & #10)
  if (p.mounting.kind === "insert_holder") {
    const lip = p.mounting.railOverlapMm;
    if (lip * 2 >= p.size.widthMm - 6 || lip >= p.size.heightMm - 6) {
      issues.push({
        code: "LABEL.HOLDER_FIT_INVALID",
        severity: "blocker",
        fieldPaths: ["/parameters/mounting/railOverlapMm"],
        messageKey: "errors.label.holderLipTooWide",
      });
    }
    const visibleMinX = -p.size.widthMm / 2 + lip;
    const visibleMaxX = p.size.widthMm / 2 - lip;
    const visibleMinY = -p.size.heightMm / 2 + lip;
    for (const c of contentRects) {
      if (
        c.frame.xMm - c.frame.widthMm / 2 < visibleMinX - 0.01 ||
        c.frame.xMm + c.frame.widthMm / 2 > visibleMaxX + 0.01 ||
        c.frame.yMm - c.frame.heightMm / 2 < visibleMinY - 0.01
      ) {
        issues.push({
          code: "LABEL.MOUNT_CONTENT_COLLISION",
          severity: "blocker",
          fieldPaths: ["/parameters/mounting/railOverlapMm", c.path],
          messageKey: "errors.label.holderLipCoversContent",
          suggestedAction: "Der Rand des Halters verdeckt den Text oder den QR-Code. Vergrößere das Schild oder verkleinere den Inhalt.",
        });
      }
    }
  }

  // 8. Stand inclined slot geometry feasibility check (Abnahme #10 & #27)
  if (p.mounting.kind === "stand") {
    const rad = (p.mounting.angleDeg * Math.PI) / 180;
    const verticalProj = p.mounting.slotDepthMm * Math.sin(rad);
    const horizontalProj = p.mounting.slotDepthMm * Math.cos(rad);
    const slotThickness = p.size.thicknessMm + 2 * p.mounting.clearanceNormalMm;
    if (horizontalProj + slotThickness + p.mounting.wallMm * 2 > p.mounting.baseDepthMm) {
      issues.push({
        code: "LABEL.HOLDER_FIT_INVALID",
        severity: "blocker",
        fieldPaths: ["/parameters/mounting/baseDepthMm", "/parameters/mounting/slotDepthMm", "/parameters/mounting/angleDeg"],
        messageKey: "errors.label.standBaseTooShallow",
        suggestedAction: "Der Standfuß ist zu kurz für dieses Schild. Mach ihn tiefer, stelle das Schild steiler oder verringere die Einstecktiefe.",
      });
    }
    // The slot is as wide as the sign, so its lower edge dips below the stop when the sign leans back
    const underSlotMm = p.mounting.baseThicknessMm - (slotThickness / 2) * Math.cos(rad);
    if (underSlotMm < MIN_STAND_FLOOR_MM) {
      issues.push({
        code: "LABEL.STAND_BASE_TOO_THIN",
        severity: "blocker",
        fieldPaths: ["/parameters/mounting/baseThicknessMm", "/parameters/size/thicknessMm", "/parameters/mounting/angleDeg"],
        messageKey: "Der Schlitz für das Schild schneidet den Standfuß durch oder lässt zu wenig Boden stehen. Mach das Schild dünner, stelle es steiler oder wähle den Standfuß dicker.",
        messageParams: { remainingMm: Number(underSlotMm.toFixed(2)), requiredMm: MIN_STAND_FLOOR_MM },
      });
    }
    if (verticalProj < 2.5) {
      issues.push({
        code: "LABEL.HOLDER_FIT_INVALID",
        severity: "warning",
        fieldPaths: ["/parameters/mounting/slotDepthMm", "/parameters/mounting/angleDeg"],
        messageKey: "errors.label.standSlotShallow",
      });
    }
  }

  return { valid: !issues.some((i) => i.severity === "blocker"), data: p, issues };
}
