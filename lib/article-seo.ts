/** Pure rules for an article's search title, description and address. No server imports, so tests can load it. */

/** Cuts at a word boundary so the text fits, without a trailing comma or dash. */
export function fitText(s: string, max: number) {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1).replace(/\s+\S*$/, "").replace(/[\s,;:–—-]+$/, "");
  return cut || t.slice(0, max);
}

/** Plain text of an article's first real paragraph (Markdown or HTML), for a fallback meta description. */
export function firstParagraph(body: string) {
  const plain = body.replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  return plain.split(/\n\s*\n|\n/).map((p) => p.replace(/^[#>*\-\s\d.]+/, "").replace(/[*_`]/g, "").trim()).find((p) => p.length > 60) ?? "";
}

export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90).replace(/-+$/, "");

/** The SEO title (≤60), meta description (≤155) and slug to send with an article: the writer's own, or made from the article. */
export function articleSeo(a: { title: string; html: string; seoTitle?: string; metaDescription?: string; summary?: string; slug?: string }) {
  const seoTitle = fitText(a.seoTitle?.trim() || a.title, 60);
  const metaDescription = fitText(a.metaDescription?.trim() || firstParagraph(a.html) || a.summary?.trim() || a.title, 155);
  const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.slug ?? "") ? a.slug! : slugify(a.title);
  return { seoTitle, metaDescription, slug };
}
