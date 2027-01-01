/** Services the agency provides to a client. Anything not provided is hidden across the dashboard. Pure. */

export const SERVICES = [
  { id: "seo", label: "SEO", detail: "Search Console, technical fixes, content, Google Business Profile" },
  { id: "google_ads", label: "Google Ads", detail: "Search, Performance Max and shopping campaigns" },
  { id: "meta_ads", label: "Meta Ads", detail: "Facebook and Instagram ad campaigns" },
  { id: "social", label: "Social media", detail: "Content calendar and publishing to Facebook and Instagram" },
] as const;
export type ServiceId = (typeof SERVICES)[number]["id"];
export const ALL_SERVICES = SERVICES.map((s) => s.id) as ServiceId[];

/** The client's services. Not set (older clients) means everything, so nothing disappears unexpectedly. */
export function servicesOf(c: { services?: unknown } | null | undefined): ServiceId[] {
  // Plain check (no zod): this file is shared with the browser bundle.
  const v = c?.services;
  if (!Array.isArray(v) || !v.length || !v.every((x) => (ALL_SERVICES as string[]).includes(x))) return ALL_SERVICES;
  return [...new Set(v as ServiceId[])];
}
export const offers = (c: { services?: unknown } | null | undefined, s: ServiceId) => servicesOf(c).includes(s);
export const offersAds = (c: { services?: unknown } | null | undefined) => offers(c, "google_ads") || offers(c, "meta_ads");
/** Is an ad account linked for a service this client has? Without one its missing ad numbers mean “not connected”, not “no data”. */
export const adsLinked = (c: { services?: unknown; metaAdAccountId?: string | null; googleAdsCustomerId?: string | null }) =>
  Boolean((offers(c, "meta_ads") && c.metaAdAccountId) || (offers(c, "google_ads") && c.googleAdsCustomerId));

/** Is a dashboard channel (and optionally one of its pages) part of this client's services? */
export function channelOffered(services: ServiceId[], channel: "seo" | "paid" | "social", slug = ""): boolean {
  if (channel === "seo") return services.includes("seo");
  if (channel === "social") return services.includes("social");
  if (slug === "google" || slug === "shopping") return services.includes("google_ads");
  if (slug === "meta") return services.includes("meta_ads");
  return services.includes("google_ads") || services.includes("meta_ads");
}

/** Report / dashboard modules that make sense for these services. */
export function sectionAllowed(services: ServiceId[], section: string) {
  if (section === "seo") return services.includes("seo");
  if (section === "paid_ads") return services.includes("google_ads") || services.includes("meta_ads");
  if (section === "social") return services.includes("social");
  return true;
}

export const servicesLabel = (s: ServiceId[]) => s.length === ALL_SERVICES.length ? "All services" : SERVICES.filter((x) => s.includes(x.id)).map((x) => x.label).join(", ");
