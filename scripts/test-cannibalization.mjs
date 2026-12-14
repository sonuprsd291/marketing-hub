import test from "node:test";
import assert from "node:assert/strict";
import { findCoverage, coveredQueries, sameSearch } from "../lib/cannibalization.ts";
const rows = [
  { page: "https://x.com/a", query: "remedies for stretch marks", impressions: 24000, position: 4.6 },
  { page: "https://x.com/b", query: "best cold cream", impressions: 568, position: 11.3 },
  { page: "https://x.com/c", query: "winter skincare", impressions: 20, position: 3 },
];
test("flags a topic whose search already ranks on page one, in any word order", () => {
  const c = findCoverage(["stretch marks remedies"], rows);
  assert.equal(c?.page, "https://x.com/a");
  assert.equal(c?.source, "search");
});
test("positions 11-20 count too: improve that page instead of writing a rival", () => {
  assert.equal(findCoverage(["best cold cream"], rows)?.page, "https://x.com/b");
});
test("ignores tiny impressions, page 3+ and merely related searches", () => {
  assert.equal(findCoverage(["winter skincare"], [{ page: "https://x.com/c", query: "winter skincare", impressions: 5, position: 3 }]), null);
  assert.equal(findCoverage(["cold cream"], [{ page: "https://x.com/d", query: "cold cream", impressions: 500, position: 24 }]), null);
  // A longer, different question about the same subject is a new article, not a duplicate.
  assert.equal(findCoverage(["how to use cold cream on dry skin"], rows), null);
  assert.equal(sameSearch("Remedies for stretch-marks", "stretch marks remedies"), true);
  assert.equal(sameSearch("stretch marks", "remedies for stretch marks"), false);
});
test("a tracked keyword's ranking page counts when Search Console has nothing", () => {
  const c = findCoverage(["water bottle printing"], [], undefined, undefined, [{ keyword: "water bottle printing", page: "https://x.com/print" }]);
  assert.deepEqual(c, { page: "https://x.com/print", query: "water bottle printing", position: null, impressions: 0, source: "tracked" });
});
test("coveredQueries lists first-two-page rankings with real impressions", () => {
  assert.deepEqual(coveredQueries(rows).map((r) => r.query), ["remedies for stretch marks", "best cold cream", "winter skincare"]);
});
