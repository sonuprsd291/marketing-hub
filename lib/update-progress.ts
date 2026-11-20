/** Pure helpers for the Settings > Updates progress card (no server imports, unit-tested). */
export type UpdateStage = "idle" | "queued" | "starting" | "building" | "restarting" | "done" | "error";
export type RawStatus = { state: "current" | "available" | "updating" | "error"; message: string; current: string; latest: string; behind: number; latestTitle: string; checkedAt: string; stage?: string; startedAt?: string; target?: string };
export type UpdateProgress = { stage: UpdateStage; startedAt: string | null; elapsedSec: number; slow: boolean; current: string; latest: string; target: string; behind: number; latestTitle: string; message: string; checkedAt: string };
export const STAGES: { key: UpdateStage; label: string }[] = [
  { key: "queued", label: "Queued" }, { key: "starting", label: "Starting" }, { key: "building", label: "Backing up and building" }, { key: "restarting", label: "Restarting" }, { key: "done", label: "Done" },
];
export const SLOW_AFTER_SEC = 12 * 60;
const KNOWN = new Set(["starting", "building", "restarting"]);
/** requestAt: ISO time from the "request" file (the button was pressed but the server hasn't picked it up yet). */
export function deriveProgress(s: RawStatus, requestAt: string | null, now = Date.now()): UpdateProgress {
  let stage: UpdateStage = "idle", startedAt: string | null = null;
  if (s.state === "updating") { stage = (KNOWN.has(String(s.stage)) ? s.stage : "starting") as UpdateStage; startedAt = s.startedAt || requestAt; }
  else if (requestAt && s.behind > 0) { stage = "queued"; startedAt = requestAt; }
  else if (s.state === "error") { stage = "error"; startedAt = s.startedAt || null; }
  const t = startedAt ? Date.parse(startedAt) : NaN;
  const elapsedSec = Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 1000)) : 0;
  const active = stage === "queued" || KNOWN.has(stage);
  return { stage, startedAt, elapsedSec, slow: active && elapsedSec > SLOW_AFTER_SEC, current: s.current, latest: s.latest, target: s.target || s.latest, behind: s.behind, latestTitle: s.latestTitle, message: s.message, checkedAt: s.checkedAt };
}
export const isActive = (stage: UpdateStage) => stage === "queued" || KNOWN.has(stage);
/** The client saw an active update earlier; it is finished once the server reports itself current again. */
export const isFinished = (seenActive: boolean, p: UpdateProgress) => seenActive && p.stage === "idle" && p.behind === 0;
export const fmtElapsed = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
