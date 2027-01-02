"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, gbpReviews, type ExtraProvider } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getLink, removeLink, saveLink, updateLinkConfig } from "@/lib/client-integrations";
import { normalizeSuiteUrl, testSuite } from "@/lib/integrations/dbs-suite";
import { suiteSecrets, syncSuiteLeads } from "@/lib/crm-sync";
import { pullIndiamart } from "@/lib/indiamart";
import { indiamartLeads } from "@/lib/integrations/indiamart";
import { syncGbp, draftReviewReply, postReviewReply } from "@/lib/gbp";
import { gbpListLocations } from "@/lib/integrations/google-business";
import { MAX_LOCATIONS, configOf, pickPlaces, placeLabels, placesOf, withMain } from "@/lib/gbp-locations-rules";
import { syncMerchant } from "@/lib/merchant";
import { merchantListAccounts, merchantCheckAccess, merchantRegister } from "@/lib/integrations/google-merchant";
import { parseMerchantId, registerProblem } from "@/lib/merchant-registration-rules";
import { assertPublicUrl } from "@/lib/safe-fetch";
import { linkedinOrganizations } from "@/lib/integrations/linkedin";
import { syncLinkedin } from "@/lib/linkedin";
import { applyAutoLinks } from "@/lib/client-auto-link";
import { parsePick } from "@/lib/client-match-rules";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const err = (e: unknown) => (e instanceof Error ? e.message.slice(0, 300) : "Failed");
type Msg = { ok?: string; error?: string };
function done(fd: FormData, fallback: string, msg: Msg, hash = "lead-sources"): never {
  const target = f(fd, "returnTo") || fallback;
  const u = new URL(target.startsWith("/") ? target : fallback, "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error"); u.searchParams.delete("change");
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error.slice(0, 300));
  revalidatePath("/", "layout");
  redirect(`${u.pathname}${u.search}#${hash}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
const edit = (id: string) => `/clients/${id}/edit`;

// ── DBS Business Suite ────────────────────────────────────────────────────────
export async function saveSuiteLink(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const url = normalizeSuiteUrl(f(fd, "url"));
    const old = await getLink(c.id, "dbs_suite");
    const prev = old ? suiteSecrets(old) : { token: null, inboundKey: null };
    const token = f(fd, "token") || (old?.config.url === url ? prev.token : null);
    const inboundKey = f(fd, "inboundKey") || (old?.config.url === url ? prev.inboundKey : null);
    if (!token) throw new Error("Paste the Marketing Hub key from that client's Business Suite (CRM → Settings → Website & tracking → Marketing Hub → Create key).");
    if (!/^dbs_(mh|pat)_/.test(token)) throw new Error("That isn't a Marketing Hub key (it starts with dbs_mh_).");
    const t = await testSuite(url, token);
    if (inboundKey) {
      const check = new URL("/api/leads/inbound", url); await assertPublicUrl(check);
      const r = await fetch(check, { headers: { "X-CRM-Key": inboundKey }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error("The inbound key was refused. Copy it from that Business Suite: CRM → Settings → Website & tracking.");
    }
    await saveLink(c.id, "dbs_suite", { url, ...(f(fd, "label") ? { label: f(fd, "label") } : {}) }, JSON.stringify({ token, inboundKey }));
    const synced = await syncSuiteLeads(c).catch((e) => `first sync failed: ${err(e)}`);
    msg = { ok: `Business Suite connected (${t.stages} pipeline stages). ${synced ?? ""}` };
  } catch (e) { msg = { error: `Not saved. ${err(e)}` }; }
  done(fd, edit(id), msg);
}

// ── IndiaMART ────────────────────────────────────────────────────────────────
export async function saveIndiamartLink(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const old = await getLink(c.id, "indiamart");
    const key = f(fd, "key");
    const config: Record<string, string> = { ...(old?.config ?? {}), forward: fd.get("forward") === "on" ? "1" : "0" };
    if (key) {
      if (key.length < 16 || key.length > 200) throw new Error("That doesn't look like an IndiaMART CRM key.");
      // One small test call (also counts towards IndiaMART's 5-minute limit)
      await indiamartLeads(key, new Date(Date.now() - 3600_000), new Date());
      config.lastCall = new Date().toISOString();
      delete config.pulledTo;
    } else if (!old) throw new Error("Paste the IndiaMART CRM key.");
    await saveLink(c.id, "indiamart", config, key || null);
    msg = { ok: key ? "IndiaMART connected. Enquiries from the last 7 days arrive within 15 minutes, then new ones every 15 minutes." : "IndiaMART settings saved." };
  } catch (e) { msg = { error: `Not saved. ${err(e)}` }; }
  done(fd, edit(id), msg);
}

export async function pullIndiamartNow(fd: FormData) {
  await requirePermission("sync_data");
  let msg: Msg, id = f(fd, "clientId");
  try { const c = await client(fd); id = c.id; msg = { ok: (await pullIndiamart(c, true)) ?? "IndiaMART is not connected." }; }
  catch (e) { msg = { error: err(e) }; }
  done(fd, edit(id), msg);
}

// ── Google Business Profile & Merchant Center (agency Google sign-in) ────────
export async function saveGbpLink(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const ticked = new Set(fd.getAll("location").map(String).filter(Boolean));
    if (!ticked.size) throw new Error("Tick at least one location. To stop using the profile, click Unlink instead.");
    if (ticked.size > MAX_LOCATIONS) throw new Error(`Tick up to ${MAX_LOCATIONS} locations.`);
    const picked = (await gbpListLocations()).filter((l) => ticked.has(l.name));
    if (picked.length !== ticked.size) throw new Error("A ticked location is no longer in your Google account. Reload the page and pick again.");
    const places = pickPlaces(placesOf((await getLink(c.id, "gbp"))?.config), picked.map((l) => ({ location: l.name, title: l.title, address: l.address, ...(l.mapsUri ? { mapsUri: l.mapsUri } : {}), ...(l.placeId ? { placeId: l.placeId } : {}), ...(l.newReviewUri ? { newReviewUri: l.newReviewUri } : {}) })));
    await saveLink(c.id, "gbp", configOf(places));
    const synced = await syncGbp(c).catch((e) => `first sync failed: ${err(e)}`);
    msg = { ok: `Google Business Profile linked: ${places[0].title}${places.length > 1 ? ` and ${places.length - 1} more` : ""}. ${synced ?? ""}` };
  } catch (e) { msg = { error: `Not saved. ${err(e)}` }; }
  done(fd, edit(id), msg);
}

/** The main location: its review link is the one shown first. */
export async function setMainGbpLocation(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const config = await updateLinkConfig(c.id, "gbp", (now) => configOf(withMain(placesOf(now), f(fd, "location"))));
    if (!config) throw new Error("Google Business Profile isn't linked.");
    msg = { ok: `Main location: ${placeLabels(placesOf(config)).get(config.location) ?? config.title}.` };
  } catch (e) { msg = { error: err(e) }; }
  done(fd, edit(id), msg);
}

export async function saveMerchantLink(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const accountId = f(fd, "accountId");
    if (!/^\d{4,20}$/.test(accountId)) throw new Error("Pick a Merchant Center account.");
    const acc = (await merchantListAccounts().catch(() => [])).find((a) => a.id === accountId);
    await merchantCheckAccess(accountId); // registers the project the first time
    // The same account again keeps its name when Google's list could not be read
    const was = (await getLink(c.id, "merchant"))?.config, name = acc?.name ?? (was?.accountId === accountId ? was.name : accountId);
    await saveLink(c.id, "merchant", { accountId, name });
    const synced = await syncMerchant(c).catch((e) => `first sync failed: ${err(e)}`);
    msg = { ok: `Merchant Center linked: ${name}. ${synced ?? ""}` };
  } catch (e) { msg = { error: `Not saved. ${err(e)}` }; }
  done(fd, edit(id), msg);
}

/**
 * One-time Merchant Center developer registration of the Hub's Google Cloud project (Google's registerGcp).
 * Run by a person from the client's setup; Google adds the developer email to that account as an API developer contact.
 */
export async function registerMerchantCenter(fd: FormData) {
  await requirePermission("manage_clients");
  const cid = z.uuid().safeParse(f(fd, "clientId"));
  const back = cid.success ? edit(cid.data) : "/clients";
  let msg: Msg;
  try {
    const accountId = parseMerchantId(f(fd, "accountId"));
    if (!accountId) throw new Error("Enter the Merchant Center account ID: the number after a= in the Merchant Center address, or at the top of Merchant Center next to the account name.");
    const email = z.email().safeParse(f(fd, "developerEmail"));
    if (!email.success) throw new Error("Enter the email of an Admin on that Merchant Center account.");
    try { await merchantRegister(accountId, email.data.toLowerCase()); } catch (e) { throw new Error(registerProblem(err(e))); }
    msg = { ok: `The Hub is registered with Merchant Center account ${accountId}. Google may take a few minutes to apply it; then pick the client's account below.` };
  } catch (e) { msg = { error: `Not registered. ${err(e)}` }; }
  done(fd, back, msg);
}

export async function saveLinkedinLink(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const org = (await linkedinOrganizations()).find((o) => o.id === f(fd, "orgId"));
    if (!org) throw new Error("Pick a page from the list.");
    await saveLink(c.id, "linkedin", { orgId: org.id, name: org.name, ...(org.vanity ? { vanity: org.vanity } : {}) });
    const synced = await syncLinkedin(c).catch((e) => `first sync failed: ${err(e)}`);
    msg = { ok: `LinkedIn page linked: ${org.name}. ${synced ?? ""}` };
  } catch (e) { msg = { error: `Not saved. ${err(e)}` }; }
  done(fd, edit(id), msg);
}

// ── Auto-link accounts (only what a person ticked) ───────────────────────────
export async function confirmAutoLinks(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const picks = fd.getAll("pick").map((v) => parsePick(String(v))).filter((p) => p !== null);
    if (!picks.length) throw new Error("Nothing ticked, so nothing was linked.");
    const { linked, skipped } = await applyAutoLinks(c, picks);
    msg = linked.length
      ? { ok: `Linked ${linked.length}: ${linked.join("; ")}.${skipped.length ? ` Not linked (no longer a match or already set): ${skipped.join(", ")}.` : ""} Data arrives with the next sync, or click Sync now.` }
      : { error: `Nothing linked. ${skipped.join(", ")} no longer matched or were already set. Run Find matches again.` };
  } catch (e) { msg = { error: err(e) }; }
  done(fd, edit(id), msg, "auto-link");
}

// ── Shared ───────────────────────────────────────────────────────────────────
const PROVIDERS: ExtraProvider[] = ["dbs_suite", "indiamart", "gbp", "merchant", "linkedin"];
const LABEL: Record<ExtraProvider, string> = { dbs_suite: "Business Suite", indiamart: "IndiaMART", gbp: "Google Business Profile", merchant: "Merchant Center", linkedin: "LinkedIn page" };

export async function removeClientLink(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await client(fd);
  const p = z.enum(PROVIDERS as [ExtraProvider, ...ExtraProvider[]]).parse(f(fd, "provider"));
  await removeLink(c.id, p);
  done(fd, edit(c.id), { ok: `${LABEL[p]} disconnected. Data already pulled stays until you delete the client.` });
}

export async function syncClientLink(fd: FormData) {
  await requirePermission("sync_data");
  let msg: Msg, id = f(fd, "clientId");
  try {
    const c = await client(fd); id = c.id;
    const p = z.enum(["dbs_suite", "gbp", "merchant", "linkedin"]).parse(f(fd, "provider"));
    const r = p === "dbs_suite" ? await syncSuiteLeads(c) : p === "gbp" ? await syncGbp(c) : p === "merchant" ? await syncMerchant(c) : await syncLinkedin(c);
    msg = { ok: `${LABEL[p]}: ${r ?? "not connected"}` };
  } catch (e) { msg = { error: err(e) }; }
  done(fd, edit(id), msg);
}

// ── Review replies (a person writes or approves, then posts) ─────────────────
async function review(fd: FormData) {
  const r = await db.query.gbpReviews.findFirst({ where: eq(gbpReviews.name, f(fd, "review")) });
  if (!r) throw new Error("Review not found. Sync the profile and try again.");
  return r;
}
export async function draftReply(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try {
    const r = await review(fd);
    const c = await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) });
    if (!c) throw new Error("Client not found.");
    await draftReviewReply(c, r);
    msg = { ok: "Reply drafted. Check it, edit if needed, then Post reply." };
  } catch (e) { msg = { error: err(e) }; }
  done(fd, "/local?part=reviews", msg, "gbp-reviews");
}
export async function postReply(fd: FormData) {
  await requirePermission("publish_content");
  let msg: Msg;
  try { await postReviewReply(await review(fd), f(fd, "text")); msg = { ok: "Reply posted on Google." }; }
  catch (e) { msg = { error: err(e) }; }
  done(fd, "/local?part=reviews", msg, "gbp-reviews");
}
export async function saveReplyDraft(fd: FormData) {
  await requirePermission("edit_content");
  let msg: Msg;
  try { const r = await review(fd); await db.update(gbpReviews).set({ draft: f(fd, "text").slice(0, 4000) || null, draftedBy: "person" }).where(eq(gbpReviews.name, r.name)); msg = { ok: "Draft saved." }; }
  catch (e) { msg = { error: err(e) }; }
  done(fd, "/local?part=reviews", msg, "gbp-reviews");
}

// ── Ads key for the client's Business Suite (Ads app) ────────────────────────
export type SuiteAdsKeyState = { key?: string; error?: string };
/** Returned to the form instead of redirecting, so the key is shown once and never lands in an address or a log. */
export async function makeSuiteAdsKey(_: SuiteAdsKeyState, fd: FormData): Promise<SuiteAdsKeyState> {
  await requirePermission("manage_clients");
  const approve = fd.get("approve") === "on";
  if (approve) await requirePermission("publish_content");
  try {
    const { createSuiteAdsKey } = await import("@/lib/suite-ads");
    const key = await createSuiteAdsKey((await client(fd)).id, approve);
    revalidatePath("/", "layout");
    return { key };
  } catch (e) { return { error: `No key made. ${err(e)}` }; }
}
export async function stopSuiteAdsKey(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await client(fd);
  await (await import("@/lib/suite-ads")).removeSuiteAdsKey(c.id);
  done(fd, edit(c.id), { ok: "Ads key removed. The Business Suite can no longer see these ads." });
}
