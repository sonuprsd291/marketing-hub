import test from "node:test";
import assert from "node:assert/strict";
import { chooseLink, draftHtml, findSites, isBacklink, isOffpageText, nextAnchor, perDay, readLink, readLiveUrl, sameSite, settleCheck, siteName, splitToday, typeFor, withLink } from "../lib/offpage-rules.ts";

const base = { own: "acme.test", rivals: [], serp: [], past: [], have: [], blocked: [], india: false, today: "2027-01-10" };
const r = (domain, url, position = 3, keyword = "paper cups") => ({ domain, url, position, keyword });
const names = (x) => findSites({ ...base, ...x }).map((s) => s.domain);

test("sites come from the client's own Google results, listings first", () => {
  const list = findSites({ ...base, serp: [r("dir.indiamart.com", "https://dir.indiamart.com/x", 2), r("indiamart.com", "https://indiamart.com/y", 1, "cup maker"), r("packblog.test", "https://packblog.test/blog/cups", 1)] });
  assert.deepEqual(list.map((s) => [s.domain, s.type]), [["indiamart.com", "directory"], ["packblog.test", "guest"]]);
  assert.match(list[0].why, /at 1 for “cup maker” and 1 more/);
});
test("the client, competitors, sites that sell the same and places links don't count are left out", () => {
  assert.deepEqual(names({ rivals: ["cup king"], serp: [
    r("blog.acme.test", "https://blog.acme.test/blog/a"), r("cup-king.test", "https://cup-king.test/blog/a"), r("wikipedia.org", "https://en.wikipedia.org/wiki/Cup"),
    r("shop.test", "https://shop.test/blog/a"), r("shop.test", "https://shop.test/products/cup", 5, "buy cups"), r("amazon.in", "https://amazon.in/x")] }), []);
});
test("a site is suggested once, blocked sites never, and an article platform again after 60 days", () => {
  const serp = [r("justdial.com", "https://justdial.com/x"), r("medium.com", "https://medium.com/@a/b")];
  assert.deepEqual(names({ serp, blocked: ["justdial.com"] }), ["medium.com"]);
  assert.deepEqual(names({ serp, have: [{ domain: "justdial.com", status: "built", day: "2020-01-01" }, { domain: "medium.com", status: "built", day: "2027-01-01" }] }), []);
  assert.deepEqual(names({ serp, have: [{ domain: "medium.com", status: "built", day: "2026-10-01" }] }), ["justdial.com", "medium.com"]);
  assert.deepEqual(names({ serp, have: [{ domain: "medium.com", status: "skipped", day: null }] }), ["justdial.com"]);
});
test("links that worked for other clients: listings suit everyone, other sites only the same industry", () => {
  const past = [{ domain: "list.test", type: "directory", clients: 3, sameIndustry: false }, { domain: "foodnews.test", type: "guest", clients: 1, sameIndustry: false }, { domain: "packnews.test", type: "guest", clients: 1, sameIndustry: true }];
  assert.deepEqual(names({ past }), ["packnews.test", "list.test"]);
  assert.ok(names({ india: true }).includes("indiamart.com"), "a new client in India still gets a list");
});
test("listings link the home page by name; articles go to the page with the fewest links", () => {
  const pages = [{ url: "https://acme.test/cups", keyword: "paper cups", priority: 3 }, { url: "https://acme.test/bags", keyword: "paper bags", priority: 1 }], i = { brand: "Acme", home: "https://acme.test/", pages, links: [] };
  assert.deepEqual(chooseLink({ ...i, type: "directory" }), { targetUrl: i.home, anchor: "Acme", anchorKind: "brand" });
  assert.equal(chooseLink({ ...i, type: "guest" }).targetUrl, pages[0].url);
  assert.equal(chooseLink({ ...i, type: "guest", links: [{ targetUrl: "https://www.acme.test/cups/", anchorKind: "brand" }] }).targetUrl, pages[1].url);
  assert.equal(chooseLink({ ...i, type: "article", pages: [] }).targetUrl, i.home);
});
test("the plain keyword stays a fifth of the linked words", () => {
  const kinds = []; for (let n = 0; n < 20; n++) kinds.push(nextAnchor(kinds));
  assert.equal(kinds.filter((k) => k === "keyword").length, 4); assert.equal(kinds.filter((k) => k === "brand").length, 10);
});

const page = (html, o = {}) => readLink({ status: 200, html, pageUrl: "https://blog.test/p", site: "acme.test", target: "https://acme.test/cups", ...o });
const filler = "<p>" + "Words about cups and boxes. ".repeat(20) + "</p>";
test("a page with the link is live, with nofollow and noindex read from it", () => {
  assert.deepEqual(page('<a class=x href="https://www.acme.test/cups/?utm=1">c</a>'), { state: "live", nofollow: false, noindex: false });
  assert.equal(page("<a rel='ugc nofollow' href='https://acme.test/cups'>c</a>").nofollow, true);
  assert.equal(page('<a data-href="x" href=https://acme.test/cups>c</a>', { robots: "noindex" }).noindex, true);
  assert.equal(page('<meta name="robots" content="noindex,nofollow"><a href="https://acme.test/cups">c</a>').nofollow, true);
  assert.equal(page('<a href="https://acme.test/">home</a>').state, "other_page");
});
test("no link: named only, missing, gone, or could not check. A blocked page is never lost", () => {
  assert.equal(page(`${filler}<p>Visit www.acme.test today</p>`).state, "mentioned");
  assert.equal(page(filler).state, "missing");
  assert.equal(page(`${filler}<p>notacme.test and acme.test.example</p>`).state === "mentioned", false);
  assert.equal(page(`<!-- <a href="https://acme.test/cups">c</a> -->${filler}`).state, "missing");
  assert.equal(page("", { status: 404 }).state, "gone");
  for (const status of [403, 429, 500, 999]) assert.equal(page("", { status }).state, "unknown", String(status));
  assert.equal(page("<title>Just a moment...</title>").state, "unknown");
  assert.equal(page('<div id="root"></div>').state, "unknown");
});
test("a live link is lost only after two misses in a row", () => {
  const one = settleCheck({ state: "live", misses: 0 }, "missing");
  assert.deepEqual(one, { state: "live", misses: 1 });
  assert.deepEqual(settleCheck(one, "missing"), { state: "missing", misses: 2 });
  assert.deepEqual(settleCheck(one, "unknown"), one);
  assert.deepEqual(settleCheck(one, "live"), { state: "live", misses: 0 });
  assert.equal(settleCheck({ state: null, misses: 0 }, "missing").state, "missing", "a new link that isn't there is said at once");
});
test("today's jobs follow the target", () => {
  assert.deepEqual(splitToday([1, 2, 3], 2, 1), { today: [1], next: [2, 3], done: false });
  assert.equal(splitToday([1], 2, 2).done, true);
  assert.equal(perDay(null), 2); assert.equal(perDay({ recurrence: "daily", target: 3 }), 3);
  assert.equal(perDay({ recurrence: "weekly", target: 10, repeatDays: [1] }), 2); assert.equal(perDay({ recurrence: "monthly", target: 20 }), 1);
});
test("earlier work: only real backlinks are read", () => {
  assert.ok(isOffpageText("Link building for Acme")); assert.ok(isOffpageText("built 5 backlinks")); assert.ok(!isOffpageText("Instagram reel", "Blog / article"));
  assert.ok(isBacklink("https://blog.test/p", "acme.test"));
  for (const u of ["https://docs.google.com/x", "https://acme.test/x", "https://blog.acme.test/x"]) assert.ok(!isBacklink(u, "acme.test"), u);
  assert.equal(typeFor("x.test", "Directory submission"), "directory"); assert.equal(typeFor("x.test", "Guest post"), "guest");
  assert.equal(siteName("https://m.justdial.com/a"), "justdial.com"); assert.ok(!sameSite("notacme.test", "acme.test"));
});
test("the live link must be on the site, and not the client's own", () => {
  assert.equal(readLiveUrl(" https://dir.indiamart.com/acme#top ", "acme.test", "indiamart.com"), "https://dir.indiamart.com/acme");
  assert.throws(() => readLiveUrl("acme", "acme.test", null), /https/); assert.throws(() => readLiveUrl("javascript:alert(1)", "acme.test", null), /https/);
  assert.throws(() => readLiveUrl("https://acme.test/x", "acme.test", null), /client's own/); assert.throws(() => readLiveUrl("https://a.test/x", "acme.test", "b.test"), /on a\.test, not b\.test/);
});
test("the drafted article links the planned page once, and its HTML is safe to paste", () => {
  const u = "https://acme.test/cups", count = (s) => s.split(`](${u})`).length - 1;
  for (const body of [`See [cups](${u}) and [more](${u}) or [x](https://rival.test/).`, "Our paper cups last.", "Nothing here."]) { const t = withLink(body, "paper cups", u); assert.equal(count(t), 1, t); assert.doesNotMatch(t, /rival/); }
  const h = draftHtml(`## Why\n\nA <b> [paper cups](${u})\n\n- one\n- two`);
  assert.equal(h, `<h2>Why</h2><p>A &lt;b&gt; <a href="${u}">paper cups</a></p><ul><li>one</li><li>two</li></ul>`);
});
