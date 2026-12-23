import "server-only";
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, adChanges, adRuleHits, adRules, alerts, metricsDaily, tasks, type AdRule, type AdRuleHit, type Client } from "./db";
import { metaLevelInsights, metaObjects } from "./integrations/meta";
import { memoAssets } from "./asset-memo";
import { qualityLeads } from "./lead-quality";
import { getAdStandards } from "./ad-standards";
import { metricsFor } from "./ad-metrics";
import { isEcommerce } from "./client-reporting";
import { getPaidLimits, monthProjection, proposeAdChange } from "./ad-actions";
import { clampBudget } from "./paid-limits";
import { daysAgo } from "./dates";
import {
  addDays, buildHistory, daysNeeded, LEVEL_LABEL, matchOn, reachKey, reachPeriods, readRule, sayFound, sayIn, sayRule, simulate, suggestRules, totalsOn,
  type Found, type Goals, type History, type Item, type ReachMap, type RuleLevel, type RuleSpec, type Say,
} from "./ad-rules-math";

/* Meta ad rules (Ads → Ad rules). Rules never change an ad account: "on" rules draft ad_changes for a person to approve, "watch" rules only take notes. */

export async function goalsFor(c: Client): Promise<Goals> {
  const s = await getAdStandards(c);
  return { metrics: metricsFor(c.currency || "INR", s.agency, s.client), costKey: isEcommerce(c) ? "cpa" : "cpl" };
}

const BLOCK = 30;
/** Daily results for the last `length` days ending yesterday, plus Meta's own reach for the periods the rules use. Kept 5 minutes. */
async function loadHistory(c: Client, length: number, reach: { level: RuleLevel; days: number }[]): Promise<History> {
  const act = c.metaAdAccountId!, end = daysAgo(1), blocks = Math.ceil(length / BLOCK), start = addDays(end, 1 - blocks * BLOCK);
  const rows = (await Promise.all(Array.from({ length: blocks }, (_, i) => {
    const until = addDays(end, -i * BLOCK), since = addDays(until, 1 - BLOCK);
    return memoAssets(`ad-rules:${act}:${since}:${until}`, () => metaLevelInsights(act, "ad", since, until, 1));
  }))).flat();
  const seen = new Set<string>(), map: ReachMap = {};
  await Promise.all(reach.filter((r) => { const k = `${r.level}:${r.days}`; return seen.has(k) ? false : !!seen.add(k); }).map(async ({ level, days }) => {
    // Whole periods counted back from yesterday, so the newest one ends yesterday.
    const since = addDays(end, 1 - Math.floor((blocks * BLOCK) / days) * days);
    for (const r of await memoAssets(`ad-rules-reach:${act}:${level}:${days}:${since}:${end}`, () => metaLevelInsights(act, level, since, end, days))) if (r.reach !== null) map[reachKey(level, days, r.id, r.date)] = r.reach;
  }));
  const spend = await db.select({ date: metricsDaily.date, spend: sql<number>`sum(${metricsDaily.spend})::float` }).from(metricsDaily)
    .where(and(eq(metricsDaily.clientId, c.id), inArray(metricsDaily.source, ["meta", "google_ads"]), gte(metricsDaily.date, start), lte(metricsDaily.date, end))).groupBy(metricsDaily.date);
  const leads = await qualityLeads(c, start, end, true);
  return buildHistory(rows, start, end, { leads, reach: map, spend: Object.fromEntries(spend.map((s) => [s.date, s.spend])), monthlyBudget: c.thresholds?.monthlyBudget });
}
const plain = (e: unknown) => (e instanceof Error ? e.message : "Meta did not answer").replace(/EAA\w+/g, "[hidden]").slice(0, 200);

/** Tests a rule, saved or not, on the last `length` days. Reads only. */
export async function simulateRule(c: Client, spec: RuleSpec, length: number) {
  const [g, h] = await Promise.all([goalsFor(c), loadHistory(c, length + daysNeeded(spec), reachPeriods(spec).map((days) => ({ level: spec.level, days })))]);
  return simulate(spec, h, length, g);
}
export const SUGGEST_DAYS = 60;
/** Rules this client's last 60 days support, each with its simulation. */
export async function suggestionsFor(c: Client, existing: RuleSpec[]) {
  const [g, h] = await Promise.all([goalsFor(c), loadHistory(c, 90, [{ level: "ad", days: 7 }])]);
  return suggestRules(h, SUGGEST_DAYS, g, existing, !!c.thresholds?.monthlyBudget);
}

export const rulesOf = (clientId: string) => db.select().from(adRules).where(eq(adRules.clientId, clientId)).orderBy(desc(adRules.createdAt));
export async function recentHits(clientId: string, limit = 50) {
  return db.select({ hit: adRuleHits, rule: adRules.name, change: adChanges.status }).from(adRuleHits).innerJoin(adRules, eq(adRuleHits.ruleId, adRules.id)).leftJoin(adChanges, eq(adRuleHits.changeId, adChanges.id))
    .where(eq(adRuleHits.clientId, clientId)).orderBy(desc(adRuleHits.createdAt)).limit(limit);
}

type Live = { effective_status?: string; status?: string; daily_budget?: string };
type Hit = { rule: AdRule; spec: RuleSpec; item: Item; found: Found[] };
/** When several rules catch the same item, the most careful change wins and the rest only take a note. */
const ORDER = ["pause", "budget_down", "budget_up", "turn_on", "task", "alert"];

/** Checks a client's rules on yesterday's data. Safe to run again: an item is noted once per rule per day. */
export async function runAdRules(c: Client): Promise<{ caught: number; drafted: number; error: string | null }> {
  const rules = (await rulesOf(c.id)).filter((r) => r.mode !== "off");
  if (!rules.length || !c.metaAdAccountId) return { caught: 0, drafted: 0, error: null };
  const note = (ids: string[], lastNote: string | null) => ids.length ? db.update(adRules).set({ lastRunAt: new Date(), lastNote }).where(inArray(adRules.id, ids)) : null;
  try {
    const g = await goalsFor(c), say = sayIn(c.currency || "INR"), ready: { rule: AdRule; spec: RuleSpec }[] = [];
    for (const rule of rules) { const { spec, problem } = readRule(rule.spec, g.metrics); if (spec) ready.push({ rule, spec }); else await note([rule.id], `Not checked: ${problem}`); }
    if (!ready.length) return { caught: 0, drafted: 0, error: null };
    const h = await loadHistory(c, Math.max(30, ...ready.map((r) => daysNeeded(r.spec) + 1)), ready.flatMap(({ spec }) => reachPeriods(spec).map((days) => ({ level: spec.level, days })))), last = h.days.length - 1, day = h.days[last];
    const recent = await db.select().from(adRuleHits).where(and(eq(adRuleHits.clientId, c.id), gte(adRuleHits.day, addDays(day, -60))));
    const hits: Hit[] = [];
    for (const { rule, spec } of ready) for (const item of h.items[spec.level]) {
      if (recent.some((x) => x.ruleId === rule.id && !(rule.mode === "on" && x.outcome === "watched") && x.objectId === item.id && x.day > addDays(day, -spec.cooldown))) continue;
      const found = matchOn(spec, h, item, last, g);
      if (found) hits.push({ rule, spec, item, found });
    }
    hits.sort((a, b) => ORDER.indexOf(a.spec.action.type) - ORDER.indexOf(b.spec.action.type));
    const { found: live, problem } = await metaObjects<Live>([...new Set(hits.map((x) => x.item.id))], "effective_status,status,daily_budget", "effective_status,status");
    const caught = new Map<string, number>(), changed = new Set<string>();
    let drafted = 0;
    for (const hit of hits) {
      const now = live[hit.item.id], wants = hit.spec.action.type === "turn_on" ? "PAUSED" : "ACTIVE";
      if (now?.effective_status && now.effective_status !== wants) continue; // Already off (or already on): nothing to do.
      const r = await act(c, hit, now, day, changed, say, g);
      if (r.outcome === "drafted") { drafted++; changed.add(hit.item.id); }
      const [row] = await db.insert(adRuleHits).values({ ruleId: hit.rule.id, clientId: c.id, objectId: hit.item.id, objectName: hit.item.name, campaignId: hit.item.campaignId, day, ...r }).onConflictDoUpdate({ target: [adRuleHits.ruleId, adRuleHits.objectId, adRuleHits.day], set: { outcome: r.outcome, note: r.note, changeId: r.changeId ?? null } }).returning({ id: adRuleHits.id });
      if (row) caught.set(hit.rule.id, (caught.get(hit.rule.id) ?? 0) + 1);
    }
    for (const { rule, spec } of ready) { const n = caught.get(rule.id) ?? 0; await note([rule.id], n ? `Caught ${n} ${LEVEL_LABEL[spec.level][n === 1 ? 0 : 1]}` : "Nothing new caught"); }
    await measureHits(c, h, recent, g);
    return { caught: [...caught.values()].reduce((a, b) => a + b, 0), drafted, error: problem && hits.length && !Object.keys(live).length ? `Meta didn't share the live status: ${problem}` : null };
  } catch (e) {
    const error = plain(e);
    await note(rules.map((r) => r.id), `Not checked: ${error}`);
    return { caught: 0, drafted: 0, error };
  }
}

async function act(c: Client, { rule, spec, item, found }: Hit, now: Live | undefined, day: string, changed: Set<string>, say: Say, g: Goals): Promise<Pick<AdRuleHit, "outcome" | "note"> & { changeId?: string }> {
  const numbers = found.map((f) => `${sayFound(f, g, say)}${f.field === "age" || f.field === "pace" ? "" : ` (${f.days === 1 ? "1 day" : `${f.days} days`})`}`).join(", "), one = LEVEL_LABEL[spec.level][0], { type, pct: by, text } = spec.action;
  const reason = `Rule “${rule.name}”: ${sayRule(spec, g, say)}\nFound up to ${day}: ${numbers}.`, skip = (why: string) => ({ outcome: "skipped" as const, note: `${numbers}. ${why}` });
  if (rule.mode === "watch") return { outcome: "watched", note: numbers };
  if (type === "alert") {
    await db.insert(alerts).values({ clientId: c.id, type: `ad_rule:${rule.id.slice(0, 8)}:${item.id}`, severity: "warning", day: daysAgo(0), message: `${rule.name}: ${one} “${item.name}”. ${numbers}.` }).onConflictDoNothing();
    return { outcome: "alert", note: numbers };
  }
  if (type === "task") {
    await db.insert(tasks).values({ clientId: c.id, title: `${text || rule.name}: ${item.name}`.slice(0, 200), description: `${reason}\nCampaign: ${item.campaign}`, service: "meta_ads", dueDate: addDays(daysAgo(0), 2), clientVisible: false });
    return { outcome: "task", note: numbers };
  }
  if (!now) return skip("Not drafted: Meta didn't share its live status.");
  if (changed.has(item.id)) return skip("Not drafted: another rule already asked for a change today.");
  const applied = await db.select({ target: adChanges.target }).from(adChanges).where(and(eq(adChanges.clientId, c.id), eq(adChanges.platform, "meta"), eq(adChanges.status, "live"), gte(adChanges.appliedAt, new Date(Date.now() - spec.cooldown * 864e5))));
  if (applied.some(({ target: t }) => t.adId === item.id || (t.items as { id: string }[] | undefined)?.some((x) => x.id === item.id))) return skip(`Not drafted: it was changed in the last ${spec.cooldown} days, and Meta needs time to settle.`);
  let change;
  if (type === "pause" || type === "turn_on") {
    change = await proposeAdChange({ clientId: c.id, platform: "meta", action: type === "pause" ? "pause_ad" : "turn_on", title: `${type === "pause" ? "Pause" : "Turn on"} ${one} “${item.name}”`, reason, source: "rule",
      target: { adId: item.id, adsetId: spec.level === "ad" ? item.adsetId : "", campaignId: item.campaignId, name: item.name, campaign: spec.level === "campaign" ? "" : item.campaign, level: spec.level, ruleId: rule.id, key: item.id } });
  } else {
    const current = Number(now.daily_budget ?? 0), l = await getPaidLimits(c.id), up = type === "budget_up";
    if (!current) return skip(spec.level === "adset" ? "Not drafted: it has no daily budget of its own. The budget is set on the campaign, or for the ad's whole life." : "Not drafted: it has no daily budget. Budgets are set on its ad sets, or for its whole life.");
    const proposed = clampBudget(current, current * (1 + (up ? by : -by) / 100), l.budgetMaxPct);
    if (up && l.keepBelowMonthly && c.thresholds?.monthlyBudget) {
      const p = await monthProjection(c);
      if (p.projected + ((proposed - current) / 100) * p.daysLeft > c.thresholds.monthlyBudget) return skip("Not drafted: the month would go over the monthly budget.");
    }
    change = await proposeAdChange({ clientId: c.id, platform: "meta", action: "budget_change", title: `${up ? "Raise" : "Lower"} the daily budget of ${one} “${item.name}” by ${Math.round(Math.abs(proposed / current - 1) * 100)}%`, reason, source: "rule",
      target: { items: [{ id: item.id, name: item.name, level: spec.level, current, proposed }], ruleId: rule.id, key: item.id } });
  }
  return change ? { outcome: "drafted", note: numbers, changeId: change.id } : skip("The same change is already waiting for approval.");
}

/** 7 days after a rule's change was applied: how its campaign did before and after. */
async function measureHits(c: Client, h: History, hits: AdRuleHit[], g: Goals) {
  const due = hits.filter((x) => x.changeId && !x.result);
  if (!due.length) return;
  const done = new Map((await db.select({ id: adChanges.id, at: adChanges.appliedAt }).from(adChanges).where(and(inArray(adChanges.id, due.map((x) => x.changeId!)), eq(adChanges.status, "live")))).map((x) => [x.id, x.at]));
  for (const hit of due) {
    const at = done.get(hit.changeId!), camp = h.items.campaign.find((x) => x.id === hit.campaignId);
    if (!at || !camp) continue;
    const i = h.days.indexOf(new Date(at.getTime() + 5.5 * 36e5).toISOString().slice(0, 10)); // the day it was applied, India time
    if (i < 7 || i + 7 >= h.days.length) continue;
    const pick = (d: number) => { const t = totalsOn(h, "campaign", camp, d, 7); return { spend: t?.spend ?? 0, results: (g.costKey === "cpa" ? t?.purchases : t?.leads) ?? 0 }; };
    await db.update(adRuleHits).set({ result: { before: pick(i - 1), after: pick(i + 7) } }).where(and(eq(adRuleHits.id, hit.id), isNull(adRuleHits.result)));
  }
}

/** The daily run. One client's failure never stops the others. */
export async function runAllAdRules(list: Client[]) {
  const out = { caught: 0, errors: [] as string[] };
  for (const c of list) {
    try { const r = await runAdRules(c); out.caught += r.caught; if (r.error) out.errors.push(`${c.name}/ad rules: ${r.error}`); }
    catch (e) { out.errors.push(`${c.name}/ad rules: ${plain(e)}`); }
  }
  return out;
}
