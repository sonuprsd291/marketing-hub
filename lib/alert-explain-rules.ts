// Alert explainer: which alerts get an AI "likely why + next step", what the AI is told, and how its answer is checked.
// Pure: no server imports, so scripts/test-alert-explain.mjs can import it.
// The explanation is a suggestion for the team. Reports never use it: only the reason a person adds counts as the real reason.

export type ExplainAlert = { id: string; clientId: string; type: string; severity: string; message: string; day: string; resolved: boolean; note: string | null; aiExplanation: string | null; aiExplainedAt?: Date | null };
export type PastNote = { type: string; message: string; note: string };
export type Explanation = { why: string; next: string; confidence: "low" | "medium" | "high" };

/** Most AI calls the daily job makes for alerts, across all clients. */
export const DAILY_EXPLAIN_CAP = 20;
const RANK: Record<string, number> = { critical: 0, warning: 1 };

/** Open, unexplained warning/critical alerts with no team reason yet, capped. Critical first, then ones never explained (newest first), then the one explained longest ago: a text that changes every day must not keep the others waiting. */
export function pickAlertsToExplain(list: ExplainAlert[], cap = DAILY_EXPLAIN_CAP): ExplainAlert[] {
  const last = (a: ExplainAlert) => a.aiExplainedAt?.getTime() ?? 0;
  return list
    .filter((a) => !a.resolved && !a.note && !a.aiExplanation && a.severity in RANK)
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || last(a) - last(b) || b.day.localeCompare(a.day))
    .slice(0, Math.max(0, cap));
}

/** The alert family ("meta_cpl_spike" → "meta_cpl", "auto_undo:ab12cd34" → "auto_undo"), so past reasons on similar alerts teach the AI. */
export const alertFamily = (type: string) => type.split(":")[0].replace(/_(spike|high|low|drop|stopped|zero_leads|zero)$/, "");

/** Up to `n` reasons the team gave for the same kind of alert, same family first. */
export function pickExamples(alert: { type: string }, past: PastNote[], n = 5): PastNote[] {
  const fam = alertFamily(alert.type);
  const same = past.filter((p) => p.type === alert.type), near = past.filter((p) => p.type !== alert.type && alertFamily(p.type) === fam);
  return [...same, ...near].slice(0, n);
}

export const EXPLAIN_SYSTEM = `You help a marketing agency's team understand an automated alert about one client's marketing.
Give the most likely reason it happened and one next step for the team. Use ONLY the facts given: the alert, the recent changes and the reasons the team gave for similar alerts before. If the facts don't point to a cause, say what to check first and set confidence to "low".
Never claim something happened unless a fact says so. Plain English, no jargon, no names of people.
Return JSON {"why":"one or two sentences","next":"one concrete step","confidence":"low|medium|high"}.`;

export function explainPrompt(a: { message: string; day: string; type: string }, brand: string, changes: string[], examples: PastNote[]): string {
  return [
    brand,
    `Alert (${a.day}): ${a.message}`,
    `Recent changes for this client (last 14 days): ${changes.length ? "\n" + changes.map((c) => `- ${c}`).join("\n") : "none recorded"}`,
    `Reasons the team gave for similar alerts before: ${examples.length ? "\n" + examples.map((e) => `- "${e.message}" → ${e.note}`).join("\n") : "none yet"}`,
  ].join("\n\n");
}

/** Checks the AI answer; returns null when it is unusable so nothing half-formed is shown. */
export function parseExplanation(raw: unknown): Explanation | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const clean = (v: unknown, max: number) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
  const why = clean(r.why, 400), next = clean(r.next, 240);
  if (why.length < 10 || next.length < 5) return null;
  const confidence = r.confidence === "high" || r.confidence === "medium" ? r.confidence : "low";
  return { why, next, confidence };
}

/** Stored as JSON text on the alert. */
export const storeExplanation = (e: Explanation) => JSON.stringify(e);
export function readExplanation(stored: string | null | undefined): Explanation | null {
  if (!stored) return null;
  try { return parseExplanation(JSON.parse(stored)); } catch { return null; }
}
