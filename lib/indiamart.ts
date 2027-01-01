import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, crmLeads, type Client } from "./db";
import { allLinks, getLink, markLinkSync, saveLink, secretOf } from "./client-integrations";
import { indiamartLeads, fromImTime, QUERY_TYPE, type IndiamartLead } from "./integrations/indiamart";
import { suiteSecrets } from "./crm-sync";
import { assertPublicUrl } from "./safe-fetch";
import { isRecent, noteNew } from "./notify-settings";

/*
 * IndiaMART enquiries. Each one is counted in Leads & sales (channel “IndiaMART”, no personal data kept here).
 * When the client's DBS Business Suite is connected with its inbound key, the full enquiry (name, phone, message)
 * is sent there as a new lead, so the sales team works it in the CRM.
 */

const MIN_GAP_MS = 10 * 60_000; // IndiaMART blocks keys called more than once every 5 minutes
export const FIRST_PULL_DAYS = 7;

/** Sends one enquiry to the Business Suite's inbound lead API. */
async function forward(base: string, inboundKey: string, l: IndiamartLead) {
  const url = new URL("/api/leads/inbound", base);
  await assertPublicUrl(url);
  const type = QUERY_TYPE[l.QUERY_TYPE ?? ""] ?? "Enquiry";
  const body = {
    name: l.SENDER_NAME || l.SENDER_COMPANY || "IndiaMART enquiry", phone: l.SENDER_MOBILE, email: l.SENDER_EMAIL, company: l.SENDER_COMPANY,
    address: l.SENDER_ADDRESS, city: l.SENDER_CITY, state: l.SENDER_STATE, zip: l.SENDER_PINCODE, country: l.SENDER_COUNTRY_ISO,
    message: [l.SUBJECT, l.QUERY_PRODUCT_NAME && `Product: ${l.QUERY_PRODUCT_NAME}`, l.QUERY_MESSAGE, l.CALL_DURATION && `Call: ${l.CALL_DURATION}s`].filter(Boolean).join("\n").slice(0, 4000),
    utm_source: "indiamart", utm_medium: "marketplace", utm_campaign: l.QUERY_MCAT_NAME || l.QUERY_PRODUCT_NAME || "IndiaMART",
    form_name: `IndiaMART · ${type}`, indiamart_query_id: l.UNIQUE_QUERY_ID,
  };
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-CRM-Key": inboundKey }, body: JSON.stringify(body), redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Business Suite refused the lead (${res.status}): ${(await res.text()).slice(0, 160)}`);
}

/** Pulls new enquiries for one client. `force` ignores the 10-minute gap (the button still respects IndiaMART's 5 minutes). */
export async function pullIndiamart(c: Client, force = false): Promise<string | null> {
  const link = await getLink(c.id, "indiamart");
  const key = link ? secretOf(link) : null;
  if (!link || !key) return null;
  const last = link.config.lastCall ? Date.parse(link.config.lastCall) : 0;
  if (Date.now() - last < (force ? 5 * 60_000 + 5000 : MIN_GAP_MS)) return force ? "Asked IndiaMART less than 5 minutes ago — try again shortly." : null;

  const from = link.config.pulledTo ? new Date(link.config.pulledTo) : new Date(Date.now() - FIRST_PULL_DAYS * 86400000);
  const to = new Date(Math.min(Date.now(), from.getTime() + 7 * 86400000 - 60_000));
  const config = { ...link.config, lastCall: new Date().toISOString() };
  await saveLink(c.id, "indiamart", config);
  try {
    const leads = await indiamartLeads(key, from, to);
    const known = leads.length ? new Set((await db.select({ id: crmLeads.externalId }).from(crmLeads)
      .where(and(eq(crmLeads.clientId, c.id), eq(crmLeads.origin, "indiamart"), inArray(crmLeads.externalId, leads.map((l) => String(l.UNIQUE_QUERY_ID)))))).map((r) => r.id)) : new Set<string>();
    const fresh = leads.filter((l) => l.UNIQUE_QUERY_ID && !known.has(String(l.UNIQUE_QUERY_ID)));

    const suite = await getLink(c.id, "dbs_suite");
    const inbound = suite && link.config.forward !== "0" ? suiteSecrets(suite).inboundKey : null;
    let sent = 0, added = 0;
    const errors: string[] = [];
    for (const l of fresh) {
      let forwarded = false;
      if (inbound && suite?.config.url) {
        try { await forward(suite.config.url, inbound, l); forwarded = true; sent++; } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); continue; } // not recorded, so it is sent again next time
      }
      await db.insert(crmLeads).values({
        clientId: c.id, origin: "indiamart", externalId: String(l.UNIQUE_QUERY_ID), createdAt: fromImTime(l.QUERY_TIME), channel: "indiamart", source: "indiamart",
        stageName: null, stageType: "open", value: 0, invoiced: 0, paid: 0,
        campaign: l.QUERY_MCAT_NAME?.slice(0, 200) || null, formName: QUERY_TYPE[l.QUERY_TYPE ?? ""] ?? l.QUERY_TYPE ?? null,
        product: l.QUERY_PRODUCT_NAME?.slice(0, 200) || null, city: l.SENDER_CITY?.slice(0, 80) || null, forwarded,
      }).onConflictDoNothing();
      if (isRecent(fromImTime(l.QUERY_TIME))) added++;
    }
    await noteNew(c.id, "lead", added);
    // Only move the window forward when every enquiry reached the CRM; failed ones are retried next time.
    await saveLink(c.id, "indiamart", { ...config, pulledTo: errors.length ? from.toISOString() : to.toISOString() });
    await markLinkSync(c.id, "indiamart", errors.length ? errors[0] : null);
    if (errors.length) throw new Error(`${errors.length} enquir${errors.length === 1 ? "y" : "ies"} not sent to the Business Suite: ${errors[0]}`);
    return `${fresh.length} new enquir${fresh.length === 1 ? "y" : "ies"}${inbound ? `, ${sent} sent to the Business Suite` : ""}`;
  } catch (e) {
    await markLinkSync(c.id, "indiamart", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

/** Every 15 minutes: pull each connected client (at most once per 10 minutes each). */
export async function pullAllIndiamart() {
  const links = await allLinks("indiamart");
  const out: string[] = [];
  for (const l of links) {
    const c = await db.query.clients.findFirst({ where: and(eq(clients.id, l.clientId), eq(clients.active, true)) });
    if (!c) continue;
    try { const m = await pullIndiamart(c); if (m) out.push(`${c.name}: ${m}`); } catch (e) { out.push(`${c.name}: ${e instanceof Error ? e.message : e}`); }
  }
  return out;
}
