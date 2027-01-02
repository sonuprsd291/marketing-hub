import { OutArrow } from "./move-arrow";
import Link from "@/components/client-link";
import type { Client, ClientIntegration } from "@/lib/db";
import { linksOf } from "@/lib/client-integrations";
import { crmResults, leadDays } from "@/lib/crm-sync";
import { gbpSummary } from "@/lib/gbp";
import { reviewsBehind, reviewsUnread } from "@/lib/gbp-locations-rules";
import { merchantSummary, STATUS_LABEL, issueLabel } from "@/lib/merchant";
import { linkedinSummary } from "@/lib/linkedin";
import { CHANNEL_LABEL, type Channel } from "@/lib/crm-attribution-math";
import { money, num } from "@/lib/format";
import { daysAgo, prettyDate, prettyRange } from "@/lib/dates";
import { missingLeads, sameDays, unreadDays, type ReadDays } from "@/lib/read-days-rules";
import { known, type Known } from "@/lib/report-data-rules";
import { countCell } from "@/lib/screen-number-rules";
import { Card, Stat, Table, Badge } from "./ui";

type Range = { start: string; end: string };
const rate = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
/** A count with its change: with data 0 is a real 0, and a period without data shows a dash and is compared with nothing. */
const count = (has: Known, now: number, before: number) => ({ ...countCell(has, now, before, num), hasData: has.now });
/** These two count the days that sent data, so a period with days and nothing on them is a real 0. */
const byDays = (s: { cur: { days: number }; old: { days: number } }): Known => ({ now: s.cur.days > 0, before: s.old.days > 0 });

/** The leads nobody read for these dates: what is missing, source by source, and whether any day was read at all. Only then can there be none. */
async function leadGaps(links: ClientIntegration[], range: Range) {
  const days = await leadDays(links), all = links.map((l) => ({ l, read: days.find((d) => d.link === l) ?? null })), gap = all.map(({ read }) => (read ? unreadDays(range, read) : { late: true, none: true }));
  return { unread: gap.every((g) => g.none), check: gap.some((g) => g.late), text: all.flatMap(({ l, read }) => missingLeads(l.provider === "indiamart" ? "IndiaMART" : "The Business Suite", range, read, !!l.lastError) ?? []).join(" ") };
}

/** The same for Merchant Center or LinkedIn. `same`: nearly as many days were read in both periods, so they can be compared. Yesterday is read this morning, so until then only the days before it can be missing. */
function figureGaps(name: string, link: ClientIntegration | undefined, read: ReadDays | null | undefined, range: Range, prev: Range) {
  const last = daysAgo(2), gap = read ? unreadDays(range, read, last) : { late: true, none: true };
  return { unread: gap.none, check: gap.late, same: sameDays(range, prev, read ?? null), text: missingLeads(name, range, read ?? null, !!link?.lastError, last, "figures") };
}
const Missing = ({ clientId, gaps }: { clientId: string; gaps: { text: string | null; check: boolean } }) => <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{gaps.text}{gaps.check && <> <Link href={`/clients/${clientId}/edit#lead-sources`} className="link">Check the connection</Link></>}</p>;

/**
 * Client dashboard: results from Business Suite / IndiaMART (leads → sales by channel), Google Business Profile and Merchant Center.
 * Renders nothing for connections the client doesn't have.
 */
export type ResultPart = "leads" | "gbp" | "merchant" | "linkedin";
export async function LeadResults({ client: c, range, prev, parts = ["leads", "gbp", "merchant", "linkedin"], empty = null }: { client: Client; range: Range; prev: Range; parts?: ResultPart[]; empty?: React.ReactNode }) {
  const links = await linksOf(c.id);
  const want = new Set<string>(parts.flatMap((p) => p === "leads" ? ["dbs_suite", "indiamart"] : p));
  const has = new Set(links.map((l) => l.provider).filter((p) => want.has(p)));
  const crm = has.has("dbs_suite") || has.has("indiamart");
  if (!crm && !has.has("gbp") && !has.has("merchant") && !has.has("linkedin")) return <>{empty}</>;
  const li = links.find((l) => l.provider === "linkedin"), shop = links.find((l) => l.provider === "merchant"), profile = links.find((l) => l.provider === "gbp"), behind = profile && reviewsBehind(profile, range);
  const [leads, gaps, gbp, merchant, linkedin] = await Promise.all([
    crm ? crmResults(c.id, range) : null,
    crm ? leadGaps((["dbs_suite", "indiamart"] as const).flatMap((p) => links.find((l) => l.provider === p) ?? []), range) : null,
    has.has("gbp") ? gbpSummary(c.id, range, prev) : null,
    has.has("merchant") && shop?.config.accountId ? merchantSummary(shop, range, prev) : null,
    has.has("linkedin") && li?.config.orgId ? linkedinSummary(li, range, prev) : null,
  ]);
  const m = (v: number) => money(v, c.currency);
  const missing = gaps?.text && <Missing clientId={c.id} gaps={gaps} />;
  const shopGaps = figureGaps("Merchant Center", shop, merchant?.read, range, prev), liGaps = figureGaps("LinkedIn", li, linkedin?.read, range, prev);
  const sent = merchant && known({ cur: merchant.cur, prev: merchant.old }), shopHas: Known = { now: !!sent?.now, before: !!sent?.before && shopGaps.same };
  const posts = linkedin && byDays(linkedin), liHas: Known = { now: !!posts?.now, before: !!posts?.before && liGaps.same };
  return (
    <div className="mt-6 space-y-6">
      {leads && <Card title={`Leads & sales · ${prettyRange(range)}`} padded={false} actions={<span className="text-xs text-slate-500">{has.has("dbs_suite") ? "From the Business Suite" : "From IndiaMART"}{has.has("dbs_suite") && has.has("indiamart") ? " + IndiaMART" : ""}</span>}>
        {!leads.total.leads ? <div className="space-y-3 p-5 text-sm text-slate-500">{!gaps?.unread && <p>No leads came in {missing ? "on the days that were read" : "during these dates"}.</p>}{missing}</div> : <>
          {missing && <div className="px-5 pt-5">{missing}</div>}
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
          {leads.campaigns.length > 0 && <details className="border-t border-slate-100 px-5 py-3 text-sm"><summary>Campaigns that brought leads · {leads.campaigns.length}</summary>
            <div className="-mx-5 mt-3"><Table head={["Campaign", "Channel", "Leads", "Won", "Won value"]} align={["left", "left", "right", "right", "right"]}>
              {leads.campaigns.map((r) => <tr key={r.channel + r.campaign}><td className="max-w-[22rem] truncate" title={r.campaign}>{r.campaign}</td><td>{CHANNEL_LABEL[r.channel as Channel] ?? r.channel}</td><td className="text-right">{num(r.leads)}</td><td className="text-right">{num(r.won)}</td><td className="text-right">{m(r.wonValue)}</td></tr>)}
            </Table></div></details>}
          <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Each lead counts once, by the date it came in and the channel in its tracking (UTM tags, click IDs, WhatsApp ad, referrer). Ad spend is shown where the channel matches one ad platform. Leads without tracking show as “Website (direct)” or “Added by hand”.</p>
        </>}
      </Card>}

      {(gbp || merchant) && <div className="grid gap-6 xl:grid-cols-2">
        {gbp && <Card title={`Google Business Profile · ${prettyRange(range)}`} actions={<Link href={`/local?client=${c.id}&part=reviews`} className="link text-xs">Reviews & replies</Link>}>
          {!gbp.cur.days ? <p className="text-sm text-slate-500">No data for these dates yet. Google publishes it 2–3 days late.</p> : <div className="grid grid-cols-2 gap-4">
            <Stat label="Calls" {...count(byDays(gbp), gbp.cur.calls, gbp.old.calls)} />
            <Stat label="Website clicks" {...count(byDays(gbp), gbp.cur.websiteClicks, gbp.old.websiteClicks)} />
            <Stat label="Directions" {...count(byDays(gbp), gbp.cur.directions, gbp.old.directions)} />
            <Stat label="Profile views" {...count(byDays(gbp), gbp.cur.views, gbp.old.views)} hint={`${num(gbp.cur.searchViews)} Search · ${num(gbp.cur.mapsViews)} Maps`} />
          </div>}
          <p className="mt-4 text-sm">{gbp.rating.n ? <>Rating <strong>{(gbp.rating.avg ?? 0).toFixed(1)}★</strong> from {num(gbp.rating.n)} reviews{(gbp.newReviews > 0 || !behind) && <> · {gbp.newReviews} new in these dates</>}{behind && <> · last full sync {prettyDate(behind)}</>}{gbp.waiting.length ? <> · <Link href={`/local?client=${c.id}&part=reviews#gbp-reviews`} className="link">{gbp.waiting.length}{gbp.waiting.length === 10 ? "+" : ""} waiting for a reply</Link></> : " · all replied"}</> : `${(profile && reviewsUnread(profile)) ?? (behind ? `No reviews up to ${prettyDate(behind)}, the last full sync` : "No reviews yet")}.`}</p>
        </Card>}
        {merchant && <Card title={`Merchant Center · ${prettyRange(range)}`}>
          {shopGaps.text && <Missing clientId={c.id} gaps={shopGaps} />}
          {!shopGaps.unread && <div className={`grid grid-cols-2 gap-4${shopGaps.text ? " mt-4" : ""}`}>
            <Stat label="Shopping clicks" {...count(shopHas, merchant.cur.clicks, merchant.old.clicks)} hint={`${num(merchant.cur.adClicks)} ads · ${num(merchant.cur.freeClicks)} free listings`} />
            <Stat label="Impressions" {...count(shopHas, merchant.cur.impressions, merchant.old.impressions)} />
          </div>}
          <div className="mt-4 flex flex-wrap gap-2 text-xs">{Object.entries(merchant.statuses).map(([s, n]) => <Badge key={s} tone={s === "ELIGIBLE" ? "green" : s === "NOT_ELIGIBLE_OR_DISAPPROVED" ? "red" : "amber"}>{STATUS_LABEL[s] ?? s}: {num(n)}</Badge>)}</div>
          {merchant.issues.length > 0 && <div className="mt-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Problems to fix</p>
            <ul className="mt-1 space-y-1 text-sm">{merchant.issues.slice(0, 6).map((i) => <li key={i.code} className="flex justify-between gap-3"><span>{i.severity === "DISAPPROVED" ? "⛔ " : "⚠️ "}{issueLabel(i.code)}</span><span className="text-slate-500">{num(i.products)} product{i.products === 1 ? "" : "s"}</span></li>)}</ul>
            <a href={`https://merchants.google.com/mc/products/diagnostics`} target="_blank" rel="noreferrer" className="link mt-2 inline-block text-xs">Fix in Merchant Center <OutArrow /></a></div>}
        </Card>}
      </div>}

      {linkedin && li && <Card title={`LinkedIn · ${li.config.name} · ${prettyRange(range)}`} actions={li.config.followers ? <span className="text-xs text-slate-500">{num(Number(li.config.followers))} followers</span> : undefined}>
        {liGaps.text && <Missing clientId={c.id} gaps={liGaps} />}
        {!linkedin.cur.days ? !liGaps.text && <p className="text-sm text-slate-500">No LinkedIn data for these dates yet.</p> : <div className={`grid grid-cols-2 gap-4 lg:grid-cols-4${liGaps.text ? " mt-4" : ""}`}>
          <Stat label="Impressions" {...count(liHas, linkedin.cur.impressions, linkedin.old.impressions)} />
          <Stat label="Clicks" {...count(liHas, linkedin.cur.clicks, linkedin.old.clicks)} />
          <Stat label="Reactions & comments" {...count(liHas, linkedin.cur.likes + linkedin.cur.comments, linkedin.old.likes + linkedin.old.comments)} hint={`${num(linkedin.cur.shares)} reposts`} />
          <Stat label="Engagement rate" value={linkedin.engagementRate === null ? "—" : `${(linkedin.engagementRate * 100).toFixed(1)}%`} cur={linkedin.engagementRate ?? undefined} prev={(liHas.before ? linkedin.prevEngagementRate : null) ?? undefined} hint="Clicks, reactions, comments, reposts ÷ impressions" />
        </div>}
      </Card>}
    </div>
  );
}
