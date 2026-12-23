/*
 * Pure helpers: which marketing channel brought a CRM lead, and lead → sale results per channel and campaign.
 * Used for DBS Business Suite leads and IndiaMART enquiries.
 */

export type Channel =
  | "google_ads" | "meta_ads" | "whatsapp_ads" | "microsoft_ads" | "seo" | "social" | "whatsapp"
  | "indiamart" | "email" | "referral" | "direct" | "manual" | "other";

export const CHANNEL_LABEL: Record<Channel, string> = {
  google_ads: "Google Ads", meta_ads: "Meta Ads", whatsapp_ads: "WhatsApp from ads", microsoft_ads: "Microsoft Ads",
  seo: "Search (SEO)", social: "Social (organic)", whatsapp: "WhatsApp (direct)", indiamart: "IndiaMART",
  email: "Email", referral: "Other websites", direct: "Website (direct)", manual: "Added by hand", other: "Other",
};
/** Channels where the Hub knows the ad spend, so cost per lead/sale can be shown. */
export const PAID_PLATFORM: Partial<Record<Channel, "google_ads" | "meta">> = { google_ads: "google_ads", meta_ads: "meta", whatsapp_ads: "meta" };

export type FeedLead = {
  id: string; createdAt: string; stageChangedAt: string | null; source: string | null; formName: string | null;
  stage: { name: string; type: "open" | "won" | "lost" }; value: number;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null; id?: string | null };
  ad: { group: string | null; groupId?: string | null; name: string | null; id?: string | null; headline?: string | null };
  clicks: { google: boolean; meta: boolean; microsoft: boolean; tiktok?: boolean; whatsappAd: boolean };
  landingPath: string | null; referrerHost?: string | null; invoiced: number; paid: number;
};

const lc = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const PAID_MEDIUM = /^(cpc|ppc|paid|paid[-_ ]?(ad|ads|social|search)|cpm|display|instant[-_]form|lead[-_]?ad|click[-_]to[-_]whatsapp|ad|ads|sponsored)$/;
const SEARCH_HOST = /(^|\.)(google|bing|yahoo|duckduckgo|yandex|ecosia|baidu)\./;
const SOCIAL_HOST = /(^|\.)(facebook|instagram|fb|linkedin|lnkd|twitter|x|t|youtube|pinterest|reddit|threads)\.(com|co|in|net|me)$/;

/** Which channel brought this lead. UTM tags win, then click IDs, then the CRM's own source, then the referrer. */
export function channelOf(l: Pick<FeedLead, "source" | "utm" | "clicks" | "referrerHost">): Channel {
  const src = lc(l.utm.source), med = lc(l.utm.medium), origin = lc(l.source), ref = lc(l.referrerHost);
  if (med === "click-to-whatsapp" || l.clicks.whatsappAd) return "whatsapp_ads";
  if (src === "indiamart" || origin === "indiamart") return "indiamart";
  const paid = PAID_MEDIUM.test(med);
  if (/^(google|adwords|gads|youtube)$/.test(src) && (paid || l.clicks.google)) return "google_ads";
  if (/^(facebook|fb|ig|instagram|meta|messenger|an)$/.test(src) && (paid || med === "")) return origin === "meta" || paid ? "meta_ads" : "social";
  if (/^(bing|microsoft)$/.test(src) && (paid || l.clicks.microsoft)) return "microsoft_ads";
  if (med === "organic" || med === "seo") return "seo";
  if (/^(email|e-mail|newsletter)$/.test(med) || /^(email|newsletter|mailchimp|brevo)$/.test(src)) return "email";
  if (/^(social|organic[-_]social|organic-lead-form)$/.test(med)) return "social";
  if (src && !paid) return /linkedin|facebook|instagram|youtube|twitter/.test(src) ? "social" : "referral";
  if (src && paid) return "other";
  if (l.clicks.google) return "google_ads";
  if (l.clicks.microsoft) return "microsoft_ads";
  if (origin === "meta") return "meta_ads";
  if (l.clicks.meta) return "social"; // fbclid is added to every Facebook/Instagram link, paid or not
  if (origin === "whatsapp") return "whatsapp";
  if (origin === "manual" || origin === "import") return "manual";
  if (ref && SEARCH_HOST.test(ref)) return "seo";
  if (ref && SOCIAL_HOST.test(ref)) return "social";
  if (ref) return "referral";
  if (origin === "form" || origin === "website" || origin === "google") return origin === "google" ? "google_ads" : "direct";
  return "other";
}

/** The campaign name to group by: UTM campaign, else the WhatsApp ad's headline. */
export const campaignOf = (l: Pick<FeedLead, "utm" | "ad">) => l.utm.campaign?.trim() || l.ad.headline?.trim() || null;

export type LeadRow = { channel: string; campaign: string | null; createdAt: Date; stageType: "open" | "won" | "lost"; value: number; invoiced: number; paid: number };
export type Funnel = { leads: number; won: number; lost: number; open: number; wonValue: number; invoiced: number; paid: number; winRate: number | null };

export function funnel(rows: LeadRow[]): Funnel {
  const won = rows.filter((r) => r.stageType === "won"), lost = rows.filter((r) => r.stageType === "lost").length;
  const closed = won.length + lost;
  return {
    leads: rows.length, won: won.length, lost, open: rows.length - closed,
    wonValue: won.reduce((s, r) => s + (r.invoiced || r.value), 0),
    invoiced: rows.reduce((s, r) => s + r.invoiced, 0),
    paid: rows.reduce((s, r) => s + r.paid, 0),
    winRate: closed >= 3 ? won.length / closed : null,
  };
}

export type ChannelResult = Funnel & { channel: string; label: string; spend: number | null; costPerLead: number | null; costPerSale: number | null; roas: number | null };

/**
 * Lead → sale results per channel. `spend` is ad spend per paid platform for the same dates
 * (Meta spend is shared by Meta Ads and WhatsApp-from-ads, so it is shown on the combined Meta line only).
 */
export function byChannel(rows: LeadRow[], spend: { google_ads?: number; meta?: number }): ChannelResult[] {
  const groups = new Map<string, LeadRow[]>();
  for (const r of rows) groups.set(r.channel, [...(groups.get(r.channel) ?? []), r]);
  const metaChannels = ["meta_ads", "whatsapp_ads"].filter((c) => groups.has(c));
  const out: ChannelResult[] = [];
  for (const [channel, list] of groups) {
    const f = funnel(list);
    const platform = PAID_PLATFORM[channel as Channel];
    // Meta spend can't be split between instant forms and WhatsApp chats, so with both present it goes on neither row.
    const s = platform === "google_ads" ? spend.google_ads ?? null : platform === "meta" && metaChannels.length === 1 ? spend.meta ?? null : null;
    out.push({
      ...f, channel, label: CHANNEL_LABEL[channel as Channel] ?? channel, spend: s,
      costPerLead: s != null && f.leads ? s / f.leads : null,
      costPerSale: s != null && f.won ? s / f.won : null,
      roas: s ? f.wonValue / s : null,
    });
  }
  return out.sort((a, b) => b.leads - a.leads || b.wonValue - a.wonValue);
}

export type CampaignResult = Funnel & { channel: string; campaign: string };
export function byCampaign(rows: LeadRow[], limit = 15): CampaignResult[] {
  const groups = new Map<string, LeadRow[]>();
  for (const r of rows) {
    if (!r.campaign) continue;
    const k = `${r.channel}\u0000${r.campaign}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()].map(([k, list]) => { const [channel, campaign] = k.split("\u0000"); return { ...funnel(list), channel, campaign }; })
    .sort((a, b) => b.wonValue - a.wonValue || b.leads - a.leads).slice(0, limit);
}

/** Leads whose campaign matches an ad platform campaign by name (case/space-insensitive), for cost per lead per campaign. */
export const sameCampaign = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
