import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas, seoChanges, type SeoChange } from "./db";
import { gscQuery } from "./integrations/google";
import { judgeDetail, outcomeWindows, type PageStats, type SiteTotals } from "./seo-outcome-math";

export async function pageStats(site: string, page: string, w: { start: string; end: string }): Promise<PageStats> {
  const rows = await gscQuery(site, {
    startDate: w.start, endDate: w.end, dimensions: ["page"], rowLimit: 1,
    dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "page", operator: "equals", expression: page }] }],
  });
  const r = rows[0];
  return r ? { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr * 100, position: r.position } : { clicks: 0, impressions: 0, ctr: 0, position: 0 };
}

/** The whole property's clicks and impressions for a window: the comparison that removes seasons and Google updates. */
export async function siteTotals(site: string, w: { start: string; end: string }): Promise<SiteTotals> {
  const r = (await gscQuery(site, { startDate: w.start, endDate: w.end, dimensions: [], rowLimit: 1 }))[0];
  return { clicks: r?.clicks ?? 0, impressions: r?.impressions ?? 0 };
}

/** Several pages added together (a redirect is measured on the old and new address combined, so lost traffic counts). */
export async function pagesStats(site: string, pages: string[], w: { start: string; end: string }): Promise<PageStats> {
  const all = await Promise.all([...new Set(pages)].map((p) => pageStats(site, p, w)));
  const clicks = all.reduce((a, x) => a + x.clicks, 0), impressions = all.reduce((a, x) => a + x.impressions, 0);
  const position = impressions ? all.reduce((a, x) => a + x.position * x.impressions, 0) / impressions : 0;
  return { clicks, impressions, ctr: impressions ? (clicks / impressions) * 100 : 0, position: Math.round(position * 10) / 10 };
}

/** The pages a change affects: a redirect moves traffic from its old address to its new one. */
export const changePages = (ch: Pick<SeoChange, "field" | "url" | "after" | "target">) => (ch.field === "redirect" ? [ch.target.from ?? ch.url, ch.after].filter(Boolean) : [ch.url]);

/** Page and site numbers for both windows, judged against the site. */
async function measure(site: string, type: string, pages: string[], w: { before: { start: string; end: string }; after: { start: string; end: string } }) {
  const [before, after, siteBefore, siteAfter] = await Promise.all([pagesStats(site, pages, w.before), pagesStats(site, pages, w.after), siteTotals(site, w.before), siteTotals(site, w.after)]);
  const site2 = { before: siteBefore, after: siteAfter };
  const j = judgeDetail(type, before, after, site2);
  return { before, after, site: site2, verdict: j.verdict, basis: j.basis, expected: j.expected, z: j.z, note: j.note ?? null, measuredAt: new Date().toISOString(), windows: w };
}

/** Measures finished SEO work 14 and 28 days after it was marked done (after a week for Google to pick it up). Safe to run daily. */
export async function measureOutcomes(): Promise<number> {
  const rows = await db.select().from(contentIdeas).where(and(eq(contentIdeas.status, "done"), inArray(contentIdeas.type, ["ctr_fix", "ctr_rewrite", "refresh"])));
  let n = 0;
  for (const idea of rows) {
    const data = idea.data as { page?: string; doneAt?: string; appliedAt?: string; outcome?: unknown; outcome28?: unknown };
    // Rewrites marked applied before progress tracking existed only have appliedAt.
    const doneAt = data.doneAt ?? (idea.type === "ctr_rewrite" ? data.appliedAt : undefined);
    if (!data.page || !doneAt) continue;
    const c = await db.query.clients.findFirst({ where: eq(clients.id, idea.clientId) });
    if (!c?.gscSiteUrl) continue;
    for (const [key, days] of [["outcome", 14], ["outcome28", 28]] as const) {
      if ((data as Record<string, unknown>)[key]) continue;
      const w = outcomeWindows(doneAt, new Date(), days);
      if (!w) continue;
      try {
        const outcome = { ...(await measure(c.gscSiteUrl, idea.type, [data.page], w)), days };
        idea.data = { ...idea.data, [key]: outcome };
        await db.update(contentIdeas).set({ data: idea.data }).where(eq(contentIdeas.id, idea.id));
        n++;
      } catch { /* retry next run */ }
    }
  }
  return n;
}

/** 28 days after an on-page change went live (plus a week for Google to pick it up): page clicks before vs after, against the site. One measurement per change. */
export async function measureChangeOutcomes(limit = 40): Promise<number> {
  const rows = (await db.select().from(seoChanges).where(inArray(seoChanges.status, ["verified", "live"]))).filter((r) => r.appliedAt && !r.applied.outcome28).slice(0, limit);
  let n = 0;
  for (const ch of rows) {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
    if (!c?.gscSiteUrl) continue;
    const w = outcomeWindows(ch.appliedAt!.toISOString(), new Date(), 28);
    if (!w) continue;
    try {
      const type = ch.field === "title" || ch.field === "meta" ? "ctr_fix" : "refresh";
      await db.update(seoChanges).set({ applied: { ...ch.applied, outcome28: await measure(c.gscSiteUrl, type, changePages(ch), w) } }).where(eq(seoChanges.id, ch.id));
      n++;
    } catch { /* retry next run */ }
  }
  return n;
}
