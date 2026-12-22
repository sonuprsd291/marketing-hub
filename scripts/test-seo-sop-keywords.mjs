import test from "node:test";
import assert from "node:assert/strict";
import { coreOf, seedKeywords, sopIntent, pageTypeFor, suggestVerdict, priorityFor, shouldUntrack, clusterKeywords, decideAction, cannibalisation, rankGroupName, workOrderKey, splitList, googleSearchUrl } from "../lib/seo-sop-keywords.ts";

const svc = { name: "Paper Cups", segments: ["hotels", "offices"], problems: ["disposable cups for tea stall"], alternatives: ["plastic cups"], areas: ["Delhi", "Noida"] };

test("seeds start from the service in all four groups", () => {
  const s = seedKeywords(svc);
  const groups = new Set(s.map((x) => x.group));
  for (const g of ["service", "segment", "problem", "compare"]) assert.ok(groups.has(g), g);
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

const ctx = { antiOffer: ["wholesale", "plastic"], areas: ["Delhi NCR", "Noida", "Delhi"], proof: "FSSAI licence" };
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
  const base = { url: "https://x.com/a", position: 8, pageIntent: "transactional", clusterIntent: "transactional", competing: 1, thin: false };
  assert.equal(decideAction({ ...base, url: null }), "new");
  assert.equal(decideAction(base), "improve");
  assert.equal(decideAction({ ...base, position: 2 }), "keep");
  assert.equal(decideAction({ ...base, position: 35 }), "rewrite");
  assert.equal(decideAction({ ...base, thin: true }), "rewrite");
  assert.equal(decideAction({ ...base, pageIntent: "informational" }), "retarget");
  assert.equal(decideAction({ ...base, competing: 2 }), "merge");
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
