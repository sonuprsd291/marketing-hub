/**
 * End-to-end check of search volumes + live Google positions against a real Postgres, with Google Ads and DataForSEO faked.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first). Not part of `npm test`, which runs without a database.
 *   npm run test:keyword-data
 * The 15-minute job and the pages are checked separately in a browser run (see the PR notes).
 * Creates its own test client and removes it, and restores the keyword data settings and spend it changes.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mock, reset, LOGIN, PASSWORD } from "./fixtures/keyword-data-mock.mjs";
import { eq, and, inArray } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, rankKeywords, keywordVolumes, serpRanks, apiSpend, settings, integrations, keywordStats } from "../lib/db/schema.ts";
import { getKeywordDataConfig, saveKeywordDataConfig } from "../lib/keyword-data-config.ts";
import { refreshVolumes, volumesFor, postSerpChecks, collectSerpResults, keywordDataDaily, livePositions, spentThisMonth, setSerpTracking } from "../lib/keyword-data.ts";
import { KEYWORD_DATA_DEFAULTS, monthKey, estimateCost } from "../lib/keyword-data-math.ts";
import { addKeywords, removeKeyword } from "../lib/rank-tracker.ts";
import { rankings } from "../lib/mcp-tools.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping keyword data end-to-end test."); process.exit(0); }

const month = monthKey(new Date());
const saved = {};
let c;
const ads = () => mock.calls.filter((x) => x.host === "google-ads");
const posts = () => mock.calls.filter((x) => x.path.endsWith("/task_post"));
const reload = async () => (c = await db.query.clients.findFirst({ where: eq(clients.id, c.id) }));
const setSpend = (costUsd) => db.insert(apiSpend).values({ provider: "dataforseo", month, costUsd, calls: 0 }).onConflictDoUpdate({ target: [apiSpend.provider, apiSpend.month], set: { costUsd, calls: 0 } });

before(async () => {
  saved.config = await db.query.settings.findFirst({ where: eq(settings.key, "keyword_data_config") });
  saved.spend = await db.query.apiSpend.findFirst({ where: and(eq(apiSpend.provider, "dataforseo"), eq(apiSpend.month, month)) });
  saved.google = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  // A valid-looking Google token so the Ads call goes straight to the (fake) API.
  await db.insert(integrations).values({ provider: "google", accessToken: "test-access", refreshToken: "test-refresh", expiresAt: new Date(Date.now() + 3600_000) })
    .onConflictDoUpdate({ target: integrations.provider, set: { accessToken: "test-access", refreshToken: "test-refresh", expiresAt: new Date(Date.now() + 3600_000) } });
  await db.delete(apiSpend).where(and(eq(apiSpend.provider, "dataforseo"), eq(apiSpend.month, month)));
  [c] = await db.insert(clients).values({ name: "E2E keyword data client", googleAdsCustomerId: "123-456-7890", active: false }).returning();
});

after(async () => {
  if (c) { await db.delete(clients).where(eq(clients.id, c.id)); await db.delete(settings).where(eq(settings.key, `serp_posted_${c.id}`)); }
  if (saved.config) await db.update(settings).set({ value: saved.config.value }).where(eq(settings.key, "keyword_data_config"));
  else await db.delete(settings).where(eq(settings.key, "keyword_data_config"));
  await db.delete(apiSpend).where(and(eq(apiSpend.provider, "dataforseo"), eq(apiSpend.month, month)));
  if (saved.spend) await db.insert(apiSpend).values(saved.spend);
  if (saved.google) await db.update(integrations).set(saved.google).where(eq(integrations.provider, "google"));
  else await db.delete(integrations).where(eq(integrations.provider, "google"));
  const { pool } = globalThis; await pool?.end?.();
});

test("settings are saved encrypted and read back cleaned", async () => {
  await saveKeywordDataConfig({ ...KEYWORD_DATA_DEFAULTS, dataforseoLogin: LOGIN, dataforseoPassword: PASSWORD, dataforseoOn: true, monthlyCapUsd: 5, depth: 30 });
  const raw = (await db.query.settings.findFirst({ where: eq(settings.key, "keyword_data_config") })).value;
  assert.match(raw, /^v1:/);
  assert.doesNotMatch(raw, new RegExp(`${PASSWORD}|${LOGIN}`));
  const cfg = await getKeywordDataConfig();
  assert.equal(cfg.dataforseoPassword, PASSWORD);
  assert.equal(cfg.monthlyCapUsd, 5);
  assert.equal(cfg.locationCode, 2356);
});

test("search volumes: tracked keywords and Search Console queries are filled in once, then left alone", async () => {
  reset();
  const r = await addKeywords(c, ["water in carton", "glass bottles", "nodata keyword"].map((keyword) => ({ keyword })));
  assert.equal(r.added, 3);
  await db.insert(keywordStats).values({ clientId: c.id, query: "Carton Water Price", clicks: 3, impressions: 120, ctr: 2.5, position: 12 });
  assert.equal(await refreshVolumes(c), "4 search volumes updated from Google Ads");
  assert.equal(ads().length, 1);
  assert.match(ads()[0].path, /customers\/1234567890:generateKeywordHistoricalMetrics$/);
  assert.deepEqual(ads()[0].body.geoTargetConstants, ["geoTargetConstants/2356"]);
  assert.equal(ads()[0].body.language, "languageConstants/1000");
  const v = await volumesFor(c.id, ["water in carton", "carton water price", "nodata keyword"]);
  assert.equal(v.get("water in carton").searches, 1500);
  assert.equal(v.get("water in carton").competition, "medium");
  assert.equal(v.get("water in carton").highBid, 5.5);
  assert.deepEqual(v.get("water in carton").trend, [90, 110]);
  assert.equal(v.get("carton water price").searches, 1800, "Search Console queries are lower-cased first");
  assert.equal(v.get("nodata keyword").searches, null, "no data is saved so it isn't asked again daily");
  assert.equal(await refreshVolumes(c), "search volumes up to date");
  assert.equal(ads().length, 1, "no second Google Ads call when nothing is stale");
});

test("search volumes: agency planner account wins; no account means skipped; Ads errors surface", async () => {
  reset();
  await db.update(keywordVolumes).set({ updatedAt: new Date("2020-01-01") }).where(eq(keywordVolumes.clientId, c.id));
  await saveKeywordDataConfig({ ...(await getKeywordDataConfig()), plannerCustomerId: "1112223333" });
  await refreshVolumes(c);
  assert.match(ads()[0].path, /customers\/1112223333:/);
  await saveKeywordDataConfig({ ...(await getKeywordDataConfig()), plannerCustomerId: "" });
  const saved = await getKeywordDataConfig();
  await saveKeywordDataConfig({ ...saved, dataforseoLogin: "", dataforseoPassword: "" });
  assert.equal(await refreshVolumes({ id: c.id, googleAdsCustomerId: null }), null, "no Ads account and no DataForSEO = no source");
  await saveKeywordDataConfig(saved);
  assert.equal(await refreshVolumes({ id: c.id, googleAdsCustomerId: null }), "search volumes up to date", "DataForSEO counts as a source; nothing stale yet");
});

test("search volumes: when Google refuses Keyword Planner, DataForSEO fills in and the cost counts toward the limit", async () => {
  reset();
  await setSpend(0);
  await db.update(keywordVolumes).set({ updatedAt: new Date("2020-01-01") }).where(eq(keywordVolumes.clientId, c.id));
  const msg = await refreshVolumes({ id: c.id, googleAdsCustomerId: "9999999999" });
  assert.match(msg, /updated from DataForSEO \(Google Ads refused Keyword Planner\)$/);
  assert.equal(ads().length, 1, "Google was asked first");
  const vol = mock.calls.filter((x) => x.path.endsWith("/search_volume/live"));
  assert.equal(vol.length, 1);
  assert.equal(vol[0].body[0].location_code, 2356);
  assert.equal((await volumesFor(c.id, ["water in carton"])).get("water in carton").searches, 150);
  assert.equal((await spentThisMonth()).costUsd, 0.075);
  // Without DataForSEO the refusal is explained in plain words.
  const cfg = await getKeywordDataConfig();
  await saveKeywordDataConfig({ ...cfg, dataforseoLogin: "", dataforseoPassword: "" });
  await db.update(keywordVolumes).set({ updatedAt: new Date("2020-01-01") }).where(eq(keywordVolumes.clientId, c.id));
  await assert.rejects(refreshVolumes({ id: c.id, googleAdsCustomerId: "9999999999" }), /Basic or Standard API access .*Explorer access isn't enough/);
  // No Ads account but DataForSEO connected: goes straight to DataForSEO. Over the limit: refused before any request.
  await saveKeywordDataConfig(cfg);
  reset();
  assert.match(await refreshVolumes({ id: c.id, googleAdsCustomerId: null }), /from DataForSEO$/);
  assert.equal(ads().length, 0);
  await db.update(keywordVolumes).set({ updatedAt: new Date("2020-01-01") }).where(eq(keywordVolumes.clientId, c.id));
  await setSpend(4.99);
  reset();
  await assert.rejects(refreshVolumes({ id: c.id, googleAdsCustomerId: null }), /Monthly DataForSEO limit/);
  assert.equal(mock.calls.length, 0);
  await setSpend(0);
});

test("live checks: off by default, need a website, then queue once a day within the cap", async () => {
  reset();
  await reload();
  assert.equal(c.serpTracking, false, "new clients start with live checks off");
  assert.equal(await postSerpChecks(c), null);
  assert.equal(posts().length, 0);
  await setSerpTracking(c.id, true); await reload();
  await assert.rejects(postSerpChecks(c), /website/);
  await db.update(clients).set({ website: "https://example.com" }).where(eq(clients.id, c.id)); await reload();
  const msg = await postSerpChecks(c);
  assert.match(msg, /^3 live checks requested \(\$0\.0054\)$/);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].body[0].depth, 30);
  const spend = await spentThisMonth();
  assert.equal(Math.round(spend.costUsd * 1e4), Math.round(estimateCost(3, 30) * 1e4));
  assert.equal(spend.calls, 3);
  assert.equal(await postSerpChecks(c), "live positions already requested today");
  assert.equal(posts().length, 1, "a second daily run does not pay twice");
  assert.match(await postSerpChecks(c, { force: true }), /^3 live checks requested/);
  assert.equal(posts().length, 2);
});

test("live checks: results are saved per keyword; misses, removed keywords and other tools' tasks are handled", async () => {
  const gone = await db.query.rankKeywords.findFirst({ where: and(eq(rankKeywords.clientId, c.id), eq(rankKeywords.keyword, "nodata keyword")) });
  await removeKeyword(c.id, gone.id);
  const r = await collectSerpResults();
  assert.deepEqual(r.errors, []);
  assert.equal(r.saved, 4, "2 keywords x 2 requests; the removed keyword's results are dropped");
  assert.equal(mock.pending.size, 0, "every Hub task was read off the queue");
  const kws = await db.select().from(rankKeywords).where(eq(rankKeywords.clientId, c.id));
  const rows = await db.select().from(serpRanks).where(inArray(serpRanks.keywordId, kws.map((k) => k.id)));
  const by = Object.fromEntries(rows.map((x) => [kws.find((k) => k.id === x.keywordId).keyword, x]));
  assert.equal(rows.length, 2, "one row per keyword per day");
  assert.equal(by["water in carton"].position, 4);
  assert.equal(by["water in carton"].url, "https://www.example.com/carton");
  assert.equal(by["glass bottles"].position, null);
  assert.equal(by["glass bottles"].depth, 30);
  const live = await livePositions(kws.map((k) => k.id));
  assert.equal(live.get(kws.find((k) => k.keyword === "water in carton").id).position, 4);
  assert.deepEqual(await collectSerpResults(), { saved: 0, errors: [] }, "nothing left to read");
});

test("monthly cap: nothing is sent once the limit is reached; a partial batch fits under it", async () => {
  reset();
  await setSpend(5);
  await assert.rejects(postSerpChecks(c, { force: true }), /Monthly DataForSEO limit of \$5 reached/);
  assert.equal(posts().length, 0);
  await setSpend(5 - 0.0018 - 0.0001);
  assert.match(await postSerpChecks(c, { force: true }), /^1 live check requested .*1 skipped to stay under the monthly limit/);
  assert.equal(posts()[0].body.length, 1);
  assert.ok((await spentThisMonth()).costUsd <= 5);
});

test("daily job part: an Ads failure doesn't stop live checks, and errors never show the password", async () => {
  reset();
  await setSpend(0);
  await db.delete(settings).where(eq(settings.key, `serp_posted_${c.id}`));
  await db.update(keywordVolumes).set({ updatedAt: new Date("2020-01-01") }).where(eq(keywordVolumes.clientId, c.id));
  await db.update(clients).set({ googleAdsCustomerId: "9999999999" }).where(eq(clients.id, c.id)); await reload();
  // A week later: the keywords' last live check is due again (other keywords are checked on a 7-day cycle).
  const weekAgo = new Date(Date.now() - 8 * 864e5).toISOString().slice(0, 10);
  await db.update(serpRanks).set({ date: weekAgo }).where(inArray(serpRanks.keywordId, (await db.select({ id: rankKeywords.id }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id))).map((k) => k.id)));
  const errors = await keywordDataDaily(c);
  assert.deepEqual(errors, [], "Google refusal falls back to DataForSEO");
  assert.equal(posts().length, 1, "live checks still queued");
  await saveKeywordDataConfig({ ...(await getKeywordDataConfig()), dataforseoPassword: "wrong-secret-xyz" });
  await db.delete(settings).where(eq(settings.key, `serp_posted_${c.id}`));
  await db.update(keywordVolumes).set({ updatedAt: new Date("2020-01-01") }).where(eq(keywordVolumes.clientId, c.id));
  const bad = await keywordDataDaily(c);
  assert.equal(bad.length, 2, "both parts report, neither stops the other");
  assert.ok(bad.some((e) => /^search volume: DataForSEO: You are not authorized/.test(e)));
  assert.ok(bad.some((e) => /^live positions: .*not authorized/i.test(e)));
  assert.ok(bad.every((e) => !e.includes("wrong-secret-xyz")));
  await assert.rejects(collectSerpResults(), (e) => !e.message.includes("wrong-secret-xyz"));
  await saveKeywordDataConfig({ ...(await getKeywordDataConfig()), dataforseoPassword: PASSWORD });
});

test("Claude connector rankings include monthly searches and the live position", async () => {
  await reload();
  const r = await rankings(c);
  const k = r.keywords.find((x) => x.keyword === "water in carton");
  assert.equal(k.monthlySearches, 150, "latest volume (from the DataForSEO fallback test)");
  assert.equal(k.adCompetition, "low");
  assert.equal(k.livePosition, 4);
  assert.ok(k.liveChecked);
  assert.match(r.note, /DataForSEO/);
  assert.equal(JSON.stringify(r).includes(PASSWORD), false);
});

test("turning live checks off stops new requests but keeps history", async () => {
  reset();
  await setSerpTracking(c.id, false); await reload();
  assert.equal(await postSerpChecks(c, { force: true }), null);
  assert.equal(posts().length, 0);
  const kws = await db.select().from(rankKeywords).where(eq(rankKeywords.clientId, c.id));
  assert.ok((await db.select().from(serpRanks).where(inArray(serpRanks.keywordId, kws.map((k) => k.id)))).length > 0);
});
