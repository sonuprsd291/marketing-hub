import test from "node:test";
import assert from "node:assert/strict";
import { refreshWhy, worthRefreshing, whyShort, whyAdvice, textEdits, sortTexts, askedFor, askedWhere, pageAnchor, nothingToRefresh, hasText, canSend } from "../lib/refresh-list-rules.ts";
import { isFinished } from "../lib/idea-queue-rules.ts";
import { refreshSuggestions } from "../lib/refresh-rules.ts";

const flags = { decl: false, siteWide: false, ctrFix: false, striking: false, quick: false };

test("a page is listed for its main reason, and only when new text can help", () => {
  assert.equal(refreshWhy({ ...flags, decl: true, striking: true }), "fell", "its own fall comes first");
  assert.equal(refreshWhy({ ...flags, decl: true, siteWide: true }), "site");
  assert.equal(refreshWhy({ ...flags, decl: true, siteWide: true, striking: true }), "push", "the site fell, but the page can still move up");
  assert.equal(refreshWhy({ ...flags, quick: true, ctrFix: true }), "top");
  assert.equal(refreshWhy({ ...flags, ctrFix: true }), "ctr");
  assert.deepEqual(["fell", "push", "top", "ctr", "site"].filter((why) => worthRefreshing({ why })), ["fell", "push", "top"]);
  for (const why of ["fell", "push", "top", "ctr", "site"]) assert.ok(whyAdvice[why]);
});

test("the closed box says why in a few words, with thousands written out", () => {
  const n = { clicks: 1200, prevClicks: 2400, position: 12 };
  assert.equal(whyShort({ ...n, why: "fell" }), "Down from 2,400 to 1,200 clicks");
  assert.equal(whyShort({ ...n, why: "push" }), "Position 12.0, could move onto page one");
  assert.equal(whyShort({ ...n, why: "top", position: 4.4 }), "Position 4.4, just below the top three");
});

test("only what a new text can do is offered as an edit", () => {
  const all = refreshSuggestions({ page: "https://a.example/shelves/", queries: [{ query: "oak shelves", clicks: 3, impressions: 1450, position: 12, ctr: 0.2 }], ctrFix: true, decl: true, siteWide: false, striking: true });
  const edits = textEdits(all);
  assert.ok(all.some((s) => /new Google title/.test(s)) && all.some((s) => /internal links to this page/.test(s)), "the full list still holds them for the other tools");
  assert.ok(!edits.some((s) => /Google title|internal links/.test(s)));
  assert.ok(edits.some((s) => s.includes("“oak shelves”") && s.includes("shown 1,450 times")), "plain words, thousands written out");
  assert.ok(edits.some((s) => /outdated/.test(s)));
  const nothing = refreshSuggestions({ page: "https://a.example/x/", queries: [], ctrFix: false, decl: false, striking: false });
  assert.deepEqual(textEdits(nothing), [], "“review the page” is not an edit anybody can tick");
});

const at = (d) => new Date(`2026-12-${d}T10:00:00Z`);
const row = (id, x = {}) => ({ id, type: "refresh", title: `Title ${id}`, brief: null, status: "new", createdAt: at("10"), data: {}, ...x });
/** As “Refresh this article” in New articles saves it. */
const note = (id, page, more = {}) => row(id, { data: { kind: "refresh", page, source: "published-article-review" }, ...more });
const text = (page, more = {}) => ({ sourceUrl: page, article: "A whole new text about this page. ".repeat(20), ...more });

test("saved texts are sorted by what a person does with them", () => {
  const rows = [
    row("read", { data: text("https://a.example/one/") }),
    row("halfway", { createdAt: at("20"), data: { page: "https://a.example/two/", article: "Only a start." } }),
    note("note", "https://a.example/three/", { brief: "Refresh this existing published article, preserving its search intent and URL. Proposed improvements: Add prices.\n\nExisting published content: old words" }),
    row("idea-open", { type: "seo_opportunity", data: { page: "https://a.example/four/", tool: "refresh", ruleId: "r" } }),
    row("idea-approved", { type: "seo_opportunity", status: "approved", data: { page: "https://a.example/five/", tool: "refresh", ruleId: "r" } }),
    row("sent", { status: "approved", data: text("https://a.example/six/", { changeId: "c1", sentToApprovalsAt: "2026-12-12T10:00:00Z" }) }),
    row("done", { status: "done", data: { page: "https://a.example/seven/", doneAt: "2026-12-28T10:00:00Z" } }),
    row("gone", { status: "dismissed", data: text("https://a.example/eight/") }),
    row("idea-gone", { type: "seo_opportunity", status: "dismissed", data: { page: "https://a.example/nine/", tool: "refresh", ruleId: "r" } }),
  ], s = sortTexts(rows), ids = (l) => l.map((i) => i.id);
  assert.deepEqual(ids(s.read), ["read", "halfway"], "a finished text comes before one that can't be sent yet");
  assert.deepEqual(ids(s.asked), ["note", "idea-approved"], "an idea nobody approved belongs to Search ideas");
  assert.deepEqual(ids(s.sent), ["done", "sent"], "newest event first, not the day it was begun");
  assert.deepEqual(ids(s.dismissed), ["gone"]);
  assert.equal(hasText(rows[1]), true); assert.equal(canSend(rows[1]), false);
  assert.equal(askedFor(rows[2]), "Add prices.", "without the copy of the page");
  assert.equal(askedWhere(rows[2]), "Noted in New articles"); assert.equal(askedWhere(rows[4]), "Approved in Search ideas");
});

test("a request is answered by a newer text for the same page, whatever its address looks like", () => {
  const ask = note("ask", "https://www.a.example/one"), newer = (x) => row("new", { createdAt: at("15"), data: text("https://a.example/one/"), ...x });
  assert.equal(sortTexts([ask, newer({})]).asked.length, 0);
  assert.equal(sortTexts([ask, newer({ status: "dismissed" })]).asked.length, 1, "a dismissed text answers nothing");
  assert.equal(sortTexts([ask, newer({ createdAt: at("05") })]).asked.length, 1, "nor does one from before the request");
});

test("finished or sent work is recognised, so “Delete all” leaves it alone", () => {
  for (const data of [{ changeId: "c" }, { sentTo: { url: "u" } }, { doneAt: "x" }, { outcome: {} }, { outcome28: {} }, { applied: {} }]) assert.equal(isFinished({ status: "approved", data }), true, JSON.stringify(data));
  assert.equal(isFinished({ status: "done", data: {} }), true);
  assert.equal(isFinished({ status: "new", data: { article: "words" } }), false);
});

test("an empty list says which of four reasons it has", () => {
  const x = { titles: 0, wide: 0, waiting: 0 };
  assert.match(nothingToRefresh({ ...x, noData: true }).title, /no pages for these dates/);
  assert.match(nothingToRefresh({ ...x, judged: 0 }).title, /Too little data/);
  assert.match(nothingToRefresh({ ...x, judged: 7, dismissed: 1 }).text, /7 pages have enough data to judge\. 1 page was dismissed\./);
  assert.match(nothingToRefresh({ ...x, judged: 7, wide: 3 }).text, /whole site lost clicks/);
  assert.match(nothingToRefresh({ ...x, judged: 7, resting: 1, waiting: 2 }).text, /2 pages have a new text on its way\. 1 page changed in the last four weeks/);
});

test("a page's box keeps one address, with and without the last slash", () => {
  assert.equal(pageAnchor("https://a.example/Garden-Design/"), pageAnchor("https://a.example/garden-design"));
  assert.equal(pageAnchor("https://a.example/"), "page-home");
  assert.notEqual(pageAnchor("https://a.example/p?id=1"), pageAnchor("https://a.example/p?id=2"));
});
