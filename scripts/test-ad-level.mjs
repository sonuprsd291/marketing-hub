import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";
const require = createRequire(import.meta.url);
const { judgeRows, byCreative, sortAds, creativeInfo, hookRate, costPer } = require("../lib/ad-level-math.ts");
const row = (id, spend, leads, extra = {}) => ({ id, name: id, status: "ACTIVE", campaignId: "c1", campaign: "C1", adsetId: "s1", adset: "S1", frequency: 1, videoPlays: 0, spend, impressions: 1000, clicks: 10, leads, purchases: 0, revenue: 0, creativeKey: id, thumbnail: null, format: null, ...extra });

test("each ad is judged against its own campaign", () => {
  const v = judgeRows([row("good", 500, 20), row("costly", 1500, 10), row("none", 900, 0), row("new", 50, 0), row("few", 60, 1), row("other", 5000, 10, { campaignId: "c2" }), row("other2", 5000, 10, { campaignId: "c2" })], false);
  assert.deepEqual(Object.fromEntries(v), { good: "best", costly: "costly", none: "no_results", new: "early", few: "early", other: "average", other2: "average" });
});
test("no verdict without a fair comparison", () => {
  assert.equal(judgeRows([row("only", 5000, 50)], false).get("only"), null);
  assert.equal(judgeRows([row("a", 900, 0), row("b", 900, 2)], false).get("a"), null);
});
test("shops are judged on purchases, not leads", () => {
  const v = judgeRows([row("a", 500, 0, { purchases: 10 }), row("b", 500, 40)], true);
  assert.equal(v.get("a"), "best"); assert.equal(v.get("b"), "no_results");
});
test("same media across ads is one creative", () => {
  const list = byCreative([row("a", 100, 2, { creativeKey: "v" }), row("b", 300, 3, { creativeKey: "v", thumbnail: "https://x/y.jpg" }), row("c", 50, 1)]);
  assert.equal(list.length, 2);
  assert.deepEqual([list[0].name, list[0].ads, list[0].spend, list[0].leads, list[0].thumbnail], ["b", 2, 400, 5, "https://x/y.jpg"]);
});
test("sorting by cost puts ads without results last and leaves the input alone", () => {
  const rows = [row("none", 900, 0), row("dear", 400, 2), row("cheap", 100, 2)];
  assert.deepEqual(sortAds(rows, "cost", false).map((r) => r.id), ["cheap", "dear", "none"]);
  assert.equal(rows[0].id, "none");
  assert.equal(costPer(rows[0], false), null); assert.equal(hookRate({ videoPlays: 0, impressions: 10 }), null);
});
test("creative details: shared key, format, https pictures only", () => {
  assert.deepEqual(creativeInfo("1", { id: "9", video_id: "v1", thumbnail_url: "https://x/t.jpg" }), { creativeKey: "v1", thumbnail: "https://x/t.jpg", format: "Video" });
  assert.equal(creativeInfo("1", { id: "9", image_hash: "h", image_url: "javascript:alert(1)" }).thumbnail, null);
  assert.deepEqual(creativeInfo("1", { id: "9", image_hash: "h", object_story_spec: { link_data: { child_attachments: [{}, {}] } } }), { creativeKey: "9", thumbnail: null, format: "Carousel" });
  assert.equal(creativeInfo("1").creativeKey, "ad:1");
});

const metaWith = (reply) => {
  const calls = [], m = { exports: {} };
  const src = ts.transpileModule(readFileSync(new URL("../lib/integrations/meta.ts", import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2022" } }).outputText;
  const mocks = { "../settings": { getIntegration: async () => ({ accessToken: "x" }) }, "./http": { jsonFetch: async (_s, url) => { const u = new URL(url); calls.push(u); return reply(u); } } };
  new Function("module", "exports", "require", src)(m, m.exports, (id) => mocks[id]);
  return { api: m.exports, calls };
};
test("Meta is asked for the exact dates and level", async () => {
  const { api, calls } = metaWith(() => ({ data: [{ ad_id: "7", ad_name: "Ad", adset_id: "5", adset_name: "Set", campaign_id: "3", campaign_name: "Camp", frequency: "1.5", spend: "10", impressions: "100", inline_link_clicks: "4", actions: [{ action_type: "video_view", value: "30" }, { action_type: "lead", value: "2" }] }] }));
  const [r] = await api.metaLevelInsights("1", "ad", "2026-01-01", "2026-01-07");
  assert.equal(calls[0].searchParams.get("level"), "ad");
  assert.deepEqual(JSON.parse(calls[0].searchParams.get("time_range")), { since: "2026-01-01", until: "2026-01-07" });
  assert.deepEqual([r.id, r.adset, r.campaignId, r.frequency, r.videoPlays, r.leads, r.clicks], ["7", "Set", "3", 1.5, 30, 2, 4]);
  const [set] = await api.metaLevelInsights("1", "adset", "2026-01-01", "2026-01-07");
  assert.equal(set.id, "5"); assert.ok(!calls[1].searchParams.get("fields").includes("ad_name"));
});
test("objects are read 50 at a time and merged", async () => {
  const { api, calls } = metaWith((u) => Object.fromEntries(u.searchParams.get("ids").split(",").map((id) => [id, { id }])));
  const out = await api.metaObjects(Array.from({ length: 120 }, (_, i) => String(i)), "effective_status");
  assert.equal(calls.length, 3); assert.equal(Object.keys(out).length, 120);
  assert.deepEqual(await api.metaObjects([], "x"), {}); assert.equal(calls.length, 3);
});
