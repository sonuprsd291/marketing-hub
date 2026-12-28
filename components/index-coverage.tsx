import { plannedPages } from "@/lib/planned-removals";
import { PLANNED_ADVICE } from "@/lib/planned-removals-rules";
import { SEO_PAGE } from "@/lib/seo-pages";
import { Fragment } from "react";
import { asc, eq } from "drizzle-orm";
import { ChooseClient } from "@/components/choose-client";
import Link from "@/components/client-link";
import { db, indexStatus, sitemapFiles, type IndexStatus, type SitemapFileRow } from "@/lib/db";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { getBingKey } from "@/lib/service-config";
import { REASONS, reasonInfo, stateWord, factAge, isPageUrl, summarize, sitemapProblems, familyOf, listedIn, type IndexState, type Reason, type Summary } from "@/lib/index-coverage-math";
import { savedProbe } from "@/lib/missing-page-check";
import { probeText, probeUnreliable } from "@/lib/missing-page-rules";
import { templateCounted } from "@/lib/content-text";
import { qualityReport, REASON_WORD, type LikelyReason } from "@/lib/content-quality-rules";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { AutoFilterForm } from "@/components/task-widgets";
import { Select } from "@/components/select";
import { ReportTools } from "@/components/channel-tools";
import { checkIndexing, checkOneUrl, readSitemaps, submitSitemap, makeIndexSheetLink, stopIndexSheetLink } from "@/app/(app)/seo/index-actions/actions";
import { sheetLink } from "@/lib/sheet-feed";
import { importFormula } from "@/lib/sheet-feed-math";
import { searchByPage } from "@/lib/index-coverage";
import { CRAWL, CRAWL_FILTERS, crawlVerdict, redirectNote, searchOverlap, urlKey, type CrawlVerdict } from "@/lib/crawl-math";

const PER_PAGE = 100;
const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";
const ist = (d: Date | null) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }) : "—");
const TONE: Record<IndexState, "green" | "red" | "gray" | "amber"> = { indexed: "green", not_indexed: "red", unchecked: "gray", error: "amber" };
type Engine = "google" | "bing";
const NAME = { google: "Google", bing: "Bing" } as const;
const view = (r: IndexStatus, e: Engine) => (e === "bing" ? { state: r.bingState, reason: r.bingReason } : { state: r.state, reason: r.reason });
const reasonLabel = (e: Engine, x: { state: string; reason: string }) => ((x.state === "indexed" || x.state === "not_indexed") && x.reason in REASONS ? reasonInfo(e, x.reason as Reason).label : "");
const badge = (e: Engine, state: string) => <Badge tone={e === "bing" && state === "not_indexed" ? "amber" : TONE[state as IndexState] ?? "gray"}>{stateWord(e, state)}</Badge>;
const nowMs = () => Date.now();
const num = (n: number) => n.toLocaleString("en-IN");
/** Filters beyond the index status: the Hub's own page check and the sitemap against Google search. */
const EXTRA: Record<string, string> = { redirect: "Redirects", home: "Sent to the homepage", broken: "Broken or failing", noindex: "Marked noindex", canonical: "Canonical points elsewhere", nosearch: "In sitemap, no search impressions", outside: "In search, not in sitemap", manual: "Added by hand" };

/** Every sitemap page: what Google said about it, whether Bing opened it, and the Hub's own check, with the dates. */
export async function IndexCoverage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const title = SEO_PAGE.indexing;
  if (!client) return <><PageHeader title={title} description="Which sitemap pages Google has indexed, which ones Bing has opened, and what is wrong with the others." /><ChooseClient path="/seo/indexing" why="Index coverage checks one website at a time." /></>;
  const [everything, bingKey, files, search, probe] = await Promise.all([db.select().from(indexStatus).where(eq(indexStatus.clientId, client.id)).orderBy(asc(indexStatus.url)), getBingKey(), db.select().from(sitemapFiles).where(eq(sitemapFiles.clientId, client.id)).orderBy(asc(sitemapFiles.url)), searchByPage(client.id), savedProbe(client)]);
  // Pictures, PDFs and feeds are not pages: they have no place in page results.
  const all = everything.filter((r) => isPageUrl(r.url)), fileCount = everything.filter((r) => !isPageUrl(r.url) && (r.inSitemap || r.origin !== "sitemap")).length, now = new Date(nowMs());
  const listed = all.filter((r) => r.inSitemap), extraRows = all.filter((r) => !r.inSitemap && r.origin !== "sitemap"), removed = all.filter((r) => !r.inSitemap && r.origin === "sitemap").length;
  const watched = [...listed, ...extraRows], sn = (r: IndexStatus) => search.get(urlKey(r.url));
  const verdict = new Map(watched.map((r) => [r.id, crawlVerdict(r.url, r.crawl)]));
  const tpl = templateCounted(watched.filter((r) => r.crawl).map((r) => ({ url: r.url, words: r.crawl!.words, hash: r.crawl!.textHash })));
  const overlap = searchOverlap(listed.map((r) => r.url), search);
  const qr = qualityReport(listed.filter((r) => r.crawl?.status === 200 && !r.crawl.hops?.length).map((r) => ({ url: r.url, title: r.crawl!.title, h1: r.crawl!.h1, words: r.crawl!.words, noindex: r.crawl!.noindex, canonical: r.crawl!.canonical, template: tpl.has(r.url), googleReason: r.reason })));
  const likely = new Map(qr.notIndexed.map((n) => [n.url, n.reason]));
  const qrCount = qr.duplicateTitles.length + qr.duplicateH1s.length + qr.slugCopies.length + qr.titleMismatches.length;
  const extraOf: Record<string, (r: IndexStatus) => boolean> = {
    ...Object.fromEntries(Object.entries(CRAWL_FILTERS).map(([k, vs]) => [k, (r: IndexStatus) => vs.includes(verdict.get(r.id) as CrawlVerdict)])),
    nosearch: (r) => r.inSitemap && !sn(r)?.impressions, outside: (r) => !r.inSitemap && r.origin === "search", manual: (r) => !r.inSitemap && r.origin === "manual",
  };
  const extraCount = Object.fromEntries(Object.keys(EXTRA).map((k) => [k, watched.filter(extraOf[k]).length]));
  const crawled = watched.filter((r) => r.crawledAt).length, lastFetch = watched.reduce<Date | null>((m, r) => (r.crawledAt && (!m || r.crawledAt > m) ? r.crawledAt : m), null);
  const sum: Record<Engine, Summary> = { google: summarize(listed.map((r) => view(r, "google"))), bing: summarize(listed.map((r) => view(r, "bing"))) };
  const engine: Engine = one(sp.engine) === "bing" ? "bing" : "google", s = sum[engine];
  const nowhere = listed.filter((r) => r.state === "not_indexed" && r.bingState === "not_indexed").length;
  const sitemap = one(sp.sitemap) ?? "", family = new Set(sitemap ? familyOf(files, sitemap) : []);
  const state = one(sp.state) ?? "all", reason = one(sp.reason) ?? "", q = (one(sp.q) ?? "").trim().toLowerCase(), showRemoved = one(sp.removed) === "1";
  const extra = EXTRA[state] ? state : "";
  const inFile = (r: IndexStatus) => !sitemap || listedIn(r, family);
  const base = (showRemoved ? all.filter((r) => !r.inSitemap && r.origin === "sitemap") : extra ? watched.filter(extraOf[extra]) : listed).filter(inFile), scope = listed.filter(inFile);
  const extraIn = (k: string) => sitemap ? watched.filter((r) => inFile(r) && extraOf[k](r)).length : extraCount[k];
  const ts = sitemap ? summarize(scope.map((r) => view(r, engine))) : s, tNowhere = sitemap ? scope.filter((r) => r.state === "not_indexed" && r.bingState === "not_indexed").length : nowhere;
  const choices = files.filter((f) => f.kind === "index" || f.kind === "urlset").map((f) => { const fam = new Set(familyOf(files, f.url)); return { url: f.url, n: listed.filter((r) => listedIn(r, fam)).length }; }).filter((x) => x.n > 0);
  const fileNames = (r: IndexStatus) => [...new Set([r.sitemap, ...(r.sitemaps ?? [])].filter(Boolean))].map(path);
  const rows = base.filter((r) => { const v = view(r, engine); return (state === "all" || extra || (state === "nowhere" ? r.state === "not_indexed" && r.bingState === "not_indexed" : v.state === state)) && (!reason || v.reason === reason) && (!q || r.url.toLowerCase().includes(q)); })
    .sort((a, b) => (extra === "outside" ? (sn(b)?.impressions ?? 0) - (sn(a)?.impressions ?? 0) : 0));
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)), page = Math.min(pages, Math.max(1, Number(one(sp.page)) || 1));
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const href = (x: Record<string, string>) => { const p = new URLSearchParams({ client: client.id, ...(engine !== "google" ? { engine } : {}), ...(state !== "all" ? { state } : {}), ...(reason ? { reason } : {}), ...(q ? { q } : {}), ...(showRemoved ? { removed: "1" } : {}), ...(sitemap ? { sitemap } : {}), ...x }); for (const [k, v] of [...p]) if (!v) p.delete(k); return `/seo/indexing?${p}`; };
  const lastCheck = listed.reduce<Date | null>((m, r) => { for (const d of [r.checkedAt, r.bingCheckedAt]) if (d && (!m || d > m)) m = d; return m; }, null);
  const planned = await plannedPages(client.id);
  const hid = <input type="hidden" name="clientId" value={client.id} />;
  const csv: (string | number)[][] = [["URL", "Google status", "Google reason", "Google says", "Google last visit", "Google checked", "Bing", "Bing details", "Bing HTTP", "Bing discovered", "Bing last crawled", "Bing checked", "Google canonical", "Declared canonical", "In sitemap", "Sitemap files", "Found from", "Page check", "HTTP status", "Redirects to", "Title", "Meta description", "H1", "Canonical on page", "Robots", "Words", "Response ms", "Fetched", "Search impressions (90 days)", "Search clicks (90 days)"],
    ...rows.map((r) => { const g = view(r, "google"), b = view(r, "bing"), c = r.crawl, v = verdict.get(r.id); const d = (x: Date | null) => x?.toISOString().slice(0, 10) ?? ""; return [r.url, stateWord("google", g.state), reasonLabel("google", g), r.coverage, d(r.lastCrawl), d(r.checkedAt), stateWord("bing", b.state), reasonLabel("bing", b) || r.bingNote, r.bingHttp ?? "", d(r.bingDiscovered), d(r.bingCrawl), d(r.bingCheckedAt), r.googleCanonical, r.userCanonical, r.inSitemap ? "yes" : "no", fileNames(r).join(" | "), r.origin === "search" ? "Google search" : r.origin === "manual" ? "Added by hand" : "Sitemap", v ? CRAWL[v].label : "", c?.status ?? "", c?.hops.length ? c.finalUrl : "", c?.title ?? "", c?.description ?? "", c?.h1 ?? "", c?.canonical ?? "", c?.robots ?? "", c?.words ?? "", c?.ms ?? "", d(r.crawledAt), sn(r)?.impressions ?? 0, sn(r)?.clicks ?? 0]; })];
  const tabs: [string, string, number][] = [["all", "All", scope.length], ["indexed", stateWord(engine, "indexed"), ts.indexed], ["not_indexed", stateWord(engine, "not_indexed"), ts.notIndexed], ["unchecked", "Not checked yet", ts.unchecked], ...(ts.errors ? [["error", "Couldn't check", ts.errors] as [string, string, number]] : []), ...(tNowhere ? [["nowhere", "Not indexed by Google, not opened by Bing", tNowhere] as [string, string, number]] : [])];
  const pct = (x: Summary) => (x.percent === null ? "Nothing checked yet" : `${x.percent}% of checked pages`);

  return (
    <>
      <PageHeader title={title} description={`${client.name} · Every page in the sitemap, checked with Google Search Console (URL Inspection) and Bing Webmaster. Read-only: nothing on the website changes.`}
        actions={client.website ? <div className="flex flex-wrap gap-2">
          {(sum.google.notIndexed > 0 || sum.bing.notIndexed > 0) && <form action={checkIndexing}>{hid}<input type="hidden" name="only" value="not_indexed" /><SubmitButton className="btn" pendingText="Rechecking…">Recheck not indexed</SubmitButton></form>}
          <form action={readSitemaps}>{hid}<SubmitButton className="btn" pendingText="Reading sitemaps…">Check sitemaps</SubmitButton></form>
          <form action={checkIndexing}>{hid}<SubmitButton className="btn btn-primary" pendingText="Reading sitemap, fetching pages and checking with Google and Bing… (up to 4 min)">{all.length ? "Check now" : "Read sitemap and check"}</SubmitButton></form>
        </div> : undefined} />
      <Flash sp={sp} />
      {(!client.gscSiteUrl || !bingKey) && <div role="note" className="setup-notice"><span><strong>{!client.gscSiteUrl && !bingKey ? "Neither Search Console nor Bing Webmaster is connected." : !client.gscSiteUrl ? "Search Console isn't connected for this client, so Google status can't be checked." : "Bing Webmaster isn't connected, so Bing status can't be checked."}</strong></span><Link href={!client.gscSiteUrl ? `/clients/${client.id}/edit` : "/settings"} className="btn btn-sm">{!client.gscSiteUrl ? "Open client" : "Open settings"}</Link></div>}
      {probeUnreliable(probe) && <div role="note" className="setup-notice"><span><strong>Broken pages may be missed.</strong> {probeText(probe)}</span></div>}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Card title="Sitemap pages"><div className="text-2xl font-semibold">{listed.length}</div><p className="text-xs text-gray-500">{fileCount ? `${fileCount} file${fileCount === 1 ? "" : "s"} (pictures, documents) left out` : removed ? `${removed} removed from sitemap since` : client.sitemapUrl ? "From the client's sitemap" : "From /sitemap.xml and robots.txt"}</p></Card>
        {(["google", "bing"] as const).map((e) => sum[e].indexed + sum[e].notIndexed === 0 ? <Card key={e} title={e === "google" ? "Google index" : "Opened by Bing"}><div className="text-lg font-semibold text-gray-700">{(e === "google" ? client.gscSiteUrl : bingKey) ? "Not checked yet" : "Not connected"}</div><p className="text-xs text-gray-500">{(e === "google" ? client.gscSiteUrl : bingKey) ? "The numbers appear after the first check." : "Unknown, not 0."}</p></Card> : <Card key={e} title={e === "google" ? "Google index" : "Opened by Bing"}><div className="flex items-baseline gap-2"><span className="text-2xl font-semibold text-emerald-700">{sum[e].indexed}</span><span className="text-sm text-gray-500">{e === "google" ? "indexed" : "opened"}</span><span className="ml-2 text-2xl font-semibold text-red-700">{sum[e].notIndexed}</span><span className="text-sm text-gray-500">not</span></div><p className="text-xs text-gray-500">{pct(sum[e])}{sum[e].unchecked + sum[e].errors ? ` · ${sum[e].unchecked + sum[e].errors} not checked yet` : ""}</p></Card>)}
        <Card title="Neither of them"><div className="text-2xl font-semibold text-red-700">{lastCheck ? nowhere : "—"}</div><p className="text-xs text-gray-500">Last check: {lastCheck ? lastCheck.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "never"}</p></Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Sitemap vs Google search · last 90 days">
          {search.size ? <div className="grid grid-cols-3 gap-3 text-sm">
            <Link href={href({ state: "", reason: "", page: "", removed: "" })} className="rounded-lg border border-gray-100 p-2 hover:bg-gray-50"><div className="text-xl font-semibold text-emerald-700">{num(overlap.both)}</div><p className="text-xs text-gray-600">sitemap pages shown in search</p></Link>
            <Link href={href({ state: "nosearch", reason: "", page: "", removed: "" })} className="rounded-lg border border-gray-100 p-2 hover:bg-gray-50"><div className="text-xl font-semibold text-amber-700">{num(overlap.sitemapOnly)}</div><p className="text-xs text-gray-600">sitemap pages with no impressions</p></Link>
            <Link href={href({ state: "outside", reason: "", page: "", removed: "" })} className="rounded-lg border border-gray-100 p-2 hover:bg-gray-50"><div className="text-xl font-semibold text-blue-700">{num(overlap.searchOnly)}</div><p className="text-xs text-gray-600">shown in search, not in sitemap · {num(overlap.searchOnlyImpressions)} impressions</p></Link>
          </div> : <p className="text-sm text-gray-600">{client.gscSiteUrl ? "No Search Console data stored yet. It fills in after the next daily sync." : "Connect Search Console to compare the sitemap with what Google shows in search."}</p>}
        </Card>
        <Card title="Page check · the Hub fetches each page">
          {crawled ? <><div className="grid grid-cols-4 gap-3 text-sm">
            {([["", "Open normally", watched.filter((r) => verdict.get(r.id) === "ok").length, "text-emerald-700"], ["redirect", "Redirect", extraCount.redirect, "text-amber-700"], ["broken", "Broken or failing", extraCount.broken, "text-red-700"], ["noindex", "Noindex", extraCount.noindex, "text-red-700"]] as const).map(([k, label, n, tone]) =>
              <Link key={label} href={href({ state: k, reason: "", page: "", removed: "" })} className="rounded-lg border border-gray-100 p-2 hover:bg-gray-50"><div className={`text-xl font-semibold ${tone}`}>{num(n)}</div><p className="text-xs text-gray-600">{label}</p></Link>)}
          </div><p className="mt-2 text-xs text-gray-500">{num(crawled)} of {num(watched.length)} pages fetched · last {lastFetch ? lastFetch.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "never"}. {!probeUnreliable(probe) && probeText(probe)}</p></>
            : <p className="text-sm text-gray-600">Not run yet. <strong>Check now</strong> fetches every page to find redirects, broken pages, noindex tags and canonicals.</p>}
        </Card>
      </div>

      <Sitemaps files={files} pages={listed} clientId={client.id} googleOn={!!client.gscSiteUrl} bingOn={!!bingKey} active={sitemap} />

      <SheetLink clientId={client.id} />

      <nav className="mt-6 flex flex-wrap gap-1.5" aria-label="Search engine">
        {(["google", "bing"] as const).map((e) => <Link key={e} href={href({ engine: e === "google" ? "" : e, state: "", reason: "", page: "" })} className={`btn ${engine === e ? "btn-primary" : ""}`}>{NAME[e]}{sum[e].indexed + sum[e].notIndexed ? <> · {sum[e].indexed} {e === "google" ? "indexed" : "opened"} · {sum[e].notIndexed} not</> : " · not checked yet"}</Link>)}
      </nav>

      {s.reasons.length > 0 && <Card title={engine === "google" ? "What Google says about the pages" : "What Bing knows about the pages"} className="mt-3">
        <ul className="divide-y divide-gray-100 text-sm">
          {s.reasons.map(({ reason: r, count }) => {
            const ok = r === "indexed" || r === "indexed_warning";
            return <li key={r} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <div className="min-w-0 max-w-3xl"><Link href={href({ state: ok ? "indexed" : "not_indexed", reason: r, page: "", removed: "" })} className="font-medium text-gray-900 hover:underline">{reasonInfo(engine, r).label}</Link><p className="text-xs text-gray-600">{reasonInfo(engine, r).advice}</p></div>
              <Badge tone={r === "indexed" ? "green" : ok ? "amber" : "red"}>{count} page{count === 1 ? "" : "s"}</Badge>
            </li>;
          })}
        </ul>
        {engine === "bing" && <p className="mt-2 text-xs text-gray-500">Bing doesn&apos;t tell the Hub whether a page is in its index, only when it opened the page and the answer it got. So nothing here is called &ldquo;indexed&rdquo; for Bing.</p>}
      </Card>}

      {(qrCount > 0 || qr.notIndexed.length > 0) && <Card title="Content problems · from the page check" className="mt-3">
        <div className="space-y-3 text-sm">
          {qr.notIndexed.length > 0 && <div><p className="font-medium text-gray-900">The Hub&apos;s guess for {qr.notIndexed.length} &ldquo;crawled, not indexed&rdquo; page{qr.notIndexed.length === 1 ? "" : "s"}</p><p className="text-xs text-gray-600">Google doesn&apos;t say why it leaves a page out. Where the Hub found a fault on the page, that is its best guess. Where it found none, the reason is unknown.</p>
            <ul className="mt-1 flex flex-wrap gap-1.5">{Object.entries(qr.reasonCounts).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([k, n]) => <li key={k}><Badge tone={k === "unknown" ? "gray" : "amber"}>{n} {REASON_WORD[k as LikelyReason["code"]]}</Badge></li>)}</ul></div>}
          {qr.duplicateTitles.length > 0 && <div><p className="font-medium text-gray-900">Same title on several pages</p><ul className="text-xs text-gray-600">{qr.duplicateTitles.slice(0, 5).map((g) => <li key={g.text}>&ldquo;{g.text}&rdquo; on {g.urls.length} pages: {g.urls.slice(0, 3).map(path).join(", ")}{g.urls.length > 3 ? "…" : ""}</li>)}</ul></div>}
          {qr.duplicateH1s.length > 0 && <div><p className="font-medium text-gray-900">Same H1 on several pages</p><ul className="text-xs text-gray-600">{qr.duplicateH1s.slice(0, 5).map((g) => <li key={g.text}>&ldquo;{g.text}&rdquo; on {g.urls.length} pages{g.urls.length >= listed.length / 2 ? " (looks like the site name is the H1 on every page)" : ""}</li>)}</ul></div>}
          {qr.slugCopies.length > 0 && <div><p className="font-medium text-gray-900">Copied pages</p><ul className="text-xs text-gray-600">{qr.slugCopies.slice(0, 8).map((x) => <li key={x.copy}>{path(x.copy)} copies {path(x.original)}: redirect it to the original or delete it.</li>)}</ul></div>}
          {qr.titleMismatches.length > 0 && <div><p className="font-medium text-gray-900">Titles that don&apos;t match the page</p><ul className="text-xs text-gray-600">{qr.titleMismatches.slice(0, 8).map((x) => <li key={x.url}>{path(x.url)}: &ldquo;{x.title}&rdquo;</li>)}</ul><p className="text-xs text-gray-500">The title shares no word with the page address, so it was probably copied from another page.</p></div>}
        </div>
      </Card>}

      <Card id="pages" padded={false} className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
          <nav className="flex flex-wrap gap-1.5 text-sm" aria-label="Filter by status">
            {tabs.map(([k, label, n]) => <Link key={k} href={href({ state: k === "all" ? "" : k, reason: "", page: "", removed: "" })} className={`btn btn-sm ${!showRemoved && state === k && !reason ? "btn-primary" : ""}`}>{k === "all" || k === "nowhere" ? label : `${NAME[engine]}: ${label}`} · {n}</Link>)}
            {removed > 0 && <Link href={href({ state: "", reason: "", page: "", removed: "1" })} className={`btn btn-sm ${showRemoved ? "btn-primary" : ""}`}>Removed from sitemap · {removed}</Link>}
          </nav>
          <nav className="flex w-full flex-wrap gap-1.5 text-sm" aria-label="Page check and search">
            {Object.entries(EXTRA).filter(([k]) => extraIn(k) > 0 || state === k).map(([k, label]) => <Link key={k} href={href({ state: k, reason: "", page: "", removed: "" })} className={`btn btn-sm ${!showRemoved && state === k ? "btn-primary" : ""}`}>{label} · {num(extraIn(k))}</Link>)}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <AutoFilterForm action="/seo/indexing" className="flex flex-wrap gap-1.5"><input type="hidden" name="client" value={client.id} />{engine !== "google" && <input type="hidden" name="engine" value={engine} />}{state !== "all" && <input type="hidden" name="state" value={state} />}{reason && <input type="hidden" name="reason" value={reason} />}{showRemoved && <input type="hidden" name="removed" value="1" />}
              {choices.length > 1 && <Select key={sitemap} name="sitemap" defaultValue={sitemap} className="input w-56 py-1.5" aria-label="Filter by sitemap" menuLabel="Sitemap" searchable={choices.length > 8}><option value="">All sitemaps · {listed.length}</option>{choices.map((c) => <option key={c.url} value={c.url}>{path(c.url)} · {c.n}</option>)}</Select>}
              {choices.length <= 1 && sitemap && <input type="hidden" name="sitemap" value={sitemap} />}
              <input name="q" defaultValue={q} placeholder="Filter URLs…" className="input w-44 py-1.5" aria-label="Filter URLs" /></AutoFilterForm>
            <form action={checkOneUrl} className="flex gap-1.5">{hid}<input name="url" type="url" required placeholder="https://… check one page now" className="input w-64 py-1.5" aria-label="Page address to check now" /><SubmitButton className="btn btn-sm" pendingText="Checking…">Check page</SubmitButton></form>
            {rows.length > 0 && <ReportTools rows={csv} name={`index-coverage-${client.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`} />}
          </div>
        </div>
        {sitemap && <p className="border-b border-gray-100 px-4 py-2 text-xs text-gray-600">Sitemap: <strong className="break-all">{path(sitemap)}</strong> · {base.length} page{base.length === 1 ? "" : "s"} · <Link href={href({ sitemap: "", page: "" })} className="text-blue-700 hover:underline">all sitemaps</Link></p>}
        {extra && <p className="border-b border-gray-100 px-4 py-2 text-xs text-gray-600"><strong>{EXTRA[extra]}</strong>{extra === "outside" ? ": Google shows these addresses in search but the sitemap doesn't list them. Add the real pages to the sitemap; if they are old or duplicate addresses, redirect them." : extra === "nosearch" ? ": listed in the sitemap but not shown in Google search in the last 90 days. Check they are indexed, then improve or merge thin pages." : extra === "manual" ? ": pages checked by hand that aren't in the sitemap." : `: ${CRAWL[CRAWL_FILTERS[extra][0]].advice}`} · <Link href={href({ state: "", page: "" })} className="text-blue-700 hover:underline">clear</Link></p>}
        {reason && <p className="border-b border-gray-100 px-4 py-2 text-xs text-gray-600">Showing {NAME[engine]}: <strong>{reasonInfo(engine, reason as Reason).label}</strong> · <Link href={href({ reason: "", page: "" })} className="text-blue-700 hover:underline">clear</Link></p>}
        {!shown.length ? <div className="p-5"><Empty title={all.length ? "No pages here" : "No sitemap pages yet"}>{all.length ? "Try another filter." : client.gscSiteUrl || bingKey ? "Press “Read sitemap and check” to load every sitemap page and check it with Google and Bing." : "Connect Search Console or Bing Webmaster first."}</Empty></div> :
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Page</th><th className="px-2 py-2">Google</th><th className="px-2 py-2">Bing</th><th className="px-2 py-2 whitespace-nowrap">Page check</th><th className="px-2 py-2 whitespace-nowrap text-right">Search · 90d</th><th className="px-4 py-2 whitespace-nowrap">Last visit</th></tr></thead>
            <tbody>{shown.map((r) => {
              const g = view(r, "google"), b = view(r, "bing");
              return <tr key={r.id} className="border-t border-gray-100 align-top">
                <td className="max-w-md px-4 py-2"><a href={r.url} target="_blank" rel="noreferrer noopener" className="break-all text-gray-900 hover:underline">{path(r.url)}</a>{!r.inSitemap && r.origin !== "sitemap" && <> <Badge tone="blue">{r.origin === "search" ? "Not in sitemap" : "Added by hand"}</Badge></>}{!sitemap && choices.length > 1 && fileNames(r).length > 0 && <p className="break-all text-xs text-gray-400">{fileNames(r).join(", ")}</p>}{r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical && <p className="break-all text-xs text-amber-700">Google&apos;s canonical: {path(r.googleCanonical)}</p>}
                  {planned(r.url) && (["broken", "redirect_broken", "redirect_home"].includes(verdict.get(r.id) ?? "") || g.reason === "not_found" || b.reason === "not_found") && <p className="mt-0.5 text-xs text-gray-600">{PLANNED_ADVICE}</p>}
                  {r.crawl && <PageFacts r={r} template={tpl.has(r.url)} />}</td>
                <td className="px-2 py-2">{badge("google", g.state)}<p className="mt-0.5 text-xs text-gray-600" title={r.coverage}>{reasonLabel("google", g) || (g.state === "error" ? r.coverage : "")}</p><Checked at={r.checkedAt} state={g.state} now={now} />{engine === "google" && likely.has(r.url) && <p className="mt-0.5 max-w-[16rem] text-xs text-amber-800">{likely.get(r.url)!.code === "unknown" ? likely.get(r.url)!.text : <><strong>The Hub&apos;s guess:</strong> {likely.get(r.url)!.text}</>}</p>}</td>
                <td className="px-2 py-2">{badge("bing", b.state)}<p className="mt-0.5 text-xs text-gray-600">{reasonLabel("bing", b) || (b.state === "error" ? r.bingNote : "")}{r.bingHttp && r.bingHttp !== 200 ? ` · HTTP ${r.bingHttp}` : ""}</p><Checked at={r.bingCheckedAt} state={b.state} now={now} /></td>
                <td className="max-w-xs px-2 py-2">{(() => { const v = verdict.get(r.id); if (!v) return <span className="text-xs text-gray-400">Not fetched yet</span>; return <><Badge tone={CRAWL[v].tone}>{CRAWL[v].label}</Badge><p className="mt-0.5 break-words text-xs text-gray-600">{redirectNote(r.crawl, path) || (v === "canonical_elsewhere" ? `→ ${path(r.crawl!.canonical)}` : v === "unreachable" ? r.crawl!.error : r.crawl!.status !== 200 ? `HTTP ${r.crawl!.status}` : "")}</p></>; })()}</td>
                <td className="px-2 py-2 text-right text-xs whitespace-nowrap">{sn(r)?.impressions ? <>{num(sn(r)!.impressions)} impr.<br /><span className="text-gray-500">{num(sn(r)!.clicks)} clicks</span></> : <span className="text-gray-400">—</span>}</td>
                <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">Google: {r.lastCrawl ? ist(r.lastCrawl) : r.checkedAt ? "none on record" : "not known"}<br />Bing: {r.bingCrawl ? ist(r.bingCrawl) : r.bingCheckedAt ? "none on record" : "not known"}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        {pages > 1 && <div className="flex items-center justify-between border-t border-gray-100 p-3 text-xs text-gray-600"><span>{(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, rows.length)} of {rows.length}</span><span className="flex gap-1.5">{page > 1 && <Link href={href({ page: String(page - 1) })} className="btn btn-sm">← Previous</Link>}{page < pages && <Link href={href({ page: String(page + 1) })} className="btn btn-sm">Next →</Link>}</span></div>}
      </Card>
      <p className="mt-3 text-xs text-gray-500">Google allows about 2,000 checks a day per site and Bing limits API use, so large sitemaps fill in over a few days. Not-indexed pages are rechecked every 3 days, indexed pages every 14. To fix a page, use <Link href={`/seo/technical?client=${client.id}`} className="text-blue-700 hover:underline">Site problems</Link>, then request indexing in Search Console or resubmit to Bing there.</p>
    </>
  );
}

/** When the search engine was asked: an answer from long ago may no longer be true. */
function Checked({ at, state, now }: { at: Date | null; state: string; now: Date }) {
  const age = state === "unchecked" ? null : factAge(at, now);
  return age && <p className={`mt-0.5 text-xs ${age.old ? "text-amber-700" : "text-gray-400"}`}>{age.old ? `Old answer from ${age.text}, may have changed` : `Checked ${age.text}`}</p>;
}

/** What the Hub saw when it fetched the page: answer, title, description, H1, canonical, robots, words. */
function PageFacts({ r, template }: { r: IndexStatus; template?: boolean }) {
  const c = r.crawl!, len = (t: string) => (t ? ` (${t.length} characters)` : "");
  const facts: [string, string][] = [["Answer", `${c.status || "none"}${c.type ? ` · ${c.type}` : ""} · ${(c.ms / 1000).toFixed(1)}s${c.bytes ? ` · ${Math.round(c.bytes / 1024)} KB` : ""}`], ...(c.hops.length ? [["Redirects", [...c.hops.map((h) => `${path(h.url)} (${h.status})`), path(c.finalUrl)].join(" → ")] as [string, string]] : []),
    ["Title", (c.title || "missing") + len(c.title)], ["Meta description", (c.description || "missing") + len(c.description)], ["H1", c.h1 ? `${c.h1}${c.h1Count > 1 ? ` (+${c.h1Count - 1} more)` : ""}` : "missing"], ["Canonical", c.canonical ? path(c.canonical) : "none"], ["Robots", c.robots || "index, follow (default)"], ["Words", template ? `${c.words} (not reliable: same as many other pages, so a shared template was counted; re-check to recount)` : String(c.words)], ["Fetched", r.crawledAt ? ist(r.crawledAt) : "—"]];
  return <details className="mt-1 text-xs"><summary className="cursor-pointer text-blue-700">Page facts</summary><dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">{facts.map(([k, v]) => <Fragment key={k}><dt className="text-gray-500">{k}</dt><dd className="break-all text-gray-800">{v}</dd></Fragment>)}</dl></details>;
}

const fmt = (d: string | null | undefined) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }) : "");
const KIND = { index: ["blue", "Sitemap index"], urlset: ["gray", "Sitemap"], invalid: ["red", "Invalid"], error: ["red", "Doesn't open"] } as const;

/** Each sitemap file: does it open, what it lists, Google / Bing index counts for its pages and what Search Console / Bing say about it. */
function Sitemaps({ files, pages, clientId, googleOn, bingOn, active }: { files: SitemapFileRow[]; pages: IndexStatus[]; clientId: string; googleOn: boolean; bingOn: boolean; active: string }) {
  const hid = <input type="hidden" name="clientId" value={clientId} />;
  if (!files.length) return <Card title="Sitemaps" className="mt-6"><p className="text-sm text-gray-600">No sitemap read yet. Press <strong>Check sitemaps</strong> to read the sitemap files and see what Google and Bing say about them.</p></Card>;
  const urls = new Set(files.map((f) => f.url));
  // Parents first, children indented under them.
  const order: { f: SitemapFileRow; depth: number }[] = [];
  const walk = (parent: string, depth: number) => { for (const f of files.filter((x) => (parent ? x.parent === parent : !x.parent || !urls.has(x.parent)))) { if (order.some((o) => o.f.id === f.id)) continue; order.push({ f, depth }); walk(f.url, depth + 1); } };
  walk("", 0);
  const problemsAll = order.reduce((n, { f }) => n + sitemapProblems({ ...f, googleOn, bingOn, childOf: !!f.parent && urls.has(f.parent) }).filter((p) => p.level !== "low").length, 0);
  return (
    <Card title="Sitemaps" className="mt-6" padded={false}>
      <p className="border-b border-gray-100 px-4 py-2 text-xs text-gray-600">{files.length} file{files.length === 1 ? "" : "s"} · {problemsAll ? <span className="text-red-700">{problemsAll} problem{problemsAll === 1 ? "" : "s"} to fix</span> : "no problems found"} · last read {fmt(files[0].checkedAt.toISOString())}</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Sitemap</th><th className="px-2 py-2">Pages</th><th className="px-2 py-2">Google index</th><th className="px-2 py-2">Opened by Bing</th><th className="px-2 py-2">Search Console</th><th className="px-2 py-2">Bing Webmaster</th><th className="px-4 py-2"></th></tr></thead>
        <tbody>{order.map(({ f, depth }) => {
          const fam = new Set(familyOf(files, f.url)), mine = pages.filter((p) => listedIn(p, fam));
          const g = summarize(mine.map((p) => ({ state: p.state, reason: p.reason }))), b = summarize(mine.map((p) => ({ state: p.bingState, reason: p.bingReason })));
          const probs = sitemapProblems({ ...f, googleOn, bingOn, childOf: !!f.parent && urls.has(f.parent) });
          const k = KIND[f.kind as keyof typeof KIND] ?? KIND.error;
          const notSubmitted = (googleOn && !f.google?.submitted) || (bingOn && !f.bing?.submitted);
          return <tr key={f.id} className={`border-t border-gray-100 align-top ${active === f.url ? "bg-blue-50/50" : ""}`}>
            <td className="max-w-md px-4 py-2" style={{ paddingLeft: 16 + depth * 18 }}>
              <a href={f.url} target="_blank" rel="noreferrer noopener" className="break-all text-gray-900 hover:underline">{path(f.url)}</a> <Badge tone={k[0]}>{k[1]}</Badge>
              {probs.length > 0 && <ul className="mt-1 space-y-0.5 text-xs">{probs.map((p) => <li key={p.text} className={p.level === "high" ? "text-red-700" : p.level === "medium" ? "text-amber-700" : "text-gray-500"}>• {p.text}</li>)}</ul>}
            </td>
            <td className="px-2 py-2 text-sm">{f.kind === "index" ? <span>{mine.length}<span className="block text-xs text-gray-500">in {f.children} sitemap{f.children === 1 ? "" : "s"}</span></span> : f.pages}</td>
            <td className="px-2 py-2 text-xs whitespace-nowrap">{g.indexed + g.notIndexed ? <><span className="text-emerald-700">{g.indexed} indexed</span><br /><span className="text-red-700">{g.notIndexed} not</span>{g.unchecked ? <><br /><span className="text-gray-500">{g.unchecked} unchecked</span></> : null}</> : <span className="text-gray-400">—</span>}</td>
            <td className="px-2 py-2 text-xs whitespace-nowrap">{b.indexed + b.notIndexed ? <><span className="text-emerald-700">{b.indexed} opened</span><br /><span className="text-red-700">{b.notIndexed} not</span>{b.unchecked ? <><br /><span className="text-gray-500">{b.unchecked} unchecked</span></> : null}</> : <span className="text-gray-400">—</span>}</td>
            <td className="px-2 py-2 text-xs">{!googleOn ? <span className="text-gray-400">Not connected</span> : !f.google ? <span className="text-gray-400">—</span> : f.google.submitted ? <><Badge tone={f.google.errors ? "red" : "green"}>Submitted</Badge><span className="block text-gray-500">{f.google.pending ? "Waiting for Google" : f.google.lastRead ? `Read ${fmt(f.google.lastRead)}` : "Not read yet"}{f.google.errors ? ` · ${f.google.errors} errors` : ""}{f.google.warnings ? ` · ${f.google.warnings} warnings` : ""}</span></> : <Badge tone={f.parent && urls.has(f.parent) ? "gray" : "amber"}>{f.parent && urls.has(f.parent) ? "Via index" : "Not submitted"}</Badge>}</td>
            <td className="px-2 py-2 text-xs">{!bingOn ? <span className="text-gray-400">Not connected</span> : !f.bing ? <span className="text-gray-400">—</span> : f.bing.submitted ? <><Badge tone={f.bing.status && !/success|pending|processing/i.test(f.bing.status) ? "red" : "green"}>{f.bing.status || "Submitted"}</Badge><span className="block text-gray-500">{f.bing.lastRead ? `Read ${fmt(f.bing.lastRead)}` : "Not read yet"}{f.bing.urls ? ` · ${f.bing.urls} URLs` : ""}</span></> : <Badge tone={f.parent && urls.has(f.parent) ? "gray" : "amber"}>{f.parent && urls.has(f.parent) ? "Via index" : "Not submitted"}</Badge>}</td>
            <td className="px-4 py-2"><div className="flex flex-wrap justify-end gap-1.5">
              {mine.length > 0 && <Link href={`/seo/indexing?client=${clientId}&sitemap=${encodeURIComponent(f.url)}#pages`} className="btn btn-sm">View pages</Link>}
              {mine.length > 0 && (googleOn || bingOn) && <form action={checkIndexing}>{hid}<input type="hidden" name="sitemap" value={f.url} /><SubmitButton className="btn btn-sm" pendingText="Checking…">Check pages</SubmitButton></form>}
              {notSubmitted && (f.kind === "index" || f.kind === "urlset") && !(f.parent && urls.has(f.parent)) && <form action={submitSitemap}>{hid}<input type="hidden" name="sitemap" value={f.url} /><SubmitButton className="btn btn-sm btn-primary" pendingText="Submitting…">Submit to {googleOn && !f.google?.submitted && bingOn && !f.bing?.submitted ? "Google & Bing" : googleOn && !f.google?.submitted ? "Google" : "Bing"}</SubmitButton></form>}
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>
    </Card>
  );
}

/** A live Google Sheets copy of the page list: IMPORTDATA pulls the CSV, so the sheet never goes stale. */
async function SheetLink({ clientId }: { clientId: string }) {
  const url = await sheetLink(clientId);
  return <Card title="Google Sheet that stays up to date" className="mt-6">
    {url ? <>
      <p className="text-sm text-gray-600">Paste this into cell A1 of a Google Sheet. It lists every page with its Google and Bing status, the likely reason and the page check, and refreshes about every hour.</p>
      <input readOnly value={importFormula(url)} aria-label="Google Sheets formula" className="input mt-2 w-full font-mono text-xs" />
      <form action={stopIndexSheetLink} className="mt-2"><input type="hidden" name="clientId" value={clientId} /><SubmitButton className="btn">Turn the link off</SubmitButton></form>
      <p className="mt-1 text-xs text-gray-500">Anyone with the link can read the page list (addresses and index facts, nothing else). Turning it off or making a new one stops old links.</p>
    </> : <>
      <p className="text-sm text-gray-600">Sheets copied by hand fall behind (for example 223 pages in the sheet against 294 in the sitemap). Make a link and the sheet pulls the current list itself.</p>
      <form action={makeIndexSheetLink} className="mt-2"><input type="hidden" name="clientId" value={clientId} /><SubmitButton className="btn">Make a sheet link</SubmitButton></form>
    </>}
  </Card>;
}
