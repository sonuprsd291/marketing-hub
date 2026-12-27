import "server-only";
import { and, eq, gt, inArray, isNotNull, lt, lte, ne, sql, type AnyColumn } from "drizzle-orm";
import { db, adChanges, alertEvents, alerts, clients, contentIdeas, creatorCollabs, creatorMessages, jobRuns, notifyEvents, reports, seoChanges, socialPosts, tasks } from "./db";
import { getSetting, setSetting } from "./settings";
import { today } from "./dates";
import { OPEN_STATUSES } from "./task-rules";
import { ideaOnly } from "./idea-queue";
import { hasPermission } from "./permissions";
import { activeDevices, sendTo, type Transport } from "./push";
import { compose, featureAllowed, featureOn, scanWindow, NOTIFY_KINDS, type NotifyKind, type NotifyRow, type PushMessage } from "./notify-rules";

const MARK = "notify_last_run", TASK_DAY = "notify_tasks_day", TASK_HOUR = 9;
const istHour = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(d));

/** Everything new in the window, by kind. */
async function collect({ since, until }: { since: Date; until: Date }): Promise<Partial<Record<NotifyKind, NotifyRow[]>>> {
  const within = (c: AnyColumn) => and(gt(c, since), lte(c, until));
  const who = { clientId: clients.id, client: clients.name }, n = sql<number>`count(*)::int`;
  const [alert, website, ads, post, posted, postFailed, creator, seen, report, idea, job] = await Promise.all([
    db.selectDistinct({ ...who, id: alerts.id, detail: alerts.message }).from(alertEvents).innerJoin(alerts, eq(alerts.id, alertEvents.alertId)).innerJoin(clients, eq(clients.id, alerts.clientId))
      .where(and(within(alertEvents.at), inArray(alertEvents.kind, ["opened", "reopened"]), eq(alerts.resolved, false), ne(alerts.severity, "info"))),
    db.select({ ...who, n }).from(seoChanges).innerJoin(clients, eq(clients.id, seoChanges.clientId)).where(and(within(seoChanges.createdAt), eq(seoChanges.status, "draft"))).groupBy(clients.id),
    db.select({ ...who, n }).from(adChanges).innerJoin(clients, eq(clients.id, adChanges.clientId)).where(and(within(adChanges.createdAt), eq(adChanges.status, "draft"))).groupBy(clients.id),
    db.select({ ...who, n }).from(socialPosts).innerJoin(clients, eq(clients.id, socialPosts.clientId)).where(and(within(socialPosts.createdAt), eq(socialPosts.status, "draft"))).groupBy(clients.id),
    db.select({ ...who, n }).from(socialPosts).innerJoin(clients, eq(clients.id, socialPosts.clientId)).where(and(within(socialPosts.publishedAt), eq(socialPosts.status, "published"))).groupBy(clients.id),
    // failed_at is set when the last try ended; older rows only have their planned time.
    db.select({ ...who, n }).from(socialPosts).innerJoin(clients, eq(clients.id, socialPosts.clientId)).where(and(sql`coalesce(${socialPosts.failedAt}, ${socialPosts.scheduledAt}) > ${since.toISOString()}::timestamptz`, sql`coalesce(${socialPosts.failedAt}, ${socialPosts.scheduledAt}) <= ${until.toISOString()}::timestamptz`, eq(socialPosts.status, "failed"))).groupBy(clients.id),
    db.select({ ...who, n }).from(creatorMessages).innerJoin(creatorCollabs, eq(creatorCollabs.id, creatorMessages.collabId)).innerJoin(clients, eq(clients.id, creatorCollabs.clientId)).where(and(within(creatorMessages.createdAt), eq(creatorMessages.status, "draft"))).groupBy(clients.id),
    db.select({ ...who, kind: notifyEvents.kind, n: sql<number>`sum(${notifyEvents.n})::int` }).from(notifyEvents).innerJoin(clients, eq(clients.id, notifyEvents.clientId)).where(within(notifyEvents.at)).groupBy(clients.id, notifyEvents.kind),
    db.select({ ...who, n }).from(reports).innerJoin(clients, eq(clients.id, reports.clientId)).where(and(within(reports.createdAt), eq(reports.status, "draft"))).groupBy(clients.id),
    db.select({ ...who, n }).from(contentIdeas).innerJoin(clients, eq(clients.id, contentIdeas.clientId)).where(and(within(contentIdeas.createdAt), eq(contentIdeas.status, "new"), ideaOnly())).groupBy(clients.id),
    // The job's own message can hold technical detail, so only its name is sent.
    db.select({ detail: jobRuns.job, n }).from(jobRuns).where(and(within(jobRuns.finishedAt), eq(jobRuns.status, "error"))).groupBy(jobRuns.job),
  ]);
  return { alert: alert.map((a) => ({ ...a, n: 1 })), website, ads, post, posted, postFailed, creator, lead: seen.filter((e) => e.kind === "lead"), review: seen.filter((e) => e.kind === "review"), report, idea, job };
}

/** Tasks due or late, per person. Once a day, from 9:00 IST. */
async function dueTasks(now: Date): Promise<Map<string, PushMessage>> {
  const day = today(), out = new Map<string, PushMessage>();
  if (istHour(now) < TASK_HOUR || (await getSetting(TASK_DAY)) === day) return out;
  await setSetting(TASK_DAY, day);
  const rows = await db.select({ userId: tasks.assigneeId, clientId: tasks.clientId, client: clients.name, title: tasks.title }).from(tasks).leftJoin(clients, eq(clients.id, tasks.clientId))
    .where(and(isNotNull(tasks.assigneeId), inArray(tasks.status, OPEN_STATUSES), lte(tasks.dueDate, day)));
  for (const id of new Set(rows.map((r) => r.userId!))) {
    const m = compose("task", rows.filter((r) => r.userId === id).map((r) => ({ clientId: r.clientId, client: r.client, n: 1, detail: r.title })));
    if (m) out.set(id, m);
  }
  return out;
}

/** Sends what is new since the last run to everyone who wants it. Runs with the 15-minute publish job. */
export async function runNotifications(now = new Date(), transport?: Transport): Promise<{ sent: number; errors: string[] }> {
  const span = scanWindow(await getSetting(MARK), now), devices = await activeDevices();
  // The mark moves first: if a run is cut off, people miss a notification instead of getting it twice.
  await setSetting(MARK, (span?.until ?? now).toISOString());
  await db.delete(notifyEvents).where(lt(notifyEvents.at, new Date(now.getTime() - 7 * 86400000)));
  if (!devices.length) return { sent: 0, errors: [] };
  const found = span ? await collect(span) : {}, mine = await dueTasks(now);
  const messages = (Object.entries(found) as [NotifyKind, NotifyRow[]][]).flatMap(([kind, rows]) => { const m = compose(kind, rows); return m ? [{ feature: NOTIFY_KINDS[kind].feature, m }] : []; });
  const failed = new Map<string, number>();
  let sent = 0;
  await Promise.all(devices.map(async (d) => {
    const task = mine.get(d.userId);
    for (const { feature, m } of [...messages, ...(task ? [{ feature: "tasks" as const, m: task }] : [])]) {
      if (!featureOn(d.prefs, feature) || !featureAllowed(feature, (p) => hasPermission(d.role, p))) continue;
      try { if ((await sendTo(d, m, transport)) === "gone") return; sent++; }
      catch (e) { const why = e instanceof Error ? e.message : "failed"; failed.set(why, (failed.get(why) ?? 0) + 1); }
    }
  }));
  return { sent, errors: [...failed].map(([why, x]) => `${x} not delivered (${why})`) };
}
