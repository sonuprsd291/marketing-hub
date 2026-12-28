import test from "node:test";
import assert from "node:assert/strict";
import { mergePlanned, offPageName, plannedCheck, plannedKeys, plannedLabel, readRemovals } from "../lib/planned-removals-rules.ts";
import { securityAlerts } from "../lib/site-security-rules.ts";
import { emptyChecked, recheckSecurity } from "../lib/alert-recheck-rules.ts";

const off = (n, from = 1) => Array.from({ length: n }, (_, i) => ({ key: `post:${from + i}`, link: `https://pots.test/?p=${from + i}`, status: "draft", slug: `old-post-${from + i}`, title: "" }));
const snap = (published, leftPublished = []) => ({ at: "", published, leftPublished, admins: null, plugins: null });
const list = (text) => readRemovals(text, "https://www.pots.test").pages.map((page) => ({ page }));

test("pasted addresses: full or only the path; other sites and the front page are refused", () => {
  const r = readRemovals("https://pots.test/blog/a/?utm=1\n/blog/B/\nhttps://other.test/x\nhttps://pots.test/\n/blog/a", "https://www.pots.test");
  assert.deepEqual(r.pages, ["pots.test/blog/a", "pots.test/blog/b"]); assert.deepEqual(r.bad, ["https://other.test/x", "https://pots.test/"]);
});
test("a planned cleanup of 102 posts raises no hack alert; six others still do", () => {
  const all = off(102), planned = plannedKeys(list(all.map((p) => `/blog/${p.slug}/`).join("\n")), all);
  assert.equal(planned.size, 102);
  assert.deepEqual(securityAlerts(snap(all.map((p) => p.key)), snap([], all), planned), []);
  assert.equal(securityAlerts(snap(all.map((p) => p.key)), snap([], all)).length, 1, "not planned: still an alert");
  const more = off(6, 500), a = securityAlerts(snap([...all, ...more].map((p) => p.key)), snap([], [...all, ...more]), planned);
  assert.equal(a[0].evidence.items.length, 6);
});
test("an open alert closes when all its pages are planned, and says why", () => {
  const pages = off(6), rows = new Map([["posts_unpublished", { resolved: false, closedHow: null, quiet: false, day: "2026-12-20", lastDay: null, evidence: { items: pages.map((p) => p.key) }, message: "" }]]);
  const x = emptyChecked(); recheckSecurity(rows, snap([], pages), x, new Set(pages.map((p) => p.key)));
  assert.equal(x.gone.get("posts_unpublished"), "The pages were removed on purpose.");
  const y = emptyChecked(); recheckSecurity(rows, snap([], pages), y, new Set(["post:1"]));
  assert.ok(y.still.has("posts_unpublished")); assert.equal(y.items.get("posts_unpublished").items.length, 5);
});
test("a page is recognised by its address, or by its short name when that is all there is", () => {
  const is = plannedCheck([{ page: "pots.test/blog/a" }, { page: "~old-post" }]);
  assert.ok(is("https://www.pots.test/blog/a/")); assert.ok(is("https://pots.test/news/old-post/")); assert.ok(!is("https://pots.test/blog/b")); assert.ok(!is("https://pots.test/"));
  assert.equal(offPageName({ key: "post:1", link: "https://pots.test/blog/x__trashed/", status: "trash" }), "pots.test/blog/x");
  assert.equal(offPageName({ key: "post:1", link: "", status: "draft" }), null);
  assert.equal(plannedLabel("pots.test/blog/a"), "/blog/a/");
});
test("each page is remembered once", () => {
  const l = mergePlanned([{ page: "a/b", at: "1", by: "x" }], ["a/b", "a/c", "a/c"], "y", "2", "al");
  assert.deepEqual(l.map((p) => p.page), ["a/b", "a/c"]); assert.equal(l[1].alert, "al");
});
