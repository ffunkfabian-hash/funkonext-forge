/**
 * Collects the licence texts of every package the platform ships or runs, taken from the installed packages.
 * Run `npm run licenses` after changing dependencies; tests/legal.test.ts fails if the files are out of date.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
export const LICENSE_TEXT_FILE = path.join(root, "apps/web/public/third-party-licenses.txt");
export const LICENSE_LIST_FILE = path.join(root, "apps/web/src/third-party.json");

interface LockEntry {
  version?: string;
  license?: string;
  link?: boolean;
  dev?: boolean;
  devOptional?: boolean;
  optional?: boolean;
  dependencies?: Record<string, string>;
}

// MIT requires the notice even where a package ships without a licence file
const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** Drawings and names of the key tag designs and the symbol library; their licence texts lie next to the designs. */
const ASSETS = [
  { name: "Fluent Emoji High Contrast (Microsoft)", license: "MIT", file: "fluent-emoji.txt" },
  { name: "Material Icons (Google)", license: "Apache-2.0", file: "material-icons.txt" },
  { name: "Unicode CLDR, deutsche Namen der Motive", license: "Unicode-3.0", file: "unicode-cldr.txt" },
];

function licenseText(dir: string, name: string, license: string): string {
  const files = readdirSync(dir).filter((f) => /^(?:licen[cs]e|copying|notice)/i.test(f)).sort();
  const text = files
    .map((f) => readFileSync(path.join(dir, f), "utf8").replace(/\r\n?/g, "\n").trim())
    .join("\n\n");
  if (text) return text;
  const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { author?: string | { name?: string } };
  const author = typeof pkg.author === "string" ? pkg.author.replace(/\s*<[^>]*>/, "") : pkg.author?.name;
  if (license !== "MIT" || !author) throw new Error(`${name}: keine Lizenzdatei gefunden, bitte von Hand klären.`);
  return `Copyright (c) ${author}\n\n${MIT_TEXT}`;
}

export function collectLicenses(): { text: string; list: string } {
  const { packages } = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8")) as {
    packages: Record<string, LockEntry>;
  };
  const sections = new Map<string, string>();
  const versions = new Map<string, string>();
  for (const [location, entry] of Object.entries(packages)) {
    // Optional packages depend on the operating system and are only used for building
    if (!location.includes("node_modules/") || entry.link || entry.dev || entry.devOptional || entry.optional) continue;
    const name = location.slice(location.lastIndexOf("node_modules/") + "node_modules/".length);
    const dir = path.join(root, location);
    if (!existsSync(dir)) throw new Error(`${name} ist nicht installiert, bitte zuerst „npm ci“ ausführen.`);
    const license = name === "dejavu-fonts-ttf" ? "Bitstream Vera / DejaVu Fonts License" : (entry.license ?? "");
    const key = `${name} ${entry.version}`;
    sections.set(key, `${"=".repeat(78)}\n${key}\n${license}\n${"=".repeat(78)}\n\n${licenseText(dir, name, license)}\n`);
    versions.set(name, entry.version ?? "");
  }
  for (const { name, license, file } of ASSETS) {
    const text = readFileSync(path.join(root, "packages/modules/labels/src/designs/licenses", file), "utf8").replace(/\r\n?/g, "\n").trim();
    sections.set(name, `${"=".repeat(78)}\n${name}\n${license}\n${"=".repeat(78)}\n\n${text}\n`);
  }
  const direct: Record<string, string> = {};
  for (const [location, entry] of Object.entries(packages)) {
    if (location.includes("node_modules/")) continue;
    for (const name of Object.keys(entry.dependencies ?? {})) {
      if (versions.has(name)) direct[name] = versions.get(name)!;
    }
  }
  const byName = (a: [string, string], b: [string, string]) => (a[0] < b[0] ? -1 : 1);
  const text =
    "Funkonext Forge: Lizenztexte der verwendeten Open-Source-Pakete, Schriften und Motive\n\n" +
    [...sections].sort(byName).map(([, section]) => section).join("\n");
  return { text, list: JSON.stringify(Object.fromEntries(Object.entries(direct).sort(byName)), null, 2) + "\n" };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { text, list } = collectLicenses();
  writeFileSync(LICENSE_TEXT_FILE, text);
  writeFileSync(LICENSE_LIST_FILE, list);
  console.log(`${(text.match(/^={78}$/gm)?.length ?? 0) / 2} Lizenztexte geschrieben.`);
}
