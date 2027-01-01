import { SEO_PAGE } from "@/lib/seo-pages";
import { Trend } from "./move-arrow";
import Link from "@/components/client-link";
import { Suspense } from "react";
import { ChooseClient } from "@/components/choose-client";
import { DateToolbar } from "@/components/date-toolbar";
import { PageHeader, Card, Stat, Table, Empty, Delta, Tabs, Badge } from "@/components/ui";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { prettyRange, type Range } from "@/lib/dates";
import { num, pct, money } from "@/lib/format";
import { MIN_IMPRESSIONS, TOO_LITTLE, ctrText, enoughData, positionText } from "@/lib/seo-number-rules";
import { seoInsights } from "@/lib/seo-insights";
import { countCell } from "@/lib/screen-number-rules";
import type { Known } from "@/lib/report-data-rules";
import { INTENTS, countryName, deviceName, type Mover, type Split, type Breakdown } from "@/lib/seo-insights-math";
import type { Client } from "@/lib/db";
import { redirectOf, type RedirectTarget } from "@/lib/crawl-math";

const path = (u: string) => { try { const x = new URL(u); return decodeURIComponent(x.pathname + x.search) || "/"; } catch { return u; } };
const MOVER_TABS = [
  { key: "improved", label: "Moved up" },
  { key: "declined", label: "Dropped" },
  { key: "gained", label: "New keywords" },
  { key: "lost", label: "Lost keywords" },
] as const;
type MoverTab = (typeof MOVER_TABS)[number]["key"];
const BAND_COLORS = ["#0f33c7", "#4f7bff", "#93c5fd", "#cbd5e1", "#e2e8f0"];
const INTENT_COLORS: Record<string, string> = { brand: "#7c3aed", local: "#0891b2", buy: "#059669", compare: "#d97706", learn: "#1746ff", product: "#db2777", other: "#94a3b8" };

/** SEO > Check > Keyword insights: the Semrush / Ahrefs style keyword reports, from Search Console. */
export async function SeoInsightsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const title = SEO_PAGE.insights;
  if (!client) return <><PageHeader title={title} description="Positions, winners and losers, search intent, competing pages and more." /><ChooseClient path="/seo/insights" why="Keyword insights read one Search Console property at a time." /></>;
  const { current, previous } = selectedRange(sp);
  const tab = (MOVER_TABS.map((t) => t.key) as string[]).includes(one(sp.movers) ?? "") ? (one(sp.movers) as MoverTab) : "improved";
  return <>
    <PageHeader title={title} description={`${client.name} · Google Search Console · ${prettyRange(current)} vs ${prettyRange(previous)}`} />
    <DateToolbar description="Search Console keyword data · final data, about 3 days behind" />
    {!client.gscSiteUrl
      ? <Card><Empty title={`${client.name} has no Search Console property`}><Link href={`/clients/${client.id}/edit`} className="link">Add one</Link></Empty></Card>
      : <Suspense fallback={<div className="mt-6 animate-pulse rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500">Reading keywords and pages from Search Console…</div>}>
          <Insights client={client} cur={current} prev={previous} tab={tab} sp={sp} />
        </Suspense>}
  </>;
}

async function Insights({ client, cur, prev, tab, sp }: { client: Client; cur: Range; prev: Range; tab: MoverTab; sp: Record<string, string | string[] | undefined> }) {
  let d: Awaited<ReturnType<typeof seoInsights>>;
  try { d = await seoInsights(client, cur, prev); }
  catch { return <p role="status" className="mt-6 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">Search Console could not be read for these dates. Check the connection in Client setup or try again.</p>; }
  const range = rangeQuery(sp);
  const exportHref = (type: string) => `/api/seo/export?${new URLSearchParams({ client: client.id, type, ...Object.fromEntries(range) })}`;
  const csv = (type: string) => <a href={exportHref(type)} className="btn btn-sm" download>Export CSV</a>;
  const href = (q: Record<string, string>) => `/seo/insights?${new URLSearchParams({ client: client.id, ...Object.fromEntries(range), ...q })}`;
  const maxBand = Math.max(1, ...d.distribution.flatMap((b) => [b.keywords, b.prevKeywords]));
  const brand = d.brandSplit.find((s) => s.key === "brand")!, totalClicks = d.brandSplit.reduce((a, s) => a + s.clicks, 0);
  const list = d.movers[tab], all = one(sp.all), spots = d.ctr.filter((p) => p.impressions > 0);
  const { searches, pages, positions } = d.known, both = searches.now && searches.before, count = (now: number, before: number) => countCell(searches, now, before, num);
  // Without clicks there is nothing to take a share of, so these words stay out. A real 0% stays.
  const siteClicks = d.hidden?.siteClicks ?? 0, clickNote = [
    positions.now && totalClicks > 0 && `${num(d.distribution.slice(0, 2).reduce((a, b) => a + b.clicks, 0))} of ${num(totalClicks)} listed clicks come from page-one keywords.`,
    d.hidden && siteClicks > 0 && `The site had ${num(siteClicks)} clicks in all; Google hides the searches behind ${d.hidden.clicks}% of them.`,
  ].filter(Boolean).join(" ");
  const missing = both ? null : `Google lists no searches for ${[!searches.now && prettyRange(cur), !searches.before && prettyRange(prev)].filter(Boolean).join(" or ")}`;
  return <>
    {missing && <p role="note" className="mt-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{missing}, so there is nothing to compare.</p>}
    <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Keywords ranking" {...count(d.totals.keywords, d.totals.prevKeywords)} hasData={searches.now} hint="with at least 1 impression" />
      <Stat label="Keywords on page one" {...countCell(positions, d.totals.top10, d.totals.prevTop10, num)} {...(!positions.now && { value: TOO_LITTLE })} hasData={searches.now} hint={!positions.now ? `No search had ${MIN_IMPRESSIONS}+ impressions` : `${positions.before ? `${d.movers.enteredTop10} new · ${d.movers.leftTop10} dropped off · ` : ""}${MIN_IMPRESSIONS}+ impressions only`} />
      <Stat label="Brand share of clicks" value={totalClicks ? pct((brand.clicks / totalClicks) * 100, 0) : "—"} hasData={searches.now || !!d.hidden} hint={`${num(totalClicks - brand.clicks)} non-brand clicks${d.hidden?.clicks ? ` · of the searches Google lists; it hides ${d.hidden.clicks}% of clicks` : ""}`} />
      {d.value.keywords
        ? <Stat label="Est. traffic value" value={money(d.value.value, client.currency)} hint={`What these clicks would cost as ads${totalClicks ? ` · ${pct(d.value.coverage * 100, 0)} of clicks priced` : ""}`} />
        : <Stat label="Pages getting clicks" value={num(d.totals.pages)} hasData={pages.now} hint="Add search volumes in Rankings for traffic value" />}
    </div>

    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <Card title="Keywords by Google position" actions={csv("queries")}>
        <p className="mb-4 text-xs text-slate-500">How many search terms rank in each band{both && ", this period (dark) vs the previous period (light)"}.</p>
        <ul className="space-y-3">{d.distribution.map((b, i) => <li key={b.key} className="grid grid-cols-[56px_1fr_120px] items-center gap-3 text-sm">
          <span className="font-medium text-slate-700">{b.label}</span>
          <span className="space-y-1">
            {searches.now && <span className="block h-3 rounded" style={{ width: `${Math.max(1, (b.keywords / maxBand) * 100)}%`, background: BAND_COLORS[i] }} title={`${b.keywords} keywords now`} />}
            {searches.before && <span className="block h-1.5 rounded bg-slate-200" style={{ width: `${Math.max(1, (b.prevKeywords / maxBand) * 100)}%` }} title={`${b.prevKeywords} keywords before`} />}
          </span>
          <Count {...count(b.keywords, b.prevKeywords)} />
        </li>)}
          <li className="grid grid-cols-[56px_1fr_120px] items-center gap-3 border-t border-slate-100 pt-3 text-sm text-slate-500"><span className="col-span-2">{TOO_LITTLE}: under {MIN_IMPRESSIONS} impressions, so no position</span><Count {...count(d.few.keywords, d.few.prev)} /></li></ul>
        {searches.now && clickNote && <p className="mt-4 text-xs text-slate-500">{clickNote}</p>}
      </Card>

      <Card title="Search intent" actions={<span className="text-xs text-slate-400">Why people search</span>}>
        <StackBar parts={d.intent.map((s) => ({ key: s.key, value: s.clicks || s.impressions / 100, color: INTENT_COLORS[s.key] }))} />
        <SplitTable rows={d.intent} known={searches} hints={Object.fromEntries(INTENTS.map((i) => [i.key, i.hint]))} colors={INTENT_COLORS} />
      </Card>
    </div>

    <Card title="Position changes" className="mt-6" padded={false} actions={both && csv(`movers-${tab}`)}>
      {missing ? <div className="p-5"><Empty title="Nothing to compare">{missing}.</Empty></div> : <><div className="px-5 pt-4"><Tabs active={tab} items={MOVER_TABS.map((t) => ({ key: t.key, label: `${t.label} · ${num(d.movers.counts[t.key])}`, href: href({ movers: t.key }) }))} /></div>
      <MoverTable rows={list.slice(0, all === "movers" ? FULL : 25)} tab={tab} />
      {all !== "movers" && <ShowAll total={list.length} shown={25} href={href({ movers: tab, all: "movers" })} label={MOVER_TABS.find((t) => t.key === tab)!.label.toLowerCase()} />}
      <p className="px-5 pb-4 text-xs text-slate-500">Moves need at least 10 impressions in both periods. Biggest effect on traffic first.</p></>}
    </Card>

    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <Card title="Brand vs non-brand">
        <StackBar parts={d.brandSplit.map((s) => ({ key: s.key, value: s.clicks, color: s.key === "brand" ? "#7c3aed" : "#0ea5e9" }))} />
        <SplitTable rows={d.brandSplit} known={searches} colors={{ brand: "#7c3aed", generic: "#0ea5e9" }} />
        <p className="mt-3 text-xs text-slate-500">Counted as brand: searches containing {d.brand.length ? d.brand.map((b, i) => <span key={b}>{i ? ", " : ""}<code className="rounded bg-slate-100 px-1">{b}</code></span>) : "nothing (no brand words found)"}, however they are spaced. Wrong? Add or exclude words in <Link href={`/clients/${client.id}/edit#brand-search`} className="link">Client setup → Brand essentials</Link>. Non-brand growth is what SEO work wins.</p>
      </Card>
      <Card title="Click-through by position">
        <p className="mb-3 text-xs text-slate-500">This site&apos;s CTR at each page-one spot vs a typical result. Below typical = titles and descriptions to rewrite.</p>
        {!spots.length ? <Empty title={searches.now ? `No search on page one had ${MIN_IMPRESSIONS}+ impressions` : "No searches for these dates"} /> : <Table head={["Position", "Keywords", "Your CTR", "Typical", ""]} align={["left", "right", "right", "right", "left"]}>
          {spots.map((p) => <tr key={p.position}>
            <td>{p.position}</td><td className="text-right tabular-nums">{p.keywords}</td>
            <td className={`text-right tabular-nums ${!enoughData(p.impressions) ? "text-slate-500" : p.ctr < p.expected * 0.6 ? "text-red-600" : p.ctr >= p.expected ? "text-emerald-700" : ""}`}>{ctrText(p.ctr, p.impressions)}</td>
            <td className="text-right tabular-nums text-slate-500">{pct(p.expected, 1)}</td>
            <td className="w-32"><span className="block h-2 rounded bg-slate-100"><span className="block h-2 rounded bg-sky-500" style={{ width: `${Math.min(100, (p.ctr / Math.max(p.expected, 0.1)) * 50)}%` }} /></span></td>
          </tr>)}
        </Table>}
        <div className="mt-3"><Link href={`/seo/ctr-rewriter?client=${client.id}`} className="link text-sm">Rewrite low-CTR titles →</Link></div>
      </Card>
    </div>

    <Card title={`Top pages${pages.now ? ` · ${num(d.pageClicks)} clicks on all pages` : ""}`} className="mt-6" padded={false} actions={csv("pages")}>
      {!d.topPages.length ? <div className="p-5"><Empty title="No pages with clicks in this period" /></div> :
        <Table head={["Page", "Clicks", "Impr.", "Pos.", "Keywords", "On page one", "Top keyword"]} align={["left", "right", "right", "right", "right", "right", "left"]}>
          {d.topPages.slice(0, all === "pages" ? FULL : 25).map((p) => <tr key={p.page}>
            <td className="max-w-xs" title={p.page}><a href={p.page} target="_blank" rel="noreferrer" className="block truncate hover:text-indigo-600">{path(p.page)}</a><Moved map={d.redirects} url={p.page} /></td>
            <td className="whitespace-nowrap text-right tabular-nums">{num(p.clicks)} <Delta cur={p.clicks} prev={pages.before ? p.prevClicks : undefined} /></td>
            <td className="text-right tabular-nums">{num(p.impressions)}</td>
            <td className="text-right tabular-nums">{positionText(p.position, p.impressions)}</td>
            <td className="text-right tabular-nums">{num(p.keywords)}</td>
            <td className="text-right tabular-nums">{num(p.top10)}</td>
            <td className="max-w-[220px] truncate" title={p.topKeyword ?? ""}>{p.topKeyword ?? "—"}{p.topKeywordPosition ? <span className="ml-1 text-xs text-slate-400">#{p.topKeywordPosition}</span> : null}</td>
          </tr>)}
        </Table>}
      {all !== "pages" && <ShowAll total={d.topPages.length} shown={25} href={href({ movers: tab, all: "pages" })} label="pages" />}
    </Card>

    {(() => {
      const act = d.cannibalization.filter((c) => c.action !== "fine"), fine = d.cannibalization.length - act.length;
      return <Card title="Pages competing for the same search" className="mt-6" padded={false} actions={csv("cannibalization")}>
        <p className="px-5 pt-4 text-xs text-slate-500">Searches where two or more of your pages each get 10%+ of Google&apos;s impressions. That alone is normal. They are listed only when it hurts: no page on Google&apos;s first page, Google switching which page it shows, or no clear main page.</p>
        {!searches.now ? <div className="p-5"><Empty title="No searches for these dates" /></div> : !act.length ? <div className="p-5"><Empty title="Nothing to fix">{fine ? `${fine} search${fine === 1 ? "" : "es"} show${fine === 1 ? "s" : ""} more than one of your pages, but Google has a clear favourite each time (or it is a brand search).` : "Each search has one clear page."}</Empty></div> : <>
          <Table head={["Search term", "Impr.", "Pages (share of impressions · position)", "What to do"]} align={["left", "right", "left", "left"]}>
            {act.slice(0, all === "competing" ? FULL : 15).map((c) => <tr key={c.query} className="align-top">
              <td className="max-w-[200px] font-medium break-words">{c.query}</td>
              <td className="text-right tabular-nums">{num(c.impressions)}</td>
              <td><ul className="space-y-0.5 text-xs">{c.pages.slice(0, 4).map((p) => <li key={p.page} className="break-all" title={p.page}><span className="tabular-nums text-slate-500">{Math.round(p.share * 100)}% · {enoughData(p.impressions) ? `#${p.position}` : TOO_LITTLE.toLowerCase()}</span> {path(p.page)}<Moved map={d.redirects} url={p.page} /></li>)}</ul></td>
              <td className="min-w-[260px] text-xs">
                <Badge tone={c.action === "merge" ? "red" : "amber"}>{c.action === "merge" ? "Merge" : "Sharpen"}</Badge>
                <ul className="mt-1 space-y-0.5 text-slate-500">{c.harm.map((h) => <li key={h}>{h}</li>)}</ul>
                <p className="mt-1 text-slate-700">{c.reason}</p>
                <Link href={`/seo/page-improve?${new URLSearchParams({ client: client.id, page: c.pages[0].page, keyword: c.query })}`} className="mt-1 inline-block text-blue-700">Improve {path(c.pages[0].page)} →</Link>
              </td>
            </tr>)}
          </Table>
          {act.some((c) => c.pages.some((p) => redirectOf(d.redirects, p.page))) && <p className="px-5 pt-3 text-xs text-slate-500">Pages marked <strong>Redirects</strong> already send visitors to another address. Google keeps reporting the old one until it recrawls it, so there is nothing to merge: make sure internal links and the sitemap use the final address. Broken redirects need fixing first.</p>}
          {all !== "competing" && <ShowAll total={act.length} shown={15} href={href({ movers: tab, all: "competing" })} label="searches" />}
          {fine > 0 && <p className="px-5 py-3 text-xs text-slate-500">{fine} other search{fine === 1 ? "" : "es"} show{fine === 1 ? "s" : ""} more than one page with a clear favourite: no action needed.</p>}
        </>}
      </Card>;
    })()}

    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <Card title="Devices" padded={false}><BreakdownTable rows={d.devices} known={pages} name={deviceName} /></Card>
      <Card title="Countries" padded={false}><BreakdownTable rows={d.countries} known={pages} name={countryName} /></Card>
    </div>
    <p className="mt-4 text-xs text-slate-400">{d.hidden ? `Google hides rare searches for privacy: ${siteClicks > 0 ? `${d.hidden.clicks}% of clicks and ` : ""}${d.hidden.impressions}% of impressions here have no search named, so keyword totals stay below the site and page totals.` : "Google hides rare searches for privacy, so keyword totals stay below the site and page totals."} Competitors and share of voice: <Link href={`/seo/competitors?client=${client.id}`} className="link">Competitors</Link>.</p>
  </>;
}

/** Lists show the first rows; "Show all" opens the rest (up to 1,000; CSV has everything). */
const FULL = 1000;
function ShowAll({ total, shown, href, label }: { total: number; shown: number; href: string; label: string }) {
  if (total <= shown) return null;
  return <p className="px-5 py-3 text-sm"><Link href={href} className="link" scroll={false}>Show all {num(total)} {label}</Link>{total > FULL ? <span className="text-xs text-slate-500"> · first {num(FULL)} on screen, every row in the CSV</span> : null}</p>;
}

/** Flags an address the Hub's page check saw redirect: Search Console still reports the old address. */
function Moved({ map, url }: { map: Map<string, RedirectTarget>; url: string }) {
  const r = redirectOf(map, url);
  if (!r) return null;
  return <span className="ml-1 whitespace-nowrap text-xs" title={`Redirects to ${r.to}`}><Badge tone={r.broken ? "red" : "amber"}>{r.broken ? "Redirect broken" : "Redirects"}</Badge>{r.to ? <span className="text-slate-500"> → {path(r.to)}</span> : null}</span>;
}

function StackBar({ parts }: { parts: { key: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return null;
  return <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">{parts.filter((p) => p.value > 0).map((p) => <span key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}</div>;
}

/** A count of searches with its change. */
const Count = ({ value, cur, prev }: ReturnType<typeof countCell>) => <span className="text-right tabular-nums">{value} <Delta cur={cur} prev={prev} /></span>;

function SplitTable({ rows, known, hints, colors }: { rows: Split[]; known: Known; hints?: Record<string, string>; colors: Record<string, string> }) {
  if (!known.now) return <Empty title="No searches for these dates" />;
  return <Table head={["", "Keywords", "Clicks", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
    {rows.filter((s) => s.keywords || s.prevClicks).map((s) => <tr key={s.key}>
      <td className="min-w-[7rem]" title={hints?.[s.key]}><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: colors[s.key] }} />{s.label}</td>
      <td className="text-right tabular-nums">{num(s.keywords)}</td>
      <td className="text-right tabular-nums">{num(s.clicks)}<div className="text-xs"><Delta cur={s.clicks} prev={known.before ? s.prevClicks : undefined} /></div></td>
      <td className="text-right tabular-nums">{ctrText(s.ctr, s.impressions)}</td>
      <td className="text-right tabular-nums">{positionText(s.position, s.impressions)}</td>
    </tr>)}
  </Table>;
}

function MoverTable({ rows, tab }: { rows: Mover[]; tab: MoverTab }) {
  if (!rows.length) return <div className="p-5"><Empty title="Nothing here for these dates" /></div>;
  const lost = tab === "lost";
  return <Table head={["Search term", "Position", "Before", "Change", lost ? "Clicks before" : "Clicks", lost ? "Impr. before" : "Impr."]} align={["left", "right", "right", "right", "right", "right"]}>
    {rows.map((m) => <tr key={m.query}>
      <td className="max-w-xs truncate" title={m.query}>{m.query}</td>
      <td className="text-right tabular-nums">{m.position ?? (m.impressions ? TOO_LITTLE : <Badge tone="red">Not showing</Badge>)}</td>
      <td className="text-right tabular-nums text-slate-500">{m.prevPosition ?? (m.prevImpressions ? TOO_LITTLE : <Badge tone="green">new</Badge>)}</td>
      <td className="text-right tabular-nums">{m.change === null ? "—" : <Trend dir={m.change > 0 ? "up" : "down"} good={m.change > 0}>{Math.abs(m.change)}</Trend>}</td>
      <td className="whitespace-nowrap text-right tabular-nums">{lost ? num(m.prevClicks) : <>{num(m.clicks)} {m.prevPosition !== null && <Delta cur={m.clicks} prev={m.prevClicks} />}</>}</td>
      <td className="text-right tabular-nums">{num(lost ? m.prevImpressions : m.impressions)}</td>
    </tr>)}
  </Table>;
}

function BreakdownTable({ rows, known, name }: { rows: Breakdown[]; known: Known; name: (k: string) => string }) {
  if (!rows.length) return <div className="p-5"><Empty title="No data for these dates" /></div>;
  const clicked = rows.some((r) => r.clicks > 0); // most clicks first, so none in these rows is none at all
  return <Table head={["", "Clicks", "Share", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
    {rows.map((r) => <tr key={r.key}>
      <td>{name(r.key)}</td>
      <td className="whitespace-nowrap text-right tabular-nums">{num(r.clicks)} <Delta cur={r.clicks} prev={known.before ? r.prevClicks : undefined} /></td>
      <td className="text-right tabular-nums">{clicked ? pct(r.share * 100, 0) : "—"}</td>
      <td className="text-right tabular-nums">{ctrText(r.ctr, r.impressions)}</td>
      <td className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td>
    </tr>)}
  </Table>;
}
