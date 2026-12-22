import test from "node:test";
import assert from "node:assert/strict";
import { requestSeeds, ownSeeds, seedBatches, pickIdeas, leftoverSeed, SEEDS_PER_REQUEST, MAX_SEED_REQUESTS, MAX_OWN_SEEDS } from "../lib/seo-seed-rules.ts";
import { seedKeywords } from "../lib/seo-sop-keywords.ts";

const svc = (id, name, extra = {}) => ({ id, name, segments: [], problems: [], alternatives: [], areas: [], ...extra });

test("one request never carries more seeds than Keyword Planner takes, and keeps all three groups", () => {
  const s = seedKeywords(svc("a", "Paper cups", { segments: Array.from({ length: 20 }, (_, i) => `buyer${i}`), areas: ["Delhi", "Noida", "Pune", "Agra", "Surat"], alternatives: ["plastic cups"] }));
  const r = requestSeeds(s);
  assert.equal(r.length, SEEDS_PER_REQUEST);
  assert.equal(r[0], "paper cups");
  for (const g of ["service", "segment", "compare"]) assert.ok(s.some((x) => x.group === g && r.includes(x.keyword)), g);
});

test("own seeds: one per line, lists handed back, no duplicates, capped", () => {
  assert.deepEqual(ownSeeds("Water Distributorship\nwater distributorship\n250, 500 ml\n500 ml\n"), { seeds: ["water distributorship"], skipped: ["250, 500 ml", "500 ml"] });
  const many = ownSeeds(Array.from({ length: MAX_OWN_SEEDS + 2 }, (_, i) => `topic ${i} water`).join("\n"));
  assert.equal(many.seeds.length, MAX_OWN_SEEDS); assert.equal(many.skipped.length, 2);
  assert.deepEqual(ownSeeds(null), { seeds: [], skipped: [] });
});

test("own seeds go first, then one request per service; services that don't fit are named", () => {
  const own = Array.from({ length: 25 }, (_, i) => `own seed ${i} water`);
  const { batches, left } = seedBatches(Array.from({ length: 12 }, (_, i) => svc(`s${i}`, `Service ${i} cups`)), own);
  assert.equal(batches.length, MAX_SEED_REQUESTS);
  assert.deepEqual(batches.slice(0, 2).map((b) => [b.serviceId, b.seeds.length]), [[null, 20], [null, 5]]);
  assert.equal(batches[2].serviceId, "s0");
  assert.deepEqual(left, ["Service 10 cups", "Service 11 cups"]);
  assert.deepEqual(seedBatches([svc("x", "a, b")], []).batches, []);
});

test("only searched keywords go to the sheet, most searched first, topics take turns, no repeats", () => {
  const i = (keyword, searches) => ({ keyword, searches });
  const out = pickIdeas([{ serviceId: "a", ideas: [i("a1", 10), i("a2", 900), i("a3", 0), i("a4", null)] }, { serviceId: "b", ideas: [i("a2", 900), i("b1", 5)] }]);
  assert.deepEqual(out.map((x) => [x.keyword, x.serviceId]), [["a2", "a"], ["b1", "b"], ["a1", "a"]]);
  assert.equal(pickIdeas([{ serviceId: null, ideas: Array.from({ length: 9 }, (_, n) => i(`k${n}`, n + 1)) }], 4).length, 4);
});

test("an old seed is removable only when nobody searches for it and nobody decided on it", () => {
  const auto = "Auto: none", seed = { sources: ["seed"], verdict: "pending", note: null, serpShows: null, pageId: null, searches: null, impressions: 0 };
  assert.ok(leftoverSeed(seed, auto)); assert.ok(leftoverSeed({ ...seed, verdict: "exclude", note: auto }, auto));
  for (const x of [{ sources: ["seed", "research"] }, { sources: ["manual"] }, { searches: 10 }, { impressions: 2 }, { verdict: "keep" }, { verdict: "hold" }, { verdict: "exclude", note: "not ours" }, { note: "ask client" }, { pageId: "p" }, { serpShows: "service" }]) assert.ok(!leftoverSeed({ ...seed, ...x }, auto), JSON.stringify(x));
});
