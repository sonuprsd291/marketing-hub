// What Pages to refresh lists, in which order and why (no server imports, so tests can load it directly).
import { num } from "./format";
import { parsePlan } from "./onpage/blocks";
import { writtenDraft } from "./draft-rules";
import { isFinished, isIdea } from "./idea-queue-rules";
import { pushGoal } from "./seo-queue-rules";
import { pageKeyOf } from "./seo-safe-rules";

/**
 * The main reason a page is listed: it lost clicks on its own, it could move up, it sits just below the top three,
 * only few people click it (its title is the problem, not its text), or the whole site fell with it.
 */
export type RefreshWhy = "fell" | "push" | "top" | "ctr" | "site";
export const refreshWhy = (x: { decl: boolean; siteWide: boolean; ctrFix: boolean; striking: boolean; quick: boolean }): RefreshWhy => (x.decl && !x.siteWide ? "fell" : x.striking ? "push" : x.quick ? "top" : x.ctrFix ? "ctr" : "site");
/** Would new text help? Not for a page that only needs a better title, and not when the whole site fell. */
export const worthRefreshing = (i: { why: RefreshWhy }) => i.why !== "ctr" && i.why !== "site";

type Figures = { why: RefreshWhy; clicks: number; prevClicks: number | null; position: number };
/** The reason in a few words, for the closed box of a page. */
export function whyShort(i: Figures): string {
  const fell = `from ${num(i.prevClicks ?? 0)} to ${num(i.clicks)} clicks`, at = `Position ${i.position.toFixed(1)}`;
  if (i.why === "fell") return `Down ${fell}`;
  if (i.why === "site") return `Down with the whole site, ${fell}`;
  if (i.why === "push") return `${at}, could move ${pushGoal(i.position) ?? "higher"}`;
  if (i.why === "top") return `${at}, just below the top three`;
  return "Clicked less than usual at its position";
}
/**
 * The suggestions a new text can carry out. A Google title, links from other pages, a fall of the whole site and
 * "nothing found" are not edits of this text: they are shown where something can be done about them, or not at all.
 */
export const textEdits = (suggestions: string[]) => suggestions.filter((s) => !/new Google title|internal links to this page|^The rest of the site lost clicks|^Review the page against/i.test(s));
/** What to do about it, for the connector. */
export const whyAdvice: Record<RefreshWhy, string> = {
  fell: "Refresh the text.", push: "Refresh the text.", top: "Refresh the text.",
  ctr: "Write a new title and description. The text is not what holds it back.",
  site: "Wait before rewriting: the whole site lost clicks by a similar share.",
};

export type SavedText = { id: string; type: string; title: string; brief: string | null; status: string; createdAt: Date; data: Record<string, unknown> };
export const textPage = (i: Pick<SavedText, "data">) => String(i.data.sourceUrl || i.data.page || "");
const samePage = (a: Pick<SavedText, "data">, b: Pick<SavedText, "data">) => !!textPage(a) && pageKeyOf(textPage(a)) === pageKeyOf(textPage(b));
/** Somebody or the AI began the text. */
export const hasText = (i: Pick<SavedText, "data">) => !!String(i.data.article ?? "").trim() || !!parsePlan((i.data.blocks as { plan?: unknown } | undefined)?.plan);
/** Finished enough to send. */
export const canSend = (i: Pick<SavedText, "data" | "brief">) => writtenDraft({ article: i.data.article, brief: i.brief, blocks: i.data.blocks });

/**
 * The saved refreshes of a client, by what a person does with them: texts to read and send, pages someone asked to refresh
 * (an approved idea, a note from New articles) that have no text yet, texts sent on or finished, and dismissed ones.
 * An idea nobody approved yet belongs to Search ideas.
 */
export function sortTexts<T extends SavedText>(rows: T[]): { read: T[]; asked: T[]; sent: T[]; dismissed: T[] } {
  const open = rows.filter((i) => !isFinished(i) && ["new", "approved"].includes(i.status)), at = (i: T) => i.createdAt.getTime();
  /** When it was finished or sent on, not when it was begun. */
  const moved = (i: T) => Date.parse(String(i.data.doneAt ?? i.data.sentToApprovalsAt ?? "")) || at(i);
  const later = (i: T) => rows.some((r) => hasText(r) && r.status !== "dismissed" && at(r) > at(i) && samePage(r, i));
  return {
    read: open.filter(hasText).sort((a, b) => Number(canSend(b)) - Number(canSend(a)) || at(b) - at(a)),
    asked: open.filter((i) => !hasText(i) && !!textPage(i) && (!isIdea(i) || i.status === "approved") && !later(i)),
    sent: rows.filter(isFinished).sort((a, b) => moved(b) - moved(a)),
    dismissed: rows.filter((i) => i.status === "dismissed" && !isFinished(i) && (hasText(i) || !isIdea(i))),
  };
}

/** What the person who asked for the refresh wants, without the copy of the page that may follow it. */
export function askedFor(i: Pick<SavedText, "brief" | "title">): string {
  const s = (i.brief ?? "").split(/\n+Existing published content:/)[0].replace(/^Refresh this existing published article\b[^.]*\.\s*Proposed improvements:\s*/i, "").replace(/\s+/g, " ").trim();
  return (s || i.title).slice(0, 600);
}
export const askedWhere = (i: Pick<SavedText, "type" | "data">) => (isIdea(i) ? "Approved in Search ideas" : "Noted in New articles");

/** A box's address on the page, the same after every reload. */
export const pageAnchor = (url: string) => { try { const u = new URL(url); return `page${`${u.pathname.replace(/\/+$/, "")}${u.search}`.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "-home"}`; } catch { return "page"; } };

const pages = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`, fits = (n: number, one: string, more: string) => `${pages(n)} ${n === 1 ? one : more}`;
/** An empty list, explained. Nothing wrong, too little data, no data and everything dismissed are four different answers. */
export function nothingToRefresh(x: { noData?: boolean; judged?: number; dismissed?: number; resting?: number; titles: number; wide: number; waiting: number }): { title: string; text: string } {
  if (x.noData) return { title: "Google has no pages for these dates", text: "So nothing can be said about them yet. Choose a longer period, or look again in a few days." };
  if (!x.judged) return { title: "Too little data to judge", text: "No page was shown often enough in these dates. Choose a longer period." };
  const also = [x.waiting && `${fits(x.waiting, "has", "have")} a new text on its way.`, x.resting && `${fits(x.resting, "changed in the last four weeks and waits for its result", "changed in the last four weeks and wait for their result")}.`, x.dismissed && `${fits(x.dismissed, "was", "were")} dismissed.`].filter(Boolean).join(" ");
  if (x.wide) return { title: "No single page needs a refresh", text: `The whole site lost clicks, and the pages that fell did so by about as much. ${also}`.trim() };
  return { title: "No page needs a refresh now", text: `${fits(x.judged, "has", "have")} enough data to judge. ${also}`.trim() };
}
