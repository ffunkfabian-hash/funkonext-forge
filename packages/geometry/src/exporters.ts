import type { PlateItem } from "./print-plates.js";
import { Zip, ZipDeflate, strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { GeometryPart } from "@funkonext/contracts";

export const THREEMF_SPEC_VERSION = "3MF Core Specification 1.2.3 (unit=millimeter, basematerials)" as const;

export function printableParts(parts: GeometryPart[]): GeometryPart[] {
  return parts.filter((part) => part.role !== "hardware_reference" && part.mesh && part.mesh.triangleCount > 0);
}

/**
 * Exports printable parts into a valid binary STL (millimeter convention, little-endian).
 * Explicitly excludes hardware_reference parts (Section 10 & 11).
 */
export function exportBinaryStl(parts: GeometryPart[], headerText = "Funkonext Forge STL (mm)"): Uint8Array {
  const included = printableParts(parts);
  let totalTriangles = 0;
  for (const part of included) totalTriangles += part.mesh!.triangleCount;

  const buffer = new ArrayBuffer(84 + totalTriangles * 50);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  // The header has room for 80 bytes; only in ASCII is that as many characters
  const headerBytes = strToU8(headerText.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").slice(0, 80));
  bytes.set(headerBytes, 0);
  view.setUint32(80, totalTriangles, true);

  let offset = 84;
  for (const part of included) {
    const { positions, indices, triangleCount } = part.mesh!;
    for (let t = 0; t < triangleCount; t++) {
      const i0 = indices[t * 3]! * 3;
      const i1 = indices[t * 3 + 1]! * 3;
      const i2 = indices[t * 3 + 2]! * 3;
      const ax = positions[i0]!, ay = positions[i0 + 1]!, az = positions[i0 + 2]!;
      const bx = positions[i1]!, by = positions[i1 + 1]!, bz = positions[i1 + 2]!;
      const cx = positions[i2]!, cy = positions[i2 + 1]!, cz = positions[i2 + 2]!;

      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      view.setFloat32(offset, nx, true);
      view.setFloat32(offset + 4, ny, true);
      view.setFloat32(offset + 8, nz, true);
      view.setFloat32(offset + 12, ax, true);
      view.setFloat32(offset + 16, ay, true);
      view.setFloat32(offset + 20, az, true);
      view.setFloat32(offset + 24, bx, true);
      view.setFloat32(offset + 28, by, true);
      view.setFloat32(offset + 32, bz, true);
      view.setFloat32(offset + 36, cx, true);
      view.setFloat32(offset + 40, cy, true);
      view.setFloat32(offset + 44, cz, true);
      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }
  }
  return bytes;
}

export interface StlValidationReport {
  valid: boolean;
  triangleCount: number;
  boundsMm: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number] };
  errors: string[];
}

export function validateBinaryStl(bytes: Uint8Array): StlValidationReport {
  const errors: string[] = [];
  if (bytes.byteLength < 84) {
    return {
      valid: false,
      triangleCount: 0,
      boundsMm: { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] },
      errors: ["STL-Datei ist kleiner als 84 Bytes."],
    };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triangleCount = view.getUint32(80, true);
  const expectedSize = 84 + triangleCount * 50;
  if (bytes.byteLength !== expectedSize) {
    errors.push(`STL-Dateigröße (${bytes.byteLength}) passt nicht zur Dreiecksanzahl (${triangleCount}, erwartet ${expectedSize}).`);
  }
  if (triangleCount === 0) {
    errors.push("STL enthält 0 Dreiecke.");
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const safeCount = Math.min(triangleCount, Math.floor((bytes.byteLength - 84) / 50));
  for (let t = 0; t < safeCount; t++) {
    const base = 84 + t * 50;
    for (let v = 0; v < 3; v++) {
      const vx = view.getFloat32(base + 12 + v * 12, true);
      const vy = view.getFloat32(base + 16 + v * 12, true);
      const vz = view.getFloat32(base + 20 + v * 12, true);
      if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) {
        errors.push(`Nicht-endliche Koordinate in Dreieck ${t}.`);
        break;
      }
      if (vx < minX) minX = vx;
      if (vy < minY) minY = vy;
      if (vz < minZ) minZ = vz;
      if (vx > maxX) maxX = vx;
      if (vy > maxY) maxY = vy;
      if (vz > maxZ) maxZ = vz;
    }
  }
  const min: [number, number, number] = Number.isFinite(minX)
    ? [Number(minX.toFixed(4)), Number(minY.toFixed(4)), Number(minZ.toFixed(4))]
    : [0, 0, 0];
  const max: [number, number, number] = Number.isFinite(maxX)
    ? [Number(maxX.toFixed(4)), Number(maxY.toFixed(4)), Number(maxZ.toFixed(4))]
    : [0, 0, 0];
  return {
    valid: errors.length === 0,
    triangleCount,
    boundsMm: {
      min,
      max,
      size: [
        Number((max[0] - min[0]).toFixed(4)),
        Number((max[1] - min[1]).toFixed(4)),
        Number((max[2] - min[2]).toFixed(4)),
      ],
    },
    errors,
  };
}

/**
 * Characters that XML 1.0 forbids, even as a character reference: control characters except tab and line breaks, lone
 * surrogates and U+FFFE/U+FFFF. A single one makes the whole file unreadable for a slicer.
 */
const XML_FORBIDDEN = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

function escapeXml(value: string): string {
  return value
    .replace(XML_FORBIDDEN, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Axis-aligned bounds of a part mesh. */
function meshBounds(part: GeometryPart): { min: [number, number, number]; max: [number, number, number] } {
  const pos = part.mesh!.positions;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < part.mesh!.vertexCount; i++) {
    for (let a = 0; a < 3; a++) {
      const v = pos[i * 3 + a]!;
      if (v < min[a]!) min[a] = v;
      if (v > max[a]!) max[a] = v;
    }
  }
  return { min, max };
}

/**
 * Groups printable parts whose bounding boxes touch or overlap (within 0.02 mm) into connected sets, in input order.
 * Parts the generator lays out apart on the bed (carrier next to plate, body next to holder) stay separate objects.
 * Boxes, not surfaces, are compared on purpose: halves of a print-in-place hinge interlock without touching, and the
 * slicer must not move them apart. Generators therefore keep separate parts at least 0.1 mm apart along one axis.
 */
export function groupTouchingParts(parts: GeometryPart[], toleranceMm = 0.02): number[][] {
  const bounds = parts.map(meshBounds);
  const parent = parts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = bounds[i]!;
      const b = bounds[j]!;
      let touching = true;
      for (let ax = 0; ax < 3; ax++) {
        if (a.min[ax]! > b.max[ax]! + toleranceMm || b.min[ax]! > a.max[ax]! + toleranceMm) {
          touching = false;
          break;
        }
      }
      if (touching) parent[find(j)] = find(i);
    }
  }
  const byRoot = new Map<number, number[]>();
  for (let i = 0; i < parts.length; i++) {
    const r = find(i);
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r)!.push(i);
  }
  return [...byRoot.values()];
}

function assemblyName(parts: GeometryPart[]): string {
  const main = parts.find((p) => p.role === "body") ?? parts[0]!;
  return `${main.partId} (${parts.length} Farbkörper)`;
}

const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;

const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

/** Packs a finished model document into a 3MF file. */
function package3mf(modelXml: string): Uint8Array {
  return zipSync(
    {
      "[Content_Types].xml": strToU8(contentTypesXml),
      "_rels/.rels": strToU8(relsXml),
      "3D/3dmodel.model": strToU8(modelXml),
    },
    { level: 6 }
  );
}

/** The same for a document that comes piece by piece, so it never has to exist as a whole. */
function stream3mf(modelXml: Iterable<string>): Uint8Array {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((err, chunk) => {
    if (err) throw err;
    chunks.push(chunk);
  });
  const file = (name: string) => {
    const entry = new ZipDeflate(name, { level: 6 });
    zip.add(entry);
    return entry;
  };
  file("[Content_Types].xml").push(strToU8(contentTypesXml), true);
  file("_rels/.rels").push(strToU8(relsXml), true);
  const model = file("3D/3dmodel.model");
  for (const piece of modelXml) model.push(strToU8(piece));
  model.push(new Uint8Array(), true);
  zip.end();
  return new Uint8Array(Buffer.concat(chunks));
}

function meshObjectXml(part: GeometryPart, objId: number, material: number, compact = false): string {
  const { positions, indices, vertexCount, triangleCount } = part.mesh!;
  // A plate holds many models: no indentation and no trailing zeros there
  const pad = compact ? "" : "          ";
  const mm = (v: number) => (compact ? String(Math.round(v * 10_000) / 10_000) : v.toFixed(5));
  const vertLines: string[] = [];
  for (let i = 0; i < vertexCount; i++) {
    vertLines.push(
      `${pad}<vertex x="${mm(positions[i * 3]!)}" y="${mm(positions[i * 3 + 1]!)}" z="${mm(positions[i * 3 + 2]!)}" />`
    );
  }
  const triLines: string[] = [];
  for (let t = 0; t < triangleCount; t++) {
    triLines.push(
      `${pad}<triangle v1="${indices[t * 3]}" v2="${indices[t * 3 + 1]}" v3="${indices[t * 3 + 2]}" pid="1" p1="${material}" />`
    );
  }
  return `    <object id="${objId}" name="${escapeXml(part.partId)}" type="model" pid="1" pindex="${material}">
      <mesh>
        <vertices>
${vertLines.join("\n")}
        </vertices>
        <triangles>
${triLines.join("\n")}
        </triangles>
      </mesh>
    </object>`;
}

const assemblyObjectXml = (id: number, name: string, meshIds: number[]): string =>
  `    <object id="${id}" name="${escapeXml(name)}" type="model">
      <components>
${meshIds.map((objectId) => `        <component objectid="${objectId}" />`).join("\n")}
      </components>
    </object>`;

const colorOf = (part: GeometryPart) => (part.colorHex || "#64748B").toUpperCase();

/**
 * A full print plate: every model is stored once and placed as often as it is printed. Equal colours share one
 * material, so a slicer asks for three filaments and not for three per tag.
 */
export function exportPlate3mf(items: PlateItem[], metadata: { title: string; engineVersion: string; inputDigest: string }): Uint8Array {
  const colors = [...new Set(items.flatMap((item) => printableParts(item.parts).map(colorOf)))];
  const placed: string[] = [];
  function* document(): Generator<string> {
    yield `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${escapeXml(metadata.title)}</metadata>
  <metadata name="Application">Funkonext Forge (${escapeXml(metadata.engineVersion)})</metadata>
  <metadata name="Description">3MF Core Spec 1.2.3 · Druckplatte · Digest ${escapeXml(metadata.inputDigest.slice(0, 16))}</metadata>
  <resources>
    <basematerials id="1">
${colors.map((hex) => `        <base name="${escapeXml(hex)}" displaycolor="${escapeXml(hex)}" />`).join("\n")}
    </basematerials>
`;
    let nextId = 2;
    for (const item of items) {
      const parts = printableParts(item.parts);
      const ids: number[] = [];
      for (const part of parts) {
        ids.push(nextId);
        yield `${meshObjectXml(part, nextId++, colors.indexOf(colorOf(part)), true)}\n`;
      }
      const roots: number[] = [];
      for (const group of groupTouchingParts(parts)) {
        if (group.length > 1) {
          yield `${assemblyObjectXml(nextId, assemblyName(group.map((i) => parts[i]!)), group.map((i) => ids[i]!))}\n`;
          roots.push(nextId++);
        } else roots.push(ids[group[0]!]!);
      }
      for (const { x, y, z, turned } of item.places) {
        const at = [x, y, z].map((v) => Number(v.toFixed(4))).join(" ");
        for (const id of roots) placed.push(`    <item objectid="${id}" transform="${turned ? "0 1 0 -1 0 0" : "1 0 0 0 1 0"} 0 0 1 ${at}" />`);
      }
    }
    yield `  </resources>\n  <build>\n${placed.join("\n")}\n  </build>\n</model>`;
  }
  return stream3mf(document());
}

/**
 * Generates a genuine 3MF Core Specification 1.2.3 archive with unit="millimeter",
 * basematerials color assignments, separate named model objects, and build items.
 * Never exports hardware_reference parts.
 */
export function export3mf(
  parts: GeometryPart[],
  metadata: {
    title: string;
    revisionId?: string;
    engineVersion: string;
    inputDigest: string;
  }
): Uint8Array {
  const included = printableParts(parts);
  const materialsXml = included
    .map(
      (part, index) =>
        `        <base name="${escapeXml(part.partId)}" displaycolor="${escapeXml(colorOf(part))}" />`
    )
    .join("\n");

  const objectsXml = included.map((part, idx) => meshObjectXml(part, idx + 2, idx)).join("\n");

  // G1: parts that touch form one printable model. Slicers (Bambu Studio, Orca, PrusaSlicer) lay out every build item
  // as a separate object, so a colour relief exported as its own item ended up next to its plate. Each touching group
  // becomes ONE object whose <components> reference the coloured mesh objects at their original coordinates.
  const groups = groupTouchingParts(included);
  let nextId = included.length + 2;
  const assemblyXml: string[] = [];
  const buildItemLines: string[] = [];
  for (const group of groups) {
    if (group.length === 1) {
      buildItemLines.push(`    <item objectid="${group[0]! + 2}" />`);
      continue;
    }
    const assemblyId = nextId++;
    const name = assemblyName(group.map((idx) => included[idx]!));
    assemblyXml.push(assemblyObjectXml(assemblyId, name, group.map((idx) => idx + 2)));
    buildItemLines.push(`    <item objectid="${assemblyId}" />`);
  }
  const buildItemsXml = buildItemLines.join("\n");

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${escapeXml(metadata.title)}</metadata>
  <metadata name="Application">Funkonext Forge (${escapeXml(metadata.engineVersion)})</metadata>
  <metadata name="Description">3MF Core Spec 1.2.3 · Revision ${escapeXml(metadata.revisionId || "working-copy")} · Digest ${escapeXml(metadata.inputDigest.slice(0, 16))} · ${groups.length} Druckobjekt(e) aus ${included.length} Farbkörper(n)</metadata>
  <resources>
    <basematerials id="1">
${materialsXml}
    </basematerials>
${objectsXml}${assemblyXml.length > 0 ? `\n${assemblyXml.join("\n")}` : ""}
  </resources>
  <build>
${buildItemsXml}
  </build>
</model>`;

  return package3mf(modelXml);
}

export interface ThreeMfValidationReport {
  valid: boolean;
  unit: string | null;
  /** Printable mesh objects (one per colour body). */
  objectIds: string[];
  objectNames: string[];
  /** Build items, i.e. objects the slicer places on the bed: one per touching group of colour bodies. */
  buildItemCount: number;
  /** Component counts of the grouped build objects. */
  assemblies: Array<{ id: string; name: string; componentCount: number }>;
  vertexCount: number;
  triangleCount: number;
  materialCount: number;
  errors: string[];
}

export function validate3mf(bytes: Uint8Array): ThreeMfValidationReport {
  const errors: string[] = [];
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch (err) {
    return {
      valid: false,
      unit: null,
      objectIds: [],
      objectNames: [],
      buildItemCount: 0,
      assemblies: [],
      vertexCount: 0,
      triangleCount: 0,
      materialCount: 0,
      errors: [`Ungültiges ZIP/3MF-Archiv: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
  if (!entries["[Content_Types].xml"]) errors.push("Fehlende [Content_Types].xml.");
  if (!entries["_rels/.rels"]) errors.push("Fehlende _rels/.rels.");
  if (!entries["3D/3dmodel.model"]) {
    errors.push("Fehlende 3D/3dmodel.model.");
    return { valid: false, unit: null, objectIds: [], objectNames: [], buildItemCount: 0, assemblies: [], vertexCount: 0, triangleCount: 0, materialCount: 0, errors };
  }

  const xml = strFromU8(entries["3D/3dmodel.model"]);
  const forbidden = xml.match(XML_FORBIDDEN);
  if (forbidden) {
    const codes = [...new Set(forbidden)].slice(0, 5).map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
    errors.push(`3MF enthält in XML unzulässige Steuerzeichen (${codes.join(", ")}).`);
  }
  const unitMatch = xml.match(/<model[^>]*\bunit="([^"]+)"/);
  const unit = unitMatch?.[1] ?? null;
  if (unit !== "millimeter") errors.push(`Erwartete Einheit 'millimeter', gefunden: '${unit ?? "keine"}'.`);

  // Mesh objects are the printable colour bodies; component objects bundle touching bodies into one model (G1)
  const objectBlocks = [...xml.matchAll(/<object\s+([^>]*)>([\s\S]*?)<\/object>/g)].map((m) => ({
    id: /\bid="([^"]+)"/.exec(m[1]!)?.[1] ?? "",
    name: /\bname="([^"]+)"/.exec(m[1]!)?.[1] ?? "",
    hasMesh: m[2]!.includes("<mesh>"),
    components: [...m[2]!.matchAll(/<component\s+[^>]*objectid="([^"]+)"/g)].map((c) => c[1]!),
  }));
  const meshObjects = objectBlocks.filter((o) => o.hasMesh);
  const objectIds = meshObjects.map((o) => o.id);
  const objectNames = meshObjects.map((o) => o.name);
  const assemblies = objectBlocks.filter((o) => o.components.length > 0);
  const buildItems = [...xml.matchAll(/<item\s+([^>]*)\/>/g)].map((m) => ({
    id: /\bobjectid="([^"]+)"/.exec(m[1]!)?.[1] ?? "",
    transform: /\btransform="([^"]+)"/.exec(m[1]!)?.[1] ?? "",
  }));
  const buildItemObjectIds = buildItems.map((i) => i.id);
  const knownIds = new Set(objectBlocks.map((o) => o.id));
  for (const ref of [...buildItemObjectIds, ...assemblies.flatMap((a) => a.components)]) {
    if (!knownIds.has(ref)) errors.push(`3MF verweist auf unbekanntes Objekt ${ref}.`);
  }
  // Copies on a print plate share one object and differ in their place
  const places = new Map<string, string[]>(objectIds.map((id) => [id, []]));
  for (const { id, transform } of buildItems) {
    for (const meshId of places.has(id) ? [id] : assemblies.find((a) => a.id === id)?.components ?? []) places.get(meshId)?.push(transform);
  }
  for (const [id, at] of places) {
    const distinct = new Set(at).size;
    if (distinct !== at.length || !distinct) errors.push(`Modellobjekt ${id} wird ${at.length}-mal statt genau einmal platziert.`);
  }
  const vertexCount = (xml.match(/<vertex\s+/g) ?? []).length;
  const triangleCount = (xml.match(/<triangle\s+/g) ?? []).length;
  const materialCount = (xml.match(/<base\s+name="/g) ?? []).length;

  if (objectIds.length === 0) errors.push("3MF enthält keine Modellobjekte.");
  if (vertexCount === 0 || triangleCount === 0) errors.push("3MF enthält keine Mesh-Geometrie.");
  if (!xml.includes("<build>")) errors.push("3MF enthält keinen <build>-Abschnitt.");

  return {
    valid: errors.length === 0,
    unit,
    objectIds,
    objectNames,
    buildItemCount: buildItemObjectIds.length,
    assemblies: assemblies.map((a) => ({ id: a.id, name: a.name, componentCount: a.components.length })),
    vertexCount,
    triangleCount,
    materialCount,
    errors,
  };
}

export function exportStlZip(
  parts: GeometryPart[],
  manifest: Record<string, unknown>
): Uint8Array {
  const included = printableParts(parts);
  const files: Record<string, Uint8Array> = {
    "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
  };
  for (const part of included) {
    const safeName = part.partId.replace(/[^a-zA-Z0-9_-]/g, "_");
    files[`parts/${safeName}.stl`] = exportBinaryStl([part], `Funkonext Forge ${safeName} (mm)`);
  }
  return zipSync(files, { level: 6 });
}

/** Packs finished files into one ZIP, e.g. the print kit of the cabinet planner. */
export function zipFiles(files: Record<string, Uint8Array>): Uint8Array {
  return zipSync(files, { level: 6 });
}
