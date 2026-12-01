/** Agency task tracking: pure rules (no server imports) so scripts/test-tasks.mjs can import them. */
import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth } from "date-fns";

export const TASK_SERVICES = [
  { key: "seo", label: "SEO", types: ["Keyword research", "On-page optimisation", "Technical fix", "Blog / article", "Backlinks / off-page", "Local SEO", "Rank check"] },
  { key: "google_ads", label: "Google Ads", types: ["Campaign setup", "Ad copy", "Keywords & negatives", "Bid / budget optimisation", "Conversion tracking", "Performance review"] },
  { key: "meta_ads", label: "Meta Ads", types: ["Campaign setup", "Ad creative", "Audience build", "Budget optimisation", "Pixel / tracking", "A/B test", "Performance review"] },
  { key: "social", label: "Social media", types: ["Content calendar", "Post design", "Reel / video", "Captions", "Publishing", "Community replies", "Influencer outreach"] },
  { key: "content", label: "Content writing", types: ["Blog post", "Landing page copy", "Website copy", "Case study", "Brochure", "Press release"] },
  { key: "design", label: "Design", types: ["Social creative", "Ad banner", "Brand / logo", "Brochure / print", "Presentation"] },
  { key: "video", label: "Video", types: ["Shoot", "Edit", "Reel", "Motion graphics", "Thumbnail"] },
  { key: "website", label: "Website", types: ["Page update", "Landing page build", "Speed fix", "Bug fix", "Plugin / theme update", "Tracking setup", "Backup / security"] },
  { key: "gbp", label: "Google Business Profile", types: ["GBP post", "Review replies", "Photos", "Profile update", "Q&A"] },
  { key: "email", label: "Email & WhatsApp", types: ["Newsletter", "Campaign", "Automation", "List cleanup", "Template"] },
  { key: "marketplace", label: "Marketplaces", types: ["IndiaMART listing", "Product listing", "Lead follow-up setup", "Catalogue update"] },
  { key: "linkedin", label: "LinkedIn", types: ["Company post", "Article", "Page optimisation", "Outreach"] },
  { key: "reporting", label: "Reporting & meetings", types: ["Monthly report", "Weekly update", "Client call", "Strategy meeting", "Audit"] },
  { key: "strategy", label: "Strategy & planning", types: ["Marketing plan", "Competitor research", "Proposal", "Onboarding"] },
  { key: "other", label: "Other", types: ["Admin", "Internal", "Other"] },
] as const;
export type TaskService = typeof TASK_SERVICES[number]["key"];
export const SERVICE_KEYS = TASK_SERVICES.map((s) => s.key) as TaskService[];
export const serviceLabel = (k: string) => TASK_SERVICES.find((s) => s.key === k)?.label ?? "Other";

export const TASK_STATUSES = [
  { key: "todo", label: "To do", open: true },
  { key: "in_progress", label: "In progress", open: true },
  { key: "review", label: "Internal review", open: true },
  { key: "client_review", label: "Waiting on client", open: true },
  { key: "done", label: "Done", open: false },
  { key: "cancelled", label: "Cancelled", open: false },
] as const;
export type TaskStatus = typeof TASK_STATUSES[number]["key"];
export const STATUS_KEYS = TASK_STATUSES.map((s) => s.key) as TaskStatus[];
export const OPEN_STATUSES = TASK_STATUSES.filter((s) => s.open).map((s) => s.key) as TaskStatus[];
export const statusLabel = (k: string) => TASK_STATUSES.find((s) => s.key === k)?.label ?? k;
export const isOpen = (status: string) => (OPEN_STATUSES as string[]).includes(status);
// ─── Deliverable links: a task can hold several (e.g. 4 off-page articles), each with an optional label ───
export type TaskLink = { url: string; label: string | null };
export const MAX_TASK_LINKS = 20;
export const isLink = (u: string | null | undefined) => !!u && u.length <= 1000 && /^https?:\/\/\S+$/i.test(u.trim());
/** All of a task's links. Tasks saved before multi-link support only have `deliverableUrl`. */
export function taskLinks(t: { links?: TaskLink[] | null; deliverableUrl: string | null }): TaskLink[] {
  const list = (t.links ?? []).filter((l) => isLink(l?.url));
  return list.length ? list : isLink(t.deliverableUrl) ? [{ url: t.deliverableUrl!.trim(), label: null }] : [];
}
/** Form rows → links. Blank rows are skipped; a bad link or too many throws a plain-English error. */
export function parseLinks(urls: string[], labels: string[]): TaskLink[] {
  const out: TaskLink[] = [];
  urls.forEach((raw, i) => {
    const url = raw.trim(), label = (labels[i] ?? "").trim().slice(0, 80) || null;
    if (!url) return;
    if (!isLink(url)) throw new Error(`Link ${i + 1}: use a full web address starting with https://`);
    out.push({ url, label });
  });
  if (out.length > MAX_TASK_LINKS) throw new Error(`A task can hold up to ${MAX_TASK_LINKS} links.`);
  return out;
}
/** Replace the first (main) link, keeping the others. An empty url removes it. */
export function withMainLink(links: TaskLink[], url: string): TaskLink[] {
  const rest = links.slice(1), u = url.trim();
  return u ? [{ url: u, label: links[0]?.label ?? null }, ...rest] : rest;
}

/** A task can only be Done once its deliverable link is filled in. Returns the error to show, or null. */
export const deliverableError = (status: string, url: string | null | undefined) => status === "done" && !/^https?:\/\/\S+/i.test((url ?? "").trim()) ? "Add the deliverable link before marking this task done." : null;

export const TASK_PRIORITIES = [
  { key: "low", label: "Low" },
  { key: "normal", label: "Normal" },
  { key: "high", label: "High" },
  { key: "urgent", label: "Urgent" },
] as const;
export type TaskPriority = typeof TASK_PRIORITIES[number]["key"];
export const PRIORITY_KEYS = TASK_PRIORITIES.map((p) => p.key) as TaskPriority[];
export const priorityRank = (p: string) => ({ urgent: 0, high: 1, normal: 2, low: 3 } as Record<string, number>)[p] ?? 2;

export const RECURRENCES = [{ key: "none", label: "Does not repeat" }, { key: "weekly", label: "Every week" }, { key: "monthly", label: "Every month" }] as const;
export type Recurrence = typeof RECURRENCES[number]["key"];
export const RECURRENCE_KEYS = RECURRENCES.map((r) => r.key) as Recurrence[];

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/** Due date of the next copy of a repeating task. Monthly keeps the day of month (31st → last day of a short month). */
export function nextDue(due: string | null, recurrence: string, today: string): string | null {
  if (recurrence === "none") return null;
  const base = parseISO(due ?? today);
  return ymd(recurrence === "weekly" ? addDays(base, 7) : addMonths(base, 1));
}

export const isOverdue = (t: { status: string; dueDate: string | null }, today: string) => isOpen(t.status) && !!t.dueDate && t.dueDate < today;

/** Was a finished task done on or before its due date? Tasks without a due date count as on time. */
export function onTime(t: { dueDate: string | null; completedAt: Date | string | null }) {
  if (!t.completedAt) return false;
  if (!t.dueDate) return true;
  const done = typeof t.completedAt === "string" ? t.completedAt.slice(0, 10) : ymd(t.completedAt);
  return done <= t.dueDate;
}

/** "1h 30m", "1.5h", "90m", "90", "1:30" → minutes. Plain numbers are minutes. Returns null when unreadable. */
export function parseMinutes(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d+):([0-5]\d)$/.exec(s))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = /^(?:(\d+(?:\.\d+)?)h(?:rs?|ours?)?)?(?:(\d+)m(?:ins?)?)?$/.exec(s)) && (m[1] || m[2])) {
    const total = Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0));
    return total > 0 && total <= 24 * 60 ? total : null;
  }
  if (/^\d+$/.test(s)) { const n = Number(s); return n > 0 && n <= 24 * 60 ? n : null; }
  return null;
}
export function fmtMinutes(min: number) {
  if (!min) return "0h";
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

/** "2026-11" → the calendar month's first and last day. Falls back to `fallback` for bad input. */
export function monthRange(month: string | undefined, fallback: string) {
  const ok = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : fallback;
  const d = parseISO(`${ok}-01`);
  return { month: ok, start: ymd(startOfMonth(d)), end: ymd(endOfMonth(d)), label: format(d, "MMMM yyyy"), prev: format(addMonths(d, -1), "yyyy-MM"), next: format(addMonths(d, 1), "yyyy-MM") };
}

// ─── Templates: a month of standard retainer work in one click ───
export type PackItem = { title: string; service: TaskService; type: string; day: number; estimate?: number; priority?: TaskPriority };
export const TASK_PACKS: { key: string; label: string; description: string; items: PackItem[] }[] = [
  { key: "onboarding", label: "New client onboarding", description: "Access, tracking, audits and the first-month plan.", items: [
    { title: "Kick-off call and goals", service: "strategy", type: "Onboarding", day: 1, estimate: 60, priority: "high" },
    { title: "Collect logins: website, Google, Meta, GBP", service: "strategy", type: "Onboarding", day: 2, estimate: 30, priority: "high" },
    { title: "Connect accounts in the Hub", service: "other", type: "Admin", day: 3, estimate: 30 },
    { title: "Check GA4, Search Console and pixel tracking", service: "website", type: "Tracking setup", day: 4, estimate: 60 },
    { title: "Website SEO audit", service: "seo", type: "Technical fix", day: 6, estimate: 120 },
    { title: "Competitor research", service: "strategy", type: "Competitor research", day: 7, estimate: 90 },
    { title: "Keyword research", service: "seo", type: "Keyword research", day: 8, estimate: 120 },
    { title: "Google Business Profile audit", service: "gbp", type: "Profile update", day: 8, estimate: 45 },
    { title: "First-month marketing plan", service: "strategy", type: "Marketing plan", day: 10, estimate: 120, priority: "high" },
  ] },
  { key: "seo_monthly", label: "Monthly SEO retainer", description: "On-page, content, local and off-page work for one month.", items: [
    { title: "Rank and traffic check", service: "seo", type: "Rank check", day: 2, estimate: 30 },
    { title: "Fix top technical issues", service: "seo", type: "Technical fix", day: 5, estimate: 120 },
    { title: "Optimise 5 pages (titles, meta, content)", service: "seo", type: "On-page optimisation", day: 8, estimate: 180 },
    { title: "Blog post 1", service: "content", type: "Blog post", day: 10, estimate: 180 },
    { title: "Blog post 2", service: "content", type: "Blog post", day: 20, estimate: 180 },
    { title: "Backlinks / citations", service: "seo", type: "Backlinks / off-page", day: 15, estimate: 120 },
    { title: "4 GBP posts", service: "gbp", type: "GBP post", day: 12, estimate: 60 },
    { title: "Reply to Google reviews", service: "gbp", type: "Review replies", day: 25, estimate: 30 },
  ] },
  { key: "social_monthly", label: "Monthly social media (12 posts)", description: "Calendar, designs, reels, captions and publishing.", items: [
    { title: "Plan next month's content calendar", service: "social", type: "Content calendar", day: 1, estimate: 90, priority: "high" },
    { title: "Send calendar for client approval", service: "social", type: "Content calendar", day: 3, estimate: 15 },
    { title: "Design posts 1–6", service: "design", type: "Social creative", day: 6, estimate: 240 },
    { title: "Design posts 7–12", service: "design", type: "Social creative", day: 16, estimate: 240 },
    { title: "Reels (2)", service: "video", type: "Reel", day: 12, estimate: 240 },
    { title: "Write captions and hashtags", service: "social", type: "Captions", day: 7, estimate: 60 },
    { title: "Schedule posts in the Hub", service: "social", type: "Publishing", day: 8, estimate: 45 },
    { title: "Reply to comments and DMs", service: "social", type: "Community replies", day: 28, estimate: 60 },
  ] },
  { key: "google_ads_monthly", label: "Monthly Google Ads management", description: "Weekly optimisation, search terms and conversion checks.", items: [
    { title: "Search terms review and negatives (week 1)", service: "google_ads", type: "Keywords & negatives", day: 3, estimate: 45 },
    { title: "Bid and budget optimisation", service: "google_ads", type: "Bid / budget optimisation", day: 8, estimate: 60 },
    { title: "New ad copy test", service: "google_ads", type: "Ad copy", day: 10, estimate: 60 },
    { title: "Search terms review and negatives (week 3)", service: "google_ads", type: "Keywords & negatives", day: 17, estimate: 45 },
    { title: "Conversion tracking check", service: "google_ads", type: "Conversion tracking", day: 20, estimate: 30 },
    { title: "Month performance review", service: "google_ads", type: "Performance review", day: 27, estimate: 60 },
  ] },
  { key: "meta_ads_monthly", label: "Monthly Meta Ads management", description: "Creatives, audiences, budgets and testing.", items: [
    { title: "New ad creatives (3)", service: "meta_ads", type: "Ad creative", day: 4, estimate: 180 },
    { title: "Audience refresh", service: "meta_ads", type: "Audience build", day: 6, estimate: 45 },
    { title: "A/B test setup", service: "meta_ads", type: "A/B test", day: 9, estimate: 60 },
    { title: "Budget optimisation", service: "meta_ads", type: "Budget optimisation", day: 15, estimate: 45 },
    { title: "Lead quality check with client", service: "meta_ads", type: "Performance review", day: 20, estimate: 30 },
    { title: "Month performance review", service: "meta_ads", type: "Performance review", day: 27, estimate: 60 },
  ] },
  { key: "reporting_monthly", label: "Monthly reporting & review", description: "Report, client call and next-month plan.", items: [
    { title: "Prepare monthly report", service: "reporting", type: "Monthly report", day: 3, estimate: 90, priority: "high" },
    { title: "Monthly review call with client", service: "reporting", type: "Client call", day: 5, estimate: 45 },
    { title: "Plan next month's priorities", service: "strategy", type: "Marketing plan", day: 6, estimate: 60 },
  ] },
];

/** Tasks for a pack in the given month. Days past the month's end land on its last day. */
export function expandPack(key: string, month: string) {
  const pack = TASK_PACKS.find((p) => p.key === key);
  if (!pack) throw new Error("Unknown template.");
  const start = parseISO(`${month}-01`), last = endOfMonth(start).getDate();
  return pack.items.map((i) => ({ title: i.title, service: i.service, type: i.type, priority: i.priority ?? "normal", estimateMinutes: i.estimate ?? null, dueDate: ymd(addDays(start, Math.min(i.day, last) - 1)) }));
}

// ─── Monthly work summary ───
export type WorkTask = { id: string; clientId: string | null; service: string; status: string; assigneeId: string | null; dueDate: string | null; completedAt: Date | string | null };
export type WorkLog = { taskId: string; userId: string | null; minutes: number };
type Bucket = { done: number; onTime: number; minutes: number; open: number; overdue: number };
const empty = (): Bucket => ({ done: 0, onTime: 0, minutes: 0, open: 0, overdue: 0 });

/**
 * Roll up a month: `done` = tasks finished in the month, `open`/`overdue` = still open now,
 * `minutes` = time logged in the month (by the person who logged it, on the task's client and service).
 */
export function summarizeWork(done: WorkTask[], open: WorkTask[], logs: WorkLog[], tasksById: Map<string, WorkTask>, today: string) {
  const total = empty();
  const byClient = new Map<string, Bucket>(), byService = new Map<string, Bucket>(), byMember = new Map<string, Bucket>();
  const at = (m: Map<string, Bucket>, k: string) => { let b = m.get(k); if (!b) m.set(k, (b = empty())); return b; };
  const each = (t: WorkTask, member: string | null, f: (b: Bucket) => void) => { f(total); f(at(byClient, t.clientId ?? "")); f(at(byService, t.service)); f(at(byMember, member ?? "")); };
  for (const t of done) { const ot = onTime(t); each(t, t.assigneeId, (b) => { b.done++; if (ot) b.onTime++; }); }
  for (const t of open) { const od = isOverdue(t, today); each(t, t.assigneeId, (b) => { b.open++; if (od) b.overdue++; }); }
  for (const l of logs) {
    const t = tasksById.get(l.taskId);
    if (!t) continue;
    total.minutes += l.minutes; at(byClient, t.clientId ?? "").minutes += l.minutes; at(byService, t.service).minutes += l.minutes; at(byMember, l.userId ?? "").minutes += l.minutes;
  }
  const onTimeRate = (b: Bucket) => (b.done ? Math.round((b.onTime / b.done) * 100) : null);
  return { total, byClient, byService, byMember, onTimeRate };
}

/** Sort open work: overdue first, then nearest due date, then priority. */
export function taskOrder(a: { dueDate: string | null; priority: string }, b: { dueDate: string | null; priority: string }) {
  const ad = a.dueDate ?? "9999", bd = b.dueDate ?? "9999";
  return ad === bd ? priorityRank(a.priority) - priorityRank(b.priority) : ad < bd ? -1 : 1;
}

// ─── Fast paths for the Tasks page ───
/** Quick "when is it due" filters. */
export const DUE_FILTERS = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Due today" },
  { key: "week", label: "Due in 7 days" },
  { key: "nodate", label: "No due date" },
] as const;
export type DueFilter = typeof DUE_FILTERS[number]["key"];
export const dueFilterOf = (v: string | undefined): DueFilter | "" => (DUE_FILTERS.some((d) => d.key === v) ? (v as DueFilter) : "");
/** Does an open task match a due filter? `week` = today through 7 days out, like the stat card. */
export function matchesDue(t: { status: string; dueDate: string | null }, filter: DueFilter | "", today: string, weekEnd: string) {
  if (!filter) return true;
  if (filter === "nodate") return !t.dueDate;
  if (!t.dueDate) return false;
  return filter === "overdue" ? isOverdue(t, today) : filter === "today" ? t.dueDate === today : t.dueDate >= today && t.dueDate <= weekEnd;
}

/** The one-click next step for an open task on the board. */
const NEXT_STEP: Record<string, { status: TaskStatus; label: string }> = {
  todo: { status: "in_progress", label: "Start" },
  in_progress: { status: "review", label: "Send for review" },
  review: { status: "client_review", label: "Send to client" },
  client_review: { status: "done", label: "Approved, mark done" },
};
export const nextStep = (status: string) => NEXT_STEP[status] ?? null;

/** Finds the teammate a person means: "me", an email, or a name (or part of it). Only active members. */
export function matchMember<T extends { id: string; name: string | null; email: string; active: boolean }>(members: T[], ref: string, meId: string): { member: T } | { error: string } {
  const r = ref.trim().toLowerCase(), live = members.filter((m) => m.active);
  if (!r) return { error: "Say who the task is for." };
  if (r === "me" || r === "myself") { const me = live.find((m) => m.id === meId); return me ? { member: me } : { error: "Your account is not active." }; }
  const exact = live.find((m) => m.email.toLowerCase() === r || (m.name ?? "").toLowerCase() === r);
  if (exact) return { member: exact };
  const hits = live.filter((m) => (m.name ?? "").toLowerCase().includes(r) || m.email.toLowerCase().split("@")[0].includes(r));
  if (hits.length === 1) return { member: hits[0] };
  if (!hits.length) return { error: `No active teammate matches “${ref}”.` };
  return { error: `“${ref}” matches more than one teammate: ${hits.map((m) => m.name || m.email).join(", ")}. Use their email.` };
}
