/** Client workspace tabs and the one Reports area. Pure (no server imports) so scripts/test-workspace-nav.mjs can import it. */

export type WorkspaceTabKey = "overview" | "seo" | "ads" | "social" | "tasks" | "approvals" | "reports" | "setup";
export type WorkspaceTab = { key: WorkspaceTabKey; label: string; href: string; badge?: "approvals" | "tasks" };

/** Report pages that live under a channel or Tasks but belong to the Reports area. */
export const REPORT_TABS = [
  { key: "client", label: "Client reports", href: "/reports" },
  { key: "seo", label: "SEO report", href: "/seo/reports", service: "seo" },
  { key: "ads", label: "Ads report", href: "/ads/reports", service: "paid" },
  { key: "work", label: "Work report", href: "/tasks/report" },
] as const;
export type ReportTabKey = typeof REPORT_TABS[number]["key"];

export function reportTabOf(path: string): ReportTabKey | null {
  if (path === "/reports" || path.startsWith("/reports/")) return "client";
  if (path === "/seo/reports") return "seo";
  if (path === "/ads/reports") return "ads";
  if (path === "/tasks/report") return "work";
  return null;
}
export const isReportPath = (path: string) => reportTabOf(path) !== null;

/** Tabs for one client: only the services the agency provides to them; Setup only for people who can edit clients. */
export function workspaceTabs(clientId: string, offer: { seo: boolean; paid: boolean; social: boolean }, canManage: boolean): WorkspaceTab[] {
  const tabs: (WorkspaceTab | false)[] = [
    { key: "overview", label: "Overview", href: `/clients/${clientId}` },
    offer.seo && { key: "seo", label: "SEO", href: "/seo" },
    offer.paid && { key: "ads", label: "Ads", href: "/ads" },
    offer.social && { key: "social", label: "Social", href: "/social" },
    { key: "tasks", label: "Tasks", href: "/tasks", badge: "tasks" },
    { key: "approvals", label: "Approvals", href: "/inbox", badge: "approvals" },
    { key: "reports", label: "Reports", href: "/reports" },
    canManage && { key: "setup", label: "Setup", href: `/clients/${clientId}/edit` },
  ];
  return tabs.filter((t): t is WorkspaceTab => !!t);
}

/** Which tab a page belongs to. Reports win over their channel; approval queues count as Approvals. */
export function workspaceTabOf(path: string, clientId: string): WorkspaceTabKey | null {
  if (path === `/clients/${clientId}/edit`) return "setup";
  if (path === `/clients/${clientId}` || path === "/alerts") return "overview";
  if (isReportPath(path)) return "reports";
  if (path === "/inbox" || path === "/seo/approvals" || /^\/(seo|ads|social)\/opportunities$/.test(path)) return "approvals";
  if (path === "/seo" || path.startsWith("/seo/")) return "seo";
  if (path === "/ads" || path.startsWith("/ads/")) return "ads";
  if (path === "/social" || path.startsWith("/social/")) return "social";
  if (path === "/tasks" || path.startsWith("/tasks/")) return "tasks";
  return null;
}

/** Two-letter avatar for a client: first letters of the first two words ("Demo — Sunrise" → "DS"). */
export const clientInitials = (name: string) => name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";

/** Pages where the workspace bar makes sense (not agency settings, the client list or the add-client flow). */
export const showsWorkspaceBar = (path: string) => !(path === "/clients" || path === "/clients/new" || path.startsWith("/settings") || path === "/dashboard");
