/*
 * Review insights and competitor notes. Pure: no server imports, so scripts/test-local-growth.mjs can load it.
 *
 * AI only sorts reviews into themes. The counts, branches and quotes are worked out here from the reviews themselves, so they can't be made up.
 */
import { hideName } from "./mcp-local-rules";

export type Theme = { theme: string; count: number; quote: string; /** The branch most of them are about, when it stands out. */ branch: string | null; fix?: string };
export type ReviewInsightsData = { read: number; praise: Theme[]; complaints: Theme[]; phrases: string[]; /** Names were taken out of the quotes before they were saved. When this is missing, hideSigned does it. */ nameless?: true };
export type ReviewIn = { rating: number; comment: string; /** Only used to take the name out of the text: see reviewText. */ reviewer: string | null; branch: string | null };

export const INSIGHTS = { keepDays: 30, months: 12, recent: 150, low: 50, min: 5 } as const;

/** Cut between words: half a name at the end would not be recognised. */
const cut = (t: string, max: number) => (t.length > max ? t.slice(0, max).replace(/\s\S*$/, "") : t);
/** Review text without phone numbers, emails or links. */
export const cleanReview = (t: string) => cut(t.replace(/\S+@\S+\.\S+/g, "[email]").replace(/https?:\/\/\S+|www\.\S+/gi, "[link]").replace(/\+?\d[\d\s().-]{7,}\d/g, "[phone]").replace(/\s+/g, " ").trim(), 700);
/** Review text as AI reads it and a quote shows it: without the reviewer's name too. Cleaned first: a name with digits or a dot in it would break up a phone number or an email address, which is then not recognised. */
export const reviewText = (r: Pick<ReviewIn, "comment" | "reviewer">) => hideName(cleanReview(r.comment), r.reviewer);
const plain = (t: string) => t.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const words = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The quote the AI picked when a review really says it, else the shortest full review of a readable length. */
function quoteFor(wanted: unknown, texts: string[]): string {
  const w = words(wanted, 180), found = w.length >= 12 && texts.some((t) => t.includes(w));
  if (found) return w;
  const whole = texts.filter((t) => t.length >= 15 && t.length <= 180).sort((a, b) => a.length - b.length)[0];
  return whole ?? `${(texts[0] ?? "").slice(0, 160).replace(/\s\S*$/, "")}…`;
}

function themes(raw: unknown, reviews: ReviewIn[], complaint: boolean): Theme[] {
  const many = new Set(reviews.map((r) => r.branch)).size > 1, seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((x: Record<string, unknown>) => {
    const theme = words(x?.theme, 60), key = plain(theme);
    const hits = [...new Set((Array.isArray(x?.reviews) ? x.reviews : []).map(Number))].flatMap((n) => (Number.isInteger(n) && reviews[n - 1] ? [reviews[n - 1]] : []))
      // A five-star review isn't a complaint, and a one-star review isn't praise.
      .filter((r) => (complaint ? r.rating <= 4 : r.rating >= 3));
    // One happy customer isn't a pattern; one complaint is worth knowing.
    if (!key || seen.has(key) || hits.length < (complaint ? 1 : 2)) return [];
    seen.add(key);
    const by = new Map<string, number>();
    for (const h of hits) if (h.branch) by.set(h.branch, (by.get(h.branch) ?? 0) + 1);
    const [top] = [...by].sort((a, b) => b[1] - a[1]);
    return [{ theme, count: hits.length, quote: quoteFor(x.quote, hits.map(reviewText)), branch: many && top && hits.length > 1 && top[1] / hits.length >= 0.6 ? top[0] : null, ...(complaint ? { fix: words(x.fix, 220) } : {}) }];
  }).sort((a, b) => b.count - a.count).slice(0, complaint ? 5 : 6);
}

export function insightsFrom(out: { praise?: unknown; complaints?: unknown; phrases?: unknown }, reviews: ReviewIn[]): ReviewInsightsData {
  // Checked against the reviews as written: [name] or [phone] is the Hub's word, never a customer's phrase.
  const texts = reviews.map((r) => ` ${plain(r.comment)} `);
  const phrases = [...new Set((Array.isArray(out.phrases) ? out.phrases : []).map((p) => plain(words(p, 50))))].filter((p) => p.length >= 4 && !/\d{5}/.test(p) && texts.filter((t) => t.includes(` ${p} `)).length >= 2).slice(0, 8);
  return { read: reviews.length, praise: themes(out.praise, reviews, false), complaints: themes(out.complaints, reviews, true), phrases, nameless: true };
}
/** Quotes saved before names were taken out: each loses the name of whoever wrote the review it comes from. Not needed once those themes are gone (INSIGHTS.keepDays). */
export function hideSigned(d: ReviewInsightsData, reviews: { comment: string | null; reviewer: string | null }[]): ReviewInsightsData {
  const texts = reviews.map((r) => ({ by: r.reviewer, text: cleanReview(r.comment ?? "") }));
  const hide = (t: Theme) => ({ ...t, quote: texts.filter((r) => r.text.includes(t.quote.replace(/…$/, ""))).reduce((q, r) => hideName(q, r.by), t.quote) });
  return { ...d, praise: d.praise.map(hide), complaints: d.complaints.map(hide) };
}
/** What AI writers are told: topics to write about, never proof to quote. */
export const praiseNotes = (d: ReviewInsightsData | null) => (!d?.praise.length ? "" : `\nWhat customers often praise in their reviews (use it to choose what to write about; never quote a review, name a customer, state a rating or turn it into a promise): ${d.praise.map((p) => p.theme).join("; ")}`);

// ── Competitor notes ─────────────────────────────────────────────────────────
export const MAX_COMPETITORS = 3;
export type Check = { month: string; rating: number; reviews: number; checkedAt: Date };
export type Gap = { now: Check | null; ratingGap: number | null; reviewGap: number | null; gained: { theirs: number; mine: number | null; since: Date } | null; text: string };

export function cleanFigures(rating: string, reviews: string): { rating: number; reviews: number } | null {
  if (!rating.trim() && !reviews.trim()) return null;
  const r = Number(rating.replace(",", ".")), n = Number(reviews.replace(/[,\s]/g, ""));
  if (!reviews.trim() || !Number.isInteger(n) || n < 0 || n > 1_000_000) throw new Error("Enter the number of reviews as a whole number.");
  if (!rating.trim() || !(r >= 1 && r <= 5)) throw new Error("Enter a rating from 1 to 5, such as 4.6.");
  return { rating: Math.round(r * 10) / 10, reviews: n };
}
/** Only links to Google Maps are kept, so the button always opens the listing. */
export function cleanMapsUrl(v: string): string {
  if (!v.trim()) return "";
  try {
    const u = new URL(v.trim()), h = u.hostname.toLowerCase();
    if (u.protocol === "https:" && (h === "maps.app.goo.gl" || h === "share.google" || (h === "goo.gl" && u.pathname.startsWith("/maps")) || /^maps\.google\.[a-z.]{2,6}$/.test(h) || (/^(www\.)?google\.[a-z.]{2,6}$/.test(h) && /^\/maps(\/|$)/.test(u.pathname)))) return u.toString().slice(0, 1000);
  } catch {}
  throw new Error("Paste the competitor's Google Maps link, or leave it empty.");
}

/** How far ahead or behind the client is. `mine`: null = not read, without `avg` = read and no reviews yet. `myReviews` are the dates of the client's own reviews, `read` when they were last read in full (null = never). Without one, and not read up to a day before the newest figures: unknown, not 0. */
export function competitorGap(mine: { avg: number | null; n: number } | null, checks: Check[], myReviews: Date[], read: Date | null): Gap {
  const [now, before] = [...checks].sort((a, b) => b.month.localeCompare(a.month));
  if (!now) return { now: null, ratingGap: null, reviewGap: null, gained: null, text: "No figures yet." };
  const gained = before ? { theirs: now.reviews - before.reviews, mine: myReviews.filter((d) => d > before.checkedAt && d <= now.checkedAt).length || (read && +read >= +now.checkedAt - 86400000 ? 0 : null), since: before.checkedAt } : null;
  if (!mine) return { now, ratingGap: null, reviewGap: null, gained, text: "Your own rating hasn't loaded from Google yet." };
  const ratingGap = mine.avg === null ? null : Math.round((Math.round(mine.avg * 10) / 10 - now.rating) * 10) / 10, reviewGap = mine.n - now.reviews;
  const n = Math.abs(reviewGap).toLocaleString("en-IN"), s = Math.abs(reviewGap) === 1 ? "" : "s";
  const text = [
    reviewGap < 0 ? `${n} review${s} behind` : reviewGap > 0 ? `${n} review${s} ahead` : "Same number of reviews",
    ratingGap === null ? "" : ratingGap < 0 ? `${Math.abs(ratingGap).toFixed(1)}★ lower` : ratingGap > 0 ? `${ratingGap.toFixed(1)}★ higher` : "same rating",
  ].filter(Boolean).join(", ");
  return { now, ratingGap, reviewGap, gained, text: `${text}.` };
}
