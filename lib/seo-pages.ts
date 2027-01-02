/**
 * One name per SEO page. The menu, the step row, page titles, breadcrumbs, "Jump to" and links all read it from here, so a
 * page is never called two things. Pure (no server imports) so scripts/test-seo-layout.mjs can import it.
 */
export const SEO_PAGE = {
  steps: "All steps & checklists", find: "Find a keyword",
  services: "Keyword research", sheet: "Keyword decisions", review: "Keyword Review", rankings: "Rankings", "search-data": "Search terms", keywords: "Keyword ideas", insights: "Keyword insights", competitors: "Competitors",
  "site-check": "Health & security", "ai-search": "AI search", technical: "Site problems",
  briefs: "Page briefs", facts: "Client questions", "ctr-rewriter": "Titles & descriptions", schema: "Schema", queue: "To-do list", pages: "All pages", "page-improve": "Page workbench", "content-refresh": "Pages to refresh",
  "internal-links": "Internal links", "missing-images": "Missing images", "off-page": "Off-page links", products: "Product pages", content: "New articles", "article-drafting": "New articles",
  indexing: "Indexing", performance: "Clicks from Google", changes: "History & results", reports: "SEO report", opportunities: "Search ideas",
} as const;
export type SeoPageSlug = keyof typeof SEO_PAGE;
