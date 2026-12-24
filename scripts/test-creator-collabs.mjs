import test from "node:test";
import assert from "node:assert/strict";
import { isDay, isHttp, isMonth, messageBlock, monthPlan, nextStep, sendProblem, stageAfterSend } from "../lib/creator-collab-rules.ts";

const base = { stage: "shortlisted", fee: null, reelDate: null, draftUrl: null, postUrl: null, adPermission: "none", paid: false };
const quiet = { waiting: 0, sent30: 0, lastSent: null };
const next = (c, m = {}) => nextStep({ ...base, ...c }, { ...quiet, ...m }, "2027-01-10");

test("next step follows the collaboration from shortlist to ad", () => {
  assert.equal(next({}).text, "Write the first message");
  assert.equal(next({}, { waiting: 1 }).text, "Approve the message");
  assert.equal(next({ stage: "contacted" }, { sent30: 1, lastSent: "2027-01-08" }).text, "Wait for a reply");
  assert.deepEqual(next({ stage: "contacted" }, { sent30: 1, lastSent: "2027-01-06" }), { text: "Send one follow-up", late: true });
  assert.match(next({ stage: "contacted" }, { sent30: 2, lastSent: "2027-01-01" }).text, /two messages/);
  assert.match(next({ stage: "agreed" }).text, /Set the reel date/);
  assert.equal(next({ stage: "agreed", reelDate: "2027-01-10" }).late, true);
  assert.equal(next({ stage: "agreed", reelDate: "2027-01-12" }).late, false);
  assert.match(next({ stage: "live" }).text, /reel link/);
  assert.match(next({ stage: "live", postUrl: "x" }).text, /permission/);
  assert.match(next({ stage: "live", postUrl: "x", adPermission: "granted" }).text, /paused/);
  assert.equal(next({ stage: "done", fee: 5000 }).text, "Pay the creator");
  assert.equal(next({ stage: "done", fee: 0 }), null);
  assert.equal(next({ stage: "declined" }, { waiting: 1 }), null);
});
test("two messages without a reply is the limit", () => {
  assert.equal(messageBlock("contacted", 1), null);
  assert.match(messageBlock("contacted", 2), /Two messages/);
  assert.equal(messageBlock("talking", 5), null);
  assert.match(messageBlock("declined", 0), /declined/);
  assert.equal(stageAfterSend("shortlisted"), "contacted"); assert.equal(stageAfterSend("agreed"), "agreed");
});
test("month plan counts only agreed fees", () => {
  const p = monthPlan([{ stage: "talking", fee: 9000, paid: false }, { stage: "agreed", fee: 5000, paid: false }, { stage: "live", fee: 3000, paid: true }, { stage: "agreed", fee: null, paid: false }]);
  assert.equal(p.reelsAgreed, 3); assert.equal(p.reelsLive, 1); assert.equal(p.agreedFees, 8000); assert.equal(p.stillToPay, 5000); assert.equal(p.withoutFee, 1);
});
test("dates, months and links are checked", () => {
  assert.ok(isMonth("2027-01")); assert.ok(!isMonth("2027-13"));
  assert.ok(isDay("2027-02-28")); assert.ok(!isDay("2027-02-30"));
  assert.ok(isHttp("https://a.b")); assert.ok(!isHttp("javascript:alert(1)"));
});
test("send problems in plain words", () => {
  assert.match(sendProblem(200, 2207093, ""), /250,000/);
  assert.match(sendProblem(9, 2207095, ""), /2 messages/);
  assert.match(sendProblem(200, undefined, ""), /approves the app/);
});
