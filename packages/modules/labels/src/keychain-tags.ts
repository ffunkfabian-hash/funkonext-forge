import { createHash } from "node:crypto";
import type {
  TagLayer,
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  KeychainTagParameters,
  MaterialId,
  ModuleManifest,
  ModuleRelease,
  RearModuleKind,
  StructuredIssue,
  TagPoint,
  TagBodyProfile,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  DEFAULT_PRINTER_PROFILE_ID,
  DEFAULT_TAG_WORD,
  RISK_CLASS_NOTICES,
  TAG_BODY_PROFILES,
  TAG_BOUNDS,
  clampToBounds,
  readFlatMarking,
  computeInputDigest,
  evaluatePrintabilityG2,
  getPrinterProfile,
  isRearModule,
  normalizeHex,
  normalizeTagEdges,
  normalizeTagLayers,
  normalizeTagWord,
  rearModuleModel,
  reportClampedParameters,
  resolvePrinterProfileId,
  tagBasePlace,
  tagFastening,
  tagLayerLoops,
  tagSocket,
} from "@funkonext/contracts";
import { evaluateContentSafety, type RegisteredModuleImplementation } from "@funkonext/core";
import { GEOMETRY_ENGINE_VERSION, buildGeometryPart, extractSolidFromManifold, validateGeometryParts, withManifoldScope } from "@funkonext/geometry";
import { TAG_PRINT, buildKeychainTag, type TagBuild, type TagIssue } from "./keychain-build.js";

export const KEYCHAIN_TAGS_MODULE_ID = "keychain-tags" as const;
export const KEYCHAIN_TAGS_MODULE_VERSION = "1.2.0" as const;

export const DEFAULT_TAG_PARAMS: KeychainTagParameters = {
  printerProfileId: DEFAULT_PRINTER_PROFILE_ID,
  materialId: "PLA",
  family: "word",
  name: "Schlüsselanhänger",
  thicknessMm: 3.8,
  bevelMm: 0.4,
  bodyProfile: "flat",
  eyeClearanceMm: 0,
  colors: ["#26364E", "#77C8BF", "#FFF1D5"],
  word: DEFAULT_TAG_WORD,
  layers: [],
  rearModule: "none",
  edges: [],
};

export function normalizeKeychainTagParameters(raw: Record<string, unknown>): KeychainTagParameters {
  const d = DEFAULT_TAG_PARAMS;
  const num = (key: keyof typeof TAG_BOUNDS) => clampToBounds(raw[key], d[key], TAG_BOUNDS[key]);
  const colors = Array.isArray(raw.colors) ? raw.colors : [];
  return {
    printerProfileId: resolvePrinterProfileId(raw.printerProfileId),
    materialId: ["PLA", "PETG", "TPU_95A", "ASA"].includes(raw.materialId as string) ? (raw.materialId as MaterialId) : d.materialId,
    family: raw.family === "design" ? "design" : "word",
    name: (typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "") || d.name,
    thicknessMm: num("thicknessMm"),
    bevelMm: num("bevelMm"),
    bodyProfile: TAG_BODY_PROFILES.some((b) => b.id === raw.bodyProfile) ? (raw.bodyProfile as TagBodyProfile) : d.bodyProfile,
    eyeClearanceMm: num("eyeClearanceMm"),
    ...readFlatMarking(raw),
    colors: [0, 1, 2].map((i) => normalizeHex(colors[i], d.colors[i]!)) as [string, string, string],
    word: normalizeTagWord(raw.word),
    layers: normalizeTagLayers(raw.layers),
    rearModule: isRearModule(raw.rearModule) ? raw.rearModule : "none",
    edges: normalizeTagEdges(raw.edges),
  };
}

/** Texts that stand side by side on one line, read together: two harmless words can form a forbidden phrase. */
export function tagTextRows(layers: readonly TagLayer[]): string[] {
  const texts = layers.filter((l) => !l.hidden && l.text?.trim()).map((l) => ({ x: l.x, y: l.y, h: l.h, text: l.text!.trim() }));
  const rows = new Set<string>();
  for (const t of texts) {
    const row = texts.filter((o) => Math.abs(o.y - t.y) <= Math.min(o.h, t.h) * 0.45).sort((a, b) => a.x - b.x);
    if (row.length > 1) rows.add(row.map((o) => o.text).join(" "));
  }
  return [...rows];
}

export function validateKeychainTagParameters(raw: Record<string, unknown>): StructuredIssue[] {
  const p = normalizeKeychainTagParameters(raw);
  const issues = reportClampedParameters(raw, p, TAG_BOUNDS, "TAG.PARAMETER_CLAMPED");
  const add = (code: string, field: string, messageKey: string, suggestedAction: string) =>
    issues.push({ code: `TAG.${code}`, severity: "blocker", fieldPaths: [`/parameters/${field}`], messageKey, suggestedAction });
  if (p.family === "word" && !p.word.text.trim()) add("TEXT_EMPTY", "word/text", "Gib einen Text ein.", "Mindestens ein Zeichen eintragen.");
  if (p.family === "design" && !p.layers.some((l) => l.op === "add" && !l.hidden)) {
    add("NO_BODY", "layers", "Dem Anhänger fehlt der Grundkörper.", "Eine Form als „Körper“ hinzufügen.");
  }
  const sent = Array.isArray(raw.layers) ? raw.layers.length : 0;
  if (sent > p.layers.length) {
    issues.push({
      code: "TAG.LAYERS_DROPPED", severity: "warning", fieldPaths: ["/parameters/layers"],
      messageKey: `${sent - p.layers.length} von ${sent} Ebenen sind nicht lesbar oder zu umfangreich und fehlen.`,
      suggestedAction: "Formen vereinfachen oder einzeln neu anlegen.",
    });
  }
  return issues;
}

const PART_GAP = 6;
const PART_NAMES = ["Grundkörper", "Flächen", "Motiv und Schrift"];

/** The part for the socket, laid beside or below the tag: where it fits on the bed, otherwise where both take less room. */
function buildRearPart(wasm: any, p: KeychainTagParameters, tag: TagBuild, add: TagIssue): any | null {
  const socket = tagSocket(p.layers);
  if (!socket) {
    add("REAR_NO_SOCKET", "warning", "rearModule", "Das Teil für die Rückseite passt nirgends hinein, dem Anhänger fehlt die Aufnahme. Es wird deshalb nicht gedruckt.", "Unter „Aufnahme auf der Rückseite“ etwas auswählen.");
    return null;
  }
  const points = tag.outline.flat();
  const fastening = tagFastening(p.layers)!;
  const upright = p.family === "word" ? 0 : tagBasePlace(p.layers)?.angle ?? 0;
  const turn = (angle: number) => ((angle - upright) * Math.PI) / 180;
  const lies = (angle: number) => Math.abs(Math.sin(turn(angle))) > 0.7;
  // Bolts or pins side by side: the part itself still stands upright behind the tag
  const across = fastening !== "glue" && lies(socket.angle);
  const fits = socket.angle - (across ? 90 : 0);
  // It fits in both ways round, so it goes in with its top up
  const angle = Math.cos(turn(fits)) < -0.01 ? fits - 180 : fits;
  const a = (-angle * Math.PI) / 180;
  // Complex outlines have too many points for Math.max(...points)
  const range = (value: (q: TagPoint) => number) => points.reduce(([lo, hi], q) => [Math.min(lo, value(q)), Math.max(hi, value(q))], [Infinity, -Infinity]) as [number, number];
  const [low, up] = range(([x, y]) => (x - socket.x) * Math.sin(a) + (y - socket.y) * Math.cos(a));
  const oneSided = p.rearModule === "cord" || p.rearModule === "hanger";
  const model = rearModuleModel(p.rearModule as RearModuleKind, fastening, 2 * (oneSided ? up : Math.max(up, -low)), across);
  const { CrossSection } = wasm;
  const behind = CrossSection.nonZero(model.layers.filter((l) => l.op === "add").flatMap((l) => tagLayerLoops(l).map((loop) => loop.map(([x, y]): TagPoint => [l.x + (x * l.w) / 2, l.y + (y * l.h) / 2]))))
    .rotate(angle).translate([socket.x, socket.y]);
  if (tag.bores.some((loop) => { const bore = CrossSection.evenOdd([loop]); return bore.intersect(behind).area() > 0.25 * bore.area(); })) {
    add("REAR_COVERS_EYE", "info", "rearModule", "Das Teil für die Rückseite verdeckt eine Öse oder Bohrung. Sie lässt sich nicht benutzen, solange es montiert ist.", "Die Öse weglassen oder an eine andere Seite setzen.");
  }
  if (p.rearModule === "hanger" && lies(angle)) {
    add("REAR_SIDEWAYS", "warning", "rearModule", "An der Wand hängt der Anhänger mit diesem Teil hochkant, die Schrift steht also senkrecht.", "Die Aufnahme im Gestaltungsfenster um 90° drehen.");
  }
  const part = buildKeychainTag(wasm, { ...DEFAULT_TAG_PARAMS, printerProfileId: p.printerProfileId, family: "design", colors: p.colors, ...model }, add);
  if (!part?.solids.length) return null;
  const solid = wasm.Manifold.union(part.solids.map((s) => s.solid));
  const box = solid.boundingBox();
  const [[x0, x1], [y0, y1]] = [range((q) => q[0]), range((q) => q[1])];
  const [w, h] = [box.max[0] - box.min[0], box.max[1] - box.min[1]];
  const [bedX, bedY] = getPrinterProfile(p.printerProfileId).usableVolumeMm;
  const size = (width: number, depth: number) => ({ area: width * depth, fits: Math.min(width, depth) <= Math.min(bedX, bedY) && Math.max(width, depth) <= Math.max(bedX, bedY) });
  const below = size(Math.max(x1 - x0, w), y1 - y0 + PART_GAP + h);
  const beside = size(x1 - x0 + PART_GAP + w, Math.max(y1 - y0, h));
  return (below.fits === beside.fits ? below.area <= beside.area : below.fits)
    ? solid.translate([(x0 + x1 - box.min[0] - box.max[0]) / 2, y0 - PART_GAP - box.max[1], 0])
    : solid.translate([x1 + PART_GAP - box.min[0], (y0 + y1 - box.min[1] - box.max[1]) / 2, 0]);
}

export async function executeKeychainTagGeometry(request: GeometryRequest): Promise<GeometryResult> {
  return withManifoldScope((wasm) => {
    const started = Date.now();
    const raw = request.parameters as Record<string, unknown>;
    const p = normalizeKeychainTagParameters(raw);
    const issues = validateKeychainTagParameters(raw);
    const add: TagIssue = (code, severity, field, messageKey, suggestedAction) => {
      const known = issues.some((i) => i.code === `TAG.${code}` && i.messageKey === messageKey);
      if (!known) issues.push({ code: `TAG.${code}`, severity, fieldPaths: [`/parameters/${field}`], messageKey, ...(suggestedAction ? { suggestedAction } : {}) });
    };
    // Every text alone is checked when it is saved; here those that stand on one line are read together
    issues.push(...evaluateContentSafety(tagTextRows(p.layers)).issues.filter((i) => i.severity === "blocker"));
    const built = issues.some((i) => i.severity === "blocker") ? null : buildKeychainTag(wasm, p, add);
    const parts: GeometryPart[] = (built?.solids ?? []).map(({ index, hex, solid }) => {
      const id = `tag_color_${index + 1}`;
      const onBed = solid.boundingBox().min[2] < 0.01;
      return buildGeometryPart(id, PART_NAMES[index] ?? `Farbe ${index + 1}`, index === 0 || onBed ? "body" : "insert", extractSolidFromManifold(solid), hex, [id]);
    });
    if (built && p.rearModule !== "none") {
      const solid = buildRearPart(wasm, p, built, add);
      if (solid) parts.push(buildGeometryPart("rear_module", "Teil für die Rückseite", "body", extractSolidFromManifold(solid), p.colors[0], ["rear_module"]));
    }
    issues.push(...validateGeometryParts(parts, {}, request));

    const lo = [0, 1, 2].map((i) => Math.min(...parts.map((part) => part.boundsMm.min[i]!)));
    const hi = [0, 1, 2].map((i) => Math.max(...parts.map((part) => part.boundsMm.max[i]!)));
    const dims = (parts.length ? lo.map((v, i) => Number((hi[i]! - v).toFixed(2))) : [0, 0, 0]) as [number, number, number];
    const g2 = evaluatePrintabilityG2({
      parts,
      dimensionsMm: dims,
      printerId: p.printerProfileId,
      materialId: p.materialId,
      minWallMm: TAG_PRINT.wall,
      riskClass: "general",
      calibrationFixtureAvailable: false,
    });
    issues.push(...g2.issues);

    return {
      requestId: request.requestId,
      revisionId: request.revisionId,
      inputDigest: computeInputDigest(p as unknown as Record<string, unknown>),
      engineVersion: GEOMETRY_ENGINE_VERSION,
      parts,
      dimensionsMm: dims,
      issues,
      svgTopView: buildTagPreviewSvg(p),
      metadata: {
        family: p.family,
        ...(built ? { designOutline: built.outline, designItems: built.drawn, designGenerated: built.generated } : {}),
        ...(built?.webMm != null ? { eyeWebMm: Math.round(built.webMm * 100) / 100 } : {}),
        ...(built?.fixes.length ? { printFixes: built.fixes } : {}),
        qualityGates: g2.gate,
        riskNotice: RISK_CLASS_NOTICES.general,
      },
      checks: {
        schema: { area: "schema", status: "passed", notes: "Anhänger-Parameter gültig." },
        geometry: {
          area: "geometry",
          status: g2.gate.g1Geometry === "passed" && g2.gate.g2Printability !== "failed" ? "passed" : "failed",
          notes: `G1: ${g2.gate.g1Geometry} · G2 (${p.printerProfileId}): ${g2.gate.g2Printability} · Maße ${dims[0]}×${dims[1]}×${dims[2]} mm.`,
        },
        slicer: { area: "slicer", status: "not_run", notes: "G3: Noch nicht geslict." },
        physical_print: { area: "physical_print", status: "not_run", notes: "G4: Realdruck-Probe noch offen." },
      },
      durationMs: Date.now() - started,
    };
  });
}

export function buildTagPreviewSvg(p: KeychainTagParameters): string {
  const [a, b, c] = p.colors;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="28" y="36" width="184" height="68" rx="30" fill="${a}" stroke="#64748b" stroke-width="2"/><circle cx="58" cy="70" r="13" fill="#f8fafc" stroke="#64748b" stroke-width="2"/><rect x="84" y="48" width="112" height="44" rx="18" fill="${b}"/><path d="M104 70 H176" stroke="${c}" stroke-width="12" stroke-linecap="round"/></svg>`;
}

export const KEYCHAIN_TAGS_MANIFEST: ModuleManifest = {
  moduleId: KEYCHAIN_TAGS_MODULE_ID,
  moduleVersion: KEYCHAIN_TAGS_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/keychain-tags/1.0.0/parameters.json",
  editorEntry: "internal://modules/keychain-tags/editor",
  validateEntry: "internal://modules/keychain-tags/validate",
  buildEntry: "internal://modules/keychain-tags/build",
  templateProvider: "internal://modules/keychain-tags/templates",
  moderationChecklistRef: "internal://checklists/keychain-tags/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const KEYCHAIN_TAGS_RELEASE: ModuleRelease = {
  releaseId: "keychain-tags-1.2.0-r1",
  moduleId: KEYCHAIN_TAGS_MODULE_ID,
  moduleVersion: KEYCHAIN_TAGS_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-keychain-tags-1.2.0-layers-word-mounts-edges").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: { "manifold-3d": "4.0.0", "opentype.js": "2.0.2" },
  qualityProfiles: {
    preview: { circularSegments: 64, curveToleranceMm: 0.05 },
    standard: { circularSegments: 64, curveToleranceMm: 0.05 },
    export: { circularSegments: 64, curveToleranceMm: 0.05 },
  },
  enabled: true,
  publishedAt: "2026-12-20T00:00:00.000Z",
};

export const KEYCHAIN_TAGS_MODERATION_CHECKLIST = [
  { id: "tag-own-motif", label: "Motive, Logos und Texte sind eigene oder frei nutzbare Werke, keine geschützten Marken oder Figuren.", required: true },
  { id: "tag-no-private-data", label: "Der Anhänger verrät keine Adresse, Telefonnummer oder andere Daten fremder Personen.", required: true },
  { id: "tag-eye", label: "Rund um die Öse bleibt genug Material stehen.", required: true },
];

export function createKeychainTagsModuleImplementation(): RegisteredModuleImplementation {
  return {
    manifest: KEYCHAIN_TAGS_MANIFEST,
    release: KEYCHAIN_TAGS_RELEASE,
    supersedes: ["1.0.0", "1.1.0"],
    defaultParameters: DEFAULT_TAG_PARAMS as unknown as Record<string, unknown>,
    validateParameters: (parameters) => validateKeychainTagParameters(parameters),
    buildGeometry: (request) => executeKeychainTagGeometry(request),
    moderationChecklist: KEYCHAIN_TAGS_MODERATION_CHECKLIST,
  };
}
