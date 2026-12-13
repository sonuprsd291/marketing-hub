import test from "node:test";
import assert from "node:assert/strict";
import { analyzePage, duplicates, robotsIssues } from "../lib/tech-rules.ts";

const good = `<html><head><title>White label water bottles: pricing and MOQ guide</title><meta name="description" content="${"x".repeat(130)}"><link rel="canonical" href="https://a.com/p"></head><body><h1>Guide</h1>${"word ".repeat(250)}<img src="a.jpg" alt="bottle"></body></html>`;
const kinds = (f) => f.map((x) => x.kind).sort();
test("a healthy page has no issues", () => assert.deepEqual(analyzePage({ url: "https://a.com/p", status: 200, hops: 0, finalUrl: "https://a.com/p", html: good }), []));
test("errors short-circuit", () => assert.deepEqual(kinds(analyzePage({ url: "https://a.com/x", status: 404, hops: 0, finalUrl: "", html: "" })), ["http_error"]));
test("thin, untitled, noindex page is flagged", () => {
  const f = kinds(analyzePage({ url: "https://a.com/x", status: 200, hops: 2, finalUrl: "https://a.com/y", html: `<html><head><meta name="robots" content="noindex"></head><body><img src="a.jpg"><p>short</p></body></html>` }));
  for (const k of ["redirect_chain", "noindex", "missing_title", "missing_meta", "missing_h1", "missing_canonical", "images_no_alt", "thin_content"]) assert.ok(f.includes(k), k);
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
  for (const s of [0, 500, 503, 403, 429]) assert.deepEqual(kinds(at(s)), ["server_error"], String(s));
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
