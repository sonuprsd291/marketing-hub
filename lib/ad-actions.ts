import "server-only";
import { and, eq, gte, inArray } from "drizzle-orm";
import { totalsFor } from "./metrics";
import { daysAgo } from "./dates";
import { db, clients, adChanges, type AdChange, type AdAction, type Client } from "./db";
import { getSetting, setSetting } from "./settings";
import { metaGet, metaPost, actId } from "./integrations/meta";
import { googleAdsMutate, googleAdsSearch } from "./integrations/google";
import { parseLimits, clampBudget, changeSize, weeklyCap, type PaidLimits } from "./paid-limits";
import { localDay, monday } from "./editorial-policy";
import { applyShoppingTitles, undoShoppingTitles } from "./merchant-titles";

/*
 * Changes in Meta / Google Ads. Each one is a row in ad_changes: drafted (usually by the weekly paid autopilot),
 * approved by a person (or automatically when the client's limits allow it), applied, and undoable.
 * Before every apply the live account is re-read and the client's limits are checked again.
 */

const limitsKey = (id: string) => `paid_limits:${id}`;
export const getPaidLimits = async (clientId: string) => parseLimits(await getSetting(limitsKey(clientId)));
export const savePaidLimits = (clientId: string, l: PaidLimits) => setSetting(limitsKey(clientId), JSON.stringify(l));

const OPEN: AdChange["status"][] = ["draft", "approved"];
async function load(id: string) {
  const ch = await db.query.adChanges.findFirst({ where: eq(adChanges.id, id) });
  if (!ch) throw new Error("Change not found.");
  const c = await db.query.clients.findFirst({ where: eq(clients.id, ch.clientId) });
  if (!c) throw new Error("Client not found.");
  return { ch, c };
}
const save = async (id: string, set: Partial<AdChange>) => (await db.update(adChanges).set(set).where(eq(adChanges.id, id)).returning())[0];

/** Creates a draft unless the same change (same action, platform and target.key) is already waiting for this client. */
export async function proposeAdChange(v: { clientId: string; platform: "meta" | "google_ads" | "merchant"; action: AdAction; title: string; reason: string; target: Record<string, unknown>; source?: string }) {
  const open = await db.select({ target: adChanges.target }).from(adChanges).where(and(eq(adChanges.clientId, v.clientId), eq(adChanges.action, v.action), eq(adChanges.platform, v.platform), inArray(adChanges.status, OPEN)));
  if (open.some((o) => (o.target.key ?? "") === (v.target.key ?? ""))) return null;
  return (await db.insert(adChanges).values({ ...v, source: v.source ?? "autopilot" }).returning())[0];
}

/** How many items of this action went live for the client since Monday (weekly caps). */
async function usedThisWeek(clientId: string, action: AdAction) {
  const week = monday(localDay(new Date(), "Asia/Kolkata"));
  const rows = await db.select().from(adChanges).where(and(eq(adChanges.clientId, clientId), eq(adChanges.action, action), eq(adChanges.status, "live"), gte(adChanges.appliedAt, new Date(`${week}T00:00:00+05:30`))));
  return rows.reduce((n, r) => n + changeSize(action, r.target), 0);
}

type Term = { text: string; campaign?: string; adGroup?: string };
type BudgetItem = { id: string; name: string; level: "campaign" | "adset" | "budget"; current: number; proposed: number };

async function apply(ch: AdChange, c: Client, l: PaidLimits): Promise<Record<string, unknown>> {
  const t = ch.target;
  const cap = weeklyCap(l, ch.action), used = await usedThisWeek(c.id, ch.action), size = changeSize(ch.action, t);
  if (used + size > cap) throw new Error(`Weekly limit reached: ${used} of ${cap} already used this week for “${ch.action.replace("_", " ")}”. Raise it in Paid limits or wait until Monday.`);

  if (ch.action === "turn_on" && ch.platform === "meta") {
    const id = String(t.adId);
    if (!/^\d+$/.test(id)) throw new Error("Unexpected id.");
    const before = await metaGet<{ status: string }>(id, { fields: "status" });
    if (before.status !== "PAUSED") throw new Error("It is not paused any more, so nothing was changed.");
    await metaPost(id, { status: "ACTIVE" });
    return { before: before.status };
  }
  if (ch.action === "pause_ad" && ch.platform === "meta" && (t.level === "adset" || t.level === "campaign")) {
    const id = String(t.adId), campaignId = String(t.campaignId ?? ""), set = t.level === "adset", active = { fields: "id", effective_status: '["ACTIVE"]', limit: "200" };
    if (!/^\d+$/.test(id) || (set && !/^\d+$/.test(campaignId))) throw new Error("Unexpected id.");
    if (l.keepOneActiveAd) {
      const rest = await metaGet<{ data: { id: string }[] }>(set ? `${campaignId}/adsets` : `${actId(c.metaAdAccountId!)}/campaigns`, active);
      if (!rest.data.some((x) => x.id !== id)) throw new Error(`Not paused: it is the only running ${set ? "ad set in its campaign" : "campaign"} (limit “keep one ad running”).`);
    }
    const before = await metaGet<{ status: string }>(id, { fields: "status" });
    await metaPost(id, { status: "PAUSED" });
    return { before: before.status };
  }
  if (ch.action === "pause_ad" && ch.platform === "meta") {
    const adId = String(t.adId), adsetId = String(t.adsetId ?? "");
    if (!/^\d+$/.test(adId) || (adsetId && !/^\d+$/.test(adsetId))) throw new Error("Unexpected ad id.");
    if (l.keepOneActiveAd && adsetId) {
      const ads = await metaGet<{ data: { id: string; effective_status: string }[] }>(`${adsetId}/ads`, { fields: "id,effective_status", limit: "200" });
      if (!ads.data.some((a) => a.id !== adId && a.effective_status === "ACTIVE")) throw new Error("Not paused: it is the only running ad in its ad set (limit “keep one ad running”). Add a fresh ad first.");
    }
    const before = await metaGet<{ status: string }>(adId, { fields: "status" });
    await metaPost(adId, { status: "PAUSED" });
    return { before: before.status };
  }
  if (ch.action === "add_negatives" && ch.platform === "google_ads") {
    const terms = (t.terms as Term[]).filter((x) => x.campaign);
    const r = await googleAdsMutate(c.googleAdsCustomerId!, "campaignCriteria", terms.map((x) => ({ create: { campaign: x.campaign, negative: true, keyword: { text: x.text, matchType: l.negativeMatch } } })), { partialFailure: true });
    const created = (r.results ?? []).map((x) => x.resourceName).filter(Boolean);
    if (!created.length) throw new Error("Google Ads accepted none of the negatives (they may already exist).");
    return { created };
  }
  if (ch.action === "add_keywords" && ch.platform === "google_ads") {
    const terms = (t.terms as Term[]).filter((x) => x.adGroup);
    const r = await googleAdsMutate(c.googleAdsCustomerId!, "adGroupCriteria", terms.map((x) => ({ create: { adGroup: x.adGroup, status: "ENABLED", keyword: { text: x.text, matchType: l.keywordMatch } } })), { partialFailure: true });
    const created = (r.results ?? []).map((x) => x.resourceName).filter(Boolean);
    if (!created.length) throw new Error("Google Ads accepted none of the keywords (they may already exist).");
    return { created };
  }
  if (ch.action === "budget_change") {
    const items = t.items as BudgetItem[], done: BudgetItem[] = [];
    for (const it of items) {
      if (ch.platform === "meta" ? !/^\d+$/.test(it.id) : !/^customers\/\d+\/campaignBudgets\/\d+$/.test(it.id)) throw new Error(`Unexpected budget id ${it.id}.`);
      // Re-read the live budget; the limit applies to what is set now, not what it was when drafted.
      let current = it.current;
      if (ch.platform === "meta") current = Number((await metaGet<{ daily_budget?: string }>(it.id, { fields: "daily_budget" })).daily_budget ?? it.current);
      else { const [row] = await googleAdsSearch(c.googleAdsCustomerId!, `SELECT campaign_budget.amount_micros FROM campaign_budget WHERE campaign_budget.resource_name = '${it.id}'`) as unknown as { campaignBudget?: { amountMicros?: string } }[]; current = Number(row?.campaignBudget?.amountMicros ?? it.current); }
      const next = clampBudget(current, Math.round(current * (it.proposed / it.current)), l.budgetMaxPct);
      if (next === current) continue;
      if (t.ruleId && ch.platform === "meta" && next > current && l.keepBelowMonthly && c.thresholds?.monthlyBudget) {
        const p = await monthProjection(c);
        if (p.projected + ((next - current) / 100) * p.daysLeft > c.thresholds.monthlyBudget) throw new Error("Not raised: the month would go over the monthly budget in Client setup.");
      }
      if (ch.platform === "meta") await metaPost(it.id, { daily_budget: String(next) });
      else await googleAdsMutate(c.googleAdsCustomerId!, "campaignBudgets", [{ update: { resourceName: it.id, amountMicros: String(next) }, updateMask: "amount_micros" }]);
      done.push({ ...it, current, proposed: next });
    }
    if (!done.length) throw new Error("No budget needed changing within the limits.");
    return { items: done };
  }
  if (ch.action === "create_ad" && ch.platform === "google_ads") {
    const r = await googleAdsMutate(c.googleAdsCustomerId!, "adGroupAds", [{ create: { adGroup: t.adGroup, status: "PAUSED", ad: { finalUrls: [t.finalUrl], responsiveSearchAd: { headlines: (t.headlines as string[]).slice(0, 15).map((text) => ({ text })), descriptions: (t.descriptions as string[]).slice(0, 4).map((text) => ({ text })) } } } }]);
    return { created: (r.results ?? []).map((x) => x.resourceName) };
  }
  if (ch.action === "shopping_title" && ch.platform === "merchant") return applyShoppingTitles(ch, c);
  throw new Error(`${ch.action} on ${ch.platform} is not supported yet.`);
}

/** Where this month's Meta + Google spend is heading, from synced days up to yesterday. */
export async function monthProjection(c: Client): Promise<{ projected: number; daysLeft: number }> {
  const today = daysAgo(0), len = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate(), gone = Number(today.slice(8)) - 1;
  if (!gone) return { projected: 0, daysLeft: len };
  const spent = (await totalsFor(c.id, ["meta", "google_ads"], { start: `${today.slice(0, 8)}01`, end: daysAgo(1) })).spend;
  return { projected: (spent / gone) * len, daysLeft: len - gone };
}

/** Approve and apply now. */
export async function approveAdChange(id: string, by: string, auto = false) {
  const { ch, c } = await load(id);
  if (!OPEN.includes(ch.status) && ch.status !== "failed") throw new Error("This change is not waiting.");
  const l = await getPaidLimits(c.id);
  try {
    const applied = await apply(ch, c, l);
    return save(id, { status: "live", applied: { ...applied, ...(auto || ch.applied.auto ? { auto: true } : {}) }, approvedBy: ch.approvedBy ?? by, approvedAt: ch.approvedAt ?? new Date(), appliedAt: new Date(), error: null });
  } catch (e) {
    return save(id, { status: "failed", approvedBy: by, approvedAt: new Date(), error: e instanceof Error ? e.message.slice(0, 400) : "Failed" });
  }
}

/** Approved, waiting for one click (auto-approve). */
export const holdAdChange = (id: string, by: string) => save(id, { status: "approved", approvedBy: by, approvedAt: new Date(), applied: { held: true, auto: true } });
/** Puts a rejected change back in Paid changes. Limits and live data are checked again when it is applied. */
export const reopenAdChange = async (id: string) => { const { ch } = await load(id); if (ch.status !== "rejected") throw new Error("Only rejected changes can be reopened."); return save(id, { status: "draft", error: null }); };
export const rejectAdChange = async (id: string) => { const { ch } = await load(id); if (!OPEN.includes(ch.status) && ch.status !== "failed") throw new Error("Only waiting changes can be rejected."); return save(id, { status: "rejected" }); };

/** Puts the ad account back the way it was. */
export async function undoAdChange(id: string) {
  const { ch, c } = await load(id);
  if (ch.status !== "live") throw new Error("Only live changes can be undone.");
  const a = ch.applied;
  if ((ch.action === "pause_ad" || ch.action === "turn_on") && ch.platform === "meta") await metaPost(String(ch.target.adId), { status: String(a.before ?? (ch.action === "turn_on" ? "PAUSED" : "ACTIVE")) });
  else if (ch.action === "shopping_title") await undoShoppingTitles(ch, c);
  else if (ch.action === "add_negatives" || ch.action === "add_keywords" || ch.action === "create_ad") {
    const created = (a.created as string[]) ?? [];
    if (created.length) await googleAdsMutate(c.googleAdsCustomerId!, ch.action === "add_negatives" ? "campaignCriteria" : ch.action === "add_keywords" ? "adGroupCriteria" : "adGroupAds", created.map((rn) => ({ remove: rn })));
  } else if (ch.action === "budget_change") {
    for (const it of (a.items as BudgetItem[]) ?? []) {
      if (ch.platform === "meta") await metaPost(it.id, { daily_budget: String(it.current) });
      else await googleAdsMutate(c.googleAdsCustomerId!, "campaignBudgets", [{ update: { resourceName: it.id, amountMicros: String(it.current) }, updateMask: "amount_micros" }]);
    }
  }
  return save(id, { status: "rolled_back" });
}

/** After the autopilot drafts a change: leave it, hold it approved, or apply it, per the client's switches. */
export async function advanceAdChange(row: AdChange | null) {
  if (!row) return null;
  const m = (await getPaidLimits(row.clientId)).modes[row.action];
  if (m.live) return approveAdChange(row.id, "Autopilot", true);
  if (m.approve) return holdAdChange(row.id, "Autopilot");
  return row;
}

export const listAdChanges = (clientId: string | null, statuses: AdChange["status"][], limit = 200) =>
  db.query.adChanges.findMany({ where: and(clientId ? eq(adChanges.clientId, clientId) : undefined, inArray(adChanges.status, statuses)), orderBy: (t, { desc }) => [desc(t.createdAt)], limit });

/** Live daily budgets (minor units) for active campaigns / ad sets, for pacing drafts. */
export async function liveBudgets(c: Client): Promise<{ platform: "meta" | "google_ads"; items: Omit<BudgetItem, "proposed">[] }[]> {
  const out: { platform: "meta" | "google_ads"; items: Omit<BudgetItem, "proposed">[] }[] = [];
  if (c.metaAdAccountId) {
    const q = { fields: "id,name,daily_budget", effective_status: '["ACTIVE"]', limit: "200" };
    const [camps, sets] = await Promise.all([metaGet<{ data: { id: string; name: string; daily_budget?: string }[] }>(`${actId(c.metaAdAccountId)}/campaigns`, q), metaGet<{ data: { id: string; name: string; daily_budget?: string }[] }>(`${actId(c.metaAdAccountId)}/adsets`, q)]).catch(() => [{ data: [] }, { data: [] }]);
    const items = [...camps.data.map((x) => ({ ...x, level: "campaign" as const })), ...sets.data.map((x) => ({ ...x, level: "adset" as const }))].filter((x) => Number(x.daily_budget) > 0).map((x) => ({ id: x.id, name: x.name, level: x.level, current: Number(x.daily_budget) }));
    if (items.length) out.push({ platform: "meta", items });
  }
  if (c.googleAdsCustomerId) {
    const rows = (await googleAdsSearch(c.googleAdsCustomerId, "SELECT campaign.name, campaign_budget.resource_name, campaign_budget.amount_micros FROM campaign WHERE campaign.status = 'ENABLED'").catch(() => [])) as unknown as { campaign?: { name?: string }; campaignBudget?: { resourceName?: string; amountMicros?: string } }[];
    const seen = new Map<string, Omit<BudgetItem, "proposed">>();
    for (const r of rows) { const rn = r.campaignBudget?.resourceName, amt = Number(r.campaignBudget?.amountMicros ?? 0); if (rn && amt > 0 && !seen.has(rn)) seen.set(rn, { id: rn, name: r.campaign?.name ?? "Campaign", level: "budget", current: amt }); }
    if (seen.size) out.push({ platform: "google_ads", items: [...seen.values()] });
  }
  return out;
}
