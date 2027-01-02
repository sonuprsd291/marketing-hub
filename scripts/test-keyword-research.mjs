import test from "node:test";
import assert from "node:assert/strict";
import { plannerSeed, ideasFromPlanner, keywordIntent, MAX_IDEAS } from "../lib/keyword-research-math.ts";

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

test("at most MAX_IDEAS are kept, most searched first", () => {
  const rows = ideasFromPlanner(Array.from({ length: MAX_IDEAS + 50 }, (_, i) => ({ text: `kw ${i}`, keywordIdeaMetrics: { avgMonthlySearches: String(i) } })));
  assert.equal(rows.length, MAX_IDEAS);
  assert.equal(rows[0].keyword, `kw ${MAX_IDEAS + 49}`);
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
});
