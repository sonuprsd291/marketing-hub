import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, indexStatus, type Alert } from "./db";
import { crawlVerdict } from "./crawl-math";
import { isPageUrl } from "./index-coverage-math";
import { getSetting, setSetting } from "./settings";
import { itemsOf } from "./alert-recheck-rules";
import { mergePlanned, offPageName, plannedCheck, type Planned } from "./planned-removals-rules";
import type { WpSnapshot } from "./site-security-rules";
import { normPage } from "./idea-dedupe";

const key = (clientId: string) => `planned_removals:${clientId}`;
export async function plannedRemovals(clientId: string): Promise<Planned[]> { try { const v = JSON.parse((await getSetting(key(clientId))) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x?.page === "string") : []; } catch { return []; } }
export const plannedPages = async (clientId: string) => plannedCheck(await plannedRemovals(clientId));
export const addPlanned = async (clientId: string, pages: string[], by: string, alert?: string) => setSetting(key(clientId), JSON.stringify(mergePlanned(await plannedRemovals(clientId), pages, by, new Date().toISOString(), alert)));
export const forgetPlanned = async (clientId: string, which: (p: Planned) => boolean) => { const list = await plannedRemovals(clientId), keep = list.filter((p) => !which(p)); if (keep.length < list.length) await setSetting(key(clientId), JSON.stringify(keep)); };

/** Pages the Hub's page check found gone, or sent to the homepage. */
export async function missingPages(clientId: string) {
  return (await db.select({ url: indexStatus.url, inSitemap: indexStatus.inSitemap, crawl: indexStatus.crawl }).from(indexStatus).where(and(eq(indexStatus.clientId, clientId), sql`((${indexStatus.crawl}->>'status')::int in (404, 410) or jsonb_array_length(coalesce(${indexStatus.crawl}->'hops', '[]'::jsonb)) > 0)`)))
    .map((r) => ({ ...r, home: crawlVerdict(r.url, r.crawl) === "redirect_home" })).filter((r) => isPageUrl(r.url) && (r.home || r.crawl?.status === 404 || r.crawl?.status === 410));
}

/** Alerts about pages that went away: "This was us" on one of these means the pages were removed on purpose. */
export const REMOVAL_ALERTS = ["posts_unpublished", "broken_pages"];
/** Remembers the pages an alert is about. Returns how many were found. */
export async function planFromAlert(a: Alert, by: string): Promise<number> {
  let pages: string[] = [];
  if (a.type === "broken_pages") pages = (await missingPages(a.clientId)).map((r) => normPage(r.url));
  if (a.type === "posts_unpublished") {
    const keys = new Set(itemsOf(a.type, a.message, a.evidence) ?? []), raw = await getSetting(`wp_security_${a.clientId}`), off = raw ? (JSON.parse(raw) as WpSnapshot).leftPublished ?? [] : [];
    pages = off.filter((p) => keys.has(p.key)).map(offPageName).filter((x): x is string => !!x);
  }
  if (pages.length) await addPlanned(a.clientId, pages, by, a.id);
  return pages.length;
}
