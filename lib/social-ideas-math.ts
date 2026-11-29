/** Scoring for social ideas: what to make first. */

export type IdeaScores = { relevance: number; trend: number; hook: number; shareability: number; proof: number; effort: number };
export const SCORE_LABEL: Record<keyof IdeaScores, string> = { relevance: "Relevance", trend: "Trend timing", hook: "Hook", shareability: "Save / share", proof: "Proof", effort: "Effort" };
const clamp = (v: unknown) => Math.min(5, Math.max(1, Math.round(Number(v) || 1)));
export const cleanScores = (s: Partial<Record<keyof IdeaScores, unknown>> | undefined): IdeaScores => ({ relevance: clamp(s?.relevance), trend: clamp(s?.trend), hook: clamp(s?.hook), shareability: clamp(s?.shareability), proof: clamp(s?.proof), effort: clamp(s?.effort) });

/** 0–100. Relevance 25, trend timing 20, hook 20, save/share 20, proof 15; each extra effort point takes 5% off. */
export function ideaScore(s: IdeaScores) {
  const base = (s.relevance * 25 + s.trend * 20 + s.hook * 20 + s.shareability * 20 + s.proof * 15) / 5;
  return Math.round(base * (1 - (s.effort - 1) * 0.05));
}

export const FORMATS = ["Reel", "Carousel", "Image", "Story"] as const;
export const SOURCES = { own: "Your best posts", competitor: "Competitors", youtube: "YouTube", search: "Google searches", festival: "Festival / day", news: "News" } as const;
export type IdeaSource = keyof typeof SOURCES;

/** Suggested post date: the AI's date if it is in the next 30 days, else the next free day from tomorrow. */
export function pickDate(suggested: string | undefined, today: string, taken: Set<string>) {
  const ok = suggested && /^\d{4}-\d{2}-\d{2}$/.test(suggested) && suggested > today && suggested <= addDays(today, 30);
  if (ok && !taken.has(suggested!)) return suggested!;
  for (let i = 1; i <= 60; i++) { const d = addDays(ok ? suggested! : today, ok ? i - 1 : i); if (!taken.has(d)) return d; }
  return addDays(today, 1);
}
export const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const sameIdea = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
