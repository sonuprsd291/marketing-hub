/** The agency's monthly cycle for one client: plan → work → approve → report. Pure (no server imports) so scripts/test-month-cycle.mjs can import it. */
import type { ServiceId } from "./client-services";

export type StepState = "done" | "now" | "todo";
export type CycleStep = { key: "plan" | "work" | "approve" | "report"; label: string; state: StepState; text: string; short: string; late?: boolean };
export type ReportState = "sent" | "draft" | "failed" | null;

export type CycleInput = {
  /** "December" */
  month: string;
  /** "November": the month the monthly report covers. */
  reportMonth: string;
  /** Tasks due this month (not cancelled). */
  planned: number;
  done: number;
  overdue: number;
  /** Website, ad, report, idea and social items waiting for approval. */
  waiting: number;
  report: ReportState;
};

export function monthCycle(i: CycleInput): CycleStep[] {
  const tasks = (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`;
  const plan: CycleStep = i.planned
    ? { key: "plan", label: "Plan", state: "done", text: `${tasks(i.planned)} planned for ${i.month}`, short: `${tasks(i.planned)} planned` }
    : { key: "plan", label: "Plan", state: "now", text: `No work planned for ${i.month} yet`, short: "Not planned" };
  const work: CycleStep = !i.planned
    ? { key: "work", label: "Work", state: "todo", text: "Starts once the month is planned", short: "—" }
    : i.done >= i.planned && !i.overdue
      ? { key: "work", label: "Work", state: "done", text: `All ${i.planned} done`, short: "All done" }
      : { key: "work", label: "Work", state: "now", text: `${i.done} of ${i.planned} done${i.overdue ? ` · ${i.overdue} overdue` : ""}`, short: i.overdue ? `${i.overdue} overdue` : `${i.done} of ${i.planned} done`, late: i.overdue > 0 };
  const approve: CycleStep = i.waiting
    ? { key: "approve", label: "Approve", state: "now", text: `${i.waiting} waiting for a yes or no`, short: `${i.waiting} waiting` }
    : { key: "approve", label: "Approve", state: "done", text: "Nothing waiting", short: "Clear" };
  const report: CycleStep =
    i.report === "sent" ? { key: "report", label: "Report", state: "done", text: `${i.reportMonth} report sent`, short: "Sent" }
    : i.report === "draft" ? { key: "report", label: "Report", state: "now", text: `${i.reportMonth} report ready to check and send`, short: "Ready to send" }
    : i.report === "failed" ? { key: "report", label: "Report", state: "now", text: `${i.reportMonth} report didn't send`, short: "Didn't send", late: true }
    : { key: "report", label: "Report", state: "now", text: `${i.reportMonth} report not created yet`, short: "Not created" };
  return [plan, work, approve, report];
}

/** Share of the cycle finished, 0–100. */
export const cycleProgress = (steps: CycleStep[]) => Math.round((steps.filter((s) => s.state === "done").length / steps.length) * 100);

/** Monthly templates for the services a client buys; reporting always; onboarding for a brand-new client. */
export function packsForServices(services: ServiceId[], isNew: boolean): string[] {
  return [
    isNew && "onboarding",
    services.includes("seo") && "seo_monthly",
    services.includes("social") && "social_monthly",
    services.includes("google_ads") && "google_ads_monthly",
    services.includes("meta_ads") && "meta_ads_monthly",
    "reporting_monthly",
  ].filter((k): k is string => !!k);
}

/** Drop template rows the client already has this month (same title and service), so planning twice never doubles the work. */
export function withoutDuplicates<T extends { title: string; service: string }>(rows: T[], existing: { title: string; service: string }[]) {
  const key = (r: { title: string; service: string }) => `${r.title.trim().toLowerCase()}|${r.service}`;
  const have = new Set(existing.map(key));
  const seen = new Set<string>();
  return rows.filter((r) => { const k = key(r); if (have.has(k) || seen.has(k)) return false; seen.add(k); return true; });
}

/** Planning part-way through a month: dates already gone move to today, so nothing starts life overdue. */
export const notBefore = <T extends { dueDate: string | null }>(rows: T[], today: string) => rows.map((r) => (r.dueDate && r.dueDate < today ? { ...r, dueDate: today } : r));
