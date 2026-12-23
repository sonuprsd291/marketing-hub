import "server-only";
import { billedInputTokens } from "./ai-learning-rules";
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
      // Cache the instructions: repeated prompts (daily alerts, weekly ideas, every client's report) reread them at 0.1x.
      // Prompts under the model's minimum cacheable length are simply not cached, at no extra cost.
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: toClaudeContent(user) }],
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
  } catch (e) { throw asFailure(e); }
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  const u = res.usage;
  const usage: Usage = { promptTokens: billedInputTokens(u.input_tokens ?? 0, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0), completionTokens: u.output_tokens ?? 0, estimated: false };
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

/** What Anthropic billed the organisation since a date, by model. Amounts arrive as decimal strings in cents. The key only ever goes to Anthropic's own address. */
export async function claudeBilled(adminKey: string, since: Date): Promise<{ usd: number; models: { model: string; usd: number }[]; updatedAt: string | null } | { status: number | undefined }> {
  const by = new Map<string, number>();
  try {
    let page = await client({ apiKey: adminKey, baseUrl: CLAUDE_BASE_URL }, 15000).beta.organization.analytics.cost.list({ starting_at: since.toISOString(), group_by: ["model"], limit: 1000 });
    const updatedAt = page.data_refreshed_at;
    for (let i = 0; ; i++) {
      for (const r of page.data) by.set(r.group.model ?? "Other", (by.get(r.group.model ?? "Other") ?? 0) + Number(r.cost.amount) / 100);
      if (i >= 4 || !page.hasNextPage()) break;
      page = await page.getNextPage();
    }
    const models = [...by].map(([model, usd]) => ({ model, usd })).sort((a, b) => b.usd - a.usd);
    return { usd: models.reduce((s, m) => s + m.usd, 0), models, updatedAt };
  } catch (e) { return { status: e instanceof Anthropic.APIError ? e.status : undefined }; }
}
