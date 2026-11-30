import "server-only";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db, merchantDaily, merchantProducts, type Client } from "./db";
import { getLink, markLinkSync } from "./client-integrations";
import { merchantDailyResults, merchantProductClicks, merchantProductStatus } from "./integrations/google-merchant";

/** Google Merchant Center for a client: Shopping clicks (ads vs free listings) and products with problems. */

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function syncMerchant(c: Client): Promise<string | null> {
  const link = await getLink(c.id, "merchant");
  const account = link?.config.accountId;
  if (!link || !account) return null;
  try {
    const end = new Date(Date.now() - 86400000), start = new Date(end.getTime() - 89 * 86400000), from30 = new Date(end.getTime() - 29 * 86400000);
    const [daily, products, clicks] = await Promise.all([
      merchantDailyResults(account, day(start), day(end)),
      merchantProductStatus(account),
      merchantProductClicks(account, day(from30), day(end)),
    ]);
    for (const d of daily) {
      await db.insert(merchantDaily).values({ clientId: c.id, ...d }).onConflictDoUpdate({ target: [merchantDaily.clientId, merchantDaily.date], set: { clicks: d.clicks, impressions: d.impressions, adClicks: d.adClicks, freeClicks: d.freeClicks, conversions: d.conversions, conversionValue: d.conversionValue } });
    }
    await db.transaction(async (tx) => {
      await tx.delete(merchantProducts).where(eq(merchantProducts.clientId, c.id));
      const rows = products.map((p) => ({ clientId: c.id, ...p, title: p.title?.slice(0, 300) ?? null, clicks30: clicks.get(p.offerId)?.clicks ?? 0, impressions30: clicks.get(p.offerId)?.impressions ?? 0 }));
      for (let i = 0; i < rows.length; i += 300) { const chunk = rows.slice(i, i + 300); if (chunk.length) await tx.insert(merchantProducts).values(chunk).onConflictDoNothing(); }
    });
    await markLinkSync(c.id, "merchant", null);
    const bad = products.filter((p) => p.status === "NOT_ELIGIBLE_OR_DISAPPROVED").length;
    return `${products.length} products${bad ? `, ${bad} not showing` : ""}, ${daily.length} days`;
  } catch (e) {
    await markLinkSync(c.id, "merchant", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

export const STATUS_LABEL: Record<string, string> = { ELIGIBLE: "Showing", ELIGIBLE_LIMITED: "Limited", PENDING: "Pending", NOT_ELIGIBLE_OR_DISAPPROVED: "Not showing" };
/** "image_link_broken" → "Image link broken" */
export const issueLabel = (code: string) => code.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export async function merchantSummary(clientId: string, range: { start: string; end: string }, prev: { start: string; end: string }) {
  const totals = (r: { start: string; end: string }) => db.select({
    clicks: sql<number>`coalesce(sum(${merchantDaily.clicks}),0)::int`, impressions: sql<number>`coalesce(sum(${merchantDaily.impressions}),0)::int`,
    adClicks: sql<number>`coalesce(sum(${merchantDaily.adClicks}),0)::int`, freeClicks: sql<number>`coalesce(sum(${merchantDaily.freeClicks}),0)::int`,
    conversions: sql<number>`coalesce(sum(${merchantDaily.conversions}),0)::float`, conversionValue: sql<number>`coalesce(sum(${merchantDaily.conversionValue}),0)::float`,
  }).from(merchantDaily).where(and(eq(merchantDaily.clientId, clientId), gte(merchantDaily.date, r.start), lte(merchantDaily.date, r.end))).then((x) => x[0]);
  const [cur, old, statuses, problems] = await Promise.all([
    totals(range), totals(prev),
    db.select({ status: merchantProducts.status, n: sql<number>`count(*)::int` }).from(merchantProducts).where(eq(merchantProducts.clientId, clientId)).groupBy(merchantProducts.status),
    db.select().from(merchantProducts).where(and(eq(merchantProducts.clientId, clientId), sql`jsonb_array_length(${merchantProducts.issues}) > 0`)).orderBy(desc(merchantProducts.clicks30), desc(merchantProducts.impressions30)).limit(5000),
  ]);
  // Most common problems first, with how many products each affects
  const counts = new Map<string, { code: string; severity: string; products: number }>();
  for (const p of problems) for (const i of p.issues) {
    const k = i.code, c = counts.get(k) ?? { code: k, severity: i.severity, products: 0 };
    c.products++; if (i.severity === "DISAPPROVED") c.severity = "DISAPPROVED";
    counts.set(k, c);
  }
  const issues = [...counts.values()].sort((a, b) => Number(b.severity === "DISAPPROVED") - Number(a.severity === "DISAPPROVED") || b.products - a.products);
  return { cur, old, statuses: Object.fromEntries(statuses.map((s) => [s.status ?? "UNKNOWN", s.n])) as Record<string, number>, issues, problemProducts: problems.slice(0, 15) };
}
