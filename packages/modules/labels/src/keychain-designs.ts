/** The designs of the former Keychain Forge. They are stored packed and unpacked one at a time, when they are needed. */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { KeychainTagParameters, TagLayer, TagOperation, TagSolidProfile } from "@funkonext/contracts";
import { DEFAULT_TAG_PARAMS } from "./keychain-tags.js";

interface PackedLayer {
  n: string;
  o: TagOperation;
  r?: string;
  /** Index of the outline. */
  p?: number;
  u?: 1;
  t?: string;
  q?: string;
  k?: string;
  c?: string;
  /** Width, height, x, y, angle, depth. */
  b: [number, number, number, number, number, number];
  m?: 0 | 1 | 2;
  f?: 1;
  s?: TagSolidProfile;
  x?: 1;
  j?: 1;
  h?: 1;
}
interface PackedDesign {
  /** Number in the Keychain Forge. */
  i: string;
  g: string;
  s: string;
  n: string;
  a: string;
  d: string;
  k: string;
  t: number;
  v: number;
  e: number;
  c: [string, string, string];
  l: PackedLayer[];
}

export interface KeychainDesign {
  formerId: string;
  templateId: string;
  slug: string;
  title: string;
  subcategory: string;
  description: string;
  series: string;
  /** Largest width and height of the body, roughly. */
  sizeMm: [number, number, number];
  parameters: () => KeychainTagParameters;
}

const layerOf = (l: PackedLayer, n: number, paths: string[]): TagLayer => {
  const [w, h, x, y, angle, depth] = l.b;
  return {
    id: `layer-${n + 1}`,
    name: l.n,
    op: l.o,
    ...(l.r ? { role: l.r } : {}),
    ...(l.p !== undefined ? { path: paths[l.p]! } : {}),
    ...(l.u ? { merge: true } : {}),
    ...(l.t ? { text: l.t } : {}),
    ...(l.q ? { qr: l.q } : {}),
    ...(l.k ? { ink: l.k } : {}),
    w, h, x, y, angle, depth,
    ...(l.m !== undefined ? { material: l.m } : {}),
    ...(l.c ? { color: l.c } : {}),
    ...(l.f ? { back: true } : {}),
    ...(l.s ? { solid: l.s } : {}),
    ...(l.x ? { fixed: true } : {}),
    ...(l.j ? { joint: true } : {}),
    ...(l.h ? { hidden: true } : {}),
  };
};

let designs: KeychainDesign[] | null = null;

export function listKeychainDesigns(): readonly KeychainDesign[] {
  if (designs) return designs;
  const packed = JSON.parse(gunzipSync(readFileSync(new URL("./designs/keychain-designs.json.gz", import.meta.url))).toString("utf8")) as {
    paths: string[];
    items: PackedDesign[];
  };
  designs = packed.items.map((d): KeychainDesign => {
    const body = d.l.filter((l) => l.o === "add");
    const extent = (size: 0 | 1, at: 2 | 3) => Math.max(...body.map((l) => l.b[at] + l.b[size] / 2)) - Math.min(...body.map((l) => l.b[at] - l.b[size] / 2));
    const top = Math.max(0, ...d.l.filter((l) => l.o === "relief" && !l.h).map((l) => l.b[5]));
    return {
      formerId: d.i, templateId: `tag-${d.g}`, slug: d.s, title: d.n, subcategory: d.a, description: d.d, series: d.k,
      sizeMm: [extent(0, 2), extent(1, 3), d.t + top],
      parameters: () => ({
        ...DEFAULT_TAG_PARAMS,
        family: "design",
        name: d.n,
        thicknessMm: d.t,
        bevelMm: d.v,
        eyeClearanceMm: d.e,
        colors: [...d.c],
        layers: d.l.map((l, n) => layerOf(l, n, packed.paths)),
      }),
    };
  });
  return designs;
}
