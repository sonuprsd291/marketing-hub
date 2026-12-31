/** Home, its Results tab and Leads & sales go by the rule of the other screens (test-screen-numbers.mjs): a period without data shows a dash and is compared with nothing, and a real 0 stays 0. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as groups from "../lib/client-groups.ts";
import * as reporting from "../lib/client-reporting.ts";
import * as services from "../lib/client-services.ts";
import * as format from "../lib/format.ts";
import { addTotals, emptyTotals } from "../lib/metrics.ts";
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
const linked = { gscSiteUrl: "sc-domain:acme.test", ga4PropertyId: "1", metaAdAccountId: "1", googleAdsCustomerId: "1" }, client = (id, o) => ({ id, name: id, currency: "INR", ...linked, ...o });
const SHOP = { businessType: "ecommerce" }, sold = (spend, purchases, purchaseRevenue) => ads(spend, 0, { purchases, purchaseRevenue });

const metrics = (figures) => {
  const totalsFor = async (id, source, period) => [source].flat().flatMap((s) => figures[id]?.[s]?.[period] ?? []).reduce(addTotals, emptyTotals());
  return { addTotals, emptyTotals, totalsFor, dailySeries: async () => [], toChart: () => [],
    // Like the database: a client without rows is not in the list.
    totalsByClient: async (source, period, ids) => new Map((await Promise.all(ids.map(async (id) => [id, await totalsFor(id, source, period)]))).filter(([, x]) => !dataRules.blank(x))) };
};
const queries = (clients) => ({ activeClients: async () => clients, findClient: async (id) => clients.find((c) => c.id === id), selectedClientId: async (sp) => sp.client, one: (v) => v });

// ─── Home and its Results tab ───────────────────────────
async function home(clients, figures, sp = {}) {
  const parts = { "@/components/ui": ui, "@/components/setup-notice": { SetupNotice: nothing }, "@/lib/metrics": metrics(figures) };
  const { default: Page } = load("app/(app)/dashboard/page.tsx", { ...parts,
    "@/components/home-results": load("components/home-results.tsx", { ...parts, "lucide-react": { ArrowRight: nothing }, "@/lib/today-rules": todayRules }), "@/lib/client-groups": groups, "@/lib/queries": queries(clients),
    "@/components/date-toolbar": { DateToolbar: nothing }, "@/components/data-coverage": { DataCoverage: nothing }, "@/components/ecommerce-dashboard": { EcommerceDashboard: nothing }, "@/components/today-panel": { TodayPanel: nothing, todayShow: nothing }, "@/components/alerts-history": { AlertsHistory: nothing }, "@/components/charts": { TrendChart: nothing },
    "@/lib/settings": { getSetting: async () => null, getIntegration: async () => null }, "@/lib/auth": { requireUser: async () => ({ userId: "1" }) },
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
  const clients = ["Both", "Stopped", "New", "No leads now"].map((name) => client(name)), figures = { Both: FULL, Stopped: only("before"), New: only("now"), "No leads now": { meta: { now: ads(4000, 0), before: ads(4000, 150) } } };
  const [total, falling] = (await home(clients, figures)).split(" Falling the most worth a look this week ");
  assert.match(total, /^Ad spend ₹40,000 .* Leads from ads 480 /);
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
});
test("Home, Results tab: the table by client, also for a client with several businesses and for a shop", async () => {
  const group = { clientGroup: "Group" }, clients = [client("Both"), client("Stopped"), client("New"), client("Zeros"), client("Shop", SHOP), client("Shop stopped", SHOP), client("X east", group), client("X west", group)];
  const shop = { meta: { now: sold(6000, 120, 90000), before: sold(7500, 150, 120000) } };
  const page = await home(clients, { Both: FULL, Stopped: only("before"), New: only("now"), Zeros: ZEROS, Shop: shop, "Shop stopped": only("before", shop), "X east": FULL, "X west": only("before") }, RESULTS);
  const row = (name, next) => page.split(/ Last sync /)[1].split(`${name} `)[1].split(` today`)[0].split(next ?? "\n")[0].trim(), busy = "₹18,000 ↓20.0% bad 240 leads / conv. ↓20.0% bad ₹75.00 600 ↓20.0% bad 2,400 ↓20.0% bad";
  assert.equal(row("Both"), busy);
  assert.equal(row("Stopped"), "— — — — —");
  assert.equal(row("New"), "₹18,000 240 leads / conv. ₹75.00 600 2,400");
  assert.equal(row("Zeros"), "₹4,000 ±0% 0 leads / conv. ±0% — 0 ±0% 2,400 ±0%");
  assert.equal(row("Shop"), "₹6,000 ↓20.0% bad 120 purchases ↓20.0% bad ₹50.00 — —");
  assert.equal(row("Shop stopped"), "— — — — —");
  // The total adds up whatever there is; the business without data shows a dash under it.
  assert.equal(row("Group 2 businesses", "X east"), "₹18,000 ↓60.0% bad 240 leads / conv. ↓60.0% bad ₹75.00 600 ↓60.0% bad 2,400 ↓60.0% bad");
  assert.equal(row("X east"), busy);
  assert.equal(row("X west"), "— — — — —");
});

// ─── Leads & sales, and the cards it shares with the client and LinkedIn pages ───
const days = (n, o) => ({ days: n, ...o }), profile = (n, calls, views) => days(n, { calls, websiteClicks: calls, directions: calls, views, searchViews: views, mapsViews: 0 });
const shopping = (clicks, impressions) => ({ clicks, impressions, adClicks: clicks, freeClicks: 0, conversions: 0, conversionValue: 0 }), posts = (n, clicks, impressions) => days(n, { impressions, clicks, likes: clicks, comments: 0, shares: 0 });
const cards = (extra) => load("components/lead-results.tsx", {
  "./move-arrow": { OutArrow: nothing }, "./ui": ui, "@/lib/client-integrations": { linksOf: async () => Object.keys(extra).map((provider) => ({ provider, config: { orgId: "1", name: "Acme" } })) }, "@/lib/crm-sync": {}, "@/lib/crm-attribution-math": {},
  "@/lib/gbp": { gbpSummary: async () => ({ ...extra.gbp, rating: { n: 0 }, waiting: [] }) }, "@/lib/merchant": { merchantSummary: async () => ({ ...extra.merchant, statuses: {}, issues: [] }) }, "@/lib/linkedin": { linkedinSummary: async () => ({ ...extra.linkedin, engagementRate: null, prevEngagementRate: null }) },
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
test("Leads & sales: 0 is real for what the client is after, and a dash for what may not be tracked", async () => {
  assert.equal(await leads(ZEROS), paid("₹4,000 ±0%", "0 ±0%", "—", GONE, GONE), "a lead client");
  assert.equal(await leads(ZEROS, SHOP), paid("₹4,000 ±0%", GONE, "—", "0 ±0%", GONE), "a shop");
  assert.equal(await leads({ meta: { now: ads(4000, 0), before: ads(4000, 80) } }), paid("₹4,000 ±0%", "0 ↓100.0% bad", "—", GONE, GONE), "leads that fell to 0");
  assert.equal(await leads({ meta: { now: sold(6000, 0, 0), before: sold(6000, 120, 90000) } }), paid("₹6,000 ±0%", "0 ±0%", "—", "0 ↓100.0% bad", "₹0.00 ↓100.0% bad"), "sales that fell to 0");
});
test("Business Profile, Merchant Center and LinkedIn: the same rule on every page that shows them", async () => {
  const see = async (extra) => (await seen(element(cards(extra).LeadResults, { client: client("a"), range: "now", prev: "before" }))).replaceAll(" · these dates", "").replace(/ Reviews & replies| No reviews yet\.| Clicks, reactions, comments, reposts ÷ impressions/g, "");
  const now = { gbp: profile(30, 120, 1200), merchant: shopping(240, 12000), linkedin: posts(30, 120, 6000) }, none = { gbp: profile(0, 0, 0), merchant: shopping(0, 0), linkedin: posts(0, 0, 0) }, zero = { gbp: profile(30, 0, 0), merchant: shopping(0, 12000), linkedin: posts(30, 0, 6000) };
  const both = (cur, old) => see(Object.fromEntries(Object.keys(cur).map((k) => [k, { cur: cur[k], old: old[k] }])));
  assert.equal(await both(now, none), "Google Business Profile Calls 120 Website clicks 120 Directions 120 Profile views 1,200 1,200 Search · 0 Maps Merchant Center Shopping clicks 240 240 ads · 0 free listings Impressions 12,000 LinkedIn · Acme Impressions 6,000 Clicks 120 Reactions & comments 120 0 reposts Engagement rate —", "nothing before: not called new");
  assert.equal(await both(zero, zero), "Google Business Profile Calls 0 ±0% Website clicks 0 ±0% Directions 0 ±0% Profile views 0 ±0% 0 Search · 0 Maps Merchant Center Shopping clicks 0 ±0% 0 ads · 0 free listings Impressions 12,000 ±0% LinkedIn · Acme Impressions 6,000 ±0% Clicks 0 ±0% Reactions & comments 0 ±0% 0 reposts Engagement rate —", "real zeros");
  assert.equal(await both(none, now), `Google Business Profile No data for these dates yet. Google publishes it 2–3 days late. Merchant Center Shopping clicks ${GONE} Impressions ${GONE} LinkedIn · Acme No LinkedIn data for these dates yet.`);
  assert.match(await both(zero, now), /Calls 0 ↓100\.0% bad .* Shopping clicks 0 ↓100\.0% bad .* Clicks 0 ↓100\.0% bad/, "a real fall to 0");
});
