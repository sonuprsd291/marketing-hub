import { z } from "zod";

export const websiteTypeSchema = z.enum(["custom", "wordpress", "woocommerce", "shopify"]);
export type WebsiteType = z.infer<typeof websiteTypeSchema>;

export const WEBSITE_TYPES: { id: WebsiteType; label: string; seoEdit: string }[] = [
  { id: "custom", label: "Custom", seoEdit: "Update the <title> tag and meta description in the site's code or its admin panel." },
  { id: "wordpress", label: "WordPress", seoEdit: "Paste them into the page's SEO title and meta description fields in your SEO plugin (Yoast, Rank Math, etc.)." },
  { id: "woocommerce", label: "WordPress & WooCommerce", seoEdit: "Paste them into the SEO title and meta description fields of the page or product in your SEO plugin (Yoast, Rank Math, etc.)." },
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
