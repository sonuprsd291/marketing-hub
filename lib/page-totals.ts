import "server-only";
/** The one place a page's clicks and impressions are read from: Google's own total per page, never its searches added up. */
import { and, eq, gte, ilike, inArray, lte, ne, sql } from "drizzle-orm";
import { db, gscFactDays, gscFacts, gscPageDays } from "./db";
import { noSection } from "./gsc-sync-math";
import { wholePage } from "./gsc-page-sql";

export type PageTotal = { page: string; clicks: number; impressions: number; positionSum: number };
/** exact = Google's page totals were stored for every loaded day. Not yet: the listed searches added up, which is too low. `days` = loaded days in the range. */
export async function pageTotalsFor(clientId: string, w: { start: string; end: string }, o: { pages?: string[]; contains?: string } = {}): Promise<{ rows: PageTotal[]; exact: boolean; days: number; last: string | null }> {
  const [d] = await db.select({ n: sql<number>`count(*)::int`, without: sql<number>`(count(*) filter (where not ${gscFactDays.pageTotals}))::int`, last: sql<string | null>`max(${gscFactDays.date})::text` }).from(gscFactDays).where(and(eq(gscFactDays.clientId, clientId), gte(gscFactDays.date, w.start), lte(gscFactDays.date, w.end)));
  const days = d?.n ?? 0, exact = days > 0 && !d.without, last = d?.last ?? null;
  if (!days || o.pages?.length === 0) return { rows: [], exact, days, last };
  const t = exact ? gscPageDays : gscFacts;
  const rows = await db.select({ page: wholePage(t.page), clicks: sql<number>`sum(${t.clicks})::int`, impressions: sql<number>`sum(${t.impressions})::int`, positionSum: sql<number>`sum(${t.positionSum})::float` }).from(t)
    .where(and(eq(t.clientId, clientId), gte(t.date, w.start), lte(t.date, w.end), ne(t.page, ""), o.pages ? inArray(wholePage(t.page), [...new Set(o.pages.map(noSection))]) : undefined, o.contains ? ilike(t.page, `%${o.contains.replace(/[\\%_]/g, (m) => `\\${m}`)}%`) : undefined)).groupBy(wholePage(t.page));
  return { rows, exact, days, last };
}
