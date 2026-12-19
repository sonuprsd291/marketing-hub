import test from "node:test";
import assert from "node:assert/strict";
import { securityAlerts, mergeSnapshot } from "../lib/site-security-rules.ts";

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
