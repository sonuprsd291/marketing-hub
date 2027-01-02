/** A shop's client page and the Bing tiles on "Clicks from Google" go by the rule of the other screens (test-screen-numbers.mjs): a period without data shows a dash and is compared with nothing, and a real 0 stays 0. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as reporting from "../lib/client-reporting.ts";
import * as format from "../lib/format.ts";
import { addTotals, emptyTotals, sentFor } from "../lib/metrics.ts";
import * as dataRules from "../lib/report-data-rules.ts";
import * as screenRules from "../lib/screen-number-rules.ts";
import * as seoRules from "../lib/seo-number-rules.ts";

const element = (type, props) => ({ type, props }), nothing = () => null, inside = ({ children }) => children;
/** The real file, with stand-ins only for what it reads from the database, draws as a chart or links to. */
function load(file, imports) {
  const exports = {}, known = { "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: inside }, "@/lib/format": format, "@/lib/report-data-rules": dataRules, "@/lib/screen-number-rules": screenRules, "@/lib/seo-number-rules": seoRules, ...imports };
  const code = ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, require: (id) => { if (id in known) return known[id]; throw Error(`Unexpected import ${id}`); } });
  return exports;
}
/** What a person reads, as one line: "540 ↑5.9% good". */
async function seen(node) {
  const text = async (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return (await Promise.all(n.map(text))).join("");
    if (typeof n !== "object") return String(n);
    return typeof n.type === "function" ? text(await n.type(n.props)) : ` ${await text(n.props.children)} `;
  };
  return (await text(node)).replace(/\s+/g, " ").trim();
}
const ui = load("components/ui.tsx", { "./move-arrow": { Trend: ({ dir, good, children }) => [dir === "up" ? "↑" : "↓", children, good ? " good" : " bad"] }, "lucide-react": { ArrowUpRight: nothing, Inbox: nothing }, "@/components/client-link": { default: inside }, "@/components/flash": { FlashView: nothing } });

const t = (o = {}) => ({ ...emptyTotals(), ...o }), NONE = t(), GONE = "— No data in this period";
/** Figures by source and period, as lib/metrics.ts adds them up. */
const metrics = (figures) => {
  const totalsFor = async (_, source, period) => [source].flat().map((s) => figures[s]?.[period] ?? NONE).reduce(addTotals, t());
  return { totalsFor, sentFor: (...args) => sentFor(...args, totalsFor), dailySeries: async () => [], toChart: () => [] };
};

// ─── A shop's client page ───────────────────────────────
const SHOP = { id: "1", name: "Acme", currency: "INR", businessType: "ecommerce", ga4PropertyId: "1", metaAdAccountId: "1", googleAdsCustomerId: "1" };
async function shop(figures, client = SHOP) {
  const query = { from: () => query, where: () => query, orderBy: () => query, limit: async () => [] };
  const { EcommerceDashboard } = load("components/ecommerce-dashboard.tsx", {
    "@/components/date-toolbar": { DateToolbar: nothing }, "./lead-results": { LeadResults: nothing }, "@/components/data-coverage": { DataCoverage: nothing }, "./client-header": { ClientHeader: nothing }, "./setup-notice": { SetupNotice: nothing }, "./charts": { TrendChart: nothing },
    "./client-link": { default: inside }, "./ui": ui, "drizzle-orm": { and: nothing, desc: nothing, eq: nothing }, "@/lib/db": { db: { select: () => query }, alerts: {} },
    "@/lib/client-reporting": reporting, "@/lib/dates": { prettyDate: () => "today" }, "@/lib/date-range": { selectedRange: () => ({ current: "now", previous: "before" }), rangeQuery: () => "" }, "@/lib/metrics": metrics(figures),
  });
  const page = await seen(element(EcommerceDashboard, { client, sp: {} })), [, tiles, ads, about] = page.match(/^(.*?) Sales and orders .*?Sales from ads (.*?) About these numbers (.*)$/);
  return { tiles, ads: ads.replace(/ These are the platforms.*/, "").replace("Platform Spend Orders Sales Cost per order Return ", "| "), about: about.replace(/^Last sync today Website sales come from Google Analytics, after tracked refunds\. | Delivered orders, .*/g, "") };
}
const site = (sales, orders, sessions) => t({ purchaseRevenue: sales, purchases: orders, sessions, users: sessions }), ads = (spend, orders, sales) => t({ spend, purchases: orders, purchaseRevenue: sales, impressions: 90000, clicks: 1400 });
const SITE = { now: site(144000, 120, 9300), before: site(120000, 96, 8700) }, META = { now: ads(36000, 60, 90000), before: ads(30000, 48, 72000) }, GOOGLE = { now: ads(24000, 30, 48000), before: ads(20000, 24, 36000) };

const BOTH = { ga4: SITE, meta: META, google_ads: GOOGLE }, only = (when) => Object.fromEntries(Object.entries(BOTH).map(([source, t]) => [source, { [when]: t[when] }]));
const TILES = "Website sales ₹1,44,000 ↑20.0% good Orders 120 ↑25.0% good Average order ₹1,200 ↓4.0% bad", ADS = "2.30x return on ad spend | Meta Ads ₹36,000 60 ₹90,000 ₹600 2.50x Google Ads ₹24,000 30 ₹48,000 ₹800 2.00x", VISITS = "9,300 website sessions in this period, and 1.29% of them ended in an order.";

test("shop: with data in both periods, every number has its change", async () => {
  assert.deepEqual(await shop(BOTH), { tiles: `${TILES} Ad spend ₹60,000 ↑20.0% good`, ads: ADS, about: `${VISITS} Sales are 2.40x ad spend.` });
});
test("shop: no data in this period is a dash and says so, never ₹0.00 and never a fall", async () => {
  const none = { tiles: `Website sales ${GONE} Orders ${GONE} Average order ${GONE} Ad spend ${GONE}`, ads: "No data in this period | Meta Ads No data in this period — — — — — Google Ads No data in this period — — — — —", about: "It has no data for this period." };
  assert.deepEqual(await shop(only("before")), none);
  assert.deepEqual(await shop({}), none);
});
test("shop: no data in the period before leaves out the changes, so nothing is called new", async () => {
  assert.deepEqual(await shop(only("now")), { tiles: "Website sales ₹1,44,000 Orders 120 Average order ₹1,200 Ad spend ₹60,000", ads: ADS, about: `${VISITS} Sales are 2.40x ad spend.` });
});
test("shop: visits without an order, and ads without a sale, are real zeros", async () => {
  assert.deepEqual(await shop({ ga4: { now: site(0, 0, 240), before: SITE.before }, meta: { now: ads(5000, 0, 0), before: ads(4000, 0, 0) }, google_ads: GOOGLE }), {
    tiles: "Website sales ₹0.00 ↓100.0% bad Orders 0 ↓100.0% bad Average order — Ad spend ₹29,000 ↑20.8% good",
    ads: "1.66x return on ad spend | Meta Ads ₹5,000 0 ₹0.00 — 0.00x Google Ads ₹24,000 30 ₹48,000 ₹800 2.00x", about: "240 website sessions in this period, and 0.00% of them ended in an order. Sales are 0.00x ad spend.",
  });
});
test("shop: the website can have data without the ads, and one ad account without the other", async () => {
  assert.deepEqual(await shop({ ga4: SITE, meta: { before: META.before } }), { tiles: `${TILES} Ad spend ${GONE}`, ads: "No data in this period | Meta Ads No data in this period — — — — — Google Ads No data in this period — — — — —", about: VISITS });
  const stopped = { ga4: SITE, meta: META, google_ads: { before: GOOGLE.before } }, { tiles, ads } = await shop(stopped);
  assert.equal(ads, "2.50x return on ad spend | Meta Ads ₹36,000 60 ₹90,000 ₹600 2.50x Google Ads No data in this period — — — — —");
  assert.equal(tiles, `${TILES} Ad spend ₹36,000 No data for Google Ads in this period`, "₹36,000 against ₹50,000 would read as a fall");
  assert.equal((await shop({ ga4: SITE, meta: META, google_ads: { now: GOOGLE.now } })).tiles, `${TILES} Ad spend ₹60,000 No earlier data for Google Ads`);
  assert.equal((await shop(stopped, { ...SHOP, googleAdsCustomerId: null })).tiles, `${TILES} Ad spend ₹36,000 ↑20.0% good`, "the page is about the connected accounts only");
  assert.deepEqual(await shop({ ga4: SITE }, { ...SHOP, metaAdAccountId: null, googleAdsCustomerId: null }), { tiles: TILES, ads: "No ad accounts connected Connect an ad account", about: VISITS });
});

test("shop: the ad accounts are in the Hub's own table: one without its styles showed ₹36,000 and 60 orders as ₹36,00060", () => {
  const source = readFileSync(new URL("../components/ecommerce-dashboard.tsx", import.meta.url), "utf8");
  assert.match(source, /<Table head=\{\["Platform",/); assert.doesNotMatch(source, /<table/);
});

// ─── Bing ───────────────────────────────────────────────
/** What lib/search-dates.ts answers: nothing for a client without figures in this period, and no comparison without any before. */
const searches = (now, before) => ({
  searchDates: async (_, current, previous) => ({ current, previous, until: null }),
  searchTotals: async ([id]) => new Map(now === NONE ? [] : [[id, { end: "now", clicks: now.clicks, impressions: now.impressions, positionSum: now.positionSum, compare: before === NONE ? null : { clicks: now.clicks, impressions: now.impressions, positionSum: now.positionSum, prevClicks: before.clicks, prevImpressions: before.impressions, prevPositionSum: before.positionSum } }]]),
});
/** `o.key` and `o.site` left empty: Bing is not set up, or doesn't know this website. */
async function bingPart(now, before, rows, o = {}) {
  const list = (found) => async () => found.map(([key, clicks, impressions, position]) => ({ key, clicks, impressions, position }));
  const query = { from: () => query, where: async () => [] };
  const { BingPanel } = load("components/bing-panel.tsx", {
    "@/components/ui": ui, "drizzle-orm": { and: nothing, eq: nothing, sql: nothing }, "@/lib/db": { db: { select: () => query }, indexStatus: {} }, "@/lib/service-config": { getBingKey: async () => ("key" in o ? o.key : "key") }, "@/lib/search-dates": searches(now, before),
    "@/lib/integrations/bing": { bingSites: async () => [], matchSite: () => ("site" in o ? o.site : { url: "https://acme.test" }), bingQueries: list(rows.queries), bingPages: list(rows.pages) },
  });
  return seen(element(BingPanel, { client: { id: "1", website: "https://acme.test" }, cur: { start: "a", end: "now" }, prev: { start: "b", end: "before" } }));
}
async function bing(now, before, rows = { queries: [["a search", 2, 40, 4]], pages: [] }) {
  const [, tiles, tables] = (await bingPart(now, before, rows)).match(/^Bing .*?(Clicks from Bing .*?) (Top searches in Bing .*)/);
  return { tiles, tables };
}
test("Bing: no data is a dash, a missing earlier period leaves out the change, and a real 0 stays 0", async () => {
  const s = (clicks, impressions) => t({ clicks, impressions }), now = s(60, 1500), before = s(50, 1200), none = `Clicks from Bing ${GONE} Times shown in Bing ${GONE}`;
  const tiles = async (...periods) => (await bing(...periods)).tiles;
  assert.equal(await tiles(now, before), "Clicks from Bing 60 ↑20.0% good Times shown in Bing 1,500 ↑25.0% good");
  assert.equal(await tiles(NONE, before), none);
  assert.equal(await tiles(NONE, NONE), none);
  assert.equal(await tiles(now, NONE), "Clicks from Bing 60 Times shown in Bing 1,500");
  assert.equal(await tiles(s(0, 40), s(0, 30)), "Clicks from Bing 0 ±0% Times shown in Bing 40 ↑33.3% good");
});
test("Bing: a website it knows but sent nothing for says no data, and only without a connection is the part left out", async () => {
  const before = t({ clicks: 50, impressions: 1200 }), none = { queries: [], pages: [] }, dashes = `Bing No data in this period Clicks from Bing ${GONE} Times shown in Bing ${GONE}`;
  for (const earlier of [before, NONE]) assert.equal(await bingPart(NONE, earlier, none), dashes);
  assert.equal(await bingPart(NONE, before, none, { key: null }), "");
  assert.equal(await bingPart(NONE, before, none, { site: null }), "");
});
test("Bing, its tables: under 10 impressions is too little data for a position", async () => {
  const rows = (...names) => names.map((name, i) => [name, 2, [40, 10, 9][i], [4, 3, 1][i]]), now = t({ clicks: 6, impressions: 59 });
  const { tables } = await bing(now, now, { queries: [...rows("steady", "ten", "rare"), ["unplaced", 0, 40, 0]], pages: rows("https://acme.test/steady", "https://acme.test/ten", "https://acme.test/rare") });
  assert.match(tables, /steady 2 40 4\.0 ten 2 10 3\.0 rare 2 9 Too little data unplaced 0 40 — .* \/steady 2 40 4\.0 \/ten 2 10 3\.0 \/rare 2 9 Too little data/);
});
