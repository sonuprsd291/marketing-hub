/** Internal links: the numbers match the list, a dismissed or rejected link can come back, and a link that couldn't be placed is never lost. */
import test from "node:test";
import assert from "node:assert/strict";
import { all, draw, load, parts, real, texts, words } from "./fixtures/screen.mjs";

const view = real("lib/link-view-rules.ts"), math = real("lib/internal-links-math.ts"), SITE = "https://leafyard.example";
const idea = (n, source, target, more = {}) => ({ id: `id${n}`, source: SITE + source, target: SITE + target, anchor: "garden care", snippet: `Sentence ${n} about garden care in spring.`, at: `Sentence ${n} about `.length, by: "map", sells: true, why: "Main page for this keyword in your keyword map", position: 4, impressions: 90, score: 90, ...more });
const change = (status, source, target, more = {}) => ({ url: SITE + source, field: "content", target: { purpose: "internal-links", hrefs: [].concat(target).map((t) => SITE + t).join(" ") }, route: "wordpress", status, applied: {}, error: null, appliedAt: null, createdAt: new Date("2026-12-20T08:00:00Z"), ...more });
const LISTS = (sent = [], dismissed = []) => ({ sent, dismissed });

test("where a link stands: the newest change with it decides, and nobody's decision is forgotten", () => {
  const i = idea(1, "/blog/a/", "/care/"), at = (lists, ...changes) => view.placeOf(i, lists, changes);
  assert.equal(at(LISTS()), "open"); assert.equal(at(LISTS([], ["id1"])), "dismissed"); assert.equal(at(LISTS(["id1"])), "sent", "sent once, and no change holds it");
  assert.equal(at(LISTS(["id1"]), change("draft", "/blog/a", ["/other/", "/care"])), "draft"); assert.equal(at(LISTS(), change("draft", "/blog/a/", "/care/")), "draft", "a link added by hand waits too");
  assert.equal(at(LISTS(["id1"]), change("rejected", "/blog/a/", "/care/")), "rejected"); assert.equal(at(LISTS(), change("rejected", "/blog/a/", "/care/")), "open", "brought back");
  assert.equal(at(LISTS(["id1"]), change("rejected", "/blog/a/", "/care/"), change("verified", "/blog/a/", "/care/", { createdAt: new Date("2026-12-28T08:00:00Z") })), "live"); assert.equal(at(LISTS(["id1"]), change("draft", "/blog/b/", "/care/"), change("draft", "/blog/a/", "/shop/")), "sent", "another page or another target is another link");
  assert.deepEqual(["open", "draft", "live", "failed", "sent", "dismissed", "rejected", "undone"].filter(view.canComeBack), ["sent", "dismissed", "rejected", "undone"]);
});
test("what a reading found adds up with the list", () => {
  assert.equal(view.readText(12, 3, 0), "Read 12 pages: 3 links to add."); assert.equal(view.readText(12, 1, 1), "Read 12 pages: 1 link to add. 1 more was sent or dismissed before."); assert.equal(view.readText(1, 0, 2), "Read 1 page: nothing new. 2 were sent or dismissed before."); assert.equal(view.readText(12, 0, 0), "Read 12 pages: no links to add.");
  assert.equal(view.wordsText([{ anchor: "Garden care" }, { anchor: "garden care" }]), "“garden care”"); assert.equal(view.wordsText([{ anchor: "Garden care" }, { anchor: "lawn care" }]), "“garden care” and 1 more");
  assert.equal(view.pagesWith([change("draft", "/a/", "/x/"), change("draft", "/a", "/y/"), change("verified", "/b/", "/x/")], "draft"), 1);
});

/** The page. `scan`: what was found last time; `map`: keywords have a page although Search Console isn't connected. */
async function screen({ scan = null, changes = [], gsc = true, map = false, old = false }) {
  const client = { id: "c1", name: "Leaf Yard", gscSiteUrl: gsc ? "sc-domain:leafyard.example" : null, websiteType: "wordpress" };
  const { InternalLinks } = load("components/internal-links.tsx", { ...parts, "@/lib/queries": { findClient: async () => client, selectedClientId: async () => "c1" }, "@/lib/internal-links": { loadLinkScan: async () => scan, isOldScan: () => old, linkChanges: async () => changes, linkPages: async () => [], canScan: async () => gsc || map }, "@/lib/internal-links-math": math, "@/lib/link-view-rules": view, "./add-link": { AddLink: () => "[Add a link by hand]" }, "./tick-group": { TickGroup: ({ label, children }) => ({ type: "section", props: { role: "group", children: [label, children] } }) },
    ...Object.fromEntries(["seo-pages", "dates", "format", "website-type"].map((f) => [`@/lib/${f}`, real(`lib/${f}.ts`)])), "@/app/(app)/seo/link-actions/actions": { scanLinks: "scan", sendLinksToApprovals: "send", dismissLinkIdeas: "dismiss", bringBackLinkIdeas: "back" } });
  const page = await draw({ type: InternalLinks, props: { searchParams: Promise.resolve({}) } }), next = all(page, (n) => n.props?.role === "next")[0], forms = (action) => all(page, (n) => n.type === "form" && n.props.action === action), ids = (form) => all(form, (n) => n.type === "input" && n.props.name === "link").map((n) => n.props.value);
  return { text: words(page), next: words(next), groups: all(page, (n) => n.props?.role === "group").map(words), send: forms("send").map(ids)[0], back: forms("back").map(ids), closed: words(all(page, (n) => n.type === "details" && n.props.id === "closed")[0] ?? ""), scans: forms("scan").length, links: all(page, "a").map((a) => a.props.href) };
}
const SCAN = (items, sent = [], dismissed = []) => ({ v: 3, at: "2026-12-30T20:00:00.000Z", checked: 12, items, sent, dismissed });

test("the page: one box sends the links to the best page, the list holds them all", async () => {
  const s = await screen({ scan: SCAN([idea(1, "/blog/a/", "/care/"), idea(2, "/blog/b/", "/care/", { anchor: "garden care" }), idea(3, "/blog/a/", "/lawn/"), idea(4, "/blog/c/", "/care/")], ["id4"]), changes: [change("draft", "/blog/c/", "/care/"), change("verified", "/blog/d/", "/care/")] });
  assert.equal(s.next, "Do this next: Link 2 pages to /care/. “garden care” already stands in their text. Main page for this keyword in your keyword map. See the sentences Send to Approvals"); assert.deepEqual(s.send, ["id1", "id2"]);
  assert.match(s.text, /3 links to add/); assert.equal(s.groups.length, 2); assert.match(s.groups[0], /^Link to \/care\/ ?“garden care” on 2 pages · Main page for this keyword in your keyword map Choose from 2 sentences/); assert.match(s.groups[1], /Show the sentence Sentence 3 about garden care in spring\. ?On \/blog\/a\//);
  assert.match(s.text, /12 pages read on 31 Dec 2026\. After approval the Hub adds the link on the page and checks it\./, "the day in India"); assert.match(s.text, /New links so far: 1 page waits for approval · 1 live/); assert.ok(s.links.includes("/seo/changes?client=c1&status=live")); assert.equal(s.closed, "", "a link that waits can't come back from here");
});
test("the page: dismissed and rejected links can come back", async () => {
  const s = await screen({ scan: SCAN([idea(1, "/blog/a/", "/care/"), idea(2, "/blog/b/", "/care/")], ["id2"], ["id1"]), changes: [change("rejected", "/blog/b/", "/care/")] });
  assert.match(s.next, /^Nothing to do now: No links to add\. 12 pages read on 31 Dec 2026\. Scan again after new pages or articles go live\.$/); assert.match(s.closed, /^Dismissed or rejected \| 2 links you can bring back/); assert.match(s.closed, /On \/blog\/a\/, to \/care\/ · Dismissed/); assert.match(s.closed, /On \/blog\/b\/, to \/care\/ · Rejected in Approvals/); assert.deepEqual(s.back, [["id1"], ["id2"]]);
  const waits = await screen({ scan: SCAN([idea(1, "/blog/a/", "/care/")], ["id1"]), changes: [change("draft", "/blog/a/", "/care/")] }); assert.match(waits.next, /^Do this next: New links on 1 page wait for approval\. .* Open Approvals$/);
});
test("the page: before the first reading it says what the button does, and what is missing", async () => {
  const first = await screen({}); assert.match(first.next, /^Do this next: Find links between your pages\. The Hub reads up to 60 pages .* It changes nothing\. Find links$/); assert.equal(first.scans, 1); assert.doesNotMatch(first.text, /links to add|isn't connected/);
  assert.match((await screen({ scan: SCAN([]), old: true })).next, /The link rules are stricter now, so the ideas of 31 Dec 2026 were cleared\./);
  assert.match((await screen({ gsc: false, map: true })).text, /Search Console isn't connected\. Links are only found for keywords that have a page in Keyword Review\./); const none = await screen({ gsc: false }); assert.match(none.text, /It tells the Hub which page each phrase belongs to\. Approved pages in Keyword Review do the same\./); assert.ok(none.links.includes("/seo/review?client=c1"));
});

/** The server side with a made-up website. `pages`: path → HTML; `blocks`: what the plugin can change on a page. */
function server({ saved = null, gsc = true, owners = [], rows = [], pages = {}, blocks = null, waiting = [] }) {
  const store = { value: saved && JSON.stringify(saved) }, made = [];
  const L = load("lib/internal-links.ts", { "./gsc-sync-math": { foldSections: (r) => r }, "./target-keywords": { targetKeywords: async () => [] }, "./target-keywords-math": { targetLevel: () => null }, "./integrations/google": { gscQuery: async () => rows }, "./dates": real("lib/dates.ts"), "./safe-fetch": { safeFetch: async (url) => { const html = pages[new URL(url).pathname]; return { url, status: html ? 200 : 503, text: async () => html ?? "" }; } },
    "./settings": { getSetting: async () => store.value, setSetting: async (_k, v) => { store.value = v; } }, "./sitemap": { sameSite: () => true }, "./db": { db: { select: () => ({ from: async () => [] }) }, clients: {}, seoChanges: {} }, "./seo-safe": { siteIndex: async () => ({ pages: Object.keys(pages).map((p) => ({ page: { url: SITE + p } })) }) }, "./phrase-owners": { phraseOwners: async () => ({ owners, mapped: owners.length > 0 }) }, "./page-keywords": { pageKeywords: async () => () => null }, "./internal-links-math": math, "./advice": { adviceOf: async () => ({ keyword: () => null }) },
    "./onpage/changes": { listChanges: async () => waiting, routeContext: async () => ({}), wpPageStructure: async () => (blocks ? { structure: { editable: true, blocks, hash: "h", builder: "blocks", kept: 0 } } : { reason: "The plugin can't change this page." }), proposeChange: async (x) => { made.push(x); return { ...x, id: `change${made.length}` }; } }, "./onpage/verify": real("lib/onpage/verify.ts"), "./onpage/fields": { pickRoute: () => "wordpress" }, "./onpage/blocks": real("lib/onpage/blocks.ts") }, { loose: true });
  const c = { id: "c1", name: "Leaf Yard", website: SITE, gscSiteUrl: gsc ? "sc-domain:leafyard.example" : null };
  return { L, c, made, now: () => JSON.parse(store.value) };
}
const html = (...p) => `<html><body><main>${p.map((t) => `<p>${t}</p>`).join("")}</main></body></html>`, OWNER = { phrase: "garden care", page: `${SITE}/care/`, main: true, by: "map", sells: true };
const SHOP = { "/care/": html("We look after gardens all year, in every season and in any weather."), "/blog/a/": html("Good garden care, done in spring, keeps the plants healthy until the winter.") };

test("reading works without Search Console when the keywords have pages; with neither it says what is missing", async () => {
  const s = server({ gsc: false, owners: [OWNER], pages: SHOP }), scan = await s.L.scanInternalLinks(s.c); assert.equal(await s.L.canScan(s.c), true); assert.equal(scan.checked, 2); assert.deepEqual(scan.items.map((i) => [i.source, i.target, i.anchor]), [[`${SITE}/blog/a/`, `${SITE}/care/`, "garden care"]]);
  const none = server({ gsc: false, pages: SHOP }); assert.equal(await none.L.canScan(none.c), false); await assert.rejects(none.L.scanInternalLinks(none.c), /Connect Search Console, or approve pages in Keyword Review\./);
});
test("a website that doesn't open is not checked: it never says no links, and the last list stays", async () => {
  const saved = SCAN([idea(1, "/blog/a/", "/care/")]), s = server({ saved, owners: [OWNER], pages: { "/care/": "" } }); await assert.rejects(s.L.scanInternalLinks(s.c), /nothing was checked/); assert.deepEqual(s.now(), saved);
});
test("dismiss and bring back: only links on the list, never an empty yes", async () => {
  const s = server({ saved: SCAN([idea(1, "/blog/a/", "/care/"), idea(2, "/blog/b/", "/care/")], ["id2"]) });
  await assert.rejects(s.L.dismissLinks("c1", []), /Tick at least one link/); await assert.rejects(s.L.dismissLinks("c1", ["gone"]), /Tick at least one link/); assert.equal(await s.L.dismissLinks("c1", ["id1", "gone"]), 1); assert.deepEqual(s.now().dismissed, ["id1"]);
  assert.equal(await s.L.bringBackLinks("c1", ["id1", "id2"]), 2); assert.deepEqual([s.now().sent, s.now().dismissed], [[], []]); await assert.rejects(s.L.bringBackLinks("c1", ["gone"]), /no longer on the list/);
});
test("a link the plugin can't place stays on the list, and the draft only names the ones it holds", async () => {
  const one = idea(1, "/blog/a/", "/care/", { snippet: "Good garden care, done in spring.", at: 5 }), two = idea(2, "/blog/a/", "/lawn/", { anchor: "lawn mowing", snippet: "We do lawn mowing, too.", at: 6 });
  const block = { id: "b1", kind: "paragraph", level: null, html: "<p>Good garden care, done in spring.</p>", text: "Good garden care, done in spring." };
  const s = server({ saved: SCAN([one, two]), blocks: [block] }), r = await s.L.sendLinks(s.c, ["id1", "id2"]); assert.deepEqual([r.auto, r.manual, r.left], [1, 0, 1]); assert.deepEqual(s.now().sent, ["id1"]); assert.equal(s.made.length, 1); assert.equal(s.made[0].target.hrefs, `${SITE}/care/`); assert.doesNotMatch(s.made[0].reason, /lawn/); assert.match(s.made[0].after, /href=\\"https:\/\/leafyard\.example\/care\/\\"/);
  const hand = server({ saved: SCAN([one, two]) }), h = await hand.L.sendLinks(hand.c, ["id1", "id2"]); assert.deepEqual([h.auto, h.manual, h.left], [0, 1, 0]); assert.deepEqual(hand.now().sent, ["id1", "id2"]); assert.deepEqual(h.notes, ["The plugin can't change this page."]);
});
