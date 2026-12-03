import { asc, eq } from "drizzle-orm";
import Link from "@/components/client-link";
import { db, indexStatus, type IndexStatus } from "@/lib/db";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { REASONS, summarize, type Reason } from "@/lib/index-coverage-math";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { ReportTools } from "@/components/channel-tools";
import { checkIndexing } from "@/app/(app)/seo/index-actions/actions";

const PER_PAGE = 100;
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const ist = (d: Date | null) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }) : "—");
const STATE = { indexed: ["green", "Indexed"], not_indexed: ["red", "Not indexed"], unchecked: ["gray", "Not checked yet"], error: ["amber", "Couldn't check"] } as const;
const reasonLabel = (r: IndexStatus) => (r.state === "indexed" || r.state === "not_indexed" ? REASONS[r.reason as Reason]?.label ?? "" : "");

/** Every sitemap page, split into Indexed / Not indexed with Google's reason. */
export async function IndexCoverage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const title = "Index coverage";
  if (!client) return <><PageHeader title={title} description="Which sitemap pages Google has indexed, and why the others are not." /><Empty title="Choose a client">Pick a client in the top bar.</Empty></>;
  const all = await db.select().from(indexStatus).where(eq(indexStatus.clientId, client.id)).orderBy(asc(indexStatus.url));
  const listed = all.filter((r) => r.inSitemap), removed = all.length - listed.length;
  const s = summarize(listed);
  const state = one(sp.state) ?? "all", reason = one(sp.reason) ?? "", q = (one(sp.q) ?? "").trim().toLowerCase(), showRemoved = one(sp.removed) === "1";
  const base = showRemoved ? all.filter((r) => !r.inSitemap) : listed;
  const rows = base.filter((r) => (state === "all" || r.state === state) && (!reason || r.reason === reason) && (!q || r.url.toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)), page = Math.min(pages, Math.max(1, Number(one(sp.page)) || 1));
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const href = (x: Record<string, string>) => { const p = new URLSearchParams({ client: client.id, ...(state !== "all" ? { state } : {}), ...(reason ? { reason } : {}), ...(q ? { q } : {}), ...(showRemoved ? { removed: "1" } : {}), ...x }); for (const [k, v] of [...p]) if (!v) p.delete(k); return `/seo/indexing?${p}`; };
  const notReasons = s.reasons.filter((r) => r.reason !== "indexed" && r.reason !== "indexed_warning").length;
  const lastCheck = listed.reduce<Date | null>((m, r) => (r.checkedAt && (!m || r.checkedAt > m) ? r.checkedAt : m), null);
  const hid = <input type="hidden" name="clientId" value={client.id} />;
  const csv: (string | number)[][] = [["URL", "Status", "Reason", "Google status", "Indexing allowed", "robots.txt", "Page fetch", "Google canonical", "Declared canonical", "Last crawled", "Checked", "In sitemap"],
    ...rows.map((r) => [r.url, STATE[r.state as keyof typeof STATE]?.[1] ?? r.state, reasonLabel(r), r.coverage, r.indexing, r.robots, r.fetchState, r.googleCanonical, r.userCanonical, r.lastCrawl?.toISOString().slice(0, 10) ?? "", r.checkedAt?.toISOString().slice(0, 10) ?? "", r.inSitemap ? "yes" : "no"])];
  const tabs: [string, string, number][] = [["all", "All", listed.length], ["indexed", "Indexed", s.indexed], ["not_indexed", "Not indexed", s.notIndexed], ["unchecked", "Not checked yet", s.unchecked], ...(s.errors ? [["error", "Couldn't check", s.errors] as [string, string, number]] : [])];

  return (
    <>
      <PageHeader title={title} description={`${client.name} · Every page in the sitemap, checked with Google Search Console URL Inspection. Read-only: nothing on the website changes. New and not-indexed pages are rechecked automatically.`}
        actions={client.gscSiteUrl ? <div className="flex flex-wrap gap-2">
          {s.notIndexed > 0 && <form action={checkIndexing}>{hid}<input type="hidden" name="only" value="not_indexed" /><SubmitButton className="btn" pendingText="Rechecking…">Recheck not indexed</SubmitButton></form>}
          <form action={checkIndexing}>{hid}<SubmitButton className="btn btn-primary" pendingText="Reading sitemap and checking with Google… (up to 4 min)">{all.length ? "Check now" : "Read sitemap and check"}</SubmitButton></form>
        </div> : undefined} />
      <Flash sp={sp} />
      {!client.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected for this client.</strong> Google index status needs it. Set the Search Console property on the client, then come back.</span><Link href={`/clients/${client.id}/edit`} className="btn btn-sm">Open client</Link></div>}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Card title="Sitemap pages"><div className="text-2xl font-semibold">{listed.length}</div><p className="text-xs text-gray-500">{removed ? `${removed} removed from sitemap since` : client.sitemapUrl ? "From the client's sitemap" : "From /sitemap.xml and robots.txt"}</p></Card>
        <Card title="Indexed"><div className="text-2xl font-semibold text-emerald-700">{s.indexed}</div><p className="text-xs text-gray-500">{s.percent === null ? "Nothing checked yet" : `${s.percent}% of checked pages`}</p></Card>
        <Card title="Not indexed"><div className="text-2xl font-semibold text-red-700">{s.notIndexed}</div><p className="text-xs text-gray-500">{notReasons} reason{notReasons === 1 ? "" : "s"}</p></Card>
        <Card title="Not checked yet"><div className="text-2xl font-semibold">{s.unchecked + s.errors}</div><p className="text-xs text-gray-500">Last check: {lastCheck ? lastCheck.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "never"}</p></Card>
      </div>

      {s.reasons.length > 0 && <Card title="Why pages are or aren't indexed" className="mt-6">
        <ul className="divide-y divide-gray-100 text-sm">
          {s.reasons.map(({ reason: r, count }) => {
            const ok = r === "indexed" || r === "indexed_warning";
            return <li key={r} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <div className="min-w-0 max-w-3xl"><Link href={`/seo/indexing?client=${client.id}&state=${ok ? "indexed" : "not_indexed"}&reason=${r}`} className="font-medium text-gray-900 hover:underline">{REASONS[r].label}</Link><p className="text-xs text-gray-600">{REASONS[r].advice}</p></div>
              <Badge tone={r === "indexed" ? "green" : ok ? "amber" : "red"}>{count} page{count === 1 ? "" : "s"}</Badge>
            </li>;
          })}
        </ul>
      </Card>}

      <Card padded={false} className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
          <nav className="flex flex-wrap gap-1.5 text-sm" aria-label="Filter by status">
            {tabs.map(([k, label, n]) => <Link key={k} href={href({ state: k === "all" ? "" : k, reason: "", page: "", removed: "" })} className={`btn btn-sm ${!showRemoved && state === k && !reason ? "btn-primary" : ""}`}>{label} · {n}</Link>)}
            {removed > 0 && <Link href={href({ state: "", reason: "", page: "", removed: "1" })} className={`btn btn-sm ${showRemoved ? "btn-primary" : ""}`}>Removed from sitemap · {removed}</Link>}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <form method="get" action="/seo/indexing" className="flex gap-1.5"><input type="hidden" name="client" value={client.id} />{state !== "all" && <input type="hidden" name="state" value={state} />}{reason && <input type="hidden" name="reason" value={reason} />}<input name="q" defaultValue={q} placeholder="Filter URLs…" className="input w-44 py-1.5" aria-label="Filter URLs" /></form>
            {rows.length > 0 && <ReportTools rows={csv} name={`index-coverage-${client.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`} />}
          </div>
        </div>
        {reason && <p className="border-b border-gray-100 px-4 py-2 text-xs text-gray-600">Showing: <strong>{REASONS[reason as Reason]?.label ?? reason}</strong> · <Link href={href({ reason: "", page: "" })} className="text-blue-700 hover:underline">clear</Link></p>}
        {!shown.length ? <div className="p-5"><Empty title={all.length ? "No pages here" : "No sitemap pages yet"}>{all.length ? "Try another filter." : client.gscSiteUrl ? "Press “Read sitemap and check” to load every sitemap page and check it with Google." : "Connect Search Console first."}</Empty></div> :
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Page</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Reason</th><th className="px-2 py-2">Google says</th><th className="px-2 py-2 whitespace-nowrap">Last crawled</th><th className="px-4 py-2">Checked</th></tr></thead>
            <tbody>{shown.map((r) => {
              const st = STATE[r.state as keyof typeof STATE] ?? STATE.unchecked;
              return <tr key={r.id} className="border-t border-gray-100 align-top">
                <td className="max-w-md px-4 py-2"><a href={r.url} target="_blank" rel="noreferrer noopener" className="break-all text-gray-900 hover:underline">{path(r.url)}</a>{r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical && <p className="break-all text-xs text-amber-700">Google&apos;s canonical: {path(r.googleCanonical)}</p>}</td>
                <td className="px-2 py-2"><Badge tone={st[0]}>{st[1]}</Badge></td>
                <td className="px-2 py-2 text-xs text-gray-700">{reasonLabel(r)}</td>
                <td className="px-2 py-2 text-xs text-gray-500">{r.coverage}</td>
                <td className="px-2 py-2 text-xs text-gray-500 whitespace-nowrap">{ist(r.lastCrawl)}</td>
                <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">{ist(r.checkedAt)}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        {pages > 1 && <div className="flex items-center justify-between border-t border-gray-100 p-3 text-xs text-gray-600"><span>{(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, rows.length)} of {rows.length}</span><span className="flex gap-1.5">{page > 1 && <Link href={href({ page: String(page - 1) })} className="btn btn-sm">← Previous</Link>}{page < pages && <Link href={href({ page: String(page + 1) })} className="btn btn-sm">Next →</Link>}</span></div>}
      </Card>
      <p className="mt-3 text-xs text-gray-500">Google allows about 2,000 checks a day per site, so large sitemaps fill in over a few days. Not-indexed pages are rechecked every 3 days, indexed pages every 14. To fix a page, open it in <Link href={`/seo/technical?client=${client.id}`} className="text-blue-700 hover:underline">Technical SEO</Link> or request indexing in Search Console after fixing.</p>
    </>
  );
}
