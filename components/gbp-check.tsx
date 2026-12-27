import type { Client } from "@/lib/db";
import { gbpCheckReport } from "@/lib/gbp-check";
import { brandShare, countLabel, type ProfileKeywords } from "@/lib/gbp-check-rules";
import { clientBrandTerms, isBranded } from "@/lib/seo-insights-math";
import { prettyDate } from "@/lib/dates";
import { OutArrow } from "./move-arrow";
import { Badge, Card } from "./ui";

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const SHOWN = 15;

function Keywords({ k, branded }: { k: ProfileKeywords; branded: (q: string) => boolean }) {
  if (!k.rows.length) return <p className="text-sm text-slate-500">Google lists no searches for this profile in {monthName(k.month)}.</p>;
  const share = brandShare(k.rows, branded);
  const table = (rows: ProfileKeywords["rows"], label: string) => <div className="overflow-x-auto"><table aria-label={label} className="w-full text-sm">
    <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th scope="col" className="py-2 pr-3 font-medium">Search</th><th scope="col" className="px-3 py-2 text-right font-medium">People</th><th scope="col" className="py-2 pl-3 text-right font-medium">Month before</th></tr></thead>
    <tbody className="divide-y divide-slate-100">{rows.map((r) => <tr key={r.keyword}>
      <th scope="row" className="break-words py-2 pr-3 text-left font-normal text-slate-900">{r.keyword}{branded(r.keyword) && <span className="ml-2"><Badge tone="gray">Your name</Badge></span>}</th>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{countLabel(r)}</td><td className="whitespace-nowrap py-2 pl-3 text-right tabular-nums text-slate-500">{countLabel(r.before)}</td>
    </tr>)}</tbody>
  </table></div>;
  return <>
    {share !== null && <p className="mb-2 text-sm text-slate-700">{share}% of the counted searches used the business name. The other {100 - share}% were looking for a service or place.</p>}
    {table(k.rows.slice(0, SHOWN), "Top searches")}
    {k.rows.length > SHOWN && <details className="mt-3"><summary className="cursor-pointer text-sm text-blue-700">Show {k.rows.length - SHOWN} more</summary>{table(k.rows.slice(SHOWN), "More searches")}</details>}
  </>;
}

/** SEO → Google Business Profile: what to fix on each branch's profile, and the searches it showed up for. Read-only. */
export async function GbpCheck({ client: c }: { client: Client }) {
  const branches = await gbpCheckReport(c);
  if (!branches.length) return null;
  const terms = clientBrandTerms(c), branded = (q: string) => isBranded(q, terms);
  return <Card id="gbp-check" title="Profile check and Maps searches" className="mb-6 scroll-mt-24" padded={false}>
    <div className="divide-y divide-slate-100">{branches.map((b, i) => {
      const fixes = b.result?.findings.filter((f) => f.severity === "fix").length ?? 0, ideas = (b.result?.findings.length ?? 0) - fixes;
      return <details key={b.location} open={i === 0} className="p-5">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">{b.label}
          <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">{!b.result ? <Badge tone="gray">Not checked yet</Badge> : <>{fixes > 0 && <Badge tone="red">{`${fixes} to fix`}</Badge>}{ideas > 0 && <Badge tone="amber">{`${ideas} to improve`}</Badge>}{!b.result.findings.length && <Badge tone="green">All good</Badge>}</>}</span>
        </summary>
        <div className="mt-4 grid gap-6 xl:grid-cols-2">
          <section className="min-w-0">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Profile</h3>
            {b.factsError && <p className="mb-3 break-words rounded bg-red-50 px-2 py-1 text-xs text-red-700">The profile could not be read last time: {b.factsError}</p>}
            {!b.result ? !b.factsError && <p className="text-sm text-slate-500">The check runs with the next daily sync.</p> : <>
              <ul className="space-y-3">{b.result.findings.map((f) => <li key={f.id} className="text-sm"><Badge tone={f.severity === "fix" ? "red" : "amber"}>{f.severity === "fix" ? "Fix" : "Improve"}</Badge> <strong className="ml-1 text-slate-900">{f.title}</strong><p className="mt-1 text-slate-600">{f.todo}</p></li>)}</ul>
              {b.result.passed.length > 0 && <p className="mt-4 text-xs text-slate-500">Already fine: {b.result.passed.join(" · ")}.</p>}
              <p className="mt-2 text-xs text-slate-500">Checked {prettyDate(b.checkedAt!.toISOString())}. Make changes in <a href="https://business.google.com/" target="_blank" rel="noreferrer" className="link">Google Business Profile <OutArrow /></a>{b.mapsUri && <> or <a href={b.mapsUri} target="_blank" rel="noreferrer" className="link">see it on Maps <OutArrow /></a></>}.</p>
            </>}
          </section>
          <section className="min-w-0">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Searches that showed this profile{b.keywords ? ` · ${monthName(b.keywords.month)}` : ""}</h3>
            {b.keywordsError && <p className="mb-3 break-words rounded bg-red-50 px-2 py-1 text-xs text-red-700">Searches could not be read last time: {b.keywordsError}</p>}
            {b.keywords ? <><Keywords k={b.keywords} branded={branded} /><p className="mt-3 text-xs text-slate-500">People who used each search and saw the profile on Google Search or Maps. For rare searches Google only says the number is under a limit.</p></>
              : !b.keywordsError && <p className="text-sm text-slate-500">Searches arrive with the next daily sync.</p>}
          </section>
        </div>
      </details>;
    })}</div>
  </Card>;
}
