"use client";
import { useMemo, useState } from "react";
import { money, num, pct, cn } from "@/lib/format";
import { byCreative, costPer, ctrOf, hookRate, judgeRows, resultsOf, sortAds, VERDICT_LABEL, type AdLevelRow, type AdSort, type LevelRow, type Verdict } from "@/lib/ad-level-math";
import { Badge, Card, Table } from "./ui";

const TONE: Record<Verdict, "green" | "red" | "amber" | "gray"> = { best: "green", costly: "amber", no_results: "red", early: "gray", average: "gray" };
const VIEWS = [["adsets", "Ad sets"], ["ads", "Ads"], ["creatives", "Compare creatives"]] as const;
type View = (typeof VIEWS)[number][0];
const PAGE = 25;

function Thumb({ src, className }: { src: string | null; className: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn("bg-gray-50 object-cover", className)} />
    : <span className={cn("flex items-center justify-center bg-gray-100 text-center text-[10px] text-gray-500", className)}>No picture</span>;
}

export function AdLevelView({ adsets, ads, warning, currency, ecommerce }: { adsets: LevelRow[]; ads: AdLevelRow[]; warning: string | null; currency: string; ecommerce: boolean }) {
  const [view, setView] = useState<View>("ads");
  const [campaign, setCampaign] = useState("");
  const [sort, setSort] = useState<AdSort>("spend");
  const [shown, setShown] = useState(PAGE);
  const campaigns = useMemo(() => [...new Map(sortAds(ads, "spend", ecommerce).map((a) => [a.campaignId, a.campaign])).entries()], [ads, ecommerce]);
  const verdicts = useMemo(() => new Map([...judgeRows(adsets, ecommerce), ...judgeRows(ads, ecommerce)]), [adsets, ads, ecommerce]);
  const inCampaign = (r: LevelRow) => !campaign || r.campaignId === campaign;
  const rows: (LevelRow & { thumbnail?: string | null })[] = view === "creatives" ? [] : sortAds<LevelRow>(view === "ads" ? ads : adsets, sort, ecommerce).filter(inCampaign);
  const creatives = view === "creatives" ? sortAds(byCreative(ads.filter(inCampaign)), sort, ecommerce) : [];
  const total = view === "creatives" ? creatives.length : rows.length;
  const result = ecommerce ? "Purchases" : "Leads", cost = ecommerce ? "Cost / purchase" : "Cost / lead";
  const roas = (r: { spend: number; revenue: number }) => (r.spend && r.revenue ? `${(r.revenue / r.spend).toFixed(2)}x` : "—");
  const m = (v: number | null) => (v === null ? "—" : money(v, currency));

  return (
    <Card title="Ad sets and ads" className="mt-6" padded={false}>
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-3">
        <div className="flex gap-1" role="group" aria-label="Show">
          {VIEWS.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => { setView(k); setShown(PAGE); }} className={cn("rounded-lg px-3 py-1.5 text-sm font-medium", view === k ? "bg-indigo-50 text-indigo-700" : "text-gray-600 hover:bg-gray-50")}>{label}</button>)}
        </div>
        <select aria-label="Campaign" value={campaign} onChange={(e) => { setCampaign(e.target.value); setShown(PAGE); }} className="input !w-auto max-w-full !py-1.5 sm:max-w-xs">
          <option value="">All campaigns</option>
          {campaigns.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as AdSort)} className="input !w-auto !py-1.5">
          <option value="spend">Highest spend</option><option value="results">Most {result.toLowerCase()}</option><option value="cost">Lowest cost</option><option value="ctr">Highest CTR</option>
        </select>
      </div>
      {warning && <p role="status" className="px-5 pt-3 text-xs text-amber-700">{warning}</p>}
      {view === "creatives" ? (
        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {creatives.slice(0, shown).map((c) => {
            const hook = hookRate(c);
            const facts: [string, string][] = [["Spend", m(c.spend)], [result, num(resultsOf(c, ecommerce))], [cost, m(costPer(c, ecommerce))], ["CTR", pct(ctrOf(c))], ...(ecommerce ? [["ROAS", roas(c)] as [string, string]] : []), ...(hook !== null ? [["Watched 3 sec", pct(hook, 0)] as [string, string]] : [])];
            return (
              <div key={c.key} className="overflow-hidden rounded-xl border border-gray-200">
                <Thumb src={c.thumbnail} className="aspect-square w-full" />
                <div className="p-3">
                  <p className="truncate text-sm font-medium" title={c.name}>{c.name}</p>
                  <p className="mb-2 text-xs text-gray-500">{[c.format, `used in ${c.ads} ad${c.ads === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
                  <dl className="space-y-1 text-xs">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-gray-500">{k}</dt><dd className="font-medium tabular-nums">{v}</dd></div>)}</dl>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Table head={[view === "ads" ? "Ad" : "Ad set", "Spend", result, cost, ...(ecommerce ? ["ROAS"] : []), "CTR", "Seen per person", "Verdict"]} align={["left", "right", "right", "right", ...(ecommerce ? ["right" as const] : []), "right", "right", "left"]}>
          {rows.slice(0, shown).map((r) => {
            const v = verdicts.get(r.id);
            return (
              <tr key={r.id}>
                <td>
                  <div className="flex items-center gap-3 sm:min-w-56">
                    {view === "ads" && <Thumb src={r.thumbnail ?? null} className="size-10 shrink-0 rounded-md" />}
                    <div className="min-w-0 max-w-32 sm:max-w-xs">
                      <p className="truncate font-medium" title={r.name}>{r.name}</p>
                      <p className="truncate text-xs text-gray-500" title={view === "ads" ? `${r.campaign} › ${r.adset}` : r.campaign}>{view === "ads" ? `${r.campaign} › ${r.adset}` : r.campaign}</p>
                    </div>
                  </div>
                </td>
                <td className="text-right tabular-nums">{m(r.spend)}</td>
                <td className="text-right tabular-nums">{num(resultsOf(r, ecommerce))}</td>
                <td className="text-right tabular-nums">{m(costPer(r, ecommerce))}</td>
                {ecommerce && <td className="text-right tabular-nums">{roas(r)}</td>}
                <td className="text-right tabular-nums">{pct(ctrOf(r))}</td>
                <td className="text-right tabular-nums">{r.frequency.toFixed(1)}</td>
                <td><span className="flex flex-wrap gap-1">{v && <Badge tone={TONE[v]}>{VERDICT_LABEL[v]}</Badge>}{r.status && r.status !== "ACTIVE" && <Badge>{r.status.toLowerCase().replace(/_/g, " ")}</Badge>}{!v && (!r.status || r.status === "ACTIVE") && "—"}</span></td>
              </tr>
            );
          })}
        </Table>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
        <p>{view === "creatives" ? "The same image or video used in several ads is counted once. Pick one campaign for a fair comparison." : "Verdicts compare cost with the same campaign’s average. No verdict means too little data."}</p>
        {total > shown && <button type="button" className="btn btn-sm" onClick={() => setShown(shown + PAGE)}>Show more ({total - shown})</button>}
      </div>
    </Card>
  );
}
