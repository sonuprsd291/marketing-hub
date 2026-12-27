/** Limits for changes the app makes in ad accounts. Pure: no server imports, so it can be unit-tested. */
import type { AdAction } from "./db/schema";

export type ActionMode = { approve: boolean; live: boolean };
export type PaidLimits = {
  /** Largest budget change per campaign per run, in % of its current daily budget. */
  budgetMaxPct: number;
  /** Never raise budgets so the month's projected spend goes above the monthly budget. */
  keepBelowMonthly: boolean;
  /** Never pause the last running ad in an ad set / ad group. */
  keepOneActiveAd: boolean;
  /** Weekly caps per client. */
  maxPausesPerWeek: number;
  maxNegativesPerWeek: number;
  maxKeywordsPerWeek: number;
  maxBudgetChangesPerWeek: number;
  maxShoppingTitlesPerWeek: number;
  negativeMatch: "EXACT" | "PHRASE";
  keywordMatch: "EXACT" | "PHRASE" | "BROAD";
  modes: Record<AdAction, ActionMode>;
};

/** Which switches each action may use. Budget changes can be auto-approved (one click to apply) but never applied by themselves; new ads always wait for you. */
export const ALLOWED: Record<AdAction, { approve: boolean; live: boolean }> = {
  pause_ad: { approve: true, live: true },
  turn_on: { approve: false, live: false },
  add_negatives: { approve: true, live: true },
  add_keywords: { approve: true, live: true },
  budget_change: { approve: true, live: false },
  create_ad: { approve: false, live: false },
  shopping_title: { approve: false, live: false },
};
export const ACTION_LABEL: Record<AdAction, string> = { pause_ad: "Pause ads", turn_on: "Turn ads back on", add_negatives: "Add negative keywords", add_keywords: "Add keywords", budget_change: "Change budgets", create_ad: "Create new ad (paused)", shopping_title: "Improve Shopping title" };

const off = { approve: false, live: false };
export const DEFAULT_LIMITS: PaidLimits = {
  budgetMaxPct: 20, keepBelowMonthly: true, keepOneActiveAd: true,
  maxPausesPerWeek: 5, maxNegativesPerWeek: 30, maxKeywordsPerWeek: 20, maxBudgetChangesPerWeek: 2, maxShoppingTitlesPerWeek: 50,
  negativeMatch: "EXACT", keywordMatch: "PHRASE",
  modes: { pause_ad: off, turn_on: off, add_negatives: off, add_keywords: off, budget_change: off, create_ad: off, shopping_title: off },
};

const num = (v: unknown, d: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d; };
export function parseLimits(raw: string | null | undefined): PaidLimits {
  let v: Partial<PaidLimits> = {};
  try { v = JSON.parse(raw ?? "{}"); } catch { /* defaults */ }
  const d = DEFAULT_LIMITS;
  const modes = Object.fromEntries((Object.keys(ALLOWED) as AdAction[]).map((a) => {
    const m = v.modes?.[a] ?? off, allow = ALLOWED[a];
    const live = allow.live && m.live === true;
    return [a, { approve: allow.approve && (m.approve === true || live), live }];
  })) as Record<AdAction, ActionMode>;
  return {
    budgetMaxPct: num(v.budgetMaxPct, d.budgetMaxPct, 1, 100),
    keepBelowMonthly: v.keepBelowMonthly !== false,
    keepOneActiveAd: v.keepOneActiveAd !== false,
    maxPausesPerWeek: num(v.maxPausesPerWeek, d.maxPausesPerWeek, 0, 50),
    maxNegativesPerWeek: num(v.maxNegativesPerWeek, d.maxNegativesPerWeek, 0, 500),
    maxKeywordsPerWeek: num(v.maxKeywordsPerWeek, d.maxKeywordsPerWeek, 0, 500),
    maxBudgetChangesPerWeek: num(v.maxBudgetChangesPerWeek, d.maxBudgetChangesPerWeek, 0, 20),
    maxShoppingTitlesPerWeek: num(v.maxShoppingTitlesPerWeek, d.maxShoppingTitlesPerWeek, 0, 500),
    negativeMatch: v.negativeMatch === "PHRASE" ? "PHRASE" : "EXACT",
    keywordMatch: v.keywordMatch === "EXACT" || v.keywordMatch === "BROAD" ? v.keywordMatch : "PHRASE",
    modes,
  };
}

/** New daily budget kept within ±maxPct of the current one. Amounts in the platform's minor unit (paise / micros). */
export function clampBudget(current: number, proposed: number, maxPct: number) {
  const lo = current * (1 - maxPct / 100), hi = current * (1 + maxPct / 100);
  return Math.round(Math.min(hi, Math.max(lo, proposed)));
}

/**
 * Budget factor for pacing: scale daily budgets so the month lands on the monthly budget, limited to ±maxPct,
 * and never above budget/projected when keepBelowMonthly is on.
 */
export function pacingFactor(projected: number, budget: number, maxPct: number, keepBelowMonthly: boolean) {
  if (!projected || !budget) return 1;
  let f = budget / projected;
  if (keepBelowMonthly) f = Math.min(f, budget / projected);
  // The ±maxPct limit always wins, even if that leaves the month slightly over plan.
  f = Math.min(1 + maxPct / 100, Math.max(1 - maxPct / 100, f));
  return Math.round(f * 1000) / 1000;
}

/** How many items this action changes (counts toward the weekly cap). */
export const changeSize = (action: AdAction, target: Record<string, unknown>) => action === "add_negatives" || action === "add_keywords" ? ((target.terms as unknown[]) ?? []).length : 1;
export const weeklyCap = (l: PaidLimits, action: AdAction) => action === "pause_ad" ? l.maxPausesPerWeek : action === "add_negatives" ? l.maxNegativesPerWeek : action === "add_keywords" ? l.maxKeywordsPerWeek : action === "budget_change" ? l.maxBudgetChangesPerWeek : action === "shopping_title" ? l.maxShoppingTitlesPerWeek : 10;
