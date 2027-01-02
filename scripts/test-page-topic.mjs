/** Which page a search belongs to on a site with one page per city, brand or product. Every business here is made up. */
import test from "node:test";
import assert from "node:assert/strict";
import { betterPage, fight, isElsewhere, isNearMe, isPlacePage, otherPlace, overlap, ownWords, pageKind, siteTopics } from "../lib/page-topic-rules.ts";
import { cannibalization, pageKind as sameKind } from "../lib/seo-insights-math.ts";

const at = (slug) => `https://fix.test/${slug}`, ranked = (...list) => list.map(([slug, position]) => ({ page: at(slug), position })).sort((a, b) => a.position - b.position);
const REPAIR = ["", "boiler-repair-delhi", "boiler-repair-noida", "boiler-repair-pune", "acme-boiler-repair-delhi", "zenith-boiler-repair-delhi", "acme-boiler-repair-pune", "about", "blog/when-to-service-a-boiler"].map(at), repair = siteTopics(REPAIR);
const better = (query, slug, position, ...list) => betterPage(query, { page: at(slug), position }, ranked([slug, position], ...list), repair)?.page ?? null;

test("one list of page kinds", () => {
  assert.equal(sameKind, pageKind);
  for (const [url, kind] of [["https://a.test/", "home"], ["https://a.test/blogs/news/x", "article"], ["https://a.test/blog/x", "article"], ["https://a.test/products/x", "product"], ["https://a.test/collections/x", "category"], ["https://a.test/services/x", "page"]]) assert.equal(pageKind(url), kind, url);
});

test("near-me searches, also in Hindi; “near” in another sense is not one", () => {
  for (const q of ["boiler repair near me", "nearest boiler shop", "boiler repair nearby", "boiler repair in my area", "boiler repair mere paas", "मेरे पास boiler repair"]) assert.ok(isNearMe(q), q);
  for (const q of ["boiler repair delhi", "nearly new boilers", "boiler meaning"]) assert.ok(!isNearMe(q), q);
});

test("places are read from the addresses; a business in one city has no place pages", () => {
  assert.ok(isPlacePage(at("boiler-repair-noida"), repair)); assert.ok(!isPlacePage(at("about"), repair)); assert.ok(!isPlacePage(at(""), repair));
  const one = siteTopics(["", "boiler-repair-delhi", "boiler-service-delhi", "contact"].map(at));
  assert.ok(!isPlacePage(at("boiler-repair-delhi"), one), "every page is for the same city, so the city says nothing");
});

test("a place in the name of an article or a product makes no place page, unless the same page exists for another place", () => {
  const shop = siteTopics(["products/assam-tea", "products/darjeeling-tea-cup", "collections/tea", "blog/tea-gardens-of-assam"].map(at));
  assert.ok(!isPlacePage(at("products/assam-tea"), shop)); assert.ok(!isPlacePage(at("blog/tea-gardens-of-assam"), shop));
  const fares = siteTopics(["products/cake-delivery-delhi", "products/cake-delivery-mumbai", "products/candles"].map(at));
  assert.ok(isPlacePage(at("products/cake-delivery-delhi"), fares));
});

test("the page of another city is never the better place for a search, however high it ranks", () => {
  assert.equal(better("boiler repair near me", "boiler-repair-noida", 14, ["boiler-repair-pune", 3], ["boiler-repair-delhi", 5]), null);
  assert.equal(better("boiler repair noida", "boiler-repair-noida", 14, ["boiler-repair-delhi", 3]), null);
  assert.equal(better("boiler repair pune", "boiler-repair-noida", 14, ["boiler-repair-pune", 3]), at("boiler-repair-pune"), "the city the search names");
});

test("nor is the page of another brand, or one of several brands for a search that names none", () => {
  assert.equal(better("acme boiler repair delhi", "acme-boiler-repair-delhi", 12, ["zenith-boiler-repair-delhi", 5], ["boiler-repair-delhi", 6]), null);
  assert.equal(better("boiler repair delhi", "zenith-boiler-repair-delhi", 15, ["acme-boiler-repair-delhi", 5]), null, "two brand pages are equals here");
  assert.equal(better("boiler repair delhi", "zenith-boiler-repair-delhi", 15, ["acme-boiler-repair-delhi", 5], ["boiler-repair-delhi", 7]), at("boiler-repair-delhi"), "the general page is the right one");
});

test("on a site without city or brand pages the clearly better page still wins", () => {
  const site = siteTopics(["paper-cups", "blog/paper-cup-sizes", "paper-plates"].map(at)), ask = (query, slug, position, ...list) => betterPage(query, { page: at(slug), position }, ranked([slug, position], ...list), site)?.page ?? null;
  assert.equal(ask("paper cup sizes", "paper-cups", 11, ["blog/paper-cup-sizes", 6]), at("blog/paper-cup-sizes"));
  assert.equal(ask("paper cup sizes", "paper-cups", 7, ["blog/paper-cup-sizes", 6]), null, "one place higher is no clear difference");
  assert.equal(ask("paper cups", "paper-cups", 11, ["paper-plates", 6]), null, "the other page is about less of what is asked");
});

test("a search that names another place: the page for it, or none", () => {
  assert.deepEqual(otherPlace("boiler repair pune", at("boiler-repair-noida"), [], repair), { place: "pune", page: at("boiler-repair-pune") });
  assert.deepEqual(otherPlace("boiler repair jaipur", at("boiler-repair-noida"), [], repair), { place: "jaipur", page: null });
  assert.equal(otherPlace("boiler repair noida", at("boiler-repair-noida"), [], repair), undefined);
  assert.equal(otherPlace("boiler repair", at("boiler-repair-noida"), [], repair), undefined);
  assert.equal(otherPlace("boiler repair jaipur", at("about"), [], repair), undefined, "a general page may serve any place the site has no page for");
  assert.ok(isElsewhere("boiler repair pune", at("boiler-repair-noida"), repair)); assert.ok(!isElsewhere("boiler repair", at("boiler-repair-noida"), repair));
});

test("two names for one city, and a suburb, are the same place", () => {
  const site = siteTopics(["boiler-repair-gurgaon", "boiler-repair-bangalore", "boiler-repair-delhi"].map(at));
  assert.equal(otherPlace("boiler repair gurugram", at("boiler-repair-gurgaon"), [], site), undefined);
  assert.equal(otherPlace("boiler repair bengaluru", at("boiler-repair-delhi"), [], site).page, at("boiler-repair-bangalore"));
});

test("how two pages overlap", () => {
  const of = (q, a, b) => overlap(q, at(a), at(b), repair);
  assert.equal(of("boiler repair near me", "boiler-repair-delhi", "boiler-repair-pune"), "own_place");
  assert.equal(of("boiler repair", "boiler-repair-delhi", "boiler-repair-pune"), "own_place");
  assert.equal(of("boiler repair delhi", "boiler-repair-delhi", "boiler-repair-pune"), "other_place");
  assert.equal(of("boiler repair delhi", "acme-boiler-repair-delhi", "zenith-boiler-repair-delhi"), "own_topic");
  assert.equal(of("boiler repair delhi", "boiler-repair-delhi", "acme-boiler-repair-delhi"), "rivals");
  assert.equal(fight("boiler repair", at("boiler-repair-delhi"), at("boiler-repair-pune"), repair), false);
  assert.deepEqual(ownWords(at("acme-boiler-repair-delhi"), at("zenith-boiler-repair-delhi"), repair), ["acme"]);
});

// ─── Pages competing for a search (Keyword insights, the CSV, the connector) ───
const pq = (query, ...list) => list.map(([slug, position, impressions = 500, clicks = 10]) => ({ query, page: at(slug), position, impressions, clicks }));
const verdict = (...args) => { const [r] = cannibalization(pq(...args), { site: repair }); return r && { action: r.action, text: r.reason, weaker: r.weaker }; };
test("city pages shown for a near-me search are fine: nothing to merge", () => {
  const v = verdict("boiler repair near me", ["boiler-repair-delhi", 6], ["boiler-repair-pune", 9], ["boiler-repair-noida", 12]);
  assert.equal(v.action, "fine"); assert.equal(v.weaker, null); assert.match(v.text, /different places/);
});
test("the page of another city in front: sharpen, and it names the right page", () => {
  const v = verdict("boiler repair pune", ["boiler-repair-delhi", 6], ["boiler-repair-pune", 9]);
  assert.equal(v.action, "sharpen"); assert.match(v.text, /\/boiler-repair-pune/); assert.equal(v.weaker, null);
});
test("two brand pages: keep both", () => {
  const v = verdict("boiler repair delhi", ["acme-boiler-repair-delhi", 6], ["zenith-boiler-repair-delhi", 8]);
  assert.equal(v.action, "sharpen"); assert.match(v.text, /Keep both/); assert.match(v.text, /acme/); assert.match(v.text, /zenith/); assert.equal(v.weaker, null);
});
test("only two pages that do the same job are merged, and it says which one goes", () => {
  const site = siteTopics(["boiler-repair", "boiler-repair-service", "boiler-parts"].map(at));
  const [r] = cannibalization(pq("boiler repair", ["boiler-repair", 12], ["boiler-repair-service", 24, 300, 0]), { site });
  assert.equal(r.action, "merge"); assert.equal(r.weaker, at("boiler-repair-service"));
});
