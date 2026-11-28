import "server-only";
import { db, clients } from "./db";
import { eq } from "drizzle-orm";
import { getSetting, setSetting } from "./settings";
import { metaToken } from "./integrations/meta";
import { googleAccessToken } from "./integrations/google";
import { getGoogleConfig } from "./google-config";

export type WriteCheck = { platform: "meta" | "google_ads"; account: string; canWrite: boolean; detail: string };
export type WriteReport = { at: string; clients: { id: string; name: string; checks: WriteCheck[] }[] };
const KEY = "ads_write_check";

const graph = () => `https://graph.facebook.com/${process.env.META_API_VERSION || "v26.0"}`;
const ADS_VERSION = () => process.env.GOOGLE_ADS_API_VERSION || "v26";

/** Meta: needs the ads_management permission on the token AND an Advertise/Manage task on the ad account. Read-only calls only. */
async function metaCheck(accountId: string): Promise<WriteCheck> {
  const id = accountId.startsWith("act_") ? accountId : `act_${accountId}`;
  try {
    const token = await metaToken();
    const get = async (path: string, fields: Record<string, string> = {}) => {
      const r = await fetch(`${graph()}/${path}?${new URLSearchParams({ ...fields, access_token: token })}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`);
      return j;
    };
    const perms = await get("me/permissions").then((j) => (j.data ?? []) as { permission: string; status: string }[]).catch(() => null);
    const acct = await get(id, { fields: "name,account_status,user_tasks" }) as { name?: string; user_tasks?: string[]; account_status?: number };
    const tasks = acct.user_tasks ?? [];
    const hasPerm = perms ? perms.some((p) => p.permission === "ads_management" && p.status === "granted") : null;
    const hasTask = tasks.includes("ADVERTISE") || tasks.includes("MANAGE");
    const canWrite = hasTask && hasPerm !== false;
    const permText = hasPerm === null ? "token permissions not listed (system user token)" : hasPerm ? "ads_management granted" : "ads_management NOT granted (token is read-only)";
    return { platform: "meta", account: `${acct.name ?? id} (${id})`, canWrite, detail: `${permText} · account role: ${tasks.length ? tasks.join(", ") : "none"}${acct.account_status && acct.account_status !== 1 ? ` · account status ${acct.account_status} (not active)` : ""}` };
  } catch (e) {
    return { platform: "meta", account: id, canWrite: false, detail: e instanceof Error ? e.message.slice(0, 200) : "Check failed" };
  }
}

/**
 * Google Ads: a validate-only request to create a campaign budget. Google checks every permission and returns
 * errors only; nothing is created or changed in the account.
 */
async function googleCheck(customerId: string): Promise<WriteCheck> {
  const cid = customerId.replace(/-/g, "");
  try {
    const config = await getGoogleConfig();
    const headers: Record<string, string> = { Authorization: `Bearer ${await googleAccessToken()}`, "Content-Type": "application/json" };
    if (config.loginCustomerId) headers["login-customer-id"] = config.loginCustomerId.replace(/-/g, "");
    const r = await fetch(`https://googleads.googleapis.com/${ADS_VERSION()}/customers/${cid}/campaignBudgets:mutate`, {
      method: "POST", headers, cache: "no-store",
      body: JSON.stringify({ validateOnly: true, operations: [{ create: { name: `DBS write-access check ${Date.now()}`, amountMicros: "1000000", deliveryMethod: "STANDARD", explicitlyShared: true } }] }),
    });
    if (r.ok) return { platform: "google_ads", account: customerId, canWrite: true, detail: "Validate-only test passed: this login can make changes (nothing was created)" };
    const j = await r.json().catch(() => ({}));
    const codes = JSON.stringify(j?.error?.details ?? []).match(/"(\w+Error)":\s*"(\w+)"/g)?.map((x) => x.replace(/"/g, "").replace(/:\s*/, ": ")) ?? [];
    return { platform: "google_ads", account: customerId, canWrite: false, detail: `${codes.join(", ") || j?.error?.message || `HTTP ${r.status}`}`.slice(0, 220) };
  } catch (e) {
    return { platform: "google_ads", account: customerId, canWrite: false, detail: e instanceof Error ? e.message.slice(0, 200) : "Check failed" };
  }
}

/** Checks every active client's ad accounts. Changes nothing in any ad account. */
export async function checkAdsWriteAccess(): Promise<WriteReport> {
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const out: WriteReport["clients"] = [];
  for (const c of list) {
    const checks: WriteCheck[] = [];
    if (c.metaAdAccountId) checks.push(await metaCheck(c.metaAdAccountId));
    if (c.googleAdsCustomerId) checks.push(await googleCheck(c.googleAdsCustomerId));
    if (checks.length) out.push({ id: c.id, name: c.name, checks });
  }
  const report = { at: new Date().toISOString(), clients: out };
  await setSetting(KEY, JSON.stringify(report));
  return report;
}

export async function lastWriteCheck(): Promise<WriteReport | null> {
  try { return JSON.parse((await getSetting(KEY)) ?? "null"); } catch { return null; }
}
