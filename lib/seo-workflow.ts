/** SEO as one path: Check → Fix → Create → Approve → Results. Pure (no server imports) so scripts/test-seo-workflow.mjs can import it. */

export type SeoStageKey = "check" | "fix" | "create" | "approve" | "results";
/** One page inside a step. `also` lists pages opened from it that should keep it highlighted. */
export type SeoTool = { slug: string; label: string; href?: string; also?: string[]; store?: true };
export type SeoStage = { key: SeoStageKey; label: string; text: string; tools: SeoTool[] };

export const SEO_STAGES: SeoStage[] = [
  { key: "check", label: "Check", text: "How the site is doing in Google: clicks, rankings and indexed pages.", tools: [
    { slug: "performance", label: "Search performance" },
    { slug: "rankings", label: "Rankings" },
    { slug: "indexing", label: "Index coverage" },
  ] },
  { key: "fix", label: "Fix", text: "Site problems, weak titles and pages losing clicks. AI drafts each fix for you to approve.", tools: [
    { slug: "technical", label: "Site problems", also: ["missing-images"] },
    { slug: "ctr-rewriter", label: "Titles & descriptions" },
    { slug: "content-refresh", label: "Improve pages", also: ["page-improve"] },
    { slug: "internal-links", label: "Internal links" },
    { slug: "products", label: "Product pages", store: true },
    { slug: "opportunities", label: "SEO ideas" },
  ] },
  { key: "create", label: "Create", text: "New articles and Google Business Profile posts.", tools: [
    { slug: "content", label: "New articles", also: ["article-drafting"] },
    { slug: "gmb", label: "Google Business Profile" },
  ] },
  { key: "approve", label: "Approve", text: "Check each change before → after. Nothing goes live until you approve it.", tools: [
    { slug: "approvals", label: "Website changes", href: "/inbox?tab=website" },
  ] },
  { key: "results", label: "Results", text: "What went live, checked on the page, and the clicks it gained.", tools: [
    { slug: "changes", label: "History & results" },
  ] },
];

export const seoStage = (key: SeoStageKey) => SEO_STAGES.find((s) => s.key === key)!;
export const isStoreSite = (websiteType: string | null | undefined) => ["shopify", "woocommerce"].includes(websiteType ?? "");

/** Pages of a step for this client. Product pages only for online stores (or when no client is chosen). */
export function stageTools(stage: SeoStage, websiteType?: string | null, clientChosen = true): SeoTool[] {
  return stage.tools.filter((t) => !t.store || !clientChosen || isStoreSite(websiteType));
}

export const toolHref = (t: SeoTool) => t.href ?? `/seo/${t.slug}`;

/** The step and page a path belongs to. /inbox?tab=website is the Approve step; SEO Overview belongs to no step. */
export function seoLocation(path: string, tab?: string | null): { stage: SeoStageKey; tool: string } | null {
  if (path === "/inbox" && tab === "website") return { stage: "approve", tool: "approvals" };
  const slug = path.startsWith("/seo/") ? path.slice(5).split("/")[0] : null;
  if (!slug) return null;
  for (const s of SEO_STAGES) for (const t of s.tools) if (t.slug === slug || t.also?.includes(slug)) return { stage: s.key, tool: t.slug };
  return null;
}

export type SeoNumbers = {
  searchConsole: boolean;   // at least one site connected to Search Console
  scanned: boolean;         // the website has been scanned at least once
  toApprove: number;        // website changes waiting (draft or failed)
  highIssues: number;
  openIssues: number;
  suggestions: number;      // SEO ideas not yet reviewed
  articlesThisWeek: number;
};
export type SeoNext = { stage: SeoStageKey; title: string; text: string; href: string; action: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The single most useful thing to do now, in workflow order once anything is waiting on a person. */
export function seoNextStep(n: SeoNumbers, setupHref: string): SeoNext {
  if (!n.searchConsole) return { stage: "check", title: "Connect Search Console", text: "Clicks, rankings, results and most SEO ideas need it. It takes a minute in Client setup.", href: setupHref, action: "Connect" };
  if (n.toApprove > 0) return { stage: "approve", title: `Approve ${plural(n.toApprove, "website change")}`, text: "Drafted fixes are ready. Check before → after, edit if needed, then approve.", href: "/inbox?tab=website", action: "Review changes" };
  if (!n.scanned) return { stage: "fix", title: "Scan the website for problems", text: "One scan checks the site, Google and Bing. It changes nothing.", href: "/seo/technical", action: "Open Site problems" };
  if (n.highIssues > 0) return { stage: "fix", title: `Fix ${plural(n.highIssues, "high-priority problem")}`, text: "AI writes each fix. You approve it before anything changes on the site.", href: "/seo/technical", action: "Open Site problems" };
  if (n.suggestions > 0) return { stage: "fix", title: `Review ${plural(n.suggestions, "SEO idea")}`, text: "Better titles, page refreshes and topics for pages that can win more clicks.", href: "/seo/opportunities", action: "Review ideas" };
  if (n.openIssues > 0) return { stage: "fix", title: `Fix ${plural(n.openIssues, "site problem")}`, text: "Nothing urgent. Clearing these keeps the site healthy.", href: "/seo/technical", action: "Open Site problems" };
  if (n.articlesThisWeek === 0) return { stage: "create", title: "Write this week's article", text: "Pick a topic from search data, draft it, then schedule it as a website draft.", href: "/seo/content", action: "Open New articles" };
  return { stage: "results", title: "All caught up. See what the work achieved", text: "Verified changes and the clicks they gained after 28 days.", href: "/seo/changes?status=done", action: "See results" };
}
