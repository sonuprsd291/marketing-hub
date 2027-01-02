import Link from "@/components/client-link";
import { getSeoAutopilot } from "@/lib/onpage/autopilot-settings";
import { getPaidAutopilot } from "@/lib/paid-autopilot";
import { PLATFORMS, platformOn } from "@/lib/paid-platforms";
import { offers } from "@/lib/client-services";
import { SEO_PAGE } from "@/lib/seo-pages";
import { getPaidLimits } from "@/lib/ad-actions";
import { ACTION_LABEL, ALLOWED } from "@/lib/paid-limits";
import { AUTO_JOBS, modeName } from "@/lib/seo-autopilot-policy";
import type { AdAction } from "@/lib/db";

const JOB: Record<string, string> = { technical: SEO_PAGE.technical, ctr: SEO_PAGE["ctr-rewriter"], refresh: SEO_PAGE["content-refresh"], articles: SEO_PAGE.content, links: SEO_PAGE["internal-links"], products: SEO_PAGE.products };
const MODE = { review: ["Drafts", "bg-slate-100 text-slate-700"], approve: ["Auto-approve", "bg-blue-50 text-blue-700"], live: ["Auto go-live", "bg-green-50 text-green-700"] } as const;
const Pill = ({ m }: { m: keyof typeof MODE }) => <span className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${MODE[m][1]}`}>{MODE[m][0]}</span>;
const Off = () => <span className="text-slate-400">Off</span>;

export type SummaryClient = { id: string; name: string; active: boolean; alertsEnabled: boolean; services?: unknown };

/** One row per client: what the app does on its own, and where to change it. */
export async function AutomationSummary({ clients }: { clients: SummaryClient[] }) {
  const rows = await Promise.all(clients.filter((c) => c.active).map(async (c) => {
    const [seo, paid, limits] = await Promise.all([getSeoAutopilot(c.id).catch(() => null), getPaidAutopilot(c.id).catch(() => null), getPaidLimits(c.id).catch(() => null)]);
    const seoJobs = seo ? AUTO_JOBS.filter((j) => (seo as unknown as Record<string, boolean>)[j]).map((j) => ({ j, m: modeName(seo.modes[j]) })) : [];
    const paidAuto = limits ? (Object.keys(ALLOWED) as AdAction[]).filter((a) => limits.modes[a].approve || limits.modes[a].live).map((a) => ({ a, m: modeName(limits.modes[a]) })) : [];
    return { c, seoJobs, paidOn: paid ? PLATFORMS.filter((p) => offers(c, p.tool) && platformOn(paid, p.id)).map((p) => p.label).join(", ") : "", paidAuto };
  }));
  return <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-5">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-base font-semibold text-slate-900">What runs automatically</h2><span className="text-xs text-slate-500"><Link href="/settings/tools" className="link">When each tool runs</Link> · alerts check daily after sync</span></div>
    <p className="mb-4 text-sm text-slate-600"><b>Drafts</b>: waits for you to approve. <b>Auto-approve</b>: approved, one click to apply. <b>Auto go-live</b>: applied by itself, logged, and undoable.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="py-2 pr-4">Client</th><th className="py-2 pr-4">SEO weekly</th><th className="py-2 pr-4">Paid weekly checks</th><th className="py-2 pr-4">Ad account changes</th><th className="py-2">Daily alerts</th></tr></thead>
      <tbody className="divide-y divide-slate-100">{rows.map(({ c, seoJobs, paidOn, paidAuto }) => <tr key={c.id} className="align-top">
        <td className="py-3 pr-4 font-medium text-slate-900">{c.name}</td>
        <td className="py-3 pr-4">{seoJobs.length ? <ul className="space-y-1">{seoJobs.map(({ j, m }) => <li key={j}>{JOB[j]}<Pill m={m} /></li>)}</ul> : <Off />}<Link href={`/clients/${c.id}/edit#autopilot`} className="link mt-1 block text-xs">Change</Link></td>
        <td className="py-3 pr-4">{paidOn || <Off />}<Link href={`/clients/${c.id}/edit#paid-autopilot`} className="link mt-1 block text-xs">Change</Link></td>
        <td className="py-3 pr-4">{paidAuto.length ? <ul className="space-y-1">{paidAuto.map(({ a, m }) => <li key={a}>{ACTION_LABEL[a]}<Pill m={m} /></li>)}</ul> : <span className="text-slate-400">{paidOn ? "All drafts" : "Off"}</span>}<Link href={`/clients/${c.id}/edit#paid-limits`} className="link mt-1 block text-xs">Limits</Link></td>
        <td className="py-3">{c.alertsEnabled ? "On" : <Off />}<Link href={`/clients/${c.id}/edit#alert-thresholds`} className="link mt-1 block text-xs">Thresholds</Link></td>
      </tr>)}</tbody></table></div>
    {!rows.length && <p className="text-sm text-slate-500">No active clients.</p>}
  </section>;
}
