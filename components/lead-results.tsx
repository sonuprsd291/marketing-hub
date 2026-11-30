import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { linksOf } from "@/lib/client-integrations";
import { crmResults } from "@/lib/crm-sync";
import { gbpSummary } from "@/lib/gbp";
import { merchantSummary, STATUS_LABEL, issueLabel } from "@/lib/merchant";
import { CHANNEL_LABEL, type Channel } from "@/lib/crm-attribution-math";
import { money, num } from "@/lib/format";
import { prettyRange } from "@/lib/dates";
import { Card, Stat, Table, Badge } from "./ui";

type Range = { start: string; end: string };
const rate = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

/**
 * Client dashboard: results from Business Suite / IndiaMART (leads → sales by channel), Google Business Profile and Merchant Center.
 * Renders nothing for connections the client doesn't have.
 */
export async function LeadResults({ client: c, range, prev }: { client: Client; range: Range; prev: Range }) {
  const has = new Set((await linksOf(c.id)).map((l) => l.provider));
  const crm = has.has("dbs_suite") || has.has("indiamart");
  if (!crm && !has.has("gbp") && !has.has("merchant")) return null;
  const [leads, gbp, merchant] = await Promise.all([
    crm ? crmResults(c.id, range) : null,
    has.has("gbp") ? gbpSummary(c.id, range, prev) : null,
    has.has("merchant") ? merchantSummary(c.id, range, prev) : null,
  ]);
  const m = (v: number) => money(v, c.currency);
  return (
    <div className="mt-6 space-y-6">
      {leads && <Card title={`Leads & sales · ${prettyRange(range)}`} padded={false} actions={<span className="text-xs text-slate-500">{has.has("dbs_suite") ? "From the Business Suite" : "From IndiaMART"}{has.has("dbs_suite") && has.has("indiamart") ? " + IndiaMART" : ""}</span>}>
        {!leads.total.leads ? <p className="p-5 text-sm text-slate-500">No leads came in during these dates.</p> : <>
          <div className="grid grid-cols-2 gap-4 p-5 lg:grid-cols-4">
            <Stat label="Leads" value={num(leads.total.leads)} hint={`${num(leads.total.open)} still open`} />
            <Stat label="Won" value={num(leads.total.won)} hint={`Win rate ${rate(leads.total.winRate)}`} />
            <Stat label="Won value" value={m(leads.total.wonValue)} hint="Invoiced, else deal value" />
            <Stat label="Paid so far" value={m(leads.total.paid)} hint={`${m(leads.total.invoiced)} invoiced`} />
          </div>
          <Table head={["Channel", "Leads", "Won", "Win rate", "Won value", "Ad spend", "Cost / lead", "Cost / sale", "Return"]} align={["left", "right", "right", "right", "right", "right", "right", "right", "right"]}>
            {leads.channels.map((r) => <tr key={r.channel}>
              <td className="font-medium">{r.label}</td><td className="text-right">{num(r.leads)}</td><td className="text-right">{num(r.won)}</td><td className="text-right">{rate(r.winRate)}</td>
              <td className="text-right">{m(r.wonValue)}</td><td className="text-right">{r.spend === null ? "—" : m(r.spend)}</td>
              <td className="text-right">{r.costPerLead === null ? "—" : m(r.costPerLead)}</td><td className="text-right">{r.costPerSale === null ? "—" : m(r.costPerSale)}</td>
              <td className="text-right">{r.roas === null ? "—" : <Badge tone={r.roas >= 3 ? "green" : r.roas >= 1 ? "amber" : "red"}>{r.roas.toFixed(1)}×</Badge>}</td>
            </tr>)}
          </Table>
          {leads.campaigns.length > 0 && <details className="border-t border-slate-100 px-5 py-3 text-sm"><summary className="cursor-pointer font-medium">Campaigns that brought leads · {leads.campaigns.length}</summary>
            <div className="-mx-5 mt-3"><Table head={["Campaign", "Channel", "Leads", "Won", "Won value"]} align={["left", "left", "right", "right", "right"]}>
              {leads.campaigns.map((r) => <tr key={r.channel + r.campaign}><td className="max-w-[22rem] truncate" title={r.campaign}>{r.campaign}</td><td>{CHANNEL_LABEL[r.channel as Channel] ?? r.channel}</td><td className="text-right">{num(r.leads)}</td><td className="text-right">{num(r.won)}</td><td className="text-right">{m(r.wonValue)}</td></tr>)}
            </Table></div></details>}
          <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Each lead counts once, by the date it came in and the channel in its tracking (UTM tags, click IDs, WhatsApp ad, referrer). Ad spend is shown where the channel matches one ad platform. Leads without tracking show as “Website (direct)” or “Added by hand”.</p>
        </>}
      </Card>}

      {(gbp || merchant) && <div className="grid gap-6 xl:grid-cols-2">
        {gbp && <Card title={`Google Business Profile · ${prettyRange(range)}`} actions={<Link href={`/seo/gmb?client=${c.id}`} className="link text-xs">Reviews & replies</Link>}>
          {!gbp.cur.days ? <p className="text-sm text-slate-500">No data for these dates yet. Google publishes it 2–3 days late.</p> : <div className="grid grid-cols-2 gap-4">
            <Stat label="Calls" value={num(gbp.cur.calls)} cur={gbp.cur.calls} prev={gbp.old.calls} />
            <Stat label="Website clicks" value={num(gbp.cur.websiteClicks)} cur={gbp.cur.websiteClicks} prev={gbp.old.websiteClicks} />
            <Stat label="Directions" value={num(gbp.cur.directions)} cur={gbp.cur.directions} prev={gbp.old.directions} />
            <Stat label="Profile views" value={num(gbp.cur.views)} cur={gbp.cur.views} prev={gbp.old.views} hint={`${num(gbp.cur.searchViews)} Search · ${num(gbp.cur.mapsViews)} Maps`} />
          </div>}
          <p className="mt-4 text-sm">{gbp.rating.n ? <>Rating <strong>{(gbp.rating.avg ?? 0).toFixed(1)}★</strong> from {num(gbp.rating.n)} reviews · {gbp.newReviews} new in these dates{gbp.waiting.length ? <> · <Link href={`/seo/gmb?client=${c.id}#gbp-reviews`} className="link">{gbp.waiting.length}{gbp.waiting.length === 10 ? "+" : ""} waiting for a reply</Link></> : " · all replied"}</> : "No reviews yet."}</p>
        </Card>}
        {merchant && <Card title={`Merchant Center · ${prettyRange(range)}`}>
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Shopping clicks" value={num(merchant.cur.clicks)} cur={merchant.cur.clicks} prev={merchant.old.clicks} hint={`${num(merchant.cur.adClicks)} ads · ${num(merchant.cur.freeClicks)} free listings`} />
            <Stat label="Impressions" value={num(merchant.cur.impressions)} cur={merchant.cur.impressions} prev={merchant.old.impressions} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">{Object.entries(merchant.statuses).map(([s, n]) => <Badge key={s} tone={s === "ELIGIBLE" ? "green" : s === "NOT_ELIGIBLE_OR_DISAPPROVED" ? "red" : "amber"}>{STATUS_LABEL[s] ?? s}: {num(n)}</Badge>)}</div>
          {merchant.issues.length > 0 && <div className="mt-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Problems to fix</p>
            <ul className="mt-1 space-y-1 text-sm">{merchant.issues.slice(0, 6).map((i) => <li key={i.code} className="flex justify-between gap-3"><span>{i.severity === "DISAPPROVED" ? "⛔ " : "⚠️ "}{issueLabel(i.code)}</span><span className="text-slate-500">{num(i.products)} product{i.products === 1 ? "" : "s"}</span></li>)}</ul>
            <a href={`https://merchants.google.com/mc/products/diagnostics`} target="_blank" rel="noreferrer" className="link mt-2 inline-block text-xs">Fix in Merchant Center ↗</a></div>}
        </Card>}
      </div>}
    </div>
  );
}
