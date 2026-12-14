/** Pure helpers for CTR rewrites: page keys, target-keyword checks and pages owned by other URLs. */

/** Stable identity for a page URL: host without www, no query or hash, no trailing slash. */
export function pageKey(url: string) {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  }
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").replace(/\s+/g, " ").trim();

/** True when the exact keyword phrase (same words, same order, ignoring case and punctuation) appears in the text. */
export function keywordIn(text: string, keyword: string) {
  const k = norm(keyword);
  return !!k && ` ${norm(text)} `.includes(` ${k} `);
}

const STOP = new Set(["the", "and", "for", "with", "near", "from", "your", "what", "how", "are", "can", "best"]);
const stem = (w: string) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/**
 * The title targets the keyword: the exact phrase, or every meaningful word of it in any order (plurals allowed).
 * Forcing the exact phrase everywhere reads as keyword stuffing and makes Google more likely to rewrite the title.
 */
export function keywordFits(text: string, keyword: string) {
  if (keywordIn(text, keyword)) return true;
  const words = norm(keyword).split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
  if (!words.length) return false;
  const have = new Set(norm(text).split(" ").map(stem));
  return words.every((w) => have.has(stem(w)));
}

export type SnippetVariant = { title: string; description: string };

/** Variants whose title does not target the keyword. The description is free: it only needs to read well. */
export function missingKeyword(variants: SnippetVariant[], keyword: string) {
  return variants.flatMap((v, i) => (keywordFits(v.title, keyword) ? [] : [{ index: i, missing: ["title"] }]));
}

/** A target keyword for an automatic rewrite needs real demand on this page. */
export const TARGET_MIN_IMPRESSIONS = 20;
/**
 * The search this page should own: not a brand search, not owned by another page.
 * A client's target keyword (main first) wins when the page shows for it at all; otherwise the most-seen search with enough impressions.
 */
export function pickTarget(options: KeywordOption[], branded: (query: string) => boolean = () => false, level: (query: string) => "main" | "tracked" | null = () => null) {
  const ok = options.filter((o) => !o.elsewhere && !branded(o.query));
  const target = ok.find((o) => level(o.query) === "main" && o.impressions > 0) ?? ok.find((o) => level(o.query) === "tracked" && o.impressions > 0);
  return (target ?? ok.find((o) => o.impressions >= TARGET_MIN_IMPRESSIONS))?.query ?? null;
}

/** Days a page's title and description are left alone after any change from any tool: Google takes weeks to show it, and the result needs 28 days to read. */
export const TITLE_COOLDOWN_DAYS = 90;
/** Issues that are only about length. Not worth risking a page that already earns clicks. */
export const LENGTH_ONLY_KINDS = ["title_long", "title_short", "meta_long"];
export const LENGTH_ONLY_MIN_CLICKS = 10;
/** Why an automatic title/description change should not be drafted for this page now, or null when it may. */
export function titleChangeBlock(kind: string, p: { recentlyChanged: boolean; clicks: number }): string | null {
  if (kind === "missing_title" || kind === "missing_meta") return null; // a missing title or description is always worth fixing
  if (p.recentlyChanged) return `The title or description changed in the last ${TITLE_COOLDOWN_DAYS} days. Leave it until the result can be measured.`;
  if (LENGTH_ONLY_KINDS.includes(kind) && p.clicks >= LENGTH_ONLY_MIN_CLICKS) return `This page already gets ${p.clicks} clicks a month from Google. Rewriting it for length alone could cost them; use the title rewriter only if its click rate is low.`;
  return null;
}

export type QueryRow = { query: string; page: string; impressions: number; position: number; clicks?: number };
export type KeywordOption = { query: string; impressions: number; clicks: number; position: number; elsewhere: { page: string; position: number } | null };

const samePage = (a: string, b: string) => pageKey(a) === pageKey(b);

/**
 * Search queries this page shows up for, most-seen first. A query is flagged `elsewhere` when another page
 * of the site ranks for it as well or better (within 3 positions): that page is probably the one meant to target it.
 */
export function keywordOptions(rows: QueryRow[], page: string, limit = 15, minOtherImpressions = 10): KeywordOption[] {
  const mine = rows.filter((r) => samePage(r.page, page)).sort((a, b) => b.impressions - a.impressions);
  const seen = new Set<string>();
  const out: KeywordOption[] = [];
  for (const m of mine) {
    const key = norm(m.query);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const other = rows
      .filter((r) => !samePage(r.page, page) && norm(r.query) === key && r.impressions >= minOtherImpressions && r.position <= m.position + 3)
      .sort((a, b) => a.position - b.position)[0];
    out.push({ query: m.query, impressions: m.impressions, clicks: m.clicks ?? 0, position: m.position, elsewhere: other ? { page: other.page, position: other.position } : null });
    if (out.length >= limit) break;
  }
  return out;
}

/** "3 of 8 done" style progress for a list of rewrites. */
export function progress(statuses: string[]) {
  const total = statuses.length, done = statuses.filter((s) => s === "done").length;
  return { total, done, open: total - done, percent: total ? Math.round((done / total) * 100) : 0 };
}
