import test from "node:test";
import assert from "node:assert/strict";
import { profileFilter } from "../lib/seo-profile-rules.ts";
import { SAME_CITY, ownPlaces, placeServed, coreOf, seedKeywords, sopIntent, pageTypeFor, suggestVerdict, priorityFor, shouldUntrack, clusterKeywords, decideAction, cannibalisation, rankGroupName, workOrderKey, splitList, splitLines, factLines, isList, isRealKeyword, emptySeed, notSeedable, googleSearchUrl } from "../lib/seo-sop-keywords.ts";

const svc = { name: "Paper Cups", segments: ["hotels", "offices"], problems: ["disposable cups for tea stall"], alternatives: ["plastic cups"], areas: ["Delhi", "Noida"] };

test("seeds start from the service in three groups, never from its problems", () => {
  const s = seedKeywords(svc);
  const groups = new Set(s.map((x) => x.group));
  assert.deepEqual([...groups].sort(), ["compare", "segment", "service"]);
  assert.ok(!s.some((x) => x.keyword.includes("tea stall")), "a problem is not a search");
  assert.ok(s.some((x) => x.keyword === "paper cups supplier"));
  assert.ok(s.some((x) => x.keyword === "paper cups in delhi"));
  assert.ok(s.some((x) => x.keyword === "paper cups for hotels" && x.group === "segment"));
  assert.ok(s.some((x) => x.keyword === "paper cups vs plastic cups" && x.group === "compare"));
  assert.equal(new Set(s.map((x) => x.keyword)).size, s.length, "no duplicates");
  assert.deepEqual(seedKeywords({ ...svc, name: "  " }), []);
});

test("intent and page type follow the SOP table", () => {
  assert.equal(sopIntent("paper cups supplier"), "transactional");
  assert.equal(sopIntent("paper cup price"), "commercial");
  assert.equal(sopIntent("best paper cups"), "commercial");
  assert.equal(sopIntent("how are paper cups made"), "informational");
  assert.equal(sopIntent("acme contact", ["acme"]), "navigational");
  assert.equal(pageTypeFor("transactional", "paper cups in delhi"), "location");
  assert.equal(pageTypeFor("transactional", "paper cups supplier"), "service");
  assert.equal(pageTypeFor("commercial"), "comparison");
  assert.equal(pageTypeFor("informational"), "blog");
  assert.equal(priorityFor("transactional"), "high");
  assert.equal(priorityFor("commercial"), "medium");
  assert.equal(priorityFor("informational"), "low");
});

const ctx = { block: profileFilter({ name: "Acme", profile: { antiOffer: "wholesale cups\nplastic" }, services: ["Paper Cups"] }), areas: ["Delhi NCR", "Noida", "Delhi"], proof: "FSSAI licence" };
const k = (keyword, extra = {}) => ({ keyword, searches: 100, volumeKnown: true, impressions: 0, serpShows: null, intent: sopIntent(keyword), ...extra });

test("excludes what the business doesn't sell, other areas, unproven claims, with a reason", () => {
  assert.equal(suggestVerdict(k("wholesale paper cups"), ctx).reason, "not_sold");
  assert.equal(suggestVerdict(k("paper cup jobs"), ctx).reason, "not_sold");
  assert.equal(suggestVerdict(k("paper cups in mumbai"), ctx).reason, "location");
  assert.equal(suggestVerdict(k("paper cups in noida"), ctx).verdict, "pending");
  assert.equal(suggestVerdict(k("iso certified paper cups"), ctx).reason, "unprovable_claim");
  assert.equal(suggestVerdict(k("fssai approved paper cups"), { ...ctx, proof: "FSSAI approved, licence 123" }).reason, null);
  assert.equal(suggestVerdict(k("paper cups", { serpShows: "brand_list" }), ctx).reason, "brand_list");
  assert.equal(suggestVerdict(k("cup", { serpShows: "different" }), ctx).reason, "different_meaning");
  assert.equal(suggestVerdict(k("paper cups", { searches: 0, impressions: 0 }), ctx).reason, "no_volume");
});

test("a client who serves India keeps searches that name an Indian city", () => {
  for (const area of ["India", "Pan-India", "All over India"]) {
    const india = { ...ctx, areas: [area] };
    for (const city of ["pune", "hyderabad", "bangalore", "new delhi", "india"]) assert.equal(suggestVerdict(k(`paper cups in ${city}`), india).verdict, "pending", `${city} is in ${area}`);
    for (const place of ["nepal", "dubai", "usa", "sri lanka"]) assert.equal(suggestVerdict(k(`paper cups in ${place}`), india).reason, "location", `${place} is outside ${area}`);
  }
  assert.equal(suggestVerdict(k("paper cups supplier in pune", { serpShows: "service" }), { ...ctx, areas: ["India"] }).verdict, "keep");
  assert.equal(suggestVerdict(k("paper cups in pune"), { ...ctx, areas: ["Delhi"] }).reason, "location", "a city client still drops other cities");
});

test("a city's two names are one place, and a state or “Delhi NCR” covers its cities", () => {
  const says = (city, ...areas) => suggestVerdict(k(`paper cups in ${city}`), { ...ctx, areas }).reason;
  for (const [a, b] of [["gurgaon", "Gurugram"], ["gurugram", "Gurgaon"], ["bangalore", "Bengaluru"], ["bengaluru", "Bangalore"], ["mumbai", "Bombay"], ["new delhi", "Delhi"], ["vadodara", "Baroda"]]) assert.equal(says(a, b), null, `${a} is ${b}`);
  assert.deepEqual([says("noida", "Delhi NCR"), says("gurugram", "Delhi-NCR"), says("faridabad", "Haryana"), says("kochi", "Kerala"), says("dubai", "UAE")], [null, null, null, null, null]);
  assert.deepEqual([says("pune", "Gurugram"), says("delhi", "Haryana"), says("chennai", "Kerala"), says("usa", "India")], ["location", "location", "location", "location"], "other cities still are");
  for (const names of SAME_CITY) for (const a of names) for (const b of names) assert.ok(placeServed(a, [b]), `${a} is ${b}`);
});

test("own places and other ones: for the order of a pull and for sorting what a person reads", () => {
  const other = (areas, keyword, sells) => ownPlaces(areas, sells).named(keyword)?.other ?? null;
  const metro = ["Delhi", "Gurugram", "Pan-India"];
  assert.deepEqual(["cups in mumbai", "cups bihar", "cups noida", "cups dubai", "cups baroda"].map((x) => other(metro, x)), Array(5).fill(true), "“Pan-India” beside cities means the cities come first");
  assert.deepEqual(["cups gurgaon", "cups in new delhi", "delhi to mumbai cups", "cups haryana"].map((x) => other(metro, x)), Array(4).fill(false)); assert.equal(other(metro, "paper cups"), null); assert.equal(other(metro, "cups in india"), null);
  assert.deepEqual([other(["India"], "cups in pune"), other(["India"], "cups bihar"), other(["India"], "cups dubai")], [false, false, true], "serves all of India: no place in India is another one");
  for (const everywhere of [[], ["Worldwide"], ["All over the world"]]) assert.equal(other(everywhere, "cups in pune"), null, String(everywhere));
  assert.equal(other(["Delhi"], "assam tea"), true); assert.equal(other(["Delhi"], "assam tea", ["Assam tea"]), null, "a place in what the client sells is no place"); assert.equal(other(["Delhi"], "assam tea in pune", ["Assam tea"]), true);
  const p = ownPlaces(metro); assert.deepEqual([p.other("Patna"), p.other("gurgaon"), p.other("Pan India"), p.other("")], [true, false, false, false]);
});

test("keeps buyer keywords once Google has been checked, with priority by intent", () => {
  const v = suggestVerdict(k("paper cups supplier", { serpShows: "service" }), ctx);
  assert.equal(v.verdict, "keep"); assert.equal(v.priority, "high");
  assert.equal(suggestVerdict(k("paper cups supplier"), ctx).verdict, "pending", "unchecked stays pending");
  const blog = suggestVerdict(k("how are paper cups made", { serpShows: "article" }), ctx);
  assert.equal(blog.verdict, "keep"); assert.equal(blog.priority, "low");
  assert.equal(shouldUntrack({ verdict: "exclude", searches: 50, volumeKnown: true, impressions: 4 }), true);
  assert.equal(shouldUntrack({ verdict: "keep", searches: null, volumeKnown: true, impressions: 0 }), true);
  assert.equal(shouldUntrack({ verdict: "keep", searches: null, volumeKnown: false, impressions: 0 }), false);
});

test("clusters keywords that rank on the same page, never mixing intents", () => {
  const rows = [
    { id: "1", keyword: "paper cups supplier", searches: 900, impressions: 50, intent: "transactional", pages: ["https://x.com/paper-cups/"] },
    { id: "2", keyword: "paper cup manufacturer", searches: 400, impressions: 10, intent: "transactional", pages: ["https://x.com/paper-cups"] },
    { id: "3", keyword: "paper cup price", searches: 300, impressions: 5, intent: "commercial", pages: ["https://x.com/paper-cups"] },
    { id: "4", keyword: "supplier paper cups", searches: 20, impressions: 0, intent: "transactional", pages: [] },
    { id: "5", keyword: "how paper cups are made", searches: 100, impressions: 0, intent: "informational", pages: [] },
    { id: "6", keyword: "kraft bags", searches: 10, impressions: 0, intent: "transactional", pages: [], cluster: "Kraft bags" },
  ];
  const cs = clusterKeywords(rows);
  const main = cs.find((c) => c.keywordIds.includes("1"));
  assert.deepEqual(main.keywordIds.sort(), ["1", "2", "4"]);
  assert.equal(main.primary, "paper cups supplier");
  assert.ok(cs.find((c) => c.keywordIds.includes("3")).keywordIds.length === 1, "commercial stays separate");
  assert.equal(cs.find((c) => c.keywordIds.includes("6")).name, "Kraft bags");
});

test("supplier, company and near-me variants share one page; segments, places and alternatives don't", () => {
  assert.equal(coreOf("paper cups supplier"), coreOf("paper cup manufacturers"));
  assert.equal(coreOf("paper cups near me"), coreOf("paper cups"));
  assert.equal(coreOf("paper cups price"), coreOf("paper cup cost"));
  assert.notEqual(coreOf("paper cups for cafes"), coreOf("paper cups"));
  assert.notEqual(coreOf("paper cups in delhi"), coreOf("paper cups"));
  assert.notEqual(coreOf("paper cups vs plastic cups"), coreOf("best paper cups"));
  const kw = ["paper cups", "paper cups company", "paper cups supplier", "paper cups provider", "paper cups near me", "paper cups for cafes", "paper cups in delhi"];
  const cs = clusterKeywords(kw.map((k, i) => ({ id: String(i), keyword: k, searches: null, impressions: 0, intent: "transactional", pages: [] })));
  assert.equal(cs.length, 3, cs.map((c) => c.name).join(" | "));
  assert.equal(cs.find((c) => c.keywordIds.includes("0")).keywordIds.length, 5);
});

test("the Action column follows the SOP table", () => {
  const base = { url: "https://x.com/a", position: 8, pageIntent: "transactional", clusterIntent: "transactional", thin: false };
  assert.equal(decideAction({ ...base, url: null }), "new");
  assert.equal(decideAction(base), "improve");
  assert.equal(decideAction({ ...base, position: 2 }), "keep");
  assert.equal(decideAction({ ...base, position: 35 }), "rewrite");
  assert.equal(decideAction({ ...base, thin: true }), "rewrite");
  assert.equal(decideAction({ ...base, pageIntent: "informational" }), "retarget");
});

test("cannibalisation, rank groups and work order", () => {
  const c = cannibalisation([
    { id: "a", url: "u1", primary: "Paper cups", intent: "transactional", cluster: "paper cups" },
    { id: "b", url: "u2", primary: "paper cups", intent: "transactional", cluster: "paper cups" },
    { id: "c", url: "u3", primary: "kraft bags", intent: "transactional", cluster: "kraft" },
  ]);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].pageIds, ["a", "b"]);
  assert.equal(rankGroupName("Paper cups", "paper cups", "Paper cups for hotels"), "Paper cups > Paper cups for hotels");
  assert.equal(rankGroupName(null, null, null), null);
  assert.ok(workOrderKey({ pageType: "home", action: "improve", volume: 0 }) < workOrderKey({ pageType: "service", action: "new", volume: 0 }));
  assert.ok(workOrderKey({ pageType: "service", action: "new", volume: 10 }) < workOrderKey({ pageType: "service", action: "improve", volume: 10000 }));
  assert.ok(workOrderKey({ pageType: "product", action: "new", volume: 0 }) < workOrderKey({ pageType: "blog", action: "new", volume: 0 }));
  assert.deepEqual(splitList("a, b\nb;c"), ["a", "b", "c"]);
  assert.match(googleSearchUrl("paper cups"), /q=paper\+cups/);
});

test("lists split on lines and commas, never inside a price", async () => {
  const { splitList } = await import("../lib/seo-sop-keywords.ts");
  assert.deepEqual(splitList("Kevala Niru ₹840, AlKind ₹1,200; order ₹1,00,000"), ["Kevala Niru ₹840", "AlKind ₹1,200", "order ₹1,00,000"]);
  assert.deepEqual(splitList("a,b\n\nc,, a"), ["a", "b", "c"]);
  assert.deepEqual(splitList("500 ml,1 litre"), ["500 ml", "1 litre"]);
});

test("typed keywords split on new lines only", () => {
  assert.deepEqual(splitLines("carton water\r\n 250, 330, 500, 750 ml \n\ncarton water"), ["carton water", "250, 330, 500, 750 ml"]);
  assert.ok(isList("250, 330, 500, 750 ml")); assert.ok(isList("hotels, cafes")); assert.ok(!isList("water bottle 1,000 ml"));
  for (const junk of ["500", "750 ml", "250 330 and 500 ml", "1 l", "500ml"]) assert.ok(!isRealKeyword(junk), junk);
  for (const real of ["500 ml water", "7up", "पानी", "box water"]) assert.ok(isRealKeyword(real), real);
  assert.deepEqual(factLines("Sizes 250, 330 and 500 ml. Lead time 3–5 weeks from approval. Made by Acme Pvt. Ltd. MOQ ₹1,200"), ["Sizes 250, 330 and 500 ml.", "Lead time 3–5 weeks from approval.", "Made by Acme Pvt. Ltd. MOQ ₹1,200"]);
});

test("lists and long sentences never become seeds", () => {
  const s = { ...svc, segments: ["hotels, cafes and offices", "FMCG brands wanting a branded pack without owning a plant", "hotels"], alternatives: ["250, 330 ml", "plastic cups"] };
  assert.deepEqual(seedKeywords(s).filter((x) => x.group === "segment").map((x) => x.keyword), ["paper cups for hotels"]);
  assert.deepEqual(seedKeywords(s).filter((x) => x.keyword.includes(" vs ")).map((x) => x.keyword), ["paper cups vs plastic cups"]);
  assert.equal(notSeedable(s).length, 3);
  assert.deepEqual(seedKeywords({ ...svc, name: "Carton water in 250, 330 ml" }), []);
});

test("only untouched automatic seeds with no volume and no impressions are dropped", () => {
  const seed = { sources: ["seed"], verdict: "pending", serpShows: null, pageId: null, searches: null, volumeKnown: true, impressions: 0 };
  assert.ok(emptySeed(seed)); assert.ok(emptySeed({ ...seed, searches: 0 }));
  for (const keep of [{ impressions: 3 }, { searches: 10 }, { volumeKnown: false }, { sources: ["seed", "gsc"] }, { sources: ["manual"] }, { verdict: "keep" }, { verdict: "hold" }, { pageId: "p" }, { serpShows: "service" }]) assert.ok(!emptySeed({ ...seed, ...keep }), JSON.stringify(keep));
});
