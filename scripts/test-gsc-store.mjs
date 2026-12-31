import test from "node:test";
import assert from "node:assert/strict";
import {
  daysToLoad, toFacts, countryCode, deviceCode, keywordList, finish, withMissing, competingPages, rangeCoverage, notCompared, explorerParams, appearanceName, countryName, shiftDay, GSC_STORE,
} from "../lib/gsc-store-math.ts";

test("days to load: newest final day first, back to the 16-month edge, skipping stored days", () => {
  const all = daysToLoad("2026-12-14", new Set(), 1000);
  assert.equal(all[0], "2026-12-12");
  assert.equal(all.length, GSC_STORE.keepDays - GSC_STORE.lagDays + 1);
  assert.equal(all.at(-1), shiftDay("2026-12-14", -GSC_STORE.keepDays));
  assert.deepEqual(daysToLoad("2026-12-14", new Set(["2026-12-12", "2026-12-11", "2026-12-09"]), 3), ["2026-12-10", "2026-12-08", "2026-12-07"]);
});

test("facts: query rows get an empty page; page rows keep it; position is stored as a sum", () => {
  const [q] = toFacts("2026-12-01", [{ keys: ["gable top carton", "ind", "MOBILE"], clicks: 2, impressions: 40, position: 3.5 }], false);
  assert.deepEqual(q, { date: "2026-12-01", query: "gable top carton", page: "", country: "ind", device: "MOBILE", clicks: 2, impressions: 40, positionSum: 140 });
  const [p] = toFacts("2026-12-01", [{ keys: ["gable top carton", "https://x.com/a", "usa", "DESKTOP"], clicks: 0, impressions: 10, position: 9 }], true);
  assert.equal(p.page, "https://x.com/a"); assert.equal(p.country, "usa"); assert.equal(p.positionSum, 90);
});

test("country and device accept codes and plain names", () => {
  assert.equal(countryCode("IN"), "ind"); assert.equal(countryCode("india"), "ind"); assert.equal(countryCode("IND"), "ind");
  assert.equal(countryCode("UAE"), "are"); assert.equal(countryCode("jpn"), "jpn"); assert.equal(countryCode("narnia"), null); assert.equal(countryCode(""), null);
  assert.equal(deviceCode("phone"), "MOBILE"); assert.equal(deviceCode("desktop"), "DESKTOP"); assert.equal(deviceCode("watch"), null);
  assert.equal(countryName("ind"), "India"); assert.equal(countryName("jpn"), "Japan");
});

test("keyword list: lines or commas, lower case, single spaces, no duplicates", () => {
  assert.deepEqual(keywordList("Gable  Top Carton\nwater in carton, gable top carton\n\n"), ["gable top carton", "water in carton"]);
  assert.deepEqual(keywordList(["A", " a "]), ["a"]);
});

test("finish turns sums into CTR % and weighted position; zero impressions give no position", () => {
  assert.deepEqual(finish({ query: "x", clicks: 3, impressions: 120, positionSum: 900 }), { query: "x", clicks: 3, impressions: 120, ctr: 2.5, position: 7.5 });
  assert.equal(finish({ clicks: 0, impressions: 0, positionSum: 0 }).position, null);
});

test("bulk lookup returns every keyword asked for", () => {
  const out = withMissing(["a", "b"], [{ query: "a", clicks: 1, impressions: 5, ctr: 20, position: 3 }]);
  assert.equal(out.length, 2);
  assert.equal(out.find((r) => r.query === "b").found, false);
  assert.equal(out.find((r) => r.query === "a").found, true);
});

test("competing pages: only searches with 2+ pages above the impression floor, biggest first, with shares", () => {
  const rows = [
    { query: "a", page: "/1", clicks: 1, impressions: 60, position: 4 }, { query: "a", page: "/2", clicks: 0, impressions: 40, position: 9 },
    { query: "b", page: "/1", clicks: 5, impressions: 500, position: 2 }, { query: "b", page: "/3", clicks: 0, impressions: 2, position: 30 },
    { query: "c", page: "/1", clicks: 0, impressions: 10, position: 5 },
  ];
  const all = competingPages(rows);
  assert.deepEqual(all.map((x) => x.query), ["b", "a"]);
  assert.deepEqual(all[1].pages.map((p) => p.share), [0.6, 0.4]);
  assert.deepEqual(competingPages(rows, 5).map((x) => x.query), ["a"]);
});

test("range coverage counts stored days", () => {
  assert.deepEqual(rangeCoverage("2026-12-01", "2026-12-03", new Set(["2026-12-01", "2026-12-03"])), { days: 3, loaded: 2, complete: false });
  assert.equal(rangeCoverage("2026-12-01", "2026-12-01", new Set(["2026-12-01"])).complete, true);
});
test("too few days stored before: nothing is compared, and it says why", () => {
  assert.equal(notCompared({ days: 28, loaded: 28 }), null);
  assert.equal(notCompared({ days: 28, loaded: 23 }), null, "a few late days change little");
  assert.equal(notCompared({ days: 28, loaded: 22 }), "Only 22 of the 28 days before are stored, so nothing is compared.");
  assert.equal(notCompared({ days: 28, loaded: 0 }), "Only 0 of the 28 days before are stored, so nothing is compared.");
});

test("explorer URL params: safe defaults, keyword list switches to search + page, bad values ignored", () => {
  const d = explorerParams({});
  assert.equal(d.view, "searches"); assert.deepEqual(d.groupBy, ["query"]); assert.equal(d.start, null); assert.equal(d.sort, "clicks");
  const k = explorerParams({ keywords: "A\nb", by: ["date", "nonsense"], from: "2026-12-10", to: "2026-12-01", country: "IN", device: "phone", compare: "1", sort: "position", offset: "200", appearance: "REVIEW_SNIPPET;drop" });
  assert.deepEqual(k.keywords, ["a", "b"]); assert.deepEqual(k.groupBy, ["date"]);
  assert.equal(k.start, "2026-12-01"); assert.equal(k.end, "2026-12-10");
  assert.equal(k.country, "ind"); assert.equal(k.device, "MOBILE"); assert.equal(k.compare, true); assert.equal(k.sort, "position"); assert.equal(k.offset, 200);
  assert.equal(k.appearance, "REVIEW_SNIPPET");
  assert.deepEqual(explorerParams({ keywords: "a" }).groupBy, ["query", "page"]);
  assert.deepEqual(explorerParams({ by: "query,page" }).groupBy, ["query", "page"]);
  assert.equal(explorerParams({ view: "competing" }).view, "competing");
  assert.equal(explorerParams({ from: "2026-13-99x" }).start, null);
});

test("appearance codes get readable names", () => {
  assert.equal(appearanceName("REVIEW_SNIPPET"), "Review stars");
  assert.equal(appearanceName("SOME_NEW_THING"), "Some new thing");
});
