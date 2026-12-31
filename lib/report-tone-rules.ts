// Report tone: which movements the client summary leads with, which it reframes, which it leaves to the numbers table.
// Pure logic (no server imports) so scripts/test-report-tone.mjs can import it.
import type { ReportData } from "./jobs/reports";
import { empty } from "./report-data-rules";
import { clientNumbers } from "./report-plain-rules";

type T = { clicks: number; impressions: number; sessions: number; conversions: number; spend: number; leads: number; revenue: number; purchases: number; purchaseRevenue: number };
type Block = { cur: T; prev: T };
type Local = { calls: number; directions: number; websiteClicks: number };
export type ToneData = {
  client: { businessType?: string };
  seo?: Block; analytics?: Block; ecommerce?: Block; meta?: Block; googleAds?: Block;
  local?: { cur: Local; prev: Local | null };
  businesses?: { name: string; data: ToneData }[];
};
export type Signal = { label: string; cur: number; prev: number; change: number; key: boolean; lowerIsBetter?: boolean };
export type ToneSignals = { wins: Signal[]; minor: Signal[]; major: Signal[] };

/** A key metric that got this much worse is never left out of the client text. */
export const MAJOR_DROP = 15;
/** Below these previous-period values a swing is noise, so it is never called major. */
const MIN_BASE: Record<string, number> = { clicks: 20, sessions: 50, conversions: 3, leads: 3, purchases: 3, revenue: 1, purchaseRevenue: 1, cpl: 1, calls: 10, directions: 10 };

const pctChange = (cur: number, prev: number) => prev > 0 ? ((cur - prev) / prev) * 100 : null;
/** Without data in one of the two periods there is nothing to compare: never a win, a dip or a drop. */
const comparable = (b: Block | undefined): b is Block => !!b && !empty(b.cur) && !empty(b.prev);

function blockSignals(d: ToneData, prefix: string): { out: (Signal & { base: string })[]; combos: Signal[] } {
  const out: (Signal & { base: string })[] = [], combos: Signal[] = [];
  const add = (label: string, base: string, cur: number, prev: number, key: boolean, lowerIsBetter = false) => {
    const c = pctChange(cur, prev);
    if (c === null || Math.abs(c) < 0.5) return;
    out.push({ label: prefix + label, base, cur, prev, change: c, key, lowerIsBetter });
  };
  const ecom = d.client.businessType === "ecommerce";
  if (comparable(d.seo)) { add("Organic search clicks", "clicks", d.seo.cur.clicks, d.seo.prev.clicks, true); add("Organic search impressions", "impressions", d.seo.cur.impressions, d.seo.prev.impressions, false); }
  if (d.local?.prev) { const { cur, prev } = d.local; add("Calls from the Google profile", "calls", cur.calls, prev.calls, true); add("Direction requests from the Google profile", "directions", cur.directions, prev.directions, true); add("Website clicks from the Google profile", "websiteClicks", cur.websiteClicks, prev.websiteClicks, false); }
  if (comparable(d.analytics)) { add("Website sessions", "sessions", d.analytics.cur.sessions, d.analytics.prev.sessions, false); add("Website key events", "conversions", d.analytics.cur.conversions, d.analytics.prev.conversions, true); }
  if (comparable(d.ecommerce)) { add("Purchases", "purchases", d.ecommerce.cur.purchases, d.ecommerce.prev.purchases, true); add("Purchase revenue", "purchaseRevenue", d.ecommerce.cur.purchaseRevenue, d.ecommerce.prev.purchaseRevenue, true); }
  for (const [name, b] of [["Meta Ads", d.meta], ["Google Ads", d.googleAds]] as const) {
    if (!comparable(b)) continue;
    if (ecom) { add(`${name} purchases`, "purchases", b.cur.purchases, b.prev.purchases, true); add(`${name} purchase value`, "purchaseRevenue", b.cur.purchaseRevenue, b.prev.purchaseRevenue, true); continue; }
    add(`${name} leads`, "leads", b.cur.leads, b.prev.leads, true);
    if (b.cur.leads > 0 && b.prev.leads > 0) add(`${name} cost per lead`, "cpl", b.cur.spend / b.cur.leads, b.prev.spend / b.prev.leads, true, true);
    const s = pctChange(b.cur.spend, b.prev.spend), l = pctChange(b.cur.leads, b.prev.leads);
    if (s !== null && l !== null && s >= 10 && l <= -MAJOR_DROP && b.prev.leads >= MIN_BASE.leads) combos.push({ label: `${prefix}${name}: spend up while leads fell`, cur: b.cur.leads, prev: b.prev.leads, change: l, key: true });
  }
  return { out, combos };
}

/** Splits every movement into wins (lead with them), minor dips (numbers table only) and major drops (mentioned once, as what we're improving). */
export function toneSignals(d: ToneData): ToneSignals {
  const parts = d.businesses?.length ? d.businesses.map((b) => blockSignals({ ...b.data, client: { ...d.client, ...b.data.client } }, `${b.name}: `)) : [blockSignals(d, "")];
  const all = parts.flatMap((p) => p.out), combos = parts.flatMap((p) => p.combos);
  const worse = (s: Signal) => s.lowerIsBetter ? s.change > 0 : s.change < 0;
  const wins = all.filter((s) => !worse(s)).sort((a, b) => Number(b.key) - Number(a.key) || Math.abs(b.change) - Math.abs(a.change));
  const major: Signal[] = [], minor: Signal[] = [];
  for (const s of all.filter(worse)) {
    const big = s.key && Math.abs(s.change) >= MAJOR_DROP && s.prev >= (MIN_BASE[s.base] ?? 0);
    (big ? major : minor).push(s);
  }
  major.push(...combos);
  return { wins, minor, major };
}

const fmt = (s: Signal) => `${s.label} ${s.change >= 0 ? "+" : "−"}${Math.abs(s.change).toFixed(1)}%`;

/** Instructions added to the client prompt so the AI knows what to lead with, what to reframe and what to leave out. */
export function toneBrief(t: ToneSignals): string {
  return [
    `LEAD WITH THESE (strongest first): ${t.wins.length ? t.wins.slice(0, 6).map(fmt).join("; ") : "none; lead with the work delivered and what it sets up"}.`,
    `MENTION EACH OF THESE ONCE, under "What we're improving", as what we are doing about it and the result we expect (never hide them, never soften the number): ${t.major.length ? t.major.map(fmt).join("; ") : "none"}.`,
    `LEAVE THESE OUT OF THE TEXT (they stay in the numbers table): ${t.minor.length ? t.minor.map(fmt).join("; ") : "none"}.`,
  ].join("\n");
}

/** The words the client's numbers and tables use for the same things. */
const PLAIN = [["Organic search clicks", "Clicks from Google"], ["Organic search impressions", "Times shown on Google"], ["Website sessions", "Website visits"], ["Website key events", "Website goal completions"], ["Ads leads", "Ads enquiries"], ["cost per lead", "cost per enquiry"], ["while leads fell", "while enquiries fell"]];
const plainLabel = (text: string) => PLAIN.reduce((s, [label, plain]) => s.replace(label, plain), text);

/**
 * Client summary when AI is off or fails: wins first, then the numbers, then each big drop with our next step. It takes the
 * report itself, never lines written for the AI, so an instruction or an internal alert can't end up in front of a client.
 */
export function clientFallback(t: ToneSignals, d: ReportData): string {
  const out: string[] = [], period = d.type === "weekly" ? "week" : "month";
  if (t.wins.length) out.push(`### Wins\n${t.wins.slice(0, 4).map((s) => `- ${plainLabel(fmt(s))}`).join("\n")}`);
  out.push(`### Performance summary\n${clientNumbers(d)}`);
  if (t.major.length) out.push(`### What we're improving\n${t.major.map((s) => `- ${plainLabel(s.label)}: we're working on this next ${period} and will report the result.`).join("\n")}`);
  out.push(`### Next ${period}\n- We'll keep building on what worked above and report back next ${period}.`);
  return out.join("\n\n");
}

/** Team-only brief when AI is off: every metric that got worse, biggest first. Never sent to the client. */
export function teamFallback(t: ToneSignals): string {
  const bad = [...t.major, ...t.minor];
  if (!bad.length) return "### Team view\n- Nothing got worse in the figures we have for this period.";
  return [
    "### Big drops (the client report mentions these once, as what we're improving)",
    ...(t.major.length ? t.major.map((s) => `- ${fmt(s)}`) : ["- None"]),
    "",
    "### Smaller dips (left out of the client text, still in the numbers table)",
    ...(t.minor.length ? t.minor.map((s) => `- ${fmt(s)}`) : ["- None"]),
  ].join("\n");
}
