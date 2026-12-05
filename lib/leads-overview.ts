/** The Leads page across all clients. Pure (no server imports) so scripts/test-leads-overview.mjs can import it. */

export const LEAD_PROVIDERS = ["dbs_suite", "indiamart"] as const;
const NAMES: Record<string, string> = { dbs_suite: "Business Suite", indiamart: "IndiaMART" };

/** "Business Suite + IndiaMART": where a client's leads come from. */
export function leadSourcesLabel(providers: string[]): string {
  return LEAD_PROVIDERS.filter((p) => providers.includes(p)).map((p) => NAMES[p]).join(" + ") || "Not connected";
}

export type LeadRow = { id: string; name: string; leads: number; won: number; wonValue: number; currency: string; sources: string };

/** Most leads first, then by name, so the busiest clients are on top. */
export const sortLeadRows = <T extends Pick<LeadRow, "name" | "leads">>(rows: T[]): T[] => [...rows].sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name));
