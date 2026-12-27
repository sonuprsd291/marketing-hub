import { Suspense } from "react";
import { MetaAdLevel } from "@/components/meta-ad-level";
import { campaignsForRange } from "@/lib/range-details";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { PaidDataGaps } from "@/components/paid-data-gaps";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { isEcommerce } from "@/lib/client-reporting";
import Link from "@/components/client-link";
import { or, isNotNull } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyRange } from "@/lib/dates";
import { totalsFor, totalsByClient, derived, dailySeries, toChart, emptyTotals, type Source } from "@/lib/metrics";
import { money, num, pct } from "@/lib/format";
import { PageHeader, Card, Stat, Table, Empty, Flash, Delta } from "@/components/ui";
import { AdNextCard, AdStanding, AdsByClient, AdStepCheck } from "@/components/ad-workflow";
import { PaidThisWeek } from "@/components/paid-autopilot";
import { TrendChart } from "@/components/charts";
import { CampaignTable } from "@/components/campaign-table";

export async function PaidOverview({ searchParams, platform }: { searchParams: SP; platform?: "meta"|"google_ads" }) {
  const sp = await searchParams;
  const pageTitle=platform==="meta"?"Meta Ads":platform==="google_ads"?"Google Ads":"Ads overview";
  const client = await findClient(await selectedClientId(sp));
  const { current, previous } = selectedRange(sp);
  const coverageIds=client?[client.id]:(await activeClients()).map(c=>c.id);

  const header = (
    <>
      <PageHeader
        title={pageTitle}
        description={`${client ? `${client.name} · ` : ""}${platform ? `What ${pageTitle} cost and what it brought in.` : "What Meta and Google ads cost, what they brought in and what to do next."}`}
      />
      <Flash sp={sp} />
      {client && !platform && <AdNextCard client={client}/>}
      {client && platform && <AdStepCheck client={client} step={platform === "meta" ? "meta" : "google"}/>}
      <DateToolbar/>
      <DataCoverage clientIds={coverageIds} range={current} sources={platform?[platform]:["meta","google_ads"]}/>
      <PaidDataGaps clientIds={coverageIds} platform={platform}/>
      {client && !platform && <AdStanding client={client}/>}
      {client && !platform && <PaidThisWeek clientId={client.id}/>}
    </>
  );

  if (!client) {
    const list = await db
      .select()
      .from(clients)
      .where(or(isNotNull(clients.metaAdAccountId), isNotNull(clients.googleAdsCustomerId)));
    const [mc, mp, gc, gp] = await Promise.all([
      totalsByClient("meta", current),
      totalsByClient("meta", previous),
      totalsByClient("google_ads", current),
      totalsByClient("google_ads", previous),
    ]);
    const rows = list.flatMap((c) =>
      (
        [
          ["meta", "Meta", c.metaAdAccountId, mc, mp],
          ["google_ads", "Google", c.googleAdsCustomerId, gc, gp],
        ] as const
      )
        .filter(([src, , id]) => id && (!platform||src===platform))
        .map(([src, label, , curMap, prevMap]) => ({ c, src, label, t: curMap.get(c.id) ?? emptyTotals(), p: prevMap.get(c.id) ?? emptyTotals() })),
    );
    return (
      <>
        {header}
        <Card padded={false} title="All ad accounts">
          {rows.length ? (
            <Table head={["Client", "Platform", "Spend", "Results", "Cost / result", "CTR", "CPC", "ROAS"]} align={["left", "left", "right", "right", "right", "right", "right", "right"]}>
              {rows.map(({ c, src, label, t, p }) => {
                const d = derived(t);
                const results=isEcommerce(c)?t.purchases:t.leads;
                const oldResults=isEcommerce(c)?p.purchases:p.leads;
                return (
                  <tr key={c.id + src} className="hover:bg-gray-50">
                    <td><Link href={`/ads?client=${c.id}&${rangeQuery(sp)}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td className="text-gray-600">{label}</td>
                    <td className="text-right tabular-nums">{money(t.spend, c.currency)} <Delta cur={t.spend} prev={p.spend} /></td>
                    <td className="text-right tabular-nums">{num(results, 1)} <span className="text-[10px] text-slate-400">{isEcommerce(c)?"purchases":"leads / conv."}</span> <Delta cur={results} prev={oldResults} /></td>
                    <td className="text-right tabular-nums">{results ? money(t.spend/results, c.currency) : "—"}</td>
                    <td className="text-right tabular-nums">{pct(d.ctr)}</td>
                    <td className="text-right tabular-nums">{money(d.cpc, c.currency)}</td>
                    <td className="text-right tabular-nums">{t.spend && (isEcommerce(c)?t.purchaseRevenue:t.revenue) > 0 ? `${((isEcommerce(c)?t.purchaseRevenue:t.revenue)/t.spend).toFixed(2)}x` : "—"}</td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <div className="p-6"><Empty title="No ad accounts connected">Add a Meta ad account or Google Ads customer ID on a client.</Empty></div>
          )}
        </Card>
        {!platform && <AdsByClient />}
      </>
    );
  }

  const chart = current;
  const sources = ([client.metaAdAccountId && "meta", client.googleAdsCustomerId && "google_ads"].filter(Boolean) as Source[]).filter(source=>!platform||source===platform);
  const [blocks, series, campaignDetail] = await Promise.all([
    Promise.all(sources.map(async (s) => ({ s, t: await totalsFor(client.id, s, current), p: await totalsFor(client.id, s, previous) }))),
    dailySeries(client.id, sources.length ? sources : ["meta"], chart),
    platform==="meta" ? {rows:[],errors:[]} : campaignsForRange(client,current,platform),
  ]);
  const campaigns=campaignDetail.rows;
  const m = (v: number) => money(v, client.currency);
  const ecommerce = isEcommerce(client);

  return (
    <>
      {header}
      {!sources.length ? (
        <Card><Empty title={`${client.name} has no ad accounts`}><Link href={`/clients/${client.id}/edit`} className="link">Connect Meta or Google Ads</Link></Empty></Card>
      ) : (
        <>
          {blocks.map(({ s, t, p }) => {
            const d = derived(t);
            const dp = derived(p);
            return (
              <div key={s} className="mb-6">
                <h2 className="mb-3 text-sm font-semibold text-gray-700">{s === "meta" ? "Meta Ads" : "Google Ads"}</h2>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
                  <Stat label="Spend" value={m(t.spend)} cur={t.spend} prev={p.spend} />
                  <Stat label={ecommerce?"Attributed purchases":"Leads / conv."} value={num(ecommerce?t.purchases:t.leads, 1)} cur={ecommerce?t.purchases:t.leads} prev={ecommerce?p.purchases:p.leads} />
                  <Stat label={ecommerce?"Purchase CPA":"Cost per lead"} value={ecommerce?(t.purchases?m(t.spend/t.purchases):"—"):(t.leads?m(d.cpl):"—")} hint={ecommerce?"Spend / attributed purchases":undefined} />
                  <Stat label="CTR" value={pct(d.ctr)} cur={d.ctr} prev={dp.ctr} />
                  <Stat label="CPC" value={m(d.cpc)} cur={d.cpc} prev={dp.cpc} invert />
                  <Stat label={ecommerce?"Purchase ROAS":"ROAS"} value={t.spend&&(ecommerce?t.purchaseRevenue:t.revenue)>0?`${((ecommerce?t.purchaseRevenue:t.revenue)/t.spend).toFixed(2)}x`:"—"} hint={m(ecommerce?t.purchaseRevenue:t.revenue)} />
                </div>
              </div>
            );
          })}
          {!ecommerce && <Card title={`Daily spend, leads & CPL`}>
            <TrendChart
              data={toChart(series, chart, { spend: (t) => t.spend, leads: (t) => t.leads, cpl: (t) => (t.leads ? t.spend / t.leads : 0) })}
              series={[
                { key: "spend", label: "Spend", color: "#1746ff", type: "bar" },
                { key: "cpl", label: "CPL", color: "#f59e0b" },
                { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
              ]}
            />
          </Card>}
          {platform !== "meta" && <Card title={`Campaigns · ${prettyRange(current)}`} className="mt-6" padded={false} actions={<Link href={`/ads/ad-copy?client=${client.id}`} className="link text-xs">✨ Write new ad copy</Link>}>
            {campaignDetail.errors.map(error=><p key={error} role="status" className="px-5 py-3 text-xs text-amber-700">{error}</p>)}
            {campaigns.length ? <CampaignTable rows={campaigns} currency={client.currency} ecommerce={ecommerce} /> : <p className="p-5 text-sm text-gray-500">No campaign data yet — sync this client.</p>}
          </Card>}
          {platform === "meta" && <Suspense key={`${client.id}:${current.start}:${current.end}`} fallback={<Card title="Campaigns, ad sets and ads" className="mt-6"><p role="status" className="text-sm text-gray-500">Loading campaigns and ads from Meta…</p></Card>}><MetaAdLevel client={client} range={current} /></Suspense>}
        </>
      )}
    </>
  );
}
