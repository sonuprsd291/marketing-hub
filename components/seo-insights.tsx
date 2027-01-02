import { Suspense } from "react";
import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { DateToolbar } from "@/components/date-toolbar";
import { OpenFold } from "@/components/open-fold";
import { PageHeader, Card, Table, Empty, Delta, Badge, Fold, FoldIntro, NextStepCard, Numbers } from "@/components/ui";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { selectedRange, rangeQuery } from "@/lib/date-range";
import { prettyRange, type Range } from "@/lib/dates";
import { num, pct, money } from "@/lib/format";
import { MIN_IMPRESSIONS, TOO_LITTLE, ctrText, enoughData, positionText } from "@/lib/seo-number-rules";
import { seoInsights } from "@/lib/seo-insights";
import { adviceOf } from "@/lib/advice";
import { countCell, fairNote } from "@/lib/screen-number-rules";
import { firstLook, mainPages, movedHint, notServed, pagesHint, placesHint, standHint, wantedHint, withPages, type MovedSearch } from "@/lib/insight-view-rules";
import type { Known } from "@/lib/report-data-rules";
import { INTENTS, countryName, deviceName, type Band, type Breakdown, type Split } from "@/lib/seo-insights-math";
import type { Client } from "@/lib/db";
import { redirectOf, type RedirectTarget } from "@/lib/crawl-math";

const path = (u: string) => { try { const x = new URL(u); return decodeURIComponent(x.pathname + x.search) || "/"; } catch { return u; } };
const workbench = (page: string, keyword?: string | null) => `/seo/page-improve?${new URLSearchParams({ page, ...(keyword ? { keyword } : {}) })}`;
const many = (n: number, one: string, more: string) => `${num(n)} ${n === 1 ? one : more}`;
/** The four lists of searches that moved. `csv`: the file with every row of it. */
const LISTS = [
  { key: "declined", id: "dropped", title: "Dropped", none: "dropped", use: "Open the page under a search to see what changed on it and what it is missing." },
  { key: "lost", id: "lost", title: "No longer showing", none: "disappeared", use: "Check that the page is still there, and still about this search." },
  { key: "improved", id: "moved-up", title: "Moved up", none: "moved up", use: "Results to show the client. One that stops short of the top 3 can use a link from another page." },
  { key: "gained", id: "new", title: "New", none: "came in", use: <>The site shows for these now. Follow the ones that matter in <Link href="/seo/rankings" className="link">{SEO_PAGE.rankings}</Link>.</> },
] as const;

/** SEO > Keywords > Keyword insights: which searches moved and the page behind each, pages that get in each other's way, and what people were looking for. From Search Console. */
export async function SeoInsightsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const title = SEO_PAGE.insights;
  if (!client) return <><PageHeader title={title} description="Which searches moved, and the page behind each." /><ChooseClient path="/seo/insights" why="Searches are read for one client at a time." /></>;
  const { current, previous } = selectedRange(sp);
  const head = <PageHeader title={title} description={`${client.name} · which searches moved, the page behind each, and what people were looking for.`} />;
  if (!client.gscSiteUrl) return <>{head}<Card><Empty title={`Search Console is not connected for ${client.name}`}>Connect it to see which searches move. <Link href={`/clients/${client.id}/edit#channels`} className="link">Connect Search Console</Link></Empty></Card></>;
  return <>
    {head}
    <DateToolbar description="Google search" />
    <Suspense fallback={<div className="mt-6 animate-pulse rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500">Loading searches and pages from Google…</div>}>
      <Insights client={client} cur={current} prev={previous} sp={sp} />
    </Suspense>
  </>;
}

async function Insights({ client, cur, prev, sp }: { client: Client; cur: Range; prev: Range; sp: Record<string, string | string[] | undefined> }) {
  let d: Awaited<ReturnType<typeof seoInsights>>;
  try { d = await seoInsights(client, cur, prev); }
  catch { return <p role="status" className="mt-6 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">Search Console could not be read for these dates. Check the connection in Client setup or try again.</p>; }
  const advice = await adviceOf(client.id), { searches, pages, positions } = d.known, both = searches.now && searches.before, { current, previous } = d.dates;
  /** Why a search is not this client's, in a few words. */
  const rule = (query: string) => { const hit = advice?.keyword(query); return hit ? (hit.kind === "excluded" ? `Excluded in ${SEO_PAGE.review}` : "Ruled out by the client profile") : null; };
  const now = mainPages(d.rows.pageQueries), before = mainPages(d.rows.prevPageQueries), moved = Object.fromEntries(LISTS.map((l) => [l.key, withPages(d.movers[l.key], now, before, rule)])) as Record<(typeof LISTS)[number]["key"], MovedSearch[]>;
  const rivals = d.cannibalization.filter((c) => c.action !== "fine"), fine = d.cannibalization.length - rivals.length, look = both ? firstLook({ declined: moved.declined, lost: moved.lost, competing: rivals, rule }) : searches.now ? firstLook({ declined: [], lost: [], competing: rivals, rule }) : null;
  const range = Object.fromEntries(rangeQuery(sp)), all = one(sp.all);
  const csv = (type: string) => <a href={`/api/seo/export?${new URLSearchParams({ client: client.id, type, ...range })}`} className="btn btn-sm" download>Export CSV</a>;
  const showAll = (id: string, shown: number, total: number) => (all === id || total <= shown ? null : <p className="px-5 py-3 text-sm"><Link href={`/seo/insights?${new URLSearchParams({ ...range, all: id })}#${id}`} className="link" scroll={false}>Show all {num(total)}</Link>{total > FULL ? <span className="text-xs text-slate-500"> · first {num(FULL)} on screen, every row in the CSV</span> : null}</p>);
  const rows = <T,>(id: string, list: T[]) => list.slice(0, all === id ? FULL : SHOWN);

  const brand = d.brandSplit.find((s) => s.key === "brand")!, totalClicks = d.brandSplit.reduce((a, s) => a + s.clicks, 0), prevOther = d.brandSplit.filter((s) => s.key !== "brand").reduce((a, s) => a + s.prevClicks, 0);
  const siteClicks = d.hidden?.siteClicks ?? 0, unnamed = totalClicks === 0 && siteClicks > 0;
  const missing = both ? null : `Google lists no searches for ${[!searches.now && prettyRange(current), !searches.before && prettyRange(previous)].filter(Boolean).join(" or ")}`;
  const quiet = LISTS.filter((l) => !d.movers.counts[l.key]), own = d.served, note = fairNote(d.dates);
  const redirected = rivals.some((c) => c.pages.some((p) => redirectOf(d.redirects, p.page)));
  return <>
    <OpenFold />
    {missing && <p role="note" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{missing}, so there is nothing to compare.</p>}
    {look && <NextStepCard title={look.title} action={<Link href={workbench(look.page, look.query)} className="btn-primary">Open the page</Link>}>{look.text}</NextStepCard>}

    <Card className="mt-6" title={`How the searches are doing · ${prettyRange(current)}`}>
      <Numbers className="is-plain" cells={[
        { label: "Searches on page one", ...countCell(positions, d.totals.top10, d.totals.prevTop10, num), ...(searches.now && !positions.now && { value: TOO_LITTLE }), hint: !searches.now ? "No data in this period" : !positions.now ? `No search was shown ${MIN_IMPRESSIONS} times` : both && positions.before ? `${num(d.movers.enteredTop10)} came in, ${num(d.movers.leftTop10)} fell out` : undefined },
        { label: "Non-brand clicks", ...countCell(searches, totalClicks - brand.clicks, prevOther, num), ...(unnamed && { value: "—", cur: undefined }), hint: !searches.now ? "No data in this period" : unnamed ? "Google names no search for these clicks" : totalClicks ? `${pct((brand.clicks / totalClicks) * 100, 0)} of clicks came from the brand name` : undefined },
        { label: "Searches that showed the site", ...countCell(searches, d.totals.keywords, d.totals.prevKeywords, num), hint: searches.now ? undefined : "No data in this period" },
        d.value.keywords > 0 && { label: "Worth as ads", value: money(d.value.value, client.currency), hint: `What these clicks would cost in Google Ads${totalClicks ? ` · ${pct(d.value.coverage * 100, 0)} of clicks priced` : ""}` },
      ]} />
      {note && <p className="mt-3 text-xs text-slate-500">{note}</p>}
    </Card>

    {both && <section className="mt-6" aria-labelledby="moved">
      <h2 id="moved" className="text-[15px] font-semibold text-slate-900">What moved</h2>
      {quiet.length === LISTS.length ? <p className="mt-1 text-xs text-slate-500">No search moved by a place or more, came in or disappeared.</p> : <>
        <p className="mt-1 text-xs text-slate-500">Moves of a place or more, for searches shown {MIN_IMPRESSIONS} times or more. The ones that matter most for clicks come first.</p>
        <div className="fold-list !mt-3">{LISTS.filter((l) => d.movers.counts[l.key] > 0).map((l) => <Fold key={l.key} id={l.id} open={all === l.id} padded={false} title={l.title} hint={movedHint(moved[l.key], d.movers.counts[l.key])}>
          <FoldIntro action={csv(`movers-${l.key}`)}>{l.use}</FoldIntro>
          <MovedTable rows={rows(l.id, moved[l.key])} list={l.key} redirects={d.redirects} />
          {showAll(l.id, SHOWN, moved[l.key].length)}
        </Fold>)}</div>
        {quiet.length > 0 && <p className="mt-3 text-xs text-slate-500">No search {quiet.map((l) => l.none).join(", ").replace(/, ([^,]+)$/, " or $1")}.</p>}
      </>}
    </section>}

    {(searches.now || pages.now || d.topPages.length > 0) && <section className="mt-6" aria-labelledby="behind">
      <h2 id="behind" className="text-[15px] font-semibold text-slate-900">Behind the numbers</h2>
      <div className="fold-list !mt-3">
        {rivals.length > 0 && <Fold id="competing" open={all === "competing"} padded={false} title="Pages in each other's way" hint={`${many(rivals.length, "search", "searches")} to sort out · first: “${rivals[0].query}”`}>
          <FoldIntro action={csv("cannibalization")}>Two of your pages for one search is normal. Listed are the searches where it hurts: none of them reaches page one, or Google can&apos;t settle on one.</FoldIntro>
          <div className="num-stack"><Table stack head={["Search", "Your pages", "What to do"]}>{rows("competing", rivals).map((c) => <tr key={c.query} className="align-top">
            <td className="max-w-[220px] break-words"><strong className="font-medium">{c.query}</strong><div className="text-xs text-slate-500">shown {num(c.impressions)} times</div>{rule(c.query) && <div className="text-xs text-slate-500">{rule(c.query)}</div>}</td>
            <td className="col-span-full"><ul className="space-y-1 text-xs">{c.pages.slice(0, 4).map((p) => <li key={p.page} className="break-all"><Link href={workbench(p.page, c.query)} className="link">{path(p.page)}</Link> <span className="whitespace-nowrap tabular-nums text-slate-500">{Math.round(p.share * 100)}% of views, {enoughData(p.impressions) ? `at ${p.position}` : TOO_LITTLE.toLowerCase()}</span><Redirects map={d.redirects} url={p.page} /></li>)}</ul></td>
            <td className="col-span-full min-w-[260px] text-sm"><Badge tone={c.action === "merge" ? "red" : "amber"}>{c.action === "merge" ? "Make one page of them" : "Keep both, set them apart"}</Badge><p className="mt-1 text-slate-700">{c.reason}</p><p className="mt-1 text-xs text-slate-500">{c.harm.join(" ")}</p></td>
          </tr>)}</Table></div>
          {redirected && <p className="px-5 pt-3 text-xs text-slate-500">A page marked <strong>Redirects</strong> already sends visitors on. Google lists the old address until it reads it again, so there is nothing to merge.</p>}
          {showAll("competing", SHOWN, rivals.length)}
        </Fold>}
        {searches.now && <Fold id="wanted" padded={false} title="What people were looking for" hint={wantedHint(d.intent)}>
          <FoldIntro>{d.brand.length ? <>The brand name is counted as {d.brand.map((b, i) => <span key={b}>{i ? ", " : ""}“{b}”</span>)}, with or without spaces. Not right? <Link href={`/clients/${client.id}/edit#brand-search`} className="link">Change the brand words</Link></> : <>No brand words are known yet, so nothing is counted as the brand name. <Link href={`/clients/${client.id}/edit#brand-search`} className="link">Add them</Link></>}</FoldIntro>
          <WantedTable rows={d.intent} known={searches} />
        </Fold>}
        {positions.now && <Fold id="standing" padded={false} title="Where the searches stand" hint={standHint(d.distribution)}>
          <FoldIntro action={csv("queries")}>Searches just below page one are the nearest wins. They are listed in <Link href="/seo/performance" className="link">{SEO_PAGE.performance}</Link> under “Next in line”.</FoldIntro>
          <StandTable bands={d.distribution} few={d.few} known={searches} />
        </Fold>}
        {d.topPages.length > 0 && <Fold id="pages" open={all === "pages"} padded={false} title="Pages and the searches they win" hint={pagesHint(d.topPages, d.rows.pages.length)}>
          <FoldIntro action={csv("pages")}>How many searches show each page, and the one that brings most clicks.</FoldIntro>
          <div className="num-stack"><Table stack head={["Page", "Clicks", "Searches", "On page one", "Position"]} align={["left", "right", "right", "right", "right"]}>{rows("pages", d.topPages).map((p) => <tr key={p.page}>
            <td className="min-w-[9rem] break-all"><Link href={workbench(p.page)} className="link">{path(p.page)}</Link><Redirects map={d.redirects} url={p.page} />{p.topKeyword && <div className="break-words text-xs text-slate-500">“{p.topKeyword}”{p.topKeywordPosition ? ` at ${p.topKeywordPosition}` : ""}</div>}</td>
            <td data-label="Clicks" className="whitespace-nowrap text-right tabular-nums">{num(p.clicks)}<div className="text-xs"><Delta cur={p.clicks} prev={pages.before ? p.prevClicks : undefined} /></div></td>
            <td data-label="Searches" className="text-right tabular-nums">{searches.now ? num(p.keywords) : "—"}</td>
            <td data-label="On page one" className="text-right tabular-nums">{searches.now ? num(p.top10) : "—"}</td>
            <td data-label="Position" className="text-right tabular-nums">{positionText(p.position, p.impressions)}</td>
          </tr>)}</Table></div>
          {showAll("pages", SHOWN, d.topPages.length)}
        </Fold>}
        {pages.now && <Fold id="places" padded={false} title="Countries and devices" hint={placesHint(d.countries, d.devices, own, countryName)}>
          <div className="grid lg:grid-cols-2"><BreakdownTable label="Country" rows={d.countries} known={pages} name={countryName} note={(r) => (notServed(r, own) ? "Not in the client's areas" : null)} /><BreakdownTable label="Device" rows={d.devices} known={pages} name={deviceName} /></div>
        </Fold>}
      </div>
      {searches.now && !rivals.length && <p className="mt-3 text-xs text-slate-500">{fine ? `Checked, nothing to sort out: ${many(fine, "search shows", "searches show")} more than one of your pages, each with a clear favourite.` : "Checked, nothing to sort out: every search has one clear page."}</p>}
      {d.hidden && d.hidden.clicks > 0 && siteClicks > 0 && <p className="mt-3 text-xs text-slate-500">Google names no search for {d.hidden.clicks}% of the clicks (too rare, or private), so these figures stay below the totals in {SEO_PAGE.performance}.</p>}
    </section>}
  </>;
}

/** Lists show the first rows; "Show all" opens the rest (up to 1,000; the CSV has everything). */
const SHOWN = 25, FULL = 1000;

/** Flags an address the Hub's page check saw redirect: Search Console still reports the old address. */
function Redirects({ map, url }: { map: Map<string, RedirectTarget>; url: string }) {
  const r = redirectOf(map, url);
  if (!r) return null;
  return <span className="ml-1 whitespace-nowrap text-xs" title={`Redirects to ${r.to}`}><Badge tone={r.broken ? "red" : "amber"}>{r.broken ? "Redirect broken" : "Redirects"}</Badge>{r.to ? <span className="text-slate-500"> to {path(r.to)}</span> : null}</span>;
}

/** Searches that moved. The page under each is the one Google shows for it: that is where the work is. */
function MovedTable({ rows, list, redirects }: { rows: MovedSearch[]; list: (typeof LISTS)[number]["key"]; redirects: Map<string, RedirectTarget> }) {
  const lost = list === "lost", at = (p: number | null, seen: number) => p ?? (seen ? TOO_LITTLE : "—");
  return <div className="num-stack"><Table stack head={["Search", "Before", "Now", lost ? "Clicks before" : "Clicks", lost ? "Times shown before" : "Times shown"]} align={["left", "right", "right", "right", "right"]}>
    {rows.map((m) => <tr key={m.query}>
      <td className="min-w-[9rem] break-words">{m.query}
        {m.page && <div className="break-all text-xs"><Link href={workbench(m.page, m.query)} className="link">{path(m.page)}</Link><Redirects map={redirects} url={m.page} /></div>}
        {m.was && <div className="break-all text-xs text-amber-800">Google showed {path(m.was)} before</div>}
        {m.rule && <div className="text-xs text-slate-500">{m.rule}</div>}</td>
      <td data-label="Before" className="text-right tabular-nums text-slate-500">{at(m.prevPosition, m.prevImpressions)}</td>
      <td data-label="Now" className="text-right tabular-nums">{at(m.position, m.impressions)}{m.change !== null && m.prevPosition !== null && m.position !== null && <div className="whitespace-nowrap text-xs"><Delta cur={m.position} prev={m.prevPosition} invert places /></div>}</td>
      <td data-label={lost ? "Clicks before" : "Clicks"} className="whitespace-nowrap text-right tabular-nums">{lost ? num(m.prevClicks) : num(m.clicks)}{!lost && m.prevPosition !== null && <div className="text-xs"><Delta cur={m.clicks} prev={m.prevClicks} /></div>}</td>
      <td data-label={lost ? "Shown before" : "Times shown"} className="text-right tabular-nums">{num(lost ? m.prevImpressions : m.impressions)}</td>
    </tr>)}
  </Table></div>;
}

/** Why people search, with an example of each, so the next page can answer what brings customers. */
function WantedTable({ rows, known }: { rows: Split[]; known: Known }) {
  const hints = Object.fromEntries(INTENTS.map((i) => [i.key, i.hint]));
  return <div className="num-stack"><Table stack head={["", "Searches", "Clicks", "Click rate", "Position"]} align={["left", "right", "right", "right", "right"]}>
    {rows.filter((s) => s.keywords || s.prevClicks).map((s) => <tr key={s.key}>
      <td className="min-w-[9rem]">{s.label}<div className="text-xs text-slate-500">{hints[s.key]}{s.example ? `, such as “${s.example}”` : ""}</div></td>
      <td data-label="Searches" className="text-right tabular-nums">{num(s.keywords)}</td>
      <td data-label="Clicks" className="whitespace-nowrap text-right tabular-nums">{num(s.clicks)}<div className="text-xs"><Delta cur={s.clicks} prev={known.before ? s.prevClicks : undefined} /></div></td>
      <td data-label="Click rate" className="text-right tabular-nums">{ctrText(s.ctr, s.impressions)}</td>
      <td data-label="Position" className="text-right tabular-nums">{positionText(s.position, s.impressions)}</td>
    </tr>)}
  </Table></div>;
}

function StandTable({ bands, few, known }: { bands: Band[]; few: { keywords: number; clicks: number; prev: number }; known: Known }) {
  return <div className="num-stack"><Table stack head={["Position", "Searches", "Before", "Clicks", "Click rate"]} align={["left", "right", "right", "right", "right"]}>
    {bands.map((b) => <tr key={b.key}>
      <td>{b.label}{b.key === "4-10" ? <span className="text-slate-500"> · rest of page one</span> : b.key === "11-20" ? <span className="text-slate-500"> · just below page one</span> : null}</td>
      <td data-label="Searches" className="text-right tabular-nums">{num(b.keywords)}</td>
      <td data-label="Before" className="text-right tabular-nums text-slate-500">{known.before ? num(b.prevKeywords) : "—"}</td>
      <td data-label="Clicks" className="text-right tabular-nums">{num(b.clicks)}</td>
      <td data-label="Click rate" className="text-right tabular-nums">{ctrText(b.impressions ? (b.clicks / b.impressions) * 100 : 0, b.impressions)}</td>
    </tr>)}
    <tr><td className="text-slate-500">{TOO_LITTLE} <span className="text-xs">· shown under {MIN_IMPRESSIONS} times, so no position</span></td><td data-label="Searches" className="text-right tabular-nums">{num(few.keywords)}</td><td data-label="Before" className="text-right tabular-nums text-slate-500">{known.before ? num(few.prev) : "—"}</td><td data-label="Clicks" className="text-right tabular-nums">{num(few.clicks)}</td><td data-label="Click rate" className="text-right">—</td></tr>
  </Table></div>;
}

function BreakdownTable({ label, rows, known, name, note }: { label: string; rows: Breakdown[]; known: Known; name: (k: string) => string; note?: (r: Breakdown) => string | null }) {
  if (!rows.length) return <div className="p-5"><Empty title="No data for these dates" /></div>;
  const clicked = rows.some((r) => r.clicks > 0); // most clicks first, so none in these rows is none at all
  return <div className="num-stack"><Table stack head={[label, "Clicks", "Share", "Click rate", "Position"]} align={["left", "right", "right", "right", "right"]}>
    {rows.map((r) => <tr key={r.key}>
      <td>{name(r.key)}{note?.(r) && <div className="text-xs text-amber-800">{note(r)}</div>}</td>
      <td data-label="Clicks" className="whitespace-nowrap text-right tabular-nums">{num(r.clicks)}<div className="text-xs"><Delta cur={r.clicks} prev={known.before ? r.prevClicks : undefined} /></div></td>
      <td data-label="Share" className="text-right tabular-nums">{clicked ? pct(r.share * 100, 0) : "—"}</td>
      <td data-label="Click rate" className="text-right tabular-nums">{ctrText(r.ctr, r.impressions)}</td>
      <td data-label="Position" className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td>
    </tr>)}
  </Table></div>;
}
