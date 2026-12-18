/** Pure helpers for the Claude (Anthropic) provider. No server imports, so tests can load this file. */

export const CLAUDE_BASE_URL = "https://api.anthropic.com";
export const CLAUDE_DEFAULT_MODEL = "claude-opus-5-5";

/** Anthropic list prices, US$ per 1M tokens (input / output). Used when the public price list has no entry. */
export const CLAUDE_PRICES: Record<string, { in: number; out: number }> = {
  "claude-fable-5-2": { in: 8, out: 40 },
  "claude-fable-5-1": { in: 10, out: 50 },
  "claude-fable-5": { in: 10, out: 50 },
  "claude-opus-5-5": { in: 4, out: 20 },
  "claude-opus-5": { in: 5, out: 25 },
  "claude-opus-4-8": { in: 5, out: 25 },
  "claude-opus-4-7": { in: 5, out: 25 },
  "claude-opus-4-6": { in: 5, out: 25 },
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-sonnet-5": { in: 2, out: 10 },
  "claude-sonnet-4-6": { in: 3, out: 15 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  "claude-haiku-4-5": { in: 1, out: 5 },
};
export const claudePrice = (model: string) => CLAUDE_PRICES[model.trim()] ?? null;

/** Thinking tokens count toward max_tokens on current Claude models, so the cap gets room above the answer length. */
export const claudeMaxTokens = (answerTokens = 1500) => Math.min(32000, Math.max(1, answerTokens) + 8000);

/** Models that accept Anthropic's server-side refusal fallback (`fallbacks: "default"`). */
export const supportsServerFallback = (model: string) => /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/.test(model.trim());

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
