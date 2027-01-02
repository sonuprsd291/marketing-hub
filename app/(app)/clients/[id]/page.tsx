import {Can} from "@/components/permissions";
import { adsLinked, servicesOf } from "@/lib/client-services";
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
import { prettyDate, prettyRange } from "@/lib/dates";
import { totalsFor, sentFor, derived, dailySeries, toChart } from "@/lib/metrics";
import { num, pct } from "@/lib/format";
import { known } from "@/lib/report-data-rules";
import { adCells, countCell, emptyNote, googleCells } from "@/lib/screen-number-rules";
import { searchTotals } from "@/lib/search-dates";
import { ctrText, positionText } from "@/lib/seo-number-rules";
import { Fold, Card, Numbers, Badge, statusTone, Table, Empty, Flash } from "@/components/ui";
import { TrendChart } from "@/components/charts";
import { CampaignTable } from "@/components/campaign-table";
import { ClientHeader } from "@/components/client-header";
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
  if (isEcommerce(c)) return <><EcommerceDashboard client={c} sp={sp} workspace /><div className="mt-2.5"><Fold title="What the AI has learned" hint="Rules from your approvals and edits"><AiLessonsCard clientId={c.id} bare /></Fold></div></>;
  const { current, previous } = selectedRange(sp);
  const chart = current;

  const count = (q: Promise<{ n: number }[]>) => q.then((r) => r[0]?.n ?? 0).catch(() => 0);
  const monthAgo = daysAgo(30);
  const [ads, seo, ga, gaPrev, adsSeries, seoSeries, campaignDetail, seoDetail, openAlerts, recentReports, upcoming, gaSeries, toApprove, openIssues, highIssues, verified] =
    await Promise.all([
      sentFor(c, ["meta", "google_ads"], current, previous),
      searchTotals([c.id], current, previous),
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
  const sv = servicesOf(c), offerSeo = sv.includes("seo"), offerAds = sv.includes("google_ads") || sv.includes("meta_ads"), offerSocial = sv.includes("social");
  const hasAds = adsLinked(c);
  const nothingConnected = !(offerSeo && c.gscSiteUrl) && !c.ga4PropertyId && !hasAds;

  const profileGaps = missingProfile(c.businessProfile), profileDone = profileProgress(c.businessProfile);

  return (
    <>
      {profileGaps.length > 0 && (
        <Can permission="manage_clients">
          <div role="note" className="mb-4 text-sm text-slate-600">
            AI drafts stay generic until the business profile is filled in ({profileDone.done} of {profileDone.total} done).{" "}
            <Link href={`/clients/${c.id}/edit`} className="link">Complete the profile</Link>
          </div>
        </Can>
      )}
      <ClientHeader client={c} range={current} here={here} />
      <SetupNotice client={c} />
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
        const paid = adCells(ads.cur, ads.prev, false, c.currency, ads.each, hasAds), search = googleCells(seo.get(c.id), current), site = known({ cur: ga, prev: gaPrev }), until = search.until && `to ${prettyDate(search.until)}`;
        // Why a tile shows a dash, in place of its usual hint.
        const noSearch = emptyNote(search.has.now, !!c.gscSiteUrl), noSite = emptyNote(site.now, !!c.ga4PropertyId);
        // With no paid media, the SEO and website numbers get the room instead of leaving gaps.
        const tiles = [
          offerAds && { label: "Ad spend", ...paid.spend },
          offerAds && { label: "Leads / conv.", ...paid.results },
          offerAds && { label: "Cost per lead", ...paid.cost, invert: true },
          offerSeo && { label: "Clicks from Google", ...search.clicks, hint: noSearch ?? ([offerAds && search.positionNote, until].filter(Boolean).join(" · ") || undefined) },
          offerSeo && !offerAds && { label: "Times shown in Google", ...search.impressions, hint: noSearch ?? until ?? undefined },
          offerSeo && !offerAds && { label: "Average position", ...search.position, invert: true, places: true, hint: noSearch ?? "Lower is better" },
          offerSeo && !offerAds && { label: "Click rate", ...search.ctr, hint: noSearch ?? "Clicks ÷ times shown" },
          { label: "Sessions", ...countCell(site, ga.sessions, gaPrev.sessions, num), hint: noSite ?? (offerAds ? `${num(ga.conversions, 1)} key events` : `${num(ga.users)} users`) },
          !offerAds && { label: "Key events", ...countCell(site, ga.conversions, gaPrev.conversions, (v) => num(v, 1)), hint: noSite ?? (ga.sessions > 0 && `${pct(derived(ga).convRate)} of sessions`) },
        ];
        return <Numbers cells={tiles} />;
      })()}

      <LeadResults client={c} range={current} prev={previous} />

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {hasAds && (
          <Card title={`Paid media · ${prettyRange(current)}`}>
            <TrendChart
              data={toChart(adsSeries, chart, { spend: (t) => t.spend, leads: (t) => t.leads })}
              series={[
                { key: "spend", label: "Spend", color: "#1746ff", type: "bar" },
                { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
              ]}
            />
          </Card>
        )}
        {offerSeo && c.gscSiteUrl && (
          <Card className={!hasAds && !c.ga4PropertyId ? "xl:col-span-2" : undefined} title={`Organic search · ${prettyRange(current)}`} actions={<Link href={`/seo/performance?client=${c.id}`} className="link text-xs">Clicks from Google</Link>}>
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


      <div className="mt-6 grid gap-6 xl:grid-cols-2">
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
        <Card title="Open alerts" actions={openAlerts.length > 0 && <Link href={`/dashboard?client=${c.id}&tab=alerts`} className="link text-xs">See all</Link>}>
          {openAlerts.length ? (
            <ul className="space-y-2.5 text-sm">
              {openAlerts.slice(0, 2).map((a) => (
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
      </div>
      <div className="fold-list">
      {hasAds && (
        <Fold title="Campaigns" hint={campaigns.length ? `${campaigns.length} in these dates` : campaignDetail.errors.length ? "Unavailable right now" : "None to show for these dates"} padded={false}>
          {campaignDetail.errors.length > 0 && <p className="px-5 py-3 text-xs text-amber-700">{campaignNotice(campaignDetail.errors)} <Link href={`/clients/${c.id}/edit#channels`} className="font-semibold underline">Check connections</Link></p>}
          {campaigns.length ? <CampaignTable rows={campaigns} currency={c.currency} /> : !campaignDetail.errors.length && <p className="p-5 text-sm text-gray-500">No campaigns to show for these dates.</p>}
        </Fold>
      )}
        {c.gscSiteUrl && (
          <Fold title="Top search terms" hint={keywords[0] ? `Most clicks: ${keywords[0].query}` : seoDetail?.error ? "Unavailable right now" : "None listed"} padded={false}>
            {seoDetail?.error&&<p className="px-5 py-3 text-xs text-amber-700">Search terms for these dates are unavailable right now. <Link href={`/clients/${c.id}/edit#channels`} className="font-semibold underline">Check connections</Link></p>}
            {keywords.length ? (
              <Table head={["Query", "Clicks", "Impr.", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
                {keywords.map((k) => (
                  <tr key={k.id}>
                    <td className="max-w-xs truncate">{k.query}</td>
                    <td className="text-right tabular-nums">{num(k.clicks)}</td>
                    <td className="text-right tabular-nums">{num(k.impressions)}</td>
                    <td className="text-right tabular-nums">{ctrText(k.ctr, k.impressions, 2)}</td>
                    <td className="text-right tabular-nums">{positionText(k.position, k.impressions)}</td>
                  </tr>
                ))}
              </Table>
            ) : !seoDetail?.error && (
              <p className="p-5 text-sm text-gray-500">Google lists no searches for {prettyRange(current)}.</p>
            )}
          </Fold>
        )}
        <Fold title="Recent reports" hint={recentReports[0] ? `Latest: ${prettyRange({ start: recentReports[0].periodStart, end: recentReports[0].periodEnd })}` : "None yet"}>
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
        </Fold>
        <Fold title="What the AI has learned" hint="Rules from your approvals and edits"><AiLessonsCard clientId={c.id} bare /></Fold>
        {offerSocial && <Fold title="Social posts" hint={upcoming.length ? `${upcoming.length} in these dates` : "None in these dates"}>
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
        </Fold>}
      </div>
    </>
  );
}

/** One line instead of one warning per business and platform: "Google Ads and Meta Ads campaign details are unavailable for these dates." */
function campaignNotice(errors: string[]) {
  const platforms = [...new Set(errors.map((e) => (e.startsWith("Meta") ? "Meta Ads" : e.startsWith("Google") ? "Google Ads" : "")).filter(Boolean))].sort();
  return platforms.length ? `${platforms.join(" and ")} campaign details are unavailable for these dates.` : errors[0];
}
