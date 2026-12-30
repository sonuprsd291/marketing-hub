import Link from "@/components/client-link";
import { and, desc, eq, gte, inArray, ne, or } from "drizzle-orm";
import { db, alerts, indexStatus, metricsDaily, seoReleases, type Client } from "@/lib/db";
import { inboxCounts } from "@/lib/inbox";
import { seoQueue } from "@/lib/seo-queue";
import { KIND_LABEL, gainText, todayList } from "@/lib/seo-queue-rules";
import { prettyDate, prettyRange, today, type Range } from "@/lib/dates";
import { TRAFFIC_ALERTS, addRangeTotals, rangeTotals } from "@/lib/seo-number-rules";
import { num } from "@/lib/format";
import { seoNextStep } from "@/lib/seo-workflow";
import { phaseStates, type StepState } from "@/lib/seo-sop-steps";
import { indexedText, pageOneText, dailyClicks, phaseLines, releaseLine } from "@/lib/seo-overview-rules";
import { rankTable } from "@/lib/rank-tracker";
import { pagePath } from "@/lib/seo-queue-rules";
import { TrendChart } from "@/components/charts";
import { Badge, Card, Fold, NextStepCard, Numbers } from "@/components/ui";
import { scanLogs } from "@/lib/scan-log";
import { scanText } from "@/lib/scan-rules";
import { ThisWeek } from "@/components/this-week";

const nowMs = () => Date.now();
const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
type Tile = { label: string; href: string; value: string; hint?: string; cur?: number; prev?: number };

/**
 * The SEO overview, in the order it is read: how Google search is going, where the work stands, the top jobs, and what
 * recent changes did. The menu is the phase bar on top; nothing here repeats it.
 */
export async function SeoHome({ clients, states, range, dates }: { clients: Client[]; /** The steps of the one chosen client. */ states?: StepState[] | null; /** The dates chosen on the page. */ range: { current: Range; previous: Range }; /** The date picker, shown above the numbers it changes. */ dates: React.ReactNode }) {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return dates;
  const one = clients.length === 1 ? clients[0] : null;
  const connected = clients.filter((c) => c.gscSiteUrl).map((c) => c.id);
  const [logs, inbox, queue, days, index, ranks, releases] = await Promise.all([
    scanLogs(ids),
    inboxCounts(ids),
    seoQueue(clients),
    connected.length ? db.select({ clientId: metricsDaily.clientId, date: metricsDaily.date, clicks: metricsDaily.clicks, impressions: metricsDaily.impressions, positionSum: metricsDaily.positionSum }).from(metricsDaily).where(and(eq(metricsDaily.source, "gsc"), inArray(metricsDaily.clientId, connected), gte(metricsDaily.date, range.previous.start < range.current.start ? range.previous.start : range.current.start))) : [],
    one ? db.select({ state: indexStatus.state }).from(indexStatus).where(and(eq(indexStatus.clientId, one.id), or(eq(indexStatus.inSitemap, true), ne(indexStatus.origin, "sitemap")))) : [],
    one?.gscSiteUrl ? rankTable(one.id) : [],
    one ? db.select().from(seoReleases).where(eq(seoReleases.clientId, one.id)).orderBy(desc(seoReleases.changedOn), desc(seoReleases.createdAt)).limit(5) : [],
  ]);
  const now = new Date(nowMs()), scans = new Map(ids.map((id) => [id, scanText(logs.get(id)!, now)])), everScanned = [...scans.values()].some((s) => s.scanned);
  const total = addRangeTotals(connected.map((id) => rangeTotals(days.filter((d) => d.clientId === id), range.current, range.previous))), fair = total?.compare ?? null;
  const toApprove = inbox.counts.website;
  const items = queue.items, high = items.filter((i) => i.priority === "high").length;
  const queueHref = (clientId: string) => `/seo/queue${one ? "" : `?client=${clientId}`}`;
  const first = items[0];
  const top = first ? {
    title: first.title,
    why: `${first.why}${one ? "" : ` (${first.clientName})`}`,
    href: first.action.type === "link" ? first.action.href : queueHref(first.clientId),
    action: first.action.type === "link" ? first.actionLabel : "Open the to-do list",
  } : null;
  const setupHref = one ? `/clients/${one.id}/edit#channels` : "/clients";
  const next = seoNextStep({ searchConsole: connected.length > 0, scanned: everScanned, toApprove, top }, setupHref);

  // What a card says when there are no numbers: not connected and nothing in yet are two different things.
  const none = !connected.length ? { value: "Not connected", hint: "Connect Search Console to see this" } : !days.length ? { value: "Collecting", hint: "The first numbers arrive with the next daily sync" } : { value: "Too few days", hint: "Google has too little data for these dates yet" };
  const until = total && total.end < range.current.end ? `to ${prettyDate(total.end)}` : undefined;
  const tiles: Tile[] = [
    { label: "Clicks", href: "/seo/performance", ...(total ? { value: num(total.clicks), hint: until, cur: fair?.clicks, prev: fair?.prevClicks } : none) },
    { label: "Times shown in Google", href: "/seo/search-data", ...(total ? { value: num(total.impressions), hint: until, cur: fair?.impressions, prev: fair?.prevImpressions } : none) },
    ...(one ? [
      (() => { const t = pageOneText(ranks, !!one.gscSiteUrl); return { label: "Keywords on page one", href: "/seo/rankings", value: t.value, hint: /^\d/.test(t.value) ? `today · ${t.caption}` : t.caption }; })(),
      (() => { const t = indexedText(index, !!one.gscSiteUrl); return { label: "Pages in Google", href: "/seo/indexing", value: t.value, hint: /^\d/.test(t.value) ? `today · ${t.caption}` : t.caption }; })(),
    ] : [
      { label: "To do", href: "/seo/queue", value: num(items.length), hint: `${high} high priority` },
      { label: "Waiting for approval", href: "/inbox?tab=website", value: num(toApprove), hint: toApprove === 1 ? "website change" : "website changes" },
    ]),
  ];
  const daily = one ? dailyClicks(days, range.current) : null, lines = states ? phaseLines(phaseStates(states)) : [];
  const byClient = one ? [] : clients.map((c) => {
    const mine = items.filter((i) => i.clientId === c.id);
    return { c, n: mine.length, high: mine.filter((i) => i.priority === "high").length, waiting: inbox.websitePerClient.get(c.id) ?? 0, top: mine[0] };
  }).sort((a, b) => b.waiting - a.waiting || b.high - a.high || b.n - a.n);

  return (
    <div className="mb-6 space-y-5">
      {/* One client: the SEO steps card above says what to do next, so this block is for all clients only. */}
      {!one && <NextStepCard title={next.title} action={<Link href={next.href} className="btn-primary">{next.action} →</Link>}>{next.text}</NextStepCard>}
      <div>{dates}</div>

      <Card title={`${one ? "How Google search is going" : "At a glance"} · ${prettyRange(range.current)}`} actions={one ? <Link href="/seo/performance" className="link text-xs">Clicks from Google</Link> : undefined}>
        <Numbers cells={tiles} className="is-plain" />
        {total && !fair && <p className="mt-3 text-xs text-slate-500">No comparison: the period before has too few clicks or missing days.</p>}
        {one && connected.length > 0 && (daily ? <div className="mt-5"><p className="mb-1 text-xs font-medium text-slate-600">Clicks per day</p><TrendChart height={180} data={daily.map((d) => ({ date: d.date.slice(5), clicks: d.clicks }))} series={[{ key: "clicks", label: "Clicks", color: "#1746ff" }]} /></div> : <p className="mt-4 text-sm text-slate-500">Too few days of clicks to draw a line for these dates.</p>)}
      </Card>

      <div>


        {(one || items.length > 0) && <section className="seo-top" aria-labelledby="seo-top-title">
          <div className="seo-top-head"><h2 id="seo-top-title">Top jobs</h2>{items.length > 0 && <Link href="/seo/queue" className="link text-sm">See today&apos;s list →</Link>}</div>
          {one && <p className="seo-top-note">{high} high priority · {toApprove ? <Link href="/inbox?tab=website" className="link">{toApprove} waiting for your approval</Link> : "nothing waiting for your approval"} · website {scans.get(one.id)!.text.toLowerCase()}</p>}
          {!items.length ? <p className="text-sm text-slate-500">{everScanned ? "Nothing to do right now." : <>Unknown until the website is scanned. <Link href="/seo/technical" className="link">Scan the website</Link></>}</p>
            : <ol>{todayList(items, 3).map((i, n) => <li key={`${i.clientId}:${i.key}`}>
              <Link href={queueHref(i.clientId)} className={`seo-top-row is-${i.priority}`}>
                <span className="queue-rank" aria-hidden="true">{n + 1}</span>
                <span className="min-w-0 flex-1"><span className="seo-top-title">{i.title}</span><span className="seo-top-meta">{KIND_LABEL[i.kind]}{one ? "" : ` · ${i.clientName}`}</span></span>
                <span className="queue-gain">{gainText(i)}</span>
              </Link>
            </li>)}</ol>}
        </section>}
      </div>

      {lines.length > 0 && <Fold title="Where the work stands" hint={lines.map((l) => `${l.title}: ${l.label.toLowerCase()}`).join(" · ")}>
          <ul className="seo-phases">{lines.map((l) => <li key={l.key}>
            <div><strong>{l.title}</strong><Badge tone={l.tone}>{l.label}</Badge></div>
            <span className="seo-phase-bar" aria-hidden="true"><i style={{ width: `${l.percent ?? 0}%` }} /></span>
            <p>{l.text}</p>
          </li>)}</ul>
        <p className="mt-3"><Link href="/seo/steps" className="link text-sm">All steps →</Link></p></Fold>}
      {one && <Fold title="What recent changes did" hint={releases.length ? `${releases.length} latest page changes` : "No page changes yet"}>
        {!releases.length ? <p className="text-sm text-slate-500">No page changes yet. Each change is compared with the four weeks before it, once four weeks have passed.</p>
          : <ul className="seo-results">{releases.map((r) => {
            const result = r.result as { verdict?: string; after?: { clicks?: number } } | null;
            const l = releaseLine({ url: r.url, changedOn: r.changedOn, freezeUntil: r.freezeUntil, ended: !!r.endedAt, endReason: r.endReason, before: (r.baseline as { clicks?: number } | null)?.clicks ?? null, after: result?.after?.clicks ?? null, verdict: result?.verdict ?? null }, today(), shortDay);
            return <li key={r.id}><strong>{pagePath(r.url)}</strong><span>changed {shortDay(r.changedOn)}</span><Badge tone={l.tone}>{l.label}</Badge><span className="seo-result-text">{l.text}</span></li>;
          })}</ul>}
      {releases.length > 0 && <p className="mt-3"><Link href="/seo/changes" className="link text-sm">All results →</Link></p>}</Fold>}

      {byClient.length > 0 && <Fold title="By client" hint="To do, approvals and website scan for each client">
        <div className="seo-client-table">
          <table>
            <thead><tr><th scope="col">Client</th><th scope="col">To do</th><th scope="col">High priority</th><th scope="col">Waiting approval</th><th scope="col">Website scan</th><th scope="col">Top job</th></tr></thead>
            <tbody>{byClient.map(({ c, n, high, waiting, top }) => <tr key={c.id}>
              <th scope="row"><Link href={`/seo?client=${c.id}`} className="link">{c.name}</Link>{!c.gscSiteUrl && <small className="block text-slate-500">Search Console not connected</small>}</th>
              <td><Link href={`/seo/queue?client=${c.id}`} className="link">{n}</Link></td>
              <td className={high ? "text-red-700 font-semibold" : ""}>{high}</td>
              <td>{waiting ? <Link href={`/inbox?tab=website&client=${c.id}`} className="link font-semibold">{waiting}</Link> : 0}</td>
              <td className="text-xs"><Link href={`/seo/technical?client=${c.id}`} className={scans.get(c.id)!.scanned && !scans.get(c.id)!.old ? "link" : "link font-semibold"}>{scans.get(c.id)!.text}</Link></td>
              <td className="seo-client-top">{top ? top.title : <span className="text-slate-500">{scans.get(c.id)!.scanned ? "Nothing to do" : "Unknown until the site is scanned"}</span>}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </Fold>}

      {one && <Fold title="This week" hint="What the weekly jobs did"><ThisWeek clientId={one.id} /></Fold>}
    </div>
  );
}

/** Open alerts about search traffic, first on the page: a drop must not hide under the steps. */
export async function TrafficAlerts({ clients }: { clients: Client[] }) {
  if (!clients.length) return null;
  const open = await db.select().from(alerts).where(and(inArray(alerts.clientId, clients.map((c) => c.id)), eq(alerts.resolved, false), inArray(alerts.type, [...TRAFFIC_ALERTS]))).orderBy(desc(eq(alerts.severity, "critical")), desc(alerts.day)).limit(6);
  if (!open.length) return null;
  const name = new Map(clients.map((c) => [c.id, c.name]));
  return <section className="seo-alerts" role="alert" aria-label="Open traffic alerts">
    {open.length > 2 ? <p className={open.some((a) => a.severity === "critical") ? "is-critical" : undefined}><span><strong>{open.length} open traffic alerts</strong>{clients.length > 1 && ` for ${new Set(open.map((a) => a.clientId)).size} clients`}</span><Link href={`/dashboard?${new URLSearchParams({ tab: "alerts", ...(clients.length === 1 ? { client: clients[0].id } : {}) })}`} className="link">Open alerts</Link></p> : open.map((a) => <p key={a.id} className={a.severity === "critical" ? "is-critical" : undefined}><span>{clients.length > 1 && <strong>{name.get(a.clientId)}: </strong>}{a.message}</span><small>since {prettyDate(a.day)}</small><Link href={`/dashboard?${new URLSearchParams({ tab: "alerts", client: a.clientId })}`} className="link">Open alert</Link></p>)}
  </section>;
}
