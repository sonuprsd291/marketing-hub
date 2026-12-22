import test from "node:test";
import assert from "node:assert/strict";
import { SEO_PAGE } from "../lib/seo-pages.ts";
import { CHANNELS } from "../lib/channel-navigation.ts";
import { SEARCH_GROUPS, groupRows, searchGroupOf, stepLink } from "../lib/seo-workflow.ts";
import { SOP_STEPS } from "../lib/seo-sop-steps.ts";
import { DEFAULT_SORT, nextSort, parseSort, sortParam, sortSheet } from "../lib/seo-sheet-rules.ts";
import { findScore, nextForKeyword } from "../lib/seo-find-rules.ts";

test("one name per page: no name is used for two pages, and the menu uses the same names", () => {
  // The article editor is the same tool as "New articles", so it shares the name.
  const names = Object.entries(SEO_PAGE).filter(([slug]) => slug !== "article-drafting").map(([, name]) => name);
  assert.equal(new Set(names).size, names.length);
  const items = CHANNELS.find((c) => c.key === "seo").items.filter((i) => i.slug);
  for (const i of items) assert.equal(i.label, SEO_PAGE[i.slug], i.slug);
  for (const g of SEARCH_GROUPS) for (const t of g.tools) if (SEO_PAGE[t.slug]) assert.equal(t.label, SEO_PAGE[t.slug], t.slug);
  assert.equal(SEO_PAGE.services, "Keyword research");
  assert.equal(SEO_PAGE.keywords, "Keyword ideas");
});

test("the step row shows a phase's numbered steps; its other pages sit under More, never in both", () => {
  const all = SEARCH_GROUPS.flatMap((g) => groupRows(g, "wordpress").steps);
  assert.deepEqual(all.map((s) => s.n), SOP_STEPS.map((s) => s.n), "1 to 12 across the four phases");
  for (const g of SEARCH_GROUPS) {
    const { steps, more } = groupRows(g, "wordpress"), own = steps.map((s) => s.href.split("?")[0]);
    for (const t of more) assert.ok(!own.includes(`/seo/${t.slug}`), t.slug);
    for (const s of steps) assert.equal(searchGroupOf(s.href.split("?")[0])?.group, g.key, `${s.key} opens inside its own phase`);
  }
  assert.equal(stepLink(SOP_STEPS.find((s) => s.key === "filter")), "/seo/sheet");
});

const row = (keyword, searches, x = {}) => ({ keyword, searches, volumeKnown: searches !== null, impressions: 0, position: null, verdict: "pending", priority: null, page: "", ...x });
const order = (rows, sort) => sortSheet(rows, sort).map((r) => r.keyword);
test("the keyword sheet starts with the highest volume; unknown volumes come last", () => {
  const rows = [row("a", 10), row("b", null, { impressions: 5 }), row("c", 900), row("d", 0), row("e", null, { impressions: 50 })];
  assert.deepEqual(order(rows, DEFAULT_SORT), ["c", "a", "d", "e", "b"]);
  assert.deepEqual(order(rows, { key: "volume", dir: "asc" }), ["d", "a", "c", "e", "b"], "unknown stays last the other way round");
  assert.deepEqual(rows.map((r) => r.keyword), ["a", "b", "c", "d", "e"], "the list itself is not changed");
});
test("every column sorts, empty cells last", () => {
  const rows = [row("x", 5, { position: 12, verdict: "exclude", priority: "low" }), row("y", 5, { verdict: "keep", page: "Zebra" }), row("z", 5, { position: 3, page: "Apple", priority: "high" })];
  assert.deepEqual(order(rows, parseSort("position")), ["z", "x", "y"]);
  assert.deepEqual(order(rows, parseSort("position-desc")), ["x", "z", "y"]);
  assert.deepEqual(order(rows, parseSort("page")), ["z", "y", "x"]);
  assert.deepEqual(order(rows, parseSort("verdict")), ["z", "y", "x"], "still to decide first");
  assert.deepEqual(order(rows, parseSort("priority")), ["z", "x", "y"]);
  assert.deepEqual(order(rows, parseSort("keyword-desc")), ["z", "y", "x"]);
});
test("clicking a heading sorts by it, clicking again turns it round; unknown addresses fall back", () => {
  assert.equal(sortParam(nextSort(DEFAULT_SORT, "position")), "position-asc");
  assert.equal(sortParam(nextSort(parseSort("position-asc"), "position")), "position-desc");
  assert.deepEqual(parseSort("toString-asc"), DEFAULT_SORT);
  assert.deepEqual(parseSort(undefined), DEFAULT_SORT);
});

const facts = { inSheet: true, verdict: "keep", reason: null, googleDue: false, suggestion: null, page: { id: "p1", url: "https://a.example/cups", hasBrief: true, live: true, indexed: true }, frozenUntil: null, waiting: 0, todo: null };
const next = (x) => nextForKeyword("paper cups", { ...facts, ...x }, (d) => `on ${d}`);
test("the next action: one per keyword, and never work on a frozen page", () => {
  assert.equal(next({}).tone, "none");
  assert.match(next({ inSheet: false }).text, /not in the keyword sheet/);
  assert.equal(next({ verdict: "exclude", reason: "Not offered" }).text, "Nothing to do. Excluded: Not offered.");
  assert.equal(next({ verdict: "pending", googleDue: true }).href, "/seo/sheet?view=check&q=paper+cups");
  assert.match(next({ verdict: "pending", suggestion: "Keep, High" }).text, /Keep, High/);
  assert.equal(next({ page: null }).label, "Choose a page");
  const frozen = next({ frozenUntil: "2027-01-12", waiting: 2, todo: { title: "Rewrite the title" } });
  assert.equal(frozen.tone, "wait"); assert.match(frozen.text, /until on 2027-01-12/); assert.equal(frozen.href, undefined, "no button on a frozen page");
  assert.match(next({ waiting: 1, todo: { title: "x" } }).text, /1 drafted change for this page waits for approval/);
  assert.equal(next({ todo: { title: "Rewrite the title" } }).text, "Rewrite the title.");
  assert.equal(next({ page: { ...facts.page, hasBrief: false } }).label, "Write the brief");
  assert.equal(next({ page: { ...facts.page, url: null } }).label, "Open the brief");
  assert.equal(next({ page: { ...facts.page, indexed: false } }).href, "/seo/indexing");
  assert.equal(next({ page: { ...facts.page, indexed: null } }).tone, "none", "not checked yet is not a problem");
});
test("search finds the exact keyword first, then partial words, then the page address", () => {
  assert.equal(findScore("Paper  Cups", "paper cups", null), 5);
  assert.equal(findScore("paper", "paper cups", null), 4);
  assert.equal(findScore("cups", "paper cups", null), 3);
  assert.equal(findScore("cups paper", "paper cups", null), 2);
  assert.equal(findScore("https://www.a.example/cups/", "mugs", "https://a.example/cups"), 1);
  assert.equal(findScore("lids", "paper cups", "https://a.example/cups"), 0);
  assert.equal(findScore(" ", "paper cups", null), 0);
});
