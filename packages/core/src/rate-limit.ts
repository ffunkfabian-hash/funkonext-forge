/** Sliding-window limiter. State lives in memory, which is enough for the single-instance deployment. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly code: string,
    private readonly hint = "Zu viele Versuche. Bitte warte kurz und versuche es erneut."
  ) {}

  /** Throws with status 429 if the limit is reached, without counting anything. */
  public assertBelow(key: string): void {
    if (this.recent(key).length < this.max) return;
    const err = new Error(`${this.code}: ${this.hint}`) as Error & { statusCode?: number };
    err.statusCode = 429;
    throw err;
  }

  /** Counts one attempt, or throws with status 429 once the limit is reached. */
  public hit(key: string): void {
    this.assertBelow(key);
    if (this.hits.size > 10_000) this.dropExpired(Date.now());
    this.hits.set(key, [...this.recent(key), Date.now()]);
  }

  private recent(key: string): number[] {
    const now = Date.now();
    return (this.hits.get(key) ?? []).filter((ts) => now - ts < this.windowMs);
  }

  public reset(key: string): void {
    this.hits.delete(key);
  }

  private dropExpired(now: number): void {
    for (const [key, stamps] of this.hits) {
      if (now - (stamps[stamps.length - 1] ?? 0) >= this.windowMs) this.hits.delete(key);
    }
  }
}
