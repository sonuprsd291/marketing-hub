import { altAudit, imageKey } from "./alt-text";
/** Product SEO checks. Pure: no server imports, so it can be unit-tested. */

export type ProductImage = { src: string; alt: string };
export type ProductPage = { url: string; title: string; meta: string; h1: string; images: ProductImage[] };
export type ProductRow = ProductPage & { issues: string[]; impressions: number; clicks: number; position: number | null; queries: string[] };

/** Product pages in a sitemap: Shopify /products/handle, WooCommerce /product/slug. */
export function productUrls(urls: string[]): string[] {
  const out = new Map<string, string>();
  for (const u of urls) {
    let x: URL;
    try { x = new URL(u); } catch { continue; }
    const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:collections\/[^/]+\/)?(products?)\/([^/]+)\/?$/i.exec(x.pathname);
    if (!m) continue;
    const clean = `${x.origin}/${m[1].toLowerCase()}/${m[2]}${m[1].toLowerCase() === "product" ? "/" : ""}`;
    out.set(clean.toLowerCase(), clean);
  }
  return [...out.values()];
}

const attr = (tag: string, name: string) => { const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag); return m ? (m[2] ?? m[3] ?? "") : null; };
const dec = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&#8211;|&ndash;/g, "–").replace(/&#8217;|&rsquo;/g, "’").replace(/&nbsp;/g, " ");

/** Title, meta description, H1 and product images (logos, icons and tracking pixels skipped). */
export function readProduct(url: string, html: string): ProductPage {
  const head = html.split(/<\/head>/i)[0];
  const title = dec(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const metaTag = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).find((t) => (attr(t, "name") ?? "").toLowerCase() === "description");
  const meta = dec(metaTag ? attr(metaTag, "content") ?? "" : "").replace(/\s+/g, " ").trim();
  const h1 = dec((/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const body = html.replace(/<(header|footer|nav|script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  const seen = new Set<string>(), { alts } = altAudit(body), images: ProductImage[] = [];
  for (const m of body.matchAll(/<img\b[^>]*>/gi)) {
    const src = attr(m[0], "src") ?? attr(m[0], "data-src") ?? "";
    if (!src || src.startsWith("data:") || /\.svg(\?|$)|logo|icon|sprite|pixel|badge|payment|flag/i.test(src)) continue;
    const k = imageKey(src);
    if (seen.has(k) || !alts.has(k)) continue; // not in alts: hidden, a tracking pixel or decoration
    seen.add(k);
    images.push({ src: src.startsWith("//") ? `https:${src}` : src, alt: dec(alts.get(k) ?? "").trim() });
    if (images.length >= 8) break;
  }
  return { url, title, meta, h1, images };
}

/** What's wrong with a product page's search listing, in plain words. */
export function productIssues(p: ProductPage, all: ProductPage[]): string[] {
  const out: string[] = [];
  const dupe = (k: "title" | "meta") => p[k] && all.filter((x) => x[k].toLowerCase() === p[k].toLowerCase()).length > 1;
  if (!p.title) out.push("No SEO title");
  else if (p.title.length > 65) out.push(`Title too long (${p.title.length} characters, cut off in Google)`);
  else if (p.title.length < 25) out.push("Title very short");
  if (dupe("title")) out.push("Same title as another product");
  if (!p.meta) out.push("No meta description");
  else if (p.meta.length < 70) out.push("Meta description too short");
  else if (p.meta.length > 165) out.push("Meta description too long");
  if (dupe("meta")) out.push("Same meta description as another product");
  const noAlt = p.images.filter((i) => !i.alt).length;
  if (noAlt) out.push(`${noAlt} image${noAlt === 1 ? "" : "s"} without alt text`);
  return out;
}

/** Products to fix first: real search demand with problems, then any with problems. */
export const productPriority = (r: ProductRow) => (r.issues.length ? 1 : 0) * (1 + r.impressions) * (r.position && r.position > 3 ? 2 : 1) + r.issues.length;
