import "server-only";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, crmLeads, seoReleases, type Client } from "./db";
import type { Range } from "./dates";
import { linksOf } from "./client-integrations";
import { isEcommerce } from "./client-reporting";
import { leadDays } from "./crm-sync";
import { ga4PageEvents, gscQuery } from "./integrations/google";
import { foldSections } from "./gsc-sync-math";
import { hasPages, isEnquiryEvent, pageLeads, withReadDays, type PageCount, type PageLeads } from "./page-leads-rules";

/** Enquiries in the CRM per landing page: counts only. Same dates and rules as the Leads & sales page. */
async function crmCounts(clientId: string, r: Range): Promise<PageCount[]> {
  const rows = await db.select({ page: crmLeads.landingPath, channel: crmLeads.channel, n: sql<number>`count(*)::int`, won: sql<number>`(count(*) filter (where ${crmLeads.stageType} = 'won'))::int` }).from(crmLeads)
    .where(and(eq(crmLeads.clientId, clientId), eq(crmLeads.forwarded, false), gte(crmLeads.createdAt, new Date(`${r.start}T00:00:00Z`)), lte(crmLeads.createdAt, new Date(`${r.end}T23:59:59.999Z`))))
    .groupBy(crmLeads.landingPath, crmLeads.channel);
  return rows.map((x) => ({ page: x.page, search: x.channel === "seo", n: x.n, won: x.won }));
}
const ga4Counts = async (property: string, r: Range): Promise<PageCount[]> =>
  (await ga4PageEvents(property, r.start, r.end)).filter((x) => isEnquiryEvent(x.event)).map((x) => ({ page: x.page, search: x.channel === "Organic Search", n: x.keyEvents }));
const pageClicks = async (site: string, r: Range) =>
  foldSections(await gscQuery(site, { startDate: r.start, endDate: r.end, dimensions: ["page"], rowLimit: 5000 }), 0).map((x) => ({ page: x.keys[0], clicks: x.clicks }));

/** Pages changed since the earlier period began: changes made in the Hub and ones logged by hand. */
const workedPages = async (clientId: string, from: string, to: string) =>
  (await db.select({ url: seoReleases.url }).from(seoReleases).where(and(eq(seoReleases.clientId, clientId), gte(seoReleases.changedOn, from), lte(seoReleases.changedOn, to), sql`${seoReleases.endReason} is distinct from 'undone'`))).map((r) => r.url);

/**
 * Enquiries per page for one client. The CRM counts real enquiries, so it is used whenever it knows a page; otherwise
 * Google Analytics key events. The two are never added together. Online shops without a CRM are left out: they sell, not take enquiries.
 */
export async function pageLeadsFor(c: Client, cur: Range, prev: Range): Promise<PageLeads | undefined> {
  const crm = await Promise.all([crmCounts(c.id, cur), crmCounts(c.id, prev)]);
  const useCrm = crm.some(hasPages);
  if (!useCrm && (!c.ga4PropertyId || isEcommerce(c))) return undefined;
  const site = c.gscSiteUrl;
  const [counts, clicks, worked] = await Promise.all([
    useCrm ? crm : Promise.all([ga4Counts(c.ga4PropertyId!, cur), ga4Counts(c.ga4PropertyId!, prev)]),
    site ? Promise.all([pageClicks(site, cur), pageClicks(site, prev)]).then(([a, b]) => ({ cur: a, prev: b })).catch(() => null) : null,
    workedPages(c.id, prev.start, cur.end),
  ]);
  const found = pageLeads({ source: useCrm ? "crm" : "ga4", website: c.website, cur: counts[0], prev: counts[1], clicks, worked });
  if (!found || !useCrm) return found ?? undefined;
  const links = (await linksOf(c.id)).filter((l) => l.provider === "dbs_suite" || l.provider === "indiamart"), read = await leadDays(links);
  return withReadDays(found, { cur, prev }, links.map((l) => read.find((x) => x.link === l) ?? null), read.find((x) => x.link.provider === "dbs_suite"));
}
