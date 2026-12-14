import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { PageHeader, Card, Table, Empty, Badge, Tabs, Field } from "@/components/ui";
import { Select } from "@/components/select";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { exploreGsc, competingSearches, searchAppearances, storeStatus } from "@/lib/gsc-store";
import { explorerParams, shiftDay, countryName, appearanceName, GROUPS, type ExplorerParams, type Group } from "@/lib/gsc-store-math";
import { num } from "@/lib/format";
import { INTENTS } from "@/lib/seo-insights-math";
import { prettyDate } from "@/lib/dates";

const PAGE = 100;
const LABEL: Record<Group, string> = { query: "Search", page: "Page", date: "Day", country: "Country", device: "Device" };
const short = (u: string) => { try { const x = new URL(u); return decodeURIComponent(x.pathname + x.search) || "/"; } catch { return u; } };
const DEVICE: Record<string, string> = { MOBILE: "Phone", DESKTOP: "Computer", TABLET: "Tablet" };
const cell = (g: Group, v: string | undefined) => !v ? "—" : g === "page" ? <a href={v} target="_blank" rel="noreferrer" className="link break-all">{short(v)}</a> : g === "country" ? countryName(v) : g === "device" ? DEVICE[v] ?? v : v;

function query(p: ExplorerParams, clientId: string, patch: Record<string, string | number | null> = {}) {
  const q: Record<string, string> = { client: clientId, view: p.view };
  if (p.start) q.from = p.start; if (p.end) q.to = p.end;
  q.by = p.groupBy.join(","); if (p.keywords.length) q.keywords = p.keywords.join("\n"); if (p.q) q.q = p.q; if (p.page) q.page = p.page;
  if (p.country) q.country = p.country; if (p.device) q.device = p.device; if (p.appearance) q.appearance = p.appearance; if (p.compare) q.compare = "1"; if (p.sort !== "clicks") q.sort = p.sort;
  if (p.offset) q.offset = String(p.offset);
  for (const [k, v] of Object.entries(patch)) { if (v === null || v === "") delete q[k]; else q[k] = String(v); }
  return new URLSearchParams(q).toString();
}

function Change({ cur, prev, lowerBetter = false }: { cur: number | null; prev: number | null | undefined; lowerBetter?: boolean }) {
  if (cur === null || prev === null || prev === undefined) return <span className="text-xs text-slate-400">new</span>;
  const d = Math.round((cur - prev) * 10) / 10;
  if (!d) return null;
  const good = lowerBetter ? d < 0 : d > 0;
  return <span className={`ml-1 text-xs ${good ? "text-emerald-700" : "text-rose-600"}`}>{d > 0 ? "+" : ""}{lowerBetter ? d : num(d)}</span>;
}

/** SEO › Check › Search data: every search, page, day, country and device for up to 16 months, any range, keyword lists, CSV. */
export async function SearchData({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const title = "Search data";
  const blurb = "Every search and page from Search Console for up to 16 months: any dates, country and device, a keyword list, pages competing for the same search and rich results.";
  if (!c) return <><PageHeader title={title} description={blurb} /><ChooseClient path="/seo/search-data" why="Search data is stored per client." /></>;
  if (!c.gscSiteUrl) return <><PageHeader title={title} description={blurb} /><Card><Empty title="Search Console is not connected">Connect it in <Link href={`/clients/${c.id}/edit`} className="link">Client setup</Link>. The Hub then loads 16 months of data, a slice every 15 minutes.</Empty></Card></>;

  const st = await storeStatus(c.id);
  const p = explorerParams(sp as Record<string, string | string[] | undefined>);
  const end = p.end ?? st.last ?? shiftDay(new Date().toISOString().slice(0, 10), -3), start = p.start ?? shiftDay(end, -27);
  const csv = `/api/seo/export?${query(p, c.id, { type: p.view === "searches" ? "search-data" : p.view, from: start, to: end, offset: null })}`;
  const header = <PageHeader title={title} description={`${c.name} · ${blurb}`} actions={st.days ? <a href={csv} className="btn btn-sm" download>Export CSV</a> : undefined} />;
  const status = <p className="mb-4 text-xs text-slate-500">
    {st.days ? <>Stored: {num(st.days)} of {num(st.target)} days ({st.first && prettyDate(st.first)} to {st.last && prettyDate(st.last)}){st.complete ? "" : ". Older days are still loading, a slice every 15 minutes."}{st.capped ? ` ${st.capped} day(s) hit Google's daily row limit, so the rarest searches of those days are missing.` : ""}</> : null}
  </p>;
  if (!st.days) return <>{header}<Card><Empty title="Loading Search Console history">The first days arrive with the next sync, and the full 16 months within about a day. Searches Google hides for privacy are never included.</Empty></Card></>;

  const tabs = [
    { key: "searches", label: "Searches & pages", href: `/seo/search-data?${query(p, c.id, { view: "searches", offset: null })}` },
    { key: "competing", label: "Pages competing", href: `/seo/search-data?${query(p, c.id, { view: "competing", offset: null })}` },
    { key: "appearance", label: "Rich results", href: `/seo/search-data?${query(p, c.id, { view: "appearance", offset: null })}` },
  ];
  const countries = (await exploreGsc(c, { start, end, groupBy: ["country"], sort: "impressions", limit: 25 })).rows;
  const preset = (days: number) => `/seo/search-data?${query(p, c.id, { from: shiftDay(st.last!, -(days - 1)), to: st.last!, offset: null })}`;

  const filters = <Card className="mb-5">
    <form method="get" action="/seo/search-data" className="grid gap-4 lg:grid-cols-[1fr_1fr_1fr_1fr]">
      <input type="hidden" name="client" value={c.id} /><input type="hidden" name="view" value={p.view} />
      <Field label="From"><input type="date" name="from" defaultValue={start} min={st.first ?? undefined} max={st.last ?? undefined} className="input" /></Field>
      <Field label="To"><input type="date" name="to" defaultValue={end} min={st.first ?? undefined} max={st.last ?? undefined} className="input" /></Field>
      <Field label="Country"><Select name="country" defaultValue={p.country ?? ""} menuLabel="Country"><option value="">All countries</option>{countries.map((x) => <option key={x.country} value={x.country}>{countryName(x.country!)} ({num(x.impressions)} impressions)</option>)}</Select></Field>
      <Field label="Device"><Select name="device" defaultValue={p.device ?? ""} menuLabel="Device"><option value="">All devices</option><option value="MOBILE">Phone</option><option value="DESKTOP">Computer</option><option value="TABLET">Tablet</option></Select></Field>
      {p.view === "searches" && <>
        <Field label="Keyword list (optional)" hint="One per line. Every keyword comes back, with “no impressions” where Google never showed the site."><textarea name="keywords" rows={4} defaultValue={p.keywords.join("\n")} className="input" placeholder={"gable top carton\nwater in carton"} /></Field>
        <div className="space-y-4">
          <Field label="Search contains"><input name="q" defaultValue={p.q} className="input" /></Field>
          <Field label="Page contains"><input name="page" defaultValue={p.page} className="input" placeholder="/blog/" /></Field>
        </div>
        <fieldset className="lg:col-span-2"><legend className="label">Show one row per</legend>
          <div className="flex flex-wrap gap-3 text-sm">{GROUPS.map((g) => <label key={g} className="flex items-center gap-1.5"><input type="checkbox" name="by" value={g} defaultChecked={p.groupBy.includes(g)} /> {LABEL[g]}</label>)}</div>
          <label className="mt-3 flex items-center gap-1.5 text-sm"><input type="checkbox" name="compare" value="1" defaultChecked={p.compare} /> Compare with the period before</label>
        </fieldset>
      </>}
      {p.view === "competing" && <Field label="Search contains"><input name="q" defaultValue={p.q} className="input" /></Field>}
      <div className="flex flex-wrap items-end gap-2 lg:col-span-4">
        <button className="btn-primary">Show</button>
        <span className="ml-2 text-xs text-slate-500">Quick dates:</span>
        {[[28, "28 days"], [90, "3 months"], [180, "6 months"], [365, "12 months"], [st.days, "All stored"]].map(([d, l]) => <Link key={l} href={preset(Number(d))} className="btn btn-sm">{l}</Link>)}
      </div>
    </form>
  </Card>;

  if (p.view === "competing") {
    const d = await competingSearches(c, { start, end, query: p.q || undefined, limit: PAGE, offset: p.offset });
    const ACT: Record<string, ["gray" | "red" | "amber", string]> = { fine: ["gray", "No action"], minor: ["gray", "Too small"], merge: ["red", "Merge"], sharpen: ["amber", "Sharpen"] };
    return <>{header}{status}<Tabs items={tabs} active="competing" />{filters}
      <Card title={`${num(d.total)} searches where two or more pages got impressions`} padded={false}>
        {!d.searches.length ? <p className="p-5 text-sm text-slate-500">No search showed more than one of the site&apos;s pages in these dates.</p> :
          <Table head={["Search", "Page", "Impressions", "Share", "Clicks", "Position", "Action"]} align={["left", "left", "right", "right", "right", "right", "left"]}>
            {d.searches.flatMap((s) => s.pages.map((pg, i) => <tr key={s.query + pg.page} className={i ? "" : "border-t-2 border-slate-200"}>
              <td className="font-medium">{i ? "" : <>{s.query}{(s.action === "merge" || s.action === "sharpen") && <span className="mt-1 block max-w-xs text-xs font-normal text-slate-500">{[...s.harm, s.reason].join(" ")}</span>}</>}</td>
              <td><a href={pg.page} target="_blank" rel="noreferrer" className="link break-all">{short(pg.page)}</a></td>
              <td className="text-right tabular-nums">{num(pg.impressions)}</td><td className="text-right tabular-nums">{Math.round(pg.share * 100)}%</td>
              <td className="text-right tabular-nums">{num(pg.clicks)}</td><td className="text-right tabular-nums">{pg.position.toFixed(1)}</td>
              <td>{i ? null : <span title={[...s.harm, s.reason].join(" ")}><Badge tone={ACT[s.action][0]}>{ACT[s.action][1]}</Badge></span>}</td>
            </tr>))}
          </Table>}
        <Pager total={d.total} offset={p.offset} href={(o) => `/seo/search-data?${query(p, c.id, { offset: o || null })}`} />
      </Card>
      <p className="mt-3 text-xs text-slate-500">Merge = two pages of the same kind split the search; sharpen = different kinds of page, make each clearly about its own search.</p>
    </>;
  }

  if (p.view === "appearance") {
    const types = await searchAppearances(c, { start, end, pagesPerType: 25 });
    return <>{header}{status}<Tabs items={tabs} active="appearance" />{filters}
      {!types.length ? <Card><Empty title="No rich results in these dates">Google showed no review stars, FAQ, product, video or other special results for this site between {prettyDate(start)} and {prettyDate(end)}.</Empty></Card> :
        <div className="space-y-5">{types.map((t) => <Card key={t.code} title={t.name} actions={<Link href={`/seo/search-data?${query(p, c.id, { view: "searches", appearance: t.code, by: "query,page", offset: null })}`} className="link text-xs">Searches with {t.name.toLowerCase()} →</Link>} padded={false}>
          <div className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
            {[["Clicks", num(t.total?.clicks ?? 0)], ["Impressions", num(t.total?.impressions ?? 0)], ["CTR", `${t.total?.ctr ?? 0}%`], ["Pages", num(t.pageCount)]].map(([k, v]) => <div key={k}><div className="text-xs text-slate-500">{k}</div><div className="text-lg font-semibold">{v}</div></div>)}
          </div>
          {t.pages.length > 0 && <Table head={["Page", "Clicks", "Impressions", "CTR", "Position"]} align={["left", "right", "right", "right", "right"]}>
            {t.pages.map((pg) => <tr key={pg.page}><td><a href={pg.page} target="_blank" rel="noreferrer" className="link break-all">{short(pg.page)}</a></td><td className="text-right tabular-nums">{num(pg.clicks)}</td><td className="text-right tabular-nums">{num(pg.impressions)}</td><td className="text-right tabular-nums">{pg.ctr}%</td><td className="text-right tabular-nums">{pg.position?.toFixed(1) ?? "—"}</td></tr>)}
          </Table>}
        </Card>)}</div>}
    </>;
  }

  const d = await exploreGsc(c, { start, end, groupBy: p.groupBy, queries: p.keywords.length ? p.keywords : undefined, queryContains: p.q || undefined, pageContains: p.page || undefined, country: p.country, device: p.device, appearance: p.appearance || undefined, sort: p.sort, limit: PAGE, offset: p.offset, compare: p.compare });
  const sortLink = (k: ExplorerParams["sort"], label: string) => <Link href={`/seo/search-data?${query(p, c.id, { sort: k === "clicks" ? null : k, offset: null })}`} className={p.sort === k ? "font-semibold text-indigo-700" : "hover:text-slate-800"}>{label}{p.sort === k ? " ↓" : ""}</Link>;
  const missing = d.rows.filter((r) => "found" in r && r.found === false).length;
  const INTENT_NAME = new Map<string, { label: string; hint: string }>(INTENTS.map((x) => [x.key, x]));
  return <>{header}{status}<Tabs items={tabs} active="searches" />{filters}
    {p.appearance && <p className="mb-3 text-sm">Only pages that showed with <strong>{appearanceName(p.appearance)}</strong>. <Link href={`/seo/search-data?${query(p, c.id, { appearance: null, offset: null })}`} className="link">Show all</Link></p>}
    {!d.coverage.complete && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Only {d.coverage.loaded} of the {d.coverage.days} days in this range are stored so far; totals are partial.</p>}
    <Card title={`${num(d.total)} ${d.total === 1 ? "row" : "rows"} · ${prettyDate(start)} to ${prettyDate(end)}${p.country ? ` · ${countryName(p.country)}` : ""}${p.device ? ` · ${DEVICE[p.device]}` : ""}`} padded={false}
      actions={<span className="text-xs text-slate-500">Sort: {sortLink("clicks", "Clicks")} · {sortLink("impressions", "Impressions")} · {sortLink("ctr", "CTR")} · {sortLink("position", "Position")}</span>}>
      {!d.rows.length ? <p className="p-5 text-sm text-slate-500">Nothing matches these filters.</p> :
        <Table head={[...p.groupBy.map((g) => LABEL[g]), "Clicks", "Impressions", "CTR", "Position"]} align={[...p.groupBy.map(() => "left" as const), "right", "right", "right", "right"]}>
          {d.rows.map((r, i) => {
            const prev = "previous" in r ? r.previous : undefined, none = "found" in r && r.found === false;
            return <tr key={i} className={none ? "bg-slate-50 text-slate-400" : undefined}>
              {p.groupBy.map((g) => <td key={g} className={g === "query" ? "font-medium" : undefined}>{cell(g, r[g])}{none && g === "query" && <span className="ml-2 text-xs">no impressions</span>}{g === "query" && !none && "intent" in r && r.intent && <span className="ml-2 align-middle" title={INTENT_NAME.get(r.intent)?.hint}><Badge tone={r.intent === "brand" ? "blue" : r.intent === "other" ? "gray" : "green"}>{INTENT_NAME.get(r.intent)?.label ?? r.intent}</Badge></span>}</td>)}
              <td className="text-right tabular-nums">{num(r.clicks)}{p.compare && !none && <Change cur={r.clicks} prev={prev?.clicks} />}</td>
              <td className="text-right tabular-nums">{num(r.impressions)}{p.compare && !none && <Change cur={r.impressions} prev={prev?.impressions} />}</td>
              <td className="text-right tabular-nums">{none ? "—" : `${r.ctr}%`}</td>
              <td className="text-right tabular-nums">{r.position?.toFixed(1) ?? "—"}{p.compare && !none && r.position !== null && <Change cur={r.position} prev={prev?.position} lowerBetter />}</td>
            </tr>;
          })}
        </Table>}
      <Pager total={d.total} offset={p.offset} href={(o) => `/seo/search-data?${query(p, c.id, { offset: o || null })}`} />
    </Card>
    <p className="mt-3 text-xs text-slate-500">{d.note}{missing ? ` ${missing} keyword${missing === 1 ? "" : "s"} from your list had no impressions in these dates.` : ""}</p>
  </>;
}

function Pager({ total, offset, href }: { total: number; offset: number; href: (o: number) => string }) {
  if (total <= PAGE) return null;
  return <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm">
    <span className="text-slate-500">{num(offset + 1)}–{num(Math.min(total, offset + PAGE))} of {num(total)}</span>
    <div className="flex gap-2">
      {offset > 0 ? <Link href={href(Math.max(0, offset - PAGE))} className="btn btn-sm">← Previous</Link> : <span className="btn btn-sm opacity-40">← Previous</span>}
      {offset + PAGE < total ? <Link href={href(offset + PAGE)} className="btn btn-sm">Next →</Link> : <span className="btn btn-sm opacity-40">Next →</span>}
    </div>
  </div>;
}
