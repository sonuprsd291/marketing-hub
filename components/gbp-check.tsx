import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { gbpCheckReport } from "@/lib/gbp-check";
import { countLabel, type Finding, type ProfileKeywords } from "@/lib/gbp-check-rules";
import { locationId } from "@/lib/gbp-locations-rules";
import { OutArrow } from "./move-arrow";
import { Badge, Card } from "./ui";

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", timeZone: "UTC" });
const SHOWN = 5;
const more = "cursor-pointer text-sm font-medium text-blue-700";

/** Problems the Hub can fix itself, and the part of Local → Profile that does it. */
export const FIX_HERE: Record<string, string> = { website: "website", website_other: "website", website_home: "website", website_broken: "website", website_redirect: "website", website_untracked: "website", hours: "hours", description: "description", description_short: "description", services: "services", category: "categories", more_categories: "categories", phone: "phone", phone_differs: "phone" };
const Todo = ({ items, href }: { items: Finding[]; href: string }) => <ul className="space-y-4">{items.map((f) => <li key={f.id} className="text-sm"><strong className="text-slate-900">{f.title}</strong><p className="mt-0.5 text-slate-600">{f.todo}{FIX_HERE[f.id] && <> <Link href={`${href}&edit=${FIX_HERE[f.id]}#${FIX_HERE[f.id]}`} className="link">Fix it here</Link></>}</p></li>)}</ul>;

function Searches({ k }: { k: ProfileKeywords }) {
  if (!k.rows.length) return <p className="text-sm text-slate-500">Google lists no searches for {monthName(k.month)}.</p>;
  const list = (rows: ProfileKeywords["rows"]) => <ul className="divide-y divide-slate-100 text-sm">{rows.map((r) => <li key={r.keyword} className="flex justify-between gap-4 py-2"><span className="min-w-0 break-words text-slate-900">{r.keyword}</span><span className="shrink-0 tabular-nums text-slate-600">{countLabel(r)}</span></li>)}</ul>;
  return <>{list(k.rows.slice(0, SHOWN))}{k.rows.length > SHOWN && <details className="mt-2"><summary className={more}>Show {k.rows.length - SHOWN} more</summary>{list(k.rows.slice(SHOWN))}</details>}</>;
}

/** Local → Overview: what to fix on the profile and the top searches that showed it. One branch at a time, main first; read-only. */
export async function GbpCheck({ client: c, profileHref }: { client: Client; profileHref: string }) {
  const branches = await gbpCheckReport(c);
  if (!branches.length) return null;
  const body = (b: (typeof branches)[number]) => {
    const href = `${profileHref}&loc=${locationId(b.location)}`;
    const fixes = b.result?.findings.filter((f) => f.severity === "fix") ?? [], ideas = b.result?.findings.filter((f) => f.severity === "improve") ?? [];
    return <div className="grid gap-8 lg:grid-cols-2">
      <section className="min-w-0">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">What to fix</h3>
        {b.factsError && <p className="mb-3 break-words rounded bg-red-50 px-2 py-1 text-xs text-red-700">The profile could not be read last time: {b.factsError}</p>}
        {!b.result ? !b.factsError && <p className="text-sm text-slate-500">Press Update now above, or wait for the daily update.</p> : <>
          {fixes.length ? <Todo items={fixes} href={href} /> : <p className="text-sm text-slate-600">Nothing needs fixing.</p>}
          {ideas.length > 0 && <details className="mt-4"><summary className={more}>{ideas.length} {ideas.length === 1 ? "way" : "ways"} to improve</summary><div className="mt-3"><Todo items={ideas} href={href} /></div></details>}
          {b.result.findings.length > 0 && <a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm mt-4">Edit on Google <OutArrow /></a>}
        </>}
      </section>
      <section className="min-w-0">
        <h3 className="mb-1 text-sm font-semibold text-slate-900">How people find you</h3>
        {b.keywordsError && <p className="mb-3 break-words rounded bg-red-50 px-2 py-1 text-xs text-red-700">Searches could not be read last time: {b.keywordsError}</p>}
        {b.keywords ? <><p className="mb-1 text-xs text-slate-500">Top Google searches in {monthName(b.keywords.month)}, and how many people saw you</p><Searches k={b.keywords} /></>
          : !b.keywordsError && <p className="text-sm text-slate-500">Press Update now above, or wait for the daily update.</p>}
      </section>
    </div>;
  };
  if (branches.length === 1) return <Card id="gbp-check" className="mb-6 scroll-mt-24">{body(branches[0])}</Card>;
  return <Card id="gbp-check" title="Your locations" className="mb-6 scroll-mt-24" padded={false}>
    <div className="divide-y divide-slate-100">{branches.map((b, i) => {
      const fixes = b.result?.findings.filter((f) => f.severity === "fix").length;
      return <details key={b.location} open={i === 0} className="p-5">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">{b.label} <span className="ml-1"><Badge tone={fixes === undefined ? "gray" : fixes ? "red" : "green"}>{fixes === undefined ? "Not checked yet" : fixes ? `${fixes} to fix` : "Good"}</Badge></span></summary>
        <div className="mt-5">{body(b)}</div>
      </details>;
    })}</div>
  </Card>;
}
