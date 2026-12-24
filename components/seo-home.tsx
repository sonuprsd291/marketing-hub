import Link from "@/components/client-link";
import { ArrowRight } from "lucide-react";
import { and, desc, eq, gte, inArray, ne, or } from "drizzle-orm";
import { db, alerts, indexStatus, metricsDaily, seoReleases, type Client } from "@/lib/db";
import { inboxCounts } from "@/lib/inbox";
import { seoQueue } from "@/lib/seo-queue";
import { KIND_LABEL, gainText } from "@/lib/seo-queue-rules";
import { prettyDate, today } from "@/lib/dates";
import { MIN_IMPRESSIONS, TRAFFIC_ALERTS, addWindows, windowOf } from "@/lib/seo-number-rules";
import { num } from "@/lib/format";
import { seoNextStep } from "@/lib/seo-workflow";
import { phaseStates, type StepState } from "@/lib/seo-sop-steps";
import { indexedText, pageOneText, phaseLines, releaseLine, weeklyClicks } from "@/lib/seo-overview-rules";
import { rankTable } from "@/lib/rank-tracker";
import { pagePath } from "@/lib/seo-queue-rules";
import { TrendChart } from "@/components/charts";
import { Badge } from "@/components/ui";
import { scanLogs } from "@/lib/scan-log";
import { scanText } from "@/lib/scan-rules";
import { ThisWeek } from "@/components/this-week";

const nowMs = () => Date.now();
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);
const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const Change = ({ n }: { n: number | null | undefined }) => n === null || n === undefined ? null : <i className={n < 0 ? "trend-bad" : "trend-good"}>{n > 0 ? "+" : ""}{n}%</i>;
type Tile = { label: string; href: string; value: React.ReactNode; caption: string; words?: boolean };

/**
 * The SEO overview, in the order it is read: how Google search is going, where the work stands, the top jobs, and what
 * recent changes did. The menu is the phase bar on top; nothing here repeats it.
 */
export async function SeoHome({ clients, states }: { clients: Client[]; /** The steps of the one chosen client. */ states?: StepState[] | null }) {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return null;
  const one = clients.length === 1 ? clients[0] : null;
  const connected = clients.filter((c) => c.gscSiteUrl).map((c) => c.id);
  const [logs, inbox, queue, days, index, ranks, releases] = await Promise.all([
    scanLogs(ids),
    inboxCounts(ids),
    seoQueue(clients),
    connected.length ? db.select({ clientId: metricsDaily.clientId, date: metricsDaily.date, clicks: metricsDaily.clicks, impressions: metricsDaily.impressions, positionSum: metricsDaily.positionSum }).from(metricsDaily).where(and(eq(metricsDaily.source, "gsc"), inArray(metricsDaily.clientId, connected), gte(metricsDaily.date, daysAgo(95).toISOString().slice(0, 10)))) : [],
    one ? db.select({ state: indexStatus.state }).from(indexStatus).where(and(eq(indexStatus.clientId, one.id), or(eq(indexStatus.inSitemap, true), ne(indexStatus.origin, "sitemap")))) : [],
    one?.gscSiteUrl ? rankTable(one.id) : [],
    one ? db.select().from(seoReleases).where(eq(seoReleases.clientId, one.id)).orderBy(desc(seoReleases.changedOn), desc(seoReleases.createdAt)).limit(5) : [],
  ]);
  const now = new Date(nowMs()), scans = new Map(ids.map((id) => [id, scanText(logs.get(id)!, now)])), everScanned = [...scans.values()].some((s) => s.scanned);
  // The last 7 days next to the last 30, both ending on each site's newest day with data, so a fresh drop shows.
  const windows = connected.map((id) => { const mine = days.filter((d) => d.clientId === id), end = mine.reduce((a, d) => (d.date > a ? d.date : a), ""); return { week: end ? windowOf(mine, end, 7) : null, month: end ? windowOf(mine, end, 30) : null }; });
  const week = addWindows(windows.map((w) => w.week)), month = addWindows(windows.map((w) => w.month));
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

  // What a tile says when there are no numbers: not connected and nothing in yet are two different things.
  const none = !connected.length ? { value: "Not connected", caption: "Connect Search Console to see this", words: true } : !days.length ? { value: "Collecting", caption: "The first numbers arrive with the next daily sync", words: true } : { value: "Too few days", caption: "Not enough days of data yet", words: true };
  const since = month ? `last 30 days, to ${prettyDate(month.end)}` : "";
  const tiles: Tile[] = [
    { label: "Clicks", href: "/seo/performance", ...(month ? { value: <>{num(month.clicks)}<Change n={month.change} /></>, caption: `${since}${week ? ` · last 7 days ${num(week.clicks)}${week.change === null ? "" : ` (${week.change > 0 ? "+" : ""}${week.change}%)`}` : ""}` } : week ? { value: <>{num(week.clicks)}<Change n={week.change} /></>, caption: `last 7 days, to ${prettyDate(week.end)}` } : none) },
    { label: "Times shown in Google", href: "/seo/search-data", ...(month ? { value: num(month.impressions), caption: since } : week ? { value: num(week.impressions), caption: `last 7 days, to ${prettyDate(week.end)}` } : none) },
    ...(one ? [
      (() => { const t = pageOneText(ranks, !!one.gscSiteUrl); return { label: "Keywords on page one", href: "/seo/rankings", ...t, words: !/^\d/.test(t.value) }; })(),
      (() => { const t = indexedText(index, !!one.gscSiteUrl); return { label: "Pages in Google", href: "/seo/indexing", ...t, words: !/^\d/.test(t.value) }; })(),
    ] : [
      { label: "To do", href: "/seo/queue", value: num(items.length), caption: `${high} high priority` },
      { label: "Waiting for approval", href: "/inbox?tab=website", value: num(toApprove), caption: toApprove === 1 ? "website change" : "website changes" },
    ]),
  ];
  const weeks = one ? weeklyClicks(days) : null, lines = states ? phaseLines(phaseStates(states)) : [];
  const byClient = one ? [] : clients.map((c) => {
    const mine = items.filter((i) => i.clientId === c.id);
    return { c, n: mine.length, high: mine.filter((i) => i.priority === "high").length, waiting: inbox.websitePerClient.get(c.id) ?? 0, top: mine[0] };
  }).sort((a, b) => b.waiting - a.waiting || b.high - a.high || b.n - a.n);

  return (
    <div className="mb-6 space-y-5">
      {/* One client: the SEO steps card above says what to do next, so this block is for all clients only. */}
      {!one && <section className="seo-next" aria-labelledby="seo-next-title">
        <span className="seo-next-step">Do this next</span>
        <div className="min-w-0 flex-1">
          <h2 id="seo-next-title">{next.title}</h2>
          <p>{next.text}</p>
        </div>
        <Link href={next.href} className="btn-primary">{next.action} <ArrowRight size={14} aria-hidden="true" /></Link>
      </section>}

      <section className="seo-top" aria-labelledby="seo-google-title">
        <div className="seo-top-head"><h2 id="seo-google-title">{one ? "How Google search is going" : "At a glance"}</h2>{month && <span className="text-xs text-slate-500">% compares with the 30 days before{month.change === null ? `; not shown under ${MIN_IMPRESSIONS} clicks or with missing days` : ""}</span>}</div>
        <ul className="seo-tiles">{tiles.map((t) => <li key={t.label}><Link href={t.href}><span>{t.label}</span><b className={t.words ? "is-words" : undefined}>{t.value}</b><small>{t.caption}</small></Link></li>)}</ul>
        {one && connected.length > 0 && (weeks ? <figure className="seo-trend"><figcaption>Clicks per week</figcaption><TrendChart height={180} data={weeks.map((w) => ({ date: shortDay(w.end), clicks: w.clicks }))} series={[{ key: "clicks", label: "Clicks in the 7 days to this date", color: "#2563eb" }]} /></figure> : <p className="mt-3 text-sm text-slate-500">The weekly trend appears after three weeks of Search Console data.</p>)}
      </section>

      <div className={one ? "seo-pair" : undefined}>
        {lines.length > 0 && <section className="seo-top" aria-labelledby="seo-work-title">
          <div className="seo-top-head"><h2 id="seo-work-title">Where the work stands</h2><Link href="/seo/steps" className="link text-sm">All steps →</Link></div>
          <ul className="seo-phases">{lines.map((l) => <li key={l.key}>
            <div><strong>{l.title}</strong><Badge tone={l.tone}>{l.label}</Badge></div>
            <span className="seo-phase-bar" aria-hidden="true"><i style={{ width: `${l.percent ?? 0}%` }} /></span>
            <p>{l.text}</p>
          </li>)}</ul>
        </section>}

        {(one || items.length > 0) && <section className="seo-top" aria-labelledby="seo-top-title">
          <div className="seo-top-head"><h2 id="seo-top-title">Top jobs</h2>{items.length > 0 && <Link href="/seo/queue" className="link text-sm">See all {items.length} →</Link>}</div>
          {one && <p className="seo-top-note">{high} high priority · {toApprove ? <Link href="/inbox?tab=website" className="link">{toApprove} waiting for your approval</Link> : "nothing waiting for your approval"} · website {scans.get(one.id)!.text.toLowerCase()}</p>}
          {!items.length ? <p className="text-sm text-slate-500">{everScanned ? "Nothing to do right now." : <>Unknown until the website is scanned. <Link href="/seo/technical" className="link">Scan the website</Link></>}</p>
            : <ol>{items.slice(0, one ? 4 : 5).map((i, n) => <li key={`${i.clientId}:${i.key}`}>
              <Link href={queueHref(i.clientId)} className={`seo-top-row is-${i.priority}`}>
                <span className="queue-rank" aria-hidden="true">{n + 1}</span>
                <span className="min-w-0 flex-1"><span className="seo-top-title">{i.title}</span><span className="seo-top-meta">{KIND_LABEL[i.kind]}{one ? "" : ` · ${i.clientName}`}</span></span>
                <span className="queue-gain">{gainText(i)}</span>
              </Link>
            </li>)}</ol>}
        </section>}
      </div>

      {one && <section className="seo-top" aria-labelledby="seo-changes-title">
        <div className="seo-top-head"><h2 id="seo-changes-title">What recent changes did</h2>{releases.length > 0 && <Link href="/seo/changes" className="link text-sm">All results →</Link>}</div>
        {!releases.length ? <p className="text-sm text-slate-500">No page changes yet. Each change is compared with the four weeks before it, once four weeks have passed.</p>
          : <ul className="seo-results">{releases.map((r) => {
            const result = r.result as { verdict?: string; after?: { clicks?: number } } | null;
            const l = releaseLine({ url: r.url, changedOn: r.changedOn, freezeUntil: r.freezeUntil, ended: !!r.endedAt, endReason: r.endReason, before: (r.baseline as { clicks?: number } | null)?.clicks ?? null, after: result?.after?.clicks ?? null, verdict: result?.verdict ?? null }, today(), shortDay);
            return <li key={r.id}><strong>{pagePath(r.url)}</strong><span>changed {shortDay(r.changedOn)}</span><Badge tone={l.tone}>{l.label}</Badge><span className="seo-result-text">{l.text}</span></li>;
          })}</ul>}
      </section>}

      {byClient.length > 0 && <section className="seo-top" aria-labelledby="seo-clients-title">
        <div className="seo-top-head"><h2 id="seo-clients-title">By client</h2><span className="text-xs text-slate-500">Approvals first, then high-priority work</span></div>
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
      </section>}

      {one && <ThisWeek clientId={one.id} />}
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
    {open.map((a) => <p key={a.id} className={a.severity === "critical" ? "is-critical" : undefined}><span>{clients.length > 1 && <strong>{name.get(a.clientId)}: </strong>}{a.message}</span><small>since {prettyDate(a.day)}</small><Link href={`/dashboard?${new URLSearchParams({ tab: "alerts", client: a.clientId })}`} className="link">Open alert</Link></p>)}
  </section>;
}
