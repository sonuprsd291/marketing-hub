export type SiteProvider = "shopify" | "wordpress";

/**
 * Which connection cards to show for a client's website type.
 * Shopify → Shopify; WordPress / WooCommerce → WordPress; Custom → none; not set → both.
 * A provider that is already connected is always shown, so it can still be edited or disconnected.
 */
export function visibleProviders(websiteType: string | null | undefined, connected: SiteProvider[] = []): SiteProvider[] {
  const wanted: SiteProvider[] =
    websiteType === "shopify" ? ["shopify"]
    : websiteType === "wordpress" || websiteType === "woocommerce" ? ["wordpress"]
    : websiteType === "custom" ? []
    : ["shopify", "wordpress"];
  return (["shopify", "wordpress"] as SiteProvider[]).filter((p) => wanted.includes(p) || connected.includes(p));
}
