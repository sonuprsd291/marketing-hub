/**
 * The off-page list against a real Postgres, with stand-ins for other websites (nothing leaves the machine).
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:offpage
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../lib/db/index.ts";
import { clients, offpageLinks, rankKeywords, serpResults, taskLogs, tasks, users, workLogs } from "../lib/db/schema.ts";
import { addBuilt, addSite, checkLink, fillJobs, markBuilt, offpageList, putBack, skipSite } from "../lib/offpage.ts";
import { changeTaskStatus, taskToday } from "../lib/tasks.ts";
import { allWorkFor } from "../lib/report-work.ts";

const A = "E2E offpage A", B = "E2E offpage B", today = taskToday(), range = { start: today, end: today };
let a, b, u, task;
const jobs = async (c) => (await offpageList(c, u.id)).jobs;
const job = async (c, domain) => (await jobs(c)).find((j) => j.domain === domain);
const entry = async () => (await db.select().from(taskLogs).where(and(eq(taskLogs.taskId, task.id), eq(taskLogs.kind, "work"), eq(taskLogs.day, today))));
const site = (html, status = 200) => async (url) => Object.defineProperty(new Response(html, { status }), "url", { value: String(url) });

before(async () => {
  await db.delete(clients).where(inArray(clients.name, [A, B]));
  await db.delete(users).where(eq(users.email, "e2e-offpage@example.test"));
  [u] = await db.insert(users).values({ email: "e2e-offpage@example.test", name: "T", passwordHash: "x", role: "editor" }).returning();
  [a, b] = await db.insert(clients).values([{ name: A, website: "https://e2e-a.test", industry: "Packaging" }, { name: B, website: "https://e2e-b.test", industry: "packaging", currency: "USD" }]).returning();
  const [k] = await db.insert(rankKeywords).values({ clientId: a.id, keyword: "paper cups", main: true, targetUrl: "https://e2e-a.test/cups" }).returning();
  await db.insert(serpResults).values([{ keywordId: k.id, date: today, domain: "dir.indiamart.com", position: 1, url: "https://dir.indiamart.com/cups" }, { keywordId: k.id, date: today, domain: "e2e-blog.test", position: 2, url: "https://e2e-blog.test/blog/cups" }]);
  [task] = await db.insert(tasks).values({ clientId: a.id, title: "Link building", service: "seo", type: "Backlinks / off-page", recurrence: "daily", target: 2, dueDate: today, startDate: today, assigneeId: u.id }).returning();
  await db.insert(workLogs).values([{ userId: u.id, clientId: a.id, day: "2026-12-01", service: "seo", note: "Built a backlink", link: "https://e2e-old.test/p#x" }, { userId: u.id, clientId: a.id, day: "2026-12-01", service: "seo", note: "Backlink sheet", link: "https://docs.google.com/x" }]);
});
after(async () => { await db.delete(clients).where(inArray(clients.id, [a.id, b.id])); await db.delete(users).where(eq(users.id, u.id)); await db.$client?.end?.(); });

test("filling reads the client's Google results and earlier links, and running it again adds nothing", async () => {
  assert.ok(await fillJobs(a) > 2);
  const list = await offpageList(a, u.id);
  assert.deepEqual(list.jobs.slice(0, 2).map((j) => j.domain), ["indiamart.com", "e2e-blog.test"]);
  assert.equal(list.jobs[0].targetUrl, "https://e2e-a.test/"); assert.equal(list.jobs[1].targetUrl, "https://e2e-a.test/cups");
  assert.deepEqual(list.built.map((x) => x.liveUrl), ["https://e2e-old.test/p"]);
  assert.equal(list.target, 2); assert.equal(await fillJobs(a), 0);
  await Promise.all([fillJobs(b), fillJobs(b)]);
});
test("saving links fills one entry on the task, and the daily task moves on when the target is met", async () => {
  const one = await job(a, "indiamart.com"), two = await job(a, "e2e-blog.test");
  assert.equal((await markBuilt(a, one.id, "https://dir.indiamart.com/e2e-a", u.id)).logged, "Link building");
  assert.equal((await entry())[0].outcome, "partial");
  await assert.rejects(markBuilt(a, one.id, "https://dir.indiamart.com/other", u.id), /already finished/);
  await markBuilt(a, two.id, "https://e2e-blog.test/p", u.id);
  const [e, ...more] = await entry();
  assert.equal(more.length, 0); assert.equal(e.links.length, 2); assert.equal(e.doneCount, 2); assert.equal(e.outcome, "done");
  assert.ok((await db.query.tasks.findFirst({ where: eq(tasks.id, task.id) })).dueDate > today);
  // Marking it done by hand as well does not add a second line to the day.
  await changeTaskStatus(await db.query.tasks.findFirst({ where: eq(tasks.id, task.id) }), "done", u.id);
  assert.equal((await entry()).length, 1);
  const w = await allWorkFor(a.id, range);
  assert.equal(w.groups.find((g) => g.key === "ongoing").items[0].links.length, 2);
  assert.equal(w.groups.some((g) => g.key === "links"), false, "not listed twice");
});
test("a link saved by mistake leaves the task's entry and goes back on the list", async () => {
  const r = (await offpageList(a, u.id)).built.find((x) => x.domain === "e2e-blog.test");
  await putBack(a, r.id);
  assert.ok(await job(a, "e2e-blog.test")); assert.equal((await entry())[0].doneCount, 1);
  const old = (await offpageList(a, u.id)).built.find((x) => x.source === "logged");
  await putBack(a, old.id); await fillJobs(a);
  assert.ok(!(await offpageList(a, u.id)).built.some((x) => x.source === "logged"), "not read from the log again");
});
test("without a task, built links are in the client report until they are lost", async () => {
  await addBuilt(b, "https://e2e-news.test/p", "", "", u.id);
  await assert.rejects(addBuilt(b, "https://e2e-news.test/p", "", "", u.id), /already/);
  const links = async () => (await allWorkFor(b.id, range))?.groups.find((g) => g.key === "links")?.items.length ?? 0;
  assert.equal(await links(), 1);
  const [r] = (await offpageList(b, u.id)).built;
  assert.equal(await checkLink(r.id, site('<a href="https://e2e-b.test/">B</a>')), "live");
  assert.equal(await checkLink(r.id, site("", 404)), "live"); assert.equal(await checkLink(r.id, site("", 503)), "live");
  assert.equal(await checkLink(r.id, site("", 404)), "gone"); assert.equal(await links(), 0);
  assert.equal(await checkLink(r.id, site('<a href="https://e2e-b.test/">B</a>')), "live"); assert.equal(await links(), 1);
});
test("a site that worked for one client is offered to another, unless it is blocked for everyone", async () => {
  await db.delete(offpageLinks).where(and(eq(offpageLinks.clientId, a.id), eq(offpageLinks.status, "todo")));
  await fillJobs(a);
  const j = await job(a, "e2e-news.test"); assert.ok(j, "same industry"); assert.match(j.why, /another client/);
  await addSite(b, "e2e-blog.test", "guest"); assert.equal((await jobs(b))[0].domain, "e2e-blog.test");
  await assert.rejects(addSite(b, "e2e-blog.test", "guest"), /already/); await assert.rejects(addSite(b, "e2e-b.test", "guest"), /can't hold/);
  await skipSite(a, j.id, "poor"); await db.delete(offpageLinks).where(and(eq(offpageLinks.clientId, a.id), eq(offpageLinks.status, "skipped"), eq(offpageLinks.source, "found"), eq(offpageLinks.skipReason, "not_fit")));
  await fillJobs(a); assert.equal(await job(a, "e2e-news.test"), undefined);
});
test("one client's rows can't be changed through another client", async () => {
  const j = (await jobs(a))[0];
  await assert.rejects(skipSite(b, j.id, "have"), /no longer on the list/); await assert.rejects(markBuilt(b, j.id, `https://${j.domain}/x`, u.id), /no longer/);
});
