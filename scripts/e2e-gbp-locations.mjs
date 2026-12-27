/**
 * Several Business Profile locations on one client, against a real Postgres with a stand-in for Google.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:gbp-locations
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { PLACES, broken, name } from "./fixtures/gbp-mock.mjs";
import { db } from "../lib/db/index.ts";
import { clients, gbpChecks, gbpDaily, gbpReviews, integrations } from "../lib/db/schema.ts";
import { getLink, saveLink } from "../lib/client-integrations.ts";
import { branchReviewLinks, gbpReviewFlow, gbpSummary, syncGbp } from "../lib/gbp.ts";
import { gbpCheckReport } from "../lib/gbp-check.ts";
import { monthBack } from "../lib/gbp-check-rules.ts";
import { configOf, placesOf } from "../lib/gbp-locations-rules.ts";
import { takenElsewhere } from "../lib/client-auto-link.ts";
import { googleBusiness, localProfileCheck } from "../lib/mcp-tools.ts";
import { saveIntegration } from "../lib/settings.ts";

const NAME = "E2E branches", day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const range = { start: day(11), end: day(2) }, prev = { start: day(21), end: day(12) };
const place = (id) => { const p = PLACES.find((x) => x.id === id); return { location: name(id), title: p.title, address: p.address.join(", ") }; };
let c, savedGoogle;

before(async () => {
  savedGoogle = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  await saveIntegration("google", { accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600000), accountLabel: "e2e@example.com" });
  await db.delete(clients).where(eq(clients.name, NAME));
  [c] = await db.insert(clients).values({ name: NAME, active: true }).returning();
});
after(async () => {
  await db.delete(clients).where(eq(clients.name, NAME));
  await db.delete(integrations).where(eq(integrations.provider, "google"));
  if (savedGoogle) await db.insert(integrations).values(savedGoogle);
});

test("one location works as before", async () => {
  await saveLink(c.id, "gbp", configOf([place("101")]));
  assert.match(await syncGbp(c), /^90 days, 2 reviews \(4\.9★\)$/);
  const s = await gbpSummary(c.id, range, prev);
  assert.equal(s.cur.views, 300); assert.equal(s.cur.days, 10); assert.deepEqual(s.branches, []);
  assert.equal(s.waiting[0].branch, null);
  assert.deepEqual(await branchReviewLinks(c.id), []);
});
test("branches add up, and each is shown", async () => {
  await saveLink(c.id, "gbp", configOf(["101", "102", "103"].map(place)));
  assert.match(await syncGbp(c), /^3 locations, 90 days, 6 reviews \(4\.8★\)$/);
  const s = await gbpSummary(c.id, range, prev);
  assert.equal(s.cur.views, 510); assert.equal(s.cur.calls, 60); assert.equal(s.old.views, 510);
  assert.equal(s.cur.days, 10, "days are counted once, not per branch");
  assert.equal(s.lifetime.n, 400);
  assert.deepEqual(s.branches.map((b) => b.cur.views), [300, 120, 90]);
  assert.equal(s.waiting.length, 3);
  assert.deepEqual(s.waiting.map((w) => w.branch).sort(), ["Test Laptop Care - Head Office · Delhi", "Test Laptop Care · Mumbai", "Test Laptop Care · Vadodara"]);
  assert.equal((await gbpReviewFlow(c.id)).last30, 6);
  assert.equal((await branchReviewLinks(c.id)).length, 3);
  await syncGbp(c);
  assert.equal((await gbpSummary(c.id, range, prev)).cur.views, 510, "syncing twice doesn't double anything");
});
test("a branch that fails doesn't lose the others, and says so", async () => {
  await saveLink(c.id, "gbp", configOf([...["101", "102"].map(place), place("104")]));
  broken.add("104");
  assert.match(await syncGbp(c), /Not fully loaded: Test Laptop Care · Mumbai/);
  const link = await getLink(c.id, "gbp");
  assert.equal(link.lastError, null);
  assert.equal(placesOf(link.config)[2].error, "This profile is suspended.");
  assert.equal((await gbpSummary(c.id, range, prev)).cur.views, 420);
  broken.clear(); await syncGbp(c);
  assert.equal(placesOf((await getLink(c.id, "gbp")).config)[2].error, undefined);
  for (const p of ["101", "102", "104"]) broken.add(p);
  await assert.rejects(syncGbp(c)); assert.ok((await getLink(c.id, "gbp")).lastError);
  broken.clear();
});
test("a removed branch stops counting but its history stays stored", async () => {
  await saveLink(c.id, "gbp", configOf([place("101")])); await syncGbp(c);
  const s = await gbpSummary(c.id, range, prev);
  assert.equal(s.cur.views, 300); assert.equal(s.waiting.length, 1); assert.equal((await gbpReviewFlow(c.id)).last30, 2);
  assert.ok((await db.select().from(gbpDaily).where(and(eq(gbpDaily.clientId, c.id), eq(gbpDaily.location, "102")))).length >= 90);
  assert.equal((await db.select().from(gbpReviews).where(eq(gbpReviews.clientId, c.id))).length, 6);
});
test("auto-link sees every branch as taken, and Claude gets each one", async () => {
  await saveLink(c.id, "gbp", configOf(["101", "102"].map(place))); await syncGbp(c);
  const taken = (await takenElsewhere("00000000-0000-0000-0000-000000000000")).gbp;
  assert.ok(taken.has(name("101")) && taken.has(name("102")));
  const r = await googleBusiness(c, { ...range });
  assert.equal(r.locations.length, 2); assert.equal(r.locations[1].current.views, 120); assert.equal(r.current.views, 420);
});
test("each branch gets a profile check and its searches; a failed read keeps the last good one", async () => {
  await saveLink(c.id, "gbp", configOf(["101", "102"].map(place))); await syncGbp(c);
  const [a, b] = await gbpCheckReport(c);
  assert.deepEqual(a.result.findings.map((f) => f.id), ["more_categories", "website_home", "website_untracked", "description", "services"]);
  assert.deepEqual(b.result.findings.filter((f) => f.severity === "fix").map((f) => f.id), ["category", "phone", "hours"]);
  assert.equal(a.keywords.month, monthBack(new Date(), 2));
  assert.deepEqual(a.keywords.rows.map((r) => [r.keyword, r.people, r.under, r.before?.people ?? null]), [["laptop repair near me", 200, null, 300], ["motherboard repair", null, 15, null]]);
  broken.add("102"); await syncGbp(c); broken.clear();
  const after = (await gbpCheckReport(c))[1];
  assert.equal(after.factsError, "This profile is suspended."); assert.ok(after.result && after.keywords);
  assert.equal((await localProfileCheck(c)).locations[1].profileNotRead, "This profile is suspended.");
});
test("checks past 30 days are dropped, and so are unlinked branches", async () => {
  const old = new Date(Date.now() - 31 * 86400000), stored = () => db.select().from(gbpChecks).where(eq(gbpChecks.clientId, c.id));
  await db.update(gbpChecks).set({ factsAt: old, keywordsAt: old }).where(eq(gbpChecks.clientId, c.id));
  assert.ok((await gbpCheckReport(c)).every((x) => !x.result && !x.keywords));
  broken.add("101"); broken.add("102"); await syncGbp(c).catch(() => undefined); broken.clear();
  assert.ok((await stored()).every((r) => r.facts === null && r.keywords === null));
  await saveLink(c.id, "gbp", configOf([place("101")])); await syncGbp(c);
  assert.deepEqual((await stored()).map((r) => r.location), ["101"]);
});
