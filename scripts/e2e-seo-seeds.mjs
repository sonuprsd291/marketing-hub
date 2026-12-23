/**
 * End-to-end check of seeds → Keyword Planner → keyword sheet against a real Postgres, with Google Ads faked.
 * Needs DATABASE_URL and AUTH_SECRET. Not part of `npm test`.   npm run test:seo-seeds
 * Creates its own test client and removes it, and restores the settings it changes.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mock, reset, LOGIN, PASSWORD } from "./fixtures/keyword-data-mock.mjs";
import { and, eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, settings, integrations, keywordResearch, keywordVolumes, seoKeywords } from "../lib/db/schema.ts";
import { saveKeywordDataConfig } from "../lib/keyword-data-config.ts";
import { KEYWORD_DATA_DEFAULTS } from "../lib/keyword-data-math.ts";
import * as sop from "../lib/seo-sop.ts";
import * as ai from "../lib/seo-keyword-ai.ts";
import { runResearchAi } from "../lib/seo-research-ai.ts";
import { readResearch } from "../lib/seo-research.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping."); process.exit(0); }
const saved = {}; let c;
const service = (name) => ({ name, segments: "cafes", problems: "", alternatives: "plastic cups", areas: "Delhi", pillarUrl: "" });
const asks = () => mock.calls.filter((x) => x.path.endsWith(":generateKeywordIdeas"));
const sheet = () => db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id));
const config = (x) => saveKeywordDataConfig({ ...KEYWORD_DATA_DEFAULTS, plannerCustomerId: "1234567890", dataforseoLogin: LOGIN, dataforseoPassword: PASSWORD, monthlyCapUsd: 5, ...x });

before(async () => {
  saved.config = await db.query.settings.findFirst({ where: eq(settings.key, "keyword_data_config") });
  saved.google = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  const google = { accessToken: "test-access", refreshToken: "test-refresh", expiresAt: new Date(Date.now() + 3600_000) };
  await db.insert(integrations).values({ provider: "google", ...google }).onConflictDoUpdate({ target: integrations.provider, set: google });
  await config({});
  [c] = await db.insert(clients).values({ name: "E2E seeds client", active: false, businessProfile: { competitors: "RivalCo" } }).returning();
  await sop.saveService(c.id, service("Paper cups")); await sop.saveService(c.id, service("Cup lids"));
});
after(async () => {
  if (c) await db.delete(clients).where(eq(clients.id, c.id));
  if (saved.config) await db.update(settings).set({ value: saved.config.value }).where(eq(settings.key, "keyword_data_config")); else await db.delete(settings).where(eq(settings.key, "keyword_data_config"));
  if (saved.google) await db.update(integrations).set(saved.google).where(eq(integrations.provider, "google")); else await db.delete(integrations).where(eq(integrations.provider, "google"));
});

test("seeds are asked in Keyword Planner and only its answers reach the sheet", async () => {
  await sop.saveOwnSeeds(c.id, "cup distributorship"); reset();
  const r = await sop.findPlannerKeywords(c, null);
  assert.equal(asks().length, 3); assert.ok(asks().every((x) => x.path.includes("1234567890") && x.body.keywordSeed.keywords.length <= 20));
  assert.deepEqual(asks()[0].body.keywordSeed.keywords, ["cup distributorship"]);
  const rows = await sheet(), by = new Map(rows.map((k) => [k.keyword, k]));
  assert.ok(!by.has("paper cups") && !by.has("cup distributorship") && !by.has("paper cups supplier"), "no seed in the sheet");
  const local = rows.filter((k) => k.sources.includes("area")), found = rows.filter((k) => k.sources.includes("research"));
  assert.ok(local.some((k) => k.keyword === "paper cups in delhi") && local.every((k) => k.verdict === "pending"));
  assert.ok(rows.every((k) => k.sources.join() === "research" ? k.volumeKnown : k.sources.join() === "area")); assert.equal(found.length, 9);
  assert.equal(by.get("custom paper cups").searches, 1900); assert.ok(by.get("custom paper cups").serviceId);
  assert.ok(!by.has("paper cups rare phrase"), "no searches, not added");
  assert.equal(by.get("rivalco paper cups").verdict, "exclude", "the client profile still applies");
  assert.equal(r.added, 9); assert.equal(r.found, 12);
  assert.equal((await db.select().from(keywordResearch).where(eq(keywordResearch.clientId, c.id))).length, 1);
  assert.equal((await db.select().from(keywordVolumes).where(eq(keywordVolumes.clientId, c.id))).length, 12);
});

test("a second run adds nothing twice and keeps decisions", async () => {
  await db.update(seoKeywords).set({ verdict: "keep" }).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.keyword, "custom paper cups")));
  assert.equal((await sop.findPlannerKeywords(c, null)).added, 0);
  assert.equal((await sheet()).find((k) => k.keyword === "custom paper cups").verdict, "keep");
});

test("one failing topic doesn't stop the others", async () => {
  await sop.saveOwnSeeds(c.id, "badtopic cups");
  const r = await sop.findPlannerKeywords(c, null);
  assert.equal(r.failed.length, 1); assert.match(r.failed[0], /^Your own seeds:/);
  await sop.saveOwnSeeds(c.id, "");
});

test("never falls back to paid DataForSEO", async () => {
  reset(); await config({ plannerCustomerId: "9999999999" });
  await assert.rejects(sop.findPlannerKeywords(c, null), /Basic or Standard API access/);
  await config({ plannerCustomerId: "" });
  await assert.rejects(sop.findPlannerKeywords(c, null), /isn't set up/);
  assert.equal(mock.calls.filter((x) => x.host === "dataforseo").length, 0);
});

test("the AI check saves suggestions only, once per group, and a failure stops nothing", async () => {
  await db.delete(seoKeywords).where(eq(seoKeywords.clientId, c.id));
  await db.insert(seoKeywords).values([{ keyword: "wax cups", searches: 5000 }, { keyword: "paper cups", searches: 900 }, { keyword: "cups of paper", searches: 20 }, { keyword: "rivalco sale", searches: 100 }].map((k) => ({ clientId: c.id, sources: ["research"], volumeKnown: true, ...k })));
  const asked = [], ask = async (_s, user) => { const list = user.split("Groups:\n")[1].split("\n"); asked.push(...list); return { items: list.map((l, i) => ({ n: i + 1, sure: true, ...(l.includes("wax") ? { verdict: "exclude", reason: "not_sold", why: "wants wax cups" } : { verdict: "keep", why: "wants cups" }) })) }; };
  await assert.rejects(runResearchAi(c.id, "T", { ask: async () => { throw new Error("down"); } }).then((r) => { if (r.error) throw new Error(r.error); }), /down/);
  const r = await runResearchAi(c.id, "T", { ask });
  assert.ok(!asked.some((l) => l.includes("rivalco")), "the client's rules go first; the AI isn't asked"); assert.ok(asked.length >= 1 && r.done === asked.length, asked.join("; "));
  assert.ok((await sheet()).every((k) => k.verdict === "pending"), "no verdict from the AI"); assert.equal((await runResearchAi(c.id, "T", { ask })).done, 0, "not asked again");
  const { groups, state } = await readResearch(c.id), of = (kw) => groups.find((g) => g.ids.some((id) => state.kws[id].k === kw));
  assert.equal(of("wax cups").tab, "exclude"); assert.match(of("wax cups").sug.why, /wants wax cups/); assert.equal(of("paper cups").tab, "keep"); assert.equal(of("cups of paper"), of("paper cups")); assert.equal(of("rivalco sale").sug.r, "competitor");
  await db.update(seoKeywords).set({ verdict: "exclude", excludeReason: "not_sold" }).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.keyword, "wax cups")));
});

test("clearing keeps a copy and can be undone exactly", async () => {
  const before = await sheet(), n = before.length, order = (r) => r.map(({ updatedAt, ...k }) => JSON.stringify(k)).sort();
  assert.equal(await sop.clearSheet(c.id, "excluded", "T"), 1); assert.equal((await sheet()).length, n - 1); assert.equal(await sop.undoClear(c.id), 1);
  assert.equal(await sop.clearSheet(c.id, "all", "T"), n); assert.equal((await sheet()).length, 0);
  await db.insert(seoKeywords).values({ clientId: c.id, keyword: "paper cups", verdict: "hold", sources: ["manual"] });
  assert.equal(await sop.undoClear(c.id), n - 1); assert.equal((await sheet()).find((k) => k.keyword === "paper cups").verdict, "hold", "a newer row wins");
  await db.delete(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.keyword, "paper cups")));
  assert.deepEqual(order(await sheet()), order(before.filter((k) => k.keyword !== "paper cups")));
  await assert.rejects(sop.undoClear(c.id), /Nothing to put back/);
});

test("AI seeds join the team's own; service type and all areas are saved", async () => {
  await sop.saveOwnSeeds(c.id, "cup dealer");
  assert.equal(await ai.suggestSeeds(c, { ask: async () => ({ seeds: ["disposable cup agency", "a, b", 5, "cup dealer"] }) }), 1);
  assert.deepEqual(sop.ownSeedsOf(await sop.workflowRow(c.id)), ["cup dealer", "disposable cup agency"]);
  const areas = Array.from({ length: 45 }, (_, i) => `Area ${i}`), id = await sop.saveService(c.id, { ...service("Water dealership"), kind: "distributor", areas: areas.join("\n") });
  await sop.saveService(c.id, { ...service("Water dealership"), areas: areas.join("\n") }, id);
  const s = (await sop.listServices(c.id)).find((x) => x.id === id); assert.equal(s.areas.length, 45); assert.equal(s.kind, "distributor", "left out = unchanged");
});
