import Link from "@/components/client-link";
import { ArrowRight } from "lucide-react";
import { and, count, gte, inArray, ne } from "drizzle-orm";
import { db, seoChanges, seoIssues, type Client } from "@/lib/db";
import { changeResults } from "@/lib/onpage/scores";
import { inboxCounts } from "@/lib/inbox";
import { seoQueue } from "@/lib/seo-queue";
import { KIND_LABEL, gainText } from "@/lib/seo-queue-rules";
import { totalsByClient, addTotals, emptyTotals, derived } from "@/lib/metrics";
import type { Range } from "@/lib/dates";
import { prettyRange } from "@/lib/dates";
import { num } from "@/lib/format";
import { SEO_STAGES, SEARCH_GROUPS, groupTools, stageTools, toolHref, seoNextStep, type SeoStageKey } from "@/lib/seo-workflow";
import { ThisWeek } from "@/components/this-week";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);
type Tone = "next" | "attention" | "ok" | "idle";
const TONE_LABEL: Record<Tone, string> = { next: "Do this next", attention: "Needs you", ok: "Up to date", idle: "Nothing yet" };

/** SEO overview: the one thing to do next, the four steps, and the top of the to-do list. */
export async function SeoHome({ clients, range, previous }: { clients: Client[]; range: Range; previous: Range }) {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return null;
  const one = clients.length === 1 ? clients[0] : null;
  const connected = clients.filter((c) => c.gscSiteUrl).map((c) => c.id);
  const [everScanned, changes, inbox, queue, cur, prev] = await Promise.all([
    db.select({ n: count() }).from(seoIssues).where(inArray(seoIssues.clientId, ids)).then((r) => Number(r[0]?.n ?? 0) > 0),
    db.select().from(seoChanges).where(and(inArray(seoChanges.clientId, ids), ne(seoChanges.status, "rejected"), gte(seoChanges.createdAt, daysAgo(90)))),
    inboxCounts(ids),
    seoQueue(clients),
    connected.length ? totalsByClient("gsc", range, connected) : null,
    connected.length ? totalsByClient("gsc", previous, connected) : null,
  ]);
  const t = cur ? [...cur.values()].reduce(addTotals, emptyTotals()) : null;
  const p = prev ? [...prev.values()].reduce(addTotals, emptyTotals()) : null;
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
  const change = t && p && p.clicks ? Math.round(((t.clicks - p.clicks) / p.clicks) * 100) : null;

  const card: Record<SeoStageKey, { value: string; caption: string; tone: Tone }> = {
    check: t ? { value: num(t.clicks), caption: `clicks from Google · ${prettyRange(range)}${change !== null ? ` (${change >= 0 ? "+" : ""}${change}%)` : ""} · avg position ${derived(t).position.toFixed(1)}`, tone: change !== null && change < -10 ? "attention" : "ok" }
      : { value: "—", caption: "Search Console isn't connected yet", tone: "attention" },
    work: !everScanned && !items.length ? { value: "—", caption: "Scan the website to fill your to-do list", tone: "attention" }
      : { value: String(items.length), caption: `things to do · ${high} high priority${queue.onTheWay ? ` · ${queue.onTheWay} already on the way` : ""}`, tone: high ? "attention" : items.length ? "idle" : "ok" },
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
      <section className="seo-next" aria-labelledby="seo-next-title">
        <span className="seo-next-step">Step {nextIndex + 1} · {SEO_STAGES[nextIndex].label}</span>
        <div className="min-w-0 flex-1">
          <h2 id="seo-next-title">{next.title}</h2>
          <p>{next.text}</p>
        </div>
        <Link href={next.href} className="btn-primary">{next.action} <ArrowRight size={14} aria-hidden="true" /></Link>
      </section>

      <ol className="seo-stage-grid" aria-label="SEO steps">
        {SEO_STAGES.map((s, i) => {
          const c = card[s.key], tone: Tone = s.key === next.stage ? "next" : c.tone;
          const links = stageTools(s, one?.websiteType, Boolean(one)).filter((tool) => !tool.tool);
          return <li key={s.key} className={`seo-stage is-${tone}`}>
            <div className="seo-stage-head"><span className="seo-stage-num" aria-hidden="true">{i + 1}</span><h3>{s.label}</h3><span className="seo-stage-tone">{TONE_LABEL[tone]}</span></div>
            <p className="seo-stage-text">{s.text}</p>
            <div className="seo-stage-value">{c.value}</div>
            <p className="seo-stage-caption">{c.caption}</p>
            <ul className="seo-stage-tools">
              {links.map((tool) => <li key={tool.slug}><Link href={toolHref(tool)}>{tool.label} <ArrowRight size={12} aria-hidden="true" /></Link></li>)}
              {s.key === "results" && <li><Link href="/seo/reports">SEO report <ArrowRight size={12} aria-hidden="true" /></Link></li>}
            </ul>
          </li>;
        })}
      </ol>

      <section aria-labelledby="search-groups-title" style={{ paddingTop: 12 }}>
      <h2 id="search-groups-title" className="search-groups-title">Go straight to</h2>
      <nav className="search-groups" aria-label="Search sections">
        {SEARCH_GROUPS.map((g) => <Link key={g.key} href={toolHref(groupTools(g, one?.websiteType, Boolean(one))[0])} className="search-group-link">
          <strong>{g.label} <ArrowRight size={13} aria-hidden="true" /></strong><span>{g.text}</span>
        </Link>)}
      </nav>
      </section>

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
            <thead><tr><th scope="col">Client</th><th scope="col">To do</th><th scope="col">High priority</th><th scope="col">Waiting approval</th><th scope="col">Top job</th></tr></thead>
            <tbody>{byClient.map(({ c, n, high, waiting, top }) => <tr key={c.id}>
              <th scope="row"><Link href={`/seo?client=${c.id}`} className="link">{c.name}</Link>{!c.gscSiteUrl && <small className="block text-slate-500">Search Console not connected</small>}</th>
              <td><Link href={`/seo/queue?client=${c.id}`} className="link">{n}</Link></td>
              <td className={high ? "text-red-700 font-semibold" : ""}>{high}</td>
              <td>{waiting ? <Link href={`/inbox?tab=website&client=${c.id}`} className="link font-semibold">{waiting}</Link> : 0}</td>
              <td className="seo-client-top">{top ? top.title : <span className="text-slate-500">Nothing to do</span>}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>}

      {one && <ThisWeek clientId={one.id} />}
    </div>
  );
}
