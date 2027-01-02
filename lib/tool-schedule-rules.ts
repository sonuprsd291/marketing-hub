/** When each of the Hub's own tools runs (Settings → Tools & schedules). Pure: no server imports, so it can be unit-tested. */

export type Every = "day" | "week" | "2weeks" | "month";
export type ToolSchedule = {
  on: boolean;
  every: Every;
  /** Weekdays, 0 = Sunday … 6 = Saturday. Empty = any day, counted from the last run (only tools with `anyDay`). */
  days: number[];
  /** Day of the month for "month", 1–28 so every month has it. */
  date: number;
  /** The day this schedule was last changed. Null = never changed: the built-in schedule applies. Nothing due before it runs. */
  since: string | null;
};
export type ToolGroup = "seo" | "meta" | "google" | "website" | "social" | "content" | "reports";
export type ToolDef = {
  id: string; group: ToolGroup; /** Heading inside the group. */ sub?: string; label: string; text: string;
  /** How often it may run; empty = on/off only. */
  every: readonly Every[];
  /** Several weekdays may be ticked. */
  multi?: boolean;
  /** May run on any day, a week (or two, or a month) after the last run. */
  anyDay?: boolean;
  /** First hour (India time) it runs on its day. */
  hour: number;
  start: Pick<ToolSchedule, "every" | "days" | "date">;
};
const MON = { every: "week" as Every, days: [1], date: 1 }, WEEKLY = ["week", "2weeks", "month"] as const;

export const TOOLS = [
  { id: "rankings", group: "seo", label: "Keyword ranking check", text: "Looks up live Google positions for tracked keywords (DataForSEO, paid). Free Search Console positions update every day either way.", every: ["day", "week", "2weeks", "month"], multi: true, hour: 7, start: { every: "day", days: [], date: 1 } },
  { id: "volumes", group: "seo", label: "Search volume updates", text: "Fills in monthly searches for keywords that have none, and refreshes figures older than 4 weeks.", every: [], hour: 7, start: { every: "day", days: [], date: 1 } },
  { id: "site_scan", group: "website", label: "Website scan", text: "Scans each website, plus Google and Bing, for technical problems. Read-only.", every: WEEKLY, anyDay: true, hour: 0, start: { every: "week", days: [], date: 1 } },
  { id: "index_coverage", group: "seo", label: "Index coverage", text: "Checks a small batch of sitemap pages with Google and Bing every 15 minutes, all day.", every: [], hour: 0, start: { every: "day", days: [], date: 1 } },
  { id: "seo_autopilot", group: "seo", label: "SEO autopilot", text: "Technical fixes, page refresh, internal links, product pages, ideas and Google Business posts. Work waits for approval unless a client is set otherwise.", every: WEEKLY, hour: 9, start: MON },
  { id: "seo_ideas", group: "content", label: "SEO ideas from Search Console", text: "Writes ideas for clients whose autopilot SEO ideas are off, and updates what the AI learned from your team's decisions.", every: WEEKLY, hour: 9, start: MON },
  { id: "map_ranking", group: "seo", sub: "Local SEO", label: "Map ranking check", text: "Checks Google Maps positions around each branch that has automatic checks on (DataForSEO, paid).", every: WEEKLY, anyDay: true, hour: 7, start: { every: "week", days: [], date: 1 } },
  { id: "meta_ads", group: "meta", label: "Meta Ads checks", text: "Week-on-week changes and tired ads, plus budget pacing and AI ad ideas across platforms. Findings become ideas and ad changes within each client's limits.", every: WEEKLY, hour: 9, start: MON },
  { id: "google_ads", group: "google", label: "Google Ads checks", text: "Week-on-week changes and search terms to block or add. Also does budget pacing and AI ad ideas for clients whose Meta checks are off. Findings become ideas and ad changes within each client's limits.", every: WEEKLY, hour: 9, start: MON },
  { id: "social_ideas", group: "social", label: "Social post ideas", text: "Finds new post ideas. Nothing is posted.", every: WEEKLY, hour: 9, start: MON },
  { id: "weekly_reports", group: "reports", label: "Weekly client reports", text: "Creates each client's report for the last 7 days. It waits in Reports until a person sends it.", every: ["week"], hour: 9, start: MON },
  { id: "monthly_reports", group: "reports", label: "Monthly client reports", text: "Creates last month's report for each client. It waits in Reports until a person sends it.", every: ["month"], hour: 9, start: { every: "month", days: [], date: 1 } },
  { id: "weekly_emails", group: "reports", label: "Weekly summary emails", text: "SEO, ads and social summaries for your team, sent to the agency alert address.", every: ["week"], hour: 9, start: MON },
] as const satisfies readonly ToolDef[];

export type ToolId = (typeof TOOLS)[number]["id"];
export type ToolSchedules = Record<ToolId, ToolSchedule>;
export const TOOL_GROUPS: { id: ToolGroup; label: string }[] = [{ id: "seo", label: "SEO" }, { id: "meta", label: "Meta Ads" }, { id: "google", label: "Google Ads" }, { id: "website", label: "Website" }, { id: "social", label: "Social" }, { id: "content", label: "Content" }, { id: "reports", label: "Reports & emails" }];
export const toolDef = (id: ToolId): ToolDef => TOOLS.find((t) => t.id === id)!;
export const isTool = (v: unknown): v is ToolId => TOOLS.some((t) => t.id === v);
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const EVERY_LABEL: Record<Every, string> = { day: "Every day", week: "Every week", "2weeks": "Every 2 weeks", month: "Every month" };
const GAP: Record<Every, number> = { day: 1, week: 7, "2weeks": 14, month: 30 };

const DAY_MS = 864e5, num = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const iso = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const weekday = (n: number) => new Date(n * DAY_MS).getUTCDay();
const mondayOf = (n: number) => n - ((weekday(n) + 6) % 7);
const validDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(num(v));

/** A saved or submitted schedule, limited to what the tool allows. */
export function cleanSchedule(id: ToolId, raw: unknown): ToolSchedule {
  const t = toolDef(id), v = (raw && typeof raw === "object" ? raw : {}) as Partial<ToolSchedule>;
  const every = t.every.includes(v.every as Every) ? (v.every as Every) : t.start.every;
  let days = Array.isArray(v.days) ? [...new Set(v.days.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b) : t.start.days;
  if (every === "day" || every === "month") days = [];
  else {
    if (!t.multi || every === "2weeks") days = days.slice(0, 1);
    if (!days.length && !t.anyDay) days = t.start.days.length ? t.start.days : [1];
  }
  const date = Number(v.date);
  return { on: v.on !== false, every, days, date: Number.isInteger(date) && date >= 1 && date <= 28 ? date : t.start.date, since: validDay(v.since) ? v.since : null };
}
export function parseSchedules(raw: string | null | undefined): ToolSchedules {
  let v: Record<string, unknown> = {};
  try { const p = JSON.parse(raw ?? "{}"); if (p && typeof p === "object" && !Array.isArray(p)) v = p; } catch { /* built-in schedules */ }
  return Object.fromEntries(TOOLS.map((t) => [t.id, cleanSchedule(t.id, v[t.id])])) as ToolSchedules;
}
const same = (a: ToolSchedule, b: ToolSchedule) => a.on === b.on && a.every === b.every && a.days.join() === b.days.join() && a.date === b.date;
/** The schedule to save. Changing it starts it afresh from today, so a day that already passed is not caught up. */
export const changedSchedule = (id: ToolId, before: ToolSchedule, raw: unknown, today: string): ToolSchedule => {
  const next = { ...cleanSchedule(id, raw), since: before.since };
  return same(before, next) ? before : { ...next, since: today };
};

/** No fixed day: it counts from the last run. */
export const rolling = (s: ToolSchedule) => (s.every === "week" || s.every === "2weeks") && !s.days.length;

function dueOn(s: ToolSchedule, n: number): boolean {
  if (s.every === "day") return true;
  if (s.every === "month") return Number(iso(n).slice(8)) === s.date;
  if (!s.days.includes(weekday(n))) return false;
  if (s.every === "week") return true;
  // Every 2 weeks, counted from the first matching day on or after the schedule was set.
  const from = num(s.since ?? "2026-01-05"), first = from + ((s.days[0] - weekday(from) + 7) % 7);
  return (n - first) % 14 === 0;
}
/** The latest scheduled day up to `day`: names the run, so each run happens once. Null when there is none. */
export function cycleOf(s: ToolSchedule, day: string): string | null {
  const n = num(day), since = s.since ? num(s.since) : -Infinity;
  for (let i = n; i > n - 32 && i >= since; i--) if (dueOn(s, i)) return iso(i);
  return null;
}
/**
 * The run that should happen now, or null. It starts at the tool's hour on its day and may catch up (many clients, a server
 * that was off) until the end of that Monday–Sunday week, and always for 2 more days.
 */
export function runDue(id: ToolId, s: ToolSchedule, day: string, hour: number): string | null {
  if (!s.on || rolling(s)) return null;
  const cycle = cycleOf(s, day);
  if (!cycle || (cycle === day && hour < toolDef(id).hour)) return null;
  const n = num(day), c = num(cycle);
  return mondayOf(n) === mondayOf(c) || n - c <= 2 ? cycle : null;
}
/** For tools that remember when each item last ran (`last`, a date): is it due today? */
export function dueSince(id: ToolId, s: ToolSchedule, last: string | null | undefined, day: string, hour = 24): boolean {
  if (!s.on) return false;
  if (rolling(s)) return !last || num(day) - num(last) >= GAP[s.every];
  const cycle = runDue(id, s, day, hour);
  return !!cycle && (!last || last < cycle);
}

/** The next scheduled day from today on; null when it is off or has no fixed day. */
export function nextRun(id: ToolId, s: ToolSchedule, day: string, hour: number): string | null {
  if (!s.on || rolling(s)) return null;
  const n = num(day), from = Math.max(n, s.since ? num(s.since) : n);
  // Today still counts until its hour has passed, and on the day the schedule was set.
  for (let i = from; i < n + 63; i++) if (dueOn(s, i) && (i > n || hour <= toolDef(id).hour || s.since === day)) return iso(i);
  return null;
}
/** Rough number of runs in a month, for cost estimates. */
export const runsPerMonth = (s: ToolSchedule) => (!s.on ? 0 : s.every === "day" ? 30 : s.every === "month" ? 1 : s.every === "2weeks" ? 2.2 : 4.3 * Math.max(1, s.days.length));

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
/** "every Monday from 9:00", "every 2 weeks on Friday from 9:00", "on the 3rd of each month from 9:00", "off". */
export function scheduleText(id: ToolId, s: ToolSchedule): string {
  if (!s.on) return "off";
  const t = toolDef(id);
  if (!t.every.length) return "on";
  const at = t.hour ? ` from ${t.hour}:00` : "";
  if (s.every === "day") return `every day${at}`;
  if (s.every === "month") return `on the ${ordinal(s.date)} of each month${at}`;
  if (rolling(s)) return s.every === "week" ? "every 7 days" : "every 14 days";
  const days = [...s.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_NAMES[d]);
  return s.every === "week" ? `every ${list(days)}${at}` : `every 2 weeks on ${days[0]}${at}`;
}
export const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
