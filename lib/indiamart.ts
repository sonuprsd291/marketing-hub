import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, crmLeads, type Client, type ClientIntegration } from "./db";
import { allLinks, changeLink, getLink, saveLink, secretOf, updateLinkConfig } from "./client-integrations";
import { indiamartLeads, fromImTime, QUERY_TYPE, type IndiamartLead } from "./integrations/indiamart";
import { FIRST_PULL_DAYS, asked, formSettings, isForSuite, missedDays, nextPull, pulled, type KeyForm } from "./indiamart-rules";
import { prettyDate } from "./dates";
import { suiteSecrets } from "./crm-sync";
import { assertPublicUrl } from "./safe-fetch";
import { isRecent, noteNew } from "./notify-settings";

/*
 * IndiaMART enquiries. Each one is counted in Leads & sales (channel “IndiaMART”, no personal data kept here).
 * When the client's DBS Business Suite is connected with its inbound key, the full enquiry (name, phone, message)
 * is sent there as a new lead, so the sales team works it in the CRM.
 */

const MIN_GAP_MS = 10 * 60_000; // IndiaMART blocks keys called more than once every 5 minutes

/** The Business Suite that enquiries are sent on to, or null when they only count here. */
async function suiteInbox(clientId: string, config: Record<string, string>) {
  const suite = config.forward === "0" ? null : await getLink(clientId, "dbs_suite"), key = suite && suiteSecrets(suite).inboundKey;
  return suite?.config.url && key ? { url: suite.config.url, key } : null;
}

/**
 * Saves the form (formSettings) and returns what to tell the person. A new key is tried first, and `account` says whose it is.
 * The new settings are made from what is saved by then, because a pull can be running meanwhile.
 */
export async function saveIndiamart(clientId: string, key: string, account: string, send: boolean): Promise<string> {
  const form: KeyForm = { newKey: !!key, account: account === "same" || account === "other" ? account : null, forward: send }, next = (was?: Record<string, string>) => formSettings(was, form, new Date());
  if (!key) {
    if (!(await updateLinkConfig(clientId, "indiamart", next))) throw new Error("Paste the IndiaMART CRM key.");
    return "IndiaMART settings saved.";
  }
  if (key.length < 16 || key.length > 200) throw new Error("That doesn't look like an IndiaMART CRM key.");
  if (!form.account && (await getLink(clientId, "indiamart"))) throw new Error("Say whether the new key is for the same IndiaMART account.");
  // One small test call (also counts towards IndiaMART's 5-minute limit)
  await indiamartLeads(key, new Date(Date.now() - 3600_000), new Date());
  const saved = await saveLink(clientId, "indiamart", next, key);
  if (saved.accountAt === saved.keyAt) return `${form.account === "other" ? "IndiaMART now reads the other account. Enquiries already stored stay." : "IndiaMART connected."} New enquiries arrive every 15 minutes. Those from the last ${FIRST_PULL_DAYS} days follow within a day or so.`;
  const from = missedDays(saved, new Date())?.from ?? saved.gapFrom, notSent = !isForSuite(saved, new Date(from)) && (await suiteInbox(clientId, saved));
  return `New key saved. New enquiries arrive every 15 minutes. Those missed since ${prettyDate(from)} follow from tomorrow on, a week at a time, and their days count as not read until then.${notSent ? ` Only the last ${FIRST_PULL_DAYS} days of them go to the Business Suite.` : ""}`;
}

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

/** Stores one enquiry and sends it on, once. Returns false when it was stored already. */
async function take(clientId: string, l: IndiamartLead, cameIn: Date, send: (() => Promise<void>) | null): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Kept only when sending works, so it is tried again otherwise. Another pull with the same enquiry waits here for this one, and then finds it stored.
    const [stored] = await tx.insert(crmLeads).values({
      clientId, origin: "indiamart", externalId: String(l.UNIQUE_QUERY_ID), createdAt: cameIn, channel: "indiamart", source: "indiamart",
      stageName: null, stageType: "open", value: 0, invoiced: 0, paid: 0,
      campaign: l.QUERY_MCAT_NAME?.slice(0, 200) || null, formName: QUERY_TYPE[l.QUERY_TYPE ?? ""] ?? l.QUERY_TYPE ?? null,
      product: l.QUERY_PRODUCT_NAME?.slice(0, 200) || null, city: l.SENDER_CITY?.slice(0, 80) || null, forwarded: !!send,
    }).onConflictDoNothing().returning({ id: crmLeads.externalId });
    if (!stored) return false;
    await send?.();
    return true;
  });
}

/**
 * Asks IndiaMART for one client's next enquiries: new ones, or those from days that were missed before the key was saved (nextPull).
 * `force`: the button. It only asks for new ones, and doesn't wait for the 10-minute gap (IndiaMART's 5 minutes still count).
 */
export async function pullIndiamart(c: Client, force = false): Promise<string | null> {
  const link = await getLink(c.id, "indiamart");
  const key = link ? secretOf(link) : null;
  if (!link || !key) return null;
  const now = new Date(), last = link.config.lastCall ? Date.parse(link.config.lastCall) : 0, soon = force ? "Asked IndiaMART less than 5 minutes ago — try again shortly." : null;
  if (+now - last < (force ? 5 * 60_000 + 5000 : MIN_GAP_MS)) return soon;

  const same = (row: ClientIntegration) => row.secret === link.secret, pull = nextPull(link.config, now, force);
  // The job and the button can start together, and a new key can be saved at any moment. Only the pull that still finds the link as it was goes on.
  const mine = await changeLink(c.id, "indiamart", (row) => (same(row) && row.config.lastCall === link.config.lastCall ? { config: asked(row.config, pull, now) } : null));
  if (!mine) return soon;
  try {
    const leads = await indiamartLeads(key, pull.from, pull.to);
    if (!leads && pull.missed) return null; // still held back: asked for again later
    if (!leads) throw new Error("IndiaMART doesn't give these enquiries yet. That can take 24 hours after a key is made. The Hub keeps asking.");
    const known = leads.length ? new Set((await db.select({ id: crmLeads.externalId }).from(crmLeads)
      .where(and(eq(crmLeads.clientId, c.id), eq(crmLeads.origin, "indiamart"), inArray(crmLeads.externalId, leads.map((l) => String(l.UNIQUE_QUERY_ID)))))).map((r) => r.id)) : new Set<string>();
    const fresh = leads.filter((l) => l.UNIQUE_QUERY_ID && !known.has(String(l.UNIQUE_QUERY_ID)));

    const suite = await suiteInbox(c.id, mine.config);
    let stored = 0, sent = 0, recent = 0;
    const errors: string[] = [];
    for (const l of fresh) {
      const cameIn = fromImTime(l.QUERY_TIME), send = suite && isForSuite(mine.config, cameIn) ? () => forward(suite.url, suite.key, l) : null;
      try { if (!(await take(c.id, l, cameIn, send))) continue; } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); continue; }
      stored++;
      if (send) sent++;
      if (isRecent(cameIn)) recent++;
    }
    await noteNew(c.id, "lead", recent);
    // Only move on when every enquiry reached the CRM; failed ones are retried next time.
    if (errors.length) throw new Error(`${errors.length} enquir${errors.length === 1 ? "y" : "ies"} not ${suite ? "sent to the Business Suite" : "stored"}: ${errors[0]}`);
    await changeLink(c.id, "indiamart", (row) => (same(row) ? { config: pulled(row.config, pull), lastSyncAt: new Date(), lastError: null } : null));
    return `${stored} ${pull.missed ? "missed" : "new"} enquir${stored === 1 ? "y" : "ies"}${suite ? `, ${sent} sent to the Business Suite` : ""}`;
  } catch (e) {
    await changeLink(c.id, "indiamart", (row) => (same(row) ? { lastError: (e instanceof Error ? e.message : String(e)).slice(0, 500) } : null));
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
