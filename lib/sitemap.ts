/** Reads a website's sitemap so new articles can link to real, relevant pages. */
import { safeFetch } from "./safe-fetch";

export function parseSitemapXml(xml: string): { urls: string[]; sitemaps: string[] } {
  const urls: string[] = [], sitemaps: string[] = [];
  for (const block of xml.match(/<(url|sitemap)>[\s\S]*?<\/\1>/gi) ?? []) {
    const loc = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/i.exec(block)?.[1]?.replace(/&amp;/g, "&");
    if (!loc) continue;
    (/^<sitemap>/i.test(block) ? sitemaps : urls).push(loc);
  }
  return { urls, sitemaps };
}

const SKIP = /\/(cart|checkout|account|login|register|search|tag|tags|author|feed|wp-json|wp-admin|cdn-cgi)(\/|$)|[?&](page|p|s|replytocom|add-to-cart)=|\.(jpg|jpeg|png|gif|webp|svg|pdf|xml|css|js)$/i;
const STOP = new Set(["the", "a", "an", "and", "or", "of", "to", "in", "for", "on", "with", "how", "what", "is", "are", "your", "you", "best", "guide", "why", "vs", "from", "by", "at", "it", "this", "that"]);
export const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((t) => t.length > 2 && !STOP.has(t));
const stem = (t: string) => t.replace(/(ing|ers|er|es|s|ed)$/, "");

/** Same-host https pages worth linking to, best topical match first. Home and the page itself are excluded. */
export function rankLinkCandidates(urls: string[], website: string, topic: string[], limit = 40, selfUrl?: string): string[] {
  let host: string;
  try { host = new URL(website).hostname.replace(/^www\./, ""); } catch { return []; }
  const want = new Set(topic.flatMap(tokens).map(stem));
  const seen = new Set<string>();
  const scored: { url: string; score: number }[] = [];
  for (const raw of urls) {
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hostname.replace(/^www\./, "") !== host) continue;
    if (SKIP.test(u.pathname + u.search) || u.pathname === "/" || seen.has(u.href) || u.href === selfUrl) continue;
    seen.add(u.href);
    const slugTokens = tokens(decodeURIComponent(u.pathname)).map(stem);
    const overlap = slugTokens.filter((t) => want.has(t)).length;
    const kind = /\/(blogs?|news|articles?|guides?|resources?)\//.test(u.pathname) ? 1 : /\/(products?|collections?|services?|shop)\//.test(u.pathname) ? 1.5 : 0.5;
    scored.push({ url: u.href, score: overlap * 3 + kind });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.url);
}

/** Client sitemap field: one or more URLs separated by new lines, commas or spaces. */
export const sitemapList = (raw?: string | null) => [...new Set((raw ?? "").split(/[\n,\s]+/).map((x) => x.trim()).filter(Boolean))].slice(0, 10);
/** Same site, allowing www and subdomains such as blog.example.com. */
export function sameSite(url: string, website: string) {
  try {
    const a = new URL(url).hostname.replace(/^www\./, ""), b = new URL(website).hostname.replace(/^www\./, "");
    return a === b || a.endsWith("." + b);
  } catch { return false; }
}

const cache = new Map<string, { at: number; urls: string[] }>();

async function get(url: string): Promise<string | null> {
  try {
    const r = await safeFetch(url, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "MarketingHubBot/1.0" } });
    return r.ok ? (await r.text()).slice(0, 5_000_000) : null;
  } catch { return null; }
}

/** All page URLs from the site's sitemap (follows sitemap indexes, capped). Cached for 6 hours. Empty when none is found. */
export async function fetchSitemapUrls(website: string, sitemapUrl?: string | null): Promise<string[]> {
  let origin: string;
  try { origin = new URL(website).origin; } catch { return []; }
  const listed = sitemapList(sitemapUrl), key = `${origin}|${listed.join(" ")}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.urls;
  const roots = new Set<string>(listed);
  if (!listed.length) { roots.add(`${origin}/sitemap.xml`); roots.add(`${origin}/sitemap_index.xml`); }
  if (!listed.length) { const robots = await get(`${origin}/robots.txt`); for (const m of robots?.matchAll(/^\s*sitemap:\s*(\S+)/gim) ?? []) roots.add(m[1]); }
  const urls = new Set<string>(), queue = [...roots], done = new Set<string>();
  while (queue.length && done.size < 20 && urls.size < 3000) {
    const next = queue.shift()!;
    if (done.has(next)) continue;
    done.add(next);
    const xml = await get(next);
    if (!xml) continue;
    const parsed = parseSitemapXml(xml);
    parsed.urls.forEach((u) => urls.add(u));
    parsed.sitemaps.filter((s) => { return sameSite(s, origin); }).forEach((s) => queue.push(s));
  }
  const out = [...urls];
  if (out.length) cache.set(key, { at: Date.now(), urls: out });
  return out;
}
