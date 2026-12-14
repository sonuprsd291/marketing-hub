import test from "node:test";
import assert from "node:assert/strict";
import { snippetChecks, ctrCheck, pageOrder, rowProblem, pagePath, TITLE, META } from "../lib/page-workbench-rules.ts";

const url = "https://example.com/water-in-carton";
const facts = (o = {}) => ({ status: 200, finalUrl: url, hops: [], type: "text/html", title: "Water in carton boxes | Sunrise", description: "Boxed water in cartons for events, offices and hotels across India. Order 500+ cartons with your logo.", h1: "Water in carton", h1Count: 1, canonical: url, robots: "", noindex: false, words: 800, ms: 300, bytes: 40000, error: "", ...o });
const by = (list, key) => list.find((c) => c.key === key);

test("a healthy page gets OK checks, each with a draft fix", () => {
  const c = snippetChecks(url, facts());
  assert.deepEqual(c.map((x) => [x.key, x.tone]), [["title", "ok"], ["meta", "ok"], ["h1", "ok"], ["canonical", "ok"]]);
  assert.deepEqual(c.map((x) => x.fix), ["title", "meta", "h1", "canonical"]);
});

test("never fetched: no checks; fetch failed or error status: only that", () => {
  assert.deepEqual(snippetChecks(url, null), []);
  assert.deepEqual(snippetChecks(url, facts({ status: 0, error: "timeout" })).map((x) => x.key), ["fetch"]);
  const [gone] = snippetChecks(url, facts({ status: 404 }));
  assert.equal(gone.tone, "bad");
  assert.match(gone.text, /404/);
});

test("title and description lengths are about the snippet being cut off, not ranking", () => {
  const long = by(snippetChecks(url, facts({ title: "x".repeat(TITLE.long + 5) })), "title");
  assert.equal(long.tone, "warn"); assert.match(long.text, /cut off/);
  assert.equal(by(snippetChecks(url, facts({ title: "" })), "title").tone, "bad");
  assert.equal(by(snippetChecks(url, facts({ title: "Water" })), "title").tone, "warn");
  assert.equal(by(snippetChecks(url, facts({ description: "" })), "meta").tone, "warn");
  assert.equal(by(snippetChecks(url, facts({ description: "x".repeat(META.long + 1) })), "meta").tone, "info");
});

test("noindex and a canonical pointing elsewhere are flagged as blocking", () => {
  const n = by(snippetChecks(url, facts({ noindex: true })), "index");
  assert.equal(n.tone, "bad");
  const c = by(snippetChecks(url, facts({ canonical: "https://example.com/other" })), "canonical");
  assert.equal(c.tone, "bad"); assert.match(c.text, /other/);
  assert.equal(by(snippetChecks(url, facts({ canonical: "https://www.example.com/water-in-carton/" })), "canonical").tone, "ok", "www and a trailing slash are the same page");
});

test("a redirect and several H1s are noted", () => {
  const c = snippetChecks(url, facts({ hops: [{ url, status: 301 }], finalUrl: "https://example.com/new" }));
  assert.equal(by(c, "redirect").tone, "warn");
  assert.equal(by(snippetChecks(url, facts({ h1Count: 3 })), "h1").tone, "info");
});

test("click-through is compared with the position's usual rate, only with enough impressions", () => {
  assert.equal(ctrCheck(null), null);
  assert.equal(ctrCheck({ clicks: 1, impressions: 50, position: 3 }), null);
  const low = ctrCheck({ clicks: 8, impressions: 2151, position: 6.6 });
  assert.equal(low.tone, "warn"); assert.match(low.text, /title and description/);
  assert.equal(ctrCheck({ clicks: 300, impressions: 2000, position: 2 }).tone, "ok");
  assert.equal(ctrCheck({ clicks: 1, impressions: 2000, position: 15 }).tone, "info", "past page one, rank first");
});

test("page list: most clicks first; row status names the worst known problem", () => {
  const r = (o) => ({ url: "https://example.com/a", clicks: 0, impressions: 0, position: 0, prevClicks: 0, google: null, verdict: null, issues: 0, waiting: 0, ...o });
  assert.deepEqual([r({ url: "b", clicks: 5 }), r({ url: "a", clicks: 9 }), r({ url: "c", clicks: 5, impressions: 99 })].sort(pageOrder).map((x) => x.url), ["a", "c", "b"]);
  assert.equal(rowProblem(r({ verdict: "broken", google: "indexed" })).text, "Page broken");
  assert.equal(rowProblem(r({ google: "not_indexed", impressions: 0 })).tone, "bad");
  assert.equal(rowProblem(r({ issues: 2, google: "indexed", verdict: "ok" })).text, "2 site problems");
  assert.equal(rowProblem(r({ google: "indexed", verdict: "ok" })), null);
  assert.equal(pagePath("https://example.com/blog/x?a=1"), "/blog/x?a=1");
});
