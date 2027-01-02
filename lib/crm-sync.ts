import "server-only";
import { and, eq, gte, lte, inArray, sql } from "drizzle-orm";
import { db, clientIntegrations, crmLeads, metricsDaily, type Client } from "./db";
import { getLink, markLinkSync, secretOf } from "./client-integrations";
import type { ClientIntegration } from "./db";
import { suiteLeads } from "./integrations/dbs-suite";
import { FIRST_PULL_DAYS, indiamartDays } from "./indiamart-rules";
import { isQualified } from "./lead-quality-math";
import { channelOf, campaignOf, byChannel, byCampaign, funnel, type LeadRow } from "./crm-attribution-math";
import { isRecent, noteNew } from "./notify-settings";
import type { ReadDays } from "./read-days-rules";

/** The Business Suite link keeps two secrets: the read token (lead feed) and, optionally, the inbound key (to send IndiaMART enquiries in). */
export function suiteSecrets(link: ClientIntegration): { token: string | null; inboundKey: string | null } {
  const raw = secretOf(link);
  if (!raw) return { token: null, inboundKey: null };
  try { const v = JSON.parse(raw); return { token: v.token || null, inboundKey: v.inboundKey || null }; } catch { return { token: raw, inboundKey: null }; }
}

/** How far back leads are kept in step with the CRM (stage changes and payments on older leads included). */
const WINDOW_DAYS = 400;

const ts = (s: string | null | undefined) => { const d = s ? new Date(s.includes("T") || s.includes("Z") ? s : s.replace(" ", "T") + "Z") : null; return d && !isNaN(+d) ? d : null; };

/** Pull every lead from the client's Business Suite for the last WINDOW_DAYS days. Returns null when not connected. */
export async function syncSuiteLeads(c: Client): Promise<string | null> {
  const link = await getLink(c.id, "dbs_suite");
  if (!link) return null;
  const token = suiteSecrets(link).token, base = link.config.url;
  if (!token || !base) return null;
  try {
    const since = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
    const [{ leads, stages }, old] = await Promise.all([suiteLeads(base, token, since), db.select({ id: crmLeads.externalId }).from(crmLeads).where(and(eq(crmLeads.clientId, c.id), eq(crmLeads.origin, "dbs_suite"), eq(crmLeads.qualified, true)))]), before = new Set(old.map((r) => r.id));
    const rows = leads.map((l) => ({
      clientId: c.id, origin: "dbs_suite" as const, externalId: l.id,
      createdAt: ts(l.createdAt) ?? new Date(), channel: channelOf(l), source: l.source,
      stageName: l.stage.name || null, stageType: l.stage.type, stageChangedAt: ts(l.stageChangedAt),
      value: l.value || 0, invoiced: l.invoiced || 0, paid: l.paid || 0,
      campaign: campaignOf(l), adGroup: l.ad.group, ad: l.ad.name, campaignId: l.utm.id ?? null, adGroupId: l.ad.groupId ?? null, adId: l.ad.id ?? null, qualified: isQualified(l.stage, stages, before.has(l.id)), term: l.utm.term, landingPath: l.landingPath, formName: l.formName,
      product: null, city: null,
    }));
    // Counted before the window is replaced. IndiaMART enquiries the Hub sent on were already counted when they arrived.
    const known = new Set((await db.select({ id: crmLeads.externalId }).from(crmLeads).where(and(eq(crmLeads.clientId, c.id), eq(crmLeads.origin, "dbs_suite")))).map((r) => r.id)), viaHub = Boolean(await getLink(c.id, "indiamart"));
    const fresh = rows.filter((r) => !known.has(r.externalId) && isRecent(r.createdAt) && !(viaHub && r.channel === "indiamart")).length;
    const stored = await db.transaction(async (tx) => {
      // Another address can be saved while this one is being read. These leads are not the new one's, so they replace nothing then.
      const [now] = await tx.select().from(clientIntegrations).where(and(eq(clientIntegrations.clientId, c.id), eq(clientIntegrations.provider, "dbs_suite"))).for("update");
      if (now?.config.url !== base) return false;
      // Replace the whole window, so leads deleted or merged in the CRM disappear here too.
      await tx.delete(crmLeads).where(and(eq(crmLeads.clientId, c.id), eq(crmLeads.origin, "dbs_suite"), gte(crmLeads.createdAt, new Date(since))));
      for (let i = 0; i < rows.length; i += 300) if (rows.slice(i, i + 300).length) await tx.insert(crmLeads).values(rows.slice(i, i + 300)).onConflictDoNothing();
      return true;
    });
    if (!stored) return "the link was changed during this sync, so nothing was stored";
    await noteNew(c.id, "lead", fresh);
    await markLinkSync(c.id, "dbs_suite", null, link);
    const won = rows.filter((r) => r.stageType === "won").length;
    return `${rows.length} leads, ${won} won`;
  } catch (e) {
    await markLinkSync(c.id, "dbs_suite", e instanceof Error ? e.message : String(e), link);
    throw e;
  }
}

/** The days each lead source was read for. Outside them leads are missing, so none there is not a real 0. Sources that were never read are left out. */
export async function leadDays(links: ClientIntegration[]) {
  const read = links.filter((l) => l.lastSyncAt), day = (d: Date) => d.toISOString().slice(0, 10);
  if (!read.length) return [];
  const first = await db.select({ origin: crmLeads.origin, at: sql<string>`min(${crmLeads.createdAt} at time zone 'UTC')::date::text` }).from(crmLeads).where(eq(crmLeads.clientId, read[0].clientId)).groupBy(crmLeads.origin);
  return read.flatMap((link): (ReadDays & { link: ClientIntegration })[] => {
    const indiamart = link.provider === "indiamart", back = day(new Date(+link.createdAt - (indiamart ? FIRST_PULL_DAYS : WINDOW_DAYS) * 86400000)), to = day(link.lastSyncAt!);
    // Older leads from a Business Suite can be from the address it had before, so they don't say that this one was read back then.
    if (!indiamart) return [{ link, from: back, to }];
    const old = first.find((x) => x.origin === link.provider)?.at, days = indiamartDays(link.config, { from: old && old < back ? old : back, to });
    return days ? [{ link, ...days }] : [];
  });
}

export type CrmResults = Awaited<ReturnType<typeof crmResults>>;

/** Lead → sale results for a date range (by the date each lead came in). */
export async function crmResults(clientId: string, range: { start: string; end: string }) {
  const start = new Date(`${range.start}T00:00:00Z`), end = new Date(`${range.end}T23:59:59.999Z`);
  const [leads, spendRows] = await Promise.all([
    db.select({ channel: crmLeads.channel, campaign: crmLeads.campaign, createdAt: crmLeads.createdAt, stageType: crmLeads.stageType, value: crmLeads.value, invoiced: crmLeads.invoiced, paid: crmLeads.paid, origin: crmLeads.origin })
      .from(crmLeads).where(and(eq(crmLeads.clientId, clientId), eq(crmLeads.forwarded, false), gte(crmLeads.createdAt, start), lte(crmLeads.createdAt, end))),
    db.select({ source: metricsDaily.source, spend: sql<number>`coalesce(sum(${metricsDaily.spend}),0)::float` }).from(metricsDaily)
      .where(and(eq(metricsDaily.clientId, clientId), inArray(metricsDaily.source, ["google_ads", "meta"]), gte(metricsDaily.date, range.start), lte(metricsDaily.date, range.end)))
      .groupBy(metricsDaily.source),
  ]);
  const spend = Object.fromEntries(spendRows.map((r) => [r.source, r.spend])) as { google_ads?: number; meta?: number };
  const rows: LeadRow[] = leads;
  return { total: funnel(rows), channels: byChannel(rows, spend), campaigns: byCampaign(rows), origins: [...new Set(leads.map((l) => l.origin))] };
}

/** True when the client has any CRM leads stored (shows the section even before the first lead in a range). */
export async function hasCrmLeads(clientId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(crmLeads).where(eq(crmLeads.clientId, clientId));
  return (r?.n ?? 0) > 0;
}
