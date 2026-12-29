/**
 * Retesting alerts: when the daily check may close one, when a closed one comes back, and what "This was us" keeps quiet.
 * An alert closes on its own only when a check that worked says the problem is gone; a check that failed changes nothing.
 * Pure (no server imports) so scripts/test-alert-recheck.mjs can import it.
 */
import { unpublishedMessage, type WpSnapshot } from "./site-security-rules";

/** items: what is still wrong (account ids, plugins, pages). ours: the ones the team said were theirs. usual: the normal figure when it started. */
export type Evidence = { items?: string[]; ours?: string[]; usual?: number };
export type Finding = { type: string; severity: string; message: string; evidence?: Evidence };
export type ClosedHow = "fixed" | "ours" | "away" | "auto" | "replaced";
export type AlertRow = { resolved: boolean; closedHow: string | null; quiet: boolean; day: string; lastDay: string | null; evidence: Evidence | null; message: string; severity?: string };
/** What one daily check learned. Types it says nothing about could not be checked. */
export type Checked = { found: Finding[]; gone: Map<string, string>; still: Set<string>; items: Map<string, { items: string[]; ours: string[]; /** What to say now that some of it is over. */ message?: string; severity?: string }> };
export const emptyChecked = (): Checked => ({ found: [], gone: new Map(), still: new Set(), items: new Map() });

/** A closed alert that returns after this long is a new problem, not the old one. */
export const REOPEN_DAYS = 90;
/** Things that happened once: no check can prove them gone, so a person closes them. */
export const oneOff = (type: string) => /^(ad_rule:|auto_undo:)/.test(type);
/** Alerts that need a source to be tested. Without it they can never be confirmed or cleared, so they close and say why. */
const NEEDS: { type: RegExp; source: "meta" | "google_ads" | "ads" | "gsc" | "website" | "ga4" | "gbp" }[] = [
  { type: /^meta_/, source: "meta" }, { type: /^gads_/, source: "google_ads" }, { type: /^budget_/, source: "ads" }, { type: /^(seo_clicks_drop|rank_drop)$/, source: "gsc" },
  { type: /^(site_down|robots_server_error|sitemap_problems|broken_pages|missing_pages_hidden|content_quality)$/, source: "website" }, { type: /^ga4_/, source: "ga4" }, { type: /^gbp_(reviews_(stalled|slowing)|profile_changed)$/, source: "gbp" },
];
const SOURCE_NAME = { meta: "Meta Ads", google_ads: "Google Ads", ads: "An ad account", gsc: "Search Console", website: "The website", ga4: "GA4", gbp: "Google Business Profile" } as const;
/** Why an alert can't be tested any more, or null while its source is connected. */
export function untestable(type: string, connected: Record<keyof typeof SOURCE_NAME, boolean>): string | null {
  const n = NEEDS.find((x) => x.type.test(type));
  return n && !connected[n.source] ? `${SOURCE_NAME[n.source]} is no longer ${n.source === "website" ? "saved for this client" : "connected"}, so this can't be tested. It was not confirmed as fixed.` : null;
}
/** Alerts about one day's ad figures. When no ads run any more there is no such day left to compare. */
const DAY_FIGURE = /^(meta_(cpl_high|cpl_spike|low_ctr|zero_leads)|gads_(cpc_spike|cost_spike|zero_conv))$/;
/** Day-figure alerts of an ad source that was read and showed nothing for the whole period. "Stopped spending" stays: that is still true. */
export const adsQuiet = (types: Iterable<string>, prefix: "meta_" | "gads_", x: { read: boolean; spend: number; impressions: number }): string[] => (x.read && !(x.spend > 0) && !(x.impressions > 0) ? [...types].filter((t) => t.startsWith(prefix) && DAY_FIGURE.test(t)) : []);
/** One bad day's cost or click rate, not seen again for this long, is old news. Days without any leads are left out: those need proof. */
export const DAY_FIGURE_DAYS = 7;
export const oldDayFigure = (type: string, row: Pick<AlertRow, "resolved" | "day" | "lastDay">, today: string) => /^(meta_(cpl_high|cpl_spike|low_ctr)|gads_(cpc_spike|cost_spike))$/.test(type) && !row.resolved && daysBetween(row.lastDay ?? row.day, today) > DAY_FIGURE_DAYS;
/** The numbers left after taking out campaigns that only buy views: those are not judged on clicks or cost per lead. */
export function withoutAwareness<T extends { spend: number; impressions: number; clicks: number; leads: number }>(t: T, rows: { date: string; spend: number; impressions: number; clicks: number; leads: number }[], range: { start: string; end: string }): T {
  const out = { ...t };
  for (const r of rows) if (r.date >= range.start && r.date <= range.end) for (const k of ["spend", "impressions", "clicks", "leads"] as const) out[k] = Math.max(0, out[k] - r[k]) as T[typeof k];
  return out;
}
/** After this many days without spend it is a paused account, not an emergency. */
export const STOPPED_URGENT_DAYS = 7;
/**
 * An open "stopped spending" alert, retested. It must not keep saying "yesterday" for weeks, and a restart that has
 * since ended in too little spend to matter closes it. lastSpend = last day with any spend; average = per day, last week.
 */
export function stoppedNow(row: Pick<AlertRow, "day" | "lastDay">, x: { label: string; lastSpend: string | null; average: number; minimum: number; today: string; date: (day: string) => string }): { gone: string } | { message: string; severity: "critical" | "warning" } {
  if (x.lastSpend && x.lastSpend > (row.lastDay ?? row.day) && x.average < x.minimum) return { gone: `${x.label} spent again until ${x.date(x.lastSpend)}. What it spends now is too little to watch.` };
  const since = x.lastSpend ?? row.day;
  return { severity: daysBetween(since, x.today) > STOPPED_URGENT_DAYS ? "warning" : "critical", message: `${x.label} has spent nothing since ${x.date(since)}. If you paused it on purpose, press “This was us”. If not, check billing, approvals and paused campaigns.` };
}
export const SECURITY = ["wp_new_admin", "wp_plugins_changed", "posts_unpublished"] as const;

const uniq = (xs: string[]) => [...new Set(xs)];
/** Alerts raised before evidence was kept: read it back from their own words. Null = not certain, so never closed by the check. */
export function itemsOf(type: string, message: string, evidence: Evidence | null): string[] | null {
  if (evidence?.items) return evidence.items;
  if (evidence?.ours) return [];
  if (type === "wp_new_admin") { const m = /\(user ids? ([\d, ]+)\)/.exec(message); return m ? uniq(m[1].split(",").map((x) => x.trim()).filter(Boolean)) : null; }
  if (type === "wp_plugins_changed") {
    if (/ and \d+ more/.test(message)) return null;
    const names = (re: RegExp) => re.exec(message)?.[1].split(", ").map((x) => x.trim()).filter(Boolean) ?? [];
    const out = [...names(/installed: (.+?)\.(?= |$)/).map((n) => `added:${n}`), ...names(/switched off: (.+?)\.(?= |$)/).map((n) => `stopped:${n}`)];
    return out.length ? out : null;
  }
  return null;
}

/** The items that are still wrong on the site today. Null when that part of the site could not be read. */
export function stillThere(type: string, items: string[], cur: WpSnapshot): string[] | null {
  if (type === "wp_new_admin") { if (!cur.admins) return null; const now = new Set(cur.admins.map((a) => String(a.id))); return items.filter((i) => now.has(i)); }
  if (type === "wp_plugins_changed") {
    if (!cur.plugins) return null;
    const by = new Map(cur.plugins.map((p) => [p.plugin.split("/")[0], p]));
    // A security plugin counts as fixed only when it is on again: one that was deleted is still missing.
    return items.filter((i) => { const p = by.get(i.replace(/^\w+:/, "")); return i.startsWith("stopped:") ? !p?.active : !!p; });
  }
  if (type === "posts_unpublished") { if (!cur.published) return null; const now = new Set(cur.published); return items.filter((i) => !now.has(i)); }
  return null;
}

/** Retests the security alerts against today's reading of the site. */
export function recheckSecurity(rows: Map<string, AlertRow>, cur: WpSnapshot, out: Checked, planned: ReadonlySet<string> = new Set()) {
  for (const type of SECURITY) {
    const row = rows.get(type); if (!row || (row.resolved && !row.closedHow)) continue;
    const items = itemsOf(type, row.message, row.evidence); if (!items) continue;
    const there = stillThere(type, items, cur), left = there?.filter((i) => !planned.has(i)), ours = stillThere(type, row.evidence?.ours ?? [], cur); if (!left || !ours) continue;
    // Pages are named from today's reading; without one the first message stays. New ones found today are counted in.
    const now = type === "posts_unpublished" ? uniq([...left, ...(out.found.find((f) => f.type === type)?.evidence?.items ?? [])]).filter((i) => !ours.includes(i)) : [], named = now.length > 0 && cur.leftPublished?.some((p) => now.includes(p.key));
    out.items.set(type, { items: left, ours, ...(named ? { message: unpublishedMessage(now, cur.leftPublished, true) } : {}) });
    if (left.length) out.still.add(type); else if (!ours.length || !row.quiet) out.gone.set(type, there!.length ? "The pages were removed on purpose." : GONE_SECURITY[type]);
  }
}
const GONE_SECURITY: Record<(typeof SECURITY)[number], string> = { wp_new_admin: "The administrator account no longer exists.", wp_plugins_changed: "The plugins are back as they were.", posts_unpublished: "The pages are published again." };

export type Step = "create" | "refresh" | "reopen" | "close" | "unquiet" | "none";
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;
const RANK: Record<string, number> = { info: 0, warning: 1, critical: 2 };
const leading = (m: string) => Number(/^(\d+) /.exec(m)?.[1] ?? NaN);
/** Something put away comes back only when it is worse: more serious, about something new, or at least twice as many (and five more). */
export function worse(row: Pick<AlertRow, "severity" | "evidence" | "message">, f: Finding): boolean {
  if ((RANK[f.severity] ?? 0) > (RANK[row.severity ?? "critical"] ?? 0)) return true;
  // A dropped keyword is kept as "place|keyword"; the place differs a little from week to week.
  const name = (i: string) => i.replace(/^[\d.]+\|/, ""), known = [...(row.evidence?.items ?? []), ...(row.evidence?.ours ?? [])].map(name), was = leading(row.message), is = leading(f.message);
  if (row.evidence?.items && f.evidence?.items?.some((i) => !known.includes(name(i)))) return true;
  return is >= was * 2 && is >= was + 5;
}
/** What to do with the newest alert of one kind after a check. */
export function nextStep(row: AlertRow | null, x: { finding?: Finding | null; gone?: boolean; still?: boolean; day: string }): Step {
  const f = x.finding ?? null;
  if (!row) return f ? "create" : "none";
  if (!row.resolved) return f ? "refresh" : x.gone ? "close" : "none";
  // Closed before the Hub kept who closed it: leave it in the past.
  if (!row.closedHow) return f ? "create" : "none";
  if (!f) return x.gone && row.quiet ? "unquiet" : x.still && !row.quiet ? "reopen" : "none";
  if (row.quiet && row.closedHow === "away") return worse(row, f) ? "reopen" : "none";
  if (f.evidence?.items) { if (!f.evidence.items.some((i) => !(row.evidence?.ours ?? []).includes(i))) return "none"; return "reopen"; }
  if (row.quiet) return "none";
  const last = row.lastDay ?? row.day;
  // Closed today after today's check: the same reading must not open it again.
  if (daysBetween(last, x.day) <= 0) return "none";
  return daysBetween(last, x.day) > REOPEN_DAYS ? "create" : "reopen";
}

/** Evidence after a check: what is still wrong plus what is new, without what the team said was theirs. */
export function mergeEvidence(row: AlertRow | null, f: Finding | null, now?: { items: string[]; ours: string[] }): Evidence | null {
  const had = row ? now?.items ?? (row.resolved ? [] : itemsOf(f?.type ?? "", row.message, row.evidence) ?? []) : [], ours = now?.ours ?? row?.evidence?.ours ?? [], usual = row && !row.resolved ? row.evidence?.usual ?? f?.evidence?.usual : f?.evidence?.usual;
  const isItems = !!f?.evidence?.items || !!now, items = uniq([...had, ...(f?.evidence?.items ?? [])]).filter((i) => !ours.includes(i));
  const out: Evidence = { ...(isItems ? { items } : {}), ...(ours.length ? { ours } : {}), ...(usual !== undefined ? { usual } : {}) };
  return Object.keys(out).length ? out : null;
}
/** "This was us": everything it was about is now known to be the team's. */
export const markOurs = (type: string, message: string, e: Evidence | null): Evidence | null => { const items = itemsOf(type, message, e); return items ? { ...e, items: [], ours: uniq([...(e?.ours ?? []), ...items]) } : e; };

export const HOW_LABEL: Record<ClosedHow, string> = { fixed: "Resolved", ours: "This was us", away: "Put away", auto: "Closed by the daily check", replaced: "Replaced by a newer alert" };
/** One plain line under an open alert: what the last check could say about it. */
export function checkLine(a: { type: string; checkState: string | null; checkedAt: Date | null }, date: (d: Date) => string): string {
  if (oneOff(a.type)) return "This happened once, so the Hub can't retest it. Close it when you have dealt with it.";
  if (!a.checkedAt || !a.checkState) return "The next daily check will test this again.";
  return a.checkState === "still" ? `Tested ${date(a.checkedAt)}: still there.` : `Tested ${date(a.checkedAt)}: could not confirm it is fixed, so it stays open.`;
}
