import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const load = (file, mocks, fetch) => { const exports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL("../" + file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: (id) => id in mocks ? mocks[id] : id === "../store-profit-math" ? require("../lib/store-profit-math.ts") : require(id), Date, Map, Set, Buffer, URL, URLSearchParams, AbortSignal, fetch, process: { env: {} } }); return exports; };
const plain = (v) => JSON.parse(JSON.stringify(v));
const money = (amount) => ({ shopMoney: { amount: String(amount) } });
const node = (o = {}) => ({ id: "gid://shopify/Order/1", createdAt: "2026-12-01T19:00:00Z", cancelledAt: null, displayFinancialStatus: "PENDING", returnStatus: "NO_RETURN", tags: ["COD", "HIGH RTO Risk"], paymentGatewayNames: ["Cash on Delivery (COD)"],
  customAttributes: [{ key: "utm_source", value: "meta" }, { key: "utm_medium", value: "paid" }, { key: "utm_term", value: "120252599262300351" }, { key: "Mobile", value: "9876543210" }],
  totalPriceSet: money(328), currentTotalPriceSet: money(328), totalRefundedSet: money(0), fulfillments: [{ status: "SUCCESS", displayStatus: "DELIVERED" }], customerJourneySummary: { lastVisit: null },
  lineItems: { nodes: [{ title: "Soap", variantTitle: "pack of 2", quantity: 2, currentQuantity: 1, discountedTotalSet: money(400), variant: { id: "gid://shopify/ProductVariant/55", inventoryItem: { unitCost: { amount: "0.0" } } } }] }, ...o });
const client = (reply) => load("lib/integrations/shopify.ts", { "./http": { jsonFetch: async (_s, _u, o) => reply(o.json) } }).shopifyClient({ shop: "brand.myshopify.com", secret: "test" });
const page = (nodes, next = null) => ({ data: { orders: { pageInfo: { hasNextPage: !!next, endCursor: next }, nodes } } });

test("Shopify orders: store time zone, items kept, zero cost unknown, no customer details asked for or saved", async () => {
  let calls = 0;
  const { orders, limited } = await client((q) => {
    calls++;
    assert.ok(q.variables.q.includes("created_at:>='2026-11-30T18:30:00.000Z'"));
    assert.ok(!/\b(customer|email|phone|shippingAddress|billingAddress|note)\b\s*[{\s]/.test(q.query.replace("customerJourneySummary", "")), "asks for no customer fields");
    return calls === 1 ? page([node()], "n") : page([node({ id: "gid://shopify/Order/2", cancelledAt: "2026-12-05T00:00:00Z", displayFinancialStatus: "VOIDED", currentTotalPriceSet: money(0), fulfillments: [{ status: "SUCCESS", displayStatus: "FULFILLED" }], lineItems: { nodes: [{ ...node().lineItems.nodes[0], currentQuantity: 0 }] } })]);
  }).orderFacts("2026-12-01", "Asia/Kolkata", new Date("2026-12-10T00:00:00Z"));
  assert.equal(limited, false);
  const [a, b] = plain(orders);
  assert.equal(a.day, "2026-12-02"); assert.equal(a.payment, "cod"); assert.equal(a.outcome, "delivered"); assert.equal(a.channel, "meta_ads");
  assert.deepEqual(a.items, [{ key: "55", title: "Soap · pack of 2", qty: 1, sales: 200, cost: null }]);
  assert.equal(b.outcome, "returned"); assert.equal(b.items[0].qty, 2, "a returned order still says what was in it");
  assert.ok(!JSON.stringify(orders).includes("9876543210"));
});
test("Shopify orders still load when the app can't read product costs; other errors are not hidden", async () => {
  const c = client((q) => q.query.includes("unitCost") ? { errors: [{ message: "Access denied for unitCost field." }] } : page([node()]));
  const r = await c.orderFacts("2026-12-01", "Asia/Kolkata");
  assert.equal(r.limited, true); assert.equal(r.orders.length, 1);
  await assert.rejects(client(() => ({ errors: [{ message: "Throttled" }] })).orderFacts("2026-12-01", "Asia/Kolkata"), /Throttled/);
  await assert.rejects(client(() => page([node()], "same")).orderFacts("2026-12-01", "Asia/Kolkata"), /incomplete/);
});
test("WooCommerce orders: unpaid checkouts skipped, tags from order attribution, tax counted in sales", async () => {
  const row = (o) => ({ id: 7, date_created: "2026-12-02T00:30:00", date_created_gmt: "2026-12-01T19:00:00", total: "118", status: "completed", payment_method: "cod", payment_method_title: "Cash on delivery", refunds: [], meta_data: [{ key: "_wc_order_attribution_utm_source", value: "google" }, { key: "_wc_order_attribution_utm_medium", value: "cpc" }, { key: "_billing_phone", value: "9876543210" }], line_items: [{ product_id: 3, variation_id: 0, name: "Water", quantity: 2, total: "100", total_tax: "18" }], ...o });
  const wp = load("lib/integrations/wordpress.ts", { "../safe-fetch": { assertPublicUrl: async (u) => new URL(u) }, "./http": {} }, async () => ({ ok: true, headers: { get: () => "1" }, json: async () => [row(), row({ id: 8, status: "failed" })] }));
  const orders = plain(await wp.wordpressClient({ siteUrl: "https://example.com", username: "u", appPassword: "p" }).orderFacts("2026-12-01"));
  assert.equal(orders.length, 1); assert.equal(orders[0].day, "2026-12-02"); assert.equal(orders[0].channel, "google_ads"); assert.equal(orders[0].payment, "cod");
  assert.deepEqual(orders[0].items, [{ key: "3", title: "Water", qty: 2, sales: 118, cost: null }]);
  assert.ok(!JSON.stringify(orders).includes("9876543210"));
});
