import "server-only";
import { getSetting, setSetting } from "./settings";
import type { AiProvider } from "./service-config";
import { findPrice, isBilled } from "./ai-usage-shared";
import { claudePrice } from "./ai-anthropic-shared";

/**
 * Model prices filled in automatically. OpenRouter publishes a public price list for most models, including
 * OpenAI's and Google's (at the providers' own list prices). Prices you type on a provider always win.
 */
type PriceList = { at: number; prices: Record<string, { in: number; out: number }> };
let memo: PriceList | null = null;
const DAY = 86400000;

async function priceList(): Promise<PriceList | null> {
  if (memo && Date.now() - memo.at < DAY) return memo;
  try {
    const saved = JSON.parse((await getSetting("ai_price_list")) ?? "null") as PriceList | null;
    if (saved && Date.now() - saved.at < DAY) return (memo = saved);
    const res = await fetch("https://openrouter.ai/api/v1/models", { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!res.ok) return saved ?? null;
    const d = (await res.json()) as { data?: { id?: string; pricing?: { prompt?: string; completion?: string } }[] };
    const prices: PriceList["prices"] = {};
    for (const m of d.data ?? []) {
      const pin = Number(m.pricing?.prompt), pout = Number(m.pricing?.completion);
      if (m.id && Number.isFinite(pin) && Number.isFinite(pout) && pin >= 0 && pout >= 0) prices[m.id] = { in: +(pin * 1e6).toFixed(4), out: +(pout * 1e6).toFixed(4) };
    }
    if (!Object.keys(prices).length) return saved ?? null;
    memo = { at: Date.now(), prices };
    await setSetting("ai_price_list", JSON.stringify(memo)).catch(() => {});
    return memo;
  } catch { return memo; }
}

/** US$ per 1M tokens for this provider's model, from the public price list; null when unknown. */
export async function autoPrice(p: Pick<AiProvider, "preset" | "model">, promptTokens = 0): Promise<{ in: number; out: number } | null> {
  const claude = p.preset === "anthropic" ? claudePrice(p.model, promptTokens) : null;
  if (claude) return claude; // a model newer than our own list is looked up in the public one
  const list = await priceList();
  return list ? findPrice(list.prices, p.preset, p.model) : null;
}

/** The prices used for cost estimates: typed ones first, then the automatic ones. */
export async function effectivePrices(p: AiProvider, promptTokens = 0): Promise<{ priceIn?: number; priceOut?: number; auto: boolean }> {
  if (p.priceIn != null && p.priceOut != null) return { priceIn: p.priceIn, priceOut: p.priceOut, auto: false };
  const a = isBilled(p) ? await autoPrice(p, promptTokens) : null;
  return { priceIn: p.priceIn ?? a?.in, priceOut: p.priceOut ?? a?.out, auto: Boolean(a) };
}
