/**
 * SEO the way the work is done: Check how the site is doing → work through one To-do list (biggest impact first)
 * → Approve the drafted changes → see the Results. Pure (no server imports) so scripts/test-seo-workflow.mjs can import it.
 */
import { SEO_PAGE } from "./seo-pages";
import { PHASES, SOP_STEPS, type SopStep } from "./seo-sop-steps";

export type SeoStageKey = "check" | "work" | "approve" | "results";
/** One page inside a step. `also` lists pages opened from it that should keep it highlighted. `tool`: a hands-on tool, shown after the step's main page. */
export type SeoTool = { slug: string; label: string; href?: string; also?: string[]; store?: true; tool?: true };
export type SeoStage = { key: SeoStageKey; label: string; text: string; tools: SeoTool[] };

export const SEO_STAGES: SeoStage[] = [
  { key: "check", label: "Check", text: "How the site is doing in Google, and what to target next: clicks, keyword research, rankings, competitors and which pages are indexed.", tools: [
    { slug: "performance", label: SEO_PAGE.performance },
    { slug: "search-data", label: SEO_PAGE["search-data"] },
    { slug: "keywords", label: SEO_PAGE.keywords },
    { slug: "insights", label: SEO_PAGE.insights },
    { slug: "rankings", label: SEO_PAGE.rankings },
    { slug: "competitors", label: SEO_PAGE.competitors },
    { slug: "indexing", label: SEO_PAGE.indexing },
  ] },
  { key: "work", label: "To do", text: "Everything worth doing, biggest impact first. Each fix is drafted for you and waits for your approval.", tools: [
    { slug: "queue", label: SEO_PAGE.queue, also: ["page-improve", "opportunities"] },
    { slug: "technical", label: SEO_PAGE.technical, also: ["missing-images"], tool: true },
    { slug: "ctr-rewriter", label: SEO_PAGE["ctr-rewriter"], tool: true },
    { slug: "content-refresh", label: SEO_PAGE["content-refresh"], tool: true },
    { slug: "internal-links", label: SEO_PAGE["internal-links"], tool: true },
    { slug: "products", label: SEO_PAGE.products, store: true, tool: true },
    { slug: "content", label: SEO_PAGE.content, also: ["article-drafting"], tool: true },
  ] },
  { key: "approve", label: "Approve", text: "Check each change before → after. Nothing goes live until you approve it.", tools: [
    { slug: "approvals", label: "Website changes", href: "/inbox?tab=website" },
  ] },
  { key: "results", label: "Results", text: "What went live, checked on the page, and the clicks it gained.", tools: [
    { slug: "changes", label: SEO_PAGE.changes },
  ] },
];

/**
 * The Search menu: the agency's SEO steps in four phases (lib/seo-sop-steps.ts PHASES). Keywords → Site setup →
 * Pages → Go live. Each group opens its first page; its other pages are tabs on that group. The Overview shows the
 * one thing to do next.
 */
export type SearchGroupKey = "keywords" | "site" | "pages" | "live";
export type SearchGroup = { key: SearchGroupKey; label: string; text: string; tools: SeoTool[] };
export const SEARCH_GROUPS: SearchGroup[] = [
  { key: "keywords", label: "1 Keywords", text: "Find keywords from free sources, keep the buyer ones, give each one page.", tools: [
    { slug: "services", label: SEO_PAGE.services },
    { slug: "sheet", label: SEO_PAGE.sheet },
    { slug: "review", label: SEO_PAGE.review },
    { slug: "rankings", label: SEO_PAGE.rankings },
    { slug: "search-data", label: SEO_PAGE["search-data"] },
    { slug: "keywords", label: SEO_PAGE.keywords },
    { slug: "insights", label: SEO_PAGE.insights },
    { slug: "competitors", label: SEO_PAGE.competitors },
  ] },
  { key: "site", label: "2 Site setup", text: "Once per client: no hack or spam, site problems fixed, AI assistants can read the site.", tools: [
    { slug: "site-check", label: SEO_PAGE["site-check"] },
    { slug: "ai-search", label: SEO_PAGE["ai-search"] },
    { slug: "technical", label: SEO_PAGE.technical },
  ] },
  { key: "pages", label: "3 Pages", text: "Page by page: brief, buyer questions, content, title and schema, sent for approval.", tools: [
    { slug: "briefs", label: SEO_PAGE.briefs },
    { slug: "facts", label: SEO_PAGE.facts },
    { slug: "ctr-rewriter", label: SEO_PAGE["ctr-rewriter"] },
    { slug: "schema", label: SEO_PAGE.schema },
    { slug: "queue", label: SEO_PAGE.queue, also: ["page-improve"] },
    { slug: "pages", label: SEO_PAGE.pages },
    { slug: "content-refresh", label: SEO_PAGE["content-refresh"] },
    { slug: "internal-links", label: SEO_PAGE["internal-links"] },
    { slug: "missing-images", label: SEO_PAGE["missing-images"] },
    { slug: "products", label: SEO_PAGE.products, store: true },
    { slug: "content", label: SEO_PAGE.content, also: ["article-drafting"] },
    { slug: "approvals", label: "Waiting for approval", href: "/inbox?tab=website" },
  ] },
  { key: "live", label: "4 Go live", text: "Indexing, clicks from Google, what each change achieved, the report.", tools: [
    { slug: "indexing", label: SEO_PAGE.indexing },
    { slug: "performance", label: SEO_PAGE.performance },
    { slug: "changes", label: SEO_PAGE.changes },
    { slug: "reports", label: SEO_PAGE.reports },
  ] },
];

/** The second row: the numbered steps of a phase, and its other pages for the "More" menu. */
export function groupRows(g: SearchGroup, websiteType?: string | null, clientChosen = true): { steps: SopStep[]; more: SeoTool[] } {
  const steps = PHASES.find((p) => p.key === g.key)!.steps.map((k) => SOP_STEPS.find((s) => s.key === k)!);
  const own = new Set(steps.map((s) => s.href.split("?")[0]));
  return { steps, more: groupTools(g, websiteType, clientChosen).filter((t) => !own.has(toolHref(t))) };
}
/** Where a step's link in the step row goes. The keyword sheet opens on the whole list; only "Do this next" opens it on the Google checks. */
export const stepLink = (s: SopStep) => (s.key === "filter" ? "/seo/sheet" : s.href);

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
