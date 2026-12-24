import { createHash } from "node:crypto";
import type { GeometryPart, GeometryRequest, GeometryResult, ModuleManifest, ModuleRelease, StructuredIssue } from "@funkonext/contracts";
import {
  CABINET_ARC_STEPS,
  CABINET_CIRCLE_SEGMENTS,
  CABINET_CLIP_FLOOR_MM,
  CABINET_COLORS,
  CABINET_LABEL_RELIEF_MM,
  flatMarkingDepthMm,
  CABINET_MODULE_ID,
  CORE_CONTRACT_VERSION,
  DEFAULT_CABINET_PLAN,
  MAX_CABINET_TRIANGLES,
  cabinetBomCsv,
  cabinetFileName,
  cabinetInstructions,
  cabinetKit,
  cabinetLift,
  cabinetModuleProblem,
  cabinetPieceFileName,
  cabinetPiecePlacement,
  cabinetPrintPositions,
  cabinetTriangleProblem,
  computeInputDigest,
  parseCabinetPlan,
  piecesFor,
  writeCabinetFile,
  type CabinetItem,
  type CabinetKit,
  type CabinetPiece,
  type CabinetPlan,
} from "@funkonext/contracts";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  buildTextContoursMm,
  exportBinaryStl,
  exportPlate3mf,
  extractSolidFromManifold,
  withManifoldScope,
  zipFiles,
  type ManifoldWasm,
} from "@funkonext/geometry";

/**
 * Schrank Forge: Module eines Schrankplans als druckfertige Teile.
 *
 * Die Formen sind aus den STLs der Abnahmepakete der Keychain Forge 1.39 abgelesen (Eckradien, Wand, Fächer, Mulden,
 * Kamm, Schild, Bodenkachel, Clip); der Trennsteg ist nach Bild nachgebaut. `buildCabinetSolid` baut ein Teil in
 * Druckrichtung mit der Ecke vorn links unten im Nullpunkt (y = 0 ist die Vorderseite im Schrank). Die Geometrie des
 * Moduls stellt jedes Teil an seinen Platz im Schrank (3D-Montage); der Browser fordert sie bei jeder Planänderung neu an,
 * solange die Montage offen ist. `metadata.pieces` nennt die Teile (aus `piecesFor`), das Druckpaket legt sie mit
 * `cabinetPrintPositions` zurück in die Drucklage.
 */
export const CABINET_MODULE_VERSION = "1.0.0" as const;

/** Außenradius der Ecken je Typ (aus den STLs: Schale 3, Kamm 2, Schild 2,4, Kachel 1,5, Clip 1,3 mm). */
const OUTER_RADIUS: Record<CabinetItem["type"], number> = {
  tray: 3, compartments: 3, bin: 3, channel: 3, bottles: 3, cables: 2, divider: 1.5, liner: 1.5, label: 2.4, clip: 1.3,
};
/** Innenradius jeder Mulde (aus den STLs, unabhängig von der Wand). */
const INNER_RADIUS = 1.3;
/** Viertelkreise mit 6 Abschnitten, Mulden mit 36 wie im Original; die Dreiecksschätzung des Plans rechnet mit denselben Werten. */
const ARC_STEPS = CABINET_ARC_STEPS;
const CIRCLE_SEGMENTS = CABINET_CIRCLE_SEGMENTS;
/** Griffbox: Ausschnitt vorn über 62 % der Breite und 45 % der Höhe (STL „Vorrat“: 73,78 von 119 mm, 27,9 von 62 mm). */
const GRIP_WIDTH = 0.62;
const GRIP_DEPTH = 0.45;
/** Schild: Schrift in Space Mono, 0,2 mm im Schild versenkt, Schriftgröße höchstens die Tiefe des Schilds. */
export const CABINET_LABEL_FONT = "space-mono";
const LABEL_FONT = CABINET_LABEL_FONT;
const LABEL_SINK_MM = 0.2;
const LABEL_EDGE_MM = 2.4;

type Poly = Array<[number, number]>;

/** Rechteck mit runden Ecken ab (x0, y0), gegen den Uhrzeigersinn. */
function roundedRect(x0: number, y0: number, w: number, d: number, rRaw: number): Poly {
  const r = Math.max(0, Math.min(rRaw, w / 2 - 0.01, d / 2 - 0.01));
  if (r < 0.05) return [[x0, y0], [x0 + w, y0], [x0 + w, y0 + d], [x0, y0 + d]];
  const corners: Array<[number, number, number]> = [
    [x0 + w - r, y0 + r, -Math.PI / 2],
    [x0 + w - r, y0 + d - r, 0],
    [x0 + r, y0 + d - r, Math.PI / 2],
    [x0 + r, y0 + r, Math.PI],
  ];
  const pts: Poly = [];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= ARC_STEPS; i++) {
      const a = a0 + (Math.PI / 2) * (i / ARC_STEPS);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return pts;
}

function prism(wasm: ManifoldWasm, polys: Poly[], z0: number, height: number) {
  const solid = wasm.CrossSection.nonZero(polys).extrude(height);
  return z0 ? solid.translate([0, 0, z0]) : solid;
}

/** Fester Körper eines Teils: abgerundeter Quader. */
const block = (wasm: ManifoldWasm, w: number, d: number, h: number, r: number) => prism(wasm, [roundedRect(0, 0, w, d, r)], 0, h);

/** Mulden einer Schale oder Fächerbox: ein Raster gleich großer Fächer mit Stegen in Wandstärke. */
function cells(wasm: ManifoldWasm, w: number, d: number, h: number, wall: number, cols: number, rows: number) {
  const cw = (w - 2 * wall - (cols - 1) * wall) / cols;
  const cd = (d - 2 * wall - (rows - 1) * wall) / rows;
  const polys: Poly[] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) polys.push(roundedRect(wall + c * (cw + wall), wall + r * (cd + wall), cw, cd, INNER_RADIUS));
  }
  return prism(wasm, polys, wall, h - wall + 1);
}

/** Baut ein Teil. Liefert null, wenn die Werte des Moduls kein Teil ergeben. */
export function buildCabinetSolid(wasm: ManifoldWasm, item: CabinetItem, piece: CabinetPiece): any | null {
  const { Manifold } = wasm;
  const { w, d } = piece;
  const h = item.h;
  const r = OUTER_RADIUS[item.type];
  switch (item.type) {
    case "tray":
    case "channel":
      return block(wasm, w, d, h, r).subtract(cells(wasm, w, d, h, item.wall, 1, 1));
    case "compartments":
      return block(wasm, w, d, h, r).subtract(cells(wasm, w, d, h, item.wall, item.cols, item.rows));
    case "bin": {
      const notchW = w * GRIP_WIDTH;
      const notchZ = h * (1 - GRIP_DEPTH);
      const notch = Manifold.cube([notchW, item.wall + 1, h - notchZ + 1]).translate([(w - notchW) / 2, -1, notchZ]);
      return block(wasm, w, d, h, r).subtract(Manifold.union([cells(wasm, w, d, h, item.wall, 1, 1), notch]));
    }
    case "bottles": {
      const holes = [];
      for (let c = 0; c < item.cols; c++) {
        for (let k = 0; k < item.rows; k++) {
          holes.push(
            Manifold.cylinder(h - item.wall + 1, item.hole / 2, item.hole / 2, CIRCLE_SEGMENTS).translate([((c + 0.5) * w) / item.cols, ((k + 0.5) * d) / item.rows, item.wall])
          );
        }
      }
      return block(wasm, w, d, h, r).subtract(Manifold.union(holes));
    }
    case "cables": {
      const slots = [];
      for (let c = 0; c < item.cols; c++) {
        slots.push(Manifold.cube([item.hole, d + 2, h - item.wall + 1]).translate([((c + 0.5) * w) / item.cols - item.hole / 2, -1, item.wall]));
      }
      return block(wasm, w, d, h, r).subtract(Manifold.union(slots));
    }
    case "divider": {
      // Nachgebaut nach Bild: Fuß in Wandstärke, darauf mittig ein Steg über die ganze Breite
      const foot = block(wasm, w, d, item.wall, r);
      const fin = Manifold.cube([w, item.wall, h - item.wall + 0.01]).translate([0, (d - item.wall) / 2, item.wall - 0.01]);
      return Manifold.union([foot, fin]);
    }
    case "liner":
      return block(wasm, w, d, h, r);
    case "label": {
      const plate = block(wasm, w, d, h, r);
      const text = labelText(wasm, item.label, w, d, h, item.flatMarking);
      if (!text) return plate;
      return item.flatMarking ? plate.subtract(text) : Manifold.union([plate, text]);
    }
    case "clip": {
      // Schlitz über zwei Schalenränder: zwei Wände, die Fuge zweier Teile (2 × 0,5 mm) und das Spiel
      const slot = 2 * item.wall + 1 + item.play;
      const cut = Manifold.cube([w + 2, slot, h]).translate([-1, (d - slot) / 2, CABINET_CLIP_FLOOR_MM]);
      return block(wasm, w, d, h, r).subtract(cut);
    }
  }
}

/** Schrift des Schilds, mittig, so groß wie die Tiefe erlaubt: erhaben oder als Werkzeug für die vertiefte Schrift. */
function labelText(wasm: ManifoldWasm, raw: string, w: number, d: number, h: number, sunken = false): any | null {
  const content = raw.trim();
  if (!content) return null;
  const probe = buildTextContoursMm(content, d, { fontId: LABEL_FONT, fieldPath: "/parameters/items/label" });
  if (!probe.polygons.length || !(probe.boundsMm.width > 0) || !(probe.boundsMm.height > 0)) return null;
  const scale = Math.min(1, (w - 2 * LABEL_EDGE_MM) / probe.boundsMm.width, (d - 2 * LABEL_EDGE_MM) / probe.boundsMm.height);
  const cx = (probe.boundsMm.minX + probe.boundsMm.maxX) / 2;
  const cy = (probe.boundsMm.minY + probe.boundsMm.maxY) / 2;
  const polys = probe.polygons.map((poly) => poly.map(([x, y]): [number, number] => [(x - cx) * scale + w / 2, (y - cy) * scale + d / 2]));
  const sink = sunken ? flatMarkingDepthMm(h) : LABEL_SINK_MM;
  return wasm.CrossSection.evenOdd(polys)
    .extrude(sink + (sunken ? 0.05 : CABINET_LABEL_RELIEF_MM))
    .translate([0, 0, h - sink]);
}

/**
 * Konturpunkte der Schrift eines Schilds, an der Schrift gezählt. Jeder Punkt ergibt vier Dreiecke; die Tabelle des
 * Plans (`cabinetLabelPoints`) ist hieraus erzeugt.
 */
export function cabinetLabelContourPoints(label: string): number {
  const content = label.trim();
  if (!content) return 0;
  return buildTextContoursMm(content, 10, { fontId: LABEL_FONT }).polygons.reduce((n, poly) => n + poly.length, 0);
}

/**
 * Sicherheitsnetz hinter der Grenze des Plans: Der Server zählt die Schilder mit der Schrift nach, bevor er baut. Mit
 * einem Zehntel Luft, weil die Tabelle des Plans bei verbundenen Schriften um wenige Prozent abweicht.
 */
export const CABINET_TRIANGLE_GUARD = Math.round(MAX_CABINET_TRIANGLES * 1.1);

/** Zeichen, die die Schrift des Schilds nicht hat. */
export function cabinetLabelMissingGlyphs(label: string): string[] {
  return buildTextContoursMm(label.trim() || " ", 10, { fontId: LABEL_FONT }).missingCharacters;
}

const issue = (code: StructuredIssue["code"], severity: StructuredIssue["severity"], fieldPath: string, message: string): StructuredIssue => ({
  code,
  severity,
  fieldPaths: [fieldPath],
  messageKey: message,
  suggestedAction: message,
});

export function validateCabinetParameters(raw: Record<string, unknown>): StructuredIssue[] {
  const read = parseCabinetPlan(raw);
  if (!read.ok) return [issue("CABINET.PLAN_INVALID", "blocker", "/parameters", read.error)];
  const issues: StructuredIssue[] = [];
  read.plan.items.forEach((it, i) => {
    const problem = cabinetModuleProblem(it);
    if (problem) issues.push(issue("CABINET.MODULE_INVALID", "warning", `/parameters/items/${i}`, `${it.name}: ${problem}`));
    if (it.type === "label") {
      const missing = cabinetLabelMissingGlyphs(it.label);
      if (missing.length) issues.push(issue("CORE.FONT_MISSING_GLYPHS", "warning", `/parameters/items/${i}/label`, `${it.name}: Diese Zeichen gibt es in der Schrift nicht: ${missing.join(", ")}.`));
    }
  });
  return issues;
}

/**
 * Teile aller Module, deren Werte stimmen, an ihrem Platz im Schrank (3D-Montage; Module auf einer Bodenmatte
 * stehen auf ihr). Das Druckpaket holt sie mit `cabinetPrintPositions` zurück in die Drucklage.
 */
async function executeCabinetGeometry(req: GeometryRequest): Promise<GeometryResult> {
  const started = Date.now();
  const read = parseCabinetPlan(req.parameters);
  if (!read.ok) {
    return finish(req, started, computeInputDigest({ invalid: true }), [], [issue("CABINET.PLAN_INVALID", "blocker", "/parameters", read.error)], []);
  }
  const plan = read.plan;
  const inputDigest = computeInputDigest({ module: CABINET_MODULE_ID, version: CABINET_MODULE_VERSION, plan });
  const tooDetailed = cabinetTooDetailed(plan);
  if (tooDetailed) return finish(req, started, inputDigest, [], [tooDetailed], []);
  return withManifoldScope((wasm) => {
    const issues = validateCabinetParameters(req.parameters);
    const { parts, pieces } = buildCabinetParts(wasm, plan, issues);
    return finish(req, started, inputDigest, parts, issues, pieces);
  });
}

/**
 * Zählt vor dem Bauen nach, ob der Plan in der Grenze bleibt: wie `parseCabinetPlan`, die Schilder aber mit der Schrift
 * statt mit der Tabelle. Greift nur, wenn Tabelle und Schrift auseinanderlaufen; sonst hat der Plan die Prüfung schon bestanden.
 */
function cabinetTooDetailed(plan: CabinetPlan): StructuredIssue | null {
  const problem = cabinetTriangleProblem(plan, CABINET_TRIANGLE_GUARD, cabinetLabelContourPoints);
  return problem ? issue("CABINET.PLAN_INVALID", "blocker", "/parameters/items", problem.message) : null;
}

/** Baut die Teile an ihrem Platz im Schrank; mit `only` nur die genannten (einzelne Datei des Druckpakets). */
function buildCabinetParts(wasm: ManifoldWasm, plan: CabinetPlan, issues: StructuredIssue[], only?: ReadonlySet<string>): { parts: GeometryPart[]; pieces: CabinetPiece[] } {
  const lift = cabinetLift(plan);
  const parts: GeometryPart[] = [];
  const pieces: CabinetPiece[] = [];
  for (const item of plan.items) {
    if (cabinetModuleProblem(item)) continue;
    for (const piece of piecesFor(item, plan)) {
      if (only && !only.has(piece.pieceId)) continue;
      const solid = buildCabinetSolid(wasm, item, piece);
      if (!solid) continue;
      const at = cabinetPiecePlacement(piece, lift.get(item.id) ?? 0);
      const extracted = extractSolidFromManifold((at.turned ? solid.rotate([0, 0, 90]) : solid).translate([at.x, at.y, at.z]));
      if (!extracted.manifold) {
        issues.push(issue("CORE.GEOMETRY_NOT_MANIFOLD", "warning", `/parameters/items`, `${piece.name}: Das Teil ist nicht geschlossen und fehlt im Druckpaket.`));
        continue;
      }
      parts.push(buildGeometryPart(piece.pieceId, piece.name, "body", extracted, CABINET_COLORS[piece.slot]!.hex, [`slot-${piece.slot + 1}`]));
      pieces.push(piece);
    }
  }
  return { parts, pieces };
}

function finish(req: GeometryRequest, started: number, inputDigest: string, parts: GeometryPart[], issues: StructuredIssue[], pieces: CabinetPiece[]): GeometryResult {
  // Maße der ganzen Montage
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, p.boundsMm.min[a]!);
      hi[a] = Math.max(hi[a]!, p.boundsMm.max[a]!);
    }
  }
  const box: [number, number, number] = parts.length ? [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!] : [0, 0, 0];
  const blocked = issues.some((i) => i.severity === "blocker");
  return {
    requestId: req.requestId,
    revisionId: req.revisionId,
    inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: box,
    issues,
    metadata: { pieces },
    checks: {
      schema: { area: "schema", status: blocked ? "failed" : "passed", notes: blocked ? "Schrankplan ungültig." : "Schrankplan gültig." },
      geometry: { area: "geometry", status: parts.every((p) => p.manifold) ? "passed" : "failed", notes: `${parts.length} geschlossene Teile.` },
      slicer: { area: "slicer", status: "not_run", notes: "Noch nicht geslict." },
      physical_print: { area: "physical_print", status: "not_run", notes: "Realdruck offen." },
    },
    durationMs: Date.now() - started,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Druckpaket

export interface CabinetPackage {
  bytes: Uint8Array;
  fileName: string;
  kit: CabinetKit;
}

/**
 * Schreibt das ZIP: Druckanleitung, Stückliste, Plan als `.schrank.json`, eine STL je Teil und eine 3MF je Druckplatte.
 * `parts` sind die Teile aus `buildGeometry` (Teil-ID = `partId`). Fehlende Module stehen in der Druckanleitung.
 */
export function writeCabinetPackage(
  plan: CabinetPlan,
  parts: GeometryPart[],
  options: { partial: boolean; fileName?: string; kit?: CabinetKit }
): CabinetPackage {
  // Das Kit kommt meist schon vom Aufrufer; es wird hier verändert, daher eine Kopie
  const source = options.kit ?? cabinetKit(plan);
  const kit: CabinetKit = { ...source, pieces: [...source.pieces], plates: source.plates, missing: source.missing.map((m) => ({ ...m, reasons: [...m.reasons] })) };
  const byId = printParts(plan, parts);
  // Teile ohne Netz (sollte nicht vorkommen) zählen wie fehlende Module
  const lost = kit.pieces.filter((p) => !byId.has(p.pieceId));
  for (const piece of lost) {
    const known = kit.missing.find((m) => m.itemId === piece.itemId);
    if (known) known.reasons.push("Das Teil ließ sich nicht bauen.");
    else kit.missing.push({ itemId: piece.itemId, name: cabinetName(plan, piece.itemId), reasons: ["Das Teil ließ sich nicht bauen."] });
  }
  if (lost.length) {
    const gone = new Set(kit.missing.map((m) => m.itemId));
    kit.pieces = kit.pieces.filter((p) => !gone.has(p.itemId));
    const keep = new Set(kit.pieces.map((p) => p.pieceId));
    kit.plates = kit.plates
      .map((pl) => ({ ...pl, placements: pl.placements.filter((q) => keep.has(q.pieceId)) }))
      .filter((pl) => pl.placements.length)
      .map((pl, i) => ({ ...pl, index: i + 1 }));
  }
  const encoder = new TextEncoder();
  const files: Record<string, Uint8Array> = {
    "Druckanleitung.txt": encoder.encode(cabinetInstructions(plan, kit, options.partial)),
    "Stueckliste.csv": encoder.encode(cabinetBomCsv(plan, kit)),
    "Schrankprojekt.schrank.json": encoder.encode(writeCabinetFile(plan)),
  };
  for (const piece of kit.pieces) {
    files[`STL/${cabinetPieceFileName(piece)}`] = exportBinaryStl([byId.get(piece.pieceId)!], `Funkonext Forge ${piece.pieceId} (mm)`);
  }
  const meta = { title: plan.name, engineVersion: GEOMETRY_ENGINE_VERSION, inputDigest: computeInputDigest({ plan }) };
  const pieceById = new Map(kit.pieces.map((p) => [p.pieceId, p]));
  for (const plate of kit.plates) {
    const items = plate.placements.map((q) => ({
      parts: [{ ...byId.get(q.pieceId)!, nameKey: `F${pieceById.get(q.pieceId)!.slot + 1} · ${pieceById.get(q.pieceId)!.name} [${q.pieceId}]` }],
      // Gedreht legt der 3MF-Zeilenvektor (x, y) auf (−y, x): das Teil braucht seine Tiefe links vom Ankerpunkt
      places: [{ x: q.turned ? q.x + q.w : q.x, y: q.y, z: 0, turned: q.turned }],
    }));
    files[`Druckplatten/Platte-${plate.index}.3mf`] = exportPlate3mf(items, { ...meta, title: `${plan.name} · Platte ${plate.index}` });
  }
  const fileName = options.fileName ?? cabinetFileName(plan).replace(/\.schrank\.json$/, options.partial && kit.missing.length ? "-Teilpaket.zip" : "-Druckpaket.zip");
  return { bytes: zipFiles(files), fileName, kit };
}

/** Teile aus der 3D-Montage in Drucklage, nach Teil-ID. */
function printParts(plan: CabinetPlan, parts: GeometryPart[]): Map<string, GeometryPart> {
  const lift = cabinetLift(plan);
  const pieces = new Map(plan.items.flatMap((it) => piecesFor(it, plan)).map((p) => [p.pieceId, p]));
  const out = new Map<string, GeometryPart>();
  for (const part of parts) {
    const piece = pieces.get(part.partId);
    if (!piece || !part.mesh) continue;
    const positions = cabinetPrintPositions(part.mesh.positions, piece, lift.get(piece.itemId) ?? 0);
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i++) {
      min[i % 3] = Math.min(min[i % 3]!, positions[i]!);
      max[i % 3] = Math.max(max[i % 3]!, positions[i]!);
    }
    out.set(part.partId, {
      ...part,
      mesh: { ...part.mesh, positions },
      boundsMm: { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] },
    });
  }
  return out;
}

const cabinetName = (plan: CabinetPlan, id: number) => plan.items.find((it) => it.id === id)?.name ?? `Modul ${id}`;

/** Eine einzelne Datei des Pakets: die STL eines Teils oder die 3MF einer Platte. */
export function cabinetPackageEntry(kit: CabinetKit, plan: CabinetPlan, parts: GeometryPart[], entry: string): { bytes: Uint8Array; fileName: string } | null {
  const plate = /^plate:(\d{1,3})$/.exec(entry);
  const byId = printParts(plan, parts);
  if (plate) {
    const found = kit.plates.find((pl) => pl.index === Number(plate[1]));
    if (!found || found.placements.some((q) => !byId.has(q.pieceId))) return null;
    const items = found.placements.map((q) => ({ parts: [byId.get(q.pieceId)!], places: [{ x: q.turned ? q.x + q.w : q.x, y: q.y, z: 0, turned: q.turned }] }));
    return {
      bytes: exportPlate3mf(items, { title: `${plan.name} · Platte ${found.index}`, engineVersion: GEOMETRY_ENGINE_VERSION, inputDigest: computeInputDigest({ plan }) }),
      fileName: `Platte-${found.index}.3mf`,
    };
  }
  const part = /^part:(\d{1,7}-\d{1,4})$/.exec(entry);
  if (part) {
    const piece = kit.pieces.find((p) => p.pieceId === part[1]);
    if (!piece || !byId.has(piece.pieceId)) return null;
    return { bytes: exportBinaryStl([byId.get(piece.pieceId)!], `Funkonext Forge ${piece.pieceId} (mm)`), fileName: cabinetPieceFileName(piece) };
  }
  return null;
}

/** Die Teile, die eine einzelne Datei des Pakets braucht, oder null, wenn es die Datei nicht gibt. */
export function cabinetEntryPieceIds(kit: CabinetKit, entry: string): string[] | null {
  const plate = /^plate:(\d{1,3})$/.exec(entry);
  if (plate) return kit.plates.find((pl) => pl.index === Number(plate[1]))?.placements.map((q) => q.pieceId) ?? null;
  const part = /^part:(\d{1,7}-\d{1,4})$/.exec(entry);
  return part && kit.pieces.some((p) => p.pieceId === part[1]) ? [part[1]!] : null;
}

/** Was das Druckpaket liefern soll: das ganze ZIP oder mit `entry` eine Datei daraus („part:<Teil-ID>“, „plate:<n>“). */
export interface CabinetPackageJob {
  partial: boolean;
  entry?: string | null;
  fileName?: string;
  /** Das Kit, falls der Aufrufer es schon gerechnet hat. */
  kit?: CabinetKit;
}

export type CabinetPackageResult =
  | { ok: true; bytes: Uint8Array; fileName: string; missing: number }
  | { ok: false; reason: "blocked"; issues: StructuredIssue[] }
  | { ok: false; reason: "not_found" };

/**
 * Baut die Teile und schreibt das Druckpaket oder eine Datei daraus, alles in einem Zug: So läuft die ganze Arbeit im
 * Rechen-Thread, und zum Server gehen nur die fertigen Bytes. Für eine einzelne Datei werden nur ihre Teile gebaut.
 */
export async function buildCabinetPackage(plan: CabinetPlan, job: CabinetPackageJob): Promise<CabinetPackageResult> {
  const kit = job.kit ?? cabinetKit(plan);
  let only: ReadonlySet<string> | undefined;
  if (job.entry) {
    const ids = cabinetEntryPieceIds(kit, job.entry);
    if (!ids) return { ok: false, reason: "not_found" };
    only = new Set(ids);
  }
  const tooDetailed = cabinetTooDetailed(plan);
  if (tooDetailed) return { ok: false, reason: "blocked", issues: [tooDetailed] };
  return withManifoldScope((wasm): CabinetPackageResult => {
    const { parts } = buildCabinetParts(wasm, plan, [], only);
    if (job.entry) {
      const file = cabinetPackageEntry(kit, plan, parts, job.entry);
      return file ? { ok: true, ...file, missing: kit.missing.length } : { ok: false, reason: "not_found" };
    }
    const pkg = writeCabinetPackage(plan, parts, { partial: job.partial, kit, ...(job.fileName ? { fileName: job.fileName } : {}) });
    return { ok: true, bytes: pkg.bytes, fileName: pkg.fileName, missing: pkg.kit.missing.length };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Anmeldung

export const CABINET_MANIFEST: ModuleManifest = {
  moduleId: CABINET_MODULE_ID,
  moduleVersion: CABINET_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/cabinet-planner/1.0.0/parameters.json",
  editorEntry: "internal://modules/cabinet-planner/editor",
  validateEntry: "internal://modules/cabinet-planner/validate",
  buildEntry: "internal://modules/cabinet-planner/build",
  templateProvider: "internal://modules/cabinet-planner/templates",
  moderationChecklistRef: "internal://checklists/cabinet-planner/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const CABINET_RELEASE: ModuleRelease = {
  releaseId: "cabinet-planner-1.0.0-r1",
  moduleId: CABINET_MODULE_ID,
  moduleVersion: CABINET_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-cabinet-planner-1.0.0-keychain-forge-1.44").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: { "manifold-3d": "4.0.0", "opentype.js": "2.0.2" },
  qualityProfiles: {
    preview: { circularSegments: CIRCLE_SEGMENTS, curveToleranceMm: 0.25 },
    standard: { circularSegments: CIRCLE_SEGMENTS, curveToleranceMm: 0.25 },
    export: { circularSegments: CIRCLE_SEGMENTS, curveToleranceMm: 0.25 },
  },
  enabled: true,
  publishedAt: "2026-12-21T00:00:00.000Z",
};

/** Die Schrank Forge hat ihre eigene Seite (`/schrank`); sie steht nicht im Katalog der Vorlagen. */
export function registerCabinetModule(platform: ForgePlatform): void {
  const impl: RegisteredModuleImplementation = {
    manifest: CABINET_MANIFEST,
    release: CABINET_RELEASE,
    defaultParameters: DEFAULT_CABINET_PLAN as unknown as Record<string, unknown>,
    validateParameters: validateCabinetParameters,
    buildGeometry: executeCabinetGeometry,
    moderationChecklist: [
      { id: "cab-fit", label: "Module passen in den Innenraum und überlappen nicht", required: true },
      { id: "cab-texts", label: "Namen und Schilder ohne unzulässige Inhalte", required: true },
    ],
  };
  platform.registry.register(impl);
}

