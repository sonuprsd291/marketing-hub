import test from "node:test";
import assert from "node:assert/strict";
import { sitemapAlert, brokenPagesAlert, ga4TrackingAlert, shortUrl } from "../lib/seo-health-rules.ts";

const file = (o) => ({ url: "https://x.com/sitemap_index.xml", parent: "", kind: "index", http: 200, pages: 0, children: 3, bytes: 900, error: "", google: { submitted: true, lastRead: new Date().toISOString() }, bing: null, ...o });

test("sitemap index never submitted in Search Console is flagged; its children are not nagged", () => {
  const a = sitemapAlert([file({ google: { submitted: false, lastRead: null } }), file({ url: "https://x.com/post-sitemap.xml", parent: "https://x.com/sitemap_index.xml", kind: "urlset", pages: 40, google: { submitted: false, lastRead: null } })], true);
  assert.equal(a.type, "sitemap_problems");
  assert.match(a.message, /1 sitemap has problems/);
  assert.match(a.message, /sitemap_index\.xml: Not submitted in Google Search Console/);
});

test("dead sitemaps still submitted in Bing are flagged", () => {
  const dead = Array.from({ length: 10 }, (_, i) => file({ url: `https://x.com/old-${i}.xml`, kind: "error", http: 404, bing: { submitted: true, lastRead: null, status: "Failed" } }));
  const a = sitemapAlert([file({}), ...dead], true);
  assert.equal(a.severity, "warning");
  assert.match(a.message, /^10 sitemaps have problems/);
  assert.match(a.message, /HTTP 404/);
});

test("healthy sitemaps raise nothing", () => assert.equal(sitemapAlert([file({})], true), null));

test("404 pages in the sitemap or still in Google are flagged, busiest first", () => {
  const a = brokenPagesAlert([
    { url: "https://x.com/a/", inSitemap: true, status: 404, impressions: 0 },
    { url: "https://x.com/b/", inSitemap: false, status: 404, impressions: 120 },
    { url: "https://x.com/c/", inSitemap: false, status: 404, impressions: 0 },
    { url: "https://x.com/d/", inSitemap: true, status: 200, impressions: 50 },
  ], "https://x.com");
  assert.match(a.message, /^2 pages are not found \(404\), 1 still shown in Google: \/b\/, \/a\//);
  assert.equal(brokenPagesAlert([{ url: "https://x.com/d/", inSitemap: true, status: 200, impressions: 5 }]), null);
});

test("pages removed for good are never told to be restored, and removed spam is left out", () => {
  const row = (path, status, impressions, inSitemap = false) => ({ url: `https://x.com${path}`, inSitemap, status, impressions });
  const spam = new Set(["https://x.com/casino-bonus/"]), rows = [row("/casino-bonus/", 404, 40), row("/old-guide/", 410, 300), row("/old-news/", 410, 3)];
  const a = brokenPagesAlert(rows, "https://x.com", spam);
  assert.match(a.message, /^1 page was removed for good \(410\), but Google still showed it 300 times in 28 days: \/old-guide\/\. Redirect it/);
  assert.doesNotMatch(a.message, /casino|restore|not found/);
  const b = brokenPagesAlert([...rows, row("/lost/", 404, 5)], "https://x.com", spam);
  assert.match(b.message, /^1 page is not found \(404\), 1 still shown in Google: \/lost\//); assert.match(b.message, /removed for good/);
  assert.equal(brokenPagesAlert([rows[0], rows[2]], "https://x.com", spam), null);
  assert.match(brokenPagesAlert([row("/gone/", 410, 0, true)], "https://x.com").message, /not found/, "still in the sitemap: that is a fault");
});

test("a site that refuses the Hub is not called broken", () => {
  const blocked = sitemapAlert([file({ kind: "error", http: 403, google: null })], false);
  assert.equal(blocked.severity, "info"); assert.match(blocked.message, /refused the Hub \(HTTP 403\)/); assert.doesNotMatch(blocked.message, /doesn't open/);
  assert.equal(sitemapAlert([file({ kind: "error", http: 403 })], true), null, "Google reads it without errors");
  assert.equal(sitemapAlert([file({ kind: "error", http: 404 })], true).severity, "warning");
});

test("GA4: thousands of sessions with zero key events is a tracking problem", () => {
  const a = ga4TrackingAlert({ sessions: 4436, conversions: 0 }, { sessions: 4000, conversions: 0 });
  assert.equal(a.severity, "warning");
  assert.match(a.message, /4,436 sessions/);
  assert.equal(ga4TrackingAlert({ sessions: 4436, conversions: 0 }, { sessions: 4000, conversions: 12 }).severity, "critical");
  assert.equal(ga4TrackingAlert({ sessions: 200, conversions: 0 }, { sessions: 0, conversions: 0 }), null);
  assert.equal(ga4TrackingAlert({ sessions: 5000, conversions: 3 }, { sessions: 0, conversions: 0 }), null);
});

test("alert addresses: long ones are cut, a front page or another website keeps its name", () => {
  assert.equal(shortUrl("https://x.example/", "https://www.x.example"), "x.example");
  assert.equal(shortUrl("https://x.example/a/?p=1", "x.example"), "/a/?p=1");
  assert.equal(shortUrl("https://shop.x.example/", "x.example"), "shop.x.example");
  assert.ok(shortUrl(`https://x.example/${"a".repeat(300)}.xml`, "x.example").length <= 70);
});
