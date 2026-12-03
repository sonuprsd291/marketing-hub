import { asc, eq } from "drizzle-orm";
import Link from "@/components/client-link";
import { db, indexStatus, type IndexStatus } from "@/lib/db";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { getBingKey } from "@/lib/service-config";
import { REASONS, summarize, type Reason, type Summary } from "@/lib/index-coverage-math";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { ReportTools } from "@/components/channel-tools";
import { checkIndexing } from "@/app/(app)/seo/index-actions/actions";

const PER_PAGE = 100;
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const ist = (d: Date | null) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }) : "—");
const STATE = { indexed: ["green", "Indexed"], not_indexed: ["red", "Not indexed"], unchecked: ["gray", "Not checked yet"], error: ["amber", "Couldn't check"] } as const;
type Engine = "google" | "bing";
const NAME = { google: "Google", bing: "Bing" } as const;
const view = (r: IndexStatus, e: Engine) => (e === "bing" ? { state: r.bingState, reason: r.bingReason } : { state: r.state, reason: r.reason });
const reasonLabel = (x: { state: string; reason: string }) => (x.state === "indexed" || x.state === "not_indexed" ? REASONS[x.reason as Reason]?.label ?? "" : "");
const badge = (state: string) => { const st = STATE[state as keyof typeof STATE] ?? STATE.unchecked; return <Badge tone={st[0]}>{st[1]}</Badge>; };

/** Every sitemap page, split into Indexed / Not indexed on Google and Bing, with the reason. */
export async function IndexCoverage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const title = "Index coverage";
  if (!client) return <><PageHeader title={title} description="Which sitemap pages Google and Bing have indexed, and why the others are not." /><Empty title="Choose a client">Pick a client in the top bar.</Empty></>;
  const [all, bingKey] = await Promise.all([db.select().from(indexStatus).where(eq(indexStatus.clientId, client.id)).orderBy(asc(indexStatus.url)), getBingKey()]);
  const listed = all.filter((r) => r.inSitemap), removed = all.length - listed.length;
  const sum: Record<Engine, Summary> = { google: summarize(listed.map((r) => view(r, "google"))), bing: summarize(listed.map((r) => view(r, "bing"))) };
  const engine: Engine = one(sp.engine) === "bing" ? "bing" : "google", s = sum[engine];
  const nowhere = listed.filter((r) => r.state === "not_indexed" && r.bingState === "not_indexed").length;
  const state = one(sp.state) ?? "all", reason = one(sp.reason) ?? "", q = (one(sp.q) ?? "").trim().toLowerCase(), showRemoved = one(sp.removed) === "1";
  const base = showRemoved ? all.filter((r) => !r.inSitemap) : listed;
  const rows = base.filter((r) => { const v = view(r, engine); return (state === "all" || (state === "nowhere" ? r.state === "not_indexed" && r.bingState === "not_indexed" : v.state === state)) && (!reason || v.reason === reason) && (!q || r.url.toLowerCase().includes(q)); });
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)), page = Math.min(pages, Math.max(1, Number(one(sp.page)) || 1));
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const href = (x: Record<string, string>) => { const p = new URLSearchParams({ client: client.id, ...(engine !== "google" ? { engine } : {}), ...(state !== "all" ? { state } : {}), ...(reason ? { reason } : {}), ...(q ? { q } : {}), ...(showRemoved ? { removed: "1" } : {}), ...x }); for (const [k, v] of [...p]) if (!v) p.delete(k); return `/seo/indexing?${p}`; };
  const lastCheck = listed.reduce<Date | null>((m, r) => { for (const d of [r.checkedAt, r.bingCheckedAt]) if (d && (!m || d > m)) m = d; return m; }, null);
  const hid = <input type="hidden" name="clientId" value={client.id} />;
  const csv: (string | number)[][] = [["URL", "Google status", "Google reason", "Google says", "Google last crawled", "Google checked", "Bing status", "Bing reason", "Bing HTTP", "Bing discovered", "Bing last crawled", "Bing checked", "Google canonical", "Declared canonical", "In sitemap"],
    ...rows.map((r) => { const g = view(r, "google"), b = view(r, "bing"); const d = (x: Date | null) => x?.toISOString().slice(0, 10) ?? ""; return [r.url, STATE[g.state as keyof typeof STATE]?.[1] ?? g.state, reasonLabel(g), r.coverage, d(r.lastCrawl), d(r.checkedAt), STATE[b.state as keyof typeof STATE]?.[1] ?? b.state, reasonLabel(b) || r.bingNote, r.bingHttp ?? "", d(r.bingDiscovered), d(r.bingCrawl), d(r.bingCheckedAt), r.googleCanonical, r.userCanonical, r.inSitemap ? "yes" : "no"]; })];
  const tabs: [string, string, number][] = [["all", "All", listed.length], ["indexed", "Indexed", s.indexed], ["not_indexed", "Not indexed", s.notIndexed], ["unchecked", "Not checked yet", s.unchecked], ...(s.errors ? [["error", "Couldn't check", s.errors] as [string, string, number]] : []), ...(nowhere ? [["nowhere", "Not on Google or Bing", nowhere] as [string, string, number]] : [])];
  const pct = (x: Summary) => (x.percent === null ? "Nothing checked yet" : `${x.percent}% of checked pages`);

  return (
    <>
      <PageHeader title={title} description={`${client.name} · Every page in the sitemap, checked with Google Search Console (URL Inspection) and Bing Webmaster. Read-only: nothing on the website changes. New and not-indexed pages are rechecked automatically.`}
        actions={client.gscSiteUrl || bingKey ? <div className="flex flex-wrap gap-2">
          {(sum.google.notIndexed > 0 || sum.bing.notIndexed > 0) && <form action={checkIndexing}>{hid}<input type="hidden" name="only" value="not_indexed" /><SubmitButton className="btn" pendingText="Rechecking…">Recheck not indexed</SubmitButton></form>}
          <form action={checkIndexing}>{hid}<SubmitButton className="btn btn-primary" pendingText="Reading sitemap and checking with Google and Bing… (up to 4 min)">{all.length ? "Check now" : "Read sitemap and check"}</SubmitButton></form>
        </div> : undefined} />
      <Flash sp={sp} />
      {(!client.gscSiteUrl || !bingKey) && <div role="note" className="setup-notice"><span><strong>{!client.gscSiteUrl && !bingKey ? "Neither Search Console nor Bing Webmaster is connected." : !client.gscSiteUrl ? "Search Console isn't connected for this client, so Google status can't be checked." : "Bing Webmaster isn't connected, so Bing status can't be checked."}</strong></span><Link href={!client.gscSiteUrl ? `/clients/${client.id}/edit` : "/settings"} className="btn btn-sm">{!client.gscSiteUrl ? "Open client" : "Open settings"}</Link></div>}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Card title="Sitemap pages"><div className="text-2xl font-semibold">{listed.length}</div><p className="text-xs text-gray-500">{removed ? `${removed} removed from sitemap since` : client.sitemapUrl ? "From the client's sitemap" : "From /sitemap.xml and robots.txt"}</p></Card>
        {(["google", "bing"] as const).map((e) => <Card key={e} title={`${NAME[e]} index`}><div className="flex items-baseline gap-2"><span className="text-2xl font-semibold text-emerald-700">{sum[e].indexed}</span><span className="text-sm text-gray-500">indexed</span><span className="ml-2 text-2xl font-semibold text-red-700">{sum[e].notIndexed}</span><span className="text-sm text-gray-500">not</span></div><p className="text-xs text-gray-500">{pct(sum[e])}{sum[e].unchecked + sum[e].errors ? ` · ${sum[e].unchecked + sum[e].errors} not checked yet` : ""}</p></Card>)}
        <Card title="Not on Google or Bing"><div className="text-2xl font-semibold text-red-700">{nowhere}</div><p className="text-xs text-gray-500">Last check: {lastCheck ? lastCheck.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "never"}</p></Card>
      </div>

      <nav className="mt-6 flex flex-wrap gap-1.5" aria-label="Search engine">
        {(["google", "bing"] as const).map((e) => <Link key={e} href={href({ engine: e === "google" ? "" : e, state: "", reason: "", page: "" })} className={`btn ${engine === e ? "btn-primary" : ""}`}>{NAME[e]} · {sum[e].indexed} indexed · {sum[e].notIndexed} not</Link>)}
      </nav>

      {s.reasons.length > 0 && <Card title={`Why pages are or aren't indexed on ${NAME[engine]}`} className="mt-3">
        <ul className="divide-y divide-gray-100 text-sm">
          {s.reasons.map(({ reason: r, count }) => {
            const ok = r === "indexed" || r === "indexed_warning";
            return <li key={r} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <div className="min-w-0 max-w-3xl"><Link href={href({ state: ok ? "indexed" : "not_indexed", reason: r, page: "", removed: "" })} className="font-medium text-gray-900 hover:underline">{REASONS[r].label}</Link><p className="text-xs text-gray-600">{REASONS[r].advice}</p></div>
              <Badge tone={r === "indexed" ? "green" : ok ? "amber" : "red"}>{count} page{count === 1 ? "" : "s"}</Badge>
            </li>;
          })}
        </ul>
        {engine === "bing" && <p className="mt-2 text-xs text-gray-500">Bing doesn&apos;t give a yes/no index verdict like Google. A page counts as indexed when Bing has crawled it and got a normal (2xx) answer.</p>}
      </Card>}

      <Card padded={false} className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
          <nav className="flex flex-wrap gap-1.5 text-sm" aria-label="Filter by status">
            {tabs.map(([k, label, n]) => <Link key={k} href={href({ state: k === "all" ? "" : k, reason: "", page: "", removed: "" })} className={`btn btn-sm ${!showRemoved && state === k && !reason ? "btn-primary" : ""}`}>{k === "all" || k === "nowhere" ? label : `${NAME[engine]}: ${label}`} · {n}</Link>)}
            {removed > 0 && <Link href={href({ state: "", reason: "", page: "", removed: "1" })} className={`btn btn-sm ${showRemoved ? "btn-primary" : ""}`}>Removed from sitemap · {removed}</Link>}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <form method="get" action="/seo/indexing" className="flex gap-1.5"><input type="hidden" name="client" value={client.id} />{engine !== "google" && <input type="hidden" name="engine" value={engine} />}{state !== "all" && <input type="hidden" name="state" value={state} />}{reason && <input type="hidden" name="reason" value={reason} />}<input name="q" defaultValue={q} placeholder="Filter URLs…" className="input w-44 py-1.5" aria-label="Filter URLs" /></form>
            {rows.length > 0 && <ReportTools rows={csv} name={`index-coverage-${client.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`} />}
          </div>
        </div>
        {reason && <p className="border-b border-gray-100 px-4 py-2 text-xs text-gray-600">Showing {NAME[engine]}: <strong>{REASONS[reason as Reason]?.label ?? reason}</strong> · <Link href={href({ reason: "", page: "" })} className="text-blue-700 hover:underline">clear</Link></p>}
        {!shown.length ? <div className="p-5"><Empty title={all.length ? "No pages here" : "No sitemap pages yet"}>{all.length ? "Try another filter." : client.gscSiteUrl || bingKey ? "Press “Read sitemap and check” to load every sitemap page and check it with Google and Bing." : "Connect Search Console or Bing Webmaster first."}</Empty></div> :
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Page</th><th className="px-2 py-2">Google</th><th className="px-2 py-2">Bing</th><th className="px-2 py-2 whitespace-nowrap">Google crawled</th><th className="px-4 py-2 whitespace-nowrap">Bing crawled</th></tr></thead>
            <tbody>{shown.map((r) => {
              const g = view(r, "google"), b = view(r, "bing");
              return <tr key={r.id} className="border-t border-gray-100 align-top">
                <td className="max-w-md px-4 py-2"><a href={r.url} target="_blank" rel="noreferrer noopener" className="break-all text-gray-900 hover:underline">{path(r.url)}</a>{r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical && <p className="break-all text-xs text-amber-700">Google&apos;s canonical: {path(r.googleCanonical)}</p>}</td>
                <td className="px-2 py-2">{badge(g.state)}<p className="mt-0.5 text-xs text-gray-600" title={r.coverage}>{reasonLabel(g) || (g.state === "error" ? r.coverage : "")}</p></td>
                <td className="px-2 py-2">{badge(b.state)}<p className="mt-0.5 text-xs text-gray-600">{reasonLabel(b) || (b.state === "error" ? r.bingNote : "")}{r.bingHttp && r.bingHttp !== 200 ? ` · HTTP ${r.bingHttp}` : ""}</p></td>
                <td className="px-2 py-2 text-xs text-gray-500 whitespace-nowrap">{ist(r.lastCrawl)}</td>
                <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">{ist(r.bingCrawl)}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        {pages > 1 && <div className="flex items-center justify-between border-t border-gray-100 p-3 text-xs text-gray-600"><span>{(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, rows.length)} of {rows.length}</span><span className="flex gap-1.5">{page > 1 && <Link href={href({ page: String(page - 1) })} className="btn btn-sm">← Previous</Link>}{page < pages && <Link href={href({ page: String(page + 1) })} className="btn btn-sm">Next →</Link>}</span></div>}
      </Card>
      <p className="mt-3 text-xs text-gray-500">Google allows about 2,000 checks a day per site and Bing limits API use, so large sitemaps fill in over a few days. Not-indexed pages are rechecked every 3 days, indexed pages every 14. To fix a page, use <Link href={`/seo/technical?client=${client.id}`} className="text-blue-700 hover:underline">Technical SEO</Link>, then request indexing in Search Console or resubmit to Bing there.</p>
    </>
  );
}
