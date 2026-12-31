import { Suspense } from "react";
import { MetaAdLevel } from "@/components/meta-ad-level";
import { campaignsForRange } from "@/lib/range-details";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { PaidDataGaps } from "@/components/paid-data-gaps";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { isEcommerce, leadStats } from "@/lib/client-reporting";
import Link from "@/components/client-link";
import { or, isNotNull } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyRange } from "@/lib/dates";
import { totalsFor, totalsByClient, dailySeries, toChart, emptyTotals, type Source } from "@/lib/metrics";
import { money, num, orDash, pct, rateCell } from "@/lib/format";
import { PageHeader, Card, Fold, Numbers, Table, Empty, Flash, Delta } from "@/components/ui";
import { AdNextAll, AdNextCard, AdStanding, AdsByClient, AdStepCheck } from "@/components/ad-workflow";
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
      {!platform && (client ? <AdNextCard client={client}/> : <AdNextAll/>)}
      {client && platform && <AdStepCheck client={client} step={platform === "meta" ? "meta" : "google"}/>}
      <DateToolbar/>
      <DataCoverage clientIds={coverageIds} range={current} sources={platform?[platform]:["meta","google_ads"]}/>
      <PaidDataGaps clientIds={coverageIds} platform={platform}/>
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
        {!platform && rows.length > 0 && <Numbers className="mb-6" cells={(() => {
          const sum = (k: "t" | "p") => rows.reduce((o, r) => ({ spend: o.spend + r[k].spend, n: o.n + (isEcommerce(r.c) ? r[k].purchases : r[k].leads) }), { spend: 0, n: 0 }), now = sum("t"), was = sum("p"), cur = rows[0].c.currency;
          return [
            { label: "Spend", value: money(now.spend, cur), cur: now.spend, prev: was.spend },
            { label: "Leads and sales", value: num(now.n), cur: now.n, prev: was.n },
            { label: "Cost for each", ...rateCell(now.n ? now.spend / now.n : null, was.n ? was.spend / was.n : null, (v) => money(v, cur)), invert: true },
          ];
        })()} />}
        {!platform && <AdsByClient />}
        <Fold padded={false} title="Every ad account" hint={`${rows.length} accounts with spend, results and cost`} open={!!platform || !rows.length} className="mt-4">
          {rows.length ? (
            <Table head={["Client", "Platform", "Spend", "Results", "Cost / result", "CTR", "CPC", "ROAS"]} align={["left", "left", "right", "right", "right", "right", "right", "right"]}>
              {rows.map(({ c, src, label, t, p }) => {
                const d = leadStats(t);
                const results=isEcommerce(c)?t.purchases:t.leads;
                const oldResults=isEcommerce(c)?p.purchases:p.leads;
                return (
                  <tr key={c.id + src} className="hover:bg-gray-50">
                    <td><Link href={`/ads?client=${c.id}&${rangeQuery(sp)}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td className="text-gray-600">{label}</td>
                    <td className="text-right tabular-nums">{money(t.spend, c.currency)} <Delta cur={t.spend} prev={p.spend} /></td>
                    <td className="text-right tabular-nums">{num(results, 1)} <span className="text-[10px] text-slate-400">{isEcommerce(c)?"purchases":"leads / conv."}</span> <Delta cur={results} prev={oldResults} /></td>
                    <td className="text-right tabular-nums">{results ? money(t.spend/results, c.currency) : "—"}</td>
                    <td className="text-right tabular-nums">{orDash(d.ctr, pct)}</td>
                    <td className="text-right tabular-nums">{orDash(d.cpc, (v) => money(v, c.currency))}</td>
                    <td className="text-right tabular-nums">{t.spend && (isEcommerce(c)?t.purchaseRevenue:t.revenue) > 0 ? `${((isEcommerce(c)?t.purchaseRevenue:t.revenue)/t.spend).toFixed(2)}x` : "—"}</td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <div className="p-6"><Empty title="No ad accounts connected">Add a Meta ad account or Google Ads customer ID on a client.</Empty></div>
          )}
        </Fold>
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
            const d = leadStats(t);
            return (
              <div key={s} className="mb-6">
                <h2 className="mb-3 text-sm font-semibold text-gray-700">{s === "meta" ? "Meta Ads" : "Google Ads"}</h2>
                <Numbers cells={[
                  { label: "Spend", value: m(t.spend), cur: t.spend, prev: p.spend },
                  { label: ecommerce ? "Sales from ads" : "Leads", value: num(ecommerce ? t.purchases : t.leads, 1), cur: ecommerce ? t.purchases : t.leads, prev: ecommerce ? p.purchases : p.leads },
                  { label: ecommerce ? "Cost per sale" : "Cost per lead", value: ecommerce ? (t.purchases ? m(t.spend / t.purchases) : "—") : orDash(d.cpl, m), hint: [d.ctr !== null && `Click rate ${pct(d.ctr)}`, d.cpc !== null && `${m(d.cpc)} a click`].filter(Boolean).join(" · ") },
                  t.spend > 0 && (ecommerce ? t.purchaseRevenue : t.revenue) > 0 && { label: "Return on ad spend", value: `${((ecommerce ? t.purchaseRevenue : t.revenue) / t.spend).toFixed(2)}x`, hint: `${m(ecommerce ? t.purchaseRevenue : t.revenue)} in sales` },
                ]} />
              </div>
            );
          })}
          {!ecommerce && <Card title={`Daily spend, leads & CPL`}>
            <TrendChart
              data={toChart(series, chart, { spend: (t) => t.spend, leads: (t) => t.leads, cpl: (t) => (t.leads ? t.spend / t.leads : null) })}
              series={[
                { key: "spend", label: "Spend", color: "#1746ff", type: "bar" },
                { key: "cpl", label: "CPL", color: "#f59e0b" },
                { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
              ]}
            />
          </Card>}
          {platform !== "meta" && <Fold title="Campaigns" hint={campaigns.length ? `${campaigns.length} · ${prettyRange(current)}` : "None to show for these dates"} open={!!platform} className="mt-6" padded={false}>
            {campaignDetail.errors.map(error=><p key={error} role="status" className="px-5 py-3 text-xs text-amber-700">{error}</p>)}
            {campaigns.length ? <CampaignTable rows={campaigns} currency={client.currency} ecommerce={ecommerce} /> : <p className="p-5 text-sm text-gray-500">No campaign data yet — sync this client.</p>}
          </Fold>}
          {platform === "meta" && <Suspense key={`${client.id}:${current.start}:${current.end}`} fallback={<Card title="Campaigns, ad sets and ads" className="mt-6"><p role="status" className="text-sm text-gray-500">Loading campaigns and ads from Meta…</p></Card>}><MetaAdLevel client={client} range={current} /></Suspense>}
        </>
      )}
      {!platform && <div className="fold-list">
        <Fold title="Where the work stands" hint="Set up, create, campaigns and improve"><AdStanding client={client}/></Fold>
        <Fold title="This week" hint="What the weekly ad checks found"><PaidThisWeek clientId={client.id}/></Fold>
      </div>}
    </>
  );
}
