import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, clients, settings, type Client } from "./db";
import { getSetting, setSetting } from "./settings";
import { parseBusinessProfile, PROFILE_FIELDS, type BusinessProfile } from "./business-profile";
import { websiteTypeSchema } from "./website-type";

/**
 * Client onboarding form: a private link the agency sends to a client. The client fills in their business details,
 * marketing profile and account access; the answers wait on the client's settings page until the agency applies them.
 */
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const linkKey = (clientId: string) => `intake_link:${clientId}`;
const tokenKey = (h: string) => `intake_token:${h}`;
const submissionKey = (clientId: string) => `intake_submission:${clientId}`;

export type IntakeAccess = { gscSiteUrl?: string; ga4PropertyId?: string; googleAdsCustomerId?: string; metaAdAccountId?: string; facebookPageId?: string; instagramAccountId?: string };
export type IntakeValues = {
  name?: string; website?: string; websiteType?: string; industry?: string; contactName?: string; contactEmail?: string;
  brandVoice?: string; goals?: string; profile: BusinessProfile; access: IntakeAccess; accessGiven: string[]; notes?: string;
};
export type IntakeSubmission = { at: string; by?: string; values: IntakeValues };

/** Link state for the agency (the token itself is only shown once, when created). */
export async function intakeLink(clientId: string): Promise<{ url: string | null; createdAt: string } | null> {
  const raw = await getSetting(linkKey(clientId));
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/** Creates (or replaces) the client's private onboarding link. Old links stop working. */
export async function createIntakeLink(clientId: string, appUrl: string) {
  const old = await intakeLink(clientId);
  if (old?.url) await db.delete(settings).where(eq(settings.key, tokenKey(hash(old.url.split("/").pop() ?? ""))));
  const token = randomBytes(24).toString("base64url");
  await setSetting(tokenKey(hash(token)), clientId);
  const url = `${appUrl.replace(/\/+$/, "")}/onboard/${token}`;
  // The link is kept so the agency can copy it again; it only grants access to this one form.
  await setSetting(linkKey(clientId), JSON.stringify({ url, createdAt: new Date().toISOString() }));
  return url;
}

export async function disableIntakeLink(clientId: string) {
  const old = await intakeLink(clientId);
  if (old?.url) await db.delete(settings).where(eq(settings.key, tokenKey(hash(old.url.split("/").pop() ?? ""))));
  await db.delete(settings).where(eq(settings.key, linkKey(clientId)));
}

export async function clientForToken(token: string): Promise<Client | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const id = await getSetting(tokenKey(hash(token)));
  if (!id) return null;
  return (await db.query.clients.findFirst({ where: eq(clients.id, id) })) ?? null;
}

const clip = (v: FormDataEntryValue | null, n: number) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, n) || undefined;
const ACCESS = ["gscSiteUrl", "ga4PropertyId", "googleAdsCustomerId", "metaAdAccountId", "facebookPageId", "instagramAccountId"] as const;
export const ACCESS_ITEMS = ["search_console", "analytics", "google_ads", "meta_business", "website_admin"] as const;

export function parseIntake(fd: FormData): IntakeValues {
  const web = clip(fd.get("website"), 300);
  let website: string | undefined;
  if (web) { try { const u = new URL(/^https?:\/\//.test(web) ? web : `https://${web}`); website = u.toString().replace(/\/$/, ""); } catch { throw new Error("Please enter a valid website address, such as https://yourbrand.com."); } }
  const email = clip(fd.get("contactEmail"), 300);
  if (email && !email.split(/[,\s]+/).filter(Boolean).every((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) throw new Error("Please check the email address.");
  const type = websiteTypeSchema.safeParse(clip(fd.get("websiteType"), 40));
  const access: IntakeAccess = {};
  for (const k of ACCESS) { const v = clip(fd.get(k), 200); if (v) access[k] = v; }
  return {
    name: clip(fd.get("name"), 200), website, websiteType: type.success ? type.data : undefined, industry: clip(fd.get("industry"), 200),
    contactName: clip(fd.get("contactName"), 200), contactEmail: email, brandVoice: clip(fd.get("brandVoice"), 1200), goals: clip(fd.get("goals"), 1200),
    profile: parseBusinessProfile((n) => fd.get(n)), access,
    accessGiven: fd.getAll("accessGiven").map(String).filter((x) => (ACCESS_ITEMS as readonly string[]).includes(x)),
    notes: clip(fd.get("notes"), 2000),
  };
}

export async function saveIntake(clientId: string, values: IntakeValues) {
  const filled = Object.keys(values.profile).length + ["name", "website", "industry", "brandVoice", "goals"].filter((k) => values[k as keyof IntakeValues]).length;
  if (filled < 2) throw new Error("Please fill in at least your business details and what you sell.");
  await setSetting(submissionKey(clientId), JSON.stringify({ at: new Date().toISOString(), by: values.contactName, values } satisfies IntakeSubmission));
}

export async function intakeSubmission(clientId: string): Promise<IntakeSubmission | null> {
  const raw = await getSetting(submissionKey(clientId));
  if (!raw) return null;
  try { return JSON.parse(raw) as IntakeSubmission; } catch { return null; }
}

/** The answers as client-record changes. Only filled answers are used; empty answers never clear anything. */
export function intakeChanges(c: Client, v: IntakeValues) {
  const rows: { key: string; label: string; now: string; next: string }[] = [];
  const add = (key: string, label: string, now: string | null | undefined, next: string | undefined) => { if (next && next.trim() !== (now ?? "").trim()) rows.push({ key, label, now: now ?? "", next }); };
  add("name", "Brand name", c.name, v.name);
  add("website", "Website", c.website, v.website);
  add("websiteType", "Website platform", c.websiteType, v.websiteType);
  add("industry", "Industry", c.industry, v.industry);
  add("contactName", "Contact name", c.contactName, v.contactName);
  add("reportEmails", "Report recipients", c.reportEmails, v.contactEmail);
  add("brandVoice", "Brand voice", c.brandVoice, v.brandVoice);
  add("goals", "Marketing goals", c.goals, v.goals);
  for (const f of PROFILE_FIELDS) add(`profile_${f.key}`, f.label, c.businessProfile?.[f.key], v.profile[f.key]);
  const ids: [keyof IntakeAccess, string][] = [["gscSiteUrl", "Search Console property"], ["ga4PropertyId", "GA4 property ID"], ["googleAdsCustomerId", "Google Ads customer ID"], ["metaAdAccountId", "Meta ad account ID"], ["facebookPageId", "Facebook Page ID"], ["instagramAccountId", "Instagram account ID"]];
  for (const [k, label] of ids) add(k, label, c[k] as string | null, v.access[k]);
  return rows;
}

/** Applies the chosen answers to the client record and clears the submission. */
export async function applyIntake(c: Client, keys: string[]) {
  const sub = await intakeSubmission(c.id);
  if (!sub) throw new Error("There is no submitted onboarding form for this client.");
  const rows = intakeChanges(c, sub.values).filter((r) => keys.includes(r.key));
  const set: Partial<typeof clients.$inferInsert> = {};
  const profile: BusinessProfile = { ...(c.businessProfile ?? {}) };
  for (const r of rows) {
    if (r.key.startsWith("profile_")) (profile as Record<string, string>)[r.key.slice(8)] = r.next;
    else if (r.key === "websiteType") set.websiteType = websiteTypeSchema.parse(r.next);
    else if (r.key === "ga4PropertyId") set.ga4PropertyId = r.next.replace(/^properties\//, "");
    else if (r.key === "metaAdAccountId") set.metaAdAccountId = r.next.replace(/^act_/, "");
    else if (r.key === "googleAdsCustomerId") set.googleAdsCustomerId = r.next.replace(/-/g, "");
    else (set as Record<string, string>)[r.key] = r.next;
  }
  set.businessProfile = profile;
  set.updatedAt = new Date();
  await db.update(clients).set(set).where(eq(clients.id, c.id));
  await db.delete(settings).where(eq(settings.key, submissionKey(c.id)));
  return rows.length;
}

export async function dismissIntake(clientId: string) {
  await db.delete(settings).where(eq(settings.key, submissionKey(clientId)));
}
