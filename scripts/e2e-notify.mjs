/** Push notifications from new records to the encrypted request, against the local database (nothing is sent): npm run test:notify */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
const webpush = await import("web-push");
const { db, clients, users, pushDevices, seoChanges, tasks, settings, notifyEvents } = await import("../lib/db/index.ts");
const { eq, inArray } = await import("drizzle-orm");
const { runNotifications } = await import("../lib/notify.ts");
const { saveDevice, activeDevices, pushKeys } = await import("../lib/push.ts");
const { noteNew, saveEmailSwitch, emailWanted } = await import("../lib/notify-settings.ts");
const { today } = await import("../lib/dates.ts");
const KEYS = ["notify_last_run", "notify_tasks_day", "email_notifications"];
let c, u, kept;
const sub = (id) => { const e = createECDH("prime256v1"); return { endpoint: `https://fcm.googleapis.com/fcm/send/zz-${id}`, keys: { p256dh: e.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") } }; };
/** Builds the real encrypted request instead of sending it. Only our made-up devices are recorded. */
const outbox = [];
const transport = async (s, payload, o) => { const r = webpush.generateRequestDetails(s, payload, o); assert.ok(r.headers.Authorization.startsWith("vapid ")); assert.ok(!r.body.includes("ZZ Notify")); if (s.endpoint.includes("zz-")) outbox.push(JSON.parse(payload)); };
const mark = (minutes) => db.insert(settings).values({ key: "notify_last_run", value: new Date(Date.now() - minutes * 60000).toISOString() }).onConflictDoUpdate({ target: settings.key, set: { value: new Date(Date.now() - minutes * 60000).toISOString() } });
const at9 = () => new Date(`${today()}T09:05:00+05:30`), soon = () => new Date(Date.now() + 6000);
const run = async (t = transport, now = soon()) => { outbox.length = 0; const r = await runNotifications(now, t); return { ...r, got: [...outbox] }; };
const device = () => db.select().from(pushDevices).where(eq(pushDevices.userId, u.id));

before(async () => {
  kept = await db.select().from(settings).where(inArray(settings.key, KEYS));
  await db.delete(settings).where(inArray(settings.key, KEYS));
  [c] = await db.insert(clients).values({ name: "ZZ Notify Test" }).returning();
  [u] = await db.insert(users).values({ email: "zz-notify@example.com", passwordHash: "x", role: "editor" }).returning();
  await saveDevice({ userId: u.id, sessionVersion: 0 }, sub(1), "Chrome on Android");
});
after(async () => { await db.delete(users).where(eq(users.id, u.id)); await db.delete(clients).where(eq(clients.id, c.id)); await db.delete(settings).where(inArray(settings.key, KEYS)); if (kept.length) await db.insert(settings).values(kept); });

test("the first run only sets the mark; the next one sends what is new, once", async () => {
  await db.insert(settings).values({ key: "notify_tasks_day", value: today() });
  await db.insert(seoChanges).values({ clientId: c.id, url: "https://example.com/", field: "title", after: "x" });
  assert.equal((await run()).got.length, 0);
  await mark(5); await noteNew(c.id, "lead", 2);
  const { got, errors } = await run();
  assert.deepEqual(errors, []);
  assert.deepEqual(got.map((m) => m.title).sort(), ["1 website change to approve", "2 new leads"]);
  assert.equal((await run(transport, new Date(Date.now() + 12000))).got.length, 0, "nothing is sent twice");
});
test("a switched-off feature stays quiet", async () => {
  await db.update(users).set({ notifications: { website: false } }).where(eq(users.id, u.id));
  await mark(5);
  assert.deepEqual((await run()).got.map((m) => m.tag), ["lead"]);
});
test("tasks go to the person they are given to, once a day", async () => {
  await db.delete(settings).where(eq(settings.key, "notify_tasks_day"));
  await db.insert(tasks).values({ title: "Write captions", clientId: c.id, assigneeId: u.id, dueDate: today() });
  assert.deepEqual((await run(transport, at9())).got.filter((m) => m.tag === "task").map((m) => m.body), ["ZZ Notify Test: Write captions"]);
  assert.equal((await run(transport, at9())).got.filter((m) => m.tag === "task").length, 0);
});
test("the saved device is encrypted, and one that unsubscribed is removed", async () => {
  const [d] = await device();
  assert.ok(!JSON.stringify(d).includes("fcm.googleapis.com"));
  await db.update(users).set({ sessionVersion: 1 }).where(eq(users.id, u.id));
  assert.equal((await activeDevices(u.id)).length, 0, "sign out everywhere stops it");
  await db.update(users).set({ sessionVersion: 0 }).where(eq(users.id, u.id));
  await mark(5);
  const down = await run(async () => { throw Object.assign(new Error("secret address"), { statusCode: 500 }); });
  assert.ok(down.errors.length && !down.errors.join().includes("secret")); assert.equal((await device()).length, 1);
  await mark(5);
  await run(async (s) => { if (s.endpoint.includes("zz-")) throw Object.assign(new Error("gone"), { statusCode: 410 }); });
  assert.equal((await device()).length, 0);
});
test("the push keys never change once made, and emails can be switched off one by one", async () => {
  assert.equal((await pushKeys()).publicKey, (await pushKeys()).publicKey);
  await saveEmailSwitch("seo", false);
  assert.equal(await emailWanted("seo"), false); assert.equal(await emailWanted("paid"), true);
});
