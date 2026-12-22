/** Pure helpers for the Claude (Anthropic) provider. No server imports, so tests can load this file. */

export const CLAUDE_BASE_URL = "https://api.anthropic.com";
export const CLAUDE_DEFAULT_MODEL = "claude-opus-5-5";

/** Anthropic list prices, US$ per 1M tokens (input / output), checked 22 Dec 2026 against platform.claude.com/docs/en/about-claude/pricing. `long` applies to a whole request whose prompt is over 100,000 tokens. */
type Price = { in: number; out: number };
export const CLAUDE_PRICES: Record<string, Price & { long?: Price }> = {
  "claude-fable-5-2": { in: 8, out: 40 },
  "claude-fable-5-1": { in: 10, out: 50 },
  "claude-fable-5": { in: 10, out: 50 },
  "claude-opus-5-6": { in: 4, out: 20 },
  "claude-opus-5-5": { in: 4, out: 20 },
  "claude-opus-5": { in: 5, out: 25 },
  "claude-opus-4-8": { in: 5, out: 25 },
  "claude-opus-4-7": { in: 5, out: 25 },
  "claude-opus-4-6": { in: 5, out: 25 },
  "claude-opus-4-5": { in: 5, out: 25 },
  "claude-sonnet-5-6": { in: 2, out: 10 },
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-sonnet-5": { in: 2, out: 10 },
  "claude-sonnet-4-6": { in: 3, out: 15 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, long: { in: 0.5, out: 2.5 } },
  "claude-haiku-4-5": { in: 1, out: 5 },
};
/** The price of a request; null for a model that isn't listed. Dated ids (…-20251001) cost the same as the plain name. */
export function claudePrice(model: string, promptTokens = 0): Price | null {
  const id = model.trim().replace(/-\d{8}$/, "");
  if (!Object.hasOwn(CLAUDE_PRICES, id)) return null;
  const p = CLAUDE_PRICES[id], at = p.long && promptTokens > 100_000 ? p.long : p;
  return { in: at.in, out: at.out };
}

/** Thinking tokens count toward max_tokens on current Claude models, so the cap gets room above the answer length. */
export const claudeMaxTokens = (answerTokens = 1500) => Math.min(32000, Math.max(1, answerTokens) + 8000);

/** Models that accept Anthropic's server-side refusal fallback (`fallbacks: "default"`). */
export const supportsServerFallback = (model: string) => /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/.test(model.trim());

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type ClaudeBlock = { type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; data: string } };
const MEDIA = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

/** OpenAI-style message content (text, or text + data: URL images) as Claude content blocks. Unsupported images are dropped. */
export function toClaudeContent(user: string | Part[]): string | ClaudeBlock[] {
  if (typeof user === "string") return user;
  const out: ClaudeBlock[] = [];
  for (const part of user) {
    if (part.type === "text") { if (part.text) out.push({ type: "text", text: part.text }); continue; }
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(part.image_url.url);
    const media = m && MEDIA.find((x) => x === m[1].toLowerCase());
    if (m && media) out.push({ type: "image", source: { type: "base64", media_type: media, data: m[2] } });
  }
  return out;
}
