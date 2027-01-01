import "server-only";
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { db, storeOrders, siteConnections, type Client } from "./db";
import { getSetting, setSetting } from "./settings";
import { historyKey, parseHistory } from "./data-history";
import { getConnections, publicView, shopifyFor, wordpressFor } from "./site-connections";
import { metaCampaignOfAds } from "./integrations/meta";
import { campaignsForRange } from "./range-details";
import { totalsFor } from "./metrics";
import { daysAgo, shift, type Range } from "./dates";
import { blank } from "./report-data-rules";
import { breakEvenPerOrder, byCampaignProfit, byProduct, costsReady, parseCosts, totals, type ProfitCosts, type StoreOrderFacts } from "./store-profit-math";

/** Shopify only shows apps the last 60 days of orders. Older orders already saved here stay. */
const WINDOW_DAYS = 59;
const costsKey = (clientId: string) => `profit_costs:${clientId}`, refsKey = (clientId: string) => `ad_campaign_map:${clientId}`;
export const getProfitCosts = async (clientId: string) => parseCosts(await getSetting(costsKey(clientId)));
export const saveProfitCosts = (clientId: string, c: ProfitCosts) => setSetting(costsKey(clientId), JSON.stringify(c));

const parseRefs = (raw: string | null): Record<string, string> => { try { const v = JSON.parse(raw ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };

/** The store whose orders are synced for a client, or null. */
export async function storeOf(clientId: string) {
  const list = (await getConnections(clientId)).filter((c) => c.syncOrders);
  const shop = list.find((c) => c.provider === "shopify"), woo = list.find((c) => c.provider === "wordpress" && publicView(c).data.woocommerce);
  return shop ? { source: "shopify" as const, conn: shop } : woo ? { source: "woocommerce" as const, conn: woo } : null;
}
/** Clients with a store connected, for the menu. */
export async function storeClientIds() {
  const rows = await db.select({ id: siteConnections.clientId, provider: siteConnections.provider, data: siteConnections.data }).from(siteConnections).where(eq(siteConnections.syncOrders, true));
  return new Set(rows.filter((r) => r.provider === "shopify" || (r.data as { woocommerce?: boolean }).woocommerce).map((r) => r.id));
}

/** Reloads the last 60 days of orders with what happened to each. Returns null when the client has no store. */
export async function syncOrderFacts(c: Client): Promise<string | null> {
  const store = await storeOf(c.id);
  if (!store) return null;
  const since = daysAgo(WINDOW_DAYS);
  const { orders, limited } = store.source === "shopify"
    ? await shopifyFor(store.conn).orderFacts(since, publicView(store.conn).data.timezone || "Asia/Kolkata")
    : { orders: await wordpressFor(store.conn).orderFacts(since), limited: false };
  const rows = orders.map((o) => ({ clientId: c.id, source: store.source, ...o }));
  await db.transaction(async (tx) => {
    // Replace the whole window, so orders deleted in the store or since returned are right here too.
    await tx.delete(storeOrders).where(and(eq(storeOrders.clientId, c.id), eq(storeOrders.source, store.source), gte(storeOrders.day, since)));
    for (let i = 0; i < rows.length; i += 200) await tx.insert(storeOrders).values(rows.slice(i, i + 200)).onConflictDoNothing();
  });
  const mapped = await saveCampaignRefs(c, orders).catch(() => false);
  const returned = orders.filter((o) => o.outcome === "returned").length;
  return `${orders.length} orders, ${returned} returned${limited ? " (product costs not readable with this app's access)" : ""}${mapped ? "" : " (ad campaigns not matched by id)"}`;
}

/** Remembers which campaign each ad or ad set id on an order belongs to. False when Meta couldn't be asked. */
async function saveCampaignRefs(c: Client, orders: StoreOrderFacts[]) {
  if (!c.metaAdAccountId) return true;
  const old = parseRefs(await getSetting(refsKey(c.id)));
  const wanted = [...new Set(orders.flatMap((o) => o.adRefs))].filter((id) => !old[id]);
  if (!wanted.length) return true;
  const all = await metaCampaignOfAds(c.metaAdAccountId);
  await setSetting(refsKey(c.id), JSON.stringify({ ...old, ...Object.fromEntries(wanted.filter((id) => all[id]).map((id) => [id, all[id]])) }));
  return true;
}

async function ordersIn(clientId: string, range: Range): Promise<StoreOrderFacts[]> {
  return db.select().from(storeOrders).where(and(eq(storeOrders.clientId, clientId), gte(storeOrders.day, range.start), lte(storeOrders.day, range.end))).orderBy(asc(storeOrders.createdAt));
}

/** The days orders were read for: every read loads the window again and older orders stay. Outside them orders are missing, so none there is not a real 0. Null before the first read. */
export async function orderDays(clientId: string): Promise<{ from: string; to: string } | null> {
  const [[stored], history] = await Promise.all([
    db.select({ first: sql<string | null>`min(${storeOrders.day})`, last: sql<string | null>`max(${storeOrders.day})` }).from(storeOrders).where(eq(storeOrders.clientId, clientId)),
    getSetting(historyKey(clientId, "store_orders")).then(parseHistory),
  ]);
  const at = history.lastSuccess?.slice(0, 10), first = stored?.first ?? null, last = stored?.last ?? null;
  // Orders from before reads were written down: nothing says when the last one was.
  if (!at) return first ? { from: first, to: daysAgo(0) } : null;
  const back = shift(at, -WINDOW_DAYS);
  return { from: first && first < back ? first : back, to: last && last > at ? last : at };
}

/** Everything the Orders & profit page shows for one client and date range. */
export async function profitFor(c: Client, range: Range) {
  const [orders, costs, refs, ads, live, [first]] = await Promise.all([
    ordersIn(c.id, range), getProfitCosts(c.id), getSetting(refsKey(c.id)).then(parseRefs), totalsFor(c.id, ["meta", "google_ads"], range), campaignsForRange(c, range),
    db.select({ day: sql<string | null>`min(${storeOrders.day})` }).from(storeOrders).where(eq(storeOrders.clientId, c.id)),
  ]);
  const total = totals(orders, costs);
  return {
    total, costs, spend: ads.spend, /** Whether the ad accounts sent data for these dates: without it the spend is unknown, not 0. */ adsKnown: !blank(ads), claimed: ads.purchases, ready: costsReady(total, costs), breakEven: breakEvenPerOrder(total),
    cod: totals(orders.filter((o) => o.payment === "cod"), costs), prepaid: totals(orders.filter((o) => o.payment === "prepaid"), costs),
    campaigns: byCampaignProfit(orders, live.rows, refs, costs), products: byProduct(orders, costs), errors: live.errors, firstDay: first?.day ?? null,
  };
}
/** The headline numbers only, for the comparison period (no ad platform calls). */
export async function profitTotals(c: Client, range: Range) {
  const [orders, costs, ads] = await Promise.all([ordersIn(c.id, range), getProfitCosts(c.id), totalsFor(c.id, ["meta", "google_ads"], range)]);
  const total = totals(orders, costs);
  return { total, spend: ads.spend, adsKnown: !blank(ads), ready: costsReady(total, costs) };
}
