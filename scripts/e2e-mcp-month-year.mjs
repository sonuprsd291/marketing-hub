/** plan_month and last-year comparison, called through the connector endpoint against a real Postgres. Removes what it makes. npm run test:mcp-month-year */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clientIntegrations, clients, crmLeads, gbpDaily, metricsDaily, oauthTokens, settings, tasks, users } from "../lib/db/schema.ts";
import { sha256 } from "../lib/oauth.ts";
import { POST } from "../app/api/mcp/route.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping connector month and year test."); process.exit(0); }
const NAME = "E2E month and year", email = "e2e-month-year@example.invalid", token = randomBytes(24).toString("base64url"), reader = randomBytes(24).toString("base64url");
const setMode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
const now = new Date(), NEXT = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 15)).toISOString().slice(0, 7);
let c, u, saved;
async function rpc(method, params, bearer = token) {
  const r = await POST(new Request("https://hub.invalid/api/mcp", { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
  const j = await r.json(); assert.ok(j.result, JSON.stringify(j)); return j.result;
}
async function call(name, args) { const r = await rpc("tools/call", { name, arguments: args }), text = r.content[0].text; return r.isError ? { error: text } : JSON.parse(text); }
const DEC = { client: NAME, start: "2026-12-01", end: "2026-12-10" }, YEAR = { ...DEC, compare: "year" };

before(async () => {
  saved = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  await db.delete(clients).where(eq(clients.name, NAME)); await db.delete(users).where(eq(users.email, email));
  [c] = await db.insert(clients).values({ name: NAME, services: ["seo"], createdAt: new Date("2026-06-01T00:00:00Z") }).returning();
  [u] = await db.insert(users).values({ email, name: "E2E", passwordHash: "x", role: "editor" }).returning();
  const soon = new Date(Date.now() + 3600000);
  await db.insert(oauthTokens).values([[token, "hub:read hub:write"], [reader, "hub:read"]].map(([t, scope]) => ({ clientId: "e2e", userId: u.id, scope, accessHash: sha256(t), refreshHash: sha256(`r${t}`), accessExpiresAt: soon, refreshExpiresAt: soon })));
  await setMode("drafts");
  const m = (source, date, x) => ({ clientId: c.id, source, date, ...x });
  await db.insert(metricsDaily).values([m("gsc", "2025-11-01", { clicks: 1 }), m("gsc", "2025-12-05", { clicks: 100, impressions: 1000 }), m("gsc", "2026-12-05", { clicks: 150, impressions: 1000 }), m("meta", "2025-12-08", { spend: 10, leads: 1 }), m("meta", "2026-12-05", { spend: 500, leads: 5 })]);
  await db.insert(clientIntegrations).values([{ clientId: c.id, provider: "gbp", config: { location: "locations/1", title: "Shop" } }, { clientId: c.id, provider: "indiamart" }]);
  await db.insert(gbpDaily).values([{ clientId: c.id, date: "2026-12-05", calls: 9 }]);
  const lead = (n, at, stageType = "open") => ({ clientId: c.id, origin: "indiamart", externalId: `e2e-${n}`, createdAt: new Date(`${at}T08:00:00Z`), channel: "indiamart", stageType, value: 100 });
  await db.insert(crmLeads).values([lead(0, "2025-10-01"), lead(1, "2025-12-03"), lead(2, "2025-12-04", "won"), lead(3, "2026-12-03"), lead(4, "2026-12-04"), lead(5, "2026-12-05", "won")]);
});
after(async () => {
  await db.delete(tasks).where(eq(tasks.clientId, c.id)); await db.delete(clients).where(eq(clients.id, c.id)); await db.delete(users).where(eq(users.id, u.id));
  if (saved) await setMode(saved.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
});

test("the connector lists the new tools; a read-only connection gets no change tools", async () => {
  const names = async (t) => (await rpc("tools/list", {}, t)).tools.map((x) => x.name);
  const all = await names(token), read = await names(reader);
  for (const n of ["plan_month", "create_report", "update_alert"]) { assert.ok(all.includes(n), n); assert.ok(!read.includes(n), n); }
  assert.ok(read.includes("list_reports"));
});
test("plan_month adds the month once, and refuses a month that is over", async () => {
  const one = await call("plan_month", { client: NAME, month: NEXT, assignee: "me" });
  assert.ok(one.tasksAdded.length > 0, JSON.stringify(one)); assert.equal(one.month, NEXT);
  const rows = await db.select().from(tasks).where(eq(tasks.clientId, c.id));
  assert.equal(rows.length, one.tasksAdded.length + one.repeatingAdded.length);
  assert.ok(rows.every((t) => t.assigneeId === u.id && t.createdBy === u.id));
  const again = await call("plan_month", { client: NAME, month: NEXT });
  assert.match(again.result, /already planned/); assert.equal((await db.select().from(tasks).where(eq(tasks.clientId, c.id))).length, rows.length);
  assert.match((await call("plan_month", { client: NAME, month: "2020-01" })).error, /month is over/);
});
test("performance: compares a source with full data, and not one whose data starts too late", async () => {
  const p = await call("performance_summary", YEAR);
  assert.deepEqual(p.period.comparedWith, { start: "2025-12-01", end: "2025-12-10" });
  assert.equal(p.sources.gsc.changePct.clicks, 50); assert.equal(p.sources.gsc.before.clicks, 100);
  assert.equal(p.sources.meta.changePct, null); assert.match(p.sources.meta.comparison, /starts on 2025-12-08/);
  const plain = await call("performance_summary", DEC);
  assert.deepEqual(plain.period.comparedWith, { start: "2026-11-21", end: "2026-11-30" }); assert.equal("before" in plain.sources.gsc, false);
  assert.match((await call("performance_summary", { client: NAME, start: "2025-01-01", end: "2026-12-01", compare: "year" })).error, /a year or less/);
});
test("leads compare; Business Profile and work done say what is missing", async () => {
  const l = await call("lead_results", YEAR);
  assert.equal(l.total.leads, 3); assert.equal(l.before.leads, 2); assert.equal(l.changePct.leads, 50);
  assert.equal("before" in (await call("lead_results", DEC)), false);
  const g = await call("google_business_profile", YEAR);
  assert.equal(g.previous, null); assert.equal(g.change, null); assert.match(g.comparison, /starts on 2026-12-05/);
  const w = await call("work_done", YEAR);
  assert.match(w.comparison, /added to the Hub on 2026-06-01/); assert.equal("before" in w, false);
});
