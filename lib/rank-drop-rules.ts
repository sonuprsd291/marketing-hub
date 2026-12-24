/**
 * The "rankings dropped" alert: which keywords it is about today. It stays open until every keyword has recovered.
 * Pure (no server imports) so scripts/test-seo-worklists.mjs can import it.
 */
import type { AlertRow, Finding } from "./alert-recheck-rules";
import { NOT_SHOWING } from "./seo-number-rules";

export type Drop = { keyword: string; previous: number; current: number | null; live: boolean };
/** One tracked keyword now. known = there was enough data to say where it is. */
export type Now = { keyword: string; current: number | null; known: boolean };

const pack = (keyword: string, previous: number) => `${previous}|${keyword}`;
const unpack = (item: string) => { const m = /^([\d.]+)\|(.+)$/.exec(item); return m ? { previous: Number(m[1]), keyword: m[2] } : null; };
/** Alerts from before the keywords were kept: read them from the words. */
export const fromMessage = (msg: string) => [...msg.matchAll(/“([^”]+)” ([\d.]+) →/g)].map((m) => pack(m[1], Number(m[2])));
/** Back within two places of where it was, or in the top 3. */
export const recovered = (previous: number, now: Now | undefined) => !now || (now.known && now.current !== null && (now.current <= previous + 2 || now.current <= 3));

const CLOSED_BY_PERSON_DAYS = 14;
export function rankDropCheck(row: AlertRow | null, drops: Drop[], table: Now[], where: string, day: string): { finding: Finding | null; still: { items: string[]; message: string } | null; gone: string | null } {
  const now = new Map(table.map((t) => [t.keyword, t])), old = row ? row.evidence?.items ?? fromMessage(row.message) : [], open = row && !row.resolved ? old : [];
  // Someone closed it: the same drop, seen for a few more days in the weekly figures, is not news.
  const handled = new Set(row?.resolved && row.closedHow !== "auto" && Date.parse(day) - Date.parse(row.lastDay ?? row.day) <= CLOSED_BY_PERSON_DAYS * 864e5 ? [...old, ...(row.evidence?.ours ?? [])].map((i) => unpack(i)?.keyword) : []);
  const fresh = drops.filter((d) => !handled.has(d.keyword));
  // The place it fell from is the one noted first: next week's "before" is already the lower place.
  const left = open.map(unpack).filter((x): x is NonNullable<typeof x> => !!x && !recovered(x.previous, now.get(x.keyword)));
  const all = [...left, ...fresh.filter((d) => !left.some((l) => l.keyword === d.keyword)).map((d) => ({ keyword: d.keyword, previous: d.previous }))];
  if (!all.length) return { finding: null, still: null, gone: open.length ? "The keywords are back near their earlier positions, or no longer tracked." : null };
  const say = (x: { keyword: string; previous: number }) => { const d = fresh.find((f) => f.keyword === x.keyword), n = now.get(x.keyword), pos = d ? d.current : n?.current ?? null; return `“${x.keyword}” ${x.previous} → ${pos ?? (d?.live ? "not found" : n && !n.known ? "too little data" : NOT_SHOWING.toLowerCase())}${d?.live ? " (live)" : ""}`; };
  const message = `Google rankings dropped for ${all.length} tracked keyword${all.length === 1 ? "" : "s"}${where}: ${all.slice(0, 5).map(say).join(", ")}${all.length > 5 ? ` and ${all.length - 5} more` : ""}`, items = all.map((x) => pack(x.keyword, x.previous));
  return fresh.length ? { finding: { type: "rank_drop", severity: all.some((x) => x.previous <= 10) ? "warning" : "info", message, evidence: { items } }, still: { items: left.map((x) => pack(x.keyword, x.previous)), message }, gone: null } : { finding: null, still: { items, message }, gone: null };
}
