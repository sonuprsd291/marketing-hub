/**
 * A client's Merchant Center account or LinkedIn page is changed, against a real Postgres with stand-ins for Google and LinkedIn: the figures of one never
 * show under the other's name, and nothing stored is deleted. Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:linked-accounts
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { ago, down, during, every, pages, shops } from "./fixtures/accounts-mock.mjs";
import { db } from "../lib/db/index.ts";
import { clientIntegrations, clients, integrations, linkedinDaily, merchantDaily, merchantProducts, settings } from "../lib/db/schema.ts";
import { getLink, removeLink, saveLink } from "../lib/client-integrations.ts";
import { pageSettings } from "../lib/client-integrations-rules.ts";
import { syncLinkedin } from "../lib/linkedin.ts";
import { merchantSummary, syncMerchant } from "../lib/merchant.ts";
import { productsToImprove } from "../lib/mcp-growth.ts";
import { linkedinPage, merchantCenter } from "../lib/mcp-tools.ts";
import { NOT_READ, NO_BEFORE } from "../lib/mcp-number-rules.ts";
import { checkGrowth, draftGrowth } from "../lib/product-growth.ts";
import { saveLinkedinConfig } from "../lib/service-config.ts";
import { saveIntegration } from "../lib/settings.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping the linked accounts end-to-end test."); process.exit(0); }

const NAME = "E2E linked accounts", LINKEDIN = eq(settings.key, "linkedin_connection_config"), FAILED = " The latest sync failed.";
let c, savedGoogle, savedLinkedin;
before(async () => {
  savedGoogle = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  savedLinkedin = await db.query.settings.findFirst({ where: LINKEDIN });
  const expires = new Date(Date.now() + 3600000);
  await saveIntegration("google", { accessToken: "t", refreshToken: "r", expiresAt: expires });
  await saveLinkedinConfig({ accessToken: "t", expiresAt: expires.toISOString() });
  await db.delete(clients).where(eq(clients.name, NAME));
  [c] = await db.insert(clients).values({ name: NAME, active: true }).returning();
  Object.assign(shops, {
    1111: { days: every(85, 1, 10), products: [["a", "ELIGIBLE"], ["b", "ELIGIBLE"]] },
    2222: { days: { [ago(3)]: 2, [ago(5)]: 2 }, products: [["x", "PENDING"]] },
    3333: { days: every(400, 1, 10), products: [["a", "ELIGIBLE"]] },
  });
  Object.assign(pages, { 11: { days: every(85, 1, 100), followers: 500 }, 22: { days: { [ago(3)]: 7 }, followers: 20 } });
});
after(async () => {
  await db.delete(settings).where(eq(settings.key, `product_growth:${c.id}`));
  await db.delete(clients).where(eq(clients.name, NAME));
  await db.delete(integrations).where(eq(integrations.provider, "google")); await db.delete(settings).where(LINKEDIN);
  if (savedGoogle) await db.insert(integrations).values(savedGoogle);
  if (savedLinkedin) await db.insert(settings).values(savedLinkedin);
});

const linkShop = (id, name = `Shop ${id}`) => saveLink(c.id, "merchant", { accountId: id, name });
/** As the list of pages saves it. */
const linkPage = async (id, name = `Page ${id}`) => saveLink(c.id, "linkedin", pageSettings({ id, name, vanity: null }, (await getLink(c.id, "linkedin"))?.config));
/** What the connector says for the last 30 days: the account, its clicks in both periods, its products and the note. */
const google = async (days = 30) => { const x = await merchantCenter(c, { days }); return [x.account, x.current?.clicks ?? null, x.previous?.clicks ?? null, x.products, x.dataNote]; };
const linkedin = async () => { const x = await linkedinPage(c, { days: 30 }); return [x.page, x.followers, x.current?.impressions ?? null, x.previous?.impressions ?? null, x.dataNote]; };
const link = async (provider) => { const l = await getLink(c.id, provider); return [!!l.lastSyncAt, l.lastError]; };
/** The Merchant Center link was made, or first read, this many days ago, and last read `read` days ago (null: never). */
const since = (made, read) => db.update(clientIntegrations).set({ createdAt: new Date(Date.now() - made * 86400000), lastSyncAt: read === null ? null : new Date(Date.now() - read * 86400000) }).where(and(eq(clientIntegrations.clientId, c.id), eq(clientIntegrations.provider, "merchant")));
const stored = async (table, mine) => db.$count(table, and(eq(table.clientId, c.id), mine));
const ONE = ["Shop 1111", 300, 300, { Showing: 2 }, undefined], PAGE = ["Page 11", 500, 3000, 3000, undefined];

test("another Merchant Center account counts as never read until its first good read", async () => {
  await linkShop("1111"); await syncMerchant(c);
  assert.deepEqual(await google(), ONE);

  const was = await getLink(c.id, "merchant");
  await linkShop("1111"); await linkShop("1111", "New name");
  assert.deepEqual(await google(), ["New name", ...ONE.slice(1)], "the same account again");
  const now = await getLink(c.id, "merchant");
  assert.deepEqual([now.lastSyncAt, now.createdAt], [was.lastSyncAt, was.createdAt], "the same account again resets nothing");

  down.add("2222"); await linkShop("2222");
  await assert.rejects(syncMerchant(c), /No access/);
  assert.deepEqual(await google(), ["Shop 2222", null, null, null, NOT_READ + FAILED], "not the other account's clicks and products");
  assert.deepEqual((await link("merchant"))[0], false);

  down.clear(); await syncMerchant(c);
  assert.deepEqual(await google(), ["Shop 2222", 4, null, { Pending: 1 }, NO_BEFORE], "its own 4 clicks, on two days");
  assert.deepEqual(await link("merchant"), [true, null]);
});

test("the account before keeps its days and products, and has them again when it is linked again", async () => {
  const one = (t) => stored(t, eq(t.accountId, "1111"));
  assert.deepEqual([await one(merchantDaily), await one(merchantProducts)], [85, 2]);
  await linkShop("1111");
  assert.deepEqual(await google(), ["Shop 1111", 300, 300, null, undefined], "its own clicks are known up to yesterday, its products are not until it is read");
  const NOW = { start: ago(30), end: ago(1) }, { statuses, cur } = await merchantSummary(await getLink(c.id, "merchant"), NOW, { start: ago(60), end: ago(31) });
  assert.deepEqual([statuses, cur.clicks], [{}, 300], "the same on the client's page");
  await syncMerchant(c);
  assert.deepEqual(await google(), ONE);
  assert.equal(await stored(merchantDaily, eq(merchantDaily.accountId, "2222")), 2);
});

test("unlinking one account and linking another is a change too", async () => {
  await removeLink(c.id, "merchant"); down.add("3333"); await linkShop("3333");
  await assert.rejects(syncMerchant(c));
  assert.deepEqual(await google(), ["Shop 3333", null, null, null, NOT_READ + FAILED]);
  down.clear();
});

test("an account saved while another one is being read gets nothing of it", async () => {
  await linkShop("1111"); during.run = () => linkShop("3333");
  await syncMerchant(c);
  assert.deepEqual([await google(), await link("merchant")], [["Shop 3333", null, null, null, NOT_READ], [false, null]], "read for the account before");

  await linkShop("1111"); down.add("1111"); during.run = () => linkShop("3333");
  await assert.rejects(syncMerchant(c)); down.clear();
  assert.deepEqual(await link("merchant"), [false, null], "the error was the account before's");
});

test("days from before the first read are named, not taken for days without a click", async () => {
  await since(40, null); await syncMerchant(c); // every sync since it was linked failed, until this one
  const [, clicks, before, , note] = await google(60);
  assert.deepEqual([clicks, before, note], [600, 300, `Merchant Center figures are read from ${ago(90)} on: earlier days are missing, not 0.`], "10 clicks every day, and 30 of the 60 days before were read");
  assert.equal((await google())[4], undefined, "all of the last 60 days were read");

  // Another account was linked for more than 90 days in between: the days it was linked were read by nobody.
  await db.insert(merchantDaily).values(Object.keys(every(300, 250, 0)).map((date) => ({ clientId: c.id, accountId: "3333", date, clicks: 10, impressions: 200 })));
  const year = (await google(365))[4];
  assert.match(year, new RegExp(`read from ${ago(90)} on: earlier days are missing`));
  await db.insert(merchantDaily).values(Object.keys(every(249, 91, 0)).map((date) => ({ clientId: c.id, accountId: "3333", date, clicks: 10, impressions: 200 })));
  assert.match((await google(365))[4], new RegExp(`read from ${ago(300)} on: earlier days are missing`), "with no day missing since then, the earlier ones count");

  await since(40, 10);
  assert.match((await google())[4], new RegExp(`read up to ${ago(11)}: later days are missing, not 0\\.$`), "the syncs since then failed");
});

test("another LinkedIn page counts as never read until its first good read", async () => {
  await linkPage("11"); await syncLinkedin(c);
  assert.deepEqual(await linkedin(), PAGE);
  down.add("11"); await linkPage("11", "New name"); await assert.rejects(syncLinkedin(c), /No access/); down.clear();
  assert.deepEqual(await linkedin(), ["New name", ...PAGE.slice(1)], "the same page again keeps its followers and figures, also when the sync fails");
  assert.equal((await link("linkedin"))[0], true);

  down.add("22"); await linkPage("22"); await assert.rejects(syncLinkedin(c), /No access/); down.clear();
  assert.deepEqual(await linkedin(), ["Page 22", null, null, null, NOT_READ + FAILED], "not the other page's followers and impressions");
  await syncLinkedin(c);
  assert.deepEqual(await linkedin(), ["Page 22", 20, 7, null, NO_BEFORE]);
  assert.equal(await stored(linkedinDaily, eq(linkedinDaily.orgId, "11")), 85, "the page before keeps its days");

  await linkPage("11"); during.run = () => linkPage("22"); await syncLinkedin(c);
  const now = await getLink(c.id, "linkedin");
  assert.deepEqual([now.config, now.lastSyncAt], [{ orgId: "22", name: "Page 22" }, null], "a page saved while another one is being read stays, without the other's followers");
  during.run = () => removeLink(c.id, "linkedin"); await syncLinkedin(c);
  assert.equal(await getLink(c.id, "linkedin"), null, "a page unlinked while it is being read stays unlinked");
});

test("the product list belongs to the account it was checked for", async () => {
  await linkShop("1111"); await checkGrowth(c);
  const clicks = async () => (await productsToImprove(c)).productsToImprove.map((p) => [p.url.at(-1), p.shopping30d]);
  const READ = [["a", { clicks: 1, impressions: 20 }], ["b", { clicks: 1, impressions: 20 }]];
  assert.deepEqual(await clicks(), READ);
  await linkShop("2222");
  await assert.rejects(clicks(), /have not been checked yet/);
  await assert.rejects(draftGrowth(c, [{ url: "https://shop.invalid/products/a" }], false), /Another Merchant Center account is linked now/);
  await linkShop("1111");
  assert.deepEqual(await clicks(), READ, "linked again: the list is from this account");

  await linkShop("2222"); await db.delete(merchantProducts).where(and(eq(merchantProducts.clientId, c.id), eq(merchantProducts.accountId, "2222")));
  down.add("reports"); await checkGrowth(c); down.clear();
  const g = await productsToImprove(c);
  assert.deepEqual(g.productsToImprove.map((p) => p.shopping30d), [null], "the status was not read: unknown, not 0 views");
  assert.match(g.notes.join(" "), /Product status and Shopping views could not be read/);
});

test("rows stored before the account was kept with them get the linked one only where that link can have read them", async () => {
  const statements = readFileSync(new URL("../drizzle/0078_dashing_blob.sql", import.meta.url), "utf8").split("--> statement-breakpoint"), undo = new Error("undo");
  await assert.rejects(db.transaction(async (tx) => {
    const run = async (q) => (await tx.execute(sql.raw(q))).rows, key = (table, column) => `constraint ${table}_client_id_${column}_pk primary key (client_id, ${column})`;
    // The tables as they were, in a schema of their own. Taken back at the end.
    for (const q of ["create schema e2e_before", "set local search_path to e2e_before",
      "create table client_integrations (client_id int, provider text, config jsonb, last_sync_at timestamptz, last_error text, created_at timestamptz)",
      `create table merchant_daily (client_id int, date date, ${key("merchant_daily", "date")})`, `create table linkedin_daily (client_id int, date date, ${key("linkedin_daily", "date")})`, `create table merchant_products (client_id int, offer_id text, ${key("merchant_products", "offer_id")})`,
      // 1: read every day, linked 30 days ago. 2: the latest sync failed. 3: linked and not read yet. 4: unlinked.
      `insert into client_integrations select n, p, jsonb_build_object('accountId', 'A' || n, 'orgId', 'P' || n, 'url', 'https://crm.invalid'), case when n < 3 then now() end, case when n = 2 then 'No access' end, now() - interval '30 days' from generate_series(1, 3) n, unnest(array['merchant', 'linkedin', 'dbs_suite']) p`,
      ...["merchant_daily", "linkedin_daily"].map((t) => `insert into ${t} select n, (now() at time zone 'UTC')::date - d from generate_series(1, 4) n, unnest(array[1, 120, 121]) d`),
      "insert into merchant_products select n, 'item' from generate_series(1, 4) n",
      ...statements]) await run(q);
    const days = (table, column) => run(`select client_id n, (now() at time zone 'UTC')::date - date ago, ${column} owner from ${table} order by 1, 2`).then((rows) => rows.map((r) => [r.n, r.ago, r.owner]));
    const marked = (id) => [[1, 1, id], [1, 120, id], [1, 121, ""], ...[2, 3, 4].flatMap((n) => [1, 120, 121].map((d) => [n, d, ""]))];
    assert.deepEqual(await days("merchant_daily", "account_id"), marked("A1")); assert.deepEqual(await days("linkedin_daily", "org_id"), marked("P1"));
    assert.deepEqual((await run("select client_id n, account_id owner from merchant_products order by 1")).map((r) => [r.n, r.owner]), [[1, "A1"], [2, ""], [3, ""], [4, ""]]);
    const links = await run("select client_id n, provider p, last_sync_at is not null read, created_at > now() - interval '1 day' anew from client_integrations order by 1, 2");
    assert.deepEqual(links.filter((l) => l.n === 2).map((l) => [l.p, l.read, l.anew]), [["dbs_suite", true, false], ["linkedin", false, true], ["merchant", false, true]], "only a Merchant Center or LinkedIn link whose latest sync failed starts over");
    assert.ok(links.filter((l) => l.n !== 2).every((l) => l.read === (l.n === 1) && !l.anew));
    throw undo;
  }), undo);
});
