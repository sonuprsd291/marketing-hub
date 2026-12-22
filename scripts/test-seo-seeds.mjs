import test from "node:test";
import assert from "node:assert/strict";
import { requestSeeds, ownSeeds, seedBatches, pickIdeas, leftoverSeed, SEEDS_PER_REQUEST, MAX_SEED_REQUESTS, MAX_OWN_SEEDS } from "../lib/seo-seed-rules.ts";
import { kindOf, seedKeywords } from "../lib/seo-sop-keywords.ts";

const svc = (id, name, extra = {}) => ({ id, name, segments: [], problems: [], alternatives: [], areas: [], ...extra });

test("every area is searched, in requests of at most 20, and all three groups are asked first", () => {
  const areas = ["Delhi", "Noida", "Pune", "Agra", "Surat", "Kanpur", "Uttarakhand", "Indore", ...Array.from({ length: 30 }, (_, i) => `Town${i}`)];
  const s = svc("a", "Paper cups", { segments: ["cafes"], areas, alternatives: ["plastic cups"] }), all = requestSeeds(seedKeywords(s)), { batches, left } = seedBatches([s], []);
  assert.equal(all.length, seedKeywords(s).length);
  for (const a of areas) assert.ok(all.includes(`paper cups in ${a.toLowerCase()}`), a);
  assert.ok(batches.every((b) => b.seeds.length <= SEEDS_PER_REQUEST)); assert.deepEqual(batches.flatMap((b) => b.seeds), all); assert.deepEqual(left, []);
  for (const g of ["service", "segment", "compare"]) assert.ok(seedKeywords(s).some((x) => x.group === g && batches[0].seeds.includes(x.keyword)), g);
});

test("distributor services get the phrases people type, in every area, never “distributorship supplier”", () => {
  const s = svc("d", "Natural mineral water distributorship", { areas: ["Delhi", "Noida", "Pune", "Agra", "Surat", "Kanpur", "Uttarakhand", "Indore"] }), k = seedKeywords(s).map((x) => x.keyword);
  assert.equal(kindOf(s), "distributor");
  for (const x of ["mineral water distributorship", "water dealership", "water agency in delhi", "mineral water distributorship in kanpur", "water agency in uttarakhand", "water agency in indore"]) assert.ok(k.includes(x), x);
  assert.ok(!k.some((x) => /distributorship (supplier|company|provider|price)/.test(x)), k.join());
  assert.equal(new Set(seedKeywords(s).map((x) => x.group)).size, 3);
  assert.ok(seedKeywords({ ...s, name: "Mineral water", kind: "distributor" }).some((x) => x.keyword === "mineral water dealership"));
});

test("product sale seeds buy; a chosen type beats the name; no doubled words", () => {
  const k = seedKeywords(svc("p", "Paper water bottle", { kind: "product" })).map((x) => x.keyword);
  for (const x of ["buy paper water bottle", "paper water bottle online", "paper water bottle wholesale"]) assert.ok(k.includes(x), x);
  assert.equal(kindOf({ name: "Dealership signage", kind: "service" }), "service"); assert.equal(kindOf({ name: "Digital marketing agency" }), "service");
  assert.ok(!seedKeywords(svc("q", "Cup supplier")).some((x) => /supplier supplier/.test(x.keyword)));
});

test("own seeds: one per line, lists handed back, no duplicates, capped", () => {
  assert.deepEqual(ownSeeds("Water Distributorship\nwater distributorship\n250, 500 ml\n500 ml\n"), { seeds: ["water distributorship"], skipped: ["250, 500 ml", "500 ml"] });
  const many = ownSeeds(Array.from({ length: MAX_OWN_SEEDS + 2 }, (_, i) => `topic ${i} water`).join("\n"));
  assert.equal(many.seeds.length, MAX_OWN_SEEDS); assert.equal(many.skipped.length, 2);
  assert.deepEqual(ownSeeds(null), { seeds: [], skipped: [] });
});

test("own seeds go first, then every service; services that don't fit are named", () => {
  const own = Array.from({ length: 25 }, (_, i) => `own seed ${i} water`), n = MAX_SEED_REQUESTS;
  const { batches, left } = seedBatches(Array.from({ length: n }, (_, i) => svc(`s${i}`, `Service ${i} cups`)), own);
  assert.equal(batches.length, n);
  assert.deepEqual(batches.slice(0, 2).map((b) => [b.serviceId, b.seeds.length]), [[null, 20], [null, 5]]);
  assert.equal(batches[2].serviceId, "s0");
  assert.deepEqual(left, [`Service ${n - 2} cups`, `Service ${n - 1} cups`]);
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
