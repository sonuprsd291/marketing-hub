import { getAiProviders, providerReady, type AiProvider } from "./service-config";
import { getSetting, setSetting } from "./settings";
import { profileContext, type BusinessProfile } from "./business-profile";
import { websiteTypeLabel } from "./website-type";

type Opts = { json?: boolean; maxTokens?: number; timeoutMs?: number; jsonSchema?: Record<string,unknown> };
const cooldown = new Map<string, number>();
let lastNoted = { key: "", at: 0 };

/** One OpenAI-compatible request to one provider. Retries without strict JSON modes when a provider rejects them. */
async function callProvider(p: Pick<AiProvider, "apiKey" | "baseUrl" | "model">, system: string, user: string, opts: Opts) {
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
      const data = (await res.json()) as { choices?: { finish_reason?: string; message?: { content?: string } }[] };
      if (data.choices?.[0]?.finish_reason === "length") throw new Error("AI_OUTPUT_TRUNCATED");
      return data.choices?.[0]?.message?.content?.trim() ?? "";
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
  for (const p of ordered) {
    try {
      const out = await callProvider(p, system, user, opts);
      cooldown.delete(p.id);
      await noteUsed(p);
      return out;
    } catch (e) {
      lastError = e;
      cooldown.set(p.id, Date.now() + 60000);
    }
  }
  throw lastError;
}

export async function cachedModels(id: string): Promise<string[]> {
  try { return (JSON.parse((await getSetting(`ai_models:${id}`)) ?? "null") as { models: string[] } | null)?.models ?? []; } catch { return []; }
}

/** Test one provider on its own, with no fallback. */
export async function testProvider(p: AiProvider) {
  return callProvider(p, "Reply with OK only.", "Connection test", { maxTokens: 16, timeoutMs: 60000 });
}

/** Lists model ids from a provider's /models endpoint (OpenAI-compatible, Gemini compat, Groq, OpenRouter, Ollama). */
export async function listProviderModels(p: Pick<AiProvider, "apiKey" | "baseUrl">) {
  const res = await fetch(`${p.baseUrl.replace(/\/$/, "")}/models`, { headers: p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}, cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Provider returned ${res.status} when listing models.`);
  const data = (await res.json()) as { data?: { id?: string }[]; models?: { name?: string }[] };
  const ids = (data.data?.map(m => m.id) ?? data.models?.map(m => m.name) ?? []).filter((x): x is string => typeof x === "string").map(x => x.replace(/^models\//, ""));
  return [...new Set(ids)].filter(id => !/embed|whisper|tts|moderation|dall-e|image|audio|realtime|guard|transcribe/i.test(id)).sort().slice(0, 400);
}

/** Ask for JSON and parse it, tolerating ```json fences. */
export async function aiJson<T>(system: string, user: string, maxTokens = 2000, options: {timeoutMs?:number;jsonSchema?:Record<string,unknown>} = {}): Promise<T> {
  const raw = await aiComplete(`${system}\nRespond with valid JSON only.`, user, { json: true, maxTokens, ...options });
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.search(/[[{]/);
  return JSON.parse(start > 0 ? cleaned.slice(start) : cleaned) as T;
}

export const brandContext = (c: { name: string; industry?: string | null; brandVoice?: string | null; goals?: string | null; website?: string | null; websiteType?: string | null; businessProfile?: BusinessProfile | null }) =>
  [
    `Brand: ${c.name}`,
    c.website && `Website: ${c.website}`,
    websiteTypeLabel(c.websiteType) && `Website platform: ${websiteTypeLabel(c.websiteType)}`,
    c.industry && `Industry: ${c.industry}`,
    c.brandVoice && `Brand voice: ${c.brandVoice}`,
    c.goals && `Marketing goals: ${c.goals}`,
    ...profileContext(c.businessProfile),
  ]
    .filter(Boolean)
    .join("\n");
