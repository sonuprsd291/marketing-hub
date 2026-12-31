import test from "node:test";
import assert from "node:assert/strict";
import { areasSay, areasServed, clientAreas, ownAreas, placesIn, readAreas, startAreas, withAreas } from "../lib/area-rules.ts";
import { applyEdit, servicesFrom } from "../lib/seo-research-edit.ts";
import { EDIT_BOXES, editSchema } from "../lib/seo-research-schema.ts";
import { whatIsWrong } from "../lib/form-text.ts";
import { makeSorter, sortKeywords, summarise, vocabularyOf } from "../lib/seo-research-rules.ts";
import { seedBatches } from "../lib/seo-seed-rules.ts";
import { PLACES, areaPhrases, outsideOf, ownPlaces, placeServed, splitList, suggestVerdict } from "../lib/seo-sop-keywords.ts";

const id = () => crypto.randomUUID(), who = { by: "Asha", at: "2026-12-31T10:00:00.000Z" }, env = { name: "Zebra Lamps", website: null, brand: [], synonyms: [], facts: {} };
const empty = (profile = {}) => ({ kws: {}, groups: {}, removed: {}, services: {}, profile, rules: [] });

test("a list is taken as typed, whatever separates it", () => {
  for (const t of ["Pune\nNashik\nNavi Mumbai", "Pune, Nashik, Navi Mumbai", "Pune; Nashik; Navi Mumbai", "Pune, Nashik and Navi Mumbai", "Pune & Nashik & Navi Mumbai", "1. Pune\n2) Nashik\n- Navi Mumbai", "Pune, Nashik, pune, Navi Mumbai"]) assert.deepEqual(readAreas(t), { places: ["Pune", "Nashik", "Navi Mumbai"], loose: false, left: [] }, t);
  assert.deepEqual(placesIn("nehru place, salt lake city, Sector 18, Okhla Industrial Area Phase 2, St. Mary's Island, U.P."), ["nehru place", "salt lake city", "Sector 18", "Okhla Industrial Area Phase 2", "St. Mary's Island", "U.P."]);
  assert.deepEqual(readAreas("Market Yard, Town Hall, Main Bazaar, Pune"), { places: ["Market Yard", "Town Hall", "Main Bazaar", "Pune"], loose: false, left: [] }, "names that start with an ordinary word"); assert.deepEqual(placesIn("Main Pune, Town Rohtak, main market"), ["Pune", "Rohtak"]);
  assert.deepEqual(placesIn("US, UK, UAE"), ["US", "UK", "UAE"]); assert.deepEqual(placesIn("दिल्ली, नोएडा"), ["दिल्ली", "नोएडा"]);
  assert.deepEqual(placesIn("Bengaluru, Bangalore"), ["Bengaluru", "Bangalore"], "both names are searched");
  for (const t of ["", "  ", null, undefined]) assert.deepEqual(readAreas(t), { places: [], loose: false, left: [] });
});

test("from sentences only place names are taken, never pieces of the sentence", () => {
  const cases = {
    "Retail in Pune, Goa and the North East; online across India; export heritage.": ["Pune", "Goa", "North East", "India"],
    "India, based in New Delhi (Hill Road). Remote clients across India. Also can cater abroad": ["India", "New Delhi", "Hill Road"],
    "Delhi NCR (head office Green Park) plus other partner centre cities.": ["Delhi NCR", "Green Park"], "Pune plus other ZLC centre cities": ["Pune"], "Goa only": ["Goa"], "Serves pune and nashik.": ["pune", "nashik"], "Delhi NCR primarily": ["Delhi NCR"],
    "All India delivery; 9 own centres plus 13 partner cities.": ["India"],
    "Mysuru (Mysore), Karnataka and Bengaluru primarily; teachers can travel to other locations in India.": ["Mysuru", "Mysore", "Karnataka", "Bengaluru", "India"],
    "Pan-India online shop, serving customers across metropolitan cities, Tier 1, Tier 2 and Tier 3 cities, subject to courier reach. Primary market: India. Focus on national search, local weather, Indian festivals and gifting.": ["India"],
    "We deliver in Rohtak, Sonipat, Panipat and all nearby towns.": ["Rohtak", "Sonipat", "Panipat"], "we deliver in rohtak, sonipat and nearby towns": ["rohtak", "sonipat"],
    "Cities we serve: Pune & Nashik": ["Pune", "Nashik"], "Delhi Noida Gurgaon": ["Delhi", "Noida", "Gurgaon"], "Within 20 km of Pune": ["Pune"], "Based in Panvel, we deliver to Vashi and Nerul.": ["Panvel", "Vashi", "Nerul"],
  };
  for (const [t, want] of Object.entries(cases)) { const r = readAreas(t); assert.deepEqual(r.places, want, t); assert.equal(r.loose, true, t); }
  assert.deepEqual(placesIn("Worldwide"), []); assert.deepEqual(readAreas("Pune, nearby towns").left, ["nearby towns"]); assert.deepEqual(readAreas("We serve Pune. Do not name Goa.").left, []);
});

test("a place the text says no to is never taken", () => {
  assert.deepEqual(placesIn("Pune, Nashik; no export"), ["Pune", "Nashik"]); assert.deepEqual(placesIn("We serve Pune and Nashik but not Goa"), ["Pune", "Nashik"]);
  assert.deepEqual(placesIn("We don't deliver to Goa. All of Kerala."), ["Kerala"]); assert.deepEqual(placesIn("All over India except Goa"), ["India"]);
  assert.deepEqual(placesIn("No export, only Goa and Kerala"), ["Goa", "Kerala"]); assert.deepEqual(placesIn("We export to Germany, France and Oman, not Qatar"), ["Germany", "France", "Oman"]);
});

const LONG = "India. Main publicly listed campus: Lake Towers, Hill Road, Kothrud, Pune, Maharashtra 411038; serves Pune and nearby Maharashtra. A separate Goa training centre was confirmed for one course; use Goa for that specific location and promote only confirmed local programmes there and nowhere else on the website. Do not claim a physical campus in Mumbai or any other city merely because ads target that area.";
test("a service can be added when the areas are written as a paragraph", () => {
  const areas = placesIn(LONG); assert.deepEqual(areas, ["India", "Pune", "Maharashtra", "Goa"]);
  const edit = { op: "service", id: id(), set: { name: "piano lessons", areas } }; assert.deepEqual(editSchema.parse(edit), edit);
  assert.deepEqual(Object.values(applyEdit(empty(), edit, env, who).state.services)[0].areas, areas);
  const all = servicesFrom(empty({ offerings: "Piano lessons\nGuitar lessons", markets: LONG }), id); assert.deepEqual(all.edits.map((e) => e.set.areas), [areas, areas]); editSchema.parse(all);
});

test("an entry that is too long is explained before anything is saved", () => {
  const add = (set) => () => applyEdit(empty(), { op: "service", id: id(), set: { name: "Piano lessons", ...set } }, env, who);
  assert.throws(add({ areas: ["Pune", "x".repeat(130)] }), /“Areas served” needs a list: one place per line/); assert.throws(add({ segments: Array.from({ length: 21 }, (_, i) => `Buyer ${i}`) }), /“Who buys it” takes up to 20 entries. This has 21/);
  assert.equal(applyEdit(empty(), { op: "service", id: id(), set: { name: "Piano lessons", areas: ["Pune", " Pune ", ""] } }, env, who).patch.length > 0, true);
});

test("a refused edit names the box and what fits in it", () => {
  const say = (v, schema = editSchema, boxes = EDIT_BOXES) => { const r = schema.safeParse(v); assert.equal(r.success, false); return whatIsWrong(r.error, v, boxes); };
  assert.equal(say({ op: "service", id: id(), set: { areas: ["Pune", `Lake ${"y".repeat(225)}`] } }), `One entry in “Areas served” is too long: 230 characters, and up to 120 fit. It starts with “Lake ${"y".repeat(35)}”. Put one entry per line.`);
  assert.equal(say({ op: "batch", edits: [{ op: "service", id: id(), set: { segments: Array(101).fill("a") } }] }), "“Who buys it” takes up to 100 entries. This has 101.");
  assert.equal(say({ op: "service", id: id(), set: { pillarUrl: "abc" } }), "“Main page” needs a full web address, starting with https://.");
  assert.equal(say({ op: "rule", word: "n".repeat(90), reason: "not_sold", on: true }), "“Always exclude” is too long: 90 characters, and up to 80 fit.");
  assert.equal(say({ op: "nope" }), null, "nothing a person can fix in a box");
});

test("what was read is shown before it is saved, and long areas never become searches", () => {
  assert.equal(areasSay(readAreas("Pune, nearby towns")), "Areas served: Pune. Left out, because they don't read as a place: nearby towns."); assert.equal(areasSay(readAreas("")), "Areas served: none yet.");
  const rows = areaPhrases([{ id: "s", name: "Piano lessons", segments: [], problems: [], alternatives: [], areas: ["Pune", "remote pupils across the whole country since 2010"] }]);
  assert.deepEqual([...new Set(rows.map((r) => r.area))], ["Pune"]);
});

// ─── What keyword research makes of it ──────────────────
const svc = (areas = [], more = {}) => ({ name: "Leather shoes", kind: "service", segments: [], problems: [], alternatives: [], areas, pillarUrl: null, sort: 0, ...more });
/** A client that sells leather shoes, with its areas in the profile, in its service, or both. */
const client = (markets, areas = [], keywords = []) => { const state = { ...empty({ offerings: "Leather shoes", markets }), services: { s1: svc(areas) }, kws: Object.fromEntries(keywords.map((k, i) => [`k${i}`, { k, v: "pending", l: [] }])) }; return { state, sorter: makeSorter(state, env, vocabularyOf(state)) }; };
const ABROAD = ["usa", "uk", "uae", "dubai", "australia", "canada", "singapore", "nepal", "bangladesh", "sri lanka", "pakistan", "china"], INDIAN = PLACES.filter((p) => p !== "india" && !ABROAD.includes(p));
/** Places a text rules out, by the sorting screen and by the older Suggest button. They have to agree. */
const ruledOut = (markets, areas = []) => {
  const { sorter } = client(markets, areas), read = clientAreas(markets, [{ areas }]), ctx = { block: () => null, areas: read.areas, outside: outsideOf(read.areas, read.typed), proof: "", matches: () => true };
  return PLACES.filter((p) => { const k = `leather shoes in ${p}`, a = sorter.block(k)?.reason === "location", b = suggestVerdict({ keyword: k, searches: 90, volumeKnown: true, impressions: 0, serpShows: null, intent: "commercial" }, ctx).reason === "location"; assert.equal(a, b, `${markets}: ${p}`); return a; });
};
/** Indian cities listed under “Names another city or state”. */
const elsewhere = (markets, areas = []) => { const { sorter } = client(markets, areas); return INDIAN.filter((p) => sorter.places.named(`leather shoes in ${p}`)?.other); };

test("a list goes to keyword research exactly as typed", () => {
  for (const t of ["Pune\nNashik\nPan India", "Delhi, Gurugram, All over India", "UP, MP", "nehru place, Pan-India", "Worldwide", "India", "Delhi NCR", "Rohtak Haryana", "Kothrud, Baner", "Zone5, Market Yard", ""]) assert.deepEqual(areasServed(t), { areas: splitList(t, 60), typed: true }, t);
  const saved = ["Pune", "salt lake city", "Pan India"]; assert.equal(ownAreas(saved), saved); assert.deepEqual(clientAreas("Pune, Goa", [{ areas: saved }]).areas, ["Pune", "salt lake city", "Pan India", "Goa"]);
});

test("a text that says all of India: no Indian city is another city, and none is ruled out", () => {
  for (const t of ["All India delivery; 4 own studios plus 6 partner towns.", "Pan-India web shop for buyers in big cities and small towns, wherever couriers reach. Main market: India. Focus on national search and gifting.",
    "India, based in New Delhi (Hill Road). Remote pupils all over India. We can travel abroad too", "New Delhi based studio serving all India", "Head office: Pune. We ship across India", "HQ Pune, clients all over India", "Pune (head office), serving all India", "Offices in Pune, Mumbai and Delhi, serving all India",
    "We sell Kolhapur chappals and Khurja pottery across India", "Made in Jaipur, sold across India", "We ship from Surat to all of India", "Based in Pune, serving customers nationwide", "We deliver to homes in every part of the country"]) {
    assert.deepEqual(elsewhere(t), [], t); assert.deepEqual(elsewhere("", splitList(t, 60)), [], `saved in the service: ${t}`); assert.deepEqual(ruledOut(t).filter((p) => INDIAN.includes(p)), [], t);
  }
  assert.ok(client("All India delivery; 4 own studios plus 6 partner towns.").sorter.places.named("leather shoes in dubai").other, "another country still is");
});

test("own places named beside India come first, and the rest is another city, never ruled out", () => {
  for (const [t, own] of [["Shops in Pune, Goa and the North East; online across India; long history of export.", ["pune", "goa", "guwahati"]], ["Showrooms in Pune and Mumbai, online across India", ["pune", "mumbai", "navi mumbai"]], ["Pune\nNashik\nPan India", ["pune"]]]) {
    const other = elsewhere(t); for (const p of own) assert.ok(!other.includes(p), `${t}: ${p}`); for (const p of ["lucknow", "chennai"]) assert.ok(other.includes(p), `${t}: ${p}`); assert.deepEqual(ruledOut(t), ABROAD, t);
  }
  assert.equal(client("Shops in Pune, Goa and the North East; online across India.").sorter.places.named("leather shoes in shillong").other, false, "a region covers its towns");
});

test("smaller towns, regions and short names are read in a text, where they stand like a place", () => {
  const cases = { "we serve homes in rohtak and sonipat within a day of booking": ["rohtak", "sonipat"], "Homes, offices and shops across the whole of Delhi NCR within 24 hours of a booking": ["Delhi NCR"], "all of Delhi-NCR region": ["Delhi-NCR"], "Shops all over UP, MP and Vidarbha get their order within three working days": ["UP", "MP", "Vidarbha"],
    "we work all over bombay and thane at no extra cost to you": ["bombay", "thane"], "Kolhapur, Sangli and Satara homes get free fitting within two working days": ["Kolhapur", "Sangli", "Satara"], "Rohtak-based": ["Rohtak"], "HQ Pune": ["Pune"], "Pune HQ": ["Pune"], "Set up in Pune, we go up to Nashik": ["Pune", "Nashik"],
    "We serve Vadodara, Anand and Nadiad homes within two working days": ["Vadodara", "Anand", "Nadiad"],
    // What is sold, where it is made, an address, a person and an everyday word are no places.
    "Our tea comes from Darjeeling and is sold in Pune": ["Pune"], "Pots made by hand in Khurja and sold to homes all over Delhi": ["Delhi"], "Founded by Anand, we serve every kind of home in Pune": ["Pune"], "We come to homes in Rohtak and Hisar for every fitting": ["Rohtak", "Hisar"],
    "We sell Khurja pottery and Bhadohi carpets in Pune only": ["Pune"], "our studio is next to the big metro station on Rohtak Road in Delhi": ["Delhi"], "we fit 5 hp motors and mp players for homes in Pune": ["Pune"], "We ship all over the world": [] };
  for (const [t, want] of Object.entries(cases)) assert.deepEqual(readAreas(t).places, want, t);
});

test("“UP”, a region, “Nationwide” and “Bharat” cover their cities: none of them is ruled out", () => {
  const free = { UP: ["noida", "agra", "lucknow", "kanpur", "varanasi", "meerut", "ghaziabad"], "U.P., M.P.": ["agra", "indore", "bhopal"], Vidarbha: ["nagpur"], "J&K": ["jammu", "srinagar"], Tricity: ["chandigarh"], "We serve Noida and UP": ["noida", "agra"], Nationwide: INDIAN, Bharat: INDIAN, "Pune, Nationwide": INDIAN, "All over the country": INDIAN, Worldwide: PLACES, "India, Worldwide": PLACES, "India, UAE": [...INDIAN, "uae", "dubai"], "India, Nepal, Bangladesh": [...INDIAN, "nepal", "bangladesh"] };
  for (const [t, places] of Object.entries(free)) for (const areas of [[], splitList(t, 60)]) { const out = ruledOut(areas.length ? "" : t, areas); assert.deepEqual(places.filter((p) => out.includes(p)), [], t); }
  assert.ok(ruledOut("UP").includes("pune") && ruledOut("Vidarbha").includes("mumbai") && ruledOut("India, UAE").includes("canada"), "other places still are");
});

test("India beside other countries, or beside a name the Hub doesn't know: every Indian city is served", () => {
  for (const t of ["India, UAE", "India, Nepal, Bangladesh", "India and Nepal", "Nehru Place, Pan India", "India, Worldwide", "Worldwide", "Nationwide"]) assert.deepEqual(elsewhere(t), [], t);
  const p = ownPlaces(["India", "UAE"]); assert.equal(p.named("shoes in dubai").other, false); assert.equal(p.named("shoes in canada").other, true);
});

test("the rule for places never rules out more than the short lists do, however the areas are written", () => {
  const texts = ["We serve Pune and Nashik but not Goa", "Based in Panvel, we deliver to Vashi and Nerul.", "Our tea comes from Darjeeling and is sold in Pune", "Pan India (except J&K)", "Delhi NCR (head office Lake View) plus other partner towns.", "World Trade Park, Jaipur", "Pune – Mumbai – Nashik", "Homes and offices near our shop", "Tier 2 cities", LONG, "UP", "Kolhapur", "Punjab, HP, J&K", "Delhi\nGurugram\nNoida", "Dubai", "South India"];
  for (const t of texts) for (const areas of [[], splitList(t, 60)]) for (const p of ruledOut(areas.length ? "" : t, areas)) assert.equal(placeServed(p, splitList(t, 60)), false, `${t}: ${p}`);
  assert.ok(!ruledOut("We serve Pune and Nashik but not Goa").includes("goa"), "a doubt never excludes"); assert.ok(elsewhere("We serve Pune and Nashik but not Goa").includes("goa"), "but a person finds it with the other cities"); assert.deepEqual(ruledOut("Tier 2 cities"), [], "no place named, so nothing to go by");
});

test("pieces of a sentence saved in a service are read as the text they came from", () => {
  const text = "India, based in New Delhi (Hill Road). Remote pupils all over India. We can travel abroad too", saved = splitList(text); assert.equal(saved.length, 2); assert.deepEqual(ownAreas(saved), ["India"]);
  assert.deepEqual(ownAreas(["Pune", "Nehru Place", "remote pupils across the whole country since 2010"]), ["Pune", "Nehru Place", "Nationwide"]);
  // Searches: never “in nationwide”, and a place inside the text gets its own.
  const rows = (areas) => [...new Set(areaPhrases(withAreas([{ id: "s", ...svc(areas) }])).map((r) => r.area))]; assert.deepEqual(rows(["based in Pune", "serving customers nationwide"]), []); assert.deepEqual(rows(["Showrooms in Pune and Mumbai", "online orders across the whole country"]), ["Pune", "Mumbai"]);
  const seeds = seedBatches([{ id: "s", ...svc(["Showrooms in Pune and Mumbai with free fitting"]) }], []).batches.flatMap((b) => b.seeds); assert.ok(seeds.includes("leather shoes in pune")); assert.ok(!seeds.some((x) => x.includes("showrooms")));
  // The list of what is still missing names places, not pieces.
  const { state, sorter } = client("", ["Pune", "remote pupils across the whole country since 2010"], ["leather shoes in goa"]), sum = summarise(state, sortKeywords(state, sorter, env), sorter, env); assert.deepEqual(sum.gaps.map((g) => g.area), [null, "Pune"]);
});

test("a new service starts with the places research uses", () => {
  assert.deepEqual(startAreas("India, based in New Delhi (Hill Road). Remote pupils all over India. We can travel abroad too"), ["India"]); assert.deepEqual(startAreas("Pune\nNashik\nPan India"), ["Pune", "Nashik", "India"]); assert.deepEqual(startAreas(LONG), placesIn(LONG)); assert.deepEqual(startAreas("Based in Pune, serving customers nationwide"), []);
  const all = servicesFrom(empty({ offerings: "Piano lessons", markets: "New Delhi based studio serving all India" }), id); assert.deepEqual(all.edits[0].set.areas, ["India"]);
});

test("fast enough for a client with many services and areas", () => {
  const towns = Array.from({ length: 60 }, (_, i) => `Lakeside Town ${String.fromCharCode(65 + (i % 26))}${i}`), all = Array.from({ length: 40 }, () => ({ areas: towns })), t = performance.now(); assert.equal(clientAreas(towns.join("\n"), all).areas.length, 60); assert.ok(performance.now() - t < 1500);
});
