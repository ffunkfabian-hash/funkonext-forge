import { createHash } from "node:crypto";

/** Keys contain what visitors typed. Longer ones are stored as a digest, so that nobody can fill the memory with them. */
const MAX_KEY_LENGTH = 320;
const compact = (key: string) => (key.length > MAX_KEY_LENGTH ? createHash("sha256").update(key).digest("hex") : key);

/** Sliding-window limiter. State lives in memory, which is enough for the single-instance deployment. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private sweep: NodeJS.Timeout | null = null;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly code: string,
    private readonly hint = "Zu viele Versuche. Bitte warte kurz und versuche es erneut."
  ) {}

  /** Throws with status 429 if the limit is reached, without counting anything. */
  public assertBelow(key: string): void {
    if (this.isBelow(key)) return;
    const err = new Error(`${this.code}: ${this.hint}`) as Error & { statusCode?: number };
    err.statusCode = 429;
    throw err;
  }

  public isBelow(key: string): boolean {
    return this.recent(key).length < this.max;
  }

  /** Counts one attempt, or throws with status 429 once the limit is reached. */
  public hit(key: string): void {
    this.assertBelow(key);
    if (this.hits.size > 10_000) this.dropExpired(Date.now());
    this.hits.set(compact(key), [...this.recent(key), Date.now()]);
    this.scheduleSweep();
  }

  private recent(key: string): number[] {
    const now = Date.now();
    return (this.hits.get(compact(key)) ?? []).filter((ts) => now - ts < this.windowMs);
  }

  public reset(key: string): void {
    this.hits.delete(compact(key));
  }

  /** Keys contain IP addresses, so none may outlive its window by more than one further window. */
  private scheduleSweep(): void {
    if (this.sweep) return;
    this.sweep = setTimeout(() => {
      this.sweep = null;
      this.dropExpired(Date.now());
      if (this.hits.size > 0) this.scheduleSweep();
    }, this.windowMs);
    this.sweep.unref();
  }

  private dropExpired(now: number): void {
    for (const [key, stamps] of this.hits) {
      if (now - (stamps[stamps.length - 1] ?? 0) >= this.windowMs) this.hits.delete(key);
    }
  }
}
