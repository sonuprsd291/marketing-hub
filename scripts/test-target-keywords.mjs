import test from "node:test";
import assert from "node:assert/strict";
import { targetFor, targetLevel, targetsFirst, pageLevel, targetsForPage, targetsBrief, targetWeight } from "../lib/target-keywords-math.ts";
import { buildQueue } from "../lib/seo-queue-rules.ts";
import { pickTarget } from "../lib/ctr-helpers.ts";
import { linkTargets } from "../lib/internal-links-math.ts";

const T = [
  { keyword: "water bottle manufacturer", main: true, page: "https://shop.in/bottles/" },
  { keyword: "gable top carton", main: false, page: "https://shop.in/cartons" },
  { keyword: "water in carton", main: false, page: null },
];

test("a search belongs to a target: exact, or a longer search with all its words; main wins", () => {
  assert.equal(targetLevel("water bottle manufacturer", T), "main");
  assert.equal(targetLevel("water bottle manufacturer in mumbai", T), "main");
  assert.equal(targetLevel("gable top cartons", T), "tracked"); // plural
  assert.equal(targetLevel("plastic bottle", T), null);
  assert.equal(targetFor("", T), null);
  assert.equal(targetWeight("main"), 3); assert.equal(targetWeight(null), 1);
});

test("main first, then tracked, then the rest, each keeping its order", () => {
  const items = ["plastic bottle", "gable top carton", "a", "water bottle manufacturer", "water in carton"];
  assert.deepEqual(targetsFirst(items, (q) => targetLevel(q, T)), ["water bottle manufacturer", "gable top carton", "water in carton", "plastic bottle", "a"]);
});

test("pages: a target's ranking page, matched whatever the form", () => {
  assert.equal(pageLevel("http://www.shop.in/bottles", T), "main");
  assert.equal(pageLevel("https://shop.in/cartons/", T), "tracked");
  assert.equal(pageLevel("https://shop.in/about", T), null);
  assert.equal(pageLevel("https://shop.in/about", T, ["water in carton price"]), "tracked");
  assert.equal(targetsForPage(null, T).length, 0);
});

test("AI brief names main keywords first", () => {
  assert.match(targetsBrief(T), /^Main target keywords \(highest priority\): water bottle manufacturer\. Other target keywords: gable top carton, water in carton\.$/);
  assert.equal(targetsBrief([]), "");
});

test("SEO queue: main keyword work first, and targets not in the top 3 get their own item", () => {
  const base = { clientId: "c1", issues: [], ideas: [], busy: [], notIndexed: 0, articlesThisWeek: 1, searchConsole: true };
  const pages = [
    { page: "https://shop.in/big", clicks: 5, impressions: 5000, ctr: 0.1, position: 5, prevClicks: 5 },
    { page: "https://shop.in/bottles", clicks: 1, impressions: 400, ctr: 0.25, position: 5, prevClicks: 1 },
  ];
  const q = buildQueue({ ...base, pages, targets: [{ ...T[0], position: 5, impressions: 400 }, { ...T[2], position: 14, impressions: 90 }, { keyword: "top one", main: false, page: "https://shop.in/x", position: 2 }] });
  assert.equal(q[0].page, "https://shop.in/bottles");
  assert.deepEqual(q[0].target, { keyword: "water bottle manufacturer", level: "main" });
  const own = q.find((i) => i.kind === "target");
  assert.match(own.title, /Tracked keyword “water in carton” is #14/);
  assert.equal(own.action.href, "/seo/content?keyword=water%20in%20carton&client=c1");
  assert.ok(!q.some((i) => i.key === "target|top one"), "already in the top 3");
  assert.ok(!q.some((i) => i.key === "target|water bottle manufacturer"), "its page already has work in the list");
  assert.ok(q.every((i, n) => !n || ["high", "medium", "low"].indexOf(q[n - 1].priority) <= ["high", "medium", "low"].indexOf(i.priority)), "sorted by priority");
});

test("title rewrites aim at a target keyword the page shows for, before the most-seen search", () => {
  const opts = [{ query: "bottles", impressions: 500, elsewhere: null }, { query: "water bottle manufacturer", impressions: 3, elsewhere: null }, { query: "gable top carton", impressions: 50, elsewhere: "https://shop.in/cartons" }];
  const level = (q) => targetLevel(q, T);
  assert.equal(pickTarget(opts, () => false, level), "water bottle manufacturer");
  assert.equal(pickTarget(opts), "bottles");
  assert.equal(pickTarget([opts[2]], () => false, level), null, "never a search another page owns");
});

test("internal links: target pages get links first, even near the top or with few impressions", () => {
  const rows = [
    { query: "steel water bottles", page: "https://shop.in/steel", impressions: 900, clicks: 9, position: 9 },
    { query: "water bottle manufacturer", page: "https://shop.in/bottles", impressions: 5, clicks: 0, position: 2.5 },
  ];
  assert.equal(linkTargets(rows, "Shop").length, 1);
  const t = linkTargets(rows, "Shop", 25, (q) => targetLevel(q, T));
  assert.equal(t[0].page, "https://shop.in/bottles"); assert.equal(t[0].anchors[0], "water bottle manufacturer");
});

test("report rows: weighted position per period, main first", async () => {
  const { periodPosition, targetReportRows } = await import("../lib/target-keywords-math.ts");
  const pts = [{ date: "2026-11-02", position: 10, impressions: 30 }, { date: "2026-11-03", position: 4, impressions: 10 }, { date: "2026-12-02", position: 3, impressions: 20 }, { date: "2026-12-03", position: 5, impressions: 20 }];
  assert.equal(periodPosition(pts, "2026-11-01", "2026-11-30"), 8.5);
  assert.equal(periodPosition(pts, "2026-12-01", "2026-12-31"), 4);
  assert.equal(periodPosition(pts, "2026-10-01", "2026-10-31"), null);
  const rows = targetReportRows([{ keyword: "b", main: false, points: pts }, { keyword: "a", main: true, points: [] }], { start: "2026-12-01", end: "2026-12-31" }, { start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual(rows.map((r) => [r.keyword, r.position, r.prevPosition, r.change]), [["a", null, null, null], ["b", 4, 8.5, 4.5]]);
});

test("labels: the keyword itself vs a longer variant", async () => {
  const { targetTag } = await import("../lib/target-keywords-math.ts");
  const t = [{ keyword: "water in carton", main: true }, { keyword: "custom water bottles", main: false }];
  assert.deepEqual(targetTag("Water in Carton", t), { level: "main", keyword: "water in carton", variant: false });
  assert.deepEqual(targetTag("carton water", t)?.variant, false);
  assert.deepEqual(targetTag("carton water for events", t), { level: "main", keyword: "water in carton", variant: true });
  assert.equal(targetTag("sunrise botanicals", t), null);
});

test("target status: recent live check wins, else Search Console week, else unchecked", async () => {
  const { targetStatus } = await import("../lib/target-keywords-math.ts");
  const gsc = [{ date: "2026-12-01", position: 9, impressions: 10 }, { date: "2026-12-09", position: 6, impressions: 30 }, { date: "2026-12-10", position: 4, impressions: 10 }];
  assert.deepEqual(targetStatus([{ date: "2026-12-12", position: 3 }], gsc, "2026-12-13"), { position: 3, impressions: 40, checked: true });
  assert.deepEqual(targetStatus([{ date: "2026-12-12", position: null }], gsc, "2026-12-13"), { position: null, impressions: 40, checked: true });
  assert.deepEqual(targetStatus([{ date: "2026-11-20", position: 2 }], gsc, "2026-12-13"), { position: 5.5, impressions: 40, checked: true });
  assert.deepEqual(targetStatus([], [], "2026-12-13"), { position: null, impressions: 0, checked: false });
});

test("queue: a target with no data says so instead of 'isn't ranking'", () => {
  const items = buildQueue({ clientId: "c", pages: [], issues: [], ideas: [], busy: [], notIndexed: 0, articlesThisWeek: 1, searchConsole: true, targets: [{ keyword: "new kw", main: true, page: null, position: null, checked: false }, { keyword: "gone kw", main: false, page: null, position: null, checked: true }] });
  const titles = items.filter((i) => i.kind === "target").map((i) => i.title);
  assert.ok(titles.includes("Priority keyword “new kw” has no position yet"), titles.join(" | "));
  assert.ok(titles.includes("Tracked keyword “gone kw” isn't ranking"), titles.join(" | "));
});
