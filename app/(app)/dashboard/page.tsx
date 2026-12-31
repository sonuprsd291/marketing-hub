import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import { EcommerceDashboard } from "@/components/ecommerce-dashboard";
import { SetupNotice } from "@/components/setup-notice";
import { isEcommerce, leadStats, reportingFor, type ReportingConfig } from "@/lib/client-reporting";
import { getSetting, getIntegration } from "@/lib/settings";
import Link from "@/components/client-link";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyDate, prettyRange } from "@/lib/dates";
import { requireUser } from "@/lib/auth";
import { TodayPanel, todayShow, type TodayTab } from "@/components/today-panel";
import { HomeResults } from "@/components/home-results";
import { totalsByClient, addTotals, emptyTotals, dailySeries, toChart } from "@/lib/metrics";
import { money, num, rateCell } from "@/lib/format";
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

  const [adsCur, adsPrev, seoCur, seoPrev, gaCur, gaPrev, series] =
    await Promise.all([
      totalsByClient(["meta", "google_ads"], current, ids),
      totalsByClient(["meta", "google_ads"], previous, ids),
      totalsByClient("gsc", current, ids),
      totalsByClient("gsc", previous, ids),
      totalsByClient("ga4", current, ids),
      totalsByClient("ga4", previous, ids),
      dailySeries(scoped.length ? scoped[0].id : null, ["meta", "google_ads"], chartRange, ids),
    ]);

  const sum = (m: Map<string, ReturnType<typeof emptyTotals>>) => [...m.values()].reduce(addTotals, emptyTotals());
  const A = sum(adsCur), Ap = sum(adsPrev), S = sum(seoCur), Sp = sum(seoPrev), G = sum(gaCur), Gp = sum(gaPrev);
  // Mixed-currency agencies: totals use the first client's currency as display currency.
  const cur = list[0]?.currency ?? "INR";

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
{show("paid_ads") && <Stat label="Ad spend" value={money(A.spend, cur)} cur={A.spend} prev={Ap.spend} />}
{show("paid_ads") && <Stat label="Leads / conversions" value={num(A.leads, 1)} cur={A.leads} prev={Ap.leads} />}
{show("paid_ads") && <Stat label="Blended CPL" {...rateCell(leadStats(A).cpl, leadStats(Ap).cpl, (v) => money(v, cur))} invert />}
{show("seo") && <Stat label="Organic clicks" value={num(S.clicks)} cur={S.clicks} prev={Sp.clicks} hint="Latest days may be incomplete" />}
{show("analytics") && <Stat label="Website sessions" value={num(G.sessions)} cur={G.sessions} prev={Gp.sessions} />}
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
                const rowsFor = (ids: string[]) => {
                  const pick = (m: Map<string, ReturnType<typeof emptyTotals>>) => ids.map((id) => m.get(id) ?? emptyTotals()).reduce(addTotals, emptyTotals());
                  return { a: pick(adsCur), ap: pick(adsPrev), s: pick(seoCur), spv: pick(seoPrev), g: pick(gaCur), gp: pick(gaPrev) };
                };
                const total = many ? (() => {
                  const { a, ap, s, spv, g, gp } = rowsFor(group.businesses.map((b) => b.id));
                  const ecom = group.businesses.every(isEcommerce);
                  const results = ecom ? a.purchases : a.leads, oldResults = ecom ? ap.purchases : ap.leads, currency = group.businesses[0].currency;
                  return <tr key={`group:${group.name}`} className="bg-slate-50/70">
                    <td className="font-semibold">{group.name} <span className="ml-1 text-[10px] font-normal text-slate-400">{group.businesses.length} businesses</span></td>
                    <td className="text-right tabular-nums font-medium">{money(a.spend, currency)} <Delta cur={a.spend} prev={ap.spend} /></td>
                    <td className="text-right tabular-nums font-medium">{num(results, 1)} <span className="text-[10px] text-slate-400">{ecom ? "purchases" : "leads / conv."}</span> <Delta cur={results} prev={oldResults} /></td>
                    <td className="text-right tabular-nums font-medium">{results ? money(a.spend/results, currency) : "—"}</td>
                    <td className="text-right tabular-nums font-medium">{num(s.clicks)} <Delta cur={s.clicks} prev={spv.clicks} /></td>
                    <td className="text-right tabular-nums font-medium">{num(g.sessions)} <Delta cur={g.sessions} prev={gp.sessions} /></td>
                    <td></td>
                  </tr>;
                })() : null;
                return [total, ...group.businesses.map((c) => {
                const { a, ap, s, spv, g, gp } = rowsFor([c.id]);
                const results = isEcommerce(c) ? a.purchases : a.leads;
                const oldResults = isEcommerce(c) ? ap.purchases : ap.leads;
                return (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td style={many ? { paddingLeft: "2.25rem" } : undefined}><Link href={`/clients/${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td className="text-right tabular-nums">{money(a.spend, c.currency)} <Delta cur={a.spend} prev={ap.spend} /></td>
                    <td className="text-right tabular-nums">{num(results, 1)} <span className="text-[10px] text-slate-400">{isEcommerce(c)?"purchases":"leads / conv."}</span> <Delta cur={results} prev={oldResults} /></td>
                    <td className="text-right tabular-nums">{results ? money(a.spend/results, c.currency) : "—"}</td>
                    <td className="text-right tabular-nums">{num(s.clicks)} <Delta cur={s.clicks} prev={spv.clicks} /></td>
                    <td className="text-right tabular-nums">{num(g.sessions)} <Delta cur={g.sessions} prev={gp.sessions} /></td>
                    <td className="text-right text-xs text-gray-500">{prettyDate(c.lastSyncedAt)}</td>
                  </tr>
                );
              })];
              })}
            </Table>
          </Card>}

        </>
      )}
    </>
  );
}

