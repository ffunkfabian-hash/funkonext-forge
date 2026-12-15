import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

const ALLOWED_IMPORTS = {
  "packages/contracts": new Set([]),
  "packages/geometry": new Set(["@funkonext/contracts"]),
  "packages/core": new Set(["@funkonext/contracts", "@funkonext/geometry"]),
  "packages/ui": new Set(["@funkonext/contracts"]),
  "packages/modules/labels": new Set(["@funkonext/contracts", "@funkonext/core", "@funkonext/geometry", "@funkonext/ui"]),
  "packages/modules/spare-parts": new Set(["@funkonext/contracts", "@funkonext/core", "@funkonext/geometry", "@funkonext/ui"]),
  "apps/worker": new Set(["@funkonext/contracts", "@funkonext/core", "@funkonext/geometry", "@funkonext/module-labels", "@funkonext/module-spare-parts"]),
  "apps/api": new Set(["@funkonext/contracts", "@funkonext/core", "@funkonext/geometry", "@funkonext/module-labels", "@funkonext/module-spare-parts"]),
  "apps/web": new Set(["@funkonext/contracts", "@funkonext/ui", "@funkonext/module-labels", "@funkonext/module-spare-parts"]),
};

async function walk(dir) {
  const results = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...(await walk(full)));
    else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) results.push(full);
  }
  return results;
}

const violations = [];
const importRe = /(?:from|import)\s+["']([^"']+)["']/g;

for (const [pkgRel, allowed] of Object.entries(ALLOWED_IMPORTS)) {
  const pkgDir = path.join(ROOT, pkgRel);
  const files = await walk(pkgDir);
  for (const file of files) {
    const src = await readFile(file, "utf8");
    const relFile = path.relative(ROOT, file).replace(/\\/g, "/");
    for (const m of src.matchAll(importRe)) {
      const spec = m[1];
      if (spec.includes("FORGE_ThreeJS") || spec.includes("../../../FORGE_ThreeJS")) {
        violations.push(`${relFile}: Verbotene Abhängigkeit auf Altprojekt (${spec})`);
      }
      if (spec.startsWith("@funkonext/")) {
        const pkgName = spec.split("/").slice(0, 2).join("/");
        if (!allowed.has(pkgName)) {
          violations.push(`${relFile}: Paketgrenze verletzt (${pkgRel} darf ${pkgName} nicht importieren)`);
        }
      }
      if (pkgRel === "packages/core" && spec.includes("packages/modules")) {
        violations.push(`${relFile}: Core darf keine Fachmodule importieren (${spec})`);
      }
    }
  }
}

// Verify no unpinned "latest" or wildcard versions in package.json files
const pkgFiles = [
  path.join(ROOT, "package.json"),
  ...Object.keys(ALLOWED_IMPORTS).map((p) => path.join(ROOT, p, "package.json")),
];
for (const file of pkgFiles) {
  let raw;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    continue;
  }
  const json = JSON.parse(raw);
  for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
    const deps = json[field] || {};
    for (const [name, ver] of Object.entries(deps)) {
      if (ver === "latest" || ver === "*" || String(ver).startsWith("^") || String(ver).startsWith("~")) {
        violations.push(`${path.relative(ROOT, file)}: Ungepinnte Abhängigkeit ${name}@${ver}`);
      }
    }
  }
}

if (violations.length) {
  console.error("Paketgrenzen-Prüfung fehlgeschlagen:\n" + violations.map((v) => " - " + v).join("\n"));
  process.exit(1);
}
console.log("PASS · Paketgrenzen, Isolierung vom Altprojekt und gepinnte Abhängigkeiten geprüft.");
