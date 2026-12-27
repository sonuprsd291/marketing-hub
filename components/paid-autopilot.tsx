import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getPaidAutopilot, paidPlatforms, paidThisWeek } from "@/lib/paid-autopilot";
import { Card, Badge } from "./ui";
import { platformOn } from "@/lib/paid-platforms";
import { scheduleLine } from "@/lib/tool-schedules";
import { SubmitButton } from "./client-widgets";
import { savePaidAutopilotAction, runPaidNow } from "@/app/(app)/ads/autopilot-actions/actions";

const TYPE: Record<string, string> = { pacing: "Budget", cpl: "Cost per lead", no_leads: "No leads", ctr: "Click-through", fatigue: "Tired ad", negatives: "Negatives", keywords: "New keywords", organic_overlap: "SEO overlap", seo_topic: "SEO topic" };

/** Ad ideas page: weekly paid checks for one client. Recommend-only until write access is set up. */
export async function PaidAutopilotPanel({ client: c, back }: { client: Client; back: string }) {
  const v = await getPaidAutopilot(c.id);
  const rows: [keyof typeof v, string, string][] = [
    ["budget", "Budget pacing", "Projects month-end spend against the monthly budget in Client setup."],
    ["performance", "Week vs last week", "Cost per lead jumps, spend with no leads, falling click-through, per platform."],
    ["tiredAds", "Tired Meta ads", "Ads seen 3+ times per person whose click-through dropped 25%+."],
    ["searchTerms", "Google search terms", "Wasted terms to add as negatives; converting terms to add as keywords."],
    ["ideas", "AI ad ideas", "3–5 ideas from the last 28 days of data."],
    ["seoBridge", "SEO ↔ paid", "Paid terms you already rank top 3 for (test lower bids); converting terms with no organic ranking become SEO article topics."],
  ];
  const when = await Promise.all(paidPlatforms(c).map(async (p) => ({ ...p, off: !platformOn({ ...v, on: true }, p.id), line: await scheduleLine(p.tool) })));
  return <Card id="paid-autopilot" title="Weekly paid autopilot" className="mt-6">
    <p className="mb-3 text-sm text-slate-600">When checks run (India time): {when.map((p, i) => <span key={p.id}>{i > 0 && "; "}<b>{p.label}</b> {p.off ? "off for this client" : p.line === "Off" ? "off for all clients" : p.line.charAt(0).toLowerCase() + p.line.slice(1)}</span>)}. <Link href="/settings/tools#meta_ads" className="link">Change when</Link>. When they run, each finding lands in <strong>Ad ideas</strong> (SEO topics in SEO ideas). Negatives, new keywords, tired-ad pauses and budget pacing also become changes in <Link href={`/ads/changes?client=${c.id}`} className="link">Ad changes</Link>; what happens to them is set in Paid limits below.</p>
    <form action={savePaidAutopilotAction} className="rounded-xl border border-gray-200 bg-white p-4">
      <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />
      <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><input type="checkbox" name="on" defaultChecked={v.on} /> Run for {c.name}</label>
      <ul className="autopilot-jobs">{rows.map(([k, t, d]) => <li key={k}><label className="flex flex-1 items-start gap-2"><input type="checkbox" name={k} defaultChecked={Boolean(v[k])} className="mt-1" /><span><b>{t}</b><br /><span className="text-xs text-gray-500">{d}</span></span></label></li>)}</ul>
      <div className="mt-3 flex flex-wrap gap-2"><SubmitButton className="btn btn-sm btn-primary" pendingText="Saving…">Save paid autopilot</SubmitButton><SubmitButton formAction={runPaidNow} className="btn btn-sm" pendingText="Checking…">Run checks now</SubmitButton></div>
    </form>
  </Card>;
}

/** Paid overview: this week's findings for one client. */
export async function PaidThisWeek({ clientId }: { clientId: string }) {
  const w = await paidThisWeek(clientId);
  return <section className="this-week mb-6" aria-labelledby="paid-week">
    <div className="this-week-head"><h2 id="paid-week">This week</h2><span>Paid autopilot{w.status ? ` · ${w.status.startsWith("error") ? "error" : "ran"}` : " · not run yet"}</span><Link href={`/clients/${clientId}/edit#paid-autopilot`} className="ml-auto text-sm text-blue-700 hover:underline">Autopilot settings</Link></div>
    {!w.rows.length ? <p className="text-sm text-slate-500">{w.status?.startsWith("error") ? w.status : "No findings yet this week. Turn on the paid autopilot or press Run checks now."}</p> :
      <ul>{w.rows.map((r) => { const f = (r.data as { finding?: { type: string; severity: string }; channel?: string }); return <li key={r.id}><Link href={`/${f.channel === "seo" ? "seo" : "ads"}/opportunities?client=${clientId}`}><Badge tone={f.finding?.severity === "high" ? "red" : f.finding?.severity === "medium" ? "amber" : "gray"}>{TYPE[f.finding?.type ?? ""] ?? "Idea"}</Badge><span className="this-week-detail text-slate-800">{r.title}</span><span aria-hidden className="ml-auto text-slate-400">→</span></Link></li>; })}</ul>}
  </section>;
}
