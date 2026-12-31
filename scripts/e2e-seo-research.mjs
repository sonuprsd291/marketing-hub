/**
 * End-to-end check of the one-screen keyword research (edits, locks, history, AI, connector) on a made-up client against a real
 * Postgres. No network. Needs DATABASE_URL and AUTH_SECRET. Not part of `npm test`.   npm run test:seo-research
 * Creates its own client and user, removes them, and restores the settings it changes.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, settings, seoKeywords, seoPages, seoServices, users } from "../lib/db/schema.ts";
import * as sop from "../lib/seo-sop.ts";
import * as R from "../lib/seo-research.ts";
import { runResearchAi, testResearchAi } from "../lib/seo-research-ai.ts";
import * as K from "../lib/mcp-research.ts";
import * as M from "../lib/mcp-sop.ts";
import { editSchema } from "../lib/seo-research-schema.ts";
import { excludeEdit } from "../lib/seo-research-edit.ts";
import { excludeFor, needOf } from "../lib/seo-research-rules.ts";
import { placesIn } from "../lib/area-rules.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping."); process.exit(0); }
const NAME = "E2E research client", LONG = "E2E paragraph client", who = { userId: "", email: "e2e-research@example.invalid", name: "E2E", role: "admin", scope: "hub:read hub:write" }, editor = { ...who, role: "editor", email: "e2e-research-ed@example.invalid" };
let c, svc, savedMode;
const row = async (k) => (await db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.keyword, k))))[0];
const ids = async (...ks) => Promise.all(ks.map(async (k) => (await row(k)).id));
const groupOf = async (k) => { const d = await R.readResearch(c.id); return { d, g: d.groups.find((g) => g.ids.some((id) => d.state.kws[id].k === k)) }; };
const edit = (e, by = "Asha", o = { clients: true }) => R.editResearch(c.id, e, by, o);
/** The list without times and revision counts, to compare exactly. */
const shot = async () => { const { state } = await R.readResearch(c.id), sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x); return JSON.stringify(sorted(state)); };
const mode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });

before(async () => {
  savedMode = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  for (const n of [NAME, LONG]) await db.delete(clients).where(eq(clients.name, n)); for (const u of [who, editor]) await db.delete(users).where(eq(users.email, u.email));
  await mode("drafts");
  for (const u of [who, editor]) u.userId = (await db.insert(users).values({ email: u.email, name: "E2E", passwordHash: "x", role: u.role }).returning())[0].id;
  [c] = await db.insert(clients).values({ name: NAME, active: true, businessProfile: { competitors: "Zedlite", markets: "Pune, Nashik", keyFacts: "Since 1990" } }).returning();
  svc = await sop.saveService(c.id, { name: "Desk lamps", kind: "product", areas: "Pune\nNashik" });
  const kw = (keyword, searches, x = {}) => ({ clientId: c.id, keyword, searches, volumeKnown: searches !== null, sources: ["research"], intent: "transactional", serviceId: svc, ...x });
  await db.insert(seoKeywords).values([kw("desk lamp", 900), kw("desk lamps", 300), kw("lamp desk", 40), kw("zedlite desk lamp", 200), kw("lamp oil", 500, { serviceId: null }), kw("wax lamp shade", 100, { serviceId: null }), kw("wax lamp", 700, { serviceId: null }), kw("desk lamps in pune", null, { sources: ["area"], area: "pune" })]);
});
after(async () => {
  if (c) await db.delete(clients).where(eq(clients.id, c.id)); await db.delete(clients).where(eq(clients.name, LONG)); for (const u of [who, editor]) await db.delete(users).where(eq(users.email, u.email));
  if (savedMode) await mode(savedMode.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
});

test("groups, tabs and the no-volume rule", async () => {
  const { d, g } = await groupOf("desk lamp");
  assert.deepEqual(g.ids.map((id) => d.state.kws[id].k).sort(), ["desk lamp", "desk lamps", "lamp desk"]); assert.equal(g.searches >= 900, true); assert.equal((await groupOf("zedlite desk lamp")).g.tab, "exclude"); assert.equal((await groupOf("zedlite desk lamp")).g.sug.r, "competitor");
  assert.equal((await groupOf("desk lamps in pune")).g.tab, "nodata"); assert.equal(d.groups.filter((x) => x.tab === "exclude").some((x) => x.ids.some((id) => d.state.kws[id].k.includes("pune"))), false);
});

test("edits lock, undo and redo are exact, and going back takes back only what came later", async () => {
  const start = await shot(), group = await ids("desk lamp", "desk lamps", "lamp desk");
  const one = await edit({ op: "set", ids: group, set: { verdict: "keep" } }); assert.equal((await row("desk lamp")).verdict, "keep"); assert.deepEqual((await row("desk lamp")).locked, ["verdict"]); assert.equal((await row("desk lamp")).editedBy, "Asha");
  const kept = await shot(); assert.ok(one.undo);
  await edit({ op: "set", ids: await ids("lamp desk"), set: { verdict: "exclude", reason: "different_meaning" }, own: true });
  assert.equal((await row("desk lamp")).verdict, "keep", "the rest of the group stays"); assert.equal((await groupOf("lamp desk")).g.verdict, "mixed");
  await edit({ op: "set", ids: group, set: { area: "Pune", priority: "high" } }); assert.equal((await row("desk lamps")).area, "pune");
  const last = await shot();
  await edit("undo"); await edit("undo"); assert.equal(await shot(), kept); await edit("redo"); await edit("redo"); assert.equal(await shot(), last);
  await edit({ backTo: (await R.researchHistory(c.id)).at(-1).n }); assert.equal(await shot(), kept);
  await edit("undo"); assert.equal(await shot(), last, "going back can itself be undone");
  await edit({ backTo: 1 }); await edit("undo"); await edit({ backTo: 1 });
  const h = await R.researchHistory(c.id); assert.ok(h.every((x) => x.by === "Asha" && x.label && x.at)); assert.notEqual(start, kept);
});

test("a rule changes suggestions, never a person's verdict; numbers stay Google's", async () => {
  await edit({ op: "set", ids: await ids("wax lamp shade"), set: { verdict: "keep" } });
  await edit({ op: "rule", word: "wax", reason: "not_sold", on: true });
  assert.equal((await groupOf("wax lamp")).g.tab, "exclude"); assert.equal((await row("wax lamp shade")).verdict, "keep"); assert.equal((await row("wax lamp")).searches, 700);
  assert.equal((await R.readResearch(c.id)).state.kws[(await row("wax lamp")).id].v, "pending", "only suggested");
  await edit("undo"); assert.notEqual((await groupOf("wax lamp")).g.sug.r, "not_sold");
  await assert.rejects(edit({ op: "profile", set: { antiOffer: "wax" } }, "Ed", { clients: false }), /owner or admin/);
  await edit({ op: "profile", set: { antiOffer: "wax" } }); const p = (await db.select().from(clients).where(eq(clients.id, c.id)))[0].businessProfile; assert.deepEqual([p.antiOffer, p.keyFacts], ["wax", "Since 1990"], "other fields stay");
  await edit("undo"); assert.ok(!(await db.select().from(clients).where(eq(clients.id, c.id)))[0].businessProfile.antiOffer);
});

test("a new pull keeps verdicts, edits and removals", async () => {
  await edit({ op: "remove", ids: await ids("lamp oil") }); assert.equal(await row("lamp oil"), undefined);
  const before = await row("desk lamp"), r = await sop.upsertKeywords((await db.select().from(clients).where(eq(clients.id, c.id)))[0], [{ keyword: "lamp oil", source: "research" }, { keyword: "desk lamp", source: "gsc" }]).catch((e) => e);
  assert.ok(!(r instanceof Error), String(r)); assert.equal(await row("lamp oil"), undefined, "a removed keyword doesn't come back by itself");
  const now = await row("desk lamp"); assert.deepEqual([now.verdict, now.locked, now.area, now.serviceId], [before.verdict, before.locked, before.area, before.serviceId]);
  const { state } = await R.readResearch(c.id); await edit({ op: "restore", ids: Object.keys(state.removed) }); assert.equal((await row("lamp oil")).searches, 500, "restored with its numbers");
});

test("a change that touches the page map asks first", async () => {
  const [page] = await db.insert(seoPages).values({ clientId: c.id, primaryKeyword: "desk lamp", title: "Desk lamps" }).returning();
  await db.update(seoKeywords).set({ pageId: page.id, role: "primary" }).where(eq(seoKeywords.id, (await row("desk lamp")).id));
  const e = { op: "set", ids: await ids("desk lamp"), set: { verdict: "exclude", reason: "other" } };
  await assert.rejects(edit(e), (x) => x.name === "PagesError" || /page/i.test(x.message)); assert.equal((await row("desk lamp")).verdict, "keep", "nothing changed");
  const a = await K.researchEditTool(who, { client: NAME, action: "set", keywords: ["desk lamp"], set: { verdict: "hold" }, confirm: true }); assert.equal(a.changed, false); assert.equal(a.pagesAffected[0].page, "Desk Lamp");
  await edit({ ...e, pages: "leave" }); assert.equal((await row("desk lamp")).pageId, page.id); await edit("undo");
  await edit({ ...e, pages: "update" }); assert.equal((await row("desk lamp")).pageId, null); await edit("undo"); assert.equal((await row("desk lamp")).pageId, page.id);
});

test("the connector has the same locks: a person's edit needs a yes", async () => {
  let r = await K.researchEditTool(who, { client: NAME, action: "set", groups: ["wax lamp shade"], set: { verdict: "hold" } }); assert.equal(r.changed, false); assert.ok(r.editedByPerson.includes("wax lamp shade"));
  r = await K.setKeywordVerdict(who, { client: NAME, items: [{ keyword: "wax lamp shade", verdict: "hold" }] }); assert.equal(r.saved, 0); assert.equal((await row("wax lamp shade")).verdict, "keep");
  r = await K.setKeywordVerdict(who, { client: NAME, items: [{ keyword: "lamp oil", verdict: "exclude", reason: "not_sold", google_shows: "product" }, { keyword: "nope", verdict: "keep" }] }); assert.deepEqual([r.saved, r.notInSheet], [1, ["nope"]]);
  assert.match((await row("lamp oil")).editedBy, /\(Claude\)$/);
  r = await K.researchEditTool(who, { client: NAME, action: "undo" }); assert.match(r.done, /^Undid/); assert.equal((await row("lamp oil")).verdict === "exclude" && !(await row("lamp oil")).note?.startsWith("Hub"), false);
  r = await K.researchEditTool(who, { client: NAME, action: "undo" }); assert.equal(r.changed, false, "a person's step isn't undone without a yes");
  r = await K.researchEditTool(who, { client: NAME, action: "always_exclude", word: "oil", reason: "not_sold" }); assert.equal(r.changed, false); assert.ok(r.keywords.some((x) => x.startsWith("lamp oil")));
  await K.researchEditTool(who, { client: NAME, action: "add", keywords: ["reading lamp", "lamp for reading"] }); assert.ok(await row("reading lamp"));
  await K.researchEditTool(who, { client: NAME, action: "merge", groups: ["reading lamp", "lamp oil"], to: "reading lamp" }).then((x) => assert.ok(x.done, JSON.stringify(x)));
  assert.equal((await groupOf("lamp oil")).g.key, (await groupOf("reading lamp")).g.key); await K.researchEditTool(who, { client: NAME, action: "split", keywords: ["lamp oil"], name: "Oil", confirm: true }); assert.equal((await groupOf("lamp oil")).g.name, "Oil");
  await assert.rejects(K.researchEditTool(editor, { client: NAME, action: "profile", profile: { antiOffer: "x" }, confirm: true }), /./);
  const out = await K.researchTool(c, { spreadsheet: true }); r = await K.researchEditTool(who, { client: NAME, action: "import", spreadsheet: out.spreadsheet }); assert.equal(r.wouldChange, 0, JSON.stringify(r)); 
  const list = await K.researchTool(c, { history: true }); assert.ok(list.groups.length && list.history.length); assert.ok(list.groups.some((g) => g.searches === "No search data"));
  const review = await M.keywordReview(c, {}); assert.ok(review);
});

test("bulk exclude through the connector keeps what a person kept, and every place counts the same", async () => {
  await K.researchEditTool(who, { client: NAME, action: "add", keywords: ["brass hook", "brass hooks", "hook brass"] });
  await edit({ op: "set", ids: await ids("brass hooks"), set: { verdict: "keep" }, own: true });
  const { g } = await groupOf("brass hook"); assert.equal(g.ids.length, 3);
  let r = await K.researchEditTool(who, { client: NAME, action: "set", groups: [g.key], set: { verdict: "exclude", reason: "not_sold" } }); assert.match(r.done, /2 undecided keywords, 1 kept stays/);
  assert.deepEqual(await Promise.all(["brass hook", "brass hooks", "hook brass"].map(async (k) => (await row(k)).verdict)), ["exclude", "keep", "exclude"]); await edit("undo");
  r = await K.setKeywordVerdict(who, { client: NAME, items: [{ keyword: "brass hook", verdict: "exclude", reason: "not_sold" }] }); assert.deepEqual([r.saved, r.alreadyDecidedStayed], [1, 1]); assert.equal((await row("brass hooks")).verdict, "keep"); await edit("undo");
  await db.update(seoKeywords).set({ verdict: "exclude", excludeReason: "no_volume", note: "Auto: no search volume and no Search Console impressions." }).where(eq(seoKeywords.id, (await row("hook brass")).id));
  const screen = await R.researchSummary(c.id), a = (await K.researchTool(c, {})).keywords, b = (await M.keywordReview(c, {})).keywords, facts = await sop.sopFacts(c, await sop.workbook(c.id)), total = (await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, c.id))).length;
  for (const x of [a, b]) assert.deepEqual([x.kept, x.excluded, x.onHold, x.undecided, x.ofWhichExcludedByRuleNotConfirmed, x.noSearchData], [screen.kept, screen.excluded, screen.held, screen.undecided, screen.byRule, screen.noData]);
  assert.deepEqual([facts.pending, facts.pendingByRule], [screen.undecided, screen.byRule]); assert.equal(screen.kept + screen.excluded + screen.held + screen.undecided + screen.noData, total);
  const l = await M.keywordList(c, { contains: "hook brass", verdict: "pending" }); assert.equal(l.keywords[0].verdict, "Excluded by rule, not confirmed"); assert.equal((await M.keywordList(c, { contains: "hook brass", verdict: "exclude" })).total, 0);
});

test("“Needs you” by reason: one count everywhere, and each reason kept when groups are excluded together", async () => {
  await db.insert(seoKeywords).values(["hall light bihar", "hall light kerala", "hall light", "orbit light house"].map((keyword, i) => ({ clientId: c.id, keyword, searches: 90 - i, volumeKnown: true, sources: ["research"], intent: i === 3 ? "navigational" : "transactional" })));
  const all = await K.researchTool(c, {}), list = async (because) => (await K.researchTool(c, { because, limit: 300 })), far = await list("place"), other = await list("business"), rest = await list("other");
  assert.deepEqual(all.counts.needsYouBecause, { "Names another city or state": far.paging.total, "Wants another business": other.paging.total, "Everything else": rest.paging.total }); assert.equal(far.paging.total + other.paging.total + rest.paging.total, all.counts.needsYou);
  assert.deepEqual(far.groups.map((g) => g.mainKeyword).sort(), ["hall light bihar", "hall light kerala"]); assert.ok(far.groups.every((g) => g.list === "Needs you" && g.needsYouBecause === "Names another city or state")); assert.ok(other.groups.some((g) => g.mainKeyword === "orbit light house")); assert.ok(rest.groups.some((g) => g.mainKeyword === "hall light"));
  assert.equal((await K.researchTool(c, { because: "place", list: "done" })).paging.total, 0);

  const d = await R.readResearch(c.id), pool = d.groups.filter((g) => g.tab === "needs" && needOf(g, d.state, d.sorter) !== "other"), out = excludeEdit(d.state, pool.map((g) => ({ ids: g.ids, reason: excludeFor(g, d.state, d.sorter) }))), before = await shot();
  const r = await edit(editSchema.parse(JSON.parse(JSON.stringify(out.edit)))); assert.match(r.label, new RegExp(`Exclude ${pool.length} groups`));
  assert.deepEqual([(await row("hall light bihar")).excludeReason, (await row("orbit light house")).excludeReason, (await row("hall light")).verdict], ["location", "competitor", "pending"]); assert.deepEqual((await K.researchTool(c, {})).counts.needsYouBecause, { "Names another city or state": 0, "Wants another business": 0, "Everything else": rest.paging.total });
  await edit("undo"); assert.equal(await shot(), before, "one step to undo");
});

test("AI: no verdicts, a rule beats it, the test finds wrong sure excludes", async () => {
  await edit({ op: "rule", word: "wax", reason: "not_sold", on: true });
  const seen = [], ask = async (_s, u) => { const l = u.split("Groups:\n")[1].split("\n"); seen.push(...l); return { items: l.map((_, i) => ({ n: i + 1, verdict: "exclude", sure: true, reason: "not_sold", why: "wants something else", searches: 9999 })) }; }, before = await R.readResearch(c.id);
  const r = await runResearchAi(c.id, "Asha", { ask }); assert.ok(!r.error, r.error); assert.ok(!seen.some((l) => /\bwax lamp$/.test(l)), "a rule settled it");
  const now = await R.readResearch(c.id); for (const [id, k] of Object.entries(now.state.kws)) assert.deepEqual([k.v, k.l, now.env.facts[id].n], [before.state.kws[id].v, before.state.kws[id].l, before.env.facts[id].n], k.k);
  assert.notEqual((await groupOf("desk lamps in pune")).g.tab, "exclude", "an area keyword without data isn't excluded by the AI either");
  const words = ["amber", "brass", "copper", "denim", "ebony", "fabric", "glass", "hickory", "indigo", "jade", "khaki", "linen"]; await db.insert(seoKeywords).values(words.map((w, i) => ({ clientId: c.id, keyword: `${w} desk lamp`, searches: 100 + i, volumeKnown: true, sources: ["research"], serviceId: svc })));
  await edit({ op: "set", ids: await ids(...words.map((w) => `${w} desk lamp`)), set: { verdict: "keep" } }); const s = await shot(), t = await testResearchAi(c.id, "Asha", { ask });
  assert.equal(t.wrongExcludes.length, t.groups - t.match, "every wrong sure exclude is listed"); assert.ok(t.wrongExcludes.length >= 8); assert.equal(await shot(), s, "the test changes nothing");
});

test("finishing needs every group decided; no-data area keywords may stay open; editing stays open", async () => {
  await assert.rejects(R.approveResearch(c.id, "Asha"), /still to decide/);
  const { d } = await groupOf("desk lamp"), open = d.groups.filter((g) => g.open && g.tab !== "nodata").flatMap((g) => g.ids); await edit({ op: "set", ids: open, set: { verdict: "hold" } });
  assert.equal((await R.approveResearch(c.id, "Asha")).by, "Asha"); assert.equal((await groupOf("desk lamps in pune")).g.open, true);
  await edit({ op: "set", ids: [open[0]], set: { priority: "low" } }); await edit("undo");
  assert.equal((await db.select().from(seoServices).where(eq(seoServices.clientId, c.id))).length, 1);
});

test("two people at once: both edits are kept", async () => {
  const [a, b] = await ids("amber desk lamp", "brass desk lamp"); await Promise.all([edit({ op: "set", ids: [a], set: { priority: "high" } }, "A"), edit({ op: "set", ids: [b], set: { priority: "low" } }, "B")]);
  assert.deepEqual([(await row("amber desk lamp")).priority, (await row("brass desk lamp")).priority], ["high", "low"]);
});

test("the first service saves although the client's areas are written as a paragraph, on screen and through the connector", async () => {
  const markets = "India. Main publicly listed campus: Lake Towers, Hill Road, Kothrud, Pune, Maharashtra 411038; serves Pune and nearby Maharashtra. A separate Goa training centre was confirmed for one course; use Goa for that specific location and promote only confirmed local programmes there and nowhere else on the website. Do not claim a physical campus in Mumbai or any other city.";
  const [b] = await db.insert(clients).values({ name: LONG, active: true, businessProfile: { offerings: "Piano lessons", markets } }).returning(), areas = placesIn(markets);
  await R.editResearch(b.id, editSchema.parse({ op: "service", id: crypto.randomUUID(), set: { name: "piano lessons", areas } }), "Asha", { clients: true });
  const [s] = await db.select().from(seoServices).where(eq(seoServices.clientId, b.id)); assert.deepEqual([s.name, s.areas], ["piano lessons", ["India", "Pune", "Maharashtra", "Goa"]]);
  await sop.addAreaKeywords(b); const ks = (await db.select().from(seoKeywords).where(eq(seoKeywords.clientId, b.id))).map((k) => k.keyword); assert.ok(ks.includes("piano lessons in pune")); assert.ok(ks.every((k) => / in (india|pune|maharashtra|goa)$/.test(k)), ks.join("; "));
  await assert.rejects(K.researchEditTool(who, { client: LONG, action: "service", service: { name: "Guitar lessons", areas: ["x".repeat(130)] }, confirm: true }), /“Areas served” needs a list: one place per line/);
  await assert.rejects(M.saveServicesTool(who, { client: LONG, services: [{ name: "Guitar lessons", segments: Array.from({ length: 21 }, (_, i) => `Buyer ${i}`) }] }), /“Who buys it” takes up to 20 entries/);
  assert.equal((await db.select().from(seoServices).where(eq(seoServices.clientId, b.id))).length, 1, "nothing half saved");
});
