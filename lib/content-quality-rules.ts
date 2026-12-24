/*
 * Content problems found in the Hub's own page checks: the same title or H1 on several pages, copies made by the CMS
 * (slug-2), titles that don't match the page, and the likely reason Google crawled a page but left it out.
 * Pure: no server imports, so tests can load it.
 */

export type QualityPage = { url: string; title: string; h1: string; words: number; noindex?: boolean; canonical?: string; template?: boolean; googleReason?: string };

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const STOP = new Set(["the", "and", "for", "with", "from", "your", "our", "you", "are", "how", "what", "why", "best", "top", "guide", "page", "home", "html", "php", "index", "blog", "post", "products", "product", "category", "tag", "www"]);
const slugOf = (url: string) => { try { return decodeURIComponent(new URL(url).pathname).replace(/\/+$/, "").split("/").pop() ?? ""; } catch { return ""; } };
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
const stem = (w: string) => w.replace(/(ies|es|s|ing|ed)$/, "");

/** Pages sharing one title (or H1), largest groups first. The site name alone (same on every page) counts too. */
export function duplicateGroups(pages: QualityPage[], key: "title" | "h1", min = 2): { text: string; urls: string[] }[] {
  const by = new Map<string, { text: string; urls: string[] }>();
  for (const p of pages) { const t = norm(p[key] ?? ""); if (!t) continue; const g = by.get(t) ?? { text: p[key].trim(), urls: [] }; g.urls.push(p.url); by.set(t, g); }
  return [...by.values()].filter((g) => g.urls.length >= min).sort((a, b) => b.urls.length - a.urls.length);
}

/** Copies the CMS made when a slug was reused (post-2, post-3) while the original still exists. */
export function slugCopies(urls: string[]): { copy: string; original: string }[] {
  const keyOf = (u: string) => { try { const x = new URL(u); return `${x.host}${x.pathname.replace(/\/+$/, "")}`; } catch { return u; } };
  const have = new Map(urls.map((u) => [keyOf(u), u]));
  return urls.flatMap((u) => { const k = keyOf(u), m = k.match(/^(.*)-([2-9])$/); const o = m ? have.get(m[1]) : undefined; return o ? [{ copy: u, original: o }] : []; });
}

/** A title that shares no word with its own address (e.g. a laptop title on a bottle page): usually copied by mistake. */
export function titleMismatch(url: string, title: string): boolean {
  const s = words(slugOf(url).replace(/[-_]/g, " ")).map(stem), t = new Set(words(title).map(stem));
  if (s.length < 2 || !t.size) return false;
  return !s.some((w) => t.has(w));
}

export type LikelyReason = { code: "thin" | "duplicate_title" | "slug_copy" | "canonical_elsewhere" | "noindex" | "unknown"; text: string };
/**
 * The most likely reason Google crawled a page but left it out, from what the Hub's check saw. Google never says why,
 * so this is the strongest page fault found: a guess. With no fault found the reason is unknown, and is called that.
 */
export function likelyNotIndexedReason(p: QualityPage, ctx: { duplicateTitle: boolean; slugCopy: boolean }): LikelyReason {
  if (p.noindex) return { code: "noindex", text: "The page says noindex." };
  if (p.canonical && p.canonical.replace(/\/+$/, "") !== p.url.replace(/\/+$/, "")) return { code: "canonical_elsewhere", text: "Its canonical points at another page, so Google keeps that one." };
  if (ctx.slugCopy) return { code: "slug_copy", text: "It is a copy of another page (same address with -2). Redirect it to the original or delete it." };
  if (!p.template && p.words > 0 && p.words < 300) return { code: "thin", text: `Only ${p.words} words of main text: Google often skips short pages. Add useful detail or merge it into a stronger page.` };
  if (ctx.duplicateTitle) return { code: "duplicate_title", text: "Another page has the same title, so Google sees two pages on one topic. Give each a distinct title and purpose." };
  return { code: "unknown", text: "Reason unknown. The Hub's check found no fault on the page, and Google gives no reason." };
}

export const REASON_WORD: Record<LikelyReason["code"], string> = { thin: "thin content", duplicate_title: "same title as another page", slug_copy: "copy (-2 address)", canonical_elsewhere: "canonical elsewhere", noindex: "noindex", unknown: "reason unknown" };
export type QualityReport = {
  duplicateTitles: { text: string; urls: string[] }[]; duplicateH1s: { text: string; urls: string[] }[];
  slugCopies: { copy: string; original: string }[]; titleMismatches: { url: string; title: string }[];
  notIndexed: { url: string; reason: LikelyReason }[]; reasonCounts: Record<LikelyReason["code"], number>;
};
/** Everything above for a site's checked pages. notIndexed covers pages Google crawled but left out (reason "crawled"). */
export function qualityReport(pages: QualityPage[]): QualityReport {
  const duplicateTitles = duplicateGroups(pages, "title"), duplicateH1s = duplicateGroups(pages, "h1");
  const dupTitle = new Set(duplicateTitles.flatMap((g) => g.urls)), copies = slugCopies(pages.map((p) => p.url)), copySet = new Set(copies.map((c) => c.copy));
  const titleMismatches = pages.filter((p) => p.title && titleMismatch(p.url, p.title)).map((p) => ({ url: p.url, title: p.title }));
  const notIndexed = pages.filter((p) => p.googleReason === "crawled").map((p) => ({ url: p.url, reason: likelyNotIndexedReason(p, { duplicateTitle: dupTitle.has(p.url), slugCopy: copySet.has(p.url) }) }));
  const reasonCounts = { thin: 0, duplicate_title: 0, slug_copy: 0, canonical_elsewhere: 0, noindex: 0, unknown: 0 };
  for (const n of notIndexed) reasonCounts[n.reason.code]++;
  return { duplicateTitles, duplicateH1s, slugCopies: copies, titleMismatches, notIndexed, reasonCounts };
}

/** One alert when content problems are worth a look. Null when there is nothing (or too little) to report. */
export function contentQualityAlert(r: QualityReport, show: (url: string) => string = (u) => u): { type: string; severity: "warning"; message: string } | null {
  const dupPages = r.duplicateTitles.reduce((n, g) => n + g.urls.length, 0);
  const names = (urls: string[]) => ` (${urls.slice(0, 2).map(show).join(", ")}${urls.length > 2 ? ` and ${urls.length - 2} more` : ""})`;
  const parts = [
    dupPages >= 4 ? `${dupPages} pages share ${r.duplicateTitles.length} title${r.duplicateTitles.length === 1 ? "" : "s"}${names(r.duplicateTitles.flatMap((g) => g.urls))}` : "",
    r.slugCopies.length ? `${r.slugCopies.length} copied page${r.slugCopies.length === 1 ? "" : "s"} with a -2 address${names(r.slugCopies.map((c) => c.copy))}` : "",
    r.titleMismatches.length ? `${r.titleMismatches.length} title${r.titleMismatches.length === 1 ? "" : "s"} that don't match the page${names(r.titleMismatches.map((t) => t.url))}` : "",
    r.notIndexed.length >= 5 ? `${r.notIndexed.length} pages crawled but not indexed${names(r.notIndexed.map((n) => n.url))}, ${Object.entries(r.reasonCounts).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, n]) => k === "unknown" ? `${n} for an unknown reason` : `${n} maybe ${REASON_WORD[k as LikelyReason["code"]]}`).join(", ")}` : "",
  ].filter(Boolean);
  if (!parts.length) return null;
  return { type: "content_quality", severity: "warning", message: `Content problems on the site: ${parts.join("; ")}. See SEO → Indexing for the pages and fixes.` };
}
