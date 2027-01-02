/** Results of content work and of title rewrites, and the shares on Keyword insights: without anything to divide by there is no rate, so never a 0. A real 0 stays. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as crawl from "../lib/crawl-math.ts";
import * as helpers from "../lib/ctr-helpers.ts";
import * as format from "../lib/format.ts";
import * as view from "../lib/insight-view-rules.ts";
import * as live from "../lib/onpage/live-rules.ts";
import * as screenRules from "../lib/screen-number-rules.ts";
import * as insights from "../lib/seo-insights-math.ts";
import * as rules from "../lib/seo-number-rules.ts";
import * as outcomes from "../lib/seo-outcome-math.ts";

const element = (type, props) => ({ type, props }), nothing = () => null, inside = ({ children }) => children;
/** A module whose every export does nothing. */
const IDLE = new Proxy({}, { get: (_, name) => (name === "then" ? undefined : nothing) });
/** The real file, with stand-ins only for what it imports. `rest` stands in for the imports that are not named. */
function load(file, imports, rest) {
  const exports = {}, known = { "server-only": {}, "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: inside }, ...imports };
  const code = ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, URL, URLSearchParams, require: (id) => { if (id in known) return known[id]; if (rest) return rest; throw Error(`Unexpected import ${id}`); } });
  return exports;
}
/** What a reader sees, as one line. A table cell ends with a bar. */
async function seen(node) {
  const text = async (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return (await Promise.all(n.map(text))).join("");
    if (typeof n !== "object") return String(n);
    return typeof n.type === "function" ? text(await n.type(n.props)) : ` ${await text(n.props.children)} ${n.type === "td" ? "| " : ""}`;
  };
  return (await text(node)).replace(/\s+/g, " ").trim();
}

// ─── Results of finished work ───────────────────────────
/** One period of a page as the daily job saves it. Google sends no row for a page it didn't show. */
const period = (clicks, impressions) => load("lib/seo-outcomes.ts", {
  "drizzle-orm": {}, "./db": {}, "./seo-outcome-math": outcomes, "./onpage/live-rules": live,
  "./integrations/google": { gscQuery: async () => (impressions ? [{ clicks, impressions, ctr: clicks / impressions, position: 8 }] : []) },
}).pagesStats("sc-domain:acme.test", ["https://acme.test/cups"], { start: "2026-11-01", end: "2026-11-14" });
const outcome = async (before, after, type = "refresh") => { const [b, a] = [await period(...before), await period(...after)], j = outcomes.judgeDetail(type, b, a); return { before: b, after: a, verdict: j.verdict, basis: j.basis, expected: j.expected, note: j.note ?? null }; };
/** The result as History & results, Pages to refresh and the weekly e-mail say it. */
const said = (data) => { const r = outcomes.measuredResult(data); return `${r.label} · ${r.text}`; };
const NONE = [0, 0], SHOWN = [40, 2000], BETTER = [62, 2000], UNCLICKED = [0, 2000], FEW = [1, 9];

for (const [name, before, after, text, title] of [
  ["nothing before", NONE, BETTER, "Improved · 0 → 62 clicks in 14 days"],
  ["nothing after", BETTER, NONE, "Got worse · 62 → 0 clicks in 14 days"],
  ["nothing in either", NONE, NONE, "Too little data to judge · 0 → 0 clicks in 14 days"],
  ["data in both", SHOWN, BETTER, "Improved · 40 → 62 clicks in 14 days", "Improved · click rate 2.00% → 3.10%, 40 → 62 clicks in 14 days"],
  ["shown but never clicked before: a real 0%", UNCLICKED, BETTER, "Improved · 0 → 62 clicks in 14 days", "Improved · click rate 0.00% → 3.10%, 0 → 62 clicks in 14 days"],
  ["shown but never clicked after: a real 0%", BETTER, UNCLICKED, "Got worse · 62 → 0 clicks in 14 days", "Got worse · click rate 3.10% → 0.00%, 62 → 0 clicks in 14 days"],
  ["shown 9 times before", FEW, BETTER, "Improved · 1 → 62 clicks in 14 days"],
]) {
  // Without a click rate on both sides a new title is judged on clicks, like a new text, and no rate is shown.
  test(`results of finished work, ${name}`, async () => {
    assert.equal(said({ outcome: await outcome(before, after) }), text, "new text");
    assert.equal(said({ outcome: await outcome(before, after, "ctr_rewrite") }), title ?? text, "new title");
  });
}
test("results of finished work: the 28-day result takes over with its own numbers", async () => {
  assert.equal(said({ outcome: await outcome(SHOWN, BETTER), outcome28: await outcome(NONE, BETTER) }), "Improved · 0 → 62 clicks in 28 days");
});
test("results of finished work: one saved without impressions shows no click rate, and half a result is none", () => {
  const old = { verdict: "improved", basis: "ctr", before: { clicks: 40, ctr: 2 }, after: { clicks: 62, ctr: 3.1, impressions: null } };
  assert.equal(said({ outcome: old }), "Improved · click rate — → —, 40 → 62 clicks in 14 days");
  for (const d of [{}, { outcome: { verdict: "improved", before: old.before } }, { outcome: { before: old.before, after: old.after } }, { outcome: { ...old, verdict: "great" } }]) assert.equal(outcomes.measuredResult(d), null);
});

// ─── Title rewrites ─────────────────────────────────────
const link = { default: inside }, arrows = load("components/move-arrow.tsx");
const ui = load("components/ui.tsx", { "./move-arrow": arrows, "lucide-react": { ArrowUpRight: nothing, Inbox: nothing }, "@/components/client-link": link, "@/components/flash": { FlashView: nothing }, "@/lib/format": format });
/** One step of Titles & descriptions, for a client with this one saved rewrite. */
async function rewrite(step, status, data) {
  const contentIdeas = {}, rows = [{ id: "1", title: "Cups", status, data: { page: "https://acme.test/cups", ...data } }];
  const answer = (found) => { const query = { where: () => query, orderBy: () => query, limit: async () => found, then: (ok, no) => Promise.resolve(found).then(ok, no) }; return query; };
  const { CtrRewriter } = load("components/ctr-rewriter.tsx", {
    "./ui": ui, "./client-link": link, "@/lib/seo-number-rules": rules, "@/lib/ctr-helpers": helpers,
    "@/lib/db": { contentIdeas, siteContentSnapshots: {}, ctrAutomations: {}, ctrAutoRuns: {}, db: { query: { ctrAutomations: { findFirst: async () => null } }, select: () => ({ from: (table) => answer(table === contentIdeas ? rows : []) }) } },
    "@/lib/queries": { findClient: async () => ({ id: "1", name: "Acme", gscSiteUrl: "sc-domain:acme.test" }), selectedClientId: async () => "1", one: (v) => v }, "@/lib/date-range": { selectedRange: () => ({ current: {}, previous: {} }), rangeQuery: () => new URLSearchParams() },
    "@/lib/seo-anomaly-db": { clientImpressionAnomaly: async () => null }, "@/lib/idea-queue": { staleIdeas: async () => new Map() }, "@/lib/target-keywords-math": { targetsFirst: (list) => list }, "@/lib/page-keyword-rules": { targetChoices: () => ({ options: [], start: 0 }) },
  }, IDLE);
  return seen(element(CtrRewriter, { searchParams: { step } }));
}
const NEVER_SHOWN = "0 impressions · 0 clicks · CTR — · position —", AT_2 = "2,000 impressions · 40 clicks · CTR 2.00% · position 8.0", AT_3 = "2,000 impressions · 62 clicks · CTR 3.10% · position 8.0";
const AT_0 = "2,000 impressions · 0 clicks · CTR 0.00% · position 8.0", CHANCE = "9 impressions · 1 clicks · CTR Too little data · position Too little data";

for (const [name, before, after, verdict, lines] of [
  ["nothing before", NONE, BETTER, "Improved", [NEVER_SHOWN, AT_3]],
  ["nothing after", BETTER, NONE, "Worse", [AT_3, NEVER_SHOWN]],
  ["nothing in either", NONE, NONE, "Not enough data", [NEVER_SHOWN, NEVER_SHOWN]],
  ["data in both", SHOWN, BETTER, "Improved", [AT_2, AT_3]],
  ["shown but never clicked before: a real 0%", UNCLICKED, BETTER, "Improved", [AT_0, AT_3]],
  ["shown but never clicked after: a real 0%", BETTER, UNCLICKED, "Worse", [AT_3, AT_0]],
  ["shown 9 times before", FEW, BETTER, "Improved", [CHANCE, AT_3]],
  ["shown 9 times after", BETTER, FEW, "Worse", [AT_3, CHANCE]],
]) {
  test(`result of a title rewrite, ${name}`, async () => {
    const page = await rewrite("5", "done", { doneAt: "2026-11-01T06:00:00Z", outcome: { ...(await outcome(before, after, "ctr_rewrite")), days: 14 } });
    assert.equal(/14-day result .* position (?:—|Too little data|[\d.]+)/.exec(page)?.[0], `14-day result ${verdict} Before: ${lines[0]} After: ${lines[1]}`);
  });
}
for (const [name, figures, line] of [["not shown", NONE, NEVER_SHOWN], ["shown 9 times", FEW, CHANCE], ["shown but never clicked: a real 0%", UNCLICKED, AT_0], ["enough data", SHOWN, AT_2]]) {
  test(`search evidence saved with a title rewrite, ${name}`, async () => {
    const evidence = { period: { start: "2026-10-01", end: "2026-10-30" }, pageMetrics: await period(...figures) };
    assert.ok((await rewrite("3", "new", { evidence })).includes(` 2026-10-01 — 2026-10-30 · metrics captured when generated ${line} `), "while choosing");
    assert.ok((await rewrite("5", "done", { evidence })).includes(` When suggested (2026-10-01 — 2026-10-30): ${line} `), "next to the results");
  });
}

// ─── Keyword insights ───────────────────────────────────
/** The page, from the searches Google lists for this period and the one before, their saved ad bids, and its clicks by device and country. */
async function insightsPage({ now = [], before = [], hidden = null, bids = new Map(), devices = [[], []], countries = [[], []] }) {
  const brand = ["acme"];
  const data = {
    brand, hidden, known: { searches: { now: now.length > 0, before: before.length > 0 }, positions: { now: now.length > 0, before: before.length > 0 }, pages: { now: devices[0].length + countries[0].length > 0, before: devices[1].length + countries[1].length > 0 } }, redirects: new Map(), topPages: [], cannibalization: [], served: [],
    rows: { pages: [], pageQueries: [], prevPageQueries: [] }, dates: { current: {}, previous: {}, until: null }, devices: insights.breakdown(...devices), countries: insights.breakdown(...countries),
    totals: { keywords: now.length, prevKeywords: before.length, top10: 0, prevTop10: 0, pages: 0 }, few: { ...insights.tooFew(now), prev: 0 },
    distribution: insights.positionDistribution(now, before), movers: insights.keywordMovers(now, before), value: insights.trafficValue(now, bids),
    brandSplit: insights.brandSplit(now, before, brand), intent: insights.intentMix(now, before, brand),
  };
  const { SeoInsightsPage } = load("components/seo-insights.tsx", {
    react: { Suspense: inside }, "@/components/client-link": link, "@/components/ui": ui, "@/components/choose-client": {}, "@/components/open-fold": { OpenFold: nothing }, "@/components/date-toolbar": { DateToolbar: nothing },
    "@/lib/queries": { findClient: async () => ({ id: "1", name: "Acme", currency: "INR", gscSiteUrl: "sc-domain:acme.test" }), selectedClientId: async () => "1", one: (v) => v },
    "@/lib/date-range": { selectedRange: () => ({ current: {}, previous: {} }), rangeQuery: () => new URLSearchParams() }, "@/lib/dates": { prettyRange: nothing }, "@/lib/seo-pages": { SEO_PAGE: {} }, "@/lib/advice": { adviceOf: async () => null }, "@/lib/insight-view-rules": view,
    "@/lib/format": format, "@/lib/seo-number-rules": rules, "@/lib/screen-number-rules": screenRules, "@/lib/seo-insights": { seoInsights: async () => data }, "@/lib/seo-insights-math": insights, "@/lib/crawl-math": crawl,
  });
  return seen(element(SeoInsightsPage, { searchParams: {} }));
}
const searches = (brand, other) => [["acme cups", brand], ["paper cups", other]].map(([key, clicks]) => ({ key, clicks, impressions: 500, position: 5 }));

for (const [name, now, before, tile, hidden] of [
  ["no clicks now", searches(0, 0), searches(30, 10), "0 100.0%"],
  ["no clicks before", searches(30, 10), searches(0, 0), "10 new 75% of clicks came from the brand name"],
  ["not shown at all now", [], searches(30, 10), "— No data in this period"],
  ["clicks in both periods", searches(30, 10), searches(20, 20), "10 50.0% 75% of clicks came from the brand name"],
  ["clicks, but none on brand searches: a real 0%", searches(0, 40), searches(30, 10), "40 300.0% 0% of clicks came from the brand name"],
  ["clicks on brand searches only", searches(40, 0), searches(30, 10), "0 100.0% 100% of clicks came from the brand name"],
  ["clicks only on searches Google hides", searches(0, 0), searches(30, 10), "— Google names no search for these clicks", { clicks: 100, impressions: 60, siteClicks: 12 }],
]) {
  test(`non-brand clicks and the brand's share, ${name}`, async () => assert.equal(/Non-brand clicks (.*?) Searches that showed the site/.exec(await insightsPage({ now, before, hidden }))[1], tile));
}

for (const [name, now, before, tile, hidden] of [
  ["no clicks now", searches(0, 0), searches(30, 10), "₹0.00 What these clicks would cost in Google Ads"],
  ["no clicks before", searches(30, 10), searches(0, 0), "₹200 What these clicks would cost in Google Ads · 25% of clicks priced"],
  ["no clicks in either period", searches(0, 0), searches(0, 0), "₹0.00 What these clicks would cost in Google Ads"],
  ["clicks in both periods", searches(30, 10), searches(20, 20), "₹200 What these clicks would cost in Google Ads · 25% of clicks priced"],
  ["clicks, but none on a search with a bid: a real 0%", searches(40, 0), searches(30, 10), "₹0.00 What these clicks would cost in Google Ads · 0% of clicks priced"],
  ["clicks only on searches Google hides", searches(0, 0), searches(30, 10), "₹0.00 What these clicks would cost in Google Ads", { clicks: 100, impressions: 60, siteClicks: 12 }],
]) {
  const bids = new Map([["paper cups", { lowBid: 10, highBid: 30 }]]);
  test(`what the clicks are worth as ads, ${name}`, async () => assert.equal(/Worth as ads (.*?) What moved/.exec(await insightsPage({ now, before, hidden, bids }))[1], tile));
}
test("what the clicks are worth as ads: nothing is said without a saved ad bid", async () => assert.doesNotMatch(await insightsPage({ now: searches(30, 10), before: searches(20, 20) }), /Worth as ads/));

const places = (names, clicks) => clicks.map((n, i) => ({ key: names[i], clicks: n, impressions: 500, position: 5 }));
/** The Share column of a table, by the name in its first column. */
const shares = (page, names) => names.map((name) => new RegExp(` ${name} \\| [^|]* \\| ([^|]*) \\|`).exec(page)?.[1]);
for (const [name, now, before, column] of [
  ["no clicks now", [0, 0], [30, 10], ["—", "—"]],
  ["no clicks before", [30, 10], [0, 0], ["75%", "25%"]],
  ["no clicks in either period", [0, 0], [0, 0], ["—", "—"]],
  ["clicks in both periods", [30, 10], [20, 20], ["75%", "25%"]],
  ["clicks, but none on the second: a real 0%", [40, 0], [30, 10], ["100%", "0%"]],
]) {
  test(`share of clicks by device and country, ${name}`, async () => {
    const page = await insightsPage({ devices: [now, before].map((n) => places(["MOBILE", "DESKTOP"], n)), countries: [now, before].map((n) => places(["ind", "usa"], n)) });
    assert.deepEqual(shares(page, ["Mobile", "Desktop"]), column, "devices"); assert.deepEqual(shares(page, ["India", "United States"]), column, "countries");
  });
}
test("share of clicks: the one country with clicks is always among the ten that are listed, so the others show a real 0%", async () => {
  const now = places(["usa", "gbr", "are", "sgp", "aus", "can", "deu", "fra", "nld", "nzl", "zaf", "ind"], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(shares(await insightsPage({ countries: [now, []] }), ["India", "United States", "South Africa"]), ["100%", "0%", undefined]);
});
