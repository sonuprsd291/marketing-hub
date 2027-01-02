import test from "node:test";
import assert from "node:assert/strict";
import { snippetChecks, checksLine, usualRate, withHubChanges, pageOrder, rowProblem, pagePath, TITLE, META } from "../lib/page-workbench-rules.ts";
import { coverageWord } from "../lib/page-analysis-rules.ts";

const url = "https://example.com/clay-pots";
const facts = (o = {}) => ({ status: 200, finalUrl: url, hops: [], type: "text/html", title: "Clay pots for balconies | Sunrise", description: "Clay pots for balconies, offices and hotels across India. Order 500 or more pots in your own colour and size.", h1: "Clay pots", h1Count: 1, canonical: url, robots: "", noindex: false, words: 800, ms: 300, bytes: 40000, error: "", ...o });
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
  assert.equal(by(snippetChecks(url, facts({ title: "Pots" })), "title").tone, "warn");
  assert.equal(by(snippetChecks(url, facts({ description: "" })), "meta").tone, "warn");
  assert.equal(by(snippetChecks(url, facts({ description: "x".repeat(META.long + 1) })), "meta").tone, "info");
});

test("noindex and a canonical pointing elsewhere are flagged as blocking", () => {
  const n = by(snippetChecks(url, facts({ noindex: true })), "index");
  assert.equal(n.tone, "bad");
  const c = by(snippetChecks(url, facts({ canonical: "https://example.com/other" })), "canonical");
  assert.equal(c.tone, "bad"); assert.match(c.text, /other/);
  assert.equal(by(snippetChecks(url, facts({ canonical: "https://www.example.com/clay-pots/" })), "canonical").tone, "ok", "www and a trailing slash are the same page");
});

test("a redirect and several H1s are noted", () => {
  const c = snippetChecks(url, facts({ hops: [{ url, status: 301 }], finalUrl: "https://example.com/new" }));
  assert.equal(by(c, "redirect").tone, "warn");
  assert.equal(by(snippetChecks(url, facts({ h1Count: 3 })), "h1").tone, "info");
});

test("the click rate to expect is named only where it means something", () => {
  assert.equal(usualRate({ impressions: 50, position: 3, expected: 11 }), null, "too few views to judge");
  assert.equal(usualRate({ impressions: 2000, position: 15, expected: 1 }), null, "past page one the title matters less");
  assert.equal(usualRate({ impressions: 2151, position: 6.6, expected: 4.26 }), "About 4.3% is usual at this position");
});

test("the closed box names what needs a look, and never calls an unread page fine", () => {
  assert.equal(checksLine([]), "Not checked yet");
  assert.equal(checksLine(snippetChecks(url, facts())), "Nothing wrong found");
  assert.equal(checksLine(snippetChecks(url, facts({ title: "", description: "" }))), "SEO title, Meta description: needs a look");
});

test("what the Hub changed after the last page check is shown, and the old text again after an undo", () => {
  const checked = new Date("2026-12-20T00:00:00Z"), on = (d) => new Date(`2026-12-${d}T00:00:00Z`);
  const ch = (o) => ({ field: "title", before: "Old", after: "New", was: undefined, status: "verified", appliedAt: on(24), rolledBackAt: null, ...o });
  const now = (...c) => withHubChanges(facts({ title: "Old" }), checked, c);
  assert.equal(now(ch()).facts.title, "New"); assert.equal(now(ch()).changed.title.getTime(), on(24).getTime());
  assert.equal(now(ch({ appliedAt: on(18) })).facts.title, "Old", "the page was read after it");
  assert.equal(now(ch({ status: "draft", appliedAt: null })).facts.title, "Old");
  assert.equal(now(ch({ status: "rolled_back", rolledBackAt: on(26), was: "Text on the site" })).facts.title, "Text on the site");
  assert.equal(now(ch({ status: "rolled_back", appliedAt: on(18), rolledBackAt: on(26) })).facts.title, "Old");
  assert.equal(now(ch(), ch({ after: "Newest", appliedAt: on(27) })).facts.title, "Newest", "the newest one counts, in any order");
  const h = withHubChanges(facts({ h1: "", h1Count: 0 }), checked, [ch({ field: "h1", after: "Clay pots" })]);
  assert.equal(by(snippetChecks(url, h.facts), "h1").tone, "ok");
  assert.equal(withHubChanges(null, null, [ch()]).facts, null, "a page nobody read stays unread");
  assert.equal(withHubChanges(facts({ status: 404 }), checked, [ch()]).facts.status, 404);
});

test("a page that is gone can be forwarded, one that is down can't; noindex can be lifted", () => {
  const fix = (o) => snippetChecks(url, facts(o))[0].fix;
  assert.equal(fix({ status: 404 }), "redirect"); assert.equal(fix({ status: 410 }), "redirect"); assert.equal(fix({ status: 503 }), undefined);
  assert.equal(by(snippetChecks(url, facts({ noindex: true })), "index").fix, "noindex");
  assert.equal(by(snippetChecks(url, facts({ hops: [{ url, status: 301 }], finalUrl: `${url}/` })), "redirect").to, undefined, "only the last slash differs");
});

test("how a page answers a search is said in words that are true", () => {
  const q = (o) => coverageWord({ status: "missing", inTitle: false, inH1: false, inBody: false, ...o }).text;
  assert.equal(q({}), "Not on the page"); assert.equal(q({ inTitle: true }), "Only in the title"); assert.equal(q({ inTitle: true, inH1: true }), "Only in the main heading");
  assert.equal(q({ status: "partial", inBody: true }), "Mentioned only"); assert.equal(q({ status: "partial" }), "Only in a heading"); assert.equal(q({ status: "strong" }), "Covered");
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
