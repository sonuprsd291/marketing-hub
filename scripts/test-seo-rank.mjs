import test from "node:test";
import assert from "node:assert/strict";
import { pickKeywords, serviceMatcher, canAdd, MAX_BLOCKED } from "../lib/seo-rank-rules.ts";
import { areaPhrases, suggestVerdict, sopIntent, PHRASES_PER_AREA, AREAS_WITH_EXTRAS } from "../lib/seo-sop-keywords.ts";

const svc = (id, name, extra = {}) => ({ id, name, segments: [], problems: [], alternatives: [], areas: [], ...extra });
const services = [svc("a", "Laptop repair"), svc("b", "Office chair")], match = serviceMatcher(services), free = { blocked: () => null };
const i = (keyword, searches) => ({ keyword, searches });

const names = (rows) => rows.map((k) => k.keyword), why = (r, reason) => names(r.skipped.filter((k) => k.reason === reason));

test("every service has its own queue, and the queues take turns", () => {
  const big = Array.from({ length: 50 }, (_, n) => i(`laptop repair ${"abcdefghij"[n % 10]}${n}x`, 9000 - n)), r = pickKeywords([{ serviceId: "a", ideas: [...big, i("cricket score", 900000)] }, { serviceId: "b", ideas: [i("office chairs", 10), i("chair for office", 20)] }], match, { ...free, max: 6, loose: 6 });
  assert.deepEqual(names(r.picked), ["laptop repair a0x", "chair for office", "laptop repair b1x", "office chairs", "laptop repair c2x", "laptop repair d3x"]);
  assert.deepEqual(why(r, "no_match"), ["cricket score"], "searches never make up for a missing match");
  assert.equal(why(r, "over_limit").length, 46); assert.equal(r.picked.length + r.blocked.length + r.skipped.length, 53, "nothing disappears without a reason");
});

test("inside a queue the most searched come first, and wider searches never crowd out the exact ones", () => {
  // A narrow product: few people search for it by name, very many for something near it.
  const m = serviceMatcher([svc("p", "Bamboo bottle")]), exact = Array.from({ length: 30 }, (_, n) => i(`bamboo bottle e${n}x`, 10 + n)), wide = Array.from({ length: 300 }, (_, n) => i(`steel bottle w${n}x`, 5000 + n));
  const r = pickKeywords([{ serviceId: "p", ideas: [...wide, ...exact] }], m, { ...free, max: 100 }), got = names(r.picked);
  assert.equal(got.filter((k) => k.startsWith("bamboo")).length, 30); assert.deepEqual(got.slice(0, 4), ["bamboo bottle e29x", "steel bottle w299x", "bamboo bottle e28x", "steel bottle w298x"]);
  assert.deepEqual(names(r.picked.slice(60)).map((k) => Number(k.match(/w(\d+)x/)[1])), Array.from({ length: 40 }, (_, n) => 269 - n), "then the wider ones by searches");
});

test("each search the team typed is a queue of its own, unless it only says more about one that is there", () => {
  const m = serviceMatcher(services, ["standing desk", "standing desk with drawers", "desk", "laptop repair for schools"]), t = (k) => m(k).topic;
  assert.equal(t("standing desk with drawers"), t("standing desk")); assert.notEqual(t("standing desk"), t("oak desk"), "one short word doesn't swallow a longer search"); assert.equal(m("standing desk").serviceId, null);
  assert.deepEqual([t("laptop repair for schools"), m("laptop repair for schools").serviceId], ["a", "a"], "more about a service: the same queue");
  const ideas = [...Array.from({ length: 40 }, (_, n) => i(`laptop repair k${n}z`, 900)), ...Array.from({ length: 40 }, (_, n) => i(`standing desk k${n}z`, 20))], r = pickKeywords([{ serviceId: null, ideas }], m, { ...free, max: 20 });
  assert.equal(r.picked.filter((k) => k.topic === "a").length, 10); assert.equal(r.picked.filter((k) => k.topic === t("standing desk")).length, 10, "a search without a service gets as many turns");
});

test("a word that several topics use decides nothing: those searches come after the topics", () => {
  const m = serviceMatcher([svc("a", "Laptop repair"), svc("b", "Printer repair"), svc("c", "Tablet repair")]), wide = Array.from({ length: 30 }, (_, n) => i(`bicycle repair k${n}z`, 90000)), own = ["laptop battery", "printer toner", "tablet screen"].flatMap((w) => Array.from({ length: 4 }, (_, n) => i(`${w} k${n}z`, 20)));
  assert.deepEqual(["laptop battery", "printer toner", "tablet screen"].map((k) => m(k, "a").serviceId), ["a", "b", "c"]); assert.equal(m("bicycle repair", "b").serviceId, "b", "it keeps the service it was found for");
  const r = pickKeywords([{ serviceId: "a", ideas: [...wide, ...own] }], m, { ...free, max: 15 });
  assert.equal(r.picked.slice(0, 12).filter((k) => k.keyword.includes("bicycle")).length, 0); assert.equal(r.picked.slice(12).filter((k) => k.keyword.includes("bicycle")).length, 3); assert.equal(why(r, "over_limit").length, 27);
});

test("keywords naming another place come after all the others, and say so when no place is left", () => {
  const near = Array.from({ length: 8 }, (_, n) => i(`laptop repair k${n}z`, 10)), far = [i("laptop repair in lucknow", 9000), i("office chair in lucknow", 8000), i("cricket in lucknow", 7000)], o = { ...free, loose: 1, away: (k) => k.includes("lucknow") };
  const full = pickKeywords([{ serviceId: "a", ideas: [...far, ...near] }], match, { ...o, max: 6 });
  assert.ok(full.picked.every((k) => !k.keyword.includes("lucknow"))); assert.deepEqual([why(full, "over_limit").length, why(full, "place"), why(full, "no_match")], [2, ["laptop repair in lucknow", "office chair in lucknow"], ["cricket in lucknow"]]); assert.ok(canAdd("place"));
  const room = pickKeywords([{ serviceId: "a", ideas: [...far, ...near] }], match, { ...o, max: 20 });
  assert.deepEqual(names(room.picked).slice(8), ["laptop repair in lucknow", "office chair in lucknow"], "with places left they are added, last");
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
  const two = serviceMatcher([svc("s", "Herbal soap distributorship"), svc("c", "Bamboo herbal candle distributorship")]), to = (k, asked) => two(k, asked).serviceId;
  assert.deepEqual([to("herbal candle dealers in pune", "s"), to("herbal soap agency", "c"), to("candle franchise", "s")], ["c", "s", "c"], "the words say which of two dealer services it is for"); assert.equal(to("herbal dealership", "c"), "c", "on a tie the one it was found for");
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

test("keywords already in the sheet use no place: every pull brings the next in line", () => {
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
