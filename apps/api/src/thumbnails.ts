import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX_BYTES_IN_MEMORY = 48 * 1024 * 1024;
/** Kept of full turns on disk, about 700 models; the ones not read for the longest time go first. */
const MAX_SPIN_BYTES = 500 * 1024 * 1024;
const PICTURE = /\.(?:png|jpg)$/;
/** How exactly the files show when a picture was last looked at */
const TOUCH_EVERY_MS = 60_000;
/** The strips of a full turn are JPEGs, everything else is a PNG. */
const isSpin = (key: string) => /-spin\d+$/.test(key);
const fileName = (key: string) => key + (isSpin(key) ? ".jpg" : ".png");

/**
 * Finished preview pictures: the latest in memory and, with a folder, all of the public catalog on disk, so that
 * they survive a restart. The folder is only a cache; without it or when it cannot be written, pictures are drawn again.
 */
export class ThumbnailStore {
  private readonly memory = new Map<string, Buffer>();
  /** When the file of a full turn in memory was last marked as used */
  private readonly touched = new Map<string, number>();
  private bytes = 0;
  private reported = false;

  /** Bytes of full turns on disk, once counted */
  private spinBytes: number | null = null;
  private tidying: Promise<void> = Promise.resolve();

  constructor(
    private readonly dir: string | null = null,
    private readonly maxSpinBytes = MAX_SPIN_BYTES
  ) {}

  public get keepsFiles(): boolean {
    return this.dir !== null;
  }

  public async get(key: string): Promise<Buffer | null> {
    const cached = this.memory.get(key);
    if (cached) {
      // Moves to the end: what was not used for the longest time goes first
      this.memory.delete(key);
      this.memory.set(key, cached);
      if (isSpin(key) && Date.now() - (this.touched.get(key) ?? 0) >= TOUCH_EVERY_MS) this.touch(key);
      return cached;
    }
    if (!this.dir) return null;
    const stored = await readFile(this.file(key)).catch(() => null);
    if (!stored?.length) return null;
    this.remember(key, stored);
    if (isSpin(key)) this.touch(key);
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
      if (isSpin(key)) await (this.tidying = this.tidying.then(() => this.limitSpins(png.length)));
      return true;
    } catch (err) {
      await rm(draft, { force: true }).catch(() => {});
      if (!this.reported) console.error("[thumbnails] Vorschaubilder lassen sich nicht speichern:", err instanceof Error ? err.message : err);
      this.reported = true;
      return false;
    }
  }

  /** Bytes of a stored picture, 0 if there is none. */
  public async sizeOf(key: string): Promise<number> {
    return this.dir ? stat(this.file(key)).then((s) => s.size, () => 0) : 0;
  }

  /** Marks stored full turns as just used, the most important first, so that they stay longest. */
  public async keepLongest(keys: readonly string[]): Promise<void> {
    if (!this.dir) return;
    const now = Date.now();
    for (const [i, key] of keys.entries()) await utimes(this.file(key), new Date(now - i), new Date(now - i)).catch(() => {});
  }

  /** What may be drawn ahead of full turns. The rest of the room stays for those visitors ask for. */
  public get spinBytesAhead(): number {
    return this.maxSpinBytes * 0.6;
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

  private async limitSpins(added: number): Promise<void> {
    if (this.spinBytes !== null) this.spinBytes += added;
    if (this.spinBytes !== null && this.spinBytes <= this.maxSpinBytes) return;
    const files = (await readdir(this.dir!).catch(() => [] as string[])).filter((f) => f.endsWith(".jpg"));
    const known = await Promise.all(files.map(async (f) => {
      const target = path.join(this.dir!, f);
      return stat(target).then(({ size, mtimeMs }) => ({ target, size, mtimeMs }), () => ({ target, size: 0, mtimeMs: 0 }));
    }));
    let bytes = known.reduce((sum, f) => sum + f.size, 0);
    if (bytes > this.maxSpinBytes) {
      // Some room at once, so that this does not happen again with the next picture
      for (const f of known.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
        if (bytes <= this.maxSpinBytes * 0.8) break;
        await rm(f.target, { force: true }).then(() => { bytes -= f.size; }, () => {});
      }
    }
    this.spinBytes = bytes;
  }

  /** Full turns are limited: what is still looked at must not go first, even while it comes from memory. */
  private touch(key: string): void {
    if (!this.dir) return;
    this.touched.set(key, Date.now());
    void utimes(this.file(key), new Date(), new Date()).catch(() => {});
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
    this.touched.delete(key);
  }

  private file(key: string): string {
    return path.join(this.dir!, fileName(key));
  }
}
