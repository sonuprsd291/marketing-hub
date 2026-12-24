import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ArrowRight } from "lucide-react";
import { and, desc, eq, gte, inArray, ne } from "drizzle-orm";
import { db, alerts, metricsDaily, seoChanges, type Client } from "@/lib/db";
import { changeResults } from "@/lib/onpage/scores";
import { inboxCounts } from "@/lib/inbox";
import { seoQueue } from "@/lib/seo-queue";
import { KIND_LABEL, gainText } from "@/lib/seo-queue-rules";
import { prettyDate } from "@/lib/dates";
import { MIN_IMPRESSIONS, TOO_LITTLE, TRAFFIC_ALERTS, addWindows, windowOf } from "@/lib/seo-number-rules";
import { num } from "@/lib/format";
import { SEO_STAGES, stageTools, toolHref, seoNextStep, type SeoStageKey } from "@/lib/seo-workflow";
import { scanLogs } from "@/lib/scan-log";
import { scanText } from "@/lib/scan-rules";
import { ThisWeek } from "@/components/this-week";

const nowMs = () => Date.now();
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);
type Tone = "next" | "attention" | "ok" | "idle";
const TONE_LABEL: Record<Tone, string> = { next: "Do this next", attention: "Needs you", ok: "Up to date", idle: "Nothing yet" };

/** SEO overview: the one thing to do next, the four steps, and the top of the to-do list. */
/** The numbers at a glance. Not steps: the SEO steps are the four phases in components/seo-sop.tsx. */
const CARD_TITLE: Record<SeoStageKey, string> = { check: "Clicks from Google", work: "To-do list", approve: "Waiting for approval", results: "Results" };

export async function SeoHome({ clients }: { clients: Client[] }) {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return null;
  const one = clients.length === 1 ? clients[0] : null;
  const connected = clients.filter((c) => c.gscSiteUrl).map((c) => c.id);
  const [logs, changes, inbox, queue, days] = await Promise.all([
    scanLogs(ids),
    db.select().from(seoChanges).where(and(inArray(seoChanges.clientId, ids), ne(seoChanges.status, "rejected"), gte(seoChanges.createdAt, daysAgo(90)))),
    inboxCounts(ids),
    seoQueue(clients),
    connected.length ? db.select({ clientId: metricsDaily.clientId, date: metricsDaily.date, clicks: metricsDaily.clicks, impressions: metricsDaily.impressions, positionSum: metricsDaily.positionSum }).from(metricsDaily).where(and(eq(metricsDaily.source, "gsc"), inArray(metricsDaily.clientId, connected), gte(metricsDaily.date, daysAgo(70).toISOString().slice(0, 10)))) : [],
  ]);
  const now = new Date(nowMs()), scans = new Map(ids.map((id) => [id, scanText(logs.get(id)!, now)])), everScanned = [...scans.values()].some((s) => s.scanned);
  // The last 7 days next to the last 30, both ending on each site's newest day with data, so a fresh drop shows.
  const windows = connected.map((id) => { const mine = days.filter((d) => d.clientId === id), end = mine.reduce((a, d) => (d.date > a ? d.date : a), ""); return { week: end ? windowOf(mine, end, 7) : null, month: end ? windowOf(mine, end, 30) : null }; });
  const week = addWindows(windows.map((w) => w.week)), month = addWindows(windows.map((w) => w.month));
  const verified = changes.filter((c) => c.status === "verified").length;
  const results = changeResults(changes);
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

  const card: Record<SeoStageKey, { value: React.ReactNode; caption: string; tone: Tone }> = {
    check: !connected.length ? { value: "Not connected", caption: "Search Console isn't connected yet, so clicks are unknown.", tone: "attention" }
      : !days.length ? { value: "Collecting", caption: "Search Console is connected. The first numbers arrive with the next daily sync.", tone: "idle" }
      : { value: <span className="seo-two">{([["Last 7 days", week], ["Last 30 days", month]] as const).map(([label, w]) => <span key={label}><small>{label}</small>{w ? <b>{num(w.clicks)}{w.change !== null && <i className={w.change < 0 ? "trend-bad" : "trend-good"}>{w.change > 0 ? "+" : ""}{w.change}%</i>}</b> : <b className="is-few">{TOO_LITTLE}</b>}</span>)}</span>,
        caption: `Clicks, each against the same number of days before${(week ?? month) ? ` · data to ${prettyDate((week ?? month)!.end)}` : ""}${week?.change === null || month?.change === null ? ` · no % when there were under ${MIN_IMPRESSIONS} clicks or missing days before` : ""}`, tone: week?.change != null && week.change < -10 ? "attention" : "ok" },
    work: !everScanned && !items.length ? { value: "—", caption: "Scan the website to fill your to-do list", tone: "attention" }
      : { value: String(items.length), caption: `things to do · ${high} high priority${queue.onTheWay ? ` · ${queue.onTheWay} already on the way` : ""}${one ? ` · website ${scans.get(one.id)!.text.toLowerCase()}` : ""}`, tone: high ? "attention" : items.length ? "idle" : "ok" },
    approve: { value: String(toApprove), caption: toApprove === 1 ? "website change waiting for you" : "website changes waiting for you", tone: toApprove ? "attention" : "ok" },
    results: results.pages
      ? { value: `${results.improved} up · ${results.worse} down`, caption: `of ${results.pages} measured page${results.pages === 1 ? "" : "s"}, compared with the rest of the site${results.compared ? ` (${results.clicks >= 0 ? "+" : ""}${results.clicks} clicks beyond the site’s own trend)` : ""} · ${verified} verified live in 90 days`, tone: "ok" }
      : { value: String(verified), caption: "changes verified live in 90 days · clicks are measured 28 days after a fix goes live", tone: verified ? "ok" : "idle" },
  };
  const nextIndex = SEO_STAGES.findIndex((s) => s.key === next.stage);
  const byClient = one ? [] : clients.map((c) => {
    const mine = items.filter((i) => i.clientId === c.id);
    return { c, n: mine.length, high: mine.filter((i) => i.priority === "high").length, waiting: inbox.websitePerClient.get(c.id) ?? 0, top: mine[0] };
  }).sort((a, b) => b.waiting - a.waiting || b.high - a.high || b.n - a.n);

  return (
    <div className="mb-6 space-y-5">
      {/* One client: the SEO steps card above says what to do next, so this block is for all clients only. */}
      {!one && <section className="seo-next" aria-labelledby="seo-next-title">
        <span className="seo-next-step">{CARD_TITLE[SEO_STAGES[nextIndex].key]}</span>
        <div className="min-w-0 flex-1">
          <h2 id="seo-next-title">{next.title}</h2>
          <p>{next.text}</p>
        </div>
        <Link href={next.href} className="btn-primary">{next.action} <ArrowRight size={14} aria-hidden="true" /></Link>
      </section>}

      <ol className="seo-stage-grid" aria-label="Search at a glance">
        {SEO_STAGES.map((s) => {
          const c = card[s.key], tone: Tone = !one && s.key === next.stage ? "next" : c.tone;
          const links = stageTools(s, one?.websiteType, Boolean(one)).filter((tool) => !tool.tool);
          return <li key={s.key} className={`seo-stage is-${tone}`}>
            <div className="seo-stage-head"><h3>{CARD_TITLE[s.key]}</h3><span className="seo-stage-tone">{TONE_LABEL[tone]}</span></div>
            <p className="seo-stage-text">{s.text}</p>
            <div className="seo-stage-value">{c.value}</div>
            <p className="seo-stage-caption">{c.caption}</p>
            <ul className="seo-stage-tools">
              {links.map((tool) => <li key={tool.slug}><Link href={toolHref(tool)}>{tool.label} <ArrowRight size={12} aria-hidden="true" /></Link></li>)}
              {s.key === "results" && <li><Link href="/seo/reports">{SEO_PAGE.reports} <ArrowRight size={12} aria-hidden="true" /></Link></li>}
            </ul>
          </li>;
        })}
      </ol>


      {items.length > 0 && <section className="seo-top" aria-labelledby="seo-top-title">
        <div className="seo-top-head"><h2 id="seo-top-title">Top of your to-do list</h2><Link href="/seo/queue" className="link text-sm">See all {items.length} →</Link></div>
        <ol>{items.slice(0, 5).map((i, n) => <li key={`${i.clientId}:${i.key}`}>
          <Link href={queueHref(i.clientId)} className={`seo-top-row is-${i.priority}`}>
            <span className="queue-rank" aria-hidden="true">{n + 1}</span>
            <span className="min-w-0 flex-1"><span className="seo-top-title">{i.title}</span><span className="seo-top-meta">{KIND_LABEL[i.kind]}{one ? "" : ` · ${i.clientName}`}</span></span>
            <span className="queue-gain">{gainText(i)}</span>
          </Link>
        </li>)}</ol>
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
