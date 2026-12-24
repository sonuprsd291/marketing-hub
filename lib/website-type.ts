import { z } from "zod";

export const websiteTypeSchema = z.enum(["custom", "wordpress", "woocommerce", "shopify", "hybrid"]);
export type WebsiteType = z.infer<typeof websiteTypeSchema>;

export const WEBSITE_TYPES: { id: WebsiteType; label: string; seoEdit: string }[] = [
  { id: "custom", label: "Custom", seoEdit: "Update the <title> tag and meta description in the site's code or its admin panel." },
  { id: "wordpress", label: "WordPress", seoEdit: "Paste them into the page's SEO title and meta description fields in your SEO plugin (Yoast, Rank Math, etc.)." },
  { id: "woocommerce", label: "WordPress & WooCommerce", seoEdit: "Paste them into the SEO title and meta description fields of the page or product in your SEO plugin (Yoast, Rank Math, etc.)." },
  { id: "hybrid", label: "Hybrid: custom pages + WordPress blog", seoEdit: "Blog articles: paste them into the SEO plugin fields in WordPress. Service and business pages: update the <title> and meta description in the site's code." },
  { id: "shopify", label: "Shopify", seoEdit: "Paste them into “Search engine listing” on the page, product or collection, or use Apply to Shopify where available." },
];

export const websiteTypeLabel = (type: string | null | undefined) => WEBSITE_TYPES.find((t) => t.id === type)?.label ?? null;

/** How to apply a title and description on this kind of website. Generic when the type isn't set. */
export const seoEditHint = (type: string | null | undefined) =>
  WEBSITE_TYPES.find((t) => t.id === type)?.seoEdit ?? "Copy them into your website’s SEO settings.";

/** Empty / unknown form values become null (not set). */
export const parseWebsiteType = (value: unknown): WebsiteType | null => {
  const parsed = websiteTypeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** Hybrid sites: is this address served by the WordPress part? Entries are paths (/blog/) or full addresses (https://blog.example.com/). */
export function isWordpressPart(url: string, parts: string[]): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const host = (h: string) => h.replace(/^www\./, "").toLowerCase();
  const norm = (x: URL) => `${host(x.host)}${x.pathname.replace(/\/+$/, "")}`.toLowerCase();
  return parts.some((raw) => {
    const p = raw.trim();
    if (!p) return false;
    // "=https://site/page/": one exact address (expanded from a WordPress sitemap).
    if (p.startsWith("=")) { try { return norm(new URL(p.slice(1))) === norm(u); } catch { return false; } }
    if (/\.xml(\?|$)/i.test(p)) return false; // a sitemap entry is expanded into exact addresses before matching
    if (/^https?:\/\//i.test(p)) {
      try { const b = new URL(p); return host(b.host) === host(u.host) && u.pathname.startsWith(b.pathname.replace(/\/*$/, "/")) || (host(b.host) === host(u.host) && b.pathname === "/"); } catch { return false; }
    }
    const path = ("/" + p.replace(/^\/+/, "")).replace(/\/*$/, "/");
    return (u.pathname.replace(/\/*$/, "/")).startsWith(path);
  });
}

/** What the site runs on, for showing only the instructions that fit. Null = not known, so give advice that fits any site. */
export type Platform = "wordpress" | "shopify" | "other";
export function platformOf(type: string | null | undefined, connected: { wordpress?: boolean; shopify?: boolean } = {}): Platform | null {
  if (type === "shopify") return "shopify";
  if (type === "wordpress" || type === "woocommerce" || type === "hybrid") return "wordpress";
  if (type === "custom") return "other";
  return connected.wordpress ? "wordpress" : connected.shopify ? "shopify" : null;
}
