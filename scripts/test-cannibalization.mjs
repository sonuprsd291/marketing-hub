import test from "node:test";
import assert from "node:assert/strict";
import { findCoverage, coveredQueries } from "../lib/cannibalization.ts";
const rows = [
  { page: "https://x.com/a", query: "remedies for stretch marks", impressions: 24000, position: 4.6 },
  { page: "https://x.com/b", query: "best cold cream", impressions: 568, position: 11.3 },
  { page: "https://x.com/c", query: "winter skincare", impressions: 20, position: 3 },
];
test("flags a topic whose query already ranks top 10", () => {
  const c = findCoverage(["stretch marks remedies", "remedies for stretch marks"], rows);
  assert.equal(c?.page, "https://x.com/a");
});
test("ignores positions beyond 10 and tiny impressions", () => {
  assert.equal(findCoverage(["best cold cream"], rows), null);
  assert.equal(findCoverage(["winter skincare"], rows), null);
});
test("coveredQueries lists only strong top-10 rankings", () => {
  assert.deepEqual(coveredQueries(rows).map((r) => r.query), ["remedies for stretch marks"]);
});
