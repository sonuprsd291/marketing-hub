import { getAiConfig, aiReady } from "./service-config";

/**
 * OpenAI-compatible chat client. Works with OpenRouter (default), OpenAI,
 * Groq, or Gemini's OpenAI-compatible endpoint — set AI_BASE_URL / AI_MODEL.
 */
export async function aiComplete(system: string, user: string, opts: { json?: boolean; maxTokens?: number } = {}) {
  const config = await getAiConfig();
  if (!aiReady(config)) throw new Error("AI is not configured. Add your API key in Settings.");
  const base = config.baseUrl.replace(/\/$/, "");
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.4,
      max_tokens: opts.maxTokens ?? 1500,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`AI request failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

/** Ask for JSON and parse it, tolerating ```json fences. */
export async function aiJson<T>(system: string, user: string, maxTokens = 2000): Promise<T> {
  const raw = await aiComplete(`${system}\nRespond with valid JSON only.`, user, { json: true, maxTokens });
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.search(/[[{]/);
  return JSON.parse(start > 0 ? cleaned.slice(start) : cleaned) as T;
}

export const brandContext = (c: { name: string; industry?: string | null; brandVoice?: string | null; goals?: string | null; website?: string | null }) =>
  [
    `Brand: ${c.name}`,
    c.website && `Website: ${c.website}`,
    c.industry && `Industry: ${c.industry}`,
    c.brandVoice && `Brand voice: ${c.brandVoice}`,
    c.goals && `Marketing goals: ${c.goals}`,
  ]
    .filter(Boolean)
    .join("\n");
