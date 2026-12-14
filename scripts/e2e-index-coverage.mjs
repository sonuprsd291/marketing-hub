/**
 * End-to-end check of the Google page check (URL Inspection) against a real Postgres, with Search Console faked.
 * Covers what the pure tests can't: the run loop, Google's quota answer mid-run, the Hub's own daily cap,
 * failed pages, and that tokens never reach the database or the run notes.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first). Not part of `npm test`, which runs without a database.
 *   npm run test:index-coverage
 * Creates its own test client and removes it, and restores the Google connection it changes.
 */
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, integrations, indexStatus } from "../lib/db/schema.ts";
import { checkIndexCoverage } from "../lib/index-coverage.ts";
import { DAILY_QUOTA } from "../lib/index-coverage-math.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping index coverage end-to-end test."); process.exit(0); }

const HOST = "e2e-coverage.example", SITE = `sc-domain:${HOST}`, SECRET = "leaky-secret-123";
const PAGES = ["/ok-1", "/ok-2", "/not-indexed", "/server-error", "/ok-3", "/ok-4"].map((p) => `https://${HOST}${p}`);

// ─── Fake Search Console URL Inspection; every other host is refused ───
const fake = { calls: [], quotaAfter: null };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return realFetch(input, init);
  if (url.hostname !== "searchconsole.googleapis.com" || !url.pathname.endsWith("/urlInspection/index:inspect")) return json({ error: { message: `blocked in test: ${url.hostname}` } }, 503);
  const body = JSON.parse(init.body);
  fake.calls.push({ url: body.inspectionUrl, site: body.siteUrl, auth: init.headers?.Authorization, href: url.href });
  if (fake.quotaAfter !== null && fake.calls.length > fake.quotaAfter) return json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for quota metric 'URL Inspection requests' and limit 'per day per site'." } }, 429);
  if (body.inspectionUrl.endsWith("/server-error")) return json({ error: { code: 500, message: `Backend error. access_token=${SECRET}` } }, 500);
  if (body.inspectionUrl.endsWith("/not-indexed")) return json({ inspectionResult: { indexStatusResult: { verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed", robotsTxtState: "ALLOWED", indexingState: "INDEXING_ALLOWED", pageFetchState: "SUCCESSFUL", lastCrawlTime: "2026-12-01T10:00:00Z" } } });
  return json({ inspectionResult: { indexStatusResult: { verdict: "PASS", coverageState: "Submitted and indexed", robotsTxtState: "ALLOWED", indexingState: "INDEXING_ALLOWED", pageFetchState: "SUCCESSFUL", googleCanonical: body.inspectionUrl, userCanonical: body.inspectionUrl, lastCrawlTime: "2026-12-10T08:00:00Z" } } });
};

let c, savedGoogle;
const rows = async () => db.select().from(indexStatus).where(eq(indexStatus.clientId, c.id));
const byUrl = async () => new Map((await rows()).map((r) => [r.url, r]));
// Pages listed in the sitemap, never checked by Google, and just fetched by the Hub (so its own page check has nothing due).
const seed = async () => {
  await db.delete(indexStatus).where(eq(indexStatus.clientId, c.id));
  await db.insert(indexStatus).values(PAGES.map((url) => ({ clientId: c.id, url, inSitemap: true, state: "unchecked", crawledAt: new Date() })));
};
const run = () => checkIndexCoverage(c, { engines: ["google"], sync: false, budgetMs: 30_000 });

before(async () => {
  savedGoogle = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  // A valid-looking Google token so each call goes straight to the (fake) API.
  await db.insert(integrations).values({ provider: "google", accessToken: "test-access", refreshToken: "test-refresh", expiresAt: new Date(Date.now() + 3600_000) })
    .onConflictDoUpdate({ target: integrations.provider, set: { accessToken: "test-access", refreshToken: "test-refresh", expiresAt: new Date(Date.now() + 3600_000) } });
  [c] = await db.insert(clients).values({ name: "E2E index coverage client", website: `https://${HOST}`, gscSiteUrl: SITE, active: false }).returning();
});
beforeEach(async () => { fake.calls.length = 0; fake.quotaAfter = null; await seed(); });

after(async () => {
  if (c) await db.delete(clients).where(eq(clients.id, c.id)); // index_status rows go with it
  if (savedGoogle) await db.update(integrations).set(savedGoogle).where(eq(integrations.provider, "google"));
  else await db.delete(integrations).where(eq(integrations.provider, "google"));
  globalThis.fetch = realFetch;
  const { pool } = globalThis; await pool?.end?.();
});

test("every due page is inspected once; indexed, not indexed and failed pages are saved as such", async () => {
  const r = await run();
  assert.equal(fake.calls.length, PAGES.length);
  assert.deepEqual(new Set(fake.calls.map((x) => x.url)), new Set(PAGES));
  assert.ok(fake.calls.every((x) => x.site === SITE && x.auth === "Bearer test-access"));
  assert.ok(fake.calls.every((x) => !x.href.includes("test-access")), "the token goes in a header, never the address");
  assert.equal(r.google.checked, 5); assert.equal(r.google.indexed, 4); assert.equal(r.google.notIndexed, 1); assert.equal(r.google.errors, 1); assert.equal(r.google.stop, "");
  const m = await byUrl();
  assert.equal(m.get(`https://${HOST}/ok-1`).state, "indexed");
  assert.equal(m.get(`https://${HOST}/not-indexed`).state, "not_indexed");
  assert.equal(m.get(`https://${HOST}/not-indexed`).coverage, "Crawled - currently not indexed");
  const failed = m.get(`https://${HOST}/server-error`);
  assert.equal(failed.state, "error");
  assert.doesNotMatch(failed.coverage, new RegExp(SECRET), "tokens are scrubbed from saved errors");
  assert.ok([...m.values()].every((x) => x.checkedAt), "every page has a check time");
});

test("a second run the same day sends nothing: checked pages aren't due again", async () => {
  await run();
  fake.calls.length = 0;
  const r = await run();
  assert.equal(fake.calls.length, 0);
  assert.equal(r.google.checked, 0);
});

test("Google's quota answer stops the run; unchecked pages stay unchecked, not failed", async () => {
  fake.quotaAfter = 2;
  const r = await run();
  assert.match(r.google.stop, /quota/i);
  assert.ok(r.notes.some((n) => /^Google stopped: .*quota/i.test(n)), "the run says why it stopped");
  assert.ok(!r.notes.some((n) => /more pages? to check/.test(n)), "no 'checked automatically' promise after a stop");
  assert.ok(fake.calls.length <= 2 + 4, "at most the requests already in flight (4 at a time) go out after the quota answer");
  const all = await rows();
  assert.ok(!all.some((x) => /quota/i.test(x.coverage)), "no page is marked failed because of the quota");
  assert.ok(all.filter((x) => x.state === "unchecked").length >= PAGES.length - 2, "the rest wait for the next run");
  assert.ok(!r.notes.join(" ").includes(SECRET) && !r.notes.join(" ").includes("test-access"));
});

test("the Hub's own daily cap: no Google calls once a site's inspections for the last 24 hours reach the limit", async () => {
  // Pages checked in the last 24 hours count toward the site's daily limit.
  const done = Array.from({ length: DAILY_QUOTA }, (_, i) => ({ clientId: c.id, url: `https://${HOST}/done-${i}`, inSitemap: true, state: "indexed", checkedAt: new Date(), crawledAt: new Date() }));
  for (let i = 0; i < done.length; i += 500) await db.insert(indexStatus).values(done.slice(i, i + 500));
  const r = await run();
  assert.equal(fake.calls.length, 0);
  assert.equal(r.google.checked, 0);
  assert.ok(r.notes.some((n) => /today's inspection limit for this site is used up/.test(n)));
  assert.equal((await byUrl()).get(`https://${HOST}/ok-1`).state, "unchecked");
});

test("pages outside the Search Console property are skipped with a note, not sent to Google", async () => {
  await db.insert(indexStatus).values({ clientId: c.id, url: "https://other-site.example/page", inSitemap: true, state: "unchecked", crawledAt: new Date() });
  const r = await run();
  assert.ok(!fake.calls.some((x) => x.url.includes("other-site.example")));
  assert.ok(r.notes.some((n) => /1 page is outside the Search Console property/.test(n)));
});
