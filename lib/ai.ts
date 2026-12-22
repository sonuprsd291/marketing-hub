import { getAiProviders, providerReady, type AiProvider } from "./service-config";
import { getSetting, setSetting } from "./settings";
import { recordUsage, overCap, cacheKey, cacheGet, cachePut } from "./ai-usage";
import { classifyFeature, clientFromPrompt, estimateTokens } from "./ai-usage-shared";
import { profileContext, type BusinessProfile } from "./business-profile";
import { websiteTypeLabel } from "./website-type";
import { callClaude, listClaudeModels } from "./ai-anthropic";


type Opts = {
  json?: boolean; maxTokens?: number; timeoutMs?: number; jsonSchema?: Record<string,unknown>;
  /** Usage label; read from the prompt when not given. */
  feature?: string;
  /** Small task: use the provider's cheaper "light model" when one is set. */
  light?: boolean;
  /** Reuse the saved answer to an identical request for this many hours instead of paying again. */
  cacheHours?: number;
};
const cooldown = new Map<string, number>();
let lastNoted = { key: "", at: 0 };

/** One request to one provider: Claude through its own Messages API, everything else OpenAI-compatible. Retries without strict JSON modes when a provider rejects them. */
type Usage = { promptTokens: number; completionTokens: number; estimated: boolean };
type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
async function callProvider(p: Pick<AiProvider, "apiKey" | "baseUrl" | "model"> & { preset?: AiProvider["preset"] }, system: string, user: string | Part[], opts: Opts): Promise<{ text: string; usage: Usage }> {
  if (p.preset === "anthropic") return callClaude(p, system, user, opts);
  const base = p.baseUrl.replace(/\/$/, "");
  const formats: (Record<string, unknown> | null)[] = opts.jsonSchema
    ? [{ type: "json_schema", json_schema: { name: "editorial_output", strict: false, schema: opts.jsonSchema } }, { type: "json_object" }, null]
    : opts.json ? [{ type: "json_object" }, null] : [null];
  let last = "";
  for (const format of formats) {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { ...(p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}), "Content-Type": "application/json" },
      body: JSON.stringify({
        model: p.model,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.4,
        max_tokens: opts.maxTokens ?? 1500,
        ...(format ? { response_format: format } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 60000),
    });
    if (res.ok) {
      const data = (await res.json()) as { choices?: { finish_reason?: string; message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const text = data.choices?.[0]?.message?.content?.trim() ?? "";
      // Tokens as reported by the provider; estimated from the text when it doesn't say.
      const reported = typeof data.usage?.prompt_tokens === "number";
      const usage: Usage = { promptTokens: reported ? data.usage!.prompt_tokens! : estimateTokens(system + (typeof user === "string" ? user : user.map((x) => x.type === "text" ? x.text : "").join(" "))), completionTokens: typeof data.usage?.completion_tokens === "number" ? data.usage.completion_tokens : estimateTokens(text), estimated: !reported };
      if (data.choices?.[0]?.finish_reason === "length") throw Object.assign(new Error("AI_OUTPUT_TRUNCATED"), { usage }); // still billed
      return { text, usage };
    }
    last = `AI request failed: ${res.status} ${(await res.text()).slice(0, 200)}`;
    if (res.status !== 400) break; // only a 400 can mean "this provider rejects that response format"
  }
  throw new Error(last);
}

async function noteUsed(p: AiProvider) {
  const key = `${p.id}:${p.model}`, now = Date.now();
  if (lastNoted.key === key && now - lastNoted.at < 600000) return;
  lastNoted = { key, at: now };
  try { await setSetting("ai_last_used", JSON.stringify({ id: p.id, label: p.label, model: p.model, at: new Date().toISOString() })); } catch {}
}
export async function lastUsedProvider(): Promise<{ id: string; label: string; model: string; at: string } | null> {
  try { return JSON.parse((await getSetting("ai_last_used")) ?? "null"); } catch { return null; }
}

/**
 * OpenAI-compatible chat client with provider fallback. Providers are tried free-first, paid last;
 * a provider that errors or rate-limits is skipped for a minute so later calls do not wait on it.
 */
export async function aiComplete(system: string, user: string, opts: Opts = {}) {
  const { enabled, providers } = await getAiProviders();
  const ready = providers.filter(p => enabled && providerReady(p));
  if (!ready.length) throw new Error("AI is not configured. Add your API key in Settings.");
  const now = Date.now();
  const ordered = [...ready.filter(p => (cooldown.get(p.id) ?? 0) <= now), ...ready.filter(p => (cooldown.get(p.id) ?? 0) > now)];
  let lastError: unknown;
  const feature = opts.feature ?? classifyFeature(system, user), client = clientFromPrompt(user);
  const key = opts.cacheHours ? cacheKey(system, user, opts.maxTokens ?? 1500, !!opts.light) : null;
  if (key) { const hit = await cacheGet(key); if (hit !== null) return hit; }
  let capped = 0;
  for (const base of ordered) {
    // A paid provider that reached its monthly cap is skipped until next month.
    if (await overCap(base)) { capped++; continue; }
    // Small tasks go to the provider's light model when one is set; its own price is looked up for the cost estimate.
    const p = opts.light && base.lightModel ? { ...base, model: base.lightModel, priceIn: undefined, priceOut: undefined } : base;
    try {
      const { text: out, usage } = await callProvider(p, system, user, opts);
      cooldown.delete(p.id);
      await noteUsed(p);
      await recordUsage(p, { feature, client, ...usage });
      if (key && out) await cachePut(key, out, feature, opts.cacheHours!);
      return out;
    } catch (e) {
      const billed = (e as { usage?: Usage }).usage;
      if (billed) await recordUsage(p, { feature, client, ...billed });
      lastError = e;
      cooldown.set(p.id, Date.now() + 60000);
    }
  }
  if (capped) {
    const before = lastError instanceof Error ? `${lastError.message} ` : "";
    throw new Error(`${before}The paid provider was skipped because it reached its monthly spending cap. Raise the cap in Settings → AI provider, or try again when a free provider is available.`);
  }
  throw lastError;
}

export async function cachedModels(id: string): Promise<string[]> {
  try { return (JSON.parse((await getSetting(`ai_models:${id}`)) ?? "null") as { models: string[] } | null)?.models ?? []; } catch { return []; }
}

/** Test one provider on its own, with no fallback. */
export async function testProvider(p: AiProvider) {
  return (await callProvider(p, "Reply with OK only.", "Connection test", { maxTokens: 16, timeoutMs: 60000 })).text;
}

/** Lists model ids from a provider's /models endpoint (OpenAI-compatible, Gemini compat, Groq, OpenRouter, Ollama). */
export async function listProviderModels(p: Pick<AiProvider, "apiKey" | "baseUrl"> & { preset?: AiProvider["preset"] }) {
  if (p.preset === "anthropic") return listClaudeModels(p);
  const res = await fetch(`${p.baseUrl.replace(/\/$/, "")}/models`, { headers: p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}, cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Provider returned ${res.status} when listing models.`);
  const data = (await res.json()) as { data?: { id?: string }[]; models?: { name?: string }[] };
  const ids = (data.data?.map(m => m.id) ?? data.models?.map(m => m.name) ?? []).filter((x): x is string => typeof x === "string").map(x => x.replace(/^models\//, ""));
  return [...new Set(ids)].filter(id => !/embed|whisper|tts|moderation|dall-e|image|audio|realtime|guard|transcribe/i.test(id)).sort().slice(0, 400);
}

/** Ask for JSON and parse it, tolerating ```json fences. */
const noVision = new Map<string, number>();
/**
 * Asks a model that can see images. Images are data: URLs. Providers whose model rejects images (HTTP 400/415/422)
 * are remembered for a day and skipped, without the text-call cooldown. Throws VISION_UNAVAILABLE when none can.
 */
export async function aiVisionJson<T>(system: string, text: string, images: string[], maxTokens = 1500): Promise<T> {
  const { enabled, providers } = await getAiProviders();
  const now = Date.now();
  const ready = providers.filter((p) => enabled && providerReady(p) && (noVision.get(`${p.id}:${p.model}`) ?? 0) <= now);
  const content: Part[] = [{ type: "text", text }, ...images.map((url) => ({ type: "image_url" as const, image_url: { url } }))];
  const feature = classifyFeature(system, text), client = clientFromPrompt(text);
  for (const p of ready) {
    if (await overCap(p)) continue;
    try {
      const { text: raw, usage } = await callProvider(p, `${system}\nRespond with valid JSON only.`, content, { json: true, maxTokens, timeoutMs: 120000 });
      await noteUsed(p);
      await recordUsage(p, { feature, client, ...usage });
      const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, ""), start = cleaned.search(/[[{]/);
      return JSON.parse(start > 0 ? cleaned.slice(start) : cleaned) as T;
    } catch (e) {
      const billed = (e as { usage?: Usage }).usage;
      if (billed) await recordUsage(p, { feature, client, ...billed });
      if (/AI request failed: (400|415|422)\b/.test(e instanceof Error ? e.message : "")) noVision.set(`${p.id}:${p.model}`, Date.now() + 86400000);
    }
  }
  throw new Error("VISION_UNAVAILABLE");
}

export async function aiJson<T>(system: string, user: string, maxTokens = 2000, options: Omit<Opts, "json" | "maxTokens"> = {}): Promise<T> {
  const raw = await aiComplete(`${system}\nRespond with valid JSON only.`, user, { json: true, maxTokens, ...options });
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.search(/[[{]/);
  return JSON.parse(start > 0 ? cleaned.slice(start) : cleaned) as T;
}

/** Who the client is, for every prompt. `compact` caps the profile for small tasks (fewer tokens, same essentials). */
export const brandContext = (c: { name: string; industry?: string | null; brandVoice?: string | null; goals?: string | null; website?: string | null; websiteType?: string | null; businessProfile?: BusinessProfile | null }, o: { compact?: boolean } = {}) =>
  [
    `Brand: ${c.name}`,
    c.website && `Website: ${c.website}`,
    websiteTypeLabel(c.websiteType) && `Website platform: ${websiteTypeLabel(c.websiteType)}`,
    c.industry && `Industry: ${c.industry}`,
    c.brandVoice && `Brand voice: ${c.brandVoice}`,
    c.goals && `Marketing goals: ${c.goals}`,
    // Compact: at most 8 profile lines of 160 characters (same rule as compactLines in ai-learning-rules).
    ...(o.compact ? profileContext(c.businessProfile).slice(0, 8).map((l) => (l.length > 160 ? `${l.slice(0, 159)}…` : l)) : profileContext(c.businessProfile)),
  ]
    .filter(Boolean)
    .join("\n");
