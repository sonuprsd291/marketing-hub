/** Connector report and alert tools against a real Postgres. Sends nothing; removes what it makes. npm run test:mcp-reports */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { alertEvents, alerts, clients, reports, settings } from "../lib/db/schema.ts";
import * as R from "../lib/mcp-reports.ts";
import { openAlerts } from "../lib/mcp-tools.ts";

if (!process.env.DATABASE_URL) { console.log("DATABASE_URL not set; skipping connector report test."); process.exit(0); }
const NAME = "E2E connector reports", TWO = `${NAME} two`;
const w = { userId: "", email: "e2e@example.invalid", name: "E2E", role: "editor", scope: "hub:read hub:write" };
const setMode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
let c, c2, saved;
before(async () => {
  saved = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  for (const n of [NAME, TWO]) await db.delete(clients).where(eq(clients.name, n));
  [c, c2] = await db.insert(clients).values([NAME, TWO].map((name) => ({ name, clientGroup: NAME, website: "https://e2e-reports.invalid", reportEmails: ["client@example.invalid"] }))).returning();
  await setMode("drafts");
});
after(async () => {
  for (const x of [c, c2]) await db.delete(clients).where(eq(clients.id, x.id));
  if (saved) await setMode(saved.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
});

test("a viewer, a read-only connection and a switched-off agency are refused", async () => {
  await assert.rejects(R.createReportTool({ ...w, role: "viewer" }, { client: NAME }), /role can/);
  await assert.rejects(R.createReportTool({ ...w, scope: "hub:read" }, { client: NAME }), /read only/);
  await setMode("off"); await assert.rejects(R.updateAlert(w, { id: c.id, action: "note", reason: "x" }), /switched off/); await setMode("drafts");
});
test("create, reuse, replace, edit and read a report", async () => {
  const one = await R.createReportTool(w, { client: TWO });
  assert.equal(one.created, "draft report"); assert.equal(one.client, NAME); assert.equal(one.status, "Ready to review");
  const again = await R.createReportTool(w, { client: NAME });
  assert.equal(again.created, null); assert.equal(again.existing.id, one.id);
  const fresh = await R.createReportTool(w, { client: NAME, replace: true });
  const list = await R.listReports({ client: TWO });
  assert.deepEqual(list.reports.map((r) => [r.id, r.status]), [[fresh.id, "Ready to review"], [one.id, "Not sent"]]);
  assert.equal((await R.listReports({ client: NAME, status: "queue" })).total, 1);
  await db.update(reports).set({ teamSummary: "TEAM ONLY", sentTo: "client@example.invalid" }).where(eq(reports.id, fresh.id));
  const e = await R.updateReportSummary(w, { id: fresh.id, summary: " Good month. " });
  assert.equal(e.previousSummary, fresh.summary);
  const read = await R.listReports({ id: fresh.id });
  assert.equal(read.summary, "Good month.");
  assert.doesNotMatch(JSON.stringify([read, await R.listReports({})]), /TEAM ONLY|client@example/);
  await db.update(reports).set({ status: "sent", sentAt: new Date(), sentBy: "Asha" }).where(eq(reports.id, fresh.id));
  await assert.rejects(R.updateReportSummary(w, { id: fresh.id, summary: "x" }), /already sent/);
  await assert.rejects(R.listReports({ id: "nope" }), /not valid/);
});
test("save a reason, close an alert once, and keep who closed it", async () => {
  await db.insert(alerts).values({ clientId: c.id, type: "e2e", message: "Clicks fell", day: "2026-12-20" });
  const [a] = await openAlerts(c);
  await assert.rejects(R.updateAlert(w, { id: a.id, action: "note" }), /reason/);
  assert.equal((await R.updateAlert(w, { id: a.id, action: "note", reason: "Site was  down" })).closed, false);
  const r = await R.updateAlert(w, { id: a.id, action: "this_was_us" });
  assert.equal(r.closed, true); assert.equal(r.reason, "Site was down");
  const row = await db.query.alerts.findFirst({ where: eq(alerts.id, a.id) });
  assert.deepEqual([row.resolved, row.closedHow, row.closedBy, row.quiet, row.note], [true, "ours", "Claude · E2E", true, "Site was down"]);
  assert.equal((await db.select().from(alertEvents).where(eq(alertEvents.alertId, a.id))).length, 1);
  await assert.rejects(R.updateAlert(w, { id: a.id, action: "resolved" }), /already closed/);
});
