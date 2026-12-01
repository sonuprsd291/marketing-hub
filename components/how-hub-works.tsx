import Link from "@/components/client-link";
import { weeklySwitches } from "@/lib/weekly-flow";
import { weeklyFlow } from "@/lib/weekly-flow-policy";
import type { Client } from "@/lib/db";

const STEPS = [
  { n: 1, title: "Every day, 07:00", body: "Fresh data comes in for every active client: Search Console, GA4, Bing, rankings, Google and Meta Ads, store orders, leads, Google Business, Merchant Center, LinkedIn. Problems become alerts." },
  { n: 2, title: "Monday, from 09:00", body: "Weekly reports and tasks are made from that saved data. Nothing new is fetched for them, so if a client's daily sync failed, their week is thin. Autopilot tasks arrive one per client every 15 minutes." },
  { n: 3, title: "You approve", body: "Website, ad and social changes wait for you in To approve, Paid changes or the calendar. Ideas wait in SEO ideas and Social ideas. Only jobs you set to auto-approve or auto go-live skip this." },
  { n: 4, title: "Goes live, then measured", body: "Approved changes go out within 15 minutes and are checked on the live page. Results are measured daily; an automatic change is undone if its page loses 30% or more clicks in 14 days." },
];

/** The agency's week in four steps, then what each client actually has switched on and where its work lands. */
export async function HowHubWorks({ clients, selected }: { clients: Client[]; selected?: string }) {
  const list = await Promise.all(clients.map(async (c) => ({ c, rows: weeklyFlow(await weeklySwitches(c), c.id) })));
  return (
    <section id="how-it-works" className="mb-8 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-base font-semibold text-slate-900">How the Hub works each week</h2>
      <p className="mt-1 text-sm text-slate-600">Data comes in daily, tasks are made from Monday 09:00 India time, and nothing changes on a website or ad account until it is approved.</p>
      <ol className="mt-4 grid gap-3 md:grid-cols-4">
        {STEPS.map((s) => (
          <li key={s.n} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-semibold text-indigo-600">Step {s.n}</p>
            <p className="mt-0.5 font-semibold text-slate-900">{s.title}</p>
            <p className="mt-1 text-xs leading-5 text-slate-600">{s.body}</p>
          </li>
        ))}
      </ol>
      <h3 className="mt-6 text-sm font-semibold text-slate-900">Each client&apos;s week</h3>
      <p className="mt-0.5 text-xs text-slate-500">What makes work for each client, when, and where you find it. Switched-off items make nothing.</p>
      <div className="mt-3 space-y-2">
        {list.map(({ c, rows }) => {
          const on = rows.filter((r) => r.on);
          return (
            <details key={c.id} open={selected === c.id || list.length === 1} className="rounded-xl border border-slate-200">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-900">{c.name} <span className="font-normal text-slate-500">· {on.length} of {rows.length} on</span></summary>
              <div className="overflow-x-auto border-t border-slate-100 px-3 pb-3">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="py-2 pr-3">What</th><th className="py-2 pr-3">When</th><th className="py-2 pr-3">Makes</th><th className="py-2 pr-3">Find it in</th><th className="py-2">Status</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => (
                      <tr key={r.maker} className={r.on ? "" : "text-slate-400"}>
                        <td className="py-2 pr-3 font-medium">{r.maker}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{r.when}</td>
                        <td className="py-2 pr-3">{r.makes}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{r.on ? <Link href={r.href} className="link">{r.where}</Link> : r.where}</td>
                        <td className="py-2 whitespace-nowrap">{r.on ? <span className="font-medium text-green-700">On</span> : "Off"} · <Link href={r.changeHref} className="link text-xs">{r.change}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
        {!list.length && <p className="text-sm text-slate-500">No active clients.</p>}
      </div>
    </section>
  );
}
