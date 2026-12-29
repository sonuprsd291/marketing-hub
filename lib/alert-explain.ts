import "server-only";
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { db, alerts, clients, adChanges, seoChanges, type Client } from "./db";
import { aiJson, brandContext } from "./ai";
import { learnedContext } from "./ai-learning";
import { aiFeatureOn } from "./ai-features";
import { daysAgo } from "./dates";
import { getSetting, setSetting } from "./settings";
import { pickAlertsToExplain, pickExamples, explainPrompt, parseExplanation, storeExplanation, EXPLAIN_SYSTEM, DAILY_EXPLAIN_CAP, type ExplainAlert, type PastNote } from "./alert-explain-rules";

/** What changed for the client in the last 14 days: applied ad and website changes. Titles only, never personal data. */
async function recentChanges(clientId: string): Promise<string[]> {
  const since = new Date(Date.now() - 14 * 86400000);
  const [ads, site] = await Promise.all([
    db.select({ platform: adChanges.platform, title: adChanges.title, at: adChanges.appliedAt }).from(adChanges)
      .where(and(eq(adChanges.clientId, clientId), isNotNull(adChanges.appliedAt), gte(adChanges.appliedAt, since))).orderBy(desc(adChanges.appliedAt)).limit(10),
    db.select({ field: seoChanges.field, url: seoChanges.url, at: seoChanges.appliedAt }).from(seoChanges)
      .where(and(eq(seoChanges.clientId, clientId), isNotNull(seoChanges.appliedAt), gte(seoChanges.appliedAt, since))).orderBy(desc(seoChanges.appliedAt)).limit(10),
  ]);
  const day = (d: Date | null) => d ? d.toISOString().slice(0, 10) : "";
  return [
    ...ads.map((a) => `${day(a.at)} ${a.platform === "google_ads" ? "Google Ads" : a.platform === "merchant" ? "Google Shopping" : "Meta Ads"}: ${a.title}`),
    ...site.map((s) => `${day(s.at)} Website ${s.field} changed on ${s.url}`),
  ];
}

async function pastNotes(clientId: string): Promise<PastNote[]> {
  const rows = await db.select({ type: alerts.type, message: alerts.message, note: alerts.note }).from(alerts)
    .where(and(eq(alerts.clientId, clientId), isNotNull(alerts.note))).orderBy(desc(alerts.createdAt)).limit(40);
  return rows.filter((r): r is PastNote => !!r.note);
}

/** Explains one alert and saves it. Throws when AI fails or answers badly; nothing is saved then. */
export async function explainAlert(a: ExplainAlert, c: Client) {
  const [changes, past] = await Promise.all([recentChanges(c.id), pastNotes(c.id)]);
  // Small task: light model, compact profile, and the same alert with the same facts is never paid for twice.
  const raw = await aiJson<unknown>(EXPLAIN_SYSTEM, explainPrompt(a, brandContext(c, { compact: true }), changes, pickExamples(a, past)) + (await learnedContext(c.id, "alert_explainer")), 400, { timeoutMs: 60000, light: true, cacheHours: 24, feature: "Alert explainer" });
  const e = parseExplanation(raw);
  if (!e) throw new Error("The AI answer could not be used.");
  await db.update(alerts).set({ aiExplanation: storeExplanation(e), aiExplainedAt: new Date() }).where(and(eq(alerts.id, a.id), eq(alerts.message, a.message)));
  return e;
}

const CLEARED = "alert_explanations_match_text";
/** Once: explanations saved before they followed the text. Every check that rewords an alert also saves when it ran, so an explanation older than the last check may be about something else. The day the alert was last seen says less: a retest can change the text without it. */
export async function clearOldExplanations() {
  if (await getSetting(CLEARED)) return;
  await db.update(alerts).set({ aiExplanation: null }).where(and(eq(alerts.resolved, false), isNotNull(alerts.aiExplanation), gt(alerts.checkedAt, alerts.aiExplainedAt)));
  await setSetting(CLEARED, new Date().toISOString());
}

/** Daily job: explains new open alerts and again those whose text changed (critical first, then whoever waited longest), capped. One alert's failure never stops the rest. */
export async function explainOpenAlerts(clientIds: string[]): Promise<{ explained: number; errors: string[] }> {
  await clearOldExplanations();
  if (!clientIds.length || !(await aiFeatureOn("alert_explainer"))) return { explained: 0, errors: [] };
  const open = await db.select().from(alerts)
    .where(and(inArray(alerts.clientId, clientIds), eq(alerts.resolved, false), isNull(alerts.note), isNull(alerts.aiExplanation), or(gte(alerts.day, daysAgo(3)), isNotNull(alerts.aiExplainedAt))))
    .orderBy(desc(alerts.createdAt)).limit(200);
  const pick = pickAlertsToExplain(open, DAILY_EXPLAIN_CAP);
  if (!pick.length) return { explained: 0, errors: [] };
  const byId = new Map((await db.select().from(clients).where(inArray(clients.id, [...new Set(pick.map((a) => a.clientId))]))).map((c) => [c.id, c]));
  let explained = 0;
  const errors: string[] = [];
  for (const a of pick) {
    const c = byId.get(a.clientId);
    if (!c) continue;
    try { await explainAlert(a, c); explained++; }
    catch (e) { errors.push(`${c.name}: ${e instanceof Error ? e.message.slice(0, 120) : "failed"}`); }
  }
  return { explained, errors };
}
