/** Which IndiaMART days count as read after a key is saved, and what is asked for next (lib/indiamart-rules.ts). Saving and pulling are tested on a real Postgres in e2e-indiamart.mjs. */
import test from "node:test";
import assert from "node:assert/strict";
import { isNewSource } from "../lib/client-integrations-rules.ts";
import { asked, formSettings, indiamartDays, isForSuite, missedDays, nextPull, pulled, readTo } from "../lib/indiamart-rules.ts";
import { indiamartLeads } from "../lib/integrations/indiamart.ts";
import { missingLeads } from "../lib/read-days-rules.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** The new key is saved on 2 January. The old one was last read 40 days before. */
const KEY = new Date("2027-01-02T05:00:00.000Z"), STOPPED = new Date(+KEY - 40 * DAY), after = (time) => new Date(+KEY + time);
/** A link from before this was kept: read since June, as worked out from the link itself. */
const OLD = { forward: "1", lastCall: STOPPED.toISOString(), pulledTo: STOPPED.toISOString() }, SINCE = { from: "2026-06-01", to: "2026-11-23" };
const save = (was, account, now = KEY) => formSettings(was, { newKey: true, account, forward: true }, now), days = (c, since = SINCE) => indiamartDays(c, since);
/** The job, every 15 minutes up to `until`. A call fails when `fails` says so. */
const run = (c, until, { start = +KEY + 15 * MINUTE, fails = () => false, since } = {}) => {
  const calls = [];
  for (let t = start; t <= +until; t += 15 * MINUTE) {
    const now = new Date(t), p = nextPull(c, now), failed = fails(calls.length);
    c = asked(c, p, now);
    if (!failed) c = pulled(c, p);
    calls.push({ ...p, now, failed, days: days(c, since), readTo: readTo(c) });
  }
  return { c, calls, missed: calls.filter((x) => x.missed), fresh: calls.filter((x) => !x.missed) };
};

test("no new key: only the tick box changes", () => {
  const form = (was, forward, account = null) => formSettings(was, { newKey: false, account, forward }, KEY), busy = run(save(OLD, "same"), after(26 * HOUR)).c;
  for (const was of [OLD, busy]) {
    assert.deepEqual(form(was, true), was);
    assert.deepEqual(form(was, false, "other"), { ...was, forward: "0" }, "an answer without a key says nothing");
    assert.equal(isNewSource("indiamart", was, form(was, false, "other")), false);
  }
});

test("a first link: new enquiries at once, the 7 days before it a day later", () => {
  const c = save(undefined, null);
  assert.equal(isNewSource("indiamart", undefined, c), false);
  assert.deepEqual([days(c), readTo(c)], [null, null], "connected, and not read yet");
  const { calls } = run(c, after(25 * HOUR)), first = calls[0], keyDay = { from: "2027-01-02", to: "2027-01-02" };
  assert.deepEqual([first.missed, first.from, first.to], [false, KEY, after(15 * MINUTE)]);
  assert.deepEqual(first.days, { ...keyDay, gap: keyDay }, "of that day only the time since the key");
  assert.deepEqual(calls.findLast((x) => x.now < after(DAY)).days, { ...keyDay, to: "2027-01-03", gap: keyDay });
  assert.deepEqual(calls.at(-1).days, { from: "2026-12-27", to: "2027-01-03" }, "the first day that was read from its start");
  const whole = calls.find((x) => x.missed && x.sure);
  assert.deepEqual([whole.from, whole.to], [new Date(+KEY - 7 * DAY + MINUTE), KEY]);
});

test("a renewed key of the same account goes on where the old key stopped", () => {
  const c = save(OLD, "same"), { calls, missed, fresh } = run(c, after(36 * HOUR)), whole = missed.filter((x) => x.sure), gap = { from: "2026-11-23", to: "2027-01-02" };
  assert.equal(isNewSource("indiamart", OLD, c), false, "what was read stays read");
  assert.deepEqual([days(c), readTo(c)], [SINCE, OLD.pulledTo], "only what the old key read, until the new one is read");
  assert.deepEqual(calls[0].days, { from: SINCE.from, to: "2027-01-02", gap }, "new enquiries first, and the days between are missing");
  assert.deepEqual(calls.findLast((x) => x.now < after(DAY)).days, { from: SINCE.from, to: "2027-01-03", gap }, "held back for 24 hours");
  assert.deepEqual([whole[0].from, whole.at(-1).to], [STOPPED, KEY]);
  for (const list of [whole, fresh]) list.reduce((a, b) => { assert.deepEqual(b.from, a.to, "no minute is skipped"); return b; });
  assert.ok(whole.length === 6 && calls.every((x) => x.to - x.from < 7 * DAY), "a week at a time");
  assert.ok(calls.every((x, i) => !x.missed || !calls[i + 1]?.missed), "new enquiries keep coming in meanwhile");
  assert.deepEqual(calls.at(-1).days, { from: SINCE.from, to: "2027-01-03" }, "no day is missing any more");
  assert.deepEqual(Object.keys(run(c, after(36 * HOUR)).c).sort(), ["forward", "keyAt", "lastCall", "pulledTo"]);
});

test("another account starts over, like a first link", () => {
  const busy = run(save(OLD, "same"), after(26 * HOUR)).c;
  for (const was of [OLD, busy, save(undefined, null, STOPPED)]) {
    const c = save(was, "other");
    assert.equal(isNewSource("indiamart", was, c), true, "the link counts as never read");
    assert.deepEqual(c, save(undefined, null));
  }
});

test("a first read that fails leaves the days missing", () => {
  const range = { start: "2026-11-01", end: "2026-12-31" }, failed = (c) => run(c, after(3 * HOUR), { fails: () => true }), said = (c) => missingLeads("IndiaMART", range, days(c), true, "2027-01-02");
  for (const c of [save(OLD, "same"), save(OLD, "other"), save(undefined, null)]) {
    const { calls } = failed(c);
    assert.ok(calls.every((x) => !x.missed && +x.from === +KEY), "the new enquiries are asked for again");
    for (const x of calls) assert.deepEqual([x.days, x.readTo], [days(c), readTo(c)]);
  }
  assert.equal(said(failed(save(OLD, "same")).c), "IndiaMART is read up to 23 Nov 2026, so its later leads are missing here. The latest try failed.");
  assert.equal(said(failed(save(OLD, "other")).c), "IndiaMART could not be read, so its leads are missing here.");
});

test("a key renewed again before the missed days are read, and calls that fail in between", () => {
  const busy = run(save(OLD, "same"), after(26 * HOUR)).c, again = after(3 * DAY), twice = save(busy, "same", again);
  assert.equal(twice.gapFrom, busy.gapFrom, "the days that are still missing stay missing");
  assert.equal(twice.gapCall, undefined);
  const { calls, missed } = run(twice, new Date(+again + 48 * HOUR), { start: +again + 15 * MINUTE, fails: (n) => n % 5 === 2 }), done = missed.filter((x) => x.sure && !x.failed);
  done.reduce((a, b) => { assert.deepEqual(b.from, a.to); return b; });
  assert.deepEqual([done[0].from.toISOString(), done.at(-1).to], [busy.gapFrom, again]);
  assert.deepEqual(calls.at(-1).days, { from: SINCE.from, to: "2027-01-07" });
});

test("days IndiaMART no longer has count as not read", () => {
  const long = { ...OLD, pulledTo: new Date(+KEY - 400 * DAY).toISOString() }, { calls, missed } = run(save(long, "same"), after(3 * DAY)), whole = missed.filter((x) => x.sure);
  assert.ok(missed.every((x) => x.now - x.from < 365 * DAY), "older ones are refused");
  assert.equal(+whole[0].from, +whole[0].now - 365 * DAY + HOUR);
  assert.deepEqual(calls.at(-1).days, { from: "2026-01-04", to: "2027-01-05" });
  const late = { ...save(OLD, "same"), pulledTo: after(400 * DAY).toISOString() };
  assert.equal(missedDays(late, after(400 * DAY)), null, "too late for all of them");
  assert.deepEqual([nextPull(late, after(400 * DAY + HOUR)).missed, days(late).gap], [false, { from: "2026-11-23", to: "2027-01-02" }]);
});

test("the missed days are tried once in the first 24 hours, and that answer doesn't count", () => {
  const { missed } = run(save(OLD, "same"), after(23 * HOUR));
  assert.deepEqual(missed.map((x) => [x.sure, x.from, +x.now]), [[false, STOPPED, +after(30 * MINUTE)]]);
  assert.equal(missedDays(save(OLD, "same"), KEY).readable, after(DAY).toISOString());
  const c = run(save(OLD, "same"), after(23 * HOUR)).c;
  assert.deepEqual([nextPull(c, after(DAY - MINUTE)).missed, nextPull(c, after(DAY)).missed, nextPull(c, after(DAY), true).missed], [false, true, false], "the button only asks for new ones");
});

test("IndiaMART holding enquiries back is not the same as none", async (t) => {
  let answer;
  t.mock.method(globalThis, "fetch", async () => Response.json(answer));
  const ask = (x) => { answer = x; return indiamartLeads("x".repeat(20), KEY, after(DAY)); };
  assert.equal(await ask({ CODE: 204, STATUS: "FAILURE", MESSAGE: "Leads before that time will be available after 24 hours from the CRM key generation time. However, you can start the integration and fetch new leads." }), null);
  assert.deepEqual(await ask({ CODE: 204, STATUS: "SUCCESS", MESSAGE: "There are no leads in the given time duration." }), []);
  await assert.rejects(ask({ CODE: 401, STATUS: "FAILURE", MESSAGE: "The CRM key is incorrect or expired." }), /^Error: IndiaMART: The CRM key is incorrect or expired\.$/);
});

test("of the missed enquiries only the last 7 days go to the Business Suite", () => {
  const c = save(OLD, "same"), sent = (time) => isForSuite(c, after(time));
  assert.deepEqual([sent(HOUR), sent(-7 * DAY), sent(-7 * DAY - MINUTE), sent(-30 * DAY)], [true, true, false, false]);
  assert.equal(isForSuite(OLD, after(-30 * DAY)), true, "a key from before: as it was");
});

test("a link from before its key's date was kept goes on as it was", () => {
  const p = nextPull(OLD, KEY);
  assert.deepEqual(p, { missed: false, sure: true, from: STOPPED, to: new Date(+STOPPED + 7 * DAY - MINUTE) });
  assert.deepEqual([days(OLD), readTo(OLD)], [SINCE, OLD.pulledTo]);
  assert.deepEqual(pulled(asked(OLD, p, KEY), p), { forward: "1", lastCall: KEY.toISOString(), pulledTo: p.to.toISOString() });
  // Saved and not read yet: like a first key, from when it was last tried.
  const unread = { forward: "1", lastCall: KEY.toISOString() }, first = nextPull(unread, after(15 * MINUTE)), c = asked(unread, first, after(15 * MINUTE));
  assert.deepEqual([first.missed, first.from, c.keyAt, c.forward], [false, KEY, KEY.toISOString(), "1"]);
  assert.deepEqual([days(c), days(run(unread, after(25 * HOUR)).c)], [null, { from: "2026-12-27", to: "2027-01-03" }]);
});

test("no day counts as read before IndiaMART was asked for all of it", () => {
  const gone = new Date(+KEY - 400 * DAY), long = { from: "2025-06-01", to: "2025-11-28" };
  const cases = [["renewed", save(OLD, "same"), SINCE, STOPPED], ["renewed after more than a year", save({ ...OLD, pulledTo: gone.toISOString() }, "same"), long, gone], ["another account", save(OLD, "other"), SINCE, null]];
  for (const [name, c, since, stopped] of cases) {
    const read = stopped ? [[Date.parse(since.from), +stopped]] : [];
    for (const x of run(c, after(60 * HOUR), { since, fails: (n) => n % 7 === 3 }).calls) {
      if (!x.failed && x.sure) read.push([+x.from, +x.to]);
      if (!x.days) continue;
      for (let d = Date.parse(x.days.from); d <= Date.parse(x.days.to); d += DAY) {
        const at = new Date(d).toISOString().slice(0, 10), end = Math.min(d + DAY, Date.parse(x.readTo));
        if (x.days.gap && at >= x.days.gap.from && at <= x.days.gap.to) continue;
        let seen = d;
        for (const [a, b] of [...read].sort((m, n) => m[0] - n[0])) if (a <= seen && b > seen) seen = b;
        assert.ok(seen >= end, `${name}: ${at}, as of ${x.now.toISOString()}`);
      }
    }
  }
});
