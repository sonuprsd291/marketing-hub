/**
 * A client's Merchant Center account or LinkedIn page is changed to another one. Claude and the Hub's screens then show only what the one linked now sent,
 * and it counts as never read until its first good read. A product has its own clicks and views from Google's report. When the report doesn't say whose they
 * are, they are unknown, not 0. Against a real Postgres, with a stand-in for Google and LinkedIn.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:link-source
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";
import { and, eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clientIntegrations, clients, integrations, linkedinDaily, merchantDaily, merchantProducts, settings } from "../lib/db/schema.ts";
import { getLink, removeLink, saveLink } from "../lib/client-integrations.ts";
import { prettyDate } from "../lib/dates.ts";
import { PRODUCT_ACCESS_QUERY } from "../lib/integrations/google-merchant.ts";
import { syncLinkedin } from "../lib/linkedin.ts";
import { productsToImprove } from "../lib/mcp-growth.ts";
import { NOT_READ, NO_BEFORE } from "../lib/mcp-number-rules.ts";
import { linkedinPage, merchantCenter } from "../lib/mcp-tools.ts";
import { syncMerchant } from "../lib/merchant.ts";
import { checkGrowth, loadGrowth } from "../lib/product-growth.ts";
import { productFindings } from "../lib/product-growth-math.ts";
import { saveLinkedinConfig } from "../lib/service-config.ts";
import { saveIntegration } from "../lib/settings.ts";
import { sourceEntries } from "../lib/source-state.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping the end-to-end test of changed links."); process.exit(0); }

const NAME = "E2E changed links", LINKEDIN = "linkedin_connection_config", ago = (n) => new Date(Date.now() - n * 86400000), day = (n) => ago(n).toISOString().slice(0, 10);
const ONE = "1001", TWO = "1002";
/** What each one has: so many clicks on every day since then, and its products or followers. Neither Google nor LinkedIn sends a row for the days before. */
const HAS = { [ONE]: { since: 150, clicks: 10, more: 5 }, [TWO]: { since: 10, clicks: 1, more: 2 } };
/** Whose figures don't come, and "list" when there is nothing to pick from. `meanwhile`: what a person does while figures are being read, before any answer comes. */
const down = new Set(); let meanwhile = null, c, saved;
/** Instead of the products in HAS: the item ids on Google's list, and the clicks in its report by the id written there. Each has a problem and the first is not showing. `quiet`: nobody saw the account's products in the last 30 days. */
let shop = null;

const real = globalThis.fetch, refused = () => Response.json({ error: { message: "No answer." }, message: "No answer." }, { status: 503 });
globalThis.fetch = async (url, init) => {
  const { hostname, href, pathname } = new URL(url), google = hostname === "merchantapi.googleapis.com", query = google ? JSON.parse(init.body ?? "{}").query : decodeURIComponent(href);
  if (!google && hostname !== "api.linkedin.com") throw new Error(`Nothing leaves this machine: ${hostname}`);
  // What there is to pick from in Client setup
  if (/\/(accounts|organizationAcls)$/.test(pathname)) return down.has("list") ? refused() : Response.json({ accounts: [ONE, TWO].map((id) => ({ accountId: id, accountName: `Number ${id}` })), elements: [ONE, TWO].map((id) => ({ organization: `urn:li:organization:${id}` })) });
  if (/\/organizations\/\d+$/.test(pathname)) return Response.json({ localizedName: `Number ${pathname.split("/").pop()}` });
  const id = (google ? /accounts\/(\d+)\// : /organization%3A(\d+)/).exec(href)[1], has = HAS[id];
  // The products themselves: one more than Google has a status for
  const ids = shop?.ids ?? Array.from({ length: has.more + 1 }, (_, i) => `item-${i}`), listed = ids.slice(0, -1);
  if (pathname.endsWith("/products")) return Response.json({ products: ids.map((offerId, i) => ({ offerId, productAttributes: { title: `Item ${i}`, link: `https://shop.example/item-${i}` } })) });
  if (query === PRODUCT_ACCESS_QUERY) return Response.json({});
  await meanwhile?.();
  if (down.has(id)) return refused();
  if (/FROM product_view/.test(query)) return Response.json({ results: listed.map((offerId, i) => ({ productView: { offerId, title: `Item ${i}`, aggregatedReportingContextStatus: shop && !i ? "NOT_ELIGIBLE_OR_DISAPPROVED" : "ELIGIBLE", itemIssues: shop ? [{ type: { code: "a_problem" } }] : [] } })) });
  if (/SELECT offer_id/.test(query)) return Response.json({ results: Object.entries(shop?.report ?? Object.fromEntries(listed.map((x) => [x, has.clicks]))).map(([offerId, clicks]) => ({ productPerformanceView: { ...(offerId && { offerId }), clicks: String(clicks), impressions: String(clicks * 10) } })) });
  if (pathname.includes("networkSizes")) return Response.json({ firstDegreeSize: has.more });
  // Only the days that were asked for, as both of them do
  const [from, to] = google ? /'(\S+)' AND '(\S+)'/.exec(query).slice(1) : /start:(\d+),end:(\d+)/.exec(query).slice(1).map((ms, i) => new Date(Number(ms) - i).toISOString().slice(0, 10));
  const days = Array.from({ length: has.since }, (_, i) => day(i + 1)).filter((d) => d >= from && d <= to && !(shop?.quiet && d >= day(30)));
  return Response.json(google
    ? { results: days.map((d) => { const [year, month, date] = d.split("-").map(Number); return { productPerformanceView: { date: { year, month, day: date }, marketingMethod: "ORGANIC", clicks: String(has.clicks), impressions: String(has.clicks * 10) } }; }) }
    : { elements: days.map((d) => ({ timeRange: { start: Date.parse(d) }, totalShareStatistics: { clickCount: has.clicks, impressionCount: has.clicks * 10 } })) });
};

before(async () => {
  saved = { google: await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") }), linkedin: await db.query.settings.findFirst({ where: eq(settings.key, LINKEDIN) }) };
  await saveIntegration("google", { accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600000), accountLabel: "e2e@example.com" });
  await saveLinkedinConfig({ accessToken: "t", expiresAt: undefined });
  await db.delete(clients).where(eq(clients.name, NAME));
  [c] = await db.insert(clients).values({ name: NAME, active: true }).returning();
});
after(async () => {
  globalThis.fetch = real;
  await db.delete(settings).where(eq(settings.key, `product_growth:${c.id}`));
  await db.delete(clients).where(eq(clients.name, NAME));
  await db.delete(integrations).where(eq(integrations.provider, "google")); if (saved.google) await db.insert(integrations).values(saved.google);
  await db.delete(settings).where(eq(settings.key, LINKEDIN)); if (saved.linkedin) await db.insert(settings).values(saved.linkedin);
});

// ─── The results cards, and saving a link in Client setup ──
const root = fileURLToPath(new URL("..", import.meta.url)), packages = createRequire(import.meta.url), nothing = () => null, inside = ({ children }) => children, element = (type, props) => ({ type, props }), every = (f) => new Proxy({}, { get: () => f }), loaded = {};
const CARDS = "components/lead-results.tsx", ACTIONS = "app/(app)/clients/link-actions/actions.ts", found = (path) => [".ts", ".tsx", "/index.ts"].map((end) => path + end).find((p) => existsSync(join(root, p)));
/** A component as the other screen tests load it, here with the real server modules behind it: they are the ones imported above. Only the sign-in and Next itself are stand-ins. */
const modules = Object.fromEntries(await Promise.all([CARDS, ACTIONS].flatMap((file) => [...readFileSync(join(root, file), "utf8").matchAll(/from "@\/(lib\/[^"]+)"/g)]).map(async ([, name]) => [name, await import(`../${found(name)}`)])));
Object.assign(modules, { "lib/auth": { requirePermission: async () => {} } });
const next = { "next/cache": { revalidatePath: nothing }, "next/navigation": { redirect: (to) => { throw Object.assign(new Error("redirect"), { to }); } } };
function load(file) {
  if (loaded[file]) return loaded[file];
  const source = readFileSync(join(root, file), "utf8"); if (/^["']use client/.test(source)) return (loaded[file] = every(inside));
  const exports = (loaded[file] = {});
  vm.runInThisContext(`(function (exports, require) {${ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText}\n})`, { filename: file })(exports, (id) => {
    if (id === "react/jsx-runtime") return { jsx: element, jsxs: element, Fragment: inside };
    if (id === "lucide-react") return every(nothing); if (next[id]) return next[id];
    if (!/^[@.]\.?\//.test(id)) return packages(id);
    const path = id.startsWith("@/") ? id.slice(2) : join(dirname(file), id);
    return modules[path] ?? load(found(path));
  });
  return exports;
}
async function seen(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (Array.isArray(node)) return (await Promise.all(node.map(seen))).join("");
  if (typeof node !== "object") return String(node);
  return typeof node.type === "function" ? seen(await node.type(node.props)) : ` ${await seen(node.props.children)} `;
}

// ─── Merchant Center and LinkedIn, by the same cases ────
const of = (table) => eq(table.clientId, c.id);
const KINDS = [
  { provider: "merchant", label: "Merchant Center", key: "accountId", table: merchantDaily, column: merchantDaily.accountId, sync: syncMerchant, action: "saveMerchantLink", ask: merchantCenter, more: (x) => x.products && (x.products.Showing ?? 0), clicks: "Shopping clicks" },
  { provider: "linkedin", label: "LinkedIn", key: "orgId", table: linkedinDaily, column: linkedinDaily.orgId, sync: syncLinkedin, action: "saveLinkedinLink", ask: linkedinPage, more: (x) => x.followers, clicks: "Clicks" },
].map((k) => Object.assign(k, {
  choose: (id, o) => saveLink(c.id, k.provider, { [k.key]: id, name: `Number ${id}`, ...o }),
  /** The same in Client setup, where saving also reads it for the first time: what the person is told. */
  pick: async (id) => {
    const fields = new FormData(); fields.set("clientId", c.id); fields.set(k.key, id);
    const { to } = await load(ACTIONS)[k.action](fields).catch((e) => e), said = new URL(to, "http://hub.test").searchParams;
    return said.get("ok") ?? said.get("error");
  },
  link: () => getLink(c.id, k.provider),
  /** The days stored for this account or page. */
  stored: async (id) => (await db.select({ date: k.table.date }).from(k.table).where(and(of(k.table), eq(k.column, id)))).length,
  /** What Claude is told: the clicks of these days and of as many before, the products or followers, and why something is missing. */
  told: async (days = 30) => { const x = await k.ask(c, { start: day(days), end: day(1) }); return [x.current?.clicks ?? null, x.previous?.clicks ?? null, k.more(x), x.dataNote]; },
  /** The card of the same 30 days, without its title. */
  card: async () => {
    const text = (await seen(element(load(CARDS).LeadResults, { client: c, range: { start: day(30), end: day(1) }, prev: { start: day(60), end: day(31) }, parts: [k.provider] }))).replace(/\s+/g, " ").trim();
    return text.replace(/^.*? · \d+ \w+ – \d+ \w+ \d+ /, "");
  },
  /** Linked to the first one and read, with nothing from before. */
  start: async () => {
    down.clear(); meanwhile = shop = null; await removeLink(c.id, k.provider);
    for (const table of [k.table, ...(k.provider === "merchant" ? [merchantProducts] : [])]) await db.delete(table).where(of(table));
    await k.choose(ONE); await k.sync(c);
  },
}));
const FAILED = " The latest sync failed.", CHECK = "Check the connection";

for (const k of KINDS) {
  test(`${k.label}: a first link is not read yet, and then shows its figures`, async () => {
    await k.start(); await removeLink(c.id, k.provider); await db.delete(k.table).where(of(k.table));
    await k.choose(ONE);
    assert.deepEqual(await k.told(), [null, null, null, NOT_READ]);
    assert.equal(await k.card(), `${k.label} has not been read yet, so its figures are missing here. ${CHECK}`);
    down.add(ONE); await assert.rejects(k.sync(c), /No answer/);
    assert.deepEqual(await k.told(), [null, null, null, NOT_READ + FAILED]);
    down.clear(); await k.sync(c);
    assert.deepEqual(await k.told(), [300, 300, 5, undefined]);
    assert.match(await k.card(), RegExp(`^(?:5 followers )?(?:Impressions 3,000 \\S+ )?${k.clicks} 300 [^—]*$`));
  });

  test(`${k.label}: choosing the same one again resets nothing`, async () => {
    await k.start();
    // Linked 200 days ago and last read yesterday
    await db.update(clientIntegrations).set({ createdAt: ago(200), lastSyncAt: ago(1) }).where(and(eq(clientIntegrations.clientId, c.id), eq(clientIntegrations.provider, k.provider)));
    const was = await k.link(), told = await k.told(90);
    await k.choose(ONE);
    assert.deepEqual(await k.link(), was);
    await k.choose(ONE, { name: "New name" });
    assert.deepEqual(await k.link(), { ...was, config: { ...was.config, name: "New name" } }, "under a new name");
    down.add(ONE); await assert.rejects(k.sync(c));
    assert.deepEqual((await k.told(90)).slice(0, 3), told.slice(0, 3), "what was read stays, also when the next read fails");
    assert.deepEqual([(await k.link()).lastSyncAt, (await k.link()).createdAt], [was.lastSyncAt, was.createdAt]);
  });

  test(`${k.label}: another one is not read yet, also while its first read fails, and then shows only its own days`, async () => {
    await k.start();
    assert.deepEqual(await k.told(), [300, 300, 5, undefined]);
    await k.choose(TWO);
    assert.deepEqual(await k.told(), [null, null, null, NOT_READ], "nothing of the old one under the new one's name");
    down.add(TWO); await assert.rejects(k.sync(c), /No answer/);
    assert.deepEqual(await k.told(), [null, null, null, NOT_READ + FAILED]);
    assert.equal(await k.card(), `${k.label} could not be read, so its figures are missing here. ${CHECK}`);
    assert.deepEqual([(await k.link()).lastSyncAt, await k.stored(ONE), await k.stored(TWO)], [null, 90, 0], "the old one's days stay stored");
    const { state } = (await sourceEntries([c.id])).find((x) => x.source === k.provider);
    assert.deepEqual([state.kind, state.alert], ["error", false], "linked today: no alert about days without data");

    down.clear(); await k.sync(c);
    assert.deepEqual(await k.told(), [10, null, 2, NO_BEFORE], "it sent 10 days, and the other 20 don't keep the old one's clicks");
    assert.match(await k.card(), RegExp(`^(?:2 followers )?(?:Impressions 100 )?${k.clicks} 10 [^↑↓±%—]*(?:Engagement|Impressions|$)`));
    await k.sync(c);
    assert.deepEqual([(await k.told())[0], await k.stored(ONE), await k.stored(TWO)], [10, 90, 10], "read again");
  });

  test(`${k.label}: the same when it is picked in Client setup`, async () => {
    await k.start(); down.add(TWO);
    assert.match(await k.pick(TWO), /linked: Number 1002\. first sync failed: .*No answer/);
    assert.deepEqual(await k.told(), [null, null, null, NOT_READ + FAILED]);
    down.clear();
    assert.match(await k.pick(TWO), /linked: Number 1002\. (?:2 products, 10 days|10 days, 2 followers)/);
    const own = [10, null, 2, NO_BEFORE], was = await k.link();
    assert.deepEqual(await k.told(), own);
    down.add(TWO); await k.pick(TWO);
    const { lastError, ...now } = await k.link();
    assert.match(lastError, /No answer/); assert.deepEqual({ ...now, lastError: null }, was, "the same one again, and this read fails");
    assert.deepEqual(await k.told(), own, "these days were all read before it failed");
    down.clear(); down.add("list"); await k.pick(TWO);
    assert.deepEqual([(await k.link()).config.name, await k.told()], ["Number 1002", own], "its name stays when there is no list to pick from");
  });

  test(`${k.label}: one that was linked before has its history back after its first good read, and days nobody read are named`, async () => {
    await k.start();
    // Linked 60 days ago, so read from 150 days ago on
    await db.insert(k.table).values(Array.from({ length: 60 }, (_, i) => ({ clientId: c.id, [k.key]: ONE, date: day(91 + i), clicks: 10, impressions: 100 })));
    await db.update(clientIntegrations).set({ createdAt: ago(60), lastSyncAt: ago(1) }).where(and(eq(clientIntegrations.clientId, c.id), eq(clientIntegrations.provider, k.provider)));
    await k.sync(c);
    const all = [1500, null, 5, `${NO_BEFORE} ${k.label} figures are read from ${day(150)} on: earlier days are missing, not 0.`];
    assert.deepEqual(await k.told(150), all);
    await k.choose(TWO); await k.sync(c); await k.choose(ONE);
    assert.deepEqual([await k.told(150), await k.stored(ONE)], [[null, null, null, NOT_READ], 150], "not read since it was linked again");
    await k.sync(c);
    assert.deepEqual(await k.told(150), all);

    // The same after 110 days with another one: nobody read the 20 days before these 90
    await k.choose(TWO); await db.delete(k.table).where(and(of(k.table), eq(k.column, ONE)));
    await db.insert(k.table).values(Array.from({ length: 40 }, (_, i) => ({ clientId: c.id, [k.key]: ONE, date: day(111 + i), clicks: 10, impressions: 100 })));
    await k.choose(ONE); await k.sync(c);
    assert.deepEqual(await k.told(150), [900, null, 5, `${NO_BEFORE} ${k.label} figures are read from ${day(90)} on: earlier days are missing, not 0.`]);
    assert.equal(await k.stored(ONE), 130, "they stay stored");
    assert.deepEqual((await k.told(60)).slice(0, 2), [600, 300], "30 of the 60 days before were read");
    assert.match((await k.told(60))[3], RegExp(`read from ${day(90)} on`));
  });

  test(`${k.label}: a sync that runs while another one is chosen changes nothing about the new one`, async () => {
    for (const fails of [false, true]) {
      await k.start(); if (fails) down.add(ONE);
      let change; meanwhile = () => (change ??= k.choose(TWO));
      await (fails ? assert.rejects(k.sync(c), /No answer/) : k.sync(c));
      const { config, lastSyncAt, lastError } = await k.link();
      assert.deepEqual([config, lastSyncAt, lastError], [{ [k.key]: TWO, name: `Number ${TWO}` }, null, null], fails ? "the old one's error" : "the old one's figures");
      assert.deepEqual([await k.told(), await k.stored(TWO)], [[null, null, null, NOT_READ], 0]);
      await k.sync(c);
      assert.deepEqual(await k.told(), [10, null, 2, NO_BEFORE]);
    }
  });

  test(`${k.label}: days stored before the Hub kept the source are not shown, and stay stored`, async () => {
    await k.start();
    await db.insert(k.table).values(Array.from({ length: 120 }, (_, i) => ({ clientId: c.id, date: day(i + 1), clicks: 5000, impressions: 50000 })));
    if (k.provider === "merchant") await db.insert(merchantProducts).values([{ clientId: c.id, offerId: "item-0", status: "ELIGIBLE" }, { clientId: c.id, offerId: "old", status: "ELIGIBLE" }]);
    const own = [300, 300, 5, undefined];
    assert.deepEqual(await k.told(), own);
    await k.sync(c);
    assert.deepEqual([await k.told(), await k.stored("")], [own, 120]);
    if (k.provider === "merchant") assert.equal((await db.select().from(merchantProducts).where(and(of(merchantProducts), eq(merchantProducts.accountId, "")))).length, 2);
  });
}

test("products to improve: a check counts for its own account, and status and clicks are unknown until that one was read", async () => {
  const [k] = KINDS, shown = async () => { const x = await productsToImprove(c); return [x.totals.notShowing, Object.fromEntries(x.productsToImprove.map((p) => [p.product, p.shopping30d && p.shopping30d.clicks]).sort())]; };
  await k.start(); await checkGrowth(c);
  assert.deepEqual(await shown(), [0, { "Item 0": 10, "Item 1": 10, "Item 2": 10, "Item 3": 10, "Item 4": 10, "Item 5": 0 }]);
  await k.choose(TWO);
  await assert.rejects(productsToImprove(c), /have not been checked yet/, "nobody checked the new one's products");
  down.add(TWO);
  assert.match((await checkGrowth(c)).notes.join("\n"), /^Product status and Shopping clicks could not be read: .*No answer/m);
  assert.deepEqual(await shown(), [null, { "Item 0": null, "Item 1": null, "Item 2": null }]);
  down.clear(); await checkGrowth(c);
  assert.deepEqual(await shown(), [0, { "Item 0": 1, "Item 1": 1, "Item 2": 0 }], "the old one had 10 clicks for the third");
  await k.choose(ONE);
  await assert.rejects(productsToImprove(c), /have not been checked yet/);
});

// ─── Whose clicks and views: the item ids in Google's report against those on its list ──
const IDS = ["shopify_IN_1_1", "shopify_IN_1_2", "shopify_IN_2_1", "shopify_IN_3_1"], [A, B, C] = IDS, lower = (report) => Object.fromEntries(Object.entries(report).map(([id, clicks]) => [id.toLowerCase(), clicks]));
const LEFT_OUT = " The order leaves them out.", NOT_SAID = "Google's report doesn't say which of these products got clicks: unknown, not 0.";
/**
 * After a product check: each product's clicks in the order of the list, what is stored for them, the ones that would be said to have no views in Shopping,
 * and the problem products with their clicks. Every click comes with ten views. The status and the account's own totals are known each time.
 */
async function check(report, { ids = IDS, quiet = false } = {}) {
  shop = { ids, report, quiet }; await checkGrowth(c);
  const own = (clicks, views) => { assert.equal(views, clicks === null ? null : clicks * 10); return clicks; }, found = { issues: [], impressions: 500, clicks: 50, position: 4, queries: [] };
  const x = await productsToImprove(c), m = await merchantCenter(c, { start: day(30), end: day(1) }), { rows } = await loadGrowth(c.id), stored = await db.select().from(merchantProducts).where(of(merchantProducts));
  assert.deepEqual([x.totals.notShowing, m.products, m.current?.clicks ?? null], [1, { "Not showing": 1, Showing: ids.length - 2 }, quiet ? null : 300]);
  return {
    list: x.productsToImprove.map((p) => [p.product, own(p.shopping30d && p.shopping30d.clicks, p.shopping30d && p.shopping30d.impressions)]), notes: x.notes.filter((n) => /unknown/.test(n)),
    stored: ids.slice(0, -1).map((id) => stored.find((p) => p.offerId === id)).map((p) => own(p.clicks30, p.impressions30)),
    unseen: rows.filter((r) => productFindings(r.offers, found, null).some((f) => /no views in Shopping/.test(f.text))).map((r) => r.name),
    worst: m.worstAffected.map((p) => [p.offerId, p.clicks30d]), why: m.worstAffectedNote,
  };
}
test("products to improve: each product has its own clicks and views, whatever the capitals in Google's report", async () => {
  await KINDS[0].start();
  const report = { [A]: 1, [B]: 20, [C]: 300 }, same = await check(report);
  assert.deepEqual(same, { list: [["Item 0", 1], ["Item 2", 300], ["Item 1", 20], ["Item 3", 0]], notes: [], stored: [1, 20, 300], unseen: ["Item 3"], worst: [[C, 300], [B, 20], [A, 1]], why: undefined });
  assert.deepEqual(await check(lower(report)), same, "in lower case");
  const without = await check(lower({ [A]: 1, [C]: 300, "an-item-since-removed": 20 }));
  assert.deepEqual(without, { list: [["Item 0", 1], ["Item 2", 300], ["Item 1", 0], ["Item 3", 0]], notes: [], stored: [1, 0, 300], unseen: ["Item 1", "Item 3"], worst: [[C, 300], [A, 1], [B, 0]], why: undefined }, "no row while others match: a real 0");
});
test("products to improve: clicks and views are unknown, not 0, when Google's report has some but none for a product on the list", async () => {
  await KINDS[0].start();
  const all = (clicks) => ["Item 0", "Item 1", "Item 2", "Item 3"].map((name) => [name, clicks]);
  for (const [what, report] of Object.entries({ "other ids": { "online:en:IN:1": 20, "online:en:IN:2": 300 }, "rows without an id": { "": 320 }, "no rows, and the account was seen": {} })) {
    const { worst, ...x } = await check(report);
    assert.deepEqual(x, { list: all(null), notes: [`Shopping clicks and views per product are unknown: Google's report and its product list have no item ID in common.${LEFT_OUT}`], stored: [null, null, null], unseen: [], why: NOT_SAID }, what);
    assert.deepEqual(worst.toSorted(), [[A, null], [B, null], [C, null]], what);
  }
  await db.delete(merchantDaily).where(of(merchantDaily));
  const quiet = await check({}, { quiet: true });
  assert.deepEqual([quiet.list, quiet.stored, quiet.notes, quiet.why], [all(0), [0, 0, 0], [], undefined], "nobody saw one in these 30 days");
});
test("products to improve: two products whose ids differ only in capitals never get the same clicks and views", async () => {
  await KINDS[0].start();
  const ids = ["Item-a", "Item-A", C, "shopify_IN_3_1"], own = await check({ "Item-a": 20, "Item-A": 1, [C]: 300 }, { ids }), { worst, ...either } = await check(lower({ "Item-a": 21, [C]: 300 }), { ids });
  assert.deepEqual([own.stored, own.notes, own.why], [[20, 1, 300], [], undefined], "the report has both");
  assert.deepEqual(either, { list: [["Item 2", 300], ["Item 0", null], ["Item 1", null], ["Item 3", 0]], notes: [`Shopping clicks and views are unknown for items whose IDs differ only in capital letters: Google's report doesn't say which one it means.${LEFT_OUT}`], stored: [null, null, 300], unseen: ["Item 3"], why: NOT_SAID }, "one row can be for either of them");
  assert.deepEqual([worst[0], worst.slice(1).toSorted()], [[C, 300], [["Item-A", null], ["Item-a", null]]], "unknown clicks come after known ones");
});

test("the card names the first day that was read", async () => {
  const [k] = KINDS; await k.start();
  await db.update(clientIntegrations).set({ createdAt: new Date(Date.now() + 75 * 86400000) }).where(and(eq(clientIntegrations.clientId, c.id), eq(clientIntegrations.provider, k.provider)));
  assert.match(await k.card(), RegExp(`^Merchant Center is read from ${prettyDate(day(15))} on, so its earlier figures are missing here\\. Shopping clicks 150 0 ads`));
});
