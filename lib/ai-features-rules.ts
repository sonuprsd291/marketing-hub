// The AI features the Hub runs on its own (background jobs that spend AI credit without anyone clicking).
// Each can be switched off in Settings → AI. Features a person starts by clicking are always on once AI is connected.
// Pure: no server imports, so scripts/test-ai-features.mjs can import it.

export const AI_FEATURES = [
  { id: "alert_explainer", label: "Alert explainer", unlocks: "Every new alert gets a likely reason and one next step, learned from the reasons your team adds.", where: "Today → Alerts" },
  { id: "learning", label: "Learning from your team", unlocks: "Each week, what your team approved, edited or rejected becomes short rules per client that every later draft follows.", where: "Clients → AI lessons" },
  { id: "report_team_brief", label: "Team brief on reports", unlocks: "Each report gets a blunt team-only brief: every drop, likely causes, wasted spend and client risk.", where: "Reports → Team view" },
  { id: "report_summary", label: "Report summaries", unlocks: "Reports open with a written summary: wins, what we're improving and next steps.", where: "Reports" },
  { id: "seo_ideas", label: "Weekly SEO ideas", unlocks: "Weekly title, article and refresh ideas written from Search Console data.", where: "SEO → Ideas" },
  { id: "paid_ideas", label: "Weekly paid-ads ideas", unlocks: "Weekly paid-ads opportunities written from campaign data.", where: "Ads → Ideas" },
  { id: "product_seo", label: "Weekly product pages", unlocks: "Weekly product title and description drafts for online stores.", where: "SEO → Product pages" },
] as const;

export type AiFeatureId = typeof AI_FEATURES[number]["id"];
export type AiFeatureToggles = Partial<Record<AiFeatureId, boolean>>;
export const AI_FEATURE_IDS = AI_FEATURES.map((f) => f.id) as AiFeatureId[];

export const isAiFeature = (id: unknown): id is AiFeatureId => typeof id === "string" && (AI_FEATURE_IDS as string[]).includes(id);

/** Saved toggles; anything missing or unreadable is on, so a new feature works as soon as AI is connected. */
export function parseToggles(raw: string | null | undefined): AiFeatureToggles {
  let v: unknown;
  try { v = JSON.parse(raw ?? "{}"); } catch { return {}; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: AiFeatureToggles = {};
  for (const [k, on] of Object.entries(v)) if (isAiFeature(k) && typeof on === "boolean") out[k] = on;
  return out;
}

export const featureOn = (toggles: AiFeatureToggles, id: AiFeatureId) => toggles[id] !== false;

/** From the Settings form: a ticked box means on; every known feature is saved either way. */
export function togglesFromForm(ticked: string[]): Record<AiFeatureId, boolean> {
  return Object.fromEntries(AI_FEATURE_IDS.map((id) => [id, ticked.includes(id)])) as Record<AiFeatureId, boolean>;
}

/** Plain copy for the card shown when AI is not connected or the feature is off. */
export function lockedCopy(id: AiFeatureId, state: "no_ai" | "off"): { title: string; body: string } {
  const f = AI_FEATURES.find((x) => x.id === id)!;
  return state === "no_ai"
    ? { title: `Unlock ${f.label.toLowerCase()} with AI`, body: `${f.unlocks} Add an AI provider in Settings → AI to turn it on.` }
    : { title: `${f.label} is off`, body: `${f.unlocks} Turn it back on in Settings → AI.` };
}
