import test from "node:test";
import assert from "node:assert/strict";
import { organicDrop, weeksEnding, overlappingUpdates, parseStatusFeed, mergeUpdates, shiftDays, KNOWN_UPDATES } from "../lib/organic-drop-rules.ts";

const w = (clicks, impressions = clicks * 20) => ({ clicks, impressions });
const week = { start: "2026-12-01", end: "2026-12-07" };
const usual = [w(200), w(210), w(190), w(200)];

test("a real drop against the 4-week average fires; normal weeks do not", () => {
  const d = organicDrop({ week, current: w(120, 4000), baseline: usual, updates: [] });
  assert.equal(d.severity, "warning");
  assert.match(d.message, /fell 40% in the week 1 Dec–7 Dec: 120 vs 200 in a usual week \(average of the previous 4\)/);
  assert.equal(organicDrop({ week, current: w(170), baseline: usual, updates: [] }), null);
});

test("one unusually good week no longer makes an ordinary week look like a drop", () => {
  // Old rule: last week only (300) → 190 is a 37% "drop". Against the 4-week average it is normal.
  assert.equal(organicDrop({ week, current: w(190), baseline: [w(300), w(180), w(185), w(190)], updates: [] }), null);
});

test("small sites: loss within normal noise or too few clicks does not fire", () => {
  assert.equal(organicDrop({ week, current: w(20), baseline: [w(40), w(45), w(40), w(42)], updates: [] }), null); // under 50 a week
  assert.equal(organicDrop({ week, current: w(40), baseline: [w(55), w(55), w(55), w(55)], updates: [] }), null); // 27% but 15 < 2.5·√55
  assert.equal(organicDrop({ week, current: w(10), baseline: [w(300), w(0, 0), w(0, 0), w(0, 0)], updates: [] }), null); // one week of history
});

test("explains whether impressions fell too or only clicks", () => {
  assert.match(organicDrop({ week, current: w(120, 4000), baseline: usual, updates: [] }).message, /Impressions held/);
  assert.match(organicDrop({ week, current: w(120, 2400), baseline: usual, updates: [] }).message, /Impressions fell 40% too/);
});

test("same weeks last year: a similar dip marks it seasonal (info); a steady year says it is not the season", () => {
  const seasonal = organicDrop({ week, current: w(120), baseline: usual, yearAgo: { current: w(70), baseline: [w(110), w(110), w(100), w(100)] }, updates: [] });
  assert.equal(seasonal.severity, "info"); assert.ok(seasonal.seasonal);
  assert.match(seasonal.message, /same weeks last year fell 33% too, so this looks seasonal/);
  const steady = organicDrop({ week, current: w(120), baseline: usual, yearAgo: { current: w(100), baseline: [w(100), w(100), w(100), w(100)] }, updates: [] });
  assert.equal(steady.severity, "warning"); assert.match(steady.message, /held steady, so this is not the usual season/);
  const thin = organicDrop({ week, current: w(120), baseline: usual, yearAgo: { current: w(5), baseline: [w(10), w(12), w(9), w(10)] }, updates: [] });
  assert.doesNotMatch(thin.message, /last year/);
});

test("Google updates during the week, or that ended just before it, are named", () => {
  const ups = [{ name: "November 2026 core update", start: "2026-11-10", end: "2026-11-24" }, { name: "December 2026 core update", start: "2026-12-05", end: null }, { name: "Old update", start: "2026-01-01", end: "2026-01-10" }];
  assert.deepEqual(overlappingUpdates("2026-11-28", "2026-12-04", ups).map((u) => u.name), ["November 2026 core update"]);
  const d = organicDrop({ week, current: w(120), baseline: usual, updates: ups });
  assert.match(d.message, /The November 2026 core update \(10 Nov–24 Nov\) and the December 2026 core update \(started 5 Dec, still rolling out\) overlap these dates\. Wait until it has finished/);
  assert.doesNotMatch(d.message, /Old update/);
  assert.match(organicDrop({ week: { start: "2026-12-08", end: "2026-12-14" }, current: w(120), baseline: usual, updates: ups.slice(0, 1) }) ?.message ?? "", /^(?!.*November)/);
  assert.ok(KNOWN_UPDATES.every((u) => /^\d{4}-\d{2}-\d{2}$/.test(u.start ?? "2020-01-01") && (!u.end || u.end >= u.start)));
});

test("daily rows sum into same-weekday weeks; year-ago is 364 days back (same weekday)", () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({ date: shiftDays("2026-12-07", -i), clicks: i < 7 ? 1 : 2, impressions: 10 }));
  assert.deepEqual(weeksEnding(rows, "2026-12-07", 3).map((x) => x.clicks), [7, 14, 14]);
  assert.equal(new Date(shiftDays("2026-12-07", -364)).getUTCDay(), new Date("2026-12-07").getUTCDay());
});

test("status feed: keeps ranking updates, ignores other incidents and unknown shapes", () => {
  const feed = [
    { begin: "2026-12-05T17:00:00+00:00", end: null, external_desc: "Released the December 2026 core update.", service_name: "Ranking" },
    { begin: "2026-11-01T10:00:00Z", end: "2026-11-02T10:00:00Z", external_desc: "Crawling issue", service_name: "Crawling" },
    { begin: "bad", external_desc: "x core update", service_name: "Ranking" },
  ];
  assert.deepEqual(parseStatusFeed(feed), [{ name: "December 2026 core update", announced: null, start: "2026-12-05", end: null }]);
  assert.deepEqual(parseStatusFeed({ incidents: [] }), []);
});

test("an announced update never explains a drop, whatever the feed calls its first day", () => {
  const feed = parseStatusFeed([
    { begin: "2026-12-16T17:00:00Z", end: null, external_desc: "January 2027 core update", service_name: "Ranking", updates: [{ when: "2026-12-16T17:00:00Z", text: "We plan to release the January 2027 core update next month." }] },
    { begin: "2026-11-24T17:00:00Z", end: "2026-12-18T12:00:00Z", external_desc: "December 2026 core update", service_name: "Ranking", updates: [] },
  ]);
  assert.deepEqual(feed[0], { name: "January 2027 core update", announced: "2026-12-16", start: null, end: null });
  const all = mergeUpdates(KNOWN_UPDATES, feed), dec = all.find((u) => u.name.startsWith("December 2026"));
  assert.deepEqual([dec.announced, dec.start, dec.end], ["2026-11-24", "2026-12-02", "2026-12-18"]);
  assert.equal(all.filter((u) => u.name.startsWith("December 2026")).length, 1);
  const last = { start: "2026-12-15", end: "2026-12-21" }, seen = organicDrop({ week: last, current: w(120), baseline: usual, updates: all, today: "2026-12-24" });
  assert.doesNotMatch(seen.message, /January|still rolling out/);
  assert.match(seen.message, /December 2026 core update \(2 Dec–18 Dec\) overlaps these dates\. It has finished; compare again after 25 Dec/);
  assert.equal(overlappingUpdates("2026-11-25", "2026-11-30", all).some((u) => u.name.startsWith("December")), false, "announced on 24 November, not started");
  const none = organicDrop({ week: { start: "2027-01-05", end: "2027-01-11" }, current: w(120), baseline: usual, updates: all });
  assert.doesNotMatch(none.message, /[Ww]ait|update/);
});

test("once the feed says the rollout began, the update counts from that day", () => {
  const text = [{ when: "2026-12-16T17:00:00Z", text: "We plan to release the January 2027 core update next month." }, { when: "2027-01-12T17:00:00Z", text: "Released the January 2027 core update. The rollout may take up to 2 weeks." }];
  const live = (end) => mergeUpdates(KNOWN_UPDATES, parseStatusFeed([{ begin: "2026-12-16T17:00:00Z", end, external_desc: "January 2027 core update", service_name: "Ranking", updates: text }])).find((u) => u.name.startsWith("January 2027"));
  assert.deepEqual(live(null), { name: "January 2027 core update", announced: "2026-12-16", start: "2027-01-12", end: null });
  assert.equal(live("2027-01-26T10:00:00Z").end, "2027-01-26");
});
