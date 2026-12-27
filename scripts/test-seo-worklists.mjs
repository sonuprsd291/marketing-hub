import test from "node:test";
import assert from "node:assert/strict";
import { buildQueue, pushGoal, hasKind } from "../lib/seo-queue-rules.ts";
import { newPages } from "../lib/new-page-rules.ts";
import { textSketch, alike, withSavedCopy, acceptCopy, partsText, finishes } from "../lib/page-change-rules.ts";
import { writtenDraft } from "../lib/draft-rules.ts";
import { rankDropCheck, fromMessage } from "../lib/rank-drop-rules.ts";
import { untestable, nextStep, mergeEvidence } from "../lib/alert-recheck-rules.ts";
import { crawlDue } from "../lib/crawl-math.ts";

const base = { clientId: "c1", pages: [], issues: [], ideas: [], busy: [], notIndexed: 0, articlesThisWeek: 1, searchConsole: true };
const page = (p, o = {}) => ({ page: `https://site.example${p}`, clicks: 10, impressions: 100, ctr: 10, position: 3, prevClicks: 10, ...o });
const issue = (id, p, o = {}) => ({ id, url: `https://site.example${p}`, kind: "missing_meta", source: "crawl", severity: "medium", title: "Missing meta description", proposable: true, ...o });

test("page one is a goal only below place 10; from 4 to 10 the goal is the top 3", () => {
  assert.equal(pushGoal(14), "onto page one"); assert.equal(pushGoal(10.1), "onto page one");
  assert.equal(pushGoal(10), "into the top 3"); assert.equal(pushGoal(10.04), "into the top 3", "shown as 10.0"); assert.equal(pushGoal(4), "into the top 3");
  assert.equal(pushGoal(3), null); assert.equal(pushGoal(1), null);
  const q = buildQueue({ ...base, pages: [page("/a", { position: 6, impressions: 900, ctr: 40, clicks: 360, prevClicks: 360 }), page("/b", { position: 12, impressions: 900 }), page("/c", { position: 2, impressions: 900, ctr: 40, clicks: 360, prevClicks: 360 }), page("/d", { position: 30, impressions: 900 })] });
  assert.deepEqual(q.map((i) => i.title).sort(), ["Push /a into the top 3", "Push /b onto page one"]);
});

test("one item per page, with its jobs and the main keyword of the Keyword Review", () => {
  const q = buildQueue({ ...base, pages: [page("/a", { position: 6, impressions: 2000, ctr: 0.2 }), page("/b", { position: 12, impressions: 900 })], issues: [issue("i", "/a/")],
    ideas: [{ id: "x", type: "channel_opportunity", title: "Add a size table", brief: null, page: "/a", tool: null }],
    targets: [{ keyword: "blue widgets", main: false, page: null, position: null, checked: true }], mainKeywords: [{ url: "https://www.site.example/a/", keyword: "blue widgets" }] });
  assert.equal(q.filter((i) => i.page?.includes("/a")).length, 1);
  const a = q.find((i) => i.jobs);
  assert.equal(a.title, `Work on /a: ${a.jobs.length} jobs`);
  assert.deepEqual([...new Set(a.jobs.map((j) => j.kind))].sort(), ["content", "idea", "problem", "title"]);
  assert.equal(a.mainKeyword, "blue widgets");
  assert.ok(!q.some((i) => i.kind === "target"), "a keyword that ranks nowhere yet belongs to the page chosen for it");
  assert.equal(q.find((i) => i.page?.endsWith("/b")).mainKeyword, null, "none chosen is said, not guessed");
  assert.ok(hasKind(a, "problem") && hasKind(a, "title") && !hasKind(a, "article"), "every filter finds it");
  assert.equal(buildQueue({ ...base, pages: [page("/b", { position: 12, impressions: 900 })] })[0].mainKeyword, undefined, "review not read = not mentioned");
});

test("the list is sorted by priority, then main keywords, then gain", () => {
  const q = buildQueue({ ...base, notIndexed: 2, pages: [page("/w", { impressions: 2000, ctr: 1 }), page("/f", { clicks: 1, prevClicks: 12 }), page("/m", { clicks: 20, prevClicks: 60 })], issues: [issue("l", "/z", { severity: "low" })], targets: [{ keyword: "k", main: true, page: "https://site.example/m", position: 5, checked: true }] });
  const p = ["high", "medium", "low"];
  assert.ok(q.every((i, n) => !n || p.indexOf(q[n - 1].priority) <= p.indexOf(i.priority)), q.map((i) => `${i.priority} ${i.title}`).join(" | "));
  assert.equal(q[0].page, "https://site.example/m");
});

const day = (n) => new Date(Date.UTC(2026, 11, 1 + n)).toISOString();
test("a new page gets one item with a day to look again", () => {
  const row = (url, first, o = {}) => ({ url: `https://site.example${url}`, state: "not_indexed", firstSeen: day(first), ok: true, ...o });
  const fresh = newPages({ index: [row("/old", -90), row("/old2", -89), row("/new", 5), row("/in", 5, { state: "indexed" }), row("/bad", 5, { ok: false }), row("/seen", 6), row("/late", -40), row("/quiet", 7, { state: "unchecked" })],
    made: [{ url: "https://site.example/made/", on: day(8) }], shown: ["https://www.site.example/seen/"], today: "2026-12-20" });
  assert.deepEqual(fresh.map((f) => [f.url.replace("https://site.example", ""), f.since, f.review, f.checked]), [["/new", "2026-12-06", "2027-01-03", true], ["/quiet", "2026-12-08", "2027-01-05", false], ["/made/", "2026-12-09", "2027-01-06", false]]);
  assert.equal(newPages({ index: [row("/a", 1), row("/b", 1)], made: [], shown: [], today: "2026-12-05" }).length, 0, "the first look at a site is not a list of new pages");
  const q = buildQueue({ ...base, fresh, frozen: [{ url: "https://site.example/made", freezeUntil: "2027-01-06" }], pages: [page("/new", { position: 12, impressions: 900 })], ideas: [{ id: "r", type: "refresh", title: "Refresh /new", brief: null, page: "/new" }], targets: [{ keyword: "k", main: true, page: "https://site.example/new", position: null, checked: true }] });
  assert.deepEqual(q.map((i) => i.title).sort(), ["Waiting for Google: /made", "Waiting for Google: /new", "Waiting for Google: /quiet"]);
  assert.match(q.find((i) => i.title.endsWith("/new")).why, /New since 6 Dec\. .*look again on 3 Jan\./);
  assert.match(q.find((i) => i.title.endsWith("/quiet")).why, /can't say whether Google has it/, "not checked is not the same as not in Google");
  const fault = buildQueue({ ...base, fresh, issues: [issue("e", "/new", { kind: "http_error", severity: "high", title: "Page not found" })] });
  assert.equal(fault.filter((i) => i.page?.endsWith("/new")).map((i) => i.title).join(), "Page not found", "a broken page is not waiting");
  assert.equal(buildQueue({ ...base, fresh: Array.from({ length: 40 }, (_, n) => ({ ...fresh[0], url: `https://site.example/n${n}` })) }).length, 1, "many new pages are one line");
});

const words = (n, seed) => Array.from({ length: n }, (_, i) => `w${String.fromCharCode(97 + ((i * seed) % 26))}${String.fromCharCode(97 + ((i * i + seed) % 26))}${String.fromCharCode(97 + (i % 23))}`).join(" ");
const crawl = (o = {}, text = words(300, 3)) => ({ status: 200, finalUrl: "u", hops: [], type: "text/html", title: "Blue widgets", description: "All sizes", h1: "Widgets", h1Count: 1, canonical: "", robots: "", noindex: false, words: text.split(" ").length, ms: 1, bytes: 1, sketch: textSketch(text), error: "", ...o });
const never = () => false;
test("a rewrite is noticed; a new date, price or small block is not", () => {
  const a = words(300, 3);
  assert.equal(alike(textSketch(a), textSketch(a)), 1);
  assert.ok(alike(textSketch(`${a} updated 12 may 2026 price 450`), textSketch(`${a} updated 3 june 2026 price 499`)) > 0.9);
  assert.ok(alike(textSketch(a), textSketch(words(300, 5))) < 0.3);
  const first = withSavedCopy(null, null, crawl(), "2026-12-01", never);
  assert.ok(first.saved && !first.changed, "the first look is the saved copy");
  assert.equal(withSavedCopy(first, null, crawl({}, `${a} new stock 14`), "2026-12-02", never).changed, undefined);
  const next = withSavedCopy(first, null, crawl({ title: "Red widgets" }, words(300, 5)), "2026-12-03", never);
  assert.deepEqual(next.changed, { on: "2026-12-03", parts: ["title", "text"] });
  assert.equal(next.saved.title, "Blue widgets");
  const later = withSavedCopy(next, null, crawl({ title: "Red widgets" }, words(300, 5)), "2026-12-05", never);
  assert.equal(later.changed.on, "2026-12-03", "the first day it was seen is kept");
  assert.equal(withSavedCopy(later, null, crawl(), "2026-12-06", never).changed, undefined, "put back = nothing to mark");
  assert.equal(partsText(["title", "heading", "text"]), "title, heading and text");
  assert.deepEqual(finishes(["description"]), { title: true, content: false });
});
test("an error page, a redirect or a change made through the Hub is never offered", () => {
  const first = withSavedCopy(null, null, crawl(), "2026-12-01", never);
  for (const bad of [{ status: 503, title: "Error" }, { status: 0, title: "", error: "No answer in time." }, { hops: [{ url: "u", status: 301 }], title: "Home" }]) {
    const r = withSavedCopy(first, null, crawl(bad), "2026-12-02", never);
    assert.equal(r.changed, undefined); assert.equal(r.saved.title, "Blue widgets", "the copy survives");
  }
  const asked = [], own = withSavedCopy({ ...first, saved: { ...first.saved, seen: "2026-12-04" } }, null, crawl({ title: "New" }), "2026-12-05", (since) => { asked.push(since); return true; });
  assert.deepEqual(asked, ["2026-12-04"]); assert.equal(own.changed, undefined); assert.equal(own.saved.title, "New", "the Hub's own change becomes the saved copy");
  const seen = withSavedCopy(first, null, crawl({ h1: "Other" }), "2026-12-02", never), ok = acceptCopy(seen, "2026-12-02");
  assert.equal(ok.changed, undefined); assert.equal(ok.saved.h1, "Other");
  const { sketch, ...old } = crawl(); void sketch;
  assert.equal(withSavedCopy(old, "2026-11-20", crawl(), "2026-12-01", never).changed, undefined, "pages checked before texts were kept are not all \"changed\"");
  assert.ok(withSavedCopy(old, "2026-11-20", crawl(), "2026-12-01", never).saved.sketch);
});
test("working pages are read every day when asked, others weekly", () => {
  const rows = ["/a", "/b"].map((u) => ({ url: `https://site.example${u}`, crawl: crawl({ finalUrl: `https://site.example${u}` }), crawledAt: new Date(day(0)) }));
  assert.deepEqual(crawlDue(rows, new Date(day(2)), 9, (u) => u.endsWith("/a")).map((r) => r.url), ["https://site.example/a"]);
  assert.equal(crawlDue(rows, new Date(day(2)), 9).length, 0);
});

test("a brief, a placeholder or a few words is not a draft", () => {
  const long = "A real paragraph about the product and how buyers use it. ".repeat(8), brief = `Cover sizes and prices. ${long}`;
  assert.equal(writtenDraft({ article: null, brief }), false); assert.equal(writtenDraft({ article: "", brief }), false);
  assert.equal(writtenDraft({ article: `**${brief}**`, brief }), false, "the brief saved as it was");
  assert.equal(writtenDraft({ article: "Short note", brief }), false);
  assert.equal(writtenDraft({ article: `Saved brief — replace with your full draft. ${"Notes for the writer. ".repeat(10)}`, brief: null }), false);
  assert.equal(writtenDraft({ article: long, brief: "Cover sizes." }), true);
  assert.equal(writtenDraft({ article: null, brief, blocks: { plan: { mode: "blocks", hash: "h", edits: [] } } }), true);
  assert.equal(writtenDraft({ article: null, brief, blocks: { plan: null } }), false);
});

test("the ranking alert follows its keywords and closes when they are back", () => {
  const row = (o = {}) => ({ resolved: false, closedHow: null, quiet: false, day: "2026-12-10", lastDay: null, evidence: null, message: "", ...o });
  const drop = (keyword, previous, current) => ({ keyword, previous, current, live: false }), now = (keyword, current, known = true) => ({ keyword, current, known });
  const a = rankDropCheck(null, [drop("a", 4, 12), drop("b", 8, null)], [now("a", 12), now("b", null)], " in India", "2026-12-10");
  assert.equal(a.finding.message, "Google rankings dropped for 2 tracked keywords in India: “a” 4 → 12, “b” 8 → not showing"); assert.equal(a.finding.severity, "warning");
  const open = row({ evidence: a.finding.evidence });
  const b = rankDropCheck(open, [], [now("a", 5), now("b", 15)], "", "2026-12-17");
  assert.equal(b.finding, null); assert.equal(b.still.message, "Google rankings dropped for 1 tracked keyword: “b” 8 → 15");
  assert.match(rankDropCheck(open, [], [now("a", 5), now("b", null, false)], "", "2026-12-17").still.message, /too little data/, "no data is not recovered");
  assert.match(rankDropCheck(open, [], [now("a", 3), now("b", 9)], "", "2026-12-24").gone, /back near/);
  assert.match(rankDropCheck(open, [], [], "", "2026-12-24").gone, /no longer tracked/);
  const closed = row({ ...open, resolved: true, closedHow: "fixed", lastDay: "2026-12-10" });
  assert.equal(rankDropCheck(closed, [drop("a", 4, 12)], [now("a", 12)], "", "2026-12-12").finding, null, "closed by a person: not raised again for the same drop");
  assert.equal(rankDropCheck({ ...closed, evidence: { items: [], ours: ["4|a"] } }, [drop("a", 5, 12)], [now("a", 12)], "", "2026-12-12").finding, null);
  assert.ok(rankDropCheck(closed, [drop("c", 4, 12)], [now("c", 12)], "", "2026-12-12").finding, "another keyword is news");
  assert.deepEqual(fromMessage(a.finding.message), ["4|a", "8|b"], "older alerts are read from their words");
  const again = rankDropCheck(open, [drop("c", 2, 9)], [now("a", 12), now("b", null), now("c", 9)], "", "2026-12-17");
  assert.equal(nextStep(open, { finding: again.finding, day: "2026-12-17" }), "refresh");
  assert.deepEqual(mergeEvidence(open, again.finding, { items: again.still.items, ours: [] }).items, ["4|a", "8|b", "2|c"]);
});

test("an alert whose source was disconnected closes and says it was not confirmed", () => {
  const on = { meta: true, google_ads: true, ads: true, gsc: true, website: true, ga4: true, gbp: true };
  for (const t of ["meta_stopped", "gads_cost_spike", "budget_overspend", "seo_clicks_drop", "rank_drop", "broken_pages", "ga4_no_conversions", "gbp_reviews_stalled", "gbp_reviews_slowing", "gbp_profile_changed"]) assert.equal(untestable(t, on), null);
  assert.match(untestable("rank_drop", { ...on, gsc: false }), /^Search Console is no longer connected.*not confirmed as fixed/);
  assert.match(untestable("content_quality", { ...on, website: false }), /website is no longer saved/);
  assert.equal(untestable("wp_new_admin", { ...on, website: false }), null, "a security alert is never closed for lack of access");
});
