/** Pure rules for the weekly SEO autopilot. No database or network access here. */
/** Jobs whose results can change a website: each has its own Auto-approve / Auto go-live switches. */
export const AUTO_JOBS = ["technical", "ctr", "refresh", "articles", "links", "products"] as const;
export type AutoJob = (typeof AUTO_JOBS)[number];
export type JobMode = { approve: boolean; live: boolean };
/** review = waits in To approve (default) · approve = approved automatically, you press Go live · live = goes live by itself. */
export type ModeName = "review" | "approve" | "live";
export type AutopilotConfig = { refresh: boolean; gmb: boolean; technical: boolean; links: boolean; products: boolean; ideas: boolean; modes: Record<AutoJob, JobMode> };
const NO_MODES = Object.fromEntries(AUTO_JOBS.map((j) => [j, { approve: false, live: false }])) as Record<AutoJob, JobMode>;
export const AUTOPILOT_OFF: AutopilotConfig = { refresh: false, gmb: false, technical: false, links: false, products: false, ideas: false, modes: NO_MODES };
export const AUTOPILOT_TZ = "Asia/Kolkata";
export const AUTOPILOT_START_HOUR = 9;
export const autopilotKey = (clientId: string) => `seo_autopilot:${clientId}`;
/** Auto go-live always includes auto-approve. */
export const cleanMode = (m: Partial<JobMode> | undefined): JobMode => ({ approve: m?.approve === true || m?.live === true, live: m?.live === true });
export const modeName = (m: JobMode): ModeName => (m.live ? "live" : m.approve ? "approve" : "review");
export function parseAutopilot(raw: string | null | undefined): AutopilotConfig {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<AutopilotConfig>;
    const modes = Object.fromEntries(AUTO_JOBS.map((j) => [j, cleanMode(v.modes?.[j])])) as Record<AutoJob, JobMode>;
    return { refresh: v.refresh === true, gmb: v.gmb === true, technical: v.technical === true, links: v.links === true, products: v.products === true, ideas: v.ideas === true, modes };
  } catch { return AUTOPILOT_OFF; }
}

/**
 * Safety net for automatic go-live. Undo only when the page clearly did worse than the rest of the site:
 * at least 30% below the site's trend, a drop too large to be luck (99% one-sided), and 50+ clicks before.
 * Smaller pages are kept: their numbers move too much by chance to justify another change.
 */
export const AUTO_UNDO_DROP = 0.3, AUTO_UNDO_MIN_CLICKS = 50, AUTO_UNDO_Z = -2.33, AUTO_UNDO_DAYS = 21;
export const shouldAutoUndo = (before: { clicks: number }, after: { clicks: number }, site?: { before: number; after: number }) => {
  if (before.clicks < AUTO_UNDO_MIN_CLICKS) return false;
  const siteTrend = site && site.before > 0 && site.after > 0 ? site.after / site.before : 1;
  if (after.clicks / before.clicks > siteTrend * (1 - AUTO_UNDO_DROP)) return false;
  const n = before.clicks + after.clicks, p = siteTrend / (1 + siteTrend);
  return (after.clicks - n * p) / Math.sqrt(n * p * (1 - p)) <= AUTO_UNDO_Z;
};
/** Weekly runs start Monday 09:00 India time and may catch up any later day in that week. */
export function autopilotReady(day: string, week: string, hour: number) {
  return day !== week || hour >= AUTOPILOT_START_HOUR;
}
export const failMarkerKey = (clientId: string, kind: string, week: string) => `seo_autopilot_done:${clientId}:${kind}:${week}`;
export const digestMarkerKey = (week: string) => `seo_autopilot_digest:${week}`;
export const GMB_WEEKLY_BRIEF = "Write this week's Google Business posts for the business using only the saved profile. Cover one helpful local tip, one service highlight and one trust-building update. Use [ADD: ...] for any fact that is missing.";
export type ApprovalKind = "article" | "refresh" | "ctr" | "gmb" | "technical" | "page";
export const APPROVAL_LABEL: Record<ApprovalKind, string> = { article: "New article", refresh: "Content refresh", ctr: "CTR rewrite", gmb: "Google Business", technical: "Technical scan", page: "Local page" };
export function approvalKind(idea: { type: string; data?: Record<string, unknown> | null }): ApprovalKind | null {
  const k = String(idea.data?.kind ?? idea.type);
  if (k === "refresh" || idea.type === "refresh") return "refresh";
  if (k === "ctr_rewrite" || idea.type === "ctr_rewrite") return "ctr";
  if (k === "gmb" || idea.type === "gmb_draft") return "gmb";
  if (k === "technical" || idea.type === "technical_report") return "technical";
  if (k === "local_page") return "page";
  if (k === "article") return "article";
  return null;
}
