/** Pure rules for "how a client's week works". No server imports, so tests can load it. */

/** Every weekly on/off switch for one client, gathered from the places they are saved. */
export type WeeklySwitches = {
  seo: boolean; paid: boolean; social: boolean; // services the agency provides to this client
  searchConsole: boolean;
  reports: { weekly: boolean; monthly: boolean; recipients: boolean; autoSend: boolean };
  autopilot: { technical: boolean; refresh: boolean; links: boolean; products: boolean; ideas: boolean; gmb: boolean };
  paidChecks: boolean; socialIdeas: boolean; articles: boolean; ctr: boolean;
};

/**
 * What the Monday job still writes as SEO ideas, so nothing is suggested twice:
 * the autopilot "SEO ideas" switch replaces it, CTR automation owns title/description rewrites,
 * and the autopilot page refresh owns pages losing traffic.
 */
export function mondayIdeaPlan(s: Pick<WeeklySwitches, "seo" | "searchConsole" | "autopilot" | "ctr">) {
  if (!s.seo || !s.searchConsole || s.autopilot.ideas) return { run: false, ctr: false, refresh: false, articles: false };
  return { run: true, ctr: !s.ctr, refresh: !s.autopilot.refresh, articles: true };
}

/** Says plainly when a report can't reach the client, so reports don't pile up unnoticed. */
const reportMakes = (s: WeeklySwitches, what: string) => s.reports.autoSend && s.reports.recipients ? `${what}, emailed automatically` : `${what}, waits for you to approve and send`;
const reportWarn = (s: WeeklySwitches) => s.reports.recipients ? undefined : "No report recipients, so reports can't be sent. Add emails in Client setup → Reporting.";

export type FlowGroup = "monday" | "autopilot" | "custom" | "monthly";
export type FlowRow = { group: FlowGroup; warn?: string; maker: string; when: string; on: boolean; makes: string; where: string; href: string; change: string; changeHref: string };

/** One row per thing that makes work for this client in a week, in the order it happens. */
export function weeklyFlow(s: WeeklySwitches, clientId: string): FlowRow[] {
  const q = `?client=${clientId}`, ap = `/clients/${clientId}/edit#autopilot`;
  const monday = mondayIdeaPlan(s);
  const mondayMakes = [monday.refresh && "pages losing traffic", monday.ctr && "title and description fixes", monday.articles && "article topics"].filter(Boolean).join(", ");
  const rows: (FlowRow | false)[] = [
    { group: "monday", maker: "Weekly report", when: "Monday 09:00", on: s.reports.weekly, makes: reportMakes(s, "Last week's report"), warn: s.reports.weekly ? reportWarn(s) : undefined, where: "Reports", href: `/reports${q}`, change: "Report schedule", changeHref: `/clients/${clientId}/edit#reporting` },
    { group: "monthly", maker: "Monthly report", when: "1st of the month, 09:00", on: s.reports.monthly, makes: reportMakes(s, "Last month's report"), warn: s.reports.monthly ? reportWarn(s) : undefined, where: "Reports", href: `/reports${q}`, change: "Report schedule", changeHref: `/clients/${clientId}/edit#reporting` },
    s.seo && { group: "monday", maker: "Monday SEO ideas", when: "Monday 09:00", on: monday.run, makes: monday.run ? mondayMakes : s.autopilot.ideas ? "Replaced by autopilot SEO ideas" : "Needs Search Console", where: "SEO ideas", href: `/seo/opportunities${q}`, change: "Autopilot", changeHref: ap },
    s.seo && { group: "autopilot", maker: "Autopilot: technical scan + fixes", when: "Monday from 09:00", on: s.autopilot.technical, makes: "Fixes for titles, descriptions, H1s, alt text, redirects", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot", changeHref: ap },
    s.seo && { group: "autopilot", maker: "Autopilot: page refresh", when: "Monday from 09:00", on: s.autopilot.refresh, makes: "One rewrite of the page that lost most clicks", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot", changeHref: ap },
    s.seo && { group: "autopilot", maker: "Autopilot: internal links", when: "Monday from 09:00", on: s.autopilot.links, makes: "Up to 5 new links between your pages", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot", changeHref: ap },
    s.seo && { group: "autopilot", maker: "Autopilot: product SEO", when: "Monday from 09:00", on: s.autopilot.products, makes: "Fixes for the 10 busiest products (Shopify/WooCommerce)", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Autopilot", changeHref: ap },
    s.seo && { group: "autopilot", maker: "Autopilot: SEO ideas", when: "Monday from 09:00", on: s.autopilot.ideas, makes: "3–5 ideas, each tied to a page and a tool", where: "SEO ideas", href: `/seo/opportunities${q}`, change: "Autopilot", changeHref: ap },
    s.seo && { group: "autopilot", maker: "Autopilot: Google Business post", when: "Monday from 09:00", on: s.autopilot.gmb, makes: "One post draft to copy into Google", where: "Google Business", href: `/seo/gmb${q}`, change: "Autopilot", changeHref: ap },
    s.seo && { group: "custom", maker: "CTR automation", when: "Days you pick", on: s.ctr, makes: "New titles and descriptions for pages seen but not clicked", where: "Approvals", href: `/inbox?tab=website${q.replace("?", "&")}`, change: "Titles & descriptions", changeHref: `/seo/ctr-rewriter${q}` },
    s.seo && { group: "custom", maker: "Article automation", when: "Days you pick", on: s.articles, makes: "One article per run, sent to the website as a draft", where: "Article studio", href: `/seo/content${q}`, change: "Article studio", changeHref: `/seo/content${q}` },
    s.paid && { group: "autopilot", maker: "Paid autopilot", when: "Monday from 09:00", on: s.paidChecks, makes: "Budget pacing, tired ads, search terms", where: "Ad changes", href: `/ads/changes${q}`, change: "Paid ideas", changeHref: `/ads/opportunities${q}#paid-autopilot` },
    s.social && { group: "autopilot", maker: "Weekly social ideas", when: "Monday from 09:00", on: s.socialIdeas, makes: "This week's post ideas", where: "Social ideas", href: `/social/opportunities${q}`, change: "Social ideas", changeHref: `/social/opportunities${q}` },
  ];
  return rows.filter((r): r is FlowRow => !!r);
}
