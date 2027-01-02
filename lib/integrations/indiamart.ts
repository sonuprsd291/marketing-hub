import "server-only";

/*
 * IndiaMART Lead Manager pull API (v2). Key: “CRM key” emailed by IndiaMART / Lead Manager → Import/Export → Push/Pull API.
 * Limits from IndiaMART: at most 7 days per call and one call every 5 minutes (more often blocks the key for 15 minutes). Enquiries are kept for
 * 365 days, and the ones from before a key was made are given only from 24 hours after that.
 */

export type IndiamartLead = {
  UNIQUE_QUERY_ID: string; QUERY_TYPE?: string; QUERY_TIME?: string; SENDER_NAME?: string; SENDER_MOBILE?: string; SENDER_EMAIL?: string;
  SENDER_COMPANY?: string; SENDER_ADDRESS?: string; SENDER_CITY?: string; SENDER_STATE?: string; SENDER_PINCODE?: string; SENDER_COUNTRY_ISO?: string;
  SUBJECT?: string; QUERY_PRODUCT_NAME?: string; QUERY_MESSAGE?: string; QUERY_MCAT_NAME?: string; CALL_DURATION?: string;
};

/** IndiaMART wants IST as DD-MM-YYYYHH:MM:SS. */
export function imTime(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(ist.getUTCDate())}-${p(ist.getUTCMonth() + 1)}-${ist.getUTCFullYear()}${p(ist.getUTCHours())}:${p(ist.getUTCMinutes())}:${p(ist.getUTCSeconds())}`;
}
/** "2026-11-30 14:05:00" (IST) → Date */
export const fromImTime = (s?: string) => { const d = s ? new Date(`${s.replace(" ", "T")}+05:30`) : null; return d && !isNaN(+d) ? d : new Date(); };

/** “W” direct enquiry, “B” bought lead, “P” phone call (PNS), “BIZ” catalogue, “WA” WhatsApp */
export const QUERY_TYPE: Record<string, string> = { W: "Direct enquiry", B: "Bought lead", P: "Phone call", BIZ: "Catalogue enquiry", WA: "WhatsApp enquiry", V: "Phone call" };

/** The enquiries of these days, or null when IndiaMART still holds them back because the key is new. That is not the same as none. */
export async function indiamartLeads(key: string, start: Date, end: Date): Promise<IndiamartLead[] | null> {
  if (end.getTime() - start.getTime() > 7 * 86400000) throw new Error("IndiaMART allows at most 7 days per request.");
  const url = new URL("https://mapi.indiamart.com/wservce/crm/crmListing/v2/");
  url.searchParams.set("glusr_crm_key", key);
  url.searchParams.set("start_time", imTime(start));
  url.searchParams.set("end_time", imTime(end));
  const res = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000) });
  const data = (await res.json().catch(() => null)) as { CODE?: number; STATUS?: string; MESSAGE?: string; RESPONSE?: IndiamartLead[] } | null;
  if (!data) throw new Error(`IndiaMART answered ${res.status}.`);
  // 204 = no leads in the window, and also "Leads before <when the key was made> will be available after 24 hours from the CRM key generation time"
  if (data.CODE === 204 && /will be available after/i.test(data.MESSAGE ?? "")) return null;
  if (data.CODE === 204 || (data.CODE === 200 && !data.RESPONSE?.length)) return [];
  if (data.CODE !== 200) throw new Error(`IndiaMART: ${data.MESSAGE || data.STATUS || `code ${data.CODE}`}`);
  return data.RESPONSE ?? [];
}
