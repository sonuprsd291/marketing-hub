import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gt, gte, lt, sql } from "drizzle-orm";
import { db, aiUsage, aiCache } from "./db";
import { cacheKeyText } from "./ai-learning-rules";
import type { AiProvider } from "./service-config";
import { costUsd, isBilled } from "./ai-usage-shared";
import { effectivePrices } from "./ai-prices";
import { claudeBilled } from "./ai-anthropic";

export const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** Saves one AI request. Never throws: tracking must not break the feature that used AI. */
export async function recordUsage(p: AiProvider, u: { feature: string; client: string | null; promptTokens: number; completionTokens: number; estimated: boolean }) {
  const prices = await effectivePrices(p, u.promptTokens).catch(() => ({ priceIn: p.priceIn, priceOut: p.priceOut }));
  const cost = costUsd({ tier: p.tier, preset: p.preset, ...prices }, u.promptTokens, u.completionTokens);
  spendCache.delete(p.id);
  await db.insert(aiUsage).values({ providerId: p.id, providerLabel: p.label, model: p.model, tier: p.tier, feature: u.feature, client: u.client, promptTokens: u.promptTokens, completionTokens: u.completionTokens, estimated: u.estimated, costUsd: cost }).catch(() => {});
}

const filled = new Set<string>();
/** Claude requests of the last 31 days saved as $0 because their price wasn't known then get their cost from the saved tokens. Runs once per provider and price. */
export async function fillMissingCosts(p: AiProvider) {
  if (p.preset !== "anthropic") return;
  const key = [p.id, p.model, p.priceIn, p.priceOut].join("|");
  if (filled.has(key)) return;
  filled.add(key);
  try {
    const missing = and(eq(aiUsage.providerId, p.id), eq(aiUsage.costUsd, 0), gte(aiUsage.at, new Date(Date.now() - 31 * 86400000)));
    const rows = await db.select({ id: aiUsage.id, model: aiUsage.model, promptTokens: aiUsage.promptTokens, completionTokens: aiUsage.completionTokens }).from(aiUsage).where(missing);
    for (const r of rows) {
      const own = r.model === p.model ? p : { ...p, model: r.model, priceIn: undefined, priceOut: undefined };
      const cost = costUsd({ tier: p.tier, preset: p.preset, ...(await effectivePrices(own, r.promptTokens)) }, r.promptTokens, r.completionTokens);
      if (cost > 0) await db.update(aiUsage).set({ costUsd: cost }).where(and(eq(aiUsage.id, r.id), eq(aiUsage.costUsd, 0)));
    }
    spendCache.delete(p.id);
  } catch { filled.delete(key); }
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
  if (!isBilled(p) || !p.monthlyCapUsd || p.monthlyCapUsd <= 0) return false;
  await fillMissingCosts(p);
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

/** Claude: real billed cost this month, read with an organisation Admin key (Usage and Cost Analytics API). */
async function claudeCosts(adminKey: string): Promise<Balance> {
  const r = await claudeBilled(adminKey, monthStart());
  if ("status" in r) return { label: "Billed cost unavailable", error: r.status === 401 || r.status === 403 ? "The Admin key was rejected. An organisation admin can create one in Claude Console → Settings → Admin keys." : `Anthropic returned ${r.status ?? "no answer"}` };
  if (!r.updatedAt) return { label: "No billing data yet this month", detail: "Anthropic adds it within 4 to 24 hours" };
  return { label: `$${r.usd.toFixed(2)} billed this month`, detail: `${r.models.slice(0, 3).map((m) => `${m.model} $${m.usd.toFixed(2)}`).join(", ")}${r.models.length ? ". " : ""}From Anthropic's billing (whole organisation, all apps), up to 24 hours behind` };
}

/** Live balance or billed cost where the provider offers one (cached for 10 minutes); null when it doesn't. */
export async function providerBalance(p: AiProvider): Promise<Balance | null> {
  const hit = balanceCache.get(p.id);
  if (hit && Date.now() - hit.at < 600_000) return hit.b;
  let b: Balance | null = null;
  try {
    if (p.preset === "openrouter" && p.apiKey) b = await openRouterBalance(p);
    else if (p.preset === "openai" && p.adminKey) b = await openAiCosts(p);
    else if (p.preset === "anthropic" && p.adminKey) b = await claudeCosts(p.adminKey);
  } catch { b = { label: "Balance unavailable", error: "The provider could not be reached." }; }
  balanceCache.set(p.id, { at: Date.now(), b });
  return b;
}

// ─── Saved answers: the same request within the cache window costs nothing ───
/** sha256 of the normalised request; light-model and full answers are kept apart. */
export const cacheKey = (system: string, user: string, maxTokens: number, light: boolean) => createHash("sha256").update(cacheKeyText(system, user, maxTokens, light)).digest("hex");
export async function cacheGet(key: string): Promise<string | null> {
  const hit = await db.select({ value: aiCache.value }).from(aiCache).where(and(eq(aiCache.key, key), gt(aiCache.expiresAt, new Date()))).limit(1).catch(() => []);
  return hit[0]?.value ?? null;
}
export async function cachePut(key: string, value: string, feature: string, hours: number) {
  const expiresAt = new Date(Date.now() + hours * 3600000);
  await db.insert(aiCache).values({ key, value, feature, expiresAt }).onConflictDoUpdate({ target: aiCache.key, set: { value, expiresAt } }).catch(() => {});
}
/** Daily: drop expired saved answers. */
export async function pruneAiCache() {
  await db.delete(aiCache).where(lt(aiCache.expiresAt, new Date()));
}
