/**
 * Creator plan and messages against a real Postgres, with a stand-in for Meta (nothing leaves the machine).
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:creators
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, creatorCollabs, creatorMessages, integrations, settings } from "../lib/db/schema.ts";
import { approveMessage, draftMessages, listCollabs, saveCollabs, settleMessage, waitingMessages } from "../lib/creator-collabs.ts";
import * as C from "../lib/mcp-collabs.ts";
import { approvals } from "../lib/mcp-tools.ts";
import { inboxCounts } from "../lib/inbox.ts";
import { creatorLogin, creatorToken, removeCreatorLogin, saveCreatorLogin } from "../lib/creator-login.ts";
import { CREATOR_LOGIN_PERMISSIONS } from "../lib/creator-login-rules.ts";
import { ApiError } from "../lib/integrations/http.ts";

const NAME = "E2E creators client", M = "2031-01";
let c, saved, savedLogin;
const sent = [];
const meta = (over = {}) => ({ token: async () => "t", find: async () => ({ data: [{ id: "1", messaging_id: "77" }] }), send: async (...a) => { sent.push(a); return {}; }, ...over });
const status = async (id) => (await db.query.creatorMessages.findFirst({ where: eq(creatorMessages.id, id) })).status;
const add = async (username) => { await saveCollabs(c, [{ username, month: M }], "T"); return (await draftMessages(c, [{ username, text: "Hello, we liked your tea reel." }], "T"))[0].id; };
const setMode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });

before(async () => {
  saved = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  savedLogin = await db.query.integrations.findFirst({ where: eq(integrations.provider, "meta_creators") });
  await db.delete(clients).where(eq(clients.name, NAME));
  [c] = await db.insert(clients).values({ name: NAME, active: true, facebookPageId: "55", instagramAccountId: "178" }).returning();
});
after(async () => {
  await db.delete(integrations).where(eq(integrations.provider, "meta_creators")); if (savedLogin) await db.insert(integrations).values(savedLogin);
  await db.delete(clients).where(eq(clients.id, c.id));
  if (saved) await setMode(saved.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
});

test("saving adds, then changes only the given fields, and keeps contacts out", async () => {
  assert.equal((await saveCollabs(c, [{ username: "@One", month: M, fee: 5000, note: "call 98765 43210" }], "T"))[0].created, true);
  assert.equal((await saveCollabs(c, [{ username: "one", month: M, stage: "agreed" }], "T"))[0].created, false);
  const [r] = await listCollabs([c.id], { month: M });
  assert.equal(r.c.fee, 5000); assert.equal(r.c.stage, "agreed"); assert.equal(r.c.note, "call [number hidden]"); assert.equal(r.next.text, "Set the reel date");
  await assert.rejects(saveCollabs(c, [{ username: "two", month: M }, { username: "three", month: M, post_url: "javascript:1" }], "T"), /https/);
  assert.equal((await listCollabs([c.id], { month: M })).length, 1);
});
test("a draft waits everywhere, and is sent once even when approved twice", async () => {
  const id = await add("two");
  assert.equal(sent.length, 0);
  assert.equal((await approvals(c)).creatorMessages[0].id, id);
  assert.equal((await inboxCounts([c.id])).counts.creators, 1);
  await assert.rejects(draftMessages(c, [{ username: "two", text: "again" }], "T"), /already waiting/);
  const both = await Promise.allSettled([approveMessage(id, "A", meta()), approveMessage(id, "B", meta())]);
  assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
  assert.deepEqual(sent, [["55", "t", "77", "Hello, we liked your tea reel."]]);
  assert.equal(await status(id), "sent");
  assert.equal((await db.query.creatorCollabs.findFirst({ where: eq(creatorCollabs.username, "two") })).stage, "contacted");
});
test("third message without a reply is refused, across months", async () => {
  const [second] = await draftMessages(c, [{ username: "two", text: "Following up" }], "T"); await settleMessage(second.id, "sent_by_hand", "T");
  await saveCollabs(c, [{ username: "two", month: "2031-02" }], "T");
  await assert.rejects(draftMessages(c, [{ username: "two", text: "Third" }], "T"), /Two messages/);
});
test("a clear no can be tried again; an unclear answer needs a person first", async () => {
  const id = await add("four");
  const no = await approveMessage(id, "A", meta({ send: async () => { throw new ApiError("m", 400, "x", 200, 2207092); } }));
  assert.equal(no.status, "failed"); assert.match(no.error, /hasn't joined/);
  assert.equal((await approveMessage(id, "A", meta({ find: async () => ({ data: [{ id: "1" }] }) }))).status, "failed");
  assert.equal((await approveMessage(id, "A", meta({ send: async () => { throw new Error("timeout"); } }))).status, "unsure");
  await assert.rejects(approveMessage(id, "A", meta()), /can't be sent now/);
  await settleMessage(id, "back_to_draft", "A"); assert.equal(await status(id), "draft");
  await settleMessage(id, "reject", "A"); assert.equal((await waitingMessages([c.id])).length, 0);
  await assert.rejects(approveMessage(id, "A", meta()), /can't be sent now/);
});
test("before app review an Instagram Tester is found in the brand's list, and only by exact username", async () => {
  const listOnly = (data) => async (_ig, _t, q) => { if (q.username) throw new ApiError("m", 403, "x", 210); return { data }; };
  const id = await add("tester.one"), before = sent.length;
  assert.equal((await approveMessage(id, "A", meta({ find: listOnly([{ id: "1", username: "tester.on", messaging_id: "88" }]) }))).status, "failed");
  assert.equal(sent.length, before);
  assert.equal((await approveMessage(id, "A", meta({ find: listOnly([{ id: "1", username: "other", messaging_id: "88" }, { id: "2", username: "Tester.One", messaging_id: "99" }]) }))).status, "sent");
  assert.equal(sent.at(-1)[2], "99");
});
test("blanks and unknown creators are refused", async () => {
  await saveCollabs(c, [{ username: "five", month: M }], "T");
  await assert.rejects(draftMessages(c, [{ username: "five", text: "Hi [name]" }], "T"), /blank/);
  await assert.rejects(draftMessages(c, [{ username: "stranger", text: "Hi" }], "T"), /plan yet/);
});
test("the connector: drafts need write access, sending needs approve mode and an owner or admin", async () => {
  const w = { userId: "", email: "x@example.invalid", name: "E2E", role: "admin", scope: "hub:read hub:write" }, one = { client: NAME, creators: [{ username: "six", month: M }] };
  await setMode("drafts");
  await assert.rejects(C.saveCreators({ ...w, scope: "hub:read" }, one), /read only/);
  await assert.rejects(C.saveCreators({ ...w, role: "viewer" }, one), /role can/);
  assert.deepEqual((await C.saveCreators(w, one)).added, ["six"]);
  const { drafts } = await C.draftCreatorMessages(w, { client: NAME, messages: [{ username: "six", text: "Hello" }] });
  await assert.rejects(C.decideCreatorMessage(w, { id: drafts[0].id, decision: "approve" }), /drafts only/);
  await setMode("approve");
  await assert.rejects(C.decideCreatorMessage({ ...w, role: "editor" }, { id: drafts[0].id, decision: "approve" }), /role can/);
  assert.equal((await C.decideCreatorMessage(w, { id: drafts[0].id, decision: "reject" })).status, "rejected");
  const p = await C.creatorPipeline(c, { month: M });
  assert.equal(p.plans[0].client, NAME); assert.equal(p.plans[0].agreedFees, 5000);
});
test("the creator login: checked, encrypted, used alone, and never replaced by a bad one", async (t) => {
  const real = globalThis.fetch, auths = []; t.after(() => { globalThis.fetch = real; });
  let days = 60;
  globalThis.fetch = async (url, init) => {
    const u = new URL(url); auths.push(init.headers.Authorization);
    if (u.pathname.endsWith("/debug_token")) return Response.json({ data: { is_valid: true, scopes: [...CREATOR_LOGIN_PERMISSIONS], expires_at: Math.floor(Date.now() / 1000) + days * 86400 } });
    if (u.pathname.endsWith("/me")) return Response.json({ name: "Tester" });
    return Response.json(u.pathname.endsWith("/55") ? { access_token: "page-55" } : { id: "9" });
  };
  await removeCreatorLogin();
  await assert.rejects(creatorToken("55"), /own Facebook login/);
  await saveCreatorLogin("user-login-1");
  const row = await db.query.integrations.findFirst({ where: eq(integrations.provider, "meta_creators") });
  assert.doesNotMatch(row.accessToken, /user-login/);
  assert.equal(await creatorToken("55"), "page-55"); assert.equal(auths.at(-1), "Bearer user-login-1");
  await assert.rejects(creatorToken("99"), /no access to this client/);
  days = 0; await assert.rejects(saveCreatorLogin("user-login-2"), /Extend/);
  await creatorToken("55"); assert.equal(auths.at(-1), "Bearer user-login-1");
  assert.equal((await creatorLogin()).state, "ok");
  await db.update(integrations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(integrations.provider, "meta_creators"));
  const id = await add("seven"), r = await approveMessage(id, "A");
  assert.equal(r.status, "failed"); assert.match(r.error, /login has ended/);
});
