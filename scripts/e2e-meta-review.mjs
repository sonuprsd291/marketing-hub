/**
 * The Meta reviewer login against a real Postgres, with a stand-in for Meta (nothing leaves the machine).
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:meta-review
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, creatorMessages, settings, users } from "../lib/db/schema.ts";
import { draftMessages, saveCollabs, waitingMessages } from "../lib/creator-collabs.ts";
import { checkReviewLogin, createReviewLogin, endReviewLogin, extendReviewLogin, reviewDraft, reviewLogin, reviewMessages, reviewSend } from "../lib/meta-review.ts";
import { REVIEWER, REVIEW_SENDS } from "../lib/meta-review-rules.ts";

const NAMES = ["E2E review client", "E2E review other"], KEY = "meta_review_login", EMAIL = "e2e-review@example.com", TEAM = "e2e-review-team@example.com";
let c, other, saved, made;
const sent = [], meta = { token: async () => "t", find: async () => ({ data: [{ id: "1", messaging_id: "77" }] }), send: async (...a) => { sent.push(a); return {}; } };
const wipe = async () => { for (const n of NAMES) await db.delete(clients).where(eq(clients.name, n)); await db.delete(users).where(eq(users.email, TEAM)); };

before(async () => {
  saved = await db.query.settings.findFirst({ where: eq(settings.key, KEY) });
  await wipe();
  [c, other] = await db.insert(clients).values(NAMES.map((name) => ({ name, active: true, facebookPageId: "55", instagramAccountId: "178" }))).returning();
  await db.insert(users).values({ email: TEAM, passwordHash: "x", role: "viewer" });
});
after(async () => { await endReviewLogin(); if (saved) await db.insert(settings).values(saved); await wipe(); });

test("the owner makes a login; only a hash is kept and no team account appears", async () => {
  await assert.rejects(createReviewLogin({ email: TEAM, clientId: c.id, creator: "testy" }, "O"), /already uses/);
  await assert.rejects(createReviewLogin({ email: EMAIL, clientId: "nope", creator: "testy" }, "O"), /Choose a client/);
  await assert.rejects(createReviewLogin({ email: EMAIL, clientId: c.id, creator: "not a name!" }, "O"), /username/);
  made = await createReviewLogin({ email: EMAIL.toUpperCase(), clientId: c.id, creator: "@Testy" }, "O");
  const raw = (await db.query.settings.findFirst({ where: eq(settings.key, KEY) })).value;
  assert.ok(!raw.includes(made.password)); assert.ok(made.password.length >= 20);
  assert.equal(await db.query.users.findFirst({ where: eq(users.email, EMAIL) }), undefined);
  assert.equal((await reviewLogin()).creator, "testy");
});
test("sign-in needs the right email and password", async () => {
  assert.ok(await checkReviewLogin(EMAIL, made.password));
  assert.equal(await checkReviewLogin(EMAIL, "wrong"), null);
  assert.equal(await checkReviewLogin(TEAM, made.password), null);
});
test("extending moves only the end date; an ended login can't be brought back", async () => {
  const row = eq(settings.key, KEY), before = JSON.parse((await db.query.settings.findFirst({ where: row })).value);
  await db.update(settings).set({ value: JSON.stringify({ ...before, endsAt: new Date(Date.now() + 86400000).toISOString() }) }).where(row);
  await extendReviewLogin();
  const after = JSON.parse((await db.query.settings.findFirst({ where: row })).value);
  assert.deepEqual({ ...after, endsAt: before.endsAt }, before);
  assert.ok(Date.parse(after.endsAt) > Date.now() + 364 * 86400000);
  assert.ok(await checkReviewLogin(EMAIL, made.password));
  await db.update(settings).set({ value: JSON.stringify({ ...before, endsAt: new Date(Date.now() - 1000).toISOString() }) }).where(row);
  await assert.rejects(extendReviewLogin(), /no active review login/);
  await db.update(settings).set({ value: JSON.stringify(before) }).where(row);
});
test("it sends to the test creator, and to nobody else", async () => {
  const r = await reviewLogin();
  await saveCollabs(c, [{ username: "someone" }], "T"); await saveCollabs(other, [{ username: "testy" }], "T");
  const [a] = await draftMessages(c, [{ username: "someone", text: "team draft" }], "T"), [b] = await draftMessages(other, [{ username: "testy", text: "other client" }], "T");
  await reviewDraft(r, "Hello from the reviewer.");
  const mine = await reviewMessages(r);
  assert.deepEqual(mine.map((x) => x.m.text), ["Hello from the reviewer."]);
  for (const id of [a.id, b.id, "", "x", "00000000-0000-0000-0000-000000000000"]) await assert.rejects(reviewSend(r, id, meta), /not found/);
  assert.equal(sent.length, 0);
  assert.equal((await reviewSend(r, mine[0].m.id, meta)).status, "sent");
  assert.deepEqual(sent, [["55", "t", "77", "Hello from the reviewer."]]);
  await assert.rejects(reviewSend(r, mine[0].m.id, meta), /not found/);
  assert.equal((await waitingMessages([c.id, other.id])).length, 2);
});
test("the daily limit stops further sends", async () => {
  const r = await reviewLogin(), [row] = await db.select().from(creatorMessages).where(eq(creatorMessages.decidedBy, REVIEWER));
  await db.insert(creatorMessages).values(Array.from({ length: REVIEW_SENDS - 1 }, () => ({ collabId: row.collabId, text: "x", createdBy: "T", status: "rejected", decidedBy: REVIEWER, decidedAt: new Date() })));
  await reviewDraft(r, "One more"); const [m] = await reviewMessages(r);
  await assert.rejects(reviewSend(r, m.m.id, meta), /daily limit/);
  assert.equal(sent.length, 1);
});
test("a new login replaces the old one, and ending it shuts the door", async () => {
  const old = await reviewLogin(), again = await createReviewLogin({ email: EMAIL, clientId: c.id, creator: "testy" }, "O");
  assert.notEqual((await reviewLogin()).id, old.id);
  assert.equal(await checkReviewLogin(EMAIL, made.password), null);
  assert.ok(await checkReviewLogin(EMAIL, again.password));
  await endReviewLogin();
  assert.equal(await reviewLogin(), null); assert.equal(await checkReviewLogin(EMAIL, again.password), null);
});
