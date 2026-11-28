import test from "node:test";
import assert from "node:assert/strict";
import { keywordIn, missingKeyword, keywordOptions, pageKey, progress } from "../lib/ctr-helpers.ts";
import { judgeOutcome } from "../lib/seo-outcome-math.ts";
import { parseWebsiteType, websiteTypeLabel, seoEditHint, WEBSITE_TYPES } from "../lib/website-type.ts";

test("page keys ignore www, query strings, hashes and trailing slashes", () => {
  assert.equal(pageKey("https://www.Example.com/guide/?a=1#x"), "example.com/guide");
  assert.equal(pageKey("https://example.com/guide"), pageKey("https://example.com/guide/"));
  assert.notEqual(pageKey("https://example.com/a"), pageKey("https://example.com/b"));
});

test("target keyword must appear as an exact phrase, ignoring case and punctuation", () => {
  assert.equal(keywordIn("Bottled Water for Hotels | Brand", "bottled water for hotels"), true);
  assert.equal(keywordIn("Water bottled for hotels", "bottled water"), false);
  assert.equal(keywordIn("Hotel-ready bottled-water supply", "bottled water"), true);
  assert.equal(keywordIn("Bottled waters", "bottled water"), false);
  assert.equal(keywordIn("anything", ""), false);
});

test("missingKeyword reports which part of which option lacks the keyword", () => {
  const v = [
    { title: "Bottled water guide", description: "All about bottled water for hotels." },
    { title: "Water guide", description: "All about bottled water." },
    { title: "Bottled water guide", description: "A guide for hotels." },
  ];
  assert.deepEqual(missingKeyword(v, "bottled water"), [{ index: 1, missing: ["title"] }, { index: 2, missing: ["description"] }]);
  assert.deepEqual(missingKeyword(v.slice(0, 1), "bottled water"), []);
});

const rows = [
  { query: "bottled water", page: "https://x.com/guide/", impressions: 900, position: 9, clicks: 2 },
  { query: "bottled water", page: "https://x.com/shop/", impressions: 400, position: 4, clicks: 30 },
  { query: "water for hotels", page: "https://x.com/guide/", impressions: 300, position: 6, clicks: 5 },
  { query: "water for hotels", page: "https://x.com/blog/", impressions: 5, position: 3, clicks: 0 },
  { query: "hotel supplies", page: "https://x.com/guide", impressions: 50, position: 12, clicks: 1 },
];
test("keyword options flag queries another page ranks for as well or better", () => {
  const o = keywordOptions(rows, "https://x.com/guide");
  assert.deepEqual(o.map((x) => x.query), ["bottled water", "water for hotels", "hotel supplies"]);
  assert.deepEqual(o[0].elsewhere, { page: "https://x.com/shop/", position: 4 });
  assert.equal(o[1].elsewhere, null); // the other page has too few impressions to count
  assert.equal(o[2].elsewhere, null);
});

test("progress counts done rewrites", () => {
  assert.deepEqual(progress(["done", "new", "approved", "done"]), { total: 4, done: 2, open: 2, percent: 50 });
  assert.deepEqual(progress([]), { total: 0, done: 0, open: 0, percent: 0 });
});

test("rewrites are judged on CTR like title and meta fixes", () => {
  const s = (ctr) => ({ clicks: 10, impressions: 1000, ctr, position: 8 });
  assert.equal(judgeOutcome("ctr_rewrite", s(1), s(1.4)), "improved");
  assert.equal(judgeOutcome("ctr_rewrite", s(1), s(0.8)), "worse");
});

test("website types: five options, unknown values mean not set", () => {
  assert.deepEqual(WEBSITE_TYPES.map((t) => t.label), ["Custom", "WordPress", "WordPress & WooCommerce", "Hybrid: custom pages + WordPress blog", "Shopify"]);
  assert.equal(parseWebsiteType("shopify"), "shopify");
  assert.equal(parseWebsiteType(""), null);
  assert.equal(parseWebsiteType("wix"), null);
  assert.equal(websiteTypeLabel("woocommerce"), "WordPress & WooCommerce");
  assert.equal(websiteTypeLabel(null), null);
  assert.match(seoEditHint("wordpress"), /Yoast/);
  assert.match(seoEditHint(null), /SEO settings/);
});
