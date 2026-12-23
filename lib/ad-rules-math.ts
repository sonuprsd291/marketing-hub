/**
 * Meta ad rules: what a rule can say, whether a row matches it, how it would have done on past days, and which rules the client's own
 * results support. Pure: no server imports, so scripts/test-ad-rules.mjs can import it. The daily run and the simulation use the same `matchOn`.
 * Goals are the fixed standards (lib/ad-metrics.ts) or a value someone typed, never the client's own average.
 */
import { isVideo, type AdMetrics, type LevelRow } from "./ad-level-math";
import { money, num, pct } from "./format";
import { MIN_QUALIFIED, NO_QUALITY, placer, tally, type QualityLead } from "./lead-quality-math";
import { METRICS, metric, type Metric } from "./ad-metrics";

export type RuleLevel = "campaign" | "adset" | "ad";
export const LEVEL_LABEL: Record<RuleLevel, [one: string, many: string]> = { campaign: ["campaign", "campaigns"], adset: ["ad set", "ad sets"], ad: ["ad", "ads"] };
export type RuleOp = "gte" | "gt" | "lte" | "lt" | "eq";
export const OP_LABEL: Record<RuleOp, string> = { gte: "is at least", gt: "is more than", lte: "is at most", lt: "is less than", eq: "is exactly" };
/** What the number is compared with: a typed value, % of this number's own good or weak standard, % of the cost-per-result goal, or % change against the days before. */
export type CompareWith = "value" | "good" | "weak" | "cost_goal" | "change";
export type RuleCondition = { field: string; days: number; op: RuleOp; with: CompareWith; v: number };
export type RuleActionType = "pause" | "budget_up" | "budget_down" | "turn_on" | "task" | "alert";
export const RULE_ACTION_LABEL: Record<RuleActionType, string> = { pause: "Pause it", budget_up: "Raise its daily budget", budget_down: "Lower its daily budget", turn_on: "Turn it back on", task: "Create a task", alert: "Send an alert" };
export type RuleSpec = {
  level: RuleLevel;
  /** Any group may match; inside a group every condition must. */
  groups: RuleCondition[][];
  /** Only judge rates and costs that have enough data behind them. */
  enough: boolean;
  /** Text filters; empty = everything. */
  campaign: string; name: string; exclude: string;
  action: { type: RuleActionType; pct: number; text: string };
  /** Days to leave the same item alone after the rule catches it. */
  cooldown: number;
};
export type RuleMode = "off" | "watch" | "on";
export const MODE_LABEL: Record<RuleMode, string> = { off: "Off", watch: "Watch only", on: "On: asks for approval" };

/** Numbers that are not Meta metrics. */
export const EXTRA_FIELDS = {
  age: { label: "Days since it first spent", help: "Counted from the first day with spend in the loaded history." },
  pace: { label: "Month's spend, % of budget", help: "Where this month's Meta and Google spend is heading, as a % of the monthly budget in Client setup." },
} as const;
const isExtra = (f: string): f is keyof typeof EXTRA_FIELDS => f in EXTRA_FIELDS;
export const fieldLabel = (f: string) => (isExtra(f) ? EXTRA_FIELDS[f].label : metric(f)?.label ?? f);
export const MAX_DAYS = 60;
/** Reach counts people, so days can't be added up: these need Meta's own total for the exact period. */
const needsReach = (f: string) => f === "reach" || f === "frequency";
/** Compares allowed for a field. */
export function comparesFor(field: string, goals: Metric[]): CompareWith[] {
  if (isExtra(field)) return ["value"];
  const m = goals.find((x) => x.key === field);
  return ["value", ...(m?.good !== undefined ? (["good", "weak"] as const) : []), ...(m?.fmt === "money" ? (["cost_goal"] as const) : []), "change"];
}

const LIMIT = { groups: 5, conditions: 8 };
const oneOf = <T extends string>(list: Record<T, unknown>, v: unknown, d: NoInfer<T>): T => (typeof v === "string" && Object.hasOwn(list, v) ? (v as T) : d);
const COMPARES: Record<CompareWith, 1> = { value: 1, good: 1, weak: 1, cost_goal: 1, change: 1 };
/** Reads a rule from a form or the database. Anything impossible gives a plain-English problem instead of a half-working rule. */
export function readRule(raw: unknown, goals: Metric[] = METRICS): { spec: RuleSpec | null; problem: string | null } {
  const bad = (problem: string) => ({ spec: null, problem });
  if (!raw || typeof raw !== "object") return bad("The rule is empty.");
  const r = raw as Partial<RuleSpec>, level = oneOf(LEVEL_LABEL, r.level, "ad"), type = oneOf(RULE_ACTION_LABEL, r.action?.type, "alert");
  if (!Array.isArray(r.groups) || !r.groups.length || r.groups.some((g) => !Array.isArray(g) || !g.length)) return bad("Add at least one condition.");
  if (r.groups.length > LIMIT.groups || r.groups.some((g) => g.length > LIMIT.conditions)) return bad(`Use up to ${LIMIT.groups} groups with up to ${LIMIT.conditions} conditions each.`);
  const groups: RuleCondition[][] = [];
  for (const g of r.groups) {
    const list: RuleCondition[] = [];
    for (const c of g) {
      const field = String(c?.field ?? ""), days = Math.round(Number(c?.days)), v = typeof c?.v === "number" ? c.v : NaN, op = oneOf(OP_LABEL, c?.op, "gte"), by = oneOf(COMPARES, c?.with, "value");
      if (!isExtra(field) && !METRICS.some((m) => m.key === field)) return bad("Choose a number for every condition.");
      const label = fieldLabel(field);
      if (!Number.isFinite(v) || Math.abs(v) > 1e9) return bad(`${label}: enter a number.`);
      if (v < 0) return bad(`${label}: enter a number that is 0 or more. For a fall, choose “is down by”.`);
      if (!isExtra(field) && !(days >= 1 && days <= MAX_DAYS)) return bad(`${label}: choose a period from 1 to ${MAX_DAYS} days.`);
      if (field === "age" && v > MAX_DAYS) return bad(`${label}: use up to ${MAX_DAYS} days.`);
      if (!comparesFor(field, goals).includes(by)) return bad(`${label} can't be compared that way. Enter a value instead.`);
      if (by !== "value" && v === 0) return bad(`${label}: enter a percentage above 0.`);
      if (by === "change" && op === "eq") return bad(`${label}: choose “is up by” or “is down by”.`);
      list.push({ field, days: isExtra(field) ? 1 : days, op, with: by, v });
    }
    groups.push(list);
  }
  const budget = type === "budget_up" || type === "budget_down", pct = Math.round(Number(r.action?.pct ?? 20));
  if (budget && level === "ad") return bad("Ads have no budget of their own. Choose ad sets or campaigns to change budgets.");
  if (budget && !(pct >= 1 && pct <= (type === "budget_down" ? 90 : 100))) return bad("Enter how much to change the budget by, from 1%.");
  const cooldown = Math.round(Number(r.cooldown ?? 3));
  if (!(cooldown >= 1 && cooldown <= 60)) return bad("Leave the same item alone for 1 to 60 days.");
  const text = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  return { spec: { level, groups, enough: r.enough !== false, campaign: text(r.campaign, 120), name: text(r.name, 120), exclude: text(r.exclude, 120), action: { type, pct: budget ? pct : 20, text: text(r.action?.text, 200) }, cooldown }, problem: null };
}

// ─── History ────────────────────────────────────────────
export type DayRow = Omit<LevelRow, "status"> & { date: string };
const SUMS = ["spend", "impressions", "clicks", "outbound", "lpv", "videoPlays", "videoImpressions", "thruplays", "p50", "p100", "watchSeconds", "leads", "formLeads", "siteLeads", "carts", "cartValue", "checkouts", "checkoutValue", "purchases", "revenue"] as const;
export type Item = { id: string; name: string; campaignId: string; campaign: string; adsetId: string; adset: string; /** Running totals: sums[d + 1] - sums[a] = days a..d. */ sums: Float64Array[]; first: number; /** CRM leads it brought: day it came in, day its stage last changed. */ leads: { at: number; known: number; qualified: boolean; won: boolean; value: number }[] };
/** Reach per level, period length, item and last day of the period. */
export type ReachMap = Record<string, number>;
export const reachKey = (level: RuleLevel, days: number, id: string, end: string) => `${level}:${days}:${id}:${end}`;
export type History = { days: string[]; items: Record<RuleLevel, Item[]>; reach: ReachMap; /** Month projection as % of the monthly budget, per day; null without a budget. */ pace: (number | null)[]; /** CRM leads matched to these ads; null when there are none. */ quality: { leads: number; qualified: number } | null };
export const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Daily ad rows → every ad, ad set and campaign with running totals. `spend` = all ad spend per day, for the monthly budget. */
export function buildHistory(rows: DayRow[], start: string, end: string, extra: { reach?: ReachMap; spend?: Record<string, number>; monthlyBudget?: number | null; leads?: QualityLead[] } = {}): History {
  const days: string[] = []; for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  const at = new Map(days.map((d, i) => [d, i]));
  const total = new Map<string, { videoPlays: number; impressions: number }>();
  for (const r of rows) { const t = total.get(r.id) ?? { videoPlays: 0, impressions: 0 }; t.videoPlays += r.videoPlays; t.impressions += r.impressions; total.set(r.id, t); }
  const items = Object.fromEntries((["campaign", "adset", "ad"] as const).map((level) => {
    const map = new Map<string, { item: Item; daily: Float64Array[] }>();
    for (const r of rows) {
      const i = at.get(r.date), id = level === "ad" ? r.id : level === "adset" ? r.adsetId : r.campaignId;
      if (i === undefined || !id) continue;
      let e = map.get(id);
      if (!e) map.set(id, e = { item: { id, name: level === "ad" ? r.name : level === "adset" ? r.adset : r.campaign, campaignId: r.campaignId, campaign: r.campaign, adsetId: level === "campaign" ? "" : r.adsetId, adset: level === "campaign" ? "" : r.adset, sums: [], first: days.length, leads: [] }, daily: days.map(() => new Float64Array(SUMS.length)) });
      const vid = isVideo(total.get(r.id)!) ? r.impressions : 0;
      SUMS.forEach((k, j) => { e.daily[i][j] += k === "videoImpressions" ? vid : r[k]; });
      if (r.spend > 0) e.item.first = Math.min(e.item.first, i);
    }
    return [level, [...map.values()].map(({ item, daily }) => {
      const sums = [new Float64Array(SUMS.length)];
      for (const d of daily) sums.push(d.map((v, j) => v + sums[sums.length - 1][j]));
      return { ...item, sums };
    })];
  })) as Record<RuleLevel, Item[]>;
  let quality: History["quality"] = null;
  if (extra.leads?.length) {
    const find = Object.fromEntries((["campaign", "adset", "ad"] as const).map((l) => [l, new Map(items[l].map((x) => [x.id, x]))])) as Record<RuleLevel, Map<string, Item>>;
    const place = placer({ campaigns: items.campaign, adsets: items.adset, ads: items.ad }), placed: QualityLead[] = [];
    for (const l of extra.leads) {
      const i = at.get(l.day), p = i === undefined ? null : place(l);
      if (i === undefined || !p) continue;
      placed.push(l);
      const one = { at: i, known: at.get(l.known) ?? (l.known > end ? days.length : i), qualified: l.qualified, won: l.won, value: l.value };
      for (const x of [find.campaign.get(p.campaignId), find.adset.get(p.adsetId ?? ""), find.ad.get(p.adId ?? "")]) x?.leads.push(one);
    }
    if (placed.length) { const t = tally(placed); quality = { leads: t.crmLeads, qualified: t.qualified }; }
  }
  const pace = days.map((d) => {
    if (!extra.monthlyBudget || !extra.spend || `${d.slice(0, 8)}01` < start) return null;
    const n = Number(d.slice(8)), len = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();
    if (n < 3) return null; // One or two days say little about a month.
    let spent = 0; for (let i = 1; i <= n; i++) spent += extra.spend[`${d.slice(0, 8)}${String(i).padStart(2, "0")}`] ?? 0;
    return (spent / n) * len / extra.monthlyBudget * 100;
  });
  return { days, items, reach: extra.reach ?? {}, pace, quality };
}

/** Totals for the `n` days ending on day index `d`. Null when the history starts later than that. */
export function totalsOn(h: History, level: RuleLevel, it: Item, d: number, n: number): AdMetrics | null {
  const from = d - n + 1;
  if (from < 0) return null;
  const a = it.sums[from], b = it.sums[d + 1], out = Object.fromEntries(SUMS.map((k, j) => [k, b[j] - a[j]])) as unknown as AdMetrics;
  // On a past day a lead only counts as qualified or won if its stage had already changed by then. Today everything known counts.
  const now = d === h.days.length - 1;
  Object.assign(out, it.leads.length ? tally(it.leads.filter((l) => l.at >= from && l.at <= d).map((l) => (now || l.known <= d ? l : { ...l, qualified: false, won: false }))) : NO_QUALITY);
  out.reach = h.reach[reachKey(level, n, it.id, h.days[d])] ?? null;
  return out;
}

/** How many days of history a rule needs before the first day it is checked. */
export function daysNeeded(spec: RuleSpec): number {
  return Math.max(3, ...spec.groups.flat().map((c) => (c.field === "age" ? c.v + 1 : c.field === "pace" ? 31 : c.days * (c.with === "change" ? 2 : 1))));
}
/** Whether a rule needs CRM leads. */
export const usesQuality = (spec: Pick<RuleSpec, "groups">) => spec.groups.flat().some((c) => metric(c.field)?.group === "quality");
export const reachPeriods = (spec: RuleSpec) => [...new Set(spec.groups.flat().filter((c) => needsReach(c.field)).map((c) => c.days))];

// ─── Matching ───────────────────────────────────────────
export type Goals = { metrics: Metric[]; costKey: "cpl" | "cpa" };
export const costGoal = (g: Goals) => g.metrics.find((m) => m.key === g.costKey)?.good ?? null;
/** What a condition's number is measured against, in the number's own unit. Null when there is no goal for this currency. */
export function targetOf(c: RuleCondition, g: Goals): number | null {
  const m = g.metrics.find((x) => x.key === c.field);
  const base = c.with === "good" ? m?.good : c.with === "weak" ? m?.weak : c.with === "cost_goal" ? costGoal(g) : null;
  return c.with === "value" || c.with === "change" ? c.v : base == null ? null : (base * c.v) / 100;
}
const compare = (op: RuleOp, a: number, b: number) => op === "gte" ? a >= b : op === "gt" ? a > b : op === "lte" ? a <= b : op === "lt" ? a < b : Math.abs(a - b) < 1e-9;
export type Found = { field: string; days: number; value: number; /** % change, when that was the test. */ change?: number };

function check(spec: RuleSpec, c: RuleCondition, h: History, it: Item, d: number, g: Goals): Found | null {
  const target = targetOf(c, g);
  if (target === null) return null;
  if (c.field === "age") { const age = d - it.first + 1; return it.first <= d && compare(c.op, age, target) ? { field: c.field, days: 1, value: age } : null; }
  if (c.field === "pace") { const p = h.pace[d]; return p !== null && compare(c.op, p, target) ? { field: c.field, days: 1, value: p } : null; }
  const m = g.metrics.find((x) => x.key === c.field) ?? metric(c.field);
  const read = (end: number) => { const t = end >= 0 ? totalsOn(h, spec.level, it, end, c.days) : null; return t && !(spec.enough && m.enough && !m.enough(t)) ? m.value(t) : null; };
  const value = read(d);
  if (value === null) return null;
  if (c.with !== "change") return compare(c.op, value, target) ? { field: c.field, days: c.days, value } : null;
  const before = read(d - c.days);
  if (!before) return null;
  const change = ((value - before) / before) * 100, up = c.op === "gte" || c.op === "gt";
  return (up ? change >= target : change <= -target) ? { field: c.field, days: c.days, value, change } : null;
}
const has = (text: string, part: string) => text.toLowerCase().includes(part.toLowerCase());
const inScope = (s: RuleSpec, it: Item) => (!s.campaign || has(it.campaign, s.campaign)) && (!s.name || has(it.name, s.name)) && (!s.exclude || !(has(it.name, s.exclude) || has(it.campaign, s.exclude)));
/** Spent something on the day or the day before. The daily run also checks the live status. */
const running = (it: Item, d: number) => it.sums[d + 1][0] - it.sums[Math.max(0, d - 1)][0] > 0;

/** Whether a rule catches this item on day `d`, with the numbers that did it. */
export function matchOn(spec: RuleSpec, h: History, it: Item, d: number, g: Goals): Found[] | null {
  if (!inScope(spec, it) || it.first > d || running(it, d) === (spec.action.type === "turn_on")) return null;
  for (const group of spec.groups) {
    const found: Found[] = [];
    for (const c of group) { const f = check(spec, c, h, it, d, g); if (!f) break; found.push(f); }
    if (found.length === group.length) return found;
  }
  return null;
}

// ─── Simulation ─────────────────────────────────────────
/** `other` = the result this client is not judged on (purchases for a lead client). A mixed account can have both. */
export type After = { spend: number; results: number; revenue: number; other: number; /** Of the leads: how many are in the CRM, and how many of those have qualified by now. */ crm: number; qualified: number };
export type SimEvent = { date: string; id: string; name: string; campaign: string; found: Found[]; /** What really happened from the next day to the end. */ after: After };
export type Simulation = { from: string; to: string; events: SimEvent[]; items: number; after: After; all: After; /** Items it would catch today. */ now: number; notes: string[] };
const resultKey = (g: Goals) => (g.costKey === "cpa" ? "purchases" : "leads");
function between(it: Item, a: number, b: number, g: Goals): After {
  const get = (k: (typeof SUMS)[number]) => (b < a ? 0 : it.sums[b + 1][SUMS.indexOf(k)] - it.sums[a][SUMS.indexOf(k)]);
  const t = tally(b < a ? [] : it.leads.filter((l) => l.at >= a && l.at <= b));
  return { crm: t.crmLeads, qualified: t.qualified, spend: get("spend"), results: get(resultKey(g)), revenue: get("revenue"), other: get(g.costKey === "cpa" ? "leads" : "purchases") };
}
const add = (a: After, b: After): After => ({ spend: a.spend + b.spend, results: a.results + b.results, revenue: a.revenue + b.revenue, other: a.other + b.other, crm: a.crm + b.crm, qualified: a.qualified + b.qualified });
const ZERO: After = { spend: 0, results: 0, revenue: 0, other: 0, crm: 0, qualified: 0 };

/** Checks the rule on each of the last `length` days, as if it had been running. Nothing it "did" changes the later days: those are what really happened. */
export function simulate(spec: RuleSpec, h: History, length: number, g: Goals): Simulation {
  const last = h.days.length - 1, from = Math.max(0, last - length + 1), events: SimEvent[] = [], firsts: After[] = [];
  let all = ZERO, now = 0;
  for (const it of h.items[spec.level]) {
    all = add(all, between(it, from, last, g));
    if (matchOn(spec, h, it, last, g)) now++;
    let next = from, seen = false;
    for (let d = from; d <= last; d++) {
      if (d < next) continue;
      const found = matchOn(spec, h, it, d, g);
      if (!found) continue;
      const after = between(it, d + 1, last, g);
      events.push({ date: h.days[d], id: it.id, name: it.name, campaign: spec.level === "campaign" ? "" : it.campaign, found, after });
      if (!seen) { firsts.push(after); seen = true; }
      if (spec.action.type === "pause") break;
      next = d + spec.cooldown;
    }
  }
  events.sort((a, b) => b.date.localeCompare(a.date) || b.after.spend - a.after.spend);
  const notes: string[] = [];
  for (const n of reachPeriods(spec)) if (n > 1) notes.push(`Meta gives reach and frequency only for whole periods, so past days are checked once every ${n} days. The live rule checks daily.`);
  if (spec.groups.flat().some((c) => targetOf(c, g) === null)) notes.push("A condition uses a goal that isn't set for this currency, so it never matches. Set it in Set standards or enter a value.");
  if (usesQuality(spec)) notes.push(h.quality ? "On past days a lead counts as qualified from the day its CRM stage last changed." : "No recent CRM leads match this client's Meta ads, so lead quality conditions never match.");
  if (spec.groups.flat().some((c) => c.field === "pace") && h.pace.every((p) => p === null)) notes.push("There is no monthly budget in Client setup, so the budget condition never matches.");
  return { from: h.days[from], to: h.days[last], events, items: firsts.length, after: firsts.reduce(add, ZERO), all, now, notes };
}

// ─── Wording ────────────────────────────────────────────
export type Say = (m: Pick<Metric, "fmt" | "key">, v: number) => string;
/** Numbers as people read them, in the client's currency. */
export const sayIn = (currency: string): Say => (m: Pick<Metric, "fmt" | "key">, v) => m.fmt === "money" ? money(v >= 100 ? Math.round(v) : v, currency) : m.fmt === "pct" ? pct(v, v >= 10 ? 0 : 2) : m.fmt === "x" ? `${v.toFixed(2)}x` : m.fmt === "sec" ? `${v.toFixed(1)}s` : num(v, m.fmt === "dec" ? 1 : 0);
const period = (n: number) => (n === 1 ? "yesterday" : `last ${n} days`);
const trim = (n: number) => String(Math.round(n * 100) / 100);
/** One condition in plain English, with the goal worked out. */
export function sayCondition(c: RuleCondition, g: Goals, say: Say): string {
  if (isExtra(c.field)) return `${fieldLabel(c.field)} ${OP_LABEL[c.op]} ${trim(c.v)}${c.field === "pace" ? "%" : ""}`;
  const m = g.metrics.find((x) => x.key === c.field) ?? metric(c.field), target = targetOf(c, g), when = ` (${period(c.days)})`;
  if (c.with === "change") return `${m.label} is ${c.op === "gte" || c.op === "gt" ? "up" : "down"} by ${trim(c.v)}% or more${when} compared with the ${c.days === 1 ? "day" : `${c.days} days`} before`;
  if (c.with === "value") return `${m.label} ${OP_LABEL[c.op]} ${say(m, c.v)}${when}`;
  const goal = c.with === "cost_goal" ? `the ${g.costKey === "cpa" ? "cost per purchase" : "cost per lead"} goal` : c.with === "good" ? "its goal" : "its weak limit";
  return `${m.label} ${OP_LABEL[c.op]} ${c.v === 100 ? "" : `${trim(c.v)}% of `}${goal}${target === null ? " (not set)" : `, ${say(m, target)}`}${when}`;
}
export function sayAction(s: RuleSpec): string {
  const one = LEVEL_LABEL[s.level][0], { type, pct, text } = s.action;
  return type === "pause" ? `pause the ${one}` : type === "turn_on" ? `turn the ${one} back on` : type === "budget_up" ? `raise its daily budget by ${pct}%` : type === "budget_down" ? `lower its daily budget by ${pct}%` : type === "task" ? `create a task${text ? `: “${text}”` : ""}` : "send an alert";
}
export function sayRule(s: RuleSpec, g: Goals, say: Say): string {
  const filters = [s.campaign && `in campaigns containing “${s.campaign}”`, s.name && `named like “${s.name}”`, s.exclude && `except “${s.exclude}”`].filter(Boolean).join(", ");
  return `For each ${LEVEL_LABEL[s.level][0]}${filters ? ` ${filters}` : ""}: if ${s.groups.map((x) => x.map((c) => sayCondition(c, g, say)).join(" and ")).join(", or if ")}, ${sayAction(s)}.`;
}
export const sayFound = (f: Found, g: Goals, say: Say) => {
  const m = g.metrics.find((x) => x.key === f.field);
  return `${fieldLabel(f.field)} ${m ? say(m, f.value) : `${Math.round(f.value)}${f.field === "pace" ? "%" : ""}`}${f.change === undefined ? "" : ` (${f.change > 0 ? "+" : "−"}${Math.abs(Math.round(f.change))}%)`}`;
};
const results = (n: number, g: Goals) => { const r = Math.round(n * 10) / 10; return `${r} ${g.costKey === "cpa" ? "purchase" : "lead"}${r === 1 ? "" : "s"}`; };
/** What a simulation shows, in one or two sentences. States what happened, never what would have. */
export function saySimulation(s: RuleSpec, sim: Simulation, g: Goals, say: Say): string {
  const [one, many] = LEVEL_LABEL[s.level], a = sim.after, cash = (v: number) => say({ fmt: "money", key: "spend" }, v);
  if (!sim.items) return `It would not have caught any ${one} in this period.`;
  const verb = { pause: "paused", turn_on: "turned back on", budget_up: "raised the budget of", budget_down: "lowered the budget of", task: "created a task for", alert: "sent an alert about" }[s.action.type];
  const cost = a.results ? `, ${cash(a.spend / a.results)} each` : "";
  return `It would have ${verb} ${sim.items} ${sim.items === 1 ? one : many}. After that, ${sim.items === 1 ? "it" : "they"} spent ${cash(a.spend)} and brought ${results(a.results, g)}${cost}.${usesQuality(s) && a.crm ? ` Of those, ${a.crm} are in the CRM and ${a.qualified} qualified.` : ""}`;
}

// ─── Ready rules and suggestions ────────────────────────
const c = (field: string, days: number, op: RuleOp, by: CompareWith, v: number): RuleCondition => ({ field, days, op, with: by, v });
const rule = (level: RuleLevel, conditions: RuleCondition[], action: Partial<RuleSpec["action"]> & { type: RuleActionType }, cooldown = 7): RuleSpec => ({ level, groups: [conditions], enough: true, campaign: "", name: "", exclude: "", action: { pct: 20, text: "", ...action }, cooldown });
export type RuleIdea = { key: string; name: string; spec: RuleSpec };
/** Starting points for the builder. Each `key` may have several versions; suggestions pick the version the data supports best. */
export function ruleIdeas(ecommerce: boolean, hasBudget = true, crm = false): RuleIdea[] {
  const quality = crm && !ecommerce; // With a CRM, a cheap lead is only a win when leads also qualify.
  const count = ecommerce ? "purchases" : "leads", cost = ecommerce ? "cpa" : "cpl", what = ecommerce ? "sales" : "leads";
  const out: (RuleIdea | false)[] = [
    ...[200, 150, 300].flatMap((x) => [7, 14, 3].map((d) => ({ key: "no_results", name: `No ${what} after ${x / 100}x the goal cost`, spec: rule("ad", [c("spend", d, "gte", "cost_goal", x), c(count, d, "eq", "value", 0), c(ecommerce ? "leads" : "purchases", d, "eq", "value", 0)], { type: "pause" }) }))),
    ...[150, 200, 130].flatMap((x) => [7, 14].map((d) => ({ key: "costly", name: `Cost ${x - 100}% over goal`, spec: rule("adset", [c(cost, d, "gte", "good", x)], { type: "budget_down" }, 4) }))),
    ...(ecommerce ? [7, 14].map((d) => ({ key: "low_roas", name: "ROAS below the weak limit", spec: rule("ad", [c("roas", d, "lt", "weak", 100), c("spend", d, "gte", "cost_goal", 200)], { type: "pause" }) })) : []),
    ...[80, 100].map((x) => ({ key: "winner", name: x === 100 ? "Winner: cost within goal" : "Winner: cost 20% under goal", spec: rule("adset", [c(cost, 7, "lte", "good", x), c(count, 7, "gte", "value", 10), ...(quality ? [c("qualRate", 30, "gte", "weak", 100)] : [])], { type: "budget_up" }, 4) })),
    quality && { key: "poor_leads", name: "Leads that don’t qualify", spec: rule("ad", [c("qualRate", 30, "lt", "weak", 100), c("spend", 30, "gte", "cost_goal", 1000)], { type: "pause" }, 14) },
    quality && { key: "good_leads", name: "Winner: leads that qualify", spec: rule("adset", [c("qualRate", 30, "gte", "good", 100), c("qualified", 30, "gte", "value", MIN_QUALIFIED)], { type: "budget_up" }, 7) },
    ...[3, 2.5, 4].map((x) => ({ key: "tired", name: "Tired ad", spec: rule("ad", [c("frequency", 7, "gte", "value", x), c("ctr", 7, "lte", "change", 25)], { type: "pause" }) })),
    ...[7, 14].flatMap((d) => [
      { key: "weak_hook", name: "Weak video opening", spec: rule("ad", [c("hook", d, "lt", "weak", 100)], { type: "task", text: "Make a new video opening" }, 14) },
      { key: "weak_ctr", name: "Weak creative", spec: rule("ad", [c("ctr", d, "lt", "weak", 100)], { type: "task", text: "Make a new creative" }, 14) },
      { key: "page", name: "Good ad, weak landing page", spec: rule("adset", [c("ctr", d, "gte", "good", 100), c(ecommerce ? "saleLpRate" : "leadLpRate", d, "lt", "weak", 100)], { type: "task", text: "Check the landing page" }, 14) },
    ]),
    hasBudget && { key: "over_budget", name: "Month heading over budget", spec: rule("campaign", [c("pace", 1, "gte", "value", 110)], { type: "budget_down", pct: 15 }, 7) },
  ];
  return out.filter((x): x is RuleIdea => !!x);
}
/** One version of each ready rule, for the "Start from" list. */
export const starterRules = (ecommerce: boolean, crm = false) => ruleIdeas(ecommerce, true, crm).filter((x, i, l) => l.findIndex((y) => y.key === x.key) === i);

const signature = (s: RuleSpec) => `${s.action.type.replace(/budget_down|pause/, "stop")}:${[...new Set(s.groups.flat().map((x) => x.field))].sort().join(",")}`;
export type Suggestion = RuleIdea & { sim: Simulation; /** Spend beyond what the results were worth at the goal cost. */ waste: number };
/**
 * Rules this client's own results support. Each ready rule is simulated in several versions; one is suggested only when what really happened
 * afterwards backs it: a stop rule when the spend that followed cost more than the goal, a raise rule when results stayed within the goal,
 * a task rule when it catches something today. Rules like ones the client already has are left out.
 */
export function suggestRules(h: History, length: number, g: Goals, existing: RuleSpec[], hasBudget: boolean): Suggestion[] {
  const goal = costGoal(g), have = new Set(existing.map(signature)), best = new Map<string, Suggestion & { score: number }>();
  for (const idea of ruleIdeas(g.costKey === "cpa", hasBudget, !!h.quality)) {
    if (have.has(signature(idea.spec))) continue;
    const sim = simulate(idea.spec, h, length, g), { type } = idea.spec.action, a = sim.after;
    if (!sim.items) continue;
    const waste = goal ? a.spend - a.results * goal : 0;
    let score = 0;
    if (idea.key === "over_budget") score = sim.now ? 1 : 0;
    else if (!goal) continue;
    else if (idea.key === "poor_leads") score = (h.quality?.qualified ?? 0) >= MIN_QUALIFIED ? sim.now : 0; // Too few qualified leads usually means the CRM isn't kept up to date.
    else if (type === "pause" || type === "budget_down") score = waste >= goal && a.other <= a.results ? waste : 0; // Ads that bring the other kind of result aren't waste.
    else if (type === "budget_up") score = a.results >= 5 && a.spend / a.results <= goal ? a.results * goal - a.spend : 0;
    else score = sim.now ? sim.now : 0;
    if (score > (best.get(idea.key)?.score ?? 0)) best.set(idea.key, { ...idea, sim, waste, score });
  }
  const order = (s: Suggestion) => (["pause", "budget_down"].includes(s.spec.action.type) ? 0 : s.spec.action.type === "budget_up" ? 1 : 2);
  return [...best.values()].sort((x, y) => order(x) - order(y) || y.score - x.score).map(({ score, ...s }) => { void score; return s; });
}
