/** Competitors (live Google results): the keyword worth most comes first and leads to the client's own page, and a share moves in points. */
import test from "node:test";
import assert from "node:assert/strict";
import { all, draw, load, parts, real, texts, words } from "./fixtures/screen.mjs";
import { memoryDb } from "./fixtures/memory-db.mjs";

const view = real("lib/competitor-view-rules.ts"), math = real("lib/seo-insights-math.ts"), SITE = "https://leafyard.example";
const gap = (keyword, searches, clientPosition, leaderPosition = 1, more = {}) => ({ keyword, searches, clientPosition, leader: "green.example", leaderPosition, leaderUrl: "https://green.example/x", competitorsAhead: 1, ...more });

test("what is worth most clicks comes first; unknown searches never lead", () => {
  const rows = [gap("no number", null, null), gap("small, far", 50, null), gap("big, close", 900, 2), gap("big, far", 900, 14), gap("no number, close", null, 6)];
  assert.deepEqual(view.byWorth(rows).map((g) => g.keyword), ["big, far", "big, close", "small, far", "no number, close", "no number"]);
  assert.equal(view.gapTitle(rows[3]), "“big, far”: green.example is at 1, you are at 14"); assert.equal(view.gapTitle(rows[1]), "“small, far”: green.example is at 1, you don't show");
  assert.equal(view.gapHint(rows.slice(0, 1)), "1 keyword · first: “no number”"); assert.equal(view.gapHint(rows), "5 keywords · first: “no number”");
});
test("the line on who takes the clicks names another website, never the client itself", () => {
  const x = (domain, share, isClient = false) => ({ domain, share, isClient, clicks: 1, keywords: 1, top3: 1, top10: 1, avgPosition: 1 });
  assert.equal(view.shareHint([x("me.example", 40, true), x("green.example", 30)], x("me.example", 40, true)), "most: green.example 30.0% · you: 40.0%"); assert.equal(view.shareHint([x("green.example", 30)], null), "most: green.example 30.0% · you: 0.0%"); assert.equal(view.shareHint([x("me.example", 100, true)], x("me.example", 100, true)), "you: 100.0%");
});

const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
/** The page for a client. `results`: keyword → [[domain, position], …] read today, `before`: the same ten days ago. */
async function screen({ results = {}, before = {}, volumes = {}, ready = true, tracking = true, approved = {}, excluded = [] }) {
  const names = [...new Set([...Object.keys(results), ...Object.keys(before)])], id = (k) => `k${names.indexOf(k)}`, rows = (r, date) => Object.entries(r).flatMap(([k, list]) => list.map(([domain, position]) => ({ keywordId: id(k), date, domain, position, url: `https://${domain}/${k.replace(/ /g, "-")}` })));
  const m = memoryDb({ rankKeywords: names.map((keyword) => ({ id: id(keyword), clientId: "c1", keyword })), serpResults: [...rows(results, day(0)), ...rows(before, day(10))], keywordVolumes: [], indexStatus: [], seoServices: [] }, (sql, at, [column, value]) => (/<=/.test(sql) ? at.serpResults.date <= value : undefined));
  const insights = load("lib/seo-insights.ts", { "drizzle-orm": m.orm, "./db": { db: m.db, ...m.columns }, "./tracked-keywords": { trackedNow: undefined }, "./keyword-data": { volumesFor: async () => new Map(Object.entries(volumes).map(([k, searches]) => [k, { searches }])) }, "./rank-math": real("lib/rank-math.ts"), "./keyword-data-math": real("lib/keyword-data-math.ts"), "./seo-insights-math": math }, { loose: true });
  const client = { id: "c1", name: "Leaf Yard", website: SITE, serpTracking: tracking };
  const { SeoCompetitors } = load("components/seo-competitors.tsx", { ...parts, "./move-arrow": { Trend: ({ dir, children }) => [dir, " ", children] }, "@/lib/queries": { findClient: async () => client, selectedClientId: async () => "c1" }, "@/lib/advice": { adviceOf: async () => ({ pageFor: (k) => approved[k] ?? null, keyword: (k) => (excluded.includes(k) ? { kind: "excluded" } : null) }) }, "@/lib/insight-view-rules": real("lib/insight-view-rules.ts"), "@/lib/seo-insights": insights, "@/lib/keyword-data-config": { getKeywordDataConfig: async () => ({}) }, "@/lib/keyword-data-math": { ...real("lib/keyword-data-math.ts"), dataforseoReady: () => ready },
    ...Object.fromEntries(["seo-pages", "dates", "format", "seo-insights-math", "competitor-view-rules"].map((f) => [`@/lib/${f}`, real(`lib/${f}.ts`)])) });
  const page = await draw({ type: SeoCompetitors, props: { searchParams: Promise.resolve({}) } }), box = (key) => all(page, (n) => n.type === "details" && n.props.id === key)[0], next = all(page, (n) => n.props?.role === "next")[0];
  return { page, text: words(page), box, rows: (key) => texts(box(key), "tr"), line: (key) => words(all(box(key), "summary")[0]), next: next && words(next), links: next ? all(next, "a").map((a) => a.props.href) : [] };
}
const NOW = { "garden care": [["green.example", 1], ["market.example", 2], ["leafyard.example", 9]], "lawn mowing": [["leafyard.example", 1], ["green.example", 4]], "tree doctor": [["green.example", 2], ["market.example", 3]] }, VOLUMES = { "garden care": 900, "lawn mowing": 300, "tree doctor": 90 };

test("the page: first the keyword worth most, then where the client stands, and the lists behind a click", async () => {
  const s = await screen({ results: NOW, before: { ...NOW, "garden care": [["green.example", 1], ["market.example", 2], ["leafyard.example", 20]] }, volumes: VOLUMES });
  assert.equal(s.next, "Do this next: “garden care”: green.example is at 1, you are at 9. 900 searches a month. See what /garden-care is missing beside theirs. Look at their page Open your page"); assert.deepEqual(s.links, ["https://green.example/garden-care", `/seo/page-improve?${new URLSearchParams({ page: `${SITE}/garden-care`, keyword: "garden care" })}`]);
  assert.match(s.text, /Your share of the clicks \d+\.\d% up [\d.]+ pts \(place 3 among the websites that show · compared with a week ago\)/); assert.match(s.text, /Where you stand · Google read \d+ \w+ \d{4} Your share/); assert.match(s.text, /Keywords in the top 10 2 of 3 \(1 in the top 3\)/); assert.match(s.text, /Keywords where someone is ahead 2 \(another website stands higher on page one\)/);
  assert.equal(s.line("ahead"), "Keywords where someone is ahead | 2 keywords · first: “garden care”"); assert.match(s.line("share"), /^Who takes the clicks \| most: green\.example [\d.]+% · you: [\d.]+%$/); assert.match(s.rows("ahead")[0], /garden care 900 9 1\. green\.example and 1 more above you Open your page/); assert.match(s.rows("ahead")[1], /tree doctor 90 don't show 2\. green\.example and 1 more above you Plan a page/);
  assert.equal(s.rows("share").length, 3); assert.ok(s.rows("share").some((r) => /^leafyard\.example You /.test(r))); assert.equal(s.rows("results").length, 3); assert.ok(all(s.page, "details").every((d) => !d.props.open));
});
test("the page: a keyword without a page on Google leads to the page approved for it", async () => {
  const s = await screen({ results: { "tree doctor": NOW["tree doctor"] }, volumes: VOLUMES, approved: { "tree doctor": `${SITE}/trees/` } });
  assert.match(s.next, /you don't show\. 90 searches a month\. See what \/trees\/ is missing beside theirs\..* Open your page$/); assert.match(s.text, /you show for none of these keywords/); assert.doesNotMatch(s.text, /compared with a week ago| pts/, "no check a week ago, no change");
  assert.match((await screen({ results: { "tree doctor": NOW["tree doctor"] } })).next, /you don't show\. No page of this website is meant for it yet\..* Plan a page$/);
});
test("the page: a tracked keyword the client excluded is never the thing to do", async () => {
  const s = await screen({ results: NOW, volumes: VOLUMES, excluded: ["garden care"] }); assert.match(s.next, /“tree doctor”/); assert.match(s.rows("ahead")[1], /^garden care .* Excluded in Keyword Review$/);
  assert.equal((await screen({ results: { "garden care": NOW["garden care"] }, excluded: ["garden care"] })).next, undefined);
});
test("the page: leading everywhere there is nothing to do, and without results it says how to get them", async () => {
  const s = await screen({ results: { "lawn mowing": NOW["lawn mowing"] } }); assert.equal(s.next, undefined); assert.equal(s.box("ahead"), undefined); assert.match(s.text, /someone is ahead 0 \(you lead wherever another website is on page one\)/);
  const off = await screen({ ready: false }); assert.match(off.text, /DataForSEO, which is paid and switched off\. Free instead: .*“Check on Google” in Keyword research/); assert.doesNotMatch(off.text, /Export CSV/); assert.match((await screen({ tracking: false })).text, /Turn on Live Google positions in Rankings/); assert.match((await screen({})).text, /appear after the next check is collected/);
});
