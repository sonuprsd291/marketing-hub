import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSeeds, cleanSeedUrl, researchInput, plannerSeed, ideasFromPlanner, ideasFromDfs, keywordIntent, isQuestion,
  standing, opportunityScore, trendChange, ideaRows, filterIdeas, sortIdeas, topicWords, ideasCsv, articleTitle,
  cleanAiSeeds, cleanStrategy, ideasForAi, MAX_SEEDS, MAX_IDEAS,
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
    new Map([["paper cup price", { position: 2.04, clicks: 40 }]]), new Set(["paper cups"]));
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
  assert.equal(s.seeds[0].keyword, "paper cups");
  assert.equal(s.seeds[1].intent, "buy");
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
  // Priority first, then searches (Guide 500 > Local 300).
  assert.deepEqual(s.clusters.map((c) => c.name), ["Pricing", "Guide", "Local"]);
  assert.deepEqual(s.clusters[0].keywords, ["paper cup price"]);
  assert.equal(s.clusters[0].action, "improve");
  assert.equal(s.clusters[0].searches, 1900);
  assert.deepEqual(s.clusters[2].keywords, ["paper cups near me"]);
  assert.equal(s.clusters[1].page, null);
  assert.equal(s.clusters[1].action, "new");
  assert.equal(s.clusters[1].pageType, "article");
  assert.equal(s.clusters[1].priority, 2);
  assert.deepEqual(s.quickWins, ["paper cup price"]);
  assert.deepEqual(s.skipped.map((x) => x.keyword), ["paper cup jobs"]);
  assert.deepEqual(s.profileMissing, ["Pricing"]);
  assert.equal(s.createdAt, "2026-01-01T00:00:00.000Z");
});

test("ideas for the AI: everything ranked plus the best opportunities, capped", () => {
  const rows = ideaRows([idea("a b", 10), idea("c d", null), idea("e f", 5000)], new Map([["c d", { position: 8, clicks: 1 }]]), new Set());
  const out = ideasForAi(rows, 2).map((r) => r.keyword);
  assert.deepEqual(out, ["c d", "e f"]);
});

test("Keyword research sits in SEO's Check step", () => {
  assert.ok(SEO_STAGES.find((s) => s.key === "check").tools.some((t) => t.slug === "keywords"));
  assert.deepEqual(seoLocation("/seo/keywords"), { stage: "check", tool: "keywords" });
});
