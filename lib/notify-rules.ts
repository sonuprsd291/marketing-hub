/* Notifications: what a person can switch on or off, and how each one reads. Pure (no server imports). */
import type { Permission } from "./permissions";

export const NOTIFY_FEATURES = [
  { id: "alerts", label: "Alerts", text: "A new problem with ads, rankings, tracking or a website.", on: true },
  { id: "website", label: "SEO & website changes", text: "A website change is ready to approve.", on: true, needs: "edit_content" },
  { id: "ads", label: "Ad changes", text: "A Meta or Google Ads change is ready to approve.", on: true, needs: "edit_content" },
  { id: "social", label: "Social posts", text: "A post is ready to approve, went live or failed.", on: true, needs: "edit_content" },
  { id: "creators", label: "Creators", text: "A message to a creator is ready to approve.", on: true, needs: "edit_content" },
  { id: "leads", label: "Leads", text: "New leads from the client's CRM or IndiaMART.", on: true },
  { id: "reviews", label: "Google reviews", text: "A client got a new Google review.", on: true },
  { id: "reports", label: "Reports", text: "A client report is ready to review and send.", on: true, needs: "generate_reports" },
  { id: "tasks", label: "Your tasks", text: "Each morning: tasks given to you that are due or late.", on: true },
  { id: "ideas", label: "Ideas", text: "New SEO, ad and social ideas.", on: false },
  { id: "jobs", label: "Failed jobs", text: "A daily sync or other scheduled job stopped with an error.", on: true, needs: "manage_settings" },
] as const satisfies readonly { id: string; label: string; text: string; on: boolean; needs?: Permission }[];
export type NotifyFeature = (typeof NOTIFY_FEATURES)[number]["id"];

/** Emails the Hub sends to the agency's alert address. */
export const NOTIFY_EMAILS = [
  { id: "alerts", label: "Daily alerts", text: "New alerts after the morning data sync." },
  { id: "approvals", label: "SEO work ready", text: "When the week's SEO work is ready to approve." },
  { id: "seo", label: "SEO weekly summary", text: "Mondays: what shipped and what moved." },
  { id: "paid", label: "Ads weekly summary", text: "Mondays: spend, results and cost per result." },
  { id: "social", label: "Social weekly summary", text: "Mondays: posts published and how they did." },
] as const;
export type NotifyEmail = (typeof NOTIFY_EMAILS)[number]["id"];

export const isNotifyFeature = (v: unknown): v is NotifyFeature => NOTIFY_FEATURES.some((f) => f.id === v);
export const isNotifyEmail = (v: unknown): v is NotifyEmail => NOTIFY_EMAILS.some((f) => f.id === v);
export const featureOn = (saved: Record<string, boolean> | null | undefined, id: NotifyFeature) => saved?.[id] ?? NOTIFY_FEATURES.find((f) => f.id === id)!.on;
export const featureAllowed = (id: NotifyFeature, can: (p: Permission) => boolean) => { const f = NOTIFY_FEATURES.find((x) => x.id === id)!; return !("needs" in f) || can(f.needs); };
/** Emails are on unless someone switched them off. */
export function parseEmailSwitches(raw: string | null | undefined): Partial<Record<NotifyEmail, boolean>> {
  try {
    const v: unknown = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, on]) => isNotifyEmail(k) && typeof on === "boolean")) : {};
  } catch { return {}; }
}

const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const NOTIFY_KINDS = {
  alert: { feature: "alerts", url: "/dashboard?tab=alerts", title: (n: number) => s(n, "new alert") },
  website: { feature: "website", url: "/inbox?tab=website", title: (n: number) => `${s(n, "website change")} to approve` },
  ads: { feature: "ads", url: "/ads/changes", title: (n: number) => `${s(n, "ad change")} to approve` },
  post: { feature: "social", url: "/social/calendar", title: (n: number) => `${s(n, "social post")} to approve` },
  posted: { feature: "social", url: "/social/calendar", title: (n: number) => `${s(n, "social post")} went live` },
  postFailed: { feature: "social", url: "/social/calendar", title: (n: number) => `${s(n, "social post")} failed to publish` },
  creator: { feature: "creators", url: "/social/creators", title: (n: number) => `${s(n, "creator message")} to approve` },
  lead: { feature: "leads", url: "/results", title: (n: number) => s(n, "new lead") },
  review: { feature: "reviews", url: "/local?part=reviews", title: (n: number) => s(n, "new Google review") },
  report: { feature: "reports", url: "/reports", title: (n: number) => `${s(n, "report")} to review and send` },
  idea: { feature: "ideas", url: "/ideas", title: (n: number) => s(n, "new idea") },
  job: { feature: "jobs", url: "/settings/automation", title: (n: number) => `${s(n, "scheduled job")} failed` },
  task: { feature: "tasks", url: "/tasks", title: (n: number) => `${s(n, "task")} due or late` },
} as const satisfies Record<string, { feature: NotifyFeature; url: string; title: (n: number) => string }>;
export type NotifyKind = keyof typeof NOTIFY_KINDS;

export type NotifyRow = { clientId?: string | null; client?: string | null; n: number; detail?: string | null };
export type PushMessage = { title: string; body: string; url: string; tag: string };
const cut = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);

/** One notification per kind, however many items there are. Null when there is nothing to say. */
export function compose(kind: NotifyKind, rows: NotifyRow[]): PushMessage | null {
  const k = NOTIFY_KINDS[kind], n = rows.reduce((t, r) => t + r.n, 0);
  if (n <= 0) return null;
  const by = new Map<string, number>();
  for (const r of rows) if (r.client) by.set(r.client, (by.get(r.client) ?? 0) + r.n);
  const names = [...by].sort((a, b) => b[1] - a[1]), ids = new Set(rows.map((r) => r.clientId ?? ""));
  const detail = rows.length === 1 ? rows[0].detail?.trim() : "";
  const clients = names.length === 1 ? names[0][0] : names.slice(0, 4).map(([c, x]) => `${c} ${x}`).join(" · ") + (names.length > 4 ? ` · ${names.length - 4} more` : "");
  const only = ids.size === 1 ? [...ids][0] : "";
  return { title: k.title(n), body: cut([clients, detail].filter(Boolean).join(": ") || "Open the Hub to see it.", 180), url: only ? `${k.url}${k.url.includes("?") ? "&" : "?"}client=${only}` : k.url, tag: kind };
}

/** What to check: everything since the last run, but never more than a day back. The first run only sets the mark. */
export function scanWindow(last: string | null, now: Date): { since: Date; until: Date } | null {
  const at = last ? Date.parse(last) : NaN, until = new Date(now.getTime() - 5000);
  if (!Number.isFinite(at) || at >= until.getTime()) return null;
  return { since: new Date(Math.max(at, until.getTime() - 86400000)), until };
}

/** Browser makers' push services. The Hub sends nowhere else, so a made-up address can't point it at another server. */
export function isPushService(raw: string): boolean {
  try {
    const u = new URL(raw), h = u.hostname;
    return u.protocol === "https:" && !u.port && !u.username && !u.password && (h === "fcm.googleapis.com" || h === "web.push.apple.com" || [".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com"].some((d) => h.endsWith(d)));
  } catch { return false; }
}

/** "Chrome on Android", from the browser's own description. */
export function deviceLabel(ua: string): string {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const app = /Edg/.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari|AppleWebKit/.test(ua) ? "Safari" : "Browser";
  return os ? `${app} on ${os}` : app;
}
