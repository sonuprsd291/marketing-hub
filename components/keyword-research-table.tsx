"use client";
import { useMemo, useState } from "react";
import { Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { useAllowed } from "./permissions";
import { trackResearchKeywords, planArticle } from "@/app/(app)/seo/keyword-actions/actions";
import { volumeLabel } from "@/lib/keyword-data-math";
import { filterIdeas, sortIdeas, topicWords, ideasCsv, articleTitle, cpcOf, INTENT_LABEL, INTENT_HELP, type IdeaRow, type IdeaSort, type Intent } from "@/lib/keyword-research-math";

const INTENTS: Intent[] = ["buy", "local", "compare", "learn", "general"];
const TONE: Record<Intent, "green" | "blue" | "indigo" | "amber" | "gray"> = { buy: "green", local: "blue", compare: "indigo", learn: "amber", general: "gray" };
const PAGE = 100;

function Spark({ trend }: { trend: number[] }) {
  if (trend.length < 2) return null;
  const max = Math.max(1, ...trend), w = 56, h = 16;
  const d = trend.map((v, i) => `${i ? "L" : "M"}${((i / (trend.length - 1)) * w).toFixed(1)},${(h - (v / max) * h).toFixed(1)}`).join("");
  return <svg width={w} height={h} aria-hidden="true" className="inline-block align-middle text-slate-400"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

/** All ideas from one search: filter, sort, pick, then track them or plan a page. */
export function KeywordTable({ rows, clientId, researchId, seeds, currency }: { rows: IdeaRow[]; clientId: string; researchId: string; seeds: string[]; currency: string }) {
  const canEdit = useAllowed("edit_content");
  const [include, setInclude] = useState(""), [exclude, setExclude] = useState(""), [minSearches, setMin] = useState(0);
  const [intents, setIntents] = useState<Intent[]>([]), [questions, setQuestions] = useState(false), [hideTracked, setHideTracked] = useState(false), [hideTop3, setHideTop3] = useState(false);
  const [sort, setSort] = useState<{ by: IdeaSort; desc: boolean }>({ by: "score", desc: true });
  const [shown, setShown] = useState(PAGE), [picked, setPicked] = useState<Set<string>>(new Set());
  const topics = useMemo(() => topicWords(rows, seeds), [rows, seeds]);
  const list = useMemo(() => sortIdeas(filterIdeas(rows, { include, exclude, minSearches, intents, questions, hideTracked, hideTop3 }), sort.by, sort.desc), [rows, include, exclude, minSearches, intents, questions, hideTracked, hideTop3, sort]);
  const chosen = rows.filter((r) => picked.has(r.keyword));
  const toggle = (k: string) => setPicked((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const head = (by: IdeaSort, label: string, right = true, title?: string) => <th className={right ? "text-right" : "text-left"} title={title} aria-sort={sort.by === by ? (sort.desc ? "descending" : "ascending") : undefined}>
    <button type="button" className="font-semibold" onClick={() => setSort((s) => ({ by, desc: s.by === by ? !s.desc : by !== "keyword" && by !== "position" }))}>{label}{sort.by === by ? (sort.desc ? " ↓" : " ↑") : ""}</button></th>;
  const download = () => {
    const blob = new Blob([ideasCsv(chosen.length ? chosen : list, currency || "bid currency")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `keywords-${(seeds[0] ?? "research").replace(/\W+/g, "-")}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const hidden = <><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="researchId" value={researchId} /><input type="hidden" name="view" value="keywords" />{chosen.map((r) => <input key={r.keyword} type="hidden" name="keyword" value={r.keyword} />)}</>;
  const money = (n: number | null) => n === null ? "—" : `${currency === "INR" ? "₹" : currency === "USD" ? "$" : ""}${n.toFixed(2)}`;

  return <div className="card overflow-hidden">
    <div className="space-y-3 border-b border-slate-100 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="label">Must include</span><input className="input" style={{ width: 180 }} value={include} onChange={(e) => { setInclude(e.target.value); setShown(PAGE); }} placeholder="e.g. price" /></label>
        <label className="block"><span className="label">Leave out</span><input className="input" style={{ width: 180 }} value={exclude} onChange={(e) => { setExclude(e.target.value); setShown(PAGE); }} placeholder="e.g. free, jobs" /></label>
        <label className="block"><span className="label">Min. searches / mo</span><input type="number" min={0} step={10} className="input" style={{ width: 120 }} value={minSearches || ""} onChange={(e) => setMin(Math.max(0, Number(e.target.value) || 0))} /></label>
        <div className="flex flex-wrap gap-3 pb-2 text-sm text-slate-600">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={questions} onChange={(e) => setQuestions(e.target.checked)} /> Questions only</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={hideTracked} onChange={(e) => setHideTracked(e.target.checked)} /> Hide tracked</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={hideTop3} onChange={(e) => setHideTop3(e.target.checked)} /> Hide where you&apos;re top 3</label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-slate-500">Intent</span>
        {INTENTS.map((i) => <button key={i} type="button" title={INTENT_HELP[i]} aria-pressed={intents.includes(i)} onClick={() => setIntents((x) => x.includes(i) ? x.filter((y) => y !== i) : [...x, i])} className={`rounded-full border px-2.5 py-0.5 text-xs ${intents.includes(i) ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 text-slate-600"}`}>{INTENT_LABEL[i]}</button>)}
        {topics.length > 0 && <><span className="ml-3 mr-1 text-xs font-medium text-slate-500">Topics</span>
          {topics.map((t) => <button key={t.word} type="button" aria-pressed={include === t.word} onClick={() => setInclude((x) => x === t.word ? "" : t.word)} className={`rounded-full border px-2.5 py-0.5 text-xs ${include === t.word ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 text-slate-600"}`}>{t.word} <span className="opacity-60">{t.count}</span></button>)}</>}
      </div>
    </div>

    <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-sm">
      <span className="text-slate-600">{list.length} of {rows.length} keywords{chosen.length ? ` · ${chosen.length} ticked` : ""}</span>
      {chosen.length > 0 && <button type="button" className="text-xs text-slate-500 underline" onClick={() => setPicked(new Set())}>Clear</button>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {canEdit && chosen.length > 0 && <>
          <form action={trackResearchKeywords} className="flex items-center gap-1.5">{hidden}<input name="group" className="input" style={{ width: 150, height: 32 }} maxLength={40} placeholder="Group (optional)" /><SubmitButton className="btn btn-sm" pendingText="Tracking…">Track in Rankings</SubmitButton></form>
          <form action={planArticle} className="flex items-center gap-1.5">{hidden}<input name="title" className="input" style={{ width: 220, height: 32 }} maxLength={180} placeholder={articleTitle(chosen) || "Page title"} /><SubmitButton className="btn btn-sm" pendingText="Adding…">Add page to To-do</SubmitButton></form>
        </>}
        <button type="button" className="btn btn-sm" onClick={download}>Export CSV{chosen.length ? " (ticked)" : ""}</button>
      </div>
    </div>

    <div className="overflow-x-auto"><table className="rank-table">
      <thead><tr>
        <th className="w-8"><input type="checkbox" aria-label="Tick all shown" checked={list.length > 0 && list.slice(0, shown).every((r) => picked.has(r.keyword))} onChange={(e) => setPicked((p) => { const n = new Set(p); for (const r of list.slice(0, shown)) if (e.target.checked) n.add(r.keyword); else n.delete(r.keyword); return n; })} /></th>
        {head("keyword", "Keyword", false)}
        <th className="text-left">Intent</th>
        {head("searches", "Searches / mo")}
        <th className="text-right" title="Last 12 months">Trend</th>
        {head("score", "Opportunity", true, "0–100: searches × buying intent × how close you are to page one")}
        {head("position", "Your position", true, "Search Console average position, last sync")}
        {head("competition", "Ad competition", true, "How many advertisers bid on it (Google Ads), not how hard it is to rank")}
        {head("cpc", `Bid ${currency ? `(${currency})` : ""}`, true, "Top-of-page bid range: a sign of commercial value")}
      </tr></thead>
      <tbody>{list.slice(0, shown).map((r) => <tr key={r.keyword} className={picked.has(r.keyword) ? "bg-blue-50/60" : undefined}>
        <td><input type="checkbox" aria-label={`Tick ${r.keyword}`} checked={picked.has(r.keyword)} onChange={() => toggle(r.keyword)} /></td>
        <td className="font-medium text-slate-800">{r.keyword}{r.tracked && <span className="ml-2"><Badge tone="blue">Tracked</Badge></span>}</td>
        <td><Badge tone={TONE[r.intent]}>{INTENT_LABEL[r.intent]}</Badge></td>
        <td className="text-right tabular-nums">{volumeLabel(r.searches)}</td>
        <td className="whitespace-nowrap text-right"><Spark trend={r.trend} />{r.change !== null && Math.abs(r.change) >= 0.1 && <span className={`ml-1 text-xs ${r.change > 0 ? "text-emerald-700" : "text-rose-600"}`}>{r.change > 0 ? "▲" : "▼"}{Math.min(999, Math.round(Math.abs(r.change) * 100))}%</span>}</td>
        <td className="text-right" title={r.standing}><span className="inline-flex items-center gap-1.5"><span className="block h-1.5 w-12 rounded bg-slate-100"><span className="block h-1.5 rounded bg-emerald-500" style={{ width: `${r.score}%` }} /></span><span className="w-6 tabular-nums">{r.score}</span></span></td>
        <td className="text-right tabular-nums" title={r.standing}>{r.position === null ? <span className="text-slate-400">—</span> : r.position}</td>
        <td className="text-right capitalize text-slate-600">{r.competition ?? "—"}</td>
        <td className="whitespace-nowrap text-right tabular-nums text-slate-600" title={r.lowBid !== null && r.highBid !== null ? `${money(r.lowBid)} – ${money(r.highBid)}` : undefined}>{money(cpcOf(r))}</td>
      </tr>)}</tbody>
    </table></div>
    {list.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No keywords match these filters.</p>}
    {list.length > shown && <div className="border-t border-slate-100 p-3 text-center"><button type="button" className="btn btn-sm" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</button></div>}
  </div>;
}
