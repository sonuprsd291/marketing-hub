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

export type SnippetVariant = { title: string; description: string };

/** Variants whose title or description lack the target keyword, with what is missing. */
export function missingKeyword(variants: SnippetVariant[], keyword: string) {
  return variants.flatMap((v, i) => {
    const missing = [!keywordIn(v.title, keyword) && "title", !keywordIn(v.description, keyword) && "description"].filter(Boolean) as string[];
    return missing.length ? [{ index: i, missing }] : [];
  });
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
