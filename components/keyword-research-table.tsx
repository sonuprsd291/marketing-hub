"use client";
import { SortArrow, Trend } from "./move-arrow";
import { useMemo, useState } from "react";
import { Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { useAllowed } from "./permissions";
import { trackResearchKeywords, planArticle } from "@/app/(app)/seo/keyword-actions/actions";
import { volumeLabel } from "@/lib/keyword-data-math";
import {
  filterIdeas, sortIdeas, topicWords, ideasCsv, articleTitle, cpcOf, parseFilterText, positionOf, searchesOrEstimate, GSC_DAYS,
  INTENT_LABEL, INTENT_HELP, GSC_LABEL, GSC_HELP, BRAND_LABEL, BRAND_HELP, LENGTH_LABEL, LENGTH_HELP,
  type IdeaRow, type IdeaSort, type Intent, type GscStatus, type Brand, type KeywordLength,
} from "@/lib/keyword-research-math";
import { enoughData, TOO_LITTLE } from "@/lib/seo-number-rules";

const INTENTS: Intent[] = ["buy", "local", "compare", "learn", "general"];
const BRANDS: Brand[] = ["none", "own", "competitor"];
const LENGTHS: KeywordLength[] = ["short", "mid", "long"];
const STATUSES: GscStatus[] = ["quick_win", "low_ctr", "split", "winning", "low", "none"];
const TONE: Record<Intent, "green" | "blue" | "indigo" | "amber" | "gray"> = { buy: "green", local: "blue", compare: "indigo", learn: "amber", general: "gray" };
const GSC_TONE: Record<GscStatus, "green" | "blue" | "amber" | "red" | "gray" | "indigo"> = { winning: "green", quick_win: "blue", low_ctr: "amber", split: "red", low: "gray", showing: "gray", none: "gray" };
const PAGE = 100;
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";

function Spark({ trend }: { trend: number[] }) {
  if (trend.length < 2) return null;
  const max = Math.max(1, ...trend), w = 48, h = 14;
  const d = trend.map((v, i) => `${i ? "L" : "M"}${((i / (trend.length - 1)) * w).toFixed(1)},${(h - (v / max) * h).toFixed(1)}`).join("");
  return <svg width={w} height={h} aria-hidden="true" className="inline-block align-middle text-slate-400"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

/** Every keyword in the research, commercial first: filter, pick, then track them or add a page to the To-do list. */
export function KeywordTable({ rows, clientId, researchId, seeds, currency, goal }: { rows: IdeaRow[]; clientId: string; researchId: string; seeds: string[]; currency: string; goal: boolean }) {
  const canEdit = useAllowed("edit_content");
  const [text, setText] = useState(""), [intents, setIntents] = useState<Intent[]>([]), [statuses, setStatuses] = useState<GscStatus[]>([]), [goalOnly, setGoalOnly] = useState(false), [commercialOnly, setCommercialOnly] = useState(false);
  const [brands, setBrands] = useState<Brand[]>([]), [lengths, setLengths] = useState<KeywordLength[]>([]), [questions, setQuestions] = useState(false);
  const [sort, setSort] = useState<{ by: IdeaSort; desc: boolean }>({ by: "score", desc: true });
  const [shown, setShown] = useState(PAGE), [picked, setPicked] = useState<Set<string>>(new Set());
  const hasGsc = rows.some((r) => r.gsc);
  const topics = useMemo(() => topicWords(rows, seeds), [rows, seeds]);
  const list = useMemo(() => sortIdeas(filterIdeas(rows, { ...parseFilterText(text), intents, gscStatuses: statuses, goalOnly, commercialOnly, brands, lengths, questions }), sort.by, sort.desc, true), [rows, text, intents, statuses, goalOnly, commercialOnly, brands, lengths, questions, sort]);
  const chosen = rows.filter((r) => picked.has(r.keyword));
  const toggle = <T,>(set: (f: (x: T[]) => T[]) => void, v: T) => { set((x) => x.includes(v) ? x.filter((y) => y !== v) : [...x, v]); setShown(PAGE); };
  const chip = (on: boolean, label: React.ReactNode, onClick: () => void, title?: string, count?: number) => <button type="button" title={title} aria-pressed={on} onClick={onClick} className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>{label}{count !== undefined && <span className="ml-1 opacity-60">{count}</span>}</button>;
  const head = (by: IdeaSort, label: string, right = true, title?: string) => <th className={right ? "text-right" : "text-left"} title={title} aria-sort={sort.by === by ? (sort.desc ? "descending" : "ascending") : undefined}>
    <button type="button" className="font-semibold" onClick={() => setSort((s) => ({ by, desc: s.by === by ? !s.desc : by !== "keyword" && by !== "position" }))}>{label}{sort.by === by && <SortArrow dir={sort.desc ? "down" : "up"} />}</button></th>;
  const download = () => {
    const blob = new Blob([ideasCsv(chosen.length ? chosen : list, currency || "bid currency")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `keywords-${(seeds[0] ?? "research").replace(/\W+/g, "-")}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const hidden = <><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="researchId" value={researchId} /><input type="hidden" name="view" value="keywords" />{chosen.map((r) => <input key={r.keyword} type="hidden" name="keyword" value={r.keyword} />)}</>;
  const money = (n: number | null) => n === null ? "—" : `${currency === "INR" ? "₹" : currency === "USD" ? "$" : ""}${n.toFixed(2)}`;
  const count = (f: (r: IdeaRow) => boolean) => rows.filter(f).length;

  return <div className="card overflow-hidden">
    <div className="space-y-2.5 border-b border-slate-100 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <input className="input" style={{ maxWidth: 360 }} value={text} onChange={(e) => { setText(e.target.value); setShown(PAGE); }} placeholder="Filter: price delhi -free -jobs" aria-label="Filter keywords: words to include, -word to leave out, 100+ for minimum searches" />
        <span className="text-xs text-slate-500">Words must all appear · <code>-word</code> leaves out · <code>100+</code> minimum searches. Commercial keywords always come first.</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 w-24 text-xs font-medium text-slate-500">Intent</span>
        {chip(commercialOnly, "All commercial", () => { setCommercialOnly((x) => !x); setShown(PAGE); }, "Buying, local and comparing searches, plus keywords advertisers pay for", count((r) => r.commercial))}
        {INTENTS.map((i) => <span key={i}>{chip(intents.includes(i), INTENT_LABEL[i], () => toggle(setIntents, i), INTENT_HELP[i], count((r) => r.intent === i))}</span>)}
        {goal && <span className="ml-2">{chip(goalOnly, "Matches the goal", () => { setGoalOnly((x) => !x); setShown(PAGE); }, "Contains a word from the research goal", count((r) => r.goalFit))}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 w-24 text-xs font-medium text-slate-500">Keyword</span>
        {BRANDS.map((b) => <span key={b}>{chip(brands.includes(b), BRAND_LABEL[b], () => toggle(setBrands, b), BRAND_HELP[b], count((r) => r.brand === b))}</span>)}
        <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
        {LENGTHS.map((l) => <span key={l}>{chip(lengths.includes(l), LENGTH_LABEL[l], () => toggle(setLengths, l), LENGTH_HELP[l], count((r) => r.length === l))}</span>)}
        {chip(questions, "Questions", () => { setQuestions((x) => !x); setShown(PAGE); }, "How, what, why, which…: good for FAQs and articles", count((r) => r.question))}
      </div>
      {hasGsc && <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 w-24 text-xs font-medium text-slate-500">Search Console</span>
        {STATUSES.map((g) => <span key={g}>{chip(statuses.includes(g), GSC_LABEL[g], () => toggle(setStatuses, g), GSC_HELP[g], count((r) => r.gscStatus === g))}</span>)}
      </div>}
      {topics.length > 0 && <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 w-24 text-xs font-medium text-slate-500">Topics</span>
        {topics.map((t) => <span key={t.word}>{chip(text.split(" ").includes(t.word), t.word, () => setText((x) => x.split(" ").includes(t.word) ? x.split(" ").filter((w) => w !== t.word).join(" ") : `${x} ${t.word}`.trim()), undefined, t.count)}</span>)}
      </div>}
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
        {head("searches", "Searches / mo", true, "Google Ads monthly searches; ~ = estimated from Search Console impressions")}
        <th className="text-right" title="Last 12 months">Trend</th>
        {head("score", "Opportunity", true, "0–100: searches × commercial intent × goal fit × how close the site is to the top 3; halved for other companies' brands")}
        {hasGsc && head("position", "Position", true, `Search Console average position, last ${GSC_DAYS} days`)}
        {hasGsc && <th className="text-left">Your page · status</th>}
        {head("cpc", `Bid ${currency ? `(${currency})` : ""}`, true, "Top-of-page bid: what advertisers pay for the click, a sign of commercial value")}
      </tr></thead>
      <tbody>{list.slice(0, shown).map((r) => <tr key={r.keyword} className={picked.has(r.keyword) ? "bg-blue-50/60" : undefined}>
        <td><input type="checkbox" aria-label={`Tick ${r.keyword}`} checked={picked.has(r.keyword)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(r.keyword)) n.delete(r.keyword); else n.add(r.keyword); return n; })} /></td>
        <td className="font-medium text-slate-800">{r.keyword}
          {r.goalFit && <span className="ml-1.5 text-xs font-normal text-blue-700" title="Matches the research goal">● goal</span>}
          {r.brand === "own" && <span className="ml-1.5" title={BRAND_HELP.own}><Badge tone="indigo">Your brand</Badge></span>}
          {r.brand === "competitor" && <span className="ml-1.5" title={BRAND_HELP.competitor}><Badge tone="gray">Brand: {r.brandName}</Badge></span>}
          {r.tracked && <span className="ml-1.5"><Badge tone="blue">Tracked</Badge></span>}</td>
        <td className="whitespace-nowrap"><Badge tone={TONE[r.intent]}>{INTENT_LABEL[r.intent]}</Badge>{r.commercial && !["buy", "local", "compare"].includes(r.intent) && <span className="ml-1" title="Advertisers pay for this click, so it counts as commercial"><Badge tone="green">Commercial</Badge></span>}</td>
        <td className="text-right tabular-nums">{r.estimated ? <span title="Estimated from Search Console impressions" className="text-slate-500">~{volumeLabel(searchesOrEstimate(null, r.gsc))}</span> : volumeLabel(r.searches)}</td>
        <td className="whitespace-nowrap text-right"><Spark trend={r.trend} />{r.change !== null && Math.abs(r.change) >= 0.1 && <span className="ml-1"><Trend dir={r.change > 0 ? "up" : "down"} good={r.change > 0}>{Math.min(999, Math.round(Math.abs(r.change) * 100))}%</Trend></span>}</td>
        <td className="text-right" title={r.standing}><span className="inline-flex items-center gap-1.5"><span className="block h-1.5 w-12 rounded bg-slate-100"><span className={`block h-1.5 rounded ${r.commercial ? "bg-emerald-500" : "bg-slate-400"}`} style={{ width: `${r.score}%` }} /></span><span className="w-6 tabular-nums">{r.score}</span></span></td>
        {hasGsc && <td className="text-right tabular-nums" title={r.gsc ? `${r.gsc.impressions} impressions · ${r.gsc.clicks} clicks · CTR ${enoughData(r.gsc.impressions) ? `${r.gsc.ctr}%` : TOO_LITTLE}` : undefined}>{positionOf(r) ?? <span className="text-slate-400">—</span>}</td>}
        {hasGsc && <td className="max-w-[260px]">{r.page ? <a href={r.page} target="_blank" rel="noreferrer" className="block truncate text-xs text-blue-700" title={r.gsc && r.gsc.pages.length > 1 ? r.gsc.pages.map((p) => `${path(p.page)} (${p.impressions} impr.)`).join("\n") : r.page}>{path(r.page)}</a> : null}
          <span title={GSC_HELP[r.gscStatus]}><Badge tone={GSC_TONE[r.gscStatus]}>{GSC_LABEL[r.gscStatus]}</Badge></span></td>}
        <td className="whitespace-nowrap text-right tabular-nums text-slate-600" title={[r.lowBid !== null && r.highBid !== null ? `${money(r.lowBid)} – ${money(r.highBid)}` : "", r.competition ? `Ad competition: ${r.competition}` : ""].filter(Boolean).join(" · ") || undefined}>{money(cpcOf(r))}</td>
      </tr>)}</tbody>
    </table></div>
    {list.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No keywords match these filters.</p>}
    {list.length > shown && <div className="border-t border-slate-100 p-3 text-center"><button type="button" className="btn btn-sm" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</button></div>}
  </div>;
}
