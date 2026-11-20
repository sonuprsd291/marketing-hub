/** Pure rules for the weekly SEO autopilot. No database or network access here. */
export type AutopilotConfig = { refresh: boolean; gmb: boolean; technical: boolean };
export const AUTOPILOT_OFF: AutopilotConfig = { refresh: false, gmb: false, technical: false };
export const AUTOPILOT_TZ = "Asia/Kolkata";
export const AUTOPILOT_START_HOUR = 9;
export const autopilotKey = (clientId: string) => `seo_autopilot:${clientId}`;
export function parseAutopilot(raw: string | null | undefined): AutopilotConfig {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<AutopilotConfig>;
    return { refresh: v.refresh === true, gmb: v.gmb === true, technical: v.technical === true };
  } catch { return AUTOPILOT_OFF; }
}
/** Weekly runs start Monday 09:00 India time and may catch up any later day in that week. */
export function autopilotReady(day: string, week: string, hour: number) {
  return day !== week || hour >= AUTOPILOT_START_HOUR;
}
export const failMarkerKey = (clientId: string, kind: string, week: string) => `seo_autopilot_done:${clientId}:${kind}:${week}`;
export const digestMarkerKey = (week: string) => `seo_autopilot_digest:${week}`;
export const GMB_WEEKLY_BRIEF = "Write this week's Google Business posts for the business using only the saved profile. Cover one helpful local tip, one service highlight and one trust-building update. Use [ADD: ...] for any fact that is missing.";
export type ApprovalKind = "article" | "refresh" | "ctr" | "gmb" | "technical";
export const APPROVAL_LABEL: Record<ApprovalKind, string> = { article: "New article", refresh: "Content refresh", ctr: "CTR rewrite", gmb: "Google Business", technical: "Technical scan" };
export function approvalKind(idea: { type: string; data?: Record<string, unknown> | null }): ApprovalKind | null {
  const k = String(idea.data?.kind ?? idea.type);
  if (k === "refresh" || idea.type === "refresh") return "refresh";
  if (k === "ctr_rewrite" || idea.type === "ctr_rewrite") return "ctr";
  if (k === "gmb" || idea.type === "gmb_draft") return "gmb";
  if (k === "technical" || idea.type === "technical_report") return "technical";
  if (k === "article") return "article";
  return null;
}
