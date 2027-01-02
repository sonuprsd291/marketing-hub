/** Internal links on screen: where every idea stands, and the lines on the page. Pure: no server imports, so scripts/test-link-view.mjs can load it. */
import { stateOf, type HistoryChange, type State } from "./change-history-rules";
import { num, plural } from "./format";
import { samePage, type LinkIdea } from "./internal-links-math";
import { pageKeyOf } from "./seo-safe-rules";

export type LinkChange = Pick<HistoryChange, "url" | "field" | "target" | "route" | "status" | "applied" | "error" | "appliedAt" | "createdAt">;
/** `open`: nobody decided yet. `draft`: it waits in Approvals. `sent`: sent on, but no change holds it any more. */
export type LinkPlace = "open" | "draft" | "sent" | "dismissed" | State;
const holds = (r: LinkChange, i: LinkIdea) => samePage(r.url, i.source) && (r.target.hrefs ?? "").split(" ").some((h) => h && samePage(h, i.target));

/** Where an idea stands. The newest change with this link decides, also one added by hand. After "Bring back" a link that was rejected or undone is open again. */
export function placeOf(i: LinkIdea, scan: { sent: string[]; dismissed: string[] }, changes: LinkChange[], now = Date.now()): LinkPlace {
  if (scan.dismissed.includes(i.id)) return "dismissed";
  const c = changes.filter((r) => holds(r, i)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0], sent = scan.sent.includes(i.id);
  if (!c) return sent ? "sent" : "open";
  if (c.status === "draft") return "draft";
  const state = stateOf(c as HistoryChange, false, now);
  return (state === "rejected" || state === "undone") && !sent ? "open" : state;
}
/** Somebody decided against it, or it was undone: it can come back. */
export const canComeBack = (p: LinkPlace) => p === "dismissed" || p === "rejected" || p === "undone" || p === "sent";
export const PLACE: Partial<Record<LinkPlace, string>> = { dismissed: "Dismissed", rejected: "Rejected in Approvals", undone: "Rolled back", sent: "Sent to Approvals before" };

/** What a reading found, so that the numbers are the ones on the screen. */
export function readText(checked: number, open: number, closed: number): string {
  const read = `Read ${num(checked)} ${plural(checked, "page")}`, before = closed ? `${num(closed)} ${closed === 1 ? "was" : "were"} sent or dismissed before.` : "";
  return open ? [`${read}: ${num(open)} ${plural(open, "link")} to add.`, closed ? `${num(closed)} more ${closed === 1 ? "was" : "were"} sent or dismissed before.` : ""].filter(Boolean).join(" ") : closed ? `${read}: nothing new. ${before}` : `${read}: no links to add.`;
}
/** "“garden design” and 2 more": the words that become links. */
export function wordsText(items: Pick<LinkIdea, "anchor">[]): string {
  const words = [...new Set(items.map((i) => i.anchor.toLowerCase()))];
  return `“${words[0]}”${words.length > 1 ? ` and ${num(words.length - 1)} more` : ""}`;
}
/** How many pages have new links in each of these statuses. */
export const pagesWith = (changes: Pick<LinkChange, "url" | "status">[], ...statuses: LinkChange["status"][]) => new Set(changes.filter((r) => statuses.includes(r.status)).map((r) => pageKeyOf(r.url))).size;
