import { SEO_PAGE } from "@/lib/seo-pages";
import { Trend } from "./move-arrow";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Table, Empty, Badge, Fold, FoldIntro, NextStepCard, Numbers } from "@/components/ui";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { adviceOf } from "@/lib/advice";
import { competitorInsights } from "@/lib/seo-insights";
import { byWorth, gapHint, gapTitle, shareHint } from "@/lib/competitor-view-rules";
import { ruleText } from "@/lib/insight-view-rules";
import { sameSite, type Competitor } from "@/lib/seo-insights-math";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { dataforseoReady, volumeLabel } from "@/lib/keyword-data-math";
import { prettyDate, prettyRange } from "@/lib/dates";
import { num, pct, plural } from "@/lib/format";

const path = (u: string) => { try { const x = new URL(u); return decodeURIComponent(x.pathname + x.search) || "/"; } catch { return u; } };
/** Moved in points: 4% to 5% is one point, not a quarter more. */
const points = (cur: number, prev: number | null) => {
  if (prev === null) return null;
  const d = Math.round((cur - prev) * 10) / 10;
  return Math.abs(d) < 0.1 ? <span className="text-xs text-slate-400">±0</span> : <Trend dir={d > 0 ? "up" : "down"} good={d > 0}>{Math.abs(d)} pts</Trend>;
};
/** As many rows as a list shows; the rest is in the CSV or further down the same order. */
const SHOWN = 50, SITES = 12;

/** SEO > Keywords > Competitors: for the tracked keywords, who stands above the client on Google and which page to work on. From live Google results, so only in the menu while DataForSEO is on. */
export async function SeoCompetitors({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), title = SEO_PAGE.competitors;
  if (!c) return <><PageHeader title={title} description="Who stands above you on Google, and the page to work on." /><ChooseClient path="/seo/competitors" why="Competitors are read from one client's tracked keywords." /></>;
  const [d, cfg, advice] = await Promise.all([competitorInsights(c), getKeywordDataConfig(), adviceOf(c.id)]);
  const header = <PageHeader title={title} description={`${c.name} · who stands above you on Google for the keywords you track.`} />, rankings = <Link href="/seo/rankings" className="link">{SEO_PAGE.rankings}</Link>;

  if (!d.keywords) return <>{header}
    <Card><Empty title="No live Google results yet">
      {!dataforseoReady(cfg) ? <>This page reads live Google results through DataForSEO, which is paid and switched off. Free instead: note what Google shows for a keyword under “Check on Google” in <Link href="/seo/services" className="link">{SEO_PAGE.services}</Link>. DataForSEO is switched on in <Link href="/settings?tab=connections#settings-keyword-data" className="link">Settings → Connections</Link>.</>
        : !c.serpTracking ? <>Turn on <strong>Live Google positions</strong> in {rankings}. Competitors come from the same checks, at no extra cost.</>
        : <>Live checks are on. Competitors appear after the next check is collected (within a day). Make sure keywords are tracked in {rankings}.</>}
    </Empty></Card>
  </>;

  const rule = (keyword: string) => ruleText(advice?.keyword(keyword)), mine = d.client, gap = byWorth(d.gap, rule), first = gap.find((g) => !rule(g.keyword)), place = d.competitors.findIndex((x) => x.isClient) + 1;
  const sites: (Competitor & { prevShare: number | null })[] = d.competitors.slice(0, SITES); if (mine && !sites.some((x) => x.isClient)) sites.push({ ...mine, prevShare: d.prevClientShare });
  const live = new Map(d.snapshot.map((k) => [k.keyword, k.results.find((r) => sameSite(r.domain, d.host))]));
  /** The client's page for a keyword: the one Google shows, else the one approved in Keyword Review. Without either a page has to be planned first. */
  const work = (keyword: string) => { const page = live.get(keyword)?.url ?? advice?.pageFor(keyword) ?? null; return page ? { href: `/seo/page-improve?${new URLSearchParams({ page, keyword })}`, label: "Open your page", page } : { href: `/seo/content?${new URLSearchParams({ keyword })}`, label: "Plan a page", page: null }; };
  const todo = first && work(first.keyword);
  return <>{header}
    {first && todo && <NextStepCard title={gapTitle(first)} action={<Link href={todo.href} className="btn-primary">{todo.label}</Link>}>{first.searches ? `${volumeLabel(first.searches)} searches a month. ` : ""}{todo.page ? `See what ${path(todo.page)} is missing beside theirs.` : "No page of this website is meant for it yet."}{first.leaderUrl ? <> <a href={first.leaderUrl} target="_blank" rel="noreferrer" className="underline">Look at their page</a></> : null}</NextStepCard>}

    <Card className="mt-6" title={`Where you stand${d.checked ? ` · Google read ${d.checked.start === d.checked.end ? prettyDate(d.checked.end) : prettyRange(d.checked)}` : ""}`}>
      <Numbers className="is-plain" cells={[
        { label: "Your share of the clicks", value: <>{pct(mine?.share ?? 0, 1)} {points(mine?.share ?? 0, d.prevClientShare)}</>, hint: [place ? `place ${place} among the websites that show` : mine ? "not among the first 25 websites" : "you show for none of these keywords", d.prevClientShare !== null && "compared with a week ago"].filter(Boolean).join(" · ") },
        { label: "Keywords in the top 10", value: `${num(mine?.top10 ?? 0)} of ${num(d.keywords)}`, hint: `${num(mine?.top3 ?? 0)} in the top 3` },
        { label: "Keywords where someone is ahead", value: num(gap.length), hint: gap.length ? "another website stands higher on page one" : "you lead wherever another website is on page one" },
      ]} />
    </Card>

    <div className="fold-list mt-6">
      {gap.length > 0 && <Fold id="ahead" padded={false} title="Keywords where someone is ahead" hint={gapHint(gap)}>
        <FoldIntro>The ones worth most clicks come first.</FoldIntro>
        <div className="num-stack"><Table stack head={["Keyword", "Searches / mo", "You", "Best above you", ""]} align={["left", "right", "right", "left", "left"]}>
          {gap.slice(0, SHOWN).map((g) => { const w = work(g.keyword), why = rule(g.keyword); return <tr key={g.keyword}>
            <td className="min-w-[9rem] break-words">{g.keyword}</td>
            <td data-label="Searches / mo" className="text-right tabular-nums">{volumeLabel(g.searches)}</td>
            <td data-label="You" className="text-right tabular-nums">{g.clientPosition ?? <span className="text-xs text-slate-500">don&apos;t show</span>}</td>
            <td className="col-span-full min-w-[12rem] break-all text-sm">{g.leaderPosition}. {g.leaderUrl ? <a href={g.leaderUrl} target="_blank" rel="noreferrer" className="link">{g.leader}</a> : g.leader}{g.competitorsAhead > 1 && <span className="text-xs text-slate-500"> and {num(g.competitorsAhead - 1)} more above you</span>}</td>
            <td className="col-span-full">{why ? <span className="text-xs text-slate-500">{why}</span> : <Link href={w.href} className="link whitespace-nowrap text-sm">{w.label}</Link>}</td>
          </tr>; })}
        </Table></div>
      </Fold>}
      <Fold id="share" padded={false} title="Who takes the clicks" hint={shareHint(d.competitors, mine)}>
        <FoldIntro action={<a href={`/api/seo/export?${new URLSearchParams({ client: c.id, type: "competitors" })}`} className="btn btn-sm" download>Export CSV</a>}>Each website&apos;s part of the clicks these results usually bring, by monthly searches and place. Marketplaces and directories count too: they take the same clicks.</FoldIntro>
        <div className="num-stack"><Table stack head={["Website", "Share", "Keywords", "Top 3", "Top 10", "Average place"]} align={["left", "right", "right", "right", "right", "right"]}>
          {sites.map((x) => <tr key={x.domain}>
            <td className="break-all">{x.domain}{x.isClient && <> <Badge tone="blue">You</Badge></>}</td>
            <td data-label="Share" className="whitespace-nowrap text-right tabular-nums">{pct(x.share, 1)}<div className="text-xs">{points(x.share, x.prevShare)}</div></td>
            <td data-label="Keywords" className="text-right tabular-nums">{num(x.keywords)}</td><td data-label="Top 3" className="text-right tabular-nums">{num(x.top3)}</td><td data-label="Top 10" className="text-right tabular-nums">{num(x.top10)}</td>
            <td data-label="Average place" className="text-right tabular-nums">{x.avgPosition.toFixed(1)}</td>
          </tr>)}
        </Table></div>
      </Fold>
      <Fold id="results" padded={false} title="Top 3 for each keyword" hint={`${num(d.keywords)} tracked ${plural(d.keywords, "keyword")}`}>
        <FoldIntro>What kind of page Google puts on top: a shop, a guide, a directory. Make yours the same kind.{d.keywords > SHOWN ? ` The ${SHOWN} most searched are listed.` : ""}</FoldIntro>
        <div className="num-stack"><Table stack head={["Keyword", "Searches / mo", "You", "Top 3"]} align={["left", "right", "right", "left"]}>
          {d.snapshot.slice().sort((a, b) => (b.searches ?? 0) - (a.searches ?? 0)).slice(0, SHOWN).map((k) => <tr key={k.keyword}>
            <td className="min-w-[9rem] break-words">{k.keyword}</td>
            <td data-label="Searches / mo" className="text-right tabular-nums">{volumeLabel(k.searches)}</td>
            <td data-label="You" className="text-right tabular-nums">{live.get(k.keyword)?.position ?? "—"}</td>
            <td className="col-span-full text-sm text-slate-600">{k.results.slice(0, 3).map((r, i) => <span key={`${r.domain}-${r.position}`}>{i ? " · " : ""}{r.position}. {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="link">{r.domain}</a> : r.domain}</span>)}</td>
          </tr>)}
        </Table></div>
      </Fold>
    </div>
  </>;
}
