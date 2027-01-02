import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { SEO_PAGE } from "../lib/seo-pages.ts";
import { CHANNELS } from "../lib/channel-navigation.ts";
import { SEARCH_GROUPS, groupRow, toolSteps } from "../lib/seo-workflow.ts";
import { PHASES, SOP_STEPS } from "../lib/seo-sop-steps.ts";
import { findScore, nextForKeyword } from "../lib/seo-find-rules.ts";

test("one name per page: no name is used for two pages, and the menu uses the same names", () => {
  // The article editor is the same tool as "New articles", so it shares the name.
  const names = Object.entries(SEO_PAGE).filter(([slug]) => slug !== "article-drafting").map(([, name]) => name);
  assert.equal(new Set(names).size, names.length);
  const items = CHANNELS.find((c) => c.key === "seo").items.filter((i) => i.slug);
  for (const i of items) assert.equal(i.label, SEO_PAGE[i.slug], i.slug);
  for (const g of SEARCH_GROUPS) for (const t of g.tools) if (SEO_PAGE[t.slug]) assert.equal(t.label, SEO_PAGE[t.slug], t.slug);
  assert.equal(SEO_PAGE.services, "Keyword research");
});
test("names that pages had before are gone from every screen, e-mail and connector text", () => {
  const files = ["app", "components", "lib"].flatMap((dir) => readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`));
  assert.ok(files.length > 300);
  const old = /Open Inbox|CTR rewrites?\b|SEO report\b|Keyword ideas\b|"Technical SEO"|close to page one/, comment = /^\s*(?:\/\/|\/?\*)/;
  const left = files.flatMap((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").split("\n").filter((line) => !comment.test(line) && old.test(line)).map((line) => `${f}: ${line.match(old)[0]}`));
  assert.deepEqual(left, []);
  assert.equal(SEARCH_GROUPS.flatMap((g) => g.tools).find((t) => t.slug === "approvals").label, "Approvals");
});

const row = (o) => SEARCH_GROUPS.flatMap((g) => groupRow(g, o).map((t) => t.slug));
test("no SEO tool is hidden: each one is in the menu, or on this short list with a reason", () => {
  const notInMenu = {
    steps: "opened from the overview", find: "the search box in the bar", opportunities: "in the Ideas area",
    sheet: "part of Keyword research", "page-improve": "opened from a job or a page", "article-drafting": "opened from New articles",
    competitors: "only while DataForSEO is on", products: "only for online stores",
  };
  const site = row({ websiteType: "wordpress" });
  assert.deepEqual(Object.keys(SEO_PAGE).filter((s) => !site.includes(s)).sort(), Object.keys(notInMenu).sort());
  assert.ok(row({ websiteType: "shopify" }).includes("products"));
  assert.ok(row({ liveResults: true }).includes("competitors"));
});
test("a page that is not in the row shows there while it is open", () => {
  const keywords = SEARCH_GROUPS.find((g) => g.key === "keywords");
  assert.ok(groupRow(keywords, { open: "competitors" }).some((t) => t.slug === "competitors"));
});
test("the menu has no numbers in it", () => {
  for (const g of SEARCH_GROUPS) for (const label of [g.label, ...g.tools.map((t) => t.label)]) assert.doesNotMatch(label, /\d/);
  for (const i of CHANNELS.find((c) => c.key === "seo").items) assert.doesNotMatch(i.menu ?? i.label, /\d/);
});
test("every step of the SEO process opens from one page of its own phase, in order", () => {
  const steps = SEARCH_GROUPS.flatMap((g) => g.tools.flatMap(toolSteps));
  assert.deepEqual(steps, SOP_STEPS.map((s) => s.key));
  for (const p of PHASES) for (const k of p.steps) assert.equal(SEARCH_GROUPS.find((g) => g.tools.some((t) => toolSteps(t).includes(k))).key, p.key, k);
});

const facts = { inSheet: true, verdict: "keep", reason: null, googleDue: false, suggestion: null, page: { id: "p1", url: "https://a.example/cups", hasBrief: true, live: true, indexed: true }, frozenUntil: null, waiting: 0, todo: null };
const next = (x) => nextForKeyword("paper cups", { ...facts, ...x }, (d) => `on ${d}`);
test("the next action: one per keyword, and never work on a frozen page", () => {
  assert.equal(next({}).tone, "none");
  assert.match(next({ inSheet: false }).text, /not in keyword research/);
  assert.equal(next({ verdict: "exclude", reason: "Not offered" }).text, "Nothing to do. Excluded: Not offered.");
  assert.equal(next({ verdict: "pending", googleDue: true }).href, "/seo/sheet?q=paper+cups");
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
