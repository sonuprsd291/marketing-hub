/** Stand-ins for Google Merchant Center and LinkedIn: made-up accounts and pages. Anything else is refused, so nothing leaves the machine. */
export const ago = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
/** The same number for every day, from `from` to `to` days ago. */
export const every = (from, to, n) => Object.fromEntries(Array.from({ length: from - to + 1 }, (_, i) => [ago(to + i), n]));
/** By Merchant Center account: clicks per day, and products as [id, status]. By LinkedIn page: impressions per day, and followers. Days without any have no row, as at Google. */
export const shops = {}, pages = {};
/** Accounts and pages that can't be read. "reports": of Merchant Center only the products can, without their status and results. */
export const down = new Set();
/** What a person does while a sync is waiting for Google or LinkedIn. Done once, before any of the answers arrive. */
export const during = { run: null };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const day = (iso) => { const [year, month, day] = iso.split("-").map(Number); return { year, month, day }; };

function merchant(u, init) {
  const id = u.pathname.match(/\/accounts\/(\d+)/)[1], shop = shops[id];
  if (down.has(id) || (down.has("reports") && u.pathname.startsWith("/reports/"))) return json({ error: { code: 403, status: "PERMISSION_DENIED", message: "No access to this account." } }, 403);
  if (u.pathname.startsWith("/products/")) return json({ products: shop.products.map(([offerId]) => ({ offerId, contentLanguage: "en", feedLabel: "IN", dataSource: `accounts/${id}/dataSources/1`, productAttributes: { title: `Item ${offerId}`, link: `https://shop.invalid/products/${offerId}` } })) });
  const { query } = JSON.parse(init.body), [from, to] = query.match(/\d{4}-\d\d-\d\d/g) ?? [];
  if (query.includes("product_view")) return json({ results: shop.products.map(([offerId, aggregatedReportingContextStatus]) => ({ productView: { offerId, title: `Item ${offerId}`, aggregatedReportingContextStatus, itemIssues: [] } })) });
  if (query.startsWith("SELECT offer_id")) return json({ results: shop.products.map(([offerId]) => ({ productPerformanceView: { offerId, clicks: 1, impressions: 20 } })) });
  return json({ results: Object.entries(shop.days).filter(([d]) => d >= from && d <= to).map(([d, clicks]) => ({ productPerformanceView: { date: day(d), marketingMethod: "ORGANIC", clicks, impressions: clicks * 20, conversions: 0 } })) });
}
function linkedin(u) {
  const id = decodeURIComponent(u.href).match(/organization:(\d+)/)[1], page = pages[id];
  if (down.has(id)) return json({ message: "No access to this page." }, 403);
  if (u.pathname.includes("networkSizes")) return json({ firstDegreeSize: page.followers });
  const [start, end] = u.href.match(/start:(\d+),end:(\d+)/).slice(1).map(Number);
  return json({ elements: Object.entries(page.days).filter(([d]) => Date.parse(d) >= start && Date.parse(d) < end).map(([d, impressionCount]) => ({ timeRange: { start: Date.parse(d) }, totalShareStatistics: { impressionCount, clickCount: 1 } })) });
}

let person;
globalThis.fetch = async (input, init) => {
  const u = new URL(typeof input === "string" ? input : input.url ?? input.href);
  if (during.run) { person = during.run(); during.run = null; }
  await person;
  if (u.hostname === "merchantapi.googleapis.com") return merchant(u, init);
  if (u.hostname === "api.linkedin.com") return linkedin(u);
  throw new Error(`The test blocked a call to ${u.hostname}`);
};
