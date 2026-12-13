import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { rankTable, suggestKeywords, MAX_KEYWORDS } from "@/lib/rank-tracker";
import { bucketOf, sparkPath, groupStats, BUCKET_LABEL, type Bucket } from "@/lib/rank-math";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Select } from "./select";
import { trackKeywords, untrackKeyword, moveKeywords, renameGroup, refreshRanks, toggleSerpTracking, checkLiveNow, updateVolumes } from "@/app/(app)/seo/rank-actions/actions";
import { count } from "@/lib/format";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { volumesFor, livePositions, spentThisMonth } from "@/lib/keyword-data";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { volumeLabel, dataforseoReady, estimateCost, usd } from "@/lib/keyword-data-math";

const BUCKETS: Bucket[] = ["top3", "top10", "striking", "deep", "none"];
const shortUrl = (u: string | null) => { if (!u) return "—"; try { const x = new URL(u); return x.pathname === "/" ? "Home" : decodeURIComponent(x.pathname); } catch { return u; } };

/** SEO > Rankings: daily Google position for the keywords each client cares about. */
export async function RankTracker({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title="Rankings" description="Daily Google position for the keywords each client cares about." /><ChooseClient path="/seo/rankings" why="Keyword positions are tracked for one client at a time." /></>;
  const [rows, ideas, user, cfg] = await Promise.all([rankTable(c.id), suggestKeywords(c.id), requireUser(), getKeywordDataConfig()]);
  const [vol, live, spent] = await Promise.all([volumesFor(c.id, [...rows.map((r) => r.keyword), ...ideas.map((k) => k.keyword)]), livePositions(rows.map((r) => r.id)), spentThisMonth()]);
  const canManage = hasPermission(user.role, "manage_clients"), dfsOn = dataforseoReady(cfg), volOn = Boolean(cfg.plannerCustomerId || c.googleAdsCustomerId || dfsOn);
  const showLive = c.serpTracking || live.size > 0;
  const liveCell = (id: string) => {
    const l = live.get(id);
    if (!l) return <span className="text-xs text-slate-400">{c.serpTracking && dfsOn ? "Waiting" : "—"}</span>;
    const moved = l.position !== null && l.previous !== null ? l.previous - l.position : null;
    return <span title={`Checked ${l.date}${l.url ? ` · ${l.url}` : ""}`}>{l.position === null ? <span className="text-xs text-slate-500">Not in top {l.depth}</span> : <span className={`rank-pos rank-${bucketOf(l.position)}`}>{l.position}</span>}{moved ? <span className={`ml-1 text-xs ${moved > 0 ? "text-emerald-700" : "text-red-700"}`}>{moved > 0 ? "▲" : "▼"}{Math.abs(moved)}</span> : null}</span>;
  };
  const bucket = (BUCKETS as string[]).includes(one(sp.bucket) ?? "") ? one(sp.bucket) as Bucket : null;
  const moved = one(sp.moved);
  // Keyword groups: "_none" = keywords without a group. Buckets and the table follow the chosen group.
  const groups = [...new Set(rows.flatMap((r) => r.group ? [r.group] : []))].sort((a, b) => a.localeCompare(b));
  const gp = one(sp.group) ?? "", group = gp === "_none" || groups.includes(gp) ? gp : "";
  const groupLabel = group === "_none" ? "Ungrouped" : group;
  const inGroup = group ? rows.filter((r) => group === "_none" ? !r.group : r.group === group) : rows;
  const counts = Object.fromEntries(BUCKETS.map((b) => [b, inGroup.filter((r) => bucketOf(r.current) === b).length])) as Record<Bucket, number>;
  const up = inGroup.filter((r) => (r.change ?? 0) >= 1).length, down = inGroup.filter((r) => (r.change ?? 0) <= -1).length;
  const shown = inGroup
    .filter((r) => (!bucket || bucketOf(r.current) === bucket) && (!moved || (moved === "up" ? (r.change ?? 0) >= 1 : (r.change ?? 0) <= -1)))
    .sort((a, b) => (a.current ?? 999) - (b.current ?? 999));
  const href = (q: Record<string, string>, g = group) => `/seo/rankings?${new URLSearchParams({ client: c.id, ...(g ? { group: g } : {}), ...q })}`;
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const groupInput = (label: string) => <label className="rank-group-field"><span>{label}</span><Select name="group" defaultValue={group && group !== "_none" ? group : ""} allowCustom searchable menuLabel="Keyword group" aria-label={label} searchPlaceholder="Find a group or type a new one" customLabel="New group"><option value="">No group</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</Select></label>;
  return <>
    <PageHeader title="Rankings" description={`${c.name} · Daily Google position for the keywords you choose. From Search Console, about 2 days behind; “position” is the 7-day average.`}
      actions={c.gscSiteUrl && rows.length > 0 ? <form action={refreshRanks}>{id}<SubmitButton className="btn" pendingText="Updating…">↻ Update positions</SubmitButton></form> : undefined} />
    <Flash sp={sp} />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong> for {c.name}, so positions can&apos;t be read.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}

    {groups.length > 0 && <Card title="Keyword groups" padded={false} className="mb-6" actions={group ? <Link href={href({}, "")} className="text-sm text-blue-700">Show all keywords</Link> : undefined}>
      <div className="overflow-x-auto"><table className="rank-table">
        <thead><tr><th>Group</th><th>Keywords</th><th title="Average Search Console position of the keywords in this group that rank">Avg position</th><th>In top 10</th><th>Moved up</th><th>Dropped</th><th>Clicks · 7d</th></tr></thead>
        <tbody>{groupStats(rows).map((g) => { const key = g.group ?? "_none"; return <tr key={key} className={group === key ? "bg-blue-50" : undefined}>
          <td className="font-medium"><Link href={href({}, key)} className="link">{g.group ?? "Ungrouped"}</Link></td>
          <td>{g.keywords}{g.ranking < g.keywords && <span className="text-xs text-slate-400"> · {g.keywords - g.ranking} not ranking</span>}</td>
          <td><span className={`rank-pos rank-${bucketOf(g.avgPosition)}`}>{g.avgPosition ?? "—"}</span></td>
          <td>{g.top10} <span className="text-xs text-slate-400">of {g.keywords}</span></td>
          <td>{g.up ? <span className="text-emerald-700">▲ {g.up}</span> : <span className="text-slate-400">0</span>}</td>
          <td>{g.down ? <span className="text-red-700">▼ {g.down}</span> : <span className="text-slate-400">0</span>}</td>
          <td>{g.clicks}</td>
        </tr>; })}</tbody>
      </table></div>
    </Card>}

    {rows.length > 0 && <div className="rank-buckets">
      <Link href={href({})} className={!bucket && !moved ? "is-active" : ""}><strong>{inGroup.length}</strong><span>{group ? groupLabel : "Tracked"}</span></Link>
      {BUCKETS.map((b) => <Link key={b} href={href({ bucket: b })} className={`${bucket === b ? "is-active" : ""} rank-${b}`}><strong>{counts[b]}</strong><span>{BUCKET_LABEL[b]}</span></Link>)}
      <Link href={href({ moved: "up" })} className={moved === "up" ? "is-active" : ""}><strong className="text-emerald-700">▲ {up}</strong><span>Moved up</span></Link>
      <Link href={href({ moved: "down" })} className={moved === "down" ? "is-active" : ""}><strong className="text-red-700">▼ {down}</strong><span>Dropped</span></Link>
    </div>}

    {rows.length > 0 && <Card title={`${group ? `${groupLabel} · ` : ""}${bucket ? BUCKET_LABEL[bucket] : moved === "up" ? "Moved up this week" : moved === "down" ? "Dropped this week" : "Tracked keywords"}`} padded={false} className="mb-6">
      {!shown.length ? <div className="p-5"><Empty title="No keywords here" /></div> : <div className="overflow-x-auto"><table className="rank-table">
        <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>Keyword</th><th title="Average monthly Google searches (Google Ads Keyword Planner)">Searches / mo</th><th title="Search Console 7-day average of the site’s top result; phone and computer below">Position</th>{showLive && <th title="Position on a real Google results page today (DataForSEO)">Live Google</th>}<th>Change</th><th>Trend (90 days)</th><th>Clicks · 7d</th><th>Impressions · 7d</th><th>Best</th><th>Ranking page</th><th /></tr></thead>
        <tbody>{shown.map((r) => <tr key={r.id}>
          <td><input type="checkbox" name="id" value={r.id} form="kw-move" aria-label={`Select “${r.keyword}”`} /></td>
          <td className="font-medium text-slate-900">{r.keyword}{bucketOf(r.current) === "striking" && <span className="ml-2"><Badge tone="amber">Easy win</Badge></span>}{!group && r.group && <span className="ml-2"><Badge tone="indigo">{r.group}</Badge></span>}</td>
          <td className="tabular-nums" title={vol.get(r.keyword)?.competition ? `Ad competition: ${vol.get(r.keyword)!.competition}` : undefined}>{volumeLabel(vol.get(r.keyword)?.searches)}</td>
          <td><span className={`rank-pos rank-${bucketOf(r.current)}`}>{r.current ?? "—"}</span>{(r.mobile !== null || r.desktop !== null) && <span className="block text-[11px] text-slate-500" title="7-day average on phones and on computers">Phone {r.mobile ?? "—"} · Computer {r.desktop ?? "—"}</span>}</td>
          {showLive && <td>{liveCell(r.id)}</td>}
          <td>{r.change === null ? <span className="text-slate-400">—</span> : r.change >= 0.5 ? <span className="text-emerald-700">▲ {r.change}</span> : r.change <= -0.5 ? <span className="text-red-700">▼ {Math.abs(r.change)}</span> : <span className="text-slate-500">no change</span>}</td>
          <td>{r.points.length > 1 ? <svg width="90" height="24" viewBox="0 0 90 24" role="img" aria-label={`Position from ${r.points[0].position} to ${r.points.at(-1)!.position}`}><path d={sparkPath(r.points)} fill="none" stroke="#2563eb" strokeWidth="1.5" /></svg> : <span className="text-xs text-slate-400">{r.points.length ? "1 day" : "No data yet"}</span>}</td>
          <td>{r.clicks}</td><td>{r.impressions}</td><td>{r.best ?? "—"}</td>
          <td className="max-w-[220px] truncate">{r.page ? <a href={r.page} target="_blank" rel="noreferrer" className="link" title={r.page}>{shortUrl(r.page)}</a> : "—"}{r.page && <Link href={`/seo/page-improve?${new URLSearchParams({ client: c.id, page: r.page, keyword: r.keyword })}`} className="block text-xs text-blue-700">Improve this page →</Link>}</td>
          <td><form action={untrackKeyword}>{id}<input type="hidden" name="id" value={r.id} /><SubmitButton className="btn btn-sm" confirm={`Stop tracking “${r.keyword}”? Its history is deleted.`}>Remove</SubmitButton></form></td>
        </tr>)}</tbody>
      </table></div>}
      {shown.length > 0 && <div className="flex flex-wrap items-end gap-4 border-t border-slate-100 p-4">
        <form id="kw-move" action={moveKeywords} className="flex flex-wrap items-center gap-2">{id}<input type="hidden" name="view" value={group} />
          {groupInput("Move ticked keywords to group")}<SubmitButton className="btn btn-sm" pendingText="Moving…">Move</SubmitButton>
          <span className="text-xs text-slate-500">Leave blank to take them out of their group.</span>
        </form>
        {group && group !== "_none" && <form action={renameGroup} className="flex flex-wrap items-center gap-2">{id}<input type="hidden" name="from" value={group} />
          <label className="flex items-center gap-2 text-sm text-slate-600"><span className="whitespace-nowrap">Rename group</span><input name="to" maxLength={40} className="input" style={{ width: 220 }} defaultValue={group} /></label>
          <SubmitButton className="btn btn-sm" pendingText="Saving…">Save</SubmitButton>
          <span className="text-xs text-slate-500">Blank removes the group; the keywords stay tracked.</span>
        </form>}
      </div>}
    </Card>}

    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Add keywords">
        <form action={trackKeywords} className="space-y-3">{id}
          <textarea name="keywords" rows={8} className="input" placeholder={"One per line, e.g.\nwater in carton\ncustom branded water bottles\n\nOr several groups at once:\nBottles:\ncustom branded water bottles\nCartons:\nwater in carton"} />
          {groupInput("Group")}
          <p className="text-xs text-slate-500">Optional. Group by product, service or city to see average position per group. A line ending in “:” starts a group for the lines below it. Adding a keyword you already track moves it to the group.</p>
          <div className="flex flex-wrap items-center gap-3"><SubmitButton className="btn-primary" pendingText="Adding and loading 90 days…">Track keywords</SubmitButton><span className="text-xs text-slate-500">{rows.length} of {MAX_KEYWORDS} used. History starts 90 days back.</span></div>
        </form>
      </Card>
      <Card title="Suggested from Search Console">
        {!ideas.length ? <p className="text-sm text-slate-500">{c.gscSiteUrl ? "No new suggestions. Every keyword with real impressions on page 1–2 is already tracked." : "Connect Search Console to get suggestions."}</p> :
          <form action={trackKeywords} className="space-y-3">{id}
            <p className="text-sm text-slate-500">Keywords this site already shows for. “Easy win” = page 2, where a small improvement reaches page 1.</p>
            <ul className="divide-y divide-slate-100">{ideas.map((k) => <li key={k.keyword} className="py-2"><label className="flex items-center gap-3 text-sm"><input type="checkbox" name="keyword" value={k.keyword} defaultChecked={k.easy} /><span className="flex-1 font-medium text-slate-800">{k.keyword}</span>{k.easy && <Badge tone="amber">Easy win</Badge>}<span className="w-40 text-right text-xs text-slate-500">{vol.get(k.keyword)?.searches != null && <>{volumeLabel(vol.get(k.keyword)!.searches)}/mo · </>}pos {k.position} · {k.impressions} impr.</span></label></li>)}</ul>
            {groupInput("Group")}
            <SubmitButton className="btn-primary" pendingText="Adding…">Track selected</SubmitButton>
          </form>}
      </Card>
    </div>
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <Card title="Search volume" actions={volOn ? <Badge tone="green">On</Badge> : <Badge tone="gray">Not set up</Badge>}>
        <div className="space-y-3 text-sm">
          <p className="text-slate-600">Monthly Google searches for each keyword, from Google Ads Keyword Planner (free){dfsOn ? ", or DataForSEO when Google refuses (about $0.08 per 1,000 keywords)" : ""}. Updated about once a month with the daily sync.</p>
          {volOn ? <form action={updateVolumes}>{id}<SubmitButton className="btn btn-sm" pendingText="Updating…">Update search volumes</SubmitButton></form>
            : <p className="text-slate-500">Link this client&apos;s Google Ads account, or pick one Google Ads account for all clients in <Link href="/settings?tab=connections#settings-keyword-data">Settings → Connections → Keyword data</Link>.</p>}
        </div>
      </Card>
      <Card title="Live Google positions" actions={c.serpTracking ? <Badge tone="green">On</Badge> : <Badge tone="gray">Off</Badge>}>
        <div className="space-y-3 text-sm">
          <p className="text-slate-600">Checks a real Google results page ({cfg.depth} results, {cfg.locationCode === 2356 ? "India" : `location ${cfg.locationCode}`}) every day for each tracked keyword. Works for keywords Search Console has no data for. Paid through DataForSEO: about ${estimateCost(Math.max(rows.length, 1) * 30, cfg.depth).toFixed(2)} a month for {count(Math.max(rows.length, 1), "keyword")}.</p>
          {!dfsOn ? <p className="text-slate-500">Add DataForSEO in <Link href="/settings?tab=connections#settings-keyword-data">Settings → Connections → Keyword data</Link> first.</p>
            : !c.website ? <p className="text-slate-500">Add {c.name}&apos;s website in Client setup so results can be matched.</p>
            : <p className="text-xs text-slate-500">{`This month: ${usd(spent.costUsd)} of ${usd(cfg.monthlyCapUsd)} limit used across all clients.`}</p>}
          {canManage && dfsOn && c.website ? <div className="flex flex-wrap gap-2">
            <form action={toggleSerpTracking}>{id}<input type="hidden" name="on" value={c.serpTracking ? "0" : "1"} /><SubmitButton className={c.serpTracking ? "btn btn-sm" : "btn btn-sm btn-primary"} confirm={c.serpTracking ? undefined : `Turn on paid daily live checks for ${c.name}?`}>{c.serpTracking ? "Turn off" : "Turn on"}</SubmitButton></form>
            {c.serpTracking && rows.length > 0 && <form action={checkLiveNow}>{id}<SubmitButton className="btn btn-sm" pendingText="Requesting…">Check live positions now</SubmitButton></form>}
          </div> : !canManage && <p className="text-xs text-slate-500">An owner or admin can turn this on.</p>}
        </div>
      </Card>
    </div>
    {rows.length > 0 && <p className="mt-4 text-xs text-slate-500">{count(rows.filter((r) => !r.points.length).length, "keyword")} with no Google data in 90 days. Position is Google’s own figure: the site’s top result for that search. Big drops (5+ places, falling off page 1, or a page-1 keyword no longer showing) create an alert, but only for keywords with 20+ impressions a week, as smaller ones move by chance.</p>}
  </>;
}
