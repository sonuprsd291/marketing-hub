import Link from "@/components/client-link";
import { MoveArrow } from "./move-arrow";
import { Card, Empty, Badge } from "./ui";
import { bucketOf, dateList, positionOn, visibility, compareSummary, placesMoved, pagesSummary, samePage, type DayPos } from "@/lib/rank-math";
import { volumeLabel } from "@/lib/keyword-data-math";
import type { TrackedKeyword } from "@/lib/rank-tracker";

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
  return src === "live" ? (live.get(k.id) ?? []).map((r) => ({ date: r.date, position: r.position, page: r.url })) : k.points.map((p) => ({ date: p.date, position: Math.round(p.position * 10) / 10, page: p.page }));
}
const depthOf = (live: Props["live"]) => { for (const v of live.values()) if (v.length) return v.at(-1)!.depth; return 100; };

function Pos({ p, depth }: { p: DayPos | undefined; depth: number }) {
  if (!p) return <span className="text-slate-300" title="No data that day">·</span>;
  if (p.position === null) return <span className="text-xs text-slate-400" title={`Not in the top ${depth}`}>{depth}+</span>;
  return <span className={`rank-pos rank-${bucketOf(p.position)}`} title={p.page ? `Ranking page: ${path(p.page)}` : undefined}>{p.position}</span>;
}
/** Marks a day when a different page ranked than the day before. */
function Switched({ p, older }: { p: DayPos | undefined; older: DayPos | undefined }) {
  if (!p?.page || !older?.page || samePage(p.page, older.page)) return null;
  return <span className="ml-1 text-[11px] font-semibold text-amber-700" title={`Different page ranked: ${path(older.page)} → ${path(p.page)}`}>⇄</span>;
}
const PageLink = ({ url }: { url: string | null | undefined }) => (url ? <a href={url} target="_blank" rel="noreferrer" className="link" title={url}>{path(url)}</a> : <span className="text-slate-400">—</span>);
function Moved({ n }: { n: number | null }) {
  if (n === null || Math.abs(n) < 0.5) return null;
  return <span className={`ml-1 text-[11px] ${n > 0 ? "text-emerald-700" : "text-red-700"}`}><MoveArrow dir={n > 0 ? "up" : "down"} />{Math.abs(n)}</span>;
}
const pos = (p: DayPos | undefined) => (p ? p.position : undefined);

export function SourceSwitch({ src, hasLive, link }: { src: RankSource; hasLive: boolean; link: Props["link"] }) {
  if (!hasLive) return <span className="text-xs text-slate-500">Source: Search Console</span>;
  return <span className="inline-flex gap-1 text-xs">{(["live", "gsc"] as RankSource[]).map((s) => <Link key={s} href={link({ src: s })} className={`btn btn-sm ${s === src ? "btn-primary" : ""}`}>{SRC_LABEL[s]}</Link>)}</span>;
}

/** Keywords down the side, one column per day (newest first), with the move since the day before. */
export function RankHistoryGrid({ rows, live, src, end, vol, link, days }: Props & { days: number }) {
  const dates = dateList(end[src], days), depth = depthOf(live);
  const s = new Map(rows.map((k) => [k.id, series(k, live, src)]));
  const at = (id: string, d: string) => positionOn(s.get(id) ?? [], d);
  return <Card title={`Daily positions · last ${days} days`} padded={false} className="mb-6"
    actions={<span className="flex flex-wrap items-center gap-2">{[7, 14, 30].map((d) => <Link key={d} href={link({ view: "history", days: String(d) })} className={`btn btn-sm ${d === days ? "btn-primary" : ""}`}>{d} days</Link>)}</span>}>
    {!rows.length ? <div className="p-5"><Empty title="No keywords here" /></div> : <div className="overflow-x-auto"><table className="rank-table">
      <thead><tr><th className="sticky left-0 z-10 bg-[#f8f9fa]">Keyword</th><th>Searches / mo</th>{dates.map((d) => <th key={d} className="text-center"><span className="block">{fmtDate(d)}</span><span className="block font-normal">{fmtDay(d)}</span></th>)}</tr></thead>
      <tbody>{rows.map((k) => <tr key={k.id}>
        <td className="sticky left-0 z-10 max-w-[260px] bg-white font-medium"><Link href={link({ kw: k.id })} className="link">{k.keyword}</Link>{(() => { const last = [...(s.get(k.id) ?? [])].reverse().find((p) => p.page); const n = pagesSummary((s.get(k.id) ?? []).filter((p) => p.date >= dates.at(-1)!)).length; return last ? <span className="block truncate text-[11px] font-normal text-slate-500">{path(last.page!)}{n > 1 && <span className="ml-1 text-amber-700" title="Google showed more than one of the site's pages for this search in these days">· {n} pages</span>}</span> : null; })()}</td>
        <td className="tabular-nums">{volumeLabel(vol.get(k.keyword)?.searches)}</td>
        {dates.map((d, i) => { const p = at(k.id, d), older = dates[i + 1] ? at(k.id, dates[i + 1]) : undefined; return <td key={d} className="text-center"><Pos p={p} depth={depth} /><Moved n={placesMoved(pos(older), pos(p))} /><Switched p={p} older={older} /></td>; })}
      </tr>)}</tbody>
      <tfoot>
        <tr><th className="sticky left-0 bg-[#f8f9fa]" title="Average of keywords with a position that day">Average position</th><th />{dates.map((d) => { const xs = rows.map((k) => pos(at(k.id, d))).filter((x): x is number => typeof x === "number"); return <th key={d} className="text-center">{xs.length ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 10) / 10 : "—"}</th>; })}</tr>
        <tr><th className="sticky left-0 bg-[#f8f9fa]">In top 10</th><th />{dates.map((d) => <th key={d} className="text-center">{rows.filter((k) => { const x = pos(at(k.id, d)); return typeof x === "number" && x <= 10; }).length}</th>)}</tr>
        <tr><th className="sticky left-0 bg-[#f8f9fa]" title="Share of the clicks these keywords would get if all were #1 (estimate from typical click rates)">Visibility</th><th />{dates.map((d) => <th key={d} className="text-center">{visibility(rows.map((k) => pos(at(k.id, d))))}%</th>)}</tr>
      </tfoot>
    </table></div>}
    <p className="border-t border-slate-100 p-4 text-xs text-slate-500">{SRC_LABEL[src]}. <MoveArrow dir="up" /><MoveArrow dir="down" /> = places moved since the day before. ⇄ = a different page ranked than the day before (hover a position to see the page). · = no data that day{src === "gsc" ? " (the site did not show for that search, or nobody searched it)" : ""}. {src === "live" ? `${depth}+ = not in the top ${depth} results read.` : "Search Console positions are a daily average and can move a little from day to day."} Click a keyword for its full history.</p>
  </Card>;
}

/** Two dates side by side: summary tiles, then every keyword with both positions and the change. */
export function RankCompare({ rows, live, src, end, link, from, to }: Props & { from: string; to: string }) {
  const depth = depthOf(live), back = src === "live" ? 2 : 0;
  const list = rows.map((k) => { const s = series(k, live, src); const pa = positionOn(s, from, back), pb = positionOn(s, to, back); const a = pos(pa), b = pos(pb); return { k, a, b, pa, pb, moved: placesMoved(a, b) }; });
  const sum = compareSummary(list);
  const sorted = [...list].sort((x, y) => (y.moved ?? (typeof y.b === "number" ? 50 : typeof y.a === "number" ? -50 : 0)) - (x.moved ?? (typeof x.b === "number" ? 50 : typeof x.a === "number" ? -50 : 0)));
  const tile = (label: string, a: string | number, b: string | number, better: boolean | null) => <div className="rounded-lg border border-slate-200 p-3"><div className="text-xs text-slate-500">{label}</div><div className="mt-1 text-lg font-semibold">{a} → <span className={better === null ? "" : better ? "text-emerald-700" : "text-red-700"}>{b}</span></div></div>;
  return <Card title={`Compare ${fmtDate(from)} with ${fmtDate(to)}`} className="mb-6"
    actions={<form method="get" action="/seo/rankings" className="flex flex-wrap items-center gap-2 text-xs">
      {Object.entries(Object.fromEntries(new URL(link({ view: "compare" }), "http://x").searchParams)).filter(([k]) => k !== "from" && k !== "to").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label>From <input type="date" name="from" defaultValue={from} max={end[src]} className="input" style={{ width: 150 }} /></label>
      <label>To <input type="date" name="to" defaultValue={to} max={end[src]} className="input" style={{ width: 150 }} /></label>
      <button className="btn btn-sm">Compare</button>
    </form>}>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {tile("Average position", sum.avgA ?? "—", sum.avgB ?? "—", sum.avgA !== null && sum.avgB !== null ? (sum.avgB === sum.avgA ? null : sum.avgB < sum.avgA) : null)}
      {tile("In top 3", sum.top3A, sum.top3B, sum.top3B === sum.top3A ? null : sum.top3B > sum.top3A)}
      {tile("In top 10", sum.top10A, sum.top10B, sum.top10B === sum.top10A ? null : sum.top10B > sum.top10A)}
      {tile("Visibility", `${sum.visA}%`, `${sum.visB}%`, sum.visB === sum.visA ? null : sum.visB > sum.visA)}
      <div className="rounded-lg border border-slate-200 p-3 text-sm"><div className="text-xs text-slate-500">Keywords</div><div className="mt-1"><span className="text-emerald-700"><MoveArrow dir="up" />{sum.up}</span> · <span className="text-red-700"><MoveArrow dir="down" />{sum.down}</span> · {sum.same} same</div><div className="text-xs text-slate-500">{sum.entered} started ranking · {sum.left} stopped</div></div>
    </div>
    {!rows.length ? <Empty title="No keywords here" /> : <div className="mt-4 overflow-x-auto"><table className="rank-table">
      <thead><tr><th>Keyword</th><th className="text-center">{fmtDate(from)}</th><th className="text-center">{fmtDate(to)}</th><th>Change</th><th>Ranking page · {fmtDate(from)}</th><th>Ranking page · {fmtDate(to)}</th></tr></thead>
      <tbody>{sorted.map(({ k, a, b, pa, pb, moved }) => <tr key={k.id}>
        <td className="font-medium"><Link href={link({ kw: k.id })} className="link">{k.keyword}</Link></td>
        <td className="text-center"><Pos p={a === undefined ? undefined : { date: from, position: a }} depth={depth} /></td>
        <td className="text-center"><Pos p={b === undefined ? undefined : { date: to, position: b }} depth={depth} /></td>
        <td>{moved !== null ? (Math.abs(moved) < 0.5 ? <span className="text-slate-500">no change</span> : <span className={moved > 0 ? "text-emerald-700" : "text-red-700"}><MoveArrow dir={moved > 0 ? "up" : "down"} /> {Math.abs(moved)}</span>) : typeof b === "number" ? <Badge tone="green">Started ranking</Badge> : typeof a === "number" ? <Badge tone="red">Stopped ranking</Badge> : <span className="text-slate-400">—</span>}{pa?.page && pb?.page && !samePage(pa.page, pb.page) && <span className="ml-2" title="A different page of the site ranked on the two dates"><Badge tone="amber">Page changed</Badge></span>}</td>
        <td className="max-w-[220px] truncate"><PageLink url={pa?.page} /></td>
        <td className="max-w-[220px] truncate"><PageLink url={pb?.page} /></td>
      </tr>)}</tbody>
    </table></div>}
    <p className="mt-3 text-xs text-slate-500">{SRC_LABEL[src]}.{src === "live" ? " A date with no check uses the check up to 2 days before it." : " Search Console positions for a single day can move by chance; compare weeks apart for a clearer picture."}</p>
  </Card>;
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
      <div className="rounded-lg border border-slate-200 p-3"><div className="text-xs text-slate-500">Now</div><div className="mt-1"><Pos p={now} depth={depth} /></div></div>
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
        <td>{g ? <><Pos p={{ date: d, position: Math.round(g.position * 10) / 10 }} depth={depth} /><Moved n={gp ? placesMoved(gp.position, g.position) : null} /></> : <span className="text-slate-300">·</span>}</td>
        <td>{g?.mobile ?? "—"}</td><td>{g?.desktop ?? "—"}</td><td>{g?.impressions ?? "—"}</td><td>{g?.clicks ?? "—"}</td>
        <td className="max-w-[220px] truncate">{(l?.url || g?.page) ? <a href={(l?.url || g?.page)!} target="_blank" rel="noreferrer" className="link">{path((l?.url || g?.page)!)}</a> : "—"}</td>
      </tr>; })}</tbody>
    </table></div>}
    {lv.length > 0 && <p className="mt-3 text-xs text-slate-500">Live checks: {(live.get(k.id) ?? []).at(-1)?.device === "desktop" ? "computer" : "phone"} results{(live.get(k.id) ?? []).at(-1)?.location ? ` in ${(live.get(k.id) ?? []).at(-1)!.location!.split(",").join(", ")}` : ""}.</p>}
  </Card>;
}
