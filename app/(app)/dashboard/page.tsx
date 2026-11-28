import { pendingApprovals } from "@/lib/seo-autopilot";
import { DateToolbar } from "@/components/date-toolbar";
import { DataCoverage } from "@/components/data-coverage";
import { selectedRange } from "@/lib/date-range";
import { channelCondition } from "@/lib/channel-data";
import { EcommerceDashboard } from "@/components/ecommerce-dashboard";
import { SetupNotice } from "@/components/setup-notice";
import { isEcommerce, reportingFor, type ReportingConfig } from "@/lib/client-reporting";
import { getSetting, getIntegration } from "@/lib/settings";
import Link from "@/components/client-link";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { db, alerts, reports, socialPosts, contentIdeas, jobRuns, clients, seoChanges } from "@/lib/db";
import { activeClients, findClient, selectedClientId, type SP } from "@/lib/queries";
import { prettyDate, prettyRange } from "@/lib/dates";
import { totalsByClient, addTotals, emptyTotals, derived, dailySeries, toChart } from "@/lib/metrics";
import { money, num } from "@/lib/format";
import { PageHeader, Card, Stat, Badge, statusTone, Table, Empty, Delta, Flash } from "@/components/ui";
import { TrendChart } from "@/components/charts";

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [all, baseline, google] = await Promise.all([activeClients(), getSetting("trial_search_baseline"), getIntegration("google")]);
  const selected = await selectedClientId(sp);
  const chosen = await findClient(selected);
  if (chosen && isEcommerce(chosen)) return <EcommerceDashboard client={chosen} sp={sp} />;
  const show = (section: ReportingConfig["sections"][number]) => !chosen || reportingFor(chosen).sections.includes(section);
  const scoped = chosen ? [chosen] : [];
  const list = selected ? scoped : all;
  const ids = list.map((c) => c.id);
  const { current, previous } = selectedRange(sp);
  const chartRange = current;

  const [adsCur, adsPrev, seoCur, seoPrev, gaCur, gaPrev, series, openAlerts, [draftReports], [draftPosts], [newIdeas], [paidIdeas], [socialIdeas], [failedPosts], runs] =
    await Promise.all([
      totalsByClient(["meta", "google_ads"], current, ids),
      totalsByClient(["meta", "google_ads"], previous, ids),
      totalsByClient("gsc", current, ids),
      totalsByClient("gsc", previous, ids),
      totalsByClient("ga4", current, ids),
      totalsByClient("ga4", previous, ids),
      dailySeries(scoped.length ? scoped[0].id : null, ["meta", "google_ads"], chartRange, ids),
      db
        .select({ id: alerts.id, message: alerts.message, severity: alerts.severity, day: alerts.day, client: clients.name, clientId: clients.id })
        .from(alerts)
        .innerJoin(clients, eq(alerts.clientId, clients.id))
        .where(and(eq(alerts.resolved, false), inArray(alerts.clientId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])))
        .orderBy(desc(alerts.createdAt))
        .limit(6),
      db.select({ n: count() }).from(reports).where(and(eq(reports.status, "draft"), inArray(reports.clientId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]))),
      db.select({ n: count() }).from(socialPosts).where(and(eq(socialPosts.status, "draft"), inArray(socialPosts.clientId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]))),
      db.select({ n: count() }).from(contentIdeas).where(and(channelCondition("seo"),eq(contentIdeas.status, "new"), inArray(contentIdeas.clientId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]))),
      db.select({ n: count() }).from(contentIdeas).where(and(channelCondition("paid"),eq(contentIdeas.status, "new"), inArray(contentIdeas.clientId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]))),
      db.select({ n: count() }).from(contentIdeas).where(and(channelCondition("social"),eq(contentIdeas.status, "new"), inArray(contentIdeas.clientId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]))),
      db.select({ n: count() }).from(socialPosts).where(and(eq(socialPosts.status, "failed"), inArray(socialPosts.clientId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]))),
      selected ? Promise.resolve([]) : db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(5),
    ]);

  const sum = (m: Map<string, ReturnType<typeof emptyTotals>>) => [...m.values()].reduce(addTotals, emptyTotals());
  const A = sum(adsCur), Ap = sum(adsPrev), S = sum(seoCur), Sp = sum(seoPrev), G = sum(gaCur), Gp = sum(gaPrev);
  // Mixed-currency agencies: totals use the first client's currency as display currency.
  const cur = list[0]?.currency ?? "INR";

  const draftChanges = await db.select({ clientId: seoChanges.clientId }).from(seoChanges).where(eq(seoChanges.status, "draft")).catch(() => []);
  const approvalsN = (await pendingApprovals().catch(() => [])).filter((x) => !ids.length || ids.includes(x.clientId)).length + draftChanges.filter((x) => !ids.length || ids.includes(x.clientId)).length;
  return (
    <>
      <PageHeader title={chosen ? "Performance overview" : "Agency overview"} description={`${scoped.length ? scoped[0].name : "All active clients"} · ${prettyRange(current)}`} />
      <DateToolbar/>
      <DataCoverage clientIds={ids} range={current}/>
      {chosen && <SetupNotice client={chosen} />}
      <Flash sp={sp} />
      <section aria-labelledby="attention-title" className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 id="attention-title" className="text-sm font-semibold text-slate-900">Needs your attention</h2>
        {(() => {
          const q = chosen ? `?client=${chosen.id}` : "";
          const items = [
            { n: failedPosts.n, label: "failed social posts", href: `/social/calendar${q}`, urgent: true },
            { n: openAlerts.length, label: "open alerts", href: `/alerts${q}`, urgent: true },
            { n: approvalsN, label: "SEO items to approve", href: `/inbox${q}${q ? "&" : "?"}tab=website` },
            { n: draftReports.n, label: "reports to approve", href: `/inbox${q}${q ? "&" : "?"}tab=reports` },
            { n: draftPosts.n, label: "social posts to approve", href: `/inbox${q}${q ? "&" : "?"}tab=social` },
            { n: newIdeas.n, label: "SEO ideas to review", href: `/inbox${q}${q ? "&" : "?"}tab=seo-ideas` },
            { n: paidIdeas.n, label: "paid ideas to review", href: `/inbox${q}${q ? "&" : "?"}tab=paid-ideas` },
            { n: socialIdeas.n, label: "social ideas to review", href: `/inbox${q}${q ? "&" : "?"}tab=social` },
          ].filter((i) => i.n > 0);
          if (!items.length) return <p className="mt-2 text-sm text-emerald-700">All clear. Nothing is waiting for you.</p>;
          return <ul className="mt-3 flex flex-wrap gap-2">{items.map((i) => <li key={i.label}><Link href={i.href} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition hover:shadow-sm ${i.urgent ? "border-red-200 bg-red-50 text-red-800" : "border-indigo-100 bg-indigo-50 text-indigo-900"}`}><strong>{i.n}</strong> {i.label} <span aria-hidden="true">→</span></Link></li>)}</ul>;
        })()}
      </section>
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
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-3 2xl:grid-cols-5">
{show("paid_ads") && <Stat label="Ad spend" value={money(A.spend, cur)} cur={A.spend} prev={Ap.spend} />}
{show("paid_ads") && <Stat label="Leads / conversions" value={num(A.leads, 1)} cur={A.leads} prev={Ap.leads} />}
{show("paid_ads") && <Stat label="Blended CPL" value={money(derived(A).cpl, cur)} cur={derived(A).cpl} prev={derived(Ap).cpl} invert />}
{show("seo") && <Stat label="Organic clicks" value={num(S.clicks)} cur={S.clicks} prev={Sp.clicks} hint="Latest days may be incomplete" />}
{show("analytics") && <Stat label="Website sessions" value={num(G.sessions)} cur={G.sessions} prev={Gp.sessions} />}
          </div>

          <div className={show("paid_ads") ? "mt-6 grid gap-6 xl:grid-cols-3" : "mt-6 grid gap-6"}>
            {show("paid_ads") && <Card title={`Ad spend & leads · ${prettyRange(current)}`} className="xl:col-span-2">
              <TrendChart
                data={toChart(series, chartRange, { spend: (t) => t.spend, leads: (t) => t.leads })}
                series={[
                  { key: "spend", label: "Spend", color: "#1746FF", type: "bar" },
                  { key: "leads", label: "Leads", color: "#10b981", axis: "right" },
                ]}
              />
            </Card>}
            <Card title="Needs your attention">
              <ul className="space-y-3 text-sm">
                <QueueItem href="/reports" label="Reports waiting for approval" n={draftReports.n} />
                {show("social") && <QueueItem href="/social" label="Social posts waiting for approval" n={draftPosts.n} />}
                {show("seo") && <QueueItem href="/seo/opportunities" label="SEO opportunities to review" n={newIdeas.n} />}
                <QueueItem href="/alerts" label="Open alerts" n={openAlerts.length} />
              </ul>
              {!selected && <div className="mt-5 border-t border-gray-100 pt-4">
                <div className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">Latest automation runs</div>
                {runs.length ? (
                  <ul className="space-y-1.5 text-xs">
                    {runs.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2">
                        <span className="truncate text-gray-600">{r.job} · {prettyDate(r.startedAt)}</span>
                        <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-gray-400">No runs yet — see <Link href="/automation" className="link">Automation</Link>.</p>
                )}
              </div>}
            </Card>
          </div>

          {!chosen && <Card title="Clients" className="mt-6" padded={false}>
            <Table head={["Client", "Ad spend", "Results", "Cost / result", "Organic clicks", "Sessions", "Last sync"]} align={["left", "right", "right", "right", "right", "right", "right"]}>
              {list.map((c) => {
                const a = adsCur.get(c.id) ?? emptyTotals();
                const ap = adsPrev.get(c.id) ?? emptyTotals();
                const s = seoCur.get(c.id) ?? emptyTotals();
                const spv = seoPrev.get(c.id) ?? emptyTotals();
                const g = gaCur.get(c.id) ?? emptyTotals();
                const gp = gaPrev.get(c.id) ?? emptyTotals();
                const results = isEcommerce(c) ? a.purchases : a.leads;
                const oldResults = isEcommerce(c) ? ap.purchases : ap.leads;
                return (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td><Link href={`/clients/${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td className="text-right tabular-nums">{money(a.spend, c.currency)} <Delta cur={a.spend} prev={ap.spend} /></td>
                    <td className="text-right tabular-nums">{num(results, 1)} <span className="text-[10px] text-slate-400">{isEcommerce(c)?"purchases":"leads / conv."}</span> <Delta cur={results} prev={oldResults} /></td>
                    <td className="text-right tabular-nums">{results ? money(a.spend/results, c.currency) : "—"}</td>
                    <td className="text-right tabular-nums">{num(s.clicks)} <Delta cur={s.clicks} prev={spv.clicks} /></td>
                    <td className="text-right tabular-nums">{num(g.sessions)} <Delta cur={g.sessions} prev={gp.sessions} /></td>
                    <td className="text-right text-xs text-gray-500">{prettyDate(c.lastSyncedAt)}</td>
                  </tr>
                );
              })}
            </Table>
          </Card>}

          {show("alerts") && <Card title="Open alerts" className="mt-6" actions={<Link href="/alerts" className="link text-xs">View all</Link>}>
            {openAlerts.length ? (
              <ul className="divide-y divide-gray-100 text-sm">
                {openAlerts.map((a) => (
                  <li key={a.id} className="flex items-start gap-3 py-2.5">
                    <Badge tone={statusTone(a.severity)}>{a.severity}</Badge>
                    <div>
                      <Link href={`/clients/${a.clientId}`} className="font-medium hover:text-indigo-600">{a.client}</Link>
                      <span className="text-gray-600"> — {a.message}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-500">All clear. 🎉</p>
            )}
          </Card>}
        </>
      )}
    </>
  );
}

function QueueItem({ href, label, n }: { href: string; label: string; n: number }) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-gray-50">
        <span className="text-gray-700">{label}</span>
        <span className={n ? "rounded-full bg-indigo-600 px-2 text-xs font-semibold text-white" : "text-xs text-gray-400"}>{n}</span>
      </Link>
    </li>
  );
}
