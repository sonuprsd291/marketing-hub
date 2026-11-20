import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const src = ts.transpileModule(readFileSync(new URL("../lib/sitemap.ts", import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText;
const m = { exports: {} }; new Function("module", "exports", "require", src)(m, m.exports, () => ({}));
const { parseSitemapXml, rankLinkCandidates } = m.exports;

test("parses urls and nested sitemaps", () => {
  const p = parseSitemapXml("<sitemapindex><sitemap><loc>https://a.com/s1.xml</loc></sitemap></sitemapindex>");
  assert.deepEqual(p.sitemaps, ["https://a.com/s1.xml"]); assert.equal(p.urls.length, 0);
  const q = parseSitemapXml("<urlset><url><loc>https://a.com/blog/x?a=1&amp;b=2</loc></url><url><loc><![CDATA[https://a.com/y]]></loc></url></urlset>");
  assert.deepEqual(q.urls, ["https://a.com/blog/x?a=1&b=2", "https://a.com/y"]);
});
test("ranks relevant same-site pages and drops junk", () => {
  const urls = ["https://a.com/", "https://a.com/blogs/news/white-label-water-guide", "https://a.com/products/packaged-drinking-water", "https://a.com/cart", "https://a.com/about", "https://evil.com/white-label-water", "http://a.com/white-label", "https://a.com/blogs/news?page=2", "https://a.com/self"];
  const r = rankLinkCandidates(urls, "https://www.a.com", ["white label water", "packaged drinking water"], 10, "https://a.com/self");
  assert.equal(r[0], "https://a.com/blogs/news/white-label-water-guide".length ? r[0] : "");
  assert.ok(r.includes("https://a.com/products/packaged-drinking-water"));
  for (const bad of ["https://a.com/", "https://a.com/cart", "https://evil.com/white-label-water", "http://a.com/white-label", "https://a.com/self", "https://a.com/blogs/news?page=2"]) assert.ok(!r.includes(bad), bad);
  assert.ok(r.indexOf("https://a.com/about") > r.indexOf("https://a.com/products/packaged-drinking-water"));
});
