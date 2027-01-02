/**
 * End-to-end check of saving an IndiaMART key and pulling its enquiries, against a real Postgres. IndiaMART and the Business Suite are answered here, so nothing leaves the machine.
 * The rules themselves are in test-indiamart-rules.mjs. Needs DATABASE_URL and AUTH_SECRET.
 *   npm run test:indiamart
 */
import test, { after, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import dns from "node:dns/promises";
import { syncBuiltinESMExports } from "node:module";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, crmLeads } from "../lib/db/schema.ts";
import { getLink, removeLink, saveLink } from "../lib/client-integrations.ts";
import { leadDays } from "../lib/crm-sync.ts";
import { pullIndiamart, saveIndiamart } from "../lib/indiamart.ts";
import { leadResults } from "../lib/mcp-tools.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping IndiaMART end-to-end test."); process.exit(0); }

const NAME = "E2E IndiaMART", MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, realFetch = globalThis.fetch;
const day = (t) => new Date(t).toISOString().slice(0, 10), clean = () => db.delete(clients).where(eq(clients.name, NAME));
let c, account, other, held, asked, sent, refused, onCall, onSend;

/** An IndiaMART account: its enquiries (id → moment) and its current key. A new key stops the older one. */
const newAccount = () => ({ inbox: new Map(), key: null, made: 0 });
const newKey = (a) => { a.key = randomUUID(); a.made = Date.now(); return a.key; };
const enquiry = (a, id, ago = 0) => a.inbox.set(id, Date.now() - ago);
/** What its help pages say: 7 days per call, 365 days kept, and what came in before a key was made only 24 hours after that. */
const answer = (key, from, to) => {
  const a = [account, other].find((x) => x.key === key), fail = (CODE, MESSAGE) => ({ CODE, STATUS: "FAILURE", MESSAGE, TOTAL_RECORDS: 0, RESPONSE: [] });
  if (!a) return fail(401, "The CRM key is incorrect or expired.");
  if (to - from > 7 * DAY || from < Date.now() - 365 * DAY) return fail(400, "These dates are not allowed.");
  if (from < a.made - 1000 && Date.now() < a.made + held) return fail(204, "Leads before that time will be available after 24 hours from the CRM key generation time. However, you can start the integration and fetch new leads.");
  const list = [...a.inbox].filter(([, at]) => at >= from && at <= to);
  return list.length ? { CODE: 200, STATUS: "SUCCESS", RESPONSE: list.map(([id, at]) => ({ UNIQUE_QUERY_ID: id, QUERY_TYPE: "W", QUERY_TIME: new Date(at + 5.5 * HOUR).toISOString().slice(0, 19).replace("T", " ") })) } : fail(204, "There are no leads in the given time duration.");
};
const moment = (s) => Date.parse(`${s.slice(6, 10)}-${s.slice(3, 5)}-${s.slice(0, 2)}T${s.slice(10)}+05:30`);

before(async () => {
  await clean();
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }]; syncBuiltinESMExports();
  globalThis.fetch = async (url, init) => {
    const u = new URL(url), q = (k) => u.searchParams.get(k);
    if (u.hostname === "mapi.indiamart.com") { asked.push([moment(q("start_time")), moment(q("end_time"))]); const said = answer(q("glusr_crm_key"), ...asked.at(-1)); await onCall?.(); return Response.json(said); }
    assert.equal(u.href, "https://crm.invalid/api/leads/inbound");
    const id = JSON.parse(init.body).indiamart_query_id;
    sent.push(id); await onSend?.(id);
    return refused.has(id) ? Response.json({}, { status: 503 }) : Response.json({ ok: true });
  };
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
});
beforeEach(async () => {
  await clean();
  [c] = await db.insert(clients).values({ name: NAME, website: "https://e2e.invalid", active: true }).returning();
  await saveLink(c.id, "dbs_suite", { url: "https://crm.invalid" }, JSON.stringify({ token: null, inboundKey: randomUUID() }));
  account = newAccount(); other = newAccount(); held = DAY; asked = []; sent = []; refused = new Set(); onCall = onSend = null;
});
after(async () => { globalThis.fetch = realFetch; mock.timers.reset(); await clean(); });

const link = () => getLink(c.id, "indiamart"), wait = (ms) => mock.timers.setTime(Date.now() + ms);
/** The job, every 15 minutes for this long. Returns what went wrong. */
const run = async (ms) => { const errors = new Set(); for (const end = Date.now() + ms; Date.now() < end;) { wait(15 * MINUTE); await pullIndiamart(c).catch((e) => errors.add(e.message)); } return [...errors]; };
const days = async () => { const [x] = await leadDays([await link()]); return x ? { from: x.from, to: x.to, ...(x.gap ? { gap: x.gap } : {}) } : null; };
const stored = async () => (await db.select({ id: crmLeads.externalId, forwarded: crmLeads.forwarded }).from(crmLeads).where(eq(crmLeads.clientId, c.id))).map((x) => `${x.id}${x.forwarded ? " sent" : ""}`).sort();
/** What the Claude connector says about some days: how many leads, or null when nobody knows, and why. One that was sent on counts in the Business Suite, which is never read here. */
const said = async (from, to) => { const x = await leadResults(c, { start: day(from), end: day(to) }); return [x.total.leads, x.dataNote.replace("The Business Suite has not been read yet, so its leads are missing.", "").trim()]; };
/** Until a call is made, and a way to let it go on. */
const pause = () => { let go, made; const called = new Promise((r) => { made = r; }), open = new Promise((r) => { go = r; }); return { called, go, hook: () => { made(); return open; } }; };
/** A link with a day of reading behind it. */
const connect = async () => { await saveIndiamart(c.id, newKey(account), "", true); assert.deepEqual(await run(26 * HOUR), []); };

test("a first link: new enquiries at once, the 7 days before it a day later", async () => {
  const start = Date.now();
  for (const [id, ago] of [["before 10", 10 * DAY], ["before 6", 6 * DAY], ["before 1", DAY]]) enquiry(account, id, ago);
  assert.match(await saveIndiamart(c.id, newKey(account), "", true), /^IndiaMART connected\. New enquiries arrive every 15 minutes\. Those from the last 7 days follow within a day or so\.$/);
  assert.equal(await days(), null, "connected, and not read yet");
  enquiry(account, "new");
  assert.deepEqual(await run(HOUR), []);
  assert.deepEqual([await stored(), await days()], [["new sent"], { from: day(start), to: day(Date.now()), gap: { from: day(start), to: day(start) } }], "held back: not the same as none");
  assert.deepEqual(await run(25 * HOUR), []);
  assert.deepEqual(await stored(), ["before 1 sent", "before 6 sent", "new sent"]);
  assert.deepEqual(await days(), { from: day(start - 6 * DAY), to: day(Date.now()) });
  assert.deepEqual(sent.toSorted(), ["before 1", "before 6", "new"]);
});

test("enquiries that IndiaMART holds back for longer stay missing until it gives them", async () => {
  const start = Date.now();
  held = 2 * DAY;
  enquiry(account, "before 2", 2 * DAY);
  await saveIndiamart(c.id, newKey(account), "", true);
  assert.deepEqual(await run(40 * HOUR), []);
  assert.deepEqual([await stored(), (await days()).gap], [[], { from: day(start), to: day(start) }]);
  assert.deepEqual(await run(10 * HOUR), []);
  assert.deepEqual([await stored(), await days()], [["before 2 sent"], { from: day(start - 6 * DAY), to: day(Date.now()) }]);
  // New ones too: its clock can be ahead of the Hub's, so that the key is saved before it is made.
  await saveIndiamart(c.id, newKey(other), "other", true);
  other.made += MINUTE;
  assert.deepEqual(await run(HOUR), ["IndiaMART doesn't give these enquiries yet. That can take 24 hours after a key is made. The Hub keeps asking."]);
  assert.equal(await days(), null, "not read");
});

test("a renewed key of the same account after a gap: no day is skipped, and none counts as read before it was", async () => {
  await connect();
  const stopped = Date.now(), before = await link();
  newKey(account);
  for (let d = 1; d <= 40; d++) { wait(DAY); if (d % 10 === 5) enquiry(account, `missed on day ${d}`); }
  assert.deepEqual(await run(15 * MINUTE), ["IndiaMART: The CRM key is incorrect or expired."]);
  enquiry(account, "missed on day 39", DAY);
  const key = newKey(account), at = Date.now(), calls = asked.length;
  await assert.rejects(saveIndiamart(c.id, key, "", true), /^Error: Say whether the new key is for the same IndiaMART account\.$/);
  assert.deepEqual([(await link()).config, asked.length], [(await link()).config, calls], "asked before the key is tried");
  assert.match(await saveIndiamart(c.id, key, "same", true), /^New key saved\. .* Those missed since .* follow from tomorrow on, a week at a time, and their days count as not read until then\. Only the last 7 days of them go to the Business Suite\.$/);

  const now = await link(), { from } = await days();
  assert.deepEqual([now.lastSyncAt, now.createdAt, now.lastError], [before.lastSyncAt, before.createdAt, null]);
  assert.deepEqual(await days(), { from, to: day(stopped) }, "read up to where the old key stopped");
  assert.deepEqual(await said(stopped + 2 * DAY, at - 2 * DAY), [null, `IndiaMART's leads are read up to ${day(stopped)}: later days are missing, not 0.`]);

  enquiry(account, "new");
  assert.deepEqual(await run(23 * HOUR), []);
  const gap = { from: day(stopped), to: day(at) }, note = `IndiaMART's leads are not fully read from ${gap.from} to ${gap.to}: those days are missing, not 0.`;
  assert.deepEqual([await stored(), await days()], [["new sent"], { from, to: day(Date.now()), gap }], "new enquiries first");
  assert.deepEqual(await said(stopped + 2 * DAY, at - 2 * DAY), [null, note], "not one of these days was read");
  assert.deepEqual(await said(stopped - 30 * DAY, at), [0, `IndiaMART's leads are read from ${from} on: earlier days are missing, not 0. ${note}`]);

  asked = [];
  for (let i = 0; i < 20; i++) { enquiry(account, `during ${String(i).padStart(2, "0")}`); assert.deepEqual(await run(15 * MINUTE), []); }
  const missed = asked.filter(([start]) => start < at - MINUTE);
  assert.ok(missed.every(([a, b], i) => a >= (i ? missed[i - 1][1] : stopped) - 1000 && b - a < 7 * DAY) && missed.length === 6 && missed.at(-1)[1] >= at - 1000, "a week at a time, in one line from the old key to the new one");
  assert.deepEqual(await days(), { from, to: day(Date.now()) });
  assert.deepEqual((await stored()).filter((x) => x.startsWith("missed")), ["missed on day 15", "missed on day 25", "missed on day 35 sent", "missed on day 39 sent", "missed on day 5"]);
  assert.equal(new Set(sent).size, sent.length, "nothing is sent twice");
  assert.equal(sent.filter((id) => id.startsWith("during")).length, 20, "new enquiries kept coming in meanwhile");
  assert.deepEqual(await said(stopped + 6 * DAY, stopped + 12 * DAY), [0, ""], "now no leads is a result");
});

test("another account starts over, and what is stored stays", async () => {
  enquiry(account, "of the first account");
  await connect();
  enquiry(other, "of the other account", 2 * DAY);
  const at = Date.now(), { config } = await link();
  assert.match(await saveIndiamart(c.id, newKey(other), "other", true), /^IndiaMART now reads the other account\. Enquiries already stored stay\. /);
  const now = await link();
  assert.deepEqual([now.lastSyncAt, +now.createdAt, await days()], [null, at, null], "never read");
  assert.notEqual(now.config.accountAt, config.accountAt);
  assert.deepEqual(await said(at - 5 * DAY, at), [null, "Connected, but not read yet: unknown, not 0."]);
  assert.deepEqual(await run(26 * HOUR), []);
  assert.deepEqual([await stored(), await days()], [["of the first account sent", "of the other account sent"], { from: day(at - 6 * DAY), to: day(Date.now()) }]);
  assert.deepEqual(sent, ["of the first account", "of the other account"]);
});

test("without a new key only the tick box changes", async () => {
  await assert.rejects(saveIndiamart(c.id, "", "", true), /Paste the IndiaMART CRM key/);
  await connect();
  newKey(account);
  assert.equal((await run(15 * MINUTE)).length, 1);
  const was = await link();
  assert.equal(await saveIndiamart(c.id, "", "other", false), "IndiaMART settings saved.");
  assert.deepEqual(await link(), { ...was, config: { ...was.config, forward: "0" } });
  assert.ok(was.lastError && was.lastSyncAt && was.config.pulledTo);
});

test("a first read that fails leaves the days missing", async () => {
  await connect();
  const stopped = Date.now(), { from } = await days();
  wait(3 * DAY);
  for (const [a, whose, left] of [[account, "same", { from, to: day(stopped) }], [other, "other", null]]) {
    await saveIndiamart(c.id, newKey(a), whose, true);
    newKey(a);
    assert.deepEqual(await run(HOUR), ["IndiaMART: The CRM key is incorrect or expired."]);
    assert.deepEqual(await days(), left);
    assert.match((await said(stopped + DAY, stopped + 2 * DAY))[1], whose === "same" ? /read up to .* later days are missing, not 0\. The latest sync failed\./ : /^Connected, but not read yet: unknown, not 0\. The latest sync failed\.$/);
  }
});

test("a key saved while a pull is running: the old pull changes nothing in the new settings", async () => {
  for (const fails of [false, true]) {
    await removeLink(c.id, "indiamart"); await connect();
    wait(15 * MINUTE);
    const call = pause(); onCall = call.hook;
    if (fails) newKey(account);
    const pull = pullIndiamart(c).catch((e) => e.message);
    await call.called; onCall = null;
    await saveIndiamart(c.id, newKey(account), "same", true);
    const saved = await link();
    wait(MINUTE); call.go();
    assert.equal(await pull, fails ? "IndiaMART: The CRM key is incorrect or expired." : "0 new enquiries, 0 sent to the Business Suite");
    assert.deepEqual(await link(), saved);
  }
});

test("the tick box changed, or the link removed, while a pull is running", async () => {
  await connect();
  wait(15 * MINUTE);
  const during = async (change) => { const call = pause(); onCall = call.hook; const pull = pullIndiamart(c); await call.called; onCall = null; await change(); call.go(); await pull; wait(15 * MINUTE); return link(); };
  const at = Date.now(), { config } = await during(() => saveIndiamart(c.id, "", "", false));
  assert.deepEqual([config.forward, config.pulledTo], ["0", new Date(at).toISOString()]);
  assert.equal(await during(() => removeLink(c.id, "indiamart")), null, "it doesn't come back");
});

test("two pulls at once: IndiaMART is asked once, and an enquiry is sent once", async () => {
  await connect();
  enquiry(account, "one");
  wait(15 * MINUTE); asked = [];
  const both = await Promise.all([pullIndiamart(c), pullIndiamart(c, true)]);
  assert.deepEqual([asked.length, sent, both.filter((x) => x === "1 new enquiry, 1 sent to the Business Suite").length], [1, ["one"], 1]);
  // The first one is slow, so the next one finds the same enquiry.
  enquiry(account, "two");
  wait(15 * MINUTE);
  const send = pause(); onSend = send.hook;
  const slow = pullIndiamart(c);
  await send.called; onSend = null;
  wait(6 * MINUTE);
  const next = pullIndiamart(c, true);
  setTimeout(send.go, 100);
  assert.deepEqual([await slow, await next], ["1 new enquiry, 1 sent to the Business Suite", "0 new enquiries, 0 sent to the Business Suite"]);
  assert.deepEqual([sent, await stored()], [["one", "two"], ["one sent", "two sent"]]);
});

test("an enquiry the Business Suite refuses is not stored, and is sent again", async () => {
  await connect();
  enquiry(account, "one"); enquiry(account, "two"); refused.add("one");
  assert.match((await run(15 * MINUTE))[0], /^1 enquiry not sent to the Business Suite: Business Suite refused the lead \(503\)/);
  assert.deepEqual(await stored(), ["two sent"]);
  refused.clear();
  assert.deepEqual(await run(15 * MINUTE), []);
  assert.deepEqual([await stored(), sent.toSorted()], [["one sent", "two sent"], ["one", "one", "two"]]);
});
