import test from "node:test";
import assert from "node:assert/strict";
import { buildQueue, pagePath, gainText, todayList } from "../lib/seo-queue-rules.ts";

const base = { clientId: "c1", pages: [], issues: [], ideas: [], busy: [], notIndexed: 0, articlesThisWeek: 1, searchConsole: true };
const page = (p, o = {}) => ({ page: `https://shop.in${p}`, clicks: 10, impressions: 100, ctr: 10, position: 3, prevClicks: 10, ...o });
const issue = (id, url, o = {}) => ({ id, url: `https://shop.in${url}`, kind: "missing_meta", source: "crawl", severity: "medium", title: "Missing meta description", proposable: true, ...o });

test("pagePath matches the same page whatever the form", () => {
  assert.equal(pagePath("https://a.com/x/"), "/x");
  assert.equal(pagePath("/x"), "/x");
  assert.equal(pagePath("https://a.com"), "/");
  assert.equal(pagePath(null), "");
});

test("site problems: one item per problem type, single issues get a one-click fix", () => {
  const q = buildQueue({ ...base, issues: [issue("i1", "/a"), issue("i2", "/b"), issue("i3", "/c", { kind: "broken_link", source: "crawl", severity: "high", title: "Broken link", proposable: false })] });
  assert.equal(q.length, 2);
  const group = q.find((i) => i.key === "problem:crawl|missing_meta");
  assert.deepEqual(group.action, { type: "fix-group", source: "crawl", kind: "missing_meta" });
  assert.equal(group.actionLabel, "Draft fixes (2)");
  assert.match(group.title, /\(2 pages\)/);
  const broken = q.find((i) => i.key === "problem:crawl|broken_link");
  assert.equal(broken.priority, "high");
  assert.equal(broken.action.type, "link", "problems the AI can't draft open in Site problems");
  const single = buildQueue({ ...base, issues: [issue("i1", "/a")] })[0];
  assert.deepEqual(single.action, { type: "fix-issue", issueId: "i1" });
  assert.equal(single.actionLabel, "Draft the fix");
});

test("ranked by impact: problems on busy pages outrank the same problem on quiet pages", () => {
  const q = buildQueue({ ...base, pages: [page("/busy", { clicks: 500 })], issues: [issue("q", "/quiet", { kind: "a" }), issue("b", "/busy", { kind: "b" })] });
  assert.equal(q[0].issueId, "b");
});

test("weak titles become one item ranked by likely gain, using the matching idea when there is one", () => {
  const weak = page("/w", { impressions: 2000, ctr: 1, position: 3 });
  const [item] = buildQueue({ ...base, pages: [weak] });
  assert.equal(item.kind, "title");
  assert.equal(Math.round(item.gain), 200); // 2000 * (11% - 1%)
  assert.equal(gainText(item), "High priority"); // no invented "more clicks" figure
  assert.equal(item.action.type, "link");
  const withIdea = buildQueue({ ...base, pages: [weak], ideas: [{ id: "x", type: "ctr_fix", title: "Fix CTR on /w", brief: null, page: "https://shop.in/w/" }] });
  assert.equal(withIdea.length, 1, "the idea and the data finding are merged, not listed twice");
  assert.deepEqual(withIdea[0].action, { type: "work-idea", ideaId: "x" });
});

test("work already started is left out", () => {
  const weak = page("/w", { impressions: 2000, ctr: 1, position: 3 });
  const falling = page("/f", { clicks: 5, prevClicks: 80 });
  const q = buildQueue({ ...base, pages: [weak, falling], busy: [{ page: "/w", area: "title" }, { page: "https://shop.in/f/", area: "content" }] });
  assert.equal(q.length, 0);
  const idea = buildQueue({ ...base, ideas: [{ id: "r", type: "refresh", title: "Refresh /f", brief: null, page: "/f" }], busy: [{ page: "/f", area: "content" }] });
  assert.equal(idea.length, 0);
});

test("pages losing clicks or close to page one", () => {
  const q = buildQueue({ ...base, pages: [page("/f", { clicks: 5, prevClicks: 80 }), page("/n", { position: 12, impressions: 1000 })] });
  assert.deepEqual(q.map((i) => [i.kind, Math.round(i.gain)]), [["content", 75], ["content", 40]]);
  assert.match(q[0].title, /Win back clicks on \/f/);
  assert.match(q[1].action.href, /^\/seo\/page-improve\?page=.*&client=c1$/);
});

test("ideas, indexing and the weekly article", () => {
  const q = buildQueue({ ...base, articlesThisWeek: 0, notIndexed: 12, ideas: [{ id: "t", type: "link", title: "Link /a from /b", brief: "Adds context.\nMore", page: null }] });
  const kinds = q.map((i) => i.kind);
  assert.ok(kinds.includes("index") && kinds.includes("idea") && kinds.includes("article"));
  assert.equal(q.find((i) => i.kind === "index").priority, "high");
  assert.equal(q.find((i) => i.kind === "idea").why, "Adds context.");
  const blog = buildQueue({ ...base, articlesThisWeek: 0, ideas: [{ id: "b", type: "blog", title: "How to choose", brief: null, page: null }] });
  assert.deepEqual(blog.map((i) => [i.kind, i.actionLabel]), [["article", "Write it"]], "a blog idea replaces the generic weekly-article reminder");
  assert.equal(buildQueue(base).length, 0, "nothing to do when everything is fine");
});

test("ideas are listed under the tool the AI named for them", () => {
  const idea = (id, tool, o = {}) => ({ id, type: "channel_opportunity", title: `Idea ${id}`, brief: null, page: "https://shop.in/p", tool, ...o });
  const q = buildQueue({ ...base, ideas: [idea("c", "ctr"), idea("r", "refresh", { page: "/r" }), idea("a", "article", { page: null }), idea("t", "technical", { page: "/t" }), idea("l", "links", { page: null })] });
  const by = Object.fromEntries(q.map((i) => [i.ideaId, [i.kind, i.tool.label]]));
  assert.deepEqual(by, { c: ["title", "Titles & descriptions"], r: ["content", "Pages to refresh"], a: ["article", "New articles"], t: ["problem", "Site problems"], l: ["content", "Internal links"] });
  assert.equal(q.find((i) => i.ideaId === "a").actionLabel, "Write it");
  const rewrite = buildQueue({ ...base, ideas: [{ id: "w", type: "ctr_rewrite", title: "New title", brief: null, page: "/w" }] });
  assert.equal(rewrite[0].kind, "title", "CTR automation rewrites are title work too");
});

test("vague ideas and Google Business drafts stay out of the to-do list", () => {
  const q = buildQueue({ ...base, ideas: [
    { id: "v1", type: "channel_opportunity", title: "Improve low CTR pages", brief: null, page: null, tool: "ctr" },
    { id: "v2", type: "channel_opportunity", title: "Optimise underperforming pages", brief: null, page: null, tool: "refresh" },
    { id: "g", type: "gmb_draft", title: "Google Business post draft", brief: "**Post 1**", page: null },
  ] });
  assert.equal(q.length, 0);
});

test("an idea for a page already listed for the same job is merged", () => {
  const weak = page("/w", { impressions: 2000, ctr: 1, position: 3 });
  const q = buildQueue({ ...base, pages: [weak], ideas: [{ id: "x", type: "channel_opportunity", title: "Rewrite /w title", brief: null, page: "/w", tool: "ctr" }] });
  assert.equal(q.length, 1);
  assert.deepEqual(q[0].action, { type: "work-idea", ideaId: "x" });
  const twice = buildQueue({ ...base, ideas: ["a", "b"].map((id) => ({ id, type: "channel_opportunity", title: id, brief: null, page: "/p", tool: "refresh" })) });
  assert.equal(twice.length, 1, "two ideas for the same page and job are listed once");
});

test("the SEO idea tab is gone; ideas that fit no tool show under All", async () => {
  const { QUEUE_TABS, ideaArea } = await import("../lib/seo-queue-rules.ts");
  assert.ok(!QUEUE_TABS.includes("idea"));
  assert.ok(QUEUE_TABS.includes("target"), "the target keyword tab stays");
  assert.equal(ideaArea({ type: "channel_opportunity", tool: null }), "other");
  assert.equal(ideaArea({ type: "gmb_draft" }), null);
});

test("pages changed in the last four weeks are left out of every kind of page work", () => {
  const frozen = [{ url: "https://www.shop.in/Cups/", freezeUntil: "2027-01-10" }];
  const weak = (p) => page(p, { impressions: 2000, ctr: 1, position: 3 });
  const input = { ...base, frozen, pages: [weak("/cups"), page("/cups/", { clicks: 5, prevClicks: 80 }), weak("/lids")],
    issues: [issue("a", "/cups", { kind: "title_long" }), issue("b", "/lids", { kind: "title_long" }), issue("c", "/cups", { kind: "multiple_h1" })],
    ideas: [{ id: "r", type: "refresh", title: "Refresh /cups", brief: null, page: "/cups" }, { id: "l", type: "x", tool: "links", title: "Links to /cups", brief: null, page: "https://shop.in/cups" }],
    targets: [{ keyword: "paper cups", main: true, page: "https://shop.in/cups", position: 9, impressions: 100, checked: true }] };
  const q = buildQueue(input);
  assert.ok(!q.some((i) => i.page && pagePath(i.page).toLowerCase() === "/cups"), "nothing on the frozen page");
  assert.equal(q.length, 1, "one item for the one page left");
  assert.deepEqual(q[0].jobs.map((j) => j.key).sort(), ["problem:crawl|title_long", "title:/lids"]);
  assert.equal(q[0].jobs.find((i) => i.kind === "problem").issueId, "b", "the frozen page is not counted in the group");
  assert.ok(buildQueue({ ...input, frozen: [] }).some((i) => i.page && pagePath(i.page) === "/cups"), "listed again once the freeze ends");
});

test("a real fault on a frozen page is still listed", () => {
  const q = buildQueue({ ...base, frozen: [{ url: "https://shop.in/cups", freezeUntil: "2027-01-10" }], issues: [issue("a", "/cups", { kind: "http_error", severity: "high" }), issue("b", "/cups", { kind: "missing_title", severity: "high" })] });
  assert.deepEqual(q[0].jobs.map((i) => i.issueId).sort(), ["a", "b"]);
});

test("a frozen address with a query never freezes the page without it", () => {
  const weak = page("/", { impressions: 2000, ctr: 1, position: 3 });
  assert.equal(buildQueue({ ...base, pages: [weak], frozen: [{ url: "https://shop.in/?p=12", freezeUntil: "2027-01-10" }] }).length, 1);
});

test("today is at most five jobs, in value order, without items that only wait", () => {
  const q = [{ key: "waiting:x" }, ...Array.from({ length: 338 }, (_, i) => ({ key: `page:${i}` }))];
  const t = todayList(q);
  assert.equal(t.length, 5); assert.equal(t[0].key, "page:0"); assert.equal(todayList(q.slice(0, 3)).length, 2); assert.deepEqual(todayList([]), []);
});
