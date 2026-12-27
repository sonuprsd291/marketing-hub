/**
 * End-to-end check of the Claude connector's write tools against a real Postgres (no website, ad account or
 * social account is touched). Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first).
 *   npm run test:mcp-write
 * Creates its own inactive test client and user role, restores the write-mode setting, and removes what it made.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { eq, and } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, rankKeywords, seoChanges, socialPosts, settings, tasks, users } from "../lib/db/schema.ts";
import * as W from "../lib/mcp-write.ts";
import { createTask, updateTask } from "../lib/mcp-tasks.ts";
import { rankings, performance, campaigns } from "../lib/mcp-tools.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping connector write end-to-end test."); process.exit(0); }

const NAME = "E2E connector write client";
const owner = { userId: "", email: "e2e-connector@example.invalid", name: "E2E", role: "admin", scope: "hub:read hub:write" };
let viewer, readOnly;
let c, savedMode;
const setMode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });

before(async () => {
  savedMode = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  await db.delete(clients).where(eq(clients.name, NAME));
  // 127.0.0.1 so no request leaves the machine: safe-fetch refuses it, and the "before" value falls back to blank.
  [c] = await db.insert(clients).values({ name: NAME, website: "https://e2e-hub-test.invalid", services: ["seo"], active: true }).returning();
  await db.delete(users).where(eq(users.email, owner.email));
  const [u] = await db.insert(users).values({ email: owner.email, name: "E2E", passwordHash: "x", role: "admin" }).returning();
  owner.userId = u.id; viewer = { ...owner, role: "viewer" }; readOnly = { ...owner, scope: "hub:read" };
  await setMode("drafts");
});

after(async () => {
  await db.delete(tasks).where(eq(tasks.clientId, c.id)).catch(() => {});
  await db.delete(clients).where(eq(clients.id, c.id));
  await db.delete(users).where(eq(users.id, owner.userId)).catch(() => {});
  if (savedMode) await setMode(savedMode.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
});

test("write tools refuse a read-only connection, a switched-off agency and a role without rights", async () => {
  await assert.rejects(W.trackKeywordsTool(readOnly, { client: NAME, keywords: ["pla bottle"] }), /read only/);
  await assert.rejects(W.trackKeywordsTool(viewer, { client: NAME, keywords: ["pla bottle"] }), /role can/);
  await setMode("off");
  await assert.rejects(W.trackKeywordsTool(owner, { client: NAME, keywords: ["pla bottle"] }), /switched off/);
  await setMode("drafts");
  await assert.rejects(W.decideWebsiteChange(owner, { id: "00000000-0000-0000-0000-000000000000", decision: "approve" }), /drafts only/);
});

test("track_keywords adds, groups and sets a target page; rankings report it; untrack removes", async () => {
  const r = await W.trackKeywordsTool(owner, { client: NAME, keywords: ["pla bottle", "Plant based bottles"], group: "Bottles", main: true, target_page: "/pla-bottles/" });
  assert.equal(r.added, 2);
  const rows = await db.select().from(rankKeywords).where(eq(rankKeywords.clientId, c.id));
  assert.deepEqual(rows.map((k) => [k.keyword, k.groupName, k.main, k.targetUrl]).sort(), [["pla bottle", "Bottles", true, "https://e2e-hub-test.invalid/pla-bottles/"], ["plant based bottles", "Bottles", true, "https://e2e-hub-test.invalid/pla-bottles/"]]);
  const rk = await rankings(c, {});
  assert.equal(rk.keywords[0].targetPage, "https://e2e-hub-test.invalid/pla-bottles/");
  assert.equal(rk.keywords[0].pageCheck, "ok");
  await assert.rejects(W.trackKeywordsTool(owner, { client: NAME, keywords: ["x y"], target_page: "https://other-site.example/page" }), /./);
  const u = await W.untrackKeywordsTool(owner, { client: NAME, keywords: ["pla bottle"] });
  assert.deepEqual(u.removed, ["pla bottle"]);
  assert.equal((await db.select().from(rankKeywords).where(eq(rankKeywords.clientId, c.id))).length, 1);
});

test("propose_website_change saves drafts only, one per spot, and refuses other sites and bad fields", async () => {
  const r = await W.proposeWebsiteChanges(owner, { client: NAME, changes: [
    { page: "/pla-bottles/", field: "title", value: "PLA Bottles: Plant-Based Water Bottles | Not A Pet Bottle", reason: "Main keyword first" },
    { page: "/pla-bottles/", field: "meta", value: "Plant-based PLA bottles for brands. Custom sizes and white-label bottling. Ask for a quote." },
    { page: "/old-page/", field: "redirect", value: "/pla-bottles/" },
    { page: "https://other-site.example/x", field: "title", value: "Nope" },
    { page: "/pla-bottles/", field: "alt", value: "PLA bottle" },
  ] });
  assert.equal(r.saved, 2);
  assert.equal(r.notSaved, 3);
  // No Search Console data for this client, so what the old page would lose is unknown: the redirect is refused.
  assert.match(r.changes.find((x) => x.field === "redirect").error, /No Search Console data/);
  const rows = await db.select().from(seoChanges).where(eq(seoChanges.clientId, c.id));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((x) => x.status === "draft"), "nothing goes live");
  // Proposing the same spot again updates the open draft instead of adding another.
  await W.proposeWebsiteChanges(owner, { client: NAME, changes: [{ page: "/pla-bottles/", field: "title", value: "PLA Bottles | Not A Pet Bottle" }] });
  const titles = await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, c.id), eq(seoChanges.field, "title")));
  assert.equal(titles.length, 1);
  assert.equal(titles[0].after, "PLA Bottles | Not A Pet Bottle");
});

test("create_social_post makes a draft; create_task and update_task work on the client's tasks", async () => {
  const p = await W.createSocialPost(owner, { client: NAME, text: "New PLA bottle sizes are here.", date: "2027-01-05", time: "10:30" });
  const [row] = await db.select().from(socialPosts).where(eq(socialPosts.id, p.id));
  assert.equal(row.status, "draft");
  const t = await createTask(owner, { client: NAME, title: "E2E: check sitemap alert" });
  assert.ok(t.id);
  await updateTask(owner, { id: t.id, priority: "high" });
  const [saved] = await db.select().from(tasks).where(eq(tasks.id, t.id));
  assert.equal(saved.priority, "high");
});

test("SEO-only client: paid tools say it's not in the plan", async () => {
  const camp = await campaigns(c);
  assert.equal(camp.inPlan, false);
  assert.match(camp.note, /not part of E2E connector write client's plan \(services: SEO\)/);
  const perf = await performance(c, { days: 7 });
  assert.match(perf.plan.paidAds, /Not part of this client's plan/);
});

test("update_client_profile changes only the named fields, returns the old text and re-reads the sheet", async () => {
  const P = await import("../lib/mcp-sop.ts"), { seoKeywords } = await import("../lib/db/schema.ts"), get = () => db.query.clients.findFirst({ where: eq(clients.id, c.id) });
  await db.update(clients).set({ businessProfile: { offerings: "Paper bottles", antiOffer: "plastic cups", audience: "Hotels" } }).where(eq(clients.id, c.id));
  await db.insert(seoKeywords).values(["empty bottles", "paper bottles", "bottle maker"].map((keyword) => ({ clientId: c.id, keyword, sources: ["manual"] })));
  await assert.rejects(P.updateProfileTool({ ...owner, role: "editor" }, { client: NAME, fields: { antiOffer: "x" } }), /role can/);
  await assert.rejects(P.updateProfileTool(readOnly, { client: NAME, fields: { antiOffer: "x" } }), /read only/);
  const r = await P.updateProfileTool(owner, { client: NAME, fields: { antiOffer: "empty bottles\nbottle manufacturers", audience: "" } });
  assert.deepEqual(r.changed, ["antiOffer", "audience"]); assert.deepEqual(r.before, { antiOffer: "plastic cups", audience: "Hotels" }); assert.equal(r.keywordsExcluded, 2);
  assert.deepEqual((await get()).businessProfile, { offerings: "Paper bottles", antiOffer: "empty bottles\nbottle manufacturers" });
  assert.deepEqual((await P.updateProfileTool(owner, { client: NAME, fields: { offerings: "Paper bottles" } })).changed, []);
});

test("seo_clear_keywords counts first, clears only after confirm, and can be undone", async () => {
  const P = await import("../lib/mcp-sop.ts");
  assert.equal((await P.clearKeywordsTool(owner, { client: NAME, what: "all" })).wouldClear, 3);
  await assert.rejects(P.clearKeywordsTool({ ...owner, role: "editor" }, { client: NAME, what: "all", confirm: true }), /role can/);
  assert.equal((await P.clearKeywordsTool(owner, { client: NAME, what: "all", confirm: true })).cleared, 3);
  assert.equal((await P.clearKeywordsTool(owner, { client: NAME, what: "all" })).wouldClear, 0);
  assert.equal((await P.clearKeywordsTool(owner, { client: NAME, what: "undo" })).putBack, 3);
});
