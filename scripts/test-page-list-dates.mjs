import test from "node:test";
import assert from "node:assert/strict";
import { load, parts, draw, words, real } from "./fixtures/screen.mjs";
import { memoryDb } from "./fixtures/memory-db.mjs";

// All pages: the days Google has not sent yet count in neither period, and the page names the days its figures cover.
const CHOSEN = { start: "2026-12-01", end: "2026-12-30" }, BEFORE = { start: "2026-11-01", end: "2026-11-30" }, numbers = real("lib/seo-number-rules.ts");
const rules = { "@/lib/crawl-math": real("lib/crawl-math.ts"), "@/lib/gsc-store-math": real("lib/gsc-store-math.ts"), "@/lib/seo-safe-rules": real("lib/seo-safe-rules.ts"), "@/lib/page-workbench-rules": real("lib/page-workbench-rules.ts"), "@/lib/draft-rules": real("lib/draft-rules.ts") };
/** One page with 10 clicks a day, from 1 November up to `sent`. */
function server(sent, { stats = [], stored = true } = {}) {
  const mem = memoryDb({ indexStatus: [], seoIssues: [], seoChanges: [], contentIdeas: [], pageStats: stats, clients: [{ id: "c", lastSyncedAt: new Date("2026-12-30T05:00:00Z") }] }), asked = [];
  const days = (w) => Math.max(0, Math.round((Date.parse(w.end < sent ? w.end : sent) - Date.parse(w.start)) / 86400000) + 1);
  const pageTotalsFor = async (_, w) => { asked.push(`${w.start} ${w.end}`); const n = stored ? days(w) : 0; return { rows: n ? [{ page: "https://a.example/pots", clicks: n * 10, impressions: n * 100, positionSum: n * 500 }] : [], exact: true, days: n, last: sent }; };
  const api = load("lib/page-workbench.ts", { "drizzle-orm": { ...mem.orm, count: () => undefined }, "@/lib/db": { db: mem.db, ...mem.columns }, "@/lib/page-totals": { pageTotalsFor }, "@/lib/search-dates": { searchDates: async (_, cur, prev) => numbers.fairDates(stored ? sent : undefined, cur, prev) }, ...rules }, { loose: true });
  return { ...api, asked };
}
const screen = async (s) => {
  const page = load("components/pages-list.tsx", { ...parts, "@/lib/seo-pages": real("lib/seo-pages.ts"), "@/lib/queries": { findClient: async () => ({ id: "c", name: "Acme", gscSiteUrl: "sc-domain:a.example" }), selectedClientId: async () => "c", one: (x) => x }, "@/lib/page-workbench": s,
    "@/lib/date-range": { selectedRange: () => ({ current: CHOSEN, previous: BEFORE }), rangeQuery: () => [] }, "@/lib/dates": real("lib/dates.ts"), "@/lib/screen-number-rules": real("lib/screen-number-rules.ts"), "@/lib/seo-number-rules": numbers, "@/lib/page-workbench-rules": rules["@/lib/page-workbench-rules"], "./date-toolbar": { DateToolbar: () => null } });
  return words(await draw(page.PagesList({ searchParams: {} })));
};

test("a steady page shows no fall only because the last days have not arrived", async () => {
  const s = server("2026-12-27"), list = await s.pageList("c", CHOSEN, BEFORE);
  assert.deepEqual(s.asked, ["2026-12-01 2026-12-27", "2026-11-01 2026-11-27"]);
  assert.deepEqual([list.rows[0].clicks, list.rows[0].prevClicks], [270, 270]);
  assert.deepEqual(list.range, { start: "2026-12-01", end: "2026-12-27" }, "the days the clicks were counted on");
  const text = await screen(s);
  assert.match(text, /270 clicks on all pages, 1 Dec – 27 Dec 2026/); assert.match(text, /Google has sent figures up to 27 Dec 2026, so 1 Dec – 27 Dec 2026 is compared with 1 Nov – 27 Nov 2026\./); assert.doesNotMatch(text, /-\d/);
});
test("with every day sent nothing is cut and nothing is explained", async () => {
  const s = server("2026-12-30"), list = await s.pageList("c", CHOSEN, BEFORE);
  assert.deepEqual([list.rows[0].clicks, list.rows[0].prevClicks, list.range], [300, 300, CHOSEN]);
  assert.doesNotMatch(await screen(s), /Google has sent/);
});
test("without stored days the last sync is shown under its own dates, and it is not compared", async () => {
  const s = server("", { stored: false, stats: [{ clientId: "c", page: "https://a.example/pots", clicks: 7, impressions: 90, position: 4, prevClicks: 7 }] }), list = await s.pageList("c", CHOSEN, BEFORE);
  assert.deepEqual([list.source, list.dates, list.range], ["snapshot", null, { start: "2026-11-30", end: "2026-12-27" }]);
  assert.match(await screen(s), /These figures are the last sync's 28 days/);
});
