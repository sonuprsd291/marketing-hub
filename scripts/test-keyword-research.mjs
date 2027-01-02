import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSeeds, cleanSeedUrl, researchInput, plannerSeed, ideasFromPlanner, ideasFromDfs, keywordIntent, isQuestion,
  standing, opportunityScore, trendChange, ideaRows, filterIdeas, sortIdeas, topicWords, ideasCsv, articleTitle,
  cleanAiSeeds, cleanStrategy, ideasForAi, isCommercial, MAX_SEEDS, MAX_IDEAS,
  gscByQuery, gscQueryPattern, gscExtraQueries, gscStatus, searchesOrEstimate, pageMap, clusterPage,
  goalTerms, fitsGoal, gscSeeds, combineSeeds, parseFilterText,
  goalNeedsShort, goalSummary, cleanShortGoal, GOAL_MAX, brandList, brandTerms, brandOf, keywordLength,
} from "../lib/keyword-research-math.ts";
import { SEO_STAGES, seoLocation } from "../lib/seo-workflow.ts";

const idea = (keyword, searches, extra = {}) => ({ keyword, searches, competition: null, competitionIndex: null, lowBid: null, highBid: null, trend: [], ...extra });

test("seeds are cleaned, unique and capped at 10", () => {
  assert.deepEqual(parseSeeds("Paper Cups, paper  cups\nCUP price;x"), ["paper cups", "cup price"]);
  assert.equal(parseSeeds(Array.from({ length: 30 }, (_, i) => `seed ${i}`).join("\n")).length, MAX_SEEDS);
});

test("seed page must be a real http(s) address without credentials", () => {
  assert.equal(cleanSeedUrl("example.com/cups"), "https://example.com/cups");
  assert.equal(cleanSeedUrl("https://user:pw@example.com"), null);
  assert.equal(cleanSeedUrl("javascript:alert(1)"), null);
  assert.equal(cleanSeedUrl("localhost"), null);
  assert.equal(cleanSeedUrl(""), null);
  assert.throws(() => researchInput("", "not a url"), /doesn't look right/);
  assert.throws(() => researchInput("", ""), /at least one keyword/);
});

test("Keyword Planner seed: keywords, page, or both", () => {
  assert.deepEqual(plannerSeed({ seeds: ["a b"], url: null }), { keywordSeed: { keywords: ["a b"] } });
  assert.deepEqual(plannerSeed({ seeds: [], url: "https://x.com/" }), { urlSeed: { url: "https://x.com/" } });
  assert.deepEqual(plannerSeed({ seeds: ["a b"], url: "https://x.com/" }), { keywordAndUrlSeed: { url: "https://x.com/", keywords: ["a b"] } });
});

test("planner ideas: metrics parsed, variants folded, seeds first then by searches", () => {
  const rows = ideasFromPlanner([
    { text: "Paper Cup Price", keywordIdeaMetrics: { avgMonthlySearches: "1900", competition: "HIGH", competitionIndex: "80", lowTopOfPageBidMicros: "4500000", highTopOfPageBidMicros: "12000000" } },
    { text: "paper cups", closeVariants: ["paper cup"], keywordIdeaMetrics: { avgMonthlySearches: "800" } },
    { text: "paper cup price", keywordIdeaMetrics: { avgMonthlySearches: "5" } },
  ], ["paper cups"]);
  assert.deepEqual(rows.map((r) => r.keyword), ["paper cups", "paper cup price"]);
  assert.equal(rows[1].searches, 1900);
  assert.equal(rows[1].competition, "high");
  assert.equal(rows[1].lowBid, 4.5);
  assert.equal(rows[1].highBid, 12);
});

test("DataForSEO ideas map to the same rows and are capped", () => {
  const many = Array.from({ length: MAX_IDEAS + 50 }, (_, i) => ({ keyword: `kw ${i}`, search_volume: i, competition: "LOW" }));
  const rows = ideasFromDfs(many);
  assert.equal(rows.length, MAX_IDEAS);
  assert.equal(rows[0].keyword, `kw ${MAX_IDEAS + 49}`);
  assert.equal(rows[0].competition, "low");
});

test("intent from the words", () => {
  assert.equal(keywordIntent("paper cup manufacturer in delhi"), "buy");
  assert.equal(keywordIntent("laptop repair near me"), "local");
  assert.equal(keywordIntent("how to recycle paper cups"), "learn");
  assert.equal(keywordIntent("best paper cup brands"), "compare");
  assert.equal(keywordIntent("paper cup vs plastic cup"), "compare");
  assert.equal(keywordIntent("paper cup benefits"), "learn");
  assert.equal(keywordIntent("paper cups"), "general");
  assert.equal(keywordIntent("bulk paper cups"), "buy");
  assert.ok(isQuestion("what is a paper cup"));
  assert.ok(!isQuestion("paper cup price"));
});

test("opportunity: volume × intent × standing; top 3 and unknown volume score low", () => {
  assert.equal(opportunityScore({ searches: null, intent: "buy" }), 0);
  const page2 = opportunityScore({ searches: 1000, intent: "buy", position: 14 });
  const top3 = opportunityScore({ searches: 1000, intent: "buy", position: 2 });
  const none = opportunityScore({ searches: 1000, intent: "buy", position: null });
  const learn = opportunityScore({ searches: 1000, intent: "learn", position: 14 });
  assert.ok(page2 > none && none > top3 && page2 > learn);
  assert.ok(opportunityScore({ searches: 1e7, intent: "buy", position: 15 }) <= 100);
  assert.equal(standing(15).label, "Page 2: quick win");
});

test("trend change compares last 3 months with the same months a year back", () => {
  assert.equal(trendChange([100, 100, 100, 0, 0, 0, 0, 0, 0, 150, 150, 150]), 0.5);
  assert.equal(trendChange([1, 2, 3]), null);
});

test("rows, filters and sorting", () => {
  const rows = ideaRows([idea("paper cup price", 1900), idea("how to make paper cups", 300), idea("paper cups near me", 50), idea("paper cups", null)],
    new Map([["paper cup price", { position: 2.04, clicks: 40, impressions: 600 }]]), new Set(["paper cups"]));
  assert.equal(rows[0].position, 2);
  assert.equal(rows[3].tracked, true);
  assert.deepEqual(filterIdeas(rows, { include: "cup price" }).map((r) => r.keyword), ["paper cup price"]);
  assert.deepEqual(filterIdeas(rows, { exclude: "make, near" }).map((r) => r.keyword), ["paper cup price", "paper cups"]);
  assert.deepEqual(filterIdeas(rows, { questions: true }).map((r) => r.keyword), ["how to make paper cups"]);
  assert.equal(filterIdeas(rows, { hideTop3: true, hideTracked: true, minSearches: 100 }).length, 1);
  assert.deepEqual(filterIdeas(rows, { intents: ["local"] }).map((r) => r.keyword), ["paper cups near me"]);
  assert.equal(sortIdeas(rows, "searches")[0].keyword, "paper cup price");
  assert.equal(sortIdeas(rows, "searches", false).at(-1).keyword, "paper cups"); // unknowns last either way
  assert.equal(sortIdeas(rows, "keyword", false)[0].keyword, "how to make paper cups");
});

test("topic words skip seeds and stop words", () => {
  const t = topicWords([idea("paper cup price", 1), idea("paper cup price list", 1), idea("cheap paper cup price", 1), idea("paper cup design", 1)], ["paper cup"]);
  assert.deepEqual(t, [{ word: "price", count: 3 }]);
});

test("CSV escapes and article title uses the biggest keyword", () => {
  const rows = ideaRows([idea('cups, "eco"', 10)], new Map(), new Set());
  assert.match(ideasCsv(rows, "INR"), /^Keyword,.*Low bid \(INR\)/);
  assert.match(ideasCsv(rows, "INR"), /"cups, ""eco"""/);
  assert.equal(articleTitle([{ keyword: "paper cups", searches: 10 }, { keyword: "how are paper cups made", searches: 90 }]), "How are paper cups made?");
});

test("AI seeds: cleaned, unique, intent checked, capped", () => {
  const s = cleanAiSeeds({ seeds: ["Paper Cups", { keyword: "paper cups" }, { keyword: "cup price", intent: "nonsense" }, ...Array.from({ length: 20 }, (_, i) => `x${i} y`)], note: "n" });
  assert.equal(s.seeds.length, MAX_SEEDS);
  // Commercial first: "cup price" (buy) leads, "paper cups" (mixed) follows.
  assert.equal(s.seeds[0].keyword, "cup price");
  assert.equal(s.seeds[0].intent, "buy");
  assert.equal(s.seeds[1].keyword, "paper cups");
  assert.deepEqual(cleanAiSeeds(null), { seeds: [], note: "" });
});

test("AI strategy keeps only real keywords, once each, and only the client's own pages", () => {
  const ideas = [idea("paper cup price", 1900), idea("paper cups near me", 300), idea("how to make paper cups", 500), idea("paper cup jobs", 90)];
  const s = cleanStrategy({
    summary: "Plan", gaps: ["no bulk keywords"],
    clusters: [
      { name: "Local", intent: "local", pageType: "location", priority: 2, keywords: ["paper cups near me", "made up keyword"] },
      { name: "Pricing", intent: "buy", pageType: "service", priority: 1, page: "https://www.client.com/pricing", keywords: ["Paper Cup Price", "paper cups near me"] },
      { name: "Guide", intent: "learn", pageType: "bogus", priority: 9, page: "https://competitor.com/x", keywords: ["how to make paper cups"] },
      { name: "Empty", keywords: ["invented"] },
    ],
    quickWins: ["paper cup price", "fake"], skipped: [{ keyword: "paper cup jobs", why: "job seekers" }, { keyword: "nope", why: "x" }],
  }, ideas, "client.com", ["Pricing"], new Date("2026-01-01T00:00:00Z"));
  // Priority first, then commercial before informational (Local beats Guide despite fewer searches).
  assert.deepEqual(s.clusters.map((c) => c.name), ["Pricing", "Local", "Guide"]);
  assert.deepEqual(s.clusters[0].keywords, ["paper cup price"]);
  assert.equal(s.clusters[0].action, "improve");
  assert.equal(s.clusters[0].searches, 1900);
  assert.deepEqual(s.clusters[1].keywords, ["paper cups near me"]);
  assert.equal(s.clusters[2].page, null);
  assert.equal(s.clusters[2].action, "new");
  assert.equal(s.clusters[2].pageType, "article");
  assert.equal(s.clusters[2].priority, 2);
  assert.deepEqual(s.quickWins, ["paper cup price"]);
  assert.deepEqual(s.skipped.map((x) => x.keyword), ["paper cup jobs"]);
  assert.deepEqual(s.profileMissing, ["Pricing"]);
  assert.equal(s.createdAt, "2026-01-01T00:00:00.000Z");
});

test("ideas for the AI: everything ranked plus the best opportunities, capped", () => {
  const rows = ideaRows([idea("a b", 10), idea("c d", null), idea("e f", 5000)], new Map([["c d", { position: 8, clicks: 1, impressions: 30 }]]), new Set());
  const out = ideasForAi(rows, 2).map((r) => r.keyword);
  assert.deepEqual(out, ["c d", "e f"]);
});

test("Keyword research sits in SEO's Check step", () => {
  assert.ok(SEO_STAGES.find((s) => s.key === "check").tools.some((t) => t.slug === "keywords"));
  assert.deepEqual(seoLocation("/seo/keywords"), { stage: "check", tool: "keywords" });
});

test("commercial = buying/local/comparing words, or a paid click that isn't a question", () => {
  const c = (keyword, extra = {}) => isCommercial({ keyword, intent: keywordIntent(keyword), competition: null, competitionIndex: null, highBid: null, ...extra });
  assert.ok(c("paper cup price"));
  assert.ok(c("paper cups near me"));
  assert.ok(c("best paper cup brands"));
  assert.ok(!c("paper cups"));
  assert.ok(c("paper cups", { competition: "high" }));
  assert.ok(c("paper cups", { highBid: 12 }));
  assert.ok(!c("how to make paper cups", { competition: "high", highBid: 20 }));
});

test("commercial keywords outrank informational ones of similar size", () => {
  const rows = ideaRows([idea("how to make paper cups", 5000), idea("paper cup price", 3000), idea("paper cups", 4000, { competition: "high" })], new Map(), new Set());
  const by = Object.fromEntries(rows.map((r) => [r.keyword, r]));
  assert.ok(by["paper cup price"].score > by["how to make paper cups"].score);
  assert.ok(by["paper cups"].score > by["how to make paper cups"].score);
  assert.equal(by["paper cups"].commercial, true);
  // Commercial first, whatever the column.
  assert.deepEqual(sortIdeas(rows, "searches", true, true).map((r) => r.keyword), ["paper cups", "paper cup price", "how to make paper cups"]);
  assert.deepEqual(filterIdeas(rows, { commercialOnly: true }).map((r) => r.keyword), ["paper cup price", "paper cups"]);
  assert.match(ideasCsv(rows, "INR"), /Intent,Commercial,/);
});

test("AI gets commercial keywords first; informational keep a quarter of the room", () => {
  const ideas = [...Array.from({ length: 10 }, (_, i) => idea(`cup price ${i}`, 100 + i)), ...Array.from({ length: 10 }, (_, i) => idea(`how to fold cup ${i}`, 900 + i))];
  const out = ideasForAi(ideaRows(ideas, new Map(), new Set()), 8);
  assert.equal(out.length, 8);
  assert.equal(out.filter((r) => r.commercial).length, 6);
  assert.ok(out.slice(0, 6).every((r) => r.commercial));
  // Few commercial keywords: informational fill the rest.
  assert.equal(ideasForAi(ideaRows(ideas.slice(8), new Map(), new Set()), 8).length, 8);
});

test("AI seeds: commercial first, at most 2 informational", () => {
  const s = cleanAiSeeds({ seeds: [{ keyword: "how to a", intent: "learn" }, { keyword: "what is b", intent: "learn" }, { keyword: "why c", intent: "learn" }, { keyword: "cup price", intent: "buy" }, { keyword: "cups", intent: "general" }] });
  assert.deepEqual(s.seeds.map((x) => x.keyword), ["cup price", "cups", "how to a", "what is b"]);
});

test("strategy: only commercial clusters can be 'do this month'", () => {
  const ideas = [idea("paper cup price", 1000), idea("how to make paper cups", 9000), idea("paper cups", 500, { competition: "high" })];
  const s = cleanStrategy({ clusters: [
    { name: "Guide", intent: "learn", pageType: "article", priority: 1, keywords: ["how to make paper cups"] },
    { name: "Paid general", intent: "general", pageType: "category", priority: 1, keywords: ["paper cups"] },
    { name: "Price", intent: "buy", pageType: "product", priority: 2, keywords: ["paper cup price"] },
  ] }, ideas, null);
  const by = Object.fromEntries(s.clusters.map((c) => [c.name, c]));
  assert.equal(by.Guide.priority, 2);
  assert.equal(by.Guide.commercial, false);
  assert.equal(by["Paid general"].priority, 1);
  assert.equal(by["Paid general"].commercial, true);
  // Same priority: commercial before informational, even with fewer searches.
  assert.deepEqual(s.clusters.map((c) => c.name), ["Paid general", "Price", "Guide"]);
});

// ─── Search Console, goal and seeds ─────────────────────
const P1 = "https://client.com/paper-cups", P2 = "https://client.com/blog/cups";
const qp = [
  { keys: ["Paper Cup Price", P1], clicks: 30, impressions: 600, position: 6 },
  { keys: ["paper cup price", P2], clicks: 2, impressions: 200, position: 14 },
  { keys: ["paper cups near me", P1], clicks: 10, impressions: 100, position: 2 },
  { keys: ["paper cup manufacturer", P1], clicks: 1, impressions: 400, position: 8 },
];

test("Search Console query × page rows → per query totals, weighted position, pages best first", () => {
  const m = gscByQuery(qp);
  const g = m.get("paper cup price");
  assert.equal(g.impressions, 800);
  assert.equal(g.clicks, 32);
  assert.equal(g.position, 8); // (6×600 + 14×200) / 800
  assert.equal(g.page, P1);
  assert.equal(g.pages.length, 2);
  assert.equal(g.ctr, 4);
});

test("Search Console status: split, winning, low CTR, quick win, not showing", () => {
  const m = gscByQuery(qp);
  // 75% of impressions on one page at #6 is a clear main page, not a split.
  assert.equal(gscStatus(m.get("paper cup price")), "quick_win");
  const even = gscByQuery([{ keys: ["cup lids", P1], clicks: 1, impressions: 100, position: 9 }, { keys: ["cup lids", P2], clicks: 1, impressions: 100, position: 11 }]);
  assert.equal(gscStatus(even.get("cup lids")), "split");
  const winning = gscByQuery([{ keys: ["cup lids", P1], clicks: 40, impressions: 100, position: 2 }, { keys: ["cup lids", P2], clicks: 1, impressions: 90, position: 3 }]);
  assert.equal(gscStatus(winning.get("cup lids")), "winning");
  assert.equal(gscStatus(m.get("paper cups near me")), "winning");
  assert.equal(gscStatus(m.get("paper cup manufacturer")), "low_ctr"); // pos 8, 0.25% CTR vs ~4% expected
  assert.equal(gscStatus({ clicks: 5, impressions: 100, position: 12, ctr: 5, page: P1, pages: [{ page: P1, clicks: 5, impressions: 100, position: 12 }] }), "quick_win");
  assert.equal(gscStatus(null), "none");
});

test("Search Console query filter and extra queries", () => {
  assert.equal(gscQueryPattern(["paper cups", "cup price"]), "(paper|cups|cup|price)");
  assert.equal(gscQueryPattern([]), null);
  assert.equal(gscQueryPattern(["a.b+c"]), "(a\\.b\\+c)");
  assert.deepEqual(gscExtraQueries(gscByQuery(qp), new Set(["paper cup price"]), 2), ["paper cup manufacturer", "paper cups near me"]);
});

test("searches fall back to a Search Console estimate, and ideas get page and status", () => {
  const m = gscByQuery(qp);
  assert.equal(searchesOrEstimate(1900, m.get("paper cup price")), 1900);
  assert.equal(searchesOrEstimate(null, m.get("paper cup price")), 267); // 800 impressions / 90 days × 30
  assert.equal(searchesOrEstimate(null, null), null);
  const rows = ideaRows([idea("paper cup price", null), idea("paper cup manufacturer", 1000)], m, new Set());
  assert.equal(rows[0].estimated, true);
  assert.ok(rows[0].score > 0);
  assert.equal(rows[1].page, P1);
  assert.equal(rows[1].gscStatus, "low_ctr");
});

test("page map groups keywords by the page Google shows", () => {
  const rows = ideaRows([idea("paper cup price", 1), idea("paper cups near me", 1), idea("paper cup manufacturer", 1), idea("new thing", 1)], gscByQuery(qp), new Set());
  const map = pageMap(rows);
  assert.equal(map.length, 1);
  assert.equal(map[0].page, P1);
  assert.equal(map[0].keywords.length, 3);
  assert.equal(map[0].split, 0);
});

test("strategy pages come from Search Console when the keywords already rank on one page", () => {
  const m = gscByQuery(qp);
  assert.deepEqual(clusterPage(["paper cups near me", "paper cup manufacturer"], m), { page: P1, split: [] });
  assert.deepEqual(clusterPage(["paper cup price"], m).split, []); // one clear main page
  assert.deepEqual(clusterPage(["cup lids"], gscByQuery([{ keys: ["cup lids", P1], clicks: 1, impressions: 100, position: 9 }, { keys: ["cup lids", P2], clicks: 1, impressions: 100, position: 11 }])).split, [P1, P2]);
  assert.equal(clusterPage(["unknown"], m).page, null);
  const ideas = [idea("paper cups near me", 300), idea("paper cup manufacturer", 1000), idea("paper cup design", 50)];
  const s = cleanStrategy({ clusters: [
    { name: "Manufacturer", intent: "buy", pageType: "service", priority: 1, page: "", keywords: ["paper cup manufacturer", "paper cups near me"] },
    { name: "Design", intent: "buy", pageType: "product", priority: 2, page: "https://client.com/design", keywords: ["paper cup design"] },
  ] }, ideas, "client.com", [], new Date(), m);
  assert.equal(s.clusters[0].page, P1);
  assert.equal(s.clusters[0].mappedBy, "search_console");
  assert.equal(s.clusters[0].action, "improve");
  assert.equal(s.clusters[1].mappedBy, "ai");
});

test("goal words drive matching and lift the score", () => {
  assert.deepEqual(goalTerms("More bulk-order enquiries for paper cups from Delhi NCR"), ["bulk", "paper", "cups", "delhi", "ncr"]);
  assert.deepEqual(goalTerms(null), []);
  assert.ok(fitsGoal("paper cup manufacturer", ["cups"]));
  assert.ok(fitsGoal("bulk paper cups delhi", ["delhi"]));
  assert.ok(!fitsGoal("plastic glass", ["cups"]));
  const [withGoal] = ideaRows([idea("paper cup price", 1000)], new Map(), new Set(), ["cups"]);
  const [without] = ideaRows([idea("paper cup price", 1000)], new Map(), new Set());
  assert.equal(withGoal.goalFit, true);
  assert.ok(withGoal.score > without.score);
  assert.equal(filterIdeas([withGoal, { ...without, goalFit: false }], { goalOnly: true }).length, 1);
});

test("seeds from Search Console: commercial and goal first, no questions, no near-duplicates", () => {
  const seeds = gscSeeds([
    { query: "how to make paper cups", clicks: 0, impressions: 9000, position: 9 },
    { query: "paper cups", clicks: 5, impressions: 5000, position: 12 },
    { query: "paper cups price", clicks: 5, impressions: 3000, position: 7 },
    { query: "paper cups price list", clicks: 1, impressions: 2000, position: 9 },
    { query: "bulk paper cups delhi", clicks: 1, impressions: 200, position: 15 },
    { query: "rare query", clicks: 0, impressions: 3, position: 30 },
  ], "bulk orders in delhi");
  // "paper cups price list" and "paper cups" overlap seeds already chosen: Keyword Planner expands those anyway.
  assert.deepEqual(seeds.map((s) => s.keyword), ["bulk paper cups delhi", "paper cups price"]);
  assert.equal(seeds[0].goal, true);
});

test("automatic seeds: Search Console first, then the AI, no near-duplicates, capped", () => {
  const out = combineSeeds(["paper cups price", "bulk paper cups", "paper cups"], ["paper cups price list", "printed cups", "eco cups"], 4, 2);
  assert.deepEqual(out, [
    { keyword: "paper cups price", from: "search_console" }, { keyword: "bulk paper cups", from: "search_console" },
    { keyword: "printed cups", from: "ai" }, { keyword: "eco cups", from: "ai" },
  ]);
  assert.equal(combineSeeds(["a b", "c d"], []).length, 2);
  assert.equal(combineSeeds([], ["x y"])[0].from, "ai");
});

test("one filter box: words, -exclusions and a minimum", () => {
  assert.deepEqual(parseFilterText("Price  delhi -free -JOBS 100+"), { include: "price delhi", exclude: "free jobs", minSearches: 100 });
  assert.deepEqual(parseFilterText(""), { include: "", exclude: "", minSearches: 0 });
});

const LONG_GOAL = "Primary SEO objective confirmed by the owner on 11 November 2026: white labelling of finished water products. Water is the primary focus; edible oil is a secondary offering. Do not attract employment seekers.";

test("long goals are shortened to one line; short ones are kept", () => {
  assert.equal(goalNeedsShort("More bulk paper cup enquiries from Delhi NCR"), false);
  assert.equal(goalNeedsShort(LONG_GOAL), true);
  assert.equal(goalNeedsShort("Grow water. Not oil."), true);
  assert.equal(goalSummary(LONG_GOAL), "White labelling of finished water products");
  const cut = goalSummary("x".repeat(10) + " " + "word ".repeat(40));
  assert.ok(cut.length <= GOAL_MAX && !cut.endsWith(" "));
});

test("the AI's short goal is checked, with the rule-based summary as fallback", () => {
  assert.equal(cleanShortGoal({ goal: "\"white-label packaged drinking water for businesses.\"" }, LONG_GOAL), "White-label packaged drinking water for businesses");
  assert.equal(cleanShortGoal({ goal: "" }, LONG_GOAL), "White labelling of finished water products");
  assert.equal(cleanShortGoal(null, LONG_GOAL), "White labelling of finished water products");
  assert.ok(cleanShortGoal({ goal: "word ".repeat(50) }, LONG_GOAL).length <= GOAL_MAX);
});

test("brand names come from names, domains and lists", () => {
  assert.deepEqual(brandList("bisleri.com, Kinley Pvt Ltd\nhttps://www.aquafina.in/about; "), ["bisleri", "kinley", "aquafina"]);
  const b = brandTerms({ name: "Gable Top Pak Pvt Ltd", website: "https://www.gabletoppak.com", competitors: "Bisleri, gabletoppak.com" }, ["kinley", "Gable Top Pak"]);
  assert.deepEqual(b.own, ["gable top pak", "gabletoppak"]);
  assert.deepEqual(b.competitors, ["bisleri", "kinley"], "own brand is never a competitor");
  assert.deepEqual(brandTerms({ name: "Demo — Sunrise Botanicals (Delhi)", website: null }).own, ["demo sunrise botanicals", "sunrise botanicals"]);
});

test("keywords are branded (own or other) or non-branded", () => {
  const b = { own: ["gable top pak", "gabletoppak"], competitors: ["bisleri", "dbs"] };
  assert.deepEqual(brandOf("water in gable top pak", b), { brand: "own", name: null });
  assert.deepEqual(brandOf("gabletoppak price", b), { brand: "own", name: null });
  assert.deepEqual(brandOf("bisleri packaged water", b), { brand: "competitor", name: "bisleri" });
  assert.deepEqual(brandOf("dbs agency", b), { brand: "competitor", name: "dbs" });
  assert.equal(brandOf("dbsx agency", b).brand, "none", "short names match whole words only");
  assert.equal(brandOf("gable top carton", b).brand, "none", "product words in the brand don't count");
});

test("keyword length, brand filters and halved opportunity for other brands", () => {
  assert.deepEqual(["water", "paper bottle", "paper water bottle", "paper water bottle price india"].map(keywordLength), ["short", "short", "mid", "long"]);
  const b = { own: ["gabletoppak"], competitors: ["bisleri"] };
  const rows = ideaRows([idea("bisleri water bottle", 5000), idea("paper water bottle", 5000), idea("gabletoppak", 100), idea("custom branded water bottle price", 300)], new Map(), new Set(), [], b);
  const by = Object.fromEntries(rows.map((r) => [r.keyword, r]));
  assert.equal(by["bisleri water bottle"].brandName, "bisleri");
  assert.ok(by["bisleri water bottle"].score < by["paper water bottle"].score);
  assert.deepEqual(filterIdeas(rows, { brands: ["none"] }).map((r) => r.keyword), ["paper water bottle", "custom branded water bottle price"]);
  assert.deepEqual(filterIdeas(rows, { brands: ["own", "competitor"] }).length, 2);
  assert.deepEqual(filterIdeas(rows, { lengths: ["long"] }).map((r) => r.keyword), ["custom branded water bottle price"]);
  assert.match(ideasCsv(rows, "INR"), /Commercial,Brand,/);
  assert.match(ideasCsv(rows, "INR"), /bisleri water bottle,5000,[^,]*,[^,]*,bisleri,/);
});

test("the plan keeps the brands the AI spotted", () => {
  const s = cleanStrategy({ clusters: [], brands: ["Bisleri", "kinley", "x", "", 5] }, [idea("a", 1)], null);
  assert.deepEqual(s.brands, ["bisleri", "kinley"]);
});
