import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Every file that decides how a model looks: the kernel, all generators and the renderer. */
const RENDER_SOURCES = ["../../geometry/src", "../../modules/labels/src", "../../modules/spare-parts/src", "../../contracts/src"];

function computeFingerprint(): string {
  const hash = createHash("sha256");
  for (const dir of RENDER_SOURCES) {
    const root = path.resolve(import.meta.dirname, dir);
    if (!existsSync(root)) continue;
    const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).sort();
    for (const file of files) hash.update(file.replace(/\\/g, "/")).update(readFileSync(path.join(root, file)));
  }
  return hash.digest("hex").slice(0, 8);
}

/**
 * Identifies the code that renders previews. It changes by itself with every geometry change, so cached
 * pictures can never outlive the generator that made them.
 */
export const RENDER_FINGERPRINT = computeFingerprint();

/** Cache key of a preview picture: rendering code plus the content it shows. */
export function thumbnailKey(content: string): string {
  return RENDER_FINGERPRINT + createHash("sha256").update(content).digest("hex").slice(0, 8);
}
