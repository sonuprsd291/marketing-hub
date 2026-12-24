import Link from "@/components/client-link";
import { MoveArrow } from "./move-arrow";
import type React from "react";
import { Card, Empty, Badge } from "./ui";
import { bucketOf, dateList, positionOn, visibility, compareSummary, placesMoved, pagesSummary, samePage, type DayPos } from "@/lib/rank-math";
import { volumeLabel } from "@/lib/keyword-data-math";
import type { TrackedKeyword } from "@/lib/rank-tracker";
import { NOT_SHOWING, TOO_LITTLE, enoughData } from "@/lib/seo-number-rules";

export type RankSource = "live" | "gsc";
type LiveRow = { date: string; position: number | null; depth: number; device: string | null; location: string | null; localPack: number | null; aiOverview: boolean; url: string | null };
type Props = {
  rows: TrackedKeyword[];
  live: Map<string, LiveRow[]>;
  src: RankSource;
  /** Latest day with data for each source (Search Console is about 2 days behind). */
  end: Record<RankSource, string>;
  vol: Map<string, { searches: number | null }>;
  link: (q: Record<string, string>) => string;
};

const SRC_LABEL: Record<RankSource, string> = { live: "Live checks", gsc: "Search Console" };
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const path = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };
const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });

/** Daily positions for one keyword from one source. */
export function series(k: TrackedKeyword, live: Props["live"], src: RankSource): DayPos[] {
  return src === "live" ? (live.get(k.id) ?? []).map((r) => ({ date: r.date, position: r.position, page: r.url })) : k.points.map((p) => ({ date: p.date, position: Math.round(p.position * 10) / 10, page: p.page, impressions: p.impressions }));
}
const depthOf = (live: Props["live"]) => { for (const v of live.values()) if (v.length) return v.at(-1)!.depth; return 100; };

/** One day under 10 impressions: the figure is Google's, but too thin to read as a position, so it is grey and says why. */
const thin = (p: DayPos) => p.impressions !== undefined && !enoughData(p.impressions);
const Thin = ({ p }: { p: DayPos }) => <span className="text-xs text-slate-400" title={`${TOO_LITTLE}: ${p.impressions} impression${p.impressions === 1 ? "" : "s"} that day.`}>({Math.round(p.position!)})</span>;

function Pos({ p, depth }: { p: DayPos | undefined; depth: number }) {
  if (!p) return <span className="text-slate-300" title="No data that day">·</span>;
  if (p.position === null) return <span className="text-xs text-slate-400" title={`Not in the top ${depth}`}>{depth}+</span>;
  if (thin(p)) return <Thin p={p} />;
  return <span className={`rank-pos rank-${bucketOf(p.position)}`} title={p.page ? `Ranking page: ${path(p.page)}` : undefined}>{p.position}</span>;
}
/** One day in the history grid: just the rounded position; the exact figure, the move and the page are in the hover text. */
function DayCell({ p, older, depth }: { p: DayPos | undefined; older: DayPos | undefined; depth: number }) {
  if (!p) return <span className="sr-only">No data</span>;
  if (p.position === null) return <span className="text-xs text-slate-400" title={`Not in the top ${depth}`}>{depth}+</span>;
  if (thin(p)) return <Thin p={p} />;
  const n = placesMoved(pos(older), pos(p)), switched = Boolean(p.page && older?.page && !samePage(p.page, older.page));
  const tip = [`Position ${p.position}`, n !== null && Math.abs(n) >= 0.5 ? `${n > 0 ? "up" : "down"} ${Math.abs(n)} since the day before` : "", p.page ? (switched ? `Page changed: ${path(older!.page!)} → ${path(p.page)}` : `Page: ${path(p.page)}`) : ""].filter(Boolean).join(" · ");
  return <span className={`rank-pos rank-${bucketOf(p.position)}${switched ? " rank-switched" : ""}`} title={tip}>{Math.round(p.position)}</span>;
}
const PageLink = ({ url }: { url: string | null | undefined }) => (url ? <a href={url} target="_blank" rel="noreferrer" className="link" title={url}>{path(url)}</a> : <span className="text-slate-400">—</span>);
function Moved({ n }: { n: number | null }) {
  if (n === null || Math.abs(n) < 0.5) return null;
  return <span className={`ml-1 text-[11px] ${n > 0 ? "trend-good" : "trend-bad"}`}><MoveArrow dir={n > 0 ? "up" : "down"} />{Math.abs(n)}</span>;
}
const pos = (p: DayPos | undefined) => (p ? p.position : undefined);

export function SourceSwitch({ src, hasLive, link }: { src: RankSource; hasLive: boolean; link: Props["link"] }) {
  if (!hasLive) return <span className="text-xs text-slate-500">Source: Search Console</span>;
  return <span className="rank-layout" role="group" aria-label="Positions from">{(["live", "gsc"] as RankSource[]).map((s) => <Link key={s} href={link({ src: s })} aria-current={s === src ? "true" : undefined}>{SRC_LABEL[s]}</Link>)}</span>;
}

type Cols = { head: React.ReactNode[]; cells: (id: string) => React.ReactNode[]; groupCells: (ids: string[]) => React.ReactNode[]; note: React.ReactNode };
const avgOf = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 10) / 10 : null);
const ranked = (x: number | null | undefined): x is number => typeof x === "number";
const AvgPos = ({ a, title }: { a: number | null; title: string }) => <span className={`rank-pos rank-${bucketOf(a)}`} title={title}>{a ?? "—"}</span>;

/** Daily history inside the Rankings table: one column per day (newest first), with the move since the day before. */
export function historyCols({ rows, live, src, end, days }: Pick<Props, "rows" | "live" | "src" | "end"> & { days: number }): Cols & { foot: (ids: string[], lead: number) => React.ReactNode } {
  const dates = dateList(end[src], days), depth = depthOf(live);
  const s = new Map(rows.map((k) => [k.id, series(k, live, src)]));
  const at = (id: string, d: string) => positionOn(s.get(id) ?? [], d);
  const day = (ids: string[], d: string) => ids.map((id) => pos(at(id, d)));
  return {
    head: dates.map((d) => <th key={d} className="rank-daycol"><span className="block">{fmtDate(d)}</span><span className="block font-normal">{fmtDay(d)}</span></th>),
    cells: (id) => dates.map((d, i) => { const p = at(id, d), older = dates[i + 1] ? at(id, dates[i + 1]) : undefined; return <td key={d} className="rank-daycol rank-grid"><DayCell p={p} older={older} depth={depth} /></td>; }),
    groupCells: (ids) => dates.map((d) => { const xs = day(ids, d).filter(ranked), a = avgOf(xs); return <td key={d} className="rank-daycol rank-grid"><span className={`rank-pos rank-${bucketOf(a)}`} title={`Average position that day: ${a ?? "—"} · ${xs.length} of ${ids.length} keywords ranked`}>{a === null ? "—" : Math.round(a)}</span></td>; }),
    foot: (ids, lead) => <tfoot>
      <tr><th colSpan={lead - 1} title="Average of keywords with a position that day">Average position</th><th />{dates.map((d) => <th key={d} className="rank-daycol">{avgOf(day(ids, d).filter(ranked)) ?? "—"}</th>)}</tr>
      <tr><th colSpan={lead - 1}>In top 10</th><th />{dates.map((d) => <th key={d} className="rank-daycol">{day(ids, d).filter((x) => ranked(x) && x <= 10).length}</th>)}</tr>
      <tr><th colSpan={lead - 1} title="Share of the clicks these keywords would get if all were #1 (estimate from typical click rates)">Visibility</th><th />{dates.map((d) => <th key={d} className="rank-daycol">{visibility(day(ids, d))}%</th>)}</tr>
    </tfoot>,
    note: <>{SRC_LABEL[src]}. Positions are rounded; hover one for the exact figure, the move since the day before and the ranking page. A dotted underline = a different page ranked than the day before. Blank = no data that day{src === "gsc" ? " (the site did not show for that search, or nobody searched it)" : ""}. {src === "live" ? `${depth}+ = not in the top ${depth} results read.` : "Search Console positions are a daily average and can move a little from day to day."} Group rows show the group’s average position that day.</>,
  };
}

/** Two dates inside the Rankings table: both positions, the change and the ranking page; plus summary tiles. */
export function compareCols({ rows, live, src, from, to }: Pick<Props, "rows" | "live" | "src"> & { from: string; to: string }): Cols & { tiles: React.ReactNode } {
  const depth = depthOf(live), back = src === "live" ? 2 : 0;
  const m = new Map(rows.map((k) => { const s = series(k, live, src); const pa = positionOn(s, from, back), pb = positionOn(s, to, back); const a = pos(pa), b = pos(pb); return [k.id, { a, b, pa, pb, moved: placesMoved(a, b) }]; }));
  const sum = compareSummary([...m.values()]);
  const tile = (label: string, a: string | number, b: string | number, better: boolean | null) => <div className="rank-tile"><div className="rank-tile-label">{label}</div><div className="rank-tile-value">{a} → <span className={better === null ? "" : better ? "trend-good" : "trend-bad"}>{b}</span></div></div>;
  return {
    head: [<th key="a" className="rank-daycol">{fmtDate(from)}</th>, <th key="b" className="rank-daycol">{fmtDate(to)}</th>, <th key="c">Change</th>, <th key="p">Ranking page · {fmtDate(to)}</th>],
    cells: (id) => { const x = m.get(id)!; return [
      <td key="a" className="rank-daycol"><Pos p={x.a === undefined ? undefined : { date: from, position: x.a }} depth={depth} /></td>,
      <td key="b" className="rank-daycol"><Pos p={x.b === undefined ? undefined : { date: to, position: x.b }} depth={depth} /></td>,
      <td key="c" className="whitespace-nowrap">{x.moved !== null ? (Math.abs(x.moved) < 0.5 ? <span className="text-slate-400">—</span> : <span className={x.moved > 0 ? "trend-good" : "trend-bad"}><MoveArrow dir={x.moved > 0 ? "up" : "down"} />{Math.abs(x.moved)}</span>) : ranked(x.b) ? <span className="rank-tag rank-tag-green">Started ranking</span> : ranked(x.a) ? <span className="rank-tag rank-tag-red">Stopped ranking</span> : <span className="text-slate-400">—</span>}</td>,
      <td key="p" className="rank-pagecell">{x.pb?.page ? <a href={x.pb.page} target="_blank" rel="noreferrer" className="link rank-pagelink" title={x.pb.page}>{path(x.pb.page)}</a> : <span className="text-slate-300">—</span>}{x.pa?.page && x.pb?.page && !samePage(x.pa.page, x.pb.page) && <span className="rank-tag rank-tag-amber" title={`Page on ${fmtDate(from)}: ${path(x.pa.page)}`}>Page changed</span>}</td>,
    ]; },
    groupCells: (ids) => { const xs = ids.map((id) => m.get(id)!), as = xs.map((x) => x.a).filter(ranked), bs = xs.map((x) => x.b).filter(ranked), up = xs.filter((x) => (x.moved ?? 0) >= 0.5).length, down = xs.filter((x) => (x.moved ?? 0) <= -0.5).length; return [
      <td key="a" className="rank-daycol"><AvgPos a={avgOf(as)} title={`Average position · ${as.length} of ${ids.length} ranked`} /></td>,
      <td key="b" className="rank-daycol"><AvgPos a={avgOf(bs)} title={`Average position · ${bs.length} of ${ids.length} ranked`} /></td>,
      <td key="c">{up || down ? <span className="inline-flex gap-2">{up > 0 && <span className="text-emerald-700"><MoveArrow dir="up" />{up}</span>}{down > 0 && <span className="text-red-700"><MoveArrow dir="down" />{down}</span>}</span> : <span className="text-slate-400">—</span>}</td>,
      <td key="p" />,
    ]; },
    tiles: <div className="rank-tiles">
      {tile("Average position", sum.avgA ?? "—", sum.avgB ?? "—", sum.avgA !== null && sum.avgB !== null ? (sum.avgB === sum.avgA ? null : sum.avgB < sum.avgA) : null)}
      {tile("In top 3", sum.top3A, sum.top3B, sum.top3B === sum.top3A ? null : sum.top3B > sum.top3A)}
      {tile("In top 10", sum.top10A, sum.top10B, sum.top10B === sum.top10A ? null : sum.top10B > sum.top10A)}
      {tile("Visibility", `${sum.visA}%`, `${sum.visB}%`, sum.visB === sum.visA ? null : sum.visB > sum.visA)}
      <div className="rank-tile"><div className="rank-tile-label">Keywords</div><div className="rank-tile-value"><span className="text-emerald-700"><MoveArrow dir="up" />{sum.up}</span> · <span className="text-red-700"><MoveArrow dir="down" />{sum.down}</span> · {sum.same} same</div><div className="rank-tile-label">{sum.entered} started ranking · {sum.left} stopped</div></div>
    </div>,
    note: <>{SRC_LABEL[src]}.{src === "live" ? " A date with no check uses the check up to 2 days before it." : " Search Console positions for a single day can move by chance; compare weeks apart for a clearer picture."} Group rows show the group’s average position on each date.</>,
  };
}

/** The two dates to compare, keeping the rest of the view (group, filters, source). */
export function CompareDates({ link, from, to, max }: { link: Props["link"]; from: string; to: string; max: string }) {
  return <form method="get" action="/seo/rankings" className="rank-dates">
    {[...new URL(link({}), "http://x").searchParams].filter(([k]) => k !== "from" && k !== "to").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    <label>From <input type="date" name="from" defaultValue={from} max={max} className="input" /></label>
    <label>To <input type="date" name="to" defaultValue={to} max={max} className="input" /></label>
    <button className="btn btn-sm">Compare</button>
  </form>;
}

function Chart({ lines }: { lines: { label: string; color: string; points: DayPos[] }[] }) {
  const all = lines.flatMap((l) => l.points).filter((p) => p.position !== null);
  if (all.length < 2) return null;
  const dates = [...new Set(lines.flatMap((l) => l.points.map((p) => p.date)))].sort();
  const max = Math.max(10, ...all.map((p) => p.position!)), w = 640, h = 170, pad = 28;
  const x = (d: string) => pad + (dates.indexOf(d) / Math.max(dates.length - 1, 1)) * (w - pad * 2);
  const y = (p: number) => 8 + ((p - 1) / Math.max(max - 1, 1)) * (h - 30);
  const ticks = [1, 3, 10, 20, 50, 100].filter((t) => t <= max);
  return <figure className="mb-4">
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="Position over time; higher on the chart is better">
      {ticks.map((t) => <g key={t}><line x1={pad} x2={w - pad} y1={y(t)} y2={y(t)} stroke="#eef0f3" /><text x={pad - 6} y={y(t) + 3} fontSize="10" textAnchor="end" fill="#64748b">{t}</text></g>)}
      {lines.map((l) => { const ps = l.points.filter((p) => p.position !== null); return <path key={l.label} d={ps.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.position!).toFixed(1)}`).join(" ")} fill="none" stroke={l.color} strokeWidth="2" />; })}
      <text x={pad} y={h - 4} fontSize="10" fill="#64748b">{fmtDate(dates[0])}</text><text x={w - pad} y={h - 4} fontSize="10" textAnchor="end" fill="#64748b">{fmtDate(dates.at(-1)!)}</text>
    </svg>
    <figcaption className="flex gap-4 text-xs text-slate-600">{lines.filter((l) => l.points.length).map((l) => <span key={l.label}><span className="mr-1 inline-block h-2 w-3 rounded" style={{ background: l.color }} />{l.label}</span>)}<span className="text-slate-400">Higher is better</span></figcaption>
  </figure>;
}

/** One keyword: chart, position now vs 1, 7, 30 and 90 days ago, then every day with all the details. */
export function KeywordHistory({ k, live, end, vol, link }: Omit<Props, "rows" | "src"> & { k: TrackedKeyword }) {
  const gsc = series(k, live, "gsc"), lv = series(k, live, "live"), depth = depthOf(live);
  const liveRows = new Map((live.get(k.id) ?? []).map((r) => [r.date, r]));
  const gscRows = new Map(k.points.map((p) => [p.date, p]));
  const days = [...new Set([...gscRows.keys(), ...liveRows.keys()])].sort().reverse();
  const main: { s: DayPos[]; src: RankSource } = lv.length ? { s: lv, src: "live" } : { s: gsc, src: "gsc" };
  const now = positionOn(main.s, end[main.src], 3);
  const vs = [1, 7, 30, 90].map((n) => { const d = dateList(end[main.src], n + 1).at(-1)!; return { n, p: positionOn(main.s, d, 3) }; });
  const ranked = main.s.filter((p) => p.position !== null).map((p) => p.position!);
  return <Card title={`“${k.keyword}” · ranking history`} className="mb-6" actions={<Link href={link({})} className="text-sm text-blue-700">Back to all keywords</Link>}>
    <p className="mb-3 text-sm text-slate-600">{volumeLabel(vol.get(k.keyword)?.searches)} searches a month{k.group ? ` · group ${k.group}` : ""} · comparisons use {SRC_LABEL[main.src].toLowerCase()}.</p>
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <div className="rounded-lg border border-slate-200 p-3"><div className="text-xs text-slate-500">{main.src === "gsc" ? "Now · 7 days" : "Now"}</div><div className="mt-1">{main.src === "gsc" ? k.current !== null ? <span className={`rank-pos rank-${bucketOf(k.current)}`}>{k.current}</span> : <span className="text-sm text-slate-500">{k.state === "few" ? TOO_LITTLE : NOT_SHOWING}</span> : <Pos p={now} depth={depth} />}</div></div>
      {vs.map(({ n, p }) => <div key={n} className="rounded-lg border border-slate-200 p-3"><div className="text-xs text-slate-500">{n === 1 ? "Yesterday" : `${n} days ago`}</div><div className="mt-1"><Pos p={p} depth={depth} /><Moved n={placesMoved(pos(p), pos(now))} /></div></div>)}
      <div className="rounded-lg border border-slate-200 p-3"><div className="text-xs text-slate-500">Best · worst (90 days)</div><div className="mt-1 text-sm font-semibold">{ranked.length ? `${Math.min(...ranked)} · ${Math.max(...ranked)}` : "—"}</div></div>
    </div>
    {(() => { const pages = pagesSummary([...lv, ...gsc]); return pages.length ? <div className="mb-4 rounded-lg border border-slate-200 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">Ranking page{pages.length > 1 ? "s" : ""} in the last 90 days{pages.length > 1 && <Badge tone="amber">{pages.length} pages</Badge>}</div>
      <table className="w-full text-sm"><tbody>{pages.slice(0, 6).map((p, i) => <tr key={p.page}><td className="max-w-[420px] truncate py-1"><PageLink url={p.page} />{i === 0 && <span className="ml-2 text-xs text-slate-500">most days</span>}</td><td className="py-1 text-right text-slate-600">{p.days} day{p.days === 1 ? "" : "s"}</td><td className="py-1 pl-4 text-right text-xs text-slate-500">{fmtDate(p.first)} – {fmtDate(p.last)}</td></tr>)}</tbody></table>
      {pages.length > 1 && <p className="mt-2 text-xs text-slate-600">Google switches between several of the site&apos;s pages for this search. That usually holds the ranking back. Pick one page to target it, and link to that page from the others.</p>}
    </div> : null; })()}
    <Chart lines={[{ label: "Live check", color: "#16a34a", points: lv }, { label: "Search Console", color: "#2563eb", points: gsc }]} />
    {!days.length ? <Empty title="No ranking data yet">Search Console fills in within a day; live checks after the next daily run.</Empty> : <div className="max-h-[480px] overflow-auto"><table className="rank-table">
      <thead><tr><th>Date</th>{lv.length > 0 && <th title="Real Google results page">Live</th>}{lv.length > 0 && <th>Map pack</th>}{lv.length > 0 && <th title="Google showed an AI Overview above the results">AI Overview</th>}<th title="Search Console daily position (site's top result)">Search Console</th><th>Phone</th><th>Computer</th><th>Impressions</th><th>Clicks</th><th>Page</th></tr></thead>
      <tbody>{days.map((d, i) => { const l = liveRows.get(d), g = gscRows.get(d), prev = days[i + 1]; const lp = liveRows.get(prev ?? ""), gp = gscRows.get(prev ?? ""); return <tr key={d}>
        <td className="whitespace-nowrap">{fmtDay(d)} {fmtDate(d)}</td>
        {lv.length > 0 && <td>{l ? <><Pos p={{ date: d, position: l.position }} depth={l.depth} /><Moved n={lp ? placesMoved(lp.position ?? undefined, l.position ?? undefined) : null} /></> : <span className="text-slate-300">·</span>}</td>}
        {lv.length > 0 && <td>{l?.localPack ? <Badge tone="green">#{l.localPack}</Badge> : <span className="text-slate-400">{l ? "—" : "·"}</span>}</td>}
        {lv.length > 0 && <td>{l ? (l.aiOverview ? "Yes" : "No") : <span className="text-slate-300">·</span>}</td>}
        <td>{g ? <><Pos p={{ date: d, position: Math.round(g.position * 10) / 10, impressions: g.impressions }} depth={depth} /><Moved n={gp ? placesMoved(gp.position, g.position) : null} /></> : <span className="text-slate-300">·</span>}</td>
        <td>{g?.mobile ?? "—"}</td><td>{g?.desktop ?? "—"}</td><td>{g?.impressions ?? "—"}</td><td>{g?.clicks ?? "—"}</td>
        <td className="max-w-[220px] truncate">{(l?.url || g?.page) ? <a href={(l?.url || g?.page)!} target="_blank" rel="noreferrer" className="link">{path((l?.url || g?.page)!)}</a> : "—"}</td>
      </tr>; })}</tbody>
    </table></div>}
    {lv.length > 0 && <p className="mt-3 text-xs text-slate-500">Live checks: {(live.get(k.id) ?? []).at(-1)?.device === "desktop" ? "computer" : "phone"} results{(live.get(k.id) ?? []).at(-1)?.location ? ` in ${(live.get(k.id) ?? []).at(-1)!.location!.split(",").join(", ")}` : ""}.</p>}
  </Card>;
}
