import {
  drawingOutline,
  libraryShape,
  type GeometryPart,
  type GeometryRequest,
  type GeometryResult,
  type StructuredIssue,
} from "@funkonext/contracts";
import {
  outlinesTooTangled,
  GEOMETRY_ENGINE_VERSION,
  buildAndVerifyQrGeometry,
  buildGeometryPart,
  extractSolidFromManifold,
  largestPartVolumeHint,
  withManifoldScope,
  type ManifoldWasm,
  parseSafeSvgGeometry,
  shapeTextBlockToPolygons,
  validateGeometryParts,
  type SvgImportReport,
} from "@funkonext/geometry";
import { computeCountersinkDepthMm, validateLabelsParameters } from "./schema.js";
import { DEFAULT_LABEL_MATERIALS } from "./templates.js";
import type { ElementFrame, LabelParameters, ScrewHole } from "./types.js";

export type SvgAssetResolver = (
  assetId: string,
  actorUserId?: string
) => { ok: true; svgText: string; sha256: string } | { ok: false; code: "CORE.ASSET_FORBIDDEN" | "CORE.ASSET_NOT_FOUND"; message: string };

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function standWidthMm(signWidthMm: number): number {
  return Math.max(32, Math.min(signWidthMm, Number((signWidthMm * 0.78).toFixed(2))));
}

function makeRectPoly(cx: number, cy: number, w: number, h: number): Array<[number, number]> {
  const hw = w / 2;
  const hh = h / 2;
  return [
    [cx - hw, cy - hh],
    [cx + hw, cy - hh],
    [cx + hw, cy + hh],
    [cx - hw, cy + hh],
  ];
}

function makeRoundedRectPoly(w: number, h: number, r: number, cornerSteps = 12): Array<[number, number]> {
  if (r <= 1e-4) return makeRectPoly(0, 0, w, h);
  const cr = Math.min(r, w / 2 - 0.01, h / 2 - 0.01);
  const hw = w / 2;
  const hh = h / 2;
  const corners: Array<{ cx: number; cy: number; start: number; end: number }> = [
    { cx: hw - cr, cy: -hh + cr, start: -Math.PI / 2, end: 0 },
    { cx: hw - cr, cy: hh - cr, start: 0, end: Math.PI / 2 },
    { cx: -hw + cr, cy: hh - cr, start: Math.PI / 2, end: Math.PI },
    { cx: -hw + cr, cy: -hh + cr, start: Math.PI, end: (3 * Math.PI) / 2 },
  ];
  const pts: Array<[number, number]> = [];
  for (const c of corners) {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = c.start + (c.end - c.start) * (i / cornerSteps);
      pts.push([c.cx + Math.cos(a) * cr, c.cy + Math.sin(a) * cr]);
    }
  }
  return pts;
}

function makeEllipsePoly(rx: number, ry: number, segments = 64): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([Math.cos(a) * rx, Math.sin(a) * ry]);
  }
  return pts;
}

function makeFlatTopHexagonPoly(widthMm: number, heightMm: number): Array<[number, number]> {
  // Regular flat-top/bottom hexagon inscribed in widthMm x heightMm (Section 7)
  const rx = widthMm / 2;
  const ry = heightMm / 2;
  return [
    [rx, 0],
    [rx / 2, ry],
    [-rx / 2, ry],
    [-rx, 0],
    [-rx / 2, -ry],
    [rx / 2, -ry],
  ];
}

function makeOrientedBarPoly(x1: number, y1: number, x2: number, y2: number, widthMm: number): Array<[number, number]> | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return null;
  const nx = (-dy / len) * (widthMm / 2);
  const ny = (dx / len) * (widthMm / 2);
  return [
    [x1 + nx, y1 + ny],
    [x2 + nx, y2 + ny],
    [x2 - nx, y2 - ny],
    [x1 - nx, y1 - ny],
  ];
}

/** Places outlines given in a box of 100 × 100 units into a frame. */
function placeInFrame(loops: Array<Array<[number, number]>>, frame: ElementFrame): Array<Array<[number, number]>> {
  const rad = (frame.rotationDeg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  return loops.map((loop) =>
    loop.map(([px, py]): [number, number] => {
      const [x, y] = [(px / 100 - 0.5) * frame.widthMm, (py / 100 - 0.5) * frame.heightMm];
      return [x * cos - y * sin + frame.xMm, x * sin + y * cos + frame.yMm];
    })
  );
}

function sectionBounds(section: any): { minX: number; minY: number; maxX: number; maxY: number } {
  const polys = section.toPolygons() as Array<Array<[number, number]>>;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

function polygonsToSvgPath(polygons: Array<Array<[number, number]>>, flipY = true): string {
  const segs: string[] = [];
  for (const poly of polygons) {
    if (poly.length < 3) continue;
    const cmds = poly.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${(flipY ? -y : y).toFixed(2)}`);
    segs.push(`${cmds.join(" ")} Z`);
  }
  return segs.join(" ");
}

function buildFrontViewSvg(
  p: LabelParameters,
  outlinePolys: Array<Array<[number, number]>>,
  contentPolys: Array<Array<[number, number]>>,
  holeCircles: Array<{ x: number; y: number; r: number; dashed?: boolean }>,
  baseHex: string,
  markingHex: string
): string {
  const pad = 10;
  const w = p.size.widthMm;
  const h = p.size.heightMm;
  const vx = -(w / 2 + pad);
  const vy = -(h / 2 + pad);
  const vw = w + pad * 2;
  const vh = h + pad * 2;

  const outlinePath = polygonsToSvgPath(outlinePolys, true);
  const contentPath = polygonsToSvgPath(contentPolys, true);
  const holesSvg = holeCircles
    .map(
      (c) =>
        `<circle cx="${c.x.toFixed(2)}" cy="${(-c.y).toFixed(2)}" r="${c.r.toFixed(2)}" fill="${c.dashed ? "none" : "#0f172a"}" stroke="${c.dashed ? "#f59e0b" : "#94a3b8"}" stroke-width="0.35" ${c.dashed ? 'stroke-dasharray="1.2 0.8"' : ""}/>`
    )
    .join("");

  const labelCaption = escapeXml(`${w.toFixed(1)} × ${h.toFixed(1)} × ${p.size.thicknessMm.toFixed(1)} mm (${p.family})`);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}" width="100%" height="100%" role="img" aria-label="${labelCaption}">`,
    `<rect x="${vx.toFixed(2)}" y="${vy.toFixed(2)}" width="${vw.toFixed(2)}" height="${vh.toFixed(2)}" fill="none"/>`,
    outlinePath ? `<path d="${outlinePath}" fill="${escapeXml(baseHex)}" fill-rule="evenodd" stroke="#64748b" stroke-width="0.35"/>` : "",
    contentPath
      ? `<path d="${contentPath}" fill="${p.marking.mode === "through_cut" ? "#0f172a" : escapeXml(markingHex)}" fill-rule="evenodd" opacity="${p.marking.mode === "engraved" ? "0.72" : "1"}"/>`
      : "",
    holesSvg,
    `<text x="0" y="${(h / 2 + pad * 0.68).toFixed(2)}" text-anchor="middle" font-size="3.2" font-family="sans-serif" fill="#64748b">${labelCaption}</text>`,
    `</svg>`,
  ].join("");
}

export async function buildLabelsGeometry(
  req: GeometryRequest,
  resolveSvgAsset?: SvgAssetResolver
): Promise<GeometryResult> {
  return withManifoldScope((wasm) => buildLabelsGeometrySync(req, resolveSvgAsset, wasm));
}

function buildLabelsGeometrySync(
  req: GeometryRequest,
  resolveSvgAsset: SvgAssetResolver | undefined,
  wasm: ManifoldWasm
): GeometryResult {
  const start = performance.now();
  const validation = validateLabelsParameters(req.parameters);
  const issues: StructuredIssue[] = [...validation.issues];

  // Outlines of every element for the design window, also when the sign cannot be printed yet
  const designItems: Array<{ id: string; frame: ElementFrame; loops: Array<Array<[number, number]>> }> = [];
  let designOutline: Array<Array<[number, number]>> | null = null;
  let designBorder: Array<Array<[number, number]>> | null = null;
  const roundLoops = (section: any) => (section.toPolygons() as Array<Array<[number, number]>>).map((l) => l.map(([x, y]): [number, number] => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]));
  const noteDesignItem = (id: string, frame: ElementFrame, loops: Array<Array<[number, number]>>) => {
    if (req.qualityProfile !== "preview") return;
    designItems.push({ id, frame, loops: loops.map((l) => l.map(([x, y]): [number, number] => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])) });
  };

  const makeFailureResult = (extraMeta: Record<string, unknown> = {}): GeometryResult => ({
    requestId: req.requestId,
    revisionId: req.revisionId,
    workingCopyToken: req.workingCopyToken,
    inputDigest: req.inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts: [],
    dimensionsMm: [0, 0, 0],
    issues,
    checks: {
      schema: {
        area: "schema",
        status: validation.valid ? "passed" : "failed",
        verifier: "ajv-2020-12",
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
      },
      geometry: {
        area: "geometry",
        status: "failed",
        verifier: "labels-geometry-engine",
        toolVersion: GEOMETRY_ENGINE_VERSION,
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
      },
      slicer: { area: "slicer", status: "not_run" },
      physical_print: { area: "physical_print", status: "not_run" },
    },
    metadata: { ...extraMeta, ...(designItems.length > 0 ? { designItems } : {}), ...(designOutline ? { designOutline } : {}), ...(designBorder ? { designBorder } : {}) },
    durationMs: Math.round(performance.now() - start),
  });

  if (!validation.valid || !validation.data) {
    return makeFailureResult();
  }

  const p = validation.data;
  const segs = req.qualityProfile === "preview" ? 32 : req.qualityProfile === "standard" ? 48 : 64;
  const curveSteps = req.qualityProfile === "preview" ? 6 : 10;
  const mats = p.materials ?? DEFAULT_LABEL_MATERIALS;

  const svgImportReports: Array<{ target: string; assetId: string; report: Omit<SvgImportReport, "polygons"> }> = [];
  const qrChecks: Array<{
    id: string;
    moduleCountN: number;
    quietZoneModules: 4;
    moduleWidthMm: number;
    digitalDecodePassed: boolean;
    decodedPayload: string | null;
  }> = [];
  const resolvedTextBlocks: Array<{
    id: string;
    resolvedFontSizeMm: number;
    visibleSizeMm: { width: number; height: number };
    fontAssetId: string;
    fontVersion: string | null;
  }> = [];

  // 1. Build 2D plate outline CrossSection
  let outlineSection: any = null;
  if (p.outline.kind === "rectangle") {
    outlineSection = wasm.CrossSection.evenOdd([makeRectPoly(0, 0, p.size.widthMm, p.size.heightMm)]);
  } else if (p.outline.kind === "rounded_rectangle") {
    outlineSection = wasm.CrossSection.evenOdd([makeRoundedRectPoly(p.size.widthMm, p.size.heightMm, p.outline.cornerRadiusMm, Math.max(8, Math.round(segs / 4)))]);
  } else if (p.outline.kind === "circle") {
    outlineSection = wasm.CrossSection.evenOdd([makeEllipsePoly(p.size.widthMm / 2, p.size.widthMm / 2, segs)]);
  } else if (p.outline.kind === "ellipse") {
    outlineSection = wasm.CrossSection.evenOdd([makeEllipsePoly(p.size.widthMm / 2, p.size.heightMm / 2, segs)]);
  } else if (p.outline.kind === "hexagon") {
    outlineSection = wasm.CrossSection.evenOdd([makeFlatTopHexagonPoly(p.size.widthMm, p.size.heightMm)]);
  } else if (p.outline.kind === "shape") {
    const frame = { xMm: 0, yMm: 0, widthMm: p.size.widthMm, heightMm: p.size.heightMm, rotationDeg: 0 };
    outlineSection = wasm.CrossSection.nonZero(placeInFrame(libraryShape(p.outline.shapeId)!.loops, frame));
  } else if (p.outline.kind === "custom_svg") {
    if (!resolveSvgAsset) {
      issues.push({
        code: "LABEL.SVG_RESOLVER_UNAVAILABLE",
        severity: "blocker",
        fieldPaths: ["/parameters/outline/assetId"],
        messageKey: "errors.label.svgResolverUnavailable",
      });
    } else {
      const resolved = resolveSvgAsset(p.outline.assetId, req.actorUserId);
      if (!resolved.ok) {
        issues.push({
          code: resolved.code,
          severity: "blocker",
          fieldPaths: ["/parameters/outline/assetId"],
          messageKey: "errors.label.svgAssetAccess",
          messageParams: { detail: resolved.message },
          suggestedAction: resolved.message,
        });
      } else {
        const rep = parseSafeSvgGeometry(resolved.svgText, "/parameters/outline/assetId");
        const { polygons: _p, ...reportMeta } = rep;
        svgImportReports.push({ target: "outline", assetId: p.outline.assetId, report: reportMeta });
        issues.push(...rep.issues);
        if (rep.ok && rep.bounds.width > 0 && rep.bounds.height > 0) {
          const scale = Math.min(p.size.widthMm / rep.bounds.width, p.size.heightMm / rep.bounds.height);
          const scaled = rep.polygons.map((poly) => poly.map(([x, y]): [number, number] => [x * scale, y * scale]));
          outlineSection = rep.fillRule === "nonzero" ? wasm.CrossSection.nonZero(scaled) : wasm.CrossSection.evenOdd(scaled);
          const comps = outlineSection.decompose();
          const count = comps.length;
          for (const c of comps) c.delete();
          if (count !== 1) {
            issues.push({
              code: "LABEL.CUSTOM_OUTLINE_DISCONNECTED",
              severity: "blocker",
              fieldPaths: ["/parameters/outline/assetId"],
              messageKey: "errors.label.customOutlineDisconnected",
              messageParams: { componentCount: count },
              suggestedAction: "Eine eigene Schildkontur muss genau eine geschlossene, zusammenhängende Hauptfläche ergeben.",
            });
          }
        }
      }
    }
  }

  // The bounding box is checked with the parameters. Round, pointed and drawn outlines leave part of it empty.
  if (outlineSection && !outlineSection.isEmpty()) {
    const path = p.mounting.kind === "magnet" ? "pockets" : "holes";
    const openings =
      p.mounting.kind === "magnet" ? p.mounting.pockets : p.mounting.kind === "screw" || p.mounting.kind === "hanging" ? p.mounting.holes : [];
    openings.forEach((h, i) => {
      const sinkMm = "countersink" in h ? ((h as ScrewHole).countersink?.diameterMm ?? 0) : 0;
      const needed = wasm.CrossSection.circle(Math.max(h.diameterMm, sinkMm) / 2 + 1, 48).translate([h.xMm, h.yMm]);
      if (needed.subtract(outlineSection).area() < 0.05) return;
      issues.push({
        code: "LABEL.HOLE_EDGE_TOO_CLOSE",
        severity: "blocker",
        fieldPaths: [`/parameters/mounting/${path}/${i}`],
        messageKey: "errors.label.holeEdge",
        suggestedAction: "Das Loch oder die Magnettasche liegt am Rand oder neben dem Schild. Rundherum muss mindestens 1 mm Material stehen bleiben.",
      });
    });
  }

  if (!outlineSection || outlineSection.isEmpty() || issues.some((i) => i.severity === "blocker")) {
    if (outlineSection) outlineSection.delete();
    return makeFailureResult({ svgImportReports, qrChecks, resolvedTextBlocks });
  }

  if (req.qualityProfile === "preview") {
    designOutline = roundLoops(outlineSection);
  }

  // 2. Build all 2D content CrossSections (textBlocks, logoBlocks, qrBlocks, border)
  let contentSections: any[] = [];
  const shapeSections: Array<{ section: any; path: string }> = [];
  // Cuts a shape or text out of everything placed before it
  const knockOut = (section: any) => {
    if (contentSections.length > 0) contentSections = [wasm.CrossSection.union(contentSections).subtract(section)];
    // What has been cut away cannot lie on a QR code or a hole any more
    for (const shape of shapeSections) shape.section = shape.section.subtract(section);
  };
  const qrRects: Array<{ id: string; frame: { xMm: number; yMm: number; widthMm: number; heightMm: number }; path: string }> = [];
  const nonQrRects: Array<{ frame: { xMm: number; yMm: number; widthMm: number; heightMm: number }; path: string }> = [];

  // First all outlines, then one look at how often they cross, and only then the sections made of them
  const pieces: Array<{ loops: Array<Array<[number, number]>>; nonZero?: boolean; knockout?: boolean; shapePath?: string }> = [];
  for (const [i, sb] of (p.shapeBlocks ?? []).entries()) {
    const loops = placeInFrame(sb.loops.map((points) => drawingOutline({ points, smooth: sb.smooth })), sb.frame);
    noteDesignItem(sb.id, sb.frame, loops);
    pieces.push({ loops, nonZero: loops.length === 1, knockout: sb.knockout, shapePath: `/parameters/shapeBlocks/${i}/frame` });
  }

  for (let i = 0; i < p.textBlocks.length; i++) {
    const tb = p.textBlocks[i]!;
    nonQrRects.push({ frame: tb.frame, path: `/parameters/textBlocks/${i}/frame` });
    if (tb.text.trim().length === 0) {
      issues.push({
        code: "LABEL.TEXT_EMPTY",
        severity: "blocker",
        fieldPaths: [`/parameters/textBlocks/${i}/text`],
        messageKey: "errors.label.textEmpty",
        suggestedAction: "Ein Textblock darf nicht vollständig leer sein.",
      });
      continue;
    }
    const shaped = shapeTextBlockToPolygons({
      ...tb,
      fieldPathPrefix: `/parameters/textBlocks/${i}`,
      curveSteps,
    });
    issues.push(...shaped.issues);
    resolvedTextBlocks.push({
      id: tb.id,
      resolvedFontSizeMm: shaped.resolvedFontSizeMm,
      visibleSizeMm: shaped.visibleSizeMm,
      fontAssetId: tb.fontAssetId,
      fontVersion: shaped.fontMeta?.version ?? null,
    });
    noteDesignItem(tb.id, tb.frame, shaped.polygons);
    if (shaped.polygons.length > 0) pieces.push({ loops: shaped.polygons, knockout: tb.knockout });
  }

  for (let i = 0; i < p.logoBlocks.length; i++) {
    const lb = p.logoBlocks[i]!;
    nonQrRects.push({ frame: lb.frame, path: `/parameters/logoBlocks/${i}/frame` });
    if (!resolveSvgAsset) {
      issues.push({
        code: "LABEL.SVG_RESOLVER_UNAVAILABLE",
        severity: "blocker",
        fieldPaths: [`/parameters/logoBlocks/${i}/assetId`],
        messageKey: "errors.label.svgResolverUnavailable",
      });
      continue;
    }
    const resolved = resolveSvgAsset(lb.assetId, req.actorUserId);
    if (!resolved.ok) {
      issues.push({
        code: resolved.code,
        severity: "blocker",
        fieldPaths: [`/parameters/logoBlocks/${i}/assetId`],
        messageKey: "errors.label.svgAssetAccess",
        messageParams: { detail: resolved.message },
        suggestedAction: resolved.message,
      });
      continue;
    }
    const rep = parseSafeSvgGeometry(resolved.svgText, `/parameters/logoBlocks/${i}/assetId`);
    const { polygons: _p, ...reportMeta } = rep;
    svgImportReports.push({ target: `logo:${lb.id}`, assetId: lb.assetId, report: reportMeta });
    issues.push(...rep.issues);
    if (rep.ok && rep.bounds.width > 0 && rep.bounds.height > 0) {
      const scale = Math.min(lb.frame.widthMm / rep.bounds.width, lb.frame.heightMm / rep.bounds.height);
      const rad = (lb.frame.rotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const placed = rep.polygons.map((poly) =>
        poly.map(([x, y]): [number, number] => {
          const sx = x * scale;
          const sy = y * scale;
          return [sx * cos - sy * sin + lb.frame.xMm, sx * sin + sy * cos + lb.frame.yMm];
        })
      );
      noteDesignItem(lb.id, lb.frame, placed);
      pieces.push({ loops: placed, nonZero: rep.fillRule === "nonzero" });
    }
  }

  for (let i = 0; i < p.qrBlocks.length; i++) {
    const qb = p.qrBlocks[i]!;
    qrRects.push({ id: qb.id, frame: qb.frame, path: `/parameters/qrBlocks/${i}/frame` });
    // Raised and inlaid codes show the marking colour on the base colour; engraved and cut codes read by depth/shadow
    const qrColors =
      p.marking.mode === "raised" || p.marking.mode === "flush_inlay"
        ? { moduleHex: mats.markingHex, backgroundHex: mats.baseHex }
        : undefined;
    const qrRes = buildAndVerifyQrGeometry({
      ...qb,
      nozzleMm: 0.4,
      fieldPathPrefix: `/parameters/qrBlocks/${i}`,
      ...(qrColors ? { colors: qrColors } : {}),
    });
    issues.push(...qrRes.issues);
    qrChecks.push({
      id: qb.id,
      moduleCountN: qrRes.moduleCountN,
      quietZoneModules: qrRes.quietZoneModules,
      moduleWidthMm: qrRes.moduleWidthMm,
      digitalDecodePassed: qrRes.digitalDecodePassed,
      decodedPayload: qrRes.decodedPayload,
    });
    noteDesignItem(qb.id, qb.frame, qrRes.polygons);
    if (qrRes.polygons.length > 0) pieces.push({ loops: qrRes.polygons });
  }

  if (outlinesTooTangled(pieces.flatMap((piece) => piece.loops))) {
    issues.push({
      code: "LABEL.SHAPES_TOO_INTRICATE",
      severity: "blocker",
      fieldPaths: [p.shapeBlocks?.length ? "/parameters/shapeBlocks" : "/parameters/textBlocks"],
      messageKey: "Formen, Texte und Logos auf dem Schild haben zusammen zu viele Ecken oder Überschneidungen.",
      suggestedAction: "Lösche einige Teile, kürze lange Texte oder verwende einfachere Formen.",
    });
    outlineSection.delete();
    return makeFailureResult({ svgImportReports, qrChecks, resolvedTextBlocks });
  }
  for (const { loops, nonZero, knockout, shapePath } of pieces) {
    const section = nonZero ? wasm.CrossSection.nonZero(loops) : wasm.CrossSection.evenOdd(loops);
    if (section.isEmpty()) continue;
    if (knockout) knockOut(section);
    else {
      contentSections.push(section);
      if (shapePath) shapeSections.push({ section, path: shapePath });
    }
  }

  // Shapes are checked by their real outline: a frame around a QR code or a screw hole is fine, a shape on top is not
  const touches = (shape: any, keepOut: any) => shape.intersect(keepOut).area() > 0.02;
  const mountHoles = p.mounting.kind === "screw" || p.mounting.kind === "hanging" ? p.mounting.holes : [];
  for (const { section, path } of shapeSections) {
    for (const q of qrRects) {
      if (!touches(section, wasm.CrossSection.evenOdd([makeRectPoly(q.frame.xMm, q.frame.yMm, q.frame.widthMm, q.frame.heightMm)]))) continue;
      issues.push({
        code: "LABEL.QR_QUIET_ZONE_VIOLATION",
        severity: "blocker",
        fieldPaths: [q.path, path],
        messageKey: "errors.label.qrQuietZoneViolation",
        suggestedAction: "Ein anderes Element überschneidet die 4-Modul-Ruhezone des QR-Codes.",
      });
    }
    mountHoles.forEach((h, i) => {
      const sinkMm = "countersink" in h ? ((h as ScrewHole).countersink?.diameterMm ?? 0) : 0;
      const radius = Math.max(h.diameterMm, sinkMm) / 2 + 0.8;
      if (!touches(section, wasm.CrossSection.circle(radius, 32).translate([h.xMm, h.yMm]))) return;
      issues.push({
        code: "LABEL.MOUNT_CONTENT_COLLISION",
        severity: "blocker",
        fieldPaths: [`/parameters/mounting/holes/${i}`, path],
        messageKey: "errors.label.mountContentCollision",
        suggestedAction: "Eine Form liegt auf einem Loch. Verschiebe sie oder mach sie kleiner.",
      });
    });
  }

  // Check QR quiet zone collisions against text/logo blocks & other QR blocks (Abnahme #14)
  for (let i = 0; i < qrRects.length; i++) {
    const q = qrRects[i]!;
    const qMinX = q.frame.xMm - q.frame.widthMm / 2;
    const qMaxX = q.frame.xMm + q.frame.widthMm / 2;
    const qMinY = q.frame.yMm - q.frame.heightMm / 2;
    const qMaxY = q.frame.yMm + q.frame.heightMm / 2;

    for (const other of nonQrRects) {
      const oMinX = other.frame.xMm - other.frame.widthMm / 2;
      const oMaxX = other.frame.xMm + other.frame.widthMm / 2;
      const oMinY = other.frame.yMm - other.frame.heightMm / 2;
      const oMaxY = other.frame.yMm + other.frame.heightMm / 2;
      if (qMinX < oMaxX && qMaxX > oMinX && qMinY < oMaxY && qMaxY > oMinY) {
        issues.push({
          code: "LABEL.QR_QUIET_ZONE_VIOLATION",
          severity: "blocker",
          fieldPaths: [q.path, other.path],
          messageKey: "errors.label.qrQuietZoneViolation",
          suggestedAction: "Ein anderes Element überschneidet die 4-Modul-Ruhezone des QR-Codes.",
        });
      }
    }
    // Check QR frame fits inside outline
    if (
      qMinX < -p.size.widthMm / 2 + 0.1 ||
      qMaxX > p.size.widthMm / 2 - 0.1 ||
      qMinY < -p.size.heightMm / 2 + 0.1 ||
      qMaxY > p.size.heightMm / 2 - 0.1
    ) {
      issues.push({
        code: "LABEL.QR_QUIET_ZONE_VIOLATION",
        severity: "blocker",
        fieldPaths: [q.path, "/parameters/size"],
        messageKey: "errors.label.qrQuietZoneOutOfBounds",
        suggestedAction: "Die QR-Ruhezone ragt über den Schildrand hinaus.",
      });
    }
  }

  let borderSection: any = null;
  // Optional border ring (never allowed for stencil, already validated)
  if (p.layout.border) {
    const inner1 = outlineSection.offset(-p.layout.border.insetMm, "Round", 2.0, 24);
    const inner2 = outlineSection.offset(-(p.layout.border.insetMm + p.layout.border.widthMm), "Round", 2.0, 24);
    const borderSec = inner1.subtract(inner2);
    inner1.delete();
    inner2.delete();
    if (!borderSec.isEmpty()) {
      if (req.qualityProfile === "preview") designBorder = roundLoops(borderSec);
      contentSections.push(borderSec);
      borderSection = borderSec.translate([0, 0]);
    } else {
      borderSec.delete();
    }
  }

  let contentSection: any = null;
  if (contentSections.length === 1) {
    contentSection = contentSections[0]!;
  } else if (contentSections.length > 1) {
    contentSection = wasm.CrossSection.union(contentSections);
    for (const s of contentSections) s.delete();
  }

  // Verify content does not spill outside the outline
  if (contentSection && !contentSection.isEmpty()) {
    const spilled = contentSection.subtract(outlineSection);
    const spillArea = spilled.area();
    spilled.delete();
    if (spillArea > 0.08) {
      issues.push({
        code: "LABEL.CONTENT_OUTSIDE_OUTLINE",
        severity: "blocker",
        fieldPaths: ["/parameters/size", "/parameters/textBlocks"],
        messageKey: "errors.label.contentOutsideOutline",
        messageParams: { spillAreaMm2: Number(spillArea.toFixed(2)) },
        suggestedAction: "Der Inhalt ragt über den Rand des Schilds hinaus. Vergrößere das Schild oder verkleinere den Inhalt.",
      });
    }
  }

  // What the holder rim or the slot of the stand covers must stay free: raised parts would not even fit in there
  const { widthMm: signW, heightMm: signH } = p.size;
  const covered =
    p.mounting.kind === "insert_holder"
      ? wasm.CrossSection.evenOdd([makeRectPoly(0, 0, signW, signH)]).subtract(
          wasm.CrossSection.evenOdd([makeRectPoly(0, p.mounting.railOverlapMm, signW - 2 * p.mounting.railOverlapMm, signH)])
        )
      : p.mounting.kind === "stand"
        ? wasm.CrossSection.evenOdd([makeRectPoly(0, (p.mounting.slotDepthMm - signH) / 2, standWidthMm(signW), p.mounting.slotDepthMm)])
        : null;
  if (covered && contentSection && contentSection.intersect(covered).area() > 0.05) {
    const border = Boolean(borderSection && borderSection.intersect(covered).area() > 0.05);
    const what = border ? "Der Rahmen" : "Ein Teil der Beschriftung";
    const where = p.mounting.kind === "stand" ? "im Schlitz des Standfußes" : "unter dem Rand des Halters";
    const raised = p.marking.mode === "raised";
    const advice = `${border ? "Schalte den Rahmen aus oder setze ihn" : "Setze den Inhalt"} weiter nach innen${p.mounting.kind === "stand" ? " oder verringere die Einstecktiefe" : ""}.`;
    issues.push({
      code: raised ? "LABEL.MOUNT_CONTENT_COLLISION" : "LABEL.MOUNT_CONTENT_HIDDEN",
      severity: raised ? "blocker" : "warning",
      fieldPaths: [border ? "/parameters/layout/border" : "/parameters/textBlocks", "/parameters/mounting"],
      messageKey: raised
        ? `${what} steht vor und liegt ${where}. So passt das Schild nicht hinein. ${advice}`
        : `${what} liegt ${where} und ist dort nicht zu sehen. ${advice}`,
    });
  }

  if (issues.some((i) => i.severity === "blocker")) {
    outlineSection.delete();
    if (contentSection) contentSection.delete();
    return makeFailureResult({ svgImportReports, qrChecks, resolvedTextBlocks });
  }

  const outlinePolysForSvg = outlineSection.toPolygons() as Array<Array<[number, number]>>;
  const contentPolysForSvg = contentSection ? (contentSection.toPolygons() as Array<Array<[number, number]>>) : [];
  const holeCirclesForSvg: Array<{ x: number; y: number; r: number; dashed?: boolean }> = [];

  const parts: GeometryPart[] = [];
  let stencilAutoBridgeCount = 0;

  // Helper to apply holes / countersinks / magnet pockets to the plate solid
  const applyPlateMountingFeatures = (plateSolid: any): any => {
    let cur = plateSolid;
    const subtractSolid = (cutter: any) => {
      const next = cur.subtract(cutter);
      cur.delete();
      cutter.delete();
      cur = next;
    };

    if (p.mounting.kind === "screw") {
      for (const h of p.mounting.holes) {
        holeCirclesForSvg.push({ x: h.xMm, y: h.yMm, r: h.diameterMm / 2 });
        const cyl = wasm.Manifold.cylinder(p.size.thicknessMm + 1.2, h.diameterMm / 2, h.diameterMm / 2, segs, false).translate([
          h.xMm,
          h.yMm,
          -0.6,
        ]);
        subtractSolid(cyl);

        if (h.countersink) {
          holeCirclesForSvg.push({ x: h.xMm, y: h.yMm, r: h.countersink.diameterMm / 2, dashed: true });
          const csDepth = computeCountersinkDepthMm(h.diameterMm, h.countersink.diameterMm, h.countersink.angleDeg);
          const halfRad = ((h.countersink.angleDeg / 2) * Math.PI) / 180;
          const extraTop = 0.05;
          const topR = h.countersink.diameterMm / 2 + extraTop * Math.tan(halfRad);
          // Countersink starts strictly at plate top surface Z = size.thicknessMm (independent of raised relief — Abnahme #27!)
          const cone = wasm.Manifold.cylinder(csDepth + extraTop, h.diameterMm / 2, topR, segs, false).translate([
            h.xMm,
            h.yMm,
            p.size.thicknessMm - csDepth,
          ]);
          subtractSolid(cone);
        }
      }
    } else if (p.mounting.kind === "hanging") {
      for (const h of p.mounting.holes) {
        holeCirclesForSvg.push({ x: h.xMm, y: h.yMm, r: h.diameterMm / 2 });
        const cyl = wasm.Manifold.cylinder(p.size.thicknessMm + 1.2, h.diameterMm / 2, h.diameterMm / 2, segs, false).translate([
          h.xMm,
          h.yMm,
          -0.6,
        ]);
        subtractSolid(cyl);
      }
    } else if (p.mounting.kind === "magnet") {
      for (const pocket of p.mounting.pockets) {
        holeCirclesForSvg.push({ x: pocket.xMm, y: pocket.yMm, r: pocket.diameterMm / 2, dashed: true });
        // Rear pocket opens strictly to back face Z = 0
        const cyl = wasm.Manifold.cylinder(pocket.depthMm + 0.1, pocket.diameterMm / 2, pocket.diameterMm / 2, segs, false).translate([
          pocket.xMm,
          pocket.yMm,
          -0.1,
        ]);
        subtractSolid(cyl);
      }
    }
    return cur;
  };

  // 3. Build 3D plate & marking parts according to marking.mode
  if (p.marking.mode === "through_cut") {
    // Stencil mode: subtract content through full thickness, verify island connectivity & bridges (Abnahme #12!)
    let stencilSec = contentSection ? outlineSection.subtract(contentSection) : wasm.CrossSection.evenOdd(outlinePolysForSvg);
    const bridgePolys: Array<Array<[number, number]>> = [];

    if (p.stencil) {
      // Manual bridges
      for (const mb of p.stencil.manualBridges) {
        const bar = makeOrientedBarPoly(mb.from.xMm, mb.from.yMm, mb.to.xMm, mb.to.yMm, mb.widthMm);
        if (bar) bridgePolys.push(bar);
      }

      // Automatic bridges for enclosed counter islands (e.g. A, B, O)
      if (p.stencil.automaticBridges) {
        const comps = stencilSec.decompose();
        if (comps.length > 1) {
          let maxArea = -1;
          let outerIdx = 0;
          for (let ci = 0; ci < comps.length; ci++) {
            const a = comps[ci]!.area();
            if (a > maxArea) {
              maxArea = a;
              outerIdx = ci;
            }
          }
          const outerBounds = sectionBounds(outlineSection);
          for (let ci = 0; ci < comps.length; ci++) {
            if (ci === outerIdx) continue;
            const b = sectionBounds(comps[ci]!);
            const cx = (b.minX + b.maxX) / 2;
            const spanHalfH = Math.max(b.maxY - b.minY, 4) * 1.35 + 3.0;
            const yBot = Math.max(outerBounds.minY + 0.5, b.minY - spanHalfH);
            const yTop = Math.min(outerBounds.maxY - 0.5, b.maxY + spanHalfH);
            bridgePolys.push(makeRectPoly(cx, (yBot + yTop) / 2, p.stencil.bridgeWidthMm, yTop - yBot));
            stencilAutoBridgeCount++;
          }
        }
        for (const c of comps) c.delete();
      }
    }

    if (bridgePolys.length > 0) {
      // Each bar on its own: under even-odd two crossing bars cancel each other out (digit 8, letter B)
      const bridgesSec = wasm.CrossSection.union(bridgePolys.map((bar) => wasm.CrossSection.evenOdd([bar])));
      const clippedBridges = bridgesSec.intersect(outlineSection);
      bridgesSec.delete();
      const bridged = stencilSec.add(clippedBridges);
      clippedBridges.delete();
      stencilSec.delete();
      stencilSec = bridged;
    }

    const finalComps = stencilSec.decompose();
    const finalCompCount = finalComps.length;
    for (const c of finalComps) c.delete();

    if (finalCompCount !== 1) {
      stencilSec.delete();
      outlineSection.delete();
      if (contentSection) contentSection.delete();
      issues.push({
        code: "LABEL.STENCIL_ISLAND_UNCONNECTED",
        severity: "blocker",
        fieldPaths: ["/parameters/stencil/automaticBridges", "/parameters/stencil/manualBridges", "/parameters/textBlocks"],
        messageKey: "errors.label.stencilIslandUnconnected",
        messageParams: { disconnectedComponents: finalCompCount - 1 },
        suggestedAction: "Aus der Schablone würden Teile herausfallen, zum Beispiel das Innere von A, B oder O. Schalte die automatischen Stege ein oder setze eigene Stege.",
      });
      return makeFailureResult({ svgImportReports, qrChecks, resolvedTextBlocks, stencilDisconnectedIslands: finalCompCount - 1 });
    }

    let stencilSolid = wasm.Manifold.extrude(stencilSec, p.size.thicknessMm);
    stencilSec.delete();
    stencilSolid = applyPlateMountingFeatures(stencilSolid);
    const ext = extractSolidFromManifold(stencilSolid);
    stencilSolid.delete();
    parts.push(buildGeometryPart("stencil_plate", "parts.label.stencilPlate", "body", ext, mats.baseHex, ["mat-base"]));
  } else if (p.marking.mode === "raised") {
    let plateSolid = wasm.Manifold.extrude(outlineSection, p.size.thicknessMm);
    plateSolid = applyPlateMountingFeatures(plateSolid);
    const plateExt = extractSolidFromManifold(plateSolid);
    plateSolid.delete();
    parts.push(buildGeometryPart("plate", "parts.label.plate", "body", plateExt, mats.baseHex, ["mat-base"]));

    if (contentSection && !contentSection.isEmpty()) {
      const markingSolid = wasm.Manifold.extrude(contentSection, p.marking.heightMm).translate([0, 0, p.size.thicknessMm]);
      const markExt = extractSolidFromManifold(markingSolid);
      markingSolid.delete();
      parts.push(buildGeometryPart("marking", "parts.label.marking", "insert", markExt, mats.markingHex, ["mat-marking"]));
    }
  } else if (p.marking.mode === "engraved") {
    let plateSolid = wasm.Manifold.extrude(outlineSection, p.size.thicknessMm);
    if (contentSection && !contentSection.isEmpty()) {
      const cutter = wasm.Manifold.extrude(contentSection, p.marking.depthMm + 0.15).translate([
        0,
        0,
        p.size.thicknessMm - p.marking.depthMm,
      ]);
      const next = plateSolid.subtract(cutter);
      plateSolid.delete();
      cutter.delete();
      plateSolid = next;
    }
    plateSolid = applyPlateMountingFeatures(plateSolid);
    const plateExt = extractSolidFromManifold(plateSolid);
    plateSolid.delete();
    parts.push(buildGeometryPart("plate", "parts.label.plate", "body", plateExt, mats.baseHex, ["mat-base"]));
  } else if (p.marking.mode === "flush_inlay") {
    let plateSolid = wasm.Manifold.extrude(outlineSection, p.size.thicknessMm);
    if (contentSection && !contentSection.isEmpty()) {
      // Check component survival under geometric normal offset (Abnahme #6 & #9!)
      const beforeComps = contentSection.decompose();
      const beforeCount = beforeComps.length;
      for (const c of beforeComps) c.delete();

      const inlaySec =
        p.marking.clearanceNormalMm > 0
          ? contentSection.offset(-p.marking.clearanceNormalMm, "Round", 2.0, 24)
          : contentSection;

      const afterComps = inlaySec.decompose();
      const afterCount = afterComps.length;
      for (const c of afterComps) c.delete();

      if (inlaySec.isEmpty() || afterCount < beforeCount) {
        if (inlaySec !== contentSection) inlaySec.delete();
        plateSolid.delete();
        outlineSection.delete();
        contentSection.delete();
        issues.push({
          code: "LABEL.INLAY_COMPONENT_LOST",
          severity: "blocker",
          fieldPaths: ["/parameters/marking/clearanceNormalMm", "/parameters/textBlocks"],
          messageKey: "errors.label.inlayComponentLost",
          messageParams: { clearanceNormalMm: p.marking.clearanceNormalMm, beforeCount, afterCount },
          suggestedAction: "Das Konturspiel lässt feine Schrift-/Logo-Elemente der Einlage verschwinden. Spiel verringern oder Schrift vergrößern.",
        });
        return makeFailureResult({ svgImportReports, qrChecks, resolvedTextBlocks });
      }

      // Cut full pocket from plate
      const pocketCutter = wasm.Manifold.extrude(contentSection, p.marking.depthMm + 0.15).translate([
        0,
        0,
        p.size.thicknessMm - p.marking.depthMm,
      ]);
      const nextPlate = plateSolid.subtract(pocketCutter);
      plateSolid.delete();
      pocketCutter.delete();
      plateSolid = nextPlate;

      // Extrude flush inlay (Z = thicknessMm - depthMm .. thicknessMm)
      const inlaySolid = wasm.Manifold.extrude(inlaySec, p.marking.depthMm).translate([0, 0, p.size.thicknessMm - p.marking.depthMm]);
      if (inlaySec !== contentSection) inlaySec.delete();
      const inlayExt = extractSolidFromManifold(inlaySolid);
      inlaySolid.delete();
      parts.push(buildGeometryPart("inlay", "parts.label.inlay", "insert", inlayExt, mats.markingHex, ["mat-marking"]));
    }
    plateSolid = applyPlateMountingFeatures(plateSolid);
    const plateExt = extractSolidFromManifold(plateSolid);
    plateSolid.delete();
    parts.unshift(buildGeometryPart("plate", "parts.label.plate", "body", plateExt, mats.baseHex, ["mat-base"]));
  }

  outlineSection.delete();
  if (contentSection) contentSection.delete();

  // 4. Build accessory parts (insert_holder or stand) cleanly placed on Z = 0 beside the plate (Abnahme #10 & #27)
  if (p.mounting.kind === "insert_holder") {
    const { clearanceNormalMm, railOverlapMm, wallMm, backThicknessMm } = p.mounting;
    const cavityW = p.size.widthMm + 2 * clearanceNormalMm;
    const cavityH = p.size.heightMm + clearanceNormalMm;
    const cavityZ = p.size.thicknessMm + 2 * clearanceNormalMm;
    const frontLipZ = wallMm;
    const outerW = cavityW + 2 * wallMm;
    const outerH = cavityH + wallMm;
    const outerZ = backThicknessMm + cavityZ + frontLipZ;
    const yShift = -(p.size.heightMm / 2 + outerH / 2 + 12);

    let holder = wasm.Manifold.cube([outerW, outerH, outerZ], true).translate([0, yShift, outerZ / 2]);
    // Open top (+Y) slide-in cavity for sign plate
    const cavity = wasm.Manifold.cube([cavityW, cavityH + 2, cavityZ], true).translate([
      0,
      yShift + wallMm / 2 + 1,
      backThicknessMm + cavityZ / 2,
    ]);
    let next = holder.subtract(cavity);
    holder.delete();
    cavity.delete();
    holder = next;

    // Front viewing opening leaving railOverlapMm lips on left, right, and bottom
    const winW = Math.max(4, p.size.widthMm - 2 * railOverlapMm);
    const winH = Math.max(4, p.size.heightMm - railOverlapMm + 4);
    const windowCut = wasm.Manifold.cube([winW, winH, frontLipZ + 1.0], true).translate([
      0,
      yShift + (wallMm + railOverlapMm) / 2 + 1.5,
      backThicknessMm + cavityZ + frontLipZ / 2,
    ]);
    next = holder.subtract(windowCut);
    holder.delete();
    windowCut.delete();
    holder = next;

    const holderExt = extractSolidFromManifold(holder);
    holder.delete();
    parts.push(buildGeometryPart("holder", "parts.label.insertHolder", "body", holderExt, mats.holderHex, ["mat-holder"]));
  } else if (p.mounting.kind === "stand") {
    const { angleDeg, baseDepthMm, baseThicknessMm, slotDepthMm, clearanceNormalMm, wallMm } = p.mounting;
    const angleRad = (angleDeg * Math.PI) / 180;
    const tiltFromVerticalDeg = 90 - angleDeg; // 0° at vertical 90°, +15° leaning back at 75°
    const standWidth = standWidthMm(p.size.widthMm);
    const slotThickness = p.size.thicknessMm + 2 * clearanceNormalMm;
    const verticalSlotRise = slotDepthMm * Math.sin(angleRad);
    const horizontalSlotProj = slotDepthMm * Math.cos(angleRad);
    const blockHeight = baseThicknessMm + verticalSlotRise;
    const ribDepth = Math.min(baseDepthMm, Math.max(slotThickness + 2 * wallMm, horizontalSlotProj + slotThickness / Math.max(0.25, Math.sin(angleRad)) + 2 * wallMm));
    const yShift = -(p.size.heightMm / 2 + baseDepthMm / 2 + 12);

    const baseSlab = wasm.Manifold.cube([standWidth, baseDepthMm, baseThicknessMm], true).translate([
      0,
      yShift,
      baseThicknessMm / 2,
    ]);
    const supportBlock = wasm.Manifold.cube([standWidth, ribDepth, blockHeight], true).translate([
      0,
      yShift,
      blockHeight / 2,
    ]);
    let standSolid = baseSlab.add(supportBlock);
    baseSlab.delete();
    supportBlock.delete();

    // Tilted slot cutter: local Z axis is the insertion axis; bottom of cutter at local Z = 0 sits at Z_stop = baseThicknessMm
    // so distance along the tilted insertion axis from entry plane Z = blockHeight to Z_stop is EXACTLY slotDepthMm (Abnahme #27!).
    const cutterLen = slotDepthMm + 16;
    const slotCutter = wasm.Manifold.cube([standWidth + 2, slotThickness, cutterLen], true)
      .translate([0, 0, cutterLen / 2])
      .rotate([-tiltFromVerticalDeg, 0, 0])
      .translate([0, yShift - horizontalSlotProj / 2, baseThicknessMm]);

    const finalStand = standSolid.subtract(slotCutter);
    standSolid.delete();
    slotCutter.delete();

    const standExt = extractSolidFromManifold(finalStand);
    finalStand.delete();
    parts.push(buildGeometryPart("stand", "parts.label.deskStand", "body", standExt, mats.holderHex, ["mat-holder"]));
  }

  // 5. Final manifold & bounds verification
  issues.push(...validateGeometryParts(parts, { holder: 1, stand: 1 }, req), ...largestPartVolumeHint(parts));

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const part of parts) {
    minX = Math.min(minX, part.boundsMm.min[0]);
    minY = Math.min(minY, part.boundsMm.min[1]);
    minZ = Math.min(minZ, part.boundsMm.min[2]);
    maxX = Math.max(maxX, part.boundsMm.max[0]);
    maxY = Math.max(maxY, part.boundsMm.max[1]);
    maxZ = Math.max(maxZ, part.boundsMm.max[2]);
  }
  const dims: [number, number, number] = Number.isFinite(minX)
    ? [Number((maxX - minX).toFixed(3)), Number((maxY - minY).toFixed(3)), Number((maxZ - minZ).toFixed(3))]
    : [0, 0, 0];

  const hasBlockers = issues.some((i) => i.severity === "blocker");
  const svgTopView = buildFrontViewSvg(p, outlinePolysForSvg, contentPolysForSvg, holeCirclesForSvg, mats.baseHex, mats.markingHex);

  return {
    requestId: req.requestId,
    revisionId: req.revisionId,
    workingCopyToken: req.workingCopyToken,
    inputDigest: req.inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts: hasBlockers ? [] : parts,
    dimensionsMm: hasBlockers ? [0, 0, 0] : dims,
    issues,
    checks: {
      schema: {
        area: "schema",
        status: "passed",
        verifier: "ajv-2020-12",
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
      },
      geometry: {
        area: "geometry",
        status: hasBlockers ? "failed" : "passed",
        verifier: "labels-geometry-engine",
        toolVersion: GEOMETRY_ENGINE_VERSION,
        inputDigest: req.inputDigest,
        verifiedAt: new Date().toISOString(),
        notes: qrChecks.length
          ? `Digitaler QR-Rücklesetest: ${qrChecks.every((q) => q.digitalDecodePassed) ? "bestanden" : "fehlgeschlagen"} (kein physischer Druckscan)`
          : undefined,
      },
      slicer: { area: "slicer", status: "not_run" },
      physical_print: { area: "physical_print", status: "not_run" },
    },
    svgTopView,
    metadata: {
      svgImportReports,
      qrChecks,
      resolvedTextBlocks,
      stencilAutoBridgeCount,
      ...(designItems.length > 0 ? { designItems } : {}),
      ...(designOutline ? { designOutline } : {}),
      ...(designBorder ? { designBorder } : {}),
    },
    durationMs: Math.round(performance.now() - start),
  };
}
