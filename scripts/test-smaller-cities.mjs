import test from "node:test";
import assert from "node:assert/strict";
import { AREA_SHORT, PART_OF, TOWNS_IN, TOWN_NAMES, TOWN_WORDS } from "../lib/india-towns.ts";
import { CITIES_IN, PLACES, SAME_CITY, STATES, ownPlaces, placeServed } from "../lib/seo-sop-keywords.ts";
import { excludeFor, makeSorter, needOf, NO_FACTS, ruleWords, sortKeywords, vocabularyOf } from "../lib/seo-research-rules.ts";
import { emptyKw } from "../lib/seo-research-edit.ts";
import { pickKeywords, serviceMatcher } from "../lib/seo-rank-rules.ts";

/** true: another place, false: the client's own, null: names no place. */
const read = (areas, sells = ["Clay cups"]) => { const p = ownPlaces(areas, sells); return (keyword) => p.named(keyword)?.other ?? null; };
const each = (f, list, want) => { for (const k of list) assert.equal(f(k), want, k); };
const everyTown = [...new Set([...Object.values(TOWNS_IN).flat(), ...TOWN_NAMES.flat()])];

test("the list is tidy: small letters, no town twice in a state, one meaning per name", () => {
  const kinds = Object.values(TOWN_WORDS), all = kinds.flat();
  for (const n of [...all, ...Object.keys(TOWNS_IN)]) assert.match(n, /^[a-z]+(?:[ &][a-z]+)*$/);
  assert.equal(new Set(all).size, all.length, `two meanings: ${all.filter((n, i) => all.indexOf(n) !== i)}`);
  for (const [at, towns] of Object.entries(TOWNS_IN)) assert.equal(new Set(towns).size, towns.length, at);
  const names = TOWN_NAMES.flat(); assert.equal(new Set(names).size, names.length, `in two groups: ${names.filter((n, i) => names.indexOf(n) !== i)}`);
  const known = new Set([...PLACES, ...STATES, ...SAME_CITY.flat(), ...Object.values(CITIES_IN).flat()]); assert.deepEqual(all.filter((n) => known.has(n) && !STATES.includes(n)), [], "already in the short lists");
  for (const n of [...Object.values(AREA_SHORT), ...Object.values(PART_OF)]) assert.ok(TOWNS_IN[n] || known.has(n), n);
  assert.ok(everyTown.length > 850);
});

test("every town is found after “in”, and its state, region or big city covers it", () => {
  const elsewhere = ownPlaces(["Ferndale"]);
  for (const n of everyTown) assert.deepEqual(elsewhere.named(`clay cups in ${n}`), { place: n, other: true }, n);
  for (const [at, towns] of Object.entries(TOWNS_IN)) { const own = read([at]); for (const n of towns) assert.equal(own(`clay cups in ${n}`), false, `${n} is in ${at}`); }
  for (const names of TOWN_NAMES) for (const n of names) { const own = read([n]); each(own, names.map((m) => `clay cups in ${m}`), false); }
});

test("a town counts wherever it stands, unless its name means something else too", () => {
  const f = read(["Lucknow"]);
  each(f, ["clay cups gwalior", "clay cups in gwalior", "gwalior clay cups", "clay cups gwalior price", "clay cups in tamilnadu", "clay cups j&k", "clay cups in bodh gaya"], true);
  // A cloth, a dish, a trip: a place after “in” or as the last word, a product before one.
  each(f, ["clay cups in patiala", "clay cups patiala", "patiala city clay cups", "patiala me clay cups"], true);
  each(f, ["patiala suit", "panipat blankets", "davangere benne dosa near me", "tirunelveli halwa", "shimla mirch price", "manali trip cost"], null);
  // Everyday words and names: only after “in”.
  each(f, ["clay cups in gaya", "cafe near anand", "shops at pali"], true);
  each(f, ["laptop kharab ho gaya", "pani puri near me", "anand sweets", "easy mandla art", "charlie munger books", "12th ke baad clay course", "clay cups gaya"], null);
});

test("an address named after a town isn't that town", () => {
  each(read(["Delhi"]), ["clay cups rohtak road", "clay cups in rajouri garden", "clay cups anand vihar", "clay cups in patiala house", "clay cups in khanna market"], null);
  each(read(["Bengaluru"]), ["clay cups hosur main road", "clay cups in gandhinagar"], null); each(read(["Haridwar"]), ["clay cups near har ki pauri"], null);
  // Some towns share their name with a part of a big city. For a client there, the name means that part.
  assert.equal(read(["Delhi"])("clay cups in chhatarpur"), null); assert.equal(read(["Delhi NCR"])("clay cups nawada bihar"), true, "the state says which one"); assert.equal(read(["Agra"])("clay cups in chhatarpur"), true);
});

test("areas are read the way clients write them", () => {
  for (const up of ["UP", "U.P.", "u. p", "Kanpur, UP", "Uttar Pradesh"]) { const f = read([up]); each(f, ["clay cups unnao", "clay cups in agra", "clay cups uttar pradesh"], false); assert.equal(f("clay cups gwalior"), true, up); }
  const near = read(["Mumbai"]); each(near, ["clay cups in kalyan", "clay cups panvel", "clay cups mira road", "clay cups maharashtra"], false); each(near, ["clay cups nashik", "clay cups in pali"], true);
  const region = read(["Vidarbha", "North East"]); each(region, ["clay cups akola", "clay cups nagpur", "clay cups silchar", "clay cups in gangtok"], false); assert.equal(region("clay cups nanded"), true);
  assert.equal(read(["Delhi", "Pan India"])("clay cups gwalior"), true, "“Pan India” beside cities means the cities come first");
  const nation = read(["India"]); assert.equal(nation("clay cups gwalior"), false); assert.equal(nation("clay cups dubai"), true); assert.equal(read([])("clay cups gwalior"), null);
});

test("a town served makes its state an own place, but not its neighbours", () => {
  const f = read(["Rohtak"]); each(f, ["clay cups rohtak", "clay cups haryana", "clay cups rohtak to delhi"], false); each(f, ["clay cups hisar", "clay cups delhi", "clay cups bihar"], true);
  each(read(["Kalyan", "Dombivli"]), ["clay cups in mumbai", "clay cups maharashtra"], false);
  const two = read(["Hamirpur"]); assert.equal(two("clay cups in hamirpur"), false); each(two, ["clay cups uttar pradesh", "clay cups himachal pradesh"], true);
  const own = read(["Sector 14 Ferndale"]); assert.equal(own("clay cups sector 14 ferndale near rohtak"), false, "an own area no list knows"); assert.equal(own("clay cups rohtak"), true);
});

test("what the client sells is no place, also when it is booked by the town's name", () => {
  each(read(["Delhi"], ["Darjeeling tea"]), ["tea in darjeeling", "darjeeling tea"], null); assert.equal(read(["Delhi"], ["Darjeeling tea"])("darjeeling tea shop gwalior"), true);
  const trips = read(["Delhi"], ["Kerala tour packages", "Odisha trips"]); each(trips, ["resorts in munnar", "hotels in puri", "hotels in kerala"], null); each(trips, ["resorts in manali", "hotels in thrissur"], true);
});

test("smaller cities come last in a pull, like the big ones", () => {
  const services = [{ id: "s", name: "Clay cup", segments: [], problems: [], alternatives: [], areas: ["Delhi"] }], places = ownPlaces(["Delhi"], ["Clay cup"]), i = (keyword, searches) => ({ keyword, searches });
  const r = pickKeywords([{ serviceId: null, ideas: [i("clay cup in kolhapur", 900), i("clay cup mumbai", 800), i("clay cup online", 50), i("clay cup delhi", 40), i("kolhapur clay cup", 30)] }], serviceMatcher(services), { blocked: () => null, away: (k) => !!places.named(k)?.other, max: 3 });
  assert.deepEqual(r.picked.map((k) => k.keyword), ["clay cup online", "clay cup delhi", "kolhapur clay cup"]); assert.deepEqual(r.skipped.map((k) => k.keyword), ["clay cup in kolhapur", "clay cup mumbai"]);
});

test("nothing is excluded or grouped by the list: it only sorts what a person reads", () => {
  const env = { name: "Clayworks", website: "https://clayworks.example", brand: ["clayworks"], synonyms: [], facts: {} }, words = ["wall art in kolhapur", "wall art in ferndale", "wall art in chennai", "wall art"];
  const s = { kws: {}, groups: {}, removed: {}, services: { s1: { name: "Clay cup", kind: "product", segments: [], problems: [], alternatives: [], areas: ["Pune"], pillarUrl: null, sort: 0 } }, profile: { offerings: "Clay cup", antiOffer: "", competitors: "" }, rules: [] };
  words.forEach((k, i) => { s.kws[`k${i}`] = emptyKw(k, env); env.facts[`k${i}`] = { ...NO_FACTS, n: 100 - i, known: true, src: ["planner"] }; });
  const sorter = makeSorter(s, env, vocabularyOf(s)), groups = sortKeywords(s, sorter, env), g = (n) => groups.find((x) => x.ids.includes(`k${n}`));
  assert.deepEqual([0, 1, 2].map((n) => sorter.block(words[n])?.reason ?? null), [null, null, "location"]); assert.deepEqual([g(0).tab, g(0).area, g(0).sug.v], [g(1).tab, g(1).area, g(1).sug.v], "read like a place the Hub doesn't know"); assert.equal(g(0).tab, "needs");
  assert.deepEqual([needOf(g(0), s, sorter), needOf(g(1), s, sorter), needOf(g(3), s, sorter)], ["place", "other", "other"]);
  assert.deepEqual(ruleWords(g(0), s, sorter), ["kolhapur"], "offered to a person, never set"); assert.equal(excludeFor(g(0), s, sorter), "location");
  assert.equal(placeServed("kolhapur", ["Maharashtra"]), false, "the rules that do exclude keep to the short lists");
});

test("fast enough for a long list and a client with many areas", () => {
  const areas = Array.from({ length: 80 }, (_, n) => `${everyTown[n * 7]}, area ${n}`), p = ownPlaces(areas, ["Clay cups"]), list = Array.from({ length: 5000 }, (_, n) => `clay cups ${n % 3 ? "in " : ""}${everyTown[n % everyTown.length]} ${n}`), t = performance.now();
  for (const k of list) p.named(k); assert.ok(performance.now() - t < 3000, `${Math.round(performance.now() - t)} ms`);
});
