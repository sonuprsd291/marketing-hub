/** Keeps newer text safe: what the page says today against what a draft, or an undo, expects to replace. Pure: no server imports. */
import type { ChangeField, SeoChange } from "../db/schema";
import { changeKey, FIELDS } from "./fields";
import { norm } from "./verify";

/** Read from the page word for word. Page text is guarded by the plugin, and structured data is a block of its own. */
const READABLE: readonly ChangeField[] = ["title", "meta", "h1", "alt", "canonical", "noindex", "og_title", "og_description"];
export const canCompare = (field: ChangeField) => READABLE.includes(field);

const address = (u: string) => u.trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+(?=$|\?)/, "").toLowerCase();
const plain = (field: ChangeField, v: string) => (field === "canonical" ? address(v) : norm(v));
const cut = (v: string) => { const t = v.replace(/\s+/g, " ").trim(); return t.length > 90 ? `${t.slice(0, 89)}…` : t; };
const label = (field: ChangeField) => { const t = FIELDS[field].label.replace(/ \(.*\)$/, ""); return /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };
const shortDay = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

/** The text on the page when it is neither the one the draft was written against nor already the new one. Null: nothing newer would be lost. */
export function newerText(field: ChangeField, live: string | null, before: string, after: string): string | null {
  if (live === null || !plain(field, live) || !canCompare(field)) return null;
  // Every page that says nothing about it is "index", so that alone is no news.
  if (field === "noindex" && !before) return null;
  const now = plain(field, live);
  return now === plain(field, before) || now === plain(field, after) ? null : live;
}
/** Whether the page shows this text. A theme may print more around it, such as the shop's name. */
export function shows(field: ChangeField, live: string, text: string): boolean {
  const now = plain(field, live), t = plain(field, text);
  return !!t && (field === "canonical" || field === "noindex" ? now === t : now.includes(t));
}
/** The text on the page when somebody replaced an approved one since: neither the new text nor the one before it. */
export function editedSince(field: ChangeField, live: string | null, after: string, before: string): string | null {
  return live === null || !canCompare(field) || !plain(field, live) || shows(field, live, after) || shows(field, live, before) ? null : live;
}

const SITE: Record<string, string> = { wordpress: "WordPress", shopify: "Shopify", github: "GitHub" };
/** What the website answered, in words: its own message without the code around it, and never a whole error page. */
export function siteAnswer(text: string): string {
  const m = /^([\s\S]*?)\[(\w+)\]\s*(\d{3}):\s*([\s\S]*)$/.exec(text), name = m ? SITE[m[2]] : undefined;
  if (!m || !name) return text;
  const own = /"message"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(m[4])?.[1].replace(/\\n/g, " ").replace(/\\(.)/g, "$1"), said = own ?? (/^\s*[<{[]/.test(m[4]) ? "" : m[4]);
  const words = said.replace(/<[^>]*>?/g, " ").replace(/\s+/g, " ").trim();
  return `${m[1]}${name} answered ${m[3]}${words ? `: ${words}` : "."}`;
}

/** How long the Hub keeps looking whether an approved change is on the page: a week after it was sent, a month for one that is made by hand. */
const LOOK_DAYS = { sent: 7, byHand: 30 };
type Watched = Pick<SeoChange, "status" | "appliedAt" | "approvedAt">;
export const stillWatched = (r: Watched, now = Date.now()) => {
  const at = r.status === "manual" ? r.approvedAt : r.status === "live" ? r.appliedAt ?? r.approvedAt : null;
  return !!at && now - at.getTime() < (r.status === "manual" ? LOOK_DAYS.byHand : LOOK_DAYS.sent) * 864e5;
};
/** What one run looks at. Sent changes come first, newest first; each one that is made by hand has its own hour of the day, so a long list neither crowds out the others nor burdens the website. */
export function toLookAt<T extends Watched & { id: string }>(rows: T[], now = Date.now(), most = 40): T[] {
  const hour = Math.floor(now / 36e5) % 24, on = rows.filter((r) => stillWatched(r, now));
  const sent = on.filter((r) => r.status === "live").sort((a, b) => (b.appliedAt?.getTime() ?? now) - (a.appliedAt?.getTime() ?? now));
  return [...sent, ...on.filter((r) => r.status === "manual" && parseInt(r.id.slice(-4), 16) % 24 === hour)].slice(0, most);
}

/** A person who was shown the newer text and clicks again within the hour means it. */
export const askedLately = (at: unknown, now = Date.now()) => typeof at === "string" && now - Date.parse(at) < 3_600_000;
export const changedMessage = (field: ChangeField, live: string, before: string, button = "approve") => `Not sent yet: ${before ? `the page's ${label(field)} is not the one this draft was written for any more. It now says “${cut(live)}”.` : `the page has its own ${label(field)} now: “${cut(live)}”.`} If the draft should replace it, ${button} again.`;
export const editedMessage = (field: ChangeField, live: string, before: string) => `Not rolled back yet: someone changed the ${label(field)} after this went live. It now says “${cut(live)}”. To put back ${before ? `“${cut(before)}”` : "the empty one"}, roll back again.`;

type Live = Pick<SeoChange, "id" | "url" | "field" | "target" | "route"> & { clientId?: string; appliedAt: Date | null; verifiedAt: Date | null };
/** When it reached the website. Work done by hand is only seen when it is checked. */
export const liveAt = (r: Pick<Live, "appliedAt" | "verifiedAt">) => r.appliedAt ?? r.verifiedAt;
/** Page text is one spot, whatever part of it a change touches: an undo puts the whole text back. */
const spot = (r: Live) => `${r.clientId ?? ""}|${r.field === "content" ? changeKey(r.url, "content") : changeKey(r.url, r.field, r.target)}`;

/** For each change on the website: the newest later one for the same spot. `rows`: changes that are live. */
export function laterChanges<T extends Live>(rows: T[]): Map<string, T> {
  const newest = new Map<string, T>(), at = (r: T) => liveAt(r)?.getTime() ?? 0;
  for (const r of rows) { const n = newest.get(spot(r)); if (!n || at(r) > at(n)) newest.set(spot(r), r); }
  return new Map(rows.flatMap((r) => { const n = newest.get(spot(r))!; return n.id !== r.id && at(n) > at(r) ? [[r.id, n] as const] : []; }));
}
/** A later title replaces the earlier one. A later change of the page text may have touched another paragraph, so the earlier one can still be there. */
export const isReplaced = (r: Pick<Live, "field">, later: Live | undefined): later is Live => !!later && r.field !== "content";
export const laterMessage = (later: Live) => later.route === "manual"
  ? `Not rolled back: a newer ${label(later.field)} was put on the page by hand on ${shortDay(liveAt(later)!)}. Change it on the website if the earlier one should come back.`
  : `Not rolled back: a newer ${label(later.field)} went live on ${shortDay(liveAt(later)!)}. Roll that one back first.`;
