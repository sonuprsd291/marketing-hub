/** Where an SEO idea should be worked on: deep link into the matching tool, pre-filled. */
export function seoToolLink(idea: { id: string; clientId: string; type: string; data?: Record<string, unknown> | null }): { href: string; label: string } | null {
  const page = typeof idea.data?.page === "string" ? idea.data.page : "";
  if (idea.type === "ctr_fix" && page) return { href: `/seo/ctr-rewriter?client=${idea.clientId}&page=${encodeURIComponent(page)}`, label: "Work on it in CTR Rewriter ↗" };
  if (idea.type === "refresh" && page) return { href: `/seo/content-refresh?client=${idea.clientId}`, label: "Open Content Refresh ↗" };
  if (idea.type === "blog") return { href: `/seo/article-drafting?client=${idea.clientId}&brief=${idea.id}`, label: "Draft article ↗" };
  return null;
}
