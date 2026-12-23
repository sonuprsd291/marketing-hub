"use client";
import { ImageOff } from "lucide-react";
import { Select } from "./select";
import { SortArrow } from "./move-arrow";
import { useMemo, useState } from "react";
import Link from "@/components/client-link";
import { money, num, pct, cn } from "@/lib/format";
import { byCreative, judgeRows, smallRows, VERDICT_LABEL, type AdLevelRow, type AdMetrics, type CreativeRow, type LevelRow, type Ranking, type Verdict } from "@/lib/ad-level-math";
import { columnsFor, GROUP_LABEL, groupsFor, metricsFor, sortByMetric, toneOf, type Metric, type Standards, type TabKey, type Tone } from "@/lib/ad-metrics";
import { Badge, Card } from "./ui";

const TONE: Record<Verdict, "green" | "red" | "amber" | "gray"> = { best: "green", costly: "amber", no_results: "red", early: "gray", average: "gray" };
const VIEWS = [["campaigns", "Campaigns"], ["adsets", "Ad sets"], ["ads", "Ads"], ["creatives", "Compare creatives"]] as const;
type View = (typeof VIEWS)[number][0];
const NAME: Record<Exclude<View, "creatives">, string> = { campaigns: "Campaign", adsets: "Ad set", ads: "Ad" };
const RANKS = [["quality", "Quality"], ["engagement", "Engagement"], ["conversion", "Conversion"]] as const;
const RANK_LABEL = { above: "Above avg", average: "Average", below: "Below avg" } as const;
const PAGE = 25;
/** Small unit costs keep their decimals; other amounts are shown whole. */
const CENTS = new Set(["cpc", "costThruplay", "costLpv"]);
const FIRST = "sticky left-0 z-10";

function Thumb({ src, className }: { src: string | null; className: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn("bg-gray-50 object-cover", className)} />
    : <span title="No picture" className={cn("flex items-center justify-center bg-gray-100 text-gray-400", className)}><ImageOff size={16} aria-hidden="true" /></span>;
}

/** A number marked good (filled dot) or weak (ring), so it does not rely on colour alone. */
function Mark({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  if (!tone) return <>{children}</>;
  return <span className={cn("mark", tone === "good" ? "mark-good" : "mark-weak")}>{children}<span className="sr-only"> ({tone})</span></span>;
}
const Rank = ({ v }: { v: Ranking }) => (v ? <Badge tone={v === "above" ? "green" : v === "below" ? "red" : "gray"}>{RANK_LABEL[v]}</Badge> : <>—</>);

/** A number, with related numbers in small print under it. */
function Cell({ m, under, row, show }: { m: Metric; under: Metric[]; row: AdMetrics; show: (m: Metric, v: number | null) => string }) {
  const extra = under.map((u) => ({ u, v: u.value(row) })).filter((x) => x.v !== null && x.v !== 0);
  return <td className="whitespace-nowrap text-right tabular-nums"><Mark tone={toneOf(m, row)}>{show(m, m.value(row))}</Mark>
    {extra.length > 0 && <span className="ad-under">{extra.map(({ u, v }, i) => <span key={u.key} title={u.label}>{i > 0 && " · "}<Mark tone={toneOf(u, row)}>{show(u, v)}</Mark></span>)}</span>}
  </td>;
}

export function AdLevelView({ data, currency, ecommerce, copyHref, standardsHref, agency, own }: { data: { account: AdMetrics | null; campaigns: LevelRow[]; adsets: LevelRow[]; ads: AdLevelRow[]; warning: string | null; qualityNote: string | null }; currency: string; ecommerce: boolean; copyHref: string; standardsHref: string; agency: Standards; own: Standards }) {
  const { account, campaigns, adsets, ads, warning, qualityNote } = data;
  const [view, setView] = useState<View>("campaigns");
  const [campaign, setCampaign] = useState("");
  const [adset, setAdset] = useState("");
  const [group, setGroup] = useState<TabKey | "rank">("summary");
  const [sort, setSort] = useState("spend");
  const [shown, setShown] = useState(PAGE);
  const [showSmall, setShowSmall] = useState(false);
  const all = useMemo(() => metricsFor(currency, agency, own), [currency, agency, own]);
  const groups = useMemo(() => groupsFor(campaigns, ecommerce), [campaigns, ecommerce]);
  const verdicts = useMemo(() => new Map([...judgeRows(adsets, ecommerce), ...judgeRows(ads, ecommerce)]), [adsets, ads, ecommerce]);
  const byId = useMemo(() => new Map(campaigns.map((c) => [c.id, c])), [campaigns]);
  /** Filters only apply where they are shown. */
  const picked = view === "campaigns" ? null : byId.get(campaign) ?? null;
  const bySet = view === "ads" || view === "creatives", pickedSet = bySet ? adsets.find((s) => s.id === adset) ?? null : null;
  const total = pickedSet ?? picked ?? account;
  const tab = group === "rank" ? (view === "ads" ? "rank" : "summary") : groups.includes(group as never) ? group : "summary", ranks = tab === "rank";
  const byKey = new Map(all.map((m) => [m.key, m])), cols = columnsFor(tab === "rank" ? "summary" : tab, ecommerce, groups).slice(0, ranks ? 1 : undefined).map((c) => ({ m: byKey.get(c.key)!, under: (c.under ?? []).map((k) => byKey.get(k)!) }));
  const inCampaign = (r: LevelRow) => !picked || r.campaignId === picked.id;
  const inFilter = (r: LevelRow) => inCampaign(r) && (!pickedSet || r.adsetId === pickedSet.id);
  const setOptions = sortByMetric(campaigns, "spend").filter((c) => !picked || c.id === picked.id).map((c) => ({ ...c, sets: sortByMetric(adsets.filter((s) => s.campaignId === c.id), "spend") })).filter((c) => c.sets.length);
  const found: LevelRow[] = view === "creatives" ? [] : sortByMetric<LevelRow>({ campaigns, adsets, ads }[view], sort).filter(inFilter);
  const small = smallRows(found, verdicts), rows = showSmall || !small.length ? found : found.filter((r) => !small.includes(r));
  const open = (r: LevelRow) => { setCampaign(r.campaignId); setAdset(view === "adsets" ? r.id : ""); setView(view === "campaigns" ? "adsets" : "ads"); setShown(PAGE); };
  const creatives: CreativeRow[] = view === "creatives" ? sortByMetric(byCreative(ads.filter(inFilter)), sort) : [];
  const count = view === "creatives" ? creatives.length : rows.length;

  const show = (m: Metric, v: number | null) => v === null ? "—" : m.fmt === "money" ? (v >= 10 && !CENTS.has(m.key) ? money(Math.round(v), currency) : money(v, currency)).replace(/\.00$/, "") : m.fmt === "pct" ? pct(v, v >= 10 ? 0 : 2) : m.fmt === "x" ? `${v.toFixed(2)}x` : m.fmt === "sec" ? `${v.toFixed(1)}s` : m.fmt === "dec" ? v.toFixed(1) : num(v);
  const limit = (m: Metric, v: number) => (m.fmt === "pct" ? `${+v.toFixed(1)}%` : show(m, v));
  const standard = (m: Metric) => (m.good === undefined ? "" : `${m.lower ? "≤" : "≥"} ${limit(m, m.good)}`);
  const head = (m: Metric) => `${m.help}${m.good === undefined ? "" : ` Good: ${standard(m)}. Weak: ${m.lower ? "≥" : "<"} ${limit(m, m.weak!)}. ${m.custom ? `Set by your team for ${m.custom === "client" ? "this client" : `all ${currency} clients`}.` : m.suggested ? "Suggested value: published figures disagree or are missing." : "From published 2026 figures."}`}`;
  const cardKeys = ["spend", ...(ecommerce ? ["purchases", "cpa", "roas"] : ["leads", "cpl", "qualified", "costQualified"]), "ctr", "cpm", "hook", "hold", "avgWatch", "lpvRate", ...(ecommerce ? ["cartRate", "saleLpRate"] : ["formRate", "leadLpRate"])];

  return (
    <Card title="Campaigns, ad sets and ads" className="mt-6" padded={false} actions={<span className="flex flex-wrap gap-4"><Link href={standardsHref} className="link text-xs">Set standards</Link><Link href={copyHref} className="link text-xs">✨ Write new ad copy</Link></span>}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <div className="ad-levels" role="group" aria-label="Show">
          {VIEWS.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => { setView(k); setShown(PAGE); }}>{label}</button>)}
        </div>
        <div className="ad-filters">
          {view !== "campaigns" && <Select aria-label="Campaign" searchPlaceholder="Search campaigns…" value={campaign} onChange={(e) => { setCampaign(e.target.value); setAdset(""); setShown(PAGE); }}>
            <option value="">All campaigns</option>
            {sortByMetric(campaigns, "spend").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>}
          {bySet && <Select aria-label="Ad set" searchPlaceholder="Search ad sets…" value={adset} onChange={(e) => { setAdset(e.target.value); setShown(PAGE); }}>
            <option value="">All ad sets</option>
            {setOptions.map((c) => picked ? c.sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>) : <optgroup key={c.id} label={c.name}>{c.sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
          </Select>}
          <Select aria-label="Sort by" searchPlaceholder="Search metrics…" className="ad-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            {groups.map((g) => <optgroup key={g} label={GROUP_LABEL[g]}>{all.filter((m) => m.group === g).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup>)}
          </Select>
        </div>
      </div>
      {view !== "creatives" ? <div className="ad-tabs" role="group" aria-label="Metrics">
        {([["summary", "Summary"], ...groups.map((g) => [g, GROUP_LABEL[g]]), ...(view === "ads" ? [["rank", "Meta ranking"]] : [])] as [TabKey | "rank", string][]).map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setGroup(k)}>{label}</button>)}
      </div> : <div className="mt-4 border-b border-gray-100" />}
      {warning && <p role="status" className="px-5 pt-3 text-xs text-amber-700">{warning}</p>}
      {qualityNote && view !== "creatives" && tab === "quality" && <p role="status" className="border-b border-gray-100 px-5 py-3 text-xs text-slate-500">{qualityNote}</p>}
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
        <div className="data-table ad-table overflow-x-auto" tabIndex={0} role="region" aria-label={`${NAME[view]} results`}>
          <table className="w-full">
            <thead>
              <tr>
                <th className="sticky left-0 z-20 bg-[var(--surface)] text-left">{NAME[view]}</th>
                {cols.map(({ m, under }) => {
                  const goal = [m, ...under].find((x) => x.good !== undefined);
                  return <th key={m.key} title={[m, ...under].map((x) => `${x.label}: ${head(x)}`).join("\n")} aria-sort={sort === m.key ? (m.lower ? "ascending" : "descending") : undefined} className="whitespace-nowrap text-right">
                    <button type="button" onClick={() => setSort(m.key)} className={cn("hover:text-indigo-700", sort === m.key && "text-indigo-700")}>{m.label}{sort === m.key && <SortArrow dir={m.lower ? "up" : "down"} />}</button>
                    <span className="ad-goal">{goal ? `${goal === m ? "Goal" : goal.fmt === "money" ? "Cost goal" : "Rate goal"} ${standard(goal)}${goal.suggested ? "*" : ""}` : "\u00a0"}</span>
                  </th>;
                })}
                {ranks && RANKS.map(([k, label]) => <th key={k} title="Meta's own ranking against ads competing for the same audience. Needs about 500 impressions." className="whitespace-nowrap text-right">{label}<span className="ad-goal">{"\u00a0"}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {total && <tr className="ad-total">
                <td className={FIRST}>{pickedSet ? "Ad set total" : picked ? "Campaign total" : "Account total"}</td>
                {cols.map((c) => <Cell key={c.m.key} {...c} row={total} show={show} />)}
                {ranks && RANKS.map(([k]) => <td key={k} className="text-right">—</td>)}
              </tr>}
              {rows.slice(0, shown).map((r) => {
                const v = verdicts.get(r.id), ad = view === "ads" ? (r as AdLevelRow) : null;
                // Only say what the filters above don't already say.
                const sub = ad ? (pickedSet ? "" : picked ? r.adset : `${r.campaign} › ${r.adset}`) : view === "adsets" && !picked ? r.campaign : "";
                const off = r.status && r.status !== "ACTIVE" ? r.status.toLowerCase().replace(/_/g, " ") : "";
                return (
                  <tr key={r.id} className={off ? "is-off" : undefined}>
                    <td className={FIRST}>
                      <div className="ad-name">
                        {ad && <Thumb src={ad.thumbnail} className="hidden size-9 shrink-0 rounded-md sm:flex" />}
                        <div className="min-w-0">
                          {ad ? <p className="truncate font-medium" title={r.name}>{r.name}</p> : <button type="button" onClick={() => open(r)} className="block max-w-full truncate text-left font-medium hover:text-indigo-700" title={`${r.name}\nSee its ${view === "campaigns" ? "ad sets" : "ads"}`}>{r.name}</button>}
                          {sub && <p className="truncate text-xs text-gray-500" title={sub}>{sub}</p>}
                          {((v && v !== "average") || off) && <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">{v && v !== "average" && (v === "early" ? VERDICT_LABEL[v] : <Badge tone={TONE[v]}>{VERDICT_LABEL[v]}</Badge>)}{off && <span className="first-letter:uppercase">{off}</span>}</p>}
                        </div>
                      </div>
                    </td>
                    {cols.map((c) => <Cell key={c.m.key} {...c} row={r} show={show} />)}
                    {ad && ranks && RANKS.map(([k]) => <td key={k} className="whitespace-nowrap text-right"><Rank v={ad[k]} /></td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {view !== "creatives" && small.length > 0 && <button type="button" className="ad-small" aria-expanded={showSmall} onClick={() => setShowSmall(!showSmall)}>
        {showSmall ? "Hide" : "Show"} {small.length} {view === "campaigns" ? "campaigns" : view === "adsets" ? "ad sets" : "ads"} with too little data to judge <span>({show(byKey.get("spend")!, small.reduce((n, r) => n + r.spend, 0))} spent)</span>
      </button>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span className="mark mark-good">Meets the goal</span><span className="mark mark-weak">Weak</span><span>No mark: in between, or too little data</span>
          {view !== "creatives" && <details><summary className="link cursor-pointer">How to read this</summary><ul className="mt-2 max-w-2xl list-disc space-y-1 pl-4">
            <li>Click a campaign to see its ad sets, and an ad set to see its ads.</li>
            <li>Point at a heading for what it means and its goal. Click it to sort.</li>
            <li>* Suggested goal: published figures disagree or are missing. Change any goal in Set standards.</li>
            <li>“—” means it does not apply, for example landing page rates on lead form ads.</li>
            <li>Best value, Costly and No results compare rows inside one campaign{groups.includes("quality") && !ecommerce ? ", by cost per qualified lead when the CRM has enough of them, else by cost per lead" : ""}.</li>
          </ul></details>}
          {view === "creatives" && <span>The same image or video used in several ads is counted once.</span>}
        </div>
        {count > shown && <button type="button" className="btn btn-sm" onClick={() => setShown(shown + PAGE)}>Show more ({count - shown})</button>}
      </div>
    </Card>
  );
}
