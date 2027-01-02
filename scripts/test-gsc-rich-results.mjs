/**
 * Google can give the searches of a day and refuse its rich results. The day is then stored without them and asked for again later (fillRichResults in
 * lib/gsc-store.ts). "Not read" and "none" are two different results: a day counts as read only once Google answered every part of it.
 * Also here, with the same stand-ins: every load locks its day before it replaces the day's rows.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { getTableColumns, getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import * as schema from "../lib/db/schema.ts";
import * as pageSql from "../lib/gsc-page-sql.ts";
import * as storeMath from "../lib/gsc-store-math.ts";
import * as syncMath from "../lib/gsc-sync-math.ts";

const { richDaysToFill, shiftDay, GSC_STORE } = storeMath;
const TODAY = "2026-12-14", back = (n) => shiftDay(TODAY, -n);

test("which days are asked for again: the newest first, a few per run, and only days Google still keeps", () => {
  const unread = [9, 3, 300, 5, 4, 12, 40].map(back), given = [...unread];
  assert.deepEqual(richDaysToFill(TODAY, unread), [3, 4, 5, 9, 12].map(back));
  assert.deepEqual(richDaysToFill(TODAY, unread, 2), [3, 4].map(back));
  assert.deepEqual(unread, given, "the list it was given stays as it is");
  assert.deepEqual(richDaysToFill(TODAY, [GSC_STORE.keepDays + 1, GSC_STORE.keepDays].map(back)), [back(GSC_STORE.keepDays)]);
  assert.deepEqual(richDaysToFill(TODAY, []), []);
});

// ─── The store, with stand-ins for the database and for Google ──
const packages = createRequire(import.meta.url), dialect = new PgDialect(), FILE = "lib/gsc-store.ts";
const { outputText } = ts.transpileModule(readFileSync(new URL(`../${FILE}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const compiled = vm.runInThisContext(`(function (exports, require, Date) {${outputText}\n})`, { filename: FILE });

/** The rows a condition means, read from the SQL the code makes: a client, a day or a flag it forgets changes the result. */
function matching(table, where) {
  const { sql, params } = dialect.sqlToQuery(where), columns = Object.entries(getTableColumns(table));
  const checks = sql.replace(/^\(|\)$/g, "").split(" and ").map((part) => {
    const [, name, sign, list] = part.match(/^"\w+"\."(\w+)" (=|>=|in) \(?([$\d, ]+)\)?$/), [key] = columns.find(([, column]) => column.name === name), values = list.split(", ").map((n) => params[n.slice(1) - 1]);
    return (row) => (sign === ">=" ? row[key] >= values[0] : values.includes(row[key]));
  });
  return (row) => checks.every((ok) => ok(row));
}
/** Tables as lists of rows. Only a transaction can write, and `writes` keeps the order. */
function database(tables, writes) {
  const rows = (table) => (tables[getTableName(table)] ??= []);
  const tx = {
    delete: (table) => ({ where: async (w) => { const gone = matching(table, w); tables[getTableName(table)] = rows(table).filter((r) => !gone(r)); } }),
    update: (table) => ({ set: (values) => ({ where: async (w) => { for (const r of rows(table).filter(matching(table, w))) Object.assign(r, values); } }) }),
    insert: (table) => ({ values: (list) => { const add = () => void rows(table).push(...[list].flat()); return { then: (ok) => ok(add()), onConflictDoUpdate: async () => add() }; } }),
  };
  const noted = new Proxy(tx, { get: (_, verb) => (table) => { writes.push(`${verb} ${getTableName(table)}`); return tx[verb](table); } });
  return { select: () => ({ from: (table) => ({ where: async (w) => rows(table).filter(matching(table, w)) }) }), transaction: (work) => work(noted) };
}

const CLIENT = { id: "1", gscSiteUrl: "sc-domain:acme.test" }, PAGE = "https://acme.test/a", OTHER = "https://acme.test/b";
const figures = (keys, clicks, impressions, position) => ({ keys, clicks, impressions, ctr: clicks / impressions, position });
/** What Google says about a day with rich results: a total per type, and its pages. */
const RICH = {
  REVIEW_SNIPPET: { total: figures(["REVIEW_SNIPPET"], 2, 40, 5), pages: [figures([OTHER], 2, 40, 5)] },
  VIDEO: { total: figures(["VIDEO"], 5, 100, 4), pages: [figures([PAGE], 3, 60, 3), figures([`${PAGE}#part`], 1, 20, 6), figures([OTHER], 1, 20, 5)] },
};
const RICH_ROWS = [["REVIEW_SNIPPET", "", 2, 40, 200], ["REVIEW_SNIPPET", OTHER, 2, 40, 200], ["VIDEO", "", 5, 100, 400], ["VIDEO", PAGE, 4, 80, 300], ["VIDEO", OTHER, 1, 20, 100]];
const day = (n, appearance, o) => ({ clientId: "1", date: back(n), appearance, pageTotals: true, ...o });
const stored = (n, o) => ({ clientId: "1", date: back(n), appearance: "VIDEO", page: PAGE, clicks: 1, impressions: 9, positionSum: 9, ...o });

/** The real store on TODAY. `rich` lists the days with rich results, as days back. Every request to Google takes a second, and `refuses` decides which ones fail. */
function store({ days = [], rows = [], rich = [] }) {
  let now = 0;
  class Clock extends Date { static now() { return now; } }
  const tables = { gsc_fact_days: days, gsc_appearance: rows }, withRich = new Set(rich.map(back)), s = { asked: [], writes: [], refuses: () => false };
  const gscQuery = async (_, { startDate: date, dimensions, dimensionFilterGroups: only }) => {
    const type = only?.[0].filters[0].expression, part = type ?? dimensions.join(), types = withRich.has(date) ? RICH : {};
    s.asked.push(`${date} ${part}`);
    now += 1000;
    if (s.refuses(part, date)) throw new Error("Google refused.");
    if (type) return types[type].pages;
    if (part === "searchAppearance") return Object.values(types).map((x) => x.total);
    return [figures(dimensions.map((d) => ({ query: "a search", page: PAGE, country: "ind", device: "MOBILE", date })[d]), 1, 10, 5)];
  };
  const standIns = { "server-only": {}, "./db": { ...schema, db: database(tables, s.writes) }, "./integrations/google": { gscQuery }, "./dates": { daysAgo: back }, "./gsc-page-sql": pageSql, "./gsc-store-math": storeMath, "./gsc-sync-math": syncMath, "./keyword-volume-import": {}, "./seo-insights-math": {}, "./seo-safe": {} };
  compiled(s, (id) => standIns[id] ?? packages(id), Clock);
  s.tables = tables;
  s.unread = () => tables.gsc_fact_days.filter((d) => !d.appearance).map((d) => d.date);
  s.rows = (n, clientId = "1") => tables.gsc_appearance.filter((r) => r.clientId === clientId && r.date === back(n)).map((r) => [r.appearance, r.page, r.clicks, r.impressions, r.positionSum]);
  return s;
}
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
