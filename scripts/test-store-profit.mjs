import test from "node:test";
import assert from "node:assert/strict";
import { attribution, breakEvenPerOrder, byCampaignProfit, byProduct, cleanTag, costsReady, isCod, NO_COSTS, orderMoney, parseCosts, shopifyOutcome, totals, trackingFrom, wooOutcome } from "../lib/store-profit-math.ts";

const shop = (o = {}) => shopifyOutcome({ cancelled: false, financial: "PENDING", returnStatus: "NO_RETURN", tags: [], total: 328, net: 328, refunded: 0, fulfillments: [], cod: true, ageDays: 5, ...o });
const sent = (displayStatus, status = "SUCCESS") => [{ status, displayStatus }];

test("Shopify orders: what really happened", () => {
  assert.equal(shop(), "open");
  assert.equal(shop({ fulfillments: sent("DELIVERED") }), "delivered", "COD stays 'payment pending' after delivery");
  assert.equal(shop({ fulfillments: sent("FULFILLED") }), "shipped");
  assert.equal(shop({ cancelled: true, financial: "VOIDED", net: 0, fulfillments: sent("FULFILLED") }), "returned", "shipped then cancelled is a courier return");
  assert.equal(shop({ cancelled: true, financial: "VOIDED", net: 0 }), "cancelled", "cancelled before shipping costs nothing");
  assert.equal(shop({ financial: "REFUNDED", net: 0, refunded: 328, cod: false, fulfillments: sent("DELIVERED") }), "returned");
  assert.equal(shop({ financial: "PARTIALLY_REFUNDED", net: 200, refunded: 128, cod: false, fulfillments: sent("DELIVERED"), returnStatus: "RETURNED" }), "delivered", "a part refund keeps the rest of the sale");
  assert.equal(shop({ fulfillments: sent("NOT_DELIVERED") }), "returned");
  assert.equal(shop({ fulfillments: sent("CANCELED", "CANCELLED") }), "open");
});
test("risk tags are not returns", () => {
  assert.equal(shop({ tags: ["HIGH RTO Risk", "COD"], fulfillments: sent("DELIVERED") }), "delivered");
  assert.equal(shop({ tags: ["RTO Delivered"], fulfillments: sent("FULFILLED") }), "returned");
});
test("paid orders without tracking news count as delivered only when old, or when COD cash came in", () => {
  const f = sent("MARKED_AS_FULFILLED");
  assert.equal(shop({ financial: "PAID", cod: false, fulfillments: f, ageDays: 6 }), "shipped");
  assert.equal(shop({ financial: "PAID", cod: false, fulfillments: f, ageDays: 22 }), "delivered");
  assert.equal(shop({ financial: "PAID", cod: true, fulfillments: f, ageDays: 6 }), "delivered");
  assert.equal(shop({ financial: "PENDING", cod: true, fulfillments: f, ageDays: 50 }), "shipped", "unpaid COD is never assumed delivered");
});
test("WooCommerce statuses, including courier plugins'", () => {
  for (const [s, want] of Object.entries({ completed: "delivered", processing: "open", "on-hold": "open", cancelled: "cancelled", refunded: "returned", "rto-delivered": "returned", "wc-shipped": "shipped", "out-for-delivery": "shipped", pending: null, failed: null, "checkout-draft": null })) assert.equal(wooOutcome(s, 100, 100), want, s);
  assert.equal(wooOutcome("completed", 100, 0), "returned");
});
test("COD by gateway name", () => {
  assert.ok(isCod(["Cash on Delivery (COD)"]) && isCod(["cod"]) && !isCod(["Razorpay"]) && !isCod(["Codex Pay"]));
});

test("tracking: reads marketing tags only, decodes them, finds ad ids", () => {
  assert.equal(cleanTag("DBS+-+Soap+-+Oct+06"), "DBS - Soap - Oct 06");
  assert.equal(cleanTag("A + B"), "A + B");
  assert.equal(cleanTag("100%"), "100%");
  const t = trackingFrom([{ key: "utm_source", value: "meta" }, { key: "utm_medium", value: "paid" }, { key: "utm_campaign", value: "Soap" }, { key: "utm_term", value: "120252599262300351" }, { key: "phone", value: "9876543210" }, { key: "fbclid", value: "x" }]);
  assert.ok(!JSON.stringify(t).includes("9876543210"));
  assert.deepEqual(attribution(t), { channel: "meta_ads", campaign: "Soap", adRefs: ["120252599262300351"] });
  assert.equal(attribution(trackingFrom([])).channel, "direct");
  assert.equal(attribution(trackingFrom([{ key: "gclid", value: "abc" }])).channel, "google_ads");
  assert.equal(attribution(trackingFrom([{ key: "_wc_order_attribution_utm_source", value: "(direct)" }])).channel, "direct");
  assert.equal(attribution(trackingFrom([{ key: "_wc_order_attribution_utm_source", value: "google" }, { key: "_wc_order_attribution_utm_medium", value: "organic" }])).channel, "seo");
});

const costs = parseCosts(JSON.stringify({ saved: true, products: { a: 50 }, shipping: 60, returnShipping: 40, packaging: 10, codFee: 20, gatewayPct: 2 }));
const order = (o = {}) => ({ externalId: "1", createdAt: new Date(0), day: "2026-12-01", payment: "cod", outcome: "delivered", total: 300, net: 300, channel: "meta_ads", campaign: null, adRefs: [], items: [{ key: "a", title: "Soap", qty: 2, sales: 300, cost: null }], ...o });

test("money left by one order", () => {
  assert.equal(orderMoney(order(), costs).contribution, 300 - 100 - 70 - 20);
  assert.equal(orderMoney(order({ payment: "prepaid" }), costs).contribution, 300 - 100 - 70 - 6);
  assert.equal(orderMoney(order({ outcome: "returned", net: 0 }), costs).contribution, -110, "both courier trips and packing are lost");
  for (const outcome of ["cancelled", "open", "shipped"]) assert.equal(orderMoney(order({ outcome }), costs).contribution, 0);
  assert.ok(Math.abs(orderMoney(order({ total: 118, net: 118 }), { ...costs, gstPct: 18 }).gst - 18) < 1e-9);
});
test("a store cost of 0 means not filled in, and blocks the profit figure", () => {
  const o = [order({ items: [{ key: "b", title: "B", qty: 3, sales: 300, cost: 0 }] })], t = totals(o, costs);
  assert.equal(t.missingUnits, 3);
  assert.equal(costsReady(t, costs), false);
  assert.equal(costsReady(totals(o, { ...costs, productPct: 30 }), { ...costs, productPct: 30 }), true);
  assert.equal(costsReady(totals([order()], costs), { ...costs, saved: false }), false);
  assert.equal(byProduct(o, costs)[0].from, null);
});
test("costs are cleaned when read", () => {
  assert.deepEqual(parseCosts("not json"), NO_COSTS);
  const c = parseCosts(JSON.stringify({ saved: true, products: { a: "", b: "-4", c: "12.5" }, shipping: "abc", gstPct: 900 }));
  assert.deepEqual(c.products, { c: 12.5 });
  assert.equal(c.shipping, 0); assert.equal(c.gstPct, 50);
});

test("totals: return rate ignores orders on the way, break-even needs enough finished orders", () => {
  const list = [...Array(8).fill(order()), ...Array(2).fill(order({ outcome: "returned", net: 0 })), order({ outcome: "shipped" })];
  const t = totals(list, costs);
  assert.equal(t.returnRate, 0.2); assert.equal(t.pending, 1); assert.equal(t.sales, 2400);
  assert.equal(breakEvenPerOrder(t), (8 * 110 - 220) / 10);
  assert.equal(breakEvenPerOrder(totals(list.slice(0, 3), costs)), null);
});

test("campaign profit: ad set id beats a changed name; the rest stays visible; no order counted twice", () => {
  const ads = [{ platform: "meta", campaignId: "900", name: "Soap - Oct", spend: 500, purchases: 4, purchaseRevenue: 1200 }, { platform: "google_ads", campaignId: "77", name: "Search", spend: 100, purchases: 0, purchaseRevenue: 0 }, { platform: "meta", campaignId: "901", name: "Idle", spend: 0, purchases: 0, purchaseRevenue: 0 }];
  const list = [order({ campaign: "Old name", adRefs: ["120252599262300351"] }), order({ campaign: " soap - oct " }), order({ channel: "google_ads", campaign: "SEARCH" }), order({ campaign: "Unknown" }), order({ channel: "direct" }), order({ channel: "email", campaign: "Search" })];
  const rows = byCampaignProfit(list, ads, { "120252599262300351": "900" }, costs);
  assert.equal(rows.find((r) => r.key === "c:meta:900").orders, 2);
  assert.equal(rows.find((r) => r.key === "c:meta:900").profit, 220 - 500);
  assert.equal(rows.find((r) => r.key === "c:google_ads:77").orders, 1);
  assert.ok(!rows.some((r) => r.label === "Idle"));
  assert.equal(rows.find((r) => r.key === "h:meta_ads").label, "Meta Ads (campaign not found)");
  assert.equal(rows.find((r) => r.key === "h:email").orders, 1, "an email campaign never matches an ad campaign's name");
  assert.equal(rows.reduce((s, r) => s + r.orders, 0), list.length);
});
