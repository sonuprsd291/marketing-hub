/** One rule for every idea generator: never suggest the same page or topic twice. Pure (no server imports) so scripts/test-idea-dedupe.mjs can import it. */

export type IdeaLike = { type: string; title: string; data?: unknown };

/** How long a dismissed or finished idea keeps blocking the same suggestion. */
export const IDEA_MEMORY_DAYS = 90;

/** "https://www.site.com/Page/?utm=x" → "site.com/page" */
export function normPage(u: string) {
  return u.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
}

/** "New title & meta for /dairy/" and "Rewrite title & meta: /dairy" are the same topic; punctuation and case don't matter. */
export function normTitle(t: string) {
  return t.toLowerCase().replace(/^(new|rewrite|improve|update|fix)\s+(the\s+)?(title|titles)\s*(&|and)\s*(meta|description)s?\s*(for|on|:)?\s*/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Keys an idea is known by: the page it changes (page-level work, one per page) and its topic. */
export function ideaKeys(i: IdeaLike): string[] {
  const page = typeof (i.data as { page?: unknown } | null | undefined)?.page === "string" ? (i.data as { page: string }).page : "";
  const keys = [`topic:${normTitle(i.title)}`];
  if (page) keys.push(`page:${normPage(page)}`);
  return keys.filter((k) => !k.endsWith(":"));
}

/** Candidates that are new: not already in the list (by page or topic) and not repeated within the batch. */
export function freshIdeas<T extends IdeaLike>(candidates: T[], existing: IdeaLike[]): T[] {
  const seen = new Set(existing.flatMap(ideaKeys));
  const out: T[] = [];
  for (const c of candidates) {
    const keys = ideaKeys(c);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(c);
  }
  return out;
}
