/** "Results of content work" and "Brand share of clicks": without anything to divide by there is no rate, so a dash and never 0%. A real 0% stays. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as crawl from "../lib/crawl-math.ts";
import * as format from "../lib/format.ts";
import * as screenRules from "../lib/screen-number-rules.ts";
import * as insights from "../lib/seo-insights-math.ts";
import * as rules from "../lib/seo-number-rules.ts";
import * as outcomes from "../lib/seo-outcome-math.ts";

const element = (type, props) => ({ type, props }), nothing = () => null, inside = ({ children }) => children;
/** The real file, with stand-ins only for what it imports. */
function load(file, imports) {
  const exports = {}, known = { "server-only": {}, "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: inside }, ...imports };
  const code = ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, URL, URLSearchParams, require: (id) => { if (id in known) return known[id]; throw Error(`Unexpected import ${id}`); } });
  return exports;
}
/** What a reader sees, as one line. */
async function seen(node) {
  const text = async (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return (await Promise.all(n.map(text))).join("");
    if (typeof n !== "object") return String(n);
    return typeof n.type === "function" ? text(await n.type(n.props)) : ` ${await text(n.props.children)} `;
  };
  return (await text(node)).replace(/\s+/g, " ").trim();
}

// ─── Results of content work ────────────────────────────
/** One period of a page as the daily job saves it. Google sends no row for a page it didn't show. */
const period = (clicks, impressions) => load("lib/seo-outcomes.ts", {
  "drizzle-orm": {}, "./db": {}, "./seo-outcome-math": outcomes,
  "./integrations/google": { gscQuery: async () => (impressions ? [{ clicks, impressions, ctr: clicks / impressions, position: 8 }] : []) },
}).pagesStats("sc-domain:acme.test", ["https://acme.test/cups"], { start: "2026-11-01", end: "2026-11-14" });
const outcome = async (before, after) => { const [b, a] = [await period(...before), await period(...after)]; return { before: b, after: a, verdict: outcomes.judgeOutcome("refresh", b, a) }; };
/** The lines under the four numbers, one for each saved result. */
async function results(...saved) {
  const rows = saved.map((data, id) => ({ id, title: `Page ${id + 1}`, status: "done", data }));
  const query = { from: () => query, where: () => query, orderBy: () => query, limit: async () => rows };
  const { SeoDigest } = load("components/seo-digest.tsx", {
    "drizzle-orm": { and: nothing, desc: nothing, eq: nothing, inArray: nothing }, "@/lib/db": { db: { select: () => query }, contentIdeas: {} },
    "./move-arrow": { OutArrow: nothing }, "./ui": { Card: inside }, "./client-link": { default: nothing }, "@/lib/seo-number-rules": rules,
  });
  const text = await seen(element(SeoDigest, {}));
  return [...text.matchAll(/Page \d+ (.*?)(?= Page \d| Results compare)/g)].map((m) => m[1]);
}
const NONE = [0, 0], SHOWN = [40, 2000], BETTER = [62, 2000], UNCLICKED = [0, 2000], FEW = [1, 9];

for (const [name, before, after, line] of [
  ["nothing before", NONE, BETTER, "Improved (14d) · clicks 0 → 62 · CTR — → 3.10%"],
  ["nothing after", BETTER, NONE, "Got worse (14d) · clicks 62 → 0 · CTR 3.10% → —"],
  ["nothing in either", NONE, NONE, "Too little data (14d) · clicks 0 → 0 · CTR — → —"],
  ["data in both", SHOWN, BETTER, "Improved (14d) · clicks 40 → 62 · CTR 2.00% → 3.10%"],
  ["shown but never clicked before: a real 0%", UNCLICKED, BETTER, "Improved (14d) · clicks 0 → 62 · CTR 0.00% → 3.10%"],
  ["shown but never clicked after: a real 0%", BETTER, UNCLICKED, "Got worse (14d) · clicks 62 → 0 · CTR 3.10% → 0.00%"],
  ["shown 9 times before", FEW, BETTER, "Improved (14d) · clicks 1 → 62 · CTR Too little data → 3.10%"],
]) {
  test(`results of content work, ${name}`, async () => assert.deepEqual(await results({ outcome: await outcome(before, after) }), [line]));
}
test("results of content work: the 28-day result takes over with its own impressions", async () => {
  assert.deepEqual(await results({ outcome: await outcome(SHOWN, BETTER), outcome28: await outcome(NONE, BETTER) }), ["Improved (28d) · clicks 0 → 62 · CTR — → 3.10%"]);
});
test("results of content work: one saved without impressions has no CTR and leaves the others alone", async () => {
  const old = { verdict: "improved", before: { clicks: 40, ctr: 2 }, after: { clicks: 62, ctr: 3.1, impressions: null } };
  assert.deepEqual(await results({ outcome: old }, { outcome: await outcome(SHOWN, BETTER) }), ["Improved (14d) · clicks 40 → 62 · CTR — → —", "Improved (14d) · clicks 40 → 62 · CTR 2.00% → 3.10%"]);
});

// ─── Brand share of clicks ──────────────────────────────
const link = { default: inside }, arrows = load("components/move-arrow.tsx");
const ui = load("components/ui.tsx", { "./move-arrow": arrows, "lucide-react": { ArrowUpRight: nothing, Inbox: nothing }, "@/components/client-link": link, "@/components/flash": { FlashView: nothing }, "@/lib/format": format });
/** The tile on Keyword insights, from the searches Google lists for this period and the one before. */
async function brandShare(now, before, hidden = null) {
  const brand = ["acme"];
  const data = {
    brand, hidden, known: { searches: { now: now.length > 0, before: before.length > 0 }, positions: { now: now.length > 0, before: before.length > 0 }, pages: { now: false, before: false } }, redirects: new Map(), pageClicks: 0, topPages: [], cannibalization: [], devices: [], countries: [],
    totals: { keywords: now.length, prevKeywords: before.length, top10: 0, prevTop10: 0, pages: 0 }, few: { ...insights.tooFew(now), prev: 0 },
    distribution: insights.positionDistribution(now, before), movers: insights.keywordMovers(now, before), ctr: insights.ctrByPosition(now), value: insights.trafficValue(now, new Map()),
    brandSplit: insights.brandSplit(now, before, brand), intent: insights.intentMix(now, before, brand),
  };
  const { SeoInsightsPage } = load("components/seo-insights.tsx", {
    react: { Suspense: inside }, "./move-arrow": arrows, "@/components/client-link": link, "@/components/ui": ui, "@/components/choose-client": {}, "@/components/date-toolbar": { DateToolbar: nothing },
    "@/lib/queries": { findClient: async () => ({ id: "1", name: "Acme", currency: "INR", gscSiteUrl: "sc-domain:acme.test" }), selectedClientId: async () => "1", one: (v) => v },
    "@/lib/date-range": { selectedRange: () => ({ current: {}, previous: {} }), rangeQuery: () => new URLSearchParams() }, "@/lib/dates": { prettyRange: nothing }, "@/lib/seo-pages": { SEO_PAGE: {} },
    "@/lib/format": format, "@/lib/seo-number-rules": rules, "@/lib/screen-number-rules": screenRules, "@/lib/seo-insights": { seoInsights: async () => data }, "@/lib/seo-insights-math": insights, "@/lib/crawl-math": crawl,
  });
  return /Brand share of clicks (.*?) Pages getting clicks/.exec(await seen(element(SeoInsightsPage, { searchParams: {} })))[1];
}
const searches = (brand, other) => [["acme cups", brand], ["paper cups", other]].map(([key, clicks]) => ({ key, clicks, impressions: 500, position: 5 }));

for (const [name, now, before, tile, hidden] of [
  ["no clicks now", searches(0, 0), searches(30, 10), "— 0 non-brand clicks"],
  ["no clicks before", searches(30, 10), searches(0, 0), "75% 10 non-brand clicks"],
  ["not shown at all now", [], searches(30, 10), "— No data in this period"],
  ["clicks in both periods", searches(30, 10), searches(20, 20), "75% 10 non-brand clicks"],
  ["clicks, but none on brand searches: a real 0%", searches(0, 40), searches(30, 10), "0% 40 non-brand clicks"],
  ["clicks on brand searches only", searches(40, 0), searches(30, 10), "100% 0 non-brand clicks"],
  ["clicks only on searches Google hides", searches(0, 0), searches(30, 10), "— 0 non-brand clicks · of the searches Google lists; it hides 100% of clicks", { clicks: 100, impressions: 60, siteClicks: 12 }],
]) {
  test(`brand share of clicks, ${name}`, async () => assert.equal(await brandShare(now, before, hidden), tile));
}
