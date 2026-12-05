/** The slim client header and the one Reports area. Pure (no server imports) so scripts/test-workspace-nav.mjs can import it. */

export type ClientLink = { key: "overview" | "setup"; label: string; href: string };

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

/** The slim client header: the client's own pages. Everything else is in the one sidebar menu. Setup only for people who can edit clients. */
export function clientLinks(clientId: string, canManage: boolean): ClientLink[] {
  const links: ClientLink[] = [{ key: "overview", label: "Overview", href: `/clients/${clientId}` }];
  if (canManage) links.push({ key: "setup", label: "Client setup", href: `/clients/${clientId}/edit` });
  return links;
}
export const clientLinkOf = (path: string, clientId: string): ClientLink["key"] | null => path === `/clients/${clientId}/edit` ? "setup" : path === `/clients/${clientId}` ? "overview" : null;

/** Two-letter avatar for a client: first letters of the first two words ("Demo — Sunrise" → "DS"). */
export const clientInitials = (name: string) => name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";

/** Pages where the workspace bar makes sense (not agency settings, the client list or the add-client flow). */
export const showsWorkspaceBar = (path: string) => !(path === "/clients" || path === "/clients/new" || path.startsWith("/settings") || path === "/dashboard");

/** The page name in the top bar. Same words as the menu, so people always know where they are. */
const AREA_NAMES: Record<string, string> = { dashboard: "Home", inbox: "Approvals", approvals: "Approvals / Website changes", clients: "Clients", tasks: "Tasks", seo: "SEO", ads: "Ads", social: "Social", content: "Content", reports: "Reports", leads: "Leads", alerts: "Alerts", automation: "Settings / Automation", settings: "Settings" };
export function breadcrumbName(path: string, channelPage: string | null): string {
  if (path === "/settings/team") return "Settings / Team & roles";
  if (path === "/settings/automation") return "Settings / Schedules & run history";
  if (path === "/clients/new") return "Add client";
  if (/^\/clients\/[^/]+\/edit$/.test(path)) return "Client setup";
  if (/^\/clients\/[^/]+$/.test(path)) return "Overview";
  if (path === "/tasks/report") return "Reports / Work report";
  if (/^\/tasks\/[^/]+$/.test(path)) return "Tasks / Task";
  if (/^\/reports\/[^/]+$/.test(path)) return "Reports / Report";
  const report = REPORT_TABS.find((t) => t.href === path && t.key !== "client");
  if (report) return `Reports / ${report.label}`;
  if (path === "/seo/approvals") return "Approvals / Website changes";
  if (channelPage && /^\/(seo|ads|social)\/opportunities$/.test(path)) return `Approvals / ${channelPage.split(" / ").pop()}`;
  if (channelPage) return channelPage;
  const area = path.split("/")[1] ?? "";
  return AREA_NAMES[area] ?? (area ? area[0].toUpperCase() + area.slice(1).replace(/-/g, " ") : "Home");
}

/** Old /approvals and /seo/approvals links go to the Website changes tab of Approvals, keeping the client and any message. */
export function websiteApprovalsRedirect(sp: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const one = Array.isArray(v) ? v[0] : v; if (one !== undefined && k !== "tab") q.set(k, one); }
  q.set("tab", "website");
  return `/inbox?${q}`;
}
