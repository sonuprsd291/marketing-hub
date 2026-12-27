import test from "node:test";
import assert from "node:assert/strict";
import { dailyClicks, phaseLines, indexedText, pageOneText, releaseLine } from "../lib/seo-overview-rules.ts";
import { PHASES, SOP_STEPS, phaseStates } from "../lib/seo-sop-steps.ts";

const day = (n) => new Date(Date.UTC(2026, 11, 20 - n)).toISOString().slice(0, 10);
test("clicks per day follow the chosen dates; a missing day is a gap, not a drop to zero", () => {
  const days = Array.from({ length: 28 }, (_, n) => ({ date: day(n), clicks: 2 })), range = { start: day(9), end: day(-3) };
  const out = dailyClicks(days.filter((d) => d.date !== day(4)), range);
  assert.equal(out.length, 10); assert.equal(out.at(-1).date, day(0), "stops at the newest day"); assert.equal(out.find((d) => d.date === day(4)).clicks, null);
  assert.equal(dailyClicks(days.slice(0, 6), range), null, "six days are not a trend"); assert.equal(dailyClicks([], range), null);
});
const states = (done, unchecked = false) => SOP_STEPS.map((step) => { const items = step.checklist.map((i, n) => ({ ...i, manual: false, detail: "", done: done === "all" || n < done })), d = items.filter((i) => i.done).length; return { step, items, done: d, total: items.length, unchecked, status: d === items.length ? "done" : d ? "doing" : "todo" }; });
test("each phase says where it stands and what is next", () => {
  assert.equal(phaseLines(phaseStates(states(0))).length, PHASES.length);
  assert.ok(phaseLines(phaseStates(states(0))).every((l) => l.label === "Not started" && l.text.startsWith("Still open: ")));
  assert.match(phaseLines(phaseStates(states(1)))[0].label, /^\d+ of \d+$/);
  assert.ok(phaseLines(phaseStates(states("all"))).every((l) => l.label === "Done" && l.percent === 100));
  const un = phaseLines(phaseStates(states(0, true)))[1]; assert.equal(un.label, "Not checked"); assert.equal(un.percent, null);
});
test("not connected, not checked, too little data and 0 stay four different answers", () => {
  const ix = (...s) => s.map((state) => ({ state }));
  assert.equal(indexedText(ix("indexed"), false).value, "Not connected"); assert.equal(indexedText(ix("unchecked"), true).value, "Not checked"); assert.equal(indexedText([], true).caption, "No sitemap pages found yet");
  assert.deepEqual(indexedText(ix("not_indexed", "error"), true), { value: "0 of 1", caption: "checked pages · 1 without an answer yet" });
  const k = (current, state = "ok") => ({ current, state });
  assert.equal(pageOneText([k(3)], false).value, "Not connected"); assert.equal(pageOneText([], true).value, "None tracked"); assert.equal(pageOneText([k(null, "few")], true).value, "Too little data");
  assert.deepEqual(pageOneText([k(10.04), k(10.1), k(null, "none"), k(null, "few")], true), { value: "1 of 3", caption: "tracked keywords · 1 with too little data" });
});
test("a recent change says its result, or when it can be read", () => {
  const r = (o) => releaseLine({ url: "u", changedOn: "2026-12-01", freezeUntil: "2026-12-29", ended: false, before: null, after: null, verdict: null, ...o }, "2026-12-24", (d) => d);
  assert.deepEqual(r({ verdict: "improved", before: 4, after: 9 }), { label: "Better", tone: "green", text: "4 → 9 clicks in 28 days" });
  assert.equal(r({ verdict: "not_enough_data" }).label, "Too little data"); assert.match(r({}).text, /until 2026-12-29/); assert.equal(r({ freezeUntil: "2026-12-20" }).label, "Result soon"); assert.equal(r({ ended: true }).label, "Not compared");
});
