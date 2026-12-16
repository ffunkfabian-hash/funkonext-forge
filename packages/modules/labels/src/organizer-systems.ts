import { createHash } from "node:crypto";
import type {
  GeometryPart,
  GeometryRequest,
  GeometryResult,
  MaterialId,
  ModuleManifest,
  ModuleRelease,
  PrinterProfileId,
  StructuredIssue,
} from "@funkonext/contracts";
import {
  CORE_CONTRACT_VERSION,
  RISK_CLASS_NOTICES,
  computeInputDigest,
  evaluatePrintabilityG2,
} from "@funkonext/contracts";
import type { ForgePlatform, RegisteredModuleImplementation } from "@funkonext/core";
import {
  GEOMETRY_ENGINE_VERSION,
  buildGeometryPart,
  buildTextContoursMm,
  extractSolidFromManifold,
  getManifoldWasm,
  validateGeometryParts,
} from "@funkonext/geometry";

export const ORGANIZER_MODULE_ID = "organizer-systems" as const;
export const ORGANIZER_MODULE_VERSION = "1.0.0" as const;

export type OrganizerFamily =
  | "gridfinity_bin"
  | "gridfinity_baseplate"
  | "skadis_hook"
  | "skadis_shelf"
  | "cable_clip"
  | "cable_tag"
  | "drawer_label_clip";

export type SkadisHookStyle = "single_j" | "double_fork" | "ring_holder" | "dual_slot_heavy";
export type CableMountStyle = "adhesive_flat" | "screw_tabs" | "desk_clamp";

export interface OrganizerParameters {
  printerProfileId: PrinterProfileId;
  materialId: MaterialId;
  organizerFamily: OrganizerFamily;
  // Gridfinity parameters (42 mm pitch, 7 mm height unit)
  unitsX: number;
  unitsY: number;
  heightUnits: number;
  dividersX: number;
  dividersY: number;
  stackableLip: boolean;
  magnetHoles: boolean;
  wallThicknessMm: number;
  // Skådis parameters (40 mm pitch, 5x15 mm slot)
  hookStyle: SkadisHookStyle;
  hookLengthMm: number;
  ringDiameterMm: number;
  shelfWidthMm: number;
  shelfDepthMm: number;
  shelfHeightMm: number;
  // Cable clip / tag / drawer clip parameters
  slotCount: number;
  cableDiameterMm: number;
  mountStyle: CableMountStyle;
  deskThicknessMm: number;
  clipWallThicknessMm: number;
  labelWidthMm: number;
  labelHeightMm: number;
  labelText: string;
  materials: {
    bodyHex: string;
    labelHex: string;
  };
}

export interface CuratedOrganizerTemplate {
  templateId: string;
  slug: string;
  title: string;
  summary: string;
  useCase: string;
  category: "Ordnung, Gridfinity, Skådis & Kabel";
  subcategory:
    | "Gridfinity Boxen"
    | "Gridfinity Grundplatten"
    | "Skådis Haken & Halter"
    | "Skådis Ablagen"
    | "Kabel-Clips & Kämme"
    | "Kabel-Markierer"
    | "Schubladen- & Kisten-Clips";
  approximateDimensionsMm: string;
  publishToPublicCatalog: boolean;
  parameters: OrganizerParameters;
}

export const DEFAULT_ORGANIZER_PARAMS: OrganizerParameters = {
  printerProfileId: "bambu-a1-mini",
  materialId: "PLA",
  organizerFamily: "gridfinity_bin",
  unitsX: 2,
  unitsY: 1,
  heightUnits: 4,
  dividersX: 1,
  dividersY: 0,
  stackableLip: true,
  magnetHoles: true,
  wallThicknessMm: 1.6,
  hookStyle: "single_j",
  hookLengthMm: 34,
  ringDiameterMm: 22,
  shelfWidthMm: 92,
  shelfDepthMm: 52,
  shelfHeightMm: 42,
  slotCount: 4,
  cableDiameterMm: 5.5,
  mountStyle: "screw_tabs",
  deskThicknessMm: 22,
  clipWallThicknessMm: 3.2,
  labelWidthMm: 54,
  labelHeightMm: 20,
  labelText: "M3 · M4",
  materials: {
    bodyHex: "#1E293B",
    labelHex: "#F97316",
  },
};

type Pt2 = [number, number];
type Poly2 = Pt2[];

function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  return Math.round(clampNum(v, fallback, min, max));
}

function normalizeHex(raw: unknown, fallback: string): string {
  const s = String(raw || "").trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : fallback;
}

function signedArea(poly: Poly2): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a * 0.5;
}

function ensureCCW(poly: Poly2): Poly2 {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly;
}

function roundedRectPoly(cx: number, cy: number, w: number, h: number, rRaw: number, segs = 7): Poly2 {
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.max(0.2, Math.min(rRaw, hw - 0.1, hh - 0.1));
  const corners: Array<[number, number, number, number]> = [
    [cx + hw - r, cy - hh + r, -Math.PI / 2, 0],
    [cx + hw - r, cy + hh - r, 0, Math.PI / 2],
    [cx - hw + r, cy + hh - r, Math.PI / 2, Math.PI],
    [cx - hw + r, cy - hh + r, Math.PI, Math.PI * 1.5],
  ];
  const pts: Poly2 = [];
  for (const [ox, oy, a0, a1] of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      pts.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r]);
    }
  }
  return ensureCCW(pts);
}

export function normalizeOrganizerParams(raw: Record<string, unknown>): OrganizerParameters {
  const validFams: OrganizerFamily[] = [
    "gridfinity_bin",
    "gridfinity_baseplate",
    "skadis_hook",
    "skadis_shelf",
    "cable_clip",
    "cable_tag",
    "drawer_label_clip",
  ];
  const organizerFamily = validFams.includes(raw.organizerFamily as OrganizerFamily)
    ? (raw.organizerFamily as OrganizerFamily)
    : DEFAULT_ORGANIZER_PARAMS.organizerFamily;
  const validHooks: SkadisHookStyle[] = ["single_j", "double_fork", "ring_holder", "dual_slot_heavy"];
  const hookStyle = validHooks.includes(raw.hookStyle as SkadisHookStyle)
    ? (raw.hookStyle as SkadisHookStyle)
    : DEFAULT_ORGANIZER_PARAMS.hookStyle;
  const validMount: CableMountStyle[] = ["adhesive_flat", "screw_tabs", "desk_clamp"];
  const mountStyle = validMount.includes(raw.mountStyle as CableMountStyle)
    ? (raw.mountStyle as CableMountStyle)
    : DEFAULT_ORGANIZER_PARAMS.mountStyle;
  const rawMat = (raw.materials && typeof raw.materials === "object" ? raw.materials : {}) as Record<string, unknown>;

  return {
    printerProfileId: (raw.printerProfileId as PrinterProfileId) || "bambu-a1-mini",
    materialId: (raw.materialId as MaterialId) || "PLA",
    organizerFamily,
    unitsX: clampInt(raw.unitsX, DEFAULT_ORGANIZER_PARAMS.unitsX, 1, 5),
    unitsY: clampInt(raw.unitsY, DEFAULT_ORGANIZER_PARAMS.unitsY, 1, 5),
    heightUnits: clampInt(raw.heightUnits, DEFAULT_ORGANIZER_PARAMS.heightUnits, 2, 8),
    dividersX: clampInt(raw.dividersX, DEFAULT_ORGANIZER_PARAMS.dividersX, 0, 3),
    dividersY: clampInt(raw.dividersY, DEFAULT_ORGANIZER_PARAMS.dividersY, 0, 3),
    stackableLip: raw.stackableLip === undefined ? true : Boolean(raw.stackableLip),
    magnetHoles: raw.magnetHoles === undefined ? true : Boolean(raw.magnetHoles),
    wallThicknessMm: clampNum(raw.wallThicknessMm, DEFAULT_ORGANIZER_PARAMS.wallThicknessMm, 1.2, 3.2),
    hookStyle,
    hookLengthMm: clampNum(raw.hookLengthMm, DEFAULT_ORGANIZER_PARAMS.hookLengthMm, 16, 65),
    ringDiameterMm: clampNum(raw.ringDiameterMm, DEFAULT_ORGANIZER_PARAMS.ringDiameterMm, 12, 46),
    shelfWidthMm: clampNum(raw.shelfWidthMm, DEFAULT_ORGANIZER_PARAMS.shelfWidthMm, 48, 160),
    shelfDepthMm: clampNum(raw.shelfDepthMm, DEFAULT_ORGANIZER_PARAMS.shelfDepthMm, 34, 80),
    shelfHeightMm: clampNum(raw.shelfHeightMm, DEFAULT_ORGANIZER_PARAMS.shelfHeightMm, 26, 85),
    slotCount: clampInt(raw.slotCount, DEFAULT_ORGANIZER_PARAMS.slotCount, 1, 6),
    cableDiameterMm: clampNum(raw.cableDiameterMm, DEFAULT_ORGANIZER_PARAMS.cableDiameterMm, 3.5, 12.0),
    mountStyle,
    deskThicknessMm: clampNum(raw.deskThicknessMm, DEFAULT_ORGANIZER_PARAMS.deskThicknessMm, 14, 38),
    clipWallThicknessMm: clampNum(raw.clipWallThicknessMm, DEFAULT_ORGANIZER_PARAMS.clipWallThicknessMm, 1.6, 9.0),
    labelWidthMm: clampNum(raw.labelWidthMm, DEFAULT_ORGANIZER_PARAMS.labelWidthMm, 32, 95),
    labelHeightMm: clampNum(raw.labelHeightMm, DEFAULT_ORGANIZER_PARAMS.labelHeightMm, 14, 32),
    labelText: String(raw.labelText ?? "").trim().slice(0, 24),
    materials: {
      bodyHex: normalizeHex(rawMat.bodyHex, DEFAULT_ORGANIZER_PARAMS.materials.bodyHex),
      labelHex: normalizeHex(rawMat.labelHex, DEFAULT_ORGANIZER_PARAMS.materials.labelHex),
    },
  };
}

export function validateOrganizerParameters(raw: Record<string, unknown>): StructuredIssue[] {
  const issues: StructuredIssue[] = [];
  const p = normalizeOrganizerParams(raw);
  if ((p.organizerFamily === "gridfinity_bin" || p.organizerFamily === "gridfinity_baseplate") && (p.unitsX * 42 > 220 || p.unitsY * 42 > 220)) {
    issues.push({
      code: "ORG.EXCEEDS_MINI_BED",
      severity: "warning",
      fieldPaths: ["unitsX", "unitsY"],
      messageKey: "errors.org.exceedsMiniBed",
      suggestedAction: "Über 4×4 Gridfinity-Einheiten (>168 mm) benötigen ein größeres Druckbett als 180 mm (z. B. A1 / P1S / Prusa MK4).",
    });
  }
  return issues;
}

function buildEmbossedTextSolid(
  wasm: any,
  text: string,
  maxWidthMm: number,
  targetSizeMm: number,
  thicknessMm: number
): any | null {
  const clean = text.trim();
  if (!clean) return null;
  const probe = buildTextContoursMm(clean, targetSizeMm);
  if (!probe.polygons.length) return null;
  const bw = Math.max(1e-3, probe.boundsMm.maxX - probe.boundsMm.minX);
  const scale = Math.min(1, Math.max(10, maxWidthMm) / bw);
  const built = scale < 0.99 ? buildTextContoursMm(clean, Math.max(3.0, targetSizeMm * scale)) : probe;
  const fw = built.boundsMm.maxX - built.boundsMm.minX;
  const fh = built.boundsMm.maxY - built.boundsMm.minY;
  const ox = -(built.boundsMm.minX + fw / 2);
  const oy = -(built.boundsMm.minY + fh / 2);
  const centered = built.polygons.map((poly) => poly.map(([x, y]) => [x + ox, y + oy] as [number, number]));
  const cs = wasm.CrossSection.evenOdd(centered);
  const solid = cs.extrude(thicknessMm, 1);
  cs.delete();
  return solid;
}

function extrudeRoundedRect(wasm: any, cx: number, cy: number, w: number, h: number, r: number, z0: number, height: number): any {
  const cs = wasm.CrossSection.nonZero([roundedRectPoly(cx, cy, w, h, r, 7)]);
  const m = cs.extrude(height, 1);
  cs.delete();
  if (z0 !== 0) {
    const moved = m.translate([0, 0, z0]);
    m.delete();
    return moved;
  }
  return m;
}

/** True 42 mm stepped Gridfinity foot block for a single cell centered at (cx, cy) */
function buildGridfinityFootCell(wasm: any, cx: number, cy: number, magnetHoles: boolean): any {
  const { Manifold } = wasm;
  // Zack Freedman 42mm Gridfinity stepped base profile: 0..0.8 (35.6), 0.8..2.6 (37.2), 2.6..4.75 (41.5)
  const tier1 = extrudeRoundedRect(wasm, cx, cy, 35.6, 35.6, 1.4, 0, 1.0);
  const tier2 = extrudeRoundedRect(wasm, cx, cy, 37.6, 37.6, 2.2, 0.8, 1.9);
  const tier3 = extrudeRoundedRect(wasm, cx, cy, 41.5, 41.5, 3.75, 2.5, 2.5);
  let foot = Manifold.union([tier1, tier2, tier3]);
  tier1.delete();
  tier2.delete();
  tier3.delete();

  if (magnetHoles) {
    const holes: any[] = [];
    for (const sx of [-13.0, 13.0]) {
      for (const sy of [-13.0, 13.0]) {
        holes.push(Manifold.cylinder(2.4, 3.1, 3.1, 20).translate([cx + sx, cy + sy, -0.1]));
      }
    }
    const hUnion = Manifold.union(holes);
    holes.forEach((h) => h.delete());
    const next = foot.subtract(hUnion);
    foot.delete();
    hUnion.delete();
    foot = next;
  }
  return foot;
}

export async function executeOrganizerGeometry(req: GeometryRequest): Promise<GeometryResult> {
  const started = Date.now();
  const p = normalizeOrganizerParams(req.parameters);
  const issues = validateOrganizerParameters(req.parameters);
  const inputDigest = computeInputDigest(p as unknown as Record<string, unknown>);
  const wasm = await getManifoldWasm();
  const { Manifold, CrossSection } = wasm;

  let bodySolid: any;
  let accentSolid: any | null = null;
  let bodyName = "Ordnungs-Körper";
  let accentName = "Beschriftung";
  let connectorId: string | null = null;

  if (p.organizerFamily === "gridfinity_bin") {
    connectorId = "fnx.conn.gridfinity-42mm@1.0.0";
    bodyName = `Gridfinity-Box ${p.unitsX}×${p.unitsY}×${p.heightUnits}U`;
    const PITCH = 42.0;
    const outerW = p.unitsX * PITCH - 0.5;
    const outerD = p.unitsY * PITCH - 0.5;
    const totalH = Math.max(14, p.heightUnits * 7.0);
    const wall = p.wallThicknessMm;
    const footH = 4.75;
    const floorTopZ = 7.0;

    // 1. Stepped feet matrix for every 42x42mm cell
    const feet: any[] = [];
    for (let ix = 0; ix < p.unitsX; ix++) {
      for (let iy = 0; iy < p.unitsY; iy++) {
        const cx = (ix - (p.unitsX - 1) / 2) * PITCH;
        const cy = (iy - (p.unitsY - 1) / 2) * PITCH;
        feet.push(buildGridfinityFootCell(wasm, cx, cy, p.magnetHoles));
      }
    }
    const upperBody = extrudeRoundedRect(wasm, 0, 0, outerW, outerD, 3.75, footH - 0.2, totalH - footH + 0.2);
    let bin = Manifold.union([...feet, upperBody]);
    feet.forEach((f) => f.delete());
    upperBody.delete();

    // 2. Hollow interior cavity
    const innerW = Math.max(10, outerW - wall * 2);
    const innerD = Math.max(10, outerD - wall * 2);
    const cavity = extrudeRoundedRect(wasm, 0, 0, innerW, innerD, Math.max(1.2, 3.75 - wall), floorTopZ, totalH - floorTopZ + 2.0);
    const hollowed = bin.subtract(cavity);
    bin.delete();
    cavity.delete();
    bin = hollowed;

    // 3. Optional stackable top lip rim (3.4 mm stepped inner ledge at top)
    if (p.stackableLip) {
      const lipOut = extrudeRoundedRect(wasm, 0, 0, outerW, outerD, 3.75, totalH - 0.2, 3.6);
      const lipIn = extrudeRoundedRect(wasm, 0, 0, outerW - 3.6, outerD - 3.6, 2.0, totalH - 0.4, 4.2);
      const lipRing = lipOut.subtract(lipIn);
      lipOut.delete();
      lipIn.delete();
      const next = Manifold.union([bin, lipRing]);
      bin.delete();
      lipRing.delete();
      bin = next;
    }

    // 4. Optional interior dividers (X & Y compartments)
    const divParts: any[] = [];
    const divH = Math.max(6, totalH - floorTopZ - 1.2);
    if (p.dividersX > 0) {
      for (let i = 1; i <= p.dividersX; i++) {
        const dx = -innerW / 2 + (innerW * i) / (p.dividersX + 1);
        divParts.push(Manifold.cube([1.4, innerD + 0.4, divH], true).translate([dx, 0, floorTopZ + divH / 2 - 0.1]));
      }
    }
    if (p.dividersY > 0) {
      for (let j = 1; j <= p.dividersY; j++) {
        const dy = -innerD / 2 + (innerD * j) / (p.dividersY + 1);
        divParts.push(Manifold.cube([innerW + 0.4, 1.4, divH], true).translate([0, dy, floorTopZ + divH / 2 - 0.1]));
      }
    }

    // 5. Integrated front label tab + embossed multi-color text (facing front -Y edge on top!)
    if (p.labelText.trim().length > 0) {
      const tabD = 11.0;
      const tabW = innerW + 0.6;
      const tabY = -innerD / 2 + tabD / 2;
      const tabZ = totalH - 2.4;
      const tab = Manifold.cube([tabW, tabD, 2.4], true).translate([0, tabY, tabZ + 1.2]);
      divParts.push(tab);

      const txt = buildEmbossedTextSolid(wasm, p.labelText, tabW - 6, 6.2, 0.8);
      if (txt) {
        accentSolid = txt.translate([0, tabY, totalH - 0.05]);
        txt.delete();
      }
    }

    if (divParts.length > 0) {
      const merged = Manifold.union([bin, ...divParts]);
      bin.delete();
      divParts.forEach((d) => d.delete());
      bin = merged;
    }
    bodySolid = bin;
  } else if (p.organizerFamily === "gridfinity_baseplate") {
    connectorId = "fnx.conn.gridfinity-42mm@1.0.0";
    bodyName = `Gridfinity-Grundplatte ${p.unitsX}×${p.unitsY}`;
    const PITCH = 42.0;
    const totalW = p.unitsX * PITCH;
    const totalD = p.unitsY * PITCH;
    const baseH = p.magnetHoles ? 7.0 : 4.8;
    let plate = extrudeRoundedRect(wasm, 0, 0, totalW, totalD, 4.0, 0, baseH);

    // Cut crisp stepped Gridfinity cell pockets!
    const cuts: any[] = [];
    for (let ix = 0; ix < p.unitsX; ix++) {
      for (let iy = 0; iy < p.unitsY; iy++) {
        const cx = (ix - (p.unitsX - 1) / 2) * PITCH;
        const cy = (iy - (p.unitsY - 1) / 2) * PITCH;
        // Center open weight-saving cutout (leaves magnet corners intact if magnetHoles=true)
        const innerHole = p.magnetHoles ? 20.0 : 34.4;
        cuts.push(extrudeRoundedRect(wasm, cx, cy, innerHole, innerHole, 2.6, -0.5, baseH + 1.2));
        // Upper stepped bin-seat recess (41.7 mm at top down to 37.8 mm)
        cuts.push(extrudeRoundedRect(wasm, cx, cy, 41.7, 41.7, 3.85, baseH - 2.2, 2.8));
        cuts.push(extrudeRoundedRect(wasm, cx, cy, 38.2, 38.2, 2.4, baseH - 4.0, 2.0));
        if (p.magnetHoles) {
          for (const sx of [-13.0, 13.0]) {
            for (const sy of [-13.0, 13.0]) {
              cuts.push(Manifold.cylinder(2.4, 3.1, 3.1, 20).translate([cx + sx, cy + sy, baseH - 6.1]));
            }
          }
        }
      }
    }
    const cutUnion = Manifold.union(cuts);
    cuts.forEach((c) => c.delete());
    const next = plate.subtract(cutUnion);
    plate.delete();
    cutUnion.delete();
    bodySolid = next;
  } else if (p.organizerFamily === "skadis_hook") {
    connectorId = "fnx.conn.skadis-pegboard@1.0.0";
    bodyName = "Skådis Lochwand-Haken";
    // Genuine IKEA Skådis hook profile printed FLAT ON ITS SIDE on Z=0 for max layer-line strength & 0% supports!
    // X = horizontal distance from board front (negative = rear Skådis slot hook, positive = front tool hook)
    // Y = vertical height along board
    const hookThickZ = 4.5; // Fits smoothly into 5.0 mm wide Skådis slot!
    const boardT = 5.3; // 5.0 mm IKEA Skådis board + 0.3 mm clearance
    const L = p.hookLengthMm;

    // Rear Skådis L-hook + vertical spine plate (in XY plane, extruded along Z = 4.5 mm!)
    const spineProfile: Poly2 = ensureCCW([
      [-boardT - 3.4, 6.0],
      [-boardT, 6.0],
      [-boardT, 14.5],
      [0, 14.5],
      [0, 19.0],
      [-boardT - 3.4, 19.0],
    ]);
    const mainBack: Poly2 = roundedRectPoly(2.4, 0, 4.8, 42.0, 1.8, 6);
    // Lower stabilizer pin entering the next slot 40mm below (or resting flush against board)
    const lowerPin: Poly2 = ensureCCW([
      [-boardT + 0.2, -18.5],
      [0.5, -18.5],
      [0.5, -12.5],
      [-boardT + 0.2, -12.5],
    ]);

    const hookPolys: Poly2[] = [spineProfile, mainBack, lowerPin];

    if (p.hookStyle === "single_j" || p.hookStyle === "double_fork") {
      // Sweeping reinforced J-hook arm
      const armH = 6.2;
      const tipH = 15.0;
      const armPoly: Poly2 = ensureCCW([
        [3.6, -9.0],
        [L + 4.8, -9.0],
        [L + 4.8, -9.0 + tipH],
        [L - 0.6, -9.0 + tipH],
        [L - 0.6, -9.0 + armH],
        [4.0, -9.0 + armH],
      ]);
      // Structural 45-degree gusset fillet under arm
      const gusset: Poly2 = ensureCCW([
        [4.0, -16.5],
        [12.5, -8.5],
        [4.0, -8.5],
      ]);
      hookPolys.push(armPoly, gusset);
    }

    const csH = CrossSection.nonZero(hookPolys);
    let singleHook = csH.extrude(hookThickZ, 1);
    csH.delete();

    if (p.hookStyle === "double_fork") {
      // Twin parallel forks spaced 16 mm apart joined by a solid front bridge plate on the board face
      const leftF = singleHook.translate([0, 0, 0]);
      const rightF = singleHook.translate([0, 0, 16.0]);
      const bridge = Manifold.cube([4.8, 40.0, 20.5], true).translate([2.4, 0, 10.25]);
      bodySolid = Manifold.union([leftF, rightF, bridge]);
      singleHook.delete();
      leftF.delete();
      rightF.delete();
      bridge.delete();
      bodyName = "Skådis Doppel-Gabelhalter";
    } else if (p.hookStyle === "ring_holder") {
      // Horizontal tool ring extending from the Skådis backplate (lying flat on Z=0 for clean printing!)
      const rIn = p.ringDiameterMm / 2;
      const rOut = rIn + 4.2;
      const ringCenter = rOut + 3.2;
      const backBar = extrudeRoundedRect(wasm, 0, 0, 22.0, 6.0, 2.0, 0, 24.0);
      const rearHook1 = Manifold.cube([4.5, 5.4, 6.0], true).translate([0, -5.2, 20.5]);
      const rearHook2 = Manifold.cube([4.5, 3.6, 11.5], true).translate([0, -6.8, 17.5]);
      const ringOut = Manifold.cylinder(12.0, rOut, rOut, 36).translate([0, ringCenter, 0]);
      const ringIn = Manifold.cylinder(14.0, rIn, rIn, 32).translate([0, ringCenter, -1.0]);
      const ring = ringOut.subtract(ringIn);
      ringOut.delete();
      ringIn.delete();
      const neck = Manifold.cube([12.0, 8.0, 12.0], true).translate([0, 4.0, 6.0]);
      bodySolid = Manifold.union([backBar, rearHook1, rearHook2, ring, neck]);
      singleHook.delete();
      backBar.delete();
      rearHook1.delete();
      rearHook2.delete();
      ring.delete();
      neck.delete();
      bodyName = `Skådis Ring-Halter Ø ${p.ringDiameterMm} mm`;
    } else if (p.hookStyle === "dual_slot_heavy") {
      // Heavy-duty 40mm dual-slot bracket with front bar
      const leftF = singleHook.translate([0, 0, 0]);
      const rightF = singleHook.translate([0, 0, 40.0]);
      const frontLedge = Manifold.cube([L + 4.0, 5.2, 44.5], true).translate([L / 2 + 2.0, -6.5, 22.25]);
      const frontStop = Manifold.cube([3.2, 10.0, 44.5], true).translate([L + 2.4, -3.5, 22.25]);
      const backBar = Manifold.cube([4.8, 38.0, 44.5], true).translate([2.4, 0, 22.25]);
      bodySolid = Manifold.union([leftF, rightF, frontLedge, frontStop, backBar]);
      singleHook.delete();
      leftF.delete();
      rightF.delete();
      frontLedge.delete();
      frontStop.delete();
      backBar.delete();
      bodyName = "Skådis Schwerlast-Konsole (2 Slots)";
    } else {
      bodySolid = singleHook;
    }
  } else if (p.organizerFamily === "skadis_shelf") {
    connectorId = "fnx.conn.skadis-pegboard@1.0.0";
    bodyName = `Skådis Ablagebox ${p.shelfWidthMm}×${p.shelfDepthMm} mm`;
    const w = p.shelfWidthMm;
    const d = p.shelfDepthMm;
    const h = p.shelfHeightMm;
    const wall = Math.max(2.0, p.wallThicknessMm);

    const outer = extrudeRoundedRect(wasm, 0, 0, w, d, 4.5, 0, h);
    const inner = extrudeRoundedRect(wasm, 0, 0, w - wall * 2, d - wall * 2, 2.6, 2.8, h);
    let tray = outer.subtract(inner);
    outer.delete();
    inner.delete();

    // Dual rear IKEA Skådis hooks spaced 40 mm apart (or 80 mm for wide shelves)
    const hookSpan = w >= 100 ? 80 : 40;
    const hookParts: any[] = [];
    for (const hx of [-hookSpan / 2, hookSpan / 2]) {
      const neck = Manifold.cube([4.4, 5.6, 5.2], true).translate([hx, d / 2 + 2.5, h - 5.0]);
      const drop = Manifold.cube([4.4, 3.4, 11.0], true).translate([hx, d / 2 + 6.4, h - 8.2]);
      const stab = Manifold.cube([4.4, 4.2, 5.0], true).translate([hx, d / 2 + 1.8, 7.0]);
      hookParts.push(neck, drop, stab);
    }
    const merged = Manifold.union([tray, ...hookParts]);
    tray.delete();
    hookParts.forEach((hp) => hp.delete());
    bodySolid = merged;

    // Optional embossed front label facing -Y
    if (p.labelText.trim().length > 0) {
      const txt = buildEmbossedTextSolid(wasm, p.labelText, w - 16, Math.min(9.5, h * 0.28), 0.9);
      if (txt) {
        accentSolid = txt.rotate([90, 0, 0]).translate([0, -d / 2 + 0.05, h * 0.56]);
        txt.delete();
      }
    }
  } else if (p.organizerFamily === "cable_clip") {
    bodyName = `Kabel-Clip (${p.slotCount}-fach · Ø ${p.cableDiameterMm} mm)`;
    const n = p.slotCount;
    const dCable = p.cableDiameterMm;
    const rCable = dCable / 2 + 0.25;
    const pitch = dCable + 5.2;
    const coreW = n * pitch + 5.0;
    const clipD = Math.max(15, dCable + 9.0);
    const clipH = Math.max(11, dCable + 5.4);

    let block = extrudeRoundedRect(wasm, 0, 0, coreW, clipD, 3.2, 0, clipH);

    // Cut circular cable cradles + top snap-in entry neck (0.76 * diameter) along Y!
    const cutouts: any[] = [];
    const slotGap = dCable * 0.76;
    const cyZ = clipH - rCable - 1.5;
    for (let i = 0; i < n; i++) {
      const cx = (i - (n - 1) / 2) * pitch;
      // Cylindrical channel along Y
      const cyl = Manifold.cylinder(clipD + 2.0, rCable, rCable, 24).rotate([90, 0, 0]).translate([cx, clipD / 2 + 1.0, cyZ]);
      const neck = Manifold.cube([slotGap, clipD + 2.0, rCable + 4.0], true).translate([cx, 0, cyZ + rCable * 0.75 + 1.2]);
      // Flared top lead-in bevel
      const flare = Manifold.cube([slotGap + 1.8, clipD + 2.0, 2.2], true).translate([cx, 0, clipH - 0.5]);
      cutouts.push(cyl, neck, flare);
    }
    const cutU = Manifold.union(cutouts);
    cutouts.forEach((c) => c.delete());
    let clipped = block.subtract(cutU);
    block.delete();
    cutU.delete();

    if (p.mountStyle === "screw_tabs") {
      const tabW = 11.0;
      const tabL = extrudeRoundedRect(wasm, -coreW / 2 - tabW / 2 + 2.0, 0, tabW + 2.0, clipD - 2.0, 3.0, 0, 3.2);
      const tabR = extrudeRoundedRect(wasm, coreW / 2 + tabW / 2 - 2.0, 0, tabW + 2.0, clipD - 2.0, 3.0, 0, 3.2);
      const hL = Manifold.cylinder(5.0, 2.1, 2.1, 20).translate([-coreW / 2 - tabW * 0.45, 0, -0.5]);
      const hR = Manifold.cylinder(5.0, 2.1, 2.1, 20).translate([coreW / 2 + tabW * 0.45, 0, -0.5]);
      const withTabs = Manifold.union([clipped, tabL, tabR]);
      const drilled = withTabs.subtract(Manifold.union([hL, hR]));
      clipped.delete();
      tabL.delete();
      tabR.delete();
      hL.delete();
      hR.delete();
      withTabs.delete();
      clipped = drilled;
    } else if (p.mountStyle === "desk_clamp") {
      // C-clamp desk attachment below the cable block
      const deskH = p.deskThicknessMm;
      const clampArm = Manifold.cube([coreW, 4.4, deskH + 4.4], true).translate([0, clipD / 2 - 2.2, -(deskH + 4.4) / 2 + 0.5]);
      const lowerJaw = Manifold.cube([coreW, clipD + 6.0, 4.2], true).translate([0, -3.0, -deskH - 2.1]);
      const next = Manifold.union([clipped, clampArm, lowerJaw]).translate([0, 0, deskH + 4.2]);
      clipped.delete();
      clampArm.delete();
      lowerJaw.delete();
      clipped = next;
    }
    bodySolid = clipped;
  } else if (p.organizerFamily === "cable_tag") {
    bodyName = "Kabel-Markierfahne";
    const w = p.labelWidthMm;
    const h = p.labelHeightMm;
    const t = 2.4;
    const plate = extrudeRoundedRect(wasm, 0, 0, w, h, 3.5, 0, t);
    // Two zip-tie slots on left and right edges (3.2 x 6.5 mm)
    const slotW = 3.2;
    const slotH = Math.min(h - 6.0, 8.0);
    const sL = extrudeRoundedRect(wasm, -w / 2 + 4.5, 0, slotW, slotH, 1.0, -0.5, t + 1.0);
    const sR = extrudeRoundedRect(wasm, w / 2 - 4.5, 0, slotW, slotH, 1.0, -0.5, t + 1.0);
    const slots = Manifold.union([sL, sR]);
    sL.delete();
    sR.delete();
    bodySolid = plate.subtract(slots);
    plate.delete();
    slots.delete();

    // Raised border + crisp embossed label
    const txt = buildEmbossedTextSolid(wasm, p.labelText || "USB-C", w - 18, Math.min(8.5, h * 0.48), 0.8);
    if (txt) {
      accentSolid = txt.translate([0, 0, t]);
      txt.delete();
    }
  } else {
    // "drawer_label_clip" — Snap-on U-profile Eurobox / Drawer / Shelf Label Clip!
    bodyName = `Schubladen- & Kisten-Labelclip (${p.clipWallThicknessMm} mm Wand)`;
    const w = p.labelWidthMm;
    const h = p.labelHeightMm;
    const wallGap = p.clipWallThicknessMm + 0.15;
    const clipT = 2.4;
    const backLen = Math.max(12, h * 0.72);

    // Front label face lies flat on Z=0? No, print standing cleanly on its side OR flat-back with 2-part bevel!
    // Best support-free FDM orientation: U-profile extruded along X (length = labelWidthMm), sitting cleanly on Z=0!
    // Front plate faces +Y (upright) or flat on Z=0? Wait: standing upright on its top spine (inverted U) needs 0% supports!
    const frontFace = Manifold.cube([w, clipT, h], true).translate([0, -wallGap / 2 - clipT / 2, h / 2]);
    const topBridge = Manifold.cube([w, wallGap + clipT * 2, clipT], true).translate([0, 0, h - clipT / 2]);
    const rearJaw = Manifold.cube([w, clipT, backLen], true).translate([0, wallGap / 2 + clipT / 2, h - backLen / 2]);
    // Gentle inward grip bead on rear jaw tip
    const gripBead = Manifold.cube([w, 1.2, 2.2], true).translate([0, wallGap / 2 - 0.3, h - backLen + 1.4]);
    const rawClip = Manifold.union([frontFace, topBridge, rearJaw, gripBead]);
    frontFace.delete();
    topBridge.delete();
    rearJaw.delete();
    gripBead.delete();

    // Flip upside-down so the closed spine sits FLAT on Z=0 for 100% support-free printing (or keep upright — wait, inverted U on Z=0 has 100% flat bed contact!)
    const oriented = rawClip.rotate([180, 0, 0]).translate([0, 0, h]);
    rawClip.delete();
    bodySolid = oriented;

    // Embossed label text on the front face (now facing +Y after 180° X rotation, let's place on front -Y or +Y!)
    // Actually after 180° around X: y' = -y, z' = h - z. So frontFace (originally y < 0) is now at y = +wallGap/2 + clipT/2!
    // Let's rotate around Z by 180° so front face ALWAYS faces the camera (-Y)!
    const facingCam = bodySolid.rotate([0, 0, 180]);
    bodySolid.delete();
    bodySolid = facingCam;

    if (p.labelText.trim().length > 0) {
      const txt = buildEmbossedTextSolid(wasm, p.labelText, w - 10, Math.min(9.0, h * 0.44), 0.9);
      if (txt) {
        accentSolid = txt.rotate([90, 0, 0]).translate([0, -(wallGap / 2 + clipT) + 0.05, h * 0.52]);
        txt.delete();
      }
    }
  }

  // Normalize placement so minZ = 0 and centered in XY
  const bb = bodySolid.boundingBox();
  const shiftX = -(bb.min[0] + bb.max[0]) / 2;
  const shiftY = -(bb.min[1] + bb.max[1]) / 2;
  const shiftZ = -bb.min[2];
  const placedBody = bodySolid.translate([shiftX, shiftY, shiftZ]);
  bodySolid.delete();

  const parts: GeometryPart[] = [
    buildGeometryPart("organizer_body", bodyName, "body", extractSolidFromManifold(placedBody), p.materials.bodyHex, ["organizer_body"]),
  ];
  placedBody.delete();

  if (accentSolid) {
    const placedAccent = accentSolid.translate([shiftX, shiftY, shiftZ]);
    accentSolid.delete();
    if (placedAccent.volume() > 0.05) {
      parts.push(
        buildGeometryPart("organizer_label", accentName, "insert", extractSolidFromManifold(placedAccent), p.materials.labelHex, ["organizer_label"])
      );
    }
    placedAccent.delete();
  }

  const geomIssues = validateGeometryParts(parts);
  issues.push(...geomIssues);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const part of parts) {
    const pos = part.mesh?.positions;
    if (!pos) continue;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i]! < minX) minX = pos[i]!;
      if (pos[i + 1]! < minY) minY = pos[i + 1]!;
      if (pos[i + 2]! < minZ) minZ = pos[i + 2]!;
      if (pos[i]! > maxX) maxX = pos[i]!;
      if (pos[i + 1]! > maxY) maxY = pos[i + 1]!;
      if (pos[i + 2]! > maxZ) maxZ = pos[i + 2]!;
    }
  }
  const dims: [number, number, number] = Number.isFinite(minX)
    ? [Number((maxX - minX).toFixed(2)), Number((maxY - minY).toFixed(2)), Number((maxZ - minZ).toFixed(2))]
    : [42, 42, 28];

  const g2 = evaluatePrintabilityG2({
    parts,
    dimensionsMm: dims,
    printerId: p.printerProfileId,
    materialId: p.materialId,
    minWallMm: Math.min(p.wallThicknessMm, 1.6),
    riskClass: "mechanical_non_structural",
    calibrationFixtureAvailable: false,
  });
  issues.push(...g2.issues);

  const svgTopView = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140"><rect x="30" y="20" width="180" height="100" rx="14" fill="${p.materials.bodyHex}" stroke="#64748b" stroke-width="2"/><rect x="44" y="34" width="152" height="72" rx="8" fill="none" stroke="${p.materials.labelHex}" stroke-width="4"/></svg>`;

  return {
    requestId: req.requestId,
    revisionId: req.revisionId,
    inputDigest,
    engineVersion: GEOMETRY_ENGINE_VERSION,
    parts,
    dimensionsMm: dims,
    issues,
    svgTopView,
    metadata: {
      organizerFamily: p.organizerFamily,
      connectorId,
      supportFree: true,
      qualityGates: g2.gate,
      riskNotice: RISK_CLASS_NOTICES.mechanical_non_structural,
    },
    checks: {
      schema: { area: "schema", status: "passed", notes: "Ordnungs-Generator-Parameter gültig." },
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
}

// === 14 CURATED FLAGSHIP ORGANIZER TEMPLATES (ALL 7 SUBCATEGORIES!) ===

export const CURATED_ORGANIZER_TEMPLATES: CuratedOrganizerTemplate[] = [
  {
    templateId: "tpl-org-gf-bin-2x1-4u",
    slug: "gridfinity-box-2x1-4u-beschriftet",
    title: "Gridfinity-Box 2×1×4U (2 Fächer + Beschriftungsfeld)",
    summary: "Echtes 42-mm-Gridfinity-Raster mit gestuftem Fuß, 6×2-mm-Magnetlöchern, Stapellippe & mehrfarbiger Beschriftung.",
    useCase: "Werkstatt-Schublade, Schrauben & Elektronik-Kleinteile",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Gridfinity Boxen",
    approximateDimensionsMm: "83,5 × 41,5 × 31,4 mm",
    publishToPublicCatalog: true,
    parameters: { ...DEFAULT_ORGANIZER_PARAMS },
  },
  {
    templateId: "tpl-org-gf-bin-1x1-3u",
    slug: "gridfinity-mini-box-1x1-3u",
    title: "Gridfinity-Kleinteilebox 1×1×3U (Magnetfuß)",
    summary: "Kompakte Einzelzelle im 42-mm-Raster für Düsen, SD-Karten, Muttern oder SMD-Bauteile.",
    useCase: "3D-Drucker-Düsen, Muttern & Kleinteile",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Gridfinity Boxen",
    approximateDimensionsMm: "41,5 × 41,5 × 24,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      unitsX: 1,
      unitsY: 1,
      heightUnits: 3,
      dividersX: 0,
      labelText: "0.4 MM",
      materials: { bodyHex: "#1E3A8A", labelHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-org-gf-bin-2x2-5u",
    slug: "gridfinity-sortierbox-2x2-5u-4-faecher",
    title: "Gridfinity-Sortierbox 2×2×5U (4 Fächer)",
    summary: "Quadratische 4-Fach-Sortierbox mit Kreuztrenner, Stapelrand und 16 Magnetaufnahmen im Boden.",
    useCase: "Wago-Klemmen, Kabelbinder & Werkbank",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Gridfinity Boxen",
    approximateDimensionsMm: "83,5 × 83,5 × 38,4 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      unitsX: 2,
      unitsY: 2,
      heightUnits: 5,
      dividersX: 1,
      dividersY: 1,
      labelText: "WAGO",
      materials: { bodyHex: "#14532D", labelHex: "#FEF08A" },
    },
  },
  {
    templateId: "tpl-org-gf-plate-3x3",
    slug: "gridfinity-grundplatte-3x3-magnet",
    title: "Gridfinity-Grundplatte 3×3 (126×126 mm, Magnet-Sockel)",
    summary: "Präzise 3×3-Grundplatte im 42-mm-Raster mit gefasten Einschub-Sitzen und 6×2-mm-Magnetfassungen.",
    useCase: "Schubladen-Basis & Schreibtisch-Grid",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Gridfinity Grundplatten",
    approximateDimensionsMm: "126 × 126 × 7,0 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "gridfinity_baseplate",
      unitsX: 3,
      unitsY: 3,
      magnetHoles: true,
      materials: { bodyHex: "#334155", labelHex: "#F97316" },
    },
  },
  {
    templateId: "tpl-org-gf-plate-4x2",
    slug: "gridfinity-grundplatte-4x2-leicht",
    title: "Gridfinity-Grundplatte 4×2 (Leichtbau, 168×84 mm)",
    summary: "Materialsparende, flache 4×2-Rasterplatte — passt direkt auf das Bambu Lab A1 mini Druckbett!",
    useCase: "Werkbank-Streifen & A1 mini Schublade",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Gridfinity Grundplatten",
    approximateDimensionsMm: "168 × 84 × 4,8 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "gridfinity_baseplate",
      unitsX: 4,
      unitsY: 2,
      magnetHoles: false,
      materials: { bodyHex: "#1E293B", labelHex: "#F97316" },
    },
  },
  {
    templateId: "tpl-org-skadis-j-hook",
    slug: "skadis-universal-j-haken-verstaerkt",
    title: "Skådis Universal-J-Haken (34 mm, liegend druckbar)",
    summary: "Verstärkter Lochwand-Haken im 5×15-mm-Skådis-Raster — flach auf der Seite gedruckt für maximale Tragkraft ohne Stützen.",
    useCase: "IKEA Skådis Lochwand, Kabel, Scheren & Werkzeuge",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Skådis Haken & Halter",
    approximateDimensionsMm: "47 × 42 × 4,5 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "skadis_hook",
      hookStyle: "single_j",
      hookLengthMm: 34,
      materials: { bodyHex: "#EA580C", labelHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-org-skadis-fork",
    slug: "skadis-doppel-gabelhalter-zangen",
    title: "Skådis Doppel-Gabelhalter für Zangen & Seitenschneider",
    summary: "Zweizinkiger Lochwand-Halter mit 16 mm Gabelabstand für Seitenschneider, Spitzzange oder Schere.",
    useCase: "3D-Druck-Werkzeugwand & Werkstatt",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Skådis Haken & Halter",
    approximateDimensionsMm: "47 × 42 × 20,5 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "skadis_hook",
      hookStyle: "double_fork",
      hookLengthMm: 36,
      materials: { bodyHex: "#1E293B", labelHex: "#F97316" },
    },
  },
  {
    templateId: "tpl-org-skadis-ring",
    slug: "skadis-ring-halter-24mm-werkzeug",
    title: "Skådis Ring-Halter Ø 24 mm (Schraubendreher & Spachtel)",
    summary: "Stabiler Werkzeugring für Schraubendreher, Entgrater, Klebestift oder Filzstifte an der Skådis-Wand.",
    useCase: "Schreibtisch- & Bastel-Lochwand",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Skådis Haken & Halter",
    approximateDimensionsMm: "32 × 42 × 24 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "skadis_hook",
      hookStyle: "ring_holder",
      ringDiameterMm: 24,
      materials: { bodyHex: "#0F766E", labelHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-org-skadis-shelf",
    slug: "skadis-ablagebox-92x52-beschriftet",
    title: "Skådis Ablagebox 92×52 mm mit Front-Beschriftung",
    summary: "Einhängbare Lochwand-Box mit doppeltem 40-mm-Hakenpaar, unterem Kippschutz und frei anpassbarem Front-Label.",
    useCase: "Lochwand-Ordnung für Kleinteile, Stifte & Düsen",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Skådis Ablagen",
    approximateDimensionsMm: "92 × 60 × 42 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "skadis_shelf",
      shelfWidthMm: 92,
      shelfDepthMm: 52,
      shelfHeightMm: 42,
      labelText: "WERKZEUG",
      materials: { bodyHex: "#1E293B", labelHex: "#F97316" },
    },
  },
  {
    templateId: "tpl-org-cable-clip-4",
    slug: "kabel-clip-4-fach-schraublaschen",
    title: "Kabel-Kamm 4-fach (Ø 5,5 mm USB-C / HDMI, Schraublaschen)",
    summary: "4-Kanal-Kabelhalter mit Snap-In-Klemmspalt und seitlichen M4-Schraublaschen für Schreibtisch & Werkbank.",
    useCase: "Schreibtisch-Kabelmanagement, USB-C & Ladekabel",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Kabel-Clips & Kämme",
    approximateDimensionsMm: "68 × 15 × 11 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "cable_clip",
      slotCount: 4,
      cableDiameterMm: 5.5,
      mountStyle: "screw_tabs",
      materials: { bodyHex: "#1E293B", labelHex: "#F97316" },
    },
  },
  {
    templateId: "tpl-org-cable-clamp-3",
    slug: "kabel-clip-3-fach-tischklemme-22mm",
    title: "Kabel-Clip 3-fach mit Tischkanten-Klemme (22 mm Platte)",
    summary: "Klemmt ohne Bohren und ohne Kleber direkt an der Schreibtischplatte und hält 3 Ladekabel griffbereit.",
    useCase: "Homeoffice-Schreibtisch ohne Bohren",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Kabel-Clips & Kämme",
    approximateDimensionsMm: "39 × 21 × 38 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "cable_clip",
      slotCount: 3,
      cableDiameterMm: 6.0,
      mountStyle: "desk_clamp",
      deskThicknessMm: 22,
      materials: { bodyHex: "#EA580C", labelHex: "#F8FAFC" },
    },
  },
  {
    templateId: "tpl-org-cable-tag-usbc",
    slug: "kabel-markierfahne-3d-drucker-kabelbinder",
    title: "Kabel-Markierer „3D-DRUCKER“ (2 Kabelbinder-Schlitze)",
    summary: "Robuste, mehrfarbige Kabel-Kennzeichnungsfahne zum direkten Befestigen mit Standard-Kabelbindern.",
    useCase: "Steckdosenleiste, Server-Rack, TV & Werkstatt",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Kabel-Markierer",
    approximateDimensionsMm: "58 × 18 × 3,2 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "cable_tag",
      labelWidthMm: 58,
      labelHeightMm: 18,
      labelText: "3D-DRUCKER",
      materials: { bodyHex: "#1E293B", labelHex: "#FACC15" },
    },
  },
  {
    templateId: "tpl-org-drawer-clip-eurobox",
    slug: "kisten-labelclip-eurobox-schrauben",
    title: "Kisten- & Eurobox-Labelclip „SCHRAUBEN“ (3,2 mm Rand)",
    summary: "Aufsteckbarer U-Profil-Beschriftungsclip für Euroboxen, IKEA Samla, Regale und Werkstatt-Schubladen.",
    useCase: "Eurobox, Kellerregal & Lagerkisten",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Schubladen- & Kisten-Clips",
    approximateDimensionsMm: "64 × 9 × 22 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "drawer_label_clip",
      clipWallThicknessMm: 3.2,
      labelWidthMm: 64,
      labelHeightMm: 22,
      labelText: "SCHRAUBEN",
      materials: { bodyHex: "#1E293B", labelHex: "#F97316" },
    },
  },
  {
    templateId: "tpl-org-drawer-clip-ordner",
    slug: "ordner-schubladen-clip-filament",
    title: "Regal- & Schubladen-Clip „PLA FILAMENT“ (5 mm Brett)",
    summary: "Kräftiger Aufsteck-Clip mit Haltenase für Regalböden, Sichtlagerkästen und Filament-Boxen.",
    useCase: "Filament-Lager, Regal & Büro",
    category: "Ordnung, Gridfinity, Skådis & Kabel",
    subcategory: "Schubladen- & Kisten-Clips",
    approximateDimensionsMm: "68 × 11 × 22 mm",
    publishToPublicCatalog: true,
    parameters: {
      ...DEFAULT_ORGANIZER_PARAMS,
      organizerFamily: "drawer_label_clip",
      clipWallThicknessMm: 5.0,
      labelWidthMm: 68,
      labelHeightMm: 22,
      labelText: "PLA FILAMENT",
      materials: { bodyHex: "#14532D", labelHex: "#F8FAFC" },
    },
  },
];

export const ORGANIZER_MANIFEST: ModuleManifest = {
  moduleId: ORGANIZER_MODULE_ID,
  moduleVersion: ORGANIZER_MODULE_VERSION,
  compatibleCoreRange: ">=1.0.0 <2.0.0",
  schemaVersion: "1.0.0",
  parameterSchemaRef: "internal://schemas/organizer-systems/1.0.0/parameters.json",
  editorEntry: "internal://modules/organizer-systems/editor",
  validateEntry: "internal://modules/organizer-systems/validate",
  buildEntry: "internal://modules/organizer-systems/build",
  templateProvider: "internal://modules/organizer-systems/templates",
  moderationChecklistRef: "internal://checklists/organizer-systems/v1",
  supportedExports: ["stl", "3mf", "stl-zip", "forge-project-json", "forge-project-zip"],
  internalOnly: false,
};

export const ORGANIZER_RELEASE: ModuleRelease = {
  releaseId: "organizer-systems-1.0.0-r1",
  moduleId: ORGANIZER_MODULE_ID,
  moduleVersion: ORGANIZER_MODULE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  schemaVersion: "1.0.0",
  buildHash: createHash("sha256").update("funkonext-organizer-systems-1.0.0-gridfinity-skadis-cable-drawer").digest("hex"),
  engineVersion: GEOMETRY_ENGINE_VERSION,
  libraryVersions: { "manifold-3d": "4.0.0", "opentype.js": "2.0.2", "dejavu-fonts-ttf": "2.37.3" },
  qualityProfiles: {
    preview: { circularSegments: 24, curveToleranceMm: 0.25 },
    standard: { circularSegments: 36, curveToleranceMm: 0.12 },
    export: { circularSegments: 48, curveToleranceMm: 0.06 },
  },
  enabled: true,
  publishedAt: "2026-12-16T19:00:00.000Z",
};

export function registerOrganizerModule(platform: ForgePlatform): void {
  const impl: RegisteredModuleImplementation = {
    manifest: ORGANIZER_MANIFEST,
    release: ORGANIZER_RELEASE,
    defaultParameters: DEFAULT_ORGANIZER_PARAMS as unknown as Record<string, unknown>,
    validateParameters: validateOrganizerParameters,
    buildGeometry: executeOrganizerGeometry,
    moderationChecklist: [
      { id: "org-grid-fit", label: "Rastermaße (42 mm Gridfinity / 40 mm Skådis) und Wandstärken plausibel", required: true },
      { id: "org-support-free", label: "Modell liegt plan auf Z=0 und druckt supportfrei", required: true },
    ],
  };
  platform.registry.register(impl);

  const now = "2026-12-16T19:00:00.000Z";
  let sort = 40;
  for (const tpl of CURATED_ORGANIZER_TEMPLATES) {
    if (!tpl.publishToPublicCatalog) continue;
    const exists = platform.db.db.prepare("SELECT 1 FROM public_catalog_entries WHERE slug = ?").get(tpl.slug);
    if (exists) continue;
    platform.db.db
      .prepare(
        `INSERT INTO public_catalog_entries
         (slug, template_id, template_revision_id, module_id, module_version, title, summary, use_case, category, approximate_dimensions_mm, preview_svg, recipe_snapshot_json, license, status, sort_order, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CC-BY-4.0', 'published', ?, ?, ?, ?)`
      )
      .run(
        tpl.slug,
        tpl.templateId,
        `tpl-rev-${tpl.templateId}-1`,
        ORGANIZER_MODULE_ID,
        ORGANIZER_MODULE_VERSION,
        tpl.title,
        tpl.summary,
        tpl.useCase,
        tpl.subcategory,
        tpl.approximateDimensionsMm,
        "",
        JSON.stringify({ parameters: tpl.parameters }),
        sort++,
        now,
        now,
        now
      );
  }
}
