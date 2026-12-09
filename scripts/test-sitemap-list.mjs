import test from "node:test";
import assert from "node:assert/strict";
import { sitemapList, sameSite } from "../lib/sitemap.ts";
test("sitemap list accepts lines, commas and de-duplicates", () => {
  assert.deepEqual(sitemapList("https://a.com/s.xml\nhttps://a.com/s.xml, https://blog.a.com/s.xml  "), ["https://a.com/s.xml", "https://blog.a.com/s.xml"]);
  assert.deepEqual(sitemapList(null), []);
});
test("same site allows www and subdomains but not other domains", () => {
  assert.ok(sameSite("https://blog.a.com/x", "https://www.a.com"));
  assert.ok(sameSite("https://www.a.com/x", "https://a.com"));
  assert.ok(!sameSite("https://evil-a.com/x", "https://a.com"));
  assert.ok(!sameSite("https://a.com.evil.com/x", "https://a.com"));
});

test("readSitemapTree: robots, index, children, gzip, broken file, guesses dropped", async () => {
  const { readSitemapTree, sitemapText } = await import("../lib/sitemap.ts");
  const { gzipSync } = await import("node:zlib");
  const gz = await sitemapText(new Uint8Array(gzipSync(`<urlset><url><loc>https://a.com/z</loc></url></urlset>`)));
  const ok = (text) => ({ http: 200, text, bytes: text.length, error: "" });
  const files = {
    "https://a.com/robots.txt": ok("Sitemap: https://a.com/idx.xml"),
    "https://a.com/idx.xml": ok(`<sitemapindex><sitemap><loc>https://a.com/p.xml</loc></sitemap><sitemap><loc>https://a.com/gz.xml.gz</loc></sitemap><sitemap><loc>https://a.com/gone.xml</loc></sitemap></sitemapindex>`),
    "https://a.com/p.xml": ok(`<urlset><url><loc>https://a.com/x</loc></url><url><loc>https://a.com/y</loc></url></urlset>`),
    "https://a.com/gz.xml.gz": ok(gz.text),
  };
  const read = async (u) => files[u] ?? { http: 404, text: "", bytes: 0, error: "HTTP 404" };
  const t = await readSitemapTree("https://a.com", null, [], read);
  assert.deepEqual(t.files.map((f) => [f.url.slice(14), f.kind, f.pages, f.parent.slice(14)]), [["idx.xml", "index", 0, ""], ["p.xml", "urlset", 2, "idx.xml"], ["gz.xml.gz", "urlset", 1, "idx.xml"], ["gone.xml", "error", 0, "idx.xml"]]);
  assert.deepEqual(t.pages.map((p) => [p.url.slice(14), p.sitemap.slice(14)]), [["x", "p.xml"], ["y", "p.xml"], ["z", "gz.xml.gz"]]);
  // A page in two sitemaps counts in both.
  const both = { "https://c.com/robots.txt": ok("Sitemap: https://c.com/sitemap.xml\nSitemap: https://c.com/page-sitemap.xml"), "https://c.com/sitemap.xml": ok(`<urlset><url><loc>https://c.com/a</loc></url></urlset>`), "https://c.com/page-sitemap.xml": ok(`<urlset><url><loc>https://c.com/a</loc></url><url><loc>https://c.com/b</loc></url></urlset>`) };
  const t2 = await readSitemapTree("https://c.com", null, [], async (u) => both[u] ?? { http: 404, text: "", bytes: 0, error: "HTTP 404" });
  assert.deepEqual(t2.pages.map((p) => [p.url.slice(14), p.sitemap.slice(14), p.sitemaps.map((s) => s.slice(14))]), [["a", "sitemap.xml", ["sitemap.xml", "page-sitemap.xml"]], ["b", "page-sitemap.xml", ["page-sitemap.xml"]]]);
  const { listedIn } = await import("../lib/index-coverage-math.ts");
  const ps = new Set(["https://c.com/page-sitemap.xml"]);
  assert.equal(t2.pages.filter((p) => listedIn(p, ps)).length, 2);
  assert.equal(listedIn({ sitemap: "https://c.com/page-sitemap.xml" }, ps), true, "older rows without the list still match");
  // Nothing found: the guesses stay so the page can say sitemap.xml doesn't open.
  const none = await readSitemapTree("https://b.com", null, [], async () => ({ http: 404, text: "", bytes: 0, error: "HTTP 404" }));
  assert.equal(none.files.length, 2); assert.equal(none.files[0].http, 404);
});
