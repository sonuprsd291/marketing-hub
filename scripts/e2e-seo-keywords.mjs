/**
 * End-to-end check of Step 1 on three made-up clients (a local service business, an online shop, a business that wants
 * distributors) against a real Postgres, with Google Ads faked. Needs DATABASE_URL and AUTH_SECRET. Not part of `npm test`.
 *   npm run test:seo-keywords
 * Creates its own clients and user, removes them, and restores the settings it changes.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mock, reset } from "./fixtures/keyword-data-mock.mjs";
import { eq, inArray } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, settings, integrations, seoKeywordRuns, seoKeywords, users } from "../lib/db/schema.ts";
import { saveKeywordDataConfig } from "../lib/keyword-data-config.ts";
import { KEYWORD_DATA_DEFAULTS } from "../lib/keyword-data-math.ts";
import { MAX_ADD } from "../lib/seo-rank-rules.ts";
import * as sop from "../lib/seo-sop.ts";
import * as M from "../lib/mcp-sop.ts";
import * as R from "../lib/seo-research.ts";
import { acceptEdit } from "../lib/seo-research-edit.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping."); process.exit(0); }
const towns = Array.from({ length: 40 }, (_, n) => `Town ${String.fromCharCode(65 + (n % 26))}${n}`);
const CASES = [
  { name: "E2E local service", profile: { antiOffer: "used laptops\nrental" }, services: [["Laptop repair", "service", ["Pune", "Nashik", "Thane"]], ["Printer repair", "service", ["Pune"]]], blocked: "laptop used repair", rule: "used laptop", local: "laptop repair in nashik" },
  { name: "E2E online shop", profile: { antiOffer: "plastic chairs", competitors: "Zedseat" }, services: [["Office chair", "product", ["India"]], ["Study table", "product", []]], blocked: "chairs plastic office chair", rule: "plastic chair", local: "office chair in india" },
  { name: "E2E wants distributors", profile: { antiOffer: "soap making machine" }, services: [["Herbal soap distributorship", "distributor", towns]], blocked: "machine for making herbal soap", rule: "soap making machine", local: "herbal soap distributorship in town a0" },
];
const saved = {}, owner = { userId: "", email: "e2e-keywords@example.invalid", name: "E2E", role: "admin", scope: "hub:read hub:write" };
const setMode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
const sheet = (id) => db.select().from(seoKeywords).where(eq(seoKeywords.clientId, id));
const TURNS = "E2E queues", names = [...CASES.map((x) => x.name), TURNS];
/** 1,500 ideas for the first service, 30 for the others, unrelated searches with huge volumes, and unsearched ones. The second run shuffles order and volumes. */
let turn = 0;
const ideas = (x) => (seeds) => {
  const hit = x.services.findIndex(([n]) => seeds.some((s) => s.includes(n.toLowerCase().replace(" distributorship", "")))), topic = x.services[Math.max(0, hit)][0].toLowerCase(), many = hit <= 0 ? 1500 : 30;
  const out = [...Array.from({ length: many }, (_, n) => [`${topic} idea${n}q`, 10 + ((n * 37 + turn * 911) % 5000)]), ...Array.from({ length: 20 }, (_, n) => [`celebrity news ${n}q`, 500000]), [`${topic} unsearched`, null], [x.blocked, 6000]];
  return turn ? out.reverse() : out;
};

before(async () => {
  saved.config = await db.query.settings.findFirst({ where: eq(settings.key, "keyword_data_config") });
  saved.mode = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  saved.google = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  const google = { accessToken: "test-access", refreshToken: "test-refresh", expiresAt: new Date(Date.now() + 3600_000) };
  await db.insert(integrations).values({ provider: "google", ...google }).onConflictDoUpdate({ target: integrations.provider, set: google });
  await saveKeywordDataConfig({ ...KEYWORD_DATA_DEFAULTS, plannerCustomerId: "1234567890" });
  await setMode("drafts");
  await db.delete(clients).where(inArray(clients.name, names)); await db.delete(users).where(eq(users.email, owner.email));
  owner.userId = (await db.insert(users).values({ email: owner.email, name: "E2E", passwordHash: "x", role: "admin" }).returning())[0].id;
  mock.pageSize = 1000; mock.unsearched = (k) => !k.includes("idea"); // Google knows nothing about the local phrases
});
after(async () => {
  mock.ideas = mock.pageSize = mock.unsearched = undefined;
  await db.delete(clients).where(inArray(clients.name, names)); await db.delete(users).where(eq(users.email, owner.email));
  if (saved.config) await db.update(settings).set({ value: saved.config.value }).where(eq(settings.key, "keyword_data_config")); else await db.delete(settings).where(eq(settings.key, "keyword_data_config"));
  if (saved.mode) await setMode(saved.mode.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
  if (saved.google) await db.update(integrations).set(saved.google).where(eq(integrations.provider, "google")); else await db.delete(integrations).where(eq(integrations.provider, "google"));
});

for (const x of CASES) test(`${x.name}: Step 1 twice, nothing that qualifies disappears`, async () => {
  const [c] = await db.insert(clients).values({ name: x.name, active: true, businessProfile: x.profile }).returning();
  for (const [name, kind, areas] of x.services) await sop.saveService(c.id, { name, kind, areas: areas.join("\n") });
  mock.ideas = ideas(x); turn = 0; reset();
  const r1 = await sop.findPlannerKeywords(c, null), first = await sheet(c.id), by = new Map(first.map((k) => [k.keyword, k]));
  assert.ok(mock.calls.some((q) => q.body?.pageToken), "reads Google's second page");
  const skipped1 = Object.values(r1.reasons).reduce((a, b) => a + b, 0);
  assert.equal(r1.found, r1.added + r1.already + skipped1, "found = added + already there + skipped");
  assert.ok(r1.reasons.over_limit > 0 && r1.reasons.no_match === 20 && r1.reasons.no_searches >= 1, JSON.stringify(r1.reasons));
  assert.ok(r1.added - r1.excluded <= MAX_ADD); assert.ok(!first.some((k) => k.keyword.includes("celebrity")));
  // The small service keeps all of its keywords next to one with 1,500.
  if (x.services[1]) assert.equal(first.filter((k) => k.keyword.startsWith(x.services[1][0].toLowerCase()) && k.keyword.includes("idea")).length, 30);
  // Every area of every service is there, unsearched, and not excluded.
  for (const [, , areas] of x.services) for (const a of areas) assert.ok(first.some((k) => k.sources.includes("area") && k.keyword.endsWith(` in ${a.toLowerCase()}`)), a);
  assert.ok(first.filter((k) => k.sources.includes("area")).length <= 3 * new Set(x.services.flatMap((s) => s[2])).size + 3);
  assert.equal(by.get(x.local).searches, null);
  // The never-sell rule is named, in any word order.
  assert.equal(by.get(x.blocked).verdict, "exclude"); assert.ok(by.get(x.blocked).note.includes(`“${x.rule}”`), by.get(x.blocked).note);

  turn = 1;
  const r2 = await sop.findPlannerKeywords(c, null), second = new Map((await sheet(c.id)).map((k) => [k.keyword, k]));
  const lost = first.filter((k) => !second.has(k.keyword) || (k.verdict !== "exclude" && second.get(k.keyword).verdict === "exclude"));
  assert.deepEqual(lost.map((k) => k.keyword), [], "no keyword disappears on the second run");
  assert.ok(r2.added > 100 && (r2.reasons.over_limit ?? 0) < r1.reasons.over_limit, "the second run brings the next best, not the same ones again");
  assert.ok(r2.already >= r1.added); assert.equal(r2.found, r2.added + r2.already + Object.values(r2.reasons).reduce((a, b) => a + b, 0));

  // Volume pull and Accept all leave the local phrases alone.
  await sop.refreshKeywordData(c);
  { const { groups, state } = await R.readResearch(c.id), e = acceptEdit(state, groups.filter((g) => g.tab === "exclude")); assert.ok(e); await R.editResearch(c.id, e, "T"); }
  assert.ok((await sheet(c.id)).filter((k) => k.sources.includes("area")).every((k) => k.verdict !== "exclude"), "local phrases are never excluded by the Hub");

  // Undo, then keep one the profile rules out.
  await R.editResearch(c.id, "undo", "T");
  await R.editResearch(c.id, { op: "set", ids: [(await sheet(c.id)).find((k) => k.keyword === x.blocked).id], set: { verdict: "keep" } }, "T"); await sop.applyProfile(c); await sop.findPlannerKeywords(c, null);
  assert.equal((await sheet(c.id)).find((k) => k.keyword === x.blocked).verdict, "keep", "a person's Keep beats the rule, also after a new pull");

  // Skipped list: open it and add from it.
  const out = await sop.skippedKeywords(c.id, { source: "research", reason: "no_match" }); assert.equal(out.length, 20, "weak matches stay out however often it is pulled");
  assert.equal((await sop.addSkipped(c, { keywords: [out[0].keyword] })).added, 1);
  assert.ok(!(await sop.skippedKeywords(c.id, {})).some((k) => k.keyword === out[0].keyword));

  // Connector: the whole sheet, page by page, no repeats.
  const got = []; let offset = 0;
  while (offset !== null) { const p = await M.keywordList(c, { limit: 500, offset }); got.push(...p.keywords.map((k) => k.keyword)); assert.equal(p.total, (await sheet(c.id)).length); offset = p.nextOffset; }
  assert.ok(got.length > 500); assert.equal(new Set(got).size, (await sheet(c.id)).length);
  const local = await M.keywordList(c, { source: "area", contains: x.local }); assert.ok(local.keywords.some((k) => k.keyword === x.local && k.searches === "No search data"));
  const sk = await M.keywordList(c, { list: "skipped", limit: 5 }); assert.equal(sk.keywords.length, 5); assert.ok(sk.keywords.every((k) => k.skippedBecause) && sk.lastRuns.length >= 2);
  assert.equal(mock.calls.filter((q) => q.host === "dataforseo").length, 0, "never the paid source");
});

test("every service and own search takes its turn, most searched first, other cities last; the next pull goes on where this one stopped", async () => {
  const [made] = await db.insert(clients).values({ name: TURNS, active: true, businessProfile: { markets: "Pan India" } }).returning(), id = made.id, c = made;
  const svc = await sop.saveService(id, { name: "Pottery class", kind: "service", areas: "Delhi\nGurugram" }); await sop.saveOwnSeeds(id, "clay workshop");
  const make = (n, text, from) => Array.from({ length: n }, (_, i) => [text(i), from - i]);
  const near = [...make(900, (i) => `pottery class e${i}q`, 9000), ...make(880, (i) => `clay workshop e${i}q`, 1000), ...make(20, (i) => `pottery class gurgaon e${i}q`, 40)], far = make(300, (i) => `pottery class in ${["mumbai", "bihar", "baroda"][i % 3]} e${i}q`, 90000);
  mock.ideas = () => [...far, ...near]; reset();
  const sheetNow = async () => new Set((await sheet(id)).map((k) => k.keyword)), count = (s, text) => [...s].filter((k) => /e\d+q$/.test(k) && k.startsWith(text)).length, isFar = (k) => /in (mumbai|bihar|baroda) e/.test(k);

  const r1 = await sop.findPlannerKeywords(c, null), one = await sheetNow();
  assert.deepEqual([count(one, "pottery class"), count(one, "clay workshop")], [500, 500], "a small topic gets as many turns as a big one"); assert.ok(one.has("pottery class e0q") && one.has("clay workshop e499q") && !one.has("clay workshop e500q"), "most searched first");
  assert.ok(![...one].some(isFar)); assert.deepEqual([r1.reasons.over_limit, r1.reasons.place], [800, 300]);
  const list = await sop.skippedKeywords(id, { source: "research" }); assert.deepEqual([...new Set(list.map((s) => s.reason))], ["over_limit", "place"]);
  for (const reason of ["over_limit", "place"]) { const n = list.filter((s) => s.reason === reason).map((s) => s.searches); assert.deepEqual(n, [...n].sort((a, b) => b - a), reason); }

  // A run saved before other cities had their own reason, and areas that change later: the list follows today's areas.
  const [run] = await db.select().from(seoKeywordRuns).where(eq(seoKeywordRuns.clientId, id)).then((l) => l.filter((x) => x.source === "research"));
  await db.update(seoKeywordRuns).set({ skipped: run.skipped.map((s) => (s.reason === "place" ? { ...s, reason: "over_limit" } : s)) }).where(eq(seoKeywordRuns.clientId, id));
  const place = async () => (await sop.skippedKeywords(id, { reason: "place" })).length; assert.equal(await place(), 300);
  await sop.saveService(id, { name: "Pottery class", areas: "Delhi\nGurugram\nBombay" }, svc); assert.equal(await place(), 200, "Bombay is Mumbai"); await sop.saveService(id, { name: "Pottery class", areas: "Delhi\nGurugram" }, svc);
  // Areas written as a sentence: all of India is served, so no Indian city is another one.
  await sop.saveService(id, { name: "Pottery class", areas: "" }, svc); const markets = async (m) => { await db.update(clients).set({ businessProfile: { markets: m } }).where(eq(clients.id, id)); return place(); };
  assert.equal(await markets("All India delivery; 4 own studios plus 6 partner towns."), 0); assert.equal(await markets("Studios in Delhi and Gurugram, online across India"), 300, "own places named in the sentence still come first"); await markets("Pan India"); await sop.saveService(id, { name: "Pottery class", areas: "Delhi\nGurugram" }, svc);
  const sk = await M.keywordList(c, { list: "skipped", limit: 500, offset: 600 }); assert.deepEqual([...new Set(sk.keywords.map((k) => k.skippedBecause))], ["Next in line", "Names another city or state"]); assert.match(sk.note, /Next in line/);

  // The next pull: what was left near, then the other cities, still by searches. The third one ends it.
  const r2 = await sop.findPlannerKeywords(c, null), two = await sheetNow(); assert.equal(near.every(([k]) => two.has(k)), true); assert.deepEqual([[...two].filter(isFar).length, r2.reasons.over_limit ?? 0, r2.reasons.place], [200, 0, 100]); assert.ok(two.has(far[199][0]) && !two.has(far[200][0]));
  const r3 = await sop.findPlannerKeywords(c, null), three = await sheetNow(); assert.equal(far.every(([k]) => three.has(k)), true); assert.equal(r3.reasons.place ?? 0, 0);
  // “Gurgaon” is the Gurugram the client serves: nothing suggests to exclude it.
  const { groups, state } = await R.readResearch(id), g = groups.find((x) => x.ids.some((i) => state.kws[i].k === "pottery class gurgaon e0q")); assert.notEqual(g.tab, "exclude"); assert.equal(g.area, "gurgaon");
});

test("saving a service through the connector keeps the fields that weren't sent", async () => {
  const name = CASES[0].name, [c] = await db.select().from(clients).where(eq(clients.name, name));
  await M.saveServicesTool(owner, { client: name, services: [{ name: "Laptop repair", segments: ["offices"], problems: ["slow laptop"], alternatives: ["new laptop"], pillar_url: "https://example.invalid/repair" }] });
  await M.saveServicesTool(owner, { client: name, services: [{ name: "Laptop repair", segments: ["schools"] }] });
  const s = (await sop.listServices(c.id)).find((v) => v.name === "Laptop repair");
  assert.deepEqual([s.segments, s.problems, s.alternatives, s.areas, s.pillarUrl, s.kind], [["schools"], ["slow laptop"], ["new laptop"], ["Pune", "Nashik", "Thane"], "https://example.invalid/repair", "service"]);
  await M.saveServicesTool(owner, { client: name, services: [{ name: "Laptop repair", problems: [] }] });
  assert.deepEqual((await sop.listServices(c.id)).find((v) => v.name === "Laptop repair").problems, [], "an empty list clears it");
});

test("typed lists: counts add up and each skipped line says why", async () => {
  const [c] = await db.select().from(clients).where(eq(clients.name, CASES[1].name));
  const r = await sop.importKeywords(c, "manual", "blue office chair\nchair, table, desk\n500 ml\nplastic chairs");
  assert.deepEqual([r.found, r.added, r.excluded, r.reasons], [4, 2, 1, { list: 1, not_search: 1 }]);
  await assert.rejects(sop.addSkipped(c, { reason: "list" }), /Nothing to add/);
});
