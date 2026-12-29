/** Alert retesting on a made-up client, against the local database: npm run test:alerts */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
const { db, alerts, alertEvents, clients, metricsDaily } = await import("../lib/db/index.ts");
const { eq, and, asc } = await import("drizzle-orm");
const { runAlerts } = await import("../lib/jobs/alerts.ts");
const { latestAlerts, saveCheck, closeAlerts, reopenAlert } = await import("../lib/alert-store.ts");
const { emptyChecked, recheckSecurity } = await import("../lib/alert-recheck-rules.ts");
const { securityAlerts } = await import("../lib/site-security-rules.ts");
const { daysAgo } = await import("../lib/dates.ts");
let c;
const one = async (type) => (await latestAlerts(c.id, [type])).get(type), count = async (type) => (await db.select().from(alerts).where(and(eq(alerts.clientId, c.id), eq(alerts.type, type)))).length;
const story = async (id) => (await db.select().from(alertEvents).where(eq(alertEvents.alertId, id)).orderBy(asc(alertEvents.at))).map((e) => e.kind);
const spend = (date, spend, leads) => db.insert(metricsDaily).values({ clientId: c.id, source: "meta", date, spend, leads, impressions: 100, clicks: 10 }).onConflictDoUpdate({ target: [metricsDaily.clientId, metricsDaily.source, metricsDaily.date], set: { spend, leads } });
const snap = (admins) => ({ at: "", published: null, leftPublished: null, plugins: null, admins: admins && admins.map((id) => ({ id, since: null })) });
const security = async (day, prev, cur) => { const rows = await latestAlerts(c.id, ["wp_new_admin"]), x = emptyChecked(); x.found.push(...securityAlerts(prev, cur)); recheckSecurity(rows, cur, x); return saveCheck(c.id, day, rows, x); };
before(async () => { [c] = await db.insert(clients).values({ name: "ZZ Alerts Test", metaAdAccountId: "act_zz" }).returning(); for (let i = 2; i < 10; i++) await spend(daysAgo(i), 5000, 10); });
after(async () => { await db.delete(clients).where(eq(clients.id, c.id)); });

test("zero leads: stays open while ads can't be read, closes when leads are back, reopens on the same row", async () => {
  await spend(daysAgo(1), 5000, 0);
  assert.equal((await runAlerts(c, new Set(["meta"]))).length, 1);
  await db.update(alerts).set({ day: daysAgo(5), lastDay: daysAgo(5) }).where(eq(alerts.clientId, c.id));
  await spend(daysAgo(1), 5000, 9);
  await runAlerts(c, new Set());
  let a = await one("meta_zero_leads"); assert.ok(!a.resolved); assert.equal(a.checkState, "unknown");
  await runAlerts(c, new Set(["meta"]));
  a = await one("meta_zero_leads"); assert.ok(a.resolved); assert.equal(a.closedHow, "auto");
  await spend(daysAgo(1), 5000, 0);
  assert.equal((await runAlerts(c, new Set(["meta"]))).length, 1);
  a = await one("meta_zero_leads"); assert.ok(!a.resolved); assert.equal(await count("meta_zero_leads"), 1);
  assert.deepEqual(await story(a.id), ["opened", "auto", "reopened"]);
  assert.equal((await runAlerts(c, new Set(["meta"]))).length, 0, "a second run the same day sends nothing");
});
test("a stopped account is not called fixed because its average has dropped", async () => {
  await db.delete(metricsDaily).where(eq(metricsDaily.clientId, c.id));
  await db.insert(alerts).values({ clientId: c.id, type: "meta_stopped", severity: "critical", message: "x", day: daysAgo(20) });
  await runAlerts(c, new Set(["meta"])); assert.ok(!(await one("meta_stopped")).resolved);
  await spend(daysAgo(1), 10, 0); await runAlerts(c, new Set(["meta"])); assert.ok((await one("meta_stopped")).resolved);
});
test("new admin: kept while the account exists, closed once it is deleted, back if it returns", async () => {
  await security(daysAgo(6), snap([1]), snap([1, 5]));
  await security(daysAgo(5), snap([1, 5]), snap([1, 5])); let a = await one("wp_new_admin"); assert.ok(!a.resolved); assert.equal(a.checkState, "still");
  await security(daysAgo(4), snap([1, 5]), snap(null)); assert.ok(!(await one("wp_new_admin")).resolved, "users could not be read");
  await security(daysAgo(3), snap([1, 5]), snap([1])); a = await one("wp_new_admin"); assert.equal(a.closedHow, "auto");
  await security(daysAgo(2), snap([1]), snap([1, 5])); a = await one("wp_new_admin"); assert.ok(!a.resolved); assert.equal(await count("wp_new_admin"), 1);
});
test("who closed it is kept; “This was us” ignores that account but not another", async () => {
  let a = await one("wp_new_admin");
  assert.equal(await closeAlerts([a], "ours", "Asha", "Our developer"), 1); assert.equal(await closeAlerts([a], "fixed", "Ravi", null), 0, "already closed");
  a = await one("wp_new_admin"); assert.deepEqual([a.closedHow, a.closedBy, a.note, a.quiet, !!a.closedAt], ["ours", "Asha", "Our developer", true, true]);
  await security(daysAgo(1), snap([1, 5]), snap([1, 5])); assert.ok((await one("wp_new_admin")).resolved);
  await security(daysAgo(1), snap([1, 5]), snap([1, 5, 9])); a = await one("wp_new_admin"); assert.ok(!a.resolved); assert.match(a.message, /user id 9\)/); assert.equal(a.note, null);
  assert.equal(await closeAlerts([a], "fixed", "Ravi", null), 1);
  await security(daysAgo(0), snap([1, 5, 9]), snap([1, 5, 9])); a = await one("wp_new_admin"); assert.ok(!a.resolved, "marked resolved but account 9 is still there");
  await closeAlerts([a], "ours", "Asha", null); a = await one("wp_new_admin"); assert.ok(await reopenAlert(a, "Asha")); assert.deepEqual((await one("wp_new_admin")).evidence.items.sort(), ["5", "9"]);
});
test("an explanation goes when the alert's text changes, and stays when it doesn't", async () => {
  await security(daysAgo(0), snap([1]), snap([1, 21])); let a = await one("wp_new_admin"); assert.ok(!a.resolved);
  const set = () => db.update(alerts).set({ aiExplanation: "about account 21", aiExplainedAt: new Date() }).where(eq(alerts.id, a.id));
  await set(); await security(daysAgo(0), snap([1, 21]), snap([1, 21])); a = await one("wp_new_admin"); const text = a.message; assert.equal(a.aiExplanation, "about account 21");
  await security(daysAgo(0), snap([1, 21]), snap([1, 21, 22])); a = await one("wp_new_admin"); assert.notEqual(a.message, text); assert.equal(a.aiExplanation, null); assert.ok(a.aiExplainedAt, "so the daily job explains it again");
});
