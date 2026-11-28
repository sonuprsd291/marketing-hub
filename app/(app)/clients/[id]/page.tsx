import {Can} from "@/components/permissions";
import { servicesOf } from "@/lib/client-services";
import { campaignsForRange, seoForRange } from "@/lib/range-details";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange, rangeQuery, timestampBounds } from "@/lib/date-range";
import { isEcommerce } from "@/lib/client-reporting";
import { EcommerceDashboard } from "@/components/ecommerce-dashboard";
import Link from "@/components/client-link";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db, alerts, reports, socialPosts } from "@/lib/db";
import { getClientOr404, type SP } from "@/lib/queries";
import { prettyDate, prettyRange } from "@/lib/dates";
import { totalsFor, derived, dailySeries, toChart } from "@/lib/metrics";
import { money, num, pct } from "@/lib/format";
import { PageHeader, Card, Stat, Badge, statusTone, Table, Empty, Flash } from "@/components/ui";
import { TrendChart } from "@/components/charts";
import { SubmitButton } from "@/components/client-widgets";
import { CampaignTable } from "@/components/campaign-table";
import { syncClientNow, createReport, generateIdeas } from "../../actions";
import { websiteTypeLabel } from "@/lib/website-type";
import { missingProfile, profileProgress } from "@/lib/business-profile";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const c = await getClientOr404((await params).id);
  const sp = await searchParams;
  if (isEcommerce(c)) return <EcommerceDashboard client={c} sp={sp} />;
  const { current, previous } = selectedRange(sp);
  const chart = current;
  const here = `/clients/${c.id}?${rangeQuery(sp)}`;

  const [ads, adsPrev, seo, seoPrev, ga, gaPrev, adsSeries, seoSeries, campaignDetail, seoDetail, openAlerts, recentReports, upcoming] =
    await Promise.all([
      totalsFor(c.id, ["meta", "google_ads"], current),
      totalsFor(c.id, ["meta", "google_ads"], previous),
      totalsFor(c.id, "gsc", current),
      totalsFor(c.id, "gsc", previous),
      totalsFor(c.id, "ga4", current),
      totalsFor(c.id, "ga4", previous),
      dailySeries(c.id, ["meta", "google_ads"], chart),
      dailySeries(c.id, ["gsc"], chart),
      campaignsForRange(c,current),
      seoForRange(c,current,previous),
      db.select().from(alerts).where(and(eq(alerts.clientId, c.id), eq(alerts.resolved, false))).orderBy(desc(alerts.createdAt)).limit(5),
      db.select().from(reports).where(eq(reports.clientId, c.id)).orderBy(desc(reports.createdAt)).limit(5),
      db.select().from(socialPosts).where(and(eq(socialPosts.clientId, c.id), gte(socialPosts.createdAt, timestampBounds(current).start), lt(socialPosts.createdAt,timestampBounds(current).end))).orderBy(desc(socialPosts.createdAt)).limit(5),
    ]);

  const campaigns=campaignDetail.rows, keywords=seoDetail?.data?.keywords.slice().sort((a,b)=>b.clicks-a.clicks).slice(0,10)??[];
  const m = (v: number) => money(v, c.currency);
  const sv = servicesOf(c), offerSeo = sv.includes("seo"), offerAds = sv.includes("google_ads") || sv.includes("meta_ads"), offerSocial = sv.includes("social");
  const hasAds = offerAds && Boolean((sv.includes("meta_ads") && c.metaAdAccountId) || (sv.includes("google_ads") && c.googleAdsCustomerId));
  const nothingConnected = !(offerSeo && c.gscSiteUrl) && !c.ga4PropertyId && !hasAds;

  const profileGaps = missingProfile(c.businessProfile), profileDone = profileProgress(c.businessProfile);

  return (
    <>
      {profileGaps.length > 0 && (
        <Can permission="manage_clients">
          <div role="note" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <strong>AI marketing profile is {profileDone.done} of {profileDone.total} complete.</strong> Articles, posts, ads and rewrites for this client will be generic until you add: {profileGaps.map((f) => f.label.toLowerCase()).join(", ")}.{" "}
            <Link href={`/clients/${c.id}/edit`} className="link">Complete the profile</Link>
          </div>
        </Can>
      )}
      <PageHeader
        title={c.name}
        description={
          <>
            {c.website && <a href={c.website} target="_blank" className="link">{c.website.replace(/^https?:\/\//, "")}</a>}
            {c.website && " · "}{websiteTypeLabel(c.websiteType) && <>{websiteTypeLabel(c.websiteType)} site · </>}Last synced {prettyDate(c.lastSyncedAt)} · {prettyRange(current)}
          </>
        }
        actions={
          <>
            <form action={syncClientNow}>
              <input type="hidden" name="clientId" value={c.id} />
              <input type="hidden" name="returnTo" value={here} />
              <SubmitButton className="btn-primary" pendingText="Syncing…">↻ Sync now</SubmitButton>
            </form>
            <form action={createReport}>
              <input type="hidden" name="clientId" value={c.id} />
              <input type="hidden" name="type" value="weekly" />
              <input type="hidden" name="returnTo" value={here} />
              <SubmitButton pendingText="Building…">Weekly report</SubmitButton>
            </form>
            <form action={createReport}>
              <input type="hidden" name="clientId" value={c.id} />
              <input type="hidden" name="type" value="monthly" />
              <input type="hidden" name="returnTo" value={here} />
              <SubmitButton pendingText="Building…">Monthly report</SubmitButton>
            </form>
            <Can permission="manage_clients"><Link href={`/clients/${c.id}/edit`} className="btn">Edit</Link></Can>
          </>
        }
      />
      <DateToolbar/>
      <DataCoverage clientIds={[c.id]} range={current}/>
      <Flash sp={sp} />

      {nothingConnected && (
        <Card className="mb-6">
          <Empty title="No channels connected">
            <Link href={`/clients/${c.id}/edit`} className="link">Add Search Console, GA4, Meta or Google Ads IDs</Link> to start pulling data.
          </Empty>
        </Card>
      )}

      <div className={`grid grid-cols-2 gap-4 ${["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4", "lg:grid-cols-5"][1 + (offerAds ? 3 : 0) + (offerSeo ? 1 : 0)]}`}>
        {offerAds && <Stat label="Ad spend (7d)" value={m(ads.spend)} cur={ads.spend} prev={adsPrev.spend} />}
        {offerAds && <Stat label="Leads / conv." value={num(ads.leads, 1)} cur={ads.leads} prev={adsPrev.leads} />}
        {offerAds && <Stat label="Cost per lead" value={ads.leads ? m(derived(ads).cpl) : "—"} cur={derived(ads).cpl} prev={derived(adsPrev).cpl} invert />}
        {offerSeo && <Stat label="Organic clicks" value={num(seo.clicks)} cur={seo.clicks} prev={seoPrev.clicks} hint={`pos ${derived(seo).position.toFixed(1)} · final data, ~3 days behind`} />}
        <Stat label="Sessions" value={num(ga.sessions)} cur={ga.sessions} prev={gaPrev.sessions} hint={`${num(ga.conversions, 1)} key events`} />
      </div>

      {seoDetail?.error&&<p className="mt-6 text-xs text-amber-700">{seoDetail.error}</p>}
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {hasAds && (
          <Card title={`Paid media · ${prettyRange(current)}`}>
            <TrendChart
              data={toChart(adsSeries, chart, { spend: (t) => t.spend, leads: (t) => t.leads })}
              series={[
                { key: "spend", label: "Spend", color: "#1746FF", type: "bar" },
                { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
              ]}
            />
          </Card>
        )}
        {offerSeo && c.gscSiteUrl && (
          <Card title={`Organic search · ${prettyRange(current)}`} actions={<Link href={`/seo?client=${c.id}`} className="link text-xs">SEO details</Link>}>
            <TrendChart
              data={toChart(seoSeries, chart, { clicks: (t) => t.clicks, impressions: (t) => t.impressions })}
              series={[
                { key: "clicks", label: "Clicks", color: "#0ea5e9" },
                { key: "impressions", label: "Impressions", color: "#cbd5e1", axis: "right" },
              ]}
            />
          </Card>
        )}
      </div>

      {hasAds && (
        <Card title="Campaigns · selected dates" className="mt-6" padded={false} actions={<Link href={`/ads?client=${c.id}`} className="link text-xs">Paid ads details</Link>}>
          {campaignDetail.errors.map(error=><p key={error} className="p-4 text-xs text-amber-700">{error}</p>)}
          {campaignDetail.errors.map(error=><p key={error} className="px-5 py-3 text-xs text-amber-700">{error}</p>)}
          {campaigns.length ? <CampaignTable rows={campaigns} currency={c.currency} /> : <p className="p-5 text-sm text-gray-500">No campaign data yet — run a sync.</p>}
        </Card>
      )}

      {seoDetail?.error&&<p className="mt-6 text-xs text-amber-700">{seoDetail.error}</p>}
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {c.gscSiteUrl && (
          <Card
            title="Top search terms · selected dates"
            padded={false}
            actions={
              <form action={generateIdeas}>
                <input type="hidden" name="clientId" value={c.id} />
                <input type="hidden" name="returnTo" value={here} />
                <SubmitButton className="btn btn-sm" pendingText="Thinking…">✨ Generate SEO tasks</SubmitButton>
              </form>
            }
          >
            {seoDetail?.error&&<p className="p-4 text-xs text-amber-700">{seoDetail.error}</p>}
            {keywords.length ? (
              <Table head={["Query", "Clicks", "Impr.", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
                {keywords.map((k) => (
                  <tr key={k.id}>
                    <td className="max-w-xs truncate">{k.query}</td>
                    <td className="text-right tabular-nums">{num(k.clicks)}</td>
                    <td className="text-right tabular-nums">{num(k.impressions)}</td>
                    <td className="text-right tabular-nums">{pct(k.ctr)}</td>
                    <td className="text-right tabular-nums">{k.position.toFixed(1)}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="p-5 text-sm text-gray-500">No keyword data yet — run a sync.</p>
            )}
          </Card>
        )}
        <Card title="Open alerts" actions={<Link href="/alerts" className="link text-xs">All alerts</Link>}>
          {openAlerts.length ? (
            <ul className="space-y-2.5 text-sm">
              {openAlerts.map((a) => (
                <li key={a.id} className="flex gap-2">
                  <Badge tone={statusTone(a.severity)}>{a.severity}</Badge>
                  <span>{a.message}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">No open alerts.</p>
          )}
        </Card>
        <Card title="Recent reports" actions={<Link href="/reports" className="link text-xs">All reports</Link>}>
          {recentReports.length ? (
            <ul className="space-y-2 text-sm">
              {recentReports.map((r) => (
                <li key={r.id} className="flex items-center justify-between">
                  <Link href={`/reports/${r.id}`} className="hover:text-indigo-600">
                    {r.type === "weekly" ? "Weekly" : "Monthly"} · {prettyRange({ start: r.periodStart, end: r.periodEnd })}
                  </Link>
                  <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">No reports yet.</p>
          )}
        </Card>
        {offerSocial && <Card title="Social posts · selected dates" actions={<Link href={`/social?client=${c.id}`} className="link text-xs">Planner</Link>}>
          {upcoming.length ? (
            <ul className="space-y-2 text-sm">
              {upcoming.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3">
                  <span className="truncate text-gray-700">{p.content.split("\n")[0]}</span>
                  <Badge tone={statusTone(p.status)}>{p.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">No posts yet.</p>
          )}
        </Card>}
      </div>
    </>
  );
}
