/** A search or page seen fewer than ten times has no position or click rate: every list says “Too little data”, and nothing is compared with it or called a success. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
import * as dates from "../lib/dates.ts";
import * as format from "../lib/format.ts";
import * as seoNumbers from "../lib/seo-number-rules.ts";
import * as safeRules from "../lib/seo-safe-rules.ts";
import * as research from "../lib/keyword-research-math.ts";
import * as keywordRules from "../lib/page-keyword-rules.ts";
import * as connectorNotes from "../lib/mcp-number-rules.ts";
import * as findRules from "../lib/seo-find-rules.ts";
import * as sopKeywords from "../lib/seo-sop-keywords.ts";
import { normKeyword } from "../lib/rank-math.ts";
import { emptyTotals } from "../lib/metrics.ts";
import { renderReportHtml } from "../lib/report-html.ts";
import { groupSearches, placeWords } from "../lib/local-search-rules.ts";
import { productFindings } from "../lib/product-growth-math.ts";
import { NO_FACTS, impactOf } from "../lib/idea-queue-rules.ts";
import { ideasForSource, linkTargets, linkWhy } from "../lib/internal-links-math.ts";
import { bridge } from "../lib/paid-math.ts";

const require = createRequire(import.meta.url), read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
/** Stands in for any import a test does not care about; empty when put in a text or a list. */
const anything = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? [][Symbol.iterator].bind([]) : key === "then" || typeof key === "symbol" ? undefined : anything), apply: () => anything, construct: () => ({}) });
const HOOKS = { useState: (v) => [typeof v === "function" ? v() : v, () => {}], useMemo: (f) => f() };
/** Runs one file with these stand-ins; every other import of the app's own code does nothing. `show` hands out parts the file keeps to itself. */
const load = (file, mocks = {}, show = []) => {
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText + show.map((n) => `\nexports.${n} = ${n};`).join(""), exports = {};
  const known = { react: HOOKS, "@/lib/seo-number-rules": seoNumbers, "./seo-number-rules": seoNumbers, "@/lib/format": format, ...mocks };
  vm.runInNewContext(code, { exports, require: (id) => (id in known ? known[id] : /^(\.|@\/|server-only|lucide-react|drizzle-orm|date-fns)/.test(id) ? anything : require(id)), URL, URLSearchParams, Date, Promise, Set, Map, Error, Intl, Response, console, process });
  return exports;
};
/** A screen as plain elements: its own components are run, stand-ins keep what was put in them. */
const draw = async (n) => {
  n = await n;
  if (Array.isArray(n)) return Promise.all(n.map(draw));
  if (!n || typeof n !== "object" || !n.props) return n;
  if (typeof n.type === "function" && n.type !== anything) return draw(n.type(n.props));
  return { ...n, props: { ...n.props, children: await draw(n.props.children) } };
};
const words = (n) => (n === null || n === undefined || typeof n === "boolean" ? "" : Array.isArray(n) ? n.map(words).join("") : typeof n === "object" ? words(n.props?.children) : String(n));
const all = (n, type) => (Array.isArray(n) ? n.flatMap((x) => all(x, type)) : n && typeof n === "object" ? [...(n.type === type ? [n] : []), ...all(n.props?.children, type)] : []);
const texts = (n, type) => [...all(n, type)].map(words);
const cells = (n) => [...all(n, "tr")].map((tr) => [...all(tr, "th"), ...all(tr, "td")].map(words));

/** Seen 6 times, exactly 10 times, often, and never. */
const RARE = { query: "seen six times", clicks: 1, impressions: 6, ctr: 16.7, position: 2.4 }, JUST = { query: "seen ten times", clicks: 0, impressions: 10, ctr: 0, position: 12 }, OFTEN = { query: "seen often", clicks: 30, impressions: 400, ctr: 7.5, position: 8.24 }, NEVER = { query: "never seen", clicks: 0, impressions: 0, ctr: 0, position: 0 };
const ROWS = [OFTEN, JUST, RARE, NEVER], acme = { id: "c1", name: "Acme", gscSiteUrl: "https://acme.example/", currency: "INR" };

test("client report: top search terms", () => {
  const cur = { ...emptyTotals(), clicks: 31, impressions: 416, positionSum: 3400 }, data = { type: "weekly", client: { name: "Acme", currency: "INR", website: null }, period: { start: "2026-11-09", end: "2026-11-15" }, previous: { start: "2026-11-02", end: "2026-11-08" }, seoPeriod: { start: "2026-11-06", end: "2026-11-12" }, social: { published: 0 }, alerts: [], seo: { cur, prev: cur, topKeywords: ROWS.slice(0, 3) } };
  const html = renderReportHtml({ agency: "DBS", footer: null, summary: "", clientName: "Acme", data });
  const row = (q) => html.split(q)[1].split("</tr>")[0].replace(/<[^>]+>/g, "|").split("|").map((x) => x.trim()).filter(Boolean);
  assert.deepEqual(row(OFTEN.query), ["30", "400", "8.2"]);
  assert.deepEqual(row(JUST.query), ["0", "10", "12.0"]);
  assert.deepEqual(row(RARE.query), ["1", "6", "Too little data"]);
});

// ─── Local searches ─────────────────────────────────────
const local = (query, now, before) => ({ query, clicks: 0, impressions: now[0], positionSum: now[0] * now[1], prevClicks: 0, prevImpressions: before[0], prevPositionSum: before[0] * before[1] });
const localData = () => {
  const { groups } = groupSearches([
    local("shop near me", [40, 6], [50, 8]), local("open shop near me", [10, 7], [10, 9]), local("best shop near me", [30, 8], [6, 41]), local("late shop near me", [9, 4], [30, 12]),
    local("shop testabad", [7, 4], [20, 9]), local("shop samplepur", [12, 7], [8, 22]),
  ], [], placeWords(["Testabad", "Samplepur"]), []);
  return { lastDay: "2026-11-30", places: 2, fair: { cur: {}, prev: {} }, compared: true, groups, unseen: [] };
};
test("local searches: a change needs ten views in both periods, and so does “close to the top 3”", () => {
  const [near, ...towns] = localData().groups;
  assert.deepEqual(Object.fromEntries(near.searches.map((s) => [s.query, s.before])), { "shop near me": 8, "open shop near me": 9, "best shop near me": null, "late shop near me": null });
  assert.equal(near.close, 3); // all but the one seen 9 times
  assert.deepEqual(towns.map((g) => [g.place, g.before, g.close]), [["Samplepur", null, 1], ["Testabad", null, 0]]);
});
test("local searches: screen and connector say so in place of a position", async () => {
  const data = localData(), { LocalSearches } = load("components/local-growth.tsx", { "@/lib/local-growth": { localSearches: async () => data }, "@/lib/dates": { prettyRange: () => "", prettyDate: () => "" }, "./ui": { Card: "section", Delta: ({ cur, prev, places }) => (places ? ` from ${prev} to ${cur}` : ""), Badge: "b" }, "./local-ui": { Reveal: "details" } });
  const screen = await draw(LocalSearches({ client: acme, range: {}, prev: {}, pagesHref: "#" }));
  assert.deepEqual(cells(screen).filter((c) => c[0] !== "Search").map((c) => [c[0], c[3]]), [["shop near me", "6.0 from 8 to 6"], ["best shop near me", "8.0"], ["open shop near me", "7.0 from 9 to 7"], ["late shop near me", "Too little data"], ["shop samplepur", "7.0"], ["shop testabad", "Too little data"]]);
  assert.deepEqual(texts(screen, "div").filter((t) => /^Position/.test(t)), ["Position6.6 from 11.4 to 6.6", "Position7.0", "PositionToo little data"]);
  const out = await load("lib/mcp-local.ts", { "./local-growth": { localSearches: async () => data }, "./mcp-tools": { range: () => ({}), ToolError: Error }, "./mcp-number-rules": connectorNotes }).searches(acme, {});
  const [me, samplepur, testabad] = out.places, pos = ({ position, positionBefore, positionNote }) => [position, positionBefore, positionNote];
  assert.deepEqual([pos(samplepur), pos(testabad)], [[7, null, undefined], [null, null, "Too little data"]]);
  assert.deepEqual([...me.top].map((x) => [x.search, x.timesShown, ...pos(x)]), [["shop near me", 40, 6, 8, undefined], ["best shop near me", 30, 8, null, undefined], ["open shop near me", 10, 7, 9, undefined], ["late shop near me", 9, null, null, "Too little data"]]);
});

// ─── One page's searches ────────────────────────────────
test("page analysis: the page's own searches", async () => {
  const facts = { words: 1, headings: 1, internalLinks: 1, imagesNoAlt: 0, images: 0, title: "", h1: "", description: "", schema: [], faq: false };
  const { PageAnalysisPanel } = load("components/page-analysis-panel.tsx", { "@/lib/page-analysis": { analysisEdits: () => [] }, "@/lib/dates": { prettyDate: () => "" }, "./ui": { Badge: "b" } });
  const rows = cells(await draw(PageAnalysisPanel({ a: { at: "", score: 1, facts, ai: null, findings: [], outline: [], coverage: ROWS.map((q) => ({ ...q, status: "strong" })) } }))).slice(1);
  assert.deepEqual(rows.map((c) => c.slice(0, 3)), [["seen often", "8.2", "400"], ["seen ten times", "12.0", "10"], ["seen six times", "Too little data", "6"], ["never seen", "—", "0"]]);
});
test("title rewriter: the keywords to choose from", async () => {
  const { CtrTargetKeyword } = load("components/ctr-target-keyword.tsx", { "@/components/select": { Select: "select" }, "@/lib/page-keyword-rules": keywordRules });
  const elsewhere = { page: "https://acme.example/b", position: 4 };
  const options = texts(await draw(CtrTargetKeyword({ start: 0, options: [{ ...OFTEN, elsewhere: null }, { ...OFTEN, query: "shared", elsewhere }, { ...JUST, elsewhere: null }, { ...RARE, elsewhere: null }, { ...RARE, query: "shared and rare", elsewhere }, { ...NEVER, elsewhere: null }] })), "option");
  assert.deepEqual(options.slice(0, 6), [
    "seen often · 400 impressions · pos 8.2", "⚠ shared · 400 impressions · pos 8.2 · another page ranks higher", "seen ten times · 10 impressions · pos 12.0",
    "seen six times · 6 impressions · too little data", "⚠ shared and rare · 6 impressions · too little data · another page ranks for it", "never seen · not seen in Search Console for this page",
  ]);
});
const candidate = (x, queries = []) => ({ page: `https://acme.example/${x.query.replaceAll(" ", "-")}`, prevClicks: 90, reasons: ["Clicks fell"], suggestions: [], ctrFix: false, queries, ...x });
test("pages to refresh: the page and its searches", async () => {
  const { ChannelWorkbench } = load("components/channel-workbench.tsx", {
    "@/lib/queries": { findClient: async () => acme, selectedClientId: async () => "c1", clientOptions: async () => [], one: (v) => v }, "@/lib/date-range": { selectedRange: () => ({ current: {}, previous: {} }), rangeQuery: () => [] },
    "@/lib/refresh-candidates": { refreshCandidates: async () => ({ items: [candidate(OFTEN, ROWS.slice(0, 3)), candidate(JUST), candidate(RARE)] }) }, "@/lib/seo-pages": { SEO_PAGE: {} }, "@/lib/client-services": { servicesOf: () => [] },
    "@/lib/settings": { getSetting: async () => null, isConfigured: { ai: async () => true } }, "./page-analysis-panel": { EditTicks: "ul" },
  });
  const screen = await draw(ChannelWorkbench({ channel: "seo", mode: "content-refresh", searchParams: {} })), about = (type, word) => texts(screen, type).filter((t) => t.includes(word) && t.length < 120);
  assert.deepEqual(about("p", "CTR "), ["30 clicks (was 90) · 400 impressions · CTR 7.5% · position 8.2", "0 clicks (was 90) · 10 impressions · CTR 0.0% · position 12.0", "1 clicks (was 90) · 6 impressions · CTR Too little data · position Too little data"]);
  assert.deepEqual(about("li", "position"), ["seen often · position 8.2 · 400 impressions · 30 clicks", "seen ten times · position 12.0 · 10 impressions · 0 clicks", "seen six times · position Too little data · 6 impressions · 1 clicks"]);
});
test("refresh draft: its evidence", async () => {
  const brief = async (item) => {
    const { buildRefreshDraft } = load("lib/content-drafts.ts", {
      "./db": { contentIdeas: {}, db: { insert: () => ({ values: (v) => ({ returning: async () => [v] }) }) } }, "./ai": { aiComplete: async () => "Better copy", brandContext: () => "" }, "./ai-learning": { learnedContext: async () => "" },
      "./page-reader": { readPageMarkdown: async () => ({ title: "A", text: "Copy" }) }, "./seo-write": { internalLinkPlan: async () => ({ keep: (x) => x }) }, "./site-connections": { getConnection: async () => null },
    });
    return (await buildRefreshDraft(acme, { start: "2026-11-01", end: "2026-11-30" }, item)).brief.split("\n");
  };
  const often = await brief(candidate(OFTEN, ROWS.slice(0, 3)));
  assert.match(often[0], /400 impressions, CTR 7\.5%, average position 8\.2\.$/);
  assert.deepEqual(often.filter((l) => / impressions, \d+ clicks$/.test(l)), ["- seen often: position 8.2, 400 impressions, 30 clicks", "- seen ten times: position 12.0, 10 impressions, 0 clicks", "- seen six times: too little data for a position, 6 impressions, 1 clicks"]);
  assert.match((await brief(candidate(JUST)))[0], /10 impressions, CTR 0\.0%, average position 12\.0\.$/);
  assert.match((await brief(candidate(RARE)))[0], /6 impressions \(too little data for a CTR or a position\)\.$/);
});

// ─── Page changes ───────────────────────────────────────
const was = (o, searches = []) => ({ start: "2026-10-01", end: "2026-10-28", ...o, searches }), seen = (query, impressions, position, clicks = 0) => ({ query, clicks, impressions, position });
test("page changes: a search is compared only when both sides have enough views", () => {
  const before = [seen("steady", 50, 9), seen("rare before", 8, 3, 9), seen("rare after", 40, 9, 8), seen("rare twice", 3, 5, 7), seen("gone", 30, 4, 6)], after = [seen("steady", 60, 6.5), seen("rare before", 40, 11), seen("rare after", 9, 2), seen("rare twice", 4, 2)];
  const moves = (b, a) => Object.fromEntries(safeRules.compareSearches(b, a).map((x) => [x.query, x.move]));
  assert.deepEqual(moves(before, after), { "rare before": "Too little data → 11.0", "rare after": "9.0 → Too little data", "rare twice": "Too little data", gone: "4.0 → not shown", steady: "9.0 → 6.5" });
  // Only a page's biggest searches are kept: one missing from a full list may still have been shown.
  const full = [...after, ...Array.from({ length: safeRules.PAGE_SEARCHES - after.length }, (_, i) => seen(`other ${i}`, 90, 5))];
  assert.equal(moves(before, full).gone, "4.0 → not in the top 25");
  assert.equal(moves(before, full.slice(1)).gone, "4.0 → not shown");
});
test("page changes: the table and the “Safe change” box", async () => {
  const release = (url, baseline, after) => ({ id: url, url, key: safeRules.pageKeyOf(url), changedOn: "2026-11-01", freezeUntil: "2026-11-29", baseline, result: after && { verdict: "improved", after } }), site = "https://acme.example";
  const page = (n) => ({ clicks: n.clicks, impressions: n.impressions, position: n.position });
  const releases = [release(`${site}/often`, was(page(OFTEN), [RARE]), was(page({ ...OFTEN, position: 6 }), [OFTEN])), release(`${site}/fell`, was(page(OFTEN)), was(page(RARE))), release(`${site}/rose`, was(page(RARE)), was(page(JUST))), release(`${site}/rare`, was(page(RARE)), was(page(RARE))), release(`${site}/gone`, was(page(OFTEN)), was(page(NEVER))), release(`${site}/waiting`, was(page(RARE))), release(`${site}/unread`, null)];
  let base;
  const { Releases, SafeChange } = load("components/seo-sop.tsx", {
    "@/lib/seo-safe-rules": safeRules, "@/lib/seo-sop-keywords": sopKeywords, "@/lib/dates": { ...dates, today: () => "2026-12-30" }, "@/lib/seo-safe": { riskFor: async () => ({ level: "none" }), pageNumbers: async () => base },
    "@/components/ui": { Card: "section", Badge: "b", Table: "table" },
  }, ["Releases", "SafeChange"]);
  const rows = cells(await draw(Releases({ c: acme, w: { releases, changes: [] }, back: "" })));
  assert.deepEqual(rows.map((c) => c[3]), ["8.2 → 6.0", "8.2 → Too little data", "Too little data → 12.0", "Too little data", "8.2 → —", "Too little data", "—"]);
  assert.match(rows[0][4], /seen six times: Too little data → not shown$/);
  const box = async (n) => { base = n && was(page(n)); return words(await draw(SafeChange({ c: acme, p: { url: `${site}/new` }, w: { releases: [], changes: [] }, drafts: [] }))); };
  assert.match(await box(OFTEN), /30 clicks, 400 impressions, average position 8\.2 \(/);
  assert.match(await box(JUST), /0 clicks, 10 impressions, average position 12\.0 \(/);
  assert.match(await box(RARE), /1 clicks, 6 impressions, too little data for a position \(/);
  assert.match(await box(NEVER), /0 clicks, 0 impressions \(/);
  assert.match(await box(null), /Not enough Search Console data stored/);
});

// ─── Products ───────────────────────────────────────────
test("products: the table, and what sells through ads", async () => {
  const audit = { at: "", checked: 4, total: 4, rows: ROWS.map((r) => ({ ...r, url: `https://acme.example/${r.query}`, h1: r.query, title: "T", issues: ["Title too long"] })) };
  const { ProductSeo } = load("components/product-seo.tsx", { "@/lib/queries": { findClient: async () => acme, selectedClientId: async () => "c1" }, "@/lib/seo-pages": { SEO_PAGE: {} }, "@/lib/product-seo": { loadProductAudit: async () => audit }, "./steps": { withCurrent: (s) => s }, "./ui": { Card: "section", Badge: "b" } });
  assert.deepEqual(cells(await draw(ProductSeo({ searchParams: {} }))).slice(1).map((c) => c[4]), ["400 impr. · pos 8.24", "10 impr. · pos 12", "6 impr. · too little data", "—"]);
  const offer = { offerId: "a1", title: "Acme part", description: "x".repeat(200), link: "", brand: "Acme", color: "", size: "", material: "", gtin: true, image: "", status: "ELIGIBLE", issues: [], clicks: 5, impressions: 100, ads: { spend: 100, clicks: 20, conversions: 4, value: 900 } };
  const says = (impressions, position) => productFindings([offer], { issues: [], impressions, clicks: 0, position, queries: [] }, 25).map((f) => f.text).find((t) => t.startsWith("Sells through ads"));
  assert.equal(says(10, 18), "Sells through ads, but sits at position 18 in free Google results. Improve this page first");
  assert.equal(says(6, 18), "Sells through ads, but was seen only 6 times in free Google results. Improve this page first");
  assert.equal(says(1, 18), "Sells through ads, but was seen only once in free Google results. Improve this page first");
  assert.equal(says(0, null), "Sells through ads, but gets no views in free Google results. Improve this page first");
});

// ─── Keyword research ───────────────────────────────────
const idea = (keyword, searches = 1000) => ({ keyword, searches, competition: null, competitionIndex: null, lowBid: null, highBid: null, trend: [] });
const PAGE = "https://acme.example/parts", gsc = (r) => ({ clicks: r.clicks, impressions: r.impressions, position: r.position, ctr: r.ctr, page: PAGE, pages: [{ page: PAGE, clicks: r.clicks, impressions: r.impressions, position: r.position }] });
const LOW = { query: "seen nine times", clicks: 0, impressions: 9, ctr: 0, position: 44 };
const shownFor = new Map([OFTEN, JUST, RARE, LOW].map((r) => [r.query, gsc(r)])), ideas = [...shownFor.keys(), "not ranking"].map((k) => idea(k)), by = (rows) => Object.fromEntries(rows.map((r) => [r.keyword, r]));
test("keyword research: a rare search is neither winning nor ranking low, and keeps its place in the plan", () => {
  const rows = research.ideaRows(ideas, shownFor, new Set()), r = by(rows);
  assert.deepEqual(rows.map((x) => research.positionOf(x)), [8.2, 12, "Too little data", "Too little data", null]);
  assert.deepEqual(rows.map((x) => x.gscStatus), ["quick_win", "showing", "showing", "showing", "none"]);
  assert.deepEqual(rows.map((x) => x.standing), ["Page 1: push into top 3", "Page 2: quick win", "Too little data for a position", "Too little data for a position", "Not ranking: needs a page"]);
  assert.equal(r[RARE.query].score, r["not ranking"].score); // not “already top 3”, which scores lowest
  assert.equal(research.gscStatus(gsc({ ...RARE, impressions: 10 })), "winning");
  assert.equal(research.gscStatus(gsc({ ...LOW, impressions: 10 })), "low");
  // Sorted by position, unknown ones come last either way.
  for (const desc of [false, true]) assert.deepEqual(new Set(research.sortIdeas(rows, "position", desc).slice(2).map((x) => x.keyword)), new Set([RARE.query, LOW.query, "not ranking"]));
  assert.deepEqual(research.ideasCsv(rows, "INR").split("\n").slice(1).map((l) => l.split(",")[6]), ["8.2", "12", "Too little data", "Too little data", ""]);
  // What Google already shows the site for still reaches the plan first.
  assert.deepEqual(research.ideasForAi([...rows].reverse(), 4).map((x) => x.keyword).sort(), [...shownFor.keys()].sort());
  assert.equal(r[RARE.query].page, PAGE);
});
test("keyword research: table, page map and plan", async () => {
  const rows = research.ideaRows(ideas, shownFor, new Set()), stats = { "@/lib/keyword-research-math": research };
  const { KeywordTable } = load("components/keyword-research-table.tsx", { ...stats, "./permissions": { useAllowed: () => true }, "@/lib/keyword-data-math": { volumeLabel: String }, "./ui": { Badge: "b" } });
  const table = await draw(KeywordTable({ rows, clientId: "c1", researchId: "r1", seeds: [], currency: "INR", goal: false })), line = Object.fromEntries([...all(table, "tr")].slice(1).map((tr) => { const td = [...all(tr, "td")]; return [words(td[1]), [words(td[6]), td[6].props.title, words(td[7])]]; }));
  assert.deepEqual(line, {
    "seen often": ["8.2", "400 impressions · 30 clicks · CTR 7.5%", "/partsQuick win"], "seen ten times": ["12", "10 impressions · 0 clicks · CTR 0%", "/partsShowing"],
    "seen six times": ["Too little data", "6 impressions · 1 clicks · CTR Too little data", "/partsShowing"], "seen nine times": ["Too little data", "9 impressions · 0 clicks · CTR Too little data", "/partsShowing"], "not ranking": ["—", undefined, "Not showing"],
  });
  const { PageMapView, Plan } = load("components/keyword-research.tsx", { ...stats, "@/lib/keyword-data-math": { volumeLabel: (n) => ` ${n} ` }, "./ui": { Card: "section", Badge: "b" } }, ["PageMapView", "Plan"]);
  const chips = (n) => texts(n, "span").filter((t) => /^(seen|not ranking)/.test(t));
  assert.deepEqual(chips(await draw(PageMapView({ rows }))), ["seen often#8", "seen ten times#12", "seen six timestoo little data", "seen nine timestoo little data"]);
  const cluster = { name: "Parts", intent: "buy", pageType: "product", priority: 1, why: "", page: null, action: "new", keywords: ideas.map((i) => i.keyword), split: [], searches: 0 };
  const plan = await draw(Plan({ c: acme, ai: true, rows, research: { id: "r1", goal: "", strategy: { createdAt: 0, summary: "", profileMissing: [], clusters: [cluster], quickWins: [], skipped: [], gaps: [] } } }));
  assert.deepEqual(chips(plan), ["seen often 1000 #8", "seen ten times 1000 #12", "seen six times 1000 position: too little data", "seen nine times 1000 position: too little data", "not ranking 1000 "]);
});
test("keyword research saved without pages: which page ranks is not known, which is not 0", async () => {
  const { Report, PageMapView } = load("components/keyword-research.tsx", { "@/lib/keyword-research-math": research, "@/lib/keyword-data-math": { volumeLabel: (n) => ` ${n} `, LOCATIONS: [] }, "./ui": { Card: "section", Badge: "b" } }, ["Report", "PageMapView"]);
  const made = (pages) => research.ideaRows(ideas.map((i) => ({ ...i, highBid: 20 })), pages ? shownFor : new Map([...shownFor].map(([k, g]) => [k, { ...g, page: null, pages: [] }])), new Set()), saved = { id: "r1", goal: "", seeds: [], source: "google_ads", createdAt: 0, strategy: null };
  const report = async (pages) => { const n = await draw(Report({ c: acme, research: saved, rows: made(pages), view: "pages", ai: true })); return { tiles: [...all(n, "div")].filter((d) => /^stat-card/.test(d.props.className)).map(words), text: words(n) }; };
  const known = await report(true), unknown = await report(false);
  assert.deepEqual(known.tiles.slice(1), ["Already ranking4on 1 page (Search Console)", "Quick wins1positions 4–20 or low CTR", "Split across pages0pages competing with each other", "Commercial, no page yet1need a new or better page"]);
  assert.deepEqual(unknown.tiles.slice(1), ["Already ranking4in Search Console", "Quick wins1positions 4–20 or low CTR", "Commercial, no page yet1need a new or better page"]);
  assert.match(known.text, /Pages \(1\)/); assert.doesNotMatch(known.text, /saved without pages/);
  assert.doesNotMatch(unknown.text, /Pages \(/); assert.match(unknown.text, /This research was saved without pages\./);
  // “The site doesn't show for these yet” lists only keywords it really doesn't show for.
  for (const pages of [true, false]) assert.deepEqual(texts(await draw(PageMapView({ rows: made(pages) })), "section").at(-1).split("new pages.")[1].trim(), "not ranking 1000");
});
test("keyword research: a search saved without pages reads its views too, and the AI is told when there are too few", async () => {
  const saved = [OFTEN, JUST, RARE].map((r) => ({ ...r, ctr: r.ctr + 0.0123 })), table = (name) => ({ name }), asked = [];
  const { researchRows, buildStrategy } = load("lib/keyword-research.ts", {
    "./db": { keywordStats: table("stats"), rankKeywords: table("tracked"), pageStats: table("pages"), db: { select: (cols) => ({ from: (t) => ({ where: () => { const rows = t.name === "stats" ? saved.map((r) => Object.fromEntries(Object.keys(cols).map((k) => [k, r[k]]))) : []; return Object.assign(Promise.resolve(rows), { orderBy: () => ({ limit: async () => [] }) }); } }) }) } },
    "./keyword-research-math": { ...research, cleanStrategy: () => ({}) }, "./rank-math": { normKeyword }, "./business-profile": { missingProfile: () => [] }, "./ai": { brandContext: () => "", aiJson: async (_, text) => { asked.push(text); return {}; } },
  });
  const old = { ideas: [...ideas, idea(OFTEN.query + " x", null)], gsc: null, goal: null, strategy: null, seeds: [] }, rows = await researchRows(acme, old), r = by(rows);
  assert.deepEqual(rows.slice(0, 3).map((x) => [research.positionOf(x), x.gscStatus, x.gsc.impressions, x.gsc.ctr]), [[8.2, "quick_win", 400, 7.5], [12, "showing", 10, 0], ["Too little data", "showing", 6, 16.7]]);
  assert.equal(r["not ranking"].gscStatus, "none");
  // Four weeks of views are not the 90 days an estimate is worked out from.
  assert.equal(by(await researchRows(acme, { ...old, ideas: [idea(OFTEN.query, null)] }))[OFTEN.query].estimated, false);
  await buildStrategy(acme, old).catch(() => {});
  const told = Object.fromEntries(asked[0].split("\n").filter((l) => / \| (commercial|informational) \| /.test(l)).map((l) => { const c = l.split(" | "); return [c[0], c[6]]; }));
  assert.deepEqual(told, { "seen often": "8.2", "seen ten times": "12", "seen six times": "too little data", "seen nine times": "-", "not ranking": "-" });
});
test("find a keyword: too few views, not found, not checked and not connected are four answers", async () => {
  const k = (r) => ({ id: r.query, keyword: r.query, impressions: r.impressions, position: r.impressions ? r.position : null, verdict: "keep", pageId: null, gscPage: null }), tracked = (r, o) => ({ keyword: r.query, current: null, impressions: 0, ...o });
  const find = async ({ keywords = [], ranks = [], read = true, client = acme }) => {
    const { SeoFind } = load("components/seo-find.tsx", {
      "@/lib/queries": { findClient: async () => client, selectedClientId: async () => "c1" }, "@/lib/seo-pages": { SEO_PAGE: {} }, "@/lib/seo-sop": { workbook: async () => ({ pages: [], changes: [], keywords: keywords.map(k) }), indexRows: async () => [] }, "@/lib/rank-tracker": { rankTable: async () => ranks },
      "@/lib/seo-research": { readResearch: async () => ({ groups: [] }) }, "@/lib/seo-queue": { seoQueue: async () => ({ items: [], frozen: [] }) }, "@/lib/seo-safe-rules": safeRules, "@/lib/seo-find-rules": findRules, "@/lib/seo-sop-keywords": sopKeywords, "@/lib/gsc-store": { searchRead: async () => read }, "./ui": {},
    });
    const screen = await draw(SeoFind({ searchParams: { q: "seen" } }));
    return Object.fromEntries([...all(screen, "li")].map((li) => [words(all(li, "h2")[0]), words(all(li, "dd")[1])]));
  };
  assert.deepEqual(await find({ keywords: ROWS }), { "seen often": "8.2", "seen ten times": "12.0", "seen six times": "Too little data", "never seen": "Not found" });
  // A tracked keyword's own figure comes first; too few views there too is still not “not found”.
  assert.deepEqual(await find({ keywords: [RARE], ranks: [tracked(RARE, { current: 9.1, impressions: 60 }), tracked(LOW, { impressions: 9 }), tracked(NEVER)] }), { "seen six times": "9.1", "seen nine times": "Too little data", "never seen": "Not found" });
  assert.deepEqual(await find({ keywords: [NEVER], read: false }), { "never seen": "Not checked yet" });
  assert.deepEqual(await find({ keywords: [NEVER, OFTEN], read: false }), { "never seen": "Not found", "seen often": "8.2" }); // read, but longer ago
  assert.deepEqual(await find({ keywords: [NEVER], read: false, client: { ...acme, gscSiteUrl: null } }), { "never seen": "Not connected" });
});

// ─── Topics, ideas, links and ads ───────────────────────
test("article topics: the search behind a topic", async () => {
  const entries = ROWS.slice(0, 3).map((query) => ({ id: query.query, title: query.query, status: "topic", weekStart: "2026-11-30", keywords: [], data: { source: "ai", evidence: { period: { start: "2026-11-01", end: "2026-11-30" }, query } } }));
  const list = (rows) => { const q = Object.assign(Promise.resolve(rows), { from: () => q, where: () => q, orderBy: () => q, limit: () => q }); return q; };
  const { ArticleWorkspace } = load("components/article-workspace.tsx", {
    "@/lib/db": { editorialEntries: { entries: true }, editorialAutomations: {}, contentIdeas: {}, siteConnections: {}, siteContentSnapshots: {}, jobRuns: {}, db: { query: { editorialAutomations: { findFirst: async () => undefined } }, select: () => ({ from: (t) => list(t.entries ? entries : []) }) } },
    "@/lib/queries": { findClient: async () => acme, selectedClientId: async () => "c1", one: (v) => v }, "@/lib/editorial-policy": { localDay: () => "2026-12-01", monday: () => "2026-11-30", shiftDay: () => "2026-12-07", WEEKDAYS: [], articleChecks: () => [] },
    "@/lib/advice": { articleProblems: async () => new Map() }, "@/lib/seo-pages": { SEO_PAGE: {} }, "date-fns-tz": { formatInTimeZone: () => "" }, "./ui": { Card: "section", Badge: "b" },
  });
  const said = texts(await draw(ArticleWorkspace({ searchParams: {} })), "section").flatMap((t) => t.match(/\d+ impressions · \d+ clicks · avg\. position (Too little data|[\d.]+|—)/)?.[0] ?? []);
  assert.deepEqual(said, ["400 impressions · 30 clicks · avg. position 8.2", "10 impressions · 0 clicks · avg. position 12.0", "6 impressions · 1 clicks · avg. position Too little data"]);
});
test("ideas: why one comes first", () => {
  const why = (x) => impactOf({ type: "channel_opportunity", keywords: [], data: { channel: "seo", tool: "ctr", page: "https://acme.example/a" } }, { ...NO_FACTS, pages: new Map([["acme.example/a", { ...x, prevClicks: 90 }]]) }).why;
  assert.match(why(OFTEN), /seen 400 times and clicked 30 times, at position 8\.2/);
  assert.match(why(JUST), /seen 10 times and clicked 0 times, at position 12\.0/);
  assert.match(why(RARE), /seen 6 times and clicked 1 times(?!, at)/);
});
test("internal links: why this page", () => {
  const why = (...rows) => { const [t] = linkTargets(rows.map((r) => ({ page: PAGE, ...r })), "Acme", 25, () => "tracked"); return linkWhy(t, t.anchors[0]); };
  const shows = "No page in your keyword map has this phrase. Google shows this page for it";
  assert.equal(why({ query: "spare part price", clicks: 1, impressions: 10, position: 12 }), `${shows} (position 12)`);
  assert.equal(why({ query: "spare part price", clicks: 1, impressions: 6, position: 2.4 }), shows);
  // The best position comes from searches with enough views, whichever is read first.
  const often = { query: "spare part price", clicks: 9, impressions: 400, position: 8.24 }, rare = { query: "spare part lids", clicks: 1, impressions: 6, position: 2.4 };
  for (const rows of [[often, rare], [rare, often]]) assert.equal(why(...rows), `${shows} (position 8.2)`);
  const [t] = linkTargets([{ page: PAGE, ...rare }], "Acme", 25, () => "tracked"), [link] = ideasForSource({ url: "https://acme.example/blog", paras: ["<p>We also sell spare part lids in every size for every use.</p>"], links: [] }, [t]);
  assert.deepEqual([link.why, link.position], [shows, null]);
});
test("ads: “already in the top 3” needs ten views", () => {
  const overlap = (impressions) => bridge([{ term: "spare part", status: "NONE", clicks: 10, cost: 800, conversions: 0, campaign: "S" }], [{ query: "spare part", position: 2, clicks: 6, impressions }]).some((f) => f.type === "organic_overlap");
  assert.deepEqual([9, 10].map(overlap), [false, true]);
});
