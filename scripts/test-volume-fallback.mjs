import test from "node:test";
import assert from "node:assert/strict";
import { volumeGaps, mergeVolumes, keywordKind } from "../lib/keyword-data-math.ts";

const v = (keyword, searches) => ({ keyword, searches, competition: null, competitionIndex: null, lowBid: null, highBid: null, trend: [] });

test("gaps are keywords Google answered without a figure, or not at all", () => {
  assert.deepEqual(volumeGaps([v("a", 100), v("b", null)], ["a", "b", "c"]), ["b", "c"]);
});

test("DataForSEO fills only the gaps; Google figures win", () => {
  const m = mergeVolumes([v("a", 100), v("b", null)], [v("a", 999), v("b", 40), v("c", 10), v("d", null)]);
  assert.deepEqual(m.rows.map((r) => [r.keyword, r.searches]), [["a", 100], ["b", 40], ["c", 10]]);
  assert.deepEqual(m.filled, ["b", "c"]);
});

test("buyer, research and mixed searches", () => {
  assert.equal(keywordKind("pla cups manufacturer in delhi"), "buyer");
  assert.equal(keywordKind("biodegradable bottles price"), "buyer");
  assert.equal(keywordKind("what is pla"), "research");
  assert.equal(keywordKind("pla vs pet"), "research");
  assert.equal(keywordKind("how to buy pla cups"), "mixed");
});
