import Link from "@/components/client-link";
import { findClient, selectedClientId, one, activeClients, type SP } from "@/lib/queries";
import { rankTable, suggestKeywords, MAX_KEYWORDS } from "@/lib/rank-tracker";
import { bucketOf, sparkPath, BUCKET_LABEL, type Bucket } from "@/lib/rank-math";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { trackKeywords, untrackKeyword, refreshRanks } from "@/app/(app)/seo/rank-actions/actions";
import { count } from "@/lib/format";

const BUCKETS: Bucket[] = ["top3", "top10", "striking", "deep", "none"];
const shortUrl = (u: string | null) => { if (!u) return "—"; try { const x = new URL(u); return x.pathname === "/" ? "Home" : decodeURIComponent(x.pathname); } catch { return u; } };

/** SEO > Rankings: daily Google position for the keywords each client cares about. */
export async function RankTracker({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title="Rankings" description="Daily Google position for the keywords each client cares about." /><Card><Empty title="Choose a client"><div className="mt-4 flex flex-wrap justify-center gap-2">{(await activeClients()).map((x) => <Link key={x.id} href={`/seo/rankings?client=${x.id}`} className="btn">{x.name}</Link>)}</div></Empty></Card></>;
  const [rows, ideas] = await Promise.all([rankTable(c.id), suggestKeywords(c.id)]);
  const bucket = (BUCKETS as string[]).includes(one(sp.bucket) ?? "") ? one(sp.bucket) as Bucket : null;
  const moved = one(sp.moved);
  const counts = Object.fromEntries(BUCKETS.map((b) => [b, rows.filter((r) => bucketOf(r.current) === b).length])) as Record<Bucket, number>;
  const up = rows.filter((r) => (r.change ?? 0) >= 1).length, down = rows.filter((r) => (r.change ?? 0) <= -1).length;
  const shown = rows
    .filter((r) => (!bucket || bucketOf(r.current) === bucket) && (!moved || (moved === "up" ? (r.change ?? 0) >= 1 : (r.change ?? 0) <= -1)))
    .sort((a, b) => (a.current ?? 999) - (b.current ?? 999));
  const href = (q: Record<string, string>) => `/seo/rankings?${new URLSearchParams({ client: c.id, ...q })}`;
  const id = <input type="hidden" name="clientId" value={c.id} />;
  return <>
    <PageHeader title="Rankings" description={`${c.name} · Daily Google position for the keywords you choose. From Search Console, about 2 days behind; “position” is the 7-day average.`}
      actions={c.gscSiteUrl && rows.length > 0 ? <form action={refreshRanks}>{id}<SubmitButton className="btn" pendingText="Updating…">↻ Update positions</SubmitButton></form> : undefined} />
    <Flash sp={sp} />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong> for {c.name}, so positions can&apos;t be read.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}

    {rows.length > 0 && <div className="rank-buckets">
      <Link href={href({})} className={!bucket && !moved ? "is-active" : ""}><strong>{rows.length}</strong><span>Tracked</span></Link>
      {BUCKETS.map((b) => <Link key={b} href={href({ bucket: b })} className={`${bucket === b ? "is-active" : ""} rank-${b}`}><strong>{counts[b]}</strong><span>{BUCKET_LABEL[b]}</span></Link>)}
      <Link href={href({ moved: "up" })} className={moved === "up" ? "is-active" : ""}><strong className="text-emerald-700">▲ {up}</strong><span>Moved up</span></Link>
      <Link href={href({ moved: "down" })} className={moved === "down" ? "is-active" : ""}><strong className="text-red-700">▼ {down}</strong><span>Dropped</span></Link>
    </div>}

    {rows.length > 0 && <Card title={bucket ? BUCKET_LABEL[bucket] : moved === "up" ? "Moved up this week" : moved === "down" ? "Dropped this week" : "Tracked keywords"} padded={false} className="mb-6">
      {!shown.length ? <div className="p-5"><Empty title="No keywords here" /></div> : <div className="overflow-x-auto"><table className="rank-table">
        <thead><tr><th>Keyword</th><th>Position</th><th>Change</th><th>Trend (90 days)</th><th>Clicks · 7d</th><th>Impressions · 7d</th><th>Best</th><th>Ranking page</th><th /></tr></thead>
        <tbody>{shown.map((r) => <tr key={r.id}>
          <td className="font-medium text-slate-900">{r.keyword}{bucketOf(r.current) === "striking" && <span className="ml-2"><Badge tone="amber">Easy win</Badge></span>}</td>
          <td><span className={`rank-pos rank-${bucketOf(r.current)}`}>{r.current ?? "—"}</span></td>
          <td>{r.change === null ? <span className="text-slate-400">—</span> : r.change >= 0.5 ? <span className="text-emerald-700">▲ {r.change}</span> : r.change <= -0.5 ? <span className="text-red-700">▼ {Math.abs(r.change)}</span> : <span className="text-slate-500">no change</span>}</td>
          <td>{r.points.length > 1 ? <svg width="90" height="24" viewBox="0 0 90 24" role="img" aria-label={`Position from ${r.points[0].position} to ${r.points.at(-1)!.position}`}><path d={sparkPath(r.points)} fill="none" stroke="#2563eb" strokeWidth="1.5" /></svg> : <span className="text-xs text-slate-400">{r.points.length ? "1 day" : "No data yet"}</span>}</td>
          <td>{r.clicks}</td><td>{r.impressions}</td><td>{r.best ?? "—"}</td>
          <td className="max-w-[220px] truncate">{r.page ? <a href={r.page} target="_blank" rel="noreferrer" className="link" title={r.page}>{shortUrl(r.page)}</a> : "—"}{r.page && r.current !== null && r.current > 3 && <Link href={`/seo/ctr-rewriter?client=${c.id}&page=${encodeURIComponent(r.page)}`} className="block text-xs text-blue-700">Improve this page →</Link>}</td>
          <td><form action={untrackKeyword}>{id}<input type="hidden" name="id" value={r.id} /><SubmitButton className="btn btn-sm" confirm={`Stop tracking “${r.keyword}”? Its history is deleted.`}>Remove</SubmitButton></form></td>
        </tr>)}</tbody>
      </table></div>}
    </Card>}

    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Add keywords">
        <form action={trackKeywords} className="space-y-3">{id}
          <textarea name="keywords" rows={5} className="input" placeholder={"One per line, e.g.\nwater in carton\ncustom branded water bottles"} />
          <div className="flex flex-wrap items-center gap-3"><SubmitButton className="btn-primary" pendingText="Adding and loading 90 days…">Track keywords</SubmitButton><span className="text-xs text-slate-500">{rows.length} of {MAX_KEYWORDS} used. History starts 90 days back.</span></div>
        </form>
      </Card>
      <Card title="Suggested from Search Console">
        {!ideas.length ? <p className="text-sm text-slate-500">{c.gscSiteUrl ? "No new suggestions. Every keyword with real impressions on page 1–2 is already tracked." : "Connect Search Console to get suggestions."}</p> :
          <form action={trackKeywords} className="space-y-3">{id}
            <p className="text-sm text-slate-500">Keywords this site already shows for. “Easy win” = page 2, where a small improvement reaches page 1.</p>
            <ul className="divide-y divide-slate-100">{ideas.map((k) => <li key={k.keyword} className="py-2"><label className="flex items-center gap-3 text-sm"><input type="checkbox" name="keyword" value={k.keyword} defaultChecked={k.easy} /><span className="flex-1 font-medium text-slate-800">{k.keyword}</span>{k.easy && <Badge tone="amber">Easy win</Badge>}<span className="w-28 text-right text-xs text-slate-500">pos {k.position} · {k.impressions} impr.</span></label></li>)}</ul>
            <SubmitButton className="btn-primary" pendingText="Adding…">Track selected</SubmitButton>
          </form>}
      </Card>
    </div>
    {rows.length > 0 && <p className="mt-4 text-xs text-slate-500">{count(rows.filter((r) => !r.points.length).length, "keyword")} with no Google data in 90 days. Big drops (5+ places, or falling off page 1) create an alert after the daily sync.</p>}
  </>;
}
