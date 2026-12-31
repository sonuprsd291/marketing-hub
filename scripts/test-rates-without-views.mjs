/** Nothing shown is not a click rate, cost per click or Google position of 0: screens show a dash and no change, and neither the AI nor the connector is given a figure. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
import * as reporting from "../lib/client-reporting.ts";
import * as format from "../lib/format.ts";
import { searchRates } from "../lib/seo-number-rules.ts";
import { emptyTotals } from "../lib/metrics.ts";
import { NO_FACTS, impactOf } from "../lib/idea-queue-rules.ts";

const require = createRequire(import.meta.url), read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
/** Stands in for any import a test does not care about; empty when put in a text. */
const anything = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" || typeof key === "symbol" ? undefined : anything), apply: () => anything, construct: () => ({}) });
/** Runs one file with these stand-ins; every other import of the app's own code does nothing. */
const load = (file, mocks) => {
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, exports = {};
  vm.runInNewContext(code, { exports, require: (id) => (id in mocks ? mocks[id] : /^(\.|@\/|server-only)/.test(id) ? anything : require(id)), URL, Date, Promise, Set, Map, Error, Intl, console, process });
  return exports;
};
/** The words in a rendered element, and its table rows as lists of cells. */
const words = (n) => (n === null || n === undefined || typeof n === "boolean" ? "" : Array.isArray(n) ? n.map(words).join("") : typeof n === "object" ? words(n.props?.children) : String(n));
const all = (n, type) => (Array.isArray(n) ? n.flatMap((x) => all(x, type)) : n && typeof n === "object" ? [...(n.type === type ? [n] : []), ...all(n.props?.children, type)] : []);

const SEEN = { clicks: 360, impressions: 12000, positionSum: 98400 }, BEFORE = { clicks: 500, impressions: 10000, positionSum: 120000 };
const GONE = { clicks: 0, impressions: 0, positionSum: 0 }, NOT_CLICKED = { clicks: 0, impressions: 500, positionSum: 6000 };
const place = (v) => v.toFixed(1);

test("a site Google did not show has no click rate and no position; seen but not clicked is a real 0%", () => {
  assert.deepEqual(searchRates(GONE), { ctr: null, position: null });
  assert.deepEqual(searchRates(SEEN), { ctr: 3, position: 8.2 });
  assert.deepEqual(searchRates(NOT_CLICKED), { ctr: 0, position: 12 });
});

for (const [name, now, was, position, ctr] of [
  ["nothing now: a dash, not 8.2 places up", GONE, SEEN, { value: "—", cur: undefined, prev: 8.2 }, { value: "—", cur: undefined, prev: 3 }],
  ["nothing before: the figure without a change", SEEN, GONE, { value: "8.2", cur: 8.2, prev: undefined }, { value: "3.00%", cur: 3, prev: undefined }],
  ["nothing in either period", GONE, GONE, { value: "—", cur: undefined, prev: undefined }, { value: "—", cur: undefined, prev: undefined }],
  ["both periods: the figure and its change", SEEN, BEFORE, { value: "8.2", cur: 8.2, prev: 12 }, { value: "3.00%", cur: 3, prev: 5 }],
  ["no clicks now: a real 0% keeps its fall", NOT_CLICKED, SEEN, { value: "12.0", cur: 12, prev: 8.2 }, { value: "0.00%", cur: 0, prev: 3 }],
]) test(`search tiles, ${name}`, () => {
  assert.deepEqual(format.rateCell(searchRates(now).position, searchRates(was).position, place), position);
  assert.deepEqual(format.rateCell(searchRates(now).ctr, searchRates(was).ctr, format.pct), ctr);
});

test("campaigns without views show a dash for click rate, those without clicks 0%", () => {
  const { CampaignTable } = load("components/campaign-table.tsx", { "@/lib/format": format, "@/lib/client-reporting": reporting, "./ui": { Table: "table", Badge: "b" } });
  const row = (name, o) => ({ id: name, name, platform: "meta", status: "ACTIVE", ...emptyTotals(), ...o });
  const rows = all(CampaignTable({ currency: "INR", rows: [row("Busy", { spend: 900, clicks: 30, impressions: 2000 }), row("Not clicked", { spend: 50, impressions: 700 }), row("Not shown", {})] }), "tr").map((tr) => all(tr, "td").map(words));
  assert.deepEqual(rows.map((cells) => [cells[0], cells[4]]), [["Busy", "1.50%"], ["Not clicked", "0.00%"], ["Not shown", "—"]]);
});

test("measured results: a page that left Google has no click rate afterwards", async () => {
  const result = (after) => ({ id: after.impressions, title: "Page", status: "done", data: { outcome: { verdict: "worse", before: { clicks: 40, impressions: 2000, ctr: 2 }, after } } });
  const rows = [result({ clicks: 0, impressions: 0, ctr: 0 }), result({ clicks: 0, impressions: 90, ctr: 0 })], list = { from: () => list, where: () => list, orderBy: () => list, limit: async () => rows };
  const { SeoDigest } = load("components/seo-digest.tsx", { "@/lib/db": { db: { select: () => list }, contentIdeas: {} }, "drizzle-orm": anything, "./ui": { Card: "card" }, "./client-link": { default: "a" }, "./move-arrow": { OutArrow: "i" } });
  assert.deepEqual(all(await SeoDigest({}), "li").map((li) => words(li).split(" · ").at(-1)), ["CTR 2.00% → —", "CTR 2.00% → 0.00%"]);
});

test("ad copy: the AI hears n/a for a click rate or cost per click that does not exist", async () => {
  const facts = async (o) => {
    const cur = { ...emptyTotals(), ...o }, data = { period: { start: "2026-11-01", end: "2026-11-30" }, meta: { cur, prev: emptyTotals(), campaigns: [] } };
    const { adDataFacts } = load("lib/ad-data.ts", { "./format": format, "./client-reporting": reporting, "./jobs/reports": { buildReportData: async () => data } });
    return (await adDataFacts({ currency: "INR" }, "meta")).text.split("leads/conversions, ")[1];
  };
  assert.equal(await facts({ spend: 5000, clicks: 250, impressions: 10000, leads: 20 }), "cost per lead ₹250, click-through rate 2.50%, cost per click ₹20.00.");
  assert.equal(await facts({ spend: 500, impressions: 4000 }), "cost per lead n/a, click-through rate 0.00%, cost per click n/a.");
  assert.equal(await facts({ spend: 500 }), "cost per lead n/a, click-through rate n/a, cost per click n/a.");
});

const page = (o) => ({ page: "https://brand.example/a", clicks: 12, prevClicks: 40, impressions: 300, ctr: 4, position: 8.2, score: 0, reasons: [], suggestions: [], queries: [], ctrFix: false, ...o });
const UNSEEN = page({ clicks: 0, impressions: 0, ctr: 0, position: 0 });

test("page refresh: the AI is not told that an unseen page is at position 0", async () => {
  const brief = async (item) => {
    const { buildRefreshDraft } = load("lib/content-drafts.ts", {
      "./db": { contentIdeas: {}, db: { insert: () => ({ values: (v) => ({ returning: async () => [v] }) }) } }, "./ai": { aiComplete: async () => "Better copy", brandContext: () => "" }, "./ai-learning": { learnedContext: async () => "" },
      "./page-reader": { readPageMarkdown: async () => ({ title: "A", text: "Copy" }) }, "./seo-write": { internalLinkPlan: async () => ({ keep: (x) => x }) }, "./site-connections": { getConnection: async () => null },
    });
    return (await buildRefreshDraft({ id: "c1" }, { start: "2026-11-01", end: "2026-11-30" }, item)).brief.split("\n")[0];
  };
  assert.equal(await brief(page()), "Search Console, 2026-11-01 to 2026-11-30: 12 clicks (previous period 40), 300 impressions, CTR 4.0%, average position 8.2.");
  assert.equal(await brief(UNSEEN), "Search Console, 2026-11-01 to 2026-11-30: 0 clicks (previous period 40), 0 impressions.");
});

test("connector: a page asked for by hand that Google did not show has no position", async () => {
  const ask = async (item) => {
    const { refreshPages } = load("lib/mcp-tools.ts", { "./refresh-candidates": { pageEvidence: async () => item }, "./page-analysis": { savedPageAnalysis: async () => null }, "./ctr-rewriter": { clientPage: (_, url) => url } });
    const { clicks, impressions, ctrPct, position } = (await refreshPages({ id: "c1", name: "Acme" }, { page: item.page })).pages[0];
    return { clicks, impressions, ctrPct, position };
  };
  assert.deepEqual(await ask(page()), { clicks: 12, impressions: 300, ctrPct: 4, position: 8.2 });
  assert.deepEqual(await ask(UNSEEN), { clicks: 0, impressions: 0, ctrPct: null, position: null });
});

test("ideas: a title idea names the position only of a page that Google showed", () => {
  const idea = { type: "channel_opportunity", keywords: [], data: { channel: "seo", tool: "ctr", page: "https://brand.example/a" } };
  const why = ({ clicks, impressions, ctr, position, prevClicks }) => impactOf(idea, { ...NO_FACTS, pages: new Map([["brand.example/a", { clicks, impressions, ctr, position, prevClicks }]]) }).why;
  assert.equal(why(page()), "The page was seen 300 times and clicked 12 times, at position 8.2");
  assert.equal(why(UNSEEN), "The page was seen 0 times and clicked 0 times");
});

test("no page takes a rate from derived(), which gives 0 when there is none", () => {
  const files = ["app", "components"].flatMap((dir) => fs.readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true }).map((f) => `${dir}/${String(f).replaceAll("\\", "/")}`)).filter((f) => /\.tsx?$/.test(f));
  assert.ok(files.length > 200, "the pages were found");
  assert.deepEqual(files.filter((f) => /import\s*\{[^}]*\bderived\b[^}]*\}\s*from\s*["'][^"']*\/metrics["']/.test(read(f))), [], "use searchRates(), leadStats() or purchaseStats()");
});
