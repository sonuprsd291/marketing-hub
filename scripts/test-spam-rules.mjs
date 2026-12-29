import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { judgePage, spamResult, spamState, spamAlert, spamWordsIn, worthOpening, SPAM_SAYS } from "../lib/spam-rules.ts";

// Made-up clients.
const cups = { website: "https://cups.example", own: "Leafy Cups · paper cups · compostable paper cup for cafes · paper cup manufacturer", languages: "English, Hindi · India" };
const blank = { website: "https://new.example", own: "", languages: "" };
const page = (path, o = {}, host = "cups.example") => ({ url: `https://${host}${path}`, title: null, h1: null, status: 200, inSitemap: false, inReview: false, impressions: 10, ...o });
const g = (p, c = cups) => judgePage(p, c).group;

test("a page is judged on itself, not on one search in another language", () => {
  assert.equal(g(page("/paper-cups/", { title: "Paper cups for cafes", inSitemap: true, spamSearches: ["casino"], spamShare: 0.02 })), "ok");
  assert.equal(g(page("/blog/cup-care/", { title: "How to store paper cups", spamSearches: ["カジノ"], spamShare: 0.1 })), "ok");
});

test("the homepage, Keyword Review pages and on-topic sitemap pages are never listed for removal", () => {
  for (const p of [page("/", { spamSearches: ["casino"], spamShare: 1 }), page("/en/", { spamShare: 1, spamSearches: ["casino"] }), page("/about/", { inReview: true, spamShare: 1, spamSearches: ["casino"] }), page("/casino-paper-cups/", { title: "Paper cups for casino bars", inSitemap: true })]) assert.equal(g(p), "ok", p.url);
  const hacked = judgePage(page("/", { title: "Situs Slot Gacor 2026" }), cups);
  assert.equal(hacked.group, "clean_words"); assert.match(hacked.why, /This page is yours/);
});

test("spam in the page's own address or title is found in several languages", () => {
  for (const [path, title] of [["/situs-slot-gacor/", null], ["/p1/", "Best online casino bonus"], ["/p2/", "Buy cheap viagra online"], ["/p3/", "オンラインカジノ おすすめ"], ["/p4/", "Казино онлайн"], ["/p5/", "카지노 사이트"], ["/p6/", "Deneme bonusu veren siteler"], ["/p7/", "Apuestas deportivas"], ["/onlinecasino88/", null], ["/%E3%82%AB%E3%82%B8%E3%83%8E/", null]]) assert.equal(g(page(path, { title })), "live", path + title);
  assert.equal(g(page("/slots/", { title: "Best slots online real money", inSitemap: true })), "live", "sharing a filler word doesn't make it on topic");
});

test("live, removed and unknown are three answers", () => {
  const p = { title: "Online casino" };
  assert.equal(g(page("/x/", { ...p, status: 410 })), "removed");
  assert.equal(g(page("/x/", { ...p, status: 404, impressions: 0 })), "ok", "gone and no longer in Google: finished");
  assert.equal(g(page("/x/", { ...p, movedTo: "https://cups.example/" })), "removed");
  for (const status of [null, 0, 503]) assert.equal(g(page("/x/", { ...p, status })), "check", String(status));
});

test("doubtful pages are for a person: evidence, no removal advice", () => {
  const jp = judgePage(page("/news/", { title: "新製品のお知らせです" }), cups);
  assert.equal(jp.group, "check"); assert.match(jp.why, /Japanese, which isn't in the client's languages/);
  assert.equal(judgePage(page("/news/", { title: "新製品のお知らせです" }), { ...cups, languages: "English, Japanese" }).group, "ok");
  const odd = judgePage(page("/?p=88", { title: "Welcome", spamSearches: ["casino"], spamShare: 0.9 }), cups);
  assert.equal(odd.group, "check");
  for (const v of [jp, odd, judgePage(page("/bar-slots/", { title: "Slots" }), cups)]) assert.doesNotMatch(v.why, /remove|410|delete/i);
  assert.equal(g(page("/games/", { title: "Online casino games", inSitemap: true }, "new.example"), blank), "check", "empty profile: don't guess");
});

test("the client's own words are never spam for that client, and only for that client", () => {
  const tables = { website: "https://tables.example", own: "casino furniture · poker tables", languages: "English" };
  const p = page("/casino-tables/", { title: "Casino and poker tables" });
  assert.equal(g(p, tables), "ok"); assert.equal(g(p, cups), "live");
  assert.deepEqual(spamWordsIn("casino chairs", tables.own), []); assert.deepEqual(spamWordsIn("casino chairs", cups.own), ["casino"]);
  assert.equal(g(page("/x/", { title: "sex videos" }), { ...cups, own: "Essex cups" }), "live");
});

const extra = { at: "2026-12-24T00:00:00Z", opened: 1, notOpened: 0, searches: [], sources: { search: "ok", newest: "ok", sitemap: "ok" } };
const run = (pages, c = cups) => spamResult(pages, c, extra), short = (u) => new URL(u).pathname;
test("alert and screen come from the same result", () => {
  const live = run([page("/a-casino/", {}), page("/b/", { title: "Online casino", status: 410 }), page("/")]), a = spamAlert(live, short);
  assert.equal(spamState(live), "spam"); assert.equal(a.severity, "critical"); assert.deepEqual(a.evidence.items, live.live.map((p) => p.url)); assert.match(a.message, /1 page \(\/a-casino\/\)/);
  assert.doesNotMatch(a.message, /WordPress/, "works for any kind of site");
  const gone = run(Array.from({ length: 16 }, (_, i) => page(`/casino-${i}/`, { status: 410 }))), b = spamAlert(gone, short);
  assert.equal(spamState(gone), "waiting"); assert.equal(b.severity, "info"); assert.match(b.message, /^16 spam pages are already removed/);
  assert.equal(spamAlert(run([page("/"), page("/paper-cups/")]), short), null);
});

test("nothing looked at is not a pass, and an old result is not shown", () => {
  assert.equal(spamState(run([])), "nothing_to_check"); assert.notEqual(SPAM_SAYS.nothing_to_check, SPAM_SAYS.clear); assert.equal(spamState(null), "not_checked");
  assert.equal(spamState({ spam: 3, spamUrls: [] }), "not_checked"); assert.equal(spamState(run([page("/")])), "clear");
});

test("many pages in a language the client doesn't use raise a warning, still without removal advice", () => {
  const a = spamAlert(run(Array.from({ length: 6 }, (_, i) => page(`/n${i}/`, { title: "新製品のお知らせです" }))), short);
  assert.equal(a.severity, "warning"); assert.doesNotMatch(a.message, /remove/i);
});

test("only pages that look wrong are opened", () => {
  assert.equal(worthOpening(page("/paper-cups/", { title: "Paper cups", status: null }), cups), false);
  assert.equal(worthOpening(page("/casino/", { status: 410 }), cups), true);
});

test("the newest Search Console days are read, and every screen uses the shared check", () => {
  const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
  assert.match(read("lib/spam-check.ts"), /dataState: "all"/);
  assert.match(read("lib/seo-health.ts"), /healthCheck\(c\)/);
  assert.doesNotMatch(read("lib/seo-health.ts") + read("lib/seo-sop.ts"), /casino/i);
});

test("a removed page can be known as spam by its address alone, but not by the client's own words", async () => {
  const { spamAddress } = await import("../lib/spam-rules.ts");
  for (const p of ["pin-up-casino-kzt-payments", "bonus-1xbet-2025-benin-guide", "betify-casino-en-ligne"]) assert.ok(spamAddress(`https://a.example/${p}/`, "bottled water"), p);
  for (const p of ["what-is-a-bottle-preform", "how-to-start-a-bottled-water-distribution-business-in-india", "slot-machine-parts"]) assert.ok(!spamAddress(`https://a.example/${p}/`, "bottled water"), p);
  assert.ok(!spamAddress("https://a.example/casino-tables/", "casino tables and chairs"));
});
