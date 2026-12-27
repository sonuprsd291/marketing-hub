import test from "node:test";
import assert from "node:assert/strict";
import { publishFacebook, publishInstagram } from "../lib/meta-publish.ts";
import { Refused, StillWorking, Temporary } from "../lib/social-publish-rules.ts";

// A made-up Meta: `routes` answer by "METHOD path"; anything not listed gets a default. No network.
const timeout = () => Object.assign(new Error("late"), { name: "TimeoutError" });
const img = (n) => ({ url: `https://s.test/${n}.jpg`, video: false }), mp4 = { url: "https://s.test/v.mp4", video: true };
function meta(answer, work = { frames: [] }) {
  const calls = []; let clock = Date.parse("2027-01-05T05:00:00Z"), n = 0;
  const hit = async (method, path, params = {}) => { calls.push({ method, path, params }); const a = await answer(method, path, params, calls); if (a instanceof Error) throw a; return a ?? { id: `id${++n}` }; };
  const run = { account: "acc", work, save: async () => { run.saves++; }, saves: 0, deadline: clock + 45000, now: () => clock, sleep: async (ms) => { clock += ms; },
    api: { get: (p, q) => hit("GET", p, q), post: (p, q) => hit("POST", p, q), upload: (u, f) => hit("UPLOAD", u, { f }), thumbnail: (v) => hit("THUMB", v) } };
  return { run, calls, sent: (path) => calls.filter((c) => c.method === "POST" && c.path === path) };
}
const ig = (m, p) => p.endsWith("content_publishing_limit") ? { data: [{ quota_usage: 1, config: { quota_total: 100 } }] } : m === "GET" ? { status_code: "FINISHED", permalink: "https://www.instagram.com/p/x/" } : undefined;
const post = (kind, files, cover = null) => ({ kind, text: "Hello", link: null, files, cover });

test("Instagram carousel: one container per picture, in order, then one post", async () => {
  const f = meta(ig), r = await publishInstagram(f.run, post("carousel", [img(1), img(2), img(3)]));
  const made = f.sent("acc/media");
  assert.deepEqual(made.slice(0, 3).map((c) => c.params.image_url), [1, 2, 3].map((n) => img(n).url)); assert.ok(made.slice(0, 3).every((c) => c.params.is_carousel_item === "true"));
  assert.deepEqual(made[3].params, { media_type: "CAROUSEL", children: "id1,id2,id3", caption: "Hello" });
  assert.equal(f.sent("acc/media_publish").length, 1); assert.equal(r.url, "https://www.instagram.com/p/x/");
});
test("Instagram Reel waits for processing and carries on in the next run", async () => {
  let ready = false; const answer = (m, p, q) => m === "GET" && !p.includes("limit") && !ready ? { status_code: "IN_PROGRESS" } : ig(m, p, q);
  const a = meta(answer), reel = post("reel", [mp4], { url: "https://s.test/c.jpg", bytes: async () => Buffer.from("") });
  await assert.rejects(publishInstagram(a.run, reel), StillWorking);
  assert.equal(a.sent("acc/media")[0].params.media_type, "REELS"); assert.equal(a.sent("acc/media")[0].params.cover_url, "https://s.test/c.jpg"); assert.equal(a.sent("acc/media_publish").length, 0);
  ready = true; const b = meta(answer, a.run.work); await publishInstagram(b.run, reel);
  assert.equal(b.sent("acc/media").length, 0, "the video is not sent again"); assert.equal(b.sent("acc/media_publish").length, 1);
});
test("Instagram: lost answer, but the post is live: it is found, not sent again", async () => {
  const work = { frames: [] };
  const a = meta((m, p, q) => p === "acc/media_publish" ? timeout() : ig(m, p, q), work); await assert.rejects(publishInstagram(a.run, post("picture", [img(1)])));
  const b = meta((m, p) => p === "acc/media" ? { data: [{ id: "live9", caption: "Hello", permalink: "https://www.instagram.com/p/live/", timestamp: "2027-01-05T05:00:10+0000" }] } : m === "GET" ? { status_code: "PUBLISHED" } : undefined, work);
  const r = await publishInstagram(b.run, post("picture", [img(1)]));
  assert.equal(b.calls.filter((c) => c.method === "POST").length, 0); assert.deepEqual([r.id, r.url], ["live9", "https://www.instagram.com/p/live/"]);
});
test("Instagram: lost answer and Meta cannot say: nothing is sent again", async () => {
  const work = { frames: [{ container: "c1", sentAt: "2027-01-05T04:59:00Z" }] }, a = meta(() => timeout(), work);
  await assert.rejects(publishInstagram(a.run, post("picture", [img(1)])), Temporary); assert.equal(a.calls.filter((c) => c.method === "POST").length, 0);
});
test("Instagram daily limit stops before anything is made", async () => {
  const a = meta((m, p) => p.endsWith("limit") ? { data: [{ quota_usage: 100, config: { quota_total: 100 } }] } : ig(m, p));
  await assert.rejects(publishInstagram(a.run, post("picture", [img(1)])), (e) => e instanceof Refused && /daily limit/.test(e.message)); assert.equal(a.sent("acc/media").length, 0);
});
test("each Story file is its own Story; a cut-off run goes on with the next one", async () => {
  let n = 0; const work = { frames: [] };
  const a = meta((m, p, q) => p === "acc/media_publish" && ++n === 2 ? Object.assign(new Error("busy"), { status: 500 }) : ig(m, p, q), work);
  await assert.rejects(publishInstagram(a.run, post("story", [img(1), mp4, img(3)])));
  assert.equal(work.frames.filter((f) => f.id).length, 1);
  const b = meta(ig, work), r = await publishInstagram(b.run, post("story", [img(1), mp4, img(3)]));
  assert.equal(r.ids.length, 3); assert.equal(b.sent("acc/media_publish").length, 2); assert.ok(b.sent("acc/media").every((c) => c.params.media_type === "STORIES" && !c.params.caption));
});
test("Facebook carousel: hidden photos first, then one post with all of them", async () => {
  const f = meta((m, p) => p === "acc/feed" ? { id: "acc_77" } : undefined), r = await publishFacebook(f.run, post("carousel", [img(1), img(2)]));
  assert.ok(f.sent("acc/photos").every((c) => c.params.published === "false")); const feed = f.sent("acc/feed")[0].params;
  assert.equal(feed["attached_media[1]"], '{"media_fbid":"id2"}'); assert.equal(r.url, "https://www.facebook.com/acc_77");
});
test("Facebook: lost answer: published posts are read first", async () => {
  const work = { frames: [] }, a = meta(() => timeout(), work); await assert.rejects(publishFacebook(a.run, post("text", [])));
  const b = meta((m) => m === "GET" ? { data: [{ id: "acc_5", message: "Hello", permalink_url: "https://www.facebook.com/acc/posts/5" }] } : undefined, structuredClone(work));
  assert.equal((await publishFacebook(b.run, post("text", []))).id, "acc_5"); assert.equal(b.sent("acc/feed").length, 0);
  const c = meta((m) => m === "GET" ? { data: [] } : { id: "acc_6" }, structuredClone(work)); // it is not there: send it
  assert.equal((await publishFacebook(c.run, post("text", []))).id, "acc_6"); assert.equal(c.sent("acc/feed").length, 1);
});
const fbVideo = (extra) => (m, p, q) => extra?.(m, p, q) ?? (q.upload_phase === "start" ? { video_id: "v1", upload_url: "https://rupload.facebook.com/video-upload/v1" } : m === "UPLOAD" || q.upload_phase === "finish" ? { success: true } : m === "GET" && p === "v1" ? { status: { video_status: "ready", publishing_phase: { status: "complete" } } } : undefined);
test("Facebook Reel: start, fetch, finish, live, cover; a cover problem is only a note", async () => {
  const f = meta(fbVideo((m) => m === "THUMB" ? Object.assign(new Error("no"), { status: 403, code: 200 }) : undefined));
  const r = await publishFacebook(f.run, post("reel", [mp4], { url: "https://s.test/c.jpg", bytes: async () => Buffer.from("x") }));
  assert.equal(r.url, "https://www.facebook.com/reel/v1"); assert.match(f.run.work.note, /pages_manage_engagement/);
  assert.deepEqual(f.sent("acc/video_reels").map((c) => c.params.upload_phase), ["start", "finish"]);
});
test("Facebook refuses a video: a plain reason", async () => {
  const f = meta(fbVideo((m, p) => m === "GET" && p === "v1" ? { status: { video_status: "error", processing_phase: { status: "error", error: { code: 1363128, message: "raw" } } } } : undefined));
  await assert.rejects(publishFacebook(f.run, post("reel", [mp4])), (e) => e instanceof Refused && /3 to 90 seconds/.test(e.message));
});
