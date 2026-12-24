/**
 * Page workbench: what one page's stored facts say, as plain checks. Pure (no server imports) so
 * scripts/test-page-workbench.mjs can import it. Lengths are about how the snippet shows in Google
 * (titles are cut at roughly 580px, about 60 characters), not ranking rules: Google rewrites many titles anyway.
 */
import type { CrawlFacts } from "./crawl-math";
import { benchmarkCtr, type CtrCurve } from "./ctr-benchmark";

export type CheckTone = "ok" | "warn" | "bad" | "info";
/** fix: which draft the workbench can prepare for it. */
export type PageCheck = { key: string; label: string; tone: CheckTone; text: string; fix?: "title" | "meta" | "h1" | "canonical" | "index" };

export const TITLE = { short: 25, long: 60 } as const;
export const META = { short: 70, long: 160 } as const;

const sameUrl = (a: string, b: string) => {
  try { const x = new URL(a), y = new URL(b); return x.host.replace(/^www\./, "") === y.host.replace(/^www\./, "") && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "") && x.search === y.search; } catch { return a === b; }
};

/** Checks on what the Hub's own fetch of the page found. Empty when the page was never fetched. */
export function snippetChecks(url: string, f: CrawlFacts | null | undefined): PageCheck[] {
  if (!f) return [];
  const out: PageCheck[] = [];
  if (f.error || !f.status) return [{ key: "fetch", label: "Page check", tone: "bad", text: "The Hub could not open this page on its last check.", fix: "index" }];
  if (f.status >= 400) return [{ key: "status", label: "Page check", tone: "bad", text: `The page answers ${f.status}. Fix or redirect it before working on its content.` }];
  if (f.hops.length) out.push({ key: "redirect", label: "Redirect", tone: "warn", text: `This address redirects to ${f.finalUrl}. Link to the final address instead.` });
  const t = f.title.trim(), d = f.description.trim(), h = f.h1.trim();
  out.push(!t ? { key: "title", label: "SEO title", tone: "bad", text: "No title. Google will make one up.", fix: "title" }
    : t.length > TITLE.long ? { key: "title", label: "SEO title", tone: "warn", text: `${t.length} characters: likely cut off in results after about ${TITLE.long}.`, fix: "title" }
    : t.length < TITLE.short ? { key: "title", label: "SEO title", tone: "warn", text: `${t.length} characters: short, so it may not say enough to earn the click.`, fix: "title" }
    : { key: "title", label: "SEO title", tone: "ok", text: `${t.length} characters.`, fix: "title" });
  out.push(!d ? { key: "meta", label: "Meta description", tone: "warn", text: "No description. Google picks text from the page instead.", fix: "meta" }
    : d.length > META.long ? { key: "meta", label: "Meta description", tone: "info", text: `${d.length} characters: the end may be cut off.`, fix: "meta" }
    : d.length < META.short ? { key: "meta", label: "Meta description", tone: "info", text: `${d.length} characters: room to say more.`, fix: "meta" }
    : { key: "meta", label: "Meta description", tone: "ok", text: `${d.length} characters.`, fix: "meta" });
  out.push(!h ? { key: "h1", label: "Main heading (H1)", tone: "warn", text: "No H1 heading.", fix: "h1" }
    : f.h1Count > 1 ? { key: "h1", label: "Main heading (H1)", tone: "info", text: `${f.h1Count} H1 headings. One clear main heading is easier to read.`, fix: "h1" }
    : { key: "h1", label: "Main heading (H1)", tone: "ok", text: "One H1.", fix: "h1" });
  out.push(f.noindex ? { key: "index", label: "Indexing", tone: "bad", text: "The page tells Google not to index it (noindex). It cannot rank until that is removed.", fix: "index" }
    : !f.canonical || sameUrl(f.canonical, f.finalUrl || url) ? { key: "canonical", label: "Canonical", tone: "ok", text: f.canonical ? "Points to itself." : "None set; Google picks the address itself.", fix: "canonical" }
    : { key: "canonical", label: "Canonical", tone: "bad", text: `Points to ${f.canonical}, so Google is told to rank that page instead.`, fix: "canonical" });
  return out;
}

/** Click-through versus what the position usually gets (the site's own curve when known). Null when there is too little data to say. */
export function ctrCheck(p: { clicks: number; impressions: number; position: number } | null, curve?: CtrCurve | null): PageCheck | null {
  if (!p || p.impressions < 100 || !p.position) return null;
  const ctr = (p.clicks / p.impressions) * 100, typical = benchmarkCtr(p.position, curve);
  const ratio = typical ? ctr / typical : 1;
  const text = `${ctr.toFixed(1)}% at position ${p.position.toFixed(1)}; pages at that position usually get about ${typical.toFixed(1)}%.`;
  if (p.position > 10) return { key: "ctr", label: "Click-through", tone: "info", text: `${text} Rank first: past page one, the title matters less.` };
  return ratio < 0.6 ? { key: "ctr", label: "Click-through", tone: "warn", text: `${text} A clearer title and description may earn more clicks: draft them below.` } : { key: "ctr", label: "Click-through", tone: "ok", text };
}

export type PageRow = { url: string; clicks: number; impressions: number; position: number; prevClicks: number; google: string | null; verdict: string | null; issues: number; waiting: number };

/** Page list order: the pages that bring the most clicks first, then impressions, then address. */
export const pageOrder = (a: PageRow, b: PageRow) => b.clicks - a.clicks || b.impressions - a.impressions || a.url.localeCompare(b.url);

/** Short status for a row: the worst thing known about the page, or null when nothing is wrong. */
export function rowProblem(r: PageRow): { text: string; tone: CheckTone } | null {
  if (r.verdict && ["broken", "server_error", "unreachable", "redirect_broken", "redirect_home"].includes(r.verdict)) return { text: "Page broken", tone: "bad" };
  if (r.verdict === "noindex") return { text: "Set to noindex", tone: "bad" };
  if (r.verdict === "canonical_elsewhere") return { text: "Canonical points elsewhere", tone: "bad" };
  if (r.google === "not_indexed") return { text: "Not indexed", tone: r.impressions > 0 ? "warn" : "bad" };
  if (r.verdict === "redirect") return { text: "Redirects", tone: "warn" };
  if (r.issues > 0) return { text: `${r.issues} site problem${r.issues === 1 ? "" : "s"}`, tone: "warn" };
  return null;
}

/** "/blog/post" for display. */
export const pagePath = (url: string) => { try { const u = new URL(url); return `${u.pathname}${u.search}` || "/"; } catch { return url; } };
