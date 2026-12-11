import test from "node:test";
import assert from "node:assert/strict";
import { SEO_STAGES, seoLocation, stageTools, toolHref, seoNextStep, seoStage } from "../lib/seo-workflow.ts";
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
  const cases = { "/seo/performance": "check", "/seo/rankings": "check", "/seo/insights": "check", "/seo/keywords": "check", "/seo/competitors": "check", "/seo/indexing": "check", "/seo/queue": "work", "/seo/technical": "work", "/seo/missing-images": "work", "/seo/ctr-rewriter": "work", "/seo/content-refresh": "work", "/seo/page-improve": "work", "/seo/internal-links": "work", "/seo/products": "work", "/seo/opportunities": "work", "/seo/content": "work", "/seo/article-drafting": "work", "/seo/gmb": "work", "/seo/changes": "results" };
  for (const [path, stage] of Object.entries(cases)) assert.equal(seoLocation(path)?.stage, stage, path);
  assert.equal(seoLocation("/seo/page-improve").tool, "queue");
  assert.equal(seoLocation("/inbox", "website")?.stage, "approve");
  for (const p of ["/seo", "/seo/reports", "/inbox", "/ads/google"]) assert.equal(seoLocation(p, p === "/inbox" ? "reports" : null), null, p);
});

test("the menu is the workflow, and each step opens its first page", () => {
  const seo = CHANNELS.find((c) => c.key === "seo");
  const menu = menuItems(seo);
  assert.deepEqual(menu.map(menuLabel), ["Overview", "1. Check", "2. To do", "3. Approve", "4. Results"]);
  assert.deepEqual(menu.slice(1).map((i) => itemHref(seo.root, i)), SEO_STAGES.map((s) => toolHref(s.tools[0])));
  assert.equal(itemHref(seo.root, menu[3]), "/inbox?tab=website");
  for (const [i, s] of SEO_STAGES.entries()) for (const t of s.tools) if (!t.href) assert.equal(activeMenuHref(seo.root, seo.items, `/seo/${t.slug}`), `/seo/${menu[i + 1].slug}`, t.slug);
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
