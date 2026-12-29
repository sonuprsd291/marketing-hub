/**
 * Did a live page change since the Hub last saved it? Compares today's page check with the saved copy, so work done
 * straight on the website can be marked as done. Pure (no server imports) so scripts/test-seo-worklists.mjs can import it.
 */
import { pageKind } from "./seo-insights-math";
import type { CrawlFacts } from "./crawl-math";

/** What is kept of a page: its search fields and a sketch of its text (never the text itself). */
export type PageCopy = { title: string; h1: string; description: string; words: number; sketch?: string[]; /** Last day the page still looked like this. */ seen: string };
export type ChangedPart = "title" | "heading" | "description" | "text";
export type PageChange = { /** The day the Hub first saw the difference. */ on: string; parts: ChangedPart[] };

const SKETCH = 48;
/** At least this much of the text must be the same: a date, a price or a related-products block is not a rewrite. */
const SAME_TEXT = 0.8;
/** With less text than this a few words decide the result. */
const MIN_WORDS = 40;
const hash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0).toString(16).padStart(8, "0"); };

/** The smallest fingerprints of every three words in a row. Two texts can be compared by them. Numbers count as the same. */
export function textSketch(text: string): string[] {
  const w = text.toLowerCase().replace(/\d+/g, "#").split(/[^\p{L}\p{M}#]+/u).filter(Boolean), all = new Set<string>();
  for (let i = 0; i + 2 < w.length; i++) all.add(hash(`${w[i]} ${w[i + 1]} ${w[i + 2]}`));
  return [...all].sort().slice(0, SKETCH);
}
/** How alike two texts are, 0 to 1. */
export function alike(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 1;
  const A = new Set(a), B = new Set(b), both = [...new Set([...a, ...b])].sort().slice(0, SKETCH);
  return both.filter((x) => A.has(x) && B.has(x)).length / both.length;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
export function changedParts(saved: PageCopy, now: PageCopy): ChangedPart[] {
  const text = saved.sketch && now.sketch && Math.max(saved.words, now.words) >= MIN_WORDS && alike(saved.sketch, now.sketch) < SAME_TEXT;
  return [
    ...(flat(saved.title) !== flat(now.title) ? ["title" as const] : []), ...(flat(saved.h1) !== flat(now.h1) ? ["heading" as const] : []),
    ...(flat(saved.description) !== flat(now.description) ? ["description" as const] : []), ...(text ? ["text" as const] : []),
  ];
}

/** Only a page that answered normally at its own address can be compared: an error page is not a new version. */
const readable = (c: CrawlFacts | null | undefined): boolean => !!c && c.status === 200 && !c.error && !c.hops?.length && Boolean(c.title || c.h1);
const copyOf = (c: CrawlFacts, seen: string): PageCopy => ({ title: c.title, h1: c.h1, description: c.description, words: c.words, ...(c.sketch ? { sketch: c.sketch } : {}), seen });

/**
 * Today's check with the saved copy carried along. The copy stays until the change is explained: a person marks it, or
 * `knownSince` says the Hub already has a change of this page on record since the copy was last seen.
 */
export function withSavedCopy(before: CrawlFacts | null, beforeDay: string | null, now: CrawlFacts, today: string, knownSince: (day: string) => boolean): CrawlFacts {
  const keep = { ...(before?.saved ? { saved: before.saved } : {}), ...(before?.changed ? { changed: before.changed } : {}) };
  if (!readable(now)) return { ...now, ...keep };
  const fresh = copyOf(now, today), saved = before?.saved ?? (before && readable(before) ? copyOf(before, beforeDay ?? today) : null);
  if (!saved) return { ...now, saved: fresh };
  const parts = changedParts(saved, fresh);
  // A copy from before texts were kept gets today's text once the rest matches.
  if (!parts.length) return { ...now, saved: { ...saved, sketch: saved.sketch ?? fresh.sketch, seen: today } };
  if (knownSince(saved.seen)) return { ...now, saved: fresh };
  return { ...now, saved, changed: { on: before?.changed?.on ?? today, parts } };
}
/** The change is explained: what is live now becomes the saved copy. */
export const acceptCopy = (c: CrawlFacts, today: string): CrawlFacts => { const out: CrawlFacts = { ...c }; delete out.changed; if (readable(c)) out.saved = copyOf(c, today); return out; };

const PART: Record<ChangedPart, string> = { title: "title", heading: "heading", description: "description", text: "text" };
export const partsText = (parts: ChangedPart[]) => { const w = parts.map((p) => PART[p]); return w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w.at(-1)}`; };
/** Before and after, for the person who decides. */
export function changeLines(saved: PageCopy, now: Pick<CrawlFacts, "title" | "h1" | "description" | "words">, parts: ChangedPart[]) {
  return parts.map((p) => p === "text" ? { part: p, before: `${saved.words} words`, after: `${now.words} words` } : { part: p, before: (p === "heading" ? saved.h1 : saved[p]) || "(empty)", after: (p === "heading" ? now.h1 : now[p]) || "(empty)" });
}

/** The kinds of work the change finishes: a new title closes title work, new text or a heading closes page work. */
export const finishes = (parts: ChangedPart[]) => ({ title: parts.some((p) => p === "title" || p === "description"), content: parts.some((p) => p === "text" || p === "heading") });

export type ChangedBy = "date" | "type";
const TYPE_NAME: Record<string, string> = { home: "Home page", product: "Product pages", category: "Category pages", article: "Articles", page: "Other pages" };
/** Changed pages in groups a person can answer in one go: one group per day they were seen (newest first), or one per page type (largest first). */
export function changedGroups<T extends { url: string; on: string }>(rows: T[], by: ChangedBy): { key: string; type: string | null; rows: T[] }[] {
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = by === "date" ? r.on : pageKind(r.url); m.set(k, [...(m.get(k) ?? []), r]); }
  const list = [...m].map(([key, rows]) => ({ key, type: by === "type" ? TYPE_NAME[key] ?? key : null, rows }));
  return list.sort((a, b) => by === "date" ? b.key.localeCompare(a.key) : b.rows.length - a.rows.length || a.key.localeCompare(b.key));
}
