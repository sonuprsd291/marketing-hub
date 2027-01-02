/*
 * Keeps a website scan from being mistaken for an attack. Shopify and most firewalls answer 429 ("too many requests") when pages are read
 * too fast: that is about the scan, never about the page. Pure: no server imports, so tests can load it.
 */

/** The server refused because of our speed; the page itself was not judged. */
export const isRateLimited = (status: number | null | undefined) => status === 429;

/** How long a Retry-After header asks to wait (seconds or a date), in ms. Null when there is none. */
export function retryAfterMs(header: string | null | undefined, now = Date.now()): number | null {
  const v = header?.trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const at = Date.parse(v);
  return isNaN(at) ? null : Math.max(0, at - now);
}

export type ScanPace = { turn: () => Promise<void>; refused: (retryAfter?: string | null) => boolean };
type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
const clock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

/**
 * One pace shared by all workers of a scan. Full speed until the site refuses; then every worker waits, and requests go out one at a
 * time with a growing gap. `refused` says whether to try that page again: false once the waiting budget is used up.
 */
export function scanPace(budgetMs = 120_000, { now, sleep }: Clock = clock): ScanPace {
  let gap = 0, next = 0, end = 0;
  return {
    async turn() {
      if (!gap) return;
      const at = Math.max(now(), next);
      next = at + gap;
      if (at > now()) await sleep(at - now());
    },
    refused(retryAfter) {
      if (!end) end = now() + budgetMs;
      const wait = Math.min(30_000, Math.max(2_000, retryAfterMs(retryAfter, now()) ?? 5_000));
      gap = Math.min(2_000, Math.max(500, gap * 1.5));
      next = Math.max(next, now() + wait);
      return next < end;
    },
  };
}
