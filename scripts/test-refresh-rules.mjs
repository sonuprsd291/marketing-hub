import test from "node:test";
import assert from "node:assert/strict";
import { isQuestion, distinctQueries, siteSearches, betterElsewhere, declineCause, pageTarget, refreshSuggestions } from "../lib/refresh-rules.ts";

const q = (query, position, impressions, clicks = 0) => ({ query, position, impressions, clicks, ctr: impressions ? (clicks / impressions) * 100 : 0 });
const PAGE = "https://s.in/gable-top-carton";

test("questions and comparisons are recognised; plain keywords are not", () => {
  for (const s of ["how to seal gable top carton", "what is a gable top carton", "is carton better than pet?", "carton vs pet bottle", "difference between tetra pak and gable top"]) assert.ok(isQuestion(s), s);
  for (const s of ["gable top carton", "gable top carton manufacturer", "water in carton price"]) assert.equal(isQuestion(s), false, s);
});

test("near-identical searches count once (the one with most impressions)", () => {
  const out = distinctQueries([q("gable top cartons", 12, 40), q("gable top carton", 11, 90), q("carton sizes", 14, 30)]);
  assert.deepEqual(out.map((x) => x.query), ["gable top carton", "carton sizes"]);
});

test("no FAQ per keyword: questions get a direct answer, plain searches get coverage, max 3", () => {
  const s = refreshSuggestions({ page: PAGE, queries: [q("gable top carton suppliers", 12, 80), q("how to open gable top carton", 15, 30), q("gable top carton sizes", 11, 60), q("gable top carton price", 13, 50), q("gable top carton uses", 16, 20)], ctrFix: false, decl: false, striking: true });
  const content = s.filter((x) => /^(Answer|Cover)/.test(x));
  assert.equal(content.length, 3);
  assert.match(content[0], /^Answer “how to open gable top carton” directly/);
  assert.ok(content.slice(1).every((x) => x.startsWith("Cover")));
  assert.ok(!s.some((x) => /Add a section or FAQ/.test(x)));
});

test("a search another page ranks clearly better for gets a link, not a new section", () => {
  const best = siteSearches([
    { page: PAGE, query: "gable top carton sizes", impressions: 60, position: 11 },
    { page: "https://s.in/blog/gable-top-sizes", query: "gable top carton sizes", impressions: 40, position: 6 },
    { page: PAGE, query: "gable top carton suppliers", impressions: 80, position: 12 },
  ]);
  assert.equal(betterElsewhere(PAGE, q("gable top carton sizes", 11, 60), best).page, "https://s.in/blog/gable-top-sizes");
  assert.equal(betterElsewhere(PAGE, q("gable top carton suppliers", 12, 80), best), null);
  const s = refreshSuggestions({ page: PAGE, queries: [q("gable top carton sizes", 11, 60), q("gable top carton suppliers", 12, 80)], best, ctrFix: false, decl: false, striking: false });
  assert.ok(s.some((x) => x.startsWith("“gable top carton sizes” is better served by /blog/gable-top-sizes")));
  assert.ok(!s.some((x) => /^Cover “gable top carton sizes”/.test(x)));
  assert.ok(s.some((x) => /^Cover “gable top carton suppliers”/.test(x)));
  // Only clearly better (2+ places) counts.
  const close = siteSearches([{ page: PAGE, query: "x", impressions: 20, position: 7 }, { page: "https://s.in/other", query: "x", impressions: 20, position: 6 }]);
  assert.equal(betterElsewhere(PAGE, q("x", 7, 20), close), null);
});

test("brand searches are left out of suggestions", () => {
  const s = refreshSuggestions({ page: PAGE, queries: [q("sunrise botanicals cartons", 12, 90)], brand: ["sunrise", "botanicals"], ctrFix: false, decl: false, striking: false });
  assert.ok(!s.some((x) => x.includes("sunrise")));
});

test("a drop the whole site shares is not blamed on the page", () => {
  assert.deepEqual(declineCause({ clicks: 30, prevClicks: 50 }, { clicks: 330, prevClicks: 550 }), { siteWide: true, restChange: -40 });
  assert.equal(declineCause({ clicks: 10, prevClicks: 50 }, { clicks: 510, prevClicks: 550 }).siteWide, false);
  assert.equal(declineCause({ clicks: 10, prevClicks: 50 }, { clicks: 15, prevClicks: 60 }).restChange, null); // rest of site too small to compare
  const wide = refreshSuggestions({ page: PAGE, queries: [], ctrFix: false, decl: true, siteWide: true, striking: false });
  assert.ok(wide.some((x) => /same weeks last year/.test(x)));
  assert.ok(!wide.some((x) => /outdated/.test(x)));
  const own = refreshSuggestions({ page: PAGE, queries: [], ctrFix: false, decl: true, siteWide: false, striking: false });
  assert.ok(own.some((x) => /outdated/.test(x)));
});

test("page target: main beats tracked, from the ranking page or the page's own searches", () => {
  const targets = [{ keyword: "gable top carton", main: false, page: PAGE }, { keyword: "water in carton", main: true, page: "https://s.in/water-in-carton" }];
  assert.deepEqual(pageTarget(PAGE, targets, []), { main: false, keyword: "gable top carton" });
  assert.deepEqual(pageTarget(PAGE, targets, [q("water in carton", 9, 40)]), { main: true, keyword: "water in carton" });
  assert.deepEqual(pageTarget(PAGE, targets, [q("water in carton", 9, 4)]), { main: false, keyword: "gable top carton" }); // too few impressions
  assert.equal(pageTarget("https://s.in/other", targets, []), null);
  // A search another page ranks clearly better for does not lend its target to this page.
  const best = siteSearches([{ page: "https://s.in/water-in-carton", query: "water in carton", impressions: 2000, position: 3.3 }, { page: "https://s.in/blog/carton-vs-pet", query: "water in carton", impressions: 300, position: 20.1 }]);
  assert.equal(pageTarget("https://s.in/blog/carton-vs-pet", targets, [q("water in carton", 20.1, 300)], best), null);
  assert.deepEqual(pageTarget("https://s.in/water-in-carton", targets, [q("water in carton", 3.3, 2000)], best), { main: true, keyword: "water in carton" });
});

// ─── One page per city or brand ─────────────────────────
const CITY = (slug) => `https://fix.test/${slug}`;
/** A made-up repair business: a page per city, and per brand in two of them. */
const ROWS = (query, ...list) => list.map(([slug, position, impressions = 100]) => ({ page: CITY(slug), query, impressions, position }));
const advice = (slug, queries, rows, o = {}) => refreshSuggestions({ page: CITY(slug), queries, best: siteSearches(rows), ctrFix: false, decl: false, striking: false, ...o });
const PAGES = ["boiler-repair-delhi", "boiler-repair-noida", "boiler-repair-pune", "acme-boiler-repair-delhi", "zenith-boiler-repair-delhi", "acme-boiler-repair-pune"];
const every = ROWS("boiler repair", ...PAGES.map((p) => [p, 30]));

test("a near-me search is answered with the branch's own details, never sent to the page of another city", () => {
  const rows = [...every, ...ROWS("boiler repair near me", ["boiler-repair-noida", 14], ["boiler-repair-pune", 5])];
  const s = advice("boiler-repair-noida", [q("boiler repair near me", 14, 100)], rows);
  assert.ok(s.some((x) => /^“boiler repair near me” is a local search\. Near the top, show this branch's address, the areas covered, opening hours and a phone number \(position 14\.0, 100 impressions\)\.$/.test(x)), s.join("\n"));
  assert.ok(!s.some((x) => /pune|better served/i.test(x)), s.join("\n"));
  const article = refreshSuggestions({ page: "https://fix.test/blog/when-to-service-a-boiler", queries: [q("boiler repair near me", 14, 100)], ctrFix: false, decl: false, striking: false });
  assert.ok(!article.some((x) => /address/.test(x)), "an article has no branch");
});

test("a search for another city or brand goes to the page that is for it, or is left alone", () => {
  const rows = [...every, ...ROWS("boiler repair pune", ["boiler-repair-noida", 18], ["boiler-repair-pune", 4]), ...ROWS("acme boiler repair delhi", ["acme-boiler-repair-delhi", 12], ["zenith-boiler-repair-delhi", 6], ["boiler-repair-pune", 3])];
  const s = advice("boiler-repair-noida", [q("boiler repair pune", 18, 100)], rows);
  assert.deepEqual(s, ["“boiler repair pune” is better served by /boiler-repair-pune (position 4.0). Don't add it here; link to that page instead."]);
  // The right page doesn't rank for it yet, or not clearly better: the search still isn't this page's.
  const quiet = advice("boiler-repair-noida", [q("boiler repair pune", 18, 100)], [...every, ...ROWS("boiler repair pune", ["boiler-repair-noida", 18])]);
  assert.deepEqual(quiet, ["“boiler repair pune” is about Pune. Don't add it here; link to /boiler-repair-pune instead."]);
  const own = advice("acme-boiler-repair-delhi", [q("acme boiler repair delhi", 12, 100)], rows);
  assert.ok(own.some((x) => x.startsWith("Cover “acme boiler repair delhi”")), own.join("\n"));
  assert.ok(!own.some((x) => /zenith|pune|better served/i.test(x)), "another brand's page, or another city's, is never the better place");
  const none = advice("boiler-repair-noida", [q("boiler repair jaipur", 22, 100)], [...every, ...ROWS("boiler repair jaipur", ["boiler-repair-noida", 22])]);
  assert.ok(!none.some((x) => /jaipur/i.test(x)), `no page for that city: nothing to add here. ${none.join(" | ")}`);
});
