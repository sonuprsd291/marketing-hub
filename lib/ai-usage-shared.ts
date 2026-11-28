/** Pure helpers for AI usage tracking (no server imports). */

/** Which app feature an AI request was for, read from its instructions. */
export function classifyFeature(system: string, user: string): string {
  const s = system.slice(0, 600);
  if (/Reply with OK only/i.test(s) || /^Connection test$/i.test(user.trim())) return "Connection test";
  if (/text blocks in place|improving an EXISTING live page|refreshed, complete, better article/i.test(s)) return "Content refresh";
  if (/Google Business Profile|local SEO specialist/i.test(s)) return "Google Business";
  if (/technical SEO engineer|alt text|ONE H1/i.test(s)) return "SEO fixes";
  if (/SEO snippet editor/i.test(s)) return "Titles & descriptions";
  if (/editorial strategist|content writer/i.test(s)) return "Articles";
  if (/ad copy|Google Search|Meta \(Facebook/i.test(s)) return "Ad copy";
  if (/social media manager/i.test(s)) return "Social posts";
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

/** Estimated cost in US dollars from the prices per 1 million tokens entered for a provider. */
export function costUsd(p: { tier: string; priceIn?: number; priceOut?: number }, promptTokens: number, completionTokens: number) {
  if (p.tier !== "paid") return 0;
  return ((p.priceIn ?? 0) * promptTokens + (p.priceOut ?? 0) * completionTokens) / 1_000_000;
}

export const usd = (v: number) => (v === 0 ? "$0" : v < 0.01 ? "<$0.01" : `$${v.toFixed(v < 10 ? 2 : 0)}`);
export const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
