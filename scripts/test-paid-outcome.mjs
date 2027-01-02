/** The 14-day result of ad work compares Meta and Google Ads as a whole or not at all, and never shows missing data as 0, as “too little data” or as a change. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
import { isEcommerce } from "../lib/client-reporting.ts";
import * as dates from "../lib/dates.ts";
import { emptyTotals, sentFor } from "../lib/metrics.ts";
import * as rules from "../lib/paid-outcome-rules.ts";
import * as math from "../lib/seo-outcome-math.ts";

const { paidResult, paidResultText, toMeasure } = rules;
/** Two weeks of one account: what was spent and what came of it. */
const ads = (spend, leads, purchases = 0) => ({ ...emptyTotals(), spend, leads, purchases, clicks: 200, impressions: 9000 });
const acme = { id: "1", name: "Acme", metaAdAccountId: "1", googleAdsCustomerId: "1" };
/** What the Hub has of each account: { meta: { before, after } }. A side left out sent nothing. */
const sent = (figures, client = {}) => sentFor({ ...acme, ...client }, ["meta", "google_ads"], "after", "before", async (_, source, side) => figures[source]?.[side] ?? emptyTotals());
const result = async (figures, { shop = false, ...client } = {}) => paidResult(await sent(figures, client), shop);
/** The line as people read it. */
const line = async (...args) => { const r = paidResultText(await result(...args)); return `${r.verdict} · ${r.details}`; };
const META = ads(1400, 28), GOOGLE = ads(2800, 14), same = { before: META, after: META };

test("both accounts on both sides: judged together, as before", async () => {
  const better = { meta: { before: META, after: ads(1260, 28) }, google_ads: { before: GOOGLE, after: ads(2240, 14) } };
  assert.equal(await line(better), "Improved · results 42 → 42 · cost per result 100 → 83");
  assert.equal((await result(better)).gap, null);
  assert.equal(await line({ meta: same, google_ads: { before: GOOGLE, after: ads(4900, 14) } }), "Got worse · results 42 → 42 · cost per result 100 → 150");
  assert.equal(await line({ meta: same, google_ads: { before: GOOGLE, after: GOOGLE } }), "No clear change · results 42 → 42 · cost per result 100 → 100");
});
test("an account with data on one side only: no verdict, no sums, and its name", async () => {
  const started = { meta: same, google_ads: { after: GOOGLE } }, stopped = { meta: same, google_ads: { before: GOOGLE } };
  // Meta did not change at all, yet the sums say otherwise.
  const sums = async (figures) => { const s = await sent(figures); return math.judgePaid(s.prev, s.cur); };
  assert.deepEqual([await sums(started), await sums(stopped)], ["worse", "improved"]);
  assert.equal(await line(started), "No verdict · No earlier data for Google Ads");
  assert.equal(await line(stopped), "No verdict · No data for Google Ads in the 14 days after");
  assert.equal(await line(stopped, { googleAdsCustomerId: null }), "No verdict · Google Ads not connected");
  assert.equal(await line({ meta: { after: META }, google_ads: { before: GOOGLE, after: GOOGLE } }), "No verdict · No earlier data for Meta Ads");
  assert.equal((await result(started)).verdict, "no_verdict");
});
test("one account alone is compared with itself; one that never sent anything is not missing", async () => {
  const meta = { before: META, after: ads(1120, 28) };
  for (const client of [{}, { googleAdsCustomerId: null }]) assert.equal(await line({ meta }, client), "Improved · results 28 → 28 · cost per result 50 → 40");
});
test("a side without any ad data: a dash, never a 0 or “too little data”", async () => {
  assert.equal(await line({ meta: { after: META } }), "No verdict · No ad data in the 14 days before · results — → 28 · cost per result — → 50");
  assert.equal(await line({ meta: { before: META }, google_ads: { before: GOOGLE } }), "No verdict · No ad data in the 14 days after · results 42 → — · cost per result 100 → —");
  assert.equal(await line({}), "No verdict · No ad data in the 14 days before or after");
});
test("a real 0 and too little data stay what they are", async () => {
  assert.equal(await line({ meta: { before: ads(700, 0), after: META } }), "Too little data · results 0 → 28 · cost per result — → 50");
  assert.equal(await line({ meta: { before: ads(420, 7), after: ads(420, 14) } }), "Too little data · results 7 → 14 · cost per result 60 → 30");
});
test("a shop is judged on purchases; parts of a result are rounded as on the other screens", async () => {
  assert.equal(await line({ meta: { before: ads(1400, 90, 14), after: ads(1820, 3, 14) } }, { shop: true }), "Got worse · results 14 → 14 · cost per result 100 → 130");
  assert.equal(await line({ google_ads: { before: ads(980, 15.539999999999997), after: ads(980, 15.819999999999993) } }), "No clear change · results 15.5 → 15.8 · cost per result 63 → 62");
});
test("a result saved before this keeps its line until it is measured again", () => {
  const t = (spend, leads) => ({ spend, leads, clicks: 9, impressions: 900, revenue: 0 });
  assert.deepEqual(paidResultText({ before: t(4200, 42), after: t(3500, 42), verdict: "improved" }), { verdict: "Improved", details: "results 42 → 42 · cost per result 100 → 83" });
});

// ─── Measuring ──────────────────────────────────────────
test("measured once, and again only while the missing days can still come in", () => {
  const first = "2026-11-10";
  assert.equal(toMeasure(undefined, first, "2026-12-01"), true);
  assert.equal(toMeasure({}, first, "2026-12-01"), true); // saved before gaps were looked for, however old it is
  assert.equal(toMeasure({ gap: null }, first, "2026-11-01"), false);
  assert.deepEqual(["2026-11-09", "2026-11-10", "2026-11-11"].map((since) => toMeasure({ gap: "No earlier data for Google Ads" }, first, since)), [true, true, false]);
});
const require = createRequire(import.meta.url), file = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const run = (path, known, other) => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(file(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, { exports, require: (id) => { if (id in known) return known[id]; return other(id); }, Date, URL, URLSearchParams, Set, Map, Promise, Error, console });
  return exports;
};
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
/** The daily step with these finished tasks. `figures(client, source, side)`: what the Hub has. Returns what it saved, by task. */
async function measure(tasks, figures, clients = { 1: acme }) {
  const saved = {}, asked = [], rows = tasks.map((t, i) => ({ id: `t${i}`, clientId: "1", type: "channel_task", status: "done", ...t, data: { channel: "paid", doneAt: ago(20), ...t.data } }));
  const read = async (id, source, range) => { const task = rows.find((r) => r.clientId === id), side = range.end < task.data.doneAt.slice(0, 10) ? "before" : "after"; asked.push(id); return figures(id, source, side) ?? emptyTotals(); };
  const db = { select: () => ({ from: () => ({ where: async () => rows }) }), query: { clients: { findFirst: async ({ where }) => clients[where.value] } }, update: () => ({ set: ({ data }) => ({ where: async ({ value }) => { saved[value] = data; } }) }) };
  const { measurePaidOutcomes } = run("lib/paid-outcomes.ts", {
    "server-only": {}, "drizzle-orm": { and: () => ({}), inArray: () => ({}), eq: (_, value) => ({ value }) }, "./db": { db, clients: {}, contentIdeas: {} }, "./data-history": { HISTORY_DAYS: 60 }, "./dates": dates,
    "./metrics": { sentFor: (...args) => sentFor(...args, read) }, "./paid-outcome-rules": rules, "./seo-outcome-math": math, "./client-reporting": { isEcommerce },
  }, (id) => { throw new Error(`Unexpected import ${id}`); });
  const count = await measurePaidOutcomes();
  return { saved, asked, count, rows };
}
const both = (_, source) => (source === "meta" ? META : GOOGLE), noGoogleBefore = (_, source, side) => (source === "meta" ? META : side === "after" ? GOOGLE : undefined), WRONG = { verdict: "worse", before: {}, after: {} };
test("the daily step saves what is missing, and corrects a verdict saved before", async () => {
  const { saved, count } = await measure([{ data: { owner: "A person" } }, { data: { paidOutcome: WRONG } }], noGoogleBefore);
  assert.equal(count, 2);
  for (const t of ["t0", "t1"]) { const o = saved[t].paidOutcome; assert.deepEqual([o.verdict, o.gap, o.before.leads, o.after.leads], ["no_verdict", "No earlier data for Google Ads", 28, 42]); assert.ok(o.measuredAt && o.windows.before.start < o.windows.after.start); }
  assert.equal(saved.t0.owner, "A person");
});
test("a gap stays as it is while the days are missing, and gives way to a verdict once they are there", async () => {
  const gap = { ...WRONG, verdict: "no_verdict", gap: "No earlier data for Google Ads" };
  assert.deepEqual((await measure([{ data: { paidOutcome: gap } }], noGoogleBefore)).saved, {});
  const o = (await measure([{ data: { paidOutcome: gap } }], both)).saved.t0.paidOutcome;
  assert.deepEqual([o.verdict, o.gap], ["no_change", null]);
  // 14 days before work done 46 days ago: the last day on which a sync still loads them all.
  const old = async (days) => (await measure([{ data: { doneAt: ago(days), paidOutcome: gap } }], both)).count;
  assert.deepEqual([await old(44), await old(48)], [1, 0]);
});
test("left alone: a verdict that stands, other work, work done too recently, and a client without an ad account", async () => {
  const stands = { ...WRONG, gap: null }, none = { ...acme, id: "2", metaAdAccountId: null, googleAdsCustomerId: null };
  const { saved, asked } = await measure([{ data: { paidOutcome: stands } }, { data: { channel: "seo" } }, { data: { doneAt: ago(16) } }, { data: { doneAt: undefined } }, { clientId: "2" }, { clientId: "gone" }], both, { 1: acme, 2: none });
  assert.deepEqual([saved, asked], [{}, []]);
});
test("one account connected is enough, and one client's failure does not stop the others", async () => {
  const { saved } = await measure([{ clientId: "1" }, { clientId: "2" }, { clientId: "3" }], (id, source, side) => { if (id === "1") throw new Error("no answer"); return both(id, source, side); },
    { 1: acme, 2: { ...acme, id: "2", metaAdAccountId: null }, 3: { ...acme, id: "3", googleAdsCustomerId: null } });
  assert.deepEqual(Object.keys(saved), ["t1", "t2"]);
});

// ─── The card ───────────────────────────────────────────
/** Stands in for any import the card does not need; empty when put in a text or a list. */
const anything = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? [][Symbol.iterator].bind([]) : key === "then" || typeof key === "symbol" ? undefined : anything), apply: () => anything, construct: () => ({}) });
const words = (n) => (n === null || n === undefined || typeof n === "boolean" ? "" : Array.isArray(n) ? n.map(words).join("") : typeof n === "object" ? words(n.props?.children) : String(n));
const parts = (n) => (Array.isArray(n) ? n.flatMap(parts) : n && typeof n === "object" ? [n, ...parts(n.props?.children)] : []);
/** The tasks page with one task on it. */
async function screen(status, paidOutcome, channel = "paid") {
  const rows = [{ idea: { id: "t", clientId: "1", type: "channel_task", status, title: "A task", brief: "Do it.", keywords: [], createdAt: new Date(), data: { channel, ...(paidOutcome && { paidOutcome }) } }, clientName: "Acme", websiteType: null }];
  const list = { from: () => list, innerJoin: () => list, where: () => list, orderBy: () => ({ limit: async () => rows }), then: (ok) => ok([]) };
  const { ChannelWorkbench } = run("components/channel-workbench.tsx", {
    "@/lib/db": { ...anything, db: { select: () => list }, clients: {}, contentIdeas: {}, siteConnections: {} }, "@/lib/paid-outcome-rules": rules, "@/lib/queries": { findClient: async () => acme, selectedClientId: async () => "1", clientOptions: async () => [], one: (v) => v },
    "@/lib/date-range": { selectedRange: () => ({ current: {}, previous: {} }), rangeQuery: () => [] }, "@/lib/client-services": { servicesOf: () => [] }, "@/lib/settings": { getSetting: async () => null, isConfigured: { ai: async () => true } },
  }, (id) => (/^(\.|@\/|drizzle-orm)/.test(id) ? anything : require(id)));
  return ChannelWorkbench({ channel, mode: "tasks", searchParams: { state: status, step: "2" } });
}
test("finished ad work shows its line; open work and work not measured yet show none", async () => {
  const shown = async (...args) => parts(await screen(...args)).filter((x) => x.type === "p").map(words).filter((t) => t.startsWith("14-day result"));
  assert.deepEqual(await shown("done", await result({ meta: same, google_ads: { after: GOOGLE } })), ["14-day result: No verdict · No earlier data for Google Ads"]);
  assert.deepEqual(await shown("done", await result({ meta: { before: META, after: ads(1120, 28) } })), ["14-day result: Improved · results 28 → 28 · cost per result 50 → 40"]);
  assert.deepEqual([await shown("done"), await shown("approved", await result({ meta: same })), await shown("done", await result({ meta: same }), "seo")], [[], [], []]);
});
test("saving the owner of finished work keeps it finished, and so its result", async () => {
  const buttons = async (status) => parts(await screen(status)).filter((x) => x.props?.name === "status").map((x) => `${words(x)}: ${x.props.value}`);
  assert.deepEqual(await buttons("done"), ["Save task: done", "Reopen: approved"]);
  assert.deepEqual(await buttons("approved"), ["Save task: approved", "Mark complete: done"]);
});
