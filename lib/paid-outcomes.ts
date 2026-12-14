import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas } from "./db";
import { totalsFor } from "./metrics";
import { judgePaid, outcomeWindows } from "./seo-outcome-math";
import { isEcommerce } from "./client-reporting";

/** Measures finished paid work 14 days after it was marked done: cost per result before vs after. */
export async function measurePaidOutcomes(): Promise<number> {
  const rows = await db.select().from(contentIdeas).where(and(eq(contentIdeas.status, "done"), inArray(contentIdeas.type, ["channel_opportunity", "channel_task"])));
  let n = 0;
  for (const idea of rows) {
    const data = idea.data as { channel?: string; doneAt?: string; paidOutcome?: unknown };
    if (data.channel !== "paid" || !data.doneAt || data.paidOutcome) continue;
    const w = outcomeWindows(data.doneAt, new Date(), 14, 0); // ad changes act at once: no pickup gap
    if (!w) continue;
    const c = await db.query.clients.findFirst({ where: eq(clients.id, idea.clientId) });
    if (!c) continue;
    const sources = [c.metaAdAccountId && "meta", c.googleAdsCustomerId && "google_ads"].filter(Boolean) as ("meta" | "google_ads")[];
    if (!sources.length) continue;
    try {
      const [b, a] = await Promise.all([totalsFor(c.id, sources, w.before), totalsFor(c.id, sources, w.after)]);
      const pick = (t: typeof b) => ({ spend: t.spend, clicks: t.clicks, impressions: t.impressions, revenue: t.revenue, leads: isEcommerce(c) ? t.purchases : t.leads });
      const before = pick(b), after = pick(a);
      const paidOutcome = { before, after, verdict: judgePaid(before, after), measuredAt: new Date().toISOString(), windows: w };
      await db.update(contentIdeas).set({ data: { ...idea.data, paidOutcome } }).where(eq(contentIdeas.id, idea.id));
      n++;
    } catch { /* retry next run */ }
  }
  return n;
}
