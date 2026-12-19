import test from "node:test";
import assert from "node:assert/strict";
import { sitemapAlert, brokenPagesAlert, ga4TrackingAlert, spamAlert, spamTerm } from "../lib/seo-health-rules.ts";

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
    { url: "https://x.com/b/", inSitemap: false, status: 410, impressions: 120 },
    { url: "https://x.com/c/", inSitemap: false, status: 404, impressions: 0 },
    { url: "https://x.com/d/", inSitemap: true, status: 200, impressions: 50 },
  ]);
  assert.match(a.message, /^2 pages are not found \(404\), 1 still shown in Google: \/b\/, \/a\//);
  assert.equal(brokenPagesAlert([{ url: "https://x.com/d/", inSitemap: true, status: 200, impressions: 5 }]), null);
});

test("GA4: thousands of sessions with zero key events is a tracking problem", () => {
  const a = ga4TrackingAlert({ sessions: 4436, conversions: 0 }, { sessions: 4000, conversions: 0 });
  assert.equal(a.severity, "warning");
  assert.match(a.message, /4,436 sessions/);
  assert.equal(ga4TrackingAlert({ sessions: 4436, conversions: 0 }, { sessions: 4000, conversions: 12 }).severity, "critical");
  assert.equal(ga4TrackingAlert({ sessions: 200, conversions: 0 }, { sessions: 0, conversions: 0 }), null);
  assert.equal(ga4TrackingAlert({ sessions: 5000, conversions: 3 }, { sessions: 0, conversions: 0 }), null);
});

test("casino spam and foreign-script pages are flagged; normal searches are not", () => {
  assert.equal(spamTerm("pla bottles manufacturer"), null);
  assert.equal(spamTerm("best online casino india"), "casino");
  assert.equal(spamTerm("https://x.com/カジノ/"), "foreign-language text");
  const a = spamAlert([
    { query: "online casino real money", page: "https://x.com/?p=8812", impressions: 300 },
    { query: "pla bottle", page: "https://x.com/pla/", impressions: 900 },
  ], "Not A Pet Bottle plant-based bottles");
  assert.equal(a.severity, "critical");
  assert.match(a.message, /"casino" on 1 page \(\/\?p=8812\)/);
  assert.equal(spamAlert([{ query: "casino furniture", page: "https://casino.example/", impressions: 9 }], "Casino Royale Furniture casino"), null);
});
