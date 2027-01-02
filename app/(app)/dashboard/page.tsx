import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import { EcommerceDashboard } from "@/components/ecommerce-dashboard";
import { SetupNotice } from "@/components/setup-notice";
import { isEcommerce, reportingFor, type ReportingConfig } from "@/lib/client-reporting";
import { getSetting, getIntegration } from "@/lib/settings";
import Link from "@/components/client-link";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyDate, prettyRange } from "@/lib/dates";
import { requireUser } from "@/lib/auth";
import { TodayPanel, todayShow, type TodayTab } from "@/components/today-panel";
import { HomeResults } from "@/components/home-results";
import { sentByClient, dailySeries, toChart, type Totals } from "@/lib/metrics";
import { cn, money, num } from "@/lib/format";
import { clientCells, emptyNote, type SourceCells } from "@/lib/screen-number-rules";
import { offers, offersAds } from "@/lib/client-services";
import type { Client } from "@/lib/db";
import { Card, Stat, Table, Empty, Delta, Flash } from "@/components/ui";
import { TrendChart } from "@/components/charts";
import { groupByClient } from "@/lib/client-groups";
import { AlertsHistory } from "@/components/alerts-history";
import { one } from "@/lib/queries";

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [all, baseline, google, user] = await Promise.all([activeClients(), getSetting("trial_search_baseline"), getIntegration("google"), requireUser()]);
  const selected = await selectedClientId(sp);
  const chosen = await findClient(selected);
  const tab: TodayTab = one(sp.tab) === "alerts" ? "alerts" : one(sp.tab) === "numbers" ? "numbers" : "now", show0 = todayShow(one(sp.show));
  const panel = <TodayPanel client={chosen ?? null} ids={chosen ? [chosen.id] : null} userId={user.userId} tab={tab} show={show0} />;
  if (tab === "alerts") return <>{panel}<Flash sp={sp} /><AlertsHistory sp={sp} client={chosen ?? null} /></>;
  // Home shows a handful of numbers; the charts, dates and the table by client are on the Results tab.
  if (tab === "now" && (chosen || all.length)) return <>{panel}<Flash sp={sp} />{!show0 && <HomeResults clients={chosen ? [chosen] : all} one={chosen ?? null} />}</>;
  if (chosen && isEcommerce(chosen)) return <>{panel}<EcommerceDashboard client={chosen} sp={sp} /></>;
  const show = (section: ReportingConfig["sections"][number]) => !chosen || reportingFor(chosen).sections.includes(section);
  const scoped = chosen ? [chosen] : [];
  const list = selected ? scoped : all;
  const ids = list.map((c) => c.id);
  const { current, previous } = selectedRange(sp);
  const chartRange = current;

  const [sent, series] = await Promise.all([sentByClient(ids, current, previous), dailySeries(scoped.length ? scoped[0].id : null, ["meta", "google_ads"], chartRange, ids)]);

  const { paid, search, site } = clientCells(list, sent);
  // Mixed-currency agencies: totals use the first client's currency as display currency.
  const spend = (t: Totals) => t.spend, leads = (t: Totals) => t.leads, m = (v: number) => money(v, list[0]?.currency ?? "INR");

  return (
    <>
      {panel}
      <Flash sp={sp} />
      <DateToolbar/>
      <DataCoverage clientIds={ids} range={current}/>
      {chosen && <SetupNotice client={chosen} />}
      {baseline && !google?.refreshToken && <div className="mb-5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
        Search Console baseline through {baseline} is loaded for your three brands. <Link href="/settings" className="font-medium underline">Connect Google in Settings</Link> to refresh Search Console and start GA4 syncing. Ads data needs its account connection too.
      </div>}

      {!list.length ? (
        <Card>
          <Empty title="No clients yet">
            <Link href="/clients/new" className="link">Add your first client</Link>, connect Google & Meta in{" "}
            <Link href="/settings" className="link">Settings</Link>, then hit “Sync now”.
          </Empty>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
{show("paid_ads") && <Stat label="Ad spend" {...paid.count(spend, m)} hasData />}
{show("paid_ads") && <Stat label="Leads / conversions" {...paid.count(leads, (v) => num(v, 1))} hasData />}
{show("paid_ads") && <Stat label="Blended CPL" {...paid.per(spend, leads, m)} hasData invert />}
{show("seo") && <Stat label="Organic clicks" {...search.count((t) => t.clicks, num)} hasData hint={emptyNote(search.has.now, search.linked) ?? [search.note, "Latest days may be incomplete"].filter(Boolean).join(" · ")} />}
{show("analytics") && <Stat label="Website sessions" {...site.count((t) => t.sessions, num)} hasData />}
          </div>

          {show("paid_ads") && <div className="mt-6">
            <Card title={`Ad spend & leads · ${prettyRange(current)}`}>
              <TrendChart
                data={toChart(series, chartRange, { spend: (t) => t.spend, leads: (t) => t.leads })}
                series={[
                  { key: "spend", label: "Spend", color: "#1746ff", type: "bar" },
                  { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
                ]}
              />
            </Card>
          </div>}

          {!chosen && <Card title="Clients" className="mt-6" padded={false}>
            <Table head={["Client", "Ad spend", "Results", "Cost / result", "Organic clicks", "Sessions", "Last sync"]} align={["left", "right", "right", "right", "right", "right", "right"]}>
              {groupByClient(list).flatMap((group) => {
                const many = group.businesses.length > 1;
                // A client with several businesses: one total line, then each business underneath.
                const total = many ? <tr key={`group:${group.name}`} className="bg-slate-50/70">
                  <td className="font-semibold">{group.name} <span className="ml-1 text-[10px] font-normal text-slate-400">{group.businesses.length} businesses</span></td>
                  <LineCells of={clientCells(group.businesses, sent, "businesses")} businesses={group.businesses} className="font-medium" />
                  <td></td>
                </tr> : null;
                return [total, ...group.businesses.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td style={many ? { paddingLeft: "2.25rem" } : undefined}><Link href={`/clients/${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <LineCells of={clientCells([c], sent)} businesses={[c]} />
                    <td className="text-right text-xs text-gray-500">{prettyDate(c.lastSyncedAt)}</td>
                  </tr>
                ))];
              })}
            </Table>
          </Card>}

        </>
      )}
    </>
  );
}

/** The figures of one line in the table: one client, or the businesses of a client together. A dash or a missing change says why, unless the client doesn't have that service, and a total says how many accounts or businesses its change compares. */
function LineCells({ of: { paid, search, site }, businesses, className }: { of: ReturnType<typeof clientCells>; businesses: Client[]; className?: string }) {
  const shop = businesses.every(isEcommerce), results = (t: Totals) => (shop ? t.purchases : t.leads), spend = (t: Totals) => t.spend, m = (v: number) => money(v, businesses[0].currency);
  const td = cn("text-right tabular-nums", className), small = (text: string) => <span className="whitespace-nowrap text-[10px] text-slate-400">{text}</span>;
  // How many a total compares goes on its own line, which may wrap: three of them side by side would make the table wider than a laptop screen.
  const why = (s: SourceCells, sold = true) => (!sold || !s.short ? null : s.has.now && businesses.length > 1 ? <div className="text-[10px] text-slate-400">{s.short}</div> : small(s.short));
  const cell = ({ value, cur, prev }: ReturnType<SourceCells["count"]>, note?: React.ReactNode, label?: React.ReactNode) => <td className={td}>{value} {label} <Delta cur={cur} prev={prev} /> {note}</td>;
  return <>
    {cell(paid.count(spend, m), why(paid, businesses.some(offersAds)))}
    {cell(paid.count(results, (v) => num(v, 1)), null, paid.has.now && small(shop ? "purchases" : "leads / conv."))}
    <td className={td}>{paid.per(spend, results, m).value}</td>
    {cell(search.count((t) => t.clicks, num), why(search, businesses.some((c) => offers(c, "seo"))))}
    {cell(site.count((t) => t.sessions, num), why(site))}
  </>;
}
