import { zlibSync } from "fflate";
import jpeg from "jpeg-js";
import { SPIN_COLUMNS, SPIN_FRAME, SPIN_FRAMES, type GeometryPart } from "@funkonext/contracts";

/**
 * Pure-TypeScript 3D Studio Mesh Thumbnail Renderer (zero WebGL, zero Chrome, zero Three.js).
 *
 * Renders the ACTUAL generated 3D GeometryPart meshes (`positions`, `indices`, `colorHex`, `role`)
 * into crisp, anti-aliased (2× SSAA), studio-lit PNG product shots with:
 *   - Bright, clean neutral product-photography backdrop (great contrast for dark AND light filaments)
 *   - Smart per-model perspective framing (readable upright text, zero clipping, ~80% viewport fill)
 *   - Crease-angle smooth vertex normals (silky cylinders & curves + razor-sharp box/text edges)
 *   - 3-point studio PLA/PETG shading (warm key + cool fill + rim highlight + hemisphere bounce)
 *   - Projected soft build-plate contact shadow (Gaussian-blurred penumbra)
 *   - Fast screen-space cavity / ambient occlusion (SSAO) for crisp engraved/embossed details & holes
 *   - Translucent frosted glass rendering for `hardware_reference` counterpart parts
 */

export interface StudioThumbnailOptions {
  /** Final output width in pixels (default 440) */
  width?: number;
  /** Final output height in pixels (default 275) */
  height?: number;
  /** Supersampling factor (1 or 2; default 2 for razor-sharp anti-aliasing) */
  ssaa?: 1 | 2;
  /** Optional module hint to refine ideal product-shot camera angle */
  moduleId?: string;
  /** Optional GeometryResult metadata (e.g. hingeAxisZ / dividerLayout for realistic product-shot poses) */
  metadata?: Record<string, unknown>;
}

type Vec3 = [number, number, number];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function norm3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Parse hex color to linear-space RGB [0..1] with gentle floor lift so black filaments stay sculpted */
function hexToLinearRgb(hex?: string): [number, number, number] {
  const clean = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#64748b";
  let sr = parseInt(clean.slice(1, 3), 16) / 255;
  let sg = parseInt(clean.slice(3, 5), 16) / 255;
  let sb = parseInt(clean.slice(5, 7), 16) / 255;
  // Lift very dark charcoal slightly so studio lighting models contours instead of crushing to pure #000
  const luma = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
  if (luma < 0.16) {
    const lift = (0.16 - luma) * 0.58;
    sr = clamp(sr + lift, 0, 1);
    sg = clamp(sg + lift * 1.03, 0, 1);
    sb = clamp(sb + lift * 1.08, 0, 1);
  }
  const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.2));
  return [toLin(sr), toLin(sg), toLin(sb)];
}

/** Fast linear-to-sRGB LUT (4096 entries) for ultra-fast pixel output */
const SRGB_LUT = new Uint8Array(4097);
for (let i = 0; i <= 4096; i++) {
  const lin = i / 4096;
  // Gentle photographic shoulder tone-map to preserve pastel/white filament highlights
  const mapped = lin / (1 + lin * 0.22) * 1.22;
  const c = clamp(mapped, 0, 1);
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.2) - 0.055;
  SRGB_LUT[i] = clamp(Math.round(s * 255), 0, 255);
}

function linToByte(v: number): number {
  const idx = clamp(Math.round(v * 4096), 0, 4096);
  return SRGB_LUT[idx]!;
}

/** CRC32 table for valid PNG chunk encoding */
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return out;
}

/** Encode RGB buffer (width × height × 3) into a compact standard PNG */
export function encodeRgbPng(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 3;
  // Use Sub filter (type 1) per scanline for noticeably smaller PNGs on smooth gradients
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    const rowIn = y * stride;
    raw[rowOut] = 1; // Sub filter
    raw[rowOut + 1] = rgb[rowIn]!;
    raw[rowOut + 2] = rgb[rowIn + 1]!;
    raw[rowOut + 3] = rgb[rowIn + 2]!;
    for (let x = 3; x < stride; x++) {
      raw[rowOut + 1 + x] = (rgb[rowIn + x]! - rgb[rowIn + x - 3]!) & 0xff;
    }
  }
  const compressed = zlibSync(raw, { level: 6 });

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = pngChunk("IHDR", ihdr);
  const cIdat = pngChunk("IDAT", compressed);
  const cIend = pngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let off = 0;
  png.set(sig, off); off += sig.length;
  png.set(cIhdr, off); off += cIhdr.length;
  png.set(cIdat, off); off += cIdat.length;
  png.set(cIend, off);
  return png;
}

interface PreparedPart {
  positions: Float32Array;
  indices: Uint32Array;
  faceNormals: Float32Array;
  /** Per-triangle-corner crease-aware smooth normals (len = triCount * 9) */
  cornerNormals: Float32Array;
  colorLin: [number, number, number];
  isReference: boolean;
  isDark: boolean;
}

function isNonIdentityTransform(t?: number[]): boolean {
  if (!t || t.length !== 16) return false;
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let i = 0; i < 16; i++) {
    if (Math.abs((t[i] ?? 0) - id[i]!) > 1e-5) return true;
  }
  return false;
}

/**
 * Prepare world-space positions, face normals, and crease-aware smooth corner normals
 * (smooth shading for curved faces <= 44 deg; razor-sharp edges for >= 44 deg).
 */
function prepareParts(
  parts: GeometryPart[],
  moduleId?: string,
  metadata?: Record<string, unknown>
): {
  prepared: PreparedPart[];
  min: Vec3;
  max: Vec3;
  opaqueMinZ: number;
} {
  const prepared: PreparedPart[] = [];
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let opaqueMinZ = Infinity;

  // 1. Presentation pose for swap-tags (mushroom_lock / snap_pin): flip motif plate face-up beside carrier
  const hasSwapCarrier = parts.some((p) => p.partId === "carrier_mushroom" || p.partId === "carrier_bayonet");
  const swapPlate = parts.find((p) => p.partId === "plate_mushroom" || p.partId === "plate_bayonet");
  const hasSwapInlay = parts.some((p) => p.partId === "plate_inlay_text" || p.partId === "plate_bayonet_text");
  let flipPlateCx = 0;
  let flipPlateMaxZ = 0;
  const doFlipSwapPlate = Boolean(hasSwapCarrier && swapPlate?.mesh && hasSwapInlay);
  if (doFlipSwapPlate && swapPlate?.mesh) {
    const mp = swapPlate.mesh.positions;
    let pMinX = Infinity, pMaxX = -Infinity, pMaxZ = -Infinity;
    for (let i = 0; i < mp.length; i += 3) {
      if (mp[i]! < pMinX) pMinX = mp[i]!;
      if (mp[i]! > pMaxX) pMaxX = mp[i]!;
      if (mp[i + 2]! > pMaxZ) pMaxZ = mp[i + 2]!;
    }
    flipPlateCx = (pMinX + pMaxX) * 0.5;
    flipPlateMaxZ = pMaxZ;
  }

  // 2. Presentation pose for hinge-box (NEVER modifies print STL/3MF!):
  //    - Boxes with a colorful lid motif & open interior: fold lid to 166° (nearly closed / 14° ajar) so the lid motif shines right on top!
  //    - Boxes with internal dividers (SD cards, 7-day pill, grids): fold lid to 96° (elegantly propped open like a chest) so dividers + upright lid shine!
  const isHingeBoxPose =
    moduleId === "hinge-box" &&
    metadata?.outputMode !== "test_hinge" &&
    typeof metadata?.hingeAxisZ === "number" &&
    Number.isFinite(metadata.hingeAxisZ);
  const hingeAxisZ = isHingeBoxPose ? Number(metadata!.hingeAxisZ) : 0;
  const hasLidMotif = parts.some((p) => p.partId === "hinge_box_lid_motif");
  const hasDividers = Boolean(metadata?.dividerLayout && metadata.dividerLayout !== "open");
  const hingeFoldDeg = isHingeBoxPose ? (hasLidMotif && !hasDividers ? 176 : 96) : 0;
  const hingeFoldRad = (hingeFoldDeg * Math.PI) / 180;
  const hingeCos = Math.cos(hingeFoldRad);
  const hingeSin = Math.sin(hingeFoldRad);

  for (const part of parts) {
    if (!part.mesh || part.mesh.triangleCount === 0 || part.mesh.indices.length < 3) continue;
    const rawPos = part.mesh.positions;
    const rawIdx = part.mesh.indices;
    const vCount = Math.floor(rawPos.length / 3);
    const triCount = Math.floor(rawIdx.length / 3);
    const positions = new Float32Array(vCount * 3);
    const indices = new Uint32Array(triCount * 3);
    for (let i = 0; i < triCount * 3; i++) indices[i] = rawIdx[i]!;

    const applyXform = isNonIdentityTransform(part.transform);
    const m = part.transform;
    const isRef = part.role === "hardware_reference";
    const flipThisPart =
      doFlipSwapPlate &&
      (part.partId === "plate_mushroom" ||
        part.partId === "plate_inlay_text" ||
        part.partId === "plate_bayonet" ||
        part.partId === "plate_bayonet_text");
    const inlayLift = flipThisPart && (part.partId === "plate_inlay_text" || part.partId === "plate_bayonet_text") ? 0.04 : 0;
    const foldThisLidPart =
      isHingeBoxPose && (part.partId === "hinge_box_lid" || part.partId === "hinge_box_lid_motif");
    const lidMotifLift = foldThisLidPart && part.partId === "hinge_box_lid_motif" ? -0.05 : 0;

    for (let v = 0; v < vCount; v++) {
      let x = rawPos[v * 3]!;
      let y = rawPos[v * 3 + 1]!;
      let z = rawPos[v * 3 + 2]!;
      if (applyXform && m) {
        const tx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        const ty = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        const tz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
        x = tx; y = ty; z = tz;
      }
      if (flipThisPart) {
        // Pure rigid 180-deg rotation around Y through (flipPlateCx, y, flipPlateMaxZ/2) -> keeps winding CCW and sits on Z=0
        x = 2 * flipPlateCx - x;
        z = flipPlateMaxZ - z + inlayLift;
      } else if (foldThisLidPart) {
        // Pure rigid right-handed rotation around X hinge axis at (y = 0, z = hingeAxisZ) -> det = +1!
        const dy = y;
        const dz = (z + lidMotifLift) - hingeAxisZ;
        y = dy * hingeCos - dz * hingeSin;
        z = hingeAxisZ + dy * hingeSin + dz * hingeCos;
      }
      positions[v * 3] = x;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
      if (!isRef && z < opaqueMinZ) opaqueMinZ = z;
    }

    const faceNormals = new Float32Array(triCount * 3);
    const faceAreas = new Float32Array(triCount);

    for (let t = 0; t < triCount; t++) {
      const i0 = indices[t * 3]! * 3;
      const i1 = indices[t * 3 + 1]! * 3;
      const i2 = indices[t * 3 + 2]! * 3;
      const ax = positions[i0]!, ay = positions[i0 + 1]!, az = positions[i0 + 2]!;
      const e1x = positions[i1]! - ax, e1y = positions[i1 + 1]! - ay, e1z = positions[i1 + 2]! - az;
      const e2x = positions[i2]! - ax, e2y = positions[i2 + 1]! - ay, e2z = positions[i2 + 2]! - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-9) {
        faceNormals[t * 3] = nx / len;
        faceNormals[t * 3 + 1] = ny / len;
        faceNormals[t * 3 + 2] = nz / len;
        faceAreas[t] = len * 0.5;
      } else {
        faceNormals[t * 3 + 2] = 1;
        faceAreas[t] = 0;
      }
    }

    // Crease-aware smooth normals for clean curved surfaces without rounding 90-degree edges.
    // For ultra-dense meshes (>22k tris, e.g. 120 mushroom pins), fast face normals already look crisp!
    const cornerNormals = new Float32Array(triCount * 9);
    if (triCount <= 22000) {
      const bucketMap = new Map<string, number[]>();
      const vKey = new Array<string>(vCount);
      for (let v = 0; v < vCount; v++) {
        const kx = Math.round(positions[v * 3]! * 100);
        const ky = Math.round(positions[v * 3 + 1]! * 100);
        const kz = Math.round(positions[v * 3 + 2]! * 100);
        vKey[v] = `${kx},${ky},${kz}`;
      }
      for (let t = 0; t < triCount; t++) {
        for (let c = 0; c < 3; c++) {
          const key = vKey[indices[t * 3 + c]!]!;
          let list = bucketMap.get(key);
          if (!list) {
            list = [];
            bucketMap.set(key, list);
          }
          list.push(t);
        }
      }
      const CREASE_COS = 0.72; // ~44 degrees
      for (let t = 0; t < triCount; t++) {
        const fnx = faceNormals[t * 3]!;
        const fny = faceNormals[t * 3 + 1]!;
        const fnz = faceNormals[t * 3 + 2]!;
        for (let c = 0; c < 3; c++) {
          const list = bucketMap.get(vKey[indices[t * 3 + c]!]!)!;
          let sx = 0, sy = 0, sz = 0;
          for (let j = 0; j < list.length; j++) {
            const ot = list[j]!;
            const onx = faceNormals[ot * 3]!;
            const ony = faceNormals[ot * 3 + 1]!;
            const onz = faceNormals[ot * 3 + 2]!;
            if (fnx * onx + fny * ony + fnz * onz >= CREASE_COS) {
              const w = Math.max(faceAreas[ot]!, 1e-4);
              sx += onx * w;
              sy += ony * w;
              sz += onz * w;
            }
          }
          const len = Math.hypot(sx, sy, sz) || 1;
          const outIdx = t * 9 + c * 3;
          cornerNormals[outIdx] = sx / len;
          cornerNormals[outIdx + 1] = sy / len;
          cornerNormals[outIdx + 2] = sz / len;
        }
      }
    } else {
      for (let t = 0; t < triCount; t++) {
        const fnx = faceNormals[t * 3]!;
        const fny = faceNormals[t * 3 + 1]!;
        const fnz = faceNormals[t * 3 + 2]!;
        const b = t * 9;
        cornerNormals[b] = fnx; cornerNormals[b + 1] = fny; cornerNormals[b + 2] = fnz;
        cornerNormals[b + 3] = fnx; cornerNormals[b + 4] = fny; cornerNormals[b + 5] = fnz;
        cornerNormals[b + 6] = fnx; cornerNormals[b + 7] = fny; cornerNormals[b + 8] = fnz;
      }
    }

    const colorLin = hexToLinearRgb(part.colorHex);
    const lumaLin = 0.2126 * colorLin[0] + 0.7152 * colorLin[1] + 0.0722 * colorLin[2];
    prepared.push({
      positions,
      indices,
      faceNormals,
      cornerNormals,
      colorLin,
      isReference: isRef,
      isDark: lumaLin < 0.08,
    });
  }

  if (!Number.isFinite(opaqueMinZ)) opaqueMinZ = Number.isFinite(min[2]) ? min[2] : 0;
  return { prepared, min, max, opaqueMinZ };
}

/** Pick optimal product-photography camera direction (RH_Z_UP) for each model shape & module */
function chooseCameraDirection(size: Vec3, moduleId?: string): Vec3 {
  const sx = Math.max(size[0], 1);
  const sy = Math.max(size[1], 1);
  const sz = Math.max(size[2], 0.5);
  const xyMax = Math.max(sx, sy);
  const flatness = sz / xyMax;
  const yTall = sy > sx * 1.25;

  if (moduleId === "labels" || moduleId === "din-signs" || moduleId === "keychain-tags" || moduleId === "core-reference-coupon") {
    if (flatness > 0.32) return norm3(0.40, -0.86, 0.44);
    return norm3(0.18, -0.52, 0.84);
  }
  if (moduleId === "organizer-systems") {
    // 3/4 workshop product angle showing Gridfinity bins/dividers, Skådis hooks, cable slots & embossed front labels!
    if (flatness < 0.18) return norm3(0.28, -0.64, 0.78);
    return norm3(0.46, -0.82, 0.56);
  }
  if (moduleId === "swap-tags") {
    // Diagonal hero angle so tall strips span across the 16:10 frame (45% bigger & crisper!)
    return yTall ? norm3(0.56, -0.56, 0.78) : norm3(0.28, -0.66, 0.80);
  }
  if (moduleId === "hinge-box") {
    // Classic 3/4 product-shot angle showcasing closed lid motif OR open divider compartments + hinge knuckles!
    return norm3(0.48, -0.78, 0.62);
  }
  if (moduleId === "brick-builder") {
    if (flatness < 0.16) return norm3(0.32, -0.66, 0.78);
    return norm3(0.56, -0.76, 0.54);
  }
  if (moduleId === "spare-parts") {
    return norm3(0.54, -0.78, 0.56);
  }
  if (moduleId === "gadgets-3d") {
    if (sz > xyMax * 0.58) return norm3(0.54, -0.80, 0.34); // Hero 3/4 sculptural angle for chess pieces
    if (flatness < 0.22) return norm3(0.26, -0.62, 0.80);   // Coins, chips & flat gyro rings
    return norm3(0.56, -0.74, 0.56);                        // D6 dice, whistles, pocket stands + snap cages
  }
  if (moduleId === "tabletop-games") {
    if (flatness > 0.58) return norm3(0.46, -0.78, 0.42); // Dice, standing figures, dice tower
    if (flatness > 0.2 && sz > 30) return norm3(0.40, -0.72, 0.62); // Card box, deep sorting inserts
    return norm3(0.16, -0.56, 0.82); // Chips, sets and figures that lie on their back
  }
  if (moduleId === "stamp-craft") {
    if (yTall && flatness < 0.16) {
      // Plant markers: diagonal hero angle makes sign head, icon & text much larger!
      return norm3(0.42, -0.52, 0.82);
    }
    if (flatness < 0.14) {
      return norm3(0.20, -0.56, 0.86);
    }
    if (flatness > 0.42) {
      return norm3(0.46, -0.78, 0.54);
    }
    return norm3(0.34, -0.68, 0.72);
  }

  if (flatness < 0.2) return norm3(0.24, -0.60, 0.82);
  if (flatness > 0.45) return norm3(0.54, -0.78, 0.52);
  return norm3(0.46, -0.78, 0.64);
}

interface Camera {
  eye: Vec3;
  target: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  focal: number;
  cx: number;
  cy: number;
}

/** Build a tight-fitting perspective camera that centers the true projected silhouette at ~80% viewport fill */
function fitCamera(
  prepared: PreparedPart[],
  min: Vec3,
  max: Vec3,
  width: number,
  height: number,
  moduleId?: string
): Camera {
  const center: Vec3 = [
    (min[0] + max[0]) * 0.5,
    (min[1] + max[1]) * 0.5,
    (min[2] + max[2]) * 0.5,
  ];
  const size: Vec3 = [
    Math.max(max[0] - min[0], 1),
    Math.max(max[1] - min[1], 1),
    Math.max(max[2] - min[2], 1),
  ];

  const dir = chooseCameraDirection(size, moduleId);
  const worldUp: Vec3 = [0, 0, 1];
  const forward: Vec3 = [-dir[0], -dir[1], -dir[2]];
  const right = norm3(...cross3(forward, worldUp));
  const up = norm3(...cross3(right, forward));

  const fovYRad = (32 * Math.PI) / 180;
  const focal = (height * 0.5) / Math.tan(fovYRad * 0.5);
  const tanHalfY = Math.tan(fovYRad * 0.5);
  const tanHalfX = tanHalfY * (width / height);

  // Sample vertices to find tight projected camera-space bounds
  let minRx = Infinity, maxRx = -Infinity;
  let minRy = Infinity, maxRy = -Infinity;
  let minDepth = Infinity, maxDepth = -Infinity;
  for (const p of prepared) {
    const pos = p.positions;
    const step = pos.length > 18000 ? 9 : 3; // stride for speed on huge meshes
    for (let i = 0; i < pos.length; i += step) {
      const dx = pos[i]! - center[0];
      const dy = pos[i + 1]! - center[1];
      const dz = pos[i + 2]! - center[2];
      const rx = dx * right[0] + dy * right[1] + dz * right[2];
      const ry = dx * up[0] + dy * up[1] + dz * up[2];
      const rz = dx * forward[0] + dy * forward[1] + dz * forward[2];
      if (rx < minRx) minRx = rx;
      if (rx > maxRx) maxRx = rx;
      if (ry < minRy) minRy = ry;
      if (ry > maxRy) maxRy = ry;
      if (rz < minDepth) minDepth = rz;
      if (rz > maxDepth) maxDepth = rz;
    }
  }

  // Re-center target visually in camera right/up plane (slight upward nudge so ground shadow sits nicely below)
  const shiftRight = (minRx + maxRx) * 0.5;
  const shiftUp = (minRy + maxRy) * 0.5 - (maxRy - minRy) * 0.025;
  const target: Vec3 = [
    center[0] + right[0] * shiftRight + up[0] * shiftUp,
    center[1] + right[1] * shiftRight + up[1] * shiftUp,
    center[2] + right[2] * shiftRight + up[2] * shiftUp,
  ];

  // Solve exact perspective distance so every vertex fits boldly inside 86% width / 84% height
  const fillX = 0.86;
  const fillY = 0.84;
  let reqDist = Math.max(Math.hypot(size[0], size[1], size[2]) * 1.15, 22);
  for (const p of prepared) {
    const pos = p.positions;
    const step = pos.length > 18000 ? 9 : 3;
    for (let i = 0; i < pos.length; i += step) {
      const dx = pos[i]! - target[0];
      const dy = pos[i + 1]! - target[1];
      const dz = pos[i + 2]! - target[2];
      const rx = Math.abs(dx * right[0] + dy * right[1] + dz * right[2]);
      const ry = Math.abs(dx * up[0] + dy * up[1] + dz * up[2]);
      const rz = dx * forward[0] + dy * forward[1] + dz * forward[2];
      // Depth of point from eye is (dist + rz). We need rx / (dist + rz) <= tanHalfX * fillX
      const dX = rx / (tanHalfX * fillX) - rz;
      const dY = ry / (tanHalfY * fillY) - rz;
      if (dX > reqDist) reqDist = dX;
      if (dY > reqDist) reqDist = dY;
    }
  }

  const eye: Vec3 = [
    target[0] + dir[0] * reqDist,
    target[1] + dir[1] * reqDist,
    target[2] + dir[2] * reqDist,
  ];

  return {
    eye,
    target,
    right,
    up,
    forward,
    focal,
    cx: width * 0.5,
    cy: height * 0.5,
  };
}

function projectPoint(x: number, y: number, z: number, cam: Camera): [number, number, number] {
  const dx = x - cam.eye[0];
  const dy = y - cam.eye[1];
  const dz = z - cam.eye[2];
  const camZ = dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2];
  const safeZ = camZ > 0.2 ? camZ : 0.2;
  const camX = dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2];
  const camY = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
  const invZ = cam.focal / safeZ;
  return [cam.cx + camX * invZ, cam.cy - camY * invZ, safeZ];
}

/** Paint clean, bright neutral product-photography cyclorama backdrop (MakerWorld / Printables studio aesthetic) */
function fillStudioBackdrop(fb: Float32Array, width: number, height: number): void {
  const invW = 1 / width;
  const invH = 1 / height;
  for (let y = 0; y < height; y++) {
    const ny = y * invH;
    // Soft vertical cyclorama sweep: light bright air at top -> crisp studio floor sheen in lower third
    const floorBlend = clamp((ny - 0.56) / 0.44, 0, 1);
    const floorCurve = floorBlend * floorBlend * (3 - 2 * floorBlend);
    for (let x = 0; x < width; x++) {
      const nx = x * invW;
      const dx = (nx - 0.5) * 1.15;
      const dy = (ny - 0.44) * 1.15;
      const radial = clamp(Math.hypot(dx, dy), 0, 1);
      const vig = radial * radial;

      // Sophisticated architectural product-studio sweep (harmonizes with BOTH Dark Mode & Light Mode!)
      let r = 0.855 - vig * 0.175 - floorCurve * 0.068;
      let g = 0.876 - vig * 0.160 - floorCurve * 0.058;
      let b = 0.912 - vig * 0.138 - floorCurve * 0.038;

      // Soft warm studio softbox glow behind upper-left of subject
      const gx = nx - 0.36;
      const gy = ny - 0.32;
      const glow = Math.max(0, 1 - Math.hypot(gx, gy) * 1.42);
      const glowAdd = glow * glow * 0.068;
      r += glowAdd;
      g += glowAdd * 0.99;
      b += glowAdd * 0.95;

      const idx = (y * width + x) * 3;
      fb[idx] = r;
      fb[idx + 1] = g;
      fb[idx + 2] = b;
    }
  }
}

/** Rasterize a projected triangle onto the shadow mask (half-res) */
function rasterShadowTri(
  mask: Float32Array,
  sw: number,
  sh: number,
  x0: number, y0: number,
  x1: number, y1: number,
  x2: number, y2: number,
  strength: number
): void {
  const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
  const maxX = Math.min(sw - 1, Math.ceil(Math.max(x0, x1, x2)));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
  const maxY = Math.min(sh - 1, Math.ceil(Math.max(y0, y1, y2)));
  if (minX > maxX || minY > maxY) return;

  const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (Math.abs(area) < 1e-4) return;
  const invA = 1 / area;

  for (let py = minY; py <= maxY; py++) {
    const sy = py + 0.5;
    for (let px = minX; px <= maxX; px++) {
      const sx = px + 0.5;
      const w0 = ((x1 - sx) * (y2 - sy) - (y1 - sy) * (x2 - sx)) * invA;
      const w1 = ((x2 - sx) * (y0 - sy) - (y2 - sy) * (x0 - sx)) * invA;
      const w2 = 1 - w0 - w1;
      if (w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4) {
        const idx = py * sw + px;
        if (strength > mask[idx]!) mask[idx] = strength;
      }
    }
  }
}

/** Fast separable box blur for smooth studio contact shadow penumbra */
function blurMask(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const invSpan = 1 / (radius * 2 + 1);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      sum += src[row + clamp(k, 0, w - 1)]!;
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum * invSpan;
      const rem = clamp(x - radius, 0, w - 1);
      const add = clamp(x + radius + 1, 0, w - 1);
      sum += src[row + add]! - src[row + rem]!;
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      sum += tmp[clamp(k, 0, h - 1) * w + x]!;
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum * invSpan;
      const rem = clamp(y - radius, 0, h - 1);
      const add = clamp(y + radius + 1, 0, h - 1);
      sum += tmp[add * w + x]! - tmp[rem * w + x]!;
    }
  }
  return dst;
}

/** Render soft projected studio floor shadow under opaque parts */
function renderGroundShadow(
  fb: Float32Array,
  width: number,
  height: number,
  prepared: PreparedPart[],
  groundZ: number,
  cam: Camera
): void {
  const sw = Math.max(1, width >> 1);
  const sh = Math.max(1, height >> 1);
  let shadow = new Float32Array(sw * sh);

  // Key-light directional floor projection (soft drop shadow cast slightly back-right)
  const castDx = -0.22;
  const castDy = 0.26;

  for (const part of prepared) {
    if (part.isReference) continue;
    const pos = part.positions;
    const idx = part.indices;
    const triCount = idx.length / 3;
    // Skip excessive micro-triangles in shadow pass (>16k tris) via stride 2 (still solid after blur!)
    const stride = triCount > 16000 ? 2 : 1;

    for (let t = 0; t < triCount; t += stride) {
      const i0 = idx[t * 3]! * 3;
      const i1 = idx[t * 3 + 1]! * 3;
      const i2 = idx[t * 3 + 2]! * 3;

      const z0 = pos[i0 + 2]!, z1 = pos[i1 + 2]!, z2 = pos[i2 + 2]!;
      const h0 = Math.max(0, z0 - groundZ);
      const h1 = Math.max(0, z1 - groundZ);
      const h2 = Math.max(0, z2 - groundZ);

      const p0 = projectPoint(pos[i0]! + h0 * castDx, pos[i0 + 1]! + h0 * castDy, groundZ - 0.02, cam);
      const p1 = projectPoint(pos[i1]! + h1 * castDx, pos[i1 + 1]! + h1 * castDy, groundZ - 0.02, cam);
      const p2 = projectPoint(pos[i2]! + h2 * castDx, pos[i2 + 1]! + h2 * castDy, groundZ - 0.02, cam);

      // Parts resting directly on groundZ cast a crisp dark contact shadow; higher overhang casts softer shadow
      const avgH = (h0 + h1 + h2) / 3;
      const strength = avgH < 2.5 ? 1.0 : clamp(0.85 / (1 + avgH * 0.035), 0.35, 0.9);
      rasterShadowTri(shadow, sw, sh, p0[0] * 0.5, p0[1] * 0.5, p1[0] * 0.5, p1[1] * 0.5, p2[0] * 0.5, p2[1] * 0.5, strength);
    }
  }

  // Two-stage blur: tight dark contact core + broad soft studio penumbra
  const tight = blurMask(shadow, sw, sh, Math.max(2, Math.round(sw * 0.008)));
  const soft = blurMask(blurMask(shadow, sw, sh, Math.max(5, Math.round(sw * 0.024))), sw, sh, Math.max(4, Math.round(sw * 0.020)));

  for (let y = 0; y < height; y++) {
    const sy = Math.min(sh - 1, y >> 1);
    for (let x = 0; x < width; x++) {
      const sx = Math.min(sw - 1, x >> 1);
      const sIdx = sy * sw + sx;
      const occ = clamp(tight[sIdx]! * 0.24 + soft[sIdx]! * 0.17, 0, 0.40);
      if (occ > 0.002) {
        const fIdx = (y * width + x) * 3;
        // Cool studio ambient shadow tint (slightly bluer than pure grey)
        fb[fIdx] = fb[fIdx]! * (1 - occ * 1.08);
        fb[fIdx + 1] = fb[fIdx + 1]! * (1 - occ * 1.02);
        fb[fIdx + 2] = fb[fIdx + 2]! * (1 - occ * 0.90);
      }
    }
  }
}

/** Fast screen-space crevice / cavity shading on Z-buffer (like Blender Workbench Cavity) */
function applyDepthCavityShading(
  fb: Float32Array,
  zBuf: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
  modelDepthScale: number
): void {
  const dirs = [
    [-2, 0], [2, 0], [0, -2], [0, 2],
    [-4, -4], [4, -4], [-4, 4], [4, 4],
  ];
  const threshold = Math.max(0.35, modelDepthScale * 0.045);
  const invThresh = 1 / threshold;

  for (let y = 4; y < height - 4; y++) {
    const row = y * width;
    for (let x = 4; x < width - 4; x++) {
      const idx = row + x;
      if (mask[idx] !== 1) continue;
      const cz = zBuf[idx]!;
      let occ = 0;
      let ridge = 0;
      let valid = 0;

      for (let d = 0; d < 8; d++) {
        const nIdx = idx + dirs[d]![1]! * width + dirs[d]![0]!;
        if (mask[nIdx] !== 1) continue;
        valid++;
        const dz = cz - zBuf[nIdx]!; // positive means neighbor is closer -> pixel is in a crevice/recess!
        if (dz > 0.05 && dz < threshold * 2.4) {
          occ += clamp(dz * invThresh, 0, 1);
        } else if (dz < -0.08 && dz > -threshold * 1.6) {
          ridge += clamp((-dz) * invThresh * 0.5, 0, 0.5);
        }
      }

      if (valid > 0) {
        const aoFactor = 1 - (occ / valid) * 0.42 + (ridge / valid) * 0.068;
        const clamped = clamp(aoFactor, 0.58, 1.07);
        const fIdx = idx * 3;
        fb[fIdx] = fb[fIdx]! * clamped;
        fb[fIdx + 1] = fb[fIdx + 1]! * clamped;
        fb[fIdx + 2] = fb[fIdx + 2]! * clamped;
      }
    }
  }
}

/** Draws prepared parts through a camera into sRGB bytes. Without a camera only the backdrop is drawn. */
function paintFrame(
  prepared: PreparedPart[],
  cam: Camera | null,
  opaqueMinZ: number,
  diag: number,
  outW: number,
  outH: number,
  ssaa: 1 | 2
): Uint8Array {
  const width = outW * ssaa;
  const height = outH * ssaa;
  const fb = new Float32Array(width * height * 3);
  fillStudioBackdrop(fb, width, height);

  if (cam) {
    const zBuf = new Float32Array(width * height);
    zBuf.fill(Infinity);
    const mask = new Uint8Array(width * height);

    // 1. Soft studio build-plate contact shadow
    renderGroundShadow(fb, width, height, prepared, opaqueMinZ, cam);

    // 2. Sculptural 3-Point Studio Lighting Rig (RH_Z_UP) with crisp directional tonal separation
    const keyDir = norm3(0.58, -0.66, 0.68);
    const fillDir = norm3(-0.78, -0.22, 0.46);
    const rimDir = norm3(-0.34, 0.86, 0.50);
    const viewDir = norm3(-cam.forward[0], -cam.forward[1], -cam.forward[2]);
    const halfKey = norm3(keyDir[0] + viewDir[0], keyDir[1] + viewDir[1], keyDir[2] + viewDir[2]);
    const halfRim = norm3(rimDir[0] + viewDir[0], rimDir[1] + viewDir[1], rimDir[2] + viewDir[2]);

    // Render opaque parts first, then translucent hardware_reference parts
    const ordered = [
      ...prepared.filter((p) => !p.isReference),
      ...prepared.filter((p) => p.isReference),
    ];

    for (const part of ordered) {
      const pos = part.positions;
      const idx = part.indices;
      const cn = part.cornerNormals;
      const triCount = idx.length / 3;
      const vCount = pos.length / 3;

      // Pre-project all vertices of this part once
      const sx = new Float32Array(vCount);
      const sy = new Float32Array(vCount);
      const sz = new Float32Array(vCount);
      for (let v = 0; v < vCount; v++) {
        const p = projectPoint(pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!, cam);
        sx[v] = p[0];
        sy[v] = p[1];
        sz[v] = p[2];
      }

      const [br, bg, bb] = part.isReference ? [0.46, 0.55, 0.68] : part.colorLin;
      const specStrength = part.isReference ? 0.35 : part.isDark ? 0.28 : 0.20;
      const refAlpha = 0.34;

      for (let t = 0; t < triCount; t++) {
        const i0 = idx[t * 3]!;
        const i1 = idx[t * 3 + 1]!;
        const i2 = idx[t * 3 + 2]!;

        const x0 = sx[i0]!, y0 = sy[i0]!, z0 = sz[i0]!;
        const x1 = sx[i1]!, y1 = sy[i1]!, z1 = sz[i1]!;
        const x2 = sx[i2]!, y2 = sy[i2]!, z2 = sz[i2]!;

        const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
        // Backface cull manifold meshes (CCW in RH_Z_UP has negative screen area because Y flips down)
        // Culling backfaces on translucent hardware_reference parts too eliminates double-wall glass artifacts!
        if (Math.abs(area) < 1e-4 || area > 0) continue;
        const flipN = 1;

        const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
        const maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
        const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
        const maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
        if (minX > maxX || minY > maxY) continue;

        const invArea = 1 / area;
        const b = t * 9;
        const n0x = cn[b]! * flipN, n0y = cn[b + 1]! * flipN, n0z = cn[b + 2]! * flipN;
        const n1x = cn[b + 3]! * flipN, n1y = cn[b + 4]! * flipN, n1z = cn[b + 5]! * flipN;
        const n2x = cn[b + 6]! * flipN, n2y = cn[b + 7]! * flipN, n2z = cn[b + 8]! * flipN;

        // Precompute flat-triangle fast path when all 3 corner normals are identical
        const isFlat =
          Math.abs(n0x - n1x) + Math.abs(n0y - n1y) + Math.abs(n0z - n1z) +
          Math.abs(n0x - n2x) + Math.abs(n0y - n2y) + Math.abs(n0z - n2z) < 0.015;

        let flatR = 0, flatG = 0, flatB = 0;
        if (isFlat) {
          const ndKey = Math.max(0, n0x * keyDir[0] + n0y * keyDir[1] + n0z * keyDir[2]);
          const ndFill = Math.max(0, n0x * fillDir[0] + n0y * fillDir[1] + n0z * fillDir[2]);
          const ndRim = Math.max(0, n0x * rimDir[0] + n0y * rimDir[1] + n0z * rimDir[2]);
          const ndView = clamp(n0x * viewDir[0] + n0y * viewDir[1] + n0z * viewDir[2], 0, 1);
          const hemi = 0.5 + 0.5 * n0z;
          const nhKey = Math.max(0, n0x * halfKey[0] + n0y * halfKey[1] + n0z * halfKey[2]);
          const spec = Math.pow(nhKey, 34) * specStrength;
          const fresnel = Math.pow(1 - ndView, 3.0) * (part.isDark ? 0.16 : 0.07);

          const ambR = (0.28 * hemi + 0.17 * (1 - hemi)) * 0.96;
          const ambG = (0.30 * hemi + 0.17 * (1 - hemi)) * 0.98;
          const ambB = (0.34 * hemi + 0.18 * (1 - hemi)) * 1.02;

          const diffR = ambR + ndKey * 0.78 + ndFill * 0.25 + ndRim * 0.20;
          const diffG = ambG + ndKey * 0.76 + ndFill * 0.28 + ndRim * 0.22;
          const diffB = ambB + ndKey * 0.72 + ndFill * 0.34 + ndRim * 0.27;

          flatR = br * diffR + spec + fresnel;
          flatG = bg * diffG + spec + fresnel;
          flatB = bb * diffB + spec * 0.96 + fresnel * 1.08;
        }

        const iz0 = 1 / z0;
        const iz1 = 1 / z1;
        const iz2 = 1 / z2;

        for (let py = minY; py <= maxY; py++) {
          const ppy = py + 0.5;
          const row = py * width;
          for (let px = minX; px <= maxX; px++) {
            const ppx = px + 0.5;
            const w0 = ((x1 - ppx) * (y2 - ppy) - (y1 - ppy) * (x2 - ppx)) * invArea;
            const w1 = ((x2 - ppx) * (y0 - ppy) - (y2 - ppy) * (x0 - ppx)) * invArea;
            const w2 = 1 - w0 - w1;
            if (w0 < -1e-5 || w1 < -1e-5 || w2 < -1e-5) continue;

            const invZ = w0 * iz0 + w1 * iz1 + w2 * iz2;
            const depth = 1 / invZ;
            const pIdx = row + px;
            // Small depth bias on translucent reference parts eliminates coplanar z-fighting stripes at Z=0
            if ((part.isReference ? depth + 0.14 : depth) >= zBuf[pIdx]!) continue;

            let rr = flatR, rg = flatG, rb = flatB;
            if (!isFlat) {
              let nx = w0 * n0x + w1 * n1x + w2 * n2x;
              let ny = w0 * n0y + w1 * n1y + w2 * n2y;
              let nz = w0 * n0z + w1 * n1z + w2 * n2z;
              const nLen = Math.hypot(nx, ny, nz) || 1;
              nx /= nLen; ny /= nLen; nz /= nLen;

              const ndKey = Math.max(0, nx * keyDir[0] + ny * keyDir[1] + nz * keyDir[2]);
              const ndFill = Math.max(0, nx * fillDir[0] + ny * fillDir[1] + nz * fillDir[2]);
              const ndRim = Math.max(0, nx * rimDir[0] + ny * rimDir[1] + nz * rimDir[2]);
              const ndView = clamp(nx * viewDir[0] + ny * viewDir[1] + nz * viewDir[2], 0, 1);
              const hemi = 0.5 + 0.5 * nz;
              const nhKey = Math.max(0, nx * halfKey[0] + ny * halfKey[1] + nz * halfKey[2]);
              const nhRim = Math.max(0, nx * halfRim[0] + ny * halfRim[1] + nz * halfRim[2]);
              const spec = Math.pow(nhKey, 36) * specStrength + Math.pow(nhRim, 24) * 0.08;
              const fresnel = Math.pow(1 - ndView, 2.8) * (part.isDark ? 0.17 : 0.08);

              const ambR = (0.28 * hemi + 0.17 * (1 - hemi)) * 0.96;
              const ambG = (0.30 * hemi + 0.17 * (1 - hemi)) * 0.98;
              const ambB = (0.34 * hemi + 0.18 * (1 - hemi)) * 1.02;

              const diffR = ambR + ndKey * 0.78 + ndFill * 0.25 + ndRim * 0.20;
              const diffG = ambG + ndKey * 0.76 + ndFill * 0.28 + ndRim * 0.22;
              const diffB = ambB + ndKey * 0.72 + ndFill * 0.34 + ndRim * 0.27;

              rr = br * diffR + spec + fresnel;
              rg = bg * diffG + spec + fresnel;
              rb = bb * diffB + spec * 0.96 + fresnel * 1.08;
            }

            const fIdx = pIdx * 3;
            if (part.isReference) {
              fb[fIdx] = fb[fIdx]! * (1 - refAlpha) + rr * refAlpha;
              fb[fIdx + 1] = fb[fIdx + 1]! * (1 - refAlpha) + rg * refAlpha;
              fb[fIdx + 2] = fb[fIdx + 2]! * (1 - refAlpha) + rb * refAlpha;
            } else {
              zBuf[pIdx] = depth;
              mask[pIdx] = 1;
              fb[fIdx] = rr;
              fb[fIdx + 1] = rg;
              fb[fIdx + 2] = rb;
            }
          }
        }
      }
    }

    // 3. Fast screen-space cavity/crevice AO for crisp relief, text, holes & studs
    applyDepthCavityShading(fb, zBuf, mask, width, height, diag);
  }

  // 4. Downsample SSAA buffer into final crisp sRGB bytes
  const outRgb = new Uint8Array(outW * outH * 3);
  if (ssaa === 2) {
    for (let y = 0; y < outH; y++) {
      const sy0 = (y * 2) * width;
      const sy1 = (y * 2 + 1) * width;
      const outRow = y * outW * 3;
      for (let x = 0; x < outW; x++) {
        const sx0 = x * 2;
        const i00 = (sy0 + sx0) * 3;
        const i10 = (sy0 + sx0 + 1) * 3;
        const i01 = (sy1 + sx0) * 3;
        const i11 = (sy1 + sx0 + 1) * 3;
        const oIdx = outRow + x * 3;
        outRgb[oIdx] = linToByte((fb[i00]! + fb[i10]! + fb[i01]! + fb[i11]!) * 0.25);
        outRgb[oIdx + 1] = linToByte((fb[i00 + 1]! + fb[i10 + 1]! + fb[i01 + 1]! + fb[i11 + 1]!) * 0.25);
        outRgb[oIdx + 2] = linToByte((fb[i00 + 2]! + fb[i10 + 2]! + fb[i01 + 2]! + fb[i11 + 2]!) * 0.25);
      }
    }
  } else {
    for (let i = 0; i < outRgb.length; i++) {
      outRgb[i] = linToByte(fb[i]!);
    }
  }

  return outRgb;
}

const diagonal = (min: Vec3, max: Vec3) => Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);

/**
 * Render an array of real 3D GeometryParts into a studio-lit, anti-aliased PNG image.
 */
export function renderMeshStudioThumbnailPng(
  parts: GeometryPart[],
  options: StudioThumbnailOptions = {}
): Uint8Array {
  const outW = clamp(Math.round(options.width ?? 440), 120, 1024);
  const outH = clamp(Math.round(options.height ?? 275), 80, 768);
  const ssaa = options.ssaa ?? 2;
  const { prepared, min, max, opaqueMinZ } = prepareParts(parts, options.moduleId, options.metadata);
  const visible = prepared.length > 0 && Number.isFinite(min[0]);
  const cam = visible ? fitCamera(prepared, min, max, outW * ssaa, outH * ssaa, options.moduleId) : null;
  return encodeRgbPng(paintFrame(prepared, cam, opaqueMinZ, diagonal(min, max), outW, outH, ssaa), outW, outH);
}

/** The parts turned around the vertical axis through (cx, cy), as on a turntable. */
function turnParts(prepared: PreparedPart[], angle: number, cx: number, cy: number): PreparedPart[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turn = (from: Float32Array, ox: number, oy: number) => {
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i += 3) {
      const x = from[i]! - ox;
      const y = from[i + 1]! - oy;
      to[i] = ox + x * cos - y * sin;
      to[i + 1] = oy + x * sin + y * cos;
      to[i + 2] = from[i + 2]!;
    }
    return to;
  };
  return prepared.map((p) => ({ ...p, positions: turn(p.positions, cx, cy), cornerNormals: turn(p.cornerNormals, 0, 0) }));
}

/** One camera for a whole turn: nothing is cut off, and the model neither jumps nor changes its size. */
function fitSpinCamera(prepared: PreparedPart[], min: Vec3, max: Vec3, width: number, height: number, moduleId?: string): Camera {
  const [cx, cy, cz] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const dir = chooseCameraDirection([max[0] - min[0], max[1] - min[1], max[2] - min[2]], moduleId);
  const forward: Vec3 = [-dir[0], -dir[1], -dir[2]];
  const right = norm3(...cross3(forward, [0, 0, 1]));
  const up = norm3(...cross3(right, forward));
  const flat = Math.hypot(dir[0], dir[1]);

  // While turning every point runs along a circle: the widest one of each height is enough
  const LEVELS = 96;
  const circles: Array<{ r: number; z: number } | undefined> = new Array(LEVELS);
  const span = Math.max(max[2] - min[2], 1e-6);
  for (const { positions } of prepared) {
    for (let i = 0; i < positions.length; i += 3) {
      const r = Math.hypot(positions[i]! - cx, positions[i + 1]! - cy);
      const level = Math.min(LEVELS - 1, Math.floor(((positions[i + 2]! - min[2]) / span) * LEVELS));
      if (r > (circles[level]?.r ?? -1)) circles[level] = { r, z: positions[i + 2]! - cz };
    }
  }
  const points: Array<[x: number, y: number, depth: number]> = [];
  for (const c of circles) {
    if (!c) continue;
    for (let i = 0; i < 48; i++) {
      const across = c.r * Math.cos((i * Math.PI) / 24);
      const along = c.r * Math.sin((i * Math.PI) / 24);
      points.push([across, along * dir[2] + c.z * flat, along * flat - c.z * dir[2]]);
    }
  }
  const ys = points.map((p) => p[1]);
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  const shift = (low + high) / 2 - (high - low) * 0.025;
  const tanHalfY = Math.tan((16 * Math.PI) / 180);
  const tanHalfX = tanHalfY * (width / height);
  const target: Vec3 = [cx + up[0] * shift, cy + up[1] * shift, cz + up[2] * shift];
  let distance = Math.max(diagonal(min, max) * 1.15, 22);
  for (const [x, y, depth] of points) {
    distance = Math.max(distance, Math.abs(x) / (tanHalfX * 0.92) - depth, Math.abs(y - shift) / (tanHalfY * 0.9) - depth);
  }
  const eye: Vec3 = [target[0] + dir[0] * distance, target[1] + dir[1] * distance, target[2] + dir[2] * distance];
  return { eye, target, right, up, forward, focal: (height * 0.5) / tanHalfY, cx: width * 0.5, cy: height * 0.5 };
}

/**
 * The model on a turntable: a part of one full turn as a JPEG with `SPIN_COLUMNS` views next to each other. All
 * strips together show a model from every side without handing out its geometry.
 */
export async function renderMeshSpinStrip(parts: GeometryPart[], strip: number, options: Pick<StudioThumbnailOptions, "moduleId" | "metadata"> = {}): Promise<Uint8Array> {
  const { prepared, min, max, opaqueMinZ } = prepareParts(parts, options.moduleId, options.metadata);
  const visible = prepared.length > 0 && Number.isFinite(min[0]);
  const [w, h] = [SPIN_FRAME.width, SPIN_FRAME.height];
  const cam = visible ? fitSpinCamera(prepared, min, max, w * 2, h * 2, options.moduleId) : null;
  const sheetW = w * SPIN_COLUMNS;
  const sheet = new Uint8Array(sheetW * h * 4).fill(255);
  for (let column = 0; column < SPIN_COLUMNS; column++) {
    // Without a thread of its own the server answers others in between
    await new Promise((resolve) => setImmediate(resolve));
    const turned = visible ? turnParts(prepared, ((strip * SPIN_COLUMNS + column) / SPIN_FRAMES) * 2 * Math.PI, (min[0] + max[0]) / 2, (min[1] + max[1]) / 2) : [];
    const rgb = paintFrame(turned, cam, opaqueMinZ, diagonal(min, max), w, h, 2);
    for (let y = 0; y < h; y++) {
      let to = (y * sheetW + column * w) * 4;
      for (let from = y * w * 3; from < (y + 1) * w * 3; from += 3, to += 4) {
        sheet[to] = rgb[from]!;
        sheet[to + 1] = rgb[from + 1]!;
        sheet[to + 2] = rgb[from + 2]!;
      }
    }
  }
  return jpeg.encode({ data: sheet, width: sheetW, height: h }, 82).data;
}
