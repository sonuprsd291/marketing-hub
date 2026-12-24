// Pure rules for the organic clicks drop alert (no server imports, so tests can load it directly).

export type WeekTotals = { clicks: number; impressions: number };
export type DayRow = { date: string; clicks: number; impressions: number };
/**
 * A Google ranking update. `announced` is when Google said it was coming, `start` when the rollout really began, `end` when it finished.
 * An update with no start date hasn't begun as far as anyone knows, so it can't explain anything.
 */
export type SearchUpdate = { name: string; announced: string | null; start: string | null; end: string | null };

export const ORGANIC_DROP = {
  /** Average weekly clicks over the baseline weeks must be at least this. */
  minBaselineClicks: 50,
  /** Alert when this week keeps less than this share of the usual week. */
  retainedRatio: 0.75,
  /** Weeks before this one used as "usual" (same weekdays, so day-of-week mix cancels out). */
  baselineWeeks: 4,
  /** Year-ago weeks need this many clicks on average to say anything about the season. */
  minYearAgoClicks: 30,
  /** An update counts if it ran during the week or finished up to this many days before it. */
  updateTailDays: 7,
} as const;

/**
 * The one list of Google ranking updates. Dates are from the Google Search Status Dashboard and, where Google announced
 * an update before it began, from its rollout notices. These dates win over the live feed, which can show the announcement
 * day as the start; the feed adds newer updates and fills in dates still missing here.
 */
export const KNOWN_UPDATES: SearchUpdate[] = [
  { name: "March 2025 core update", announced: null, start: "2025-03-13", end: "2025-03-27" },
  { name: "June 2025 core update", announced: null, start: "2025-06-30", end: "2025-07-17" },
  { name: "August 2025 spam update", announced: null, start: "2025-08-26", end: "2025-09-22" },
  { name: "December 2025 core update", announced: null, start: "2025-12-11", end: "2025-12-29" },
  { name: "March 2026 spam update", announced: null, start: "2026-03-24", end: "2026-03-25" },
  { name: "March 2026 core update", announced: null, start: "2026-03-27", end: "2026-04-08" },
  { name: "May 2026 core update", announced: null, start: "2026-05-21", end: "2026-06-02" },
  { name: "June 2026 spam update", announced: null, start: "2026-06-24", end: "2026-06-26" },
  { name: "August 2026 spam update", announced: null, start: "2026-08-18", end: "2026-08-21" },
  { name: "November 2026 core update", announced: null, start: "2026-11-10", end: "2026-11-24" },
  { name: "December 2026 core update", announced: "2026-11-24", start: "2026-12-02", end: "2026-12-18" },
  { name: "January 2027 core update", announced: "2026-12-16", start: null, end: null },
];

const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const shiftDays = (d: string, n: number) => iso(day(d) + n * 86400000);

/** Sums daily rows into consecutive 7-day weeks ending on `end` (newest first): [this week, week before, ...]. */
export function weeksEnding(rows: DayRow[], end: string, count: number): WeekTotals[] {
  const out = Array.from({ length: count }, () => ({ clicks: 0, impressions: 0 }));
  const e = day(end);
  for (const r of rows) {
    const back = Math.floor((e - day(r.date)) / 86400000);
    if (back < 0) continue;
    const w = Math.floor(back / 7);
    if (w < count) { out[w].clicks += r.clicks; out[w].impressions += r.impressions; }
  }
  return out;
}

export type StartedUpdate = SearchUpdate & { start: string };
/** Updates that ran during the week, or finished shortly before it (rankings settle after the rollout ends). Only ones that have started. */
export function overlappingUpdates(start: string, end: string, updates: SearchUpdate[]): StartedUpdate[] {
  const s = day(start) - ORGANIC_DROP.updateTailDays * 86400000, e = day(end);
  const seen = new Set<string>();
  return updates.filter((u): u is StartedUpdate => {
    if (!u.start) return false;
    const us = day(u.start), ue = u.end ? day(u.end) : Infinity;
    const key = `${u.name.toLowerCase()}|${u.start}`;
    if (seen.has(key) || !(us <= e && ue >= s)) return false;
    seen.add(key);
    return true;
  });
}

const pctDown = (cur: number, base: number) => Math.round((1 - cur / base) * 100);
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export type OrganicDrop = { severity: "warning" | "info"; message: string; seasonal: boolean; updates: StartedUpdate[] };

/**
 * Is this week's organic traffic really down? Compares with the average of the previous 4 weeks (same weekdays),
 * needs a loss bigger than normal week-to-week noise, then explains it: same weeks last year (season),
 * Google updates in the window, and whether impressions fell too (visibility) or only clicks (click-through).
 */
export function organicDrop(x: {
  week: { start: string; end: string };
  current: WeekTotals;
  baseline: WeekTotals[];
  yearAgo?: { current: WeekTotals; baseline: WeekTotals[] } | null;
  updates?: SearchUpdate[];
  /** Today, to say whether a finished update has had time to settle. */
  today?: string;
}): OrganicDrop | null {
  const weeks = x.baseline.filter((w) => w.clicks > 0 || w.impressions > 0);
  if (weeks.length < 2) return null;
  const base = weeks.reduce((a, w) => a + w.clicks, 0) / weeks.length;
  const baseImp = weeks.reduce((a, w) => a + w.impressions, 0) / weeks.length;
  if (base < ORGANIC_DROP.minBaselineClicks) return null;
  const cur = x.current.clicks;
  // Week-to-week counts vary by about √n on their own; a smaller loss is noise.
  if (cur >= base * ORGANIC_DROP.retainedRatio || base - cur < 2.5 * Math.sqrt(base)) return null;

  const parts = [`Organic clicks fell ${pctDown(cur, base)}% in the week ${fmtDate(x.week.start)}–${fmtDate(x.week.end)}: ${cur} vs ${Math.round(base)} in a usual week (average of the previous ${weeks.length}).`];

  const impRatio = baseImp > 0 ? x.current.impressions / baseImp : 1;
  if (impRatio >= 0.9) parts.push("Impressions held, so the site still shows up but fewer people click: check titles for the main searches, and whether Google now shows an AI Overview or more ads above you.");
  else parts.push(`Impressions fell ${pctDown(x.current.impressions, baseImp)}% too, so the site is showing up less: check Rankings and Site problems.`);

  let seasonal = false;
  const ya = x.yearAgo, yaWeeks = ya?.baseline.filter((w) => w.clicks > 0) ?? [];
  if (ya && yaWeeks.length >= 2) {
    const yaBase = yaWeeks.reduce((a, w) => a + w.clicks, 0) / yaWeeks.length;
    if (yaBase >= ORGANIC_DROP.minYearAgoClicks) {
      const yaRatio = ya.current.clicks / yaBase, ratio = cur / base;
      seasonal = yaRatio <= 0.85 && ratio >= yaRatio - 0.15;
      parts.push(seasonal
        ? `The same weeks last year fell ${pctDown(ya.current.clicks, yaBase)}% too, so this looks seasonal.`
        : yaRatio >= 0.95 ? "The same weeks last year held steady, so this is not the usual season." : `The same weeks last year fell ${pctDown(ya.current.clicks, yaBase)}%, less than now.`);
    }
  }

  const ups = overlappingUpdates(x.week.start, x.week.end, x.updates ?? KNOWN_UPDATES);
  if (ups.length) {
    const running = ups.filter((u) => !u.end), last = ups.map((u) => u.end ?? "").sort().at(-1)!, settled = shiftDays(last || x.week.end, ORGANIC_DROP.updateTailDays);
    const names = ups.map((u, i) => `${i ? "the" : "The"} ${u.name.replace(/^the /i, "")} (${u.end ? `${fmtDate(u.start)}–${fmtDate(u.end)}` : `started ${fmtDate(u.start)}, still rolling out`})`).join(" and ");
    parts.push(`${names} ${ups.length > 1 ? "overlap" : "overlaps"} these dates. ${running.length ? "Wait until it has finished and settled before changing pages." : settled > (x.today ?? x.week.end) ? `It has finished; compare again after ${fmtDate(settled)} before changing pages.` : "It has finished and settled, so what you see now is the result."}`);
  }

  return { severity: seasonal ? "info" : "warning", message: parts.join(" "), seasonal, updates: ups };
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** The first day of the month an update is named after: "January 2027 core update" can't have started before 1 January 2027. */
function namedMonth(name: string): string | null {
  const m = new RegExp(`\\b(${MONTHS.join("|")})\\s+(20\\d\\d)\\b`, "i").exec(name);
  return m ? `${m[2]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, "0")}-01` : null;
}
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const COMING = /\b(pre-?announc\w*|upcoming|planned|scheduled|will (?:be )?(?:begin|start|roll|releas|launch)\w*|(?:plan|expect|intend)\w* to (?:begin|start|roll|releas|launch)\w*|in the coming (?:days|weeks))\b/i;
const BEGUN = /\b(released the|is rolling out|now rolling out|has (?:started|begun)|rollout (?:has )?(?:started|began|begun)|(?:rollout|update) (?:is|was) (?:now )?complete)\b/i;

/**
 * Reads the Google Search Status Dashboard incident feed defensively: keeps ranking updates only.
 * An entry can be opened when an update is only announced, so its first day counts as the start only when nothing says otherwise.
 * Unknown shapes give an empty list, so the built-in dates are used instead.
 */
export function parseStatusFeed(raw: unknown): SearchUpdate[] {
  if (!Array.isArray(raw)) return [];
  const out: SearchUpdate[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const name = String(r.external_desc ?? r.title ?? r.name ?? "").trim();
    const service = String(r.service_name ?? (r.affected_products as { title?: string }[] | undefined)?.[0]?.title ?? "");
    const begin = String(r.begin ?? r.start ?? "").slice(0, 10), end = r.end ? String(r.end).slice(0, 10) : null;
    if (!name || !isDay(begin) || (end && !isDay(end))) continue;
    if (!/ranking/i.test(service) && !/\b(core|spam|reviews?|helpful content|site reputation)\b.*\bupdate\b/i.test(name)) continue;
    const notes = (Array.isArray(r.updates) ? r.updates as Record<string, unknown>[] : []).filter((n) => n && typeof n === "object")
      .map((n) => ({ text: String(n.text ?? n.description ?? ""), day: String(n.when ?? n.created ?? n.modified ?? "").slice(0, 10) })).filter((n) => n.text).sort((a, b) => a.day.localeCompare(b.day));
    const month = namedMonth(name), early = !!month && begin < month, coming = early || [name, ...notes.map((n) => n.text)].some((t) => COMING.test(t) && !BEGUN.test(t));
    const said = notes.find((n) => isDay(n.day) && BEGUN.test(n.text) && (!month || n.day >= month))?.day ?? null;
    // Finished, so it did start; the month in its name is the earliest day it can have been.
    const start = !coming ? begin : said ?? (end && month && end >= month ? month : null);
    out.push({ name: name.replace(/^(?:released|announced|pre-?announced) the /i, "").replace(/\.$/, "").slice(0, 80), announced: coming ? begin : null, start, end: start ? end : null });
  }
  return out;
}

/** One list from the built-in dates and the live feed. Built-in dates win; the feed fills gaps and adds newer updates. */
export function mergeUpdates(known: SearchUpdate[], live: SearchUpdate[]): SearchUpdate[] {
  const id = (n: string) => n.toLowerCase().replace(/^the /, "").replace(/\s+/g, " ").trim(), out = new Map(known.map((u) => [id(u.name), u]));
  for (const u of live) {
    const k = out.get(id(u.name));
    out.set(id(u.name), k ? { name: k.name, announced: k.announced ?? u.announced, start: k.start ?? u.start, end: k.end ?? (k.start || u.start ? u.end : null) } : u);
  }
  return [...out.values()];
}
