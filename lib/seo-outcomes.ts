import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas, seoChanges } from "./db";
import { gscQuery } from "./integrations/google";
import { judgeOutcome, outcomeWindows, type PageStats } from "./seo-outcome-math";

export async function pageStats(site: string, page: string, w: { start: string; end: string }): Promise<PageStats> {
  const rows = await gscQuery(site, {
    startDate: w.start, endDate: w.end, dimensions: ["page"], rowLimit: 1,
    dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "page", operator: "equals", expression: page }] }],
  });
  const r = rows[0];
  return r ? { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr * 100, position: r.position } : { clicks: 0, impressions: 0, ctr: 0, position: 0 };
}

/** Measures finished SEO work 14 days after it was marked done. Safe to run daily. */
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
        const [before, after] = await Promise.all([pageStats(c.gscSiteUrl, data.page, w.before), pageStats(c.gscSiteUrl, data.page, w.after)]);
        const outcome = { before, after, days, verdict: judgeOutcome(idea.type, before, after), measuredAt: new Date().toISOString(), windows: w };
        idea.data = { ...idea.data, [key]: outcome };
        await db.update(contentIdeas).set({ data: idea.data }).where(eq(contentIdeas.id, idea.id));
        n++;
      } catch { /* retry next run */ }
    }
  }
  return n;
}

/** 28 days after an on-page change went live: page clicks before vs after (Search Console). One measurement per change. */
export async function measureChangeOutcomes(limit = 40): Promise<number> {
  const rows = (await db.select().from(seoChanges).where(inArray(seoChanges.status, ["verified", "live"]))).filter((r) => r.appliedAt && !r.applied.outcome28).slice(0, limit);
  let n = 0;
  for (const ch of rows) {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
    if (!c?.gscSiteUrl) continue;
    const w = outcomeWindows(ch.appliedAt!.toISOString(), new Date(), 28);
    if (!w) continue;
    try {
      const page = ch.field === "redirect" ? ch.after : ch.url;
      const [before, after] = await Promise.all([pageStats(c.gscSiteUrl, page, w.before), pageStats(c.gscSiteUrl, page, w.after)]);
      await db.update(seoChanges).set({ applied: { ...ch.applied, outcome28: { before, after, verdict: judgeOutcome("refresh", before, after), measuredAt: new Date().toISOString(), windows: w } } }).where(eq(seoChanges.id, ch.id));
      n++;
    } catch { /* retry next run */ }
  }
  return n;
}
