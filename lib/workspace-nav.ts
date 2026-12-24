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

/** Pages that make one Ideas area: each channel's suggestions, wherever they live. */
export const IDEA_TABS = [
  { key: "seo", label: "Search ideas", href: "/seo/opportunities", service: "seo" },
  { key: "paid", label: "Ad ideas", href: "/ads/opportunities", service: "paid" },
  { key: "social", label: "Social ideas", href: "/social/opportunities", service: "social" },
] as const;
export type IdeaTabKey = typeof IDEA_TABS[number]["key"];
export const ideaTabOf = (path: string): IdeaTabKey | null => IDEA_TABS.find((t) => t.href === path)?.key ?? null;

/** Pages that make one Tasks area: the board and what was done (the work log). */
export const TASK_TABS = [
  { key: "board", label: "Board", href: "/tasks" },
  { key: "done", label: "Done (work log)", href: "/worklog" },
] as const;
export type TaskTabKey = typeof TASK_TABS[number]["key"];
export function taskTabOf(path: string): TaskTabKey | null {
  if (path === "/worklog") return "done";
  if (path === "/tasks" || (path.startsWith("/tasks/") && path !== "/tasks/report")) return "board";
  return null;
}

/** The client part of the menu, in the order the work flows. SEO, Ads and Social open their own pages underneath. */
export type ClientSectionKey = "overview" | "results" | "profit" | "seo" | "local" | "ads" | "social" | "content" | "ideas" | "setup";
export type ClientSection = { key: ClientSectionKey; label: string; href: string; channel?: "seo" | "paid" | "social" };
export function clientSections(clientId: string | null, offer: { seo: boolean; paid: boolean; social: boolean; store?: boolean }, canManage: boolean): ClientSection[] {
  const list: (ClientSection | false)[] = [
    !!clientId && { key: "overview", label: "Overview", href: `/clients/${clientId}` },
    !!clientId && { key: "results", label: "Leads & sales", href: "/results" },
    !!clientId && !!offer.store && { key: "profit", label: "Orders & profit", href: "/profit" },
    offer.seo && { key: "seo", label: "SEO", href: "/seo", channel: "seo" },
    offer.seo && { key: "local", label: "Local", href: "/local" },
    offer.paid && { key: "ads", label: "Ads", href: "/ads", channel: "paid" },
    offer.social && { key: "social", label: "Social", href: "/social", channel: "social" },
    { key: "content", label: "Content", href: "/content" },
    (offer.seo || offer.paid || offer.social) && { key: "ideas", label: "Ideas", href: "/ideas" },
    !!clientId && canManage && { key: "setup", label: "Setup", href: `/clients/${clientId}/edit` },
  ];
  return list.filter((x): x is ClientSection => !!x);
}

/** Which client section a page belongs to. Ideas and reports win over their channel. */
export function clientSectionOf(path: string, clientId: string | null): ClientSectionKey | null {
  if (clientId && path === `/clients/${clientId}/edit`) return "setup";
  if (clientId && path === `/clients/${clientId}`) return "overview";
  if (path === "/results") return "results";
  if (path === "/profit") return "profit";
  if (path === "/local") return "local";
  if (path === "/ideas" || ideaTabOf(path)) return "ideas";
  if (isReportPath(path) || path === "/seo/approvals") return null;
  if (path === "/seo" || path.startsWith("/seo/")) return "seo";
  if (path === "/ads" || path.startsWith("/ads/")) return "ads";
  if (path === "/social" || path.startsWith("/social/")) return "social";
  if (path === "/content" || path.startsWith("/content/")) return "content";
  return null;
}

/** The agency part of the menu: same for every client. */
export const AGENCY_SECTIONS = [
  { href: "/dashboard", label: "Today" },
  { href: "/inbox", label: "Approvals" },
  { href: "/tasks", label: "Tasks" },
  { href: "/reports", label: "Reports" },
  { href: "/clients", label: "Clients" },
  { href: "/settings", label: "Settings" },
] as const;
export function agencySectionOf(path: string): string | null {
  if (isReportPath(path)) return "/reports";
  if (path === "/alerts") return "/dashboard";
  if (taskTabOf(path)) return "/tasks";
  if (path === "/inbox" || path === "/approvals" || path === "/seo/approvals") return "/inbox";
  if (path === "/clients" || path === "/clients/new") return "/clients";
  for (const s of AGENCY_SECTIONS) if (path === s.href || path.startsWith(s.href + "/")) return s.href === "/clients" ? null : s.href;
  return null;
}

/** An old address that moved: same query (client, messages), new place. */
export function movedHref(to: string, sp: Record<string, string | string[] | undefined>, drop: string[] = []): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const one = Array.isArray(v) ? v[0] : v; if (one !== undefined && !drop.includes(k)) q.set(k, one); }
  return q.size ? `${to}?${q}` : to;
}

/** Two-letter avatar for a client: first letters of the first two words ("Demo — Sunrise" → "DS"). */
export const clientInitials = (name: string) => name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";

/** The page name in the top bar. Same words as the menu, so people always know where they are. */
const AREA_NAMES: Record<string, string> = { dashboard: "Today", inbox: "Approvals", approvals: "Approvals / Website changes", clients: "Clients", tasks: "Tasks", worklog: "Tasks / Done (work log)", results: "Leads & sales", profit: "Orders & profit", local: "Local / Google Business Profile", ideas: "Ideas", vault: "Client logins", seo: "SEO", ads: "Ads", social: "Social", content: "Content", reports: "Reports", alerts: "Today / Alerts", automation: "Settings / Automation", settings: "Settings" };
export function breadcrumbName(path: string, channelPage: string | null): string {
  if (path === "/settings/team") return "Settings / Team & roles";
  if (path === "/settings/addons") return "Settings / Plugins & add-ons";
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
  const idea = IDEA_TABS.find((t) => t.href === path);
  if (idea) return `Ideas / ${idea.label}`;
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
