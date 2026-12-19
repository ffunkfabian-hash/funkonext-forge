import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX_IN_MEMORY = 600;
const SUFFIX = ".png";

/**
 * Finished preview pictures: the latest in memory and, with a folder, all of the public catalog on disk, so that
 * they survive a restart. The folder is only a cache; without it or when it cannot be written, pictures are drawn again.
 */
export class ThumbnailStore {
  private readonly memory = new Map<string, Buffer>();
  private reported = false;

  constructor(private readonly dir: string | null = null) {}

  public get keepsFiles(): boolean {
    return this.dir !== null;
  }

  public async get(key: string): Promise<Buffer | null> {
    const cached = this.memory.get(key);
    if (cached) {
      // Moves to the end: what was not used for the longest time goes first
      this.memory.delete(key);
      this.memory.set(key, cached);
      return cached;
    }
    if (!this.dir) return null;
    const stored = await readFile(this.file(key)).catch(() => null);
    if (!stored?.length) return null;
    this.remember(key, stored);
    return stored;
  }

  /** `onDisk` only for what everybody may see: files are not deleted together with a member's content. */
  public async put(key: string, png: Buffer, onDisk: boolean): Promise<void> {
    this.remember(key, png);
    if (onDisk) await this.write(key, png);
  }

  /** Stores a picture nobody asked for yet, without pushing others out of memory. Returns whether that worked. */
  public async write(key: string, png: Buffer): Promise<boolean> {
    if (!this.dir) return false;
    // Written aside first: a crash must not leave half a picture behind
    const draft = `${this.file(key)}.${randomUUID()}.tmp`;
    try {
      await mkdir(this.dir, { recursive: true });
      await writeFile(draft, png);
      await rename(draft, this.file(key));
      return true;
    } catch (err) {
      await rm(draft, { force: true }).catch(() => {});
      if (!this.reported) console.error("[thumbnails] Vorschaubilder lassen sich nicht speichern:", err instanceof Error ? err.message : err);
      this.reported = true;
      return false;
    }
  }

  public async storedKeys(): Promise<Set<string>> {
    const files = this.dir ? await readdir(this.dir).catch(() => [] as string[]) : [];
    return new Set(files.filter((f) => f.endsWith(SUFFIX)).map((f) => f.slice(0, -SUFFIX.length)));
  }

  /** Deletes pictures of changed or withdrawn models and of earlier generators, and what a crash left behind. */
  public async removeAllExcept(keep: ReadonlySet<string>): Promise<number> {
    if (!this.dir) return 0;
    const files = await readdir(this.dir).catch(() => [] as string[]);
    let removed = 0;
    for (const file of files) {
      const target = path.join(this.dir, file);
      // A fresh draft is just being written
      const isOld = file.endsWith(".tmp")
        ? await stat(target).then((s) => Date.now() - s.mtimeMs > 60_000, () => false)
        : file.endsWith(SUFFIX) && !keep.has(file.slice(0, -SUFFIX.length));
      if (isOld) await rm(target, { force: true }).then(() => removed++, () => {});
    }
    return removed;
  }

  private remember(key: string, png: Buffer): void {
    this.memory.delete(key);
    this.memory.set(key, png);
    if (this.memory.size > MAX_IN_MEMORY) this.memory.delete(this.memory.keys().next().value!);
  }

  private file(key: string): string {
    return path.join(this.dir!, key + SUFFIX);
  }
}
