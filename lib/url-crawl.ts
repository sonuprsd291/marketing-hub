import "server-only";
import { extract } from "./tech-rules";
import { resolvePublicUrl, pinnedFetch } from "./safe-fetch";
import { isRateLimited, retryAfterMs } from "./scan-pace";
import type { CrawlFacts, CrawlHop } from "./crawl-math";

const UA = { "user-agent": "MarketingHubAudit/1.0 (+index coverage check)", accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" };
const MAX_HOPS = 5, MAX_BYTES = 1_500_000;

/** Reads at most `max` bytes of the body, then stops the download. */
async function readCapped(res: Response, max: number): Promise<{ text: string; bytes: number }> {
  if (!res.body) return { text: "", bytes: 0 };
  const reader = res.body.getReader(), parts: Uint8Array[] = [];
  let bytes = 0;
  while (bytes < max) { const { done, value } = await reader.read(); if (done) break; parts.push(value); bytes += value.byteLength; }
  reader.cancel().catch(() => {});
  return { text: new TextDecoder().decode(Buffer.concat(parts).subarray(0, max)), bytes };
}

const empty = (url: string, hops: CrawlHop[], error: string, ms: number): CrawlFacts => ({ status: 0, finalUrl: url, hops, type: "", title: "", description: "", h1: "", h1Count: 0, canonical: "", robots: "", noindex: false, words: 0, ms, bytes: 0, error });

/**
 * Fetches one page the way a crawler would: follows redirects one hop at a time (each hop checked to be a public
 * address), records every hop, and reads the facts that decide indexing. Read-only.
 */
export async function crawlUrl(url: string, timeoutMs = 15_000): Promise<CrawlFacts> {
  const started = Date.now(), hops: CrawlHop[] = [];
  let current = url, waited = false;
  try {
    for (let i = 0; i <= MAX_HOPS; i++) {
      const { url: u, address } = await resolvePublicUrl(current);
      const res = await pinnedFetch(u, address, { headers: UA, signal: AbortSignal.timeout(timeoutMs) });
      // Asked too fast: wait as long as the site asks (at most 10 seconds) and try this address once more.
      if (isRateLimited(res.status) && !waited) {
        waited = true;
        const wait = Math.min(10_000, Math.max(1_000, retryAfterMs(res.headers.get("retry-after")) ?? 4_000));
        if (Date.now() - started + wait < timeoutMs) { res.body?.cancel().catch(() => {}); await new Promise((r) => setTimeout(r, wait)); i--; continue; }
      }
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        res.body?.cancel().catch(() => {});
        hops.push({ url: current, status: res.status });
        current = new URL(location, current).toString();
        continue;
      }
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      const header = (res.headers.get("x-robots-tag") ?? "").toLowerCase();
      const html = /html/.test(type) || !type;
      const { text, bytes } = html && res.status < 400 ? await readCapped(res, MAX_BYTES) : (res.body?.cancel().catch(() => {}), { text: "", bytes: 0 });
      const e = text ? extract(text) : null;
      let canonical = e?.canonical ?? "";
      try { if (canonical) canonical = new URL(canonical, current).toString(); } catch { /* keep as written */ }
      const robots = [e?.robots ?? "", header].filter(Boolean).join(", ");
      return {
        status: res.status, finalUrl: current, hops, type,
        title: (e?.title ?? "").slice(0, 300), description: (e?.description ?? "").slice(0, 400), h1: (e?.h1[0] ?? "").slice(0, 300), h1Count: e?.h1.length ?? 0,
        canonical: canonical.slice(0, 500), robots: robots.slice(0, 200), noindex: /noindex|\bnone\b/.test(robots),
        words: e?.words ?? 0, textHash: e?.textHash ?? "", sketch: e?.sketch ?? [], ms: Date.now() - started, bytes, error: "",
      };
    }
    return { ...empty(current, hops, "Too many redirects (more than 5).", Date.now() - started), status: hops.at(-1)?.status ?? 0 };
  } catch (err) {
    const msg = err instanceof Error ? (err.name === "TimeoutError" || err.name === "AbortError" ? "No answer in time." : err.message) : "Couldn't fetch the page.";
    return empty(current, hops, msg.slice(0, 160), Date.now() - started);
  }
}
