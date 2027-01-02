/** Pure helpers for AI usage tracking (no server imports). */

/** Which app feature an AI request was for, read from its instructions. */
export function classifyFeature(system: string, user: string): string {
  const s = system.slice(0, 600);
  if (/Reply with OK only/i.test(s) || /^Connection test$/i.test(user.trim())) return "Connection test";
  if (/text blocks in place|improving an EXISTING live page|refreshed, complete, better article/i.test(s)) return "Content refresh";
  if (/agency's keyword sheet|seed searches for Google/i.test(s)) return "Keyword checks";
  if (/what Google shows of a shop's product pages/i.test(s)) return "Product pages";
  if (/Google Business Profile|local SEO specialist/i.test(s)) return "Google Business";
  if (/technical SEO engineer|alt text|ONE H1/i.test(s)) return "SEO fixes";
  if (/off-page SEO writer/i.test(s)) return "Off-page links";
  if (/SEO snippet editor/i.test(s)) return "Titles & descriptions";
  if (/editorial strategist|content writer/i.test(s)) return "Articles";
  if (/ad copy|Google Search|Meta \(Facebook/i.test(s)) return "Ad copy";
  if (/social media manager/i.test(s)) return "Social posts";
  if (/understand an automated alert/i.test(s)) return "Alert explainer";
  if (/decisions on AI drafts/i.test(s)) return "AI lessons";
  if (/INTERNAL note for your own team/i.test(s)) return "Report team brief";
  if (/report for a client|writing the .* report/i.test(s)) return "Reports";
  if (/opportunit|plan|strategist|ideas/i.test(s)) return "Opportunities & plans";
  return "Other";
}

/** The client name from the brand context every client request starts with ("Brand: …"). */
export function clientFromPrompt(user: string): string | null {
  const m = /(?:^|\n|")Brand: ([^\n"\\]{1,120})/.exec(user);
  return m ? m[1].trim() : null;
}

/** Rough token count when a provider doesn't report usage (about 4 characters per token). */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

/** Whether requests cost money. Claude has no free plan, so it is always counted, even when it is set to be tried first. */
export const isBilled = (p: { tier: string; preset?: string }) => p.tier === "paid" || p.preset === "anthropic";

/** Estimated cost in US dollars from the prices per 1 million tokens entered for a provider. */
export function costUsd(p: { tier: string; preset?: string; priceIn?: number; priceOut?: number }, promptTokens: number, completionTokens: number) {
  if (!isBilled(p)) return 0;
  return ((p.priceIn ?? 0) * promptTokens + (p.priceOut ?? 0) * completionTokens) / 1_000_000;
}

export const usd = (v: number) => (v === 0 ? "$0" : v < 0.01 ? "<$0.01" : `$${v.toFixed(v < 10 ? 2 : 0)}`);
export const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

const PRICE_PREFIX: Record<string, string[]> = { openai: ["openai/"], gemini: ["google/"], openrouter: [""], groq: ["meta-llama/", ""], anthropic: ["anthropic/"], custom: ["", "openai/", "google/", "anthropic/", "mistralai/", "meta-llama/"] };
/** Looks a provider's model up in a price list keyed like OpenRouter's (openai/gpt-4o-mini, google/gemini-2.5-flash). */
export function findPrice(prices: Record<string, { in: number; out: number }>, preset: string, model: string) {
  const m = model.replace(/^models\//, "");
  if (!m) return null;
  for (const pre of PRICE_PREFIX[preset] ?? [""]) {
    const hit = prices[pre + m] ?? prices[pre + m.replace(/-\d{4}-\d{2}-\d{2}$/, "")] ?? prices[pre + m.replace(/-\d{8}$/, "").replace(/-(\d+)-(\d+)$/, "-$1.$2")];
    if (hit) return hit;
  }
  return null;
}
