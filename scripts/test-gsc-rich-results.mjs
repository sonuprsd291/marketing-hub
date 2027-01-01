/**
 * Google can give the searches of a day and refuse its rich results. The day is then stored without them and asked for again later (fillRichResults in
 * lib/gsc-store.ts). "Not read" and "none" are two different results: a day counts as read only once Google answered every part of it.
 * Also here, with the same stand-ins: every load locks its day before it replaces the day's rows.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { richDaysToFill, GSC_STORE } from "../lib/gsc-store-math.ts";
import { TODAY, CLIENT, PAGE, RICH_ROWS, back, day, store } from "./fixtures/gsc-store-mock.mjs";

test("which days are asked for again: the newest first, a few per run, and only days Google still keeps", () => {
  const unread = [9, 3, 300, 5, 4, 12, 40].map(back), given = [...unread];
  assert.deepEqual(richDaysToFill(TODAY, unread), [3, 4, 5, 9, 12].map(back));
  assert.deepEqual(richDaysToFill(TODAY, unread, 2), [3, 4].map(back));
  assert.deepEqual(unread, given, "the list it was given stays as it is");
  assert.deepEqual(richDaysToFill(TODAY, [GSC_STORE.keepDays + 1, GSC_STORE.keepDays].map(back)), [back(GSC_STORE.keepDays)]);
  assert.deepEqual(richDaysToFill(TODAY, []), []);
});

const stored = (n, o) => ({ clientId: "1", date: back(n), appearance: "VIDEO", page: PAGE, clicks: 1, impressions: 9, positionSum: 9, ...o });
const parts = (n, ...names) => names.map((name) => `${back(n)} ${name}`), ALL_RICH = ["searchAppearance", "REVIEW_SNIPPET", "VIDEO"];

test("a day stored without rich results gets them later, and only they are asked for", async () => {
  const s = store({ rich: [3, 4], days: [day(4, false), day(4, false, { clientId: "2" })], rows: [stored(4), stored(5), stored(4, { clientId: "2" })] });
  assert.equal(await s.fillRichResults(CLIENT, 60000), 1);
  assert.deepEqual(s.asked, parts(4, ...ALL_RICH));
  assert.deepEqual(s.rows(4), RICH_ROWS, "they replace what was there");
  assert.equal(s.writes[0], "update gsc_fact_days", "the day is locked first, so two jobs that meet on it can't both add its rows");
  assert.deepEqual([s.rows(5).length, s.rows(4, "2").length, s.unread()], [1, 1, [back(4)]], "other days and the same day of another client stay as they are");
  await s.loadGscDay(CLIENT, back(3));
  assert.deepEqual(s.rows(3), RICH_ROWS, "the same rows as for a day that is read at once");
});

test("a day without any rich results is read once Google says so", async () => {
  const s = store({ days: [day(4, false)] });
  assert.equal(await s.fillRichResults(CLIENT, 60000), 1);
  assert.deepEqual([s.asked, s.unread(), s.rows(4)], [parts(4, "searchAppearance"), [], []]);
});

test("a day that was read is not asked for again", async () => {
  const s = store({ rich: [3, 4], days: [day(3, true), day(4, true)], rows: [stored(3)] });
  assert.equal(await s.fillRichResults(CLIENT, 60000), 0);
  assert.deepEqual([s.asked, s.rows(3).length, s.rows(4).length], [[], 1, 0]);
});

test("a day Google refuses again stays unread: the run ends there and the next one tries again", async () => {
  const s = store({ rich: [4, 5, 6], days: [4, 5, 6].map((n) => day(n, false)), rows: [stored(4)] });
  s.refuses = () => true;
  assert.equal(await s.fillRichResults(CLIENT, 60000), 0);
  assert.deepEqual([s.asked, s.unread(), s.rows(4).length], [parts(4, "searchAppearance"), [4, 5, 6].map(back), 1], "one request, not one per day");
  s.asked = []; s.refuses = (_, date) => date === back(5);
  assert.equal(await s.fillRichResults(CLIENT, 60000), 1);
  assert.deepEqual([s.asked, s.unread()], [[...parts(4, ...ALL_RICH), ...parts(5, "searchAppearance")], [5, 6].map(back)], "what was read before the refusal counts");
  s.refuses = () => false;
  assert.equal(await s.fillRichResults(CLIENT, 60000), 2);
  assert.deepEqual([s.unread(), s.rows(5), s.rows(6)], [[], RICH_ROWS, RICH_ROWS]);
});

test("types without their pages are half an answer: the day stays unread", async () => {
  const s = store({ rich: [3, 4], days: [day(4, false)] });
  s.refuses = (part) => part === "VIDEO";
  assert.deepEqual(await s.loadGscDay(CLIENT, back(3)), { queryRows: 1, pageRows: 1 }, "the searches of a new day are kept");
  assert.equal(await s.fillRichResults(CLIENT, 60000), 0);
  assert.deepEqual([s.unread(), s.rows(3), s.rows(4)], [[4, 3].map(back), [], []]);
});

test("new days come first, and rich results get what is left of the time", async () => {
  const run = async (budgetMs, o) => {
    const s = store({ days: [4, 5, 6, 7, 8, 9].map((n) => day(n, n === 5)), ...o }), loaded = await s.fillGsc(CLIENT, 2, budgetMs);
    return { loaded, days: [...new Set(s.asked.map((a) => a.slice(0, 10)))], asked: s.asked.length, unread: s.unread() };
  };
  const all = await run(60000);
  assert.deepEqual([all.loaded, all.days, all.unread], [2, [2, 3, 4, 6, 7, 8, 9].map(back), []], "the days of full data are counted as before");
  assert.equal(all.asked, 2 * 4 + 5, "one request for each later day");
  const late = await run(7000);
  assert.deepEqual([late.loaded, late.days, late.unread], [2, [2, 3].map(back), [4, 6, 7, 8, 9].map(back)], "the new days took all of it");
  const slow = await run(24000, { rich: [4, 6, 7, 8, 9] });
  assert.deepEqual([slow.loaded, slow.days], [2, [2, 3, 4, 6, 7].map(back)], "a third of the time at most, so the next client gets its turn");
});

test("a long list of unread days is worked off a few per run", async () => {
  const s = store({ days: [3, 4, 5, 6, 7, 8, GSC_STORE.keepDays + 1].map((n) => day(n, false)) });
  assert.deepEqual([await s.fillRichResults(CLIENT, 60000), s.unread()], [5, [8, GSC_STORE.keepDays + 1].map(back)]);
  assert.deepEqual([await s.fillRichResults(CLIENT, 60000), await s.fillRichResults(CLIENT, 60000)], [1, 0], "Google no longer keeps the oldest one");
  assert.deepEqual([s.asked.length, s.unread()], [6, [back(GSC_STORE.keepDays + 1)]]);
});

// ─── Two jobs on one day: the daily sync and the 15-minute job both start at 07:00 and pick the same missing days ──
const ofDay = (s, table, n) => s.tables[table].filter((r) => r.date === back(n)).length;

test("a day is locked before its rows are replaced, so two jobs that load it at once can't both add them", async () => {
  const s = store({ rich: [3] }), tables = ["gsc_facts", "gsc_page_days", "gsc_appearance"];
  for (const table of tables) s.tables[table] = [stored(3), stored(4)];
  await s.loadGscDay(CLIENT, back(3));
  assert.equal(s.writes[0], "insert gsc_fact_days");
  assert.deepEqual(tables.map((table) => [ofDay(s, table, 3), ofDay(s, table, 4)]), [[2, 1], [1, 1], [RICH_ROWS.length, 1]], "what was there is gone, and other days stay as they are");
});

test("days that get their page totals later are locked first too", async () => {
  const s = store({ days: [day(3, true), day(4, true, { pageTotals: false })] });
  s.tables.gsc_page_days = [stored(3), stored(4), stored(4)];
  assert.equal(await s.fillPageTotals(CLIENT, 60000), 1);
  assert.equal(s.writes[0], "update gsc_fact_days");
  assert.deepEqual([ofDay(s, "gsc_page_days", 3), ofDay(s, "gsc_page_days", 4), s.tables.gsc_fact_days.every((d) => d.pageTotals)], [1, 1, true]);
});
