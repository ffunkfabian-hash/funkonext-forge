/** Weekly pill boxes with sliding lids and a tablet splitter for a common utility-knife blade. */
import type { GeometryPart, StructuredIssue } from "@funkonext/contracts";
import { getPrinterProfile, mmText } from "@funkonext/contracts";
import { buildGeometryPart, buildTextContoursMm, extractSolidFromManifold } from "@funkonext/geometry";
import type { OrganizerParameters } from "./organizer-systems.js";
import { layoutPlate } from "./tabletop-games.js";

type Pt = [number, number];
export type PillTime = "none" | "morning" | "noon" | "evening" | "night";
export const PILL_TIMES: readonly PillTime[] = ["none", "morning", "noon", "evening", "night"];
export const DEFAULT_PILL_DAYS = "Mo, Di, Mi, Do, Fr, Sa, So";

/** Usual times for one to four compartments per day. */
export function defaultPillTimes(rows: number): PillTime[] {
  if (rows <= 1) return ["none"];
  if (rows === 2) return ["morning", "evening"];
  return rows === 3 ? ["morning", "noon", "evening"] : ["morning", "noon", "evening", "night"];
}

export interface PillCareResult {
  parts: GeometryPart[];
  expected: Record<string, number>;
  minWallMm: number;
  metadata: Record<string, unknown>;
}

function roundedRect(CrossSection: any, w: number, d: number, r: number): any {
  const cr = Math.min(r, w / 2 - 0.05, d / 2 - 0.05);
  return CrossSection.square([w - 2 * cr, d - 2 * cr], true).offset(cr, "Round", 2, 40);
}

/** Symbol of a time of day inside a square of side 2 around the origin. */
function timeSymbol(CrossSection: any, time: PillTime): any | null {
  const box = (x0: number, y0: number, x1: number, y1: number) => CrossSection.square([x1 - x0, y1 - y0], false).translate([x0, y0]);
  const ray = (deg: number, from: number, to: number) => box(from, -0.085, to, 0.085).rotate(deg);
  switch (time) {
    case "morning": {
      // Sun above the horizon with rays, arrow pointing up
      const disc = CrossSection.circle(0.46, 40).intersect(box(-1, 0, 1, 1));
      const rays = [0, 45, 90, 135, 180].map((a) => ray(a === 0 ? 9 : a === 180 ? 171 : a, 0.62, 0.98));
      const arrow = CrossSection.evenOdd([[[-0.34, -0.92], [0.34, -0.92], [0, -0.5]] as Pt[]]);
      return CrossSection.union([disc, ...rays, box(-1, -0.28, 1, -0.1), arrow]);
    }
    case "noon":
      return CrossSection.union([CrossSection.circle(0.46, 40), ...Array.from({ length: 8 }, (_, i) => ray(i * 45, 0.62, 1))]);
    case "evening": {
      // Sun without rays sinking into the sea
      const disc = CrossSection.circle(0.62, 48).intersect(box(-1, 0.1, 1, 1));
      return CrossSection.union([disc.translate([0, 0.05]), box(-1, -0.14, 1, 0.04), box(-0.7, -0.5, 0.7, -0.32), box(-0.4, -0.86, 0.4, -0.68)]);
    }
    case "night":
      return CrossSection.circle(0.88, 56).subtract(CrossSection.circle(0.78, 56).translate([0.46, 0.26]));
    default:
      return null;
  }
}

function fittedText(CrossSection: any, text: string, maxW: number, maxH: number, issues: StructuredIssue[], field: string): any | null {
  const t = buildTextContoursMm(text, 10, { fieldPath: `/parameters/${field}`, curveSteps: 5 });
  for (const issue of t.issues) if (!issues.some((i) => i.code === issue.code)) issues.push(issue);
  if (t.polygons.length === 0) return null;
  const { minX, maxX, minY, maxY } = t.boundsMm;
  const s = Math.min(maxW / (maxX - minX), maxH / (maxY - minY));
  if ((maxY - minY) * s < 2.4 && !issues.some((i) => i.code === "ORG.TEXT_SMALL")) {
    issues.push({
      code: "ORG.TEXT_SMALL", severity: "warning", fieldPaths: [`/parameters/${field}`],
      messageKey: `„${text}“ ist für den Platz zu lang und wird nur sehr klein gedruckt.`, suggestedAction: "Kürzeren Text eingeben.",
    });
  }
  return CrossSection.evenOdd(t.polygons).translate([-(minX + maxX) / 2, -(minY + maxY) / 2]).scale([s, s]);
}

/** `count` labels from „Mo, Di, Mi“; missing ones stay empty. */
export function splitDayLabels(text: string, count: number): string[] {
  const labels = text.split(/[,;]+/).map((t) => t.trim().slice(0, 5));
  return Array.from({ length: count }, (_, i) => labels[i] ?? "");
}

const WALL = 1.6;
const OUTER = 2.2;
const FLOOR = 1.4;
const LID = 2.2;
/** The side walls lean over the lid by this much and hold it. */
const LIP = 1.2;

export function buildPillBox(wasm: any, p: OrganizerParameters, issues: StructuredIssue[]): PillCareResult {
  const { Manifold, CrossSection } = wasm;
  const cell = p.pillCellMm;
  const rows = p.pillRows;
  const fit = p.pillFitMm;
  // Front strip under the lid: grip and, with several compartments, the name of the day
  const strip = rows === 1 ? 4.4 : 11;
  const depth = strip + rows * cell + (rows - 1) * WALL + OUTER;
  const lidZ = FLOOR + p.pillDepthMm;
  const height = lidZ + LID;
  const channelEnd = depth - OUTER;
  const rowY = (k: number) => strip + cell / 2 + k * (cell + WALL);

  /** Outline in x/z, extruded along y from y0 to y1. */
  const alongY = (points: Pt[], y0: number, y1: number) =>
    CrossSection.evenOdd([points]).extrude(y1 - y0).transform([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, y1, 0, 1]);
  const trapezoid = (half: number, z0: number, z1: number, slope: number): Pt[] => [[-half, z0], [half, z0], [half - slope, z1], [-half + slope, z1]];
  const bump = (halfWidth: number, h: number, length: number, y: number, z: number) =>
    CrossSection.evenOdd([[[-halfWidth, 0], [halfWidth, 0], [halfWidth * 0.45, h], [-halfWidth * 0.45, h]] as Pt[]])
      .extrude(length).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, -length / 2, y, z, 1]);

  /** Box for `columns` days, centred in x, with the front edge at y = 0. */
  const buildBody = (columns: number) => {
    const width = columns * cell + (columns - 1) * WALL + 2 * OUTER;
    let body = roundedRect(CrossSection, width, depth, 3).extrude(height).translate([0, depth / 2, 0]);
    const cuts: any[] = [];
    const bumps: any[] = [];
    // The lid has to rise over the bump until its sides touch the leaning walls, which depends on the play
    const bumpHeight = Math.min(0.35, fit * (LID / LIP) * 0.95);
    for (let c = 0; c < columns; c++) {
      const x = (c - (columns - 1) / 2) * (cell + WALL);
      cuts.push(alongY(trapezoid(cell / 2, lidZ, height + 0.01, LIP), -1, channelEnd).translate([x, 0, 0]));
      bumps.push(bump(0.8, bumpHeight, cell * 0.5, 2.2, lidZ - 0.01).translate([x, 0, 0]));
      for (let k = 0; k < rows; k++) {
        // Sloped lower edges, so the last pill can be picked up with a fingertip
        const slope = Math.min(3.5, p.pillDepthMm * 0.35);
        cuts.push(
          Manifold.hull([
            roundedRect(CrossSection, cell - 2 * slope, cell - 2 * slope, 2).extrude(1).translate([0, 0, FLOOR]),
            roundedRect(CrossSection, cell, cell, 2.5).extrude(p.pillDepthMm - slope + 1).translate([0, 0, FLOOR + slope]),
          ]).translate([x, rowY(k), 0])
        );
      }
    }
    body = body.subtract(Manifold.union(cuts)).add(Manifold.union(bumps));
    return { solid: body, width };
  };

  const days = splitDayLabels(p.pillDayLabels, p.pillDays);
  const lidLength = channelEnd - 0.3;
  const lidWidth = cell - 2 * fit;
  const faceWidth = lidWidth - 2 * LIP;

  /** One lid, flat on the bed with the writing on top, centred in x, front edge at y = 0. */
  const buildLid = (day: string) => {
    let lid = alongY(trapezoid(lidWidth / 2, 0, LID, LIP), 0, lidLength);
    lid = lid.subtract(bump(1.15, 0.5, cell * 0.5 + 1.2, 2.2, -0.01));
    lid = lid.add(bump(1.1, 1.3, faceWidth * 0.8, 2.2, LID - 0.01));
    const marks: any[] = [];
    if (day) {
      const text = fittedText(CrossSection, day, faceWidth * 0.86, rows === 1 ? cell * 0.42 : 5, issues, "pillDayLabels");
      if (text) marks.push(text.translate([0, rows === 1 ? rowY(0) : 7.3]));
    }
    if (rows > 1) {
      for (let k = 0; k < rows; k++) {
        // The first time of the day is at the far end: pulling the lid forward opens it first
        const symbol = timeSymbol(CrossSection, p.pillTimes[rows - 1 - k] ?? "none");
        const size = Math.min(faceWidth * 0.4, 6);
        if (symbol) marks.push(symbol.scale([size, size]).translate([0, rowY(k)]));
      }
    }
    if (marks.length === 0) return { lid, mark: null };
    const ink = CrossSection.union(marks).extrude(1).translate([0, 0, LID - 0.6]).intersect(lid);
    return { lid: lid.subtract(ink), mark: ink };
  };
  const lids = days.map(buildLid);

  const bed = getPrinterProfile(p.printerProfileId).usableVolumeMm;
  const boxes: any[] = [];
  const lidSolids: any[] = [];
  const marks: any[] = [];
  const placeLid = (i: number, x: number, y: number) => {
    lidSolids.push(lids[i]!.lid.translate([x, y, 0]));
    if (lids[i]!.mark) marks.push(lids[i]!.mark.translate([x, y, 0]));
  };
  let plates = 1;
  let plate = 1;
  let contents = "Box und Deckel";

  if (p.pillLayout === "single") {
    const { solid, width } = buildBody(1);
    const { info, positions } = layoutPlate(2 * p.pillDays, [width, depth], [bed[0], bed[1]], p.pillPlate);
    ({ plates, plate } = info);
    contents = "Tagesboxen und Deckel";
    positions.forEach(([x, y], k) => {
      const index = info.firstIndex + k;
      if (index < p.pillDays) boxes.push(solid.translate([x, y - depth / 2, 0]));
      else placeLid(index - p.pillDays, x, y - depth / 2);
    });
  } else {
    const { solid } = buildBody(p.pillDays);
    const pitch = lidWidth + 2.5;
    const together = depth + 5 + lidLength <= bed[1] + 1e-6;
    plates = together ? 1 : 2;
    plate = Math.min(p.pillPlate, plates);
    if (!together) contents = plate === 1 ? "Box" : "Deckel";
    if (together || plate === 1) boxes.push(solid.translate([0, together ? 2.5 + (lidLength - depth) / 2 : -depth / 2, 0]));
    if (together || plate === 2) {
      const y = together ? -2.5 - lidLength + (lidLength - depth) / 2 : -lidLength / 2;
      for (let i = 0; i < p.pillDays; i++) placeLid(i, (i - (p.pillDays - 1) / 2) * pitch, y);
    }
  }

  const parts: GeometryPart[] = [];
  const expected: Record<string, number> = {};
  const add = (id: string, name: string, role: "body" | "insert", solids: any[], hex: string) => {
    if (solids.length === 0) return;
    if (role === "body") expected[id] = solids.length;
    parts.push(buildGeometryPart(id, name, role, extractSolidFromManifold(Manifold.union(solids)), hex, [id]));
  };
  add("organizer_body", p.pillLayout === "single" ? `Tagesboxen (${boxes.length} Stück)` : "Pillendose", "body", boxes, p.materials.bodyHex);
  add("organizer_lids", `Schiebedeckel (${lidSolids.length} Stück)`, "body", lidSolids, p.materials.bodyHex);
  add("organizer_label", "Tage und Tageszeiten", "insert", marks, p.materials.labelHex);

  if (plates > 1) {
    issues.push({
      code: "ORG.SEVERAL_PLATES", severity: "info", fieldPaths: ["/parameters/pillPlate"],
      messageKey: `Alles zusammen passt nicht auf dein Druckbett. Das hier ist Druckplatte ${plate} von ${plates} (${contents}).`,
      suggestedAction: "Unter „Druckplatte“ die nächste Platte wählen und ebenfalls herunterladen.",
    });
  }
  return {
    parts, expected, minWallMm: FLOOR,
    metadata: { pillPlate: { plates, plate, contents }, assembledMm: [p.pillLayout === "single" ? cell + 2 * OUTER : p.pillDays * (cell + WALL) - WALL + 2 * OUTER, depth, height].map((v) => Number(v.toFixed(1))) },
  };
}

/** Height of the cutting edge above the base plate when the cap is pressed down. */
const EDGE_Z = 8;
const SEAT_Z = EDGE_Z + 0.8;

/**
 * Cap with the blade inside, guided by the island that carries the tablet. The edge stays 8 mm behind the rim of the
 * cap, so it cannot be touched by accident.
 */
export function buildPillCutter(wasm: any, p: OrganizerParameters, issues: StructuredIssue[]): PillCareResult {
  const { Manifold, CrossSection } = wasm;
  const { bladeLengthMm: bl, bladeHeightMm: bh, bladeThicknessMm: bt } = p;
  const wall = 2.4;
  const roof = 2.4;
  const hold = 8;
  const ix = bl + 3;
  const iy = 31;
  const ox = ix + 2 * wall;
  const oy = iy + 2 * wall;
  const capH = roof + bh + EDGE_Z;
  const gap = 0.35;
  const cube = (w: number, d: number, h: number, z = 0) => Manifold.cube([w, d, h], true).translate([0, 0, z + h / 2]);

  // Cap, printed upside down: closed side on the bed, blade slot open at the top
  let cap = roundedRect(CrossSection, ox, oy, 5).extrude(capH).subtract(roundedRect(CrossSection, ix, iy, 2.6).extrude(capH).translate([0, 0, roof]));
  const rib = cube(ix + 1, 8, hold, roof);
  const boss = Manifold.cube([11, iy / 2 - 3 + 1, hold], false).translate([-5.5, 3, roof]);
  cap = cap.add(Manifold.union([rib, boss]));
  const slot = cube(bl + 1, bt + 0.2, hold + 1, roof);
  const screwZ = roof + hold / 2;
  const onY = (r: number, y0: number, y1: number) => Manifold.cylinder(y1 - y0, r, r, 32).rotate([-90, 0, 0]).translate([0, y0, screwZ]);
  // M3 × 16 cuts its thread into the 2.7 mm hole and presses on the blade
  const headFrom = bt / 2 + 0.1 + 15.6;
  cap = cap.subtract(Manifold.union([slot, onY(1.35, 0, oy), onY(3.2, Math.min(headFrom, oy / 2 - 1), oy)]));
  let mark: any | null = null;
  if (p.labelText) {
    const text = fittedText(CrossSection, p.labelText, ox * 0.78, oy * 0.34, issues, "labelText");
    if (text) {
      mark = text.scale([-1, 1]).extrude(0.6);
      cap = cap.subtract(mark);
    }
  }

  // Base: the tablet lies in a 90° corner, so its middle is always under the blade
  const plate = 3;
  const islandH = SEAT_Z + 6;
  let base = roundedRect(CrossSection, ox + 8, oy + 8, 7).extrude(plate);
  let island = roundedRect(CrossSection, ix - 2 * gap, iy - 2 * gap, 2.3).extrude(islandH);
  const apex = -22;
  const half = 12.4;
  const pocket = CrossSection.evenOdd([[[apex, 0], [apex + half, -half], [24, -half], [24, half], [apex + half, half]] as Pt[]]);
  island = island.subtract(pocket.extrude(10).translate([0, 0, SEAT_Z]));
  island = island.subtract(cube(ix + 2, 1.5, islandH, EDGE_Z - 1));
  base = base.add(island.translate([0, 0, plate]));

  const shift = (oy + 8) / 2 + 3;
  const parts: GeometryPart[] = [
    buildGeometryPart("organizer_body", "Unterteil mit Tablettenfach", "body", extractSolidFromManifold(base.translate([0, -shift + 2, 0])), p.materials.bodyHex, ["organizer_body"]),
    buildGeometryPart("organizer_lids", "Oberteil mit Klingenhalter", "body", extractSolidFromManifold(cap.translate([0, shift - 2, 0])), p.materials.bodyHex, ["organizer_lids"]),
  ];
  if (mark) {
    parts.push(buildGeometryPart("organizer_label", "Beschriftung", "insert", extractSolidFromManifold(mark.translate([0, shift - 2, 0])), p.materials.labelHex, ["organizer_label"]));
  }
  issues.push({
    code: "ORG.BLADE_ASSEMBLY", severity: "info", fieldPaths: ["/parameters/organizerFamily"],
    messageKey: `Du brauchst eine Trapezklinge (${mmText(bl)} × ${mmText(bh)} × ${mmText(bt)} mm) und eine Schraube M3 × 16. Klinge mit der langen Schneide nach außen in den Schlitz stecken und mit der Schraube von der Seite festklemmen. Dabei schnittfeste Handschuhe oder eine Zange verwenden.`,
  });
  return { parts, expected: { organizer_body: 1, organizer_lids: 1 }, minWallMm: 2.4, metadata: { maxTabletMm: [25, 9.5] } };
}
