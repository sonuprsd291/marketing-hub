import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getSetting, setSetting } from "./settings";

export type AiConfig = { enabled: boolean; apiKey: string; baseUrl: string; model: string };
export type EmailConfig = { enabled: boolean; host: string; port: number; user: string; password: string; from: string };

export type BingConfig = { apiKey: string };
export type AiPreset = "gemini" | "groq" | "openrouter" | "openai" | "ollama" | "custom";
export type AiProvider = {
  id: string; label: string; preset: AiPreset; tier: "free" | "paid"; priority: number; enabled: boolean; apiKey: string; baseUrl: string; model: string;
  /** US dollars per 1 million input / output tokens, for the cost estimate (paid providers). */
  priceIn?: number; priceOut?: number;
  /** Stop using this paid provider for the rest of the month once its estimated cost reaches this (US dollars). */
  monthlyCapUsd?: number;
  /** OpenAI organisation Admin key, only to read the real billed cost. Never used for requests. */
  adminKey?: string;
};
type AiStore = Partial<AiConfig> & { providers?: AiProvider[] };
export const AI_PRESETS: Record<AiPreset, { label: string; baseUrl: string; model: string; tier: "free" | "paid" }> = {
  gemini: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash", tier: "free" },
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", tier: "free" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "meta-llama/llama-3.3-70b-instruct:free", tier: "free" },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", tier: "paid" },
  ollama: { label: "Local Ollama", baseUrl: "http://127.0.0.1:11434/v1", model: "gemma3:4b", tier: "free" },
  custom: { label: "Custom (OpenAI-compatible)", baseUrl: "", model: "", tier: "free" },
};
export const isLocalUrl = (url: string) => { try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname); } catch { return false; } };
export const presetFor = (baseUrl: string): AiPreset => (Object.entries(AI_PRESETS).find(([k, v]) => k !== "custom" && v.baseUrl && baseUrl.replace(/\/+$/, "").startsWith(v.baseUrl.replace(/\/+$/, "")))?.[0] as AiPreset | undefined) ?? "custom";

type Service = "ai" | "email" | "bing" | "youtube" | "linkedin";
function encryptionKey(service: Service) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters to save credentials.");
  return createHash("sha256").update(`marketing-hub:${service}-config:${secret}`).digest();
}

async function read<T>(service: Service): Promise<Partial<T>> {
  const value = await getSetting(`${service}_connection_config`);
  if (!value) return {};
  const [version, iv, tag, body] = value.split(":");
  if (version !== "v1" || !iv || !tag || !body) throw new Error(`Saved ${service} settings are invalid.`);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(service), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8"));
}

async function write(service: Service, config: AiConfig | AiStore | EmailConfig | BingConfig | { apiKey: string } | LinkedinConfig) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(service), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(config), "utf8"), cipher.final()]);
  await setSetting(`${service}_connection_config`, ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":"));
}

export async function getAiConfig(): Promise<AiConfig> {
  const saved = await read<AiStore>("ai");
  if (saved.providers) {
    const list = sortProviders(saved.providers), first = list.find(providerReady) ?? list[0];
    return { enabled: (saved.enabled ?? true) && Boolean(first?.enabled), apiKey: first?.apiKey ?? "", baseUrl: first?.baseUrl ?? "", model: first?.model ?? "" };
  }
  return {
    enabled: saved.enabled ?? true,
    apiKey: saved.apiKey ?? process.env.AI_API_KEY ?? "",
    baseUrl: saved.baseUrl ?? process.env.AI_BASE_URL ?? "https://openrouter.ai/api/v1",
    model: saved.model ?? process.env.AI_MODEL ?? "google/gemini-2.5-flash",
  };
}

const sortProviders = (list: AiProvider[]) => list.map((p, i) => ({ p, i })).sort((a, b) => (a.p.tier === b.p.tier ? 0 : a.p.tier === "free" ? -1 : 1) || a.p.priority - b.p.priority || a.i - b.i).map(x => x.p);
export const providerReady = (p: Pick<AiProvider, "enabled" | "apiKey" | "baseUrl" | "model">) => Boolean(p.enabled && p.baseUrl && p.model && (p.apiKey || isLocalUrl(p.baseUrl)));
/** Providers in call order: free ones first, paid ones last as a fallback. Legacy single-provider settings are read as one provider. */
export async function getAiProviders(): Promise<{ enabled: boolean; providers: AiProvider[] }> {
  const saved = await read<AiStore>("ai");
  if (saved.providers) return { enabled: saved.enabled ?? true, providers: sortProviders(saved.providers) };
  const legacy = await getAiConfig();
  const preset = presetFor(legacy.baseUrl);
  return { enabled: legacy.enabled, providers: [{ id: "default", label: AI_PRESETS[preset].label, preset, tier: AI_PRESETS[preset].tier, priority: 1, enabled: true, apiKey: legacy.apiKey, baseUrl: legacy.baseUrl, model: legacy.model }] };
}
export const saveAiProviders = (enabled: boolean, providers: AiProvider[]) => write("ai", { enabled, providers });

export async function getEmailConfig(): Promise<EmailConfig> {
  const saved = await read<EmailConfig>("email");
  return {
    enabled: saved.enabled ?? true,
    host: saved.host ?? process.env.SMTP_HOST ?? "",
    port: saved.port ?? Number(process.env.SMTP_PORT || 587),
    user: saved.user ?? process.env.SMTP_USER ?? "",
    password: saved.password ?? process.env.SMTP_PASS ?? "",
    from: saved.from ?? process.env.SMTP_FROM ?? process.env.SMTP_USER ?? "",
  };
}

export const saveAiConfig = (config: AiConfig) => write("ai", config);
export const saveEmailConfig = (config: EmailConfig) => write("email", config);
export const aiReady = (config: AiConfig) => Boolean(config.enabled && config.baseUrl && config.model && (config.apiKey || isLocalUrl(config.baseUrl)));
export const emailReady = (config: EmailConfig) => Boolean(config.enabled && config.host && config.port && config.user && config.password && config.from);

export async function getBingKey(): Promise<string> {
  try { return (await read<BingConfig>("bing")).apiKey ?? process.env.BING_WEBMASTER_API_KEY ?? ""; } catch { return process.env.BING_WEBMASTER_API_KEY ?? ""; }
}
export async function saveBingKey(apiKey: string) { await write("bing", { apiKey }); }

/** YouTube Data API key, used only to read public video trends for social ideas. */
export async function getYoutubeKey(): Promise<string> {
  try { return (await read<{ apiKey: string }>("youtube")).apiKey ?? process.env.YOUTUBE_API_KEY ?? ""; } catch { return process.env.YOUTUBE_API_KEY ?? ""; }
}
export async function saveYoutubeKey(apiKey: string) { await write("youtube", { apiKey }); }

/** LinkedIn app (Community Management API) and the agency's sign-in, all encrypted together. */
export type LinkedinConfig = { clientId?: string; clientSecret?: string; accessToken?: string; refreshToken?: string; expiresAt?: string; refreshExpiresAt?: string; name?: string };
export async function getLinkedinConfig(): Promise<LinkedinConfig> {
  try { return await read<LinkedinConfig>("linkedin"); } catch { return {}; }
}
export async function saveLinkedinConfig(patch: LinkedinConfig) { await write("linkedin", { ...(await getLinkedinConfig()), ...patch }); }
export async function clearLinkedinSignIn() { const c = await getLinkedinConfig(); await write("linkedin", { clientId: c.clientId, clientSecret: c.clientSecret }); }
