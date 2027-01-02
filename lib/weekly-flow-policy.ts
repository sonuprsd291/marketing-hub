/** Pure rules for "how a client's week works". No server imports, so tests can load it. */
import type { ToolId } from "./tool-schedule-rules";

/** Every weekly on/off switch for one client, gathered from the places they are saved. */
export type WeeklySwitches = {
  /** When each agency-wide tool runs, and the ones switched off for everyone (Settings → Tools & schedules). */
  when?: Partial<Record<ToolId, string>>; stopped?: ToolId[];
  seo: boolean; social: boolean; // services the agency provides to this client
  searchConsole: boolean;
  reports: { weekly: boolean; monthly: boolean; recipients: boolean };
  autopilot: { technical: boolean; refresh: boolean; links: boolean; products: boolean; ideas: boolean; gmb: boolean };
  /** Ad checks per platform; null = not a service for this client. */ metaAds: boolean | null; googleAds: boolean | null; socialIdeas: boolean; articles: boolean; ctr: boolean;
};

/**
 * What the weekly job still writes as SEO ideas, so nothing is suggested twice:
 * the autopilot "SEO ideas" switch replaces it, CTR automation owns title/description rewrites,
 * and the autopilot page refresh owns pages losing traffic.
 */
export function mondayIdeaPlan(s: Pick<WeeklySwitches, "seo" | "searchConsole" | "autopilot" | "ctr">) {
  if (!s.seo || !s.searchConsole || s.autopilot.ideas) return { run: false, ctr: false, refresh: false, articles: false };
  return { run: true, ctr: !s.ctr, refresh: !s.autopilot.refresh, articles: true };
}

/** Says plainly when a report can't reach the client, so reports don't pile up unnoticed. */
const reportMakes = (what: string) => `${what}, waits for you to review and send`;
const reportWarn = (s: WeeklySwitches) => s.reports.recipients ? undefined : "No report recipients, so reports can't be sent. Add emails in Client setup → Reporting.";

export type FlowGroup = "monday" | "autopilot" | "custom" | "monthly";
export type FlowRow = { group: FlowGroup; warn?: string; maker: string; when: string; on: boolean; makes: string; where: string; href: string; change: string; changeHref: string };

/** One row per thing that makes work for this client in a week, in the order it happens. */
export function weeklyFlow(s: WeeklySwitches, clientId: string): FlowRow[] {
  const q = `?client=${clientId}`, ap = `/clients/${clientId}/edit#autopilot`;
  const monday = mondayIdeaPlan(s);
  const mondayMakes = [monday.refresh && "pages losing traffic", monday.ctr && "title and description fixes", monday.articles && "article topics"].filter(Boolean).join(", ");
  // Switched off for the whole agency: say so, and send people to the switch that matters.
  const tool = (id: ToolId, on: boolean, changeHref: string) => s.stopped?.includes(id)
    ? { on: false, when: "Off for all clients", changeHref: `/settings/tools#${id}` }
    : { on, when: s.when?.[id] ?? (id === "monthly_reports" ? "1st of the month, 09:00" : id === "seo_autopilot" || id === "meta_ads" || id === "google_ads" || id === "social_ideas" ? "Monday from 09:00" : "Monday 09:00"), changeHref };
  const rows: (FlowRow | false)[] = [
    { group: "monday", maker: "Weekly report", ...tool("weekly_reports", s.reports.weekly, `/clients/${clientId}/edit#reporting`), makes: reportMakes("Last week's report"), warn: s.reports.weekly && !s.stopped?.includes("weekly_reports") ? reportWarn(s) : undefined, where: "Reports", href: `/reports${q}`, change: "Report schedule" },
    { group: "monthly", maker: "Monthly report", ...tool("monthly_reports", s.reports.monthly, `/clients/${clientId}/edit#reporting`), makes: reportMakes("Last month's report"), warn: s.reports.monthly && !s.stopped?.includes("monthly_reports") ? reportWarn(s) : undefined, where: "Reports", href: `/reports${q}`, change: "Report schedule" },
    s.seo && { group: "monday", maker: "SEO ideas from Search Console", ...tool("seo_ideas", monday.run, ap), makes: monday.run ? mondayMakes : s.autopilot.ideas ? "Replaced by autopilot SEO ideas" : "Needs Search Console", where: "SEO ideas", href: `/seo/opportunities${q}`, change: "Autopilot" },
    s.seo && { group: "autopilot", maker: "Autopilot: technical scan + fixes", ...tool("seo_autopilot", s.autopilot.technical, ap), makes: "Fixes for titles, descriptions, H1s, alt text, redirects", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot" },
    s.seo && { group: "autopilot", maker: "Autopilot: page refresh", ...tool("seo_autopilot", s.autopilot.refresh, ap), makes: "One rewrite of the page that lost most clicks", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot" },
    s.seo && { group: "autopilot", maker: "Autopilot: internal links", ...tool("seo_autopilot", s.autopilot.links, ap), makes: "Up to 5 new links between your pages", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot" },
    s.seo && { group: "autopilot", maker: "Autopilot: product pages", ...tool("seo_autopilot", s.autopilot.products, ap), makes: "New texts for the 10 most seen products that need them (Shopify/WooCommerce)", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot" },
    s.seo && { group: "autopilot", maker: "Autopilot: SEO ideas", ...tool("seo_autopilot", s.autopilot.ideas, ap), makes: "3–5 ideas, each tied to a page and a tool", where: "SEO ideas", href: `/seo/opportunities${q}`, change: "Autopilot" },
    s.seo && { group: "autopilot", maker: "Autopilot: Google Business post", ...tool("seo_autopilot", s.autopilot.gmb, ap), makes: "One post draft for Google", where: "Google Business", href: `/local${q}`, change: "Autopilot" },
    s.seo && { group: "custom", maker: "CTR automation", when: "Days you pick", on: s.ctr, makes: "New titles and descriptions for pages seen but not clicked", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Titles & descriptions", changeHref: `/seo/ctr-rewriter${q}` },
    s.seo && { group: "custom", maker: "Article automation", when: "Days you pick", on: s.articles, makes: "One article per run, sent to the website as a draft", where: "New articles", href: `/seo/content${q}`, change: "New articles", changeHref: `/seo/content${q}` },
    s.metaAds !== null && { group: "autopilot", maker: "Meta Ads checks", ...tool("meta_ads", s.metaAds, `/ads/opportunities${q}#paid-autopilot`), makes: "Week-on-week changes, tired ads, budget pacing", where: "Ad changes", href: `/ads/changes${q}`, change: "Paid ideas" },
    s.googleAds !== null && { group: "autopilot", maker: "Google Ads checks", ...tool("google_ads", s.googleAds, `/ads/opportunities${q}#paid-autopilot`), makes: "Week-on-week changes, search terms", where: "Ad changes", href: `/ads/changes${q}`, change: "Paid ideas" },
    s.social && { group: "autopilot", maker: "Weekly social ideas", ...tool("social_ideas", s.socialIdeas, `/social/opportunities${q}`), makes: "This week's post ideas", where: "Social ideas", href: `/social/opportunities${q}`, change: "Social ideas" },
  ];
  return rows.filter((r): r is FlowRow => !!r);
}
