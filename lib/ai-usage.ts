import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, aiUsage } from "./db";
import type { AiProvider } from "./service-config";
import { costUsd } from "./ai-usage-shared";
import { effectivePrices } from "./ai-prices";

export const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** Saves one AI request. Never throws: tracking must not break the feature that used AI. */
export async function recordUsage(p: AiProvider, u: { feature: string; client: string | null; promptTokens: number; completionTokens: number; estimated: boolean }) {
  const prices = await effectivePrices(p).catch(() => ({ priceIn: p.priceIn, priceOut: p.priceOut }));
  const cost = costUsd({ tier: p.tier, ...prices }, u.promptTokens, u.completionTokens);
  spendCache.delete(p.id);
  await db.insert(aiUsage).values({ providerId: p.id, providerLabel: p.label, model: p.model, tier: p.tier, feature: u.feature, client: u.client, promptTokens: u.promptTokens, completionTokens: u.completionTokens, estimated: u.estimated, costUsd: cost }).catch(() => {});
}

const spendCache = new Map<string, { at: number; usd: number }>();
/** Estimated spend of one provider this calendar month (UTC), cached for a minute. */
export async function monthSpend(providerId: string) {
  const hit = spendCache.get(providerId);
  if (hit && Date.now() - hit.at < 60_000) return hit.usd;
  const [r] = await db.select({ usd: sql<number>`coalesce(sum(${aiUsage.costUsd}),0)::float` }).from(aiUsage).where(and(eq(aiUsage.providerId, providerId), gte(aiUsage.at, monthStart())));
  const usd = r?.usd ?? 0;
  spendCache.set(providerId, { at: Date.now(), usd });
  return usd;
}

/** True when a paid provider reached its monthly cap and should be skipped. */
export async function overCap(p: AiProvider) {
  if (p.tier !== "paid" || !p.monthlyCapUsd || p.monthlyCapUsd <= 0) return false;
  return (await monthSpend(p.id).catch(() => 0)) >= p.monthlyCapUsd;
}

const sums = { requests: sql<number>`count(*)::int`, promptTokens: sql<number>`coalesce(sum(${aiUsage.promptTokens}),0)::float`, completionTokens: sql<number>`coalesce(sum(${aiUsage.completionTokens}),0)::float`, costUsd: sql<number>`coalesce(sum(${aiUsage.costUsd}),0)::float`, estimated: sql<number>`count(*) filter (where ${aiUsage.estimated})::int` };

/** Usage since a date, by provider, feature and client, plus a daily series. */
export async function usageSummary(since: Date) {
  const where = gte(aiUsage.at, since);
  const [byProvider, byFeature, byClient, daily, today] = await Promise.all([
    db.select({ providerId: aiUsage.providerId, label: sql<string>`max(${aiUsage.providerLabel})`, model: sql<string>`max(${aiUsage.model})`, tier: sql<string>`max(${aiUsage.tier})`, ...sums }).from(aiUsage).where(where).groupBy(aiUsage.providerId).orderBy(desc(sums.requests)),
    db.select({ feature: aiUsage.feature, ...sums }).from(aiUsage).where(where).groupBy(aiUsage.feature).orderBy(desc(sql`sum(${aiUsage.promptTokens} + ${aiUsage.completionTokens})`)),
    db.select({ client: sql<string>`coalesce(${aiUsage.client}, 'Agency / no client')`, ...sums }).from(aiUsage).where(where).groupBy(sql`coalesce(${aiUsage.client}, 'Agency / no client')`).orderBy(desc(sql`sum(${aiUsage.promptTokens} + ${aiUsage.completionTokens})`)).limit(15),
    db.select({ day: sql<string>`to_char(${aiUsage.at} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`, ...sums }).from(aiUsage).where(where).groupBy(sql`1`).orderBy(sql`1`),
    db.select({ providerId: aiUsage.providerId, ...sums }).from(aiUsage).where(gte(aiUsage.at, new Date(Date.now() - 86400000))).groupBy(aiUsage.providerId),
  ]);
  return { byProvider, byFeature, byClient, daily, today: Object.fromEntries(today.map((t) => [t.providerId, t])) };
}

/* ─── Live balances from the providers that offer them ─────────────── */

export type Balance = { label: string; detail?: string; error?: string };
const balanceCache = new Map<string, { at: number; b: Balance | null }>();

/** OpenRouter: credits bought and used (works with a normal API key). */
async function openRouterBalance(p: AiProvider): Promise<Balance> {
  const h = { Authorization: `Bearer ${p.apiKey}` };
  const res = await fetch("https://openrouter.ai/api/v1/credits", { headers: h, cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (res.ok) {
    const d = (await res.json()) as { data?: { total_credits?: number; total_usage?: number } };
    const left = (d.data?.total_credits ?? 0) - (d.data?.total_usage ?? 0);
    return { label: `$${left.toFixed(2)} credits left`, detail: `$${(d.data?.total_usage ?? 0).toFixed(2)} used of $${(d.data?.total_credits ?? 0).toFixed(2)} bought` };
  }
  const k = await fetch("https://openrouter.ai/api/v1/key", { headers: h, cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!k.ok) return { label: "Balance unavailable", error: `OpenRouter returned ${k.status}` };
  const d = (await k.json()) as { data?: { usage?: number; limit?: number | null; limit_remaining?: number | null; is_free_tier?: boolean } };
  return { label: d.data?.limit_remaining != null ? `$${d.data.limit_remaining.toFixed(2)} left on this key` : d.data?.is_free_tier ? "Free tier" : "No limit set on this key", detail: `$${(d.data?.usage ?? 0).toFixed(2)} used by this key` };
}

/** OpenAI: real billed cost this month, read with an organisation Admin key (Costs API). */
async function openAiCosts(p: AiProvider): Promise<Balance> {
  const start = Math.floor(monthStart().getTime() / 1000);
  let total = 0, page: string | undefined;
  for (let i = 0; i < 5; i++) {
    const u = new URL("https://api.openai.com/v1/organization/costs");
    u.searchParams.set("start_time", String(start)); u.searchParams.set("bucket_width", "1d"); u.searchParams.set("limit", "31");
    if (page) u.searchParams.set("page", page);
    const res = await fetch(u, { headers: { Authorization: `Bearer ${p.adminKey}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!res.ok) return { label: "Billed cost unavailable", error: res.status === 401 || res.status === 403 ? "The Admin key was rejected. Create one under OpenAI → Organization → Admin keys." : `OpenAI returned ${res.status}` };
    const d = (await res.json()) as { data?: { results?: { amount?: { value?: number } }[] }[]; has_more?: boolean; next_page?: string };
    for (const b of d.data ?? []) for (const r of b.results ?? []) total += r.amount?.value ?? 0;
    if (!d.has_more || !d.next_page) break;
    page = d.next_page;
  }
  return { label: `$${total.toFixed(2)} billed this month`, detail: "From OpenAI's billing (whole organisation, all apps)" };
}

/** Live balance or billed cost where the provider offers one (cached for 10 minutes); null when it doesn't. */
export async function providerBalance(p: AiProvider): Promise<Balance | null> {
  const hit = balanceCache.get(p.id);
  if (hit && Date.now() - hit.at < 600_000) return hit.b;
  let b: Balance | null = null;
  try {
    if (p.preset === "openrouter" && p.apiKey) b = await openRouterBalance(p);
    else if (p.preset === "openai" && p.adminKey) b = await openAiCosts(p);
  } catch { b = { label: "Balance unavailable", error: "The provider could not be reached." }; }
  balanceCache.set(p.id, { at: Date.now(), b });
  return b;
}
