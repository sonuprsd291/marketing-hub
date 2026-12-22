import test from "node:test";
import assert from "node:assert/strict";
import { showsFromResults, pageOne, googleCheck } from "../lib/seo-google-check-rules.ts";
import { suggestVerdict } from "../lib/seo-sop-keywords.ts";

const rows = (urls) => urls.map((u, i) => ({ position: i + 1, domain: new URL(u).host, url: u }));
const biz = (n, path = "/") => Array.from({ length: n }, (_, i) => `https://maker${i}.in${path}`);

test("a stored results page becomes one of the sheet's tags", () => {
  assert.equal(showsFromResults(rows(biz(8))), "service");
  assert.equal(showsFromResults(rows(biz(8, "/product/cup"))), "product");
  assert.equal(showsFromResults(rows(["https://dir.indiamart.com/a", "https://www.justdial.com/b", "https://www.tradeindia.com/c", ...biz(2)])), "directory");
  assert.equal(showsFromResults(rows(biz(8, "/blog/cups"))), "article");
  assert.equal(showsFromResults(rows([...biz(2), "https://a.in/blog/x", "https://b.in/blog/y", "https://www.indiamart.com/z"])), "mixed");
  assert.equal(showsFromResults(rows(biz(3))), null, "too few results to judge");
  assert.equal(showsFromResults([]), null);
});

test("already on page one: a live check beats the Search Console average", () => {
  assert.match(pageOne({ position: 6.2, impressions: 120 }), /average 6\.2 in Search Console/);
  assert.equal(pageOne({ position: 6.2, impressions: 12 }), null, "a few views prove nothing");
  assert.equal(pageOne({ position: 14, impressions: 900 }), null);
  const live = (position) => ({ shows: null, showsDate: null, position, positionDate: "2026-12-03" });
  assert.match(pageOne({ position: null, impressions: 0 }, live(4)), /place 4, live check 3 Dec/);
  assert.equal(pageOne({ position: 6.2, impressions: 120 }, live(24)), null);
  assert.equal(pageOne({ position: 6.2, impressions: 120 }, live(null)), null);
});

const ctx = { block: () => null, areas: [], proof: "" };
const facts = (o) => ({ keyword: "paper cups supplier", searches: 50, volumeKnown: true, impressions: 0, serpShows: null, intent: "transactional", ...o });
test("only High and Medium keywords wait for a look at Google", () => {
  assert.equal(suggestVerdict(facts({}), ctx).verdict, "pending");
  assert.equal(suggestVerdict(facts({ intent: "commercial" }), ctx).verdict, "pending");
  const low = { keyword: "how are paper cups made", intent: "informational" };
  assert.deepEqual([suggestVerdict(facts(low), ctx).verdict, suggestVerdict(facts({ ...low, impressions: 40 }), ctx).verdict], ["hold", "keep"], "parked unless the site already shows for it");
  assert.equal(suggestVerdict(facts({ ...low, priority: "high" }), ctx).verdict, "pending", "a person's priority counts");
  assert.equal(suggestVerdict(facts({ priority: "low" }), ctx).verdict, "hold");
});
test("stored results and page one replace the check; a person's tag wins", () => {
  const live = { shows: "directory", date: "3 Dec" };
  const v = suggestVerdict(facts({ live }), ctx);
  assert.equal(v.verdict, "keep"); assert.match(v.why, /directories \(live results, 3 Dec\)/);
  assert.equal(suggestVerdict(facts({ live, serpShows: "different" }), ctx).reason, "different_meaning");
  assert.doesNotMatch(suggestVerdict(facts({ live, serpShows: "service" }), ctx).why, /live results/);
  assert.match(suggestVerdict(facts({ pageOne: "already on page one (place 4, live check 3 Dec)" }), ctx).why, /already on page one/);
});

test("which keywords are due, known or not needed", () => {
  const k = (o) => ({ verdict: "keep", priority: "high", intent: "transactional", searches: 50, serpShows: null, position: null, impressions: 0, ...o });
  assert.equal(googleCheck(k({}), null), "due", "kept without any proof of what Google shows");
  assert.equal(googleCheck(k({ serpShows: "service" }), null), "done");
  assert.equal(googleCheck(k({}), null, { shows: "service", showsDate: "2026-12-03", position: null, positionDate: null }), "done");
  assert.equal(googleCheck(k({ position: 5, impressions: 200 }), null), "done");
  for (const o of [{ priority: "low" }, { priority: "hold" }, { verdict: "exclude" }, { verdict: "hold" }, { searches: 0 }]) assert.equal(googleCheck(k(o), null), "not_needed", JSON.stringify(o));
  assert.equal(googleCheck(k({ verdict: "pending", priority: null }), { verdict: "pending" }), "due");
  assert.equal(googleCheck(k({ verdict: "pending", priority: null }), { verdict: "exclude" }), "not_needed", "ruled out by the profile");
});
