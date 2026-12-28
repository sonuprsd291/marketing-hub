/**
 * What the SEO overview says: clicks per day, where each phase stands, and what recent changes did. Nothing is shown as
 * a 0 when it is really unknown. Pure (no server imports) so scripts/test-seo-overview.mjs can import it.
 */
import type { PhaseState } from "./seo-sop-steps";

/** Clicks for each day of the chosen dates, up to Google's newest day. A day without data is a gap, not a 0. Null under a week of data: too little to draw. */
export function dailyClicks(days: { date: string; clicks: number }[], range: { start: string; end: string }): { date: string; clicks: number | null }[] | null {
  const mine = new Map(days.filter((d) => d.date >= range.start && d.date <= range.end).map((d) => [d.date, d.clicks]));
  if (mine.size < 7) return null;
  const end = [...mine.keys()].sort().at(-1)!, out: { date: string; clicks: number | null }[] = [];
  for (let t = Date.parse(range.start); t <= Date.parse(end); t += 864e5) { const date = new Date(t).toISOString().slice(0, 10); out.push({ date, clicks: mine.get(date) ?? null }); }
  return out;
}

export type PhaseLine = { key: string; title: string; label: string; tone: "green" | "amber" | "gray"; percent: number | null; text: string };
/** One line per phase: its state, and the first thing still open. */
export function phaseLines(phases: PhaseState[]): PhaseLine[] {
  return phases.map((p) => {
    const items = p.steps.flatMap((s) => s.items), open = items.find((i) => !i.done), few = items.find((i) => i.done && i.left), title = p.phase.title;
    const text = p.status === "done" ? (few ? `Done. ${few.left!.n} left to tidy up: ${few.label}` : "Everything is done.") : open ? `Still open: ${open.label}` : p.phase.what;
    if (p.unchecked) return { key: p.phase.key, title, label: "Not checked", tone: "gray", percent: null, text };
    return { key: p.phase.key, title, label: p.status === "done" ? "Done" : p.done ? `${p.done} of ${p.total}` : "Not started", tone: p.status === "done" ? "green" : p.done ? "amber" : "gray", percent: p.total ? Math.round((p.done / p.total) * 100) : 0, text };
  });
}

/** Pages in Google. Pages Google was never asked about are not "not in Google". */
export function indexedText(rows: { state: string }[], connected: boolean): { value: string; caption: string } {
  const known = rows.filter((r) => r.state === "indexed" || r.state === "not_indexed").length, yes = rows.filter((r) => r.state === "indexed").length, left = rows.length - known;
  if (!connected) return { value: "Not connected", caption: "Connect Search Console to see this" };
  if (!known) return { value: "Not checked", caption: rows.length ? `${rows.length} page${rows.length === 1 ? "" : "s"} in the sitemap, none checked yet` : "No sitemap pages found yet" };
  return { value: `${yes} of ${known}`, caption: `checked pages${left ? ` · ${left} without an answer yet` : ""}` };
}

/** Tracked keywords on page one. Too little data is said, not counted as "not on page one". */
export function pageOneText(rows: { current: number | null; state: string }[], connected: boolean): { value: string; caption: string } {
  const few = rows.filter((r) => r.state === "few").length, known = rows.length - few;
  if (!connected) return { value: "Not connected", caption: "Connect Search Console to see this" };
  if (!rows.length) return { value: "None tracked", caption: "Add keywords in Rankings" };
  if (!known) return { value: "Too little data", caption: `${rows.length} tracked keyword${rows.length === 1 ? "" : "s"}` };
  return { value: `${rows.filter((r) => r.current !== null && Math.round(r.current * 10) / 10 <= 10).length} of ${known}`, caption: `tracked keywords${few ? ` · ${few} with too little data` : ""}` };
}

export type ReleaseLike = { url: string; changedOn: string; freezeUntil: string; endReason?: string | null; ended: boolean; before: number | null; after: number | null; verdict: string | null };
/** What a finished change did, in a few words. */
export function releaseLine(r: ReleaseLike, today: string, day: (iso: string) => string): { label: string; tone: "green" | "red" | "amber" | "gray"; text: string } {
  const clicks = r.before !== null && r.after !== null ? `${r.before} → ${r.after} clicks in 28 days` : "";
  if (r.verdict === "improved") return { label: "Better", tone: "green", text: clicks };
  if (r.verdict === "worse") return { label: "Worse", tone: "red", text: clicks };
  if (r.verdict === "no_change") return { label: "No clear change", tone: "gray", text: clicks };
  if (r.verdict) return { label: "Too little data", tone: "gray", text: clicks };
  if (r.ended) return { label: "Not compared", tone: "gray", text: r.endReason ?? "Replaced by a newer change" };
  return r.freezeUntil >= today ? { label: "Measuring", tone: "amber", text: `Leave it alone until ${day(r.freezeUntil)}` } : { label: "Result soon", tone: "amber", text: "Waiting for Google's final numbers" };
}
