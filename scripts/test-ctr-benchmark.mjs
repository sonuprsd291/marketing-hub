import test from "node:test";
import assert from "node:assert/strict";
import { siteRates, benchmarkCtr, ctrUpper, isLowCtr, genericCtr, canJudgeCtr, lowRateText, MIN_PAGES, LOWEST_LEVEL } from "../lib/ctr-benchmark.ts";
import { canJudge, seoChecks } from "../lib/opportunity-rules.ts";

/** Pages of one site at position 5 (usual rate 6%): [name, views, click rate %]. */
const site = (...rows) => rows.map(([page, impressions, ctr, position = 5]) => ({ page: `https://site.test/${page}`, impressions, ctr, clicks: Math.round((impressions * ctr) / 100), position }));
const usual = genericCtr(5), low = (list, page) => isLowCtr(list.find((p) => p.page.endsWith(`/${page}`)), siteRates(list));

test("without pages of the site the usual rate for the position counts", () => {
  for (let p = 1; p <= 10; p++) assert.equal(benchmarkCtr(p), genericCtr(p));
  assert.equal(benchmarkCtr(5, siteRates([])), usual);
  assert.equal(benchmarkCtr(5, siteRates(site(["a", 1000, 2], ["b", 1000, 2]))), usual, `under ${MIN_PAGES} pages say nothing about the site`);
});

test("a page never sets the rate it is judged by: one large page with a poor rate is still low", () => {
  const list = site(["big", 50000, 1], ["a", 500, 6], ["b", 500, 6], ["c", 500, 6], ["d", 500, 6], ["e", 500, 6]);
  assert.equal(low(list, "big"), true, "its 50,000 views would outweigh every other page");
  assert.equal(low(list, "a"), false);
  const rates = siteRates(list);
  assert.equal(benchmarkCtr(5, rates, "https://site.test/big"), usual, "the others get the usual rate");
});

test("a site that gets fewer clicks everywhere is not told that every page is low, and never less than a third of the usual rate", () => {
  const list = site(["a", 3000, 2.4], ["b", 3000, 2.5], ["c", 3000, 2.3], ["d", 3000, 2.6], ["e", 3000, 2.4], ["poor", 3000, 0.4]);
  for (const page of ["a", "b", "c", "d", "e"]) assert.equal(low(list, page), false, page);
  assert.equal(low(list, "poor"), true);
  const starved = site(...["a", "b", "c", "d", "e", "f"].map((n) => [n, 3000, 0.1]));
  assert.ok(Math.abs(benchmarkCtr(5, siteRates(starved), "https://site.test/a") - usual * LOWEST_LEVEL) < 0.06, "a whole site of poor titles is not normal");
  assert.equal(low(starved, "a"), true);
});

test("a site that does better than usual is not held to its own higher rate", () => {
  const list = site(["a", 3000, 15], ["b", 3000, 14], ["c", 3000, 16], ["d", 3000, 15], ["e", 3000, 15], ["fine", 3000, 6]);
  assert.equal(benchmarkCtr(5, siteRates(list), "https://site.test/fine"), usual);
  assert.equal(low(list, "fine"), false);
});

test("Wilson upper bound: small samples leave a wide range", () => {
  assert.ok(ctrUpper(2, 100) > 5); // 2% seen, but up to ~5–6% is still plausible
  assert.ok(ctrUpper(20, 1000) < 3);
  assert.equal(ctrUpper(0, 0), 100);
});

test("low CTR needs page one, enough impressions and a clear gap", () => {
  const base = { position: 4, impressions: 2000, ctr: 1, clicks: 20 }; // usual 8% → threshold 4.8%
  assert.ok(isLowCtr(base));
  assert.ok(!isLowCtr({ ...base, position: 12 }), "page two: ranking, not title, is the problem");
  assert.ok(!isLowCtr({ ...base, position: 1.2 }), "already first");
  assert.ok(!isLowCtr({ position: 4, impressions: 150, ctr: 0, clicks: 0 }), "under 200 impressions");
  assert.ok(!isLowCtr({ position: 3, impressions: 250, ctr: 4.4, clicks: 11 }), "4.4% at 250 impressions could still be 6.6%+: not clear");
});

test("clicks are worked out from CTR (%) when not given", () => {
  assert.equal(isLowCtr({ position: 4, impressions: 2000, ctr: 1 }), isLowCtr({ position: 4, impressions: 2000, ctr: 1, clicks: 20 }));
});

test("seoChecks.ctr uses the same rule and accepts the site's rates", () => {
  assert.equal(seoChecks.ctr({ position: 4, impressions: 2000, ctr: 1, clicks: 20 }), true);
  assert.equal(seoChecks.ctr({ position: 15, impressions: 5000, ctr: 0.1, clicks: 5 }), false);
  const list = site(["big", 50000, 1], ["a", 500, 6], ["b", 500, 6], ["c", 500, 6], ["d", 500, 6], ["e", 500, 6]);
  assert.deepEqual(list.filter((p) => seoChecks.ctr(p, siteRates(list))).map((p) => p.page), ["https://site.test/big"]);
});

test("every screen says it in the same sentence", () => {
  assert.equal(lowRateText({ ctr: 0.5, position: 5.46 }, 1.7), "Clicked 0.5% of the times it was shown, at average position 5.5. About 1.7% can be expected there.");
});

test("nothing found is only said when there was something to judge", () => {
  const page = (o) => ({ position: 5, impressions: 1000, clicks: 50, prevClicks: 50, ctr: 5, ...o });
  assert.equal(canJudgeCtr(page({})), true);
  for (const o of [{ impressions: 199 }, { position: 1.2 }, { position: 14 }]) assert.equal(canJudgeCtr(page(o)), false, JSON.stringify(o));
  assert.deepEqual([canJudge.ctr([page({}), page({ impressions: 20 })]), canJudge.declining([page({ prevClicks: 20 }), page({ prevClicks: 19 })])], [1, 1]);
  assert.equal(canJudge.refresh([page({ impressions: 5, prevClicks: 0 })]), 0);
  assert.equal(canJudge.refresh([page({ impressions: 5, prevClicks: 20 }), page({ impressions: 30, prevClicks: 0 })]), 2);
});
