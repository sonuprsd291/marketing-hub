/** The real lib/gsc-store.ts on a fixed day, with stand-ins for the database and for Google. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { getTableColumns, getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import * as schema from "../../lib/db/schema.ts";
import * as pageSql from "../../lib/gsc-page-sql.ts";
import * as storeMath from "../../lib/gsc-store-math.ts";
import * as syncMath from "../../lib/gsc-sync-math.ts";

export const TODAY = "2026-12-14", back = (n) => storeMath.shiftDay(TODAY, -n);
export const CLIENT = { id: "1", gscSiteUrl: "sc-domain:acme.test" }, PAGE = "https://acme.test/a", OTHER = "https://acme.test/b";

const packages = createRequire(import.meta.url), dialect = new PgDialect(), FILE = "lib/gsc-store.ts";
const { outputText } = ts.transpileModule(readFileSync(new URL(`../../${FILE}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const compiled = vm.runInThisContext(`(function (exports, require, Date) {${outputText}\n})`, { filename: FILE });

const keyOf = (table, name) => Object.entries(getTableColumns(table)).find(([, column]) => column.name === name)[0];
/** The rows a condition means, read from the SQL the code makes: a client, a day or a flag it forgets changes the result. */
function matching(table, where) {
  const { sql, params } = dialect.sqlToQuery(where);
  const checks = sql.replace(/^\(|\)$/g, "").split(" and ").map((part) => {
    const [, name, sign, list] = part.match(/^"\w+"\."(\w+)" (=|>=|in) \(?([$\d, ]+)\)?$/), key = keyOf(table, name), values = list.split(", ").map((n) => params[n.slice(1) - 1]);
    return (row) => (sign === ">=" ? row[key] >= values[0] : values.includes(row[key]));
  });
  return (row) => checks.every((ok) => ok(row));
}
/** One selected field of a group of rows: a column, count(*) or count(distinct column). */
function grouped(table, rows, field) {
  if (field.name) return rows[0][keyOf(table, field.name)];
  const [, name] = dialect.sqlToQuery(field).sql.match(/^count\((?:\*|distinct "\w+"\."(\w+)")\)::int$/);
  return name ? new Set(rows.map((r) => r[keyOf(table, name)])).size : rows.length;
}
/** Tables as lists of rows. Only a transaction can write, and `writes` keeps the order. */
function database(tables, writes) {
  const rows = (table) => (tables[getTableName(table)] ??= []);
  const select = (fields) => ({ from: (table) => ({ where: (w) => {
    const found = rows(table).filter(matching(table, w));
    const groupBy = async (column) => Object.values(Object.groupBy(found, (r) => r[keyOf(table, column.name)])).map((g) => Object.fromEntries(Object.entries(fields).map(([as, field]) => [as, grouped(table, g, field)])));
    return Object.assign(Promise.resolve(found), { groupBy });
  } }) });
  const insert = (table) => ({ values: (list) => {
    const add = () => void rows(table).push(...[list].flat());
    const change = ({ set }) => { const had = rows(table).find((r) => r.clientId === list.clientId && r.date === list.date); if (had) Object.assign(had, set); else add(); };
    return { then: (ok) => ok(add()), onConflictDoUpdate: async (o) => change(o) };
  } });
  const tx = {
    insert,
    delete: (table) => ({ where: async (w) => { const gone = matching(table, w); tables[getTableName(table)] = rows(table).filter((r) => !gone(r)); } }),
    update: (table) => ({ set: (values) => ({ where: async (w) => { for (const r of rows(table).filter(matching(table, w))) Object.assign(r, values); } }) }),
  };
  const noted = new Proxy(tx, { get: (_, verb) => (table) => { writes.push(`${verb} ${getTableName(table)}`); return tx[verb](table); } });
  return { select, transaction: (work) => work(noted) };
}

const figures = (keys, clicks, impressions, position) => ({ keys, clicks, impressions, ctr: clicks / impressions, position });
/** What Google says about a day with rich results: a total per type, and its pages. */
const RICH = {
  REVIEW_SNIPPET: { total: figures(["REVIEW_SNIPPET"], 2, 40, 5), pages: [figures([OTHER], 2, 40, 5)] },
  VIDEO: { total: figures(["VIDEO"], 5, 100, 4), pages: [figures([PAGE], 3, 60, 3), figures([`${PAGE}#part`], 1, 20, 6), figures([OTHER], 1, 20, 5)] },
};
export const RICH_ROWS = [["REVIEW_SNIPPET", "", 2, 40, 200], ["REVIEW_SNIPPET", OTHER, 2, 40, 200], ["VIDEO", "", 5, 100, 400], ["VIDEO", PAGE, 4, 80, 300], ["VIDEO", OTHER, 1, 20, 100]];
/** A stored day without searches, as days back from TODAY. */
export const day = (n, appearance, o) => ({ clientId: "1", date: back(n), queryRows: 0, pageRows: 0, appearance, pageTotals: true, ...o });

/**
 * The real store on TODAY. `rich` lists the days with rich results, as days back. Every request to Google takes a second;
 * `refuses` decides which ones fail, and about the searches of a `silent` day Google says nothing at all.
 */
export function store({ days = [], rows = [], rich = [] } = {}) {
  let now = 0;
  class Clock extends Date { static now() { return now; } }
  const tables = { gsc_fact_days: days, gsc_appearance: rows }, withRich = new Set(rich.map(back)), s = { tables, asked: [], writes: [], refuses: () => false, silent: () => false };
  const gscQuery = async (_, { startDate: date, dimensions, dimensionFilterGroups: only }) => {
    const type = only?.[0].filters[0].expression, part = type ?? dimensions.join(), types = withRich.has(date) ? RICH : {};
    s.asked.push(`${date} ${part}`);
    now += 1000;
    if (s.refuses(part, date)) throw new Error("Google refused.");
    if (type) return types[type].pages;
    if (part === "searchAppearance") return Object.values(types).map((x) => x.total);
    return s.silent(date) ? [] : [figures(dimensions.map((d) => ({ query: "a search", page: PAGE, country: "ind", device: "MOBILE", date })[d]), 1, 10, 5)];
  };
  const standIns = { "server-only": {}, "./db": { ...schema, db: database(tables, s.writes) }, "./integrations/google": { gscQuery }, "./dates": { daysAgo: back }, "./gsc-page-sql": pageSql, "./gsc-store-math": storeMath, "./gsc-sync-math": syncMath, "./keyword-volume-import": {}, "./seo-insights-math": {}, "./seo-safe": {} };
  compiled(s, (id) => standIns[id] ?? packages(id), Clock);
  const of = (name, n, clientId) => (tables[name] ?? []).filter((r) => r.clientId === clientId && r.date === back(n));
  s.unread = () => tables.gsc_fact_days.filter((d) => !d.appearance).map((d) => d.date);
  s.rows = (n, clientId = "1") => of("gsc_appearance", n, clientId).map((r) => [r.appearance, r.page, r.clicks, r.impressions, r.positionSum]);
  /** How many rows a day holds: searches, page totals, rich results. */
  s.held = (n, clientId = "1") => ["gsc_facts", "gsc_page_days", "gsc_appearance"].map((name) => of(name, n, clientId).length);
  return s;
}
