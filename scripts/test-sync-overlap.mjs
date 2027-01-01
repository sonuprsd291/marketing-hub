/**
 * Two syncs of one client can overlap: "Sync now" during the daily job. The tables lib/jobs/sync.ts replaces as a whole have no key that would refuse
 * a second set of rows, so each replacement locks the client before it deletes: the second sync waits and then replaces what the first one stored.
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
import * as syncMath from "../lib/gsc-sync-math.ts";

const packages = createRequire(import.meta.url), dialect = new PgDialect(), FILE = "lib/jobs/sync.ts";
const { outputText } = ts.transpileModule(readFileSync(new URL(`../${FILE}`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const compiled = vm.runInThisContext(`(function (exports, require) {${outputText}\n})`, { filename: FILE });

/** The rows a condition means, read from the SQL the code makes: a client or a platform it forgets changes the result. */
function matching(table, where) {
  const { sql, params } = dialect.sqlToQuery(where), columns = Object.entries(getTableColumns(table));
  const checks = sql.replace(/^\(|\)$/g, "").split(" and ").map((part) => { const [, name, n] = part.match(/^"\w+"\."(\w+)" = \$(\d+)$/); return [columns.find(([, column]) => column.name === name)[0], params[n - 1]]; });
  return (row) => checks.every(([key, value]) => row[key] === value);
}
/** Tables as lists of rows. Only a transaction can replace them: `steps` keeps the order of what it does, and one that fails puts the rows back. */
function database(tables, steps, refuses) {
  const note = (verb, table) => { const name = getTableName(table); steps.push(`${verb} ${name}`); return name; };
  const tx = {
    execute: async (query) => { const { sql, params } = dialect.sqlToQuery(query); steps.push([sql, ...params].join(" ")); },
    delete: (table) => ({ where: async (w) => { const name = note("delete", table), gone = matching(table, w); tables[name] = tables[name].filter((r) => !gone(r)); } }),
    insert: (table) => ({ values: async (rows) => { const name = note("insert", table); if (name === refuses) throw new Error("Refused."); tables[name].push(...rows); } }),
  };
  return {
    insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }), // daily figures and settings have a key, so they are updated in place
    selectDistinct: () => ({ from: () => ({ where: async () => [] }) }),
    transaction: async (work) => {
      const before = structuredClone(tables);
      steps.push("begin");
      try { await work(tx); steps.push("commit"); } catch (e) { Object.assign(tables, before); steps.push("rollback"); throw e; }
    },
  };
}

const CLIENT = { id: "1", gscSiteUrl: "sc-domain:acme.test", metaAdAccountId: "act_1", googleAdsCustomerId: "1" };
const FIGURES = { clicks: 3, impressions: 60, ctr: 0.05, position: 4, spend: 9, leads: 1, conversions: 1, revenue: 0, purchases: 0 };
/** The real sync on two clients that were synced before. Google and Meta answer with one search, one page and one campaign, all called "new". */
function hub(refuses) {
  const both = (row) => ["1", "2"].map((clientId) => ({ clientId, ...row }));
  const tables = { keyword_stats: both({ query: "old" }), page_stats: both({ page: "old" }), campaign_stats: ["meta", "google_ads"].flatMap((platform) => both({ platform, name: "old" })) }, s = { steps: [] };
  const standIns = {
    "../db": { ...schema, db: database(tables, s.steps, refuses) }, "../dates": { daysAgo: () => "2026-12-01" }, "../gsc-sync-math": { ...syncMath, monthsToArchive: () => [] }, "../gsc-store": { fillGsc: async () => 0 },
    "../integrations/google": { gscQuery: async () => [{ keys: ["new"], ...FIGURES }], adsMetrics: (m) => m, googleAdsSearch: async (_, query) => (query.includes("campaign.name") ? [{ campaign: { id: 1, name: "new" }, metrics: FIGURES }] : []) },
    "../integrations/meta": { metaDailyInsights: async () => [], metaCampaignInsights: async () => [{ campaignId: "1", name: "new", ...FIGURES }] },
  };
  compiled(s, (id) => standIns[id] ?? (id.startsWith(".") ? {} : packages(id)));
  s.stored = (table) => tables[table].map((r) => [r.clientId, r.platform, r.query ?? r.page ?? r.name].filter(Boolean).join(" ")).sort();
  return s;
}

const SNAPSHOT = ["delete keyword_stats", "delete page_stats", "insert keyword_stats", "insert page_stats"], CAMPAIGNS = ["delete campaign_stats", "insert campaign_stats"];
for (const [sync, replaces] of Object.entries({ syncGsc: SNAPSHOT, syncMeta: CAMPAIGNS, syncGoogleAds: CAMPAIGNS }))
  test(`${sync} locks the client before it deletes, in the transaction that stores the new rows`, async () => {
    for (const id of ["1", "2"]) {
      const s = hub();
      await s[sync]({ ...CLIENT, id });
      assert.deepEqual(s.steps, ["begin", `select pg_advisory_xact_lock(hashtext($1)) sync:${id}`, ...replaces, "commit"], "each client has a lock of its own");
    }
  });

test("only the rows of that client, and of that ad platform, are replaced", async () => {
  const s = hub();
  await s.syncGsc(CLIENT);
  await s.syncMeta(CLIENT);
  assert.deepEqual([s.stored("keyword_stats"), s.stored("page_stats")], [["1 new", "2 old"], ["1 new", "2 old"]]);
  assert.deepEqual(s.stored("campaign_stats"), ["1 google_ads old", "1 meta new", "2 google_ads old", "2 meta old"]);
  await s.syncGoogleAds(CLIENT);
  assert.deepEqual(s.stored("campaign_stats"), ["1 google_ads new", "1 meta new", "2 google_ads old", "2 meta old"]);
});

test("campaigns that can't be stored leave the ones from the last sync", async () => {
  for (const sync of ["syncMeta", "syncGoogleAds"]) {
    const s = hub("campaign_stats"), before = s.stored("campaign_stats");
    await assert.rejects(s[sync](CLIENT), /Refused/);
    assert.deepEqual(s.stored("campaign_stats"), before);
  }
});
