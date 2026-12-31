import test from "node:test";
import assert from "node:assert/strict";
import { cleanSynonyms, makeReader, oneSlip } from "../lib/seo-group-rules.ts";
import { planMap, tooManyNew } from "../lib/seo-map-rules.ts";
import { applyEdit, emptyState } from "../lib/seo-map-edit.ts";

const kw = (keyword, searches = 100, o = {}) => ({ keyword, searches, volumeKnown: searches !== null, impressions: 0, position: null, gscPage: null, intent: "transactional", serviceId: null, priority: "high", ...o });
const page = (host) => (path, title = "", h1 = "") => ({ id: `s:${path}`, url: `https://${host}${path}`, title, h1 });
const svc = (name, kind = "product", pillarUrl = null) => ({ id: `svc:${name}`, name, kind, pillarUrl });
function client({ name, host, areas, services, site, keywords, synonyms }) {
  const reader = makeReader({ brand: [name, host.split(".")[0]], areas, services, synonyms, vocabulary: [...site.flatMap((p) => [p.title, p.h1]), ...keywords.map((k) => k.keyword)] });
  const plan = (state = emptyState(), ks = keywords) => planMap({ keywords: ks, site, services, state, idFor: (k) => `new:${k}` }, reader);
  const r = plan(), on = (k) => { const id = r.state.kw[k]; return id === undefined ? undefined : id; };
  return { reader, plan, r, on, env: { site: new Map(site.map((p) => [p.id, p])), size: (k) => keywords.find((x) => x.keyword === k)?.searches ?? 0 } };
}
const shopSite = ((p) => [
  p("/", "Oak & Loom | Handmade home goods", "Handmade home goods"), p("/collections/cotton-rugs", "Cotton Rugs Online | Oak & Loom", "Cotton Rugs"), p("/products/round-jute-rug", "Round Jute Rug", "Round Jute Rug"),
  p("/collections/table-lamps", "Table Lamps", "Table Lamps"), p("/blogs/news/how-to-clean-a-cotton-rug", "How to clean a cotton rug", "How to clean a cotton rug"), p("/blogs/news/best-table-lamps-for-reading", "Best table lamps for reading", ""),
  p("/collections/cushion-covers", "Cushion Covers", "Cushion Covers"), p("/pages/become-a-stockist", "Become a stockist", "Become a stockist"), p("/pages/contact", "Contact", ""), p("/pages/about", "About Oak & Loom", ""),
])(page("oakandloom.example"));
const shop = client({ name: "Oak & Loom Pvt Ltd", host: "oakandloom.example", areas: ["India"], services: [svc("Cotton rugs"), svc("Table lamps"), svc("Cushion covers")], site: shopSite, synonyms: [["rug", "carpet"]], keywords: [
  kw("cotton rugs", 900), kw("cotton rug", 700), kw("rugs cotton", 50), kw("rug of cotton price", 90), kw("buy cotton rugs online", 210), kw("cotton rug 4x6 feet", 60), kw("coton rugs", 20), kw("cotton carpet", 300), kw("cotton rugs for living room", 170),
  kw("round jute rug", 400), kw("jute rug round", 40), kw("table lamp", 1200), kw("table lamps for bedroom", 500), kw("best table lamps", 260, { intent: "commercial" }), kw("top table lamp brands", 90, { intent: "commercial" }),
  kw("how to clean cotton rug", 140, { intent: "informational" }), kw("how do i clean a cotton rug", 30, { intent: "informational" }), kw("oak and loom", 80), kw("oak & loom reviews", 20), kw("cushion cover", 800), kw("cushion covers set of 5", 90),
  kw("rug dealership", 40), kw("linen curtains", 600), kw("linen curtain price", 80), kw("linen curtains for bedroom", 0), kw("wool throw blanket", 0),
] });
const local = client({ name: "FixRight Laptop Care", host: "fixright.example", areas: ["Pune", "Mumbai"], services: [svc("Laptop repair", "service"), svc("Data recovery", "service")], site: ((p) => [
  p("/", "FixRight | Laptop repair in Pune and Mumbai", "Laptop repair"), p("/laptop-repair", "Laptop Repair", "Laptop Repair"), p("/laptop-repair-pune", "Laptop repair in Pune", "Laptop repair in Pune"), p("/services/laptop-screen-replacement", "Laptop Screen Replacement", "Laptop screen replacement"), p("/data-recovery", "Data Recovery Services", "Data Recovery"), p("/contact-us", "Contact"),
])(page("fixright.example")), keywords: [
  kw("laptop repair", 5000), kw("laptop repairing", 900), kw("repair laptop near me", 2400), kw("laptop repair service center", 600), kw("laptop repair in pune", 700), kw("pune laptop repair shop", 90), kw("laptop repair mumbai", 800), kw("best laptop repair in mumbai", 110), kw("laptop repair cost mumbai", 40),
  kw("laptop screen replacement", 1300), kw("laptop screen replacement cost", 500), kw("data recovery", 700), kw("hard disk data recovery", 250), kw("data recovery pune", 90), kw("laptop battery replacement", 900), kw("fixright", 30), kw("why is my laptop slow", 320, { intent: "informational" }),
] });
const b2b = client({ name: "Northfield Industrial Valves", host: "northfieldvalves.example", areas: ["India", "Gujarat", "Maharashtra"], services: [svc("Ball valves"), svc("Butterfly valves"), svc("Gate valves"), svc("Valve distributorship", "distributor")], site: ((p) => [
  p("/", "Northfield Industrial Valves", "Industrial valves"), p("/products/ball-valves", "Ball Valve Manufacturer", "Ball Valves"), p("/products/butterfly-valves", "Butterfly Valves", "Butterfly Valves"), p("/products/gate-valves", "Gate Valves", "Gate valves"), p("/dealers", "Dealers and distributors", "Our dealers"), p("/blog/ball-valve-vs-gate-valve", "Ball valve vs gate valve", ""), p("/blog/what-is-a-butterfly-valve", "What is a butterfly valve", ""),
])(page("northfieldvalves.example")), keywords: [
  kw("ball valve", 9000), kw("ball valves manufacturer", 800, { gscPage: "https://northfieldvalves.example/" }), kw("ball valve 50 mm", 90), kw("ball valve price", 900), kw("industrial ball valve supplier", 140), kw("butterfly valve", 4000), kw("butterfly valve manufacturers in gujarat", 170), kw("butterfly valves gujarat", 60), kw("gate valve", 3000), kw("gate valve exporters", 40),
  kw("ball valve vs gate valve", 600, { intent: "commercial" }), kw("what is butterfly valve", 500, { intent: "informational" }), kw("valve distributorship", 30), kw("ball valve dealers", 90), kw("northfield valves", 70), kw("check valve", 0), kw("ball valve for steam", 0),
] });
const same = (c, ks) => { const at = new Set(ks.map(c.on)); assert.equal(at.size, 1, `${ks.join(" / ")} → ${[...at].join(", ")}`); return [...at][0]; };

test("shop: near-identical wordings, sizes, prices, slips and synonyms share one page", () => {
  assert.equal(same(shop, ["cotton rugs", "cotton rug", "rugs cotton", "rug of cotton price", "buy cotton rugs online", "cotton rug 4x6 feet", "coton rugs", "cotton carpet", "cotton rugs for living room"]), "s:/collections/cotton-rugs");
  assert.equal(same(shop, ["round jute rug", "jute rug round"]), "s:/products/round-jute-rug");
  assert.equal(same(shop, ["table lamp", "table lamps for bedroom"]), "s:/collections/table-lamps");
  assert.equal(same(shop, ["cushion cover", "cushion covers set of 5"]), "s:/collections/cushion-covers");
});
test("shop: the page type decides: lists, questions, brand and partners", () => {
  assert.equal(same(shop, ["best table lamps", "top table lamp brands"]), "s:/blogs/news/best-table-lamps-for-reading");
  assert.equal(same(shop, ["how to clean cotton rug", "how do i clean a cotton rug"]), "s:/blogs/news/how-to-clean-a-cotton-rug");
  assert.equal(same(shop, ["oak and loom", "oak & loom reviews"]), "s:/"); assert.equal(shop.on("rug dealership"), "s:/pages/become-a-stockist");
});
test("shop: a new page only where nothing fits; quiet searches support it or stay unassigned with a reason", () => {
  const id = same(shop, ["linen curtains", "linen curtain price", "linen curtains for bedroom"]);
  assert.equal(shop.r.state.pages[id].action, "new"); assert.equal(shop.r.counts.new, 1); assert.equal(shop.on("wool throw blanket"), null); assert.match(shop.r.state.hints["wool throw blanket"].why, /Few or no searches/);
});
test("local service: one page per area, and near me belongs to the service", () => {
  assert.equal(same(local, ["laptop repair", "laptop repairing", "repair laptop near me", "laptop repair service center"]), "s:/laptop-repair");
  assert.equal(same(local, ["laptop repair in pune", "pune laptop repair shop"]), "s:/laptop-repair-pune");
  const m = local.r.state.pages[same(local, ["laptop repair mumbai", "best laptop repair in mumbai", "laptop repair cost mumbai"])];
  assert.equal(m.action, "new"); assert.equal(m.type, "location"); assert.equal(m.main, "laptop repair mumbai");
  assert.equal(same(local, ["laptop screen replacement", "laptop screen replacement cost"]), "s:/services/laptop-screen-replacement");
  assert.equal(same(local, ["data recovery", "hard disk data recovery"]), "s:/data-recovery"); assert.equal(local.on("laptop battery replacement"), null); assert.equal(local.r.state.hints["laptop battery replacement"].kind, "check"); assert.equal(local.on("fixright"), "s:/");
});
test("a city people write by two names is one area; where it isn't served, its other name stays a word", () => {
  const reader = (...areas) => makeReader({ brand: ["Acme"], areas, services: [svc("Laptop repair", "service")], vocabulary: ["laptop repair"] }), key = (r, k) => r.read(k).key;
  for (const area of ["Vadodara", "Baroda"]) { const r = reader(area, "Pune"); assert.equal(key(r, "laptop repair in baroda"), key(r, "vadodara laptop repair")); assert.ok(r.served.includes(r.read("laptop repair baroda").area), area); }
  const r = reader("Pune", "Nashik"); assert.equal(r.read("laptop repair in gurugram").area, "gurgaon"); assert.equal(r.read("madras check laptop bag").area, null, "a product word");
});
test("B2B: page fit beats Search Console, dealers get the dealer page, states get their own page", () => {
  assert.equal(same(b2b, ["ball valve", "ball valves manufacturer", "ball valve 50 mm", "ball valve price", "industrial ball valve supplier", "ball valve for steam"]), "s:/products/ball-valves");
  assert.equal(same(b2b, ["gate valve", "gate valve exporters"]), "s:/products/gate-valves");
  assert.equal(b2b.r.state.pages[same(b2b, ["butterfly valve manufacturers in gujarat", "butterfly valves gujarat"])].type, "location");
  assert.equal(b2b.on("ball valve vs gate valve"), "s:/blog/ball-valve-vs-gate-valve"); assert.equal(b2b.on("what is butterfly valve"), "s:/blog/what-is-a-butterfly-valve");
  assert.equal(same(b2b, ["valve distributorship", "ball valve dealers"]), "s:/dealers"); assert.equal(b2b.on("northfield valves"), "s:/"); assert.equal(b2b.on("check valve"), null);
});
for (const [name, c] of Object.entries({ shop, local, b2b })) test(`${name}: every keyword has one place, every page one main keyword, and a second run changes nothing`, () => {
  const s = c.r.state, used = Object.values(s.pages).map((p) => p.main);
  assert.equal(new Set(used).size, used.length); for (const p of Object.values(s.pages)) { assert.equal(s.kw[p.main], p.id); assert.ok(p.why); assert.equal(p.approved, false); }
  for (const [k, p] of Object.entries(s.kw)) assert.ok(p || s.hints[k]?.why, k);
  assert.deepEqual(c.plan(s).state, s); assert.equal(tooManyNew(c.r.counts), false);
  const approved = structuredClone(s); for (const p of Object.values(approved.pages)) p.approved = true;
  assert.deepEqual(c.plan(approved).state, approved);
});
test("the order of the keywords doesn't matter", () => { const a = shop.plan(emptyState(), [...Object.keys(shop.r.state.kw)].reverse().map((k) => kw(k, shop.env.size(k), { intent: /^(best|top)/.test(k) ? "commercial" : /^how/.test(k) ? "informational" : "transactional" }))); assert.deepEqual(a.state.kw, Object.fromEntries(Object.keys(a.state.kw).map((k) => [k, shop.r.state.kw[k]]))); });
test("a rebuild never touches a row a person edited: it only suggests beside it", () => {
  let s = shop.r.state; const rugs = "s:/collections/cotton-rugs", lamps = "s:/collections/table-lamps";
  s = applyEdit(s, { op: "main", page: rugs, kw: "cotton carpet" }, shop.env).state;
  s = applyEdit(s, { op: "move", kws: ["coton rugs"], to: lamps }, shop.env).state;
  s = applyEdit(s, { op: "move", kws: ["buy cotton rugs online"], to: null }, shop.env).state;
  const again = shop.plan(s, [...Object.keys(s.kw).map((k) => kw(k, shop.env.size(k), { intent: /^(best|top)/.test(k) ? "commercial" : /^how/.test(k) ? "informational" : "transactional" })), kw("cotton rugs wholesale", 500)]).state;
  assert.deepEqual(again.pages[rugs], s.pages[rugs]); assert.equal(again.kw["coton rugs"], lamps); assert.equal(again.kw["buy cotton rugs online"], null); assert.equal(again.kw["cotton rugs wholesale"], null);
  for (const k of ["coton rugs", "buy cotton rugs online", "cotton rugs wholesale"]) assert.equal(again.hints[k].page, rugs, k);
});
test("one slip of the finger", () => { for (const [a, b] of [["bottle", "bottel"], ["repair", "repiar"], ["cotton", "coton"], ["valve", "valvee"]]) assert.ok(oneSlip(a, b), `${a} ${b}`); for (const [a, b] of [["table", "lamp"], ["metal", "medical"]]) assert.ok(!oneSlip(a, b)); });
test("AI synonyms count only when they use given words that never meet in one search or in two services", () => {
  const words = ["repair", "fix", "service", "sofa", "couch", "leather"];
  assert.deepEqual(cleanSynonyms({ sets: [["repair", "fix"], ["sofa", "couch", "settee"], ["leather", "sofa"], "junk", ["service"]] }, words, []), [["repair", "fix"], ["sofa", "couch"]]);
  assert.deepEqual(cleanSynonyms({ sets: [["repair", "service"]] }, words, [["repair", "service"]]), []); assert.deepEqual(cleanSynonyms(null, words, []), []);
});
