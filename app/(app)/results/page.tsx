import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { DateToolbar } from "@/components/date-toolbar";
import { LeadResults } from "@/components/lead-results";
import { PageHeader, Card, Stat, Empty, Flash } from "@/components/ui";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { selectedRange } from "@/lib/date-range";
import { sentFor } from "@/lib/metrics";
import { isEcommerce } from "@/lib/client-reporting";
import { servicesOf } from "@/lib/client-services";
import { money, num } from "@/lib/format";
import { adCells, countCell } from "@/lib/screen-number-rules";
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
  const ads = hasAds ? await sentFor(c, ["meta", "google_ads"], current, previous) : null;
  const paid = ads && adCells(ads.cur, ads.prev, false, c.currency, ads.each), shop = isEcommerce(c);
  // With ad data, 0 is real for what this client is after: purchases for a shop, leads for the others. The rest is often not tracked, so there 0 in both periods stays a dash.
  const counted = (key: "leads" | "purchases" | "purchaseRevenue", own = false) => Boolean(paid?.has.now && (own || ads?.cur[key] || ads?.prev[key]));
  return <>
    <PageHeader title={title} description={`${c.name} · ${description}`} />
    <DateToolbar />
    <Flash sp={sp} />
    {paid && <Card title={`Ad conversions · ${prettyRange(current)}`} actions={<Link href={`/ads?client=${c.id}`} className="link text-xs">Ads overview</Link>}>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Ad spend" {...paid.spend} hasData={paid.has.now} />
        <Stat label="Leads / conversions" {...paid.results} hasData={counted("leads", !shop)} />
        <Stat label="Cost per lead" {...paid.cost} hasData={paid.has.now} invert />
        <Stat label="Purchases" {...countCell(paid.has, ads.cur.purchases, ads.prev.purchases, (v) => num(v, 1))} hasData={counted("purchases", shop)} hint={paid.gap} />
        <Stat label="Purchase value" {...countCell(paid.has, ads.cur.purchaseRevenue, ads.prev.purchaseRevenue, (v) => money(v, c.currency))} hasData={counted("purchaseRevenue")} hint={[paid.gap, ads.cur.spend && ads.cur.purchaseRevenue ? `Return ${(ads.cur.purchaseRevenue / ads.cur.spend).toFixed(1)}×` : ""].filter(Boolean).join(" · ") || undefined} />
      </div>
      <p className="mt-3 text-xs text-slate-500">As reported by Meta and Google Ads. Leads that reached the CRM are counted below, by channel.</p>
    </Card>}
    <LeadResults client={c} range={current} prev={previous} parts={["leads", "gbp", "merchant"]} empty={<Card className={ads ? "mt-6" : undefined}><Empty title={ads ? "Leads and sales not connected" : "No results sources connected"}>{ads ? "Ad platforms count conversions; to see which became real leads and sales, connect" : "Connect"} the DBS Business Suite or IndiaMART (leads and sales), Google Business Profile (calls and directions) or Merchant Center in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup</Link>.</Empty></Card>} />
  </>;
}
