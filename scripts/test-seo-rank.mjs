import test from "node:test";
import assert from "node:assert/strict";
import { pickKeywords, serviceMatcher, canAdd, MAX_BLOCKED } from "../lib/seo-rank-rules.ts";
import { areaPhrases, suggestVerdict, sopIntent, PHRASES_PER_AREA, AREAS_WITH_EXTRAS } from "../lib/seo-sop-keywords.ts";

const svc = (id, name, extra = {}) => ({ id, name, segments: [], problems: [], alternatives: [], areas: [], ...extra });
const services = [svc("a", "Laptop repair"), svc("b", "Office chair")], match = serviceMatcher(services), free = { blocked: () => null };
const i = (keyword, searches) => ({ keyword, searches });

test("match to the services comes before searches, and the limit is shared across services", () => {
  const big = Array.from({ length: 50 }, (_, n) => i(`laptop repair ${"abcdefghij"[n % 10]}${n}x`, 9000 - n)), r = pickKeywords([{ serviceId: "a", ideas: [...big, i("cricket score", 900000)] }, { serviceId: "b", ideas: [i("office chairs", 10), i("chair for office", 20)] }], match, { ...free, max: 6, loose: 6 });
  assert.equal(r.picked.length, 6); assert.deepEqual(r.picked.filter((k) => k.serviceId === "b").map((k) => k.keyword), ["chair for office", "office chairs"]);
  assert.ok(!r.picked.some((k) => k.keyword === "cricket score")); assert.equal(r.skipped.find((k) => k.keyword === "cricket score").reason, "no_match");
  assert.equal(r.skipped.filter((k) => k.reason === "over_limit").length, 46);
  assert.equal(r.picked.length + r.blocked.length + r.skipped.length, 53, "nothing disappears without a reason");
});

test("the order Google answers in changes nothing", () => {
  const ideas = Array.from({ length: 40 }, (_, n) => i(`laptop repair k${n}z`, (n % 4) * 10 + 10)), run = (x) => pickKeywords([{ serviceId: "a", ideas: x }], match, { ...free, max: 15 }).picked.map((k) => k.keyword);
  assert.deepEqual(run(ideas), run([...ideas].reverse()));
});

test("every skipped keyword has its reason; blocked ones name the rule and use no slot", () => {
  const ideas = [i("laptop repair shop", 50), i("laptop repair course", 900), i("laptop repair rare", null), i("laptop repair zero", 0)];
  const r = pickKeywords([{ serviceId: "a", ideas }], match, { blocked: (k) => (k.includes("course") ? "“course” is on the list." : null), max: 1 });
  assert.deepEqual([r.picked.map((k) => k.keyword), r.blocked.map((k) => k.keyword)], [["laptop repair shop"], ["laptop repair course"]]);
  assert.deepEqual(r.skipped.map((k) => k.reason), ["no_searches", "no_searches"]);
  const many = pickKeywords([{ serviceId: "a", ideas: Array.from({ length: MAX_BLOCKED + 5 }, (_, n) => i(`laptop repair course k${n}z`, 5)) }], match, { blocked: () => "rule" });
  assert.equal(many.skipped.length, 5); assert.ok(many.skipped.every((k) => k.reason === "blocked" && k.why === "rule" && canAdd(k.reason)));
});

test("a keyword goes to the service it matches; a business that wants dealers gets dealer searches", () => {
  assert.equal(match("office chairs near me", "a").serviceId, "b"); assert.equal(match("repairing laptops").score, 3); assert.equal(match("cricket").score, 0);
  const m = serviceMatcher([svc("d", "Herbal soap distributorship")]);
  assert.equal(m("soap dealership").score, 3); assert.equal(m("herbal soap").score, 3); assert.equal(m("soap agency in pune").score, 3); assert.equal(m("car dealership").score, 0);
});

test("every service gets its main phrase in every area; extras stop at a few per area", () => {
  const areas = Array.from({ length: 80 }, (_, n) => `Town${n}`), list = areaPhrases([svc("a", "Laptop repair", { areas: ["Pune", "Nashik"] }), svc("b", "Office chair", { kind: "product", areas })]);
  for (const a of areas) assert.ok(list.some((x) => x.keyword === `office chair in ${a.toLowerCase()}`), a);
  assert.equal(list.filter((x) => x.area === "Town3").length, 1, `over ${AREAS_WITH_EXTRAS} areas: main phrase only`);
  assert.equal(list.filter((x) => x.area === "Pune").length, PHRASES_PER_AREA); assert.equal(new Set(list.map((x) => x.keyword)).size, list.length);
  assert.ok(areaPhrases([svc("d", "Herbal soap distributorship", { areas: ["Pune"] })]).some((x) => x.keyword === "herbal soap distributorship in pune"));
  assert.deepEqual(areaPhrases([svc("a", "Laptop repair")]), []);
});

test("a local phrase without searches is never suggested for exclusion; an allowed keyword isn't either", () => {
  const ctx = { block: (k) => (k.includes("used") ? { reason: "not_sold", why: "x", rule: "used" } : null), areas: ["Pune"], proof: "" }, k = (keyword, x) => ({ keyword, searches: null, volumeKnown: true, impressions: 0, serpShows: null, intent: sopIntent(keyword), ...x });
  assert.equal(suggestVerdict(k("laptop repair in pune", {}), ctx).verdict, "exclude"); assert.equal(suggestVerdict(k("laptop repair in pune", { local: true }), ctx).verdict, "hold");
  assert.equal(suggestVerdict(k("used laptop repair", { searches: 50 }), ctx).verdict, "exclude"); assert.notEqual(suggestVerdict(k("used laptop repair", { searches: 50, allowed: true }), ctx).verdict, "exclude");
});

test("keywords already in the sheet use no place: every pull brings the next best", () => {
  const ideas = Array.from({ length: 25 }, (_, n) => i(`laptop repair k${n}z`, 100 - n)), have = new Set(), counts = [];
  for (let run = 0; run < 4; run++) {
    const r = pickKeywords([{ serviceId: "a", ideas }], match, { ...free, max: 10, known: (k) => have.has(k) });
    assert.equal(r.known.length, have.size); assert.equal(r.picked.length + r.known.length + r.skipped.length, 25, "nothing disappears");
    counts.push([r.picked.length, r.skipped.length]); for (const k of r.picked) have.add(k.keyword);
  }
  assert.deepEqual(counts, [[10, 15], [10, 5], [5, 0], [0, 0]]);
});

test("pulling again doesn't fill the sheet with weak matches or ruled-out keywords", () => {
  const weak = Array.from({ length: 20 }, (_, n) => i(`cricket score k${n}z`, 50)), o = { ...free, max: 10, loose: 4 };
  const one = pickKeywords([{ serviceId: "a", ideas: weak }], match, o), have = new Set(one.picked.map((k) => k.keyword));
  assert.equal(one.picked.length, 4); assert.equal(pickKeywords([{ serviceId: "a", ideas: weak }], match, { ...o, known: (k) => have.has(k) }).picked.length, 0);
  const off = Array.from({ length: MAX_BLOCKED + 5 }, (_, n) => i(`laptop repair course k${n}z`, 5)), rule = { blocked: () => "rule" }, first = new Set(pickKeywords([{ serviceId: "a", ideas: off }], match, rule).blocked.map((k) => k.keyword));
  assert.equal(pickKeywords([{ serviceId: "a", ideas: off }], match, { ...rule, known: (k) => first.has(k) }).blocked.length, 0);
});
