/** Website changes that wait for a person, arranged for the screen. Pure: no server imports. */
import type { ChangeRoute, SeoChange } from "../db/schema";
import { indiaDay } from "../dates";

type Waiting = Pick<SeoChange, "url" | "field" | "target" | "route" | "status" | "createdAt">;
/** A redirect is about its old address. */
export const pageFor = (r: Pick<SeoChange, "url" | "field" | "target">) => (r.field === "redirect" ? r.target.from ?? r.url : r.url);

export type PageCard<T> = { url: string; rows: T[]; /** How many one click can approve. A change that failed is looked at by itself. */ drafts: number; since: Date };
/** What is read first on a card: the title, its description and the heading, then the rest. */
const ORDER = ["title", "meta", "h1", "content", "alt", "schema"];
const place = (r: Waiting) => { const n = ORDER.indexOf(r.field); return n < 0 ? ORDER.length : n; };
/** One card per page. What didn't go live stands first, then the newest. */
export function byPage<T extends Waiting>(rows: T[]): PageCard<T>[] {
  const pages = new Map<string, T[]>();
  for (const r of rows) pages.set(pageFor(r), [...(pages.get(pageFor(r)) ?? []), r]);
  const failed = (p: PageCard<T>) => p.rows.some((r) => r.status === "failed"), newest = (p: PageCard<T>) => Math.max(...p.rows.map((r) => r.createdAt.getTime()));
  return [...pages].map(([url, list]): PageCard<T> => ({ url, rows: [...list].sort((a, b) => place(a) - place(b)), drafts: list.filter((r) => r.status === "draft").length, since: new Date(Math.min(...list.map((r) => r.createdAt.getTime()))) }))
    .sort((a, b) => Number(failed(b)) - Number(failed(a)) || newest(b) - newest(a) || a.url.localeCompare(b.url));
}

/** How most of them reach the website. Said once above the list; a card only says it when it goes another way. */
export function mainRoute(rows: Pick<SeoChange, "route">[]): ChangeRoute {
  const n = new Map<ChangeRoute, number>();
  for (const r of rows) n.set(r.route ?? "manual", (n.get(r.route ?? "manual") ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "manual";
}
export const HOW_ALL: Record<ChangeRoute, string> = {
  wordpress: "Approved changes go live at once through the WordPress plugin, and can be undone.",
  shopify: "Approved changes go live at once on Shopify, and can be undone.",
  github: "Approved changes go into a pull request and are live once your developer merges it.",
  manual: "The Hub can't send these by itself. Approving puts them on the list to make by hand.",
};
export const HOW_ONE: Record<ChangeRoute, string> = {
  wordpress: "Goes live through the WordPress plugin.", shopify: "Goes live on Shopify.", github: "Goes into a pull request first.",
  manual: "The Hub can't send this one by itself. Approving puts it on the list to make by hand.",
};

/** The SEO plugins the connector writes titles and descriptions into. */
export const SEO_PLUGIN: Record<string, string> = { yoast: "Yoast SEO", rankmath: "Rank Math", seopress: "SEOPress" };

/** What older drafts put before the reason: the former name of the page that wrote them. */
const OLD_NAME = /^(SEO SOP · |CTR Rewriter( \(automatic\))?: )/;
/** Why it was drafted: the first line is shown, the rest waits behind a click. What is lost on purpose is always said. */
export function reasonParts(r: Pick<SeoChange, "source" | "reason">): { first: string; more: string[]; loss: string | null } {
  const all = r.reason.split("\n").map((l) => l.trim()).filter(Boolean), loss = all.find((l) => l.startsWith("Accepted loss:")) ?? null;
  // Where the link goes and its sentence stand in the boxes below, so only the why is left.
  const why = r.source === "internal_links" ? [...new Set(all.filter((l) => l.startsWith("Why:")).map((l) => l.replace(/^Why:\s*/, "")))] : [];
  const lines = (why.length ? why : r.source === "internal_links" ? all.slice(0, 1) : all.filter((l) => l !== loss)).map((l) => l.replace(OLD_NAME, ""));
  return { first: lines[0] ?? "", more: lines.slice(1), loss };
}

/** "waiting since 27 Dec". With the year once that is no longer clear. */
export function waitingSince(d: Date, now = new Date()): string {
  if (indiaDay(d) === indiaDay(now)) return "waiting since today";
  const old = now.getTime() - d.getTime() > 300 * 864e5;
  return `waiting since ${d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", ...(old ? { year: "numeric" } : {}) })}`;
}

/** What structured data adds, by name: "Service, FAQPage". */
export const schemaKinds = (json: string) => [...new Set([...json.matchAll(/"@type"\s*:\s*"(\w+)"/g)].map((m) => m[1]))].filter((t) => !["Question", "Answer", "ListItem", "Place", "AdministrativeArea", "City", "Organization"].includes(t)).slice(0, 6);
