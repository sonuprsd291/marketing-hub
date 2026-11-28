/** Shopify Admin API scopes the app needs, and which are missing for a client. Pure. */
import type { ServiceId } from "./client-services";

export const SHOPIFY_SCOPES = [
  { scope: "read_orders", use: "Orders and revenue sync", when: "orders" },
  { scope: "read_content", use: "Reading pages and blog articles", when: "seo" },
  { scope: "write_content", use: "Page and blog SEO, article drafts", when: "seo" },
  { scope: "write_products", use: "Product and collection SEO titles and descriptions, product image alt text", when: "seo" },
  { scope: "write_online_store_navigation", use: "301 redirects", when: "seo" },
] as const;
export type ShopifyScope = (typeof SHOPIFY_SCOPES)[number]["scope"];

/** write_x includes read_x in Shopify. */
export const hasScope = (granted: string[], scope: string) => granted.includes(scope) || (scope.startsWith("read_") && granted.includes(`write_${scope.slice(5)}`));

/** Scopes this client needs, given its services and whether orders are synced. */
export function neededScopes(services: ServiceId[], syncOrders: boolean) {
  return SHOPIFY_SCOPES.filter((s) => (s.when === "orders" ? syncOrders : services.includes("seo")));
}
export const missingScopes = (granted: string[], services: ServiceId[], syncOrders: boolean) => neededScopes(services, syncOrders).filter((s) => !hasScope(granted, s.scope));

/** The scope one on-page change needs on Shopify. */
export function scopeForChange(field: string, kind: string): ShopifyScope | null {
  if (field === "redirect") return "write_online_store_navigation";
  if (field === "alt") return "write_products";
  if (field === "title" || field === "meta") return kind === "products" || kind === "collections" ? "write_products" : "write_content";
  return null;
}
