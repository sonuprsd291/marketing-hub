import test from "node:test";
import assert from "node:assert/strict";
import { classify, pickDue, summarize, isFatal, quotaLeft } from "../lib/index-coverage-math.ts";

const base = { verdict: "", coverage: "", robots: "", indexing: "", fetch: "", googleCanonical: "", userCanonical: "" };
const c = (x) => classify({ ...base, ...x });

test("PASS and 'Submitted and indexed' are indexed", () => {
  assert.deepEqual(c({ verdict: "PASS", coverage: "Submitted and indexed" }), { state: "indexed", reason: "indexed" });
  assert.equal(c({ coverage: "Indexed, not submitted in sitemap" }).state, "indexed");
});
test("indexed with robots block or other canonical is a warning", () => {
  assert.equal(c({ verdict: "PASS", coverage: "Indexed, though blocked by robots.txt" }).reason, "indexed_warning");
  assert.equal(c({ verdict: "PASS", googleCanonical: "https://a.com/x", userCanonical: "https://a.com/y" }).reason, "indexed_warning");
});
test("'not indexed' coverage states are never counted as indexed", () => {
  assert.deepEqual(c({ verdict: "NEUTRAL", coverage: "Crawled - currently not indexed" }), { state: "not_indexed", reason: "crawled" });
  assert.equal(c({ verdict: "NEUTRAL", coverage: "Discovered - currently not indexed" }).reason, "discovered");
  assert.equal(c({ verdict: "NEUTRAL", coverage: "URL is unknown to Google" }).reason, "unknown");
});
test("not-indexed reasons", () => {
  assert.equal(c({ verdict: "NEUTRAL", coverage: "Excluded by ‘noindex’ tag" }).reason, "noindex");
  assert.equal(c({ verdict: "FAIL", indexing: "BLOCKED_BY_META_TAG" }).reason, "noindex");
  assert.equal(c({ verdict: "FAIL", coverage: "Blocked by robots.txt" }).reason, "robots");
  assert.equal(c({ verdict: "FAIL", coverage: "Not found (404)" }).reason, "not_found");
  assert.equal(c({ verdict: "FAIL", fetch: "SOFT_404" }).reason, "not_found");
  assert.equal(c({ verdict: "FAIL", coverage: "Server error (5xx)" }).reason, "server_error");
  assert.equal(c({ verdict: "FAIL", coverage: "Blocked due to access forbidden (403)" }).reason, "access");
  assert.equal(c({ verdict: "NEUTRAL", coverage: "Page with redirect" }).reason, "redirect");
  assert.equal(c({ verdict: "NEUTRAL", coverage: "Duplicate, Google chose different canonical than user" }).reason, "duplicate");
  assert.equal(c({ verdict: "NEUTRAL", coverage: "Alternate page with proper canonical tag" }).reason, "duplicate");
  assert.equal(c({ verdict: "NEUTRAL", coverage: "Something new" }).reason, "other");
});

test("pickDue: unchecked first, then stale not-indexed, fresh results skipped", () => {
  const now = new Date("2026-12-03T00:00:00Z"), ago = (d) => new Date(now.getTime() - d * 864e5);
  const rows = [
    { url: "https://a.com/fresh-indexed", state: "indexed", checkedAt: ago(2) },
    { url: "https://a.com/old-indexed", state: "indexed", checkedAt: ago(20) },
    { url: "https://a.com/old-not", state: "not_indexed", checkedAt: ago(5) },
    { url: "https://a.com/fresh-not", state: "not_indexed", checkedAt: ago(1) },
    { url: "https://a.com/new", state: "unchecked", checkedAt: null },
  ];
  assert.deepEqual(pickDue(rows, now, 10).map((r) => r.url), ["https://a.com/new", "https://a.com/old-not", "https://a.com/old-indexed"]);
  assert.equal(pickDue(rows, now, 1).length, 1);
  assert.equal(pickDue(rows, now, 0).length, 0);
});

test("summary counts and percent", () => {
  const s = summarize([{ state: "indexed", reason: "indexed" }, { state: "indexed", reason: "indexed" }, { state: "not_indexed", reason: "crawled" }, { state: "unchecked", reason: "" }]);
  assert.equal(s.total, 4); assert.equal(s.indexed, 2); assert.equal(s.notIndexed, 1); assert.equal(s.unchecked, 1);
  assert.equal(s.percent, 66.7);
  assert.deepEqual(s.reasons.map((r) => r.reason), ["crawled", "indexed"]);
  assert.equal(summarize([]).percent, null);
});

test("fatal errors and quota", () => {
  assert.ok(isFatal("Quota exceeded for quota metric"));
  assert.ok(isFatal("The caller does not have permission"));
  assert.ok(!isFatal("URL is not part of this property"));
  assert.equal(quotaLeft(2000), 0);
  assert.equal(quotaLeft(100), 1700);
});

test("inProperty matches domain and URL-prefix properties", async () => {
  const { inProperty } = await import("../lib/index-coverage-math.ts");
  assert.ok(inProperty("https://blog.a.com/x", "sc-domain:a.com"));
  assert.ok(!inProperty("https://evil-a.com/x", "sc-domain:a.com"));
  assert.ok(inProperty("https://www.a.com/x", "https://www.a.com/"));
  assert.ok(!inProperty("https://a.com/x", "https://www.a.com/"));
  assert.ok(!inProperty("http://www.a.com/x", "https://www.a.com/"));
});

test("Bing: classify from GetUrlInfo", async () => {
  const { classifyBing, bingWhen } = await import("../lib/index-coverage-math.ts");
  const d = new Date("2026-11-01");
  assert.deepEqual(classifyBing({ found: true, http: 200, discovered: d, crawled: d }), { state: "indexed", reason: "indexed" });
  assert.equal(classifyBing({ found: false, http: 0, discovered: null, crawled: null }).reason, "bing_unknown");
  assert.equal(classifyBing({ found: true, http: 0, discovered: null, crawled: null }).reason, "bing_unknown");
  assert.equal(classifyBing({ found: true, http: 0, discovered: d, crawled: null }).reason, "discovered");
  assert.equal(classifyBing({ found: true, http: 404, discovered: d, crawled: d }).reason, "not_found");
  assert.equal(classifyBing({ found: true, http: 503, discovered: d, crawled: d }).reason, "server_error");
  assert.equal(classifyBing({ found: true, http: 301, discovered: d, crawled: d }).reason, "redirect");
  assert.equal(bingWhen("/Date(-62135596800000)/"), null);
  assert.equal(bingWhen("/Date(1700000000000)/")?.toISOString(), "2023-11-14T22:13:20.000Z");
  assert.equal(bingWhen(undefined), null);
});

test("Bing throttling and bad keys stop the run", () => {
  assert.ok(isFatal("[Bing Webmaster] 400: ThrottleUser"));
  assert.ok(isFatal("[Bing Webmaster] 401: InvalidApiKey"));
  assert.equal(quotaLeft(900, 1000), 100);
});

test("sitemap problems", async () => {
  const { sitemapProblems } = await import("../lib/index-coverage-math.ts");
  const base = { kind: "urlset", http: 200, pages: 10, children: 0, bytes: 1000, error: "", google: { submitted: true, lastRead: "2026-12-01", errors: 0, warnings: 0 }, bing: { submitted: true, lastRead: null, status: "Success" }, googleOn: true, bingOn: true, childOf: false };
  const now = new Date("2026-12-03");
  assert.deepEqual(sitemapProblems(base, now), []);
  assert.match(sitemapProblems({ ...base, kind: "error", http: 404 }, now)[0].text, /HTTP 404/);
  assert.match(sitemapProblems({ ...base, kind: "invalid" }, now)[0].text, /valid sitemap/);
  assert.match(sitemapProblems({ ...base, pages: 0 }, now)[0].text, /no pages/);
  assert.equal(sitemapProblems({ ...base, google: null }, now)[0].text, "Not submitted in Google Search Console.");
  // A child of a sitemap index doesn't need its own submission.
  assert.deepEqual(sitemapProblems({ ...base, google: null, bing: null, childOf: true }, now), []);
  assert.equal(sitemapProblems({ ...base, google: { submitted: true, lastRead: "2026-12-01", errors: 3 } }, now)[0].level, "high");
  assert.match(sitemapProblems({ ...base, google: { submitted: true, lastRead: "2026-09-01" } }, now)[0].text, /30 days/);
  assert.match(sitemapProblems({ ...base, bing: { submitted: true, lastRead: null, status: "Failed" } }, now)[0].text, /Bing status: Failed/);
  // Engines not connected: no submission warnings.
  assert.deepEqual(sitemapProblems({ ...base, google: null, bing: null, googleOn: false, bingOn: false }, now), []);
});

test("familyOf follows sitemap indexes to every child", async () => {
  const { familyOf } = await import("../lib/index-coverage-math.ts");
  const files = [{ url: "i", parent: "" }, { url: "a", parent: "i" }, { url: "b", parent: "i" }, { url: "c", parent: "a" }, { url: "x", parent: "" }];
  assert.deepEqual(familyOf(files, "i").sort(), ["a", "b", "c", "i"]);
  assert.deepEqual(familyOf(files, "x"), ["x"]);
});
