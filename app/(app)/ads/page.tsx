import Link from "next/link";
import { eq, or, isNotNull } from "drizzle-orm";
import { db, clients, campaignStats } from "@/lib/db";
import { clientOptions, findClient, one, type SP } from "@/lib/queries";
import { lastNDays, daysAgo, prettyRange } from "@/lib/dates";
import { totalsFor, totalsByClient, derived, dailySeries, toChart, emptyTotals, type Source } from "@/lib/metrics";
import { money, num, pct } from "@/lib/format";
import { PageHeader, Card, Stat, Table, Empty, Flash, Delta, Tabs } from "@/components/ui";
import { TrendChart } from "@/components/charts";
import { ClientPicker } from "@/components/client-widgets";
import { CampaignTable } from "@/components/campaign-table";

export default async function AdsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const days = one(sp.range) === "30" ? 30 : 7;
  const options = await clientOptions();
  const client = await findClient(one(sp.client));
  const { current, previous } = lastNDays(days);
  const qs = (r: number) => `/ads?${new URLSearchParams({ ...(client ? { client: client.id } : {}), range: String(r) })}`;

  const header = (
    <>
      <PageHeader
        title="Paid Ads"
        description={`Meta & Google Ads · ${prettyRange(current)} vs previous ${days} days`}
        actions={<ClientPicker clients={options} />}
      />
      <Tabs active={String(days)} items={[{ key: "7", label: "Last 7 days", href: qs(7) }, { key: "30", label: "Last 30 days", href: qs(30) }]} />
      <Flash sp={sp} />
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
        .filter(([, , id]) => id)
        .map(([src, label, , curMap, prevMap]) => ({ c, src, label, t: curMap.get(c.id) ?? emptyTotals(), p: prevMap.get(c.id) ?? emptyTotals() })),
    );
    return (
      <>
        {header}
        <Card padded={false} title="All ad accounts">
          {rows.length ? (
            <Table head={["Client", "Platform", "Spend", "Leads / conv.", "CPL", "CTR", "CPC", "ROAS"]} align={["left", "left", "right", "right", "right", "right", "right", "right"]}>
              {rows.map(({ c, src, label, t, p }) => {
                const d = derived(t);
                const dp = derived(p);
                return (
                  <tr key={c.id + src} className="hover:bg-gray-50">
                    <td><Link href={`/ads?client=${c.id}&range=${days}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td className="text-gray-600">{label}</td>
                    <td className="text-right tabular-nums">{money(t.spend, c.currency)} <Delta cur={t.spend} prev={p.spend} /></td>
                    <td className="text-right tabular-nums">{num(t.leads, 1)} <Delta cur={t.leads} prev={p.leads} /></td>
                    <td className="text-right tabular-nums">{t.leads ? money(d.cpl, c.currency) : "—"} {t.leads > 0 && p.leads > 0 && <Delta cur={d.cpl} prev={dp.cpl} invert />}</td>
                    <td className="text-right tabular-nums">{pct(d.ctr)}</td>
                    <td className="text-right tabular-nums">{money(d.cpc, c.currency)}</td>
                    <td className="text-right tabular-nums">{t.revenue ? `${d.roas.toFixed(2)}x` : "—"}</td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <div className="p-6"><Empty title="No ad accounts connected">Add a Meta ad account or Google Ads customer ID on a client.</Empty></div>
          )}
        </Card>
      </>
    );
  }

  const chart = { start: daysAgo(Math.max(days, 30)), end: daysAgo(1) };
  const sources = [client.metaAdAccountId && "meta", client.googleAdsCustomerId && "google_ads"].filter(Boolean) as Source[];
  const [blocks, series, campaigns] = await Promise.all([
    Promise.all(sources.map(async (s) => ({ s, t: await totalsFor(client.id, s, current), p: await totalsFor(client.id, s, previous) }))),
    dailySeries(client.id, sources.length ? sources : ["meta"], chart),
    db.select().from(campaignStats).where(eq(campaignStats.clientId, client.id)),
  ]);
  const m = (v: number) => money(v, client.currency);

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
                  <Stat label="Leads / conv." value={num(t.leads, 1)} cur={t.leads} prev={p.leads} />
                  <Stat label="Cost per lead" value={t.leads ? m(d.cpl) : "—"} cur={d.cpl} prev={dp.cpl} invert />
                  <Stat label="CTR" value={pct(d.ctr)} cur={d.ctr} prev={dp.ctr} />
                  <Stat label="CPC" value={m(d.cpc)} cur={d.cpc} prev={dp.cpc} invert />
                  <Stat label="ROAS" value={t.revenue ? `${d.roas.toFixed(2)}x` : "—"} cur={d.roas} prev={dp.roas} hint={t.revenue ? m(t.revenue) : "no revenue tracked"} />
                </div>
              </div>
            );
          })}
          <Card title={`Daily spend, leads & CPL`}>
            <TrendChart
              data={toChart(series, chart, { spend: (t) => t.spend, leads: (t) => t.leads, cpl: (t) => (t.leads ? t.spend / t.leads : 0) })}
              series={[
                { key: "spend", label: "Spend", color: "#6366f1", type: "bar" },
                { key: "cpl", label: "CPL", color: "#f59e0b" },
                { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
              ]}
            />
          </Card>
          <Card title="Campaigns — last 7 days" className="mt-6" padded={false} actions={<Link href={`/content?client=${client.id}#ad-copy`} className="link text-xs">✨ Write new ad copy</Link>}>
            {campaigns.length ? <CampaignTable rows={campaigns} currency={client.currency} /> : <p className="p-5 text-sm text-gray-500">No campaign data yet — sync this client.</p>}
          </Card>
        </>
      )}
    </>
  );
}
