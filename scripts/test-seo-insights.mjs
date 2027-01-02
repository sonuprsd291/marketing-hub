import test from "node:test";
import assert from "node:assert/strict";
import {
  positionDistribution, bandOf, keywordMovers, brandTerms, isBranded, brandSplit, intentOf, intentMix, ctrByPosition, topPages, cannibalization,
  clientBrandTerms, termList, productVocab, trafficValue, breakdown, countryName, serpDomains, shareOfVoice, keywordGap, sameSite, toCsv, reportKeywordSummary,
} from "../lib/seo-insights-math.ts";

const row = (key, position, impressions = 100, clicks = 10) => ({ key, position, impressions, clicks });

test("bands keywords by Google position", () => {
  assert.equal(bandOf(1), "1-3"); assert.equal(bandOf(3.4), "4-10"); assert.equal(bandOf(10), "4-10"); assert.equal(bandOf(20), "11-20"); assert.equal(bandOf(50), "21-50"); assert.equal(bandOf(51), "51+");
  const d = positionDistribution([row("a", 1.2), row("b", 5), row("c", 15), row("d", 70), row("e", 2, 0)], [row("a", 4), row("b", 5)]);
  assert.deepEqual(d.map((b) => [b.key, b.keywords, b.prevKeywords]), [["1-3", 1, 0], ["4-10", 1, 2], ["11-20", 1, 0], ["21-50", 0, 0], ["51+", 1, 0]]);
  assert.equal(d[0].clicks, 10);
});

test("movers: improved, declined, new, lost and page-one crossings", () => {
  const prev = [row("up", 12, 200), row("down", 4, 300), row("flat", 5, 100), row("gone", 8, 150), row("tiny", 30, 3)];
  const cur = [row("up", 6, 220), row("down", 14, 250), row("flat", 5.4, 100), row("fresh", 9, 80), row("tiny", 2, 4)];
  const m = keywordMovers(cur, prev);
  assert.deepEqual(m.improved.map((x) => x.query), ["up"]);
  assert.equal(m.improved[0].change, 6);
  assert.deepEqual(m.declined.map((x) => x.query), ["down"]);
  assert.equal(m.declined[0].change, -10);
  assert.deepEqual(m.gained.map((x) => x.query), ["fresh"]);
  assert.deepEqual(m.lost.map((x) => x.query), ["gone"]);
  assert.equal(m.lost[0].position, null);
  assert.equal(m.enteredTop10, 2, "up entered page one, fresh came in on it");
  assert.equal(m.leftTop10, 2, "down left page one, gone was lost from page one");
  const pageOne = (rows, prev) => positionDistribution(rows, prev).slice(0, 2).reduce((n, b) => [n[0] + b.keywords, n[1] + b.prevKeywords], [0, 0]), [now, before] = pageOne(cur, prev);
  assert.equal(now - before, m.enteredTop10 - m.leftTop10, "the two explain the whole difference a person sees");
  assert.equal(m.counts.improved, 1);
});

test("movers: what is worth most clicks comes first, also for new and lost searches", () => {
  const m = keywordMovers([row("4 to 9", 9, 100), row("11 to 20", 20, 100), row("40 to 22", 22, 5000), row("21 to 12", 12, 400)], [row("4 to 9", 4, 100), row("11 to 20", 11, 100), row("40 to 22", 40, 5000), row("21 to 12", 21, 400)]);
  assert.deepEqual([m.declined, m.improved].map((l) => l.map((x) => x.query)), [["4 to 9", "11 to 20"], ["21 to 12", "40 to 22"]]);
  const only = [row("seen a lot", 30, 900, 0), row("clicked", 6, 60, 9)]; assert.deepEqual([keywordMovers(only, []).gained, keywordMovers([], only).lost].map((l) => l.map((x) => x.query)), [["clicked", "seen a lot"], ["clicked", "seen a lot"]]);
});

test("movers rank by traffic effect, not just places moved", () => {
  const prev = [row("big", 9, 10000), row("small", 40, 12)];
  const cur = [row("big", 6, 10000), row("small", 34, 12)];
  assert.deepEqual(keywordMovers(cur, prev).improved.map((x) => x.query), ["big", "small"]);
});

test("brand terms from name and domain, ignoring generic words", () => {
  const t = brandTerms("Gable Top Pak Pvt Ltd", "https://www.gabletoppak.com/shop");
  assert.deepEqual(t, ["gabletoppak"]);
  assert.ok(isBranded("Gable Top Pak price", t));
  assert.ok(isBranded("gabletoppak", t));
  assert.ok(!isBranded("water carton packaging", t));
  const s = brandSplit([row("gable top pak", 1, 100, 50), row("water carton", 8, 400, 8)], [row("gable top pak", 1, 90, 40)], t);
  assert.equal(s.find((x) => x.key === "brand").clicks, 50);
  assert.equal(s.find((x) => x.key === "brand").prevClicks, 40);
  assert.equal(s.find((x) => x.key === "generic").keywords, 1);
});

test("a single word of the brand name never makes a search brand", () => {
  const t = brandTerms("Gable Top Pak Pvt Ltd", "https://www.gabletoppak.com");
  assert.ok(!isBranded("gable top packaging", t));
  assert.ok(!isBranded("gable top carton price", t));
  assert.ok(!isBranded("top pak", t));
  assert.equal(brandTerms("The Company Pvt Ltd", "").join(), "thecompanypvtltd", "an all-generic name still counts whole");
});

test("extra brand words and never-brand words from client setup", () => {
  const t = clientBrandTerms({ name: "Gable Top Pak", website: "https://packagingworld.in", brandSearch: { terms: ["GTP", "gable toppak"], notBrand: ["packagingworld"] } });
  assert.ok(t.includes("gtp") && t.includes("gabletoppak") && !t.includes("packagingworld"));
  assert.ok(isBranded("gtp cartons", t));
  assert.ok(!isBranded("gtpx cartons", t), "short terms match whole words only");
  assert.ok(!isBranded("packaging world india", t));
  assert.deepEqual(termList("GTP, gtp\n gable top \n x"), ["gtp", "gable top"]);
});

test("search intent labels", () => {
  const t = ["acme"];
  assert.equal(intentOf("acme login", t), "brand");
  assert.equal(intentOf("water bottle manufacturer in delhi"), "local");
  assert.equal(intentOf("printing services near me"), "local");
  assert.equal(intentOf("paper cup price"), "buy");
  assert.equal(intentOf("best eco packaging brands"), "compare");
  assert.equal(intentOf("tetra pak vs glass bottle"), "compare");
  assert.equal(intentOf("how to recycle cartons"), "learn");
  assert.equal(intentOf("what is gable top carton"), "learn");
  assert.equal(intentOf("carton kya hai"), "learn");
  assert.equal(intentOf("carton"), "other");
  const mix = intentMix([row("how to fold", 3), row("buy cartons", 2)], [], []);
  assert.equal(mix.find((x) => x.key === "learn").keywords, 1);
  assert.equal(mix.find((x) => x.key === "buy").keywords, 1);
});

test("product searches are recognised from the client's offerings, keywords and page addresses", () => {
  const v = productVocab(["gable top cartons", "milk packaging"], ["https://x.com/products/paper-cup", "https://x.com/blog/how-to"], ["gabletoppak"]);
  assert.equal(intentOf("carton", [], v), "product");
  assert.equal(intentOf("gable top carton 1 litre", [], v), "product");
  assert.equal(intentOf("paper cups", [], v), "product");
  assert.equal(intentOf("cricket score", [], v), "other");
  assert.equal(intentOf("paper cup price", [], v), "buy", "a buying word beats a product word");
});

test("CTR by position against the usual curve", () => {
  const c = ctrByPosition([row("a", 1.2, 100, 30), row("b", 0.9, 100, 20), row("c", 3, 200, 2), row("d", 15, 500, 1), row("e", 2, 5, 5)]);
  assert.equal(c.length, 10);
  assert.equal(c[0].keywords, 2);
  assert.equal(c[0].ctr, 25);
  assert.equal(c[0].expected, 28);
  assert.equal(c[2].ctr, 1);
  assert.equal(c[1].keywords, 0, "tiny keyword ignored");
});

test("top pages carry keyword counts and their best keyword", () => {
  const pages = [row("https://x.com/a", 4, 1000, 50), row("https://x.com/b", 9, 500, 80)];
  const pq = [
    { page: "https://x.com/a", query: "alpha", clicks: 40, impressions: 600, position: 3 },
    { page: "https://x.com/a", query: "alpha two", clicks: 10, impressions: 400, position: 12 },
    { page: "https://x.com/b", query: "beta", clicks: 80, impressions: 500, position: 9 },
  ];
  const t = topPages(pages, [row("https://x.com/a", 5, 900, 70)], pq);
  assert.equal(t[0].page, "https://x.com/b");
  assert.equal(t[1].keywords, 2);
  assert.equal(t[1].top10, 1);
  assert.equal(t[1].topKeyword, "alpha");
  assert.equal(t[1].prevClicks, 70);
});

test("cannibalization needs two real pages for one search", () => {
  const pq = [
    { query: "gable top carton", page: "/a", clicks: 5, impressions: 300, position: 7 },
    { query: "gable top carton", page: "/b", clicks: 2, impressions: 200, position: 11 },
    { query: "gable top carton", page: "/c", clicks: 0, impressions: 10, position: 40 },
    { query: "one page only", page: "/a", clicks: 9, impressions: 900, position: 2 },
    { query: "minor", page: "/a", clicks: 0, impressions: 20, position: 9 },
    { query: "minor", page: "/b", clicks: 0, impressions: 20, position: 9 },
  ];
  const c = cannibalization(pq);
  assert.equal(c.length, 1);
  assert.equal(c[0].query, "gable top carton");
  assert.deepEqual(c[0].pages.map((p) => p.page), ["/a", "/b"]);
  assert.equal(c[0].pages[0].share, 0.59);
});

test("traffic value uses the average bid of priced keywords only", () => {
  const bids = new Map([["paper cups", { lowBid: 10, highBid: 30 }], ["only high", { lowBid: null, highBid: 8 }]]);
  const v = trafficValue([row("Paper Cups", 2, 100, 10), row("only high", 3, 100, 5), row("unpriced", 4, 100, 5)], bids, (s) => s.toLowerCase());
  assert.equal(v.value, 240);
  assert.equal(v.keywords, 2);
  assert.equal(v.coverage, 0.75);
});

test("breakdown shares and country names", () => {
  const b = breakdown([row("ind", 5, 1000, 90), row("usa", 9, 100, 10)], [row("ind", 6, 900, 60)]);
  assert.equal(b[0].share, 0.9);
  assert.equal(b[0].prevClicks, 60);
  assert.equal(countryName("ind"), "India");
  assert.equal(countryName("xyz"), "XYZ");
});

test("serp domains keep each site's best organic position", () => {
  const items = [
    { type: "organic", rank_group: 1, domain: "www.rival.com", url: "https://www.rival.com/a" },
    { type: "paid", rank_group: 1, domain: "ads.com" },
    { type: "organic", rank_group: 4, domain: "rival.com", url: "https://rival.com/b" },
    { type: "organic", rank_group: 2, url: "https://blog.client.in/post" },
    { type: "organic", rank_group: 25, domain: "deep.com" },
  ];
  assert.deepEqual(serpDomains(items), [{ domain: "rival.com", position: 1, url: "https://www.rival.com/a" }, { domain: "blog.client.in", position: 2, url: "https://blog.client.in/post" }]);
  assert.ok(sameSite("blog.client.in", "client.in"));
  assert.ok(!sameSite("notclient.in", "client.in"));
});

test("share of voice weights positions by search volume and merges the client's subdomains", () => {
  const rows = [
    { keyword: "k1", searches: 1000, results: [{ domain: "rival.com", position: 1 }, { domain: "client.in", position: 2 }] },
    { keyword: "k2", searches: 100, results: [{ domain: "blog.client.in", position: 1 }, { domain: "rival.com", position: 5 }] },
    { keyword: "k3", searches: null, results: [{ domain: "other.com", position: 3 }] },
  ];
  const s = shareOfVoice(rows, "client.in");
  // rival: 1000×28% + 100×6% = 286; client: 1000×15% + 100×28% = 178; other: 10×11% = 1.1
  assert.equal(s.competitors[0].domain, "rival.com");
  assert.equal(s.competitors[0].clicks, 286);
  assert.equal(s.client.domain, "client.in");
  assert.equal(s.client.keywords, 2);
  assert.equal(s.client.top3, 2);
  assert.equal(s.client.share, 38.27);
  assert.equal(Math.round(s.competitors.reduce((a, c) => a + c.share, 0)), 100);
});

test("keyword gap lists keywords where a competitor leads on page one", () => {
  const rows = [
    { keyword: "missing", searches: 50, results: [{ domain: "rival.com", position: 2, url: "https://rival.com/x" }] },
    { keyword: "behind", searches: 500, results: [{ domain: "rival.com", position: 1 }, { domain: "x.com", position: 3 }, { domain: "client.in", position: 8 }] },
    { keyword: "leading", searches: 900, results: [{ domain: "client.in", position: 1 }, { domain: "rival.com", position: 2 }] },
    { keyword: "close", searches: 900, results: [{ domain: "rival.com", position: 1 }, { domain: "client.in", position: 2 }] },
    { keyword: "nobody", searches: 900, results: [{ domain: "rival.com", position: 14 }] },
  ];
  const g = keywordGap(rows, "client.in");
  assert.deepEqual(g.map((x) => x.keyword), ["missing", "behind"]);
  assert.equal(g[0].clientPosition, null);
  assert.equal(g[0].leaderUrl, "https://rival.com/x");
  assert.equal(g[1].competitorsAhead, 2);
});

test("CSV quotes and blocks formula injection", () => {
  const csv = toCsv(["Term", "Clicks"], [["=HYPERLINK(\"x\")", 3], ["a, b", null], ["+91 98", NaN], ["-5", 1], ["plain", 2.5]]);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Term,Clicks");
  assert.equal(lines[1], `"'=HYPERLINK(""x"")",3`);
  assert.equal(lines[2], `"a, b",`);
  assert.equal(lines[3], "'+91 98,");
  assert.equal(lines[4], "'-5,1");
  assert.equal(lines[5], "plain,2.5");
});

test("report summary keeps five moves each way and the bands", () => {
  const prev = Array.from({ length: 8 }, (_, i) => row(`k${i}`, 15, 100));
  const cur = Array.from({ length: 8 }, (_, i) => row(`k${i}`, i < 7 ? 15 - (i + 1) : 18, 100));
  const r = reportKeywordSummary(cur, prev);
  assert.equal(r.bands.length, 5);
  assert.equal(r.improved.length, 5);
  assert.equal(r.improved[0].query, "k6");
  assert.equal(r.declined.length, 1);
  assert.equal(Object.keys(r.improved[0]).sort().join(), "change,position,prevPosition,query");
});

test("overlap: more than one page is fine when Google has a clear favourite or it is a brand search", () => {
  const clear = cannibalization([
    { query: "paper cups", page: "https://s.in/products/cups", clicks: 90, impressions: 900, position: 2 },
    { query: "paper cups", page: "https://s.in/blog/cups-guide", clicks: 2, impressions: 150, position: 9 },
    { query: "acme cups", page: "https://s.in/", clicks: 50, impressions: 300, position: 4 },
    { query: "acme cups", page: "https://s.in/products/cups", clicks: 40, impressions: 300, position: 5 },
  ], { brand: ["acme"] });
  assert.deepEqual(clear.map((c) => c.action).sort(), ["fine", "fine"]);
  assert.match(clear.find((c) => c.query === "acme cups").reason, /Brand search/);
  assert.ok(clear.every((c) => c.harm.length === 0));
});

test("overlap: same kind of page with harm → merge; different kinds → sharpen; actions listed first", () => {
  const rows = [
    { query: "cup lids", page: "https://s.in/blog/lids-a", clicks: 1, impressions: 100, position: 14 },
    { query: "cup lids", page: "https://s.in/blog/lids-b", clicks: 0, impressions: 90, position: 24 },
    { query: "cup sizes", page: "https://s.in/blog/cup-sizes", clicks: 3, impressions: 120, position: 7 },
    { query: "cup sizes", page: "https://s.in/products/cups", clicks: 2, impressions: 100, position: 8 },
    { query: "big fine", page: "https://s.in/products/x", clicks: 300, impressions: 3000, position: 1.5 },
    { query: "big fine", page: "https://s.in/blog/x", clicks: 5, impressions: 400, position: 8 },
  ];
  const c = cannibalization(rows);
  assert.deepEqual(c.map((x) => x.action), ["sharpen", "merge", "fine"]);
  const merge = c.find((x) => x.query === "cup lids");
  assert.ok(merge.harm.some((h) => /first page/.test(h)));
  assert.match(merge.reason, /\/blog\/lids-b has no clicks or top-20 rankings/);
  const ranks = cannibalization([...rows, { query: "lid sizes", page: "https://s.in/blog/lids-b", clicks: 0, impressions: 40, position: 5.3 }]).find((x) => x.query === "cup lids");
  assert.equal(ranks.action, "sharpen", "it ranks for another search, so it stays");
  assert.match(ranks.reason, /Keep both and link \/blog\/lids-b/);
  assert.match(ranks.reason, /could lose 1 top-20 ranking\./);
  assert.match(c.find((x) => x.query === "cup sizes").reason, /is an article, \/products\/cups is a product page/);
});

test("overlap: Google switching the page it shows counts as harm", () => {
  const cur = [
    { query: "lids", page: "https://s.in/products/lids", clicks: 9, impressions: 300, position: 2 },
    { query: "lids", page: "https://s.in/products/lid-pack", clicks: 1, impressions: 60, position: 6 },
  ];
  const prev = [{ query: "lids", page: "https://s.in/products/lid-pack", clicks: 5, impressions: 200, position: 4 }];
  const [c] = cannibalization(cur, { prev });
  assert.equal(c.action, "sharpen", "the weaker page still ranks");
  assert.match(c.harm[0], /switched.*\/products\/lid-pack/);
});

test("page kind from the URL", async () => {
  const { pageKind } = await import("../lib/seo-insights-math.ts");
  assert.deepEqual(["https://s.in/", "https://s.in/blog/x", "https://s.in/2025/04/post", "https://s.in/products/x", "https://s.in/collections/cups/", "https://s.in/about"].map(pageKind), ["home", "article", "article", "product", "category", "page"]);
});
