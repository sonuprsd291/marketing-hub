import test from "node:test";
import assert from "node:assert/strict";
import { sopIntent, suggestVerdict, variantKey, groupVariants, clusterKeywords, normKw } from "../lib/seo-sop-keywords.ts";
import { profileFilter, readAvoid, offerMatch } from "../lib/seo-profile-rules.ts";
import { cleanFit, fitKey, fitPrompt } from "../lib/seo-fit-rules.ts";

const input = (antiOffer, extra = {}) => ({ name: "Acme Water", website: "https://acme.example", services: ["Paper water bottle", "Natural mineral water distributorship"], profile: { offerings: "Paper water bottle\nNatural mineral water", antiOffer, ...extra } });

test("never sell: close matches are caught, the client's own products are not", () => {
  const f = profileFilter(input("empty bottles\nbottle manufacturers"));
  for (const k of ["empty bottle", "empty water bottle", "bottle empty price", "blank bottles", "bottle manufacturers", "bottle manufacturing company", "water bottle maker in delhi", "bottle factory near me", "pet bottle producer"]) assert.equal(f(k)?.reason, "not_sold", k);
  for (const k of ["paper water bottle", "mineral water price", "bottled water supplier", "water bottle 500 ml"]) assert.equal(f(k), null, k);
  const g = profileFilter(input("We do not sell bottle or carton manufacturers"));
  assert.ok(g("bottle manufacturer")); assert.ok(g("carton maker")); assert.equal(g("water bottle"), null, "not every bottle");
  assert.equal(profileFilter(input("coffee maker"))("coffee factory tour"), null);
});

test("a never-sell term the client also sells is reported, not silently dropped", () => {
  const r = readAvoid(input("mineral water\nempty bottles"));
  assert.deepEqual(r.alsoSold, ["mineral water"]); assert.deepEqual(r.active.map((t) => t.term), ["empty bottle"]);
});

const inp = input("empty bottles"), ctx = { block: profileFilter(inp), areas: ["Delhi"], proof: "", matches: offerMatch({ ...inp, areas: ["Delhi"], segments: ["gyms"], alternatives: ["plastic bottle"] }) };
const k = (keyword, x = {}) => ({ keyword, searches: 900, volumeKnown: true, impressions: 50, serpShows: null, intent: sopIntent(keyword), ...x });

test("page one alone never keeps what the client may not sell", () => {
  const s = suggestVerdict(k("plastic water bottle", { pageOne: "the site is already on page one" }), ctx);
  assert.equal(s.verdict, "pending"); assert.match(s.why, /can't tell/);
  assert.equal(suggestVerdict(k("plastic water bottle", { live: { shows: "product", date: "3 Dec" } }), ctx).verdict, "pending");
  assert.equal(suggestVerdict(k("plastic water bottle uses", { intent: "informational" }), ctx).verdict, "hold");
  assert.equal(suggestVerdict(k("empty water bottle", { pageOne: "x" }), ctx).verdict, "exclude", "the profile comes first");
  for (const x of ["paper water bottle", "paper water bottle price in delhi", "mineral water supplier", "paper bottle for gyms"]) assert.equal(suggestVerdict(k(x, { pageOne: "on page one" }), ctx).verdict, "keep", x);
});

test("the AI's reading: no → exclude suggestion, yes → page one counts, a person's tag still works", () => {
  const no = suggestVerdict(k("plastic water bottle", { pageOne: "x", fit: { fit: "no", reason: "not_sold", why: "wants plastic bottles" } }), ctx);
  assert.deepEqual([no.verdict, no.reason, no.why], ["exclude", "not_sold", "AI: wants plastic bottles"]);
  assert.equal(suggestVerdict(k("eco water bottle", { pageOne: "x", fit: { fit: "yes", reason: null, why: "" } }), ctx).verdict, "keep");
  assert.equal(suggestVerdict(k("eco water bottle", { serpShows: "product" }), ctx).verdict, "keep");
  assert.equal(suggestVerdict(k("paper water bottle", { pageOne: "x", fit: { fit: "unsure", reason: null, why: "" } }), ctx).verdict, "pending");
});

test("Hindi searches get the right intent, in English and Hindi letters", () => {
  for (const x of ["alkaline water kya hota hai", "mineral water ke fayde", "paper bottle kaise banta hai", "alkaline water meaning in hindi", "मिनरल वाटर क्या है"]) assert.equal(sopIntent(x), "informational", x);
  for (const x of ["paani ki bottle kitne ki hai", "mineral water kimat"]) assert.equal(sopIntent(x), "commercial", x);
  assert.equal(sopIntent("paper bottle kahan milega"), "transactional");
  assert.equal(sopIntent("paper cups supplier"), "transactional");
  assert.equal(normKw("मिनरल वाटर क्या है?"), "मिनरल वाटर क्या है", "Hindi letters survive");
});

test("near-duplicates form one group led by the most searched; decisions are never hidden", () => {
  assert.equal(new Set(["Paper water bottle", "water paper bottle", "paper bottle for water", "paper water bottles"].map(variantKey)).size, 1);
  assert.notEqual(variantKey("paper water bottle price"), variantKey("paper water bottle")); assert.notEqual(variantKey("water box"), variantKey("water bottle"));
  const r = (id, keyword, searches, verdict = "pending", pageId = null) => ({ id, keyword, searches, impressions: 0, verdict, pageId, intent: "transactional", pages: [] });
  const rows = [r("a", "water paper bottle", 90), r("b", "paper water bottle", 1900), r("c", "paper bottle for water", 40), r("d", "paper water bottles", 10, "exclude")], g = groupVariants(rows);
  assert.deepEqual(g.map((x) => [x.head.id, x.others.map((o) => o.id)]), [["b", ["a", "c"]], ["d", []]]);
  assert.equal(clusterKeywords(rows).length, 1);
});

test("the AI's answer is checked before it is saved", () => {
  const words = ["one", "two", "three"], m = cleanFit({ items: [{ n: 1, fit: "yes", reason: "competitor", intent: "commercial", why: "x" }, { n: 2, fit: "no", reason: "made_up", intent: "nonsense", why: " a  b " }, { n: 2, fit: "yes" }, { n: 9, fit: "no" }, { n: 3, fit: "maybe" }] }, words, "K", "T");
  assert.deepEqual(m.get("one"), { fit: "yes", reason: null, why: "", intent: "commercial", key: "K", at: "T" });
  assert.deepEqual(m.get("two"), { fit: "no", reason: "not_sold", why: "a b", intent: null, key: "K", at: "T" });
  assert.equal(m.size, 2);
  for (const bad of [null, "x", {}, { items: "x" }, [null]]) assert.equal(cleanFit(bad, words, "K", "T").size, 0);
  assert.notEqual(fitKey({ antiOffer: "a" }, [{ name: "S" }]), fitKey({ antiOffer: "b" }, [{ name: "S" }])); assert.notEqual(fitKey({}, [{ name: "S" }]), fitKey({}, [{ name: "T" }]));
  assert.match(fitPrompt("Brand: X", [{ name: "S", segments: [], alternatives: ["plastic"], areas: [] }], ["a", "b"]), /not sold: plastic[\s\S]*1\. a\n2\. b/);
});
