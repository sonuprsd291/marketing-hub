import test from "node:test";
import assert from "node:assert/strict";
import { securityAlerts, mergeSnapshot, unpublishedMessage, plannedCleanUp } from "../lib/site-security-rules.ts";

const snap = (o = {}) => ({ at: "2026-12-18T00:00:00Z", published: Array.from({ length: 60 }, (_, i) => `post:${i + 1}`), leftPublished: [], admins: [{ id: 1, since: null }], plugins: [{ plugin: "wordfence/wordfence.php", active: true, version: "8" }, { plugin: "seo-by-rank-math/rank-math.php", active: true, version: "1" }], ...o });

test("41 posts switched to draft overnight is a critical alert, with where they went", () => {
  const cur = snap({ published: Array.from({ length: 19 }, (_, i) => `post:${i + 1}`), leftPublished: Array.from({ length: 41 }, (_, i) => ({ key: `post:${i + 20}`, link: `https://x.com/post-${i + 20}/`, status: "draft" })) });
  const [a] = securityAlerts(snap(), cur);
  assert.equal(a.type, "posts_unpublished");
  assert.equal(a.severity, "critical");
  assert.match(a.message, /^41 published posts and pages were taken down since the last check \(41 to draft\): \/post-20\//);
});

test("normal editing (a couple of posts unpublished) and a first run raise nothing", () => {
  assert.deepEqual(securityAlerts(snap(), snap({ published: snap().published.slice(2) })), []);
  assert.deepEqual(securityAlerts(null, snap()), []);
});

test("a new administrator and a switched-off security plugin are flagged", () => {
  const out = securityAlerts(snap(), snap({ admins: [{ id: 1, since: null }, { id: 77, since: "2026-12-18" }], plugins: [{ plugin: "wordfence/wordfence.php", active: false, version: "8" }, { plugin: "seo-by-rank-math/rank-math.php", active: true, version: "1" }, { plugin: "wp-file-manager/file_folder_manager.php", active: true, version: "7" }] }));
  assert.deepEqual(out.map((a) => [a.type, a.severity]), [["wp_new_admin", "critical"], ["wp_plugins_changed", "critical"]]);
  assert.match(out[0].message, /user id 77/);
  assert.match(out[1].message, /New plugin installed: wp-file-manager\. Security plugin switched off: wordfence\./);
});

test("a part the login can't read keeps yesterday's value, so it doesn't look like a change", () => {
  const prev = snap();
  const m = mergeSnapshot(prev, snap({ admins: null, plugins: null }));
  assert.deepEqual(m.admins, prev.admins);
  assert.deepEqual(securityAlerts(prev, snap({ admins: null, plugins: null, published: null })), []);
});

test("a draft is named by its slug or title, never by a bare /", () => {
  const off = [["", "price-list__trashed", ""], ["", "", "Spring <b>sale</b>"], ["", "", ""], ["", "about", ""], ["", "team", ""], ["", "news", ""]].map(([, slug, title], i) => ({ key: `page:${i + 1}`, link: `https://x.com/?page_id=${i + 1}`, status: "draft", slug: slug.replace("__trashed", "__trashed-2"), title }));
  const [a] = securityAlerts(snap({ published: off.map((p) => p.key) }), snap({ published: [], leftPublished: off }));
  assert.match(a.message, /\/price-list\//); assert.match(a.message, /“Spring sale”/);
  assert.doesNotMatch(a.message, /: \/,|, \/,/);
  assert.match(unpublishedMessage(["page:3"], off, true), /^1 published post or page was taken down and is not back \(1 to draft\): page 3\./);
  assert.match(unpublishedMessage(["post:9"], null), /post 9/);
});

test("pages whose old addresses redirect or answer 410 look like a clean-up, not a hack", () => {
  const off = Array.from({ length: 10 }, (_, i) => ({ key: `post:${i}`, link: `https://x.com/?p=${i}`, status: "draft", slug: `p${i}` })), keys = off.map((p) => p.key);
  const says = (f) => plannedCleanUp(keys, off, (slug) => f(Number(slug.slice(1))));
  assert.match(says((i) => (i < 6 ? "forwards" : i < 9 ? "gone" : undefined)), /^10 posts and pages were taken down, and 6 now lead to another page of the site and 3 answer “gone for good” \(410\)/);
  assert.equal(says(() => "other"), null, "broken addresses: could be a hack");
  assert.equal(says((i) => (i < 4 ? "forwards" : undefined)), null, "too few answers to say");
  assert.equal(says((i) => (i < 7 ? "forwards" : "other")), null, "too many are broken");
  assert.equal(plannedCleanUp(keys, null, () => "gone"), null, "drafts could not be read");
});
