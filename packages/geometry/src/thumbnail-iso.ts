import { getCuratedVectorIcon } from "./icons.js";

/**
 * True Isometric 3D CAD Preview Renderer (pure deterministic SVG, zero WebGL).
 * Renders accurate 3D-projected geometry, directional face shading, real CC0 icons,
 * text labels, dividers, hinges, mushroom pins, handles, and multi-brick assemblies
 * directly from each model's actual parameters so collection thumbnails unmistakably
 * depict the exact 3D model behind every card.
 */

const COS30 = 0.8660254;
const SIN30 = 0.5;

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function shadeHex(hex: string, factor: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#64748b";
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const adj = (c: number) =>
    clamp(Math.round(factor >= 0 ? c + (255 - c) * factor : c * (1 + factor)), 0, 255)
      .toString(16)
      .padStart(2, "0");
  return `#${adj(r)}${adj(g)}${adj(b)}`;
}

interface IsoCam {
  cx: number;
  cy: number;
  scale: number;
}

function iso(x: number, y: number, z: number, cam: IsoCam): [number, number] {
  return [
    Number((cam.cx + (x - y) * COS30 * cam.scale).toFixed(2)),
    Number((cam.cy + (x + y) * SIN30 * cam.scale - z * cam.scale).toFixed(2)),
  ];
}

function ptsAttr(pts: Array<[number, number]>): string {
  return pts.map(([x, y]) => `${x},${y}`).join(" ");
}

/** Draw a shaded 3D isometric axis-aligned box from (x0,y0,z0) to (x1,y1,z1) */
function isoBox(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  color: string,
  cam: IsoCam,
  strokeOpacity = 0.35
): string {
  const top = [iso(x0, y0, z1, cam), iso(x1, y0, z1, cam), iso(x1, y1, z1, cam), iso(x0, y1, z1, cam)];
  const right = [iso(x1, y0, z0, cam), iso(x1, y1, z0, cam), iso(x1, y1, z1, cam), iso(x1, y0, z1, cam)];
  const left = [iso(x0, y1, z0, cam), iso(x1, y1, z0, cam), iso(x1, y1, z1, cam), iso(x0, y1, z1, cam)];
  const stroke = `rgba(15,23,42,${strokeOpacity})`;
  return (
    `<polygon points="${ptsAttr(left)}" fill="${shadeHex(color, -0.18)}" stroke="${stroke}" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<polygon points="${ptsAttr(right)}" fill="${shadeHex(color, -0.34)}" stroke="${stroke}" stroke-width="0.7" stroke-linejoin="round"/>` +
    `<polygon points="${ptsAttr(top)}" fill="${shadeHex(color, 0.12)}" stroke="${stroke}" stroke-width="0.7" stroke-linejoin="round"/>`
  );
}

/** Draw an extruded 3D isometric prism from a closed 2D polygon in XY (z0 -> z1) */
function isoPrism(
  poly: Array<[number, number]>,
  z0: number,
  z1: number,
  color: string,
  cam: IsoCam,
  stroke = "rgba(15,23,42,0.38)"
): string {
  if (poly.length < 3) return "";
  const n = poly.length;
  const sideQuads: Array<{ depth: number; svg: string }> = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const mx = (a[0] + b[0]) * 0.5;
    const my = (a[1] + b[1]) * 0.5;
    // Outward normal angle to shade side walls naturally
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len;
    const ny = -dx / len;
    // Visible from front-isometric camera direction (+1, +1)
    const viewDot = (nx + ny) * 0.707;
    if (viewDot < -0.15) continue;
    const shade = clamp(-0.28 + (nx - ny) * 0.12, -0.42, -0.08);
    const quad = [iso(a[0], a[1], z0, cam), iso(b[0], b[1], z0, cam), iso(b[0], b[1], z1, cam), iso(a[0], a[1], z1, cam)];
    sideQuads.push({
      depth: mx + my,
      svg: `<polygon points="${ptsAttr(quad)}" fill="${shadeHex(color, shade)}" stroke="${stroke}" stroke-width="0.45" stroke-linejoin="round"/>`,
    });
  }
  sideQuads.sort((a, b) => a.depth - b.depth);
  const topPts = poly.map(([x, y]) => iso(x, y, z1, cam));
  return (
    sideQuads.map((q) => q.svg).join("") +
    `<polygon points="${ptsAttr(topPts)}" fill="${shadeHex(color, 0.12)}" stroke="${stroke}" stroke-width="0.75" stroke-linejoin="round"/>`
  );
}

/** Draw a 3D isometric cylinder centered at (cx, cy), z0..z1, radius r */
function isoCylinder(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rx: number,
  ry: number,
  color: string,
  cam: IsoCam,
  segs = 18
): string {
  const poly: Array<[number, number]> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    poly.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return isoPrism(poly, z0, z1, color, cam);
}

/** Generate standard 2D shape outline polygon centered at (0,0) */
function shapePoly(shape: string, w: number, h: number, segs = 24): Array<[number, number]> {
  if (shape === "circle" || shape === "round") {
    return Array.from({ length: segs }, (_, i): [number, number] => {
      const a = (i / segs) * Math.PI * 2;
      return [Math.cos(a) * (w / 2), Math.sin(a) * (h / 2)];
    });
  }
  if (shape === "ellipse") {
    return Array.from({ length: segs }, (_, i): [number, number] => {
      const a = (i / segs) * Math.PI * 2;
      return [Math.cos(a) * (w / 2), Math.sin(a) * (h / 2)];
    });
  }
  if (shape === "hexagon") {
    return Array.from({ length: 6 }, (_, i): [number, number] => {
      const a = (i / 6) * Math.PI * 2;
      return [Math.cos(a) * (w / 2), Math.sin(a) * (h / 2)];
    });
  }
  if (shape === "heart") {
    return Array.from({ length: 28 }, (_, i): [number, number] => {
      const t = (i / 28) * Math.PI * 2;
      const x = (16 * Math.sin(t) ** 3) / 17.5;
      const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 1.5) / 17.5;
      return [x * (w / 2), y * (h / 2)];
    });
  }
  if (shape === "candy") {
    const hw = w * 0.34;
    const hh = h * 0.42;
    return [
      [-hw, -hh], [hw, -hh], [w * 0.5, -hh * 1.15], [w * 0.44, 0], [w * 0.5, hh * 1.15],
      [hw, hh], [-hw, hh], [-w * 0.5, hh * 1.15], [-w * 0.44, 0], [-w * 0.5, -hh * 1.15],
    ];
  }
  if (shape === "puzzle") {
    const hw = w * 0.46;
    const hh = h * 0.46;
    const n = Math.min(w, h) * 0.14;
    return [
      [-hw, -hh], [-n, -hh], [-n * 1.2, -hh - n], [n * 1.2, -hh - n], [n, -hh], [hw, -hh],
      [hw, -n], [hw + n, -n * 1.2], [hw + n, n * 1.2], [hw, n], [hw, hh],
      [-hw, hh], [-hw, n], [-hw + n * 0.9, n * 1.1], [-hw + n * 0.9, -n * 1.1], [-hw, -n],
    ];
  }
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(w, h) * 0.14;
  const pts: Array<[number, number]> = [];
  const corners = [
    { cx: hw - r, cy: -hh + r, a0: -Math.PI / 2, a1: 0 },
    { cx: hw - r, cy: hh - r, a0: 0, a1: Math.PI / 2 },
    { cx: -hw + r, cy: hh - r, a0: Math.PI / 2, a1: Math.PI },
    { cx: -hw + r, cy: -hh + r, a0: Math.PI, a1: 1.5 * Math.PI },
  ];
  for (const c of corners) {
    for (let i = 0; i <= 3; i++) {
      const a = c.a0 + (c.a1 - c.a0) * (i / 3);
      pts.push([c.cx + Math.cos(a) * r, c.cy + Math.sin(a) * r]);
    }
  }
  return pts;
}

/** Project a real CC0 vector icon onto a 3D horizontal surface at Z */
function isoIconOnPlane(
  iconId: string,
  cx: number,
  cy: number,
  z: number,
  radius: number,
  fill: string,
  cam: IsoCam
): string {
  const icon = getCuratedVectorIcon(iconId);
  if (!icon) return "";
  const paths = icon.polygons
    .map((poly) => {
      const p2d = poly.map(([ix, iy]) => iso(cx + ix * radius, cy - iy * radius, z, cam));
      return `M${p2d.map(([x, y]) => `${x},${y}`).join("L")}Z`;
    })
    .join(" ");
  return `<path d="${paths}" fill="${fill}" fill-rule="evenodd" stroke="rgba(15,23,42,0.35)" stroke-width="0.5"/>`;
}

/** Project an isometric text label aligned along the X axis of a 3D top face */
function isoLabel(
  text: string,
  cx: number,
  cy: number,
  z: number,
  fontSize: number,
  fill: string,
  cam: IsoCam,
  axis: "x" | "y" = "x"
): string {
  const clean = text.trim().slice(0, 18);
  if (!clean) return "";
  const [px, py] = iso(cx, cy, z, cam);
  // Isometric X-axis projects to (+0.866, +0.5); Y-axis projects to (-0.866, +0.5) without mirroring (det > 0)
  const transform =
    axis === "x"
      ? `translate(${px},${py}) matrix(0.866, 0.5, -0.866, 0.5, 0, 0)`
      : `translate(${px},${py}) matrix(-0.866, 0.5, -0.866, -0.5, 0, 0)`;
  return `<text transform="${transform}" text-anchor="middle" dominant-baseline="central" fill="${fill}" font-family="Segoe UI,Inter,sans-serif" font-weight="800" font-size="${fontSize}">${esc(clean)}</text>`;
}

/** CAD Blueprint studio wrapper matching our real Viewport3D aesthetic */
function wrapCadStage(bodySvg: string, tagLeft: string, _tagRight: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" width="320" height="200">` +
    `<defs>` +
    `<radialGradient id="bg" cx="50%" cy="46%" r="68%"><stop offset="0%" stop-color="#2e3d52"/><stop offset="100%" stop-color="#151e2b"/></radialGradient>` +
    `<pattern id="g" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0L0 0 0 20" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="0.7"/></pattern>` +
    `</defs>` +
    `<rect width="320" height="200" fill="url(#bg)"/>` +
    `<rect width="320" height="200" fill="url(#g)"/>` +
    `<ellipse cx="160" cy="156" rx="116" ry="26" fill="rgba(5,10,20,0.4)"/>` +
    `<g transform="translate(160,108) scale(1.26) translate(-160,-108)">${bodySvg}</g>` +
    `<rect x="10" y="10" width="${Math.min(198, 16 + tagLeft.length * 6.0)}" height="22" rx="6" fill="rgba(15,23,42,0.78)" stroke="rgba(148,163,184,0.28)" stroke-width="0.8"/>` +
    `<text x="18" y="24.5" fill="#fdba74" font-family="Segoe UI,Inter,sans-serif" font-size="10.5" font-weight="700">${esc(tagLeft.slice(0, 30))}</text>` +
    `</svg>`
  );
}

/* ============================================================================
 * MODULE-SPECIFIC 3D ISOMETRIC RENDERERS
 * ============================================================================ */

function renderHingeBoxIso(p: Record<string, any>, dimsLabel: string): string {
  const cBox = p.materials?.boxHex || "#F1ECE1";
  const cLid = p.materials?.lidAccentHex || "#1E293B";
  const cMotif = p.materials?.motifHex || "#F97316";
  const shape = String(p.boxShape || "rounded_rect");
  const mode = String(p.outputMode || "print_in_place");

  if (mode === "test_hinge") {
    const cam: IsoCam = { cx: 160, cy: 112, scale: 2.3 };
    let out = "";
    out += isoBox(-22, -13, 0, -3, 13, 8, cBox, cam);
    out += isoBox(3, -13, 0, 22, 13, 8, cLid, cam);
    for (let i = -10; i <= 10; i += 5) {
      out += isoCylinder(0, i, 2, 7.5, 3.2, 2.2, i % 10 === 0 ? cBox : cLid, cam, 12);
    }
    return wrapCadStage(out, "25 mm Testscharnier", dimsLabel);
  }

  const w = clamp(Number(p.widthMm) || 62, 30, 130);
  const d = clamp(Number(p.depthMm) || 46, 26, 90);
  const bh = clamp(Number(p.baseHeightMm) || 18, 8, 42);
  const lh = clamp(Number(p.lidHeightMm) || 10, 6, 30);
  const maxSpan = Math.max(w, d * 2 + 12);
  const cam: IsoCam = { cx: 162, cy: 116, scale: 112 / maxSpan };

  const halfGap = d / 2 + 5;
  const baseOutline = shapePoly(shape, w, d).map(([x, y]): [number, number] => [x, y + halfGap]);
  const baseInner = shapePoly(shape, w * 0.84, d * 0.84).map(([x, y]): [number, number] => [x, y + halfGap]);
  const lidOutline = shapePoly(shape, w, d).map(([x, y]): [number, number] => [x, y - halfGap]);

  let out = "";
  // Lid (back half, -Y)
  out += isoPrism(lidOutline, 0, lh, cLid, cam);
  // Lid Face-Down motif / icon on lid top
  if (p.lidIconId) {
    out += isoIconOnPlane(String(p.lidIconId), 0, -halfGap, lh + 0.4, Math.min(w, d) * 0.28, cMotif, cam);
  }
  if (p.lidText) {
    out += isoLabel(String(p.lidText), 0, -halfGap + (p.lidIconId ? d * 0.24 : 0), lh + 0.6, Math.min(14, w * 0.18 * cam.scale), cMotif, cam);
  }

  // 5-knuckle hinge along Y = 0
  const kCount = 5;
  const kSpan = w * 0.56;
  for (let i = 0; i < kCount; i++) {
    const kx = -kSpan / 2 + (i + 0.5) * (kSpan / kCount);
    out += isoBox(kx - kSpan / (kCount * 2.3), -3.2, 0, kx + kSpan / (kCount * 2.3), 3.2, Math.min(bh, lh) * 0.72, i % 2 === 0 ? cBox : cLid, cam);
  }

  // Base (front half, +Y) with visible hollow recessed interior!
  out += isoPrism(baseOutline, 0, bh, cBox, cam);
  const innerTopPts = baseInner.map(([x, y]) => iso(x, y, bh, cam));
  out += `<polygon points="${ptsAttr(innerTopPts)}" fill="${shadeHex(cBox, -0.32)}" stroke="rgba(15,23,42,0.45)" stroke-width="0.7"/>`;

  // Internal Dividers inside base cavity!
  const div = String(p.dividerLayout || "open");
  if (div === "grid_2x1" || div === "grid_2x2") {
    out += isoBox(-1.1, halfGap - d * 0.39, bh * 0.35, 1.1, halfGap + d * 0.39, bh - 0.5, cBox, cam);
  }
  if (div === "grid_2x2") {
    out += isoBox(-w * 0.39, halfGap - 1.1, bh * 0.35, w * 0.39, halfGap + 1.1, bh - 0.5, cBox, cam);
  }
  if (div === "pill_7day") {
    for (let i = 1; i < 7; i++) {
      const x = -w * 0.4 + (i / 7) * w * 0.8;
      out += isoBox(x - 0.7, halfGap - d * 0.38, bh * 0.35, x + 0.7, halfGap + d * 0.38, bh - 0.5, cBox, cam);
    }
  }
  if (div === "sd_cards") {
    for (let i = -1; i <= 1; i++) {
      const y = halfGap + i * (d * 0.22);
      out += isoBox(-w * 0.34, y - 1.2, bh * 0.45, w * 0.34, y + 1.2, bh - 0.4, cLid, cam);
    }
  }

  // Latch clip on front edge
  if (p.latchKind === "snap_clip" || p.latchKind === "keychain_loop") {
    out += isoBox(-6, halfGap + d / 2 - 1, bh * 0.35, 6, halfGap + d / 2 + 3.2, bh, cMotif, cam);
  }
  if (p.latchKind === "keychain_loop") {
    out += isoCylinder(w / 2 + 4, halfGap, 0, 4, 5, 5, cBox, cam, 12);
  }

  const shapeLabel: Record<string, string> = {
    rounded_rect: "Klappbox",
    circle: "Rund-Klappbox",
    hexagon: "Hexagon-Box",
    heart: "Herz-Klappbox",
    puzzle: "Puzzle-Box",
    candy: "Bonbon-Box",
  };
  return wrapCadStage(out, `${shapeLabel[shape] || "Hinge Box"}${div !== "open" ? ` · ${div}` : ""}`, dimsLabel);
}

function drawIsoBrick(
  x0: number,
  y0: number,
  z0: number,
  sx: number,
  sy: number,
  platesH: number,
  kind: string,
  color: string,
  cam: IsoCam,
  labelText?: string
): string {
  const bw = sx * 8;
  const bd = sy * 8;
  const bh = platesH * 3.2;
  let out = "";

  if (kind === "round") {
    out += isoCylinder(x0 + bw / 2, y0 + bd / 2, z0, z0 + bh, bw * 0.49, bd * 0.49, color, cam, 18);
  } else if (kind === "slope") {
    // Draw lower skirt + sloped wedge
    out += isoBox(x0 + 0.15, y0 + 0.15, z0, x0 + bw - 0.15, y0 + bd - 0.15, z0 + 1.8, color, cam);
    const p1 = iso(x0 + 0.15, y0 + 0.15, z0 + bh, cam);
    const p2 = iso(x0 + bw - 0.15, y0 + 0.15, z0 + bh, cam);
    const p3 = iso(x0 + bw - 0.15, y0 + bd - 0.15, z0 + 1.8, cam);
    const p4 = iso(x0 + 0.15, y0 + bd - 0.15, z0 + 1.8, cam);
    const p5 = iso(x0 + bw - 0.15, y0 + 0.15, z0 + 1.8, cam);
    out += `<polygon points="${ptsAttr([p2, p5, p3])}" fill="${shadeHex(color, -0.32)}" stroke="rgba(15,23,42,0.35)" stroke-width="0.6"/>`;
    out += `<polygon points="${ptsAttr([p1, p2, p3, p4])}" fill="${shadeHex(color, 0.06)}" stroke="rgba(15,23,42,0.35)" stroke-width="0.6"/>`;
  } else {
    out += isoBox(x0 + 0.15, y0 + 0.15, z0, x0 + bw - 0.15, y0 + bd - 0.15, z0 + bh, color, cam);
  }

  // Technic pin holes on side face
  if (kind === "technic") {
    for (let i = 0; i < Math.max(sx, sy); i++) {
      const [hx, hy] =
        sx >= sy
          ? iso(x0 + (i + 0.5) * 8, y0 + bd, z0 + bh * 0.5, cam)
          : iso(x0 + bw, y0 + (i + 0.5) * 8, z0 + bh * 0.5, cam);
      out += `<ellipse cx="${hx}" cy="${hy}" rx="${Math.max(1.8, 2.2 * cam.scale)}" ry="${Math.max(2.1, 2.5 * cam.scale)}" fill="#0f172a" stroke="rgba(255,255,255,0.22)" stroke-width="0.5"/>`;
    }
  }

  // Top studs (unless smooth tile / slope)
  if (kind !== "tile" && kind !== "labeled_tile" && kind !== "slope") {
    for (let dx = 0; dx < sx; dx++) {
      for (let dy = 0; dy < sy; dy++) {
        out += isoCylinder(x0 + (dx + 0.5) * 8, y0 + (dy + 0.5) * 8, z0 + bh, z0 + bh + 1.7, 2.4, 2.4, color, cam, 10);
      }
    }
  }

  if (kind === "labeled_tile" && labelText) {
    out += isoLabel(labelText, x0 + bw / 2, y0 + bd / 2, z0 + bh + 0.2, Math.min(11, 5.5 * cam.scale), "#F97316", cam);
  }

  return out;
}

function renderBrickBuilderIso(p: Record<string, any>, dimsLabel: string): string {
  const mode = String(p.mode || "single_brick");
  if (mode === "calibration_pair") {
    const cam: IsoCam = { cx: 160, cy: 118, scale: 2.35 };
    let out = "";
    out += drawIsoBrick(-22, -8, 0, 2, 2, 3, "brick", "#F97316", cam);
    out += drawIsoBrick(6, -8, 0, 2, 2, 3, "brick", "#334155", cam);
    return wrapCadStage(out, "2×2 Kalibrierpaar (8 mm)", dimsLabel);
  }

  if (mode === "assembly_set" && Array.isArray(p.bricks) && p.bricks.length > 0) {
    const bricks = p.bricks as Array<Record<string, any>>;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = 0;
    for (const b of bricks) {
      const rot = Number(b.rotationDeg) || 0;
      const sx = rot === 90 || rot === 270 ? Number(b.studsY) || 2 : Number(b.studsX) || 2;
      const sy = rot === 90 || rot === 270 ? Number(b.studsX) || 2 : Number(b.studsY) || 2;
      const x = Number(b.x) || 0;
      const y = Number(b.y) || 0;
      const z = Number(b.z) || 0;
      const ph = Number(b.platesH) || 3;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + sx);
      maxY = Math.max(maxY, y + sy);
      maxZ = Math.max(maxZ, z + ph);
    }
    const spanXY = Math.max((maxX - minX) * 8, (maxY - minY) * 8, 24);
    const spanZ = Math.max(maxZ * 3.2, 16);
    const scale = clamp(104 / Math.max(spanXY, spanZ * 1.45), 0.75, 2.6);
    const midX = ((minX + maxX) * 0.5) * 8;
    const midY = ((minY + maxY) * 0.5) * 8;
    const cam: IsoCam = { cx: 160, cy: 118 + spanZ * scale * 0.28, scale };

    // True 3D Painter's Algorithm sorting back-to-front then bottom-to-top
    const sorted = [...bricks].sort((a, b) => {
      const za = Number(a.z) || 0;
      const zb = Number(b.z) || 0;
      if (za !== zb) return za - zb;
      return (Number(a.x) || 0) + (Number(a.y) || 0) - ((Number(b.x) || 0) + (Number(b.y) || 0));
    });

    let out = "";
    for (const b of sorted) {
      const rot = Number(b.rotationDeg) || 0;
      const sx = rot === 90 || rot === 270 ? Number(b.studsY) || 2 : Number(b.studsX) || 2;
      const sy = rot === 90 || rot === 270 ? Number(b.studsX) || 2 : Number(b.studsY) || 2;
      out += drawIsoBrick(
        (Number(b.x) || 0) * 8 - midX,
        (Number(b.y) || 0) * 8 - midY,
        (Number(b.z) || 0) * 3.2,
        sx,
        sy,
        Number(b.platesH) || 3,
        String(b.kind || "brick"),
        String(b.colorHex || "#F97316"),
        cam,
        b.labelText ? String(b.labelText) : undefined
      );
    }
    return wrapCadStage(out, `Bauset · ${bricks.length} Steine`, dimsLabel);
  }

  // Single Brick
  const sb = p.singleBrick || {};
  const sx = clamp(Number(sb.studsX) || 2, 1, 16);
  const sy = clamp(Number(sb.studsY) || 4, 1, 16);
  const ph = clamp(Number(sb.platesH) || 3, 1, 12);
  const kind = String(sb.kind || "brick");
  const maxDim = Math.max(sx * 8, sy * 8, ph * 3.2 * 1.4, 24);
  const scale = clamp(106 / maxDim, 0.9, 3.0);
  const cam: IsoCam = { cx: 160, cy: 118, scale };
  const out = drawIsoBrick(-sx * 4, -sy * 4, 0, sx, sy, ph, kind, String(sb.colorHex || "#F97316"), cam, sb.labelText);
  return wrapCadStage(out, `Baustein ${sx}×${sy} (${kind})`, dimsLabel);
}

function renderStampCraftIso(p: Record<string, any>, dimsLabel: string): string {
  const kind = String(p.craftKind || "makers_mark");
  const c1 = p.materials?.primaryHex || "#1E293B";
  const c2 = p.materials?.secondaryHex || "#F97316";
  const c3 = p.materials?.accentHex || "#F8FAFC";
  const shape = String(p.shape || "circle");

  if (kind === "makers_mark") {
    const cam: IsoCam = { cx: 160, cy: 122, scale: 1.85 };
    let out = "";
    // Left: 3D Stamp Head with raised rim + CC0 icon + text
    const headPoly = shapePoly(shape, 40, 40).map(([x, y]): [number, number] => [x - 24, y]);
    out += isoPrism(headPoly, 0, 7, c2, cam);
    const rimPoly = shapePoly(shape, 34, 34).map(([x, y]): [number, number] => [x - 24, y]);
    out += `<polygon points="${ptsAttr(rimPoly.map(([x, y]) => iso(x, y, 7.6, cam)))}" fill="none" stroke="${c1}" stroke-width="1.6"/>`;
    if (p.iconId) out += isoIconOnPlane(String(p.iconId), -24, 0, 8.2, 10, c1, cam);
    if (p.primaryText) out += isoLabel(String(p.primaryText), -24, -12, 8.2, 6.2, c1, cam);
    if (p.secondaryText) out += isoLabel(String(p.secondaryText), -24, 12, 8.2, 5.5, c1, cam);
    // Right: Lathe-turned ergonomic handle stacked cylinders
    out += isoCylinder(24, 0, 0, 12, 14, 14, c1, cam, 18);
    out += isoCylinder(24, 0, 12, 26, 9, 9, c1, cam, 16);
    out += isoCylinder(24, 0, 26, 40, 15, 15, c1, cam, 18);
    out += isoCylinder(24, 0, 40, 46, 10, 10, c1, cam, 16);
    return wrapCadStage(out, "Maker's Mark Stempel", dimsLabel);
  }

  if (kind === "plant_marker") {
    const cam: IsoCam = { cx: 162, cy: 108, scale: 1.55 };
    let out = "";
    // V-ribbed Stake extending in +Y
    const stake: Array<[number, number]> = [[-8, 12], [8, 12], [5, 48], [0, 58], [-5, 48]];
    out += isoPrism(stake, 0, 3.2, c1, cam);
    // Sign head
    const head = shapePoly("rounded_rect", 62, 34).map(([x, y]): [number, number] => [x, y - 6]);
    out += isoPrism(head, 0, 3.6, c1, cam);
    if (p.iconId) out += isoIconOnPlane(String(p.iconId), -18, -6, 4.3, 10.5, c2, cam);
    out += isoLabel(String(p.primaryText || "Pflanze"), 8, -11, 4.5, 9.5, c3, cam);
    if (p.secondaryText) out += isoLabel(String(p.secondaryText), 8, 2, 4.5, 6.8, c2, cam);
    return wrapCadStage(out, "Pflanzenschild (3D)", dimsLabel);
  }

  if (kind === "barista_stencil") {
    const cam: IsoCam = { cx: 158, cy: 112, scale: 1.5 };
    let out = "";
    // Handle tab
    out += isoBox(34, -9, 0, 56, 9, 2.2, c1, cam);
    // Disc
    out += isoCylinder(-6, 0, 0, 2.4, 42, 42, c1, cam, 28);
    // Pierced motif cutout (bright coffee/foam contrast)
    out += isoIconOnPlane(String(p.iconId || "coffee_bean"), -6, 0, 2.7, 22, "#fef3c7", cam);
    // Bridge bars across cutout
    const b1 = iso(-28, 0, 2.8, cam);
    const b2 = iso(16, 0, 2.8, cam);
    out += `<line x1="${b1[0]}" y1="${b1[1]}" x2="${b2[0]}" y2="${b2[1]}" stroke="${shadeHex(c1, 0.12)}" stroke-width="2.6"/>`;
    return wrapCadStage(out, "Barista-Schablone", dimsLabel);
  }

  if (kind === "cookie_cutter") {
    const cam: IsoCam = { cx: 160, cy: 118, scale: 1.45 };
    let out = "";
    const outer = shapePoly(shape, 52, 52).map(([x, y]): [number, number] => [x - 24, y]);
    const inner = shapePoly(shape, 44, 44).map(([x, y]): [number, number] => [x - 24, y]);
    out += isoPrism(outer, 0, 14, c1, cam);
    out += `<polygon points="${ptsAttr(inner.map(([x, y]) => iso(x, y, 14, cam)))}" fill="#1b2433" stroke="rgba(15,23,42,0.5)" stroke-width="0.8"/>`;
    if (p.includeInnerStamp !== false) {
      const stamp = shapePoly(shape, 40, 40).map(([x, y]): [number, number] => [x + 28, y]);
      out += isoPrism(stamp, 0, 5, c2, cam);
      if (p.iconId) out += isoIconOnPlane(String(p.iconId), 28, 0, 5.8, 11, c1, cam);
      if (p.primaryText) out += isoLabel(String(p.primaryText), 28, 8, 6.0, 7, c1, cam);
    }
    return wrapCadStage(out, "Ausstecher + Stempel", dimsLabel);
  }

  if (kind === "clay_mold") {
    const cam: IsoCam = { cx: 160, cy: 118, scale: 1.55 };
    let out = "";
    out += isoBox(-48, -24, 0, -4, 24, 12, c1, cam);
    out += isoBox(4, -24, 0, 48, 24, 12, c2, cam);
    out += isoBox(-4, -14, 1, 4, 14, 8, "#64748b", cam);
    out += isoIconOnPlane(String(p.iconId || "star"), -26, 0, 12.3, 12, "#0f172a", cam);
    out += isoIconOnPlane(String(p.iconId || "star"), 26, 0, 12.3, 12, "#0f172a", cam);
    return wrapCadStage(out, "Knet-Klappform (2-tlg.)", dimsLabel);
  }

  if (kind === "pattern_roller") {
    const cam: IsoCam = { cx: 160, cy: 116, scale: 1.5 };
    let out = "";
    if (p.outputMode === "embossing_folder") {
      // 2-plate open embossing folder + Plotter Card SVG callout
      out += isoBox(-46, -24, 0, -2, 24, 3.5, c1, cam);
      out += isoBox(2, -24, 0, 46, 24, 3.5, c2, cam);
      out += isoBox(-2, -16, 0.5, 2, 16, 3.2, "#94a3b8", cam);
      out += isoLabel(String(p.primaryText || "PRÄGE"), -24, 0, 4.1, 8, c3, cam);
      // Plotter dashed cut-card outline badge
      const cPts = [iso(8, -18, 4, cam), iso(40, -18, 4, cam), iso(40, 18, 4, cam), iso(8, 18, 4, cam)];
      out += `<polygon points="${ptsAttr(cPts)}" fill="none" stroke="#f87171" stroke-width="1.3" stroke-dasharray="4 2"/>`;
      return wrapCadStage(out, "Prägeordner + Plotter", dimsLabel);
    }
    // 3D cylindrical textured roller + U-handle
    out += isoCylinder(-16, 0, 0, 38, 18, 18, c1, cam, 20);
    for (let z = 6; z <= 32; z += 8) {
      out += isoCylinder(-16, 0, z, z + 2.5, 19.8, 19.8, c3, cam, 16);
    }
    out += isoBox(16, -8, 0, 42, 8, 10, c2, cam);
    out += isoCylinder(28, 0, 10, 34, 6, 6, c2, cam, 14);
    return wrapCadStage(out, `Musterwalze (${p.rollerPattern || "Wabe"})`, dimsLabel);
  }

  // slide_door_sign
  const cam: IsoCam = { cx: 160, cy: 116, scale: 1.35 };
  let out = "";
  out += isoBox(-58, -20, 0, 58, 20, 5, c1, cam);
  out += isoBox(-52, -14, 5, -2, 14, 7.2, c2, cam);
  out += isoBox(2, -14, 5, 52, 14, 7.2, c3, cam);
  out += isoLabel(String(p.primaryText || "FREI"), -27, 0, 7.6, 10, "#ffffff", cam);
  out += isoLabel(String(p.secondaryText || "BESETZT"), 27, 0, 7.6, 8.5, "#ffffff", cam);
  // Sliding shutter plate
  out += isoBox(1, -16, 7.2, 54, 16, 10.5, shadeHex(c1, 0.25), cam);
  return wrapCadStage(out, "Schiebeschild (2-tlg.)", dimsLabel);
}

function renderSwapTagsIso(p: Record<string, any>, dimsLabel: string): string {
  const cCarrier = p.materials?.carrierHex || "#1E293B";
  const cPlate = p.materials?.plateHex || "#1D78D8";
  const cText = p.materials?.textHex || "#F8FAFC";
  const kind = String(p.connectorKind || "mushroom_lock");
  const cam: IsoCam = { cx: 162, cy: 118, scale: 1.5 };

  let out = "";
  // Left: Carrier strip with mechanical interlock detail
  out += isoBox(-48, -36, 0, -14, 36, 3.2, cCarrier, cam);
  if (kind === "mushroom_lock") {
    for (let x = -42; x <= -20; x += 7) {
      for (let y = -18; y <= 28; y += 9) {
        out += isoCylinder(x, y, 3.2, 5.8, 1.9, 1.9, shadeHex(cCarrier, 0.3), cam, 8);
      }
    }
  } else if (kind === "dovetail_slide") {
    out += isoBox(-44, -22, 3.2, -39, 32, 6.2, "#f97316", cam);
    out += isoBox(-23, -22, 3.2, -18, 32, 6.2, "#f97316", cam);
  } else if (kind === "magnet_swap") {
    out += isoCylinder(-31, -8, 3.2, 4.2, 6, 6, "#94a3b8", cam, 14);
    out += isoCylinder(-31, 16, 3.2, 4.2, 6, 6, "#94a3b8", cam, 14);
  } else {
    out += isoCylinder(-31, -8, 3.2, 5.5, 4.5, 4.5, "#f97316", cam, 12);
    out += isoCylinder(-31, 16, 3.2, 5.5, 4.5, 4.5, "#f97316", cam, 12);
  }

  // Right: Exchangeable motif plate with real labelText
  out += isoBox(8, -28, 0, 44, 36, 4.2, cPlate, cam);
  if (p.labelText) {
    out += isoLabel(String(p.labelText), 26, 4, 4.8, 10.5, cText, cam, "y");
  } else {
    for (let x = 14; x <= 38; x += 8) {
      for (let y = -18; y <= 26; y += 9) {
        out += isoCylinder(x, y, 4.2, 6.6, 1.9, 1.9, shadeHex(cPlate, 0.28), cam, 8);
      }
    }
  }

  const labelMap: Record<string, string> = {
    mushroom_lock: "Pilzkopf-Wechselsystem",
    dovetail_slide: "Schwalbenschwanz-System",
    snap_pin: "Bajonett-Wechselsystem",
    magnet_swap: "Magnet-Wechselsystem",
  };
  return wrapCadStage(out, labelMap[kind] || "Wechselsystem", dimsLabel);
}

function renderLabelsIso(p: Record<string, any>, dimsLabel: string): string {
  const family = String(p.family || "flat_sign");
  const shape = String(p.outline?.kind || p.plate?.shape || "rounded_rectangle");
  const w = clamp(Number(p.size?.widthMm ?? p.plate?.widthMm) || 80, 28, 160);
  const h = clamp(Number(p.size?.heightMm ?? p.plate?.heightMm) || 30, 16, 100);
  const t = clamp(Number(p.size?.thicknessMm ?? p.plate?.thicknessMm) || 3, 1.5, 10);
  const cBase = p.materials?.baseHex || "#243447";
  const cMark = p.materials?.markingHex || "#F8FAFC";
  const cAcc = p.materials?.holderHex || p.materials?.accessoryHex || "#475569";
  const text = String(p.textBlocks?.[0]?.text || "SCHILD");
  const hasQr = Boolean((Array.isArray(p.qrBlocks) && p.qrBlocks.length > 0) || p.qrCode?.enabled);

  const scale = clamp(104 / Math.max(w, h * 1.5), 0.72, 2.2);
  const cam: IsoCam = { cx: 162, cy: 118, scale };

  let out = "";
  if (family === "desk_sign") {
    out += isoBox(-w * 0.45, -12, 0, w * 0.45, 12, 8, cAcc, cam);
    out += isoBox(-w * 0.48, -3, 8, w * 0.48, 3, 8 + Math.min(h, 42), cBase, cam);
    const [tx, ty] = iso(0, 3.2, 8 + Math.min(h, 42) * 0.52, cam);
    out += `<text x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="central" fill="${cMark}" font-family="Segoe UI,Inter,sans-serif" font-weight="800" font-size="11" transform="rotate(24 ${tx} ${ty})">${esc(text.slice(0, 14))}</text>`;
    return wrapCadStage(out, "Tischschild + Ständer", dimsLabel);
  }

  if (family === "slide_in_label" || family === "slide_in") {
    out += isoBox(-w / 2 - 4, -h / 2 - 4, 0, w / 2 + 4, h / 2 + 4, t + 2.5, cAcc, cam);
  }

  const mappedShape = shape === "rounded_rectangle" ? "rounded_rect" : shape === "rectangle" ? "rounded_rect" : shape;
  const poly = shapePoly(mappedShape, w, h);
  const baseZ = family === "slide_in_label" || family === "slide_in" ? 2.5 : 0;
  out += isoPrism(poly, baseZ, baseZ + t, cBase, cam);

  // Mounting screw holes if present
  if (p.mounting?.kind === "screw" && Array.isArray(p.mounting.holes)) {
    for (const hole of p.mounting.holes.slice(0, 4)) {
      const hx = clamp(Number(hole.xMm) || 0, -w * 0.44, w * 0.44);
      const hy = clamp(Number(hole.yMm) || 0, -h * 0.44, h * 0.44);
      out += isoCylinder(hx, hy, baseZ + t - 0.1, baseZ + t + 0.3, 2.2, 2.2, "#0f172a", cam, 12);
    }
  } else if (family === "hanging_tag") {
    out += isoCylinder(-w * 0.38, 0, baseZ + t - 0.1, baseZ + t + 0.3, 3.2, 3.2, "#0f172a", cam, 12);
  }

  const topZ = baseZ + t + 0.5;
  if (hasQr) {
    const qSize = Math.min(h * 0.68, w * 0.34);
    const qx0 = -w * 0.32 - qSize / 2;
    const qy0 = -qSize / 2;
    const cells = 5;
    const step = qSize / cells;
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        if ((r + c) % 2 === 0 || (r < 2 && c < 2) || (r < 2 && c > 2) || (r > 2 && c < 2)) {
          out += isoBox(qx0 + c * step, qy0 + r * step, topZ - 0.3, qx0 + (c + 0.85) * step, qy0 + (r + 0.85) * step, topZ + 0.6, cMark, cam, 0.15);
        }
      }
    }
    out += isoLabel(text, w * 0.16, 0, topZ + 0.4, Math.min(12, h * 0.32 * scale), cMark, cam);
  } else {
    out += isoLabel(text, 0, 0, topZ + 0.4, Math.min(14, h * 0.38 * scale), cMark, cam);
  }

  const famLabels: Record<string, string> = {
    flat_sign: "Flaches Schild",
    slide_in_label: "Einsteckschild + Halter",
    slide_in: "Einsteckschild + Halter",
    hanging_tag: "Anhängeschild",
    stencil: "Schablone",
  };
  return wrapCadStage(out, hasQr ? "QR-Schild" : famLabels[family] || "Schild", dimsLabel);
}

function renderSparePartsIso(p: Record<string, any>, dimsLabel: string): string {
  const family = String(p.family || "cap");
  const variant = String(p.variant || "round_closed");
  const c1 = p.colorHex || p.materials?.primaryHex || "#334155";
  const c2 = "#F97316";
  const cam: IsoCam = { cx: 160, cy: 122, scale: 1.9 };

  let out = "";
  if (family === "cap" || family === "cap_sleeve") {
    const isRect = variant.includes("rect") || p.interface?.fitDefinition?.kind === "prismatic";
    if (isRect) {
      out += isoBox(-20, -16, 0, 20, 16, 26, c1, cam);
      const hole = [iso(-14, -10, 26, cam), iso(14, -10, 26, cam), iso(14, 10, 26, cam), iso(-14, 10, 26, cam)];
      out += `<polygon points="${ptsAttr(hole)}" fill="#0f172a" stroke="rgba(255,255,255,0.22)" stroke-width="0.8"/>`;
    } else {
      out += isoCylinder(0, 0, 0, 28, 20, 20, c1, cam, 24);
      out += isoCylinder(0, 0, 27.6, 28.1, 14, 14, "#0f172a", cam, 20);
    }
    return wrapCadStage(out, variant.includes("sleeve") ? "Durchgangshülse" : "Schutzkappe", dimsLabel);
  }

  if (family === "plug") {
    const isRect = variant.includes("rect");
    if (isRect) {
      out += isoBox(-22, -16, 0, 22, 16, 5, c1, cam);
      out += isoBox(-16, -11, 5, 16, 11, 24, shadeHex(c1, 0.08), cam);
    } else {
      out += isoCylinder(0, 0, 0, 6, 24, 24, c1, cam, 24);
      out += isoCylinder(0, 0, 6, 26, 15, 15, shadeHex(c1, 0.08), cam, 22);
      out += isoCylinder(0, 0, 26, 28, 13, 13, c2, cam, 20);
    }
    return wrapCadStage(out, "Einsteckstopfen", dimsLabel);
  }

  if (family === "foot" || family === "foot_glide") {
    const isRect = variant.includes("rect");
    if (isRect) {
      out += isoBox(-22, -14, 0, 22, 14, 8, c2, cam);
      out += isoBox(-19, -11, 8, 19, 11, 26, c1, cam);
      const hole = [iso(-14, -7, 26, cam), iso(14, -7, 26, cam), iso(14, 7, 26, cam), iso(-14, 7, 26, cam)];
      out += `<polygon points="${ptsAttr(hole)}" fill="#0f172a" stroke="rgba(255,255,255,0.2)" stroke-width="0.7"/>`;
    } else {
      out += isoCylinder(0, 0, 0, 9, 23, 23, c2, cam, 24);
      out += isoCylinder(0, 0, 9, 28, 20, 20, c1, cam, 24);
      out += isoCylinder(0, 0, 27.5, 28.2, 14.5, 14.5, "#0f172a", cam, 20);
    }
    return wrapCadStage(out, "Möbelfuß / Gleiter", dimsLabel);
  }

  if (family === "spacer") {
    const isRect = variant.includes("rect");
    if (isRect) {
      out += isoBox(-20, -16, 0, 20, 16, 16, c1, cam);
    } else {
      out += isoCylinder(0, 0, 0, 18, 20, 20, c1, cam, 24);
    }
    out += isoCylinder(0, 0, 17.5, 18.2, 8, 8, "#0f172a", cam, 18);
    return wrapCadStage(out, "Distanzstück", dimsLabel);
  }

  if (family === "knob") {
    out += isoCylinder(0, 0, 0, 22, 22, 22, c1, cam, 14);
    out += isoCylinder(0, 0, 22, 25, 19, 19, shadeHex(c1, 0.14), cam, 20);
    out += isoBox(-2, 4, 25, 2, 17, 26.8, c2, cam);
    out += isoCylinder(0, 0, 24.8, 25.3, 6, 6, "#0f172a", cam, 14);
    return wrapCadStage(out, variant.includes("d_shaft") ? "Drehknopf (D-Welle)" : "Drehknopf", dimsLabel);
  }

  const camH: IsoCam = { cx: 160, cy: 122, scale: 1.5 };
  out += isoBox(-42, -9, 0, -24, 9, 24, c1, camH);
  out += isoBox(24, -9, 0, 42, 9, 24, c1, camH);
  out += isoBox(-42, -9, 20, 42, 9, 30, shadeHex(c1, 0.1), camH);
  return wrapCadStage(out, variant.includes("bridge") || variant.includes("bow") ? "Bügelgriff" : "Steckgriff", dimsLabel);
}

function renderReferenceCouponIso(p: Record<string, any>, dimsLabel: string): string {
  const c1 = p.baseColorHex || "#2A3B4C";
  const c2 = p.accentColorHex || "#E87A3E";
  const cam: IsoCam = { cx: 160, cy: 118, scale: 1.65 };
  let out = "";
  const poly = shapePoly("rounded_rect", 60, 32);
  out += isoPrism(poly, 0, 6, c1, cam);
  out += isoCylinder(-18, 0, 5.8, 6.3, 4.5, 4.5, "#0f172a", cam, 16);
  out += isoLabel(String(p.labelText || "FORGE"), 6, 0, 6.8, 10, c2, cam);
  return wrapCadStage(out, "Referenz-Prüfkörper", dimsLabel);
}

/**
 * Unified entry point for generating a crisp, unmistakable 3D isometric CAD thumbnail SVG
 * directly from a model's moduleId & parameters.
 */
export function renderIsometricModelPreviewSvg(
  moduleId: string,
  parameters: Record<string, any>,
  approximateDimensionsMm = ""
): string {
  switch (moduleId) {
    case "hinge-box":
      return renderHingeBoxIso(parameters, approximateDimensionsMm);
    case "brick-builder":
      return renderBrickBuilderIso(parameters, approximateDimensionsMm);
    case "stamp-craft":
      return renderStampCraftIso(parameters, approximateDimensionsMm);
    case "swap-tags":
      return renderSwapTagsIso(parameters, approximateDimensionsMm);
    case "labels":
      return renderLabelsIso(parameters, approximateDimensionsMm);
    case "spare-parts":
      return renderSparePartsIso(parameters, approximateDimensionsMm);
    default:
      return renderReferenceCouponIso(parameters, approximateDimensionsMm);
  }
}
