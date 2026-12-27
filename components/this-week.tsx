import Link from "@/components/client-link";
import { thisWeek } from "@/lib/this-week";
import { scheduleLine } from "@/lib/tool-schedules";
import { Badge } from "@/components/ui";

const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** "This week" for one client: every weekly job and what came out of it, each linked to its tool. */
export async function ThisWeek({ clientId }: { clientId: string }) {
  const [w, when] = await Promise.all([thisWeek({ id: clientId }), scheduleLine("seo_autopilot")]);
  return <section className="this-week" aria-labelledby="this-week-title">
    <div className="this-week-head"><h2 id="this-week-title">This week</h2><span>Since Monday {fmt(w.week)} · autopilot {when === "Off" ? "is off for all clients" : `runs ${when.charAt(0).toLowerCase()}${when.slice(1)}`}</span><Link href={`/clients/${clientId}/edit#autopilot`} className="ml-auto text-sm text-blue-700 hover:underline">Autopilot settings</Link></div>
    {!w.lines.length ? <p className="text-sm text-slate-500">Nothing has run yet this week. Turn on jobs in Autopilot settings, or work through the steps above.</p> :
      <ul>{w.lines.map((l) => <li key={l.job}><Link href={`${l.href}${l.href.includes("?") ? "&" : "?"}client=${clientId}`}><span className="this-week-label">{l.label}</span><Badge tone={l.tone}>{l.status}</Badge><span className="this-week-detail">{l.detail}</span><span aria-hidden className="ml-auto text-slate-400">→</span></Link></li>)}</ul>}
    {w.undone.length > 0 && <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"><strong>Auto-undo this week:</strong> {w.undone.join(" ")}</div>}
  </section>;
}
