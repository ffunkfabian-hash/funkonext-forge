import type { GeometryResult } from "@funkonext/contracts";

/** Keeps the latest built models, so that opening the same template again does not compute it again. */
export class GeometryCache {
  private readonly entries = new Map<string, { result: GeometryResult; bytes: number }>();
  private bytes = 0;

  constructor(private readonly maxBytes = 24 * 1024 * 1024) {}

  public get(key: string): GeometryResult | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    // Moves to the end: what was not used for the longest time goes first
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.result;
  }

  public set(key: string, result: GeometryResult): void {
    // Numbers take 8 bytes; the rest of a result is small next to the mesh
    const bytes =
      4096 +
      (result.svgTopView?.length ?? 0) * 2 +
      result.parts.reduce((n, p) => n + 8 * ((p.mesh?.positions.length ?? 0) + (p.mesh?.indices.length ?? 0)), 0);
    if (bytes > this.maxBytes / 4) return;
    this.bytes += bytes - (this.entries.get(key)?.bytes ?? 0);
    this.entries.delete(key);
    this.entries.set(key, { result, bytes });
    for (const [oldest, entry] of this.entries) {
      if (this.bytes <= this.maxBytes) break;
      this.entries.delete(oldest);
      this.bytes -= entry.bytes;
    }
  }
}
