import test from "node:test";
import assert from "node:assert/strict";
import { analyzePage, duplicates, robotsIssues } from "../lib/tech-rules.ts";

const good = `<html><head><title>White label water bottles: pricing and MOQ guide</title><meta name="description" content="${"x".repeat(130)}"><link rel="canonical" href="https://a.com/p"></head><body><h1>Guide</h1>${"word ".repeat(250)}<img src="a.jpg" alt="bottle"></body></html>`;
const kinds = (f) => f.map((x) => x.kind).sort();
test("a healthy page has no issues", () => assert.deepEqual(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: good }), []));
test("errors short-circuit", () => assert.deepEqual(kinds(analyzePage({ url: "https://a.com/x", status: 404, hops: 0, finalUrl: "", html: "" })), ["http_error"]));
test("thin, untitled, noindex page is flagged", () => {
  const f = kinds(analyzePage({ url: "https://a.com/x", status: 200, hops: 2, finalUrl: "https://a.com/y", html: `<html><head><meta name="robots" content="noindex"></head><body><img src="a.jpg"><p>short</p></body></html>` }));
  for (const k of ["redirect_chain", "noindex", "missing_title", "missing_meta", "missing_h1", "images_no_alt", "thin_content"]) assert.ok(f.includes(k), k);
  assert.ok(!f.includes("missing_canonical")); // a noindex page needs no canonical
});
test("canonical to another URL is flagged, www and trailing slash are not", () => {
  assert.ok(kinds(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: good.replace("https://a.com/p", "https://a.com/other") })).includes("canonical_mismatch"));
  assert.ok(!kinds(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: good.replace("https://a.com/p", "https://www.a.com/p/") })).includes("canonical_mismatch"));
});
test("duplicate titles are found across pages", () => {
  const d = duplicates([{ url: "1", title: "Same long title here", description: "" }, { url: "2", title: "same long title here", description: "" }, { url: "3", title: "Unique one over here", description: "" }]);
  assert.deepEqual(d.map((x) => x.url).sort(), ["1", "2"]);
});
test("robots and sitemap site checks", () => {
  assert.deepEqual(kinds(robotsIssues("User-agent: *\nDisallow: /", true, true)), ["robots_blocks_all"]);
  assert.deepEqual(kinds(robotsIssues("User-agent: *\nDisallow: /admin", true, true)), []);
  assert.deepEqual(kinds(robotsIssues(null, false, false)), ["not_https", "robots_missing", "sitemap_missing"]);
});

test("word count ignores header, menu, footer and sidebar", async () => {
  const { extract, analyzePage } = await import("../lib/tech-rules.ts");
  const empty = `<html><head><title>Packaged Drinking Water in PLA Bottles</title></head><body><header><nav>Home Our Products Material Impact Guide Contact ${"menu ".repeat(80)}</nav></header><main><h1>Packaged Drinking Water</h1><div class="page-content"></div></main><footer>${"footer words ".repeat(60)}</footer></body></html>`;
  assert.ok(extract(empty).words < 10);
  const f = analyzePage({ url: "https://x.com/p/", status: 200, hops: 0, finalUrl: "https://x.com/p/", html: empty }).find((x) => x.kind === "thin_content");
  assert.equal(f.severity, "high"); assert.match(f.title, /almost empty/);
  const full = `<body><header>menu</header><main><p>${"real content ".repeat(150)}</p><aside>${"side ".repeat(100)}</aside></main></body>`;
  assert.equal(extract(full).words, 300);
});

test("page images are collected as absolute addresses, lazy-load included", async () => {
  const { pageImageUrls, sameSiteHost } = await import("../lib/tech-rules.ts");
  const html = `<img src="/wp-content/uploads/2025/06/a-1024x683.jpg"><img src="data:image/gif;base64,x" data-src="https://www.x.com/b.png"><img srcset="https://cdn.other.com/c.jpg 1x, https://cdn.other.com/c2.jpg 2x">`;
  const urls = pageImageUrls(html, "https://x.com/post/");
  assert.deepEqual(urls, ["https://x.com/wp-content/uploads/2025/06/a-1024x683.jpg", "https://www.x.com/b.png", "https://cdn.other.com/c.jpg"]);
  assert.deepEqual(urls.filter((u) => sameSiteHost(u, "https://x.com")).length, 2);
});

test("only gone pages (404/410) can become redirects; timeouts and 5xx are server errors", async () => {
  const { redirectableIssue, isGoneStatus } = await import("../lib/tech-rules.ts");
  const at = (status) => analyzePage({ url: "https://a.com/x", status, hops: 0, finalUrl: "", html: "" });
  assert.deepEqual(kinds(at(410)), ["http_error"]);
  assert.deepEqual(at(429), []); // the scan was too fast: not a problem with the page
  for (const s of [0, 500, 503, 403]) assert.deepEqual(kinds(at(s)), ["server_error"], String(s));
  assert.ok(isGoneStatus(404) && isGoneStatus(410) && !isGoneStatus(500) && !isGoneStatus(0));
  assert.ok(redirectableIssue("http_error", { status: 404 }));
  assert.ok(!redirectableIssue("http_error", { status: 503 }), "legacy 5xx issues are not redirected");
  assert.ok(!redirectableIssue("http_error", { status: 0 }));
  assert.ok(redirectableIssue("bing_crawl_issue", { httpCode: 410 }));
  assert.ok(!redirectableIssue("bing_crawl_issue", { httpCode: 0 }));
  assert.ok(!redirectableIssue("server_error", { status: 404 }));
});

test("a short page is not flagged for word count; only an almost empty one is", () => {
  const short = good.replace("word ".repeat(250), "word ".repeat(120));
  assert.ok(!kinds(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: short })).includes("thin_content"));
});

import { insecureResources, appShell, robotsOutage, crawlOrder, inspectOrder } from "../lib/tech-rules.ts";

test("robots.txt: 5xx, 429 and no answer stop Google crawling; 404 is fine (crawl everything)", () => {
  for (const s of [500, 503, 429, 0]) assert.ok(robotsOutage(s), String(s));
  for (const s of [200, 403, 404, 410]) assert.ok(!robotsOutage(s), String(s));
  const outage = robotsIssues(null, true, true, 503);
  assert.deepEqual(kinds(outage), ["robots_server_error"]); assert.equal(outage[0].severity, "high"); assert.match(outage[0].title, /HTTP 503: Google pauses crawling the whole site/);
  const missing = robotsIssues(null, true, true, 404);
  assert.deepEqual(kinds(missing), ["robots_missing"]); assert.equal(missing[0].severity, "low");
  assert.deepEqual(kinds(robotsIssues(null, true, true, 0)), ["robots_server_error"]);
});

test("relative and HTML-escaped canonicals that point to the page itself are not flagged", () => {
  const page = (href) => kinds(analyzePage({ url: "https://a.com/p?x=1", status: 200, hops: 0, finalUrl: "https://a.com/p", html: good.replace('href="https://a.com/p"', `href="${href}"`) }));
  assert.ok(!page("/p").includes("canonical_mismatch"));
  assert.ok(!page("p").includes("canonical_mismatch"));
  assert.ok(page("/other").includes("canonical_mismatch"));
});

test("mixed content means http files the page loads, not links to http sites", () => {
  assert.deepEqual(insecureResources('<a href="http://old-partner.in">partner</a><link rel="alternate" href="http://a.com/feed">'), []);
  assert.deepEqual(insecureResources('<img src="http://cdn.a.com/x.jpg"><script src="http://x.com/a.js"></script><link rel="stylesheet" href="http://a.com/s.css"><img src="https://ok.com/y.jpg">'), ["http://cdn.a.com/x.jpg", "http://x.com/a.js", "http://a.com/s.css"]);
  const linkOnly = good.replace("<h1>", '<h1><a href="http://partner.in">p</a>');
  assert.ok(!kinds(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: linkOnly })).includes("mixed_content"));
  const f = analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: good.replace("<h1>", '<img src="http://a.com/x.jpg" alt="x"><h1>') }).find((x) => x.kind === "mixed_content");
  assert.equal(f.title, "HTTPS page loads 1 insecure (http://) file"); assert.deepEqual(f.detail.files, ["http://a.com/x.jpg"]);
});

test("a JavaScript app shell is flagged to check rendering, not as thin content to rewrite", () => {
  const shell = '<html><head><title>Bottles for every brand and event</title><link rel="canonical" href="https://a.com/p"></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
  assert.ok(appShell(shell));
  const k = kinds(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: shell }));
  assert.ok(k.includes("js_rendered")); assert.ok(!k.includes("thin_content"));
  const empty = shell.replace('<div id="root"></div>', "<p>Coming soon</p>");
  assert.ok(kinds(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: empty })).includes("thin_content"));
});

test("crawl order: home, then pages Google shows most, then the rest of the sitemap", () => {
  const sitemap = Array.from({ length: 10 }, (_, i) => `https://a.com/p${i}`);
  const stats = [{ page: "https://www.a.com/p8/", impressions: 900 }, { page: "https://a.com/p9", impressions: 50 }, { page: "https://a.com/not-in-map", impressions: 300 }, { page: "https://other.com/x", impressions: 999 }, { page: "https://a.com/p3", impressions: 0 }];
  const r = crawlOrder("https://a.com/", sitemap, stats, 6);
  assert.deepEqual(r.urls, ["https://a.com/", "https://a.com/p8", "https://a.com/not-in-map", "https://a.com/p9", "https://a.com/p0", "https://a.com/p1"]);
  assert.equal(r.ranked, 3);
});

test("URL Inspection order: home, problem pages by traffic, then top pages; within the limit", () => {
  const stats = [{ page: "https://a.com/top", impressions: 1000 }, { page: "https://a.com/bad2", impressions: 500 }, { page: "https://a.com/bad1", impressions: 5 }];
  assert.deepEqual(inspectOrder("https://a.com/", stats, ["https://a.com/bad1", "https://a.com/bad2", ""], 4), ["https://a.com/", "https://a.com/bad2", "https://a.com/bad1", "https://a.com/top"]);
  assert.equal(inspectOrder("https://a.com/", stats, [], 2).length, 2);
});

import { canonicalFinding, sameCanonical } from "../lib/tech-rules.ts";

test("canonicals: only clean, indexable addresses may get a self-canonical; a canonical to another page is never overwritten", () => {
  const f = (url, canonical, o = {}) => canonicalFinding(url, o.finalUrl ?? url, o.hops ?? 0, canonical, o.noindex ?? false);
  assert.deepEqual(f("https://a.com/p", ""), { kind: "missing_canonical", severity: "low", title: "No canonical tag", detail: { selfOk: true } });
  assert.equal(f("https://a.com/p?colour=red", "").detail.selfOk, false); // filtered/variant address
  assert.equal(f("https://a.com/old", "", { hops: 1, finalUrl: "https://a.com/new" }).detail.selfOk, false); // redirects
  assert.equal(f("https://a.com/p", "", { noindex: true }), null); // not meant to be indexed
  const other = f("https://a.com/red-bottle", "https://a.com/bottle");
  assert.equal(other.kind, "canonical_mismatch"); assert.equal(other.detail.selfOk, undefined); // deliberate duplicates are left alone
  assert.match(other.title, /another page on this site \(\/bottle\)/);
  const staging = f("https://a.com/p", "https://staging.a-dev.com/p");
  assert.equal(staging.kind, "canonical_other_site"); assert.equal(staging.severity, "high"); assert.equal(staging.detail.selfOk, true);
  assert.equal(f("https://a.com/p", "http://a.com/p").kind, "canonical_insecure");
  assert.equal(f("https://a.com/p", "/p"), null);
  assert.equal(f("https://a.com/p?utm_source=x", "https://a.com/p"), null); // parameter URL pointing at the clean page: correct
  assert.equal(f("https://a.com/p", "http://[bad").kind, "canonical_invalid");
});

test("Google's chosen canonical counts as different only when the address really differs", () => {
  assert.ok(sameCanonical("https://www.a.com/p/", "https://a.com/p"));
  assert.ok(!sameCanonical("https://a.com/p", "https://a.com/q"));
  assert.ok(!sameCanonical("http://a.com/p", "https://a.com/p"));
});
