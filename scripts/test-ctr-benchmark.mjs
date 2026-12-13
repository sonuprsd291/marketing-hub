import test from "node:test";
import assert from "node:assert/strict";
import { siteCtrCurve, benchmarkCtr, ctrUpper, isLowCtr, genericCtr, CURVE_PRIOR } from "../lib/ctr-benchmark.ts";
import { seoChecks } from "../lib/opportunity-rules.ts";

test("with no site data the curve is the generic one", () => {
  const curve = siteCtrCurve([]);
  for (let p = 1; p <= 10; p++) assert.equal(curve[p], genericCtr(p));
});

test("the curve follows the site's own non-brand CTR where it has data, and ignores brand searches", () => {
  // Position 3: lots of non-brand data at 4% (AI Overviews, ads); generic says 11%.
  const rows = [
    { query: "paper cups bulk", clicks: 400, impressions: 10000, position: 3.2 },
    { query: "acme cups", clicks: 5000, impressions: 10000, position: 2.9 }, // brand: left out
  ];
  const curve = siteCtrCurve(rows, (q) => q.includes("acme"));
  const expected = ((400 + (CURVE_PRIOR * 11) / 100) / (10000 + CURVE_PRIOR)) * 100;
  assert.ok(Math.abs(curve[3] - expected) < 0.01, `${curve[3]} vs ${expected}`);
  assert.ok(curve[3] < 5, "site data outweighs the generic 11%");
  assert.equal(curve[7], genericCtr(7), "no data at 7: generic");
});

test("thin site data barely moves the benchmark", () => {
  const curve = siteCtrCurve([{ query: "x", clicks: 0, impressions: 20, position: 2 }]);
  assert.ok(curve[2] > 14, `${curve[2]}`); // generic 15%, 20 impressions cannot drag it to 0
});

test("Wilson upper bound: small samples leave a wide range", () => {
  assert.ok(ctrUpper(2, 100) > 5); // 2% seen, but up to ~5–6% is still plausible
  assert.ok(ctrUpper(20, 1000) < 3);
  assert.equal(ctrUpper(0, 0), 100);
});

test("low CTR needs page one, enough impressions and a clear gap", () => {
  const base = { position: 4, impressions: 2000, ctr: 1, clicks: 20 }; // generic 8% → threshold 4.8%
  assert.ok(isLowCtr(base));
  assert.ok(!isLowCtr({ ...base, position: 12 }), "page two: ranking, not title, is the problem");
  assert.ok(!isLowCtr({ ...base, position: 1.2 }), "already first");
  assert.ok(!isLowCtr({ position: 4, impressions: 150, ctr: 0, clicks: 0 }), "under 200 impressions");
  assert.ok(!isLowCtr({ position: 3, impressions: 250, ctr: 4.4, clicks: 11 }), "4.4% at 250 impressions could still be 6.6%+: not clear");
  // The same page on a site where non-brand position-4 CTR is only 1.5%: not low for this site.
  const curve = siteCtrCurve([{ query: "generic", clicks: 300, impressions: 20000, position: 4 }]);
  assert.ok(!isLowCtr(base, curve));
  assert.equal(benchmarkCtr(4, curve), curve[4]);
});

test("clicks are worked out from CTR (%) when not given", () => {
  assert.equal(isLowCtr({ position: 4, impressions: 2000, ctr: 1 }), isLowCtr({ position: 4, impressions: 2000, ctr: 1, clicks: 20 }));
});

test("seoChecks.ctr uses the same rule and accepts a curve", () => {
  assert.equal(seoChecks.ctr({ position: 4, impressions: 2000, ctr: 1, clicks: 20 }), true);
  assert.equal(seoChecks.ctr({ position: 15, impressions: 5000, ctr: 0.1, clicks: 5 }), false);
});
