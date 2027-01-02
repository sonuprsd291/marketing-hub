/**
 * City searches, review insights, competitor notes and the report section, against a real Postgres with a stand-in for the AI.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:local-growth
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { and, eq } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clientIntegrations, clients, crmLeads, gbpChecks, gbpDaily, gbpInsights, gbpReviews, gscFactDays, gscFacts, localCompetitorChecks, localCompetitors, tasks, users } from "../lib/db/schema.ts";
import { saveLink } from "../lib/client-integrations.ts";
import { daysAgo, prettyDate } from "../lib/dates.ts";
import { configOf } from "../lib/gbp-locations-rules.ts";
import { addCompetitor, addComplaintTask, competitorNotes, customerNotes, localReport, localSearches, readReviews, removeCompetitor, reportSearches, reviewInsights, saveFigures, tidyInsights } from "../lib/local-growth.ts";
import { buildReportData, reportHtml } from "../lib/jobs/reports.ts";
import { pageLeadsFor } from "../lib/page-leads.ts";

const NAME = "E2E local growth", loc = (id) => `accounts/9/locations/${id}`, range = (a, b) => ({ start: daysAgo(a), end: daysAgo(b) });
let c, other, user, ai, asked = [];
const answer = { praise: [{ theme: "Same day repair", reviews: [1, 2, 3], quote: "invented words here" }], complaints: [{ theme: "Slow replies", reviews: [6], quote: "no reply", fix: "Answer within an hour." }], phrases: ["same day repair"] };

before(async () => {
  ai = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { asked.push(JSON.parse(b).messages.map((m) => m.content).join("\n")); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: "stop" }], usage: {} })); }); });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { AI_API_KEY: "test", AI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1`, AI_MODEL: "test" });
  for (const n of [NAME, `${NAME} 2`]) await db.delete(clients).where(eq(clients.name, n));
  await db.delete(users).where(eq(users.email, "local-growth@example.com"));
  [user] = await db.insert(users).values({ email: "local-growth@example.com", passwordHash: "x", role: "admin" }).returning();
  [c, other] = await db.insert(clients).values([{ name: NAME, active: true, website: "https://care.example" }, { name: `${NAME} 2`, active: true }]).returning();
  await saveLink(c.id, "gbp", configOf([{ location: loc("1"), title: "Care", address: "1 Road, Uttam Nagar, Delhi, Delhi", rating: "4.80", reviewCount: "320" }, { location: loc("2"), title: "Care", address: "2 Lane, Pune, Maharashtra", rating: "4.50", reviewCount: "40" }]));
  for (let d = 3; d <= 80; d++) await db.insert(gbpDaily).values(["1", "2"].map((l) => ({ clientId: c.id, location: l, date: daysAgo(d), views: 10, calls: d <= 32 ? 2 : 1, websiteClicks: 1, directions: 1 })));
  await db.insert(gbpReviews).values([[5, "Really same day repair, thanks"], [5, "Got same day repair in Delhi"], [5, "same day repair again, call 98765 43210"], [5, "Kind staff and fair price"], [4, "Good work on my Dell"], [2, "Sent messages, no reply for a week. Surname"], [5, null]].map(([rating, comment], i) => ({ name: `${loc(i === 5 ? "2" : "1")}/reviews/${i}`, clientId: c.id, reviewer: `Person ${i} Surname`, rating, comment, createdAt: new Date(Date.now() - (i + 2) * 86400000) })));
  const f = (d, query, page, clicks, impressions, position) => ({ clientId: c.id, date: daysAgo(d), query, page, clicks, impressions, positionSum: position * impressions });
  await db.insert(gscFacts).values([f(5, "laptop repair near me", "", 4, 50, 6), f(5, "laptop repair near me", "https://care.example/#top", 4, 50, 6), f(35, "laptop repair near me", "", 1, 50, 9), f(6, "laptop repair pune", "", 1, 20, 12), f(6, "laptop repair pune", "https://care.example/", 1, 20, 12), f(6, "laptop repair", "", 9, 90, 3)]);
  await db.insert(gscFactDays).values(Array.from({ length: 70 }, (_, i) => ({ clientId: c.id, date: daysAgo(i + 3) })));
});
after(async () => { ai.close(); for (const n of [NAME, `${NAME} 2`]) await db.delete(clients).where(eq(clients.name, n)); await db.delete(users).where(eq(users.id, user.id)); });

test("near me and city searches, with the page that ranks and a fair comparison", async () => {
  const r = await localSearches(c, range(30, 1), range(60, 31));
  assert.deepEqual(r.fair.cur, range(30, 3)); assert.equal(r.fair.days, 28);
  assert.deepEqual(r.groups.map((g) => [g.place, g.clicks, g.position, g.before, g.page]), [["", 4, 6, 9, "https://care.example/"], ["Pune", 1, 12, null, "https://care.example/"]]);
  assert.deepEqual(r.unseen, ["Delhi", "Uttam Nagar"]); assert.equal(r.groups[1].hasPage, true, "no sitemap read yet, so nothing is claimed about missing pages");
  assert.equal(r.compared, true); assert.deepEqual(r.groups.map((g) => g.prevClicks), [1, 0]);
  const early = await localSearches(c, range(30, 1), range(100, 71)); // only 2 of those days are stored
  assert.equal(early.compared, false); assert.deepEqual(early.groups.map((g) => [g.clicks, g.prevClicks]), [[4, null], [1, null]]);
  assert.equal((await localSearches(other, range(30, 1), range(60, 31))).fair, null);
});
test("the report section compares equal days and splits branches", async () => {
  const l = await localReport(c, range(30, 1), range(60, 31));
  assert.equal(l.days, 28); assert.equal(l.cur.calls, 112); assert.equal(l.prev.calls, 28 * 2);
  assert.equal(l.newReviews, 7); assert.equal(l.rating.n, 360); assert.deepEqual(l.branches.map((b) => [b.cur.calls, b.newReviews]), [[56, 6], [56, 1]]);
  assert.equal(await localReport(other, range(30, 1), range(60, 31)), undefined);
  const data = await buildReportData(c, "weekly"); assert.equal(data.local.days, 7); assert.equal(data.local.period.end, daysAgo(4));
});
const day = (n) => new Date(Date.now() - n * 86400000), utcDay = (n) => prettyDate(day(n).toISOString().slice(0, 10));
const linkAs = async (provider, config, state) => { await saveLink(other.id, provider, config); await db.update(clientIntegrations).set({ lastError: null, ...state }).where(and(eq(clientIntegrations.clientId, other.id), eq(clientIntegrations.provider, provider))); };
test("reviews nobody read are unknown in the report, not 0", async () => {
  const place = (id, o) => ({ location: loc(id), title: "Acme", address: "", ...o }), DOWN = { lastError: "No access." };
  const said = async (places, state) => { await linkAs("gbp", configOf(places), state); const l = await localReport(other, range(30, 1), range(60, 31)); return [l.newReviews, l.prevReviews, l.reviewsMissing, l.branches.map((b) => b.newReviews)]; };
  await db.insert(gbpDaily).values(["3", "4"].flatMap((l) => Array.from({ length: 70 }, (_, i) => ({ clientId: other.id, location: l, date: daysAgo(i + 3), views: 10, calls: 1, websiteClicks: 1, directions: 1 }))));
  try {
    assert.deepEqual(await said([place("3", { error: "No access." })], { lastSyncAt: null, ...DOWN }), [null, null, "Reviews could not be read", []], "calls and views load, the reviews do not");
    assert.deepEqual(await said([place("3", { reviewCount: "0" })], { lastSyncAt: day(0) }), [0, 0, undefined, []], "read, and there were none");
    assert.deepEqual(await said([place("3", { reviewCount: "1" })], { lastSyncAt: day(12), ...DOWN }), [null, 0, `Reviews after ${prettyDate(daysAgo(12))} can be missing`, []]);
    await db.insert(gbpReviews).values({ name: `${loc("3")}/reviews/x`, clientId: other.id, rating: 4, createdAt: day(20) });
    assert.deepEqual(await said([place("3", { reviewCount: "1" })], { lastSyncAt: day(12), ...DOWN }), [1, 0, `Reviews after ${prettyDate(daysAgo(12))} can be missing`, []]);
    assert.deepEqual(await said([place("3", { reviewCount: "1" }), place("4", { error: "No access." })], { lastSyncAt: day(0) }), [1, null, "Reviews could not be read for 1 of 2 branches", [1, null]], "none before is not known either");
    const [x] = (await addCompetitor(other.id, "3", "Rival", "", { rating: 4.6, reviews: 500 }), (await competitorNotes(other.id)).branches[0].rows);
    await db.insert(localCompetitorChecks).values({ competitorId: x.id, month: "2020-01", rating: 4.5, reviews: 450, checkedAt: day(10) });
    const mine = async (o, state) => { await linkAs("gbp", configOf([place("3", o)]), state); const b = (await competitorNotes(other.id)).branches[0]; return [b.own, b.rows[0].gap.gained.mine]; }, one = { avg: 4, n: 1 };
    assert.deepEqual([await mine({ reviewCount: "1", rating: "4.00" }, { lastSyncAt: day(0) }), await mine({ reviewCount: "1", rating: "4.00" }, { lastSyncAt: day(5), ...DOWN })], [[one, 0], [one, null]], "no new review since the last figures, read and not read");
    assert.deepEqual([await mine({ reviewCount: "0" }, { lastSyncAt: day(0) }), await mine({}, { lastSyncAt: day(0) }), await mine({ error: "No access." }, { lastSyncAt: null, ...DOWN })], [[{ avg: null, n: 0 }, 0], [{ avg: null, n: 0 }, 0], [null, null]], "read and none yet is 0 reviews");
  } finally { for (const t of [gbpReviews, gbpDaily, localCompetitors, clientIntegrations]) await db.delete(t).where(eq(t.clientId, other.id)); }
});
test("enquiries by page: days the Business Suite was not read are missing, not without enquiries", async () => {
  const lead = (d) => ({ clientId: other.id, origin: "dbs_suite", externalId: `e2e-${d}`, createdAt: day(d), channel: "seo", stageType: "open", landingPath: "/page" });
  const said = async (state) => { await linkAs("dbs_suite", { url: "https://suite.invalid" }, state); const p = await pageLeadsFor(other, range(30, 1), range(60, 31)); return [p.total, p.prevTotal, p.known, p.missing]; };
  await db.insert(crmLeads).values([35, 40, 50].map(lead));
  try {
    assert.deepEqual(await said({ lastSyncAt: day(0) }), [0, 3, undefined, undefined], "read, and there were none");
    assert.deepEqual(await said({ lastSyncAt: day(12), lastError: "No access." }), [0, 3, undefined, `Enquiries after ${utcDay(12)} can be missing`]);
    assert.deepEqual((await said({ lastSyncAt: day(34), lastError: "No access." }))[2], { now: false, before: true });
    await db.insert(crmLeads).values(lead(20));
    assert.deepEqual(await said({ lastSyncAt: day(12) }), [1, 3, undefined, `Enquiries after ${utcDay(12)} can be missing`]);
    assert.deepEqual(await said({ lastSyncAt: null, lastError: "No access." }), [1, 3, undefined, "Some enquiries can be missing"], "never read: these are from the address it had before");
  } finally { for (const t of [crmLeads, clientIntegrations]) await db.delete(t).where(eq(t.clientId, other.id)); }
});
test("the month's searches appear when a report is shown and are never saved in it", async () => {
  const month = daysAgo(40).slice(0, 7), period = { start: `${month}-01`, end: `${month}-28` };
  await db.insert(gbpChecks).values({ clientId: c.id, location: "1", keywordsAt: new Date(), keywords: { month, previousMonth: month, rows: [{ keyword: "laptop repair uttam nagar", people: 210, under: null, before: null }] } });
  assert.equal((await reportSearches(c.id, period)).lists[0].rows[0].people, "210");
  const local = await localReport(c, range(30, 1), range(60, 31)), data = { type: "monthly", client: { name: NAME, currency: "INR", website: null }, period, previous: period, seoPeriod: period, social: { published: 0 }, alerts: [], local }, r = { clientId: c.id, data, summary: "" };
  assert.match(await reportHtml(r, c), /laptop repair uttam nagar/); assert.ok(!JSON.stringify(r.data).includes("uttam nagar"));
  await db.update(gbpChecks).set({ keywordsAt: new Date(Date.now() - 31 * 86400000) }).where(eq(gbpChecks.clientId, c.id));
  assert.equal(await reportSearches(c.id, period), undefined);
});
test("reviews are sorted by AI without names or numbers, and counted by the Hub", async () => {
  assert.equal((await reviewInsights(c.id)).written, 6);
  const d = await readReviews(c);
  assert.doesNotMatch(asked.at(-1), /Surname|98765/);
  assert.equal(d.praise[0].count, 3); assert.notEqual(d.praise[0].quote, "invented words here"); assert.equal(d.complaints[0].quote, "Sent messages, no reply for a week. [name]", "too short to quote: the whole review instead, without who signed it");
  assert.doesNotMatch(JSON.stringify((await reviewInsights(c.id)).data), /Surname|98765/, "nor in what is saved");
  // Saved before names were taken out: clean wherever it is read, untouched where it is stored.
  const old = { read: d.read, praise: d.praise, complaints: [{ ...d.complaints[0], quote: "no reply for a week. Surname" }], phrases: d.phrases };
  await db.update(gbpInsights).set({ data: old }).where(eq(gbpInsights.clientId, c.id));
  assert.equal((await reviewInsights(c.id)).data.complaints[0].quote, "no reply for a week. [name]");
  assert.deepEqual((await db.select().from(gbpInsights).where(eq(gbpInsights.clientId, c.id)))[0].data, old);
  assert.match(await customerNotes(c.id), /Same day repair/); assert.equal(await customerNotes(other.id), "");
  await assert.rejects(readReviews(other), /At least 5/);
});
test("a complaint becomes one internal task", async () => {
  await addComplaintTask(c, "Slow replies", user.id); await assert.rejects(addComplaintTask(c, "Slow replies", user.id), /already/); await assert.rejects(addComplaintTask(c, "Nope", user.id));
  const [t, ...rest] = await db.select().from(tasks).where(eq(tasks.clientId, c.id));
  assert.equal(rest.length, 0); assert.equal(t.clientVisible, false); assert.match(t.description, /“no reply for a week\. \[name\]”\n\nIdea: Answer within an hour/);
});
test("themes are dropped after 30 days", async () => {
  await db.update(gbpInsights).set({ createdAt: new Date(Date.now() - 31 * 86400000) }).where(eq(gbpInsights.clientId, c.id));
  assert.equal((await reviewInsights(c.id)).data, null); await tidyInsights();
  assert.equal((await db.select().from(gbpInsights).where(eq(gbpInsights.clientId, c.id))).length, 0);
});
test("competitors: three per branch, one entry a month, and only the client's own", async () => {
  const add = await Promise.allSettled(["A", "B", "C", "D"].map((n) => addCompetitor(c.id, "1", `Rival ${n}`, "", { rating: 4.6, reviews: 500 })));
  assert.equal(add.filter((x) => x.status === "fulfilled").length, 3);
  await assert.rejects(addCompetitor(c.id, "77", "X", "", null), /isn't linked/);
  const [x, y] = (await competitorNotes(c.id)).branches[0].rows;
  await db.insert(localCompetitorChecks).values({ competitorId: x.id, month: "2020-01", rating: 4.5, reviews: 450, checkedAt: new Date(Date.now() - 30 * 86400000) });
  await saveFigures(c.id, [{ id: x.id, rating: 4.7, reviews: 510 }]); await saveFigures(c.id, [{ id: x.id, rating: 4.7, reviews: 512 }]);
  const b = (await competitorNotes(c.id)).branches[0], g = b.rows.find((r) => r.id === x.id).gap;
  assert.equal(g.reviewGap, -192); assert.deepEqual([g.gained.theirs, g.gained.mine], [62, 6]); assert.equal(b.due, false); assert.equal(b.full, true);
  await assert.rejects(saveFigures(other.id, [{ id: x.id, rating: 1, reviews: 1 }])); await removeCompetitor(other.id, y.id);
  assert.equal((await db.select().from(localCompetitors).where(eq(localCompetitors.clientId, c.id))).length, 3);
  await removeCompetitor(c.id, y.id); assert.equal((await competitorNotes(c.id)).branches[0].rows.length, 2);
});
