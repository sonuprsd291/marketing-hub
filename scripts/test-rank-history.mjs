import test from "node:test";
import assert from "node:assert/strict";
import { dateList, positionOn, visibility, compareSummary, placesMoved } from "../lib/rank-math.ts";
import { serpFeatures, cleanSerpLocation, liveDrop, cleanKeywordConfig, sitePosition } from "../lib/keyword-data-math.ts";

test("history: dates newest first; a day's position or the nearest earlier check", () => {
  assert.deepEqual(dateList("2026-12-02", 3), ["2026-12-02", "2026-12-01", "2026-11-30"]);
  const pts = [{ date: "2026-12-01", position: 4 }, { date: "2026-11-28", position: null }];
  assert.equal(positionOn(pts, "2026-12-01").position, 4);
  assert.equal(positionOn(pts, "2026-12-02"), undefined);
  assert.equal(positionOn(pts, "2026-12-02", 1).position, 4);
  assert.equal(positionOn(pts, "2026-11-29", 1).position, null); // checked, not found
});

test("compare two dates: averages, top 10, movers, started and stopped ranking", () => {
  const s = compareSummary([{ a: 12, b: 6 }, { a: 3, b: 5 }, { a: 8, b: 8 }, { a: undefined, b: 15 }, { a: 9, b: null }]);
  assert.equal(s.up, 1); assert.equal(s.down, 1); assert.equal(s.same, 1); assert.equal(s.entered, 1); assert.equal(s.left, 1);
  assert.equal(s.top10A, 3); assert.equal(s.top10B, 3); assert.equal(s.top3A, 1); assert.equal(s.top3B, 0);
  assert.equal(s.avgA, 8); assert.equal(s.avgB, 8.5);
  assert.equal(placesMoved(12, 6), 6); assert.equal(placesMoved(3, 5), -2); assert.equal(placesMoved(null, 5), null);
});

test("visibility: 100% when every keyword is #1, 0 when none rank", () => {
  assert.equal(visibility([1, 1]), 100);
  assert.equal(visibility([null, undefined]), 0);
  assert.ok(visibility([3]) < visibility([1]) && visibility([3]) > visibility([8]));
});

test("live checks read phone results by default", () => {
  assert.equal(cleanKeywordConfig({}).device, "mobile");
  assert.equal(cleanKeywordConfig({ device: "desktop" }).device, "desktop");
  assert.equal(cleanKeywordConfig({ device: "tablet" }).device, "mobile");
});

test("results page: organic position, map pack place, AI Overview", () => {
  const items = [
    { type: "ai_overview" },
    { type: "local_pack", rank_group: 1, domain: "rival.in" },
    { type: "local_pack", rank_group: 2, domain: "www.acme.in" },
    { type: "organic", rank_group: 4, domain: "acme.in", url: "https://acme.in/x" },
  ];
  assert.deepEqual(serpFeatures(items, "https://acme.in"), { localPack: 2, aiOverview: true });
  assert.deepEqual(serpFeatures([{ type: "organic", rank_group: 1, domain: "acme.in" }], "acme.in"), { localPack: null, aiOverview: false });
  assert.equal(sitePosition(items, "acme.in").position, 4);
});

test("city for live checks: City,State,Country or nothing", () => {
  assert.equal(cleanSerpLocation(" Mumbai, Maharashtra , India "), "Mumbai,Maharashtra,India");
  assert.equal(cleanSerpLocation("Mumbai"), null);
  assert.equal(cleanSerpLocation(""), null);
  assert.equal(cleanSerpLocation("a,b<script>,c"), null);
});

test("live drop: needs the middle of 3 checks to fall, one bad day is ignored", () => {
  const day = (n) => new Date(Date.UTC(2026, 10, n)).toISOString().slice(0, 10);
  const run = (before, after) => [...before.map((p, i) => ({ date: day(1 + i), position: p })), ...after.map((p, i) => ({ date: day(8 + i), position: p }))];
  assert.equal(liveDrop(run([4, 4, 5], [4, 15, 5]), 30), null); // one bad day
  assert.deepEqual(liveDrop(run([4, 4, 5], [14, 15, 12]), 30), { previous: 4, current: 14 });
  assert.deepEqual(liveDrop(run([3, 3, 3], [null, null, 9]), 30), { previous: 3, current: null }); // left the top 30
  assert.equal(liveDrop(run([25, 25, 25], [40, 40, 40]), 50), null); // was not on page 1–2
  assert.equal(liveDrop(run([4, 4], [14, 15, 12]), 30), null); // not enough checks
});

import { pagesSummary, samePage } from "../lib/rank-math.ts";
test("ranking pages: most days first; switching between own pages is visible", () => {
  const p = pagesSummary([
    { date: "2026-12-01", page: "https://a.in/x/" }, { date: "2026-12-02", page: "https://a.in/x/" },
    { date: "2026-12-03", page: "https://a.in/blog/y" }, { date: "2026-12-04", page: null },
  ]);
  assert.deepEqual(p.map((x) => [x.page, x.days]), [["https://a.in/x/", 2], ["https://a.in/blog/y", 1]]);
  assert.equal(p[0].first, "2026-12-01"); assert.equal(p[0].last, "2026-12-02");
  assert.equal(samePage("https://www.a.in/x/", "http://a.in/x"), true);
  assert.equal(samePage("https://a.in/x", "https://a.in/y"), false);
});
test("ranking pages: address variants and both sources count as one page, one day each", () => {
  const p = pagesSummary([{ date: "2026-12-01", page: "https://a.in/x/" }, { date: "2026-12-01", page: "http://www.a.in/x" }, { date: "2026-12-02", page: "https://a.in/x" }]);
  assert.equal(p.length, 1); assert.equal(p[0].days, 2);
});
