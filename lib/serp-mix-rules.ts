/*
 * What kind of sites Google shows for a search (from the stored live results): directories, marketplaces, articles
 * or business sites. Tells whether the client's page type fits the search (intent check) and how much of page one
 * the B2B directories take. Pure: no server imports, so tests can load it.
 */

export type SerpRow = { position: number; domain: string; url: string | null };
export type SiteKind = "directory" | "marketplace" | "article" | "video" | "business";

/** B2B and local listing sites common in India. A listing there can rank where the client's own page can't. */
export const DIRECTORIES: Record<string, string> = {
  "indiamart.com": "IndiaMART", "justdial.com": "Justdial", "tradeindia.com": "TradeIndia", "exportersindia.com": "ExportersIndia",
  "sulekha.com": "Sulekha", "alibaba.com": "Alibaba", "yellowpages.in": "Yellow Pages", "go4worldbusiness.com": "go4WorldBusiness",
};
const MARKETPLACES = ["amazon.in", "amazon.com", "flipkart.com", "meesho.com", "snapdeal.com", "jiomart.com", "etsy.com", "ebay.com"];
const ARTICLES = ["wikipedia.org", "quora.com", "reddit.com", "medium.com", "britannica.com", "investopedia.com", "linkedin.com"];
const VIDEO = ["youtube.com", "instagram.com", "facebook.com"];

const base = (d: string) => d.toLowerCase().replace(/^www\./, "");
const on = (d: string, list: string[]) => list.some((x) => d === x || d.endsWith(`.${x}`));

/** The directory's name, or null. Matches sub-domains (dir.indiamart.com, m.indiamart.com). */
export function directoryName(domain: string): string | null {
  const d = base(domain);
  for (const [k, v] of Object.entries(DIRECTORIES)) if (d === k || d.endsWith(`.${k}`)) return v;
  return null;
}

/** One result's kind, from its domain and address. */
export function siteKind(r: SerpRow): SiteKind {
  const d = base(r.domain), path = (() => { try { return new URL(r.url ?? "").pathname.toLowerCase(); } catch { return ""; } })();
  if (directoryName(d)) return "directory";
  if (on(d, MARKETPLACES)) return "marketplace";
  if (on(d, VIDEO)) return "video";
  if (on(d, ARTICLES) || /\/(blog|blogs|news|article|articles|guide|guides|learn|knowledge|wiki)\//.test(path) || /(what-is|how-to|-vs-|difference|benefits|meaning|types-of)/.test(path)) return "article";
  return "business";
}

export type SerpMix = { counts: Record<SiteKind, number>; total: number; leading: SiteKind | "mixed"; directories: { name: string; position: number }[] };
/** Page one (top 10) by kind, the kind that leads (half or more), and where the directories sit. */
export function serpMix(rows: SerpRow[], top = 10): SerpMix {
  const list = [...rows].sort((a, b) => a.position - b.position).filter((r) => r.position <= top);
  const counts: Record<SiteKind, number> = { directory: 0, marketplace: 0, article: 0, video: 0, business: 0 };
  for (const r of list) counts[siteKind(r)]++;
  const best = (Object.entries(counts) as [SiteKind, number][]).sort((a, b) => b[1] - a[1])[0];
  const leading = list.length && best[1] * 2 >= list.length ? best[0] : "mixed";
  const directories = list.flatMap((r) => { const n = directoryName(r.domain); return n ? [{ name: n, position: r.position }] : []; });
  return { counts, total: list.length, leading, directories };
}

export type PageKind = "article" | "commercial" | "home" | "unknown";
/** The client's page type, from its address: blog posts vs product/service/category pages. */
export function pageKind(url: string | null | undefined): PageKind {
  if (!url) return "unknown";
  let path = "";
  try { path = new URL(url).pathname.toLowerCase(); } catch { return "unknown"; }
  if (path === "/" || path === "") return "home";
  if (/\/(blog|blogs|news|article|articles|guide|guides|learn|knowledge)\//.test(path) || /(what-is|how-to|-vs-|difference|benefits|meaning|types-of)/.test(path)) return "article";
  if (/\/(product|products|shop|store|category|categories|collections|services?|solutions?|buy|price|pricing)\b/.test(path)) return "commercial";
  return "unknown";
}

export type IntentCheck = { status: "fits" | "mismatch" | "directories" | "unknown"; text: string };
/**
 * Does the client's ranking (or target) page match what Google shows? A blog post against a page of shops and
 * directories (or a product page against a page of articles) rarely reaches the top.
 */
export function intentCheck(mix: SerpMix, page: string | null | undefined): IntentCheck {
  if (!mix.total) return { status: "unknown", text: "No live results stored yet: turn on live positions to check intent." };
  const pk = pageKind(page), dirs = mix.counts.directory + mix.counts.marketplace;
  const buying = dirs + mix.counts.business, reading = mix.counts.article + mix.counts.video;
  if (mix.counts.directory >= 4) return { status: "directories", text: `${mix.counts.directory} of the top ${mix.total} are directory listings (${[...new Set(mix.directories.map((d) => d.name))].join(", ")}). A well-filled listing there can win this search faster than the site's own page.` };
  if (pk === "article" && buying * 10 >= mix.total * 7) return { status: "mismatch", text: "Google shows shops, suppliers and directories here, but the site's page is an article. A product, service or category page fits this search better." };
  if (pk === "commercial" && reading * 10 >= mix.total * 6) return { status: "mismatch", text: "Google shows articles and guides here, but the site's page is a product or service page. A helpful article (linking to the product) fits this search better." };
  if (pk === "unknown") return { status: "unknown", text: `Page one is mostly ${mix.leading === "mixed" ? "a mix of site types" : `${mix.leading} sites`}; the page type couldn't be told from its address.` };
  return { status: "fits", text: "The page type matches what Google shows." };
}

/** Per keyword group: how often each directory is on page one, and the share of page-one places they take. */
export function directoryShare(byKeyword: SerpRow[][], top = 10): { keywords: number; withDirectory: number; sharePct: number; sites: { name: string; keywords: number; bestPosition: number }[] } {
  const sites = new Map<string, { keywords: number; bestPosition: number }>();
  let places = 0, taken = 0, withDirectory = 0;
  for (const rows of byKeyword) {
    const m = serpMix(rows, top);
    if (!m.total) continue;
    places += m.total; taken += m.directories.length;
    if (m.directories.length) withDirectory++;
    const seen = new Set<string>();
    for (const d of m.directories) {
      const s = sites.get(d.name) ?? { keywords: 0, bestPosition: 99 };
      if (!seen.has(d.name)) { s.keywords++; seen.add(d.name); }
      s.bestPosition = Math.min(s.bestPosition, d.position);
      sites.set(d.name, s);
    }
  }
  return { keywords: byKeyword.filter((r) => r.length).length, withDirectory, sharePct: places ? Math.round((taken / places) * 100) : 0, sites: [...sites].map(([name, s]) => ({ name, ...s })).sort((a, b) => b.keywords - a.keywords || a.bestPosition - b.bestPosition) };
}
