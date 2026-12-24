import "server-only";
import { and, desc, eq, gte, inArray, like, ne, or, sql } from "drizzle-orm";
import { db, adChanges, adRules, adWorkflow, alerts, clients, contentIdeas, metricsDaily, reports, tasks, type Client } from "./db";
import { getAdStandards } from "./ad-standards";
import { metricsFor, parseStandards } from "./ad-metrics";
import { missingProfile } from "./business-profile";
import { channelCondition } from "./channel-data";
import { siblingsOf } from "./client-groups";
import { isEcommerce } from "./client-reporting";
import { offers } from "./client-services";
import { daysAgo, lastMonth, today as todayIso } from "./dates";
import { adStepStates, type AdFacts, type AdStepState, type AdTicks } from "./ad-workflow-steps";

type Out = Map<string, AdStepState[]>;
/** The seven steps for each client, from what the Hub already stores. Never calls Meta or Google. */
export async function adWorkflowFor(list: Client[]): Promise<Out> {
  const out: Out = new Map(), ids = list.map((c) => c.id);
  if (!ids.length) return out;
  const today = todayIso(), month = today.slice(0, 7), first = `${month}-01`, week = daysAgo(7), prev = lastMonth().current;
  const daysInMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate(), daysGone = Number(today.slice(8)) - 1;
  const sum = (col: typeof metricsDaily.spend | typeof metricsDaily.leads | typeof metricsDaily.purchases, from: string) => sql<number>`coalesce(sum(${col}) filter (where ${metricsDaily.date} >= ${from}), 0)::float`;
  const count = sql<number>`count(*)::int`, IST = sql`at time zone 'Asia/Kolkata'`;
  const [spend, work, copy, warn, changes, ideas, rules, names, reps, rows, standards] = await Promise.all([
    db.select({
      id: metricsDaily.clientId, source: metricsDaily.source, last: sql<string>`max(${metricsDaily.date})::text`,
      spend30: sum(metricsDaily.spend, daysAgo(30)), leads30: sum(metricsDaily.leads, daysAgo(30)), buys30: sum(metricsDaily.purchases, daysAgo(30)),
      spend7: sum(metricsDaily.spend, week), leads7: sum(metricsDaily.leads, week), buys7: sum(metricsDaily.purchases, week),
      spend3: sum(metricsDaily.spend, daysAgo(3)), month: sum(metricsDaily.spend, first),
    }).from(metricsDaily).where(and(inArray(metricsDaily.clientId, ids), inArray(metricsDaily.source, ["meta", "google_ads"]), gte(metricsDaily.date, daysAgo(60)), sql`${metricsDaily.date} < ${today}`)).groupBy(metricsDaily.clientId, metricsDaily.source),
    db.select({
      id: tasks.clientId, n: count, creative: sql<number>`count(*) filter (where ${tasks.type} = 'Ad creative' and ${tasks.recurrence} = 'none')::int`,
      made: sql<number>`count(*) filter (where ${tasks.type} = 'Ad creative' and ${tasks.recurrence} = 'none' and ${tasks.status} = 'done')::int`,
    }).from(tasks).where(and(inArray(tasks.clientId, ids), inArray(tasks.service, ["meta_ads", "google_ads"]), ne(tasks.status, "cancelled"), sql`to_char(${tasks.dueDate}, 'YYYY-MM') = ${month}`)).groupBy(tasks.clientId),
    db.select({ id: contentIdeas.clientId, n: count }).from(contentIdeas).where(and(inArray(contentIdeas.clientId, ids), eq(contentIdeas.type, "ad_copy"), ne(contentIdeas.status, "dismissed"), sql`to_char(${contentIdeas.createdAt} ${IST}, 'YYYY-MM') = ${month}`)).groupBy(contentIdeas.clientId),
    db.select({ id: alerts.clientId, n: count }).from(alerts).where(and(inArray(alerts.clientId, ids), eq(alerts.resolved, false), ne(alerts.severity, "info"), sql`coalesce(${alerts.lastDay}, ${alerts.day}) >= ${week}`, or(like(alerts.type, "meta\\_%"), like(alerts.type, "gads\\_%"), like(alerts.type, "budget\\_%"), like(alerts.type, "ad\\_rule:%")))).groupBy(alerts.clientId),
    db.select({ id: adChanges.clientId, n: count }).from(adChanges).where(and(inArray(adChanges.clientId, ids), inArray(adChanges.status, ["draft", "approved"]))).groupBy(adChanges.clientId),
    db.select({ id: contentIdeas.clientId, n: count }).from(contentIdeas).where(and(inArray(contentIdeas.clientId, ids), channelCondition("paid"), eq(contentIdeas.status, "new"), ne(contentIdeas.type, "ad_copy"))).groupBy(contentIdeas.clientId),
    db.select({ id: adRules.clientId, n: count }).from(adRules).where(and(inArray(adRules.clientId, ids), ne(adRules.mode, "off"))).groupBy(adRules.clientId),
    db.select({ id: clients.id, name: clients.name, clientGroup: clients.clientGroup }).from(clients),
    db.select({ id: reports.clientId, status: reports.status }).from(reports).where(and(eq(reports.type, "monthly"), eq(reports.periodStart, prev.start))).orderBy(desc(reports.createdAt)),
    db.select().from(adWorkflow).where(inArray(adWorkflow.clientId, ids)),
    Promise.all(list.map((c) => getAdStandards(c).catch(() => ({ agency: parseStandards(null), client: parseStandards(null) })))),
  ]);
  const n = (r: { id: string | null; n: number }[], id: string) => r.find((x) => x.id === id)?.n ?? 0;
  const reportMonth = new Date(`${prev.start}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  list.forEach((c, i) => {
    const shop = isEcommerce(c), key = shop ? "cpa" : "cpl", goal = metricsFor(c.currency || "INR", standards[i].agency, standards[i].client).find((m) => m.key === key), own = c.thresholds?.cplMax || null;
    const mine = spend.filter((x) => x.id === c.id && (x.source === "meta" ? c.metaAdAccountId : c.googleAdsCustomerId)), total = (f: (x: (typeof spend)[number]) => number) => mine.reduce((a, x) => a + f(x), 0);
    const last7 = (source: string) => { const x = mine.find((r) => r.source === source); return { spend: x?.spend7 ?? 0, results: (shop ? x?.buys7 : x?.leads7) ?? 0 }; };
    const w = work.find((x) => x.id === c.id), me = names.find((x) => x.id === c.id), family = new Set(me ? siblingsOf(names, me).map((x) => x.id) : [c.id]), rep = reps.find((r) => family.has(r.id))?.status;
    const last = mine.reduce<string | null>((a, x) => (!a || x.last > a ? x.last : a), null);
    const facts: AdFacts = {
      meta: { offered: offers(c, "meta_ads"), connected: !!c.metaAdAccountId }, google: { offered: offers(c, "google_ads"), connected: !!c.googleAdsCustomerId },
      currency: c.currency || "INR", ecommerce: shop, budget: c.thresholds?.monthlyBudget || null, daysGone, projected: daysGone ? (total((x) => x.month) / daysGone) * daysInMonth : null,
      goal: goal?.good ?? null, ownGoal: standards[i].client[key]?.good !== undefined || standards[i].agency[key]?.good !== undefined, metaLimit: own ?? goal?.weak ?? null, googleLimit: own,
      missingProfile: missingProfile(c.businessProfile).length,
      spend30: total((x) => x.spend30), results30: total((x) => (shop ? x.buys30 : x.leads30)), meta7: last7("meta"), google7: last7("google_ads"), spend3: total((x) => x.spend3),
      // A paused account has no new rows, so data counts as old only when it was spending in the last 7 days.
      stale: mine.filter((x) => x.last < daysAgo(3) && x.spend7 > 0).map((x) => (x.source === "meta" ? "Meta" : "Google Ads")), lastData: last && new Date(`${last}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }), fresh: !!last && last >= daysAgo(3),
      tasks: w?.n ?? 0, creativeTasks: w?.creative ?? 0, creativeDone: w?.made ?? 0, copy: n(copy, c.id),
      alerts: n(warn, c.id), changes: n(changes, c.id), ideas: n(ideas, c.id), rules: n(rules, c.id),
      report: rep === "sent" || rep === "draft" || rep === "failed" ? rep : null, reportMonth,
    };
    out.set(c.id, adStepStates(facts, (rows.find((r) => r.clientId === c.id)?.ticks ?? {}) as AdTicks, today));
  });
  return out;
}

/** Saved in one statement, so two people ticking at once keep both ticks. */
export async function setAdTick(clientId: string, id: string, mark: "done" | "skip" | "clear", by: string) {
  if (mark === "clear") { await db.update(adWorkflow).set({ ticks: sql`${adWorkflow.ticks} - ${id}::text`, updatedAt: new Date() }).where(eq(adWorkflow.clientId, clientId)); return; }
  const tick = { [id]: { at: new Date().toISOString(), by: by.slice(0, 60), ...(mark === "skip" ? { skip: true } : {}) } };
  await db.insert(adWorkflow).values({ clientId, ticks: tick }).onConflictDoUpdate({ target: adWorkflow.clientId, set: { ticks: sql`${adWorkflow.ticks} || ${JSON.stringify(tick)}::jsonb`, updatedAt: new Date() } });
}
