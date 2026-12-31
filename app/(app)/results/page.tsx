import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { DateToolbar } from "@/components/date-toolbar";
import { LeadResults } from "@/components/lead-results";
import { PageHeader, Card, Stat, Empty, Flash } from "@/components/ui";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";
import { totalsFor } from "@/lib/metrics";
import { leadStats } from "@/lib/client-reporting";
import { servicesOf } from "@/lib/client-services";
import { money, num, rateCell } from "@/lib/format";
import { prettyRange } from "@/lib/dates";

/** What the client pays for: leads and sales (Business Suite, IndiaMART), Google Business Profile calls, ad conversions and Merchant Center. */
export default async function ResultsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const title = "Leads & sales", description = "Leads and sales, calls from Google, ad conversions and shopping clicks for one client.";
  if (!c) return <><PageHeader title={title} description={description} /><ChooseClient path="/results" why="Leads and sales are shown for one client at a time." /></>;
  const { current, previous } = selectedRange(sp);
  const sv = servicesOf(c), offerAds = sv.includes("google_ads") || sv.includes("meta_ads");
  const hasAds = offerAds && Boolean((sv.includes("meta_ads") && c.metaAdAccountId) || (sv.includes("google_ads") && c.googleAdsCustomerId));
  const [ads, adsPrev] = hasAds ? await Promise.all([totalsFor(c.id, ["meta", "google_ads"], current), totalsFor(c.id, ["meta", "google_ads"], previous)]) : [null, null];
  const m = (v: number) => money(v, c.currency);
  return <>
    <PageHeader title={title} description={`${c.name} · ${description}`} />
    <DateToolbar />
    <Flash sp={sp} />
    {ads && adsPrev && <Card title={`Ad conversions · ${prettyRange(current)}`} actions={<Link href={`/ads?client=${c.id}`} className="link text-xs">Ads overview</Link>}>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Ad spend" value={m(ads.spend)} cur={ads.spend} prev={adsPrev.spend} />
        <Stat label="Leads / conversions" value={num(ads.leads, 1)} cur={ads.leads} prev={adsPrev.leads} />
        <Stat label="Cost per lead" {...rateCell(leadStats(ads).cpl, leadStats(adsPrev).cpl, m)} invert />
        <Stat label="Purchases" value={num(ads.purchases, 1)} cur={ads.purchases} prev={adsPrev.purchases} />
        <Stat label="Purchase value" value={m(ads.purchaseRevenue)} cur={ads.purchaseRevenue} prev={adsPrev.purchaseRevenue} hint={ads.spend && ads.purchaseRevenue ? `Return ${(ads.purchaseRevenue / ads.spend).toFixed(1)}×` : undefined} />
      </div>
      <p className="mt-3 text-xs text-slate-500">As reported by Meta and Google Ads. Leads that reached the CRM are counted below, by channel.</p>
    </Card>}
    <LeadResults client={c} range={current} prev={previous} parts={["leads", "gbp", "merchant"]} empty={<Card className={ads ? "mt-6" : undefined}><Empty title={ads ? "Leads and sales not connected" : "No results sources connected"}>{ads ? "Ad platforms count conversions; to see which became real leads and sales, connect" : "Connect"} the DBS Business Suite or IndiaMART (leads and sales), Google Business Profile (calls and directions) or Merchant Center in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup</Link>.</Empty></Card>} />
  </>;
}
