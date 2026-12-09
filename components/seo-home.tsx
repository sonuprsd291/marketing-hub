import Link from "@/components/client-link";
import { ArrowRight } from "lucide-react";
import { and, count, gte, inArray, ne } from "drizzle-orm";
import { db, seoChanges, seoIssues, contentIdeas, type Client } from "@/lib/db";
import { healthScore, changeResults } from "@/lib/onpage/scores";
import { inboxCounts } from "@/lib/inbox";
import { totalsByClient, addTotals, emptyTotals, derived } from "@/lib/metrics";
import type { Range } from "@/lib/dates";
import { prettyRange } from "@/lib/dates";
import { num } from "@/lib/format";
import { SEO_STAGES, stageTools, toolHref, seoNextStep, type SeoStageKey } from "@/lib/seo-workflow";
import { ThisWeek } from "@/components/this-week";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);
type Tone = "next" | "attention" | "ok" | "idle";
const TONE_LABEL: Record<Tone, string> = { next: "Do this next", attention: "Needs you", ok: "Up to date", idle: "Nothing yet" };

/** SEO overview: the one thing to do next, then the five steps in order with each step's number and pages. */
export async function SeoHome({ clients, range, previous }: { clients: Client[]; range: Range; previous: Range }) {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return null;
  const one = clients.length === 1 ? clients[0] : null;
  const connected = clients.filter((c) => c.gscSiteUrl).map((c) => c.id);
  const [issues, everScanned, changes, inbox, articles, cur, prev] = await Promise.all([
    db.select({ kind: seoIssues.kind, source: seoIssues.source, severity: seoIssues.severity, status: seoIssues.status }).from(seoIssues).where(and(inArray(seoIssues.clientId, ids), inArray(seoIssues.status, ["open", "awaiting_approval"]))),
    db.select({ n: count() }).from(seoIssues).where(inArray(seoIssues.clientId, ids)).then((r) => Number(r[0]?.n ?? 0) > 0),
    db.select().from(seoChanges).where(and(inArray(seoChanges.clientId, ids), ne(seoChanges.status, "rejected"), gte(seoChanges.createdAt, daysAgo(90)))),
    inboxCounts(ids),
    db.select({ n: count() }).from(contentIdeas).where(and(inArray(contentIdeas.clientId, ids), inArray(contentIdeas.type, ["blog"]), ne(contentIdeas.status, "dismissed"), gte(contentIdeas.createdAt, daysAgo(7)))).then((r) => Number(r[0]?.n ?? 0)),
    connected.length ? totalsByClient("gsc", range, connected) : null,
    connected.length ? totalsByClient("gsc", previous, connected) : null,
  ]);
  const t = cur ? [...cur.values()].reduce(addTotals, emptyTotals()) : null;
  const p = prev ? [...prev.values()].reduce(addTotals, emptyTotals()) : null;
  const health = healthScore(issues);
  // A problem with a fix already drafted or approved is on its way; only untouched ones still need fixing.
  const toFix = issues.filter((i) => i.status === "open"), inHand = issues.length - toFix.length;
  const high = toFix.filter((i) => i.severity === "high").length;
  const verified = changes.filter((c) => c.status === "verified").length;
  const results = changeResults(changes);
  const toApprove = inbox.counts.website, suggestions = inbox.counts["seo-ideas"];
  const setupHref = one ? `/clients/${one.id}/edit#channels` : "/clients";
  const next = seoNextStep({ searchConsole: connected.length > 0, scanned: everScanned, toApprove, highIssues: high, openIssues: toFix.length, suggestions, articlesThisWeek: articles }, setupHref);
  const change = t && p && p.clicks ? Math.round(((t.clicks - p.clicks) / p.clicks) * 100) : null;

  const card: Record<SeoStageKey, { value: string; caption: string; tone: Tone }> = {
    check: t ? { value: num(t.clicks), caption: `clicks from Google · ${prettyRange(range)}${change !== null ? ` (${change >= 0 ? "+" : ""}${change}%)` : ""} · avg position ${derived(t).position.toFixed(1)}`, tone: "ok" }
      : { value: "—", caption: "Search Console isn't connected yet", tone: "attention" },
    fix: !everScanned ? { value: "—", caption: "The website hasn't been scanned yet", tone: "attention" }
      : { value: String(toFix.length), caption: `site problems to fix · ${high} high priority${inHand ? ` · ${inHand} fix${inHand === 1 ? "" : "es"} on the way` : ""} · health ${issues.length ? health.score : 100}/100${suggestions ? ` · ${suggestions} SEO ideas to review` : ""}`, tone: high || suggestions ? "attention" : toFix.length ? "idle" : "ok" },
    create: { value: String(articles), caption: articles === 1 ? "article started this week" : "articles started this week", tone: articles ? "ok" : "idle" },
    approve: { value: String(toApprove), caption: toApprove === 1 ? "website change waiting for you" : "website changes waiting for you", tone: toApprove ? "attention" : "ok" },
    results: results.pages
      ? { value: `${results.clicks >= 0 ? "+" : ""}${results.clicks}`, caption: `clicks per 28 days on ${results.pages} fixed page${results.pages === 1 ? "" : "s"} · ${verified} verified live in 90 days`, tone: "ok" }
      : { value: String(verified), caption: "changes verified live in 90 days · clicks are measured 28 days after a fix goes live", tone: verified ? "ok" : "idle" },
  };
  const nextIndex = SEO_STAGES.findIndex((s) => s.key === next.stage);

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
          const tools = stageTools(s, one?.websiteType, Boolean(one));
          return <li key={s.key} className={`seo-stage is-${tone}`}>
            <div className="seo-stage-head"><span className="seo-stage-num" aria-hidden="true">{i + 1}</span><h3>{s.label}</h3><span className="seo-stage-tone">{TONE_LABEL[tone]}</span></div>
            <p className="seo-stage-text">{s.text}</p>
            <div className="seo-stage-value">{c.value}</div>
            <p className="seo-stage-caption">{c.caption}</p>
            <ul className="seo-stage-tools">
              {tools.map((tool) => <li key={tool.slug}><Link href={toolHref(tool)}>{tool.label} <ArrowRight size={12} aria-hidden="true" /></Link></li>)}
              {s.key === "results" && <li><Link href="/seo/reports">SEO report <ArrowRight size={12} aria-hidden="true" /></Link></li>}
            </ul>
          </li>;
        })}
      </ol>

      {one && <ThisWeek clientId={one.id} />}
    </div>
  );
}
