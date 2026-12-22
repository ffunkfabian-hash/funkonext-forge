/** A `fetch` that gives up after a while, body included. Without a limit one silent service holds up whoever waits for it. */
export function withTimeout(fetchFn: typeof fetch, ms: number): typeof fetch {
  return (input, init) => fetchFn(input, { ...init, signal: AbortSignal.timeout(ms) });
}
