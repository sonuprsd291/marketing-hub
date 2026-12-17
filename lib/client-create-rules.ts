/** Builds a new client's settings from connector (MCP) input, with the same checks as the Hub's client form. Pure. */
import { businessTypeSchema, reportingDefaults, reportingSchema, type BusinessType, type ReportingConfig } from "./client-reporting";
import { ALL_SERVICES, type ServiceId } from "./client-services";
import { parseWebsiteType, type WebsiteType } from "./website-type";
import { parseBusinessProfile, PROFILE_FIELDS, type BusinessProfile, type ProfileKey } from "./business-profile";

export const PROFILE_KEYS = PROFILE_FIELDS.map((f) => f.key) as ProfileKey[];

export type NewClientInput = {
  name: string; client_group?: string; website?: string; website_type?: string; sitemap_url?: string; industry?: string;
  business_type?: string; services?: string[]; currency?: string; contact_name?: string; report_emails?: string[];
  report_sections?: string[]; report_cadence?: string; brand_voice?: string; goals?: string;
  profile?: Partial<Record<ProfileKey, string>>; brand_terms?: string[];
  gsc_site_url?: string; ga4_property_id?: string; meta_ad_account_id?: string; google_ads_customer_id?: string; facebook_page_id?: string; instagram_account_id?: string;
  monthly_budget?: number; cpl_max?: number;
};

export type NewClientValues = {
  name: string; clientGroup: string | null; website: string | null; websiteType: WebsiteType | null; sitemapUrl: string | null; industry: string | null;
  businessType: BusinessType; services: ServiceId[] | null; currency: string; contactName: string | null; reportEmails: string | null;
  reporting: ReportingConfig; brandVoice: string | null; goals: string | null; businessProfile: BusinessProfile; brandSearch?: { terms: string[]; notBrand: string[] };
  gscSiteUrl: string | null; ga4PropertyId: string | null; metaAdAccountId: string | null; googleAdsCustomerId: string | null; facebookPageId: string | null; instagramAccountId: string | null;
  thresholds: { monthlyBudget?: number; cplMax?: number };
  active: true; autoSendReports: false; autoPublishSocial: false;
};

export class ClientInputError extends Error {}
const fail = (m: string): never => { throw new ClientInputError(m); };
const txt = (v: string | undefined, max: number) => { const s = v?.replace(/\r\n/g, "\n").trim(); return s ? s.slice(0, max) : null; };
const host = (u: string) => new URL(u).hostname.replace(/^www\./, "").toLowerCase();

/** A bare domain becomes https://domain. Only http(s) addresses are accepted. */
export function normalizeWebsite(raw: string | undefined): string | null {
  const s = raw?.trim();
  if (!s) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  let u: URL;
  try { u = new URL(withScheme); } catch { return fail(`“${s.slice(0, 80)}” is not a valid website address.`); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) fail(`“${s.slice(0, 80)}” is not a valid website address. Use one like https://example.com.`);
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
}

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function newClientValues(a: NewClientInput): NewClientValues {
  const name = txt(a.name, 120) ?? fail("Client name is required.");
  const group = txt(a.client_group, 120);
  const website = normalizeWebsite(a.website);
  const websiteType = a.website_type ? parseWebsiteType(a.website_type) ?? fail("Unknown website type.") : null;

  const sitemaps = (a.sitemap_url ?? "").split(/[\s,]+/).map((s) => s.trim()).filter(Boolean).slice(0, 20);
  for (const raw of sitemaps) {
    let ok = false;
    try { const u = new URL(raw); ok = /^https?:$/.test(u.protocol) && (!website || (host(raw) === host(website) || host(raw).endsWith("." + host(website)))); } catch { ok = false; }
    if (!ok) fail(`“${raw.slice(0, 80)}” is not a valid sitemap address on the client's website. Use full addresses such as https://example.com/sitemap.xml.`);
  }

  const bt = businessTypeSchema.safeParse(a.business_type ?? "lead_gen");
  const businessType = bt.success ? bt.data : fail("Business type must be ecommerce, lead_gen, local_service or b2b.");
  const services = a.services?.length ? ([...new Set(a.services)] as ServiceId[]) : null;
  if (services?.some((s) => !(ALL_SERVICES as string[]).includes(s))) fail(`Services must be from: ${ALL_SERVICES.join(", ")}.`);

  const def = reportingDefaults(businessType);
  const rep = reportingSchema.safeParse({ sections: a.report_sections?.length ? a.report_sections : def.sections, cadence: a.report_cadence ?? def.cadence });
  const reporting = rep.success ? rep.data : fail("Report sections or schedule are not valid.");

  const currency = (a.currency ?? "INR").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) fail("Currency must be a three-letter code, such as INR.");

  const emails = [...new Set((a.report_emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const badEmail = emails.find((e) => !EMAIL.test(e) || e.length > 200);
  if (badEmail) fail(`“${badEmail.slice(0, 80)}” is not a valid email address.`);
  if (emails.length > 10) fail("Give at most 10 report emails.");

  const ga4 = txt(a.ga4_property_id, 40)?.replace(/^properties\//, "") ?? null;
  if (ga4 && !/^\d+$/.test(ga4)) fail("GA4 property id is a number, such as 123456789.");
  const meta = txt(a.meta_ad_account_id, 40)?.replace(/^act_/, "") ?? null;
  if (meta && !/^\d+$/.test(meta)) fail("Meta ad account id is a number (with or without act_).");
  const gads = txt(a.google_ads_customer_id, 20)?.replace(/-/g, "") ?? null;
  if (gads && !/^\d{10}$/.test(gads)) fail("Google Ads customer id has 10 digits, such as 123-456-7890.");
  const fb = txt(a.facebook_page_id, 40), ig = txt(a.instagram_account_id, 40);
  if ((fb && !/^\d+$/.test(fb)) || (ig && !/^\d+$/.test(ig))) fail("Facebook page and Instagram account ids are numbers.");
  const gsc = txt(a.gsc_site_url, 300);
  if (gsc && !/^(sc-domain:[a-z0-9.-]+\.[a-z]{2,}|https?:\/\/\S+)$/i.test(gsc)) fail("Search Console property is sc-domain:example.com or a full https:// address.");

  const money = (v: number | undefined, label: string) => { if (v === undefined) return undefined; if (!Number.isFinite(v) || v < 0) fail(`${label} must be zero or more.`); return v; };
  const thresholds: NewClientValues["thresholds"] = {};
  const mb = money(a.monthly_budget, "Monthly budget"), cpl = money(a.cpl_max, "Cost-per-lead limit");
  if (mb !== undefined) thresholds.monthlyBudget = mb;
  if (cpl !== undefined) thresholds.cplMax = cpl;

  const terms = [...new Set((a.brand_terms ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 50);

  return {
    name,
    // A business under its own name is simply its own client.
    clientGroup: group && group.toLowerCase() !== name.toLowerCase() ? group : null,
    website, websiteType, sitemapUrl: sitemaps.length ? sitemaps.join("\n") : null, industry: txt(a.industry, 120),
    businessType, services, currency, contactName: txt(a.contact_name, 120), reportEmails: emails.length ? emails.join(", ") : null,
    reporting, brandVoice: txt(a.brand_voice, 2000), goals: txt(a.goals, 2000),
    businessProfile: parseBusinessProfile((n) => a.profile?.[n.replace(/^profile_/, "") as ProfileKey]),
    ...(terms.length ? { brandSearch: { terms, notBrand: [] } } : {}),
    gscSiteUrl: gsc, ga4PropertyId: ga4, metaAdAccountId: meta, googleAdsCustomerId: gads, facebookPageId: fb, instagramAccountId: ig,
    thresholds,
    // Automatic sending and publishing stay off: an owner or admin turns them on in the Hub.
    active: true, autoSendReports: false, autoPublishSocial: false,
  };
}
