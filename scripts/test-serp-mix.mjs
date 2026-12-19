import test from "node:test";
import assert from "node:assert/strict";
import { directoryName, siteKind, serpMix, pageKind, intentCheck, directoryShare } from "../lib/serp-mix-rules.ts";

const row = (position, domain, path = "/") => ({ position, domain, url: `https://${domain}${path}` });

test("directories match sub-domains", () => {
  assert.equal(directoryName("dir.indiamart.com"), "IndiaMART");
  assert.equal(directoryName("www.justdial.com"), "Justdial");
  assert.equal(directoryName("notindiamart.com"), null);
});

test("site kinds", () => {
  assert.equal(siteKind(row(1, "amazon.in", "/dp/x")), "marketplace");
  assert.equal(siteKind(row(1, "example.com", "/blog/what-is-pla/")), "article");
  assert.equal(siteKind(row(1, "en.wikipedia.org", "/wiki/PLA")), "article");
  assert.equal(siteKind(row(1, "maker.in", "/products/cups/")), "business");
});

test("directories leading page one", () => {
  const rows = [row(1, "dir.indiamart.com"), row(2, "justdial.com"), row(3, "tradeindia.com"), row(4, "exportersindia.com"), row(5, "a.com"), row(6, "b.com"), row(11, "indiamart.com")];
  const m = serpMix(rows);
  assert.equal(m.total, 6);
  assert.equal(m.counts.directory, 4);
  assert.equal(intentCheck(m, "https://client.in/products/x/").status, "directories");
});

test("blog post against a buying page is a mismatch; and the reverse", () => {
  const buying = serpMix([row(1, "a.com", "/products/x"), row(2, "b.com"), row(3, "amazon.in", "/dp/1"), row(4, "indiamart.com"), row(5, "c.com")]);
  assert.equal(pageKind("https://client.in/blog/biodegradable-cups/"), "article");
  assert.equal(intentCheck(buying, "https://client.in/blog/biodegradable-cups/").status, "mismatch");
  const reading = serpMix([row(1, "en.wikipedia.org", "/wiki/x"), row(2, "a.com", "/blog/x/"), row(3, "quora.com", "/q"), row(4, "b.com", "/what-is-x/"), row(5, "youtube.com", "/watch")]);
  assert.equal(intentCheck(reading, "https://client.in/products/cups/").status, "mismatch");
  assert.equal(intentCheck(reading, "https://client.in/blog/what-is-x/").status, "fits");
  assert.equal(intentCheck(serpMix([]), null).status, "unknown");
});

test("directory share across a group", () => {
  const d = directoryShare([[row(1, "indiamart.com"), row(2, "a.com")], [row(3, "justdial.com"), row(4, "indiamart.com"), row(5, "b.com"), row(6, "c.com")], []]);
  assert.equal(d.keywords, 2);
  assert.equal(d.withDirectory, 2);
  assert.equal(d.sharePct, 50);
  assert.deepEqual(d.sites[0], { name: "IndiaMART", keywords: 2, bestPosition: 1 });
});
