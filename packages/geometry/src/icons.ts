import { getBundledDefaultFont } from "./text.js";

export type VectorIconCategory = "garden" | "barista_craft" | "everyday_hobby";

export interface VectorIconSpec {
  id: string;
  labelDe: string;
  labelEn: string;
  category: VectorIconCategory;
  /** Original CC0-1.0 artwork created inside Funkonext Forge — NEVER copied from copyrighted ISO/norm sheets */
  license: "CC0-1.0 (Funkonext Forge Original)";
  isOfficialNormSign: false;
  /** Closed polygon loops in normalized [-1, 1] x [-1, 1] RH_Z_UP (+Y up) coordinates; EvenOdd fill */
  polygons: Array<Array<[number, number]>>;
}

function circleLoop(cx: number, cy: number, r: number, segs = 20): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([Number((cx + Math.cos(a) * r).toFixed(4)), Number((cy + Math.sin(a) * r).toFixed(4))]);
  }
  return pts;
}

function ellipseLoop(cx: number, cy: number, rx: number, ry: number, segs = 24, rotRad = 0): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const ca = Math.cos(rotRad);
  const sa = Math.sin(rotRad);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    pts.push([Number((cx + x * ca - y * sa).toFixed(4)), Number((cy + x * sa + y * ca).toFixed(4))]);
  }
  return pts;
}

function starLoop(points: number, outerR: number, innerR: number, startAngle = Math.PI / 2): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = startAngle + (i * Math.PI) / points;
    pts.push([Number((Math.cos(a) * r).toFixed(4)), Number((Math.sin(a) * r).toFixed(4))]);
  }
  return pts;
}

function heartLoop(segs = 36): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segs; i++) {
    const t = (i / segs) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([Number((x / 17.5).toFixed(4)), Number(((y + 1.5) / 17.5).toFixed(4))]);
  }
  return pts;
}

function rectLoop(cx: number, cy: number, w: number, h: number): Array<[number, number]> {
  const hw = w / 2;
  const hh = h / 2;
  return [
    [cx - hw, cy - hh],
    [cx + hw, cy - hh],
    [cx + hw, cy + hh],
    [cx - hw, cy + hh],
  ];
}

function rotatedRectLoop(cx: number, cy: number, w: number, h: number, rad: number): Array<[number, number]> {
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);
  return rectLoop(0, 0, w, h).map(([x, y]): [number, number] => [
    Number((cx + x * ca - y * sa).toFixed(4)),
    Number((cy + x * sa + y * ca).toFixed(4)),
  ]);
}

function strawberryLoops(): Array<Array<[number, number]>> {
  // Berry silhouette + leafy calyx crown + seed cutouts
  const berry: Array<[number, number]> = [
    [0, -0.95],
    [0.36, -0.68],
    [0.64, -0.22],
    [0.72, 0.22],
    [0.54, 0.52],
    [0.2, 0.56],
    [0, 0.52],
    [-0.2, 0.56],
    [-0.54, 0.52],
    [-0.72, 0.22],
    [-0.64, -0.22],
    [-0.36, -0.68],
  ];
  const crown: Array<[number, number]> = [
    [-0.52, 0.52],
    [-0.24, 0.68],
    [-0.08, 0.96],
    [0.08, 0.96],
    [0.24, 0.68],
    [0.52, 0.52],
    [0.18, 0.44],
    [0, 0.54],
    [-0.18, 0.44],
  ];
  return [
    berry,
    crown,
    circleLoop(-0.26, 0.16, 0.075, 10),
    circleLoop(0.26, 0.16, 0.075, 10),
    circleLoop(0, -0.06, 0.075, 10),
    circleLoop(-0.22, -0.34, 0.075, 10),
    circleLoop(0.22, -0.34, 0.075, 10),
  ];
}

function leafLoop(): Array<Array<[number, number]>> {
  const leaf: Array<[number, number]> = [
    [0, -0.92],
    [0.44, -0.58],
    [0.68, -0.08],
    [0.56, 0.44],
    [0, 0.94],
    [-0.56, 0.44],
    [-0.68, -0.08],
    [-0.44, -0.58],
  ];
  const vein = rectLoop(0, -0.1, 0.1, 1.32);
  return [leaf, vein];
}

function chiliLoops(): Array<Array<[number, number]>> {
  const body: Array<[number, number]> = [
    [-0.55, -0.82],
    [-0.15, -0.65],
    [0.22, -0.32],
    [0.46, 0.14],
    [0.54, 0.56],
    [0.28, 0.72],
    [0.08, 0.52],
    [0.04, 0.16],
    [-0.16, -0.24],
    [-0.44, -0.56],
  ];
  const stem: Array<[number, number]> = [
    [0.24, 0.64],
    [0.44, 0.94],
    [0.58, 0.86],
    [0.42, 0.58],
  ];
  return [body, stem];
}

function flowerLoops(): Array<Array<[number, number]>> {
  const loops: Array<Array<[number, number]>> = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    loops.push(circleLoop(Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0.34, 16));
  }
  loops.push(circleLoop(0, 0, 0.28, 16));
  return loops;
}

function sunLoops(): Array<Array<[number, number]>> {
  return [starLoop(10, 0.94, 0.58), circleLoop(0, 0, 0.34, 20)];
}

function waterDropLoop(): Array<Array<[number, number]>> {
  const pts: Array<[number, number]> = [
    [0, 0.95],
    [0.36, 0.34],
    [0.64, -0.18],
    [0.58, -0.62],
    [0.32, -0.88],
    [0, -0.95],
    [-0.32, -0.88],
    [-0.58, -0.62],
    [-0.64, -0.18],
    [-0.36, 0.34],
  ];
  return [pts];
}

function coffeeBeanLoops(): Array<Array<[number, number]>> {
  const outer = ellipseLoop(0, 0, 0.64, 0.88, 28, -0.28);
  const slit = rotatedRectLoop(0, 0, 0.14, 1.38, -0.28);
  return [outer, slit];
}

function pawLoops(): Array<Array<[number, number]>> {
  return [
    ellipseLoop(0, -0.26, 0.48, 0.38, 20),
    ellipseLoop(-0.56, 0.24, 0.18, 0.24, 14, 0.3),
    ellipseLoop(-0.2, 0.56, 0.18, 0.25, 14, 0.1),
    ellipseLoop(0.2, 0.56, 0.18, 0.25, 14, -0.1),
    ellipseLoop(0.56, 0.24, 0.18, 0.24, 14, -0.3),
  ];
}

function crownLoop(): Array<Array<[number, number]>> {
  return [[
    [-0.82, -0.62],
    [0.82, -0.62],
    [0.92, 0.44],
    [0.42, 0.04],
    [0, 0.72],
    [-0.42, 0.04],
    [-0.92, 0.44],
  ]];
}

function smileyLoops(): Array<Array<[number, number]>> {
  return [
    circleLoop(0, 0, 0.92, 28),
    circleLoop(-0.32, 0.24, 0.13, 12),
    circleLoop(0.32, 0.24, 0.13, 12),
    [
      [-0.44, -0.16],
      [-0.24, -0.44],
      [0.24, -0.44],
      [0.44, -0.16],
      [0.3, -0.1],
      [0.16, -0.3],
      [-0.16, -0.3],
      [-0.3, -0.1],
    ],
  ];
}

function snowflakeLoops(): Array<Array<[number, number]>> {
  return [
    rotatedRectLoop(0, 0, 0.18, 1.84, 0),
    rotatedRectLoop(0, 0, 0.18, 1.84, Math.PI / 3),
    rotatedRectLoop(0, 0, 0.18, 1.84, (2 * Math.PI) / 3),
  ];
}

function moonLoop(): Array<Array<[number, number]>> {
  const outer = circleLoop(0, 0, 0.86, 28);
  const inner = circleLoop(0.34, 0.14, 0.68, 24);
  return [outer, inner];
}

function boltLoop(): Array<Array<[number, number]>> {
  return [[
    [0.14, 0.96],
    [-0.56, -0.04],
    [-0.04, -0.04],
    [-0.22, -0.96],
    [0.58, 0.12],
    [0.06, 0.12],
  ]];
}

function houseLoops(): Array<Array<[number, number]>> {
  const outer: Array<[number, number]> = [
    [0, 0.92],
    [0.88, 0.14],
    [0.64, 0.14],
    [0.64, -0.84],
    [-0.64, -0.84],
    [-0.64, 0.14],
    [-0.88, 0.14],
  ];
  const door = rectLoop(0, -0.46, 0.34, 0.56);
  return [outer, door];
}

function warningHobbyLoops(): Array<Array<[number, number]>> {
  const tri: Array<[number, number]> = [
    [0, 0.92],
    [0.92, -0.78],
    [-0.92, -0.78],
  ];
  const innerTri: Array<[number, number]> = [
    [0, 0.62],
    [0.64, -0.58],
    [-0.64, -0.58],
  ];
  const bar = rectLoop(0, 0.04, 0.16, 0.58);
  const dot = circleLoop(0, -0.4, 0.1, 12);
  return [tri, innerTri, bar, dot];
}

function noEntryHobbyLoops(): Array<Array<[number, number]>> {
  return [
    circleLoop(0, 0, 0.92, 28),
    circleLoop(0, 0, 0.68, 24),
    rotatedRectLoop(0, 0, 1.56, 0.2, -Math.PI / 4),
  ];
}

function checkCircleLoops(): Array<Array<[number, number]>> {
  return [
    circleLoop(0, 0, 0.92, 28),
    [
      [-0.46, -0.02],
      [-0.14, -0.38],
      [0.5, 0.34],
      [0.36, 0.48],
      [-0.14, -0.1],
      [-0.32, 0.12],
    ],
  ];
}

function rocketLoop(): Array<Array<[number, number]>> {
  return [
    [
      [0, 0.96],
      [0.32, 0.46],
      [0.36, -0.26],
      [0.68, -0.64],
      [0.3, -0.56],
      [0.18, -0.84],
      [-0.18, -0.84],
      [-0.3, -0.56],
      [-0.68, -0.64],
      [-0.36, -0.26],
      [-0.32, 0.46],
    ],
    circleLoop(0, 0.22, 0.16, 14),
  ];
}

function catFaceLoops(): Array<Array<[number, number]>> {
  const head: Array<[number, number]> = [
    [-0.78, 0.86],
    [-0.32, 0.48],
    [0.32, 0.48],
    [0.78, 0.86],
    [0.84, 0.04],
    [0.66, -0.58],
    [0, -0.84],
    [-0.66, -0.58],
    [-0.84, 0.04],
  ];
  return [head, circleLoop(-0.3, 0.02, 0.12, 12), circleLoop(0.3, 0.02, 0.12, 12), [[-0.12, -0.22], [0.12, -0.22], [0, -0.36]]];
}

function cactusLoop(): Array<Array<[number, number]>> {
  return [[
    [-0.22, -0.92],
    [0.22, -0.92],
    [0.22, -0.18],
    [0.64, -0.18],
    [0.64, 0.42],
    [0.42, 0.42],
    [0.42, 0.04],
    [0.22, 0.04],
    [0.22, 0.88],
    [-0.22, 0.88],
    [-0.22, 0.22],
    [-0.42, 0.22],
    [-0.42, 0.56],
    [-0.64, 0.56],
    [-0.64, -0.02],
    [-0.22, -0.02],
  ]];
}

function carrotLoops(): Array<Array<[number, number]>> {
  return [
    [
      [0, -0.94],
      [0.42, 0.34],
      [0.28, 0.52],
      [-0.28, 0.52],
      [-0.42, 0.34],
    ],
    [
      [-0.22, 0.56],
      [-0.42, 0.92],
      [-0.12, 0.78],
      [0, 0.96],
      [0.12, 0.78],
      [0.42, 0.92],
      [0.22, 0.56],
    ],
  ];
}

function butterflyLoops(): Array<Array<[number, number]>> {
  return [
    ellipseLoop(-0.46, 0.28, 0.44, 0.36, 18, 0.35),
    ellipseLoop(0.46, 0.28, 0.44, 0.36, 18, -0.35),
    ellipseLoop(-0.38, -0.32, 0.32, 0.26, 16, -0.3),
    ellipseLoop(0.38, -0.32, 0.32, 0.26, 16, 0.3),
    ellipseLoop(0, 0, 0.12, 0.68, 14),
  ];
}

function footballLoops(): Array<Array<[number, number]>> {
  return [
    circleLoop(0, 0, 0.92, 28),
    starLoop(5, 0.34, 0.28, Math.PI / 2),
  ];
}

export const CURATED_VECTOR_ICONS: VectorIconSpec[] = [
  // Garden & Herbs
  { id: "strawberry", labelDe: "Erdbeere", labelEn: "Strawberry", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: strawberryLoops() },
  { id: "tomato", labelDe: "Tomate", labelEn: "Tomato", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: [circleLoop(0, -0.1, 0.74, 24), starLoop(5, 0.42, 0.18).map(([x, y]) => [x, y + 0.52])] },
  { id: "chili", labelDe: "Chili / Peperoni", labelEn: "Chili", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: chiliLoops() },
  { id: "leaf_herb", labelDe: "Kräuterblatt (Basilikum/Minze)", labelEn: "Herb Leaf", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: leafLoop() },
  { id: "flower", labelDe: "Blume / Blüte", labelEn: "Flower", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: flowerLoops() },
  { id: "sun", labelDe: "Sonne (Sonnig)", labelEn: "Sun", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: sunLoops() },
  { id: "water_drop", labelDe: "Wassertropfen (Gießen)", labelEn: "Water Drop", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: waterDropLoop() },
  { id: "cactus", labelDe: "Kaktus / Sukkulente", labelEn: "Cactus", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: cactusLoop() },
  { id: "carrot", labelDe: "Karotte / Gemüse", labelEn: "Carrot", category: "garden", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: carrotLoops() },

  // Barista & Craft
  { id: "coffee_bean", labelDe: "Kaffeebohne", labelEn: "Coffee Bean", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: coffeeBeanLoops() },
  { id: "heart", labelDe: "Herz", labelEn: "Heart", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: [heartLoop()] },
  { id: "star", labelDe: "Stern", labelEn: "Star", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: [starLoop(5, 0.94, 0.42)] },
  { id: "crown", labelDe: "Krone", labelEn: "Crown", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: crownLoop() },
  { id: "paw", labelDe: "Pfote", labelEn: "Paw", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: pawLoops() },
  { id: "smiley", labelDe: "Smiley", labelEn: "Smiley", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: smileyLoops() },
  { id: "snowflake", labelDe: "Schneeflocke", labelEn: "Snowflake", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: snowflakeLoops() },
  { id: "moon", labelDe: "Halbmond", labelEn: "Crescent Moon", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: moonLoop() },
  { id: "butterfly", labelDe: "Schmetterling", labelEn: "Butterfly", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: butterflyLoops() },
  { id: "cat_face", labelDe: "Katze", labelEn: "Cat", category: "barista_craft", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: catFaceLoops() },

  // Everyday & Hobby
  { id: "bolt", labelDe: "Blitz / Energie", labelEn: "Bolt", category: "everyday_hobby", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: boltLoop() },
  { id: "house", labelDe: "Haus / Zuhause", labelEn: "House", category: "everyday_hobby", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: houseLoops() },
  { id: "rocket", labelDe: "Rakete", labelEn: "Rocket", category: "everyday_hobby", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: rocketLoop() },
  { id: "football", labelDe: "Fußball", labelEn: "Football", category: "everyday_hobby", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: footballLoops() },
  { id: "check_circle", labelDe: "Häkchen / OK", labelEn: "Checkmark", category: "everyday_hobby", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: checkCircleLoops() },
  { id: "warning_hobby", labelDe: "Achtung (Alltagssymbol)", labelEn: "Attention (Hobby)", category: "everyday_hobby", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: warningHobbyLoops() },
  { id: "no_entry_hobby", labelDe: "Stopp / Bitte nicht (Alltag)", labelEn: "No / Do Not (Hobby)", category: "everyday_hobby", license: "CC0-1.0 (Funkonext Forge Original)", isOfficialNormSign: false, polygons: noEntryHobbyLoops() },
];

export function getCuratedVectorIcon(id: string): VectorIconSpec | null {
  return CURATED_VECTOR_ICONS.find((ic) => ic.id === id) ?? null;
}

export function scaleIconPolygonsMm(
  icon: VectorIconSpec,
  radiusMm: number,
  centerX = 0,
  centerY = 0,
  mirrorX = false
): Array<Array<[number, number]>> {
  return icon.polygons.map((poly) =>
    poly.map(([x, y]): [number, number] => [
      centerX + (mirrorX ? -x : x) * radiusMm,
      centerY + y * radiusMm,
    ])
  );
}

/**
 * Generates curved circular arc-text 2D polygons in millimeters (top or bottom arc, optionally mirrored for stamps!).
 * Uses the bundled opentype DejaVuSans-Bold font so preview and 3D export stay 100 % identical.
 */
export function buildArcTextPolygonsMm(input: {
  text: string;
  radiusMm: number;
  fontSizeMm: number;
  position: "top" | "bottom";
  mirrorX?: boolean;
  letterSpacingMm?: number;
}): Array<Array<[number, number]>> {
  const clean = input.text.normalize("NFC").trim();
  if (!clean || input.radiusMm < 3 || input.fontSizeMm < 1.5) return [];

  const { font } = getBundledDefaultFont();
  const unitsPerEm = (font as unknown as { unitsPerEm: number }).unitsPerEm || 2048;
  const scale = input.fontSizeMm / unitsPerEm;
  const spacing = input.letterSpacingMm ?? input.fontSizeMm * 0.08;
  const chars = [...clean];

  const advances = chars.map((ch) => {
    const g = font.charToGlyph(ch) as unknown as { advanceWidth?: number };
    return (g.advanceWidth ?? unitsPerEm * 0.5) * scale;
  });
  const totalWidth = advances.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  const maxArcLen = Math.PI * input.radiusMm * 0.92;
  const fitScale = totalWidth > maxArcLen && totalWidth > 0.1 ? maxArcLen / totalWidth : 1;
  const effFontSize = input.fontSizeMm * fitScale;
  const effAdvances = advances.map((a) => a * fitScale);
  const effSpacing = spacing * fitScale;
  const effTotalWidth = effAdvances.reduce((a, b) => a + b, 0) + effSpacing * Math.max(0, chars.length - 1);
  const totalAngle = effTotalWidth / input.radiusMm;

  const allPolys: Array<Array<[number, number]>> = [];
  let cursorDist = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const adv = effAdvances[i]!;
    const midDist = cursorDist + adv / 2;
    cursorDist += adv + effSpacing;
    if (ch === " ") continue;

    // Top arc goes left-to-right clockwise around +Y (PI/2); bottom arc goes left-to-right counter-clockwise around -Y (-PI/2)
    const theta =
      input.position === "top"
        ? Math.PI / 2 + totalAngle / 2 - midDist / input.radiusMm
        : -Math.PI / 2 - totalAngle / 2 + midDist / input.radiusMm;

    const glyphPath = font.getPath(ch, -adv / 2, effFontSize * 0.34, effFontSize);
    const glyphPolys: Array<Array<[number, number]>> = [];
    let current: Array<[number, number]> = [];
    let lx = 0;
    let ly = 0;
    for (const cmd of glyphPath.commands as any[]) {
      if (cmd.type === "M") {
        if (current.length >= 3) glyphPolys.push(current);
        current = [[cmd.x, -cmd.y]];
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "L") {
        current.push([cmd.x, -cmd.y]);
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "Q") {
        for (let s = 1; s <= 5; s++) {
          const t = s / 5;
          const u = 1 - t;
          const px = u * u * lx + 2 * u * t * cmd.x1 + t * t * cmd.x;
          const py = u * u * ly + 2 * u * t * cmd.y1 + t * t * cmd.y;
          current.push([px, -py]);
        }
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "C") {
        for (let s = 1; s <= 6; s++) {
          const t = s / 6;
          const u = 1 - t;
          const px = u * u * u * lx + 3 * u * u * t * cmd.x1 + 3 * u * t * t * cmd.x2 + t * t * t * cmd.x;
          const py = u * u * u * ly + 3 * u * u * t * cmd.y1 + 3 * u * t * t * cmd.y2 + t * t * t * cmd.y;
          current.push([px, -py]);
        }
        lx = cmd.x;
        ly = cmd.y;
      } else if (cmd.type === "Z") {
        if (current.length >= 3) glyphPolys.push(current);
        current = [];
      }
    }
    if (current.length >= 3) glyphPolys.push(current);

    const rot = input.position === "top" ? theta - Math.PI / 2 : theta + Math.PI / 2;
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    const cx = Math.cos(theta) * input.radiusMm;
    const cy = Math.sin(theta) * input.radiusMm;

    for (const poly of glyphPolys) {
      const placed = poly.map(([px, py]): [number, number] => {
        let wx = cx + px * ca - py * sa;
        const wy = cy + px * sa + py * ca;
        if (input.mirrorX) wx = -wx;
        return [wx, wy];
      });
      if (placed.length >= 3) allPolys.push(placed);
    }
  }

  return allPolys;
}
