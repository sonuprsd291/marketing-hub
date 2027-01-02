/** Home, its Results tab and Leads & sales go by the rule of the other screens (test-screen-numbers.mjs): a period without data shows a dash and is compared with nothing, and a real 0 stays 0. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as groups from "../lib/client-groups.ts";
import * as reporting from "../lib/client-reporting.ts";
import * as services from "../lib/client-services.ts";
import * as dates from "../lib/dates.ts";
import * as format from "../lib/format.ts";
import * as places from "../lib/gbp-locations-rules.ts";
import { addTotals, emptyTotals, sentFor } from "../lib/metrics.ts";
import * as readDays from "../lib/read-days-rules.ts";
import * as dataRules from "../lib/report-data-rules.ts";
import * as screenRules from "../lib/screen-number-rules.ts";
import * as todayRules from "../lib/today-rules.ts";

const element = (type, props) => ({ type, props }), nothing = () => null, inside = ({ children }) => children;
/** The real file, with stand-ins only for what it reads from the database, draws as a chart or links to. */
function load(file, imports) {
  const exports = {}, known = { "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: inside }, "@/components/client-link": { default: inside }, "@/lib/client-reporting": reporting, "@/lib/format": format, "@/lib/report-data-rules": dataRules, "@/lib/screen-number-rules": screenRules, "@/lib/dates": { prettyDate: () => "today", prettyRange: () => "these dates" }, "@/lib/date-range": { selectedRange: () => ({ current: "now", previous: "before" }) }, ...imports };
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
const ui = load("components/ui.tsx", { "./move-arrow": { Trend: ({ dir, good, children }) => [dir === "up" ? "↑" : "↓", children, good ? " good" : " bad"] }, "lucide-react": { ArrowUpRight: nothing, Inbox: nothing }, "@/components/flash": { FlashView: nothing } });

// ─── Clients and their figures by source and period ─────
const t = (o) => ({ ...emptyTotals(), ...o }), GONE = "— No data in this period";
const ads = (spend, leads, o) => t({ spend, leads, impressions: 90000, clicks: 1500, ...o }), search = (clicks) => t({ clicks, impressions: 12000, positionSum: 96000 }), site = (sessions) => t({ sessions, users: sessions });
const FULL = { meta: { now: ads(4000, 60), before: ads(5000, 75) }, google_ads: { now: ads(14000, 180), before: ads(17500, 225) }, gsc: { now: search(600), before: search(750) }, ga4: { now: site(2400), before: site(3000) } };
const only = (when, of = FULL) => Object.fromEntries(Object.entries(of).map(([source, f]) => [source, { [when]: f[when] }]));
/** Ads ran and the site was seen and visited, but nobody asked, clicked or bought: every one of these is a real 0. */
const ZEROS = { meta: { now: ads(4000, 0), before: ads(4000, 0) }, gsc: { now: search(0), before: search(0) }, ga4: { now: site(2400), before: site(2400) } };
/** Meta ran in both periods, Google Ads in only one of them. */
const STOPPED = { ...FULL, google_ads: { before: FULL.google_ads.before } }, STARTED = { ...FULL, google_ads: { now: FULL.google_ads.now } };
const NOTE = { stopped: "No data for Google Ads in this period", started: "No earlier data for Google Ads", off: "Google Ads not connected" }, OFF = { googleAdsCustomerId: null };
const linked = { gscSiteUrl: "sc-domain:acme.test", ga4PropertyId: "1", metaAdAccountId: "1", googleAdsCustomerId: "1" }, client = (id, o) => ({ id, name: id, currency: "INR", ...linked, ...o });
const SHOP = { businessType: "ecommerce" }, sold = (spend, purchases, purchaseRevenue) => ads(spend, 0, { purchases, purchaseRevenue });

const metrics = (figures) => {
  const totalsFor = async (id, source, period) => [source].flat().flatMap((s) => figures[id]?.[s]?.[period] ?? []).reduce(addTotals, emptyTotals());
  // Like the database: a client without rows is not in the list.
  const byClient = async (source, period, ids) => new Map((await Promise.all(ids.map(async (id) => [id, await totalsFor(id, source, period)]))).filter(([, x]) => !dataRules.blank(x)));
  const both = async (source, ids) => ({ cur: await byClient(source, "now", ids), prev: await byClient(source, "before", ids) });
  return { totalsFor, sentFor: (...args) => sentFor(...args, totalsFor), byClient, dailySeries: async () => [], toChart: () => [], sentByClient: async (ids) => ({ meta: await both("meta", ids), google: await both("google_ads", ids), gsc: await both("gsc", ids), ga4: await both("ga4", ids) }) };
};
const queries = (clients) => ({ activeClients: async () => clients, findClient: async (id) => clients.find((c) => c.id === id), selectedClientId: async (sp) => sp.client, one: (v) => v });

// ─── Home and its Results tab ───────────────────────────
async function home(clients, figures, sp = {}) {
  const parts = { "@/components/ui": ui, "@/components/setup-notice": { SetupNotice: nothing }, "@/lib/metrics": metrics(figures) };
  const { default: Page } = load("app/(app)/dashboard/page.tsx", { ...parts,
    "@/components/home-results": load("components/home-results.tsx", { ...parts, "lucide-react": { ArrowRight: nothing }, "@/lib/today-rules": todayRules }), "@/lib/client-groups": groups, "@/lib/queries": queries(clients),
    "@/components/date-toolbar": { DateToolbar: nothing }, "@/components/data-coverage": { DataCoverage: nothing }, "@/components/ecommerce-dashboard": { EcommerceDashboard: nothing }, "@/components/today-panel": { TodayPanel: nothing, todayShow: nothing }, "@/components/alerts-history": { AlertsHistory: nothing }, "@/components/charts": { TrendChart: nothing },
    "@/lib/client-services": services, "@/lib/settings": { getSetting: async () => null, getIntegration: async () => null }, "@/lib/auth": { requireUser: async () => ({ userId: "1" }) },
  });
  return (await seen(await Page({ searchParams: Promise.resolve(sp) }))).replace(/^Last 30 days compared with the 30 days before See all results /, "");
}
const one = (figures, o) => home([client("a", o)], { a: figures }, { client: "a" });
const four = (...v) => `Ad spend ${v[0]} Leads from ads ${v[1]} Cost per lead ${v[2]} Clicks from Google ${v[3]}`;

test("Home, one client: no data is a dash that says so, never ₹0.00 and never a fall", async () => {
  assert.equal(await one(FULL), four("₹18,000 ↓20.0% bad", "240 ↓20.0% bad", "₹75.00 ±0%", "600 ↓20.0% bad"));
  assert.equal(await one(only("before")), four(GONE, GONE, GONE, GONE));
  assert.equal(await one({}), four(GONE, GONE, GONE, GONE));
  assert.equal(await one(only("now")), four("₹18,000", "240", "₹75.00", "600"), "nothing before: no change, and not called new");
  assert.equal(await one(ZEROS), four("₹4,000 ±0%", "0 ±0%", "—", "0 ±0%"), "real zeros");
  assert.equal(await one({ ...FULL, gsc: { before: FULL.gsc.before } }), four("₹18,000 ↓20.0% bad", "240 ↓20.0% bad", "₹75.00 ±0%", GONE), "one source without the others");
});
test("Home, one client: with data from only one of Meta and Google Ads in a period, the other is named in place of a rise or fall", async () => {
  const noted = (note, search, ...v) => four(...v.map((x) => `${x} ${note}`), search), search = "600 ↓20.0% bad";
  assert.equal(await one(STOPPED), noted(NOTE.stopped, search, "₹4,000", "60", "₹66.67"));
  assert.equal(await one(STARTED), noted(NOTE.started, search, "₹18,000", "240", "₹75.00"));
  assert.equal(await one(STOPPED, OFF), noted(NOTE.off, search, "₹4,000", "60", "₹66.67"));
  assert.equal(await one({ ...STOPPED, meta: { now: ads(4000, 0), before: FULL.meta.before } }), four(`₹4,000 ${NOTE.stopped}`, `0 ${NOTE.stopped}`, "—", search), "no leads, so no cost: the account without data is not why");
  assert.equal(await one({ meta: FULL.meta }), four("₹4,000 ↓20.0% bad", "60 ↓20.0% bad", "₹66.67 ±0%", GONE), "an account that never ran is no gap");
  assert.equal(await one({ ...FULL, google_ads: { now: ads(0, 0), before: FULL.google_ads.before } }), four("₹4,000 ↓82.2% bad", "60 ↓80.0% bad", "₹66.67 ↓11.1% good", search), "ads that were shown and cost nothing: a real 0");
});
test("Home, one client: an account that is not connected says so", async () => {
  const off = "— Not connected";
  assert.equal(await one({}, { metaAdAccountId: null, googleAdsCustomerId: null, gscSiteUrl: null }), four(off, off, off, off));
  assert.equal(await one({ gsc: FULL.gsc }, { metaAdAccountId: null, googleAdsCustomerId: null }), four(off, off, off, "600 ↓20.0% bad"));
  const seo = { services: ["seo"] };
  assert.equal(await one(only("before"), seo), `Clicks from Google ${GONE} Website visits ${GONE}`);
  assert.equal(await one({}, { ...seo, ga4PropertyId: null }), `Clicks from Google ${GONE} Website visits ${off}`);
});
test("Home, a shop: sales from ads by the same rule", async () => {
  const figures = { meta: { now: sold(6000, 120, 90000), before: sold(7500, 150, 120000) }, gsc: FULL.gsc };
  assert.equal(await one(figures, SHOP), "Ad spend ₹6,000 ↓20.0% bad Sales from ads 120 ↓20.0% bad Cost per sale ₹50.00 ±0% Clicks from Google 600 ↓20.0% bad");
  assert.equal(await one(only("before", figures), SHOP), `Ad spend ${GONE} Sales from ads ${GONE} Cost per sale ${GONE} Clicks from Google ${GONE}`);
});
test("Home, all clients: falling the most is for real falls, not for data that is missing", async () => {
  const figures = { Both: FULL, Stopped: only("before"), New: only("now"), "No leads now": { meta: { now: ads(4000, 0), before: ads(4000, 150) } }, "Google stopped": { meta: FULL.meta, google_ads: STOPPED.google_ads } }, clients = Object.keys(figures).map((name) => client(name));
  const [total, falling] = (await home(clients, figures)).split(" Falling the most worth a look this week ");
  assert.match(total, /^Ad spend ₹44,000 .* Leads from ads 540 /);
  assert.equal(falling, "No leads now Leads from ads down 100% 0 now, 150 before Both Leads from ads down 20% 240 now, 300 before");
});

const RESULTS = { tab: "numbers" };
test("Home, Results tab: the cards for one client", async () => {
  const cards = async (figures) => (await home([client("a")], { a: figures }, { ...RESULTS, client: "a" })).replace(/ Ad spend & leads .*/, "").replaceAll(" Latest days may be incomplete", "");
  const five = (...v) => ["Ad spend", "Leads / conversions", "Blended CPL", "Organic clicks", "Website sessions"].map((label, i) => `${label} ${v[i]}`).join(" ");
  assert.equal(await cards(FULL), five("₹18,000 ↓20.0% bad", "240 ↓20.0% bad", "₹75.00 ±0%", "600 ↓20.0% bad", "2,400 ↓20.0% bad"));
  for (const none of [only("before"), {}]) assert.equal(await cards(none), five(GONE, GONE, GONE, GONE, GONE));
  assert.equal(await cards(only("now")), five("₹18,000", "240", "₹75.00", "600", "2,400"));
  assert.equal(await cards(ZEROS), five("₹4,000 ±0%", "0 ±0%", "—", "0 ±0%", "2,400 ±0%"));
  for (const [figures, note, ...v] of [[STOPPED, NOTE.stopped, "₹4,000", "60", "₹66.67"], [STARTED, NOTE.started, "₹18,000", "240", "₹75.00"]]) assert.equal(await cards(figures), five(...v.map((x) => `${x} ${note}`), "600 ↓20.0% bad", "2,400 ↓20.0% bad"), note);
});
test("Home, Results tab: the table by client, also for a client with several businesses and for a shop", async () => {
  const group = { clientGroup: "Group" }, full = { clientGroup: "Full" }, clients = [client("Both"), client("Stopped"), client("New"), client("Zeros"), client("Shop", SHOP), client("Shop stopped", SHOP), client("X east", group), client("X west", group), client("Y east", full), client("Y west", full)];
  const shop = { meta: { now: sold(6000, 120, 90000), before: sold(7500, 150, 120000) } };
  const page = await home(clients, { Both: FULL, Stopped: only("before"), New: only("now"), Zeros: ZEROS, Shop: shop, "Shop stopped": only("before", shop), "X east": FULL, "X west": only("before"), "Y east": FULL, "Y west": FULL }, RESULTS);
  const row = (name, next) => page.split(/ Last sync /)[1].split(`${name} `)[1].split(` today`)[0].split(next ?? "\n")[0].trim(), busy = "₹18,000 ↓20.0% bad 240 leads / conv. ↓20.0% bad ₹75.00 600 ↓20.0% bad 2,400 ↓20.0% bad";
  assert.equal(row("Both"), busy);
  assert.equal(row("Stopped"), "— No data — — — No data — No data");
  assert.equal(row("New"), "₹18,000 240 leads / conv. ₹75.00 600 2,400");
  assert.equal(row("Zeros"), "₹4,000 ±0% 0 leads / conv. ±0% — 0 ±0% 2,400 ±0%");
  assert.equal(row("Shop"), "₹6,000 ↓20.0% bad 120 purchases ↓20.0% bad ₹50.00 — No data — No data");
  assert.equal(row("Shop stopped"), "— No data — — — No data — No data");
  // The total adds up whatever there is, but only the business with data in both periods is compared, and the line says so.
  assert.equal(row("Group 2 businesses", "X east"), "₹18,000 ↓20.0% bad 2 of 4 accounts compared 240 leads / conv. ↓20.0% bad ₹75.00 600 ↓20.0% bad 1 of 2 businesses compared 2,400 ↓20.0% bad 1 of 2 businesses compared");
  assert.equal(row("Full 2 businesses", "Y east"), "₹36,000 ↓20.0% bad 480 leads / conv. ↓20.0% bad ₹75.00 1,200 ↓20.0% bad 4,800 ↓20.0% bad", "all of them compared: nothing to add");
  assert.equal(row("X east"), busy);
  assert.equal(row("X west"), "— No data — — — No data — No data");
});
test("Home, Results tab: the table names the ad account behind a missing change, and a client with several businesses is compared account by account", async () => {
  const group = { clientGroup: "Group" }, figures = { Stopped: STOPPED, Started: STARTED, Off: STOPPED, "X east": FULL, "X west": STOPPED }, clients = [client("Stopped"), client("Started"), client("Off", OFF), client("X east", group), client("X west", group)];
  const page = await home(clients, figures, RESULTS), row = (name, next) => page.split(/ Last sync /)[1].split(`${name} `)[1].split(` today`)[0].split(next ?? "\n")[0].trim(), rest = "600 ↓20.0% bad 2,400 ↓20.0% bad";
  assert.equal(row("Stopped"), `₹4,000 No data for Google Ads 60 leads / conv. ₹66.67 ${rest}`);
  assert.equal(row("Started"), `₹18,000 No earlier data for Google Ads 240 leads / conv. ₹75.00 ${rest}`);
  assert.equal(row("Off"), `₹4,000 Google Ads not connected 60 leads / conv. ₹66.67 ${rest}`);
  assert.equal(row("Group 2 businesses", "X east"), "₹22,000 ↓20.0% bad 3 of 4 accounts compared 300 leads / conv. ↓20.0% bad ₹73.33 1,200 ↓20.0% bad 4,800 ↓20.0% bad");
  assert.equal(row("X west"), `₹4,000 No data for Google Ads 60 leads / conv. ₹66.67 ${rest}`);
});
test("Home, Results tab: not connected is not the same as no data, and a service the client doesn't have says neither", async () => {
  const off = "— Not connected", none = { gscSiteUrl: null, ga4PropertyId: null, metaAdAccountId: null, googleAdsCustomerId: null };
  const cards = async (o, figures = {}) => (await home([client("a", o)], { a: figures }, { ...RESULTS, client: "a" })).replace(/ Ad spend & leads .*/, "");
  assert.equal(await cards(none), `Ad spend ${off} Leads / conversions ${off} Blended CPL ${off} Organic clicks ${off} Website sessions ${off}`);
  assert.equal(await cards({ services: ["seo"], ga4PropertyId: null }, only("before")), `Organic clicks ${GONE} Website sessions ${off}`, "it goes by what is connected now, also with data from before");
  assert.equal(await cards({ services: ["google_ads"], googleAdsCustomerId: null }), `Ad spend ${off} Leads / conversions ${off} Blended CPL ${off} Website sessions ${GONE}`, "an account of a service the client doesn't have is not a connection");
  const page = await home([client("Off", none), client("Seo", { services: ["seo"], metaAdAccountId: null, googleAdsCustomerId: null }), client("Ads", { services: ["meta_ads"], gscSiteUrl: null })], { Seo: FULL.gsc && { gsc: FULL.gsc, ga4: FULL.ga4 }, Ads: { meta: FULL.meta, ga4: FULL.ga4 } }, RESULTS);
  const row = (name) => page.split(/ Last sync /)[1].split(`${name} `)[1].split(" today")[0].trim();
  assert.equal(row("Off"), "— Not connected — — — Not connected — Not connected");
  assert.equal(row("Seo"), "— — — 600 ↓20.0% bad 2,400 ↓20.0% bad");
  assert.equal(row("Ads"), "₹4,000 ↓20.0% bad 60 leads / conv. ↓20.0% bad ₹66.67 — 2,400 ↓20.0% bad");
});

// ─── All clients together ───────────────────────────────
/** One with data in both periods, one that stopped, a new one, and one whose Google Ads stopped while Meta ran on. Every account that can be compared fell by 20%. */
const MIXED = { Both: FULL, Stopped: only("before"), New: only("now"), Half: { ...FULL, google_ads: only("before", FULL).google_ads } }, everyone = (figures) => Object.keys(figures).map((name) => client(name));
const COMPARED = { ads: "3 of 8 accounts compared", clients: "2 of 4 clients compared" };
test("Home, all clients: the change compares only the accounts with data in both periods, and says how many", async () => {
  const total = async (figures) => (await home(everyone(figures), figures)).split(" Falling the most")[0];
  assert.equal(await total(MIXED), four(`₹40,000 ↓20.0% bad ${COMPARED.ads}`, `540 ↓20.0% bad ${COMPARED.ads}`, `₹74.07 ±0% ${COMPARED.ads}`, `1,800 ↓20.0% bad ${COMPARED.clients}`));
  assert.equal(await total({ A: FULL, B: FULL }), four("₹36,000 ↓20.0% bad", "480 ↓20.0% bad", "₹75.00 ±0%", "1,200 ↓20.0% bad"), "nothing missing: no note");
  assert.equal(await total({ A: FULL, B: {} }), four("₹18,000 ↓20.0% bad", "240 ↓20.0% bad", "₹75.00 ±0%", "600 ↓20.0% bad"), "a client without data in either period changes nothing");
  assert.equal(await total({ A: only("before"), B: only("before") }), four(GONE, GONE, GONE, GONE));
  assert.equal(await total({ A: only("now"), B: only("now") }), four("₹36,000", "480", "₹75.00", "1,200"), "nothing before: no change, and not called new");
  assert.equal(await total({ A: only("now"), B: only("before") }), four("₹18,000", "240", "₹75.00", "600"), "one that started is not compared with another that stopped");
  assert.equal(await total({ A: ZEROS, B: ZEROS }), four("₹8,000 ±0%", "0 ±0%", "—", "0 ±0%"), "real zeros");
});
test("Home, Results tab: all clients by the same rule", async () => {
  const cards = async (figures) => (await home(everyone(figures), figures, RESULTS)).replace(/ Ad spend & leads .*/, "");
  assert.equal(await cards(MIXED), `Ad spend ₹40,000 ↓20.0% bad ${COMPARED.ads} Leads / conversions 540 ↓20.0% bad ${COMPARED.ads} Blended CPL ₹74.07 ±0% ${COMPARED.ads} Organic clicks 1,800 ↓20.0% bad ${COMPARED.clients} · Latest days may be incomplete Website sessions 7,200 ↓20.0% bad ${COMPARED.clients}`);
});
test("Ads overview, all accounts by the same rule: leads and a shop's sales together", async () => {
  const shop = { meta: { now: sold(6000, 120, 90000), before: sold(7500, 150, 120000) } };
  const strip = async (clients, figures) => {
    const { PaidOverview } = load("components/paid-overview.tsx", { react: { Suspense: inside }, "drizzle-orm": { or: nothing, isNotNull: nothing }, "@/lib/db": { db: { select: () => ({ from: () => ({ where: async () => clients }) }) }, clients: {} }, "@/lib/metrics": { ...metrics(figures), emptyTotals, totalsByClient: async (source, period) => metrics(figures).byClient(source, period, clients.map((c) => c.id)) },
      "@/components/ui": { ...ui, Fold: nothing }, "@/lib/queries": { ...queries(clients), selectedClientId: async () => null }, "@/lib/range-details": {}, "@/lib/date-range": { selectedRange: () => ({ current: "now", previous: "before" }), rangeQuery: () => "" },
      ...Object.fromEntries(["meta-ad-level", "date-toolbar", "data-coverage", "paid-data-gaps", "ad-workflow", "paid-autopilot", "charts", "campaign-table"].map((name) => [`@/components/${name}`, new Proxy({}, { get: () => nothing })])) });
    return /Spend .*? Leads and sales .*? Cost for each .*/.exec(await seen(await PaidOverview({ searchParams: Promise.resolve({}) })))[0];
  };
  const meta = { googleAdsCustomerId: null };
  assert.equal(await strip([client("Both"), client("Stopped"), client("New"), client("Half")], MIXED), `Spend ₹40,000 ↓20.0% bad ${COMPARED.ads} Leads and sales 540 ↓20.0% bad ${COMPARED.ads} Cost for each ₹74.07 ±0% ${COMPARED.ads}`);
  assert.equal(await strip([client("Lead", meta), client("Shop", { ...SHOP, ...meta })], { Lead: { meta: FULL.meta }, Shop: shop }), "Spend ₹10,000 ↓20.0% bad Leads and sales 180 ↓20.0% bad Cost for each ₹55.56 ±0%");
  assert.equal(await strip([client("Stopped", meta)], { Stopped: { meta: { before: FULL.meta.before } } }), `Spend ${GONE} Leads and sales ${GONE} Cost for each ${GONE}`);
});

// ─── Leads & sales, and the cards it shares with the client and LinkedIn pages ───
const days = (n, o) => ({ days: n, ...o }), profile = (n, calls, views) => days(n, { calls, websiteClicks: calls, directions: calls, views, searchViews: views, mapsViews: 0 });
const shopping = (clicks, impressions) => ({ clicks, impressions, adClicks: clicks, freeClicks: 0, conversions: 0, conversionValue: 0 }), posts = (n, clicks, impressions) => days(n, { impressions, clicks, likes: clicks, comments: 0, shares: 0 });
const ALL = { from: null, to: "9999-12-31" };
const cards = (extra, link) => load("components/lead-results.tsx", {
  "./move-arrow": { OutArrow: nothing }, "./ui": ui, "@/lib/client-integrations": { linksOf: async () => Object.keys(extra).map((provider) => ({ provider, config: { orgId: "1", accountId: "1", name: "Acme", location: "accounts/1/locations/1" }, lastSyncAt: new Date(), lastError: null, ...link })) }, "@/lib/dates": { ...dates, prettyRange: () => "these dates" }, "@/lib/crm-sync": {}, "@/lib/crm-attribution-math": {}, "@/lib/gbp-locations-rules": places, "@/lib/read-days-rules": readDays,
  "@/lib/gbp": { gbpSummary: async () => ({ ...extra.gbp, rating: { n: 0 }, waiting: [] }) }, "@/lib/merchant": { merchantSummary: async () => ({ read: ALL, statuses: {}, ...extra.merchant, issues: [] }), STATUS_LABEL: {} }, "@/lib/linkedin": { linkedinSummary: async () => ({ read: ALL, engagementRate: null, prevEngagementRate: null, ...extra.linkedin }) },
});
async function leads(figures, o, extra = {}) {
  const { default: Page } = load("app/(app)/results/page.tsx", { "@/components/ui": ui, "@/components/lead-results": cards(extra), "@/components/choose-client": { ChooseClient: nothing }, "@/components/date-toolbar": { DateToolbar: nothing }, "@/lib/client-services": services, "@/lib/queries": queries([client("a", o)]), "@/lib/metrics": metrics({ a: figures }) });
  const page = await seen(await Page({ searchParams: Promise.resolve({ client: "a" }) }));
  return page.match(/Ads overview (Ad spend .*?) As reported by Meta and Google Ads/)[1];
}
const paid = (...v) => ["Ad spend", "Leads / conversions", "Cost per lead", "Purchases", "Purchase value"].map((label, i) => `${label} ${v[i]}`).join(" ");

test("Leads & sales: ads without data are dashes, never ₹0.00 and never a fall", async () => {
  assert.equal(await leads(FULL), paid("₹18,000 ↓20.0% bad", "240 ↓20.0% bad", "₹75.00 ±0%", GONE, GONE));
  for (const none of [only("before"), {}]) for (const o of [{}, SHOP]) assert.equal(await leads(none, o), paid(GONE, GONE, GONE, GONE, GONE));
  assert.equal(await leads(only("now")), paid("₹18,000", "240", "₹75.00", GONE, GONE));
});
test("Leads & sales: with data from only one of Meta and Google Ads in a period, the other is named in place of a rise or fall", async () => {
  const with_ = (note, ...v) => paid(...v.map((x) => `${x} ${note}`), GONE, GONE);
  assert.equal(await leads(STOPPED), with_(NOTE.stopped, "₹4,000", "60", "₹66.67"));
  assert.equal(await leads(STARTED), with_(NOTE.started, "₹18,000", "240", "₹75.00"));
  assert.equal(await leads(STOPPED, OFF), with_(NOTE.off, "₹4,000", "60", "₹66.67"));
  const shop = { meta: { now: sold(6000, 120, 90000), before: sold(7500, 150, 120000) }, google_ads: { before: sold(7500, 150, 120000) } }, note = NOTE.stopped;
  assert.equal(await leads(shop, SHOP), paid(`₹6,000 ${note}`, GONE, "—", `120 ${note}`, `₹90,000 ${note} · Return 15.0×`), "a shop");
});
test("Leads & sales: 0 is real for what the client is after, and a dash for what may not be tracked", async () => {
  assert.equal(await leads(ZEROS), paid("₹4,000 ±0%", "0 ±0%", "—", GONE, GONE), "a lead client");
  assert.equal(await leads(ZEROS, SHOP), paid("₹4,000 ±0%", GONE, "—", "0 ±0%", GONE), "a shop");
  assert.equal(await leads({ meta: { now: ads(4000, 0), before: ads(4000, 80) } }), paid("₹4,000 ±0%", "0 ↓100.0% bad", "—", GONE, GONE), "leads that fell to 0");
  assert.equal(await leads({ meta: { now: sold(6000, 0, 0), before: sold(6000, 120, 90000) } }), paid("₹6,000 ±0%", "0 ±0%", "—", "0 ↓100.0% bad", "₹0.00 ↓100.0% bad"), "sales that fell to 0");
});
const NOV = { start: "2026-11-01", end: "2026-11-30" }, OCT = { start: "2026-10-02", end: "2026-10-31" };
const see = async (extra, link) => (await seen(element(cards(extra, link).LeadResults, { client: client("a"), range: NOV, prev: OCT }))).replaceAll(" · these dates", "").replace(/ Reviews & replies| No reviews yet\.| Clicks, reactions, comments, reposts ÷ impressions/g, "");
test("Business Profile, Merchant Center and LinkedIn: the same rule on every page that shows them", async () => {
  const now = { gbp: profile(30, 120, 1200), merchant: shopping(240, 12000), linkedin: posts(30, 120, 6000) }, none = { gbp: profile(0, 0, 0), merchant: shopping(0, 0), linkedin: posts(0, 0, 0) }, zero = { gbp: profile(30, 0, 0), merchant: shopping(0, 12000), linkedin: posts(30, 0, 6000) };
  const both = (cur, old) => see(Object.fromEntries(Object.keys(cur).map((k) => [k, { cur: cur[k], old: old[k] }])));
  assert.equal(await both(now, none), "Google Business Profile Calls 120 Website clicks 120 Directions 120 Profile views 1,200 1,200 Search · 0 Maps Merchant Center Shopping clicks 240 240 ads · 0 free listings Impressions 12,000 LinkedIn · Acme Impressions 6,000 Clicks 120 Reactions & comments 120 0 reposts Engagement rate —", "nothing before: not called new");
  assert.equal(await both(zero, zero), "Google Business Profile Calls 0 ±0% Website clicks 0 ±0% Directions 0 ±0% Profile views 0 ±0% 0 Search · 0 Maps Merchant Center Shopping clicks 0 ±0% 0 ads · 0 free listings Impressions 12,000 ±0% LinkedIn · Acme Impressions 6,000 ±0% Clicks 0 ±0% Reactions & comments 0 ±0% 0 reposts Engagement rate —", "real zeros");
  assert.equal(await both(none, now), `Google Business Profile No data for these dates yet. Google publishes it 2–3 days late. Merchant Center Shopping clicks ${GONE} Impressions ${GONE} LinkedIn · Acme No LinkedIn data for these dates yet.`);
  assert.match(await both(zero, now), /Calls 0 ↓100\.0% bad .* Shopping clicks 0 ↓100\.0% bad .* Clicks 0 ↓100\.0% bad/, "a real fall to 0");
});
test("Merchant Center and LinkedIn: days nobody read are missing, not 0, and are compared with nothing", async () => {
  const shop = (o, link) => see({ merchant: { cur: shopping(240, 12000), old: shopping(120, 6000), ...o } }, link), page = (o, link) => see({ linkedin: { cur: posts(30, 120, 6000), old: posts(20, 60, 3000), engagementRate: 0.04, prevEngagementRate: 0.02, ...o } }, link);
  const CHECK = " Check the connection", FAILED = { lastError: "No access." }, NEVER = { lastSyncAt: null }, none = { cur: shopping(0, 0), old: shopping(0, 0), read: null }, empty = { cur: posts(0, 0, 0), old: posts(0, 0, 0), read: null, engagementRate: null, prevEngagementRate: null };
  assert.equal(await shop(none, NEVER), `Merchant Center Merchant Center has not been read yet, so its figures are missing here.${CHECK}`);
  assert.equal(await shop(none, { ...NEVER, ...FAILED }), `Merchant Center Merchant Center could not be read, so its figures are missing here.${CHECK}`);
  assert.equal(await page(empty, { ...NEVER, ...FAILED }), `LinkedIn · Acme LinkedIn could not be read, so its figures are missing here.${CHECK}`);

  const since = (from) => ({ read: { from, to: "2026-12-09" } }), clicks = (up = "") => `Shopping clicks 240${up} 240 ads · 0 free listings Impressions 12,000${up}`;
  assert.equal(await shop(since("2026-10-02")), `Merchant Center ${clicks(" ↑100.0% good")}`, "both periods were read");
  assert.equal(await shop(since("2026-10-17")), `Merchant Center ${clicks()}`, "half of the period before was read: not growth");
  assert.equal(await shop(since("2026-11-08")), `Merchant Center Merchant Center is read from 8 Nov 2026 on, so its earlier figures are missing here. ${clicks()}`);
  assert.equal(await page(since("2026-10-12")), "LinkedIn · Acme Impressions 6,000 Clicks 120 Reactions & comments 120 0 reposts Engagement rate 4.0%");
  assert.equal(await page({ old: posts(30, 60, 3000), ...since("2026-10-02") }), "LinkedIn · Acme Impressions 6,000 ↑100.0% good Clicks 120 ↑100.0% good Reactions & comments 120 ↑100.0% good 0 reposts Engagement rate 4.0% ↑100.0% good");

  const stopped = { from: "2026-09-02", to: "2026-11-20" };
  assert.equal(await shop({ read: stopped }, FAILED), `Merchant Center Merchant Center is read up to 20 Nov 2026, so its later figures are missing here. The latest try failed.${CHECK} ${clicks()}`, "the days since then are not a fall");
  assert.equal(await shop({ ...none, read: { from: "2026-08-01", to: "2026-10-20" } }), `Merchant Center Merchant Center is read up to 20 Oct 2026, so its later figures are missing here.${CHECK}`, "not one day of these dates");
});
