import { SEO_PAGE } from "@/lib/seo-pages";
import { adviceOf } from "@/lib/advice";
import Link from "@/components/client-link";
import { MoveArrow } from "./move-arrow";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { pausedKeywords } from "@/lib/tracked-keywords";
import { clickRates, rankTable, suggestKeywords, rankExtras, MAX_KEYWORDS, type RankExtra, type TrackedKeyword } from "@/lib/rank-tracker";
import { rankBasis, windowStart, type RankBasis } from "@/lib/rank-points";
import { MIN_IMPRESSIONS, NOT_SHOWING, TOO_LITTLE, ctrText, enoughData, positionText, sumVolumes } from "@/lib/seo-number-rules";
import { ctrCheck, toBeat, RANK_WINDOW_DAYS, type CtrCheck } from "@/lib/rank-insight-math";
import { serpMix, intentCheck, directoryShare } from "@/lib/serp-mix-rules";
import { keywordKind } from "@/lib/keyword-data-math";
import { lowRateText } from "@/lib/ctr-benchmark";
import { bucketOf, sparkPath, groupStats, groupSections, byGroupOrder, BUCKET_LABEL, targetCheck, groupTarget, suggestGroup, type Bucket } from "@/lib/rank-math";
import { GroupToggle, GroupTick, GroupsOpenAll, GroupOrder, GroupHandle, TickedCount, OpenPanel } from "@/components/rank-group-controls";
import { PageHeader, Card, Empty, Flash, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { Select } from "./select";
import { trackKeywords, resetGroupOrder, untrackTicked, moveKeywords, markMain, markMainTicked, unmarkMainTicked, setTargetTicked, renameGroup, refreshRanks, toggleSerpTracking, checkLiveNow, checkLiveTicked, updateVolumes, saveSerpLocation } from "@/app/(app)/seo/rank-actions/actions";
import { count } from "@/lib/format";
import { requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { volumesFor, livePositions, liveHistory, spentThisMonth } from "@/lib/keyword-data";
import { historyCols, compareCols, CompareDates, KeywordHistory, SourceSwitch, type RankSource } from "./rank-history";
import { daysAgo, today } from "@/lib/dates";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { getSchedule } from "@/lib/tool-schedules";
import { runsPerMonth, scheduleText } from "@/lib/tool-schedule-rules";
import { volumeLabel, volumeState, volumeCell, dataforseoReady, estimateCost, monthlyLiveCost, usd } from "@/lib/keyword-data-math";

const BUCKETS: Bucket[] = ["top3", "top10", "striking", "deep", "few", "none"];
const SHORT: Record<Bucket, string> = { top3: "Top 3", top10: "4–10", striking: "11–20", deep: "21+", few: "Too little data", none: "Not showing" };
const shortUrl = (u: string | null) => { if (!u) return "—"; try { const x = new URL(u); return x.pathname === "/" ? "Home" : decodeURIComponent(x.pathname); } catch { return u; } };

/** SEO > Rankings: daily Google position for the keywords each client cares about. */
export async function RankTracker({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title={SEO_PAGE.rankings} description="Daily Google position for the keywords each client cares about." /><ChooseClient path="/seo/rankings" why="Keyword positions are tracked for one client at a time." /></>;
  const basis = await rankBasis(c.id);
  const [plan, rows, ideas, user, cfg, paused] = await Promise.all([getSchedule("rankings"), rankTable(c.id, basis), suggestKeywords(c.id), requireUser(), getKeywordDataConfig(), pausedKeywords(c.id)]);
  const [vol, live, spent, history, extras, rates] = await Promise.all([volumesFor(c.id, [...rows.map((r) => r.keyword), ...ideas.map((k) => k.keyword)]), livePositions(rows.map((r) => r.id)), spentThisMonth(), liveHistory(rows.map((r) => r.id), daysAgo(95)), rankExtras(c, rows), clickRates(c.id)]);
  const advice = await adviceOf(c.id);
  const ctrFrom = windowStart(basis, RANK_WINDOW_DAYS);
  const ctrs = new Map(rows.map((r) => [r.id, ctrCheck(r.points, ctrFrom, r.current, rates, r.page)]));
  const canManage = hasPermission(user.role, "manage_clients"), dfsOn = dataforseoReady(cfg), volOn = Boolean(cfg.plannerCustomerId || c.googleAdsCustomerId || dfsOn);
  const showLive = c.serpTracking || live.size > 0;
  const liveCell = (id: string) => {
    const l = live.get(id);
    if (!l) return <span className="text-xs text-slate-400">{c.serpTracking && dfsOn ? "Waiting" : "—"}</span>;
    const moved = l.position !== null && l.previous !== null ? l.previous - l.position : null;
    return <span title={`Checked ${l.date}${l.url ? ` · ${l.url}` : ""}`}>{l.position === null ? <span className="text-xs text-slate-500">Not in top {l.depth}</span> : <span className={`rank-pos rank-${bucketOf(l.position)}`}>{l.position}</span>}{moved ? <span className={`ml-1 text-xs ${moved > 0 ? "trend-good" : "trend-bad"}`}><MoveArrow dir={moved > 0 ? "up" : "down"} />{Math.abs(moved)}</span> : null}{l.localPack ? <span className="ml-1"><Badge tone="green">Map #{l.localPack}</Badge></span> : null}{l.aiOverview ? <span className="ml-1" title="Google showed an AI Overview above the results"><Badge tone="indigo">AI</Badge></span> : null}</span>;
  };
  const bucket = (BUCKETS as string[]).includes(one(sp.bucket) ?? "") ? one(sp.bucket) as Bucket : null;
  const moved = one(sp.moved);
  // Keyword groups: "_none" = keywords without a group. Buckets and the table follow the chosen group.
  const groups = [...new Set(rows.flatMap((r) => r.group ? [r.group] : []))].sort(byGroupOrder(c.rankGroupOrder));
  const gp = one(sp.group) ?? "", group = gp === "_none" || groups.includes(gp) ? gp : "";
  const groupLabel = group === "_none" ? "Ungrouped" : group;
  const inGroup = group ? rows.filter((r) => group === "_none" ? !r.group : r.group === group) : rows;
  const counts = Object.fromEntries(BUCKETS.map((b) => [b, inGroup.filter((r) => bucketOf(r.current, r.state) === b).length])) as Record<Bucket, number>;
  const up = inGroup.filter((r) => (r.change ?? 0) >= 1).length, down = inGroup.filter((r) => (r.change ?? 0) <= -1).length;
  const mainOnly = one(sp.main) === "1", mainCount = inGroup.filter((r) => r.main).length;
  // Main keywords first, then by position.
  const shown = inGroup
    .filter((r) => (!mainOnly || r.main) && (!bucket || bucketOf(r.current, r.state) === bucket) && (!moved || (moved === "up" ? (r.change ?? 0) >= 1 : (r.change ?? 0) <= -1)))
    .sort((a, b) => Number(b.main) - Number(a.main) || (a.current ?? 999) - (b.current ?? 999));
  // Keyword list layout: by group (collapsible sections, the default) or one flat list.
  const layout = one(sp.layout) === "list" ? "list" : "groups";
  // Views: the current table, daily history (dates as columns) or two dates compared — all in the same table, groups and filters; or one keyword's full history.
  const view = one(sp.view) === "history" ? "history" : one(sp.view) === "compare" ? "compare" : "now";
  const hasLive = history.size > 0;
  const src: RankSource = one(sp.src) === "gsc" || !hasLive ? "gsc" : one(sp.src) === "live" || c.serpTracking ? "live" : "gsc";
  const liveEnd = [...history.values()].reduce((m, h) => (h.length && h.at(-1)!.date > m ? h.at(-1)!.date : m), ""), end = { live: liveEnd || today(), gsc: basis.end };
  const days = [7, 14, 30].includes(Number(one(sp.days))) ? Number(one(sp.days)) : 14;
  const isDate = (d: string | undefined): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const to = isDate(one(sp.to)) ? one(sp.to)! : end[src], from = isDate(one(sp.from)) ? one(sp.from)! : new Date(new Date(`${to}T00:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  const viewQ: Record<string, string> = view === "now" ? {} : { view, src, ...(view === "history" ? { days: String(days) } : { from, to }) };
  const filterQ: Record<string, string> = { ...(mainOnly ? { main: "1" } : {}), ...(bucket ? { bucket } : {}), ...(moved === "up" || moved === "down" ? { moved } : {}) };
  const href = (q: Record<string, string>, g = group) => `/seo/rankings?${new URLSearchParams({ client: c.id, ...(g ? { group: g } : {}), ...(layout === "list" ? { layout } : {}), ...viewQ, ...q })}`;
  const viewLink = (q: Record<string, string>) => href({ src, ...q });
  // Hidden fields so a form on this page comes back to the same view.
  const keep = Object.entries({ ...(layout === "list" ? { layout } : {}), ...(view === "now" ? {} : { mode: view, src, ...(view === "history" ? { days: String(days) } : { from, to }) }) }).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const focus = rows.find((r) => r.id === one(sp.kw));
  const viewProps = { live: history, src, end, vol, link: viewLink };
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const groupInput = (label: string) => <label className="rank-group-field"><span>{label}</span><Select name="group" defaultValue={group && group !== "_none" ? group : ""} allowCustom searchable menuLabel="Keyword group" aria-label={label} searchPlaceholder="Find a group or type a new one" customLabel="New group"><option value="">No group</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</Select></label>;
  // Current view without a chosen group: one collapsible section per group (like SE Ranking's grouped list).
  const accordion = !group && groups.length > 0 && layout === "groups";
  const filtered = Boolean(bucket || moved || mainOnly), sections = accordion ? groupSections(rows, shown, filtered, c.rankGroupOrder) : [];
  // Groups can be dragged into order by anyone who can edit keywords, on the unfiltered view (so every group is there).
  const sortable = accordion && !filtered && sections.filter((g) => g.key !== "_none").length > 1 && hasPermission(user.role, "edit_content");
  const hist = !focus && view === "history" ? historyCols({ rows: shown, live: history, src, end, days }) : null;
  const cmp = !focus && view === "compare" ? compareCols({ rows: shown, live: history, src, from, to }) : null;
  const cols = hist ?? cmp;
  const tableHead = <thead><tr><th className="w-8"><span className="sr-only">Select</span></th><th>Keyword</th><th title="Average monthly Google searches (Google Ads Keyword Planner)">Searches</th>{cols ? cols.head : <><th title={`Search Console, last 7 days, the site’s best page. ${basis.why} Hover a figure for phone, computer and best.`}>Position<span className="block font-normal">{basis.label}</span></th>{showLive && <th title="Position on a real Google results page (DataForSEO). Hover for the page and who ranks just above.">Live</th>}<th>Change</th><th title="Position over the last 90 days. Group rows show how the group’s keywords spread across positions.">Trend</th><th title="Clicks in the last 7 days (Search Console)">Clicks</th><th title="Impressions in the last 7 days (Search Console)">Impr.</th><th title={`Click-through rate over the last ${RANK_WINDOW_DAYS} days, against what that position usually gets`}>CTR</th><th>Ranking page</th></>}</tr></thead>;
  const keywordRow = (r: (typeof rows)[number]) => {
    const x = extras.get(r.id), next = toBeat(x?.serp ?? []).at(-1), v = vol.get(r.keyword), cell = volumeCell(volumeState(v, ctrs.get(r.id)?.impressions));
    const posTip = [r.mobile !== null || r.desktop !== null ? `Phone ${r.mobile ?? "—"} · Computer ${r.desktop ?? "—"}` : "", r.best != null ? `Best ${r.best}` : "", "7-day average"].filter(Boolean).join(" · ");
    return <tr key={r.id} className="rank-kw">
          <td><input type="checkbox" name="id" value={r.id} form="kw-move" aria-label={`Select “${r.keyword}”`} /></td>
          <td className="rank-kwcell"><form action={markMain} className="inline">{id}<input type="hidden" name="id" value={r.id} /><input type="hidden" name="main" value={r.main ? "0" : "1"} /><input type="hidden" name="view" value={group} />{keep}<button className={`rank-main${r.main ? " is-main" : ""}`} title={r.main ? "Priority keyword: comes first in all SEO work. Click to unmark." : "Mark as priority keyword"} aria-label={r.main ? `Unmark “${r.keyword}” as priority` : `Mark “${r.keyword}” as priority`} aria-pressed={r.main}><i aria-hidden="true" /></button></form><Link href={href({ kw: r.id })} className="rank-kwlink" title="Daily ranking history">{r.keyword}</Link>{!cols && keywordKind(r.keyword) === "buyer" && <span className="rank-tag rank-tag-green" title="Buyer search: the words show someone ready to buy or enquire, so it is worth more than its volume suggests">Buyer</span>}{!cols && bucketOf(r.current) === "striking" && !advice.keyword(r.keyword) && <span className="rank-tag rank-tag-amber" title="Page 2: a small improvement reaches page 1">Easy win</span>}{!cols && advice.keyword(r.keyword) && <span className="rank-tag" title={advice.keyword(r.keyword)!.text}>Against client rules</span>}{!cols && advice.remind(r.keyword).map((x) => <span key={x} className="block text-xs text-amber-800">Client rule: {x}</span>)}{!group && !accordion && r.group && <span className="rank-tag">{r.group}</span>}</td>
          <td className={`tabular-nums${v && v.searches === null ? " text-slate-500" : ""}`} title={`${cell.hint}${v?.competition ? ` Ad competition: ${v.competition}.` : ""}`}>{cell.text}</td>
          {cols ? cols.cells(r.id) : <><td title={r.current !== null ? posTip : undefined}><RankCell r={r} connected={basis.connected} /></td>
          {showLive && <td title={next ? `Next above: #${next.position} ${next.url ?? next.domain}` : undefined}>{liveCell(r.id)}</td>}
          <td className="tabular-nums">{r.change === null || Math.abs(r.change) < 0.5 ? <span className="text-slate-300">—</span> : r.change > 0 ? <span className="trend-good"><MoveArrow dir="up" />{r.change}</span> : <span className="trend-bad"><MoveArrow dir="down" />{Math.abs(r.change)}</span>}</td>
          <td>{r.points.length > 1 ? <svg className="rank-spark" width="80" height="22" viewBox="0 0 90 24" role="img" aria-label={`Position from ${r.points[0].position} to ${r.points.at(-1)!.position}`}><path d={sparkPath(r.points)} fill="none" stroke="#4f7bff" strokeWidth="1.5" /></svg> : <span className="text-xs text-slate-400">{r.points.length ? "1 day" : "No data"}</span>}</td>
          <td className="tabular-nums">{r.clicks}</td><td className="tabular-nums">{r.impressions}</td><td><CtrCell x={ctrs.get(r.id)!} /></td>
          <td className="rank-pagecell">{r.page ? <a href={r.page} target="_blank" rel="noreferrer" className="link rank-pagelink" title={r.page}>{shortUrl(r.page)}</a> : <span className="text-slate-300">—</span>}{(() => { const t = targetCheck(r.target, r.page); return t.status === "wrong_page" ? <span className="rank-tag rank-tag-amber" title={t.text}>Not the target</span> : null; })()}{(() => { const ic = intentCheck(serpMix(x?.serp ?? []), r.target ?? r.page); return ic.status === "mismatch" ? <span className="rank-tag rank-tag-amber" title={ic.text}>Wrong page type</span> : ic.status === "directories" ? <span className="rank-tag" title={ic.text}>Directories lead</span> : null; })()}{!r.group && groups.length > 0 && (() => { const sg = suggestGroup(r.page, rows); return sg ? <span className="rank-tag" title={`Keywords in “${sg}” rank on the same page. Tick it and use Move to group it.`}>Fits “{sg}”</span> : null; })()}{x?.competing && <Link href={`/seo/search-data?${new URLSearchParams({ client: c.id, view: "competing", q: r.keyword })}`} className="rank-tag rank-tag-amber" title="Two or more of the site's pages share this search's impressions">{x.pages.length} pages</Link>}{r.page && <Link href={`/seo/page-improve?${new URLSearchParams({ client: c.id, page: r.page, keyword: r.keyword })}`} className="rank-iconbtn" title="Improve this page for this keyword" aria-label={`Improve the ranking page for “${r.keyword}”`}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></Link>}</td></>}
        </tr>;
  };
  return <>
    <PageHeader title={SEO_PAGE.rankings} description={`${c.name} · daily Google positions for the keywords you track`}
      actions={<span className="inline-flex flex-wrap gap-2">{c.gscSiteUrl && rows.length > 0 && <form action={refreshRanks}>{id}<SubmitButton className="btn" pendingText="Updating…">↻ Update positions</SubmitButton></form>}<OpenPanel target="add-keywords" className="btn btn-primary">+ Add keywords</OpenPanel></span>} />
    <Flash sp={sp} />
    {paused.length > 0 && <details className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"><summary>{count(paused.length, "excluded keyword")} not tracked</summary>
      <p className="mt-2 text-slate-600">{paused.join(", ")}</p><p className="mt-2 text-xs text-slate-500">Excluded in keyword research. Past positions are kept: set a keyword to Keep and tracking carries on. <Link href={`/seo/sheet?client=${c.id}&view=excluded`} className="link">Open the excluded list</Link></p></details>}
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong> for {c.name}, so positions can&apos;t be read.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}

    {groups.length > 0 && (focus || group || layout === "list") && <Card title="Keyword groups" padded={false} className="mb-6" actions={group ? <Link href={href({}, "")} className="text-sm text-blue-700">Show all keywords</Link> : undefined}>
      <div className="overflow-x-auto"><table className="rank-table">
        <thead><tr><th>Group</th><th>Keywords</th><th title="Average position of the keywords in this group that have one">Avg position</th><th>In top 10</th><th>Moved up</th><th>Dropped</th><th>Clicks · 7d</th></tr></thead>
        <tbody>{groupStats(rows, c.rankGroupOrder).map((g) => { const key = g.group ?? "_none"; return <tr key={key} className={group === key ? "bg-blue-50" : undefined}>
          <td className="font-medium"><Link href={href({}, key)} className="link">{g.group ?? "Ungrouped"}</Link></td>
          <td>{g.keywords}{g.ranking < g.keywords && <span className="text-xs text-slate-400"> · {g.keywords - g.ranking} without a position</span>}</td>
          <td><span className={`rank-pos rank-${bucketOf(g.avgPosition)}`}>{g.avgPosition ?? "—"}</span></td>
          <td>{g.top10} <span className="text-xs text-slate-400">of {g.keywords}</span></td>
          <td>{g.up ? <span className="trend-good"><MoveArrow dir="up" />{g.up}</span> : <span className="text-slate-400">0</span>}</td>
          <td>{g.down ? <span className="trend-bad"><MoveArrow dir="down" />{g.down}</span> : <span className="text-slate-400">0</span>}</td>
          <td>{g.clicks}</td>
        </tr>; })}</tbody>
      </table></div>
    </Card>}

    {rows.length > 0 && <div className="rank-toolbar">
      <nav className="rank-chips" aria-label="Filter keywords">
        <Link href={href({})} aria-current={!bucket && !moved && !mainOnly ? "true" : undefined}>{group ? groupLabel : "All"} <b>{inGroup.length}</b></Link>
        <Link href={href({ main: "1" })} aria-current={mainOnly ? "true" : undefined} title="Priority keywords come first in all SEO work"><i className="rank-dot rank-dot-main" aria-hidden="true" />Priority <b>{mainCount}</b></Link>
        <span className="rank-chips-sep" aria-hidden="true" />
        {BUCKETS.map((b) => <Link key={b} href={href({ bucket: b })} aria-current={bucket === b ? "true" : undefined} title={BUCKET_LABEL[b]}><i className={`rank-dot rank-dist-${b}`} aria-hidden="true" />{SHORT[b]} <b>{counts[b]}</b></Link>)}
        <span className="rank-chips-sep" aria-hidden="true" />
        <Link href={href({ moved: "up" })} aria-current={moved === "up" ? "true" : undefined} title="Moved up this week"><span className="trend-good" aria-hidden="true"><MoveArrow dir="up" /></span> Up <b>{up}</b></Link>
        <Link href={href({ moved: "down" })} aria-current={moved === "down" ? "true" : undefined} title="Dropped this week"><span className="trend-bad" aria-hidden="true"><MoveArrow dir="down" /></span> Down <b>{down}</b></Link>
      </nav>
      <span className="inline-flex flex-wrap items-center gap-2">
        {view !== "now" || focus ? <SourceSwitch src={src} hasLive={hasLive} link={(q) => viewLink(focus ? { kw: focus.id, ...q } : q)} /> : null}
        <span className="rank-layout" role="group" aria-label="View">{([["now", "Current"], ["history", "Daily history"], ["compare", "Compare dates"]] as const).map(([v, label]) => <Link key={v} href={`/seo/rankings?${new URLSearchParams({ client: c.id, ...(group ? { group } : {}), ...(layout === "list" ? { layout } : {}), ...filterQ, ...(v !== "now" ? { view: v, src } : {}) })}`} aria-current={view === v && !focus ? "true" : undefined}>{label}</Link>)}</span>
      </span>
    </div>}
    {focus && <KeywordHistory k={focus} {...viewProps} />}
    {focus && <KeywordExtras basis={basis} keyword={focus.keyword} x={extras.get(focus.id)} ctr={ctrs.get(focus.id)!} clientId={c.id} />}

    {!focus && rows.length > 0 && <Card title={`${group ? `${groupLabel} · ` : ""}${mainOnly ? "Priority keywords" : bucket ? BUCKET_LABEL[bucket] : moved === "up" ? "Moved up this week" : moved === "down" ? "Dropped this week" : "Tracked keywords"}`} padded={false} className="mb-6" actions={<span className="inline-flex flex-wrap items-center gap-2">
      {hist && <span className="rank-layout" role="group" aria-label="Days shown">{[7, 14, 30].map((d) => <Link key={d} href={href({ days: String(d) })} aria-current={d === days ? "true" : undefined}>{d} days</Link>)}</span>}
      {cmp && <CompareDates link={viewLink} from={from} to={to} max={end[src]} />}
      {!group && groups.length > 0 && <>{sortable && c.rankGroupOrder?.length ? <form action={resetGroupOrder}><input type="hidden" name="clientId" value={c.id} />{keep}<SubmitButton className="rank-ghost" pendingText="Sorting…" confirm="Put the groups back in A–Z order?">Sort A–Z</SubmitButton></form> : null}{accordion && sections.length > 1 && <GroupsOpenAll />}<span className="rank-layout" role="group" aria-label="Show keywords">{([["groups", "Groups"], ["list", "List"]] as const).map(([k, label]) => <Link key={k} href={`/seo/rankings?${new URLSearchParams({ client: c.id, ...filterQ, ...viewQ, ...(k === "list" ? { layout: "list" } : {}) })}`} aria-current={layout === k ? "true" : undefined}>{label}</Link>)}</span></>}</span>}>
      {cmp?.tiles}
      {!shown.length ? <div className="p-5"><Empty title="No keywords here" /></div> : accordion ? <div className="overflow-x-auto"><table className={`rank-table rank-kwtable rank-grouped${sortable ? " rank-sortable" : ""}${cols ? " rank-dated" : ""}`}>
        {tableHead}
        <GroupOrder key={sections.map((g) => g.key).sort().join("|")} clientId={c.id} enabled={sortable} groups={sections.map((g) => { const mine = g.rows.length ? rows.filter((r) => (r.group ?? "_none") === g.key) : [], volSum = sumVolumes(mine.map((r) => ({ searches: vol.get(r.keyword)?.searches, trend: vol.get(r.keyword)?.trend }))); const dist = `${g.stats.top10} of ${g.stats.keywords} in the top 10 · ${BUCKETS.filter((b) => g.dist[b]).map((b) => `${SHORT[b]}: ${g.dist[b]}`).join(" · ")}`;
          return { key: g.key, node: <tbody key={g.key} className="rank-gbody" data-gkey={g.key} data-open={g.open ? "true" : "false"}>
          <tr className="rank-grow">
            <td><GroupTick label={g.label} /></td>
            <td><GroupHandle groupKey={g.key} label={g.label} /><GroupToggle clientId={c.id} groupKey={g.key} label={g.label} count={g.stats.keywords} shown={g.rows.length} open={g.open} remember={!(bucket || moved || mainOnly)} /><Link href={href({}, g.key)} className="rank-gonly" title={`Show only ${g.label}`} aria-label={`Show only ${g.label}`}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8v6l-4 2v-8z" /></svg></Link></td>
            <td className="tabular-nums" title="Monthly Google searches, added up for the keywords that have a figure. Close variants that share one Google figure count once.">{volSum ? volumeLabel(volSum) : <span className="text-slate-400">—</span>}</td>
            {cols ? cols.groupCells(g.rows.map((r) => r.id)) : <><td title={`Average position of the group’s ranking keywords · ${g.stats.top10} of ${g.stats.keywords} in the top 10`}><span className={`rank-pos rank-${bucketOf(g.stats.avgPosition)}`}>{g.stats.avgPosition ?? "—"}</span></td>
            {showLive && <td />}
            <td>{g.stats.up || g.stats.down ? <span className="inline-flex gap-2">{g.stats.up > 0 && <span className="trend-good"><MoveArrow dir="up" />{g.stats.up}</span>}{g.stats.down > 0 && <span className="trend-bad"><MoveArrow dir="down" />{g.stats.down}</span>}</span> : <span className="text-slate-400">—</span>}</td>
            <td><span className="rank-dist" role="img" aria-label={dist} title={dist}>{BUCKETS.map((b) => g.dist[b] ? <span key={b} className={`rank-dist-${b}`} style={{ flexGrow: g.dist[b] }} /> : null)}</span></td>
            <td className="tabular-nums">{g.stats.clicks}</td><td className="tabular-nums">{g.impressions}</td>
            <td />{(() => { const gk = rows.filter((r) => (r.group ?? "_none") === g.key), t = groupTarget(gk), wrong = gk.filter((r) => targetCheck(r.target, r.page).status === "wrong_page").length; return <td className="rank-pagecell">{t && t !== "mixed" ? <a href={t} target="_blank" rel="noreferrer" className="link rank-pagelink" title={`Target page: ${t}`}>{shortUrl(t)}</a> : t === "mixed" ? <span className="text-xs text-slate-500">Several target pages</span> : <span className="text-xs text-slate-400">{g.key === "_none" ? "" : "No target page"}</span>}{wrong > 0 && <span className="rank-tag rank-tag-amber" title="Keywords where Google shows a different page than the target">{wrong} on another page</span>}{(() => { const d = directoryShare(gk.map((r) => extras.get(r.id)?.serp ?? [])); return d.withDirectory ? <span className="rank-tag" title={`Directory listings take ${d.sharePct}% of page-one places for this group: ${d.sites.map((s) => `${s.name} on ${s.keywords} keyword${s.keywords === 1 ? "" : "s"} (best #${s.bestPosition})`).join(", ")}. A good listing there can bring enquiries while the site climbs.`}>Directories {d.sharePct}%</span> : null; })()}</td>; })()}</>}
          </tr>
          {g.rows.map(keywordRow)}
        </tbody> }; })} />
        {hist?.foot(shown.map((r) => r.id), 3)}
      </table></div> : <div className="overflow-x-auto"><table className={`rank-table rank-kwtable${cols ? " rank-dated" : ""}`}>
        {tableHead}
        <tbody>{shown.map(keywordRow)}</tbody>
        {hist?.foot(shown.map((r) => r.id), 3)}
      </table></div>}
      {cols && shown.length > 0 && <p className="rank-table-note">{cols.note}</p>}
      {shown.length > 0 && <div className="rank-bulkwrap" data-ticked="0">
        <p className="rank-bulk-hint">Tick keywords to move them to a group, mark them as priority, check them live or stop tracking them.</p>
        <form id="kw-move" action={moveKeywords} className="rank-bulk">{id}<input type="hidden" name="view" value={group} />{keep}
          <TickedCount form="kw-move" />
          <span className="rank-bulk-sep" aria-hidden="true" />
          {groupInput("Move to")}<SubmitButton className="btn btn-sm" pendingText="Moving…">Move</SubmitButton>
          <span className="rank-bulk-sep" aria-hidden="true" />
          <label className="rank-group-field"><span>Target page</span><input name="target" className="input rank-target-input" placeholder="/page-address/ (blank clears)" aria-label="Target page for ticked keywords" /></label><SubmitButton className="btn btn-sm" formAction={setTargetTicked} pendingText="Saving…">Set target</SubmitButton>
          <span className="rank-bulk-sep" aria-hidden="true" />
          <SubmitButton className="btn btn-sm" formAction={markMainTicked} pendingText="Saving…">Mark as priority</SubmitButton>
          <SubmitButton className="btn btn-sm" formAction={unmarkMainTicked} pendingText="Saving…">Unmark priority</SubmitButton>
          {canManage && dfsOn && c.website && <SubmitButton className="btn btn-sm" formAction={checkLiveTicked} pendingText="Requesting…" permission="manage_clients" confirm="Check the ticked keywords on a live Google results page now? Paid through DataForSEO, within the monthly limit.">Check live</SubmitButton>}
          <SubmitButton className="btn btn-sm rank-danger" formAction={untrackTicked} pendingText="Removing…" confirm="Stop tracking the ticked keywords? Their history is deleted.">Stop tracking</SubmitButton>
        </form>
        {group && group !== "_none" && <form action={renameGroup} className="rank-rename">{id}<input type="hidden" name="from" value={group} />{keep}
          <label className="flex items-center gap-2"><span className="whitespace-nowrap">Rename group</span><input name="to" maxLength={40} className="input" style={{ width: 220 }} defaultValue={group} /></label>
          <SubmitButton className="btn btn-sm" pendingText="Saving…">Save</SubmitButton>
          <small className="field-note is-row">Up to 40 characters. Leave it empty to remove the group; its keywords stay tracked.</small>
        </form>}
      </div>}
    </Card>}

    <details id="add-keywords" className="rank-panel" open={rows.length === 0}>
      <summary><span className="rank-panel-title">Add keywords</span><span className="rank-panel-meta">{rows.length} of {MAX_KEYWORDS} used{ideas.length ? ` · ${count(ideas.length, "suggestion")} from Search Console` : ""}</span></summary>
      <div className="rank-panel-body grid gap-8 xl:grid-cols-2">
        <form action={trackKeywords} className="space-y-3">{id}
          <h3 className="rank-panel-h">Type keywords</h3>
          <textarea name="keywords" rows={7} className="input" placeholder={"One per line, e.g.\nyour product + buyer word\nyour service + city\n\nSeveral groups at once:\nGroup name:\nfirst keyword"} />
          <small className="field-note is-row">One keyword per line. A line ending in “:” starts a group.</small>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">{groupInput("Group")}<label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="main" value="1" /> Priority keywords</label></div>
          <p className="text-xs text-slate-500">Tracked keywords steer the SEO queue, rewrites, refreshes, links and article ideas; priority ones come first. History loads 90 days back.</p>
          <SubmitButton className="btn-primary" pendingText="Adding and loading 90 days…">Track keywords</SubmitButton>
        </form>
        <div>
          <h3 className="rank-panel-h">Suggested from Search Console</h3>
          {!ideas.length ? <p className="text-sm text-slate-500">{c.gscSiteUrl ? "No new suggestions. Every keyword with real impressions on page 1–2 is already tracked." : "Connect Search Console to get suggestions."}</p> :
            <form action={trackKeywords} className="space-y-3">{id}
            <ul className="divide-y divide-slate-100">{ideas.map((k) => <li key={k.keyword} className="py-1.5"><label className="flex items-center gap-3 text-sm"><input type="checkbox" name="keyword" value={k.keyword} defaultChecked={k.easy} /><span className="flex-1 font-medium text-slate-800">{k.keyword}</span>{k.easy && <span className="rank-tag rank-tag-amber">Easy win</span>}<span className="w-40 text-right text-xs text-slate-500">{vol.get(k.keyword)?.searches != null && <>{volumeLabel(vol.get(k.keyword)!.searches)}/mo · </>}pos {k.position} · {k.impressions} impr.</span></label></li>)}</ul>
              <div className="flex flex-wrap items-center gap-3">{groupInput("Group")}<SubmitButton className="btn-primary" pendingText="Adding…">Track selected</SubmitButton></div>
            </form>}
        </div>
      </div>
    </details>
    <details className="rank-panel">
      <summary><span className="rank-panel-title">Tracking settings</span><span className="rank-panel-meta">Search volume {volOn ? "on" : "not set up"} · Live Google {c.serpTracking ? "on" : "off"}</span></summary>
      <div className="rank-panel-body grid gap-8 xl:grid-cols-2">
        <div className="space-y-3 text-sm">
          <h3 className="rank-panel-h">Search volume {volOn ? <Badge tone="green">On</Badge> : <Badge tone="gray">Not set up</Badge>}</h3>
            <p className="text-slate-600">Monthly Google searches for each keyword, from Google Ads Keyword Planner (free){dfsOn ? ", or DataForSEO when Google refuses (about $0.08 per 1,000 keywords)" : ""}. Updated about once a month with the daily sync.</p>
            {volOn ? <form action={updateVolumes}>{id}<SubmitButton className="btn btn-sm" pendingText="Updating…">Update search volumes</SubmitButton></form>
              : <p className="text-slate-500">Link this client&apos;s Google Ads account, or pick one Google Ads account for all clients in <Link href="/settings?tab=connections#settings-keyword-data">Settings → Connections → Keyword data</Link>.</p>}
        </div>
        <div className="space-y-3 text-sm">
          <h3 className="rank-panel-h">Live Google positions {c.serpTracking ? <Badge tone="green">On</Badge> : <Badge tone="gray">Off</Badge>}</h3>
            <p className="text-slate-600">Checks a real Google results page ({cfg.depth} results, {cfg.device === "desktop" ? "computer" : "phone"}, {c.serpLocation ? c.serpLocation.split(",")[0] : cfg.locationCode === 2356 ? "India" : `location ${cfg.locationCode}`}) and notes the map pack and AI Overviews. {!plan.on ? "Automatic checks are off for all clients" : plan.every === "day" ? "Priority keywords are checked daily" : `Every keyword is checked ${scheduleText("rankings", plan).replace(/ from .*/, "")}`}{plan.on && plan.every === "day" && cfg.otherEveryDays > 1 ? `, the rest every ${cfg.otherEveryDays} days or sooner when Search Console shows a move` : ""}. {canManage && <><Link href="/settings/tools#rankings" className="link">Change when</Link>. </>}Works for keywords Search Console has no data for. Paid through DataForSEO: about ${(plan.every === "day" ? monthlyLiveCost(rows.filter((r) => r.main).length, Math.max(rows.filter((r) => !r.main).length, rows.length ? 0 : 1), cfg.otherEveryDays, cfg.depth) : estimateCost(Math.max(rows.length, 1) * runsPerMonth(plan), cfg.depth)).toFixed(2)} a month for {count(Math.max(rows.length, 1), "keyword")}.</p>
            {!dfsOn ? <p className="text-slate-500">Add DataForSEO in <Link href="/settings?tab=connections#settings-keyword-data">Settings → Connections → Keyword data</Link> first.</p>
              : !c.website ? <p className="text-slate-500">Add {c.name}&apos;s website in Client setup so results can be matched.</p>
              : <p className="text-xs text-slate-500">{`This month: ${usd(spent.costUsd)} of ${usd(cfg.monthlyCapUsd)} limit used across all clients${cfg.clientCapUsd > 0 ? `; this client's limit is ${usd(cfg.clientCapUsd)}` : ""}.`}</p>}
            {canManage && dfsOn && c.website ? <div className="flex flex-wrap gap-2">
              <form action={toggleSerpTracking}>{id}<input type="hidden" name="on" value={c.serpTracking ? "0" : "1"} /><SubmitButton className={c.serpTracking ? "btn btn-sm" : "btn btn-sm btn-primary"} confirm={c.serpTracking ? undefined : `Turn on paid live checks for ${c.name}?`}>{c.serpTracking ? "Turn off" : "Turn on"}</SubmitButton></form>
              {c.serpTracking && rows.length > 0 && <form action={checkLiveNow}>{id}<SubmitButton className="btn btn-sm" pendingText="Requesting…">Check live positions now</SubmitButton></form>}
            </div> : !canManage && <p className="text-xs text-slate-500">An owner or admin can turn this on.</p>}
            {canManage && dfsOn && c.website && <form action={saveSerpLocation} className="flex flex-wrap items-end gap-2">{id}
              <label className="text-xs text-slate-600"><span className="block">City to check from (local businesses)</span><input name="location" className="input" style={{ width: 260 }} defaultValue={c.serpLocation ?? ""} placeholder="Mumbai,Maharashtra,India" /></label>
              <SubmitButton className="btn btn-sm" pendingText="Saving…">Save city</SubmitButton>
              <small className="field-note is-row">City, state and country, separated by commas. Empty means the whole country.</small>
            </form>}
        </div>
      </div>
      <div className="rank-panel-note">
        <p><strong>How positions work.</strong> Position is Google’s own figure from Search Console: the site’s best page for that search, averaged over the last 7 days and about 2 days behind. <strong>{basis.label}.</strong> {basis.why} The same position is used in reports, alerts, the to-do list and the Claude connector; any other one is named where it is shown. {c.serpTracking ? `Live checks read a real Google page every day (${cfg.device === "desktop" ? "computer" : "phone"}${c.serpLocation ? `, ${c.serpLocation.split(",")[0]}` : ""}). ` : ""}Use Daily history and Compare dates to see any day.</p>
        <p>Big drops (5+ places, falling off page 1, or a page-1 keyword not showing for a whole week) create an alert, but only for keywords with 20+ impressions a week, as smaller ones move by chance. Under 10 impressions a week there is too little data for a position.{rows.length > 0 ? ` ${count(rows.filter((r) => !r.points.length).length, "keyword")} with no Google data in 90 days.` : ""}</p>
      </div>
    </details>
  </>;
}

/** The main position, or in words why there is none. */
function RankCell({ r, connected }: { r: TrackedKeyword; connected: boolean }) {
  if (r.current !== null) return <span className={`rank-pos rank-${bucketOf(r.current)}`}>{r.current}</span>;
  if (r.state === "few") return <span className="text-xs text-slate-500" title={`Only ${r.impressions} impression${r.impressions === 1 ? "" : "s"} in 7 days${r.thin !== null ? `, around position ${r.thin}` : ""}. A position needs ${MIN_IMPRESSIONS}.`}>{TOO_LITTLE}</span>;
  return <span className="text-xs text-slate-500" title={connected ? "Not one impression in the last 7 days with data." : undefined}>{connected ? NOT_SHOWING : "Not connected"}</span>;
}

function CtrCell({ x }: { x: CtrCheck }) {
  if (x.status === "none") return <span className="text-slate-300">—</span>;
  const tone = x.status === "low" ? "text-red-700" : x.status === "high" ? "text-emerald-700" : x.status === "few" || x.status === "moved" ? "text-slate-400" : "text-slate-700";
  const tip = x.status === "few" ? "Too few impressions to judge." : x.status === "moved" ? `The position moved too much in these ${RANK_WINDOW_DAYS} days to judge the clicks.` : x.typical === null ? undefined : x.status === "low" ? lowRateText({ ctr: x.ctr, position: x.position! }, x.typical) : `${x.clicks} clicks, seen ${x.impressions} times. About ${x.typical}% can be expected at position ${x.position}.`;
  return <span className={`tabular-nums ${tone}`} title={tip}>{enoughData(x.impressions) ? `${x.ctr}%` : TOO_LITTLE}{x.status === "low" ? <MoveArrow dir="down" className="ml-1" /> : x.status === "high" ? <MoveArrow dir="up" className="ml-1" /> : null}</span>;
}

/** One keyword, last 28 days: every page of the site that showed, position by country, CTR, and who ranks above. */
function KeywordExtras({ basis, keyword, x, ctr, clientId }: { basis: RankBasis; keyword: string; x: RankExtra | undefined; ctr: CtrCheck; clientId: string }) {
  const path = (u: string) => { try { const p = new URL(u).pathname; return p === "/" ? "Home" : decodeURIComponent(p); } catch { return u; } };
  return <div className="mb-6 grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
    <Card title={`Your pages for “${keyword}” · ${RANK_WINDOW_DAYS} days`} padded={false}>
      {!x?.pages.length ? <p className="p-5 text-sm text-slate-500">No page showed for this search in the last {RANK_WINDOW_DAYS} days.</p> : <>
        <div className="overflow-x-auto"><table className="rank-table"><thead><tr><th>Page</th><th>Share</th><th>Position</th><th>Clicks</th></tr></thead>
          <tbody>{x.pages.slice(0, 8).map((p) => <tr key={p.page}><td className="max-w-[220px] truncate"><a href={p.page} target="_blank" rel="noreferrer" className="link" title={p.page}>{path(p.page)}</a></td><td>{p.share}%</td><td>{positionText(p.position, p.impressions)}</td><td>{p.clicks}</td></tr>)}</tbody></table></div>
        <p className="p-4 text-xs text-slate-600">{x.competing ? <>Several pages share this search, so Google keeps switching between them. Pick one to target it and link to it from the others. <Link href={`/seo/search-data?${new URLSearchParams({ client: clientId, view: "competing", q: keyword })}`} className="link">See in Pages competing →</Link></> : "One page carries this search."}</p>
      </>}
    </Card>
    <Card title={`Other positions: by country · ${RANK_WINDOW_DAYS} days`} padded={false}>
      {!x?.countries.length ? <p className="p-5 text-sm text-slate-500">No impressions in the last {RANK_WINDOW_DAYS} days.</p> : <>
        <div className="overflow-x-auto"><table className="rank-table"><thead><tr><th>Country</th><th>Position</th><th>Impressions</th><th>Clicks</th></tr></thead>
          <tbody>{x.countries.map((r) => <tr key={r.country}><td>{r.name}{r.country === basis.market?.code && <Badge tone="green">Main position</Badge>}</td><td>{enoughData(r.impressions) ? <span className={`rank-pos rank-${bucketOf(r.position)}`}>{r.position}</span> : <span className="text-xs text-slate-500">{TOO_LITTLE}</span>}</td><td>{r.impressions}</td><td>{r.clicks}</td></tr>)}</tbody></table></div>
        <p className="p-4 text-xs text-slate-600">{basis.market ? `The main position is ${basis.label}, last 7 days.` : "The main position covers every country, last 7 days."} Click rate {ctrText(ctr.ctr, ctr.impressions)}{ctr.typical !== null ? `; about ${ctr.typical}% can be expected at position ${ctr.position}` : ""}.</p>
      </>}
    </Card>
    <Card title={`Who ranks${x?.serpDate ? ` · live check ${x.serpDate}` : ""}`} padded={false}>
      {!x?.serp.length ? <p className="p-5 text-sm text-slate-500">No live check for this keyword yet. Tick it in the table and use “Check ticked live”, or turn on daily live checks below.</p> :
        <div className="overflow-x-auto"><table className="rank-table"><thead><tr><th>#</th><th>Site</th></tr></thead>
          <tbody>{x.serp.map((r) => <tr key={r.domain} className={r.you ? "bg-emerald-50" : undefined}><td>{r.position}</td><td className="max-w-[260px] truncate">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="link" title={r.url}>{r.domain}</a> : r.domain}{r.you && <Badge tone="green">You</Badge>}{r.url && <span className="block truncate text-[11px] text-slate-500">{path(r.url)}</span>}</td></tr>)}</tbody></table></div>}
    </Card>
  </div>;
}
