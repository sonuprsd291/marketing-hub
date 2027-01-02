/** Keyword insights: every move leads to the page behind it, the top box only names a clear loss, and nothing is claimed without enough data. */
import test from "node:test";
import assert from "node:assert/strict";
import { all, draw, load, parts, real, texts, words } from "./fixtures/screen.mjs";
import { memoryDb } from "./fixtures/memory-db.mjs";

const view = real("lib/insight-view-rules.ts"), math = real("lib/seo-insights-math.ts"), { firstLook, mainPages, movedHint, notServed, ownCountries, pagesHint, placesHint, standHint, wantedHint, withPages } = view;
const SITE = "https://leafyard.example", at = (p) => `${SITE}${p}`, pq = (query, page, impressions, clicks = 0, position = 5) => ({ query, page: at(page), impressions, clicks, position });
const row = (key, clicks, impressions, position) => ({ key, clicks, impressions, position }), none = () => null;

test("the page behind a search is the one Google shows most, and a switch is named", () => {
  const now = mainPages([pq("lawn care", "/b/", 60), pq("lawn care", "/a/", 40), pq("rare", "/a/", 6)]), before = mainPages([pq("lawn care", "/a/", 80), pq("rare", "/b/", 9), pq("gone", "/old/", 90)]);
  const m = math.keywordMovers([row("lawn care", 2, 100, 9), row("rare", 0, 12, 20)], [row("lawn care", 9, 80, 4), row("rare", 0, 12, 11), row("gone", 5, 90, 6)]);
  const [lawn, rare] = withPages(m.declined, now, before, none), [gone] = withPages(m.lost, now, before, none);
  assert.deepEqual([lawn.page, lawn.was], [at("/b/"), at("/a/")]); assert.deepEqual([rare.page, rare.was], [at("/a/"), null], "a few views say nothing about a switch");
  assert.deepEqual([gone.page, gone.was], [at("/old/"), null], "a search that is gone leads to the page it had"); assert.equal(withPages(m.lost, new Map(), new Map(), none)[0].page, null, "Google doesn't always name the page");
  assert.equal(mainPages([pq("x", "/a/", 10, 1), pq("x", "/b/", 10, 3)]).get("x").page, at("/b/"), "as often shown: the one that is clicked");
  assert.deepEqual(withPages(m.declined, now, before, (q) => (q === "lawn care" ? "Excluded" : null)).map((x) => x.query), ["rare", "lawn care"], "what the client excluded goes last");
});

const move = (query, prevPosition, position, more = {}) => ({ query, prevPosition, position, change: position === null ? null : Math.round((prevPosition - position) * 10) / 10, clicks: 2, prevClicks: 20, impressions: 200, prevImpressions: 200, page: at("/lawn-care/"), was: null, rule: null, ...more });
const look = (o) => firstLook({ declined: [], lost: [], competing: [], rule: none, ...o });
test("the top box names the clear loss that cost most clicks", () => {
  const r = look({ declined: [move("small", 4, 8, { prevClicks: 5 }), move("lawn care", 4.2, 9.1)], lost: [move("gone", 6, null, { clicks: 0, prevClicks: 12 })] });
  assert.deepEqual([r.kind, r.title, r.text, r.page], ["dropped", "“lawn care” fell from 4.2 to 9.1", "It brought 2 clicks, before 20. Google shows /lawn-care/ for it: see what it is missing.", at("/lawn-care/")]);
  const g = look({ declined: [move("small", 4, 8, { prevClicks: 5 })], lost: [move("gone", 6, null, { clicks: 0, prevClicks: 12 })] }); assert.deepEqual([g.kind, g.title, g.text], ["lost", "Google hardly shows you for “gone” any more", "It was at 6. It brought 0 clicks, before 12. See whether /lawn-care/ is still there and still about this."]);
  assert.equal(look({ declined: [move("x", 4, 9, { was: at("/old/"), prevClicks: 2 })] }).text, "Google now shows /lawn-care/ for it instead of /old/.", "no loss of clicks is claimed when there was none");
});
test("a small or unsure move never sends anyone to a page", () => {
  for (const [why, m] of [["two places", move("x", 4, 6)], ["too rarely shown", move("x", 4, 12, { impressions: 20 })], ["too rarely shown before", move("x", 4, 12, { prevImpressions: 25 })], ["far down before", move("x", 24, 40)], ["excluded", move("x", 4, 12, { rule: "Excluded in Keyword Review" })], ["page not named", move("x", 4, 12, { page: null })]]) assert.equal(look({ declined: [m] }), null, why);
  assert.ok(look({ declined: [move("x", 9.5, 10.6)] }), "off page one counts, also for one place"); assert.equal(look({ lost: [move("x", 14, null)] }), null, "gone from page two is no alarm");
});
test("without a loss the box names pages that get in each other's way, unless the client excluded the search", () => {
  const c = (query) => ({ query, harm: ["None of these pages is on Google's first page."], reason: "Keep both.", pages: [{ page: at("/a/") }, { page: at("/b/") }], action: "sharpen" });
  const r = look({ competing: [c("casino"), c("tree care")], rule: (q) => (q === "casino" ? "Excluded" : null) }); assert.deepEqual([r.kind, r.query, r.page, r.text], ["competing", "tree care", at("/a/"), "None of these pages is on Google's first page. Keep both."]);
  assert.equal(look({ competing: [c("casino")], rule: () => "Excluded" }), null); assert.equal(look({}), null);
});

test("the lines on the closed boxes", () => {
  assert.equal(movedHint([move("lawn care", 4.2, 9.1)], 1), "1 search · first: “lawn care”, 4.2 to 9.1"); assert.equal(movedHint([move("gone", 6, null)], 1204), "1,204 searches · first: “gone”, was at 6"); assert.equal(movedHint([move("new one", null, 7)], 2), "2 searches · first: “new one”, now at 7");
  assert.equal(standHint(math.positionDistribution([row("a", 1, 50, 2), row("b", 1, 50, 9), row("c", 1, 50, 14), row("d", 1, 5, 3)], [])), "2 on page one · 1 just below it");
  const wanted = (a, b) => wantedHint(math.intentMix([row("garden", a, 50, 1), row("lawn care price", b, 50, 5)], [], ["garden"]));
  assert.equal(wanted(30, 10), "Buy: 25% of clicks · typed the brand name: 75%"); assert.equal(wanted(0, 10), "Buy: 100% of clicks · typed the brand name: 0%"); assert.equal(wanted(0, 0), "Most of them: buy", "no clicks, no shares");
  assert.equal(wantedHint(math.intentMix([row("garden", 30, 50, 1), row("zzz", 10, 50, 5)], [], ["garden"])), "typed the brand name: 75%", "“Other” is no answer to what people were looking for");
  assert.equal(wantedHint(math.intentMix([row("garden", 0, 50, 1)], [], ["garden"])), "The brand name");
  const top = (clicks) => pagesHint([{ page: at("/a/"), clicks, topKeyword: "lawn care" }], 7); assert.equal(top(3), "7 pages · most clicks: /a/, found with “lawn care”"); assert.equal(top(0), "7 pages", "no page is named for most clicks without any");
});
test("where the client sells: only said when all of its areas are understood", () => {
  assert.deepEqual(ownCountries("Pune, Nashik"), ["ind"]); assert.deepEqual(ownCountries("India, UAE"), ["ind", "are"]); assert.deepEqual(ownCountries("Pan India"), ["ind"]);
  for (const text of ["", null, "Worldwide", "India and worldwide", "Mumbai, Dubai", "Pune, Zorbville"]) assert.deepEqual(ownCountries(text), [], String(text));
  assert.deepEqual(ownCountries("Pune", [{ areas: ["UAE"] }]).sort(), ["are", "ind"], "a service sold elsewhere counts");
  const c = (key, clicks) => ({ key, clicks, share: clicks / 100 }), name = real("lib/countries.ts").countryName;
  assert.deepEqual([c("ind", 88), c("usa", 12), c("gbr", 0), c("zzz", 1)].map((r) => notServed(r, ["ind"])), [false, true, false, false]); assert.equal(notServed(c("usa", 12), []), false, "nothing known, nothing said");
  assert.equal(placesHint([c("usa", 88), c("ind", 12)], [c("MOBILE", 60), c("DESKTOP", 40)], ["ind"], name), "12% of clicks from India · on a phone: 60%"); assert.equal(placesHint([c("usa", 88)], [], [], name), "United States: 88% of clicks"); assert.equal(placesHint([c("usa", 0)], [c("MOBILE", 0)], ["ind"], name), "No clicks in this period");
});

// ─── The screen, from what Google sends to what a person sees ───
/** The page for one client. `now` and `before`: [search, page, clicks, impressions, position]. */
async function screen({ now = [], before = [], markets = "Pune", sp = {}, keywords = [], until = null, country = [["ind", 1]] }) {
  const m = memoryDb({ rankKeywords: [], serpResults: [], keywordVolumes: [], indexStatus: [], seoServices: [] }), R = { current: { start: "2026-12-03", end: "2026-12-31" }, previous: { start: "2026-11-04", end: "2026-12-02" } };
  const sum = (rows, k) => { const out = new Map(); for (const [query, page, clicks, impressions, position] of rows) { const key = k.map((x) => ({ query, page: at(page) })[x]), id = key.join("|"), o = out.get(id) ?? { keys: key, clicks: 0, impressions: 0, ps: 0 }; o.clicks += clicks; o.impressions += impressions; o.ps += position * impressions; out.set(id, o); } return [...out.values()].map((o) => ({ ...o, position: o.ps / o.impressions })); };
  const gscQuery = async (_, q) => { const rows = q.startDate === R.current.start ? now : before, clicks = rows.reduce((n, r) => n + r[2], 0); return q.startRow ? [] : q.dimensions[0] === "country" ? (rows.length ? country.map(([code, part]) => ({ keys: [code], clicks: clicks * part, impressions: 1000, position: 5 })) : []) : q.dimensions[0] === "device" ? (rows.length ? [{ keys: ["MOBILE"], clicks, impressions: 1000, position: 5 }] : []) : sum(rows, q.dimensions); };
  const insights = load("lib/seo-insights.ts", { "drizzle-orm": m.orm, "./db": { db: m.db, ...m.columns }, "./tracked-keywords": { trackedNow: undefined }, "./crawl-math": real("lib/crawl-math.ts"), "./integrations/google": { gscQuery }, "./gsc-sync-math": real("lib/gsc-sync-math.ts"), "./metrics": { totalsFor: async () => null }, "./seo-number-rules": real("lib/seo-number-rules.ts"), "./ctr-benchmark": real("lib/ctr-benchmark.ts"), "./insight-view-rules": view,
    "./search-dates": { searchDates: async () => ({ ...R, until }) }, "./asset-memo": { memoAssets: (_, read) => read() }, "./keyword-data": { volumesFor: async () => new Map() }, "./rank-math": real("lib/rank-math.ts"), "./keyword-data-math": real("lib/keyword-data-math.ts"), "./seo-insights-math": math, "./seo-safe": { protectMerges: async (_, list) => list } });
  const client = { id: "c1", name: "Leaf Yard", website: SITE, gscSiteUrl: "sc-domain:leafyard.example", currency: "INR", businessProfile: { markets }, brandSearch: null }, advice = real("lib/advice-rules.ts").adviceFor({ name: client.name, website: SITE, profile: {}, rules: [], services: [], keywords });
  const { SeoInsightsPage } = load("components/seo-insights.tsx", { ...parts, react: { Suspense: ({ children }) => children }, "@/components/date-toolbar": { DateToolbar: () => null }, "@/lib/queries": { findClient: async () => client, selectedClientId: async () => client.id, one: (v) => v }, "@/lib/date-range": { selectedRange: () => R, rangeQuery: () => new URLSearchParams("range=30") }, "@/lib/advice": { adviceOf: async () => advice }, "@/lib/seo-insights": insights,
    ...Object.fromEntries(["seo-pages", "dates", "format", "seo-number-rules", "screen-number-rules", "insight-view-rules", "seo-insights-math", "crawl-math"].map((f) => [`@/lib/${f}`, real(`lib/${f}.ts`)])) });
  const page = await draw({ type: SeoInsightsPage, props: { searchParams: Promise.resolve(sp) } }), box = (id) => all(page, (n) => n.type === "details" && n.props.id === id)[0];
  return { page, text: words(page), box, line: (id) => words(all(box(id), "summary")[0]), rows: (id) => texts(box(id), "tr"), links: (n) => all(n, "a").map((a) => a.props.href), next: words(all(page, (n) => n.props?.role === "next")[0]) };
}
const BEFORE = [["garden ideas", "/design/", 60, 900, 4], ["lawn care", "/lawn-care/", 30, 600, 5], ["pruning season", "/prune/", 4, 300, 9], ["old search", "/old/", 9, 200, 7], ["leaf yard", "/", 20, 40, 1]];
const NOW = [["garden ideas", "/design/", 10, 800, 13], ["lawn care", "/lawn-care/", 30, 600, 5], ["pruning season", "/prune/", 22, 300, 5], ["pruning cost", "/prune/", 7, 200, 6], ["leaf yard", "/", 20, 40, 1]];

test("the page: the clear loss on top, each move with its page, and everything else behind a click", async () => {
  const s = await screen({ now: NOW, before: BEFORE });
  assert.match(s.next, /^Do this next: “garden ideas” fell from 4 to 13\. It brought 10 clicks, before 60\. .*Open the page$/); assert.ok(s.links(all(s.page, (n) => n.props?.role === "next")[0])[0].startsWith("/seo/page-improve?page=https%3A%2F%2Fleafyard.example%2Fdesign%2F&keyword=garden+ideas"));
  assert.deepEqual(["dropped", "lost", "moved-up", "new"].map(s.line), ["Dropped | 1 search · first: “garden ideas”, 4 to 13", "No longer showing | 1 search · first: “old search”, was at 7", "Moved up | 1 search · first: “pruning season”, 9 to 5", "New | 1 search · first: “pruning cost”, now at 6"]);
  assert.match(s.rows("dropped").join(), /garden ideas \/design\/ 4 13 10 800/); assert.ok(s.links(s.box("lost")).some((h) => h.includes("old")), "a search that is gone still leads to its page");
  assert.ok(all(s.page, "details").every((d) => !d.props.open), "nothing is open by itself"); assert.match(s.text, /Searches on page one 4 \(1 came in, 2 fell out\)/); assert.match(s.text, /Non-brand clicks 69 \(22% of clicks came from the brand name\)/);
  assert.match(s.line("standing"), /4 on page one · 1 just below it/); assert.match(s.line("places"), /100% of clicks from India · on a phone: 100%/); assert.match(s.text, /Checked, nothing to sort out: every search has one clear page\./);
  for (const gone of ["Click-through by position", "Typical", "Brand vs non-brand", "Top pages"]) assert.doesNotMatch(s.text, new RegExp(gone));
});
test("the page: a flat site has nothing to do and says what was checked", async () => {
  const s = await screen({ now: BEFORE, before: BEFORE }); assert.equal(s.next, ""); assert.match(s.text, /What moved No search moved by a place or more, came in or disappeared\. Behind the numbers/); assert.equal(all(s.page, "details").filter((d) => ["dropped", "lost", "moved-up", "new"].includes(d.props.id)).length, 0);
  const some = await screen({ now: [...BEFORE.slice(0, 4), ["leaf yard", "/", 20, 40, 1], ["brand new", "/new/", 1, 60, 8]], before: BEFORE }); assert.match(some.text, /No search dropped, disappeared or moved up\./);
});
test("the page: a search the client excluded is listed last, marked, and never on top", async () => {
  const s = await screen({ now: NOW, before: BEFORE, keywords: [{ keyword: "garden ideas", verdict: "exclude", reason: null, page: null }] });
  assert.match(s.next, /Google hardly shows you for “old search” any more/); assert.match(s.rows("dropped").join(), /garden ideas \/design\/ Excluded in Keyword Review/);
});
test("the page: without the period before nothing moved, and without searches there is nothing to say", async () => {
  const first = await screen({ now: NOW }); assert.match(first.text, /Google lists no searches for .* so there is nothing to compare\./); assert.doesNotMatch(first.text, /What moved|fell out|Do this next/);
  const gone = await screen({ before: BEFORE }); assert.match(gone.text, /Searches on page one — \(No data in this period\)/); assert.match(gone.text, /Non-brand clicks — \(No data in this period\)/); assert.doesNotMatch(gone.text, /What moved|Behind the numbers|Checked, nothing|Where the searches stand/);
  const rare = await screen({ now: [["rare", "/a/", 0, 4, 40]], before: [["rare", "/a/", 0, 4, 40]] }); assert.match(rare.text, /Searches on page one Too little data \(No search was shown 10 times\)/); assert.equal(rare.box("standing"), undefined);
});
test("the page: pages for one search that hurt each other, and clicks from a country the client doesn't serve", async () => {
  const two = [["tree care", "/tree-pruning/", 1, 300, 14], ["tree care", "/design/", 0, 280, 16]], s = await screen({ now: two, before: two, country: [["usa", 0.75], ["ind", 0.25]] });
  assert.match(s.next, /Your pages get in each other's way for “tree care”/); assert.match(s.line("competing"), /1 search to sort out · first: “tree care”/); assert.match(s.rows("competing").join(), /Keep both, set them apart/); assert.match(s.rows("places").join(), /United States Not in the client's areas/); assert.doesNotMatch(s.rows("places").join(), /India Not in/);
  assert.doesNotMatch((await screen({ now: two, before: two, markets: "Worldwide", country: [["usa", 1]] })).text, /Not in the client's areas/);
});
test("the page: a long list shows 25 and opens in full on its own", async () => {
  const many = (p) => Array.from({ length: 40 }, (_, i) => [`search ${i}`, `/p${i}/`, 5, 100, p]), closed = await screen({ now: many(9), before: many(4) }), link = all(closed.box("dropped"), "a").find((a) => /Show all 40/.test(words(a)));
  assert.equal(closed.rows("dropped").length, 25); assert.equal(link.props.href, "/seo/insights?range=30&all=dropped#dropped");
  const open = await screen({ now: many(9), before: many(4), sp: { all: "dropped" } }); assert.equal(open.rows("dropped").length, 40); assert.equal(open.box("dropped").props.open, true); assert.ok(!open.box("pages").props.open);
});
