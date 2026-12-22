"use client";
import { SortArrow } from "./move-arrow";
import { useMemo, useState } from "react";
import Link from "@/components/client-link";
import { money, num, pct, cn } from "@/lib/format";
import { byCreative, judgeRows, VERDICT_LABEL, type AdLevelRow, type AdMetrics, type CreativeRow, type LevelRow, type Ranking, type Verdict } from "@/lib/ad-level-math";
import { GROUP_LABEL, groupsFor, metricsFor, sortByMetric, toneOf, type Metric, type MetricGroup, type Standards, type Tone } from "@/lib/ad-metrics";
import { Badge, Card } from "./ui";

const TONE: Record<Verdict, "green" | "red" | "amber" | "gray"> = { best: "green", costly: "amber", no_results: "red", early: "gray", average: "gray" };
const VIEWS = [["campaigns", "Campaigns"], ["adsets", "Ad sets"], ["ads", "Ads"], ["creatives", "Compare creatives"]] as const;
type View = (typeof VIEWS)[number][0];
const NAME: Record<Exclude<View, "creatives">, string> = { campaigns: "Campaign", adsets: "Ad set", ads: "Ad" };
const RANKS = [["quality", "Quality"], ["engagement", "Engagement"], ["conversion", "Conversion"]] as const;
const RANK_LABEL = { above: "Above avg", average: "Average", below: "Below avg" } as const;
const PAGE = 25;
const FIRST = "sticky left-0 z-10 bg-white";

function Thumb({ src, className }: { src: string | null; className: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn("bg-gray-50 object-cover", className)} />
    : <span className={cn("flex items-center justify-center bg-gray-100 text-center text-[10px] text-gray-500", className)}>No picture</span>;
}

/** A number marked good (filled dot) or weak (ring), so it does not rely on colour alone. */
function Mark({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  if (!tone) return <>{children}</>;
  return <span className={cn("mark", tone === "good" ? "mark-good" : "mark-weak")}>{children}<span className="sr-only"> ({tone})</span></span>;
}
const Rank = ({ v }: { v: Ranking }) => (v ? <Badge tone={v === "above" ? "green" : v === "below" ? "red" : "gray"}>{RANK_LABEL[v]}</Badge> : <>—</>);

export function AdLevelView({ data, currency, ecommerce, copyHref, standardsHref, agency, own }: { data: { account: AdMetrics | null; campaigns: LevelRow[]; adsets: LevelRow[]; ads: AdLevelRow[]; warning: string | null }; currency: string; ecommerce: boolean; copyHref: string; standardsHref: string; agency: Standards; own: Standards }) {
  const { account, campaigns, adsets, ads, warning } = data;
  const [view, setView] = useState<View>("campaigns");
  const [campaign, setCampaign] = useState("");
  const [adset, setAdset] = useState("");
  const [group, setGroup] = useState<MetricGroup | "all">("all");
  const [sort, setSort] = useState("spend");
  const [shown, setShown] = useState(PAGE);
  const all = useMemo(() => metricsFor(currency, agency, own), [currency, agency, own]);
  const groups = useMemo(() => groupsFor(campaigns, ecommerce), [campaigns, ecommerce]);
  const verdicts = useMemo(() => new Map([...judgeRows(adsets, ecommerce), ...judgeRows(ads, ecommerce)]), [adsets, ads, ecommerce]);
  const byId = useMemo(() => new Map(campaigns.map((c) => [c.id, c])), [campaigns]);
  const picked = byId.get(campaign) ?? null;
  /** The ad set filter only applies where it is shown. */
  const bySet = view === "ads" || view === "creatives", pickedSet = bySet ? adsets.find((s) => s.id === adset) ?? null : null;
  const total = pickedSet ?? picked ?? account;
  const spendAlways = (m: Metric) => m.key === "spend" || (group === "all" ? groups.includes(m.group) : m.group === group);
  const cols = all.filter(spendAlways);
  const ranks = view === "ads" && (group === "all" || group === "delivery");
  const inCampaign = (r: LevelRow) => !campaign || r.campaignId === campaign;
  const inFilter = (r: LevelRow) => inCampaign(r) && (!pickedSet || r.adsetId === pickedSet.id);
  const setOptions = sortByMetric(campaigns, "spend").filter(inCampaign).map((c) => ({ ...c, sets: sortByMetric(adsets.filter((s) => s.campaignId === c.id), "spend") })).filter((c) => c.sets.length);
  const rows: LevelRow[] = view === "creatives" ? [] : sortByMetric<LevelRow>({ campaigns, adsets, ads }[view], sort).filter(inFilter);
  const creatives: CreativeRow[] = view === "creatives" ? sortByMetric(byCreative(ads.filter(inFilter)), sort) : [];
  const count = view === "creatives" ? creatives.length : rows.length;

  const show = (m: Metric, v: number | null) => v === null ? "—" : m.fmt === "money" ? money(v, currency) : m.fmt === "pct" ? pct(v, v >= 10 ? 0 : 2) : m.fmt === "x" ? `${v.toFixed(2)}x` : m.fmt === "sec" ? `${v.toFixed(1)}s` : m.fmt === "dec" ? v.toFixed(1) : num(v);
  const limit = (m: Metric, v: number) => (m.fmt === "pct" ? `${+v.toFixed(1)}%` : show(m, v));
  const standard = (m: Metric) => (m.good === undefined ? "" : `${m.lower ? "≤" : "≥"} ${limit(m, m.good)}`);
  const head = (m: Metric) => `${m.help}${m.good === undefined ? "" : ` Good: ${standard(m)}. Weak: ${m.lower ? "≥" : "<"} ${limit(m, m.weak!)}. ${m.custom ? `Set by your team for ${m.custom === "client" ? "this client" : `all ${currency} clients`}.` : m.suggested ? "Suggested value: published figures disagree or are missing." : "From published 2026 figures."}`}`;
  const cardKeys = ["spend", ...(ecommerce ? ["purchases", "cpa", "roas"] : ["leads", "cpl"]), "ctr", "cpm", "hook", "hold", "avgWatch", "lpvRate", ...(ecommerce ? ["cartRate", "saleLpRate"] : ["formRate", "leadLpRate"])];
  const chip = (on: boolean) => cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium", on ? "bg-indigo-50 text-indigo-700" : "text-gray-600 hover:bg-gray-50");

  return (
    <Card title="Campaigns, ad sets and ads" className="mt-6" padded={false} actions={<span className="flex flex-wrap gap-4"><Link href={standardsHref} className="link text-xs">Set standards</Link><Link href={copyHref} className="link text-xs">✨ Write new ad copy</Link></span>}>
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
          {VIEWS.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => { setView(k); setShown(PAGE); }} className={chip(view === k)}>{label}</button>)}
        </div>
        <select aria-label="Campaign" value={campaign} onChange={(e) => { setCampaign(e.target.value); setAdset(""); setShown(PAGE); }} className="input !w-auto max-w-full !py-1.5 sm:max-w-xs">
          <option value="">All campaigns</option>
          {sortByMetric(campaigns, "spend").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {bySet && <select aria-label="Ad set" value={adset} onChange={(e) => { setAdset(e.target.value); setShown(PAGE); }} className="input !w-auto max-w-full !py-1.5 sm:max-w-xs">
          <option value="">All ad sets</option>
          {setOptions.map((c) => campaign ? c.sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>) : <optgroup key={c.id} label={c.name}>{c.sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
        </select>}
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)} className="input !w-auto max-w-full !py-1.5">
          {groups.map((g) => <optgroup key={g} label={GROUP_LABEL[g]}>{all.filter((m) => m.group === g).map((m) => <option key={m.key} value={m.key}>Sort: {m.label}</option>)}</optgroup>)}
        </select>
      </div>
      {view !== "creatives" && <div className="flex flex-wrap gap-1 border-b border-gray-100 px-5 py-2" role="group" aria-label="Metrics">
        {(["all", ...groups] as const).map((g) => <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)} className={cn(chip(group === g), "!px-2.5 !py-1 !text-xs")}>{g === "all" ? "All metrics" : GROUP_LABEL[g]}</button>)}
      </div>}
      {warning && <p role="status" className="px-5 pt-3 text-xs text-amber-700">{warning}</p>}
      {view === "creatives" ? (
        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {creatives.slice(0, shown).map((c) => (
            <div key={c.key} className="overflow-hidden rounded-xl border border-gray-200">
              <Thumb src={c.thumbnail} className="aspect-square w-full" />
              <div className="p-3">
                <p className="truncate text-sm font-medium" title={c.name}>{c.name}</p>
                <p className="mb-2 text-xs text-gray-500">{[c.format, `used in ${c.ads} ad${c.ads === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
                <dl className="space-y-1 text-xs">{all.filter((m) => cardKeys.includes(m.key) && m.value(c) !== null).map((m) => <div key={m.key} className="flex justify-between gap-2"><dt className="text-gray-500" title={head(m)}>{m.label}</dt><dd className="font-medium tabular-nums"><Mark tone={toneOf(m, c)}>{show(m, m.value(c))}</Mark></dd></div>)}</dl>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="data-table overflow-x-auto" tabIndex={0} role="region" aria-label={`${NAME[view]} results`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                <th className="sticky left-0 z-20 bg-[var(--surface-2)] px-4 py-2.5 font-medium">{NAME[view]}</th>
                {cols.map((m) => <th key={m.key} title={head(m)} aria-sort={sort === m.key ? (m.lower ? "ascending" : "descending") : undefined} className="whitespace-nowrap px-4 py-2.5 text-right font-medium"><button type="button" onClick={() => setSort(m.key)} className={cn("hover:text-indigo-700", sort === m.key && "text-indigo-700")}>{m.label}{sort === m.key && <SortArrow dir={m.lower ? "up" : "down"} />}</button></th>)}
                {ranks && RANKS.map(([k, label]) => <th key={k} title="Meta's own ranking against ads competing for the same audience. Needs about 500 impressions." className="whitespace-nowrap px-4 py-2.5 text-left font-medium">{label} rank</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              <tr className="text-xs">
                <td className={cn(FIRST, "font-medium")}>Standard (good)</td>
                {cols.map((m) => <td key={m.key} className="whitespace-nowrap text-right text-gray-500">{standard(m)}{standard(m) && m.suggested ? "*" : ""}</td>)}
                {ranks && RANKS.map(([k]) => <td key={k} className="text-gray-500">Above avg</td>)}
              </tr>
              {total && <tr className="font-medium">
                <td className={FIRST}>{pickedSet ? "Ad set total" : picked ? "Campaign total" : "Account total"}</td>
                {cols.map((m) => <td key={m.key} className="whitespace-nowrap text-right tabular-nums"><Mark tone={toneOf(m, total)}>{show(m, m.value(total))}</Mark></td>)}
                {ranks && RANKS.map(([k]) => <td key={k}>—</td>)}
              </tr>}
              {rows.slice(0, shown).map((r) => {
                const v = verdicts.get(r.id), ad = view === "ads" ? (r as AdLevelRow) : null, sub = ad ? `${r.campaign} › ${r.adset}` : view === "adsets" ? r.campaign : "";
                return (
                  <tr key={r.id}>
                    <td className={FIRST}>
                      <div className="flex items-center gap-3 sm:min-w-56">
                        {ad && <Thumb src={ad.thumbnail} className="hidden size-10 shrink-0 rounded-md sm:flex" />}
                        <div className="min-w-0 max-w-32 sm:max-w-64">
                          <p className="truncate font-medium" title={r.name}>{r.name}</p>
                          {sub && <p className="truncate text-xs text-gray-500" title={sub}>{sub}</p>}
                          {((v && v !== "average") || (r.status && r.status !== "ACTIVE")) && <span className="mt-1 flex flex-wrap gap-1">{v && v !== "average" && <Badge tone={TONE[v]}>{VERDICT_LABEL[v]}</Badge>}{r.status && r.status !== "ACTIVE" && <Badge>{r.status.toLowerCase().replace(/_/g, " ")}</Badge>}</span>}
                        </div>
                      </div>
                    </td>
                    {cols.map((m) => <td key={m.key} className="whitespace-nowrap text-right tabular-nums"><Mark tone={toneOf(m, r)}>{show(m, m.value(r))}</Mark></td>)}
                    {ad && ranks && RANKS.map(([k]) => <td key={k} className="whitespace-nowrap"><Rank v={ad[k]} /></td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
        <p className="max-w-3xl"><span className="mark mark-good">Good</span> or <span className="mark mark-weak">weak</span> against the standard; no mark = in between or too little data. {view === "creatives" ? "The same image or video used in several ads is counted once." : "* Suggested value: published figures disagree or are missing. “—” means it does not apply, for example landing page rates on lead form ads. Point at a heading for its meaning. Best value, Costly and No results compare ads inside one campaign."}</p>
        {count > shown && <button type="button" className="btn btn-sm" onClick={() => setShown(shown + PAGE)}>Show more ({count - shown})</button>}
      </div>
    </Card>
  );
}
