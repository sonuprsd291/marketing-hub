/**
 * Saved ideas: one card per piece of work, best first, and old ones put away.
 * Pure (no server imports) so scripts/test-idea-queue.mjs can import it. Data loading is in lib/idea-queue.ts.
 */
import { benchmarkCtr, type SiteRates } from "./ctr-benchmark";
import { normPage, normTitle } from "./idea-dedupe";
import { ideaArea } from "./seo-queue-rules";
import { variantKey } from "./seo-sop-keywords";

/** How many ideas a client's list shows before "Show all". */
export const TOP_IDEAS = 5;
/** An idea older than this is archived. It can be restored, and then its days start again. New ones come every week, so two weeks is long enough to decide. */
export const ARCHIVE_DAYS = 14;
/** An approved idea nobody has started after this long is put away too. */
export const IDLE_DAYS = 30;
/** Below this many impressions the numbers say nothing. */
const MIN_IMPRESSIONS = 10;

export type SavedIdea = { id: string; clientId: string; type: string; title: string; keywords: string[]; data: Record<string, unknown>; status: string; createdAt: Date; lastOpenedAt: Date };
export type IdeaChannel = "seo" | "paid" | "social";
export type Impact = { level: "high" | "medium" | "low" | "unknown"; score: number; why: string };
export type ImpactFacts = {
  pages: Map<string, { clicks: number; impressions: number; ctr: number; position: number; prevClicks: number }>; // by normPage
  searches: Map<string, { monthly: number | null; impressions: number }>;                                          // by lower-case keyword
  rates?: SiteRates; // how often the client's pages are clicked, so a title isn't blamed for what all its pages get
};
export const NO_FACTS: ImpactFacts = { pages: new Map(), searches: new Map() };

/** What Search ideas lists once somebody has decided on it: finished texts have their own pages. */
export const inIdeaList = (i: Pick<SavedIdea, "type" | "data">) => !["article", "refresh", "gmb", "ctr_rewrite"].includes(String(i.data.kind)) && i.type !== "ad_copy";
/** Finished drafts and tool output are saved in the same table; they are work waiting for approval, not ideas. */
export const DRAFT_KINDS = ["article", "refresh", "gmb", "ctr_rewrite", "task"];
export const DRAFT_TYPES = ["ad_copy", "gmb_draft", "ctr_rewrite", "channel_task", "technical_report"];
export const isIdea = (i: Pick<SavedIdea, "type" | "data">) => !DRAFT_TYPES.includes(i.type) && !DRAFT_KINDS.includes(String(i.data.kind ?? "")) && i.data.automation !== true && !i.data.article && !i.data.postId;

export const channelOf = (i: Pick<SavedIdea, "type" | "data">): IdeaChannel => {
  const c = i.data.channel;
  return c === "seo" || c === "paid" || c === "social" ? c : i.type === "social_idea" ? "social" : i.type === "ad_copy" ? "paid" : "seo";
};
const pageOf = (i: Pick<SavedIdea, "data">) => { const p = i.data.page ?? i.data.sourceUrl; return typeof p === "string" && p ? p : null; };
const areaOf = (i: Pick<SavedIdea, "type" | "data">) => ideaArea({ type: i.type, tool: typeof i.data.tool === "string" ? i.data.tool : null });

/** Two ideas that share a key are the same work: the same topic, the same job on the same page, or an article for the same search. */
export function workKeys(i: Pick<SavedIdea, "type" | "title" | "keywords" | "data">): string[] {
  const ch = channelOf(i), topic = normTitle(i.title), page = pageOf(i), area = areaOf(i), keys: string[] = [];
  if (topic) keys.push(`${ch}|topic|${page ? normPage(page) : ""}|${topic}`);
  if (ch !== "seo") return keys;
  if (page && area && area !== "other" && area !== "article") keys.push(`seo|${typeof i.data.tool === "string" && i.data.tool === "links" ? "links" : area}|${normPage(page)}`);
  const main = area === "article" && !page && i.keywords[0] ? variantKey(i.keywords[0]) : "";
  if (main) keys.push(`seo|article|${main}`);
  return keys;
}

const n = (x: number) => Math.round(x).toLocaleString("en-IN");
const level = (gain: number): Impact["level"] => (gain >= 20 ? "high" : gain >= 5 ? "medium" : "low");
const UNKNOWN: Impact = { level: "unknown", score: 0, why: "No numbers for this yet" };

/** Likely impact from the client's own numbers. Without numbers it says so; it never guesses. */
export function impactOf(i: Pick<SavedIdea, "type" | "keywords" | "data">, facts: ImpactFacts): Impact {
  const ch = channelOf(i);
  if (ch === "social") {
    const s = Number(i.data.score);
    return Number.isFinite(s) && s > 0 ? { level: s >= 75 ? "high" : s >= 55 ? "medium" : "low", score: s, why: `Scored ${Math.round(s)} out of 100` } : UNKNOWN;
  }
  if (ch === "paid") {
    const sev = (i.data.finding as { severity?: unknown } | undefined)?.severity;
    return sev === "high" || sev === "medium" || sev === "low" ? { level: sev, score: { high: 30, medium: 10, low: 2 }[sev], why: "From the weekly check of the ad account's numbers" } : UNKNOWN;
  }
  const area = areaOf(i), page = pageOf(i), p = page ? facts.pages.get(normPage(page)) : undefined;
  if (page && area !== "article") {
    if (!p || p.impressions < MIN_IMPRESSIONS && p.prevClicks < MIN_IMPRESSIONS) return UNKNOWN;
    const seen = `The page was seen ${n(p.impressions)} times`;
    if (area === "title") { const g = p.impressions * Math.max(0, benchmarkCtr(p.position, facts.rates, page) - p.ctr) / 100; return { level: level(g), score: g, why: `${seen} and clicked ${n(p.clicks)} times${p.impressions >= MIN_IMPRESSIONS ? `, at position ${p.position.toFixed(1)}` : ""}` }; }
    const lost = p.prevClicks - p.clicks;
    if (area === "content" && lost > 0) return { level: level(lost), score: lost, why: `The page lost ${n(lost)} clicks (${n(p.prevClicks)} to ${n(p.clicks)})` };
    const g = area === "content" && p.position >= 8 && p.position <= 20 ? p.impressions * 0.04 : p.clicks * 0.1;
    return { level: level(g), score: g, why: `${seen} and clicked ${n(p.clicks)} times` };
  }
  const known = i.keywords.map((k) => ({ k, ...facts.searches.get(k.toLowerCase().trim()) })).filter((x) => (x.monthly ?? 0) > 0 || (x.impressions ?? 0) >= MIN_IMPRESSIONS);
  if (!known.length) return UNKNOWN;
  // The best single search, never a sum: Google gives close variants the same volume.
  const best = known.sort((a, b) => Math.max(b.monthly ?? 0, b.impressions ?? 0) - Math.max(a.monthly ?? 0, a.impressions ?? 0))[0], g = Math.max(best.monthly ?? 0, best.impressions ?? 0) * 0.03;
  return { level: level(g), score: g, why: (best.monthly ?? 0) >= (best.impressions ?? 0) ? `About ${n(best.monthly!)} searches a month for “${best.k}”` : `The site was seen ${n(best.impressions!)} times for “${best.k}”` };
}
export const IMPACT_LABEL: Record<Impact["level"], string> = { high: "High impact", medium: "Medium impact", low: "Low impact", unknown: "Impact not known" };

/** Best first. Ideas with no numbers come after every idea with numbers; among equals the newest wins. */
export function rankIdeas<T extends SavedIdea>(ideas: T[], facts: ImpactFacts): (T & { impact: Impact })[] {
  return ideas.map((i) => ({ ...i, impact: impactOf(i, facts) }))
    .sort((a, b) => Number(a.impact.level === "unknown") - Number(b.impact.level === "unknown") || b.impact.score - a.impact.score || b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
}
/** The first few per client, keeping the order given. */
export function topPerClient<T extends { clientId: string }>(ranked: T[], max = TOP_IDEAS): T[] {
  const seen = new Map<string, number>();
  return ranked.filter((i) => { const k = (seen.get(i.clientId) ?? 0) + 1; seen.set(i.clientId, k); return k <= max; });
}

export type PageState = "forwards" | "gone";
export type StaleWhy = "old" | "idle" | PageState;
export const STALE_TEXT: Record<StaleWhy, string> = { old: `Older than ${ARCHIVE_DAYS} days`, idle: `Approved, but not started in ${IDLE_DAYS} days`, forwards: "Its page now forwards to another page", gone: "Its page no longer exists" };
/**
 * Why an undecided idea is no longer worth showing: more than ARCHIVE_DAYS old, or its page is gone or forwards elsewhere.
 * An idea a person put back counts from that day and is shown whatever its page does. A written page is work, so it only ages while nobody opens it.
 */
export function staleReason(i: Pick<SavedIdea, "type" | "data" | "createdAt"> & { lastOpenedAt?: Date }, now: Date, pageState: (page: string) => PageState | null | undefined = () => null): StaleWhy | null {
  const cut = now.getTime() - ARCHIVE_DAYS * 86400000, back = typeof i.data.restoredAt === "string" ? Date.parse(i.data.restoredAt) : NaN;
  if (back > cut) return null;
  const page = pageOf(i), state = page ? pageState(page) : null;
  if (state) return state;
  return Math.max(i.createdAt.getTime(), i.type === "local_page" ? i.lastOpenedAt?.getTime() ?? 0 : 0) <= cut ? "old" : null;
}

/**
 * An approved idea nobody has built on, counted from the day it was made or a person put it back. lastOpenedAt says nothing here:
 * it is only kept for ideas to review. One that was already this old when the daily tidy sent it back to review counts too.
 */
export function idle(i: Pick<SavedIdea, "type" | "data" | "status" | "createdAt">, now: Date): boolean {
  const at = (x: unknown) => (typeof x === "string" ? Date.parse(x) || 0 : 0), old = (from: number, to: number) => from <= to - IDLE_DAYS * 86400000;
  const sent = at((i.data.backToReview as { at?: unknown } | undefined)?.at), back = at(i.data.restoredAt);
  if (i.status === "new") return sent > 0 && back === sent && old(i.createdAt.getTime(), sent) && canGoBack({ ...i, status: "approved" });
  return canGoBack(i) && old(Math.max(i.createdAt.getTime(), back), now.getTime());
}

export type Tidy = { merge: { id: string; into: string }[]; archive: { id: string; why: StaleWhy }[] };
/**
 * What the daily tidy does with one client's open ideas (new + approved).
 * New ideas that are too old, or whose page is gone, and approved ones nobody started are archived first, so they never take a fresh one with them.
 * Then duplicates join the idea already being worked on, else the one with the best numbers; one that breaks the client's rules
 * never hides a clean one. What a person restored is left alone.
 */
export function tidyPlan(ideas: SavedIdea[], facts: ImpactFacts, now: Date, broken: ReadonlySet<string> = new Set(), pageState?: (page: string) => PageState | null | undefined): Tidy {
  const own = ideas.filter(isIdea), archive = own.flatMap((i) => { const why = idle(i, now) ? "idle" as const : i.status === "new" ? staleReason(i, now, pageState) : null; return why ? [{ id: i.id, why }] : []; }), gone = new Set(archive.map((x) => x.id));
  const list = rankIdeas(own.filter((i) => !gone.has(i.id)), facts), order = (i: SavedIdea) => (i.status === "approved" ? 0 : broken.has(i.id) ? 2 : 1);
  const owner = new Map<string, string>(), merge: Tidy["merge"] = [];
  for (const i of list.sort((a, b) => order(a) - order(b))) {
    const keys = workKeys(i), into = i.status === "new" && i.data.keepSeparate !== true ? keys.map((k) => owner.get(k)).find(Boolean) : undefined;
    if (into) { merge.push({ id: i.id, into }); continue; }
    for (const k of keys) if (!owner.has(k)) owner.set(k, i.id);
  }
  return { merge, archive };
}

/** The saved fields when a person puts an idea back: the days start again, and a merged one stays on its own. */
export function restoredData(data: Record<string, unknown>, status: string, now = new Date()): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...data, restoredAt: now.toISOString() }; delete rest.putAwayAt; delete rest.putAwayWhy; delete rest.mergedInto; delete rest.mergedTitle;
  return status === "merged" ? { ...rest, keepSeparate: true } : rest;
}

/** An approved idea nobody has built on yet. One that already became a draft, a change or a post is checked there. */
export const canGoBack = (i: Pick<SavedIdea, "type" | "data" | "status">) => i.status === "approved" && isIdea(i) && channelOf(i) !== "social" && !["changeId", "sentTo", "sentToApprovalsAt", "selected", "applied", "appliedAt", "doneAt", "asked", "blocks"].some((k) => i.data[k]);
/** Sent on, applied or finished. Kept with its result: "Delete all" never takes it, and no list offers it again. */
export const isFinished = (i: Pick<SavedIdea, "data"> & { status: string }) => i.status === "done" || ["changeId", "sentTo", "sentToApprovalsAt", "applied", "appliedAt", "doneAt", "outcome", "outcome28", "paidOutcome"].some((k) => i.data[k]);
/** What is saved when an approved idea goes back to review. Its days start again, so it is not put away before a person has seen it. */
export const backToReview = (why: string, now: Date) => ({ backToReview: { at: now.toISOString(), why: why.slice(0, 400) }, restoredAt: now.toISOString() });
