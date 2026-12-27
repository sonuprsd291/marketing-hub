/**
 * The whole path of a post from Content Hub: upload, hand-over, approval, publishing, result. Against a real Postgres,
 * with a made-up file storage and a made-up Meta (every request is answered here; nothing leaves this machine).
 *   npm run test:content-hub      (run `npm run db:migrate` first)
 * Only runs on a local database. Creates its own two clients and one user, and removes what it made.
 */
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { and, eq, inArray, lte } from "drizzle-orm";

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.log("Not a local database; skipping the Content Hub end-to-end test."); process.exit(0); }
Object.assign(process.env, { STORAGE_ENDPOINT: "https://storage.test", STORAGE_BUCKET: "posts-bucket", STORAGE_ACCESS_KEY_ID: "key", STORAGE_SECRET_ACCESS_KEY: "TOPSECRET", META_ACCESS_TOKEN: "EAAtesttoken" });

const { db } = await import("../lib/db/index.ts");
const { clients, integrations, postMedia, settings, socialPosts, users } = await import("../lib/db/schema.ts");
const W = await import("../lib/mcp-write.ts"), T = await import("../lib/mcp-tools.ts");
const { approvePost, rejectPost } = await import("../lib/social-approve.ts");
const { publishDuePosts, publishPost } = await import("../lib/jobs/social.ts");
const { cleanupPostMedia } = await import("../lib/post-media.ts");
const { postVersion } = await import("../lib/post-rules.ts");

// ─── Made-up storage and Meta ───
const store = new Map(), logged = [];
let calls = [], rule = () => undefined, made = 0;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const fail = (status, code, extra = {}) => json({ error: { message: "raw", code, ...extra } }, status);
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(String(input)), method = init.method ?? "GET";
  if (u.host === "storage.test") {
    assert.ok(u.searchParams.get("X-Amz-Signature"));
    const f = store.get(u.pathname);
    if (method === "PUT") { store.set(u.pathname, { body: Buffer.from(init.body), type: init.headers["content-type"] }); return new Response(null, { status: 200 }); }
    if (method === "DELETE") { store.delete(u.pathname); return new Response(null, { status: 204 }); }
    if (!f) return new Response(null, { status: 404 });
    return new Response(method === "HEAD" ? null : f.body, { headers: { "content-length": String(f.body.length), "content-type": f.type, etag: `"${createHash("md5").update(f.body).digest("hex")}"` } });
  }
  assert.ok(["graph.facebook.com", "rupload.facebook.com"].includes(u.host), `unexpected request to ${u.host}`);
  const path = u.pathname.replace(/^\/v[\d.]+\//, ""), q = Object.fromEntries(init.body instanceof URLSearchParams ? init.body : u.searchParams);
  const c = { method, path, q }; calls.push(c);
  await new Promise((r) => setTimeout(r, 5));
  const own = rule(c); if (own instanceof Error) throw own; if (own) return own;
  if (path === "debug_token") return json({ data: { is_valid: true, scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic"] } });
  if (method === "GET" && q.fields === "access_token") return json({ access_token: "EAApage" });
  if (path.endsWith("/content_publishing_limit")) return json({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] });
  if (u.host === "rupload.facebook.com") return json({ success: true });
  if (q.upload_phase === "start") return json({ video_id: "vid1", upload_url: "https://rupload.facebook.com/video-upload/v26.0/vid1" });
  if (method === "POST") return json({ id: `m${++made}`, success: true });
  return json({ status_code: "FINISHED", permalink: "https://www.instagram.com/p/test/", status: { video_status: "ready", publishing_phase: { status: "complete" } }, data: [] });
};
const posts = (path) => calls.filter((c) => c.method === "POST" && c.path.endsWith(path)).length;

const A = "E2E content hub client A", B = "E2E content hub client B", mail = "e2e-content-hub@example.invalid";
let a, b, who, savedMode, n = 0;
const wipe = async () => { const ids = (await db.select({ id: clients.id }).from(clients).where(inArray(clients.name, [A, B]))).map((c) => c.id); if (ids.length) { await db.delete(postMedia).where(inArray(postMedia.clientId, ids)); await db.delete(clients).where(inArray(clients.id, ids)); } await db.delete(users).where(eq(users.email, mail)); };
const put = (l, body, type) => fetch(l.upload_url, { method: "PUT", body, headers: { "content-type": type, ...l.headers } });
async function upload({ client = A, video = false, body, send = true } = {}) {
  body ??= Buffer.concat([video ? Buffer.from("\0\0\0\x18ftypmp42") : Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`file ${++n}`)]);
  const type = video ? "video/mp4" : "image/jpeg", l = await W.createMediaUpload(who, { client, filename: video ? "a.mp4" : "a.jpg", content_type: type, size: body.length, sha256: createHash("sha256").update(body).digest("hex") });
  assert.deepEqual(Object.keys(l).sort(), ["headers", "media_id", "upload_url"]); assert.match(l.upload_url, /^https:\/\//);
  if (send) await put(l, body, type);
  return { id: l.media_id, role: "media", link: l, body };
}
const ref = ({ id, role }, as = role) => ({ id, role: as });
const row = (id) => db.query.socialPosts.findFirst({ where: eq(socialPosts.id, id) });
const status = async (id, c = a) => (await T.postStatus(c, [id]))[0];
const base = { client: A, text: "Hello from Content Hub", date: "2099-01-05", time: "10:30", platforms: ["facebook", "instagram"] };
const due = (id) => db.update(socialPosts).set({ scheduledAt: new Date(Date.now() - 1000) }).where(eq(socialPosts.id, id));
const retryNow = async (id) => { const p = await row(id); await db.update(socialPosts).set({ retryAt: null, results: { ...p.results, next: {} } }).where(eq(socialPosts.id, id)); };
/** A post with one picture, approved, whose time has come. */
async function ready(over = {}) { const f = await upload(), p = await W.createSocialPost(who, { ...base, kind: "picture", media: [ref(f)], ...over }); await approvePost(p.id, { when: null }); await due(p.id); return p.id; }

before(async () => {
  const waiting = await db.select({ id: socialPosts.id }).from(socialPosts).where(and(inArray(socialPosts.status, ["scheduled", "publishing"]), lte(socialPosts.scheduledAt, new Date())));
  if (waiting.length) { console.error("This database has posts of its own that are due; use an empty one."); process.exit(1); }
  if (await db.query.integrations.findFirst({ where: eq(integrations.provider, "meta") })) { console.error("This database has a saved Meta connection; use an empty one."); process.exit(1); }
  await wipe();
  savedMode = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  await db.insert(settings).values({ key: "claude_write_mode", value: "drafts" }).onConflictDoUpdate({ target: settings.key, set: { value: "drafts" } });
  [a] = await db.insert(clients).values({ name: A, website: "https://a.invalid", active: true, facebookPageId: "pageA", instagramAccountId: "igA" }).returning();
  [b] = await db.insert(clients).values({ name: B, website: "https://b.invalid", active: true, facebookPageId: "pageB", instagramAccountId: "igB" }).returning();
  const [u] = await db.insert(users).values({ email: mail, name: "E2E", passwordHash: "x", role: "editor" }).returning();
  who = { userId: u.id, email: mail, name: "E2E", role: "editor", scope: "hub:read hub:write" };
  for (const k of ["log", "info", "warn", "error"]) { const old = console[k]; console[k] = (...x) => { logged.push(x.join(" ")); old(...x); }; }
});
after(async () => { await wipe(); if (savedMode) await db.update(settings).set({ value: savedMode.value }).where(eq(settings.key, "claude_write_mode")); else await db.delete(settings).where(eq(settings.key, "claude_write_mode")); });
beforeEach(async () => { calls = []; rule = () => undefined; await db.delete(socialPosts).where(inArray(socialPosts.clientId, [a.id, b.id])); });

test("the old call without media still works, and the time is India time", async () => {
  const p = await W.createSocialPost(who, { client: A, text: "Words only", date: "2099-01-05", time: "10:30" });
  assert.equal(p.status, "needs_approval"); const r = await row(p.id);
  assert.equal(r.status, "draft"); assert.equal(r.scheduledAt.toISOString(), "2099-01-05T05:00:00.000Z"); assert.deepEqual(r.media, []); assert.equal(r.kind, null);
  await W.createSocialPost(who, { client: A, text: "Words only", date: "2099-01-05", time: "10:30" });
  assert.equal((await db.select().from(socialPosts).where(eq(socialPosts.clientId, a.id))).length, 2, "without a reference each call is its own post, as before");
});
test("upload, hand over, approve, publish, read the result", async () => {
  const v = await upload({ video: true }), c = await upload();
  const p = await W.createSocialPost(who, { ...base, kind: "reel", media: [ref(v), ref(c, "cover")], external_ref: "content-hub:x:posts:1" });
  assert.equal((await status(p.id)).status, "needs_approval");
  assert.equal((await T.calendar(a, 120)).length, 0); // far in the future
  await approvePost(p.id, { when: new Date(Date.now() + 3600e3) }); assert.equal((await status(p.id)).status, "scheduled");
  assert.ok((await T.calendar(a, 30)).some((x) => x.id === p.id), "the calendar has the same id");
  await publishDuePosts(1000); assert.equal((await status(p.id)).status, "scheduled", "not before its time");
  await due(p.id); assert.deepEqual(await publishDuePosts(20000), { published: 1, failed: 0, waiting: 0 });
  const s = await status(p.id); assert.deepEqual([s.status, s.url, s.error], ["published", "https://www.instagram.com/p/test/", null]); assert.match(s.publishedAt, /^\d{4}-.*Z$/);
  await assert.rejects(W.createSocialPost(who, { ...base, external_ref: "content-hub:x:posts:1" }), /already published/);
});
test("the same reference twice is one post, and asks for approval again", async () => {
  const f = await upload(), g = await upload(), x = { ...base, kind: "picture", external_ref: "content-hub:x:posts:2" };
  const p = await W.createSocialPost(who, { ...x, media: [ref(f)] }); const seen = postVersion(await row(p.id)); await approvePost(p.id, { when: null });
  const again = await W.createSocialPost(who, { ...x, text: "New words", time: "11:00", platforms: ["instagram"], media: [ref(g)] });
  assert.equal(again.id, p.id); const r = await row(p.id);
  assert.deepEqual([r.status, r.content, r.media[0].id, r.platforms.join(), r.scheduledAt.toISOString()], ["draft", "New words", g.id, "instagram", "2099-01-05T05:30:00.000Z"]);
  await assert.rejects(approvePost(p.id, { when: null, version: seen }), /changed after you opened it/);
  const both = await Promise.all([1, 2, 3].map(() => W.createSocialPost(who, { ...x, external_ref: "same-moment", media: [ref(f)] }))); assert.equal(new Set(both.map((z) => z.id)).size, 1);
  const other = await W.createSocialPost(who, { ...x, client: B, media: [ref(await upload({ client: B }))] }); assert.notEqual(other.id, p.id, "each client has its own references");
  await rejectPost(p.id); assert.equal((await status(p.id)).status, "rejected");
});
test("files that are not right are refused", async () => {
  const mine = await upload(), theirs = await upload({ client: B }), late = await upload({ send: false }), x = { ...base, kind: "picture" };
  await assert.rejects(W.createSocialPost(who, { ...x, media: [ref(theirs)] }), /does not belong to this client/);
  await assert.rejects(W.createSocialPost(who, { ...x, media: [{ id: "nonsense", role: "media" }] }), /does not belong/);
  await assert.rejects(W.createSocialPost(who, { ...x, media: [ref(late)] }), /has not arrived/);
  const bad = await upload({ send: false }); await put(bad.link, Buffer.concat([bad.body.subarray(0, -1), Buffer.from("X")]), "image/jpeg");
  await assert.rejects(W.createSocialPost(who, { ...x, media: [ref(bad)] }), /damaged/);
  await assert.rejects(W.createSocialPost(who, { ...x, media: [ref(await upload({ body: Buffer.from("<html>") }))] }), /not a real JPEG/);
  await assert.rejects(W.createSocialPost(who, { ...x, kind: "reel", media: [ref(mine)] }), /exactly 1 video/);
  await assert.rejects(W.createMediaUpload(who, { client: A, filename: "a.png", content_type: "image/png", size: 5, sha256: "a".repeat(64) }), /Only JPEG/);
  await assert.rejects(W.createMediaUpload({ ...who, scope: "hub:read" }, { client: A, filename: "a.jpg", content_type: "image/jpeg", size: 5, sha256: "a".repeat(64) }), /read only/);
  assert.equal((await db.select().from(socialPosts).where(eq(socialPosts.clientId, a.id))).length, 0);
});
test("a post nobody approved is never published", async () => {
  const p = await W.createSocialPost(who, { ...base, kind: "picture", media: [ref(await upload())] }); await db.update(socialPosts).set({ scheduledAt: new Date(Date.now() - 600e3) }).where(eq(socialPosts.id, p.id));
  await publishDuePosts(1000); assert.equal((await status(p.id)).status, "needs_approval"); assert.equal(calls.length, 0);
  await assert.rejects(approvePost(p.id, { when: null }), /in the past/); assert.equal((await row(p.id)).status, "draft");
});
test("two runs at the same moment publish once", async () => {
  const id = await ready(); await Promise.all([publishDuePosts(5000), publishDuePosts(5000), publishDuePosts(5000), publishPost({ id })]);
  assert.equal((await status(id)).status, "published"); assert.equal(posts("igA/media_publish"), 1); assert.equal(posts("pageA/photos"), 1);
});
test("one platform fails for a while: only that one is tried again", async () => {
  const id = await ready(); rule = (c) => (c.path === "igA/media" ? fail(500, 2) : undefined);
  await publishDuePosts(1000); let r = await row(id); assert.equal(r.status, "publishing"); assert.ok(r.retryAt > new Date()); assert.equal(posts("pageA/photos"), 1);
  await publishDuePosts(1000); assert.equal(posts("igA/media"), 1, "it waits before the next try");
  rule = () => undefined; await retryNow(id); await publishDuePosts(1000);
  assert.equal((await status(id)).status, "published"); assert.equal(posts("pageA/photos"), 1); assert.equal(posts("igA/media_publish"), 1);
});
test("after 3 more tries it is failed, with the reason", async () => {
  const id = await ready(); rule = (c) => (c.path === "igA/media" ? fail(503, 2) : undefined);
  for (let i = 0; i < 6; i++) { await publishDuePosts(1000); if ((await row(id)).status === "failed") break; await retryNow(id); }
  assert.equal(posts("igA/media"), 4); const s = await status(id); assert.equal(s.status, "failed"); assert.match(s.error, /^Posted on Facebook\. Instagram had a problem on its side\. The Hub tried 4 times\.$/); assert.equal(s.publishedAt, null);
});
test("refused by one platform: failed at once, named; approving again sends only the missing one", async () => {
  const id = await ready(); rule = (c) => (c.path === "igA/media" ? fail(400, 100, { error_subcode: 2207026 }) : undefined);
  await publishDuePosts(1000); const s = await status(id); assert.equal(s.status, "failed"); assert.equal(s.error, "Posted on Facebook. Instagram did not accept the video. Its format is not supported.");
  rule = () => undefined; await approvePost(id, { when: new Date() }); await due(id); await publishDuePosts(1000);
  assert.equal((await status(id)).status, "published"); assert.equal(posts("pageA/photos"), 1);
});
test("a lost answer: Facebook is asked first, and nothing is posted twice", async () => {
  const id = await ready({ platforms: ["facebook"] }); rule = (c) => (c.path === "pageA/photos" ? Object.assign(new Error("late"), { name: "TimeoutError" }) : undefined);
  await publishDuePosts(1000); assert.equal((await row(id)).status, "publishing");
  rule = (c) => (c.path === "pageA/published_posts" ? json({ data: [{ id: "pageA_9", message: base.text, permalink_url: "https://www.facebook.com/pageA/posts/9" }] }) : undefined);
  await retryNow(id); await publishDuePosts(1000); const s = await status(id); assert.deepEqual([s.status, s.url], ["published", "https://www.facebook.com/pageA/posts/9"]); assert.equal(posts("pageA/photos"), 1);
});
test("a missing Meta permission is named", async () => {
  const id = await ready({ platforms: ["instagram"] }); rule = (c) => (c.path === "igA/media" ? fail(403, 10) : undefined);
  await publishDuePosts(1000); assert.match((await status(id)).error, /Instagram needs the Meta permission instagram_content_publish/);
});
test("a post being published cannot be replaced; a file swapped after approval is noticed", async () => {
  const id = await ready({ external_ref: "busy" }); await db.update(socialPosts).set({ status: "publishing", lockedUntil: new Date(Date.now() + 60000) }).where(eq(socialPosts.id, id));
  await assert.rejects(W.createSocialPost(who, { ...base, external_ref: "busy" }), /being published right now/);
  const two = await ready(), m = (await row(two)).media[0].id, [f] = await db.select().from(postMedia).where(eq(postMedia.id, m));
  store.set(`/posts-bucket/${f.storageKey}`, { body: Buffer.from("other"), type: "image/jpeg" }); await publishDuePosts(1000);
  assert.match((await status(two)).error, /missing or was changed/); assert.equal(posts("pageA/photos"), 0);
});
test("the status tool leaves out posts of other clients", async () => {
  const id = await ready(); assert.deepEqual(await T.postStatus(b, [id, "nonsense"]), []);
});
test("files no post uses are deleted after 7 days; used ones stay", async () => {
  const used = await upload(), idle = await upload(), fresh = await upload(); await W.createSocialPost(who, { ...base, kind: "picture", media: [ref(used)] });
  const old = new Date(Date.now() - 8 * 86400e3); await db.update(postMedia).set({ createdAt: old, usedAt: null }).where(inArray(postMedia.id, [used.id, idle.id]));
  await cleanupPostMedia(); const left = (await db.select({ id: postMedia.id }).from(postMedia).where(inArray(postMedia.id, [used.id, idle.id, fresh.id]))).map((x) => x.id).sort();
  assert.deepEqual(left, [used.id, fresh.id].sort()); assert.ok(![...store.keys()].some((k) => k.includes(idle.id)));
});
test("no token or upload link in logs or in saved posts", async () => {
  const id = await ready(); rule = (c) => (c.path === "igA/media" ? fail(400, 100, { message: `cannot open ${c.q.image_url} with EAApage` }) : undefined); await publishDuePosts(1000);
  const text = logged.join("\n") + JSON.stringify(await db.select().from(socialPosts).where(eq(socialPosts.clientId, a.id)));
  assert.equal((await status(id)).status, "failed"); assert.doesNotMatch(text, /X-Amz-|EAA|TOPSECRET|storage\.test/);
});

test("the link works both ways: the list comes in, requests go out once", async () => {
  const { askContentHub, askForIdea, cancelRequest } = await import("../lib/content-hub.ts"), { contentHubItems, contentIdeas, contentRequests } = await import("../lib/db/schema.ts");
  const item = (n, over = {}) => ({ ref: `content-hub:x:reels:${n}`, kind: "reel", title: `Reel ${n}`, stage: "check", date: "2099-01-05", link: `http://localhost:4310/go/r${n}`, ...over });
  const list = async (c) => (await db.select().from(contentHubItems).where(eq(contentHubItems.clientId, c.id))).sort((x, y) => x.ref.localeCompare(y.ref));
  const r = await askContentHub({ clientId: a.id, kind: "carousel", topic: "Five tips", note: "Short", day: "2099-03-01", by: "E2E" }); await askContentHub({ clientId: b.id, kind: "reel", topic: "For B", by: "E2E" });
  const first = await W.contentHubSync(who, { client: a.id, items: [item(1), item(2, { link: "javascript:alert(1)", date: "nonsense" })] });
  assert.deepEqual(first.requests, [{ id: r.id, kind: "carousel", topic: "Five tips", note: "Short", date: "2099-03-01" }], "only this client's requests");
  assert.deepEqual((await list(a)).map((x) => [x.title, x.day, x.link]), [["Reel 1", "2099-01-05", "http://localhost:4310/go/r1"], ["Reel 2", null, null]]);
  await W.contentHubSync(who, { client: b.id, items: [item(1)], taken: [{ id: r.id, ref: "stolen" }] });
  const second = await W.contentHubSync(who, { client: a.id, items: [item(1, { stage: "sent" })], taken: [{ id: r.id, ref: "content-hub:x:posts:9" }] }); assert.deepEqual(second.requests, []);
  assert.deepEqual((await list(a)).map((x) => [x.ref, x.stage]), [["content-hub:x:reels:1", "sent"]], "what is gone there is gone here"); assert.equal((await list(b)).length, 1);
  const row = await db.query.contentRequests.findFirst({ where: eq(contentRequests.id, r.id) }); assert.deepEqual([row.status, row.itemRef], ["taken", "content-hub:x:posts:9"], "another client cannot take it");
  await assert.rejects(cancelRequest(a.id, r.id), /already has this request/);
  const [idea] = await db.insert(contentIdeas).values({ clientId: a.id, type: "social_idea", title: "Idea", brief: "x", data: { format: "Reel", hook: "Hook", angle: "Angle", visual: "Box", date: "2099-02-02" } }).returning();
  await askForIdea(idea, "E2E"); await askForIdea(idea, "E2E");
  const [q, ...more] = (await W.contentHubSync(who, { client: a.id, items: [] })).requests; assert.equal(more.length, 0); assert.deepEqual([q.kind, q.date, q.note], ["reel", "2099-02-02", "Hook: Hook\nAngle\nVisual: Box"]);
  await cancelRequest(a.id, q.id); const again = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, idea.id) }); assert.deepEqual([again.status, again.data.asked], ["new", undefined]);
  await assert.rejects(W.contentHubSync({ ...who, scope: "hub:read" }, { client: a.id, items: [] }), /read only/);
  await Promise.all([1, 2, 3].map((n) => W.contentHubSync(who, { client: a.id, items: [item(1), item(n + 1)] }))); assert.equal((await list(a)).length, 2, "calls at the same moment do not mix");
});
