import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crawlVerdict, crawlDue, searchOverlap, redirectNote, urlKey, redirectTargets, redirectOf, CRAWL, CRAWL_FILTERS } from "../lib/crawl-math.ts";

const page = (o = {}) => ({ status: 200, finalUrl: "https://ex.com/a", hops: [], type: "text/html", title: "A", description: "", h1: "A", h1Count: 1, canonical: "https://ex.com/a", robots: "", noindex: false, words: 300, ms: 200, bytes: 1000, error: "", ...o });

test("one verdict per page, most serious first", () => {
  assert.equal(crawlVerdict("https://ex.com/a", null), null);
  assert.equal(crawlVerdict("https://ex.com/a", page()), "ok");
  assert.equal(crawlVerdict("https://ex.com/a", page({ canonical: "https://EX.com/a#top" })), "ok", "fragment and host case don't count");
  assert.equal(crawlVerdict("https://ex.com/a", page({ canonical: "https://ex.com/b" })), "canonical_elsewhere");
  assert.equal(crawlVerdict("https://ex.com/a", page({ noindex: true, canonical: "https://ex.com/b" })), "noindex");
  assert.equal(crawlVerdict("https://ex.com/a", page({ status: 404 })), "broken");
  assert.equal(crawlVerdict("https://ex.com/a", page({ status: 410 })), "broken");
  assert.equal(crawlVerdict("https://ex.com/a", page({ status: 503 })), "server_error");
  assert.equal(crawlVerdict("https://ex.com/a", page({ status: 0, error: "No answer in time." })), "unreachable");
  const hop = [{ url: "https://ex.com/a", status: 301 }];
  assert.equal(crawlVerdict("https://ex.com/a", page({ hops: hop, finalUrl: "https://ex.com/b", canonical: "https://ex.com/b" })), "redirect");
  assert.equal(crawlVerdict("https://ex.com/a", page({ hops: hop, finalUrl: "https://ex.com/b", status: 404 })), "redirect_broken");
  assert.equal(crawlVerdict("https://ex.com/a", page({ hops: hop, status: 301, error: "Too many redirects (more than 5)." })), "redirect_broken", "a redirect loop is broken, not 'didn't answer'");
  // A redirect ending on a canonical elsewhere is still reported as the redirect (what to fix first).
  assert.equal(crawlVerdict("https://ex.com/a", page({ hops: hop, finalUrl: "https://ex.com/b", canonical: "https://ex.com/c" })), "redirect");
});

test("filters group the verdicts, and every verdict has copy", () => {
  assert.deepEqual(CRAWL_FILTERS.redirect, ["redirect", "redirect_home", "redirect_broken"]);
  assert.ok(CRAWL_FILTERS.broken.includes("redirect_broken") && CRAWL_FILTERS.broken.includes("server_error"));
  for (const [k, v] of Object.entries(CRAWL)) { assert.ok(v.label, k); if (k !== "ok") assert.ok(v.advice.length > 20, k); }
});

test("redirect note shows the target and each hop's code", () => {
  const two = page({ hops: [{ url: "http://ex.com/a", status: 301 }, { url: "https://ex.com/a", status: 302 }], finalUrl: "https://ex.com/new" });
  assert.equal(redirectNote(two, (u) => new URL(u).pathname), "→ /new (301 → 302, 2 hops)");
  assert.equal(redirectNote(page({ hops: [{ url: "https://ex.com/a", status: 301 }], finalUrl: "https://ex.com/gone", status: 404 })), "→ https://ex.com/gone (301, ends 404)");
  assert.equal(redirectNote(page()), "");
  assert.equal(redirectNote(null), "");
});

test("due pages: never fetched first, problems rechecked sooner than healthy pages", () => {
  const now = new Date("2026-12-14T00:00:00Z"), ago = (d) => new Date(now.getTime() - d * 864e5);
  const rows = [
    { url: "https://ex.com/ok-new", crawl: page(), crawledAt: ago(1) },
    { url: "https://ex.com/ok-old", crawl: page(), crawledAt: ago(8) },
    { url: "https://ex.com/broken", crawl: page({ status: 404 }), crawledAt: ago(3) },
    { url: "https://ex.com/never", crawl: null, crawledAt: null },
  ];
  assert.deepEqual(crawlDue(rows, now, 10).map((r) => r.url), ["https://ex.com/never", "https://ex.com/ok-old", "https://ex.com/broken"]);
  assert.deepEqual(crawlDue(rows, now, 1).map((r) => r.url), ["https://ex.com/never"]);
});

test("sitemap against Google search", () => {
  const search = new Map([[urlKey("https://ex.com/a"), { clicks: 3, impressions: 50 }], [urlKey("https://ex.com/old"), { clicks: 0, impressions: 40 }], [urlKey("https://ex.com/?p=12"), { clicks: 1, impressions: 10 }], [urlKey("https://ex.com/zero"), { clicks: 0, impressions: 0 }]]);
  assert.deepEqual(searchOverlap(["https://ex.com/a", "https://EX.com/b", "https://ex.com/zero"], search), { both: 1, sitemapOnly: 2, searchOnly: 2, searchOnlyImpressions: 50 });
  assert.equal(urlKey("https://EX.com/a#x"), "https://ex.com/a");
  assert.equal(urlKey("not a url "), "not a url");
});

test("page fetch is safe, read-only and capped", () => {
  const src = readFileSync(new URL("../lib/url-crawl.ts", import.meta.url), "utf8");
  assert.match(src, /^import "server-only";/);
  assert.match(src, /resolvePublicUrl\(current\)/, "every hop is checked to be a public address");
  assert.match(src, /pinnedFetch\(u, address/, "and requested at the checked address");
  assert.doesNotMatch(src, /method:\s*"(POST|PUT|DELETE|PATCH)"/);
  assert.match(src, /MAX_HOPS = 5/);
  assert.match(src, /MAX_BYTES = 1_500_000/);
});

test("index coverage: one-off checks stay on the client's site, need edit rights and respect the Google limit", () => {
  const lib = readFileSync(new URL("../lib/index-coverage.ts", import.meta.url), "utf8");
  assert.match(lib, /sameSite\(u, c\.website\)\) throw new Error/);
  assert.match(lib, /\.slice\(0, 20\)/);
  assert.match(lib, /i >= google \? "Today's Google limit is used up"/);
  assert.match(lib, /export const tracked = or\(eq\(indexStatus\.inSitemap, true\), ne\(indexStatus\.origin, "sitemap"\)\)/);
  const actions = readFileSync(new URL("../app/(app)/seo/index-actions/actions.ts", import.meta.url), "utf8");
  assert.match(actions, /export async function checkOneUrl\(fd: FormData\) \{\n  await requirePermission\("edit_content"\);/);
  const write = readFileSync(new URL("../lib/mcp-write.ts", import.meta.url), "utf8");
  assert.match(write, /export async function checkPagesTool\(w: Who, a: \{ client: string; pages: string\[\]; watch\?: boolean \}\) \{\n  await allowChange\(w, "drafts", "edit_content"\);/);
  assert.match(write, /checkUrls\(c, urls, \{ watch: a\.watch \?\? false \}\)/);
});

test("redirectTargets: maps redirected addresses to where they end, ignoring other pages", () => {
  const facts = (o) => ({ status: 200, finalUrl: "", hops: [], type: "text/html", title: "", description: "", h1: "", h1Count: 1, canonical: "", noindex: false, words: 300, error: "", ...o });
  const m = redirectTargets([
    { url: "http://shop.in/old", crawl: facts({ finalUrl: "https://shop.in/new", hops: [{ url: "http://shop.in/old", status: 301 }] }) },
    { url: "https://shop.in/gone", crawl: facts({ status: 404, finalUrl: "https://shop.in/x", hops: [{ url: "https://shop.in/gone", status: 301 }] }) },
    { url: "https://shop.in/fine", crawl: facts({ finalUrl: "https://shop.in/fine" }) },
    { url: "https://shop.in/unchecked", crawl: null },
  ]);
  assert.equal(m.size, 2);
  assert.deepEqual(redirectOf(m, "http://shop.in/old"), { to: "https://shop.in/new", broken: false });
  assert.deepEqual(redirectOf(m, "https://shop.in/gone"), { to: "https://shop.in/x", broken: true });
  assert.equal(redirectOf(m, "https://shop.in/fine"), null);
  assert.equal(redirectOf(m, "https://shop.in/unchecked"), null);
});
