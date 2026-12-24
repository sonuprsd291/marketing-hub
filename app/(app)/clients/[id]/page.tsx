import {Can} from "@/components/permissions";
import { servicesOf } from "@/lib/client-services";
import { campaignsForRange, seoForRange } from "@/lib/range-details";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange, rangeQuery, timestampBounds } from "@/lib/date-range";
import { isEcommerce } from "@/lib/client-reporting";
import { placeLabel, placeReports, placeTone } from "@/lib/report-queue-rules";
import { EcommerceDashboard } from "@/components/ecommerce-dashboard";
import Link from "@/components/client-link";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { scanLog } from "@/lib/scan-log";
import { scanText } from "@/lib/scan-rules";
import { db, alerts, reports, socialPosts, seoIssues, seoChanges } from "@/lib/db";
import { getClientOr404, type SP } from "@/lib/queries";
import { clientGroupOf } from "@/lib/client-group-query";
import { prettyRange } from "@/lib/dates";
import { totalsFor, derived, dailySeries, toChart } from "@/lib/metrics";
import { money, num, pct } from "@/lib/format";
import { Card, Stat, Badge, statusTone, Table, Empty, Flash } from "@/components/ui";
import { TrendChart } from "@/components/charts";
import { CampaignTable } from "@/components/campaign-table";
import { ClientHeader } from "@/components/client-header";
import { MonthCycleCard } from "@/components/month-cycle-card";
import { SetupNotice } from "@/components/setup-notice";
import { LeadResults } from "@/components/lead-results";
import { AiLessonsCard } from "@/components/ai-lessons-card";
import { missingProfile, profileProgress } from "@/lib/business-profile";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);

const nowMs = () => Date.now();
export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const c = await getClientOr404((await params).id);
  const sp = await searchParams;
  const here = `/clients/${c.id}?${rangeQuery(sp)}`;
  if (isEcommerce(c)) return <><EcommerceDashboard client={c} sp={sp} workspace cycle={<MonthCycleCard client={c} here={here} />} /><div className="mt-6 max-w-2xl"><AiLessonsCard clientId={c.id} /></div></>;
  const { current, previous } = selectedRange(sp);
  const chart = current;

  const count = (q: Promise<{ n: number }[]>) => q.then((r) => r[0]?.n ?? 0).catch(() => 0);
  const monthAgo = daysAgo(30);
  const [ads, adsPrev, seo, seoPrev, ga, gaPrev, adsSeries, seoSeries, campaignDetail, seoDetail, openAlerts, recentReports, upcoming, gaSeries, toApprove, openIssues, highIssues, verified] =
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
      // Reports of a multi-business client live on its lead business, so look across the whole client.
      clientGroupOf(c).then((g) => db.select().from(reports).where(inArray(reports.clientId, g.businesses.map((b) => b.id))).orderBy(desc(reports.createdAt)).limit(5)),
      db.select().from(socialPosts).where(and(eq(socialPosts.clientId, c.id), gte(socialPosts.createdAt, timestampBounds(current).start), lt(socialPosts.createdAt,timestampBounds(current).end))).orderBy(desc(socialPosts.createdAt)).limit(5),
      dailySeries(c.id, ["ga4"], chart),
      count(db.select({ n: sql<number>`count(*)::int` }).from(seoChanges).where(and(eq(seoChanges.clientId, c.id), inArray(seoChanges.status, ["draft", "failed"])))),
      count(db.select({ n: sql<number>`count(*)::int` }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.status, "open")))),
      count(db.select({ n: sql<number>`count(*)::int` }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.status, "open"), eq(seoIssues.severity, "high")))),
      count(db.select({ n: sql<number>`count(*)::int` }).from(seoChanges).where(and(eq(seoChanges.clientId, c.id), eq(seoChanges.status, "verified"), gte(seoChanges.verifiedAt, monthAgo)))),
    ]);

  const scan = scanText(await scanLog(c.id), new Date(nowMs()));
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
      <ClientHeader client={c} range={current} here={here} />
      <SetupNotice client={c} />
      <MonthCycleCard client={c} here={here} />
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

      {(() => {
        // With no paid media, the SEO and website numbers get the room instead of leaving gaps.
        const tiles = [
          offerAds && <Stat key="spend" label="Ad spend" value={m(ads.spend)} cur={ads.spend} prev={adsPrev.spend} />,
          offerAds && <Stat key="leads" label="Leads / conv." value={num(ads.leads, 1)} cur={ads.leads} prev={adsPrev.leads} />,
          offerAds && <Stat key="cpl" label="Cost per lead" value={ads.leads ? m(derived(ads).cpl) : "—"} cur={derived(ads).cpl} prev={derived(adsPrev).cpl} invert />,
          offerSeo && <Stat key="clicks" label="Organic clicks" value={num(seo.clicks)} cur={seo.clicks} prev={seoPrev.clicks} hint={offerAds ? `pos ${derived(seo).position.toFixed(1)} · ~3 days behind` : "Final data, ~3 days behind"} />,
          offerSeo && !offerAds && <Stat key="impr" label="Impressions" value={num(seo.impressions)} cur={seo.impressions} prev={seoPrev.impressions} hint="Times you appeared in Google" />,
          offerSeo && !offerAds && <Stat key="pos" label="Average position" value={seo.impressions ? derived(seo).position.toFixed(1) : "—"} cur={derived(seo).position} prev={derived(seoPrev).position} invert places hint="Lower is better" />,
          offerSeo && !offerAds && <Stat key="ctr" label="Search CTR" value={seo.impressions ? pct(derived(seo).ctr) : "—"} cur={derived(seo).ctr} prev={derived(seoPrev).ctr} hint="Clicks ÷ impressions" />,
          <Stat key="sessions" label="Sessions" value={num(ga.sessions)} cur={ga.sessions} prev={gaPrev.sessions} hint={offerAds ? `${num(ga.conversions, 1)} key events` : `${num(ga.users)} users`} />,
          !offerAds && <Stat key="events" label="Key events" value={num(ga.conversions, 1)} cur={ga.conversions} prev={gaPrev.conversions} hint={ga.sessions ? `${pct(derived(ga).convRate)} of sessions` : "Set up key events in GA4"} />,
        ].filter(Boolean);
        const cols = ["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4", "lg:grid-cols-5", "lg:grid-cols-3 2xl:grid-cols-6"][Math.min(tiles.length, 6)];
        return <div className={`grid grid-cols-2 gap-4 ${cols}`}>{tiles}</div>;
      })()}

      <LeadResults client={c} range={current} prev={previous} />

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {hasAds && (
          <Card title={`Paid media · ${prettyRange(current)}`}>
            <TrendChart
              data={toChart(adsSeries, chart, { spend: (t) => t.spend, leads: (t) => t.leads })}
              series={[
                { key: "spend", label: "Spend", color: "#2563EB", type: "bar" },
                { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
              ]}
            />
          </Card>
        )}
        {offerSeo && c.gscSiteUrl && (
          <Card className={!hasAds && !c.ga4PropertyId ? "xl:col-span-2" : undefined} title={`Organic search · ${prettyRange(current)}`} actions={<Link href={`/seo/performance?client=${c.id}`} className="link text-xs">Search performance</Link>}>
            <TrendChart
              data={toChart(seoSeries, chart, { clicks: (t) => t.clicks, impressions: (t) => t.impressions })}
              series={[
                { key: "clicks", label: "Clicks", color: "#0ea5e9" },
                { key: "impressions", label: "Impressions", color: "#cbd5e1", axis: "right" },
              ]}
            />
          </Card>
        )}
        {!hasAds && c.ga4PropertyId && (
          <Card className={offerSeo && c.gscSiteUrl ? undefined : "xl:col-span-2"} title={`Website traffic · ${prettyRange(current)}`}>
            <TrendChart
              data={toChart(gaSeries, chart, { sessions: (t) => t.sessions, events: (t) => t.conversions })}
              series={[
                { key: "sessions", label: "Sessions", color: "#16a34a", type: "bar" },
                { key: "events", label: "Key events", color: "#f59e0b", axis: "right" },
              ]}
            />
          </Card>
        )}
      </div>

      {hasAds && (
        <Card title="Campaigns · selected dates" className="mt-6" padded={false} actions={<Link href={`/ads?client=${c.id}`} className="link text-xs">Ads details</Link>}>
          {campaignDetail.errors.length > 0 && <p className="px-5 py-3 text-xs text-amber-700">{campaignNotice(campaignDetail.errors)} <Link href={`/clients/${c.id}/edit#channels`} className="font-semibold underline">Check connections</Link></p>}
          {campaigns.length ? <CampaignTable rows={campaigns} currency={c.currency} /> : !campaignDetail.errors.length && <p className="p-5 text-sm text-gray-500">No campaign data yet — run a sync.</p>}
        </Card>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {c.gscSiteUrl && (
          <Card
            title="Top search terms · selected dates"
            padded={false}
            actions={<Link href={`/seo/opportunities?client=${c.id}`} className="link text-xs">Search ideas</Link>}
          >
            {seoDetail?.error&&<p className="px-5 py-3 text-xs text-amber-700">Search terms for these dates are unavailable right now. <Link href={`/clients/${c.id}/edit#channels`} className="font-semibold underline">Check connections</Link></p>}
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
            ) : !seoDetail?.error && (
              <p className="p-5 text-sm text-gray-500">No keyword data yet — run a sync.</p>
            )}
          </Card>
        )}
        {offerSeo && (
          <Card title="SEO work" actions={<Link href={`/seo?client=${c.id}`} className="link text-xs">Search overview</Link>}>
            <div className="grid grid-cols-3 gap-3">
              <Link href={`/inbox?tab=website&client=${c.id}`} className="rounded-xl bg-amber-50 p-3 hover:bg-amber-100"><p className="text-2xl font-semibold tabular-nums text-amber-900">{toApprove}</p><p className="mt-1 text-xs text-amber-800">changes to approve</p></Link>
              <Link href={`/seo/technical?client=${c.id}`} className="rounded-xl bg-slate-50 p-3 hover:bg-slate-100">{scan.scanned || openIssues ? <><p className="text-2xl font-semibold tabular-nums text-slate-900">{openIssues}</p><p className="mt-1 text-xs text-slate-600">open technical issues{highIssues ? ` · ${highIssues} high` : ""}</p></> : <><p className="text-lg font-semibold text-slate-900">Not scanned</p><p className="mt-1 text-xs text-slate-600">technical issues unknown</p></>}</Link>
              <Link href={`/seo/changes?client=${c.id}&status=all`} className="rounded-xl bg-emerald-50 p-3 hover:bg-emerald-100"><p className="text-2xl font-semibold tabular-nums text-emerald-900">{verified}</p><p className="mt-1 text-xs text-emerald-800">fixes live in 30 days</p></Link>
            </div>
            <p className="mt-3 text-xs text-gray-500">{toApprove ? "Approve the waiting changes to send them to the website." : openIssues ? "Send the open issues to approvals from Technical to fix them." : scan.scanned ? "Nothing waiting." : "The website has not been scanned yet, so problems are unknown."} {scan.scanned && `${scan.text}. The Hub scans it every week.`}</p>
          </Card>
        )}
        <Card title="Open alerts" actions={<Link href={`/dashboard?client=${c.id}&tab=alerts`} className="link text-xs">All alerts</Link>}>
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
              {recentReports.map((r) => { const place = placeReports(recentReports.map((x) => ({ ...x, client: c.id }))).get(r.id)!; return (
                <li key={r.id} className="flex items-center justify-between">
                  <Link href={`/reports/${r.id}`} className="hover:text-indigo-600">
                    {r.type === "weekly" ? "Weekly" : "Monthly"} · {prettyRange({ start: r.periodStart, end: r.periodEnd })}
                  </Link>
                  <Badge tone={placeTone(place, r.status)}>{placeLabel(place, r.status)}</Badge>
                </li>
              ); })}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">No reports yet.</p>
          )}
        </Card>
        <AiLessonsCard clientId={c.id} />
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

/** One line instead of one warning per business and platform: "Google Ads and Meta Ads campaign details are unavailable for these dates." */
function campaignNotice(errors: string[]) {
  const platforms = [...new Set(errors.map((e) => (e.startsWith("Meta") ? "Meta Ads" : e.startsWith("Google") ? "Google Ads" : "")).filter(Boolean))].sort();
  return platforms.length ? `${platforms.join(" and ")} campaign details are unavailable for these dates.` : errors[0];
}
