/** Connector report and alert tools against a real Postgres. Sends nothing; removes what it makes. npm run test:mcp-reports */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { alertEvents, alerts, clients, gbpReviews, metricsDaily, reports, seoIssues, settings } from "../lib/db/schema.ts";
import * as R from "../lib/mcp-reports.ts";
import { openAlerts } from "../lib/mcp-tools.ts";
import { reportHtml } from "../lib/jobs/reports.ts";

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

test("without the AI, or when it fails, the client reads plain numbers: no notes to the AI, no alerts, no team reasons", async () => {
  const SOLO = `${NAME} solo`, REASON = "The owner asked us to pause", ALERT = "Meta Ads spend fell 100%", ago = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const asked = [], env = { ...process.env }, toggles = await db.query.settings.findFirst({ where: eq(settings.key, "ai_features") });
  let answer = null;
  const ai = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { asked.push(JSON.parse(b).messages.map((m) => m.content).join("\n")); res.statusCode = answer ? 200 : 400; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(answer ? { choices: [{ message: { content: answer }, finish_reason: "stop" }], usage: {} } : { error: { message: "no credit" } })); }); });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  await db.delete(clients).where(eq(clients.name, SOLO)); await db.delete(settings).where(eq(settings.key, "ai_features"));
  const [solo] = await db.insert(clients).values({ name: SOLO, website: "https://e2e-reports.invalid", gscSiteUrl: "sc-domain:e2e-reports.invalid", ga4PropertyId: "1", metaAdAccountId: "1", googleAdsCustomerId: "1" }).returning();
  const make = async () => (await R.createReportTool(w, { client: SOLO, type: "weekly", replace: true })).summary;
  try {
    const day = (source, n, o) => ({ clientId: solo.id, source, date: ago(n), ...o });
    await db.insert(metricsDaily).values([...Array.from({ length: 24 }, (_, i) => day("gsc", i + 1, { clicks: 10, impressions: 100, positionSum: 500 })), ...[1, 2, 3].map((n) => day("google_ads", n, { spend: 100, leads: 1, clicks: 5, impressions: 500 })), ...[9, 10, 11, 12].map((n) => day("ga4", n, { sessions: 40, users: 30, conversions: 2 })), ...[11, 12, 13].map((n) => day("bing", n, { clicks: 3, impressions: 90 }))]);
    await db.insert(alerts).values({ clientId: solo.id, type: "e2e", severity: "critical", message: ALERT, day: ago(1), note: REASON });
    await db.insert(gbpReviews).values({ name: "accounts/9/locations/e2e/reviews/1", clientId: solo.id, rating: 5, reviewer: "Asha Rao", comment: "Good work. Asha", reply: "Thank you, Asha!", repliedAt: new Date(Date.now() - 3 * 86400000), createdAt: new Date(Date.now() - 4 * 86400000) });

    process.env.AI_API_KEY = ""; const off = await make();
    assert.equal(asked.length, 0);
    assert.match(off, /- \*\*Google search:\*\* 70 clicks \(no change\), shown 700 times \(no change\), average position 5\.0 \(was 5\.0\)\./);
    assert.match(off, /- \*\*Google Ads:\*\* ₹300 spent, 3 enquiries at ₹100 each\. 1\.00% of ad views led to a click\. There are no figures from the week before to compare with\./);
    // Analytics and Bing sent numbers the week before and nothing since: missing, not a fall to 0, and not left out either.
    assert.match(off, /- \*\*No data available for this week:\*\* Bing search, Website, Meta Ads\./); assert.doesNotMatch(off, /What we're improving|100\.0%/);
    assert.doesNotMatch(off, /NO DATA|do not|make no|give no|EXPLAINED|automated check/);
    assert.ok(!off.includes(REASON) && !off.includes(ALERT));

    Object.assign(process.env, { AI_API_KEY: "test", AI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1`, AI_MODEL: "test" });
    assert.equal(await make(), off, "a failed AI call gives the same text as no AI");
    const brief = asked.find((q) => /Tone plan/.test(q));
    assert.match(brief, /\nWebsite: NO DATA imported/); assert.match(brief, /\nBing: NO DATA imported/); assert.match(brief, /MENTION EACH OF THESE ONCE.*: none\.\n/);
    assert.match(brief, /Meta Ads: NO DATA imported/); assert.ok(brief.includes(`${ALERT} — EXPLAINED BY OUR TEAM: ${REASON}`), "the AI still gets its notes");
    assert.match(brief, /1 review answered \(e\.g\. Replied to a 5-star review\)\./);
    answer = "### Summary\nA steady week."; assert.equal(await make(), answer, "and what it writes is used as it is");
    answer = " "; assert.equal(await make(), off, "an empty answer is a failed one: the report never goes out without a summary");
    assert.ok((await db.query.reports.findFirst({ where: eq(reports.clientId, solo.id), orderBy: (r, { desc }) => desc(r.createdAt) })).teamSummary.length > 20);

    // First scanned in this period: a score with nothing to compare it with. Scanned before it: with the score of that time.
    const [issue] = await db.insert(seoIssues).values({ clientId: solo.id, source: "site", kind: "title_missing", severity: "high", url: "https://e2e-reports.invalid/", title: "x", firstSeen: new Date() }).returning();
    assert.match(await make(), /Site health score: \d+ out of 100, with 0 issues fixed and 1 still open\./);
    await db.update(seoIssues).set({ firstSeen: new Date(Date.now() - 40 * 86400000) }).where(eq(seoIssues.id, issue.id));
    assert.match(await make(), /Site health score: (\d+) out of 100 \(was \1\), with 0 issues fixed and 1 still open\./);

    // A report saved before this rule: clean wherever it is read, untouched where it is stored.
    const old = `### Performance summary\n- Meta Ads: NO DATA imported for this period (account not connected, no delivery, or sync pending). Do not describe this as zero performance, a failure, or a new campaign, and do not recommend actions for it.\n- Single-day automated checks flagged (daily figures): ${ALERT} — EXPLAINED BY OUR TEAM: ${REASON}`;
    const [{ id }] = (await R.listReports({ client: SOLO, status: "queue" })).reports;
    const [row] = await db.update(reports).set({ summary: old }).where(eq(reports.id, id)).returning();
    const html = await reportHtml(row, solo);
    assert.match(html, /Meta Ads: no data available for this period\./); assert.match(html, /Website \(Google Analytics\)<\/h2>(?:(?!<h2).)*No data available for this week\./s); assert.match(html, /Bing search<\/h2>(?:(?!<h2).)*No data available for this week\./s);
    // Who wrote an answered review is in the client's own report, and in nothing the AI was ever asked.
    assert.match(html, /Replied to a 5-star review from Asha Rao/); for (const q of asked) assert.doesNotMatch(q, /Asha|Rao/);
    for (const text of [html, (await R.listReports({ id })).summary]) { assert.doesNotMatch(text, /NO DATA|Do not describe|automated checks/); assert.ok(!text.includes(REASON) && !text.includes(ALERT)); }
    assert.equal((await db.query.reports.findFirst({ where: eq(reports.id, id) })).summary, old);
  } finally {
    ai.close(); for (const k of ["AI_API_KEY", "AI_BASE_URL", "AI_MODEL"]) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
    await db.delete(clients).where(eq(clients.id, solo.id)); if (toggles) await db.insert(settings).values(toggles).onConflictDoNothing();
  }
});
