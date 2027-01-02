/**
 * Page workbench: what one page's stored facts say, as plain checks. Pure (no server imports) so
 * scripts/test-page-workbench.mjs can import it. Lengths are about how the snippet shows in Google
 * (titles are cut at roughly 580px, about 60 characters), not ranking rules: Google rewrites many titles anyway.
 */
import { movedOrGone, type CrawlFacts } from "./crawl-math";
import { canJudgeCtr } from "./ctr-benchmark";

export type CheckTone = "ok" | "warn" | "bad" | "info";
/** fix: which draft the workbench can prepare for it. */
export type PageCheck = { key: string; label: string; tone: CheckTone; text: string; fix?: "title" | "meta" | "h1" | "canonical" | "noindex" | "redirect"; /** There is none on the page. */ none?: true; /** The other page this address leads to. */ to?: string };

export const TITLE = { short: 25, long: 60 } as const;
export const META = { short: 70, long: 160 } as const;

const sameUrl = (a: string, b: string) => {
  try { const x = new URL(a), y = new URL(b); return x.host.replace(/^www\./, "") === y.host.replace(/^www\./, "") && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "") && x.search === y.search; } catch { return a === b; }
};

/** Checks on what the Hub's own fetch of the page found. Empty when the page was never fetched. */
export function snippetChecks(url: string, f: CrawlFacts | null | undefined): PageCheck[] {
  if (!f) return [];
  const out: PageCheck[] = [];
  if (f.error || !f.status) return [{ key: "fetch", label: "Page check", tone: "bad", text: "The Hub could not open this page on its last check." }];
  if (f.status >= 400) return [{ key: "status", label: "Page check", tone: "bad", text: `The page answers ${f.status}${f.status === 404 || f.status === 410 ? " (not found)" : f.status >= 500 ? " (server error)" : ""}, so nobody can read it.`, ...(movedOrGone(url, f) ? { fix: "redirect" as const } : {}) }];
  if (f.hops.length) out.push({ key: "redirect", label: "Redirect", tone: "warn", text: `This address redirects to ${f.finalUrl}. Link to the final address instead.`, ...(movedOrGone(url, f) ? { to: f.finalUrl } : {}) });
  const t = f.title.trim(), d = f.description.trim(), h = f.h1.trim();
  out.push(!t ? { key: "title", label: "SEO title", tone: "bad", text: "None. Google will make one up.", fix: "title", none: true }
    : t.length > TITLE.long ? { key: "title", label: "SEO title", tone: "warn", text: `${t.length} characters, so likely cut off in results after about ${TITLE.long}.`, fix: "title" }
    : t.length < TITLE.short ? { key: "title", label: "SEO title", tone: "warn", text: `${t.length} characters, which may not say enough to earn the click.`, fix: "title" }
    : { key: "title", label: "SEO title", tone: "ok", text: `${t.length} characters.`, fix: "title" });
  out.push(!d ? { key: "meta", label: "Meta description", tone: "warn", text: "None. Google picks text from the page instead.", fix: "meta", none: true }
    : d.length > META.long ? { key: "meta", label: "Meta description", tone: "info", text: `${d.length} characters, so the end may be cut off.`, fix: "meta" }
    : d.length < META.short ? { key: "meta", label: "Meta description", tone: "info", text: `${d.length} characters: there is room to say more.`, fix: "meta" }
    : { key: "meta", label: "Meta description", tone: "ok", text: `${d.length} characters.`, fix: "meta" });
  out.push(!h ? { key: "h1", label: "Main heading (H1)", tone: "warn", text: "None on the page.", fix: "h1", none: true }
    : f.h1Count > 1 ? { key: "h1", label: "Main heading (H1)", tone: "info", text: `${f.h1Count} on the page. One clear main heading is easier to read.`, fix: "h1" }
    : { key: "h1", label: "Main heading (H1)", tone: "ok", text: "One on the page.", fix: "h1" });
  out.push(f.noindex ? { key: "index", label: "Indexing", tone: "bad", text: "The page tells Google not to index it (noindex). It cannot rank until that is removed.", fix: "noindex" }
    : !f.canonical || sameUrl(f.canonical, f.finalUrl || url) ? { key: "canonical", label: "Main address (canonical)", tone: "ok", text: f.canonical ? "This page." : "None set, so Google picks one itself.", fix: "canonical" }
    : { key: "canonical", label: "Main address (canonical)", tone: "bad", text: `Set to ${f.canonical}, so Google is told to rank that page instead.`, fix: "canonical" });
  return out;
}

export type HubChange = { field: string; before: string; after: string; /** What the site really had before. */ was?: unknown; status: string; appliedAt: Date | null; rolledBackAt: Date | null };
const CHECKED = { title: "title", meta: "description", h1: "h1", canonical: "canonical" } as const;
/** The page check can be a week old. What the Hub itself put live or rolled back since is known already, so the page shows that and not the old text. `changed`: when. */
export function withHubChanges(f: CrawlFacts | null, checkedAt: Date | null, changes: HubChange[]): { facts: CrawlFacts | null; changed: Partial<Record<keyof typeof CHECKED, Date>> } {
  const changed: Partial<Record<keyof typeof CHECKED, Date>> = {};
  if (!f || f.error || !f.status || f.status >= 400 || !checkedAt) return { facts: f, changed };
  const facts = { ...f };
  for (const field of Object.keys(CHECKED) as (keyof typeof CHECKED)[]) {
    const last = changes.filter((c) => c.field === field && ["live", "verified", "rolled_back"].includes(c.status)).flatMap((c) => [
      ...(c.appliedAt ? [{ at: c.appliedAt, text: c.after }] : []), ...(c.status === "rolled_back" && c.rolledBackAt ? [{ at: c.rolledBackAt, text: String(c.was ?? c.before) }] : []),
    ]).filter((x) => x.at > checkedAt).sort((a, b) => b.at.getTime() - a.at.getTime())[0];
    if (!last) continue;
    facts[CHECKED[field]] = last.text; changed[field] = last.at;
    if (field === "h1") facts.h1Count = last.text ? Math.max(1, f.h1Count) : 0;
  }
  return { facts, changed };
}

/** What the closed box says: the parts that need a look, or that nothing was found. */
export function checksLine(checks: PageCheck[]): string {
  const look = checks.filter((c) => c.tone === "bad" || c.tone === "warn").map((c) => c.label);
  return !checks.length ? "Not checked yet" : look.length ? `${look.join(", ")}: needs a look` : "Nothing wrong found";
}

/** What the click rate means: what can be expected at this position. Nothing with too few views to judge, or past page one, where the title matters less. */
export const usualRate = (p: { impressions: number; position: number; expected: number }): string | null => (canJudgeCtr(p) ? `About ${Math.round(p.expected * 10) / 10}% is usual at this position` : null);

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
