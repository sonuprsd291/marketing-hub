import test from "node:test";
import assert from "node:assert/strict";
import { duplicateGroups, slugCopies, titleMismatch, likelyNotIndexedReason, qualityReport, contentQualityAlert } from "../lib/content-quality-rules.ts";

const S = "https://notapetbottle.com";
const pg = (path, o = {}) => ({ url: `${S}${path}`, title: `Title ${path}`, h1: "Not A Pet Bottle", words: 900, ...o });

test("duplicate titles and H1s group pages, biggest first", () => {
  const pages = [pg("/a/", { title: "Same" }), pg("/b/", { title: "same " }), pg("/c/", { title: "Other" })];
  assert.deepEqual(duplicateGroups(pages, "title").map((g) => g.urls.length), [2]);
  assert.equal(duplicateGroups(pages, "h1")[0].urls.length, 3);
});

test("slug copies need the original to exist", () => {
  const r = slugCopies([`${S}/pla-cups/`, `${S}/pla-cups-2/`, `${S}/lonely-3/`]);
  assert.deepEqual(r, [{ copy: `${S}/pla-cups-2/`, original: `${S}/pla-cups/` }]);
});

test("a laptop title on a bottle page is a mismatch; a matching title is not", () => {
  assert.equal(titleMismatch(`${S}/copper-water-bottle-benefits/`, "Dell Inspiron 15 Laptop Review"), true);
  assert.equal(titleMismatch(`${S}/copper-water-bottle-benefits/`, "Copper Bottle Benefits: 7 Reasons"), false);
  assert.equal(titleMismatch(`${S}/about/`, "Anything"), false); // one-word slug: not enough to judge
});

test("likely reason picks the strongest fault, and ignores template word counts", () => {
  assert.equal(likelyNotIndexedReason(pg("/x/", { noindex: true }), { duplicateTitle: false, slugCopy: false }).code, "noindex");
  assert.equal(likelyNotIndexedReason(pg("/x/", { canonical: `${S}/y/` }), { duplicateTitle: false, slugCopy: false }).code, "canonical_elsewhere");
  assert.equal(likelyNotIndexedReason(pg("/x/", { words: 120 }), { duplicateTitle: false, slugCopy: false }).code, "thin");
  assert.equal(likelyNotIndexedReason(pg("/x/", { words: 78, template: true }), { duplicateTitle: false, slugCopy: false }).code, "weak_links");
  assert.equal(likelyNotIndexedReason(pg("/x/"), { duplicateTitle: true, slugCopy: false }).code, "duplicate_title");
});

test("report and alert", () => {
  const pages = [
    ...Array.from({ length: 6 }, (_, i) => pg(`/thin-${i}/`, { words: 100, googleReason: "crawled" })),
    pg("/pla-cups/"), pg("/pla-cups-2/", { googleReason: "crawled" }),
    pg("/one/", { title: "Dup" }), pg("/two/", { title: "Dup" }), pg("/three/", { title: "Dup" }), pg("/four/", { title: "Dup" }),
  ];
  const r = qualityReport(pages);
  assert.equal(r.notIndexed.length, 7);
  assert.equal(r.reasonCounts.thin, 6);
  assert.equal(r.reasonCounts.slug_copy, 1);
  const a = contentQualityAlert(r);
  assert.equal(a.type, "content_quality");
  assert.match(a.message, /4 pages share 1 title/);
  assert.match(a.message, /7 pages crawled but not indexed/);
  assert.equal(contentQualityAlert(qualityReport([pg("/a/"), pg("/b/")])), null);
});
