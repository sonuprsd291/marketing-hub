import test from "node:test";
import assert from "node:assert/strict";
import { ctrCheck, ownPages, serpCompetitors, toBeat } from "../lib/rank-insight-math.ts";

const days = (n, f) => Array.from({ length: n }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, ...f(i) }));

test("CTR over the window against the typical rate for the position", () => {
  const low = ctrCheck(days(28, () => ({ clicks: 0, impressions: 40, position: 3 })), "2026-11-01", 3);
  assert.equal(low.impressions, 1120); assert.equal(low.position, 3); assert.equal(low.typical, 11); assert.equal(low.status, "low");
  const high = ctrCheck(days(28, () => ({ clicks: 15, impressions: 40, position: 3 })), "2026-11-01", 3);
  assert.equal(high.status, "high"); assert.equal(high.ctr, 37.5);
  const typical = ctrCheck(days(28, () => ({ clicks: 4, impressions: 40, position: 3 })), "2026-11-01", 3);
  assert.equal(typical.status, "typical");
  assert.equal(ctrCheck(days(5, () => ({ clicks: 0, impressions: 5, position: 3 })), "2026-11-01", 3).status, "few");
  assert.equal(ctrCheck([], "2026-11-01", 3).status, "none");
  const old = ctrCheck(days(28, (i) => ({ clicks: i < 20 ? 0 : 5, impressions: 40, position: 3 })), "2026-11-21", 3);
  assert.equal(old.impressions, 320, "days before the window are left out");
});

test("own pages: shares, position, and when two pages compete", () => {
  const one = ownPages([{ page: "/a", clicks: 10, impressions: 950, positionSum: 950 * 4 }, { page: "/b", clicks: 0, impressions: 50, positionSum: 50 * 20 }]);
  assert.equal(one.competing, false);
  assert.deepEqual(one.pages.map((p) => [p.page, p.share, p.position]), [["/a", 95, 4], ["/b", 5, 20]]);
  const two = ownPages([{ page: "/b", clicks: 1, impressions: 300, positionSum: 300 * 9 }, { page: "/a", clicks: 9, impressions: 700, positionSum: 700 * 5 }]);
  assert.equal(two.competing, true);
  assert.equal(two.pages[0].page, "/a");
  assert.deepEqual(ownPages([]), { pages: [], competing: false });
});

test("who ranks, with the client marked, and the sites to beat next", () => {
  const serp = [
    { position: 3, domain: "rival.in", url: "https://rival.in/x" }, { position: 1, domain: "big.com", url: "https://big.com/" },
    { position: 5, domain: "shop.example.com", url: "https://shop.example.com/p" }, { position: 2, domain: "other.org", url: null }, { position: 4, domain: "four.net", url: null },
  ];
  const list = serpCompetitors(serp, "https://www.example.com/");
  assert.deepEqual(list.map((x) => [x.position, x.you]), [[1, false], [2, false], [3, false], [4, false], [5, true]]);
  assert.deepEqual(toBeat(list).map((x) => x.domain), ["other.org", "rival.in", "four.net"]);
  assert.equal(toBeat(serpCompetitors(serp, "https://notthere.com")).length, 5, "not ranking: everything on page one");
  assert.equal(serpCompetitors(serp, "https://example.com.evil.io").some((x) => x.you), false);
});
