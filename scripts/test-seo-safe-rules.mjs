import test from "node:test";
import assert from "node:assert/strict";
import { indexSite, matchExistingPage, topicKey, isArticle, redirectRisk, releaseWindows, freezeBlock, isFrozen, pageKeyOf, urlVariants, compareSearches } from "../lib/seo-safe-rules.ts";

const site = (paths) => indexSite(paths.map(([p, title]) => ({ url: `https://x.com${p}`, title })));
const bottles = site([
  ["/", "Custom Branded Water Bottles Manufacturer | X"], ["/hotel-water-bottles/", "Custom Water Bottles for Hotels | X"], ["/wedding-water-bottles/", "Wedding Water Bottles"],
  ["/corporate-water-bottles/", "Corporate Branded Water Bottles"], ["/water-bottles-pune/", "Custom Water Bottles in Pune"], ["/water-bottles-delhi/", "Custom Water Bottles in Delhi"],
  ["/event-water-bottles/", "Event Water Bottles"], ["/restaurant-water-bottles/", "Restaurant Water Bottles"], ["/water-bottles-surat/", "Water Bottles in Surat"],
  ["/blog/why-hotels-need-branded-water-bottles/", "Why hotels need branded water bottles"], ["/cart/", "Cart"],
]);
const at = (kw, intent = "transactional", s = bottles) => { const m = matchExistingPage(kw, intent, s); return m ? `${m.how} ${new URL(m.url).pathname}` : null; };

test("a search goes to the page the site already has, in whatever words", () => {
  assert.equal(at("hotel water bottles"), "match /hotel-water-bottles/");
  assert.equal(at("hotel branded water"), "match /hotel-water-bottles/");
  assert.equal(at("personalised water bottles for hotels"), "match /hotel-water-bottles/");
  assert.equal(at("water bottle for wedding"), "match /wedding-water-bottles/");
  assert.equal(at("water bottle supplier in pune"), "match /water-bottles-pune/");
  assert.equal(at("corporate water bottles price", "commercial"), "match /corporate-water-bottles/");
  assert.equal(at("custom water bottles manufacturer"), "match /");
});

test("no page for it stays a gap; another city or an article is never a match", () => {
  assert.equal(at("water bottles in jaipur"), null);
  assert.equal(at("hotel water bottles in jaipur"), "close /hotel-water-bottles/");
  assert.equal(at("gym water bottles"), null);
  assert.equal(at("why hotels need branded water", "informational"), "match /blog/why-hotels-need-branded-water-bottles/");
  const blogOnly = site([["/10-proven-health-benefits-of-drinking-alkaline-water-daily/", "10 health benefits of alkaline water"], ["/contact-us/", "Contact"]]);
  assert.equal(at("alkaline water", "transactional", blogOnly), "close /10-proven-health-benefits-of-drinking-alkaline-water-daily/");
  assert.equal(isArticle("https://x.com/the-rise-of-paper-bottle-manufacturers-in-india/"), true);
  assert.equal(isArticle("https://x.com/hotel-water-bottles/"), false);
});

test("near-identical searches share one new page; different ones don't", () => {
  const c = bottles.common, key = (k, intent = "transactional") => topicKey(k, c, intent);
  assert.equal(key("gym water bottles"), key("gym branded water"));
  assert.equal(key("gym water bottles"), key("gym water bottles price", "commercial"));
  assert.notEqual(key("gym water bottles"), key("spa water bottles"));
  assert.notEqual(key("gym water bottles"), key("gym water bottles", "informational"));
  assert.equal(key("water bottles"), null, "words every page has don't make a topic");
  const cups = new Set(["paper", "cup"]);
  assert.notEqual(topicKey("printed paper cups", cups, "transactional"), topicKey("paper cups", cups, "transactional"));
});

test("a redirect is safe only when the page has no clicks and no top-20 ranking", () => {
  const row = (query, clicks, impressions, position) => ({ query, clicks, impressions, position });
  assert.equal(redirectRisk([], true).level, "none");
  assert.equal(redirectRisk([row("a", 0, 500, 34)], true).level, "none");
  assert.equal(redirectRisk([row("a", 0, 3, 4)], true).level, "none", "a handful of impressions is chance");
  const kerala = redirectRisk([row("water supplier kerala", 0, 60, 5.3)], true);
  assert.equal(kerala.level, "loses"); assert.match(kerala.text, /1 top-20 ranking .*position 5\.3/);
  assert.match(redirectRisk([row("a", 1, 2, 60)], true).text, /1 click /);
  assert.equal(redirectRisk([], false).level, "unknown", "no data is never safe");
});

test("a changed page is frozen for four weeks, then compared over equal windows", () => {
  const w = releaseWindows("2026-12-15");
  assert.equal(w.freezeUntil, "2027-01-12");
  const days = (r) => (Date.parse(r.end) - Date.parse(r.start)) / 86400000 + 1;
  assert.equal(days(w.before), 28); assert.equal(days(w.after), 28);
  assert.ok(w.before.end < "2026-12-15" && w.after.start > "2026-12-15" && w.readyOn > w.after.end);
  const r = { changedOn: "2026-12-15", freezeUntil: w.freezeUntil, endedAt: null };
  assert.equal(freezeBlock(r, "h1", "Old", "2026-12-17"), null, "same release");
  assert.match(freezeBlock(r, "h1", "Old", "2026-12-22"), /frozen until 12 Jan/);
  assert.equal(freezeBlock(r, "title", "", "2026-12-22"), null, "a missing title can always be fixed");
  assert.equal(freezeBlock(r, "schema", "x", "2026-12-22"), null);
  assert.equal(freezeBlock({ ...r, endedAt: "2026-12-20" }, "h1", "Old", "2026-12-22"), null);
  assert.equal(freezeBlock(null, "h1", "Old", "2026-12-22"), null);
  assert.equal(isFrozen(r, "2027-01-12"), true); assert.equal(isFrozen(r, "2027-01-13"), false);
});

test("one page under every spelling of its address", () => {
  assert.equal(pageKeyOf("https://www.X.com/Hotels/"), pageKeyOf("http://x.com/hotels"));
  assert.notEqual(pageKeyOf("https://x.com/a"), pageKeyOf("https://x.com/b"));
  assert.ok(urlVariants("https://x.com/hotels").includes("https://www.x.com/hotels/"));
  assert.ok(urlVariants("https://x.com").includes("https://x.com/"));
  assert.deepEqual(compareSearches([{ query: "a", clicks: 1, impressions: 90, position: 6 }, { query: "b", clicks: 5, impressions: 90, position: 7 }], [{ query: "b", clicks: 1, impressions: 40, position: 31 }]), [{ query: "b", move: "7.0 → 31.0" }, { query: "a", move: "6.0 → not shown" }]);
});
