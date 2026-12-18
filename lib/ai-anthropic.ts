import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_BASE_URL, claudeMaxTokens, supportsServerFallback, toClaudeContent } from "./ai-anthropic-shared";

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type Usage = { promptTokens: number; completionTokens: number; estimated: boolean };
type Conn = { apiKey: string; baseUrl: string };

const client = (p: Conn, timeoutMs = 60000) =>
  new Anthropic({ apiKey: p.apiKey, baseURL: (p.baseUrl || CLAUDE_BASE_URL).replace(/\/+$/, "").replace(/\/v1$/, ""), timeout: timeoutMs, maxRetries: 0 });

/** The error text the rest of the AI layer expects ("AI request failed: <status> …"), without echoing the key. */
function asFailure(e: unknown): Error {
  if (e instanceof Anthropic.APIError) return new Error(`AI request failed: ${e.status ?? "network"} ${String(e.message).replace(/^\d+\s+/, "").slice(0, 200)}`);
  return e instanceof Error ? e : new Error(String(e));
}

/** One request to Claude through the Messages API. JSON is asked for in the prompt; the caller parses it. */
export async function callClaude(p: Conn & { model: string }, system: string, user: string | Part[], opts: { maxTokens?: number; timeoutMs?: number }) {
  const fallback = supportsServerFallback(p.model);
  let res: Anthropic.Beta.BetaMessage;
  try {
    res = await client(p, opts.timeoutMs).beta.messages.create({
      model: p.model,
      max_tokens: claudeMaxTokens(opts.maxTokens ?? 1500),
      system,
      messages: [{ role: "user", content: toClaudeContent(user) }],
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
  } catch (e) { throw asFailure(e); }
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  const u = res.usage;
  const usage: Usage = { promptTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), completionTokens: u.output_tokens ?? 0, estimated: false };
  if (res.stop_reason === "refusal") throw Object.assign(new Error("Claude declined this request."), { usage });
  if (res.stop_reason === "max_tokens") throw Object.assign(new Error("AI_OUTPUT_TRUNCATED"), { usage });
  return { text, usage };
}

/** Model ids this key can use. */
export async function listClaudeModels(p: Conn) {
  const ids: string[] = [];
  try { for await (const m of client(p, 20000).models.list()) ids.push(m.id); } catch (e) { throw asFailure(e); }
  return [...new Set(ids)].sort();
}
