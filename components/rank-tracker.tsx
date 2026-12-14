import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { rankTable, suggestKeywords, rankExtras, MAX_KEYWORDS, type RankExtra } from "@/lib/rank-tracker";
import { ctrCheck, toBeat, RANK_WINDOW_DAYS, type CtrCheck } from "@/lib/rank-insight-math";
import { bucketOf, sparkPath, groupStats, groupSections, byGroupOrder, BUCKET_LABEL, type Bucket } from "@/lib/rank-math";
import { GroupToggle, GroupTick, GroupsOpenAll, GroupOrder, GroupHandle } from "@/components/rank-group-controls";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Select } from "./select";
import { trackKeywords, resetGroupOrder, untrackKeyword, moveKeywords, markMain, markMainTicked, unmarkMainTicked, renameGroup, refreshRanks, toggleSerpTracking, checkLiveNow, checkLiveTicked, updateVolumes, saveSerpLocation } from "@/app/(app)/seo/rank-actions/actions";
import { count } from "@/lib/format";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { volumesFor, livePositions, liveHistory, spentThisMonth } from "@/lib/keyword-data";
import { RankHistoryGrid, RankCompare, KeywordHistory, SourceSwitch, type RankSource } from "./rank-history";
import { daysAgo, today } from "@/lib/dates";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { volumeLabel, volumeState, volumeCell, dataforseoReady, estimateCost, usd } from "@/lib/keyword-data-math";

const BUCKETS: Bucket[] = ["top3", "top10", "striking", "deep", "none"];
const shortUrl = (u: string | null) => { if (!u) return "—"; try { const x = new URL(u); return x.pathname === "/" ? "Home" : decodeURIComponent(x.pathname); } catch { return u; } };

/** SEO > Rankings: daily Google position for the keywords each client cares about. */
export async function RankTracker({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title="Rankings" description="Daily Google position for the keywords each client cares about." /><ChooseClient path="/seo/rankings" why="Keyword positions are tracked for one client at a time." /></>;
  const [rows, ideas, user, cfg] = await Promise.all([rankTable(c.id), suggestKeywords(c.id), requireUser(), getKeywordDataConfig()]);
  const [vol, live, spent, history, extras] = await Promise.all([volumesFor(c.id, [...rows.map((r) => r.keyword), ...ideas.map((k) => k.keyword)]), livePositions(rows.map((r) => r.id)), spentThisMonth(), liveHistory(rows.map((r) => r.id), daysAgo(95)), rankExtras(c, rows)]);
  const ctrFrom = daysAgo(RANK_WINDOW_DAYS + 2);
  const ctrs = new Map(rows.map((r) => [r.id, ctrCheck(r.points, ctrFrom)]));
  const canManage = hasPermission(user.role, "manage_clients"), dfsOn = dataforseoReady(cfg), volOn = Boolean(cfg.plannerCustomerId || c.googleAdsCustomerId || dfsOn);
  const showLive = c.serpTracking || live.size > 0;
  const liveCell = (id: string) => {
    const l = live.get(id);
    if (!l) return <span className="text-xs text-slate-400">{c.serpTracking && dfsOn ? "Waiting" : "—"}</span>;
    const moved = l.position !== null && l.previous !== null ? l.previous - l.position : null;
    return <span title={`Checked ${l.date}${l.url ? ` · ${l.url}` : ""}`}>{l.position === null ? <span className="text-xs text-slate-500">Not in top {l.depth}</span> : <span className={`rank-pos rank-${bucketOf(l.position)}`}>{l.position}</span>}{moved ? <span className={`ml-1 text-xs ${moved > 0 ? "text-emerald-700" : "text-red-700"}`}>{moved > 0 ? "▲" : "▼"}{Math.abs(moved)}</span> : null}{l.localPack ? <span className="ml-1"><Badge tone="green">Map #{l.localPack}</Badge></span> : null}{l.aiOverview ? <span className="ml-1" title="Google showed an AI Overview above the results"><Badge tone="indigo">AI</Badge></span> : null}{l.url ? <span className="block max-w-[200px] truncate text-[11px] text-slate-500" title={l.url}>{shortUrl(l.url)}</span> : null}</span>;
  };
  const bucket = (BUCKETS as string[]).includes(one(sp.bucket) ?? "") ? one(sp.bucket) as Bucket : null;
  const moved = one(sp.moved);
  // Keyword groups: "_none" = keywords without a group. Buckets and the table follow the chosen group.
  const groups = [...new Set(rows.flatMap((r) => r.group ? [r.group] : []))].sort(byGroupOrder(c.rankGroupOrder));
  const gp = one(sp.group) ?? "", group = gp === "_none" || groups.includes(gp) ? gp : "";
  const groupLabel = group === "_none" ? "Ungrouped" : group;
  const inGroup = group ? rows.filter((r) => group === "_none" ? !r.group : r.group === group) : rows;
  const counts = Object.fromEntries(BUCKETS.map((b) => [b, inGroup.filter((r) => bucketOf(r.current) === b).length])) as Record<Bucket, number>;
  const up = inGroup.filter((r) => (r.change ?? 0) >= 1).length, down = inGroup.filter((r) => (r.change ?? 0) <= -1).length;
  const mainOnly = one(sp.main) === "1", mainCount = inGroup.filter((r) => r.main).length;
  // Main keywords first, then by position.
  const shown = inGroup
    .filter((r) => (!mainOnly || r.main) && (!bucket || bucketOf(r.current) === bucket) && (!moved || (moved === "up" ? (r.change ?? 0) >= 1 : (r.change ?? 0) <= -1)))
    .sort((a, b) => Number(b.main) - Number(a.main) || (a.current ?? 999) - (b.current ?? 999));
  // Keyword list layout: by group (collapsible sections, the default) or one flat list.
  const layout = one(sp.layout) === "list" ? "list" : "groups";
  const href = (q: Record<string, string>, g = group) => `/seo/rankings?${new URLSearchParams({ client: c.id, ...(g ? { group: g } : {}), ...(layout === "list" ? { layout } : {}), ...q })}`;
  // Views: the current table, daily history (dates as columns), two dates compared, or one keyword's full history.
  const view = one(sp.view) === "history" ? "history" : one(sp.view) === "compare" ? "compare" : "now";
  const hasLive = history.size > 0;
  const src: RankSource = one(sp.src) === "gsc" || !hasLive ? "gsc" : one(sp.src) === "live" || c.serpTracking ? "live" : "gsc";
  const liveEnd = [...history.values()].reduce((m, h) => (h.length && h.at(-1)!.date > m ? h.at(-1)!.date : m), ""), end = { live: liveEnd || today(), gsc: daysAgo(2) };
  const days = [7, 14, 30].includes(Number(one(sp.days))) ? Number(one(sp.days)) : 14;
  const isDate = (d: string | undefined): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const to = isDate(one(sp.to)) ? one(sp.to)! : end[src], from = isDate(one(sp.from)) ? one(sp.from)! : new Date(new Date(`${to}T00:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  const viewLink = (q: Record<string, string>) => href({ ...(view !== "now" ? { view } : {}), ...(view === "history" ? { days: String(days) } : {}), ...(view === "compare" ? { from, to } : {}), src, ...q });
  const focus = rows.find((r) => r.id === one(sp.kw));
  const viewProps = { live: history, src, end, vol, link: viewLink };
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const groupInput = (label: string) => <label className="rank-group-field"><span>{label}</span><Select name="group" defaultValue={group && group !== "_none" ? group : ""} allowCustom searchable menuLabel="Keyword group" aria-label={label} searchPlaceholder="Find a group or type a new one" customLabel="New group"><option value="">No group</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</Select></label>;
  // Current view without a chosen group: one collapsible section per group (like SE Ranking's grouped list).
  const accordion = !group && groups.length > 0 && layout === "groups";
  const filtered = Boolean(bucket || moved || mainOnly), sections = accordion ? groupSections(rows, shown, filtered, c.rankGroupOrder) : [];
  // Groups can be dragged into order by anyone who can edit keywords, on the unfiltered view (so every group is there).
  const sortable = accordion && !filtered && sections.filter((g) => g.key !== "_none").length > 1 && hasPermission(user.role, "edit_content");
  const tableHead = <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>Keyword</th><th title="Average monthly Google searches (Google Ads Keyword Planner)">Searches / mo</th><th title="Search Console 7-day average of the site’s top result; phone and computer below">Position</th>{showLive && <th title="Position on a real Google results page today (DataForSEO)">Live Google</th>}<th>Change</th><th>Trend (90 days)</th><th>Clicks · 7d</th><th>Impressions · 7d</th><th title={`Click-through rate over the last ${RANK_WINDOW_DAYS} days, against what that position usually gets`}>CTR · {RANK_WINDOW_DAYS}d</th><th>Best</th><th>Ranking page</th><th /></tr></thead>;
  const keywordRow = (r: (typeof rows)[number]) => <tr key={r.id}>
          <td><input type="checkbox" name="id" value={r.id} form="kw-move" aria-label={`Select “${r.keyword}”`} /></td>
          <td className="font-medium text-slate-900"><form action={markMain} className="mr-1 inline">{id}<input type="hidden" name="id" value={r.id} /><input type="hidden" name="main" value={r.main ? "0" : "1"} /><input type="hidden" name="view" value={group} />{layout === "list" && <input type="hidden" name="layout" value="list" />}<button className={`text-base leading-none ${r.main ? "text-amber-500" : "text-slate-300 hover:text-amber-500"}`} title={r.main ? "Main keyword: comes first in all SEO work. Click to unmark." : "Mark as main keyword"} aria-label={r.main ? `Unmark “${r.keyword}” as main` : `Mark “${r.keyword}” as main`}>{r.main ? "★" : "☆"}</button></form><Link href={href({ kw: r.id })} className="hover:text-blue-700" title="Daily ranking history">{r.keyword}</Link>{bucketOf(r.current) === "striking" && <span className="ml-2"><Badge tone="amber">Easy win</Badge></span>}{!group && !accordion && r.group && <span className="ml-2"><Badge tone="indigo">{r.group}</Badge></span>}</td>
          {(() => { const v = vol.get(r.keyword), cell = volumeCell(volumeState(v, ctrs.get(r.id)?.impressions)); return <td className={`tabular-nums${v && v.searches === null ? " text-slate-500" : ""}`} title={`${cell.hint}${v?.competition ? ` Ad competition: ${v.competition}.` : ""}`}>{cell.text}</td>; })()}
          <td><span className={`rank-pos rank-${bucketOf(r.current)}`}>{r.current ?? "—"}</span>{(r.mobile !== null || r.desktop !== null) && <span className="block text-[11px] text-slate-500" title="7-day average on phones and on computers">Phone {r.mobile ?? "—"} · Computer {r.desktop ?? "—"}</span>}</td>
          {showLive && <td>{liveCell(r.id)}{(() => { const next = toBeat(extras.get(r.id)?.serp ?? []).at(-1); return next ? <span className="block max-w-[160px] truncate text-[11px] text-slate-500" title={`Next above: #${next.position} ${next.url ?? next.domain}`}>↑ #{next.position} {next.domain}</span> : null; })()}</td>}
          <td>{r.change === null ? <span className="text-slate-400">—</span> : r.change >= 0.5 ? <span className="text-emerald-700">▲ {r.change}</span> : r.change <= -0.5 ? <span className="text-red-700">▼ {Math.abs(r.change)}</span> : <span className="text-slate-500">no change</span>}</td>
          <td>{r.points.length > 1 ? <svg width="90" height="24" viewBox="0 0 90 24" role="img" aria-label={`Position from ${r.points[0].position} to ${r.points.at(-1)!.position}`}><path d={sparkPath(r.points)} fill="none" stroke="#2563eb" strokeWidth="1.5" /></svg> : <span className="text-xs text-slate-400">{r.points.length ? "1 day" : "No data yet"}</span>}</td>
          <td>{r.clicks}</td><td>{r.impressions}</td><td><CtrCell x={ctrs.get(r.id)!} /></td><td>{r.best ?? "—"}</td>
          <td className="max-w-[220px] truncate">{r.page ? <a href={r.page} target="_blank" rel="noreferrer" className="link" title={r.page}>{shortUrl(r.page)}</a> : "—"}{extras.get(r.id)?.competing && <Link href={`/seo/search-data?${new URLSearchParams({ client: c.id, view: "competing", q: r.keyword })}`} className="mt-0.5 block" title="Two or more of the site's pages share this search's impressions"><Badge tone="amber">{extras.get(r.id)!.pages.length} pages compete</Badge></Link>}{r.page && <Link href={`/seo/page-improve?${new URLSearchParams({ client: c.id, page: r.page, keyword: r.keyword })}`} className="block text-xs text-blue-700">Improve this page →</Link>}</td>
          <td><form action={untrackKeyword}>{id}<input type="hidden" name="id" value={r.id} /><SubmitButton className="btn btn-sm" confirm={`Stop tracking “${r.keyword}”? Its history is deleted.`}>Remove</SubmitButton></form></td>
        </tr>;
  return <>
    <PageHeader title="Rankings" description={`${c.name} · Daily Google position for the keywords you choose. ${c.serpTracking ? `Live checks read Google every day (${cfg.device === "desktop" ? "computer" : "phone"}${c.serpLocation ? `, ${c.serpLocation.split(",")[0]}` : ""}); ` : ""}Search Console is about 2 days behind and its “position” is the 7-day average. Use Daily history and Compare dates to see any day.`}
      actions={c.gscSiteUrl && rows.length > 0 ? <form action={refreshRanks}>{id}<SubmitButton className="btn" pendingText="Updating…">↻ Update positions</SubmitButton></form> : undefined} />
    <Flash sp={sp} />
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong> for {c.name}, so positions can&apos;t be read.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}

    {groups.length > 0 && (view !== "now" || focus || group || layout === "list") && <Card title="Keyword groups" padded={false} className="mb-6" actions={group ? <Link href={href({}, "")} className="text-sm text-blue-700">Show all keywords</Link> : undefined}>
      <div className="overflow-x-auto"><table className="rank-table">
        <thead><tr><th>Group</th><th>Keywords</th><th title="Average Search Console position of the keywords in this group that rank">Avg position</th><th>In top 10</th><th>Moved up</th><th>Dropped</th><th>Clicks · 7d</th></tr></thead>
        <tbody>{groupStats(rows, c.rankGroupOrder).map((g) => { const key = g.group ?? "_none"; return <tr key={key} className={group === key ? "bg-blue-50" : undefined}>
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
      <Link href={href({})} className={!bucket && !moved && !mainOnly ? "is-active" : ""}><strong>{inGroup.length}</strong><span>{group ? groupLabel : "Tracked"}</span></Link>
      <Link href={href({ main: "1" })} className={mainOnly ? "is-active" : ""} title="Main keywords come first in all SEO work"><strong className="text-amber-600">★ {mainCount}</strong><span>Main</span></Link>
      {BUCKETS.map((b) => <Link key={b} href={href({ bucket: b })} className={`${bucket === b ? "is-active" : ""} rank-${b}`}><strong>{counts[b]}</strong><span>{BUCKET_LABEL[b]}</span></Link>)}
      <Link href={href({ moved: "up" })} className={moved === "up" ? "is-active" : ""}><strong className="text-emerald-700">▲ {up}</strong><span>Moved up</span></Link>
      <Link href={href({ moved: "down" })} className={moved === "down" ? "is-active" : ""}><strong className="text-red-700">▼ {down}</strong><span>Dropped</span></Link>
    </div>}

    {rows.length > 0 && <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <span className="inline-flex gap-1">{([["now", "Current"], ["history", "Daily history"], ["compare", "Compare dates"]] as const).map(([v, label]) => <Link key={v} href={href({ ...(v !== "now" ? { view: v } : {}), src })} className={`btn btn-sm ${view === v && !focus ? "btn-primary" : ""}`}>{label}</Link>)}</span>
      {view !== "now" || focus ? <SourceSwitch src={src} hasLive={hasLive} link={(q) => viewLink(focus ? { kw: focus.id, ...q } : q)} /> : null}
    </div>}
    {focus && <KeywordHistory k={focus} {...viewProps} />}
    {focus && <KeywordExtras keyword={focus.keyword} x={extras.get(focus.id)} ctr={ctrs.get(focus.id)!} clientId={c.id} />}
    {!focus && view === "history" && <RankHistoryGrid rows={shown} days={days} {...viewProps} />}
    {!focus && view === "compare" && <RankCompare rows={shown} from={from} to={to} {...viewProps} />}

    {!focus && view === "now" && rows.length > 0 && <Card title={`${group ? `${groupLabel} · ` : ""}${mainOnly ? "Main keywords" : bucket ? BUCKET_LABEL[bucket] : moved === "up" ? "Moved up this week" : moved === "down" ? "Dropped this week" : "Tracked keywords"}`} padded={false} className="mb-6" actions={!group && groups.length > 0 ? <span className="inline-flex flex-wrap items-center gap-2">{sortable && c.rankGroupOrder?.length ? <form action={resetGroupOrder}><input type="hidden" name="clientId" value={c.id} /><SubmitButton className="btn btn-sm" pendingText="Sorting…" confirm="Put the groups back in A–Z order?">Sort A–Z</SubmitButton></form> : null}{accordion && sections.length > 1 && <GroupsOpenAll />}<span className="rank-layout" role="group" aria-label="Show keywords">{([["groups", "Groups"], ["list", "List"]] as const).map(([k, label]) => <Link key={k} href={`/seo/rankings?${new URLSearchParams({ client: c.id, ...Object.fromEntries(Object.entries({ main: one(sp.main), bucket: one(sp.bucket), moved: one(sp.moved) }).filter(([, v]) => v) as [string, string][]), ...(k === "list" ? { layout: "list" } : {}) })}`} aria-current={layout === k ? "true" : undefined}>{label}</Link>)}</span></span> : undefined}>
      {!shown.length ? <div className="p-5"><Empty title="No keywords here" /></div> : accordion ? <div className="overflow-x-auto"><table className={`rank-table rank-grouped${sortable ? " rank-sortable" : ""}`}>
        {tableHead}
        <GroupOrder key={sections.map((g) => g.key).sort().join("|")} clientId={c.id} enabled={sortable} groups={sections.map((g) => { const volSum = g.rows.length ? rows.filter((r) => (r.group ?? "_none") === g.key).reduce((a, r) => a + (vol.get(r.keyword)?.searches ?? 0), 0) : 0; const dist = BUCKETS.filter((b) => g.dist[b]).map((b) => `${BUCKET_LABEL[b]}: ${g.dist[b]}`).join(" · ");
          return { key: g.key, node: <tbody key={g.key} className="rank-gbody" data-gkey={g.key} data-open={g.open ? "true" : "false"}>
          <tr className="rank-grow">
            <td><GroupTick label={g.label} /></td>
            <td><GroupHandle groupKey={g.key} label={g.label} /><GroupToggle clientId={c.id} groupKey={g.key} label={g.label} count={g.stats.keywords} shown={g.rows.length} open={g.open} remember={!(bucket || moved || mainOnly)} /></td>
            <td className="tabular-nums" title="Monthly Google searches, added up for the keywords that have a figure">{volSum ? volumeLabel(volSum) : <span className="text-slate-400">—</span>}</td>
            <td title="Average Search Console position of the group's keywords that rank"><span className={`rank-pos rank-${bucketOf(g.stats.avgPosition)}`}>{g.stats.avgPosition ?? "—"}</span><span className="ml-2 text-xs font-normal text-slate-500" title="Keywords in the top 10">{g.stats.top10}/{g.stats.keywords} top 10</span></td>
            {showLive && <td />}
            <td>{g.stats.up || g.stats.down ? <span className="inline-flex gap-2">{g.stats.up > 0 && <span className="text-emerald-700">▲ {g.stats.up}</span>}{g.stats.down > 0 && <span className="text-red-700">▼ {g.stats.down}</span>}</span> : <span className="text-slate-400">—</span>}</td>
            <td><span className="rank-dist" role="img" aria-label={dist} title={dist}>{BUCKETS.map((b) => g.dist[b] ? <span key={b} className={`rank-dist-${b}`} style={{ flexGrow: g.dist[b] }} /> : null)}</span></td>
            <td className="tabular-nums">{g.stats.clicks}</td><td className="tabular-nums">{g.impressions}</td>
            <td /><td /><td />
            <td><Link href={href({}, g.key)} className="rank-gonly" title={`Show only ${g.label}`} aria-label={`Show only ${g.label}`}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8v6l-4 2v-8z" /></svg></Link></td>
          </tr>
          {g.rows.map(keywordRow)}
        </tbody> }; })} />
      </table></div> : <div className="overflow-x-auto"><table className="rank-table">
        {tableHead}
        <tbody>{shown.map(keywordRow)}</tbody>
      </table></div>}
      {shown.length > 0 && <div className="flex flex-wrap items-end gap-4 border-t border-slate-100 p-4">
        <form id="kw-move" action={moveKeywords} className="flex flex-wrap items-center gap-2">{id}<input type="hidden" name="view" value={group} />{layout === "list" && <input type="hidden" name="layout" value="list" />}
          {groupInput("Move ticked keywords to group")}<SubmitButton className="btn btn-sm" pendingText="Moving…">Move</SubmitButton>
          <SubmitButton className="btn btn-sm" formAction={markMainTicked} pendingText="Saving…">★ Mark ticked as main</SubmitButton>
          <SubmitButton className="btn btn-sm" formAction={unmarkMainTicked} pendingText="Saving…">Unmark main</SubmitButton>
          {canManage && dfsOn && c.website && <SubmitButton className="btn btn-sm" formAction={checkLiveTicked} pendingText="Requesting…" permission="manage_clients" confirm="Check the ticked keywords on a live Google results page now? Paid through DataForSEO, within the monthly limit.">Check ticked live</SubmitButton>}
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
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="main" value="1" /> Main keywords: put these first in all SEO work</label>
          <p className="text-xs text-slate-500">Tracked keywords are this client&apos;s targets: the SEO queue, title rewrites, refreshes, internal links and article ideas work on them first, and main keywords before everything else. Optional. Group by product, service or city to see average position per group. A line ending in “:” starts a group for the lines below it. Adding a keyword you already track moves it to the group.</p>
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
          <p className="text-slate-600">Checks a real Google results page ({cfg.depth} results, {cfg.device === "desktop" ? "computer" : "phone"}, {c.serpLocation ? c.serpLocation.split(",")[0] : cfg.locationCode === 2356 ? "India" : `location ${cfg.locationCode}`}) and notes the map pack and AI Overviews every day for each tracked keyword. Works for keywords Search Console has no data for. Paid through DataForSEO: about ${estimateCost(Math.max(rows.length, 1) * 30, cfg.depth).toFixed(2)} a month for {count(Math.max(rows.length, 1), "keyword")}.</p>
          {!dfsOn ? <p className="text-slate-500">Add DataForSEO in <Link href="/settings?tab=connections#settings-keyword-data">Settings → Connections → Keyword data</Link> first.</p>
            : !c.website ? <p className="text-slate-500">Add {c.name}&apos;s website in Client setup so results can be matched.</p>
            : <p className="text-xs text-slate-500">{`This month: ${usd(spent.costUsd)} of ${usd(cfg.monthlyCapUsd)} limit used across all clients.`}</p>}
          {canManage && dfsOn && c.website ? <div className="flex flex-wrap gap-2">
            <form action={toggleSerpTracking}>{id}<input type="hidden" name="on" value={c.serpTracking ? "0" : "1"} /><SubmitButton className={c.serpTracking ? "btn btn-sm" : "btn btn-sm btn-primary"} confirm={c.serpTracking ? undefined : `Turn on paid daily live checks for ${c.name}?`}>{c.serpTracking ? "Turn off" : "Turn on"}</SubmitButton></form>
            {c.serpTracking && rows.length > 0 && <form action={checkLiveNow}>{id}<SubmitButton className="btn btn-sm" pendingText="Requesting…">Check live positions now</SubmitButton></form>}
          </div> : !canManage && <p className="text-xs text-slate-500">An owner or admin can turn this on.</p>}
          {canManage && dfsOn && c.website && <form action={saveSerpLocation} className="flex flex-wrap items-end gap-2">{id}
            <label className="text-xs text-slate-600"><span className="block">City to check from (local businesses)</span><input name="location" className="input" style={{ width: 260 }} defaultValue={c.serpLocation ?? ""} placeholder="Mumbai,Maharashtra,India" /></label>
            <SubmitButton className="btn btn-sm" pendingText="Saving…">Save city</SubmitButton>
            <span className="w-full text-xs text-slate-500">Google ranks local results by where the searcher is. Blank = the whole country.</span>
          </form>}
        </div>
      </Card>
    </div>
    {rows.length > 0 && <p className="mt-4 text-xs text-slate-500">{count(rows.filter((r) => !r.points.length).length, "keyword")} with no Google data in 90 days. Position is Google’s own figure: the site’s top result for that search. Big drops (5+ places, falling off page 1, or a page-1 keyword no longer showing) create an alert, but only for keywords with 20+ impressions a week, as smaller ones move by chance.</p>}
  </>;
}

function CtrCell({ x }: { x: CtrCheck }) {
  if (x.status === "none") return <span className="text-slate-400">—</span>;
  const tone = x.status === "low" ? "text-red-700" : x.status === "high" ? "text-emerald-700" : "text-slate-500";
  return <span title={x.typical === null ? undefined : `Typical at position ${x.position}: about ${x.typical}%. ${x.clicks} clicks from ${x.impressions} impressions.`}>{x.ctr}%
    {x.typical !== null && x.status !== "few" && <span className={`block whitespace-nowrap text-[11px] ${tone}`}>Typical {x.typical}%{x.status === "low" ? " ▼" : x.status === "high" ? " ▲" : ""}</span>}
    {x.status === "few" && <span className="block text-[11px] text-slate-400">few impressions</span>}</span>;
}

/** One keyword, last 28 days: every page of the site that showed, position by country, CTR, and who ranks above. */
function KeywordExtras({ keyword, x, ctr, clientId }: { keyword: string; x: RankExtra | undefined; ctr: CtrCheck; clientId: string }) {
  const path = (u: string) => { try { const p = new URL(u).pathname; return p === "/" ? "Home" : decodeURIComponent(p); } catch { return u; } };
  return <div className="mb-6 grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
    <Card title={`Your pages for “${keyword}” · ${RANK_WINDOW_DAYS} days`} padded={false}>
      {!x?.pages.length ? <p className="p-5 text-sm text-slate-500">No page showed for this search in the last {RANK_WINDOW_DAYS} days.</p> : <>
        <div className="overflow-x-auto"><table className="rank-table"><thead><tr><th>Page</th><th>Share</th><th>Position</th><th>Clicks</th></tr></thead>
          <tbody>{x.pages.slice(0, 8).map((p) => <tr key={p.page}><td className="max-w-[220px] truncate"><a href={p.page} target="_blank" rel="noreferrer" className="link" title={p.page}>{path(p.page)}</a></td><td>{p.share}%</td><td>{p.position}</td><td>{p.clicks}</td></tr>)}</tbody></table></div>
        <p className="p-4 text-xs text-slate-600">{x.competing ? <>Several pages share this search, so Google keeps switching between them. Pick one to target it and link to it from the others. <Link href={`/seo/search-data?${new URLSearchParams({ client: clientId, view: "competing", q: keyword })}`} className="link">See in Pages competing →</Link></> : "One page carries this search."}</p>
      </>}
    </Card>
    <Card title="Position by country" padded={false}>
      {!x?.countries.length ? <p className="p-5 text-sm text-slate-500">No impressions in the last {RANK_WINDOW_DAYS} days.</p> : <>
        <div className="overflow-x-auto"><table className="rank-table"><thead><tr><th>Country</th><th>Position</th><th>Impressions</th><th>Clicks</th></tr></thead>
          <tbody>{x.countries.map((r) => <tr key={r.country}><td>{r.name}</td><td><span className={`rank-pos rank-${bucketOf(r.position)}`}>{r.position}</span></td><td>{r.impressions}</td><td>{r.clicks}</td></tr>)}</tbody></table></div>
        <p className="p-4 text-xs text-slate-600">The main Position is an average over every country. CTR {ctr.ctr}%{ctr.typical !== null ? ` against a typical ${ctr.typical}% at position ${ctr.position}` : ""}.</p>
      </>}
    </Card>
    <Card title={`Who ranks${x?.serpDate ? ` · live check ${x.serpDate}` : ""}`} padded={false}>
      {!x?.serp.length ? <p className="p-5 text-sm text-slate-500">No live check for this keyword yet. Tick it in the table and use “Check ticked live”, or turn on daily live checks below.</p> :
        <div className="overflow-x-auto"><table className="rank-table"><thead><tr><th>#</th><th>Site</th></tr></thead>
          <tbody>{x.serp.map((r) => <tr key={r.domain} className={r.you ? "bg-emerald-50" : undefined}><td>{r.position}</td><td className="max-w-[260px] truncate">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="link" title={r.url}>{r.domain}</a> : r.domain}{r.you && <Badge tone="green">You</Badge>}{r.url && <span className="block truncate text-[11px] text-slate-500">{path(r.url)}</span>}</td></tr>)}</tbody></table></div>}
    </Card>
  </div>;
}
