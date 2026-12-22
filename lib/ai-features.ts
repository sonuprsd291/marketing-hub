import "server-only";
import { getSetting, setSetting, isConfigured } from "./settings";
import { parseToggles, featureOn, type AiFeatureId, type AiFeatureToggles } from "./ai-features-rules";

const KEY = "ai_features";

export async function getAiFeatureToggles(): Promise<AiFeatureToggles> {
  return parseToggles(await getSetting(KEY).catch(() => null));
}
export async function saveAiFeatureToggles(t: Record<AiFeatureId, boolean>) {
  await setSetting(KEY, JSON.stringify(t));
}

/** "no_ai" when no provider is connected, "off" when the agency switched the feature off, "on" otherwise. */
export async function aiFeatureState(id: AiFeatureId): Promise<"on" | "off" | "no_ai"> {
  if (!(await isConfigured.ai().catch(() => false))) return "no_ai";
  return featureOn(await getAiFeatureToggles(), id) ? "on" : "off";
}
export const aiFeatureOn = async (id: AiFeatureId) => (await aiFeatureState(id)) === "on";
