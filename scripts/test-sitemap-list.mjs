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
