/**
 * Days of Search Console data that two jobs stored twice, from before a day was locked while it is saved: their clicks and impressions count double.
 * The daily sync finds them and loads them again (fillGsc in lib/gsc-store.ts).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { storedTwice, GSC_STORE } from "../lib/gsc-store-math.ts";
import { CLIENT, back, day, store } from "./fixtures/gsc-store-mock.mjs";

test("which days are stored twice", () => {
  const days = ["1", "2", "3", "4"].map((date) => ({ date, queryRows: 3, pageRows: 4 })), rows = (o) => Object.entries(o).map(([date, n]) => ({ date, rows: n }));
  assert.deepEqual(storedTwice(days, rows({ 1: 7, 2: 14, 3: 8, 4: 6, 5: 14 }), []), ["2", "3"], "more rows than the load noted down; a day that is not noted down yet doesn't count");
  const totals = (n, pages) => storedTwice(days, rows({ 1: 7 }), [{ date: "1", rows: n, pages }]).length;
  assert.deepEqual([totals(10, 10), totals(1, 1), totals(11, 10), totals(20, 10), totals(19, 10), totals(2, 1)], [0, 0, 0, 1, 1, 1], "one row per page is right");
});

const ONCE = [2, 1, 5], TWICE = [4, 2, 10], HOUR = 3600000, daysAsked = (s) => [...new Set(s.asked.map((a) => a.slice(0, 10)))];
/** A store with all 16 months loaded; the days in `double` have their rows twice in these tables. */
async function withDouble(double, names = ["gsc_facts", "gsc_page_days", "gsc_appearance"]) {
  const s = store({ rich: double, days: Array.from({ length: GSC_STORE.keepDays - 1 }, (_, i) => day(i + 2, true)).filter((d) => !double.map(back).includes(d.date)) });
  for (const n of double) await s.loadGscDay(CLIENT, back(n));
  for (const name of names) s.tables[name].push(...s.tables[name].map((r) => ({ ...r })));
  s.asked = [];
  return s;
}

test("the daily sync loads a day that is stored twice again, and only that day", async () => {
  const s = await withDouble([7, 5]);
  s.tables.gsc_facts.push(...s.tables.gsc_facts.map((r) => ({ ...r, clientId: "2" })));
  assert.deepEqual([await s.fillGsc(CLIENT, 20, HOUR), s.asked, s.held(5)], [0, [], TWICE], "the 15-minute job doesn't look for them");
  assert.deepEqual([await s.fillGsc(CLIENT, 5, HOUR, true), daysAsked(s)], [2, [5, 7].map(back)]);
  assert.deepEqual([s.held(5), s.held(7), s.held(5, "2")[0]], [ONCE, ONCE, 4], "another client's rows stay as they are");
  s.asked = [];
  assert.deepEqual([await s.fillGsc(CLIENT, 5, HOUR, true), s.asked], [0, []], "the next day there is nothing left to do");
  assert.match(readFileSync(new URL("../lib/jobs/sync.ts", import.meta.url), "utf8"), /fillGsc\(c, \d+, \d+, true\)/);
});

test("searches or page totals alone can be stored twice as well", async () => {
  for (const name of ["gsc_facts", "gsc_page_days"]) {
    const s = await withDouble([5], [name]);
    assert.deepEqual([await s.fillGsc(CLIENT, 5, HOUR, true), s.held(5)], [1, ONCE], name);
  }
});

test("new days come first, and the rest waits for the next daily sync", async () => {
  const s = await withDouble([4, 5, 6, 7, 8]);
  s.tables.gsc_fact_days = s.tables.gsc_fact_days.filter((d) => d.date !== back(2));
  assert.deepEqual([await s.fillGsc(CLIENT, 5, HOUR, true), daysAsked(s), s.held(8)], [5, [2, 4, 5, 6, 7].map(back), TWICE]);
  assert.deepEqual([await s.fillGsc(CLIENT, 5, HOUR, true), s.held(8)], [1, ONCE]);
});

test("a stored day keeps its rows when Google says nothing about it any more, or refuses", async () => {
  const s = await withDouble([9]);
  s.silent = () => true;
  assert.deepEqual([await s.fillGsc(CLIENT, 5, HOUR, true), s.held(9), s.tables.gsc_fact_days.length], [0, TWICE, GSC_STORE.keepDays - 1]);
  s.refuses = () => true;
  await assert.rejects(s.fillGsc(CLIENT, 5, HOUR, true));
  assert.deepEqual(s.held(9), TWICE);
});

test("a new day Google says nothing about is tried again while it can still be counting, and stored as empty after that", async () => {
  const s = store();
  s.silent = () => true;
  assert.deepEqual([await s.loadGscDay(CLIENT, back(6)), s.tables.gsc_fact_days.length], [null, 0]);
  assert.deepEqual([await s.loadGscDay(CLIENT, back(7)), s.tables.gsc_fact_days.length], [{ queryRows: 0, pageRows: 0 }, 1]);
});
