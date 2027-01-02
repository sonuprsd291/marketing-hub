import test from "node:test";
import assert from "node:assert/strict";
import { SEO_STAGES, seoLocation, stageTools, toolHref, seoNextStep, seoStage, SEARCH_GROUPS, searchGroupOf, searchGroup, groupTools } from "../lib/seo-workflow.ts";
import { CHANNELS, menuItems, itemHref, menuLabel, activeMenuHref } from "../lib/channel-navigation.ts";

const top = { title: "Fix broken links (4 pages)", why: "High priority.", href: "/seo/queue", action: "Open the to-do list" };
const ok = { searchConsole: true, scanned: true, toApprove: 0, top: null };

test("SEO is four steps in the order the work is done", () => {
  assert.deepEqual(SEO_STAGES.map((s) => s.label), ["Check", "To do", "Approve", "Results"]);
  for (const s of SEO_STAGES) assert.ok(s.tools.length > 0 && s.text.length > 20, s.key);
  assert.equal(seoStage("work").tools[0].slug, "queue", "the to-do list is the main page of step 2");
  assert.ok(seoStage("work").tools.slice(1).every((t) => t.tool), "everything else in step 2 is a tool");
});

test("every SEO page belongs to exactly one step", () => {
  const seen = new Map();
  for (const s of SEO_STAGES) for (const t of s.tools) for (const slug of [t.slug, ...(t.also ?? [])]) { assert.ok(!seen.has(slug), `${slug} in ${seen.get(slug)} and ${s.key}`); seen.set(slug, s.key); }
  const cases = { "/seo/performance": "check", "/seo/rankings": "check", "/seo/insights": "check", "/seo/keywords": "check", "/seo/competitors": "check", "/seo/indexing": "check", "/seo/queue": "work", "/seo/technical": "work", "/seo/missing-images": "work", "/seo/ctr-rewriter": "work", "/seo/content-refresh": "work", "/seo/page-improve": "work", "/seo/internal-links": "work", "/seo/products": "work", "/seo/opportunities": "work", "/seo/content": "work", "/seo/article-drafting": "work", "/seo/changes": "results" };
  for (const [path, stage] of Object.entries(cases)) assert.equal(seoLocation(path)?.stage, stage, path);
  assert.equal(seoLocation("/seo/page-improve").tool, "queue");
  assert.equal(seoLocation("/inbox", "website")?.stage, "approve");
  for (const p of ["/seo", "/seo/reports", "/inbox", "/ads/google"]) assert.equal(seoLocation(p, p === "/inbox" ? "reports" : null), null, p);
});

test("the Search menu groups pages by what you work on, and each group opens its first page", () => {
  const seo = CHANNELS.find((c) => c.key === "seo");
  const menu = menuItems(seo);
  assert.deepEqual(menu.map(menuLabel), ["Overview", ...SEARCH_GROUPS.map((g) => g.label)]);
  assert.deepEqual(menu.slice(1).map((i) => itemHref(seo.root, i)), SEARCH_GROUPS.map((g) => toolHref(g.tools[0])));
  for (const [i, g] of SEARCH_GROUPS.entries()) for (const t of g.tools) if (!t.href) assert.equal(activeMenuHref(seo.root, seo.items, `/seo/${t.slug}`), `/seo/${menu[i + 1].slug}`, t.slug);
});

test("every Search page belongs to exactly one group: To do or one of the four phases", () => {
  assert.deepEqual(SEARCH_GROUPS.map((g) => g.label), ["To do", "Keywords", "Site setup", "Pages", "Go live"]);
  const cases = { "/seo/services": "keywords", "/seo/sheet": "keywords", "/seo/review": "keywords", "/seo/rankings": "keywords", "/seo/keywords": "keywords", "/seo/insights": "keywords", "/seo/search-data": "keywords", "/seo/competitors": "keywords",
    "/seo/site-check": "site", "/seo/technical": "site", "/seo/ai-search": "site",
    "/seo/briefs": "pages", "/seo/facts": "todo", "/seo/off-page": "todo", "/seo/queue": "todo", "/seo/page-improve": "todo", "/seo/pages": "pages", "/seo/content-refresh": "pages", "/seo/internal-links": "pages", "/seo/missing-images": "site", "/seo/products": "pages", "/seo/content": "pages", "/seo/article-drafting": "pages", "/seo/ctr-rewriter": "pages", "/seo/schema": "pages",
    "/seo/indexing": "live", "/seo/performance": "live", "/seo/changes": "live", "/seo/reports": "live" };
  for (const [path, group] of Object.entries(cases)) assert.equal(searchGroupOf(path)?.group, group, path);
  assert.equal(searchGroupOf("/seo"), null, "the overview belongs to no group");
  assert.equal(searchGroupOf("/seo/steps"), null, "all steps sits with the overview");
  assert.equal(searchGroupOf("/seo/opportunities"), null, "ideas live in Ideas");
  assert.equal(searchGroupOf("/inbox"), null, "approvals belong to Approvals");
  const all = SEARCH_GROUPS.flatMap((g) => g.tools.map((t) => t.slug));
  assert.equal(new Set(all).size, all.length, "no page in two groups");
  assert.equal(searchGroup("todo").tools.find((t) => t.slug === "approvals").href, "/inbox?tab=website", "To do links to what is waiting for approval");
});

test("product pages appear under Pages only for online stores", () => {
  const pages = searchGroup("pages");
  assert.ok(!groupTools(pages, "wordpress").some((t) => t.slug === "products"));
  assert.ok(groupTools(pages, "shopify").some((t) => t.slug === "products"));
  assert.ok(groupTools(pages, null, false).some((t) => t.slug === "products"));
});

test("product pages only for online stores", () => {
  const work = seoStage("work");
  assert.ok(!stageTools(work, "wordpress").some((t) => t.slug === "products"));
  assert.ok(stageTools(work, "shopify").some((t) => t.slug === "products"));
  assert.ok(stageTools(work, "woocommerce").some((t) => t.slug === "products"));
  assert.ok(stageTools(work, null, false).some((t) => t.slug === "products"));
});

test("next step: setup, then approvals, then a first scan, then the top of the to-do list", () => {
  assert.equal(seoNextStep({ ...ok, searchConsole: false, toApprove: 3 }, "/clients/x/edit#channels").href, "/clients/x/edit#channels");
  assert.equal(seoNextStep({ ...ok, toApprove: 1, scanned: false }, "").stage, "approve");
  assert.equal(seoNextStep({ ...ok, toApprove: 1 }, "").title, "Approve 1 website change");
  assert.equal(seoNextStep({ ...ok, toApprove: 2, top }, "").title, "Approve 2 website changes");
  assert.equal(seoNextStep({ ...ok, scanned: false, top }, "").title, "Scan the website for problems");
  const n = seoNextStep({ ...ok, top }, "");
  assert.deepEqual([n.stage, n.title, n.href, n.action], ["work", top.title, top.href, top.action]);
  assert.equal(seoNextStep(ok, "").stage, "results");
});

test("every SEO page is in the menu, so the overview needs no menu of its own", () => {
  const menu = new Set(SEARCH_GROUPS.flatMap((g) => g.tools.map(toolHref)));
  for (const s of SEO_STAGES) for (const t of s.tools) assert.ok(menu.has(toolHref(t)), t.slug);
});
