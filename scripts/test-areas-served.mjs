import test from "node:test";
import assert from "node:assert/strict";
import { areasSay, placesIn, readAreas } from "../lib/area-rules.ts";
import { applyEdit, servicesFrom } from "../lib/seo-research-edit.ts";
import { EDIT_BOXES, editSchema } from "../lib/seo-research-schema.ts";
import { whatIsWrong } from "../lib/form-text.ts";
import { areaPhrases } from "../lib/seo-sop-keywords.ts";

const id = () => crypto.randomUUID(), who = { by: "Asha", at: "2026-12-31T10:00:00.000Z" }, env = { name: "Zebra Lamps", website: null, brand: [], synonyms: [], facts: {} };
const empty = (profile = {}) => ({ kws: {}, groups: {}, removed: {}, services: {}, profile, rules: [] });

test("a list is taken as typed, whatever separates it", () => {
  for (const t of ["Pune\nNashik\nNavi Mumbai", "Pune, Nashik, Navi Mumbai", "Pune; Nashik; Navi Mumbai", "Pune, Nashik and Navi Mumbai", "Pune & Nashik & Navi Mumbai", "1. Pune\n2) Nashik\n- Navi Mumbai", "Pune, Nashik, pune, Navi Mumbai"]) assert.deepEqual(readAreas(t), { places: ["Pune", "Nashik", "Navi Mumbai"], loose: false, left: [] }, t);
  assert.deepEqual(placesIn("nehru place, salt lake city, Sector 18, Okhla Industrial Area Phase 2, St. Mary's Island, U.P."), ["nehru place", "salt lake city", "Sector 18", "Okhla Industrial Area Phase 2", "St. Mary's Island", "U.P."]);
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
