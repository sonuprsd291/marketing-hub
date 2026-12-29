import test from "node:test";
import assert from "node:assert/strict";
import { pageKeywordLookup, mainKeywordLabel, targetChoices } from "../lib/page-keyword-rules.ts";
import { buildQueue } from "../lib/seo-queue-rules.ts";
import { removedOnPurpose } from "../lib/planned-removals-rules.ts";
import { changedGroups } from "../lib/page-change-rules.ts";
import { backToReview, canGoBack, staleReason } from "../lib/idea-queue-rules.ts";

const S = "https://site.example";
const opt = (query, impressions, elsewhere = null) => ({ query, impressions, clicks: 1, position: 8, elsewhere: elsewhere && { page: S + elsewhere, position: 2 } });

test("one main keyword per page: approved wins, else suggested, else a priority keyword the review gave to no page", () => {
  const of = pageKeywordLookup([{ url: S + "/a/", keyword: "blue mugs", approved: false }, { url: "https://www.site.example/a", keyword: "red mugs" }, { url: S + "/b", keyword: "tea cups", approved: false }], [{ keyword: "tea cups", main: true, page: S + "/c" }, { keyword: "plates", main: true, page: S + "/d" }, { keyword: "bowls", main: false, page: S + "/e" }]);
  assert.deepEqual(of(S + "/a"), { keyword: "red mugs", approved: true });
  assert.equal(mainKeywordLabel(of(S + "/b")), "Suggested main keyword");
  assert.equal(of(S + "/c"), null, "belongs to /b"); assert.deepEqual(of(S + "/d"), { keyword: "plates", approved: false }); assert.equal(of(S + "/e"), null); assert.equal(of(null), null);
});
test("the to-do list never shows two main keywords for one page", () => {
  const q = buildQueue({ clientId: "c", pages: [{ page: S + "/", clicks: 10, impressions: 2000, ctr: 0.2, position: 6, prevClicks: 10 }], issues: [], ideas: [], busy: [], notIndexed: 0, articlesThisWeek: 1, searchConsole: true,
    targets: [{ keyword: "blue mugs", main: true, page: S + "/", position: 9, checked: true }], mainKeywords: [{ url: S + "/", keyword: "my shop", approved: false }] });
  assert.ok(q.length);
  for (const i of q.filter((x) => x.page)) { assert.equal(i.mainKeyword, null); assert.equal(i.suggestedKeyword, "my shop"); }
  assert.doesNotMatch(JSON.stringify(q), /Main keyword “blue mugs/);
});
test("the title form starts with the page's own keyword, also with no impressions", () => {
  const r = targetChoices([opt("my shop", 900), opt("mugs", 100)], { keyword: "blue mugs", approved: true });
  assert.equal(r.start, 0); assert.equal(r.options[0].query, "blue mugs"); assert.equal(r.options[0].own, "main"); assert.equal(r.options.length, 3);
});
test("never starts with a search of another page, a ruled-out one or a brand search", () => {
  const no = (q) => (q === "home word" ? "It belongs to /." : null), brand = (q) => q === "my shop";
  const r = targetChoices([opt("home word", 900), opt("my shop", 500), opt("mugs", 100, "/b"), opt("cups", 20)], null, no, brand);
  assert.equal(r.options[r.start].query, "cups"); assert.equal(r.options.at(-1).query, "home word"); assert.ok(r.options.at(-1).blocked);
  assert.equal(targetChoices([opt("home word", 9)], null, no).start, -1);
  assert.equal(targetChoices([], null).start, -1);
  assert.equal(targetChoices([opt("cups", 9)], { keyword: "home word", approved: false }, no).options[0].query, "cups", "a ruled-out suggestion is not offered");
});
test("410 and pages removed on purpose are nobody's fix; a plain 404 still is", () => {
  const planned = (u) => u.endsWith("/old");
  assert.ok(removedOnPurpose({ url: S + "/x", detail: { status: 410 } }, planned)); assert.ok(removedOnPurpose({ url: S + "/x", detail: { httpCode: 410 } }, planned));
  assert.ok(removedOnPurpose({ url: S + "/old", detail: { status: 404 } }, planned)); assert.ok(!removedOnPurpose({ url: S + "/x", detail: { status: 404 } }, planned)); assert.ok(!removedOnPurpose({ url: S + "/x" }, planned));
});
test("changed pages group by day and by page type, and no page is lost", () => {
  const rows = [["/", "2026-05-02"], ["/products/a", "2026-05-01"], ["/products/b", "2026-05-02"], ["/blog/c", "2026-05-02"]].map(([p, on]) => ({ url: S + p, on }));
  assert.deepEqual(changedGroups(rows, "date").map((g) => [g.key, g.rows.length]), [["2026-05-02", 3], ["2026-05-01", 1]]);
  const t = changedGroups(rows, "type"); assert.equal(t[0].type, "Product pages"); assert.equal(t.flatMap((g) => g.rows).length, 4);
});
test("only an approved idea nobody built on goes back to review, and it gets its days again", () => {
  const idea = (o = {}, status = "approved") => ({ type: "channel_opportunity", status, data: { channel: "seo", ...o } });
  assert.ok(canGoBack(idea())); assert.ok(!canGoBack(idea({}, "done"))); assert.ok(!canGoBack(idea({ changeId: "x" }))); assert.ok(!canGoBack(idea({ sentTo: {} }))); assert.ok(!canGoBack(idea({ channel: "social" }))); assert.ok(!canGoBack({ ...idea(), type: "channel_task" }));
  const now = new Date("2026-05-01T00:00:00Z"), i = { ...idea(backToReview("why", now), "new"), createdAt: new Date("2026-01-01") };
  assert.equal(staleReason(i, new Date("2026-05-10")), null);
});
