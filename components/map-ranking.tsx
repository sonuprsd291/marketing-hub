import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { checkMapNow, readMapResults, saveMapSearches } from "@/app/(app)/local/map-actions/actions";
import { mapReport } from "@/lib/map-grid";
import { GRID, MAP_DEPTH, MAX_MAP_KEYWORDS, POINTS, REACH_KM, bandOf, monthlyMapCost, spotName, type Band } from "@/lib/map-grid-rules";
import { prettyDate } from "@/lib/dates";
import { cn, num } from "@/lib/format";
import { SubmitButton } from "./client-widgets";
import { Can } from "./permissions";
import { Select } from "./select";
import { Badge, Card, Field } from "./ui";

const TONE: Record<Band, string> = { top: "bg-emerald-600 text-white", near: "bg-amber-300 text-amber-950", low: "bg-orange-600 text-white", none: "bg-slate-200 text-slate-600" };
const KEY: [Band, string][] = [["top", "Top 3"], ["near", "4–10"], ["low", `11–${MAP_DEPTH}`], ["none", "Not found"]];
const chip = (on: boolean) => cn("btn btn-sm", on && "border-blue-600! bg-blue-600! text-white!");
const more = "cursor-pointer text-sm font-medium text-blue-700";

/** Local → Map ranking: where the branch shows on Google Maps around it, and who shows above it. */
export async function MapRanking({ client: c, location, keyword, date }: { client: Client; location?: string; keyword?: string; date?: string }) {
  const r = await mapReport(c, { location, keyword, date });
  if (!r) return <Card className="mb-6"><p className="text-sm text-slate-600">Link {c.name}&apos;s Google Business Profile in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link> to see where it ranks on Google Maps.</p></Card>;
  const href = (o: { loc?: string; q?: string | null; on?: string }) => `/local?${new URLSearchParams({ client: c.id, part: "map", loc: o.loc ?? r.location, ...(o.q ? { q: o.q } : {}), ...(o.on ? { on: o.on } : {}) })}`;
  const ids = <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={r.location} />{r.keyword && <input type="hidden" name="q" value={r.keyword} />}</>;
  const { scan, summary: s, previous } = r, spots = new Map(scan?.spots.map((x) => [x.point, x])), moved = previous ? s.top3 - previous.top3 : 0;
  return <>
    {!r.connected && <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">Map checks use DataForSEO, a paid service (about $0.03 per search). Turn it on in <Link href="/settings?tab=connections" className="link">Settings → Connections</Link>.</div>}
    {r.places.length > 1 && <nav aria-label="Location" className="mb-4 flex flex-wrap gap-2">{r.places.map((p) => <Link key={p.id} href={href({ loc: p.id })} aria-current={p.id === r.location ? "page" : undefined} className={chip(p.id === r.location)}>{p.label}</Link>)}</nav>}
    {r.keyword && <Card title={`“${r.keyword}”`} className="mb-6" actions={r.connected ? <Can permission="manage_clients"><form action={checkMapNow}>{ids}<SubmitButton permission="manage_clients" className="btn-primary btn-sm" pendingText="Starting…" confirm={`Check ${r.keywords.length} ${r.keywords.length === 1 ? "search" : "searches"} now? DataForSEO charges about $${r.cost.toFixed(2)}.`}>Check now</SubmitButton></form></Can> : undefined}>
      {r.keywords.length > 1 && <nav aria-label="Search" className="mb-5 flex flex-wrap gap-2">{r.keywords.map((k) => <Link key={k} href={href({ q: k })} aria-current={k === r.keyword ? "page" : undefined} className={chip(k === r.keyword)}>{k}</Link>)}</nav>}
      {r.running && <form action={readMapResults} className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">{ids}<span>Checking now: {r.running.got} of {r.running.expected} spots in.</span><SubmitButton className="btn btn-sm" pendingText="Loading…">Refresh</SubmitButton></form>}
      {!scan || !s.n ? !r.running && <p className="text-sm text-slate-500">Not checked yet.</p> : <div className="grid gap-8 lg:grid-cols-2">
        <section className="min-w-0">
          <p className="text-lg font-semibold text-slate-900">In the top 3 at {s.top3} of {s.n} spots</p>
          <p className="mt-1 text-sm text-slate-600">{previous && <>{moved === 0 ? "Same as" : `${Math.abs(moved)} ${moved > 0 ? "more" : "fewer"} than`} {prettyDate(previous.date)}. </>}{s.found === 0 ? `Not among the first ${MAP_DEPTH} results anywhere here.` : s.weakest ? `Weakest to the ${s.weakest}.` : ""}</p>
          <p className="mt-4 text-center text-xs text-slate-500">North</p>
          <div className="mx-auto mt-1 grid max-w-sm gap-1.5" style={{ gridTemplateColumns: `repeat(${GRID}, minmax(0, 1fr))` }}>{scan.points.map((p, i) => {
            const spot = spots.get(i), place = spotName(i, scan.reachKm), rank = !spot ? "not checked" : spot.rank === null ? "not found" : `number ${spot.rank}`;
            return <a key={i} href={`https://www.google.com/maps/search/${encodeURIComponent(r.keyword!)}/@${p.lat},${p.lng},14z`} target="_blank" rel="noreferrer" title={`${place}: ${rank}`} aria-label={`${place}: ${rank}. Open on Google Maps`} className={cn("flex aspect-square items-center justify-center rounded-full text-sm font-semibold tabular-nums", spot ? TONE[bandOf(spot.rank)] : "border border-dashed border-slate-300 text-slate-400", i === (POINTS - 1) / 2 && "ring-2 ring-blue-600 ring-offset-2")}>{spot ? spot.rank ?? "–" : "?"}</a>;
          })}</div>
          <ul className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-600">{KEY.map(([b, label]) => <li key={b} className="flex items-center gap-1.5"><span className={cn("size-3 rounded-full", TONE[b])} aria-hidden />{label}</li>)}</ul>
          <p className="mt-2 text-center text-xs text-slate-500">The ringed spot is the branch. The edge is {scan.reachKm} km away.</p>
        </section>
        <section className="min-w-0">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Who shows in the top 3</h3>
          <table className="w-full text-sm"><thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th scope="col" className="py-2 font-medium">Business</th><th scope="col" className="py-2 text-right font-medium">Spots</th><th scope="col" className="py-2 pl-3 text-right font-medium">Rating</th><th scope="col" className="py-2 pl-3 text-right font-medium">Reviews</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{[{ id: "you", name: r.label, spots: s.top3, ...r.you }, ...r.rivals].map((b, i) => <tr key={b.id} className={i === 0 ? "bg-blue-50/60" : undefined}>
              <th scope="row" className="py-2.5 pr-3 text-left font-medium text-slate-900"><span className="break-words">{b.name}</span>{i === 0 && <span className="ml-2"><Badge tone="blue">You</Badge></span>}{b.category && <span className="block text-xs font-normal text-slate-500">{b.category}</span>}</th>
              <td className="py-2.5 text-right tabular-nums">{b.spots}</td><td className="py-2.5 pl-3 text-right tabular-nums">{b.rating === null ? "—" : `${b.rating.toFixed(1)}★`}</td><td className="py-2.5 pl-3 text-right tabular-nums">{b.reviews === null ? "—" : num(b.reviews)}</td>
            </tr>)}</tbody></table>
          {r.gaps.length > 0 && <><h3 className="mb-2 mt-6 text-sm font-semibold text-slate-900">What they have that you don&apos;t</h3><ul className="space-y-2 text-sm text-slate-700">{r.gaps.map((g) => <li key={g}>{g}</li>)}</ul></>}
        </section>
      </div>}
      {scan && s.n > 0 && <nav aria-label="Date of check" className="mt-6 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-sm"><span className="text-slate-500">Date</span>{r.dates.slice(0, 8).map((d) => <Link key={d} href={href({ q: r.keyword, on: d })} aria-current={d === scan.date ? "page" : undefined} className={chip(d === scan.date)}>{prettyDate(d)}</Link>)}</nav>}
    </Card>}
    <Card className="mb-6"><details open={!r.keywords.length}><summary className="cursor-pointer text-sm font-semibold text-slate-900">Searches and area{r.keywords.length ? ` · ${r.keywords.length} ${r.keywords.length === 1 ? "search" : "searches"}, ${r.reachKm} km${r.weekly ? ", checked automatically" : ""}` : ""}</summary>
      <form action={saveMapSearches} key={`${r.location}:${r.keywords.join("|")}`} className="mt-4 max-w-2xl space-y-4">{ids}
        <Field label={`Searches to check, one per line (up to ${MAX_MAP_KEYWORDS})`}><textarea name="keywords" rows={5} className="input" defaultValue={r.keywords.join("\n")} placeholder={"laptop repair near me\nlaptop service center"} /></Field>
        {r.suggestions.length > 0 && <fieldset><legend className="mb-2 text-sm font-medium text-slate-700">Add from what people already search</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{r.suggestions.map((k) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" name="keyword" value={k} />{k}</label>)}</div></fieldset>}
        <Field label="How far around the branch"><Select name="reach" aria-label="How far around the branch" className="input" defaultValue={String(r.reachKm)}>{REACH_KM.map((k) => <option key={k} value={k}>{k} km each way</option>)}</Select></Field>
        <Can permission="manage_clients"><label className="flex items-start gap-2 text-sm"><input type="checkbox" name="weekly" defaultChecked={r.weekly} className="mt-0.5" /><span>Check automatically, {r.schedule === "off" ? "currently off for all clients" : r.schedule} <span className="text-slate-500">(about ${monthlyMapCost(Math.max(1, r.keywords.length), r.runs).toFixed(2)} a month for {Math.max(1, r.keywords.length)} {r.keywords.length > 1 ? "searches" : "search"})</span></span></label></Can>
        <details open={false}><summary className={more}>Branch in the wrong place?</summary><div className="mt-3"><Field label="Google Maps link or coordinates" hint={r.located ? "Leave blank to keep the current position." : "Leave blank and the Hub finds the branch by itself."}><input name="center" className="input" placeholder="https://www.google.com/maps/place/…" /></Field></div></details>
        <SubmitButton className={r.keywords.length ? "btn" : "btn-primary"} pendingText="Saving…">Save</SubmitButton>
      </form></details></Card>
  </>;
}
