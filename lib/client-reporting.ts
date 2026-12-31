import { z } from "zod";
import { servicesOf, sectionAllowed } from "./client-services";

export const BUSINESS_TYPES = [
  { id: "ecommerce", label: "Ecommerce / D2C", detail: "Online sales, purchases, revenue and return on ad spend", icon: "store" },
  { id: "lead_gen", label: "Lead generation", detail: "Enquiries, conversions and cost per lead", icon: "target" },
  { id: "local_service", label: "Local services", detail: "Local visibility, enquiries and service bookings", icon: "map" },
  { id: "b2b", label: "B2B / wholesale", detail: "Qualified enquiries, distribution and sales pipeline", icon: "briefcase" },
] as const;
export const businessTypeSchema = z.enum(["ecommerce", "lead_gen", "local_service", "b2b"]);
export type BusinessType = z.infer<typeof businessTypeSchema>;
export const REPORT_SECTIONS = [
  { id: "ecommerce", label: "Ecommerce performance", detail: "GA4 purchases, purchase revenue, AOV and marketing efficiency" },
  { id: "paid_ads", label: "Paid media", detail: "Spend, campaign results and channel-specific ROAS" },
  { id: "seo", label: "Organic search", detail: "Clicks, rankings and Google Business Profile" },
  { id: "analytics", label: "Website analytics", detail: "Sessions, users and key events" },
  { id: "social", label: "Social publishing", detail: "Publishing activity and content delivery" },
  { id: "alerts", label: "Performance alerts", detail: "Issues that need attention" },
] as const;
export const reportingSchema = z.object({
  sections: z.array(z.enum(["ecommerce", "paid_ads", "seo", "analytics", "social", "alerts"])).min(1).max(6).transform(v => [...new Set(v)]),
  cadence: z.enum(["weekly", "monthly", "both", "manual"]),
});
export type ReportingConfig = z.infer<typeof reportingSchema>;
export function reportingDefaults(type: string): ReportingConfig {
  return { sections: type === "ecommerce" ? ["ecommerce", "paid_ads", "seo", "analytics", "social", "alerts"] : ["paid_ads", "seo", "analytics", "social", "alerts"], cadence: "both" };
}
export function reportingFor(client: {businessType?: string; reporting?: unknown; services?: unknown}): ReportingConfig {
  const result = reportingSchema.safeParse(client.reporting);
  const config = result.success ? result.data : reportingDefaults(client.businessType ?? "lead_gen");
  // Modules for services the agency doesn't provide are never shown or reported.
  const services = servicesOf(client), sections = config.sections.filter((s) => sectionAllowed(services, s));
  return { ...config, sections: sections.length ? sections : ["analytics"] };
}
export function reportDue(client: {businessType?: string; reporting?: unknown}, cadence: "weekly" | "monthly") {
  const config = reportingFor(client); return config.cadence === "both" || config.cadence === cadence;
}
export const isEcommerce = (client: {businessType?: string} | null | undefined) => client?.businessType === "ecommerce";
export function purchaseStats(t: {purchases: number; purchaseRevenue: number; sessions: number; spend: number}) {
  return { aov: t.purchases > 0 ? t.purchaseRevenue / t.purchases : null, purchaseRate: t.sessions > 0 ? t.purchases / t.sessions * 100 : null, cpa: t.purchases > 0 ? t.spend / t.purchases : null, roas: t.spend > 0 ? t.purchaseRevenue / t.spend : null };
}
/** The rates of ads that bring enquiries. One with nothing to divide by is unknown (null): no leads is not a cost per lead of 0. */
export function leadStats(t: {spend: number; leads: number; clicks: number; impressions: number; revenue: number}) {
  return { cpl: t.leads > 0 ? t.spend / t.leads : null, ctr: t.impressions > 0 ? t.clicks / t.impressions * 100 : null, cpc: t.clicks > 0 ? t.spend / t.clicks : null, roas: t.spend > 0 ? t.revenue / t.spend : null };
}
