import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas } from "./db";
import { HISTORY_DAYS } from "./data-history";
import { daysAgo } from "./dates";
import { sentFor } from "./metrics";
import { paidResult, toMeasure, type PaidResult } from "./paid-outcome-rules";
import { outcomeWindows } from "./seo-outcome-math";
import { isEcommerce } from "./client-reporting";

/** Measures finished paid work 14 days after it was marked done: cost per result before vs after, or what is missing to compare them. */
export async function measurePaidOutcomes(): Promise<number> {
  const rows = await db.select().from(contentIdeas).where(and(eq(contentIdeas.status, "done"), inArray(contentIdeas.type, ["channel_opportunity", "channel_task"])));
  let n = 0;
  for (const idea of rows) {
    const data = idea.data as { channel?: string; doneAt?: string; paidOutcome?: PaidResult }, saved = data.paidOutcome;
    if (data.channel !== "paid" || !data.doneAt) continue;
    const w = outcomeWindows(data.doneAt, new Date(), 14, 0); // ad changes act at once: no pickup gap
    if (!w || !toMeasure(saved, w.before.start, daysAgo(HISTORY_DAYS))) continue;
    const c = await db.query.clients.findFirst({ where: eq(clients.id, idea.clientId) });
    if (!c || (!c.metaAdAccountId && !c.googleAdsCustomerId)) continue;
    try {
      const result = paidResult(await sentFor(c, ["meta", "google_ads"], w.after, w.before), isEcommerce(c));
      if (saved?.gap && saved.gap === result.gap) continue; // still missing
      const paidOutcome = { ...result, measuredAt: new Date().toISOString(), windows: w };
      await db.update(contentIdeas).set({ data: { ...idea.data, paidOutcome } }).where(eq(contentIdeas.id, idea.id));
      n++;
    } catch { /* retry next run */ }
  }
  return n;
}
