import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, alerts, alertEvents, type Alert } from "./db";
import { itemsOf, nextStep, mergeEvidence, markOurs, type Checked, type ClosedHow, type Evidence, type Finding } from "./alert-recheck-rules";
import { fromMessage } from "./rank-drop-rules";
import { forgetPlanned, planFromAlert, REMOVAL_ALERTS } from "./planned-removals";
import { adminMessage, pluginMessage } from "./site-security-rules";

const CHECK = "Daily check";
type Event = { alertId: string; kind: string; by: string; note?: string | null };
const log = (e: Event[]) => (e.length ? db.insert(alertEvents).values(e) : Promise.resolve());

/** The newest alert of each kind for this client; an open one wins. */
export async function latestAlerts(clientId: string, types?: string[]): Promise<Map<string, Alert>> {
  const rows = await db.selectDistinctOn([alerts.type]).from(alerts).where(and(eq(alerts.clientId, clientId), types ? inArray(alerts.type, types.length ? types : [""]) : undefined)).orderBy(alerts.type, alerts.resolved, desc(sql`coalesce(${alerts.lastDay}, ${alerts.day})`), desc(alerts.createdAt));
  return new Map(rows.map((r) => [r.type, r]));
}

/** An explanation of the old text would mislead. It is cleared, and aiExplainedAt stays so the daily job writes a new one whatever the alert's age. */
const reword = (row: Alert, message: string) => (message === row.message ? { message } : { message, aiExplanation: null });
/** The message always describes what is still wrong, not what was wrong on the first day. */
const wording = (type: string, e: Evidence | null, fallback: string) => (!e?.items?.length ? fallback : type === "wp_new_admin" ? adminMessage(e.items) : type === "wp_plugins_changed" ? pluginMessage(e.items) : fallback);

/**
 * Saves one check: new problems open, known ones are kept up to date, ones confirmed gone close, ones that came back reopen.
 * `rows` is every kind this check covers. Returns the alerts worth an email: new, back, or seen again on a new day.
 */
export async function saveCheck(clientId: string, day: string, rows: Map<string, Alert>, x: Checked): Promise<{ alert: Alert; fresh: boolean }[]> {
  const found = new Map<string, Finding>(x.found.map((f) => [f.type, f])), out: { alert: Alert; fresh: boolean }[] = [], now = new Date();
  for (const type of new Set([...found.keys(), ...rows.keys()])) {
    const row = rows.get(type) ?? null, f = found.get(type) ?? null, still = x.still.has(type), items = x.items.get(type);
    const step = nextStep(row, { finding: f, gone: x.gone.has(type), still, day }), evidence = mergeEvidence(row, f, items), message = items?.message ?? wording(type, evidence, f?.message ?? row?.message ?? "");
    if (step === "create") {
      const [a] = await db.insert(alerts).values({ clientId, type, severity: f!.severity, message, day, lastDay: day, evidence, checkedAt: now, checkState: "still" }).onConflictDoNothing().returning();
      if (a) { await log([{ alertId: a.id, kind: "opened", by: CHECK }]); out.push({ alert: a, fresh: true }); }
      continue;
    }
    if (!row) continue;
    if (step === "refresh") {
      const newDay = (row.lastDay ?? row.day) < day;
      const [a] = await db.update(alerts).set({ severity: f!.severity, ...reword(row, message), lastDay: newDay ? day : row.lastDay ?? row.day, evidence, checkedAt: now, checkState: "still" }).where(and(eq(alerts.id, row.id), eq(alerts.resolved, false))).returning();
      if (a && newDay) out.push({ alert: a, fresh: false });
    } else if (step === "reopen") {
      // The old reason explained the last time, not this one. It stays in the history.
      const [a] = await db.update(alerts).set({ resolved: false, quiet: false, closedHow: null, closedBy: null, closedAt: null, note: null, aiExplanation: null, aiExplainedAt: null, severity: f?.severity ?? row.severity, message, lastDay: day, evidence, checkedAt: now, checkState: "still" }).where(and(eq(alerts.id, row.id), eq(alerts.resolved, true))).returning();
      if (a) { await log([{ alertId: a.id, kind: "reopened", by: CHECK, note: row.closedHow === "fixed" && !f ? "Still there when tested again." : "The problem is back." }]); out.push({ alert: a, fresh: true }); }
    } else if (step === "close") {
      const why = x.gone.get(type)!, [a] = await db.update(alerts).set({ resolved: true, closedHow: "auto", closedBy: CHECK, closedAt: now, checkedAt: now, checkState: "gone", quiet: false }).where(and(eq(alerts.id, row.id), eq(alerts.resolved, false))).returning({ id: alerts.id });
      if (a) await log([{ alertId: a.id, kind: "auto", by: CHECK, note: why }]);
    } else if (step === "unquiet") await db.update(alerts).set({ quiet: false, evidence }).where(and(eq(alerts.id, row.id), eq(alerts.quiet, true)));
    else if (!row.resolved) await db.update(alerts).set({ checkedAt: now, checkState: still ? "still" : "unknown", ...(items ? { evidence, ...(items.severity ? { severity: items.severity } : {}), ...reword(row, message) } : {}) }).where(and(eq(alerts.id, row.id), eq(alerts.resolved, false)));
    else if (items && row.quiet && row.closedHow !== "away") await db.update(alerts).set({ evidence }).where(eq(alerts.id, row.id));
  }
  return out;
}

/** A person closes alerts. "ours" also keeps the same thing from raising the alert again until it has gone away once.
 * "away" (true, but not worth doing now) stays closed until it gets worse. Its reason stays in the history: reports must not read it as the cause. Critical alerts can't be put away. */
export async function closeAlerts(rows: Alert[], how: Extract<ClosedHow, "fixed" | "ours" | "away">, by: string, note: string | null) {
  let n = 0;
  for (const a of rows) {
    if (how === "away" && a.severity === "critical") continue;
    // Pages removed on purpose are remembered one by one, so other pages going missing still raises the alert.
    const listed = how === "ours" && !a.resolved && REMOVAL_ALERTS.includes(a.type) && (await planFromAlert(a, by)) > 0 && a.type === "broken_pages";
    const [done] = await db.update(alerts).set({ resolved: true, closedHow: how, closedBy: by, closedAt: new Date(), quiet: how === "away" || how === "ours" && !listed, ...(note && how !== "away" ? { note } : {}), ...(how === "ours" ? { evidence: markOurs(a.type, a.message, a.evidence) } : {}), ...(how === "away" ? { evidence: knownNow(a) } : {}) }).where(and(eq(alerts.id, a.id), eq(alerts.resolved, false))).returning({ id: alerts.id });
    if (done) { n++; await log([{ alertId: a.id, kind: how, by, note }]); }
  }
  return n;
}

/** What was known when it was put away, also for alerts from before the evidence was kept. */
const knownNow = (a: Alert): Evidence | null => { const items = a.type === "rank_drop" ? a.evidence?.items ?? fromMessage(a.message) : itemsOf(a.type, a.message, a.evidence); return items ? { ...a.evidence, items } : a.evidence; };

/** A person opens a closed alert again. What was marked as the team's counts as a problem again. */
export async function reopenAlert(a: Alert, by: string) {
  const e = a.evidence, evidence = e?.ours?.length ? { ...e, items: [...new Set([...(e.items ?? []), ...e.ours])], ours: [] } : e;
  const [done] = await db.update(alerts).set({ resolved: false, quiet: false, closedHow: null, closedBy: null, closedAt: null, evidence }).where(and(eq(alerts.id, a.id), eq(alerts.resolved, true))).returning({ id: alerts.id });
  if (done) { await forgetPlanned(a.clientId, (p) => p.alert === a.id); await log([{ alertId: a.id, kind: "reopened", by }]); }
  return !!done;
}
