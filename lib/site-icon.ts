import "server-only";
import { safeFetch } from "./safe-fetch";
import { iconCandidates, imageTypeOf, siteUrl } from "./site-icon-rules";

export type SiteIcon = { type: string; data: Uint8Array<ArrayBuffer> };

const UA = { "user-agent": "Mozilla/5.0 (compatible; MarketingHubIcons/1.0)" };
const MAX_HTML = 1_000_000, MAX_ICON = 300_000, MAX_TRIES = 4;
const KEEP_MS = 7 * 86_400_000, RETRY_MS = 3_600_000, MAX_KEPT = 300;

/** The body as bytes, or null when it is larger than `max` (with `cut`, the first `max` bytes instead). */
async function read(res: Response, max: number, cut = false): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!res.body) return null;
  const reader = res.body.getReader(), parts: Uint8Array[] = [];
  let n = 0;
  while (n <= max) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.byteLength; }
  if (n > max) { reader.cancel().catch(() => {}); if (!cut) return null; }
  return new Uint8Array(Buffer.concat(parts).subarray(0, max));
}

async function find(site: string): Promise<SiteIcon | null> {
  const signal = AbortSignal.timeout(20_000);
  const get = async (url: string, accept: string) => {
    const res = await safeFetch(url, { headers: { ...UA, accept }, signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
    if (!res.ok) { res.body?.cancel().catch(() => {}); return null; }
    return res;
  };
  let html = "", page = site;
  try { const res = await get(site, "text/html,*/*;q=0.5"); if (res) { page = res.url || site; html = new TextDecoder().decode((await read(res, MAX_HTML, true)) ?? undefined); } } catch { /* still try /favicon.ico */ }
  const all = iconCandidates(html, page), tries = [...new Set([...all.slice(0, MAX_TRIES - 1), all.at(-1)!])];
  for (const url of tries) {
    try {
      const res = await get(url, "image/*,*/*;q=0.5"), data = res && (await read(res, MAX_ICON)), type = data && imageTypeOf(data);
      if (data && type) return { type, data };
    } catch { /* try the next one */ }
  }
  return null;
}

const kept = new Map<string, { until: number; icon: Promise<SiteIcon | null> }>();

/** A website's own icon, kept in memory for a week (an hour when none was found). Requests at the same time share one download. */
export function siteIcon(website: string | null | undefined): Promise<SiteIcon | null> {
  const site = siteUrl(website);
  if (!site) return Promise.resolve(null);
  const hit = kept.get(site);
  if (hit && hit.until > Date.now()) return hit.icon;
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
  const entry = { until: Date.now() + KEEP_MS, icon: find(site).catch(() => null) };
  kept.set(site, entry);
  entry.icon.then((icon) => { if (!icon) entry.until = Date.now() + RETRY_MS; });
  return entry.icon;
}
