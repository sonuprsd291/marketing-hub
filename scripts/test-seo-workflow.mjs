import test from "node:test";
import assert from "node:assert/strict";
import { SEO_STAGES, seoLocation, stageTools, toolHref, seoNextStep, seoStage } from "../lib/seo-workflow.ts";
import { CHANNELS, menuItems, itemHref, menuLabel, activeMenuHref } from "../lib/channel-navigation.ts";

const ok = { searchConsole: true, scanned: true, toApprove: 0, highIssues: 0, openIssues: 0, suggestions: 0, articlesThisWeek: 1 };

test("SEO is five steps in order", () => {
  assert.deepEqual(SEO_STAGES.map((s) => s.label), ["Check", "Fix", "Create", "Approve", "Results"]);
  for (const s of SEO_STAGES) assert.ok(s.tools.length > 0 && s.text.length > 20, s.key);
});

test("every SEO page belongs to exactly one step", () => {
  const seen = new Map();
  for (const s of SEO_STAGES) for (const t of s.tools) for (const slug of [t.slug, ...(t.also ?? [])]) { assert.ok(!seen.has(slug), `${slug} in ${seen.get(slug)} and ${s.key}`); seen.set(slug, s.key); }
  const cases = { "/seo/performance": "check", "/seo/rankings": "check", "/seo/indexing": "check", "/seo/technical": "fix", "/seo/missing-images": "fix", "/seo/ctr-rewriter": "fix", "/seo/content-refresh": "fix", "/seo/page-improve": "fix", "/seo/internal-links": "fix", "/seo/products": "fix", "/seo/opportunities": "fix", "/seo/content": "create", "/seo/article-drafting": "create", "/seo/gmb": "create", "/seo/changes": "results" };
  for (const [path, stage] of Object.entries(cases)) assert.equal(seoLocation(path)?.stage, stage, path);
  assert.equal(seoLocation("/seo/page-improve").tool, "content-refresh");
  assert.equal(seoLocation("/inbox", "website")?.stage, "approve");
  for (const p of ["/seo", "/seo/reports", "/inbox", "/ads/google"]) assert.equal(seoLocation(p, p === "/inbox" ? "reports" : null), null, p);
});

test("the menu is the workflow, and each step opens its first page", () => {
  const seo = CHANNELS.find((c) => c.key === "seo");
  const menu = menuItems(seo);
  assert.deepEqual(menu.map(menuLabel), ["Overview", "1. Check", "2. Fix", "3. Create", "4. Approve", "5. Results"]);
  assert.deepEqual(menu.slice(1).map((i) => itemHref(seo.root, i)), SEO_STAGES.map((s) => toolHref(s.tools[0])));
  assert.equal(itemHref(seo.root, menu[4]), "/inbox?tab=website");
  // Each step's pages light up that step in the menu.
  for (const [i, s] of SEO_STAGES.entries()) for (const t of s.tools) if (!t.href) assert.equal(activeMenuHref(seo.root, seo.items, `/seo/${t.slug}`), `/seo/${menu[i + 1].slug}`, t.slug);
});

test("product pages only for online stores", () => {
  const fix = seoStage("fix");
  assert.ok(!stageTools(fix, "wordpress").some((t) => t.slug === "products"));
  assert.ok(stageTools(fix, "shopify").some((t) => t.slug === "products"));
  assert.ok(stageTools(fix, "woocommerce").some((t) => t.slug === "products"));
  assert.ok(stageTools(fix, null, false).some((t) => t.slug === "products"));
});

test("next step: setup, then anything waiting on a person, then the work in order", () => {
  assert.equal(seoNextStep({ ...ok, searchConsole: false, toApprove: 3 }, "/clients/x/edit#channels").href, "/clients/x/edit#channels");
  assert.deepEqual(seoNextStep({ ...ok, toApprove: 1, scanned: false }, "").stage, "approve");
  assert.equal(seoNextStep({ ...ok, toApprove: 1 }, "").title, "Approve 1 website change");
  assert.equal(seoNextStep({ ...ok, toApprove: 2 }, "").title, "Approve 2 website changes");
  assert.equal(seoNextStep({ ...ok, scanned: false, highIssues: 4 }, "").title, "Scan the website for problems");
  assert.equal(seoNextStep({ ...ok, highIssues: 4, openIssues: 9, suggestions: 2 }, "").title, "Fix 4 high-priority problems");
  assert.equal(seoNextStep({ ...ok, openIssues: 9, suggestions: 2 }, "").href, "/seo/opportunities");
  assert.equal(seoNextStep({ ...ok, openIssues: 9 }, "").title, "Fix 9 site problems");
  assert.equal(seoNextStep({ ...ok, articlesThisWeek: 0 }, "").stage, "create");
  assert.equal(seoNextStep(ok, "").stage, "results");
});
