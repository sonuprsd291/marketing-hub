import { pageAnchor } from "./refresh-list-rules";

/** Where an SEO idea should be worked on: deep link into the matching tool, pre-filled. */
export function seoToolLink(idea: { id: string; clientId: string; type: string; data?: Record<string, unknown> | null }): { href: string; label: string } | null {
  const page = typeof idea.data?.page === "string" ? idea.data.page : "";
  if (idea.type === "ctr_fix" && page) return { href: `/seo/ctr-rewriter?client=${idea.clientId}&page=${encodeURIComponent(page)}`, label: "Work on it in Titles & descriptions" };
  if (idea.type === "refresh" && page) return { href: `/seo/content-refresh?client=${idea.clientId}&brief=${idea.id}#${pageAnchor(page)}`, label: "Open Pages to refresh" };
  const tool = typeof idea.data?.tool === "string" ? idea.data.tool : "";
  const q = (path: string, extra = "") => `/seo/${path}?client=${idea.clientId}${extra}`;
  if (tool === "ctr" && page) return { href: q("ctr-rewriter", `&page=${encodeURIComponent(page)}`), label: "Work on it in Titles & descriptions" };
  if (tool === "refresh") return { href: q("content-refresh", `&brief=${idea.id}${page ? `#${pageAnchor(page)}` : ""}`), label: "Open Pages to refresh" };
  if (tool === "article") return { href: q("article-drafting", `&brief=${idea.id}`), label: "Draft article" };
  if (tool === "links") return { href: q("internal-links"), label: "Open Internal links" };
  if (tool === "technical") return { href: q("technical"), label: "Open Site problems" };
  if (idea.type === "blog") return { href: `/seo/article-drafting?client=${idea.clientId}&brief=${idea.id}`, label: "Draft article" };
  return null;
}
