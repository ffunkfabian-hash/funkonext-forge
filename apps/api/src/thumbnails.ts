import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX_BYTES_IN_MEMORY = 48 * 1024 * 1024;
const PICTURE = /\.(?:png|jpg)$/;
/** The strips of a full turn are JPEGs, everything else is a PNG. */
const fileName = (key: string) => key + (/-spin\d+$/.test(key) ? ".jpg" : ".png");

/**
 * Finished preview pictures: the latest in memory and, with a folder, all of the public catalog on disk, so that
 * they survive a restart. The folder is only a cache; without it or when it cannot be written, pictures are drawn again.
 */
export class ThumbnailStore {
  private readonly memory = new Map<string, Buffer>();
  private bytes = 0;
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
    return new Set(files.filter((f) => PICTURE.test(f)).map((f) => f.replace(PICTURE, "")));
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
        : PICTURE.test(file) && !keep.has(file.replace(PICTURE, ""));
      if (isOld) await rm(target, { force: true }).then(() => removed++, () => {});
    }
    return removed;
  }

  private remember(key: string, png: Buffer): void {
    this.forget(key);
    this.memory.set(key, png);
    this.bytes += png.length;
    while (this.bytes > MAX_BYTES_IN_MEMORY && this.memory.size > 1) this.forget(this.memory.keys().next().value!);
  }

  private forget(key: string): void {
    this.bytes -= this.memory.get(key)?.length ?? 0;
    this.memory.delete(key);
  }

  private file(key: string): string {
    return path.join(this.dir!, fileName(key));
  }
}
