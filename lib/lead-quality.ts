import "server-only";
import { and, eq, gte, inArray, isNotNull, lt } from "drizzle-orm";
import { db, crmLeads, type Client } from "./db";
import { getLink } from "./client-integrations";
import type { QualityLead } from "./lead-quality-math";

const ist = (d: Date) => new Date(d.getTime() + 5.5 * 36e5).toISOString().slice(0, 10);
/** After this long without a CRM sync, stages may have moved on: ad rules stop using them. */
const FRESH_MS = 3 * 864e5;

/**
 * CRM leads that came from Meta ads between two days (India time). Empty without a Business Suite.
 * Leads stored before the Hub kept the qualified stage are left out until the next sync fills them in.
 */
export async function qualityLeads(c: Pick<Client, "id">, start: string, end: string, freshOnly = false): Promise<QualityLead[]> {
  if (freshOnly) { const link = await getLink(c.id, "dbs_suite"); if (!link?.lastSyncAt || Date.now() - link.lastSyncAt.getTime() > FRESH_MS) return []; }
  const from = new Date(`${start}T00:00:00+05:30`), to = new Date(new Date(`${end}T00:00:00+05:30`).getTime() + 864e5);
  const rows = await db.select({ createdAt: crmLeads.createdAt, changedAt: crmLeads.stageChangedAt, campaignId: crmLeads.campaignId, campaign: crmLeads.campaign, adsetId: crmLeads.adGroupId, adset: crmLeads.adGroup, adId: crmLeads.adId, ad: crmLeads.ad, qualified: crmLeads.qualified, stageType: crmLeads.stageType, value: crmLeads.value, invoiced: crmLeads.invoiced })
    .from(crmLeads).where(and(eq(crmLeads.clientId, c.id), eq(crmLeads.origin, "dbs_suite"), inArray(crmLeads.channel, ["meta_ads", "whatsapp_ads"]), isNotNull(crmLeads.qualified), gte(crmLeads.createdAt, from), lt(crmLeads.createdAt, to)));
  return rows.map(({ createdAt, changedAt, qualified, stageType, value, invoiced, ...r }) => ({ ...r, day: ist(createdAt), known: ist(changedAt ?? createdAt), qualified: !!qualified, won: stageType === "won", value: invoiced || value }));
}
