/**
 * End-to-end check of the ads key for a Business Suite against a real Postgres. No ad account is touched: the only
 * change approved here is one the Hub refuses before it calls Meta. Needs DATABASE_URL and AUTH_SECRET.
 *   npm run test:suite-ads
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { adChanges, campaignStats, clientIntegrations, clients, crmLeads, metricsDaily, settings } from "../lib/db/schema.ts";
import { daysAgo } from "../lib/dates.ts";
import { markLinkSync, removeLink, saveLink } from "../lib/client-integrations.ts";
import { createSuiteAdsKey, removeSuiteAdsKey } from "../lib/suite-ads.ts";
import { GET } from "../app/api/suite/ads/route.ts";
import { POST } from "../app/api/suite/ads/changes/[id]/route.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping suite ads end-to-end test."); process.exit(0); }

const NAMES = ["E2E suite ads A", "E2E suite ads B", "E2E suite ads C"];
let a, b, c;
const range = `start=${daysAgo(30)}&end=${daysAgo(1)}`;
const read = async (key, q = range) => { const r = await GET(new Request(`http://hub.test/api/suite/ads?${q}`, { headers: { Authorization: `Bearer ${key}` } })); return { status: r.status, body: await r.json() }; };
const decide = async (key, id, body) => { const r = await POST(new Request(`http://hub.test/api/suite/ads/changes/${id}`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }); return { status: r.status, body: await r.json() }; };
const draft = async (c, title) => (await db.insert(adChanges).values({ clientId: c.id, platform: "meta", action: "turn_on", title, target: { adId: "not-a-number" } }).returning())[0];
const status = async (id) => (await db.query.adChanges.findFirst({ where: eq(adChanges.id, id) })).status;
const clean = async () => { const old = await db.select({ id: clients.id }).from(clients).where(inArray(clients.name, NAMES)); for (const c of old) { await db.delete(settings).where(eq(settings.key, `suite_ads_key:${c.id}`)); await db.delete(clients).where(eq(clients.id, c.id)); } };

before(async () => {
  await clean();
  [a, b, c] = await db.insert(clients).values(NAMES.map((name) => ({ name, website: "https://e2e.invalid", services: ["meta_ads"], active: true }))).returning();
  await db.insert(metricsDaily).values([{ clientId: a.id, source: "meta", date: daysAgo(3), spend: 1000, leads: 12 }, { clientId: a.id, source: "meta", date: daysAgo(40), spend: 800 }, { clientId: b.id, source: "meta", date: daysAgo(3), spend: 77777 }]);
  await db.insert(campaignStats).values({ clientId: a.id, platform: "meta", campaignId: "111", name: "Water", spend: 400, leads: 5 });
  await db.insert(clientIntegrations).values({ clientId: a.id, provider: "dbs_suite", config: { url: "https://crm.invalid" } });
  const at = (n) => new Date(`${daysAgo(n)}T12:00:00+05:30`);
  await db.insert(crmLeads).values([
    { clientId: a.id, origin: "dbs_suite", externalId: "1", createdAt: at(3), channel: "meta_ads", campaignId: "111" },
    { clientId: a.id, origin: "dbs_suite", externalId: "2", createdAt: at(20), channel: "whatsapp_ads", campaign: "Water", stageType: "won", value: 5000 },
    { clientId: a.id, origin: "dbs_suite", externalId: "3", createdAt: at(3), channel: "seo" },
  ]);
});
after(clean);

test("reads only the key's own client, with CRM results beside spend", async () => {
  const key = await createSuiteAdsKey(a.id, false), hidden = await draft(b, "Other client's change");
  const { status: s, body } = await read(key);
  assert.equal(s, 200);
  assert.equal(body.client, NAMES[0]);
  assert.deepEqual(body.platforms.map((p) => [p.platform, p.spend, p.prevSpend, p.leads, p.hasData, p.hadData, p.crm]), [["meta", 1000, 800, 12, true, true, { leads: 2, won: 1, wonValue: 5000 }]]);
  assert.deepEqual(body.platforms[0].campaignRange, { start: daysAgo(7), end: daysAgo(1) });
  assert.deepEqual(body.campaigns.map((c) => c.crm.leads), [1], "a lead from before the campaign window is not counted against it");
  assert.deepEqual([body.platforms[0], body.campaigns[0]].map((x) => x.crmDays), Array(2).fill({ read: "some", from: null, to: null }), "its CRM was never read, but it has leads stored");
  assert.ok(!JSON.stringify(body).includes(hidden.id) && !JSON.stringify(body).includes("77777"));
  assert.equal((await read(key, "start=x&end=y")).status, 400);
});

test("a client without a CRM link says so instead of showing zero leads", async () => {
  assert.equal((await read(await createSuiteAdsKey(b.id, false))).body.platforms[0].crm, null);
});

test("whether the CRM was read, for the days asked for and for the campaigns' own days", async () => {
  await db.insert(campaignStats).values({ clientId: c.id, platform: "meta", campaignId: "333", name: "Campaign one", spend: 400, leads: 5 });
  const key = await createSuiteAdsKey(c.id, false), ZERO = { leads: 0, won: 0, wonValue: 0 };
  /** What the answer says about the CRM: beside the platform's leads, and beside the campaign's. */
  const crm = async (from = 30, to = 1) => {
    const { body } = await read(key, `start=${daysAgo(from)}&end=${daysAgo(to)}`);
    assert.doesNotMatch(JSON.stringify(body), /crm\.invalid|dbs_mh_|Sign in/, "the address, the key and the error stay in the Hub");
    return [body.platforms[0], body.campaigns[0]].map(({ crm, crmDays }) => { assert.deepEqual(crm, crmDays && ZERO, "null only when no CRM is linked"); return crmDays && [crmDays.read, crmDays.to]; });
  };
  /** The last good read was this many days ago, and every one since has failed. */
  const stopped = async (n) => { await db.update(clientIntegrations).set({ lastSyncAt: new Date(`${daysAgo(n)}T12:00:00+05:30`) }).where(eq(clientIntegrations.clientId, c.id)); await markLinkSync(c.id, "dbs_suite", "Sign in again."); };
  assert.deepEqual(await crm(), [null, null], "not linked");
  // As saveSuiteLink() leaves it: the link is saved first, and read after that
  await saveLink(c.id, "dbs_suite", { url: "https://crm.invalid" }, JSON.stringify({ token: "dbs_mh_test", inboundKey: null }));
  assert.deepEqual(await crm(), [["none", null], ["none", null]], "not read yet");
  await markLinkSync(c.id, "dbs_suite", "Sign in again.");
  assert.deepEqual(await crm(), [["none", null], ["none", null]], "the first read failed");
  await markLinkSync(c.id, "dbs_suite", null);
  assert.deepEqual((await crm()).map(([days]) => days), ["all", "all"], "read, and there are no leads: a real 0");
  await stopped(4);
  assert.deepEqual(await crm(), [["some", daysAgo(4)], ["some", daysAgo(4)]]);
  await stopped(10);
  assert.deepEqual(await crm(), [["some", daysAgo(10)], ["none", daysAgo(10)]], "the campaigns' 7 days came after the last read");
  assert.deepEqual(await crm(30, 15), [["all", daysAgo(10)], ["none", daysAgo(10)]]);
  await db.update(campaignStats).set({ syncedAt: new Date(`${daysAgo(12)}T12:00:00+05:30`) }).where(eq(campaignStats.clientId, c.id));
  assert.deepEqual(await crm(7, 1), [["none", daysAgo(10)], ["all", daysAgo(10)]], "campaigns synced before the CRM stopped answering");
  await removeLink(c.id, "dbs_suite");
  assert.deepEqual(await crm(), [null, null], "no longer linked");
});

test("a period without ad data is marked, and its figures stay numbers", async () => {
  const key = await createSuiteAdsKey(a.id, false);
  const meta = async (from, to) => { const p = (await read(key, `start=${daysAgo(from)}&end=${daysAgo(to)}`)).body.platforms.find((x) => x.platform === "meta"); return [p.hasData, p.hadData, p.spend, p.prevSpend, p.clicks, p.impressions, p.leads]; };
  // The account sent data 3 and 40 days ago
  assert.deepEqual(await meta(30, 10), [false, true, 0, null, 0, 0, 0], "none now");
  assert.deepEqual(await meta(5, 1), [true, false, 1000, null, 0, 0, 12], "none before");
  assert.deepEqual(await meta(20, 15), [false, false, 0, 0, 0, 0, 0], "in neither: listed for its campaigns");
  // Shown without spend or leads, and no campaigns: a real 0, not an account without data
  await db.insert(metricsDaily).values({ clientId: b.id, source: "google_ads", date: daysAgo(3), impressions: 40 });
  const google = (await read(await createSuiteAdsKey(b.id, false))).body.platforms.find((p) => p.platform === "google_ads");
  assert.deepEqual([google?.hasData, google?.hadData, google?.spend, google?.leads, google?.impressions], [true, false, 0, 0, 40]);
});

test("which ad accounts are connected, with or without data", async () => {
  const key = await createSuiteAdsKey(b.id, false), of = async (accounts) => { await db.update(clients).set(accounts).where(eq(clients.id, b.id)); return (await read(key)).body.connected; };
  assert.deepEqual(await of({ metaAdAccountId: null, googleAdsCustomerId: null }), { google_ads: false, meta: false });
  assert.deepEqual(await of({ metaAdAccountId: "1" }), { google_ads: false, meta: true });
  assert.deepEqual(await of({ metaAdAccountId: null, googleAdsCustomerId: "1" }), { google_ads: true, meta: false });
});

test("wrong, replaced and removed keys and inactive clients are refused", async () => {
  const old = await createSuiteAdsKey(a.id, false), key = await createSuiteAdsKey(a.id, false);
  assert.equal((await read(old)).status, 401);
  assert.equal((await read("nope")).status, 401);
  // B's id with A's secret part
  assert.equal((await read(key.replace(a.id.replaceAll("-", ""), b.id.replaceAll("-", "")))).status, 401);
  await db.update(clients).set({ active: false }).where(eq(clients.id, a.id));
  assert.equal((await read(key)).status, 401);
  await db.update(clients).set({ active: true }).where(eq(clients.id, a.id));
  assert.equal((await read(key)).status, 200);
  await removeSuiteAdsKey(a.id);
  assert.equal((await read(key)).status, 401);
});

test("deciding needs an approving key, the client's own change, and one that still waits", async () => {
  const mine = await draft(a, "Turn on ad"), theirs = await draft(b, "Not yours"), ok = { decision: "reject", by: "Asha" };
  assert.equal((await decide(await createSuiteAdsKey(a.id, false), mine.id, ok)).status, 403);
  assert.equal(await status(mine.id), "draft");
  const key = await createSuiteAdsKey(a.id, true);
  assert.equal((await decide(key, theirs.id, ok)).status, 409);
  assert.equal(await status(theirs.id), "draft");
  assert.equal((await decide(key, mine.id, { decision: "delete", by: "Asha" })).status, 400);
  // The Hub's own checks still run: this one has a bad ad id, so it fails before Meta is called
  const failed = await decide(key, mine.id, { decision: "approve", by: "Asha" });
  assert.equal(failed.body.status, "failed");
  assert.match(failed.body.error, /Unexpected id/);
  assert.equal((await db.query.adChanges.findFirst({ where: eq(adChanges.id, mine.id) })).approvedBy, "Business Suite · Asha");
  assert.deepEqual((await decide(key, mine.id, ok)).body, { status: "rejected", error: null });
  assert.equal((await decide(key, mine.id, ok)).status, 409);
});
