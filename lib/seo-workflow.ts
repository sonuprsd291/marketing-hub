/**
 * SEO the way the work is done: Check how the site is doing → work through one To-do list (biggest impact first)
 * → Approve the drafted changes → see the Results. Pure (no server imports) so scripts/test-seo-workflow.mjs can import it.
 */

export type SeoStageKey = "check" | "work" | "approve" | "results";
/** One page inside a step. `also` lists pages opened from it that should keep it highlighted. `tool`: a hands-on tool, shown after the step's main page. */
export type SeoTool = { slug: string; label: string; href?: string; also?: string[]; store?: true; tool?: true };
export type SeoStage = { key: SeoStageKey; label: string; text: string; tools: SeoTool[] };

export const SEO_STAGES: SeoStage[] = [
  { key: "check", label: "Check", text: "How the site is doing in Google, and what to target next: clicks, keyword research, rankings, competitors and which pages are indexed.", tools: [
    { slug: "performance", label: "Search performance" },
    { slug: "search-data", label: "Search terms" },
    { slug: "keywords", label: "Keyword research" },
    { slug: "insights", label: "Insights & competing pages" },
    { slug: "rankings", label: "Rankings" },
    { slug: "competitors", label: "Competitors" },
    { slug: "indexing", label: "Index coverage" },
  ] },
  { key: "work", label: "To do", text: "Everything worth doing, biggest impact first. Each fix is drafted for you and waits for your approval.", tools: [
    { slug: "queue", label: "To-do list", also: ["page-improve", "opportunities"] },
    { slug: "technical", label: "Site problems", also: ["missing-images"], tool: true },
    { slug: "ctr-rewriter", label: "Titles & descriptions", tool: true },
    { slug: "content-refresh", label: "Improve pages", tool: true },
    { slug: "internal-links", label: "Internal links", tool: true },
    { slug: "products", label: "Product pages", store: true, tool: true },
    { slug: "content", label: "New articles", also: ["article-drafting"], tool: true },
  ] },
  { key: "approve", label: "Approve", text: "Check each change before → after. Nothing goes live until you approve it.", tools: [
    { slug: "approvals", label: "Website changes", href: "/inbox?tab=website" },
  ] },
  { key: "results", label: "Results", text: "What went live, checked on the page, and the clicks it gained.", tools: [
    { slug: "changes", label: "History & results" },
  ] },
];

/**
 * The Search menu, in the order of the agency's SEO SOP: keyword research → sorting → mapping (steps 1–3), the site
 * check before any page is touched, pages and content (4–6), AI search (7), on-page and schema (8–9), indexing (10),
 * then results. Each group opens its first page; its other pages are tabs on that group.
 */
export type SearchGroupKey = "steps" | "keywords" | "health" | "pages" | "ai" | "onpage" | "indexing" | "results";
export type SearchGroup = { key: SearchGroupKey; label: string; text: string; tools: SeoTool[] };
export const SEARCH_GROUPS: SearchGroup[] = [
  { key: "steps", label: "Steps", text: "The 10 SEO steps with their checklists, the to-do list and what waits for approval.", tools: [
    { slug: "steps", label: "SEO steps" },
    { slug: "queue", label: "To-do list" },
    { slug: "approvals", label: "Waiting for approval", href: "/inbox?tab=website" },
  ] },
  { key: "keywords", label: "1–3 Keywords", text: "Keyword research per service from free sources, sorting by buyer intent, and one primary keyword per page.", tools: [
    { slug: "services", label: "1 · Research" },
    { slug: "sheet", label: "2 · Keyword sheet" },
    { slug: "review", label: "3 · Keyword Review" },
    { slug: "keywords", label: "Keyword ideas" },
    { slug: "search-data", label: "Search terms" },
    { slug: "rankings", label: "Rankings" },
    { slug: "insights", label: "Insights & competing pages" },
    { slug: "competitors", label: "Competitors" },
  ] },
  { key: "health", label: "Site check", text: "Before any page changes: spam, hidden links, broken pages, redirects, canonicals and sitemaps.", tools: [
    { slug: "site-check", label: "Health & security" },
    { slug: "technical", label: "Site problems" },
  ] },
  { key: "pages", label: "4–6 Pages", text: "Page briefs, hidden queries, open facts and rich content, page by page in work order.", tools: [
    { slug: "briefs", label: "Briefs & content" },
    { slug: "facts", label: "Open facts" },
    { slug: "pages", label: "All pages", also: ["page-improve"] },
    { slug: "content-refresh", label: "Pages to refresh" },
    { slug: "internal-links", label: "Internal links" },
    { slug: "missing-images", label: "Image alt text" },
    { slug: "products", label: "Product pages", store: true },
    { slug: "content", label: "New articles", also: ["article-drafting"] },
  ] },
  { key: "ai", label: "7 AI search", text: "AI crawlers, server HTML, /llms.txt, one entity, and the monthly AI visibility test.", tools: [
    { slug: "ai-search", label: "AI search" },
  ] },
  { key: "onpage", label: "8–9 On-page", text: "Titles, meta descriptions, H1s and schema, drafted as Current → Proposed for approval.", tools: [
    { slug: "ctr-rewriter", label: "Titles & descriptions" },
    { slug: "schema", label: "Schema" },
  ] },
  { key: "indexing", label: "10 Indexing", text: "Sitemaps, IndexNow, URL Inspection requests and the 3–7 day recheck.", tools: [
    { slug: "indexing", label: "Indexing" },
  ] },
  { key: "results", label: "Results", text: "Clicks from Google, what each change achieved, and the monthly report.", tools: [
    { slug: "performance", label: "Search performance" },
    { slug: "changes", label: "History & results" },
    { slug: "reports", label: "Monthly report" },
  ] },
];

/** The group and page a Search path belongs to (Overview and ideas belong to none). */
export function searchGroupOf(path: string): { group: SearchGroupKey; tool: string } | null {
  const slug = path.startsWith("/seo/") ? path.slice(5).split("/")[0] : null;
  if (!slug) return null;
  for (const g of SEARCH_GROUPS) for (const t of g.tools) if (t.slug === slug || t.also?.includes(slug)) return { group: g.key, tool: t.slug };
  return null;
}
export const searchGroup = (key: SearchGroupKey) => SEARCH_GROUPS.find((g) => g.key === key)!;
export const groupTools = (g: SearchGroup, websiteType?: string | null, clientChosen = true) => g.tools.filter((t) => !t.store || !clientChosen || isStoreSite(websiteType));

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
  toApprove: number;        // website changes waiting (draft or held)
  top: { title: string; why: string; href: string; action: string } | null; // first item of the to-do list
};
export type SeoNext = { stage: SeoStageKey; title: string; text: string; href: string; action: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The single most useful thing to do now: setup, then anything waiting on a person, then the top of the to-do list. */
export function seoNextStep(n: SeoNumbers, setupHref: string): SeoNext {
  if (!n.searchConsole) return { stage: "check", title: "Connect Search Console", text: "Clicks, rankings, results and most of the to-do list need it. It takes a minute in Client setup.", href: setupHref, action: "Connect" };
  if (n.toApprove > 0) return { stage: "approve", title: `Approve ${plural(n.toApprove, "website change")}`, text: "Drafted fixes are ready. Check before → after, edit if needed, then approve. Nothing goes live until you do.", href: "/inbox?tab=website", action: "Review changes" };
  if (!n.scanned) return { stage: "work", title: "Scan the website for problems", text: "One scan checks the site, Google and Bing, and fills your to-do list. It changes nothing.", href: "/seo/technical", action: "Scan the site" };
  if (n.top) return { stage: "work", title: n.top.title, text: n.top.why, href: n.top.href, action: n.top.action };
  return { stage: "results", title: "All caught up. See what the work achieved", text: "Verified changes and the clicks they gained after 28 days.", href: "/seo/changes?status=done", action: "See results" };
}
