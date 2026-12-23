/**
 * End-to-end check of the Keyword Review draft against a real Postgres: suggest, edit, approve, save, undo, restore, connector.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first). Not part of `npm test`. AI is off, so no network is used.
 *   npm run test:seo-map
 * Creates its own test clients and removes them.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eq, and, inArray, sql } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, indexStatus, seoHiddenQueries, seoKeywords, seoMaps, seoPages, seoServices, settings, users } from "../lib/db/schema.ts";
import * as M from "../lib/seo-map.ts";
import { mapEditTool, mapSaveTool, mapTool } from "../lib/mcp-map.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping page map end-to-end test."); process.exit(0); }

const made = [], BY = "Test person";
async function client(name, site, services, pages, keywords) {
  const [c] = await db.insert(clients).values({ name, website: site, services: ["seo"], active: name === "E2E map maker" }).returning(); made.push(c.id);
  if (services.length) await db.insert(seoServices).values(services.map((s) => ({ clientId: c.id, ...s })));
  await db.insert(indexStatus).values(pages.map(([path, title]) => ({ clientId: c.id, url: site + path, inSitemap: true, crawl: { status: 200, finalUrl: site + path, hops: [], title, h1: title } })));
  await db.insert(seoKeywords).values(keywords.map(([keyword, searches, intent]) => ({ clientId: c.id, keyword, searches, volumeKnown: searches !== null, intent, verdict: "keep", priority: "high" })));
  return c;
}
const saved = (id) => db.select().from(seoPages).where(eq(seoPages.clientId, id)), kws = (id) => db.select().from(seoKeywords).where(eq(seoKeywords.clientId, id));
const pageOf = (s, kw) => s.pages[s.kw[kw]], state = async (c) => (await M.loadMap(c)).state;
const names = (c) => M.previewSave(c);
let shop, local, b2b, mode;
const setMode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
before(async () => {
  mode = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  shop = await client("E2E map shop", "https://shop.example", [{ name: "Office chairs", areas: [] }], [["/", "Oakrow | Office furniture"], ["/office-chairs", "Office Chairs"], ["/standing-desks", "Standing Desks"], ["/blog/how-to-choose-an-office-chair", "How to choose an office chair"], ["/about", "About us"]],
    [["office chair", 900, "transactional"], ["office chairs", 800, "transactional"], ["chair office", 20, "transactional"], ["buy office chair", 300, "transactional"], ["standing desk price", 200, "transactional"], ["how to choose an office chair", 90, "informational"], ["bookcase", 400, "transactional"], ["book case", 90, "transactional"]]);
  local = await client("E2E map plumber", "https://plumb.example", [{ name: "Drain cleaning", areas: ["Leeds", "York"] }], [["/", "Clearpipe"], ["/drain-cleaning", "Drain Cleaning"], ["/drain-cleaning-leeds", "Drain Cleaning in Leeds"]],
    [["drain cleaning", 500, "transactional"], ["drain cleaning leeds", 100, "local"], ["leeds drain cleaning", 40, "local"], ["drain cleaning york", 80, "local"], ["york drain cleaning", 10, "local"]]);
  b2b = await client("E2E map maker", "https://maker.example", [{ name: "Steel brackets", areas: [] }], [["/", "Northfield"], ["/steel-brackets", "Steel Brackets"], ["/become-a-distributor", "Become a distributor"]],
    [["steel brackets manufacturer", 300, "transactional"], ["steel bracket manufacturers", 200, "transactional"], ["steel bracket distributor", 50, "commercial"], ["northfield", 100, "navigational"]]);
});
after(async () => {
  if (mode) await setMode(mode.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
  if (made.length) await db.delete(clients).where(inArray(clients.id, made)); await db.delete(users).where(eq(users.email, "e2e-map@example.com")); });

test("a suggestion is a draft: near-identical searches share a page, live pages come first, a second run is the same", async () => {
  for (const [c, same, home] of [[shop, ["office chair", "office chairs", "chair office", "buy office chair"], "/office-chairs"], [local, ["drain cleaning leeds", "leeds drain cleaning"], "/drain-cleaning-leeds"], [b2b, ["steel brackets manufacturer", "steel bracket manufacturers"], "/steel-brackets"]]) {
    const r = await M.suggestMap(c, BY), s = await state(c);
    assert.equal((await saved(c.id)).length, 0, "nothing is saved"); assert.ok((await kws(c.id)).every((k) => !k.pageId));
    assert.equal(new Set(same.map((k) => s.kw[k])).size, 1, `${c.name}: ${same}`);
    assert.ok(pageOf(s, same[0]).url.endsWith(home), `${c.name}: ${pageOf(s, same[0]).url}`);
    assert.ok(pageOf(s, same[0]).why);
    assert.equal(r.changed, true);
    const again = await M.suggestMap(c, BY); assert.equal(again.changed, false, "a second run changes nothing"); assert.deepEqual(await state(c), s);
    const mains = Object.values(s.pages).map((p) => p.main).filter(Boolean); assert.equal(new Set(mains).size, mains.length, "no main keyword twice");
  }
  const s = await state(shop); assert.equal(pageOf(s, "bookcase").url, null); assert.ok(pageOf(s, "how to choose an office chair").url.includes("/blog/"));
  const l = await state(local); assert.notEqual(l.kw["drain cleaning york"], l.kw["drain cleaning leeds"]); assert.equal(l.kw["drain cleaning york"], l.kw["york drain cleaning"]);
  assert.ok(pageOf(await state(b2b), "steel bracket distributor").url.endsWith("/become-a-distributor"));
});
test("only approved pages are saved, and an unapproved one waits in the draft", async () => {
  await assert.rejects(() => M.saveMap(shop, BY), /Approve at least one page/);
  let s = await state(shop); const chairs = s.kw["office chair"];
  await M.editMap(shop, { op: "approve", pages: [chairs], on: true }, BY);
  const p = await names(shop); assert.equal(p.add.length, 1); assert.ok(p.waiting > 0);
  await assert.rejects(() => M.saveMap(shop, BY, { rev: p.rev - 1 }), /changed after this summary/);
  await M.saveMap(shop, BY, { rev: p.rev });
  const rows = await saved(shop.id); assert.equal(rows.length, 1); assert.equal(rows[0].primaryKeyword, "office chair"); assert.ok(rows[0].approvedAt); assert.equal(rows[0].url, "https://shop.example/office-chairs");
  const k = await kws(shop.id); assert.equal(k.find((x) => x.keyword === "office chair").role, "primary"); assert.equal(k.find((x) => x.keyword === "chair office").role, "supporting"); assert.equal(k.find((x) => x.keyword === "bookcase").pageId, null);
  s = await state(shop); assert.ok(s.kw["bookcase"], "the rest stays in the draft"); assert.equal((await names(shop)).any, false);
});
test("a page a person edited is never overwritten; undo and redo work", async () => {
  let s = await state(shop); const chairs = s.kw["office chair"], desks = s.kw["standing desk price"];
  await M.editMap(shop, { op: "move", kws: ["buy office chair"], to: desks }, BY); await M.editMap(shop, { op: "set", pages: [chairs], set: { name: "My chairs", priority: "high" } }, BY);
  const mine = await state(shop); assert.equal(mine.pages[chairs].locked, true);
  await M.suggestMap(shop, BY); s = await state(shop);
  assert.equal(s.kw["buy office chair"], desks); assert.equal(s.pages[chairs].name, "My chairs"); assert.deepEqual(s.pages[chairs], mine.pages[chairs]);
  let steps = 0; while ((await state(shop)).kw["buy office chair"] === desks && steps++ < 5) await M.editMap(shop, "undo", BY);
  s = await state(shop); assert.equal(s.kw["buy office chair"], chairs); assert.notEqual(s.pages[chairs].name, "My chairs");
  await M.editMap(shop, "redo", BY); assert.equal((await state(shop)).kw["buy office chair"], desks); await M.editMap(shop, "undo", BY);
});
test("merging moves keywords and buyer questions on save; restore puts the earlier map back, and can be undone", async () => {
  let s = await state(local); const a = s.kw["drain cleaning leeds"], b = s.kw["drain cleaning york"];
  await M.editMap(local, { op: "approve", pages: Object.keys(s.pages).filter((id) => Object.values(s.kw).includes(id)), on: true }, BY); await M.saveMap(local, BY);
  await db.insert(seoHiddenQueries).values({ clientId: local.id, pageId: b, question: "how long does it take" });
  await db.insert(seoHiddenQueries).values([a, b].map((pageId) => ({ clientId: local.id, pageId, question: "asked on both pages" })));
  await M.editMap(local, { op: "merge", pages: [a, b], into: a }, BY);
  const p = await names(local); assert.equal(p.remove.length, 1); await M.saveMap(local, BY);
  assert.ok(!(await saved(local.id)).some((x) => x.id === b)); assert.equal((await db.select().from(seoHiddenQueries).where(eq(seoHiddenQueries.clientId, local.id))).find((x) => /how long/.test(x.question)).pageId, a);
  assert.equal((await kws(local.id)).find((k) => k.keyword === "drain cleaning york").pageId, a);
  await M.restoreVersion(local, null, BY);
  assert.ok((await saved(local.id)).some((x) => x.id === b)); assert.equal((await kws(local.id)).find((k) => k.keyword === "drain cleaning york").pageId, b); assert.equal((await db.select().from(seoHiddenQueries).where(eq(seoHiddenQueries.clientId, local.id))).find((x) => /how long/.test(x.question)).pageId, b);
  assert.equal((await state(local)).kw["york drain cleaning"], b);
  await M.restoreVersion(local, null, BY); assert.ok(!(await saved(local.id)).some((x) => x.id === b), "restoring again undoes the restore");
});
test("a keyword excluded elsewhere leaves the draft, and one kept elsewhere arrives unassigned", async () => {
  await db.update(seoKeywords).set({ verdict: "exclude", excludeReason: "other", pageId: null, role: null }).where(and(eq(seoKeywords.clientId, b2b.id), eq(seoKeywords.keyword, "northfield")));
  await db.insert(seoKeywords).values({ clientId: b2b.id, keyword: "zinc brackets", searches: 5, volumeKnown: true, intent: "transactional", verdict: "keep", priority: "medium" });
  const s = await state(b2b); assert.ok(!("northfield" in s.kw)); assert.equal(s.kw["zinc brackets"], null);
});
test("the connector edits the same draft, asks before changing a person's page, and its edits need approval again", async () => {
  const [u] = await db.insert(users).values({ email: "e2e-map@example.com", name: "Mapper", passwordHash: "x", role: "admin" }).returning(), who = { userId: u.id, email: u.email, name: u.name, role: "admin", scope: "hub:read hub:write" };
  await setMode("drafts");
  const run = (a) => mapEditTool(who, { client: b2b.id, ...a });
  const r = await run({ action: "move", keywords: ["zinc brackets"], to: "https://maker.example/steel-brackets" });
  assert.match(r.done, /zinc brackets|1 keyword/i); const s = await state(b2b), id = s.kw["zinc brackets"]; assert.equal(s.pages[id].approved, false); assert.equal(s.pages[id].locked, true);
  const ask = await run({ action: "set", pages: [id], set: { priority: "low" } }); assert.equal(ask.changed, false); assert.equal((await state(b2b)).pages[id].priority, s.pages[id].priority);
  await run({ action: "set", pages: [id], set: { priority: "low" }, confirm: true }); assert.equal((await state(b2b)).pages[id].priority, "low");
  await run({ action: "undo" }); await run({ action: "undo" }); assert.equal((await state(b2b)).kw["zinc brackets"], null);
  const v = await mapTool(b2b, { show: "unassigned" }); assert.ok(v.unassigned.some((k) => k.keyword === "zinc brackets")); assert.equal((await saved(b2b.id)).length, 0);
  const save = (a) => mapSaveTool(who, { client: b2b.id, action: "approve_and_save", all_ready: true, ...a }); await assert.rejects(() => save({ confirm: true }), "drafts mode cannot approve");
  await setMode("approve"); assert.ok((await save({})).wouldApprove.length); assert.equal((await saved(b2b.id)).length, 0); assert.ok((await save({ confirm: true })).saved.added.length); assert.ok((await saved(b2b.id)).every((p) => p.approvedAt));
});
test("the release locks pages that hold keywords and keeps the map as it was, once", async () => {
  const c = await client("E2E map release", "https://rel.example", [], [["/", "Rel"], ["/red-mug", "Red Mug"]], [["red mug", 900, "transactional"], ["blue bowl", 100, "transactional"]]);
  const [a, b, empty] = await db.insert(seoPages).values([{ clientId: c.id, url: "https://rel.example/red-mug", primaryKeyword: "red mug", title: "Mug", action: "improve" }, { clientId: c.id, url: "https://rel.example/planned", primaryKeyword: "blue bowl", title: "Old name", action: "new" }, { clientId: c.id, url: "https://rel.example/", action: "improve" }]).returning();
  for (const [k, p] of [["red mug", a], ["blue bowl", b]]) await db.update(seoKeywords).set({ pageId: p.id, role: "primary" }).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.keyword, k)));
  await db.insert(seoHiddenQueries).values({ clientId: c.id, pageId: a.id, question: "Which mug?", type: "definition", source: "sales" });
  const before = await saved(c.id), sqls = readFileSync(new URL("../drizzle/0061_wealthy_spectrum.sql", import.meta.url), "utf8").split("--> statement-breakpoint").slice(1);
  // Only this client: the real statements cover every client.
  await db.transaction(async (tx) => { await tx.execute(sql`create temp table keep_v on commit drop as select id from seo_map_versions`); const locks = await tx.execute(sql`select id from seo_pages where not locked and client_id <> ${c.id}`), named = await tx.execute(sql`select id from seo_pages where not named and client_id <> ${c.id}`);
    for (let i = 0; i < 2; i++) for (const q of sqls) await tx.execute(sql.raw(q));
    await tx.execute(sql`delete from seo_map_versions where client_id <> ${c.id} and id not in (select id from keep_v)`);
    for (const r of locks.rows) await tx.update(seoPages).set({ locked: false }).where(eq(seoPages.id, r.id)); for (const r of named.rows) await tx.update(seoPages).set({ named: false }).where(eq(seoPages.id, r.id)); });
  const now = await saved(c.id); assert.deepEqual([a, b, empty].map((p) => now.find((x) => x.id === p.id).locked), [true, true, false]);
  const vs = await M.listVersions(c.id); assert.equal(vs.length, 1); assert.equal(vs[0].pages, 3); assert.match(vs[0].label, /First version/);
  const v = await M.loadMap(c); assert.equal(v.siteTitles["rel.example/red-mug"] ?? Object.values(v.siteTitles).find((t) => t === "Red Mug"), "Red Mug");
  const m = await mapTool(c, {}); assert.deepEqual([m.counts.plannedNotBuilt, m.counts.existing], [1, 1]); assert.equal(m.pages.find((p) => p.id === b.id).page, "Blue Bowl"); assert.equal(m.pages.find((p) => p.id === b.id).onSite, "Planned, not built");
  // Update suggestions changes nothing on a page a person arranged.
  await M.editMap(c, { op: "set", pages: [a.id], set: { note: "Mine", priority: "low" } }, BY); const was = await state(c); await M.suggestMap(c, BY); const is = await state(c); assert.deepEqual([is.pages[a.id], is.pages[b.id]], [was.pages[a.id], was.pages[b.id]]); assert.deepEqual(is.kw, was.kw);
  // The first version really goes back, field by field.
  await db.delete(seoPages).where(eq(seoPages.id, a.id)); await db.update(seoPages).set({ primaryKeyword: "changed" }).where(eq(seoPages.id, b.id)); await M.restoreVersion(c, vs[0].id, BY);
  const back = await saved(c.id), strip = (p) => ({ ...p, updatedAt: null, locked: null }); for (const p of before) assert.deepEqual(strip(back.find((x) => x.id === p.id)), strip(p)); assert.ok(back.find((p) => p.id === a.id).locked);
  assert.equal((await db.select().from(seoHiddenQueries).where(eq(seoHiddenQueries.clientId, c.id)))[0].pageId, a.id); assert.equal((await kws(c.id)).filter((k) => k.pageId).length, 2);
});
test("200 pages and 2,000 keywords load, edit and save quickly", async () => {
  const words = ["oak", "pine", "steel", "glass", "velvet", "linen", "copper", "marble", "wicker", "cork"], things = ["table", "chair", "shelf", "lamp", "stool", "bench", "cabinet", "mirror", "rug", "basket", "desk", "sofa", "bed", "clock", "vase", "tray", "frame", "rack", "crate", "hook"], uses = ["", "buy", "price", "online", "small", "large", "round", "folding", "outdoor", "cheap"];
  const big = await client("E2E map big", "https://big.example", [], words.flatMap((w) => things.map((t) => [`/${w}-${t}`, `${w} ${t}`])), words.flatMap((w) => things.flatMap((t) => uses.map((u, i) => [`${u} ${w} ${t}`.trim(), 1000 - i * 90, "transactional"]))));
  const time = async (f) => { const t = performance.now(), r = await f(); return [Math.round(performance.now() - t), r]; };
  const [t1] = await time(() => M.suggestMap(big, BY)), [t2, v] = await time(() => M.loadMap(big)), full = Object.keys(v.state.pages);
  const [t3] = await time(() => M.editMap(big, { op: "move", kws: Object.keys(v.state.kw).slice(0, 20), to: full[5] }, BY));
  await M.editMap(big, { op: "approve", pages: full, on: true }, BY); const [t4] = await time(() => M.saveMap(big, BY));
  console.log(`# suggest ${t1} ms, load ${t2} ms, edit ${t3} ms, save ${t4} ms, page data ${Math.round(JSON.stringify(v).length / 1024)} KB, draft row ${Math.round(JSON.stringify((await db.select().from(seoMaps).where(eq(seoMaps.clientId, big.id)))[0]).length / 1024)} KB`);
  assert.ok(t1 < 20000 && t2 < 2000 && t3 < 1500 && t4 < 15000);
});
