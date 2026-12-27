/**
 * Maps ranking grid against a real Postgres, with DataForSEO faked.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:map-grid
 * Creates its own client and restores the settings and spend it changes.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq, like, notExists } from "drizzle-orm";
import { mock, reset, LOGIN, PASSWORD } from "./fixtures/keyword-data-mock.mjs";
import { db } from "../lib/db/index.ts";
import { apiSpend, clients, mapBranches, mapScans, mapSpots, settings } from "../lib/db/schema.ts";
import { saveLink } from "../lib/client-integrations.ts";
import { configOf } from "../lib/gbp-locations-rules.ts";
import { saveKeywordDataConfig } from "../lib/keyword-data-config.ts";
import { KEYWORD_DATA_DEFAULTS, monthKey } from "../lib/keyword-data-math.ts";
import { clientSpendKey, spentThisMonth } from "../lib/keyword-data.ts";
import { collectMapResults, mapGridWeekly, mapReport, postMapChecks, saveMapSetup } from "../lib/map-grid.ts";
import { localMapRanking } from "../lib/mcp-tools.ts";

const NAME = "E2E map grid", month = monthKey(new Date()), saved = {};
const config = (o = {}) => saveKeywordDataConfig({ ...KEYWORD_DATA_DEFAULTS, dataforseoLogin: LOGIN, dataforseoPassword: PASSWORD, dataforseoOn: true, ...o });
const posts = () => mock.calls.filter((x) => x.path.endsWith("/maps/task_post"));
const lives = () => mock.calls.filter((x) => x.path.endsWith("/maps/live/advanced"));
const item = (id, rank, votes, category = "Computer repair service") => ({ type: "maps_search", rank_group: rank, place_id: id, title: `Shop ${id}`, category, rating: { value: 4.7, votes_count: votes }, latitude: 28.7, longitude: 77.05 });
const age = (days) => db.update(mapScans).set({ date: new Date(Date.now() - days * 86400000).toISOString().slice(0, 10) }).where(eq(mapScans.clientId, c.id));
let c;

before(async () => {
  saved.config = await db.query.settings.findFirst({ where: eq(settings.key, "keyword_data_config") });
  saved.spend = await db.query.apiSpend.findFirst({ where: and(eq(apiSpend.provider, "dataforseo"), eq(apiSpend.month, month)) });
  await db.delete(apiSpend).where(and(eq(apiSpend.provider, "dataforseo"), eq(apiSpend.month, month)));
  await db.delete(clients).where(eq(clients.name, NAME));
  [c] = await db.insert(clients).values({ name: NAME, active: false }).returning();
  const place = (id, city, extra) => ({ location: `accounts/1/locations/${id}`, title: "Test Laptop Care", address: `1 Road, ${city}, State`, placeId: `P${id}`, ...extra });
  await saveLink(c.id, "gbp", configOf([place("101", "Delhi", { rating: "5", reviewCount: "4" }), place("102", "Vadodara")]));
  mock.mapPlaces = [item("P101", 1, 4)];
  // The branch leads in the north half and is missing in the south; its other branch shows too.
  mock.mapAnswer = (t) => (Number(t.location_coordinate.split(",")[0]) >= 28.7 ? [item("P101", 1, 4), item("A", 2, 800), item("P102", 3, 80)] : [item("A", 1, 800), item("B", 2, 300)]);
});
after(async () => {
  await db.delete(clients).where(eq(clients.id, c.id));
  await db.delete(apiSpend).where(like(apiSpend.provider, `%${c.id}`));
  await db.delete(apiSpend).where(and(eq(apiSpend.provider, "dataforseo"), eq(apiSpend.month, month)));
  if (saved.spend) await db.insert(apiSpend).values(saved.spend);
  await db.delete(settings).where(eq(settings.key, "keyword_data_config"));
  if (saved.config) await db.insert(settings).values(saved.config);
});

test("nothing is paid for until DataForSEO is on and searches are saved", async () => {
  await saveKeywordDataConfig(KEYWORD_DATA_DEFAULTS);
  await assert.rejects(postMapChecks(c, "101"), /Connect DataForSEO/);
  assert.match((await localMapRanking(c)).note, /Map ranking is off/);
  assert.deepEqual([await mapGridWeekly(c), await collectMapResults()], [[], { saved: 0, errors: [] }]);
  await config();
  await assert.rejects(postMapChecks(c, "101"), /Add at least one search/);
  await assert.rejects(saveMapSetup(c.id, "999", { keywords: ["x y"], reachKm: 5 }), /isn't linked/);
  await assert.rejects(saveMapSetup(c.id, "101", { keywords: Array.from({ length: 11 }, (_, i) => `kw ${i}`), reachKm: 5 }), /Up to 10/);
  assert.equal(mock.calls.length, 0);
});

test("a check finds the branch once, covers 49 spots, records its cost and isn't paid for twice", async () => {
  await saveMapSetup(c.id, "101", { keywords: ["laptop repair"], reachKm: 5 });
  assert.match(await postMapChecks(c, "101"), /^1 search being checked \(\$0\.03\)$/);
  assert.equal(lives().length, 1); assert.equal(posts().length, 1); assert.equal(posts()[0].body.length, 49);
  assert.equal(posts()[0].body[24].location_coordinate, "28.7,77.05,14z");
  assert.equal((await spentThisMonth()).costUsd.toFixed(4), "0.0314"); assert.equal((await spentThisMonth(clientSpendKey(c.id))).costUsd.toFixed(4), "0.0314");
  assert.match(await postMapChecks(c, "101"), /already checked today/);
  assert.equal(posts().length, 1);
  const r = await mapReport(c);
  assert.equal(r.running.got, 0); assert.equal(r.summary.n, 0);
});

test("results are read, the weak side and rivals are named, and own branches aren't rivals", async () => {
  assert.deepEqual(await collectMapResults(), { saved: 49, errors: [] });
  const r = await mapReport(c);
  assert.equal(r.running, null); assert.equal(r.summary.top3, 28); assert.match(r.summary.weakest, /^south/);
  assert.deepEqual(r.rivals.map((x) => [x.id, x.spots]), [["A", 49], ["B", 21]]);
  assert.match(r.gaps[0], /typically have 550, this branch has 4/);
  const before = mock.calls.length;
  assert.deepEqual(await collectMapResults(), { saved: 0, errors: [] });
  assert.equal(mock.calls.length, before, "nothing open = DataForSEO isn't asked");
  const m = await localMapRanking(c, { search: "laptop" });
  assert.equal(m.searches[0].spotsInTop3, 28); assert.equal(m.searches[0].spots.length, 49); assert.equal(m.searches[0].competitors[0].name, "Shop A");
  assert.deepEqual((await localMapRanking(c, { location: "vadodara" })).searches, []);
  await assert.rejects(localMapRanking(c, { location: "Pune" }), /No linked location/);
});

test("weekly checks are off by default, run once a week, and a spot with no results counts as not found", async () => {
  await age(8); reset();
  assert.deepEqual(await mapGridWeekly(c), []); assert.equal(posts().length, 0);
  await saveMapSetup(c.id, "101", { keywords: ["laptop repair"], reachKm: 5, weekly: true });
  assert.deepEqual(await mapGridWeekly(c), []); assert.equal(posts().length, 1); assert.equal(lives().length, 0, "the position is remembered");
  await mapGridWeekly(c); assert.equal(posts().length, 1);
  mock.mapAnswer = () => null;
  assert.equal((await collectMapResults()).saved, 49);
  const r = await mapReport(c);
  assert.equal(r.summary.found, 0); assert.equal(r.previous.top3, 28); assert.equal(r.dates.length, 2);
  assert.equal((await mapReport(c, { date: r.dates[1] })).summary.top3, 28);
});

test("the monthly limit stops checks, and a refused search leaves nothing behind", async () => {
  await saveMapSetup(c.id, "101", { keywords: ["one more", "two more", "three more"], reachKm: 5 });
  const spent = (await spentThisMonth()).costUsd;
  await config({ monthlyCapUsd: Math.ceil((spent + 0.03) * 100) / 100 }); reset();
  assert.match(await postMapChecks(c, "101"), /^1 search being checked .*2 skipped/);
  await assert.rejects(postMapChecks(c, "101"), /monthly DataForSEO limit/);
  await config(); await saveMapSetup(c.id, "101", { keywords: ["refused one"], reachKm: 5 });
  await assert.rejects(postMapChecks(c, "101"), /Invalid Field/);
  assert.equal((await db.select().from(mapScans).where(eq(mapScans.keyword, "refused one"))).length, 0);
});

test("a branch that can't be found asks for its Maps link, and that link then works", async () => {
  mock.mapPlaces = [item("SOMEONE", 1, 5)]; reset();
  await saveMapSetup(c.id, "102", { keywords: ["laptop repair"], reachKm: 2 });
  await assert.rejects(postMapChecks(c, "102"), /paste it under Searches and area/);
  assert.equal(posts().length, 0);
  await saveMapSetup(c.id, "102", { keywords: ["laptop repair"], reachKm: 2, center: { lat: 22.3, lng: 73.2 } });
  assert.match(await postMapChecks(c, "102"), /^1 search/);
  const [b] = await db.select().from(mapBranches).where(and(eq(mapBranches.clientId, c.id), eq(mapBranches.location, "102")));
  assert.equal(b.lat, 22.3); assert.equal(b.weekly, false);
});

test("checks older than six months are dropped with their spots", async () => {
  await db.update(mapScans).set({ date: "2020-01-01" }).where(and(eq(mapScans.clientId, c.id), eq(mapScans.location, "102")));
  await mapGridWeekly(c);
  assert.equal((await db.select().from(mapScans).where(and(eq(mapScans.clientId, c.id), eq(mapScans.location, "102")))).length, 0);
  assert.equal(await db.$count(mapSpots, notExists(db.select().from(mapScans).where(eq(mapScans.id, mapSpots.scanId)))), 0);
});
