/**
 * The Claude connector keeps "not connected", "not read yet", "no data", "too little data" and 0 apart (lib/mcp-number-rules.ts). What is not known is null
 * with a note that says why, nothing is compared with a period that sent nothing, and a real 0 stays 0. A client never reads one of these notes as it is.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";
import { getTableName, isTable } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import * as schema from "../lib/db/schema.ts";
import * as metricsFile from "../lib/metrics.ts";
import { hiddenShare } from "../lib/gsc-sync-math.ts";
import { kpiLines } from "../lib/jobs/reports.ts";
import * as rules from "../lib/mcp-number-rules.ts";
import { fairDates } from "../lib/seo-number-rules.ts";
import { renderReportHtml } from "../lib/report-html.ts";
import { withoutAiNotes } from "../lib/report-plain-rules.ts";
import { adviceStub } from "./fixtures/advice-stub.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), packages = createRequire(import.meta.url), compiled = new Map();
const isFile = (path) => { try { return statSync(join(root, path)).isFile(); } catch { return false; } };
const compile = (file) => compiled.get(file) ?? compiled.set(file, vm.runInThisContext(`(function (exports, require) {${ts.transpileModule(readFileSync(join(root, file), "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText}\n})`, { filename: file })).get(file);
/** Loads the Hub's own files. Only the ones named here get a stand-in. */
function hub(standIns) {
  const loaded = { ...standIns };
  const load = (file) => {
    if (loaded[file]) return loaded[file];
    const exports = (loaded[file] = {});
    compile(file)(exports, (id) => {
      if (id === "server-only") return {};
      if (!/^[@.]\.?\//.test(id)) return packages(id);
      const path = id.startsWith("@/") ? id.slice(2) : join(dirname(file), id);
      return load([".ts", ".tsx", "/index.ts", ""].map((end) => path + end).find((p) => loaded[p] || isFile(p)));
    });
    return exports;
  };
  return load;
}
const dialect = new PgDialect();
/** Answers a question about a table with these rows, or with what the function finds for the columns and values asked for. */
function database(rows = {}) {
  const ask = (q) => new Proxy({}, { get: (_, name) => {
    if (name === "then") return (ok, no) => Promise.resolve(typeof rows[q.table] === "function" ? rows[q.table](q) : rows[q.table] ?? []).then(ok, no);
    return (x) => ask(name === "select" ? { ...q, fields: Object.keys(x ?? {}) } : name === "from" && isTable(x) ? { ...q, table: getTableName(x) } : name === "where" && x ? { ...q, values: dialect.sqlToQuery(x).params } : q);
  } });
  return { ...schema, db: ask({ fields: [], values: [] }) };
}

const NOW = { start: "2026-11-01", end: "2026-11-30" }, BEFORE = { start: "2026-10-02", end: "2026-10-31" };
const ALL_READ = { from: "2026-08-01", to: "2026-12-10" };
const client = (o) => ({ id: "1", name: "Acme", currency: "INR", active: true, website: "https://acme.test", services: ["seo", "meta_ads", "social"], businessType: "lead_gen", gscSiteUrl: "sc-domain:acme.test", ga4PropertyId: null, metaAdAccountId: "1", googleAdsCustomerId: null, facebookPageId: "1", instagramAccountId: null, lastSyncedAt: new Date("2026-12-11T02:00:00Z"), ...o });
const SHOP = { businessType: "ecommerce" }, SEO_ONLY = { services: ["seo"], metaAdAccountId: null };
/** What every answer in this file said about missing figures: the last test reads them all. */
const SAID = new Set();
const keep = (x) => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (typeof v === "string" && /Note$/.test(k)) SAID.add(v); else keep(v); return x; };
const refused = async (answer, text) => assert.rejects(answer, (e) => { SAID.add(e.message); return e.constructor.name === "ToolError" && text.test(e.message); });
/** The connector's read tools with these stand-ins; `functions` replaces single functions of a real file. */
function connector(standIns, functions = {}, file = "lib/mcp-tools.ts") {
  const load = hub({ "lib/db/index.ts": database(), "lib/mcp-write.ts": {}, "lib/advice.ts": adviceStub()["./advice"], "lib/settings.ts": { getSetting: async () => null, setSetting: async () => {}, SETTING_KEYS: {}, isConfigured: {} }, ...standIns });
  for (const [path, f] of Object.entries(functions)) Object.assign(load(path), f);
  return load(file);
}
const readDays = (read = {}) => ({ "lib/data-history.ts": { daysRead: async () => new Map(Object.entries(read)) } });
const stored = { first: "2026-08-01", last: "2026-12-08", days: 130, target: 480, complete: false, appearance: 130 };

// ─── The rules ──────────────────────────────────────────
test("a missing figure or change says why", () => {
  const { NO_BEFORE, NO_NOW, NO_DATA, NOT_READ, periodNote, daysNote, changePct, clickShare, changeIn, periods, unknown, hide, dataNote } = rules;
  const day = new Date("2026-12-10"), read = { lastSyncAt: day, lastError: null }, never = { lastSyncAt: null, lastError: null }, failed = { lastSyncAt: null, lastError: "Sign in again." }, broken = { lastSyncAt: day, lastError: "Sign in again." };
  const both = { now: true, before: true }, first = { now: true, before: false }, gone = { now: false, before: true }, none = { now: false, before: false };
  assert.deepEqual([read, never, failed, broken].map((link) => periodNote(both, link)), [undefined, undefined, undefined, undefined], "nothing is missing");
  assert.deepEqual([read, never, failed, broken].map((link) => periodNote(first, link)), [NO_BEFORE, NO_BEFORE, NO_BEFORE, NO_BEFORE]);
  assert.deepEqual([read, broken].map((link) => periodNote(gone, link)), [NO_NOW, `${NO_NOW} The latest sync failed.`]);
  assert.deepEqual([undefined, read, never, failed, broken].map((link) => periodNote(none, link)), [NO_DATA, NO_DATA, NOT_READ, `${NOT_READ} The latest sync failed.`, `${NO_DATA} The latest sync failed.`]);
  assert.deepEqual([[30, 30], [27, 30], [30, 27]].map((d) => daysNote(...d)), [undefined, undefined, undefined], "a few days are no reason");
  assert.equal(daysNote(1, 30), "This period has data for 1 day, the one before for 30: missing days can explain part of a change.");
  assert.equal(daysNote(30, 20), "This period has data for 30 days, the one before for 20: missing days can explain part of a change.");
  assert.deepEqual([changePct(150, 100), changePct(0, 100), changePct(0, 0), changePct(5, 0)], [50, -100, null, null]);
  assert.deepEqual([clickShare(0, 0), clickShare(0, 40), clickShare(20, 50)], [null, 0, 20], "no clicks to take a share of, a real 0, and a share");
  const cur = { calls: 0, views: 30 }, old = { calls: 4, views: 20 };
  assert.deepEqual(periods(cur, old, both), { current: cur, previous: old });
  assert.deepEqual(periods(cur, old, gone), { current: null, previous: old, dataNote: NO_NOW });
  assert.deepEqual(periods(cur, old, first), { current: cur, previous: null, dataNote: NO_BEFORE });
  assert.deepEqual(changeIn(cur, old, both, ["calls", "views"]), { calls: -100, views: 50 }, "a real 0 is a real fall");
  assert.deepEqual([first, gone, none].map((has) => changeIn(cur, old, has, ["calls"])), [null, null, null]);
  assert.deepEqual(unknown(cur), { calls: null, views: null });
  assert.deepEqual([hide(cur, ["calls"], true), hide(cur, ["calls"], false)], [cur, { calls: null, views: 30 }]);
  assert.deepEqual([dataNote(undefined, false, null), dataNote("One.", undefined, "Two.")], [{}, { dataNote: "One. Two." }]);
});

test("only a day that was read can say 0", () => {
  const gap = (start, end, from, to) => rules.readGap("Orders are", { start, end }, { from, to }, "2026-12-20");
  const fine = { none: false, note: undefined }, late = "Orders are read up to 2026-11-10: later days are missing, not 0.", early = "Orders are read from 2026-11-10 on: earlier days are missing, not 0.";
  assert.deepEqual(gap("2026-11-01", "2026-11-30", "2026-11-01", "2026-11-30"), fine);
  assert.deepEqual(gap("2020-01-01", "2026-11-30", null, "2026-11-30"), fine, "read back to the very first one");
  assert.deepEqual(gap("2026-12-01", "2026-12-31", "2026-11-01", "2026-12-20"), fine, "days still to come are not missing");
  assert.deepEqual(gap("2026-11-01", "2026-11-30", "2026-10-01", "2026-11-10"), { none: false, note: late });
  assert.deepEqual(gap("2026-11-01", "2026-11-30", "2026-11-10", "2026-12-19"), { none: false, note: early });
  assert.deepEqual(gap("2026-11-01", "2026-11-30", "2026-11-10", "2026-11-20"), { none: false, note: "Orders are read from 2026-11-10 to 2026-11-20: other days are missing, not 0." });
  assert.deepEqual([gap("2026-11-11", "2026-11-30", "2026-10-01", "2026-11-10"), gap("2026-10-01", "2026-11-09", "2026-11-10", "2026-12-19")], [{ none: true, note: late }, { none: true, note: early }], "not one day was read");
  assert.equal(gap("2027-01-01", "2027-01-31", "2026-10-01", "2026-12-20").none, true);
  const between = (start, end, from) => rules.readGap("Orders are", { start, end }, { from, to: "2026-12-20", gap: { from: "2026-11-10", to: "2026-11-20" } }, "2026-12-20"), some = "Orders are not fully read from 2026-11-10 to 2026-11-20: those days are missing, not 0.";
  assert.deepEqual([between("2026-11-01", "2026-11-30", null), between("2026-11-12", "2026-11-15", null), between("2026-12-01", "2026-12-20", null)], [{ none: false, note: some }, { none: true, note: some }, fine]);
  assert.deepEqual(between("2026-11-01", "2026-11-30", "2026-11-05"), { none: false, note: `Orders are read from 2026-11-05 on: earlier days are missing, not 0. ${some}` });
});

// ─── Performance summary ────────────────────────────────
const sums = (source, o, daysWithData = 30) => ({ source, impressions: 0, clicks: 0, positionSum: 0, sessions: 0, users: 0, conversions: 0, spend: 0, leads: 0, revenue: 0, purchases: 0, purchaseRevenue: 0, daysWithData, ...o });
const SEARCH = sums("gsc", { clicks: 80, impressions: 1000, positionSum: 6000 }), SEARCH_BEFORE = sums("gsc", { clicks: 40, impressions: 800, positionSum: 6400 });
const ADS = sums("meta", { spend: 3000, impressions: 10000, clicks: 200, leads: 12 }), ADS_BEFORE = sums("meta", { spend: 2000, impressions: 8000, clicks: 100, leads: 10 });
const searchBefore = { clicks: 40, impressions: 800, ctrPct: 5, avgPosition: 8 }, adsBefore = { spend: 2000, impressions: 8000, clicks: 100, ctrPct: 1.25, cpc: 20, leads: 10, costPerLead: 200, purchases: 0, purchaseRevenue: 0, roas: null };
const silent = (dataNote, previous) => ({ ...(previous ? { previous } : {}), changePct: null, daysWithData: 0, dataNote });
/** Up to which day Google or Bing has sent figures ({ gsc: "2026-11-27" }); every day when left out. */
const sentUpTo = (until = {}) => ({ "lib/search-dates.ts": { searchDates: async (_, current, previous, source = "gsc") => fairDates(until[source], current, previous) } });
async function performance({ now = [], before = [], read, store, until, cut = [], ...o } = {}) {
  const tools = connector({ "lib/db/index.ts": database({ metrics_daily: (q) => (q.values.includes(NOW.start) ? now : q.values.includes(BEFORE.end) ? before : cut) }), ...readDays(read), ...sentUpTo(until), "lib/store-orders.ts": { storeOf: async () => (store ? { source: store } : null) } });
  const { paidTotal, sources, notConnected, plan } = keep(await tools.performance(client(o), NOW));
  return { paidTotal, sources, notConnected, plan };
}

test("performance: two periods with data keep their figures and the change", async () => {
  const x = await performance({ now: [SEARCH, ADS], before: [SEARCH_BEFORE, ADS_BEFORE], read: { meta: ALL_READ } });
  assert.deepEqual(x.sources, {
    gsc: { clicks: 80, impressions: 1000, ctrPct: 8, avgPosition: 6, changePct: { clicks: 100, impressions: 25, ctrPct: 60, avgPosition: -25 }, daysWithData: 30 },
    meta: { spend: 3000, impressions: 10000, clicks: 200, ctrPct: 2, cpc: 15, leads: 12, costPerLead: 250, purchases: 0, purchaseRevenue: 0, roas: null, changePct: { spend: 50, impressions: 25, clicks: 100, ctrPct: 60, cpc: -25, leads: 20, costPerLead: 25, purchases: null, purchaseRevenue: null, roas: null }, daysWithData: 30 },
  });
  assert.deepEqual([x.paidTotal, x.notConnected], [{ spend: 3000, leads: 12, costPerLead: 250 }, ["Google Analytics"]]);
  const zero = await performance({ now: [{ ...SEARCH, clicks: 0 }, { ...ADS, leads: 0 }], before: [SEARCH_BEFORE, ADS_BEFORE] });
  assert.deepEqual([zero.sources.gsc.clicks, zero.sources.gsc.changePct.clicks, zero.sources.meta.leads, zero.sources.meta.changePct.leads, zero.sources.meta.costPerLead, zero.paidTotal], [0, -100, 0, -100, null, { spend: 3000, leads: 0, costPerLead: null }], "a real 0 stays 0, and its fall is real");
});

test("performance: a period that sent nothing is not a fall, and the first one is not growth", async () => {
  const gone = await performance({ before: [SEARCH_BEFORE, ADS_BEFORE] }), first = await performance({ now: [SEARCH, ADS] }), none = await performance(), never = await performance({ lastSyncedAt: null });
  assert.deepEqual(gone.sources, { gsc: silent(rules.NO_NOW, searchBefore), meta: silent(rules.NO_NOW, adsBefore) });
  assert.deepEqual(Object.values(first.sources).map((s) => [s.clicks, s.changePct, s.dataNote]), [[80, null, rules.NO_BEFORE], [200, null, rules.NO_BEFORE]]);
  assert.deepEqual(none.sources, { gsc: silent(rules.NO_DATA), meta: silent(rules.NO_DATA) });
  assert.deepEqual(never.sources, { gsc: silent(rules.NOT_READ), meta: silent(rules.NOT_READ) });
  for (const x of [gone, none, never]) assert.deepEqual(x.paidTotal, { spend: null, leads: null, costPerLead: null, dataNote: "No ad data in this period: unknown, not 0." });
  assert.deepEqual((await performance({ before: [sums("meta", {})] })).sources.meta, silent(rules.NO_DATA), "rows with nothing but zeros are no data");
});

test("performance: while Google is behind, it is compared with as many days before as it has sent", async () => {
  const same = sums("gsc", { clicks: 36, impressions: 720, positionSum: 5760 }, 27), now = [{ ...SEARCH, daysWithData: 27 }, ADS], before = [SEARCH_BEFORE, ADS_BEFORE];
  const late = await performance({ now, before, cut: [same, ADS_BEFORE], until: { gsc: "2026-11-27" }, read: { meta: ALL_READ } });
  assert.deepEqual([late.sources.gsc.clicks, late.sources.gsc.changePct.clicks, late.sources.gsc.dataNote], [80, 122.2, "Google has sent figures up to 27 Nov 2026, so 1 Nov – 27 Nov 2026 is compared with 2 Oct – 28 Oct 2026."]);
  assert.deepEqual([late.sources.meta.changePct.spend, late.sources.meta.dataNote], [50, undefined], "the ads were read up to the last day");
  const nothing = await performance({ now, before, until: { gsc: "2026-11-27" }, read: { meta: ALL_READ } });
  assert.deepEqual([nothing.sources.gsc.changePct, nothing.sources.gsc.dataNote], [null, rules.NO_BEFORE], "nothing on those days before: no change, and no days named");
  const bing = await performance({ now: [sums("bing", { clicks: 5, impressions: 100 })], before: [sums("bing", { clicks: 9, impressions: 90 })], cut: [sums("bing", { clicks: 4, impressions: 80 }, 27)], until: { bing: "2026-11-27" } });
  assert.deepEqual([bing.sources.bing.changePct.clicks, bing.sources.bing.dataNote.slice(0, 37)], [25, "Bing has sent figures up to 27 Nov 20"]);
});

test("performance: ads that did not run are a real 0 only when every day was read", async () => {
  const paused = await performance({ before: [ADS_BEFORE], read: { meta: ALL_READ } }), behind = await performance({ before: [ADS_BEFORE], read: { meta: { from: "2026-08-01", to: "2026-11-10" } } });
  assert.deepEqual(paused.sources.meta, silent("No ads ran in this period, so nothing is compared.", adsBefore));
  assert.deepEqual(paused.paidTotal, { spend: 0, leads: 0, costPerLead: null, dataNote: "No ads ran in this period." });
  assert.equal((await performance({ read: { meta: ALL_READ } })).sources.meta.dataNote, "No ads ran in this period.");
  assert.equal(behind.sources.meta.dataNote, `${rules.NO_NOW} Meta Ads figures are read up to 2026-11-10: later days are missing, not 0.`);
  assert.deepEqual(behind.paidTotal.spend, null);
  const half = await performance({ now: [ADS], before: [ADS_BEFORE], read: { meta: { from: "2026-10-20", to: "2026-11-10" } } });
  assert.equal(half.sources.meta.dataNote, "Meta Ads figures are read from 2026-10-20 to 2026-11-10: other days are missing, not 0.", "the period before counts too: it is compared");
  assert.deepEqual(half.paidTotal, { spend: 3000, leads: 12, costPerLead: 250, dataNote: "Meta Ads figures are read up to 2026-11-10: later days are missing, not 0." });
  const google = { services: ["meta_ads", "google_ads"], googleAdsCustomerId: "1" };
  assert.equal((await performance({ ...google, now: [ADS] })).paidTotal.dataNote, "Meta Ads only: Google Ads sent no data in this period.");
  assert.equal((await performance({ ...google, now: [ADS], read: { google_ads: ALL_READ } })).paidTotal.dataNote, undefined, "Google Ads ran nothing: the total is complete");
});

test("performance: not connected, outside the plan, too little data and missing days each say so", async () => {
  const nothing = await performance({ gscSiteUrl: null, metaAdAccountId: null }), seo = await performance({ ...SEO_ONLY, now: [SEARCH], before: [SEARCH_BEFORE] });
  assert.deepEqual([nothing.sources, nothing.notConnected, nothing.paidTotal], [{}, ["Search Console", "Google Analytics", "Meta Ads"], { spend: null, leads: null, costPerLead: null, dataNote: "No ad account is connected: unknown, not 0." }]);
  assert.deepEqual([seo.paidTotal, seo.plan.paidAds, seo.notConnected], [null, "Not part of this client's plan, so there is no paidTotal.", ["Google Analytics"]]);
  const little = await performance({ ...SEO_ONLY, now: [sums("gsc", { impressions: 6, positionSum: 240 })], before: [SEARCH_BEFORE] });
  assert.deepEqual(little.sources.gsc, { clicks: 0, impressions: 6, ctrPct: null, avgPosition: null, changePct: { clicks: -100, impressions: -99.2, ctrPct: null, avgPosition: null }, daysWithData: 30, dataNote: "Too little data for a click rate or position." });
  const short = await performance({ ...SEO_ONLY, now: [{ ...SEARCH, daysWithData: 12 }], before: [SEARCH_BEFORE] });
  assert.deepEqual([short.sources.gsc.clicks, short.sources.gsc.dataNote], [80, rules.daysNote(12, 30)]);
});

test("performance: a shop's figures, and only the ones a source has", async () => {
  const sold = sums("meta", { spend: 3000, impressions: 10000, clicks: 200, purchases: 6, purchaseRevenue: 9000 }), orders = sums("shopify", { purchases: 9, purchaseRevenue: 13500 }), quiet = sums("shopify", {});
  const shop = await performance({ ...SHOP, store: "shopify", now: [sold, orders, sums("bing", { clicks: 5, impressions: 100 })], before: [sold, quiet] });
  assert.deepEqual(shop.paidTotal, { spend: 3000, purchases: 6, costPerPurchase: 500, purchaseRevenue: 9000, roas: 3 });
  assert.deepEqual(shop.sources.shopify, { purchases: 9, purchaseRevenue: 13500, changePct: { purchases: null, purchaseRevenue: null }, daysWithData: 30 }, "a month that was read without one order is a real 0");
  assert.deepEqual([shop.sources.bing.clicks, "spend" in shop.sources.bing, "clicks" in shop.sources.shopify], [5, false, false]);
  assert.deepEqual((await performance({ ...SHOP, store: "shopify" })).sources.shopify, silent(rules.NO_DATA));
  assert.equal((await performance({ ...SHOP, now: [{ ...sold, purchases: 0, purchaseRevenue: 0 }] })).paidTotal.roas, 0, "a shop whose ads sold nothing earned 0");
});

// ─── Which days were read ───────────────────────────────
test("the days ads, leads and orders were read for", async () => {
  const kept = (o) => [{ key: "data_history:1:meta", value: JSON.stringify(o) }];
  const ads = async (history, first) => (await connector({ "lib/db/index.ts": database({ settings: kept(history), metrics_daily: first ? [{ source: "meta", day: first }] : [] }) }, {}, "lib/data-history.ts").daysRead("1", ["meta", "google_ads"])).get("meta");
  assert.deepEqual(await ads({ lastSuccess: "2026-12-10T02:00:00Z" }), { from: "2026-10-11", to: "2026-12-09" }, "60 days back, up to the day before");
  assert.deepEqual(await ads({ lastSuccess: "2026-12-10T20:00:00Z" }), { from: "2026-10-12", to: "2026-12-10" }, "by the day in India");
  assert.deepEqual(await ads({ lastSuccess: "2026-12-10T02:00:00Z", linkedAt: "2026-10-01T02:00:00Z" }), { from: "2026-08-02", to: "2026-12-09" }, "the first sync went back too");
  assert.deepEqual(await ads({ lastSuccess: "2026-12-10T02:00:00Z" }, "2026-05-01"), { from: "2026-05-01", to: "2026-12-09" });
  assert.equal(await ads({ status: "error" }, "2026-05-01"), undefined, "no good read on record");

  const link = (o) => ({ provider: "dbs_suite", clientId: "1", config: {}, createdAt: new Date("2026-12-01"), lastSyncAt: new Date("2026-12-10T02:00:00Z"), lastError: null, ...o });
  const leads = async (links, first = []) => (await connector({ "lib/db/index.ts": database({ crm_leads: first }) }, {}, "lib/crm-sync.ts").leadDays(links)).map(({ from, to }) => [from, to]);
  assert.deepEqual(await leads([link(), link({ provider: "indiamart" })]), [["2025-10-27", "2026-12-10"], ["2026-11-24", "2026-12-10"]], "the Business Suite goes 400 days back, IndiaMART 7");
  assert.deepEqual(await leads([link({ provider: "indiamart", config: { pulledTo: "2026-12-05T10:00:00Z" } })], [{ origin: "indiamart", at: "2026-11-02" }]), [["2026-11-02", "2026-12-05"]], "IndiaMART can be behind its last call");
  assert.deepEqual(await leads([link()], [{ origin: "dbs_suite", at: "2025-01-15" }]), [["2025-10-27", "2026-12-10"]], "an older lead can be from the address the Business Suite had before");
  assert.deepEqual(await leads([link({ lastSyncAt: null })]), []);
  // A new IndiaMART key (lib/indiamart-rules.ts). Renewed on 5 December; the old one was read until 2 November.
  const im = async (config, o) => (await connector({ "lib/db/index.ts": database({ crm_leads: [{ origin: "indiamart", at: "2026-06-02" }] }) }, {}, "lib/crm-sync.ts").leadDays([link({ provider: "indiamart", config, ...o })])).map(({ from, to, gap }) => ({ from, to, gap }))[0];
  const key = "2026-12-05T10:00:00.000Z", old = "2026-11-02T10:00:00.000Z", first = "2026-11-28T10:01:00.000Z", now = "2026-12-10T02:00:00.000Z";
  assert.deepEqual(await im({ keyAt: key, pulledTo: key, gapFrom: old }), { from: "2026-06-02", to: "2026-11-02", gap: undefined }, "not read yet with the new key");
  assert.deepEqual(await im({ keyAt: key, pulledTo: now, gapFrom: old }), { from: "2026-06-02", to: "2026-12-10", gap: { from: "2026-11-02", to: "2026-12-05" } });
  assert.deepEqual(await im({ keyAt: key, pulledTo: now }), { from: "2026-06-02", to: "2026-12-10", gap: undefined }, "every day was read since");
  assert.deepEqual(await im({ keyAt: key, accountAt: key, pulledTo: now, readFrom: first, gapFrom: first }), { from: "2026-12-05", to: "2026-12-10", gap: { from: "2026-12-05", to: "2026-12-05" } }, "a first key, or one of another account: the stored leads say nothing about it");
  assert.deepEqual(await im({ keyAt: key, accountAt: key, pulledTo: now, readFrom: first }), { from: "2026-11-29", to: "2026-12-10", gap: undefined });
  assert.equal(await im({ keyAt: key, accountAt: key, pulledTo: key, readFrom: first, gapFrom: first }), undefined);

  const orders = (first, last, lastSuccess) => connector({ "lib/db/index.ts": database({ store_orders: [{ first, last }] }), "lib/settings.ts": { getSetting: async (key) => (key === "data_history:1:store_orders" && lastSuccess ? JSON.stringify({ lastSuccess }) : null) } }, {}, "lib/store-orders.ts").orderDays("1");
  assert.equal(await orders(null, null), null, "never read");
  assert.deepEqual(await orders(null, null, "2026-12-10T02:00:00Z"), { from: "2026-10-12", to: "2026-12-10" }, "read, and there were none");
  assert.deepEqual(await orders("2026-06-01", "2026-12-08", "2026-12-10T02:00:00Z"), { from: "2026-06-01", to: "2026-12-10" });
  assert.equal((await orders("2026-06-01", "2026-12-08")).from, "2026-06-01", "from before reads were written down");
});

// ─── Google profile, Merchant Center, LinkedIn ──────────
const seen = (days, calls, directions, websiteClicks, views) => ({ days, calls, directions, websiteClicks, views }), UNSEEN = seen(0, 0, 0, 0, 0);
const daysBack = (n) => new Date(Date.now() - n * 86400000), iso = (d) => d.toISOString().slice(0, 10);
const PLACE = { location: "accounts/1/locations/1", title: "Acme" }, UNREAD = "Reviews have not been read yet: unknown, not 0.";
/** Two branches, one of which Google refuses. */
const HALF = (reviewCount) => ({ locations: JSON.stringify([{ ...PLACE, reviewCount }, { location: "accounts/1/locations/2", title: "Acme Two", error: "No access." }]) });
async function profile({ cur = UNSEEN, old = UNSEEN, lifetime = { avg: 4.6, n: 80, fromGoogle: true }, branches = [], waiting = [], lastSyncAt = new Date(), lastError = null, config, range = NOW } = {}) {
  const flow = { last30: 3, last90: 9, prev90: 8, daysSinceLast: 4, typicalGap: 9, status: "steady", message: "3 in the last 30 days.", months: [] }, link = { config: { ...PLACE, ...config }, lastSyncAt, lastError };
  const gbp = { gbpSummary: async () => ({ cur, old, lifetime, rating: { low: 2 }, newReviews: 3, waiting, flow, branches }), gbpReviewFlow: async (_, at) => ({ ...flow, message: `Counted to ${iso(at)}.` }) };
  return keep(await connector({ "lib/gbp.ts": gbp, "lib/client-integrations.ts": { getLink: async () => link } }).googleBusiness(client(), range));
}
test("Google profile: no data is not 0 calls and a fall of 100%", async () => {
  const busy = seen(28, 40, 60, 24, 1000), last = seen(28, 50, 60, 20, 800), part = ({ current, previous, change, dataNote }) => ({ current, previous, change, dataNote });
  assert.deepEqual(part(await profile({ cur: busy, old: last })), { current: busy, previous: last, change: { calls: -20, websiteClicks: 20, directions: 0, views: 25 }, dataNote: undefined });
  assert.deepEqual(part(await profile({ cur: seen(28, 0, 0, 0, 80), old: last })).change, { calls: -100, websiteClicks: -100, directions: -100, views: -90 }, "real zeros");
  assert.deepEqual(part(await profile({ old: last })), { current: null, previous: last, change: null, dataNote: rules.NO_NOW });
  assert.deepEqual(part(await profile({ cur: busy })), { current: busy, previous: null, change: null, dataNote: rules.NO_BEFORE });
  assert.deepEqual(part(await profile()), { current: null, previous: null, change: null, dataNote: rules.NO_DATA });
  assert.equal((await profile({ cur: seen(12, 9, 9, 9, 90), old: last })).dataNote, rules.daysNote(12, 28));
  assert.equal((await profile({ old: last, lastError: "Sign in again." })).dataNote, `${rules.NO_NOW} The latest sync failed.`);
});
test("Google profile: reviews nobody read are not 0 reviews", async () => {
  const none = { avg: null, n: 0, fromGoogle: false }, never = await profile({ lifetime: none, lastSyncAt: null }), failed = await profile({ lifetime: none, lastSyncAt: null, lastError: "Sign in again." });
  assert.deepEqual([never.dataNote, never.rating, never.reviewFlow, never.waitingForReply], [rules.NOT_READ, { average: null, reviews: null, dataNote: UNREAD }, null, null]);
  assert.equal(failed.rating.dataNote, "Reviews could not be read: unknown, not 0. The latest sync failed.");
  const half = await profile({ lifetime: none, config: HALF("0") });
  assert.deepEqual([half.rating.reviews, half.waitingForReply, half.rating.dataNote], [null, null, "Reviews could not be read for 1 of 2 branches: unknown, not 0."], "the other branch has none");
  const empty = await profile({ lifetime: none });
  assert.deepEqual([empty.rating.average, empty.rating.reviews, empty.waitingForReply], [null, 0, []], "read, and there are none");
  const fresh = await profile(), behind = await profile({ lastSyncAt: new Date("2026-11-10T02:00:00Z"), lastError: "Sign in again." }), out = await profile({ lastSyncAt: new Date("2026-10-20T02:00:00Z") });
  assert.deepEqual([fresh.rating.newInRange, fresh.rating.dataNote, fresh.reviewFlow.countedTo, fresh.reviewFlow.summary], [3, undefined, undefined, "3 in the last 30 days."]);
  assert.deepEqual([behind.rating.newInRange, behind.rating.dataNote], [3, "Reviews are read up to 2026-11-10: later days are missing, not 0. The latest sync failed."]);
  assert.deepEqual([behind.reviewFlow.countedTo, behind.reviewFlow.summary], ["2026-11-10", "Counted to 2026-11-10."], "counted to today, reviews would seem to have stopped");
  assert.equal(out.rating.newInRange, null, "not one day of the range was read");
  const two = await profile({ branches: [{ label: "Acme One", address: "", cur: seen(28, 4, 0, 0, 9), old: UNSEEN, rating: null, reviews: 0, error: null }, { label: "Acme Two", address: "", cur: UNSEEN, old: UNSEEN, rating: null, reviews: 0, error: "No access." }] });
  assert.deepEqual(two.locations.map((l) => [l.current?.calls ?? null, l.previous, l.dataNote, l.reviews]), [[4, null, rules.NO_BEFORE, 0], [null, null, rules.NO_DATA, null]]);
});

// Made up: a review signed with a name and full of contact details.
const SIGNED = { name: "locations/1/reviews/1", rating: 2, reviewer: "Asha Rao", comment: "Nobody called me back.\nAsha Rao, +91 98765 43210, asha@mail.test https://mail.test/asha", createdAt: new Date("2026-11-20T09:00:00Z"), draft: null, branch: null };
const UNSIGNED = "Nobody called me back. [name], [phone], [email] [link]", PERSONAL = /Asha|Rao|98765|43210|mail\.test/;
const ANSWERED = { "lib/db/index.ts": database({ gbp_reviews: [{ ...SIGNED, rating: 5, reply: "Thank you, Asha! Please come again.", repliedAt: new Date("2026-11-21T09:00:00Z") }] }) };
test("Google profile: a waiting review leaves without the reviewer's name, phone number, email or link", async () => {
  const waiting = async (...reviews) => (await profile({ waiting: reviews.map((r) => ({ ...SIGNED, ...r })) })).waitingForReply;
  assert.deepEqual(await waiting({}, { rating: 4, draft: "Thank you, Asha.", branch: "Acme One" }), [
    { rating: 2, comment: UNSIGNED, date: "2026-11-20", hasDraft: false }, { rating: 4, comment: UNSIGNED, date: "2026-11-20", hasDraft: true, location: "Acme One" },
  ]);
  assert.deepEqual((await waiting({ reviewer: null, comment: "Call 98765 43210" }, { comment: null })).map((r) => r.comment), ["Call [phone]", ""], "an anonymous review, and one with stars only");
  const [number, name, long] = (await waiting({ comment: `${"a".repeat(492)} +91 98765 43210` }, { comment: `${"a".repeat(493)} Asha Rao` }, { comment: "a".repeat(900) })).map((r) => r.comment);
  assert.deepEqual([number, name, long], [`${"a".repeat(492)} [phone]`, `${"a".repeat(493)} [name]`, "a".repeat(500)], "cut at 500 after cleaning, so half a number or name never stays");
});
test("local reviews and work done leave the reviewer's name out too", async () => {
  const local = await connector({ "lib/client-integrations.ts": { getLink: async () => ({ config: PLACE, lastSyncAt: new Date(), lastError: null }) } }, { "lib/gbp.ts": { gbpWaiting: async () => [SIGNED] }, "lib/local-growth.ts": { reviewInsights: async () => ({ data: null, at: null, written: 0, added: 0 }) } }, "lib/mcp-local.ts").reviews(client());
  assert.equal(local.waitingForReply[0].review, UNSIGNED, "the same text as in the Google profile tool");
  const done = await connector(ANSWERED).workDone(client(), NOW);
  assert.deepEqual([done.total, done.summary, done.groups], [1, ["1 review answered"], [{ group: "Google reviews answered", items: [{ day: "2026-11-21", what: "Replied to a 5-star review", detail: "Thank you, [name]! Please come again." }] }]]);
  for (const answer of [local, done]) assert.doesNotMatch(JSON.stringify(answer), PERSONAL);
  const [{ items: [inReport] }] = (await connector(ANSWERED, {}, "lib/report-work.ts").allWorkFor("1", NOW)).groups;
  assert.deepEqual([inReport.what, inReport.detail], ["Replied to a 5-star review from Asha Rao", "Thank you, Asha! Please come again."], "the client's own report stays as it was");
});
test("a reply that spells the name another way than the account leaves without it, posted or drafted", async () => {
  const reply = "Dear Aasha Raau, sorry about this. Please call us.", left = "Dear [name], sorry about this. Please call us.", detail = (work) => work.groups[0].items[0].detail;
  const posted = { "lib/db/index.ts": database({ gbp_reviews: [{ ...SIGNED, reply, repliedAt: new Date("2026-11-21T09:00:00Z") }] }) };
  assert.equal(detail(await connector(posted).workDone(client(), NOW)), left);
  assert.equal(detail(await connector(posted, {}, "lib/report-work.ts").allWorkFor("1", NOW)), reply, "the client's own report stays as it was");
  const waiting = { "lib/db/index.ts": { ...schema, db: { query: { gbpReviews: { findFirst: async () => SIGNED } } } }, "lib/mcp-write.ts": { allowChange: async () => {} } };
  const drafted = await connector(waiting, { "lib/mcp-tools.ts": { resolveClient: async () => client() }, "lib/gbp.ts": { draftReviewReply: async () => reply } }, "lib/mcp-local.ts").draftReply({}, { client: "Acme", review: SIGNED.name });
  assert.equal(drafted.reply, left);
});
test("themes in reviews: neither the AI nor a quote gets the name of who wrote one", async () => {
  // Five signed reviews, and an AI that copies the first one word for word, as it is asked to.
  const rows = Array.from({ length: 5 }, (_, i) => ({ ...SIGNED, name: `${PLACE.location}/reviews/${i}` })), asked = [];
  const aiJson = async (system, user) => { asked.push(system, user); return { complaints: [{ theme: "No call back", reviews: [1, 2], quote: user.match(/^1\. \[2\/5\] (.*)$/m)[1], fix: "Call back the same day." }] }; };
  const standIns = { "lib/db/index.ts": database({ gbp_reviews: ({ fields }) => rows.map((r) => Object.fromEntries(fields.map((f) => [f, r[f]]))) }), "lib/ai.ts": { aiJson, brandContext: () => "Brand: Acme" }, "lib/gbp-profile.ts": { profilePlaces: async () => [{ location: PLACE.location, label: "Acme" }] } };
  const read = await connector(standIns, {}, "lib/local-growth.ts").readReviews(client());
  assert.deepEqual(read.complaints.map((t) => [t.count, t.quote]), [[2, UNSIGNED]]);
  assert.equal(asked.length, 2); assert.doesNotMatch(JSON.stringify([asked, read]), PERSONAL);
});
test("quotes saved with a name, before names were taken out, leave without it", async () => {
  const said = [SIGNED, { ...SIGNED, name: "locations/1/reviews/2", rating: 5, reviewer: "Vik", comment: "Kind people. Thanks, Vik" }], loaded = [];
  const reviews = ({ fields }) => { loaded.push(...fields); return said.map((r) => Object.fromEntries(fields.map((f) => [f, f === "n" ? said.length : r[f]]))); };
  const answer = async (data) => (await connector({ "lib/db/index.ts": database({ gbp_reviews: reviews, gbp_insights: [{ data, createdAt: new Date() }] }), "lib/client-integrations.ts": { getLink: async () => ({ config: PLACE, lastSyncAt: new Date(), lastError: null }) } }, { "lib/gbp.ts": { gbpWaiting: async () => [] } }, "lib/mcp-local.ts").reviews(client())).whatCustomersSay;
  const theme = (quote) => ({ theme: "Kind people", count: 2, quote, branch: null }), quotes = (d) => [...d.praise, ...d.complaints].map((t) => t.quote), saved = { read: 5, praise: [theme("Thanks, Vik")], complaints: [theme("Nobody called me back. Asha Rao,")], phrases: [] };
  assert.deepEqual(quotes(await answer(saved)), ["Thanks, [name]", "Nobody called me back. [name],"]); assert.ok(loaded.includes("reviewer"));
  loaded.length = 0; const now = await answer({ ...saved, praise: [theme("Thanks, [name]")], complaints: [], nameless: true });
  assert.deepEqual(quotes(now), ["Thanks, [name]"]); assert.ok(!loaded.includes("reviewer"), "saved without names: nothing to look up"); assert.equal(now.nameless, undefined);
});
test("report summaries: the AI is not told who wrote an answered review, and the client's own report still says it", async () => {
  const work = await connector(ANSWERED, {}, "lib/report-work.ts").allWorkFor("1", NOW);
  const data = { type: "monthly", client: { name: "Acme", currency: "INR", website: null }, period: NOW, previous: BEFORE, seoPeriod: NOW, social: { published: 0 }, alerts: [], work }, facts = kpiLines(data).join("\n");
  assert.match(facts, /1 review answered \(e\.g\. Replied to a 5-star review\)\./); assert.doesNotMatch(facts, PERSONAL);
  const html = renderReportHtml({ agency: "DBS", footer: null, data, summary: "", clientName: "Acme" });
  assert.equal(html.split("Replied to a 5-star review from Asha Rao").length - 1, 2, "in the short list at the top and in the full list");
});

/** An account or page linked for months and read every day, so for all of both periods. */
const LINKED = { createdAt: new Date("2026-06-01T02:00:00Z"), lastSyncAt: new Date("2026-12-10T02:00:00Z"), lastError: null };
const sold = (clicks, impressions) => ({ clicks, impressions, adClicks: 0, freeClicks: clicks, conversions: 0, conversionValue: 0 });
async function merchant({ cur = sold(0, 0), old = sold(0, 0), statuses = {}, issues = [], ...link } = {}) {
  const standIns = { "lib/merchant.ts": { merchantSummary: async () => ({ cur, old, statuses, issues, problemProducts: [] }), STATUS_LABEL: { ok: "Showing" }, issueLabel: (code) => code }, "lib/client-integrations.ts": { getLink: async () => ({ config: { accountId: "1", name: "Acme" }, ...LINKED, ...link }) } };
  const { current, previous, change, dataNote, products, problems, worstAffected } = keep(await connector(standIns).merchantCenter(client(SHOP), NOW));
  return { current, previous, change, dataNote, products, problems, worstAffected };
}
test("Merchant Center: no data is not 0 clicks, and products nobody read are not 0 products", async () => {
  const list = { products: { Showing: 12 }, problems: [], worstAffected: [] }, statuses = { ok: 12 };
  assert.deepEqual(await merchant({ cur: sold(30, 900), old: sold(40, 800), statuses }), { current: sold(30, 900), previous: sold(40, 800), change: { clicks: -25, impressions: 12.5 }, dataNote: undefined, ...list });
  assert.deepEqual(await merchant({ old: sold(40, 800), statuses }), { current: null, previous: sold(40, 800), change: null, dataNote: rules.NO_NOW, ...list });
  assert.deepEqual(await merchant({ cur: sold(30, 900), statuses }), { current: sold(30, 900), previous: null, change: null, dataNote: rules.NO_BEFORE, ...list });
  assert.deepEqual((await merchant({ cur: sold(0, 900), old: sold(40, 800) })).change, { clicks: -100, impressions: 12.5 }, "shown without a click: a real 0");
  assert.deepEqual(await merchant({ lastSyncAt: null }), { current: null, previous: null, change: null, dataNote: rules.NOT_READ, products: null, problems: null, worstAffected: null });
  assert.deepEqual(await merchant({ lastError: "Sign in again." }), { current: null, previous: null, change: null, dataNote: `${rules.NO_DATA} The latest sync failed.`, products: {}, problems: [], worstAffected: [] }, "read before, and there were none");
});

const posted = (days, impressions, clicks) => ({ days, impressions, clicks, likes: 0, comments: 0, shares: 0 });
async function page(cur, old, link = {}) {
  const standIns = { "lib/linkedin.ts": { linkedinSummary: async () => ({ cur, old, engagementRate: cur.impressions ? cur.clicks / cur.impressions : null, prevEngagementRate: old.impressions ? old.clicks / old.impressions : null }) }, "lib/client-integrations.ts": { getLink: async () => ({ config: { orgId: "1", name: "Acme" }, ...LINKED, ...link }) } };
  const { current, previous, change, dataNote, engagementRatePct } = keep(await connector(standIns).linkedinPage(client(), NOW));
  return [current, previous, change, dataNote, engagementRatePct];
}
test("LinkedIn: no data is not 0 impressions", async () => {
  const at = posted, NONE = at(0, 0, 0), busy = at(30, 400, 20), last = at(30, 500, 10);
  assert.deepEqual(await page(busy, last), [busy, last, { impressions: -20, clicks: 100 }, undefined, 5]);
  assert.deepEqual(await page(NONE, last), [null, last, null, rules.NO_NOW, null]);
  assert.deepEqual(await page(busy, NONE), [busy, null, null, rules.NO_BEFORE, 5]);
  assert.deepEqual(await page(NONE, NONE, { lastSyncAt: null }), [null, null, null, rules.NOT_READ, null]);
  assert.deepEqual(await page(at(30, 0, 0), last), [at(30, 0, 0), last, { impressions: -100, clicks: -100 }, undefined, null], "every day read, nobody saw it: a real 0");
});

test("Merchant Center and LinkedIn: days the linked account or page was not read for are named, and nothing is compared with them", async () => {
  // Its first good read goes 90 days back from `createdAt`: to 22 October, and to 12 November.
  const since = { createdAt: new Date("2027-01-20T02:00:00Z"), lastSyncAt: new Date("2027-01-20T02:00:00Z") }, later = { createdAt: new Date("2027-02-10T02:00:00Z"), lastSyncAt: new Date("2027-02-10T02:00:00Z") };
  const stopped = { lastSyncAt: new Date("2026-11-20T02:00:00Z"), lastError: "Sign in again." }, from = (what, day) => `${what} figures are read from ${day} on: earlier days are missing, not 0.`, upTo = (what) => `${what} figures are read up to 2026-11-20: later days are missing, not 0. The latest sync failed.`;
  const shop = async (link, cur = sold(30, 900), old = sold(4, 90)) => { const x = await merchant({ cur, old, ...link }); return [x.current?.clicks, x.previous?.clicks, x.change, x.dataNote]; };
  assert.deepEqual(await shop({}), [30, 4, { clicks: 650, impressions: 900 }, undefined], "every day of both periods was read: real growth");
  assert.deepEqual(await shop(since), [30, 4, null, from("Merchant Center", "2026-10-22")], "10 of the 30 days before were read: not growth");
  assert.deepEqual(await shop(stopped), [30, 4, null, upTo("Merchant Center")], "20 of these 30 days were read: not a fall");
  assert.deepEqual(await shop(later, sold(30, 900), sold(0, 0)), [30, undefined, null, `${rules.NO_BEFORE} ${from("Merchant Center", "2026-11-12")}`]);
  assert.deepEqual(await shop(stopped, sold(30, 900), sold(0, 0)), [30, undefined, null, `${rules.NO_BEFORE} ${upTo("Merchant Center")}`]);
  assert.deepEqual(await shop(stopped, sold(0, 0)), [undefined, 4, null, `${rules.NO_NOW} The latest sync failed. ${upTo("Merchant Center").replace(" The latest sync failed.", "")}`], "said once");
  const figures = async (link, cur = posted(30, 400, 20), old = posted(10, 50, 1)) => { const [now, before, change, note] = await page(cur, old, link); return [now?.impressions, before?.impressions, change, note]; };
  assert.deepEqual(await figures(since), [400, 50, null, from("LinkedIn", "2026-10-22")]);
  assert.deepEqual(await figures(stopped, posted(20, 300, 9), posted(30, 500, 10)), [300, 500, null, upTo("LinkedIn")]);
  assert.deepEqual(await figures({}), [400, 50, { impressions: 700, clicks: 1900 }, "This period has data for 30 days, the one before for 10: missing days can explain part of a change."], "every day was read, and LinkedIn sent fewer");
});

// ─── Leads and orders ───────────────────────────────────
const funnel = (leads, won = 0) => ({ leads, won, lost: 0, open: leads - won, wonValue: won * 100, invoiced: 0, paid: 0, winRate: null }), UNKNOWN_LEADS = { leads: null, won: null, lost: null, open: null, wonValue: null, invoiced: null, paid: null, winRate: null };
async function leads({ total = funnel(0), channels = [], links = [{}], read, ...o } = {}) {
  const all = links.map((l) => ({ provider: "dbs_suite", clientId: "1", config: {}, createdAt: new Date("2026-06-01"), lastSyncAt: new Date("2026-12-10"), lastError: null, ...l }));
  const tools = connector({ "lib/client-integrations.ts": { linksOf: async () => all }, ...readDays(read) }, { "lib/crm-sync.ts": { crmResults: async () => ({ total, channels, campaigns: [], origins: [] }) } });
  const x = keep(await tools.leadResults(client(o), NOW));
  return { total: x.total, dataNote: x.dataNote, channels: x.byChannel.map((c) => [c.channel, c.adSpend, c.adSpendNote]) };
}
test("leads: none is a real 0 only for days the source was read", async () => {
  const behind = { lastSyncAt: new Date("2026-11-10"), lastError: "Sign in again." }, missing = "The Business Suite's leads are read up to 2026-11-10: later days are missing, not 0. The latest sync failed.";
  assert.deepEqual(await leads({ total: funnel(8, 2) }), { total: funnel(8, 2), dataNote: undefined, channels: [] });
  assert.deepEqual(await leads(), { total: funnel(0), dataNote: undefined, channels: [] }, "read, and nobody asked");
  assert.deepEqual(await leads({ total: funnel(3), links: [behind] }), { total: funnel(3), dataNote: missing, channels: [] });
  assert.deepEqual(await leads({ links: [{ ...behind, lastSyncAt: new Date("2026-10-20") }] }), { total: UNKNOWN_LEADS, dataNote: missing.replace("11-10", "10-20"), channels: [] });
  assert.deepEqual(await leads({ links: [{ lastSyncAt: null }] }), { total: UNKNOWN_LEADS, dataNote: rules.NOT_READ, channels: [] });
  assert.equal((await leads({ total: funnel(3), links: [{}, { provider: "indiamart", lastSyncAt: null }] })).dataNote, "IndiaMART has not been read yet, so its leads are missing.");
  const joined = { provider: "indiamart", createdAt: new Date("2026-11-27") };
  assert.equal((await leads({ total: funnel(2), links: [joined] })).dataNote, "IndiaMART's leads are read from 2026-11-20 on: earlier days are missing, not 0.");
  assert.deepEqual((await leads({ links: [{ ...joined, createdAt: new Date("2026-12-09") }] })).total, UNKNOWN_LEADS);
  const renewed = (gapFrom, o) => ({ provider: "indiamart", config: { keyAt: "2026-12-05T10:00:00.000Z", pulledTo: "2026-12-10T02:00:00.000Z", gapFrom }, ...o }), between = (day) => `IndiaMART's leads are not fully read from ${day} to 2026-12-05: those days are missing, not 0.`;
  assert.deepEqual(await leads({ links: [renewed("2026-11-20T10:00:00.000Z")] }), { total: funnel(0), dataNote: between("2026-11-20"), channels: [] }, "none on the days that were read");
  assert.deepEqual(await leads({ links: [renewed("2026-10-15T10:00:00.000Z", { lastError: "Not now." })] }), { total: UNKNOWN_LEADS, dataNote: `${between("2026-10-15")} The latest sync failed.`, channels: [] }, "not one of these days was read with either key");
  const unread = { keyAt: "2026-12-05T10:00:00.000Z", pulledTo: "2026-12-05T10:00:00.000Z", readFrom: "2026-11-28T10:01:00.000Z", gapFrom: "2026-11-28T10:01:00.000Z" };
  assert.equal((await leads({ total: funnel(3), links: [{ provider: "indiamart", config: unread }] })).dataNote, "IndiaMART has not been read yet, so its leads are missing.", "the last sync was with another key");
  await refused(leads({ links: [] }), /no Business Suite or IndiaMART connected/);
});
test("leads: a channel without ad spend says why", async () => {
  const channel = (id, spend = null) => ({ channel: id, label: id, leads: 2, won: 0, lost: 0, winRate: null, wonValue: 0, paid: 0, spend, costPerLead: null, costPerSale: null, roas: null });
  const ads = async (list, o) => (await leads({ total: funnel(2), channels: list, ...o })).channels;
  assert.deepEqual(await ads([channel("meta_ads", 900), channel("organic_search")]), [["meta_ads", 900, undefined], ["organic_search", null, undefined]]);
  assert.deepEqual(await ads([channel("meta_ads")]), [["meta_ads", null, "No ad data in this period: unknown, not 0."]]);
  assert.deepEqual(await ads([channel("meta_ads")], { read: { meta: ALL_READ } }), [["meta_ads", null, "No ads ran in this period."]]);
  assert.deepEqual(await ads([channel("google_ads")]), [["google_ads", null, "The ad account is not connected: unknown, not 0."]]);
  assert.deepEqual(await ads([channel("meta_ads", 900)], { read: { meta: { from: "2026-11-10", to: "2026-12-10" } } }), [["meta_ads", 900, "Meta Ads figures are read from 2026-11-10 on: earlier days are missing, not 0."]]);
});

const money = (orders, delivered, sales, contribution) => ({ orders, placedValue: 0, delivered, returned: 0, cancelled: 0, pending: 0, pendingValue: 0, returnRate: null, sales, contribution });
async function orders({ total = money(10, 8, 8000, 3000), spend = 0, adsKnown = spend > 0, ready = true, days = ALL_READ, read, store = true, ...o } = {}) {
  const profit = { total, cod: total, prepaid: total, spend, adsKnown, ready, breakEven: null, campaigns: [], errors: [], firstDay: days?.from ?? null };
  const tools = connector({ "lib/store-orders.ts": { storeOf: async () => (store ? { source: "shopify" } : null), orderDays: async () => days, profitFor: async () => profit }, ...readDays(read) });
  const x = keep(await tools.orderProfit(client({ ...SHOP, ...o }), NOW));
  return { orders: x.total.orders, sales: x.total.deliveredSales, adSpend: x.total.adSpend, back: x.total.deliveredReturnOnSpend, after: x.profitAfterAds, before: x.profitBeforeAds, cod: x.cod.orders, dataNote: x.dataNote };
}
test("orders: unknown ad spend and days nobody read are not 0", async () => {
  const full = { orders: 10, sales: 8000, adSpend: 1000, back: 8, after: 2000, before: undefined, cod: 10, dataNote: undefined };
  assert.deepEqual(await orders({ spend: 1000 }), full);
  assert.deepEqual(await orders(), { ...full, adSpend: null, back: null, after: null, before: 3000, dataNote: "No ad data in this period: ad spend is unknown, not 0, so profitBeforeAds is given instead of profitAfterAds." });
  assert.deepEqual(await orders({ read: { meta: ALL_READ } }), { ...full, adSpend: 0, back: null, after: 3000, dataNote: "No ads ran in this period." });
  assert.match((await orders({ metaAdAccountId: null })).dataNote, /^No ad account is connected: ad spend is unknown, not 0, so/);
  assert.deepEqual(await orders({ ready: false }), { ...full, adSpend: null, back: null, after: null, dataNote: "No ad data in this period: ad spend is unknown, not 0." }, "without the shop's costs there is no profit either");
  assert.deepEqual(await orders({ spend: 1000, total: money(0, 0, 0, 0) }), { ...full, orders: 0, sales: 0, back: 0, after: -1000, cod: 0 }, "read, and nobody bought");
  const nothing = { orders: null, sales: null, adSpend: 1000, back: null, after: null, before: undefined, cod: null };
  assert.deepEqual(await orders({ spend: 1000, days: null, total: money(0, 0, 0, 0) }), { ...nothing, dataNote: "Orders are not loaded yet: unknown, not 0. They load every morning." });
  assert.deepEqual(await orders({ spend: 1000, days: { from: "2026-08-01", to: "2026-10-20" }, total: money(0, 0, 0, 0) }), { ...nothing, dataNote: "Orders are read up to 2026-10-20: later days are missing, not 0." });
  assert.deepEqual(await orders({ spend: 1000, days: { from: "2026-11-10", to: "2026-12-10" } }), { ...full, dataNote: "Orders are read from 2026-11-10 on: earlier days are missing, not 0. The ad spend of those days is counted, so profit reads too low." });
  await refused(orders({ store: false }), /no online store/);
});

// ─── Campaigns and posts ────────────────────────────────
test("campaigns and posts: an empty list says whether there was nothing or nobody looked", async () => {
  const campaigns = async (rows, o, platform) => keep(await connector({ "lib/db/index.ts": database({ campaign_stats: rows }) }).campaigns(client(o), platform));
  const row = { platform: "meta", name: "Campaign 1", status: "ACTIVE", spend: 500, impressions: 900, clicks: 9, leads: 0, purchases: 0, purchaseRevenue: 0, syncedAt: null }, one = (await campaigns([row])).campaigns[0];
  assert.deepEqual([one.spend, one.leads, one.costPerLead, one.roas], [500, 0, null, null], "no lead: no cost per lead, and its sales are not counted");
  assert.equal((await campaigns([row], SHOP)).campaigns[0].roas, 0, "a shop's campaign that sold nothing");
  assert.equal((await campaigns([])).dataNote, "No campaigns are stored from the latest sync: none ran, or the ad account could not be read.");
  assert.equal((await campaigns([], { metaAdAccountId: null })).dataNote, "No ad account is connected: unknown, not 0.");
  assert.equal((await campaigns([], {}, "google_ads")).dataNote, "Google Ads is not connected: unknown, not 0.");
  assert.equal((await campaigns([], SEO_ONLY)).inPlan, false);

  const posts = async (media, o) => { const { posts: n, dataNote, topPosts } = keep(await connector({ "lib/db/index.ts": database({ social_media: media }) }).socialResults(client(o))); return { n, dataNote, first: topPosts?.[0] }; };
  const post = (i, o) => ({ id: String(i), platform: "facebook", format: "image", postedAt: daysBack(10 + i), caption: "A post", permalink: null, views: 100, reach: 80, likes: 4 + i, comments: 0, shares: 0, saves: 0, ...o });
  assert.deepEqual([(await posts([post(1), post(2), post(3), post(4), post(5)])).n, (await posts([post(1), post(2), post(3), post(4), post(5)])).dataNote], [5, undefined]);
  assert.match((await posts([1, 2, 3, 4, 5].map((i) => post(i, { saves: null })))).dataNote, /^An empty figure is one Meta does not give for that post/);
  assert.deepEqual(await posts([]), { n: null, dataNote: "No post results are stored from the last 120 days: nothing was posted, or they were not read.", first: undefined });
  assert.deepEqual(await posts([], { facebookPageId: null }), { n: null, dataNote: "No Facebook page or Instagram account is connected: unknown, not 0.", first: undefined });
});

// ─── Search Console ─────────────────────────────────────
const store = (functions) => ({ "lib/gsc-store.ts": { storeStatus: async () => stored, ...functions } });
const hit = (query, clicks, impressions, position, previous = null) => ({ query, clicks, impressions, ctr: impressions ? (clicks / impressions) * 100 : 0, position, previous });
const found = (rows, o) => ({ rows, total: rows.length, sums: { clicks: 0, impressions: 0 }, hidden: null, coverage: {}, notCompared: null, previous: BEFORE, offset: 0, limit: 500, note: "Search rows.", ...o });
const SEARCHES = [hit("a search", 12, 300, 4.2, { clicks: 10, impressions: 250, position: 5 }), hit("other search", 3, 60, 8), hit("rare search", 0, 4, 40)], FEW_DAYS = { notCompared: "Only 3 of the 30 days before are stored." };
test("search data: a search that did not show before had 0, but days nobody stored are unknown", async () => {
  const ask = async (o, a) => keep(await connector({}, store({ exploreGsc: async () => found(SEARCHES, o) })).searchData(client(), { ...NOW, compare: true, ...a }));
  const short = (x) => x.rows.map((r) => [r.query, r.clicks, r.position, r.previous?.clicks, r.dataNote]), csv = async (o) => (await ask(o, { format: "csv" })).csv.replaceAll('"', "").trim().split(/\r?\n/).slice(1).map((line) => line.split(",").slice(-3).join("|"));
  assert.deepEqual(short(await ask()), [["a search", 12, 4.2, 10, undefined], ["other search", 3, 8, 0, undefined], ["rare search", 0, null, 0, "Too little data"]]);
  assert.deepEqual(short(await ask(FEW_DAYS)).map((r) => r[3]), [undefined, undefined, undefined]);
  assert.deepEqual([await csv(), await csv(FEW_DAYS)], [["10|250|5", "0|0|", "0|0|"], ["||", "||", "||"]], "empty cells, not zeros");
  await refused(connector({}, store()).searchData(client(), { start: "2026-01-01", end: "2026-01-31" }), /No Search Console data is stored for these dates, so they are unknown, not 0\./);
});

test("search performance: without earlier figures nothing is new, gaining or losing", async () => {
  const saved = (query, clicks, prevClicks, impressions, position, prevPosition) => ({ query, clicks, prevClicks, impressions, ctr: (clicks / impressions) * 100, position, prevPosition });
  const snapshot = async (rows, o) => keep(await connector({ "lib/db/index.ts": database({ keyword_stats: rows }) }, store({ storeStatus: async () => ({ ...stored, days: 0 }) })).seo(client(o)));
  const both = await snapshot([saved("a search", 30, 10, 300, 4, 5), saved("rare search", 0, 0, 4, 40, null)]), first = await snapshot([saved("a search", 30, 0, 300, 4, null)]), none = await snapshot([]);
  assert.deepEqual([both.topQueries.map((q) => [q.query, q.clicks, q.prevClicks, q.position, q.dataNote]), both.gaining.map((q) => q.query), both.losing, both.dataNote], [[["a search", 30, 10, 4, undefined], ["rare search", 0, 0, null, "Too little data"]], ["a search"], [], undefined]);
  assert.deepEqual([first.topQueries[0].prevClicks, first.gaining, first.losing, first.dataNote], [null, null, null, rules.NO_BEFORE]);
  assert.match(none.dataNote, /^No searches or pages are stored for the last 28 days: unknown, not 0\./);
  await refused(snapshot([], { gscSiteUrl: null }), /no Search Console property connected/);
  const full = async (o) => { const x = await connector({}, store({ exploreGsc: async (_, q) => found(q.groupBy[0] === "query" ? SEARCHES : [], o) })).seo(client(), NOW); return [x.topQueries.map((q) => q.prevClicks), Array.isArray(x.gaining), Array.isArray(x.losing)]; };
  assert.deepEqual([await full(), await full(FEW_DAYS)], [[[10, 0, 0], true, true], [[null, null, null], false, false]]);
});

test("rankings: not showing, too little data, not read and not connected are four answers", async () => {
  const rank = async (impressions, basis) => {
    const points = impressions ? [0, 1, 2].map((n) => ({ date: `2026-12-0${8 - n}`, position: 5, clicks: 0, impressions, page: null, mobile: null, desktop: null })) : [];
    const word = { id: "k1", keyword: "a search", main: false, groupName: null, targetUrl: null }, functions = { "lib/rank-points.ts": { rankBasis: async () => ({ market: null, label: "All countries", why: "", end: "2026-12-08", connected: true, read: true, ...basis }), rankPoints: async () => new Map([["k1", points]]) }, "lib/rank-tracker.ts": { rankExtras: async () => new Map() } };
    const [k] = keep(await connector({ "lib/db/index.ts": database({ rank_keywords: [word] }) }, functions).rankings(client())).keywords;
    return [k.position, k.positionNote, k.clicks28d, k.impressions28d];
  };
  assert.deepEqual(await rank(20), [5, undefined, 0, 60], "shown 60 times and never clicked: a real 0");
  assert.deepEqual(await rank(1), [null, "Too little data", 0, 3]);
  assert.deepEqual(await rank(0), [null, "Not showing", 0, 0]);
  assert.deepEqual(await rank(0, { read: false }), [null, "No recent Search Console data", null, null]);
  assert.deepEqual(await rank(0, { connected: false, read: false }), [null, "Search Console not connected", null, null]);
  const basis = async (days, old, c = client()) => { const b = await connector({ "lib/db/index.ts": { ...database({ gsc_fact_days: [days], rank_history: [old] }), db: Object.assign(Object.create(database({ gsc_fact_days: [days], rank_history: [old] }).db), { query: { clients: { findFirst: async () => c } } }) } }, {}, "lib/rank-points.ts").rankBasis("1"); return [b.connected, b.read]; };
  assert.deepEqual([await basis({ n: 5, end: iso(daysBack(3)) }, { end: null }), await basis({ n: 0, end: null }, { end: iso(daysBack(3)) }), await basis({ n: 0, end: null }, { end: null }), await basis({ n: 0, end: null }, { end: null }, client({ gscSiteUrl: null }))], [[true, true], [true, true], [true, false], [false, false]]);
});

test("volumes, competing pages and rich results", async () => {
  const lookup = { "lib/keyword-data.ts": { lookupVolumes: async (_, keywords) => ({ keywords, volumes: new Map(), note: null, error: null }) } };
  const { keywords } = keep(await connector({}, { ...store({ exploreGsc: async () => found(SEARCHES) }), ...lookup }).keywordVolumesTool(client(), { ...NOW, keywords: ["a search", "rare search", "unseen search"] }));
  assert.deepEqual(keywords.map((k) => [k.searches, k.clicks, k.impressions, k.position, k.dataNote]), [[null, 12, 300, 4.2, undefined], [null, 0, 4, null, "Too little data"], [null, 0, 0, null, undefined]]);
  const two = { query: "a search", impressions: 64, pages: [{ page: "https://acme.test/a", clicks: 2, impressions: 60, position: 6 }, { page: "https://acme.test/b", clicks: 0, impressions: 4, position: 31 }] };
  const competing = keep(await connector({}, store({ competingSearches: async () => ({ total: 1, offset: 0, limit: 200, searches: [two] }) })).competingPagesTool(client(), NOW));
  assert.deepEqual(competing.searches[0].pages.map((p) => [p.clicks, p.position, p.dataNote]), [[2, 6, undefined], [0, null, "Too little data"]]);
  const rich = async (appearance, read = 30, found = []) => { const { note } = await connector({}, store({ storeStatus: async () => ({ ...stored, appearance }), searchAppearances: async () => found, richDays: async () => read })).searchAppearanceTool(client(), NOW); SAID.add(note); return note; };
  assert.deepEqual([await rich(130), await rich(0, 0)], ["No rich results or special appearances in this range.", "Rich results have not been read from Search Console yet: unknown, not none."]);
  assert.equal(await rich(130, 0), "Rich results were not read for these dates: unknown, not none.");
  assert.equal(await rich(130, 10), "No rich results or special appearances on the 10 days that were read; the other 20 of these 30 days are unknown, not none.");
  const stars = [{ code: "REVIEW_SNIPPET", name: "Review snippet", total: null, pages: [], pageCount: 0 }], total = "total = Google's figures for that appearance; pages = pages that showed with it.";
  assert.deepEqual([await rich(130, 30, stars), await rich(130, 29, stars)], [total, `${total} Rich results were read for 29 days; the other 1 of these 30 days is unknown, not none.`]);
});

test("index list: a page nobody saw in search has 0 impressions only when Search Console was read", async () => {
  const page = (path) => ({ id: path, url: `https://acme.test${path}`, inSitemap: true, origin: "sitemap", state: "unchecked", reason: "", coverage: null, checkedAt: null, lastCrawl: null, googleCanonical: null, bingState: "unchecked", bingReason: "", bingHttp: null, bingCheckedAt: null, bingCrawl: null, crawl: null, crawledAt: null });
  const index = async ({ search = new Map(), read = true, key = "", show = "all", ...o } = {}) => {
    const functions = { "lib/index-coverage.ts": { searchByPage: async () => search }, "lib/service-config.ts": { getBingKey: async () => key }, "lib/missing-page-check.ts": { savedProbe: async () => null }, ...store({ searchRead: async () => read }) };
    const x = keep(await connector({ "lib/db/index.ts": database({ index_status: [page("/a"), page("/b")] }) }, functions).indexCoverage(client(o), { show }));
    return { google: x.google.status, bing: x.bing.status, pages: x.pages.map((p) => p.search90d), overlap: x.sitemapVsSearch90d === null ? null : "known", dataNote: x.dataNote, unchecked: [x.pageCheck.status, x.contentQuality.status] };
  };
  const unchecked = ["Not checked yet", "Not checked yet"];
  const { urlKey } = await import("../lib/crawl-math.ts"), shown = new Map([[urlKey("https://acme.test/a"), { clicks: 2, impressions: 50 }]]), zero = { clicks: 0, impressions: 0 };
  assert.deepEqual(await index({ search: shown }), { google: "Not checked yet", bing: "Not connected", pages: [{ clicks: 2, impressions: 50 }, zero], overlap: "known", dataNote: undefined, unchecked });
  assert.deepEqual(await index({ key: "set" }), { google: "Not checked yet", bing: "Not checked yet", pages: [zero, zero], overlap: "known", dataNote: undefined, unchecked }, "read, and no page showed");
  assert.deepEqual(await index({ read: false }), { google: "Not checked yet", bing: "Not connected", pages: [null, null], overlap: null, dataNote: "No Search Console data for the last 90 days: pages without impressions are unknown, not 0.", unchecked });
  assert.deepEqual(await index({ read: false, gscSiteUrl: null, show: "no_search" }), { google: "Not connected", bing: "Not connected", pages: [], overlap: null, dataNote: "Search Console is not connected: pages without impressions are unknown, not 0.", unchecked });
  assert.equal((await index({ show: "no_search" })).pages.length, 2);
  const searchRead = (last) => connector({ "lib/db/index.ts": database({ gsc_fact_days: [{ ...stored, last }] }) }, {}, "lib/gsc-store.ts").searchRead("1");
  assert.deepEqual([await searchRead(iso(daysBack(5))), await searchRead(iso(daysBack(120))), await searchRead(null)], [true, false, false]);
});

test("keyword insights: a period without searches moved nothing", async () => {
  const google = (now, before) => async (_, q) => ((q.startDate >= NOW.start ? now : before)[q.dimensions.join()] ?? []).map(([keys, clicks, impressions, position]) => ({ keys: [keys].flat(), clicks, impressions, ctr: clicks / impressions, position }));
  const insights = async (now, before) => {
    const standIns = { "lib/integrations/google.ts": { gscQuery: google(now, before) }, "lib/asset-memo.ts": { memoAssets: (_, read) => read() }, "lib/metrics.ts": { ...metricsFile, totalsFor: async () => metricsFile.emptyTotals() } };
    const x = keep(await connector(standIns).seoInsightsTool(client(), NOW));
    return { keywords: [x.totals.keywords, x.totals.prevKeywords], top10: [x.totals.top10, x.totals.prevTop10], bands: x.positionBands.map((b) => b.keywords !== null), moved: x.movers.counts && x.movers.newKeywords.map((m) => m.query), pages: x.topPages.map((p) => [p.clicks, p.prevClicks, p.keywords]), dataNote: x.dataNote };
  };
  const URL = "https://acme.test/a", some = { query: [["a search", 9, 200, 4]], page: [[URL, 9, 200, 4]], "query,page": [[["a search", URL], 9, 200, 4]] }, more = { ...some, query: [...some.query, ["other search", 4, 90, 7]] };
  const both = await insights(more, some), first = await insights(some, {}), gone = await insights({}, some), pages = await insights({ page: some.page }, some), few = await insights({ query: [["rare search", 0, 4, 40]] }, some);
  assert.deepEqual([both.keywords, both.top10, both.moved, both.pages, both.dataNote], [[2, 1], [2, 1], ["other search"], [[9, 9, 1]], undefined]);
  assert.deepEqual([first.keywords, first.top10, first.moved, first.pages, first.dataNote], [[1, null], [1, null], null, [[9, null, 1]], rules.NO_BEFORE]);
  assert.deepEqual([gone.keywords, gone.top10, gone.moved, gone.pages, gone.bands.some(Boolean), gone.dataNote], [[null, 1], [null, 1], null, [], false, rules.NO_NOW]);
  assert.deepEqual([pages.pages, pages.dataNote], [[[9, 9, null]], `Searches: ${rules.NO_NOW}`], "Google hides the searches of a small site and still lists its pages");
  assert.deepEqual([few.keywords, few.top10, few.dataNote.endsWith("Too little data for a position: no search had 10 impressions.")], [[1, 1], [null, 1], true]);
});

test("a share of clicks is unknown without any clicks, and a real 0 stays", async () => {
  // Google lists two searches, with 800 of the site's 1,200 impressions; the second has a saved ad bid. Every click came from a phone in the last country.
  const shares = async (clicks, [cups, plates], countries = ["ind", "usa"]) => {
    const total = { clicks, impressions: 1200 }, seen = { clicks: cups + plates, impressions: 800 }, row = (key, clicks, impressions) => ({ keys: [key], clicks, impressions, ctr: clicks / impressions, position: 5 });
    const rows = { query: [row("acme cups", cups, 500), row("paper plates", plates, 300)], device: [row("DESKTOP", 0, 200), row("MOBILE", clicks, 1000)], country: countries.map((code) => row(code, code === countries.at(-1) ? clicks : 0, 100)) };
    const standIns = {
      "lib/db/index.ts": database({ keyword_volumes: [{ keyword: "paper plates", lowBid: 10, highBid: 30 }] }), "lib/integrations/google.ts": { gscQuery: async (_, q) => rows[q.dimensions.join()] ?? [] },
      "lib/asset-memo.ts": { memoAssets: (_, read) => read() }, "lib/metrics.ts": { ...metricsFile, totalsFor: async () => ({ ...metricsFile.emptyTotals(), ...total }) },
    };
    const tools = connector(standIns, store({ exploreGsc: async () => found([], { hidden: { ...hiddenShare(total, [seen]), total, seen } }) }));
    const insights = keep(await tools.seoInsightsTool(client(), NOW)), performance = keep(await tools.seo(client(), NOW)), { hidden } = keep(await tools.searchData(client(), NOW));
    return {
      hidden: [...[insights, performance].map((x) => [x.hiddenByGoogle.clicksPct, x.hiddenByGoogle.impressionsPct]), [hidden.clicks, hidden.impressions]],
      priced: insights.trafficValue.pricedShareOfClicks, devices: insights.devices.map((x) => x.share), countries: insights.countries.map((x) => x.share),
    };
  };
  const hidden = (pct) => [[pct, 33], [pct, 33], [pct, 33]], places = { devices: [1, 0], countries: [1, 0] };
  assert.deepEqual(await shares(0, [0, 0]), { hidden: hidden(null), priced: null, devices: [null, null], countries: [null, null] });
  assert.deepEqual(await shares(40, [30, 10]), { hidden: hidden(0), priced: 0.25, ...places }, "none hidden, and a device and a country without a click: real zeros");
  assert.deepEqual(await shares(50, [30, 10]), { hidden: hidden(20), priced: 0.25, ...places });
  assert.deepEqual(await shares(12, [0, 0]), { hidden: hidden(100), priced: null, ...places }, "all hidden: no listed click to price");
  assert.deepEqual(await shares(40, [40, 0]), { hidden: hidden(0), priced: 0, ...places }, "no click on the search with a bid: a real 0");
  const twelve = ["ind", "usa", "gbr", "are", "sgp", "aus", "can", "deu", "fra", "nld", "nzl", "zaf"];
  assert.deepEqual((await shares(1, [1, 0], twelve)).countries, [1, ...Array(9).fill(0)], "only ten are listed: the one with the click always is");
  assert.deepEqual((await shares(0, [0, 0], twelve)).countries, Array(10).fill(null));
});

test("refresh list and page facts: nothing to show says why", async () => {
  const refresh = async (noData) => keep(await connector({}, { "lib/refresh-candidates.ts": { refreshCandidates: async () => ({ items: [], error: null, notice: null, noData }) } }).refreshPages(client(), NOW)).dataNote;
  assert.deepEqual([await refresh(true), await refresh(false)], ["Search Console has no pages for these dates, so none could be judged.", undefined]);
  const facts = async (page_stats, o) => { const x = keep(await connector({ "lib/db/index.ts": database({ page_stats }) }, { "lib/page-analysis.ts": { savedPageAnalysis: async () => null } }).pageAnalysis(client(o), "/a")); return [x.search28d, x.search28dNote]; };
  assert.deepEqual(await facts([{ clicks: 0, impressions: 300, ctr: 0, position: 8.2 }]), [{ clicks: 0, impressions: 300, ctrPct: 0, position: 8.2 }, undefined]);
  assert.deepEqual(await facts([{ clicks: 0, impressions: 4, ctr: 0, position: 40 }]), [{ clicks: 0, impressions: 4, ctrPct: null, position: null, dataNote: "Too little data" }, undefined]);
  assert.deepEqual(await facts([]), [null, "No figures in the latest read of Search Console: unknown, not 0."]);
  assert.deepEqual(await facts([], { gscSiteUrl: null }), [null, "Search Console is not connected: unknown, not 0."]);
});

// ─── Local, products, keyword sheet and map ─────────────
test("local reviews and cities: unread is not none", async () => {
  const reviews = async (link, waiting = []) => { const x = keep(await connector({ "lib/client-integrations.ts": { getLink: async () => link && { config: PLACE, lastSyncAt: new Date(), lastError: null, ...link } } }, { "lib/gbp.ts": { gbpWaiting: async () => waiting }, "lib/local-growth.ts": { reviewInsights: async () => ({ data: null, at: null, written: 0, added: 0 }) } }, "lib/mcp-local.ts").reviews(client())); return [x.waitingForReply, x.dataNote]; };
  assert.deepEqual(await reviews({}), [[], undefined], "read, and every review has its reply");
  assert.deepEqual(await reviews({ lastSyncAt: null }), [null, UNREAD]);
  assert.deepEqual(await reviews({ lastSyncAt: null, lastError: "Sign in again." }), [null, "Reviews could not be read: unknown, not 0. The latest sync failed."]);
  const half = { config: { ...PLACE, ...HALF("12") } }, refusedOne = "Reviews could not be read for 1 of 2 branches: unknown, not 0.", waiting = [{ name: "1", rating: 5, comment: "", reviewer: null, createdAt: new Date("2026-11-20T00:00:00Z"), branch: "Acme", draft: null }];
  assert.deepEqual(await reviews(half), [null, refusedOne], "one branch has a reply to every review, the other is not known");
  const [list, note] = await reviews(half, waiting); assert.deepEqual([list.length, note], [1, refusedOne]);
  assert.equal((await reviews({ lastSyncAt: null }, waiting))[1], undefined, "stored before the profile was linked again");
  assert.deepEqual(await reviews({ lastSyncAt: new Date("2026-11-10T02:00:00Z") }), [[], "Reviews are read up to 2026-11-10: later days are missing, not 0."]);
  await refused(reviews(null), /no Google Business Profile linked/);
  const rival = async (mine, own = null) => { const gap = { now: { month: "2026-12", rating: 4.6, reviews: 510 }, gained: { theirs: 30, mine, since: new Date("2026-11-05T00:00:00Z") }, text: "" }; const x = keep(await connector({}, { "lib/local-growth.ts": { competitorNotes: async () => ({ month: "2026-12", branches: [{ label: "Acme", id: "1", own, due: false, rows: [{ name: "Rival", mapsUrl: "", gap }] }] }) } }, "lib/mcp-local.ts").competitors(client())); return [x.locations[0].own, x.locations[0].competitors[0].newReviews.yours, x.dataNote]; };
  assert.deepEqual([await rival(0, { avg: null, n: 0 }), await rival(null)], [[{ rating: null, reviews: 0 }, 0, undefined], [null, null, "The client's own new reviews were not read for all of these days: unknown, not 0."]]);
  const cities = async (read, list = []) => keep(await connector({}, { "lib/local-pages.ts": { localPagesReport: async () => ({ pagesKnown: true, branches: [], cities: list }) }, "lib/gbp-listings.ts": { listingsOf: async () => [] }, ...store({ searchRead: async () => read }) }, "lib/mcp-local.ts").pagesAndListings(client())).dataNote;
  assert.deepEqual([await cities(true), await cities(false), await cities(false, [{ city: "Acme Town", page: null, searches: 40, draft: null }])], [undefined, "No Search Console data for the last 90 days, so the cities people search for are unknown.", undefined]);
});

test("products: ad spend without sales is unknown until the ads are read", async () => {
  const offer = { title: "A product", clicks: 0, impressions: 0, ads: null }, row = { url: "https://acme.test/p", name: "A product", offers: [offer], seo: { clicks: 0, impressions: 4, position: 40 }, findings: [{ area: "title", text: "Short title", fix: "hub" }], missingWords: [], score: 1, titleDraft: null, pageDrafts: [] };
  const products = async (adsRead) => keep(await connector({}, { "lib/product-growth.ts": { loadGrowth: async () => ({ at: "2026-12-10", products: 1, notes: [], adsRead, rows: [row] }), openRows: async () => [row] } }, "lib/mcp-growth.ts").productsToImprove(client(SHOP)));
  const read = await products(true);
  assert.deepEqual([read.totals.adSpendWithoutSales, (await products(false)).totals.adSpendWithoutSales], [0, null]);
  assert.deepEqual(read.productsToImprove[0].freeGoogle28d, { clicks: 0, impressions: 4, position: null, dataNote: "Too little data" });
});
test("products: which ones are showing, and their Shopping clicks, are unknown until the linked Merchant Center was read", async () => {
  const check = async (clicks) => {
    const offer = { title: "A product", clicks, impressions: clicks, ads: null }, row = { url: "https://acme.test/p", name: "A product", offers: [offer], seo: null, findings: [{ area: "title", text: "Short title", fix: "hub" }], missingWords: [], score: 1, titleDraft: null, pageDrafts: [] };
    const x = keep(await connector({}, { "lib/product-growth.ts": { loadGrowth: async () => ({ at: "2026-12-10", products: 1, notes: [], adsRead: false, rows: [row] }), openRows: async () => [row] } }, "lib/mcp-growth.ts").productsToImprove(client(SHOP)));
    return [x.totals.notShowing, x.productsToImprove[0].shopping30d];
  };
  assert.deepEqual([await check(0), await check(null)], [[0, { clicks: 0, impressions: 0 }], [null, null]]);
  const page = async (clicks, show) => {
    const offer = { title: "A product", clicks, impressions: clicks, ads: null }, row = { url: "https://acme.test/p", name: "A product", offers: [offer], findings: [] };
    return JSON.stringify(await hub({ "lib/client-integrations.ts": {}, "lib/auth.ts": { requireUser: async () => ({ role: "viewer" }) }, "lib/product-growth.ts": { loadGrowth: async () => ({ at: "2026-12-10", notes: [] }), openRows: async () => [row] }, ...Object.fromEntries(["components/client-link.tsx", "components/client-widgets.tsx", "components/ui.tsx", "app/(app)/ads/shopping-actions/actions.ts"].map((f) => [f, new Proxy({}, { get: (_, name) => String(name) })])) })("components/product-growth.tsx").ProductGrowth({ client: client(SHOP), show, limit: 10 }));
  };
  assert.match(await page(0, "blocked"), /"Not showing"," ",\{[^}]*"children":"0"/); assert.match(await page(0, "blocked"), /Nothing left to do here/);
  assert.match(await page(null, "blocked"), /"Not showing"," ",\{[^}]*"children":"–"/); assert.doesNotMatch(await page(null, "blocked"), /Nothing left to do here/);
  const none = (link) => connector({ "lib/client-integrations.ts": { getLink: async () => link } }, { "lib/product-growth.ts": { loadGrowth: async () => null } }, "lib/mcp-growth.ts").productsToImprove(client(SHOP));
  await refused(none({ config: { accountId: "1" } }), /have not been checked yet/);
  await refused(none(null), /no Merchant Center linked/);
});

test("keyword sheet, review and map: no figure is not 0 searches or impressions", async () => {
  const word = (keyword, o) => ({ id: keyword, keyword, searches: null, volumeKnown: false, sources: ["manual"], impressions: 0, position: null, serviceId: null, intent: "buyer", verdict: "pending", excludeReason: null, priority: null, note: null, pageId: null, volumeKey: null, ...o });
  const sheet = async (read, rows) => keep(await connector({ "lib/db/index.ts": database({ seo_keywords: rows }) }, { "lib/seo-sop.ts": { listServices: async () => [] }, ...store({ searchRead: async () => read }) }, "lib/mcp-sop.ts").keywordList(client(), {})).keywords.map((k) => [k.searches, k.impressions, k.position, k.positionNote]);
  assert.deepEqual(await sheet(true, [word("a search"), word("rare search", { impressions: 4, position: 40 }), word("other search", { searches: 90, impressions: 60, position: 8 })]), [[null, 0, null, undefined], [null, 4, null, "Too little data"], [90, 60, 8, undefined]]);
  assert.deepEqual(await sheet(false, [word("a search")]), [[null, null, null, undefined]], "Search Console was not read");

  const group = { key: "a", main: "a", ids: ["a"], searches: 0, impressions: 0, hasNumbers: false, intent: "buyer", open: true, google: true, verdict: "pending", sug: { v: "pending", why: "" } }, page = { id: "p1", url: "https://acme.test/a", primaryKeyword: null, pillar: null, approvedAt: null, intent: "buyer", action: "keep", note: null, status: "draft" };
  const review = async (read, searches) => {
    const functions = {
      "lib/seo-sop.ts": { workbook: async () => ({ wf: { ticks: {} }, services: [], pages: [page], keywords: [word("a search", { pageId: "p1", searches })] }), sopFacts: async () => ({}) }, "lib/seo-sop-steps.ts": { stepStates: () => [], currentStep: () => null }, "lib/seo-safe.ts": { frozenPages: async () => new Map() },
      "lib/seo-research.ts": { readResearch: async () => ({ state: { kws: { a: { k: "a search" } } }, groups: [group] }) }, "lib/seo-research-rules.ts": { summarise: () => ({}), statusCounts: () => ({}) }, ...store({ searchRead: async () => read }),
    };
    const x = keep(await connector({}, functions, "lib/mcp-sop.ts").keywordReview(client(), { pending: true }));
    return [x.checkOnGoogle[0].impressions, x.review[0].volume];
  };
  assert.deepEqual([await review(true, 0), await review(true, null), await review(false, 90)], [[0, 0], [0, null], [null, 90]]);

  const planned = (id, main) => ({ id, name: main, url: `https://acme.test/${id}`, main, pillar: null, cluster: null, serviceId: null, type: "service", intent: "buyer", action: "keep", status: "draft", priority: null, mergeInto: null, note: null, why: null, approved: false, locked: false });
  const view = { keywords: [{ k: "a search", s: 90, i: 5, v: null }, { k: "other search", s: null, i: 0, v: null }], state: { pages: { p1: planned("p1", "other search"), p2: planned("p2", "a search") }, kw: { "a search": "p2", "other search": "p1" }, hidden: {}, park: {}, gone: {}, merged: {}, hints: {}, apart: {} }, context: { brand: [], areas: [], services: [] }, builtKeys: [], goneKeys: [], siteTitles: {}, frozen: {}, livePages: 2, versions: [], history: [], undo: null, redo: null };
  const map = keep(await connector({}, { "lib/seo-map.ts": { loadMap: async () => view, previewSave: async () => ({ add: [], change: [], remove: [], waiting: 0, risks: [] }) } }, "lib/mcp-map.ts").mapTool(client(), {}));
  assert.deepEqual(map.pages.map((p) => [p.mainKeyword, p.searches]), [["a search", 90], ["other search", null]]);
});

// ─── What a client may read ─────────────────────────────
test("a client never reads one of these notes as it is", () => {
  const forClaude = /\bnot (?:0|none)\b|not a fall|not growth|no change from 0|paidTotal|profitBeforeAds|profitAfterAds|clicksBefore|sync failed/;
  assert.ok(SAID.size > 40, `${SAID.size} notes collected`);
  for (const note of SAID) assert.doesNotMatch(withoutAiNotes(note), forClaude, note);
  // Every sentence in the connector's files that says so, asked for above or not. What is filled in is left out.
  const sentences = (file) => {
    const list = [], walk = (n) => { if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) list.push(n.text); else if (ts.isTemplateExpression(n)) list.push(n.head.text + n.templateSpans.map((s) => s.literal.text).join("")); ts.forEachChild(n, walk); };
    walk(ts.createSourceFile(file, readFileSync(join(root, "lib", file), "utf8"), ts.ScriptTarget.Latest));
    return list.filter((text) => /\bnot (?:0|none)\b|not a fall|not growth/.test(text));
  };
  const written = readdirSync(join(root, "lib")).filter((f) => /^mcp-.*\.ts$/.test(f) && f !== "mcp-number-rules.ts").flatMap(sentences);
  assert.ok(written.length > 15, `${written.length} sentences found`);
  for (const text of written) assert.doesNotMatch(withoutAiNotes(text), forClaude, text);
  assert.equal(withoutAiNotes(`- Calls: ${rules.NO_BEFORE}\n- Ads: ${rules.NO_NOW} The latest sync failed.\n- Leads: Meta Ads figures are read from 2026-10-20 to 2026-11-10: other days are missing, not 0.`), "- Calls: There are no earlier figures to compare with.\n- Ads: No data available for this period.\n- Leads: Some days have no figures, which can explain part of a change.");
  assert.equal(withoutAiNotes("- Leads: IndiaMART's leads are read from 2026-10-20 on: earlier days are missing, not 0. IndiaMART's leads are not fully read from 2026-11-01 to 2026-11-10: those days are missing, not 0. The latest sync failed."), "- Leads: Some days have no figures, which can explain part of a change.", "two notes about the same leads are one for the client");
  assert.equal(withoutAiNotes("No ads ran in this period, so nothing is compared."), "No ads ran in this period.");
  assert.equal(withoutAiNotes("Calls fell from 50 to 40. Ad spend was ₹3,000."), "Calls fell from 50 to 40. Ad spend was ₹3,000.", "an ordinary line stays as it is");
});
