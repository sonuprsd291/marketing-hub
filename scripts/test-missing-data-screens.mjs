/**
 * The other screens, the weekly email, the CSV and the AI's facts go by the rule of the main screens (test-screen-numbers.mjs): "No data", "Not connected",
 * "Too little data" and 0 are four different results. A period that sent nothing shows no number and is compared with nothing; a real 0 stays 0.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";
import { getTableName, isTable } from "drizzle-orm";
import { adviceStub } from "./fixtures/advice-stub.mjs";
import * as schema from "../lib/db/schema.ts";
import * as metricsFile from "../lib/metrics.ts";
import { kpiLines } from "../lib/jobs/reports.ts";
import { renderReportHtml } from "../lib/report-html.ts";
import { clientLines, withoutAiNotes } from "../lib/report-plain-rules.ts";

const root = fileURLToPath(new URL("..", import.meta.url)), packages = createRequire(import.meta.url), compiled = new Map();
const nothing = () => null, inside = ({ children }) => children, element = (type, props) => ({ type, props });
/** A module whose every export is this one function. */
const every = (f) => new Proxy({}, { get: (_, name) => (name === "then" ? undefined : f) });
const isFile = (path) => { try { return statSync(join(root, path)).isFile(); } catch { return false; } };
const compile = (file, source) => compiled.get(file) ?? compiled.set(file, vm.runInThisContext(`(function (exports, require) {${ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText}\n})`, { filename: file })).get(file);
/** Loads the Hub's own files. Only the ones named here get a stand-in; parts for the browser show what is inside them, and buttons do nothing. */
function hub(standIns) {
  const loaded = { ...standIns };
  const load = (file) => {
    if (loaded[file]) return loaded[file];
    const source = readFileSync(join(root, file), "utf8"), exports = (loaded[file] = /^["']use client/.test(source) ? every(inside) : /^["']use server/.test(source) ? every(nothing) : {});
    if (/^["']use (client|server)/.test(source)) return exports;
    compile(file, source)(exports, (id) => {
      if (id === "server-only") return {};
      if (id === "react/jsx-runtime") return { jsx: element, jsxs: element, Fragment: inside };
      if (id === "lucide-react") return every(nothing);
      if (!/^[@.]\.?\//.test(id)) return packages(id);
      const path = id.startsWith("@/") ? id.slice(2) : join(dirname(file), id);
      return load([".ts", ".tsx", "/index.ts", ""].map((end) => path + end).find((p) => loaded[p] || isFile(p)));
    });
    return exports;
  };
  return load;
}
/** What a person reads, as one line: "540 ↑5.9% good". `cell` hears of every table cell: its text and its classes. */
async function seen(node, cell = nothing) {
  const text = async (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return (await Promise.all(n.map(text))).join("");
    if (typeof n !== "object") return String(n);
    if (typeof n.type === "function") return text(await n.type(n.props));
    const inner = await text(n.props.children); if (n.type === "td") cell(inner, n.props.className ?? "");
    return ` ${inner} `;
  };
  return (await text(node)).replace(/\s+/g, " ").trim();
}
/** One card of a page, by its title and the title of the next. */
const between = (page, from, to) => page.split(`${from} `)[1].split(` ${to}`)[0];

// ─── Where the figures come from ────────────────────────
const NOW = { start: "2026-11-01", end: "2026-11-30" }, BEFORE = { start: "2026-10-02", end: "2026-10-31" }, isNow = (day) => day >= NOW.start, DATES = { range: "custom", ...NOW };
/** Answers every question about a table with these rows, or with the next list a function gives. */
const database = (rows = {}) => {
  const of = (table) => { const list = rows[getTableName(table)] ?? []; return typeof list === "function" ? list() : list; };
  const answer = (found) => new Proxy({}, { get: (_, name) => (name === "then" ? (ok, no) => Promise.resolve(found).then(ok, no) : (table) => answer(name === "from" && isTable(table) ? of(table) : found)) });
  return { ...schema, db: answer([]) };
};
const client = (o) => ({ id: "1", name: "Acme", currency: "INR", active: true, website: "https://acme.test", gscSiteUrl: "sc-domain:acme.test", ga4PropertyId: "1", metaAdAccountId: "1", googleAdsCustomerId: "1", ...o });
const t = (o) => ({ ...metricsFile.emptyTotals(), ...o });
/** Daily totals by source: { meta: { now, before } }. A period left out sent nothing. */
const totals = (figures, now = (range) => isNow(range.start)) => {
  const totalsFor = async (_, source, range) => [source].flat().flatMap((s) => figures[s]?.[now(range) ? "now" : "before"] ?? []).reduce(metricsFile.addTotals, metricsFile.emptyTotals());
  const dailySeries = async (_, sources, range) => sources.flatMap((source) => { const x = figures[source]?.[isNow(range.start) ? "now" : "before"]; return x ? [{ date: range.start, source, ...x }] : []; });
  return { ...metricsFile, totalsFor, sentFor: (...args) => metricsFile.sentFor(...args, totalsFor), dailySeries };
};
/** Search Console: { query, page, "query,page" } rows of [name, clicks, impressions, position] for each period. */
const google = (now, before) => async (_, q) => ((isNow(q.startDate) ? now : before)[q.dimensions.join()] ?? []).map(([keys, clicks, impressions, position]) => ({ keys: [keys].flat(), clicks, impressions, ctr: clicks / impressions, position }));
const settings = { getSetting: async () => null, setSetting: async () => {}, getIntegration: async () => null, SETTING_KEYS: {}, isConfigured: { smtp: async () => true }, agencyName: async () => "Agency" };
const edges = (c, o = {}) => ({
  "lib/db/index.ts": database(o.rows), "lib/metrics.ts": totals(o.figures ?? {}), "lib/settings.ts": settings, "lib/auth.ts": { getSession: async () => ({ userId: "1" }), requireUser: async () => ({ userId: "1" }) },
  "lib/queries.ts": { findClient: async () => c, selectedClientId: async () => c.id, activeClients: async () => [c], one: (v) => v }, "lib/asset-memo.ts": { memoAssets: (_, read) => read() },
  "lib/integrations/google.ts": { gscQuery: google(o.now ?? {}, o.before ?? {}) }, "components/data-coverage.tsx": every(nothing),
  "components/move-arrow.tsx": { ...every(nothing), Trend: ({ dir, good, children }) => [dir === "up" ? "↑" : "↓", children, good ? " good" : " bad"], OutArrow: nothing, SortArrow: nothing }, ...o.standIns,
});
const EMPTY = "— No data in this period";

// ─── Google profile ─────────────────────────────────────
const sent = (days, calls, directions, websiteClicks, views) => ({ days, calls, directions, websiteClicks, views, searchViews: views * 0.75, mapsViews: views * 0.25 }), NONE = sent(0, 0, 0, 0, 0);
async function profile(cur, old, branches = []) {
  const { GbpNumbers, GbpBranches } = hub({ ...edges(client()), "lib/gbp.ts": {}, "lib/gbp-profile.ts": {}, "lib/client-integrations.ts": {}, "lib/review-rules.ts": {} })("components/gbp-live.tsx");
  const s = { cur, old, branches, lifetime: { avg: 4.6, n: 80, fromGoogle: true }, waiting: 0, newReviews: 0, newAverage: null, rating: { avg: 4.6, n: 80, low: 0 }, flow: {} };
  if (branches.length) return seen(element(GbpBranches, { s, fixes: new Map(), fixHref: () => "" }));
  return /Calls .*?(?= Rating) | Seen .*|Google has not .*/g[Symbol.match](await seen(element(GbpNumbers, { client: client(), range: NOW, s, lastError: null, here: "", href: () => "" }))).map((x) => x.trim());
}
test("Google profile: a period without data is not 0 calls", async () => {
  const none = `Calls ${EMPTY} Directions ${EMPTY} Website clicks ${EMPTY}`, late = "Google has not sent any data for these dates. It publishes these numbers a few days late.", busy = sent(28, 40, 60, 24, 1000), last = sent(28, 50, 60, 20, 800);
  assert.deepEqual(await profile(busy, last), ["Calls 40 ↓20.0% bad Directions 60 ±0% Website clicks 24 ↑20.0% good", "Seen 1,000 times: 750 on Google Search, 250 on Maps. It was 800 before."]);
  assert.deepEqual(await profile(NONE, last), [none, `${late} Before, the profile was seen 800 times.`]);
  assert.deepEqual(await profile(NONE, NONE), [none, late]);
  assert.deepEqual(await profile(busy, NONE), ["Calls 40 Directions 60 Website clicks 24", "Seen 1,000 times: 750 on Google Search, 250 on Maps."], "nothing before: no change, and not called new");
  assert.deepEqual(await profile(sent(28, 0, 0, 0, 80), sent(28, 0, 5, 0, 80)), ["Calls 0 ±0% Directions 0 ↓100.0% bad Website clicks 0 ±0%", "Seen 80 times: 60 on Google Search, 20 on Maps. It was 80 before."], "real zeros");
});
test("Google profile, by branch: the same rule", async () => {
  const busy = sent(28, 40, 60, 24, 1000), last = sent(28, 50, 60, 20, 800), quiet = sent(28, 0, 0, 0, 9), branch = ([label, cur, old]) => ({ location: label, label, mapsUri: null, error: null, rating: 4.5, reviews: 9, cur, old });
  const text = await profile(NONE, NONE, [["Both", busy, last], ["Late", NONE, last], ["New", busy, NONE], ["Quiet", quiet, quiet], ["Empty", NONE, NONE]].map(branch));
  assert.deepEqual([...text.matchAll(/(Both|Late|New|Quiet|Empty) (.*?) 4\.5★/g)].map((m) => [m[1], m[2]]), [["Both", "40 was 50 60 was 60 24 was 20"], ["Late", "— was 50 — was 60 — was 20"], ["New", "40 60 24"], ["Quiet", "0 was 0 0 was 0 0 was 0"], ["Empty", "— — —"]]);
});

// ─── The channel reports ────────────────────────────────
const search = (clicks, impressions, position) => t({ clicks, impressions, positionSum: impressions * position }), ads = (o) => t({ spend: 4000, impressions: 90000, clicks: 1500, leads: 40, ...o });
async function reportPage(channel, now, before, o, google_ads = {}) {
  const source = channel === "seo" ? "gsc" : "meta", c = client(o);
  const { ChannelReports } = hub(edges(c, { figures: { [source]: { now, before }, google_ads }, standIns: { "components/ad-workflow.tsx": every(nothing) } }))("components/channel-reports.tsx");
  return seen(element(ChannelReports, { channel, searchParams: DATES }));
}
const report = async (...args) => /imported daily data (.*?) Performance over/.exec(await reportPage(...args))[1];
test("SEO report: no data, too little data and 0 are three different results", async () => {
  const last = search(510, 13500, 9.1), cards = (clicks, seen, ctr, position) => `Organic clicks ${clicks} Impressions ${seen} CTR ${ctr} Average position ${position}`;
  assert.equal(await report("seo", search(540, 13500, 8.3), last), cards("540 ↑5.9% good", "13,500 ±0%", "4.00%", "8.3"));
  assert.equal(await report("seo", search(540, 13500, 8.3)), cards("540", "13,500", "4.00%", "8.3"));
  assert.equal(await report("seo", search(1, 9, 3), last), cards("1 ↓99.8% bad", "9 ↓99.9% bad", "Too little data", "Too little data"));
  assert.equal(await report("seo", search(0, 1080, 32), search(0, 1080, 32)), cards("0 ±0%", "1,080 ±0%", "0.00%", "32.0"), "real zeros");
  assert.equal(await report("seo", t(), last), cards(EMPTY, EMPTY, EMPTY, EMPTY));
});
test("Ads report: the same rule, and no return of 0.00x for a client whose sales are not tracked", async () => {
  const cards = (spend, results, cost, roas) => `Ad spend ${spend} Leads / conversions ${results} Cost per lead ${cost} Platform purchase ROAS ${roas}`, shop = (now) => report("paid", now, ads(), { businessType: "ecommerce" });
  assert.equal(await report("paid", ads(), ads({ spend: 5000 })), cards("₹4,000 ↓20.0% bad", "40", "₹100", "—"));
  assert.equal(await report("paid", ads()), cards("₹4,000", "40", "₹100", "—"));
  assert.equal(await report("paid", ads({ leads: 0 }), ads()), cards("₹4,000 ±0%", "0", "—", "—"), "ads ran and nobody asked: a real 0, and no cost per lead");
  assert.equal(await report("paid", t(), ads()), cards(EMPTY, EMPTY, EMPTY, EMPTY));
  assert.equal(await shop(ads({ purchases: 20, purchaseRevenue: 16000 })), "Ad spend ₹4,000 ±0% Attributed purchases 20 Purchase CPA ₹200 Platform purchase ROAS 4.00x");
  assert.equal(await shop(ads()), "Ad spend ₹4,000 ±0% Attributed purchases 0 Purchase CPA — Platform purchase ROAS 0.00x", "a shop that sold nothing through ads");
});
test("SEO and Ads report: nothing connected is not the same as no data for these dates", async () => {
  const card = async (channel, o, now) => /imported daily data (.*?) (Latest Search Console|Platform attribution)/.exec(await reportPage(channel, now, undefined, o))[1];
  const late = "No imported data for this report period Choose covered dates or sync this client.", off = { metaAdAccountId: null, googleAdsCustomerId: null };
  assert.equal(await card("seo"), late);
  assert.equal(await card("seo", { gscSiteUrl: null }), "Acme has no Search Console property Add one");
  assert.equal(await card("paid"), late);
  assert.equal(await card("paid", { googleAdsCustomerId: null }), late, "one of the two accounts is enough");
  assert.equal(await card("paid", off), "Acme has no ad accounts Connect Meta or Google Ads");
  assert.match(await card("seo", { gscSiteUrl: null }, search(540, 13500, 8.3)), /^Organic clicks 540 /, "days stored while it was connected still show");
});
/** Google Ads beside Meta, with data in only one of the two periods: the sum is compared with nothing, and the account is named. */
const ONE_SIDED = { stopped: { before: ads() }, started: { now: ads() } }, NOTE = { stopped: "No data for Google Ads in this period", started: "No earlier data for Google Ads" };
test("Ads report: with data from only one of Meta and Google Ads in a period, the other is named in place of a rise or fall", async () => {
  const cards = async (google, o) => report("paid", ads(), ads({ spend: 5000 }), o, google), rest = (spend, leads) => `${spend} Leads / conversions ${leads} Cost per lead ₹100 Platform purchase ROAS —`;
  assert.equal(await cards(ONE_SIDED.stopped), `Ad spend ${rest(`₹4,000 ${NOTE.stopped}`, 40)}`);
  assert.equal(await cards(ONE_SIDED.started), `Ad spend ${rest(`₹8,000 ${NOTE.started}`, 80)}`);
  assert.equal(await cards({ now: ads(), before: ads({ spend: 5000 }) }), `Ad spend ${rest("₹8,000 ↓20.0% bad", 80)}`);
  assert.equal(await cards(ONE_SIDED.stopped, { googleAdsCustomerId: null }), `Ad spend ${rest("₹4,000 ↓20.0% bad", 40)}`, "this report is about the connected accounts only");
});

// ─── Orders & profit ────────────────────────────────────
/** Two orders of ₹2,000 in each period, loaded from 1 Oct; half of what is sold is product cost. `read`: the day of the last good read, when it was written down. */
async function profit(figures, { client: o, sp = DATES, outcome = "delivered", orders = 2, read } = {}) {
  const c = client({ businessType: "ecommerce", ...o }), order = (_, n) => ({ externalId: `${n}`, day: "2026-10-01", first: "2026-10-01", last: "2026-10-01", createdAt: new Date("2026-11-05T00:00:00Z"), outcome, payment: "prepaid", total: 2000, net: 2000, channel: "Direct", campaign: null, adRefs: [], items: [{ key: "a", title: "Item", qty: 1, sales: 2000 }] });
  const { default: Page } = hub(edges(c, { figures, rows: { store_orders: Array.from({ length: orders }, order) }, standIns: { "lib/settings.ts": { ...settings, getSetting: async (key) => (key.startsWith("profit_costs") ? JSON.stringify({ saved: true, productPct: 50 }) : key === "data_history:1:store_orders" && read ? JSON.stringify({ lastSuccess: `${read}T02:00:00.000Z` }) : null) }, "lib/site-connections.ts": { getConnections: async () => [{ provider: "shopify", syncOrders: true }] }, "lib/range-details.ts": { campaignsForRange: async () => ({ rows: [], errors: [] }) }, "lib/integrations/meta.ts": {} } }))("app/(app)/profit/page.tsx");
  return seen(await Page({ searchParams: sp }));
}
test("Orders & profit: ad spend that is unknown is not ₹0", async () => {
  const page = async (figures, o) => (await profit(figures, o)).replace(/.*what is left after ads\. (Result .*? Load latest orders )?/, "").replace(/ Orders placed .*? not counted yet/, "").replace(/ Cash on delivery vs prepaid .*/, "");
  const shown = (label, value, ratio, spend, lines) => `${label} ${value} Delivered orders only Delivered sales ₹4,000 ±0%${ratio} Ad spend ${spend} Where the money goes Delivered sales ₹4,000 Product cost −₹2,000${lines} ${label} ${value}`, loss = (spend) => shown("Profit after ads", "−₹2,000", " 1.0× ad spend", spend, " Ad spend −₹4,000"), before = (why) => shown("Profit before ad spend", "₹2,000", "", why, "");
  assert.equal(await page({ meta: { now: ads(), before: ads({ spend: 5000 }) } }), loss("₹4,000 ↓20.0% good"));
  assert.equal(await page({ meta: { now: ads() } }), loss("₹4,000"), "nothing before: no change");
  assert.equal(await page({ meta: { before: ads() } }), before(EMPTY));
  assert.equal(await page({}, { client: { metaAdAccountId: null, googleAdsCustomerId: null } }), before("— Not connected"));
  assert.equal(await page({ meta: { now: t({ impressions: 90 }), before: ads() } }), shown("Profit after ads", "₹2,000", "", "₹0 ↓100.0% good", ""), "ads were shown and cost nothing: a real 0");
});
test("Orders & profit: with data from only one of Meta and Google Ads in a period, ad spend is not up or down", async () => {
  const tile = async (google_ads, o) => between(await profit({ meta: { now: ads(), before: ads({ spend: 5000 }) }, google_ads }, o), "Ad spend", "Orders placed").split(" Ad spend ").at(-1);
  assert.equal(await tile(ONE_SIDED.stopped), `₹4,000 ${NOTE.stopped}`);
  assert.equal(await tile(ONE_SIDED.started), `₹8,000 ${NOTE.started}`);
  assert.equal(await tile(ONE_SIDED.stopped, { client: { googleAdsCustomerId: null } }), "₹4,000 Google Ads not connected");
  assert.equal(await tile({ now: ads(), before: ads({ spend: 5000 }) }), "₹8,000 ↓20.0% good");
});
test("Orders & profit: nothing delivered yet is a real ₹0, and dates without any order loaded are no loss", async () => {
  assert.match(await profit({ meta: { now: ads(), before: ads() } }, { outcome: "open" }), / Delivered sales ₹0 ±0% .* Orders placed 2 ±0% 0 delivered .* Still on the way 2 ₹4,000 not counted yet/);
  const early = await profit({ meta: { now: ads(), before: ads() } }, { sp: { range: "custom", start: "2026-08-01", end: "2026-08-31" } });
  assert.match(early, /ads\. No orders loaded for these dates Orders are loaded from 1 Oct 2026\. Choose later dates\.$/);
});
test("Orders & profit: a store that was read and had no orders is not a store nobody read, and days after the last read are missing", async () => {
  const page = async (o, figures = { meta: { now: ads(), before: ads({ spend: 5000 }) } }) => (await profit(figures, o)).split("what is left after ads. ")[1], ALL = "Orders are loaded ";
  assert.match(await page({ orders: 0 }), /^Orders not loaded yet They load by themselves every morning\./);
  const none = await page({ orders: 0, read: "2026-12-05" });
  assert.match(none, / Profit after ads −₹4,000 .* Delivered sales ₹0 .* Orders placed 0 0 delivered /, "read, and nobody ordered: a real 0");
  assert.doesNotMatch(none, RegExp(ALL)); assert.doesNotMatch(none, /Orders placed 0 (↓|±)/, "the days before were not read, so nothing is compared");
  assert.match(none, / No orders in these dates\. /, "the spend is above, only its campaigns are not there");
  assert.match(await page({ orders: 0, read: "2026-12-05" }, { meta: { now: t({ impressions: 90 }) } }), / No orders or ad spend in these dates\. /);
  const late = await page({ read: "2026-11-20" });
  assert.match(late, RegExp(`^(Result .* )?${ALL}up to 20 Nov 2026\\. Later days in this range are missing, but their ad spend is counted\\. `)); assert.doesNotMatch(late, /Orders placed 2 (↑|↓|±)/, "a part of the days is not compared with all of them before");
  assert.match(await page({ read: "2026-11-20", client: { metaAdAccountId: null, googleAdsCustomerId: null } }, {}), RegExp(`${ALL}up to 20 Nov 2026\\. Later days in this range are missing\\. `));
  assert.match(await page({ read: "2026-12-05" }), /Orders placed 2 ±0% /);
  assert.equal(await page({ read: "2026-10-20" }), "No orders loaded for these dates Orders are loaded up to 20 Oct 2026. Load the days since then to see these dates. Load latest orders");
  assert.match(await page({ read: "2026-11-20", sp: { range: "custom", start: "2026-09-01", end: "2026-11-30" } }), RegExp(`${ALL}from 22 Sep 2026 to 20 Nov 2026\\. Other days in this range are missing, but their ad spend is counted\\. `));
});

// ─── Weekly email about ads ─────────────────────────────
async function email(figures, o) {
  const c = client(o), mails = [];
  const { emailPaidDigest } = hub({ ...edges(c, { rows: { clients: [c] } }), "lib/metrics.ts": totals(figures, (range) => range.end === hub({})("lib/dates.ts").daysAgo(1)), "lib/settings.ts": { ...settings, getSetting: async () => "a@acme.test", SETTING_KEYS: { alertEmail: "" } }, "lib/email.ts": { sendEmail: async (m) => mails.push(m) }, "lib/notify-settings.ts": { emailWanted: async () => true } })("lib/paid-digest.ts");
  await emailPaidDigest();
  return mails.map((m) => m.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}
test("Weekly email: a week without data is not spend ₹0 with a fall of 100%", async () => {
  const about = async (figures, o) => (await email(figures, o)).map((mail) => /this week Acme (.*?)( 0 paid ideas waiting for approval)?$/.exec(mail)[1]);
  assert.deepEqual(await about({ meta: { now: ads(), before: ads({ spend: 5000, leads: 50 }) } }), ["Spend ₹4,000 (-20%) Leads: 40 (-20%) Cost per result ₹100 (before ₹100)"]);
  assert.deepEqual(await about({ meta: { before: ads() } }), ["No ad data this week. Check the connection. The week before: spend ₹4,000, leads 40."]);
  assert.deepEqual(await about({}), ["No ad data this week. Check the connection."]);
  assert.deepEqual(await about({ meta: { now: ads() } }), ["Spend ₹4,000 (no prior data) Leads: 40 (no prior data) Cost per result ₹100"]);
  assert.deepEqual(await about({ meta: { now: ads({ leads: 5 }), before: ads({ leads: 0 }) } }), ["Spend ₹4,000 (+0%) Leads: 5 (0 the week before) Cost per result ₹800 (before n/a)"], "a real 0 before");
  assert.deepEqual(await about({ meta: { before: ads({ purchases: 20 }) } }, { businessType: "ecommerce" }), ["No ad data this week. Check the connection. The week before: spend ₹4,000, purchases 20."]);
  assert.deepEqual(await email({}, { metaAdAccountId: null, googleAdsCustomerId: null }), [], "no ad account: nothing to report");
  // Meta ran in both weeks and Google Ads in one of them.
  const meta = { now: ads(), before: ads({ spend: 5000 }) }, said = (spend, leads, note) => [`Spend ${spend} (${note}) Leads: ${leads} (${note}) Cost per result ₹100`];
  assert.deepEqual(await about({ meta, google_ads: ONE_SIDED.stopped }), said("₹4,000", 40, "no data for Google Ads this week"));
  assert.deepEqual(await about({ meta, google_ads: ONE_SIDED.started }), said("₹8,000", 80, "no prior data for Google Ads"));
  assert.deepEqual(await about({ meta, google_ads: { now: ads(), before: ads({ spend: 5000 }) } }), ["Spend ₹8,000 (-20%) Leads: 80 (+0%) Cost per result ₹100 (before ₹125)"]);
});

// ─── A shop's client report ─────────────────────────────
test("A shop's report without an ads section still knows which ad account has no data, so its ad spend is not up or down", async () => {
  const c = client({ businessType: "ecommerce", reporting: { sections: ["ecommerce"], cadence: "both" } }), lastWeek = (range) => range.end === hub({})("lib/dates.ts").daysAgo(1), visits = t({ sessions: 900, purchases: 20, purchaseRevenue: 40000 });
  const row = async (google_ads) => {
    const load = hub({ ...edges(c), "lib/metrics.ts": totals({ ga4: { now: visits, before: visits }, meta: { now: ads(), before: ads({ spend: 5000 }) }, google_ads }, lastWeek) }), data = await load("lib/jobs/reports.ts").buildReportData(c, "weekly");
    assert.deepEqual([data.meta, data.googleAds], [undefined, undefined]);
    // A report is saved before it is drawn.
    const html = load("lib/report-html.ts").renderReportHtml({ agency: "Agency", footer: null, data: JSON.parse(JSON.stringify(data)), summary: "", clientName: c.name });
    return / (Ad spend .*?) Sales compared with ad spend .*?(No Google Ads data[^.]*\.|There are no Google Ads[^.]*\.|$)/.exec(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).slice(1);
  };
  assert.deepEqual(await row(ONE_SIDED.stopped), ["Ad spend ₹4,000 ₹9,000 —", "No Google Ads data available for this week."]);
  assert.deepEqual(await row(ONE_SIDED.started), ["Ad spend ₹8,000 ₹5,000 —", "There are no Google Ads figures from the week before to compare with."]);
  assert.deepEqual(await row({ now: ads(), before: ads({ spend: 5000 }) }), ["Ad spend ₹8,000 ₹10,000 −20.0%", ""]);
});

// ─── The facts the AI writes from ───────────────────────
const TERMS = (clicks, seen, position) => ({ query: [["acme search", clicks, seen, position], ["other search", 9, 900, 12]], page: [["https://acme.test/page", clicks, seen, position]] });
const advice = adviceStub();
const seo = (now, before) => ({ now, before, standIns: { "lib/advice.ts": advice["./advice"], "lib/target-keywords.ts": { targetKeywords: async () => [] }, "lib/integrations/meta.ts": { metaCampaignInsights: async () => [] }, "lib/jobs/sync.ts": { googleAdsCampaigns: async () => [] }, "lib/seo-anomaly-db.ts": { clientImpressionAnomaly: async () => null }, "lib/seo-safe.ts": { frozenPages: async () => new Map(), protectMerges: async (_, x) => x }, "lib/phrase-owners.ts": advice["./phrase-owners"] } });
const facts = async (channel, o) => hub(edges(client(), o))("lib/channel-data.ts").analysisFacts(client(), channel, NOW, BEFORE);
test("AI facts, Google search: without earlier data the clicks before are unknown, not 0", async () => {
  const before = (d) => [d.quickWins, d.strikingDistance, d.lowCtr, d.topKeywords, d.topPages].map((rows) => rows[0].prevClicks);
  const full = await facts("seo", seo(TERMS(40, 2000, 5), TERMS(60, 2000, 4)));
  assert.deepEqual(before(full), [60, 9, 60, 60, 60]); assert.equal(full.limitations, undefined); assert.equal(full.declining[0].prevClicks, 60);
  const first = await facts("seo", seo(TERMS(40, 2000, 5), {}));
  assert.deepEqual(before(first), [null, null, null, null, null]); assert.deepEqual(first.declining, []);
  assert.deepEqual(first.limitations, ["Previous period: NO DATA, so make no comparison and do not call the channel new or newly launched."]);
});
test("AI facts, ads: an account that sent nothing has no figures, and a client never reads the note about it", async () => {
  const of = async (figures) => { const d = await facts("paid", { ...seo({}, {}), figures }); return { sent: d.platforms.map((p) => [p.current?.spend ?? p.current, p.previous?.spend ?? p.previous]), notes: d.limitations }; };
  assert.deepEqual(await of({ meta: { now: ads(), before: ads({ spend: 5000 }) }, google_ads: { now: ads({ spend: 0 }), before: ads() } }), { sent: [[4000, 5000], [0, 4000]], notes: [] }, "a real 0 stays");
  const gaps = await of({ meta: { now: ads() }, google_ads: { before: ads() } });
  assert.deepEqual(gaps.sent, [[4000, null], [null, 4000]]);
  assert.match(gaps.notes[0], /^Meta Ads: Previous period: NO DATA, so make no comparison/); assert.match(gaps.notes[1], /^Google Ads: NO DATA imported for this period/);
  assert.deepEqual(gaps.notes.map(withoutAiNotes), ["Meta Ads: There are no earlier figures to compare with.", "Google Ads: no data available for this period."]);
});
test("Improve this page: clicks before that nobody measured are left out, and a failed read is an error, not zeros", async () => {
  const page = "https://acme.test/page", evidence = (o) => hub(edges(client(), o))("lib/refresh-candidates.ts").pageEvidence(client(), NOW, BEFORE, page);
  const full = await evidence(seo(TERMS(40, 2000, 5), TERMS(60, 2000, 4)));
  assert.equal(full.prevClicks, 60); assert.match(full.reasons[0], /^Clicks fell from 60 to 40/);
  const first = await evidence(seo(TERMS(40, 2000, 5), {}));
  assert.equal(first.prevClicks, null); assert.doesNotMatch(first.reasons.join(), /Clicks fell/);
  assert.equal((await evidence(seo({}, TERMS(60, 2000, 4)))).prevClicks, null, "not shown now, so not in the list its clicks before come from");
  const broken = seo({}, {}); broken.standIns["lib/integrations/google.ts"] = { gscQuery: async () => { throw Error("no access"); } };
  await assert.rejects(evidence(broken), /unavailable for these dates/);
});

// ─── Keyword insights and its CSV ───────────────────────
const SHOWN = { query: [["acme search", 30, 500, 5], ["other search", 10, 500, 8]], page: [["https://acme.test/page", 40, 1000, 6]], "query,page": [[["acme search", "https://acme.test/page"], 30, 500, 5]], device: [["MOBILE", 40, 1000, 6]], country: [["ind", 40, 1000, 6]] };
const LAST = { ...SHOWN, query: [["acme search", 20, 500, 9], ["other search", 20, 500, 8]], page: [["https://acme.test/page", 50, 1000, 7]], device: [["MOBILE", 50, 1000, 7]], country: [["ind", 50, 1000, 7]] };
const insight = (now, before) => { const o = seo(now, before); return edges(client(), { ...o, standIns: { ...o.standIns, "lib/tracked-keywords.ts": { trackedNow: null }, "lib/keyword-data.ts": { volumesFor: async () => new Map() } } }); };
const insights = async (now, before) => (await seen(element(hub(insight(now, before))("components/seo-insights.tsx").SeoInsightsPage, { searchParams: DATES }))).split(/ vs 2 Oct – 31 Oct 2026 /)[1];
test("Keyword insights: a period Google has no searches for is no 0 and no −100%, and nothing is new, lost or falling", async () => {
  const full = await insights(SHOWN, LAST), stopped = await insights({}, LAST), first = await insights(SHOWN, {}), empty = await insights({}, {});
  const start = (page) => page.split(" Search intent ")[0], note = (when) => `Google lists no searches for ${when}, so there is nothing to compare.`;
  const gone = `Keywords ranking ${EMPTY} Keywords on page one ${EMPTY} Brand share of clicks ${EMPTY} Pages getting clicks ${EMPTY} Keywords by Google position Export CSV How many search terms rank in each band. 1–3 — 4–10 — 11–20 — 21–50 — 51+ — Too little data: under 10 impressions, so no position —`;
  assert.equal(start(full), "Keywords ranking 2 ±0% with at least 1 impression Keywords on page one 2 ±0% 0 new · 0 dropped off · 10+ impressions only Brand share of clicks 75% 10 non-brand clicks Pages getting clicks 1 Add search volumes in Rankings for traffic value Keywords by Google position Export CSV How many search terms rank in each band, this period (dark) vs the previous period (light). 1–3 0 ±0% 4–10 2 ±0% 11–20 0 ±0% 21–50 0 ±0% 51+ 0 ±0% Too little data: under 10 impressions, so no position 0 ±0% 40 of 40 listed clicks come from page-one keywords.");
  assert.equal(start(stopped), `${note("1 Nov – 30 Nov 2026")} ${gone}`);
  assert.equal(start(empty), `${note("1 Nov – 30 Nov 2026 or 2 Oct – 31 Oct 2026")} ${gone}`);
  assert.equal(start(first), `${note("2 Oct – 31 Oct 2026")} Keywords ranking 2 with at least 1 impression Keywords on page one 2 10+ impressions only Brand share of clicks 75% 10 non-brand clicks Pages getting clicks 1 Add search volumes in Rankings for traffic value Keywords by Google position Export CSV How many search terms rank in each band. 1–3 0 4–10 2 11–20 0 21–50 0 51+ 0 Too little data: under 10 impressions, so no position 0 40 of 40 listed clicks come from page-one keywords.`);
  const rest = (page) => [["Why people search", "Position changes"], ["Position changes", "Brand vs non-brand"], ["Below typical = titles and descriptions to rewrite.", "Rewrite low-CTR titles"], ["Top pages", "Pages competing"], ["or no clear main page.", "Devices"], ["Devices", "Countries"], ["Countries", "Google hides rare"]].map(([from, to]) => between(page, from, to));
  const none = "No searches for these dates", days = "No data for these dates", split = (a, b) => `Keywords Clicks CTR Pos. Brand 1 30${a} 6.0% 5.0 Other 1 10${b} 2.0% 8.0`, spots = "Position Keywords Your CTR Typical 5 1 6.0% 6.0% 8 1 2.0% 3.2%", fine = "Nothing to fix Each search has one clear page.";
  const pages = (change) => `· 40 clicks on all pages Export CSV Page Clicks Impr. Pos. Keywords On page one Top keyword /page 40${change} 1,000 6.0 1 1 acme search #5`, place = (name, change) => `Clicks Share CTR Pos. ${name} 40${change} 100% 4.0% 6.0`;
  assert.deepEqual(rest(full).toSpliced(1, 1), [split(" ↑50.0% good", " ↓50.0% bad"), spots, pages(" ↓20.0% bad"), fine, place("Mobile", " ↓20.0% bad"), place("India", " ↓20.0% bad")]);
  assert.match(rest(full)[1], /^Export CSV Moved up · 1Dropped · 0New keywords · 0Lost keywords · 0 .* acme search 5 9 ↑4 good 30 ↑50\.0% good 500 /);
  assert.deepEqual(rest(first), [split("", ""), "Nothing to compare Google lists no searches for 2 Oct – 31 Oct 2026.", spots, pages(""), fine, place("Mobile", ""), place("India", "")]);
  assert.deepEqual(rest(stopped), [none, "Nothing to compare Google lists no searches for 1 Nov – 30 Nov 2026.", none, "Export CSV No pages with clicks in this period", none, days, days]);
});
test("Keyword insights: Google can hide every search of a small site and still list its pages", async () => {
  const page = await insights({ ...SHOWN, query: [], "query,page": [] }, LAST);
  assert.match(page, /^Google lists no searches for 1 Nov – 30 Nov 2026, so there is nothing to compare\. Keywords ranking — No data in this period .* Pages getting clicks 1 /);
  assert.match(page, / Top pages · 40 clicks on all pages .* \/page 40 ↓20\.0% bad /);
});
test("Keyword insights: searches that all showed under 10 times are too little data for page one, not 0", async () => {
  const RARE = { ...SHOWN, query: [["acme search", 1, 9, 2], ["other search", 0, 4, 3]] }, OFF = { ...SHOWN, query: [["acme search", 3, 500, 24]] };
  const parts = async (now, before) => { const page = await insights(now, before); return [between(page, "Keywords on page one", "Brand share of clicks"), /listed clicks/.test(page), between(page, "Below typical = titles and descriptions to rewrite.", "Rewrite low-CTR titles")]; };
  const none = "No search on page one had 10+ impressions", short = "Too little data No search had 10+ impressions";
  assert.deepEqual(await parts(RARE, LAST), [short, false, none]);
  assert.deepEqual(await parts(RARE, RARE), [short, false, none]);
  assert.deepEqual((await parts(SHOWN, RARE)).slice(0, 2), ["2 10+ impressions only", true], "nothing to compare with, and nothing is new");
  assert.deepEqual(await parts(OFF, OFF), ["0 ±0% 0 new · 0 dropped off · 10+ impressions only", true, none], "enough data and none on page one: a real 0");
});
test("The CSV of Keyword insights: a cell that is not known stays empty", async () => {
  const rows = async (now, before, type) => (await (await hub(insight(now, before))("app/api/seo/export/route.ts").GET(new Request(`https://hub.test/api/seo/export?${new URLSearchParams({ ...DATES, client: "1", type })}`))).text()).trim().split("\r\n").slice(1);
  assert.deepEqual(await rows(SHOWN, LAST, "queries"), ["acme search,30,500,6,5,20,9,brand,yes", "other search,10,500,2,8,20,8,other,no"]);
  assert.deepEqual(await rows(SHOWN, {}, "queries"), ["acme search,30,500,6,5,,,brand,yes", "other search,10,500,2,8,,,other,no"]);
  assert.equal((await rows({ ...SHOWN, query: [...SHOWN.query, ["third search", 4, 90, 6]] }, LAST, "queries"))[2], "third search,4,90,4.44,6,0,,other,no", "not shown before, with data for that period: 0 clicks is real");
  assert.deepEqual(await rows(SHOWN, LAST, "pages"), ["https://acme.test/page,40,50,1000,6,1,1,acme search,5"]);
  assert.deepEqual(await rows(SHOWN, {}, "pages"), ["https://acme.test/page,40,,1000,6,1,1,acme search,5"]);
  assert.deepEqual(await rows(SHOWN, LAST, "movers-improved"), ["acme search,5,9,4,30,20,500,500"]);
  for (const type of ["movers-gained", "movers-lost", "movers-declined"]) for (const [now, before] of [[SHOWN, {}], [{}, LAST]]) assert.deepEqual(await rows(now, before, type), [], type);
});

// ─── The share of clicks Google hides ───────────────────
/** Keyword insights for a site with 1,200 impressions: the number of searches with too few of them and the line under it, and the last line of the page. */
async function hiddenLines(clicks, cups, plates) {
  const figures = { gsc: { now: search(clicks, 1200, 5) } }, query = [["acme cups", ...cups, 5], ["paper plates", ...plates, 12]];
  const page = await seen(element(hub({ ...insight({ query }, {}), "lib/metrics.ts": totals(figures) })("components/seo-insights.tsx").SeoInsightsPage, { searchParams: DATES }));
  return [between(page, "so no position", "Search intent"), /Google hides rare searches for privacy: (.*?) here have no search named, so keyword totals stay below the site and page totals\. /.exec(page)?.[1]];
}
/** Search data for the same site, from the real store: what it says above the table. */
async function hiddenSentence(clicks, listed) {
  const row = { query: "acme cups", page: "https://acme.test/cups", country: "ind", volume: null, clicks: listed, impressions: 800, positionSum: 4000, total: 1, allClicks: listed, allImpressions: 800 };
  const rows = { gsc_facts: [row], gsc_fact_days: [{ days: 60, first: BEFORE.start, last: NOW.end, capped: 0, date: NOW.end }], metrics_daily: [{ clicks, impressions: 1200 }] };
  const { SearchData } = hub(edges(client(), { rows, standIns: { "lib/keyword-data.ts": { volumesFor: async () => new Map() } } }))("components/search-data.tsx");
  return / clicks and 800 impressions in this row\. (.*?), so searches never add up to the total\. /.exec(await seen(element(SearchData, { searchParams: { from: NOW.start, to: NOW.end } })))?.[1];
}
const onPageOne = "30 of 40 listed clicks come from page-one keywords.", inAll = (clicks, pct) => `The site had ${clicks} clicks in all; Google hides the searches behind ${pct}% of them.`;
for (const [name, clicks, [cups, plates], note, share, sentence] of [
  ["no clicks", 0, [0, 0], "0", "33% of impressions", "Google hides the searches behind 33% of impressions"],
  ["none hidden, a real 0%", 40, [30, 10], `0 ${onPageOne} ${inAll(40, 0)}`, "0% of clicks and 33% of impressions", "The site had 40 clicks in all: Google hides the searches behind 0% of clicks and 33% of impressions"],
  ["some hidden", 50, [30, 10], `0 ${onPageOne} ${inAll(50, 20)}`, "20% of clicks and 33% of impressions", "The site had 50 clicks in all: Google hides the searches behind 20% of clicks and 33% of impressions"],
  ["all hidden", 12, [0, 0], `0 ${inAll(12, 100)}`, "100% of clicks and 33% of impressions", "The site had 12 clicks in all: Google hides the searches behind 100% of clicks and 33% of impressions"],
]) {
  test(`Keyword insights, clicks Google hides: ${name}`, async () => assert.deepEqual(await hiddenLines(clicks, [cups, 500], [plates, 300]), [note, share]));
  test(`Search data, clicks Google hides: ${name}`, async () => assert.equal(await hiddenSentence(clicks, cups + plates), sentence));
}
test("Keyword insights, clicks Google hides: no clicks, and too few impressions for any position", async () => {
  assert.deepEqual(await hiddenLines(0, [0, 9], [0, 4]), ["2", "99% of impressions"], "no empty line, and no 0 in its place");
});

// ─── Search performance ─────────────────────────────────
test("Search performance: without data for a period nothing is new, and nothing is called fine", async () => {
  const cards = async (now, before) => {
    const o = seo(now, before), Page = hub(edges(client(), { ...o, standIns: { ...o.standIns, "components/bing-panel.tsx": every(nothing) } }))("app/(app)/seo/performance/page.tsx").default;
    return (await seen(await Page({ searchParams: DATES }))).split(" Clicks & impressions ")[1];
  };
  const full = await cards(TERMS(40, 2000, 5), TERMS(60, 2000, 4)), first = await cards(TERMS(40, 2000, 5), {}), steady = await cards(TERMS(40, 2000, 5), TERMS(40, 2000, 5)), stopped = await cards({}, TERMS(60, 2000, 4));
  const falling = (page) => between(page, "Pages to refresh", "Top queries"), top = (page) => /Top pages · selected dates Page Clicks Impr\. CTR Pos\. (.*?) Next step/.exec(page)[1];
  assert.equal(falling(full), "Page Clicks now Before Change /page 40 60 ↓33.3% bad"); assert.equal(top(full), "/page 40 ↓33.3% bad 2,000 2.00% 5.0");
  assert.equal(falling(steady), "No pages are declining significantly."); assert.equal(top(steady), "/page 40 ±0% 2,000 2.00% 5.0");
  assert.equal(falling(first), "Google has nothing for 2 Oct – 31 Oct 2026, so there is nothing to compare."); assert.equal(top(first), "/page 40 2,000 2.00% 5.0");
  assert.match(stopped, / No searches or pages for these dates Google has nothing for 1 Nov – 30 Nov 2026\. Its data is about 3 days behind\. Next step/); assert.doesNotMatch(stopped, /No obvious CTR problems|declining/);
});

// ─── The keyword and page tables ────────────────────────
/** Each search is also a page: [name, clicks, impressions, position]. */
const table = (...rows) => ({ query: rows, page: rows.map(([name, ...figures]) => [`https://acme.test/${name.replaceAll(" ", "-")}`, ...figures]) });
const SEARCHES = seo(table(["steady", 90, 1000, 5.2], ["rare now", 1, 9, 3], ["rare before", 8, 400, 6], ["exactly ten", 1, 10, 8], ["never clicked", 0, 1000, 15], ["first seen", 5, 200, 9.5]), table(["steady", 80, 900, 6.1], ["rare now", 1, 500, 41], ["rare before", 1, 9, 28], ["exactly ten", 1, 10, 9], ["never clicked", 0, 1000, 17]));
/** What one table says about each search or page, without its clicks and impressions: click rate, position, change. */
const lines = (page, from, to) => {
  const name = "(steady|rare.now|rare.before|exactly.ten|never.clicked|first.seen)";
  return Object.fromEntries([...between(page, from, to).matchAll(RegExp(`${name} [\\d,]+(?: [↑↓±][\\d.]+%(?: good| bad)?| new)? [\\d,]+ (.*?)(?= /?${name} |$)`, "g"))].map((m) => [m[1].replaceAll("-", " "), m[2]]));
};
const FEW = "Too little data Too little data", RATES = { steady: "9.00% 5.2", "rare now": FEW, "rare before": "2.00% 6.0", "exactly ten": "10.00% 8.0", "never clicked": "0.00% 15.0", "first seen": "2.50% 9.5" };
test("Search performance, its tables: under 10 impressions is too little data for a click rate or a position, and nothing is compared with one", async () => {
  const Page = hub(edges(client(), { ...SEARCHES, standIns: { ...SEARCHES.standIns, "components/bing-panel.tsx": every(nothing) } }))("app/(app)/seo/performance/page.tsx").default, few = [], page = await seen(await Page({ searchParams: DATES }), (text, className) => text.includes("Too little data") && few.push(className));
  assert.ok(few.length && !few.some((c) => c.includes("whitespace-nowrap")), "the words may wrap: on one line they push the position out of the card on a laptop");
  assert.deepEqual(lines(page, "Top queries · selected dates", "Top pages"), { ...RATES, steady: "9.00% 5.2 ↑0.9 good", "exactly ten": "10.00% 8.0 ↑1.0 good", "never clicked": "0.00% 15.0 ↑2.0 good" });
  assert.deepEqual(lines(page, "Quick wins — positions 4–7", "Striking distance"), { steady: "9.00% 5.2 ↑0.9 good", "rare before": "2.00% 6.0" }, "9 impressions before: not up 22 places");
  assert.deepEqual(lines(page, "Top pages · selected dates", "Next step"), RATES);
});
/** A client's own page. `standIns`: what answers in place of Google and Meta. */
async function clientPage(figures, o, found = SEARCHES, standIns = {}) {
  const c = client(o), { default: Page } = hub(edges(c, { ...found, figures, standIns: { ...found.standIns, "lib/queries.ts": { getClientOr404: async () => c }, ...Object.fromEntries(["client-header", "setup-notice", "lead-results", "ai-lessons-card"].map((part) => [`components/${part}.tsx`, every(nothing)])), ...standIns } }))("app/(app)/clients/[id]/page.tsx");
  return seen(await Page({ params: Promise.resolve({ id: "1" }), searchParams: DATES }));
}
test("A client's own page: the same for its top search terms, and for a sum with data from only one of Meta and Google Ads", async () => {
  const see = clientPage, meta = { now: ads(), before: ads({ spend: 5000 }) }, tiles = async (google_ads, o) => / (Ad spend .*?) Organic clicks /.exec(await see({ meta, google_ads }, o))[1], three = (...v) => `Ad spend ${v[0]} Leads / conv. ${v[1]} Cost per lead ${v[2]}`;
  assert.deepEqual(lines(await see({}), "Top search terms", "Recent reports"), RATES);
  assert.equal(await tiles({ now: ads(), before: ads({ spend: 5000 }) }), three("₹8,000 ↓20.0% bad", "80 ±0%", "₹100 ↓20.0% good"));
  assert.equal(await tiles(ONE_SIDED.stopped), three(...["₹4,000", "40", "₹100"].map((x) => `${x} ${NOTE.stopped}`)));
  assert.equal(await tiles(ONE_SIDED.started), three(...["₹8,000", "80", "₹100"].map((x) => `${x} ${NOTE.started}`)));
  assert.equal(await tiles(ONE_SIDED.stopped, { googleAdsCustomerId: null }), three(...["₹4,000", "40", "₹100"].map((x) => `${x} Google Ads not connected`)));
  assert.match(await see({ meta: { before: ads() } }), / Ad spend — No data in this period Leads \/ conv\. — No data in this period Cost per lead — No data in this period /);
  assert.match(await see({}, { metaAdAccountId: null, googleAdsCustomerId: null }), / Ad spend — Not connected Leads \/ conv\. — Not connected Cost per lead — Not connected /);
});

/** Google and Meta can't be read. */
const no = async () => { throw Error("no access"); }, UNREAD = { "lib/integrations/google.ts": { gscQuery: no }, "lib/integrations/meta.ts": { metaCampaignInsights: no }, "lib/jobs/sync.ts": { googleAdsCampaigns: no } };
test("A client's own page: lists that were read and are empty don't ask for a sync, and a list nobody could read is not called empty", async () => {
  const lists = async (...args) => / (Campaigns .*?) Recent reports /.exec(await clientPage({}, {}, ...args))[1], failed = "Unavailable right now";
  assert.equal(await lists(seo({}, {})), "Campaigns None to show for these dates No campaigns to show for these dates. Top search terms None listed Google lists no searches for 1 Nov – 30 Nov 2026.");
  assert.equal(await lists(seo({}, {}), UNREAD), `Campaigns ${failed} Google Ads and Meta Ads campaign details are unavailable for these dates. Check connections Top search terms ${failed} Search terms for these dates are unavailable right now. Check connections`);
  assert.match(await lists(), /Top search terms Most clicks: steady /);
});
test("Ads overview, one client: the same for its campaigns", async () => {
  const campaigns = async (standIns) => {
    const found = seo({}, {}), parts = ["ad-workflow", "paid-autopilot", "paid-data-gaps", "meta-ad-level"].map((part) => [`components/${part}.tsx`, every(nothing)]);
    return / (Campaigns .*?) Where the work stands /.exec(await seen(element(hub(edges(client(), { ...found, standIns: { ...found.standIns, ...Object.fromEntries(parts), ...standIns } }))("components/paid-overview.tsx").PaidOverview, { searchParams: DATES })))[1];
  };
  const off = (name) => `${name} campaign details are unavailable for this period. Check the connection or try again.`;
  assert.equal(await campaigns(), "Campaigns None to show for these dates No campaigns to show for these dates.");
  assert.equal(await campaigns(UNREAD), `Campaigns Unavailable right now ${off("Meta Ads")} ${off("Google Ads")}`);
});

// ─── Search data and local searches ─────────────────────
test("Search data: with too few days stored before, no row is new or changed", async () => {
  const row = (query, clicks, impressions, position, previous) => ({ query, clicks, impressions, ctr: (clicks / impressions) * 100, position, volume: null, intent: null, previous });
  const table = async (rows, notCompared) => {
    const store = { storeStatus: async () => ({ days: 60, target: 486, first: BEFORE.start, last: NOW.end, complete: true, capped: 0 }), exploreGsc: async (_, q) => (q.groupBy[0] === "country" ? { rows: [] } : { previous: BEFORE, notCompared, total: 2, sums: { clicks: 49, impressions: 990 }, rows, coverage: { complete: true }, hidden: null, note: "" }) };
    const { SearchData } = hub(edges(client(), { standIns: { "lib/gsc-store.ts": store, "lib/keyword-data.ts": { volumesFor: async () => new Map() } } }))("components/search-data.tsx");
    return (await seen(element(SearchData, { searchParams: { from: NOW.start, to: NOW.end, compare: "1" } }))).split(" in these 2 rows. ")[1].replace(/2 rows · .* Searches \/ mo Seen /, "").replace(/ Searches \/ mo: .*/, "");
  };
  assert.equal(await table([row("a search", 40, 900, 5, { clicks: 50, impressions: 900, position: 6 }), row("another", 9, 90, 8, null)], null), "a search 40 -10 900 4.4% 5.0 -1 — — another 9 new 90 new 10.0% 8.0 — —");
  const why = "Only 3 of the 30 days before are stored, so nothing is compared.";
  assert.equal(await table([row("a search", 40, 900, 5, { clicks: 5, impressions: 90, position: 6 }), row("another", 9, 90, 8, null)], why), `${why} a search 40 900 4.4% 5.0 — — another 9 90 10.0% 8.0 — —`);
});
test("Local searches: the same rule", async () => {
  const card = async (compared, prevClicks) => {
    const group = { place: "Acme Town", clicks: 4, prevClicks, impressions: 50, position: 6, before: null, close: 0, total: 1, searches: [], page: null, better: null, hasPage: true };
    const { LocalSearches } = hub(edges(client(), { standIns: { "lib/local-growth.ts": { localSearches: async () => ({ places: 1, lastDay: NOW.end, fair: { cur: NOW, prev: BEFORE, days: 30 }, compared, groups: [group], unseen: [] }) } } }))("components/local-growth.tsx");
    return (await seen(element(LocalSearches, { client: client(), range: NOW, prev: BEFORE, pagesHref: "" }))).split(" See the search ")[0];
  };
  const text = (dates, clicks) => `Near me and city searches 1 Nov – 30 Nov 2026${dates}. Website results, not the map. Position 1 is the top. Acme Town Clicks ${clicks} Times shown 50 Position 6.0`;
  assert.equal(await card(true, 5), text(", compared with 2 Oct – 31 Oct 2026", "4 ↓20.0% bad"));
  assert.equal(await card(true, 0), text(", compared with 2 Oct – 31 Oct 2026", "4 new"), "the days are stored, so 0 before is real");
  assert.equal(await card(false, null), text(". Too few days of 2 Oct – 31 Oct 2026 are stored to compare clicks", "4"));
});

// ─── Ads set-up and the line about data sources ─────────
test("Ads set-up: connected without any data yet is not ₹0, and not the same as not connected", async () => {
  const platform = (o) => ({ offered: true, connected: true, limit: null, data30: true, spend30: 4000, results30: 40, spend7: 900, results7: 9, spend3: 300, last: "30 Nov", stale: false, ...o }), none = { last: null, data30: false, spend30: 0, results30: 0 };
  const rows = async (meta, google) => {
    const facts = { meta: platform(meta), google: platform(google), currency: "INR", ecommerce: false }, { AdSetupPage } = hub(edges(client(), { standIns: { "lib/ad-workflow.ts": { adWorkflowFor: async () => new Map([["1", { states: [], facts }]]) } } }))("components/ad-workflow.tsx");
    return between(await seen(element(AdSetupPage, { searchParams: {} })), "Leads, 30 days", "Monthly budget");
  };
  assert.equal(await rows({}, none), "Meta Ads Working 30 Nov ₹4,000 40 Google Ads No data yet – – –");
  assert.equal(await rows({}, { ...none, last: "20 Oct" }), "Meta Ads Working 30 Nov ₹4,000 40 Google Ads No data in 30 days 20 Oct – –", "the latest data is older: no spend of ₹0.00");
  assert.equal(await rows({ spend30: 0, results30: 0 }, { ...none, connected: false }), "Meta Ads No spend yet 30 Nov ₹0.00 0 Google Ads Connect Google Ads – – –", "data arrives and nothing was spent: a real 0");
});
test("Data sources: nothing connected reads as two words, not one", async () => {
  const { DataCoverage } = hub({ "lib/source-state.ts": { sourceEntries: async () => [] } })("components/data-coverage.tsx");
  assert.equal(await seen(element(DataCoverage, { clientIds: ["1"], range: NOW })), "Data sources None connected yet");
});

// ─── Days nobody read ───────────────────────────────────
/** A source linked on 20 Oct. `read`: the day of its last good sync, null before the first one. */
const link = (provider, read, o) => ({ provider, clientId: "1", config: provider === "gbp" ? { location: "accounts/1/locations/1" } : {}, createdAt: new Date("2026-10-20T00:00:00Z"), lastSyncAt: read ? new Date(`${read}T02:00:00Z`) : null, lastError: null, ...o });
const linked = (...links) => ({ "lib/client-integrations.ts": { linksOf: async () => links, getLink: async (_, provider) => links.find((l) => l.provider === provider) } });
const FAILED = { lastError: "Sign in again." }, CHECK = "Check the connection", TODAY = new Date().toISOString().slice(0, 10);
/** Two branches, one of which Google refuses. */
const HALF = { config: { location: "accounts/1/locations/1", locations: JSON.stringify([{ location: "accounts/1/locations/1", title: "One", reviewCount: "0" }, { location: "accounts/1/locations/2", title: "Two", error: "No access." }]) } };

test("Leads & sales: days nobody read are missing, and only the days that were read can say that no leads came in", async () => {
  const lead = { origin: "dbs_suite", at: "2026-10-25", channel: "google_ads", campaign: null, createdAt: new Date("2026-11-05T00:00:00Z"), stageType: "open", value: 0, invoiced: 0, paid: 0 };
  const card = async (links, leads = []) => (await seen(element(hub(edges(client(), { rows: { crm_leads: leads }, standIns: linked(...links) }))("components/lead-results.tsx").LeadResults, { client: client(), range: NOW, prev: BEFORE }))).replace(/^Leads & sales · 1 Nov – 30 Nov 2026 From [^.]*?(?=No leads|The Business|IndiaMART (is|has|could)|Leads )/, "");
  const none = "No leads came in during these dates.", some = "No leads came in on the days that were read.", upTo = (day) => `The Business Suite is read up to ${day}, so its later leads are missing here.`;
  assert.equal(await card([link("dbs_suite", "2026-12-05")]), none);
  assert.equal(await card([link("dbs_suite", "2026-12-05", FAILED)]), none, "the latest try failed, and every one of these days was read before");
  assert.equal(await card([link("dbs_suite", null)]), `The Business Suite has not been read yet, so its leads are missing here. ${CHECK}`);
  assert.equal(await card([link("dbs_suite", null, FAILED)]), `The Business Suite could not be read, so its leads are missing here. ${CHECK}`);
  assert.equal(await card([link("dbs_suite", "2026-10-31")]), `${upTo("31 Oct 2026")} ${CHECK}`, "not one of these days was read");
  assert.equal(await card([link("dbs_suite", "2026-11-20", FAILED)]), `${some} ${upTo("20 Nov 2026")} The latest try failed. ${CHECK}`);
  assert.equal(await card([link("indiamart", "2026-12-05", { createdAt: new Date("2026-11-15T00:00:00Z") })]), `${some} IndiaMART is read from 8 Nov 2026 on, so its earlier leads are missing here.`, "nothing is wrong with the connection");
  assert.equal(await card([link("indiamart", "2026-12-05", { config: { pulledTo: "2026-11-20T00:00:00Z" } })]), `${some} IndiaMART is read up to 20 Nov 2026, so its later leads are missing here. ${CHECK}`, "it is read a week at a time and can be behind its last call");
  assert.equal(await card([link("dbs_suite", "2026-12-05"), link("indiamart", null)]), `${some} IndiaMART has not been read yet, so its leads are missing here. ${CHECK}`);
  // A new IndiaMART key on 25 November (lib/indiamart-rules.ts)
  const key = "2026-11-25T05:00:00.000Z", renewed = (gapFrom, o) => link("indiamart", "2026-12-05", { config: { keyAt: key, pulledTo: "2026-12-05T02:00:00.000Z", gapFrom }, ...o }), between = (day) => `IndiaMART is not fully read from ${day} to 25 Nov 2026, so leads from then can be missing here.`;
  assert.equal(await card([renewed("2026-11-10T05:00:00.000Z")]), `${some} ${between("10 Nov 2026")}`, "the old key stopped on the 10th, and the days between follow later");
  assert.equal(await card([renewed("2026-11-10T05:00:00.000Z", FAILED)]), `${some} ${between("10 Nov 2026")} The latest try failed. ${CHECK}`);
  assert.equal(await card([link("indiamart", "2026-11-10", { config: { keyAt: key, pulledTo: key, gapFrom: "2026-11-10T05:00:00.000Z" }, ...FAILED })]), `${some} IndiaMART is read up to 10 Nov 2026, so its later leads are missing here. The latest try failed. ${CHECK}`, "the first read with the new key failed");
  assert.equal(await card([link("indiamart", "2026-12-05", { config: { keyAt: key, accountAt: key, pulledTo: "2026-12-05T02:00:00.000Z", readFrom: "2026-11-18T05:01:00.000Z", gapFrom: "2026-11-18T05:01:00.000Z" } })]), `${some} IndiaMART is read from 25 Nov 2026 on, so its earlier leads are missing here. Those on 25 Nov 2026 can be missing too.`);
  assert.equal(await card([link("indiamart", null, { config: { keyAt: key, accountAt: key, pulledTo: key, readFrom: "2026-11-18T05:01:00.000Z", gapFrom: "2026-11-18T05:01:00.000Z" }, ...FAILED })]), `IndiaMART could not be read, so its leads are missing here. ${CHECK}`, "another account, and its first read failed");
  assert.match(await card([link("dbs_suite", "2026-12-05")], [lead]), /^Leads 1 1 still open /);
  assert.match(await card([link("dbs_suite", "2026-11-20")], [lead]), RegExp(`^${upTo("20 Nov 2026")} ${CHECK} Leads 1 1 still open `), "the leads that are there, and what is missing");
  assert.match(await card([link("dbs_suite", null, FAILED)], [lead]), RegExp(`^The Business Suite could not be read, so its leads are missing here. ${CHECK} Leads 1 1 still open `), "leads kept from the address it had before");
});

test("Merchant Center and LinkedIn on Leads & sales: an account or page nobody read shows no figures, and days that were not read are named", async () => {
  const sold = (clicks, impressions) => ({ clicks, impressions, adClicks: 0, freeClicks: clicks, conversions: 0, conversionValue: 0 }), posted = (days, clicks, impressions) => ({ days, impressions, clicks, likes: 0, comments: 0, shares: 0 });
  const see = async (l, standIns) => (await seen(element(hub(edges(client(), { standIns: { ...linked(l), ...standIns } }))("components/lead-results.tsx").LeadResults, { client: client(), range: NOW, prev: BEFORE }))).replace(" 1 Nov – 30 Nov 2026", "");
  const shop = (read, o = {}, cur = sold(40, 1000), old = sold(50, 800), statuses = { ELIGIBLE: 12 }) => see(link("merchant", read, { config: { accountId: "1", name: "Acme" }, ...o }), { "lib/merchant.ts": { merchantSummary: async () => ({ cur, old, statuses, issues: [], problemProducts: [] }), STATUS_LABEL: { ELIGIBLE: "Showing" }, issueLabel: (x) => x } });
  const page = (read, o = {}, cur = posted(30, 40, 1000), old = posted(30, 50, 800), rates = [0.04, 0.05]) => see(link("linkedin", read, { config: { orgId: "1", name: "Acme" }, ...o }), { "lib/linkedin.ts": { linkedinSummary: async () => ({ cur, old, engagementRate: rates[0], prevEngagementRate: rates[1] }) } });
  const NONE = [sold(0, 0), sold(0, 0), {}], QUIET = [posted(0, 0, 0), posted(0, 0, 0), [null, null]], rate = "Clicks, reactions, comments, reposts ÷ impressions";
  assert.equal(await shop("2026-12-05"), "Merchant Center · Shopping clicks 40 ↓20.0% bad 0 ads · 40 free listings Impressions 1,000 ↑25.0% good Showing: 12");
  assert.equal(await shop(null, {}, ...NONE), `Merchant Center · Merchant Center has not been read yet, so its figures are missing here. ${CHECK}`, "no figure, no dash that says there was no data, and not 0 products");
  assert.equal(await shop(null, FAILED, ...NONE), `Merchant Center · Merchant Center could not be read, so its figures are missing here. ${CHECK}`);
  assert.equal(await shop("2026-12-05", {}, ...NONE), `Merchant Center · Shopping clicks ${EMPTY} Impressions ${EMPTY}`, "read, and nothing came");
  // Linked on 10 February and on 20 January: a first read goes 90 days back, to 12 November and to 22 October.
  assert.equal(await shop("2027-02-10", { createdAt: new Date("2027-02-10T00:00:00Z") }), "Merchant Center · Merchant Center is read from 12 Nov 2026 on, so its earlier figures are missing here. Shopping clicks 40 0 ads · 40 free listings Impressions 1,000 Showing: 12", "nothing is wrong with the connection, and half a period is compared with nothing");
  assert.equal(await shop("2027-01-20", { createdAt: new Date("2027-01-20T00:00:00Z") }), "Merchant Center · Shopping clicks 40 0 ads · 40 free listings Impressions 1,000 Showing: 12", "these dates were read, the ones before only in part: no change");
  assert.equal(await shop("2026-11-20", FAILED), `Merchant Center · Merchant Center is read up to 20 Nov 2026, so its later figures are missing here. The latest try failed. ${CHECK} Shopping clicks 40 0 ads · 40 free listings Impressions 1,000 Showing: 12`);
  assert.equal(await page("2026-12-05"), `LinkedIn · Acme · Impressions 1,000 ↑25.0% good Clicks 40 ↓20.0% bad Reactions & comments 0 ±0% 0 reposts Engagement rate 4.0% ↓20.0% bad ${rate}`);
  assert.equal(await page(null, {}, ...QUIET), `LinkedIn · Acme · LinkedIn has not been read yet, so its figures are missing here. ${CHECK}`);
  assert.equal(await page(null, FAILED, ...QUIET), `LinkedIn · Acme · LinkedIn could not be read, so its figures are missing here. ${CHECK}`);
  assert.equal(await page("2026-12-05", {}, ...QUIET), "LinkedIn · Acme · No LinkedIn data for these dates yet.");
  assert.equal(await page("2027-01-20", { createdAt: new Date("2027-01-20T00:00:00Z") }), `LinkedIn · Acme · Impressions 1,000 Clicks 40 Reactions & comments 0 0 reposts Engagement rate 4.0% ${rate}`, "the rate is compared with nothing either");
});

test("Reviews on Leads & sales and on a client's page: unread is not none, and no new review is said only up to the last full sync", async () => {
  const line = async (profile, n = 0, newReviews = 0) => {
    const gbp = { gbpSummary: async () => ({ cur: NONE, old: NONE, rating: { avg: n ? 4.5 : null, n }, newReviews, waiting: [] }) }, text = await seen(element(hub(edges(client(), { standIns: { ...linked(profile), "lib/gbp.ts": gbp } }))("components/lead-results.tsx").LeadResults, { client: client(), range: NOW, prev: BEFORE }));
    return text.split("2–3 days late. ")[1];
  };
  assert.equal(await line(link("gbp", null)), "Reviews have not been read yet.");
  assert.equal(await line(link("gbp", null, FAILED)), "Reviews could not be read.");
  assert.equal(await line(link("gbp", "2026-12-05", HALF)), "Reviews could not be read for 1 of 2 branches.");
  assert.equal(await line(link("gbp", "2026-12-05")), "No reviews yet.");
  assert.equal(await line(link("gbp", "2026-11-20")), "No reviews up to 20 Nov 2026, the last full sync.");
  const rated = (rest) => `Rating 4.5★ from 25 reviews · ${rest} · all replied`;
  assert.equal(await line(link("gbp", "2026-12-05"), 25), rated("0 new in these dates"));
  assert.equal(await line(link("gbp", "2026-11-20"), 25), rated("last full sync 20 Nov 2026"));
  assert.equal(await line(link("gbp", "2026-11-20"), 25, 2), rated("2 new in these dates · last full sync 20 Nov 2026"));
});

const reviewed = (profile, { dates = [], waiting = [], target = null } = {}) => hub(edges(client(), { standIns: {
  ...linked(profile), "lib/settings.ts": { ...settings, getSetting: async () => target }, "lib/gbp-profile.ts": { profilePlaces: async () => [] }, "components/review-ask.tsx": every(nothing),
  "lib/gbp.ts": { gbpWaiting: async () => waiting, clientReviewLink: async () => ({ link: null, business: "Acme" }), branchReviewLinks: async () => [], gbpReviewFlow: async (_, at = new Date()) => hub({})("lib/review-rules.ts").reviewFlow(dates, at) },
  "lib/local-growth.ts": { reviewInsights: async () => ({ data: null, at: null, written: dates.length, added: 0, taskTitles: new Set() }) },
} }));
const ago = (n) => new Date(Date.now() - n * 86400000), dayAgo = (n) => hub({})("lib/dates.ts").prettyDate(hub({})("lib/dates.ts").daysAgo(n)), stopped = (n) => ({ lastSyncAt: ago(n), ...FAILED }), OVERVIEW = "See Overview";
test("Local → Reviews: nothing waits for a reply only once the reviews were read", async () => {
  const page = async (profile, o) => seen(element(reviewed(profile, o)("components/gbp-live.tsx").GbpReviews, { client: client(), here: "" }));
  const review = { name: "1", reviewer: null, rating: 5, comment: "", createdAt: ago(20), draft: null, branch: null }, replied = "Every review has a reply Get more reviews", late = `Last full sync: ${dayAgo(6)}. Newer reviews can be missing. ${OVERVIEW}`;
  assert.equal(await page(link("gbp", TODAY)), replied);
  assert.equal(await page(link("gbp", null)), `Reviews have not been read yet ${OVERVIEW}`);
  assert.equal(await page(link("gbp", null, FAILED)), `Reviews could not be read ${OVERVIEW}`);
  assert.equal(await page(link("gbp", TODAY, HALF)), `Reviews could not be read for 1 of 2 branches ${OVERVIEW}`);
  assert.equal(await page(link("gbp", TODAY, stopped(6))), `${late} ${replied}`);
  assert.match(await page(link("gbp", TODAY), { waiting: [review] }), /^1 review without a reply A Anonymous /);
  assert.match(await page(link("gbp", TODAY, stopped(6)), { waiting: [review] }), RegExp(`^1 review without a reply ${late} A Anonymous `));
  assert.match(await page(link("gbp", TODAY, HALF), { waiting: [review] }), RegExp(`^1 review without a reply 1 of 2 branches did not load fully\\. Newer reviews can be missing\\. ${OVERVIEW} A Anonymous `));
});
test("Local → Get more reviews: days after the last full sync are not days without a review", async () => {
  const card = async (profile, o) => (await seen(element(reviewed(profile, o)("components/gbp-live.tsx").ReviewGrowth, { client: client() }))).split(" How reviews arrive ")[1];
  // One a week, until the sync stopped 45 days ago.
  const weekly = Array.from({ length: 12 }, (_, i) => ago(46 + i * 7));
  assert.equal(await card(link("gbp", null)), `Reviews have not been read yet. ${OVERVIEW}`);
  assert.equal(await card(link("gbp", null, FAILED)), `Reviews could not be read. ${OVERVIEW}`);
  assert.match(await card(link("gbp", TODAY)), /^No reviews yet No Google reviews yet\. Start sending the review link to every customer\. Last 30 days 0 Last review None yet /, "read, and there are none");
  assert.match(await card(link("gbp", TODAY), { dates: weekly, target: "10" }), /^Stalled No new review for 46 days .* Last 30 days 0 Last review 46 days ago .* 0 of 10 this month /, "read to today, and they did stop");
  const behind = await card(link("gbp", TODAY, stopped(45)), { dates: weekly, target: "10" });
  assert.match(behind, RegExp(`^(Growing|Steady) Last full sync: ${dayAgo(45)}\\. Newer reviews can be missing, so this counts up to that day\\. ${OVERVIEW} .* 30 days to ${dayAgo(45)} 5 Last review read 46 days ago Usual gap 7 days `));
  assert.doesNotMatch(behind, /Stalled|No new review|this month/, "and a target for this month can't be judged");
});
test("Local → What customers say: no written reviews is a result only once they were read", async () => {
  const page = async (profile, o) => seen(element(reviewed(profile, o)("components/local-growth.tsx").ReviewInsights, { client: client() }));
  assert.equal(await page(link("gbp", null)), `Reviews have not been read yet. ${OVERVIEW}`);
  assert.match(await page(link("gbp", TODAY)), /^No written reviews in the last year\. At least 5 are needed /);
  assert.match(await page(link("gbp", TODAY, HALF), { dates: [ago(9)] }), /^Only 1 written review in the last year\. /);
  assert.match(await page(link("gbp", null, { config: {} })), /^Connect the Google Business Profile /, "not connected is not the same as none");
});
test("Local → Overview: the rating says why there are no reviews", async () => {
  const load = hub({ ...edges(client()), "lib/gbp.ts": {}, "lib/gbp-profile.ts": {}, "lib/client-integrations.ts": {} })("components/gbp-live.tsx");
  const tile = async (unread, n = 0) => / Rating (.*?) Google has not /.exec(await seen(element(load.GbpNumbers, { client: client(), range: NOW, s: { cur: NONE, old: NONE, branches: [], lifetime: { avg: n ? 4.6 : null, n, fromGoogle: n > 0 } }, lastError: null, unread, here: "", href: () => "" })))[1];
  assert.deepEqual([await tile(null), await tile("Reviews have not been read yet"), await tile("Reviews could not be read for 1 of 3 branches", 80)], ["— 0 reviews synced", "— Reviews have not been read yet", "4.6★ 80 reviews"]);
  const row = (label, reviews, error = null) => ({ location: label, label, mapsUri: null, error, rating: reviews ? 4.5 : null, reviews, cur: NONE, old: NONE });
  const counts = async (synced) => [...(await seen(element(load.GbpBranches, { s: { branches: [row("Busy", 9), row("New", 0), row("Refused", 0, "No access."), row("Late", 7, "No access.")] }, synced, fixes: new Map(), fixHref: () => "" }))).matchAll(/ (?:—|4\.5★) \((.*?)\)/g)].map((m) => m[1]);
  assert.deepEqual([await counts(true), await counts(false)], [["9", "0", "not read", "7"], ["9", "not read", "not read", "7"]]);
});

test("Local → Competitors: our own reviews and new reviews are only 0 when they were read", async () => {
  const page = async (mine, own = null) => { const row = { id: "1", name: "Rival", mapsUrl: "", gap: { now: { month: "2026-12", rating: 4.6, reviews: 510, checkedAt: new Date("2026-12-05T06:00:00Z") }, ratingGap: null, reviewGap: null, gained: { theirs: 30, mine, since: new Date("2026-11-05T06:00:00Z") }, text: "Your own rating hasn't loaded from Google yet." } };
    return seen(element(hub(edges(client(), { standIns: { ...linked(), "lib/local-growth.ts": { competitorNotes: async () => ({ month: "2026-12", branches: [{ id: "1", label: "Acme", short: "Acme", own, rows: [row], due: false, full: false }] }) } } }))("components/local-growth.tsx").LocalCompetitors, { client: client() })); };
  assert.match(await page(0), /\+30 reviews since 5 Nov[^,]*, you \+0 /); assert.match(await page(null), /\+30 reviews since 5 Nov[^,]*, yours were not read /);
  const mine = async (own) => / You (.*?) Rival /.exec(await page(0, own))[1]; assert.deepEqual([await mine({ avg: 4.6, n: 320 }), await mine({ avg: null, n: 0 }), await mine(null)], ["4.6★ 320 reviews", "— 0 reviews", "— Not read yet"]);
});

/** The client's report for November with one part: what its page says under that title (or that there is no data), the client's summary, and the lines the AI gets. */
const clientReport = (title, parts) => {
  const d = { type: "monthly", client: client(), period: NOW, previous: BEFORE, seoPeriod: NOW, social: { published: 0 }, alerts: [], ...parts }, html = renderReportHtml({ agency: "Agency", footer: null, data: d, summary: "", clientName: "Acme" });
  const plain = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " "), none = /No data available this period: [^.]*\./.exec(plain)?.[0];
  for (const line of kpiLines(d)) assert.doesNotMatch(withoutAiNotes(line), /unknown, not|NO DATA|[Dd]o not/, "a client never reads a note to the AI");
  return { page: none ?? plain.split(title)[1].split(/ Plain| Prepared/)[0].trim(), client: clientLines(d).join(" "), ai: kpiLines(d).join(" ") };
};
test("The client report: reviews nobody read are unknown, and nothing is compared with them", async () => {
  const busy = { views: 900, calls: 60, websiteClicks: 20, directions: 40, days: 30 }, star = { name: "accounts/1/locations/1/reviews/1", rating: 5 };
  const said = async (profile, now = [], before = now, branches = []) => {
    const lists = [now, before], rows = { gbp_daily: [{ day: NOW.end }], gbp_reviews: () => lists.shift() };
    const { localReport } = hub(edges(client(), { rows, standIns: { ...linked(profile), "lib/gbp-profile.ts": { profilePlaces: async () => [{ id: "1", label: "Acme" }] }, "lib/gbp.ts": { gbpSummary: async () => ({ cur: busy, old: busy, lifetime: { avg: null, n: 0 }, branches }) } } }))("lib/local-growth.ts");
    const local = await localReport(client(), NOW, BEFORE), x = clientReport("Google Business Profile", { local });
    return [/New reviews (.*)$/.exec(x.page)[1].trim(), x.client.split("profile views (no change). ")[1], /; ([^;]*?new reviews.*)$/.exec(x.ai)[1], local.branches.map((b) => b.newReviews)];
  };
  assert.deepEqual(await said(link("gbp", "2026-12-05")), ["0 0 —", "No new reviews.", "0 new reviews (previously 0).", []], "read, and there were none");
  assert.deepEqual(await said(link("gbp", "2026-12-05"), [star], [star, star]), ["5.0★ on average 1 2 −50.0%", "1 new review (2 the month before).", "1 new reviews (previously 2).", []]);
  // Google can refuse the reviews while it gives calls and views.
  const refused = { config: { location: "accounts/1/locations/1", error: "No access." }, ...FAILED };
  assert.deepEqual(await said(link("gbp", null, refused)), ["— — — Reviews could not be read.", "Reviews could not be read.", "new reviews unknown. Reviews could not be read: unknown, not 0.", []]);
  const late = "Reviews after 20 Nov 2026 can be missing";
  assert.deepEqual(await said(link("gbp", "2026-11-20", FAILED), [], [star]), [`— 1 — ${late}.`, `${late}.`, `new reviews unknown. ${late}: unknown, not 0.`, []]);
  assert.deepEqual(await said(link("gbp", "2026-11-20", FAILED), [star], [star, star]), [`5.0★ on average 1 2 — ${late}.`, `1 new review. ${late}.`, `1 new reviews. ${late}: unknown, not 0.`, []], "the one that was read, and no fall");
  const branch = (n, error = null) => ({ location: `accounts/1/locations/${n}`, label: `Branch ${n}`, rating: null, error, cur: busy, old: busy });
  const [, text, , counts] = await said(link("gbp", "2026-12-05", HALF), [], [], [branch(1), branch(2, "No access.")]);
  assert.deepEqual([text, counts], ["Reviews could not be read for 1 of 2 branches.", [0, null]], "0 for the branch that was read");
});
test("The client report: enquiries nobody read are not a month without enquiries", async () => {
  const lead = (n) => ({ page: "/page", channel: "seo", n, won: 0 });
  const said = async (links, now, before) => {
    const lists = [[lead(now)], [lead(before)], [{ origin: "dbs_suite", at: "2026-01-05" }]], rows = { crm_leads: () => lists.shift() };
    const pageLeads = await hub(edges(client(), { rows, standIns: linked(...links) }))("lib/page-leads.ts").pageLeadsFor(client({ gscSiteUrl: null }), NOW, BEFORE), x = clientReport("Enquiries by page", { pageLeads });
    return [x.page.split(" Page ")[0], x.client, x.ai];
  };
  const suite = (read, o) => link("dbs_suite", read, o), line = "Enquiries by landing page: ";
  assert.deepEqual(await said([suite("2026-12-05")], 6, 9), ["6 enquiries this period (9 before), 6 of them from search.", "**Enquiries by page:** 6 this month (9 the month before), 6 of them from search. Top pages: /page (6).", `${line}/page 6 (previous 9). Total 6 (previous 9), 6 of them from search.`]);
  assert.match((await said([suite("2026-12-05")], 0, 9))[0], /^0 enquiries this period \(9 before\)/, "read, and there were none");
  const late = "Enquiries after 20 Nov 2026 can be missing";
  assert.deepEqual(await said([suite("2026-11-20", FAILED)], 6, 9), [`6 enquiries this period (9 before), 6 of them from search. ${late}.`, `**Enquiries by page:** 6 this month, 6 of them from search. Top pages: /page (6). ${late}.`, `${line}/page 6. Total 6, 6 of them from search. ${late}: unknown, not 0.`]);
  for (const links of [[suite("2026-10-31", FAILED)], [suite(null)], []]) {
    const [page, text, ai] = await said(links, 0, 9);
    assert.deepEqual([page, text], ["No data available this period: Enquiries by page.", "**No data available for this month:** Enquiries by page."], "not read, or not connected any more"); assert.match(ai, RegExp(`^${line}NO DATA imported for this period `));
  }
});

test("Search data → Rich results: none is a result only for the days they were read for", async () => {
  const page = async (read, types = []) => {
    const store = { storeStatus: async () => ({ days: 60, target: 486, first: BEFORE.start, last: NOW.end, complete: true, capped: 0, appearance: read }), exploreGsc: async () => ({ rows: [] }), searchAppearances: async () => types, richDays: async () => read };
    const { SearchData } = hub(edges(client(), { standIns: { "lib/gsc-store.ts": store } }))("components/search-data.tsx");
    return seen(element(SearchData, { searchParams: { view: "appearance", from: NOW.start, to: NOW.end } }));
  };
  const text = async (read) => /(No rich results|Rich results were not read).*$/.exec(await page(read))[0], none = "Google showed no review stars, FAQ, product, video or other special results for this site";
  assert.equal(await text(30), `No rich results in these dates ${none} between 1 Nov 2026 and 30 Nov 2026.`);
  assert.equal(await text(10), `No rich results on the days that were read ${none} on the 10 of 30 days that were read.`);
  assert.equal(await text(0), "Rich results were not read for these dates It is not known whether Google showed any.");
  const stars = [{ code: "REVIEW_SNIPPET", name: "Review snippet", total: { clicks: 4, impressions: 90, ctr: 4.4, position: 5 }, pages: [], pageCount: 0 }], partial = /Rich results were read for 10 of the 30 days in this range; totals are partial\./;
  assert.match(await page(10, stars), partial); assert.doesNotMatch(await page(30, stars), /totals are partial/);
});
