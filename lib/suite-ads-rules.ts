/*
 * Ads key for a client's DBS Business Suite: pure rules. One key opens one client's ads, nothing else.
 * Key: dbs_ads_<client id without dashes>_<random>. Only its SHA-256 hash is stored.
 */
import type { LeadRow } from "./crm-attribution-math";
import type { Totals } from "./metrics";
import { unreadDays, type ReadDays } from "./read-days-rules";
import { known } from "./report-data-rules";

export type SuiteAdsKey = { hash: string; approve: boolean; createdAt: string };
export const suiteAdsSetting = (clientId: string) => `suite_ads_key:${clientId}`;

export const makeKey = (clientId: string, random: string) => `dbs_ads_${clientId.replace(/-/g, "").toLowerCase()}_${random}`;
/** The client a key says it is for, or null when it isn't an ads key. The hash decides whether to believe it. */
export function keyClient(key: string): string | null {
  const m = /^dbs_ads_([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})_[A-Za-z0-9_-]{32}$/.exec(key);
  return m ? m.slice(1).join("-") : null;
}
export function parseKeyRecord(raw: string | null | undefined): SuiteAdsKey | null {
  try {
    const v = JSON.parse(raw || "null");
    return v && typeof v.hash === "string" && /^[0-9a-f]{64}$/.test(v.hash) ? { hash: v.hash, approve: v.approve === true, createdAt: String(v.createdAt ?? "") } : null;
  } catch { return null; }
}

export type Platform = "google_ads" | "meta";
const PLATFORM: Record<string, Platform> = { google_ads: "google_ads", meta_ads: "meta", whatsapp_ads: "meta" };
export type CrmCount = { leads: number; won: number; wonValue: number };
const none = (): CrmCount => ({ leads: 0, won: 0, wonValue: 0 });
const add = (c: CrmCount, l: Pick<LeadRow, "stageType" | "invoiced" | "value">) => { c.leads++; if (l.stageType === "won") { c.won++; c.wonValue += l.invoiced || l.value; } };

export type AdLead = Pick<LeadRow, "channel" | "campaign" | "createdAt" | "stageType" | "value" | "invoiced"> & { campaignId: string | null };
export type Window = { start: string; end: string };

/** CRM leads per ad platform. Meta includes WhatsApp chats started from its ads. */
export function crmByPlatform(leads: AdLead[]): Record<Platform, CrmCount> {
  const out = { google_ads: none(), meta: none() };
  for (const l of leads) { const p = PLATFORM[l.channel]; if (p) add(out[p], l); }
  return out;
}

export const r2 = (n: number) => Math.round(n * 100) / 100;
/**
 * One platform's figures, or null when there is nothing to show: no data in either period and no campaigns. They stay numbers, because the Suite is an app of its own
 * that may expect them. `hasData` (this period) and `hadData` (the one before) tell it when a 0 means "no data" and is not to be shown or compared
 * (report-data-rules.ts). Ads that were shown without spend or leads are data: their 0 is real. `prevSpend` is only there to compare with, and every version of the
 * Suite takes null as "nothing to compare", so that is what it gets when just one of the periods has data: otherwise it shows a fall or growth that never happened.
 */
export function platformFigures(now: Totals, prev: Totals, campaigns: number) {
  const { now: hasData, before: hadData } = known({ cur: now, prev });
  if (!hasData && !hadData && !campaigns) return null;
  return { spend: r2(now.spend), prevSpend: hasData === hadData ? r2(prev.spend) : null, clicks: now.clicks, impressions: now.impressions, leads: r2(now.leads), hasData, hadData };
}

/** The client's linked CRM: the days it was read for, or null when nobody has read it yet. */
export type CrmLink = { days: ReadDays | null };
/** How many of the days behind a count the CRM was read for. `from` and `to`: the first and the last day that was read, null when it never was. */
export type CrmDays = { read: "all" | "some" | "none"; from: string | null; to: string | null };
/**
 * One CRM count, and whether the CRM was read for the days it covers: the days asked for, or a campaign's own. The count stays a number, as in platformFigures().
 * Null means that no CRM is linked, and nothing else. With one, `crmDays.read` says what the count is worth. "all": it is complete, so 0 is a real 0. "some": leads can be
 * missing. "none": unknown, not 0. Leads stored from days this link was not read for (a CRM that was linked again, or at another address) are known all the same, so that is "some".
 */
export function crmFigures(count: CrmCount, range: Window, crm: CrmLink | null, today?: string): { crm: CrmCount | null; crmDays: CrmDays | null } {
  if (!crm) return { crm: null, crmDays: null };
  const gap = crm.days ? unreadDays(range, crm.days, today) : { early: true, late: true, none: true };
  return { crm: count, crmDays: { read: gap.none && !count.leads ? "none" : gap.early || gap.late ? "some" : "all", from: crm.days?.from ?? null, to: crm.days?.to ?? null } };
}

const lc = (s: string | null) => (s ?? "").trim().toLowerCase();
/** CRM leads per campaign: by campaign id, else by a name only one campaign has. In the order the campaigns came. */
export function crmByCampaign(campaigns: { platform: string; campaignId: string; name: string }[], leads: AdLead[]): CrmCount[] {
  const out = campaigns.map(none), ids = new Map<string, number>(), names = new Map<string, number>();
  campaigns.forEach((c, i) => { ids.set(`${c.platform}|${c.campaignId}`, i); const k = `${c.platform}|${lc(c.name)}`; names.set(k, names.has(k) ? -1 : i); });
  for (const l of leads) {
    const p = PLATFORM[l.channel];
    if (!p) continue;
    const i = ids.get(`${p}|${l.campaignId ?? ""}`) ?? ids.get(`${p}|${(l.campaign ?? "").trim()}`) ?? names.get(`${p}|${lc(l.campaign)}`) ?? -1;
    if (i >= 0) add(out[i], l);
  }
  return out;
}
