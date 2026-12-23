// Learning over time: what the team did with AI drafts becomes short per-client lessons that later prompts follow.
// Also the token-saving helpers (compact context, cache keys). Pure: no server imports, so scripts/test-ai-learning.mjs can import it.

export const LEARN_FEATURES = {
  website_copy: "Website titles, descriptions and page text",
  social_post: "Social posts",
  article: "Articles",
  gmb_post: "Google Business posts",
  report_summary: "Report summaries",
  alert_explainer: "Alert explanations",
} as const;
export type LearnFeature = keyof typeof LEARN_FEATURES;
export type Outcome = "approved" | "edited" | "rejected";
export type FeedbackRow = { feature: string; outcome: string; aiText: string; finalText: string; note: string | null; createdAt: Date };
export type Lessons = { rules: string[]; at: string; from: number };

export const clip = (s: string | null | undefined, n: number) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Approved as written, or edited first. Whitespace and case changes don't count as edits. */
export const outcomeOf = (ai: string, final: string): Outcome => (norm(ai) === norm(final) ? "approved" : "edited");

/** Stored text is capped so the table stays small and prompts stay short. */
export const FEEDBACK_TEXT_MAX = 1500;

/** Rebuild a client's lessons for a feature after 3 new decisions, or after any new decision once they are a month old. */
export function needsRebuild(lessons: Lessons | undefined, newSince: number, now = new Date()): boolean {
  if (newSince >= 3) return true;
  if (newSince < 1) return false;
  return !lessons || now.getTime() - new Date(lessons.at).getTime() > 30 * 86400000;
}

/**
 * What a prompt is told about this client's past decisions, kept under ~900 characters.
 * Learned rules when there are some; otherwise the latest raw decisions (edits and rejections teach the most).
 */
export function lessonsBlock(lessons: Lessons | undefined, recent: FeedbackRow[]): string {
  if (lessons?.rules.length) return `What this client's team has taught us (follow these):\n${lessons.rules.slice(0, 8).map((r) => `- ${clip(r, 160)}`).join("\n")}`;
  const useful = recent.filter((r) => r.outcome !== "approved").slice(0, 3);
  if (!useful.length) return "";
  return `What this client's team changed in earlier drafts (learn from it):\n${useful.map((r) => r.outcome === "rejected"
    ? `- Rejected: "${clip(r.aiText, 140)}"${r.note ? ` (reason: ${clip(r.note, 100)})` : ""}`
    : `- We wrote "${clip(r.aiText, 120)}" → team changed it to "${clip(r.finalText, 120)}"`).join("\n")}`;
}

export const LESSONS_SYSTEM = `You turn a marketing team's decisions on AI drafts for ONE client into short rules for future drafts.
Look at what was edited (compare before and after), what was rejected and why, and what was approved as written.
Write 3-8 rules: specific, actionable, about tone, wording, facts to keep, things to avoid, length and format. No rule that only fits one draft. Never include names, phone numbers or emails.
Return JSON {"rules":["..."]}.`;

export function lessonsPrompt(feature: LearnFeature, rows: FeedbackRow[], current: Lessons | undefined): string {
  return [
    `Draft type: ${LEARN_FEATURES[feature]}`,
    current?.rules.length ? `Current rules (keep the ones still supported, drop or fix the rest):\n${current.rules.map((r) => `- ${r}`).join("\n")}` : "Current rules: none",
    `Decisions, newest first:\n${rows.slice(0, 15).map((r) => r.outcome === "edited"
      ? `- EDITED. Before: "${clip(r.aiText, 300)}" After: "${clip(r.finalText, 300)}"`
      : r.outcome === "rejected" ? `- REJECTED: "${clip(r.aiText, 300)}"${r.note ? ` Reason: ${clip(r.note, 160)}` : ""}`
      : `- APPROVED as written: "${clip(r.aiText, 200)}"`).join("\n")}`,
  ].join("\n\n");
}

export function parseLessons(raw: unknown): string[] {
  const rules = (raw as { rules?: unknown })?.rules;
  if (!Array.isArray(rules)) return [];
  return rules.filter((r): r is string => typeof r === "string").map((r) => clip(r, 160)).filter((r) => r.length >= 8 && !/@|\+?\d[\d\s-]{8,}\d/.test(r)).slice(0, 8);
}

// ─── Token savings ───────────────────────────────────────

/** Brand context for small tasks: each profile line capped, at most `maxLines` lines. Cuts the prompt by half or more on rich profiles. */
export function compactLines(lines: string[], maxLines = 8, maxChars = 160): string[] {
  return lines.slice(0, maxLines).map((l) => clip(l, maxChars));
}

/** Stable text for the response-cache key: same request, same key, whatever the whitespace. */
export const cacheKeyText = (system: string, user: string, maxTokens: number, light: boolean) =>
  JSON.stringify([system.replace(/\s+/g, " ").trim(), user.replace(/\s+/g, " ").trim(), maxTokens, light]);

/**
 * Claude reports cache reads and writes apart from fresh input. They bill at 0.1x and 1.25x, so usage is saved
 * as billing-equivalent input tokens: the cost estimate and monthly cap then match what Anthropic charges.
 */
export const billedInputTokens = (fresh: number, cacheRead: number, cacheWrite: number) => Math.round(fresh + cacheRead * 0.1 + cacheWrite * 1.25);
