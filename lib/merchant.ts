import "server-only";
import { and, eq, gte, lte, max, min, sql } from "drizzle-orm";
import { db, merchantDaily, merchantProducts, type Client, type ClientIntegration } from "./db";
import { getLink, markLinkSync } from "./client-integrations";
import { merchantDailyResults, merchantProductClicks, merchantProductStatus } from "./integrations/google-merchant";
import { viewsPerProduct } from "./merchant-views-rules";
import { BACK_DAYS, linkDays, linkStart } from "./read-days-rules";

/** Google Merchant Center for a client: Shopping clicks (ads vs free listings) and products with problems. */

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The first and last day stored for this account, from when it was linked before. */
async function storedDays(clientId: string, accountId: string) {
  const [{ from, to }] = await db.select({ from: min(merchantDaily.date), to: max(merchantDaily.date) }).from(merchantDaily).where(and(eq(merchantDaily.clientId, clientId), eq(merchantDaily.accountId, accountId)));
  return from && to ? { from, to } : null;
}

export async function syncMerchant(c: Client): Promise<string | null> {
  const link = await getLink(c.id, "merchant");
  const account = link?.config.accountId;
  if (!link || !account) return null;
  try {
    const end = new Date(Date.now() - 86400000), start = new Date(Date.now() - BACK_DAYS * 86400000), from30 = new Date(end.getTime() - 29 * 86400000);
    const [daily, products, clicks] = await Promise.all([
      merchantDailyResults(account, day(start), day(end)),
      merchantProductStatus(account),
      merchantProductClicks(account, day(from30), day(end)),
    ]);
    const had = linkDays(link) ?? await storedDays(c.id, account);
    // The account can have views in these days while the report per product names none for them.
    const seen = daily.some((d) => d.date >= day(from30) && (d.clicks > 0 || d.impressions > 0)), views = viewsPerProduct(products.map((p) => p.offerId), clicks, seen);
    for (const d of daily) {
      await db.insert(merchantDaily).values({ clientId: c.id, accountId: account, ...d }).onConflictDoUpdate({ target: [merchantDaily.clientId, merchantDaily.accountId, merchantDaily.date], set: { clicks: d.clicks, impressions: d.impressions, adClicks: d.adClicks, freeClicks: d.freeClicks, conversions: d.conversions, conversionValue: d.conversionValue } });
    }
    await db.transaction(async (tx) => {
      await tx.delete(merchantProducts).where(and(eq(merchantProducts.clientId, c.id), eq(merchantProducts.accountId, account)));
      const rows = products.map((p) => ({ clientId: c.id, accountId: account, ...p, title: p.title?.slice(0, 300) ?? null, clicks30: views.get(p.offerId)?.clicks ?? null, impressions30: views.get(p.offerId)?.impressions ?? null }));
      for (let i = 0; i < rows.length; i += 300) { const chunk = rows.slice(i, i + 300); if (chunk.length) await tx.insert(merchantProducts).values(chunk).onConflictDoNothing(); }
    });
    await markLinkSync(c.id, "merchant", null, link, linkStart(had));
    const bad = products.filter((p) => p.status === "NOT_ELIGIBLE_OR_DISAPPROVED").length;
    return `${products.length} products${bad ? `, ${bad} not showing` : ""}, ${daily.length} days`;
  } catch (e) {
    await markLinkSync(c.id, "merchant", e instanceof Error ? e.message : String(e), link);
    throw e;
  }
}

export const STATUS_LABEL: Record<string, string> = { ELIGIBLE: "Showing", ELIGIBLE_LIMITED: "Limited", PENDING: "Pending", NOT_ELIGIBLE_OR_DISAPPROVED: "Not showing" };
/** "image_link_broken" → "Image link broken" */
export const issueLabel = (code: string) => code.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** What the linked account sent on the days it was read for (linkDays), so nothing before its first good read. */
export async function merchantSummary(link: ClientIntegration, range: { start: string; end: string }, prev: { start: string; end: string }) {
  const read = linkDays(link), own = (t: typeof merchantDaily | typeof merchantProducts) => and(eq(t.clientId, link.clientId), eq(t.accountId, link.config.accountId), read ? undefined : sql`false`);
  const totals = (r: { start: string; end: string }) => db.select({
    clicks: sql<number>`coalesce(sum(${merchantDaily.clicks}),0)::int`, impressions: sql<number>`coalesce(sum(${merchantDaily.impressions}),0)::int`,
    adClicks: sql<number>`coalesce(sum(${merchantDaily.adClicks}),0)::int`, freeClicks: sql<number>`coalesce(sum(${merchantDaily.freeClicks}),0)::int`,
    conversions: sql<number>`coalesce(sum(${merchantDaily.conversions}),0)::float`, conversionValue: sql<number>`coalesce(sum(${merchantDaily.conversionValue}),0)::float`,
  }).from(merchantDaily).where(and(own(merchantDaily), gte(merchantDaily.date, r.start), lte(merchantDaily.date, r.end), read ? gte(merchantDaily.date, read.from) : undefined)).then((x) => x[0]);
  const [cur, old, statuses, problems] = await Promise.all([
    totals(range), totals(prev),
    db.select({ status: merchantProducts.status, n: sql<number>`count(*)::int` }).from(merchantProducts).where(own(merchantProducts)).groupBy(merchantProducts.status),
    db.select().from(merchantProducts).where(and(own(merchantProducts), sql`jsonb_array_length(${merchantProducts.issues}) > 0`)).orderBy(sql`${merchantProducts.clicks30} desc nulls last`, sql`${merchantProducts.impressions30} desc nulls last`).limit(5000),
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
