/**
 * Orders & profit for online stores. Pure: no server imports, so scripts/test-store-profit.mjs can import it.
 * An order is worth nothing until it is delivered, so profit counts delivered orders, charges returned ones for
 * courier costs, and leaves orders still on the way out (shown separately).
 */
import { channelOf, sameCampaign, CHANNEL_LABEL, type Channel } from "./crm-attribution-math";

export type Outcome = "delivered" | "shipped" | "open" | "returned" | "cancelled";
export type Payment = "cod" | "prepaid";
/** One order line. `key` is the variant id (or the title when the product was deleted). `cost` is the store's own cost per unit, null when not filled in. */
export type OrderItem = { key: string; title: string; qty: number; sales: number; cost: number | null };
export type StoreOrderFacts = {
  externalId: string; createdAt: Date; day: string; payment: Payment; outcome: Outcome;
  /** What the customer was charged, before refunds. */
  total: number;
  /** What is left after refunds and removed items. */
  net: number;
  channel: string; campaign: string | null;
  /** Ad, ad set or campaign ids found in the order's tracking. */
  adRefs: string[];
  items: OrderItem[];
};

/** Shipped and paid orders with no delivery news count as delivered after this many days. */
export const ASSUME_DELIVERED_DAYS = 21;
export const ageInDays = (created: Date, now: Date) => (now.getTime() - created.getTime()) / 86400000;

// ─── Tracking ───────────────────────────────────────────
export type Tracking = { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null; id: string | null; google: boolean; meta: boolean; referrerHost: string | null };
/** Some checkouts store tags still URL-encoded ("DBS+-+Soap+-+Oct+06"). */
export function cleanTag(v: unknown): string | null {
  let s = String(v ?? "").trim();
  if (!s || /^(null|undefined|\(none\)|\(not set\))$/i.test(s)) return null;
  if (!/\s/.test(s)) s = s.replace(/\+/g, " ");
  if (/%[0-9a-f]{2}/i.test(s)) { try { s = decodeURIComponent(s); } catch { /* keep as is */ } }
  return s.replace(/\s+/g, " ").trim().slice(0, 300) || null;
}
/** Reads only marketing tags from an order's free-form fields. Everything else there (it can hold phone numbers) is ignored. */
export function trackingFrom(fields: { key: string; value: unknown }[], fallback: Partial<Tracking> = {}): Tracking {
  const m = new Map(fields.map((f) => [f.key.trim().toLowerCase().replace(/^_wc_order_attribution_/, ""), f.value]));
  const tag = (k: string) => cleanTag(m.get(k));
  return {
    source: tag("utm_source") ?? fallback.source ?? null, medium: tag("utm_medium") ?? fallback.medium ?? null, campaign: tag("utm_campaign") ?? fallback.campaign ?? null,
    content: tag("utm_content") ?? fallback.content ?? null, term: tag("utm_term") ?? fallback.term ?? null, id: tag("utm_id") ?? fallback.id ?? null,
    google: Boolean(tag("gclid") || tag("gbraid") || tag("wbraid")), meta: Boolean(tag("fbclid")), referrerHost: fallback.referrerHost ?? hostOf(m.get("referrer")),
  };
}
export function hostOf(url: unknown): string | null { try { return new URL(String(url)).hostname.replace(/^www\./, "") || null; } catch { return null; } }
export function attribution(t: Tracking): { channel: Channel; campaign: string | null; adRefs: string[] } {
  // WooCommerce writes "(direct)" / "typein" when there was no campaign.
  const source = t.source && /^\(?direct\)?$/i.test(t.source) ? null : t.source, medium = t.medium && /^\(?(none|typein)\)?$/i.test(t.medium) ? null : t.medium;
  const channel = channelOf({ source: "website", utm: { ...t, source, medium }, clicks: { google: t.google, meta: t.meta, microsoft: false, whatsappAd: false }, referrerHost: t.referrerHost });
  const adRefs = [...new Set([t.id, t.campaign, t.term, t.content].filter((x): x is string => !!x && /^\d{6,25}$/.test(x)))];
  return { channel, campaign: t.campaign, adRefs };
}

// ─── What happened to an order ──────────────────────────
const SHIPPED_STATUS = new Set(["SUCCESS", "OPEN", "PENDING"]);
/** Exact courier tags only: apps also add tags like "HIGH RTO Risk" to orders that are fine. */
const RTO_TAG = /^(rto|rto[ _-]?(delivered|initiated|in[ _-]?transit|received|complete[d]?|return(ed)?)|returned to origin)$/i;

export function shopifyOutcome(o: { cancelled: boolean; financial: string; returnStatus: string; tags: string[]; total: number; net: number; refunded: number; fulfillments: { status: string; displayStatus: string | null }[]; cod: boolean; ageDays: number }): Outcome {
  const sent = o.fulfillments.filter((f) => SHIPPED_STATUS.has(f.status) && !["CANCELED", "LABEL_VOIDED"].includes(f.displayStatus ?? ""));
  const has = (...s: string[]) => sent.some((f) => s.includes(f.displayStatus ?? ""));
  const back: Outcome = sent.length ? "returned" : "cancelled";
  if (o.cancelled || ["VOIDED", "REFUNDED", "EXPIRED"].includes(o.financial)) return back;
  if (o.total > 0 && o.net <= 0) return back;
  if (o.tags.some((t) => RTO_TAG.test(t.trim()))) return "returned";
  if (["RETURNED", "INSPECTION_COMPLETE"].includes(o.returnStatus) && o.refunded === 0) return "returned";
  if (has("DELIVERED", "PICKED_UP")) return "delivered";
  if (has("NOT_DELIVERED", "FAILURE")) return "returned";
  if (!sent.length) return "open";
  const paid = ["PAID", "PARTIALLY_REFUNDED"].includes(o.financial);
  // Cash on delivery marked paid means the courier collected it; an old paid order with no tracking news has almost surely arrived.
  if (paid && (o.cod || o.ageDays >= ASSUME_DELIVERED_DAYS)) return "delivered";
  return "shipped";
}

/** null = not a real order yet (unpaid checkout, failed payment, draft). Courier plugins add their own statuses, so names are matched too. */
export function wooOutcome(status: string, total: number, net: number): Outcome | null {
  const s = status.toLowerCase().replace(/^wc-/, "");
  if (["pending", "failed", "checkout-draft", "auto-draft", "trash", "draft"].includes(s)) return null;
  if (/(^|-)rto(-|$)|return|undelivered/.test(s) || s === "refunded") return "returned";
  if (/cancel/.test(s)) return "cancelled";
  if (s === "completed" || s === "delivered" || /-delivered$/.test(s)) return total > 0 && net <= 0 ? "returned" : "delivered";
  if (/ship|transit|dispatch|out-for/.test(s)) return "shipped";
  return "open";
}
export const isCod = (names: string[]) => names.some((x) => /\bcod\b|cash[ _-]?on[ _-]?delivery/i.test(x));

// ─── Costs ──────────────────────────────────────────────
export type ProfitCosts = {
  /** Team has filled the form in at least once. */
  saved: boolean;
  /** Cost per unit the team typed, by item key. Wins over the store's own cost. */
  products: Record<string, number>;
  /** Used when a product has no cost: % of its selling price. 0 = not used. */
  productPct: number;
  shipping: number; returnShipping: number; packaging: number; codFee: number; gatewayPct: number; gstPct: number;
};
export const NO_COSTS: ProfitCosts = { saved: false, products: {}, productPct: 0, shipping: 0, returnShipping: 0, packaging: 0, codFee: 0, gatewayPct: 0, gstPct: 0 };
const clamp = (v: unknown, max: number) => { const x = Number(v); return Number.isFinite(x) ? Math.min(max, Math.max(0, x)) : 0; };
export function parseCosts(raw: string | null | undefined): ProfitCosts {
  let v: Partial<ProfitCosts> = {};
  try { const p = raw ? JSON.parse(raw) : {}; if (p && typeof p === "object" && !Array.isArray(p)) v = p; } catch { /* use defaults */ }
  const products = Object.fromEntries(Object.entries(v.products && typeof v.products === "object" ? v.products : {}).filter(([k, c]) => k && Number(c) > 0).map(([k, c]) => [k, clamp(c, 1e7)]));
  return { saved: v.saved === true, products, productPct: clamp(v.productPct, 100), shipping: clamp(v.shipping, 1e5), returnShipping: clamp(v.returnShipping, 1e5), packaging: clamp(v.packaging, 1e5), codFee: clamp(v.codFee, 1e5), gatewayPct: clamp(v.gatewayPct, 20), gstPct: clamp(v.gstPct, 50) };
}
/** Cost of one unit; null when nobody has told us. A store cost of 0 means "not filled in", never "free". */
export function unitCost(i: OrderItem, c: ProfitCosts): number | null {
  if (c.products[i.key] > 0) return c.products[i.key];
  if (i.cost && i.cost > 0) return i.cost;
  return c.productPct > 0 ? (i.qty ? i.sales / i.qty : 0) * (c.productPct / 100) : null;
}

export type OrderMoney = { sales: number; gst: number; product: number; courier: number; fees: number; contribution: number; missingUnits: number };
/** What one finished order leaves before ads. Returned goods are taken as resaleable, so only courier, packing and fees are lost. */
export function orderMoney(o: StoreOrderFacts, c: ProfitCosts): OrderMoney {
  const z: OrderMoney = { sales: 0, gst: 0, product: 0, courier: 0, fees: 0, contribution: 0, missingUnits: 0 };
  const gateway = o.payment === "prepaid" ? o.total * (c.gatewayPct / 100) : 0;
  if (o.outcome === "delivered") {
    z.sales = o.net; z.gst = o.net - o.net / (1 + c.gstPct / 100);
    for (const i of o.items) { const u = unitCost(i, c); if (u === null) z.missingUnits += i.qty; else z.product += u * i.qty; }
    z.courier = c.shipping + c.packaging; z.fees = gateway + (o.payment === "cod" ? c.codFee : 0);
  } else if (o.outcome === "returned") { z.courier = c.shipping + c.returnShipping + c.packaging; z.fees = gateway; }
  z.contribution = z.sales - z.gst - z.product - z.courier - z.fees;
  return z;
}

// ─── Totals ─────────────────────────────────────────────
export type ProfitTotals = OrderMoney & {
  orders: number; placedValue: number; delivered: number; returned: number; cancelled: number; pending: number; pendingValue: number;
  /** Returned ÷ (delivered + returned). null under 5 finished orders. */
  returnRate: number | null;
};
export function totals(orders: StoreOrderFacts[], c: ProfitCosts): ProfitTotals {
  const t: ProfitTotals = { orders: 0, placedValue: 0, delivered: 0, returned: 0, cancelled: 0, pending: 0, pendingValue: 0, returnRate: null, sales: 0, gst: 0, product: 0, courier: 0, fees: 0, contribution: 0, missingUnits: 0 };
  for (const o of orders) {
    t.orders++; t.placedValue += o.total;
    if (o.outcome === "delivered") t.delivered++; else if (o.outcome === "returned") t.returned++; else if (o.outcome === "cancelled") t.cancelled++; else { t.pending++; t.pendingValue += o.net; }
    const m = orderMoney(o, c);
    for (const k of ["sales", "gst", "product", "courier", "fees", "contribution", "missingUnits"] as const) t[k] += m[k];
  }
  const sent = t.delivered + t.returned;
  t.returnRate = sent >= 5 ? t.returned / sent : null;
  return t;
}

/** Profit can only be shown once the costs are known: the form is saved and every unit sold has a cost. */
export const costsReady = (t: Pick<ProfitTotals, "missingUnits">, c: ProfitCosts) => c.saved && t.missingUnits === 0;
/** The most ads can cost per order placed before money is lost, from orders whose result is known. */
export function breakEvenPerOrder(t: ProfitTotals): number | null {
  const done = t.orders - t.pending;
  return done >= 10 ? t.contribution / done : null;
}

export type AdCampaign = { platform: string; campaignId: string; name: string; spend: number; purchases: number; purchaseRevenue: number };
export type CampaignProfit = ProfitTotals & { key: string; label: string; platform: string | null; spend: number | null; claimed: number | null; claimedValue: number | null; profit: number };
const PLATFORM: Partial<Record<string, string>> = { meta_ads: "meta", google_ads: "google_ads" };

/** Orders joined to ad campaigns: by ad / ad set / campaign id first, then by campaign name. Everything else is grouped by channel. */
export function byCampaignProfit(orders: StoreOrderFacts[], campaigns: AdCampaign[], refs: Record<string, string>, c: ProfitCosts): CampaignProfit[] {
  const groups = new Map<string, StoreOrderFacts[]>();
  const known = new Map(campaigns.map((x) => [x.campaignId, x]));
  for (const o of orders) {
    const ids = o.adRefs.map((r) => refs[r] ?? r);
    const hit = ids.map((id) => known.get(id)).find(Boolean)
      ?? (o.campaign && PLATFORM[o.channel] ? campaigns.find((x) => x.platform === PLATFORM[o.channel] && sameCampaign(x.name, o.campaign!)) : undefined);
    const key = hit ? `c:${hit.platform}:${hit.campaignId}` : `h:${o.channel}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(o);
  }
  const rows: CampaignProfit[] = [];
  for (const x of campaigns) {
    const key = `c:${x.platform}:${x.campaignId}`, list = groups.get(key) ?? [];
    if (!list.length && !x.spend) continue;
    const t = totals(list, c);
    rows.push({ ...t, key, label: x.name, platform: x.platform, spend: x.spend, claimed: x.purchases, claimedValue: x.purchaseRevenue, profit: t.contribution - x.spend });
  }
  for (const [key, list] of groups) {
    if (!key.startsWith("h:")) continue;
    const ch = key.slice(2), t = totals(list, c), label = CHANNEL_LABEL[ch as Channel] ?? ch;
    rows.push({ ...t, key, label: PLATFORM[ch] ? `${label} (campaign not found)` : ch === "direct" ? "No tracking (direct)" : label, platform: null, spend: null, claimed: null, claimedValue: null, profit: t.contribution });
  }
  return rows.sort((a, b) => (b.spend ?? -1) - (a.spend ?? -1) || b.orders - a.orders);
}

export type ProductProfit = { key: string; title: string; units: number; sales: number; returnedUnits: number; cost: number | null; from: "team" | "store" | "pct" | null };
/** Products sold, most units first, with the cost used for each. */
export function byProduct(orders: StoreOrderFacts[], c: ProfitCosts): ProductProfit[] {
  const m = new Map<string, ProductProfit & { last: OrderItem }>();
  for (const o of orders) for (const i of o.items) {
    const p = m.get(i.key) ?? { key: i.key, title: i.title, units: 0, sales: 0, returnedUnits: 0, cost: null, from: null, last: i };
    if (o.outcome === "returned") p.returnedUnits += i.qty;
    else if (o.outcome !== "cancelled") { p.units += i.qty; p.sales += i.sales; }
    if (i.cost && i.cost > 0) p.last = i;
    m.set(i.key, p);
  }
  return [...m.values()].map(({ last, ...p }) => ({ ...p, cost: c.products[p.key] || (last.cost && last.cost > 0 ? last.cost : null) || (c.productPct && p.units ? (p.sales / p.units) * (c.productPct / 100) : null), from: c.products[p.key] ? "team" as const : last.cost && last.cost > 0 ? "store" as const : c.productPct ? "pct" as const : null }))
    .sort((a, b) => b.units - a.units || b.returnedUnits - a.returnedUnits);
}
