"use client";
import { Select } from "@/components/select";
import { useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { cn, num } from "@/lib/format";
import { aiSeeds, confirmSetup, pull, type PullReply, type PullSource } from "@/app/(app)/seo/research-actions/actions";
import type { ResearchView } from "@/lib/seo-research";
import { servicesFrom, type Edit } from "@/lib/seo-research-edit";
import { svcRows, type State, type Svc } from "@/lib/seo-research-rules";
import { areasSay, areasServed, ownAreas, readAreas, startAreas } from "@/lib/area-rules";
import { ownSeeds, sampleSeeds, seedBatches } from "@/lib/seo-seed-rules";
import { MAX_ADD, SKIP_LABEL, type SkipReason } from "@/lib/seo-rank-rules";
import { EXCLUDE_REASON_LABEL, SERVICE_KIND_LABEL } from "@/lib/seo-sop-keywords";
import { Help, Inline } from "./map-parts";
import { newId, options, plural, when } from "./research-parts";

const list = (v: string) => v.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
type Ask = (e: Edit, title: string, apply: string, /** `note` is shown with the change, `done` runs once it is made. */ more?: { note?: string; done?: () => void }) => void;
/** What to type in each list of a service, and how. */
const LISTS = [["areas", "Areas served", "One place per line, for example Pune"], ["segments", "Who buys it", "One type of buyer per line, for example Hotels"], ["alternatives", "What buyers compare it with", "One other choice per line. Leave out what the client sells"]] as const;

/** Step 1: what the client sells and where, what it never sells, whose brands to leave out, and ten seeds to approve. */
export function Setup({ clientId, view, state, ro, canProfile, ask, settle, onDone, say }: { clientId: string; view: ResearchView; state: State; ro: boolean; canProfile: boolean; ask: Ask; /** Waits until every edit is saved. */ settle: () => Promise<unknown>; onDone: (own: string[], off: string[]) => void; say: (t: string, bad?: boolean) => void }) {
  const [own, setOwn] = useState(view.seeds.own.join("\n")), [off, setOff] = useState<Set<string>>(new Set(view.seeds.off)), [busy, setBusy] = useState(""), [name, setName] = useState("");
  const services = svcRows(state.services), key = JSON.stringify(state.services), mine = ownSeeds(own);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => seedBatches(svcRows(state.services), mine.seeds), [key, own]), sample = sampleSeeds(plan.batches), all = plan.batches.flatMap((b) => b.seeds.map((seed) => ({ seed, label: b.label }))), used = all.filter((s) => !off.has(s.seed)).length;
  const flip = (s: string) => setOff((o) => { const n = new Set(o); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  const set = (id: string, x: Partial<Svc>, what: string) => ask({ op: "service", id, set: x }, `Change ${what}`, "Apply");
  const profile = (k: "antiOffer" | "competitors" | "markets", label: string, how: string, why: string, below?: string) => <div className="res-field"><span>{label}<Help term={label}>{why}</Help></span><Inline lines value={state.profile[k] ?? ""} label={label} placeholder={canProfile ? how : "Empty"} hint={`${how}.`} disabled={ro || !canProfile} onSave={(v) => ask({ op: "profile", set: { [k]: v } }, `Change ${label.toLowerCase()}`, "Apply")} />{below && <small className="field-note">{below}</small>}</div>;
  const read = useMemo(() => areasServed(state.profile.markets), [state.profile.markets]);
  /** A new service starts with the areas of the first one, or the client's own. */
  const start = startAreas(services[0] ? ownAreas(services[0].areas).join("\n") : state.profile.markets);
  const saveList = (s: { id: string; name: string }, k: (typeof LISTS)[number][0], v: string) => {
    if (k !== "areas") return set(s.id, { [k]: list(v) }, `“${s.name}”`);
    const r = readAreas(v); if (v && !r.places.length) return say("No place name found there. Write one place per line, for example Pune.", true);
    ask({ op: "service", id: s.id, set: { areas: r.places } }, `Change “${s.name}”`, "Apply", { note: areasSay(r) });
  };
  const finish = async () => { setBusy("save"); await settle(); const r = await confirmSetup(clientId, { own, off: [...off] }).catch(() => ({ error: "The Hub didn't answer. Try again." })); setBusy(""); if ("error" in r) say(r.error, true); else onDone(mine.seeds, [...off]); };
  const fromProfile = servicesFrom(state, newId);
  return <div className="res-page">
    <section><h2>What does the client sell, and where?</h2>
      {services.map((s) => <div key={s.id} className="res-svc">
        <div className="res-svc-head"><Inline value={s.name} label="Service" hint="The short name a buyer would type, without commas." placeholder="Name" className="is-title" disabled={ro} onSave={(v) => v && set(s.id, { name: v }, `“${s.name}”`)} /><Select className="input" aria-label={`Type of ${s.name}`} disabled={ro} value={s.kind} onChange={(e) => set(s.id, { kind: e.target.value }, `“${s.name}”`)}>{options(SERVICE_KIND_LABEL)}</Select>{!ro && <button type="button" className="map-icon" aria-label={`Remove ${s.name}`} title="Remove this service" onClick={() => ask({ op: "service", id: s.id, set: null }, `Remove “${s.name}”?`, "Remove")}><X size={15} /></button>}</div>
        <div className="res-svc-more">{LISTS.map(([k, label, how]) => <div key={k} className="res-field"><span>{label}</span><Inline lines value={s[k].join("\n")} show={s[k].join(", ")} label={`${label}: ${s.name}`} placeholder={how} hint={`${how}.`} disabled={ro} onSave={(v) => saveList(s, k, v)} /></div>)}</div>
      </div>)}
      {!services.length && <p className="res-muted">No services yet. Add each one with the short name a buyer would type.</p>}
      {!ro && <form className="res-add" onSubmit={(e) => { e.preventDefault(); if (name.trim()) ask({ op: "service", id: newId(), set: { name, areas: start } }, `Add “${name.trim()}”`, "Add", { note: `${areasSay({ places: start, left: [] })} You can change them on the service.`, done: () => setName("") }); }}><input className="input" aria-label="New service" aria-describedby="res-add-note" placeholder="Add a service or product" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn">Add</button>{fromProfile && <button type="button" className="btn" onClick={() => ask(fromProfile, "Add services from the profile", "Add", { note: areasSay({ places: startAreas(state.profile.markets), left: [] }) })}>Add {fromProfile.op === "batch" ? fromProfile.edits.length : ""} from the profile</button>}</form>}
      {!ro && <small id="res-add-note" className="field-note">One at a time: the short name a buyer would type, without commas. For example: Piano lessons.</small>}
    </section>
    <section><h2>What should be left out?</h2><div className="res-svc-more is-two">{profile("antiOffer", "Never sell", "One product or service per line", "Searches for these are excluded.")}{profile("competitors", "Competitor brands", "One name or website per line", "Searches with these names are excluded.")}{profile("markets", "Areas served", "One place per line, for example Pune", "Searches naming a place outside these are excluded. Services can have their own areas too.", read.typed ? undefined : read.areas.length ? `This is written as text, so the Hub looks for place names in it. It finds: ${read.areas.join(", ")}. Write one place per line to choose them yourself.` : "The Hub finds no place name in this. Write one place per line.")}
      <div className="res-field"><span>Always excluded words<Help term="an always excluded word">Added while you decide: “Always exclude this for this client”.</Help></span>{state.rules.length ? <div className="res-chips">{state.rules.map((r) => <span key={r.word} title={`${EXCLUDE_REASON_LABEL[r.reason]} · ${r.by}`}>{r.word}{!ro && <button type="button" aria-label={`Stop always excluding ${r.word}`} onClick={() => ask({ op: "rule", word: r.word, reason: r.reason, on: false }, `Stop always excluding “${r.word}”?`, "Stop excluding it")}><X size={12} /></button>}</span>)}</div> : <p className="res-muted">None yet.</p>}</div></div>
      {!canProfile && <p className="res-muted">An owner or admin can change the never-sell list, competitors and areas of the client.</p>}
    </section>
    <section><h2>Would a buyer type these?</h2>{all.length > 0 && <p className="res-muted">{all.length > sample.length ? `${num(sample.length)} of the ${num(all.length)}` : `The ${num(all.length)}`} searches Google Keyword Planner is asked about. Untick any that are wrong: they are not used. They are never added as keywords themselves.</p>}
      {sample.length ? <ul className="res-seeds">{sample.map((s) => <li key={s.seed}><label className={cn(off.has(s.seed) && "is-off")}><input type="checkbox" checked={!off.has(s.seed)} disabled={ro} onChange={() => flip(s.seed)} /><span>{s.seed}<small>{s.label}</small></span></label></li>)}</ul> : <p className="res-muted">Add a service first. The Hub then writes the searches it will ask Google Keyword Planner about, and you check them here.</p>}
      <details className="map-extra"><summary>{all.length > sample.length ? `See all ${num(all.length)} and add your own` : "Add your own"}</summary><div className="res-allseeds">{all.map((s) => <label key={s.seed} className={cn(off.has(s.seed) && "is-off")}><input type="checkbox" checked={!off.has(s.seed)} disabled={ro} onChange={() => flip(s.seed)} />{s.seed}</label>)}</div>
        <label className="label" htmlFor="res-own">Your own searches</label><textarea id="res-own" className="input" rows={4} disabled={ro} aria-describedby="res-own-note" placeholder={"piano lessons for adults\nlearn piano at home"} value={own} onChange={(e) => setOwn(e.target.value)} /><small id="res-own-note" className="field-note">One short search per line, the way a buyer would type it. No commas.</small>{mine.skipped.length > 0 && <p className="res-muted">Not used: {mine.skipped.slice(0, 5).join("; ")}. One short search per line.</p>}
        {view.aiReady && !ro && <button type="button" className="btn btn-sm" disabled={!!busy || !services.length} onClick={async () => { setBusy("ai"); await settle(); await confirmSetup(clientId, { own, off: [...off] }); const r = await aiSeeds(clientId).catch(() => ({ error: "The AI didn't answer." })); setBusy(""); if ("error" in r) say(r.error, true); else setOwn(r.own.join("\n")); }}>{busy === "ai" ? "Asking the AI…" : "Suggest more with AI"}</button>}</details>
      {plan.left.length > 0 && <p className="res-muted">Too many for one pull, so these are only partly covered: {plan.left.join(", ")}.</p>}
    </section>
    {!ro && <footer className="res-foot"><button type="button" className="btn-primary" disabled={!!busy || !used} onClick={() => void finish()}>{busy === "save" ? "Saving…" : "These are right. Go to the pull"}</button><span className="res-muted">{!services.length ? "Add a service first." : !used ? "Tick at least one search first." : view.confirmed ? `Last confirmed by ${view.confirmed.by}, ${when(view.confirmed.at)}` : ""}</span></footer>}
  </div>;
}

const SOURCES: { key: PullSource; label: string; run: string; what: string }[] = [
  { key: "research", label: "Google Keyword Planner", run: "research", what: "Asks Google about your seeds. Takes up to a minute." }, { key: "gsc", label: "Search Console", run: "gsc", what: "What the site already shows for" },
  { key: "profile", label: "Client profile", run: "profile", what: "Priority keywords in the profile" }, { key: "rank", label: "Tracked keywords", run: "rank", what: "Keywords in Rankings" }, { key: "autocomplete", label: "Google suggestions", run: "autocomplete", what: "For the most searched ones found" },
];
const reasonsOf = (r: Record<string, number>) => Object.entries(r).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${num(n)} ${SKIP_LABEL[k as SkipReason]?.toLowerCase() ?? k}`).join(" · ");
type Line = { found: number; added: number; excluded: number; already: number; reasons: Record<string, number>; note: string | null; at?: string };
/** Step 2: one button for every source. Each result shows as it arrives; one failure doesn't stop the rest. */
export function Pull({ clientId, view, total, ro, settle, onDone, onSkipped, onNext }: { clientId: string; view: ResearchView; total: number; ro: boolean; settle: () => Promise<unknown>; onDone: () => Promise<void>; onSkipped: () => void; onNext: () => void }) {
  const [now, setNow] = useState<PullSource | null>(null), [got, setGot] = useState<Partial<Record<PullSource, PullReply>>>({});
  const run = async (only?: PullSource) => {
    setGot((g) => (only ? { ...g, [only]: undefined } : {})); await settle();
    for (const s of [...SOURCES.map((x) => x.key).filter((k) => !only || k === only), "data" as const]) { setNow(s); const r = await pull(clientId, s).catch((): PullReply => ({ error: "Google or the Hub didn't answer in time. Try this one again." })); setGot((g) => ({ ...g, [s]: r })); }
    setNow("data"); await onDone(); setNow(null);
  };
  const line = (k: PullSource): Line | null => { const g = got[k]; if (g && !("error" in g)) return g; const r = view.runs.find((x) => x.source === k); return r ? { ...r, reasons: r.reasons as Record<string, number> } : null; }, lines = SOURCES.map((s) => line(s.key)).filter((l): l is Line => !!l), added = SOURCES.reduce((n, s) => { const g = got[s.key]; return n + (g && !("error" in g) ? g.added : 0); }, 0), area = view.runs.find((r) => r.source === "area"), data = got.data;
  const skippedN = lines.reduce((n, l) => n + Object.values(l.reasons).reduce((a, b) => a + b, 0), 0);
  return <div className="res-page"><section><h2>Find the keywords</h2><p className="res-muted">One button asks every free source. Keywords you already decided keep their verdict; only their numbers are updated.</p>
    {!ro && <button type="button" className="btn-primary" disabled={!!now} onClick={() => void run()}>{now ? (now === "data" ? "Getting search numbers…" : `Asking ${SOURCES.find((s) => s.key === now)!.label}…`) : lines.length ? "Pull again from all sources" : "Pull from all sources"}</button>}
    <div className="res-table"><table><thead><tr><th>Source</th><th>Found</th><th>Added</th><th>Already there</th><th>Skipped, and why</th><th /></tr></thead><tbody>{SOURCES.map((s) => { const g = got[s.key], l = line(s.key), bad = g && "error" in g ? g.error : null, n = l ? Object.values(l.reasons).reduce((a, b) => a + b, 0) : 0;
      return <tr key={s.key} className={cn(now === s.key && "is-now")}><th scope="row">{s.label}<small>{l?.at ? `Last pulled ${when(l.at)}` : s.what}</small></th>{bad ? <td colSpan={4} className="is-bad">{bad}</td> : l ? <><td>{num(l.found)}</td><td>{num(l.added)}{l.excluded > 0 && <small>{num(l.excluded)} ruled out</small>}</td><td>{num(l.already)}</td><td>{n ? <><b>{num(n)}</b> <small>{reasonsOf(l.reasons)}</small></> : "0"}{(l.reasons.over_limit ?? 0) + (l.reasons.place ?? 0) > 0 && <small>Each pull adds up to {num(MAX_ADD)} new ones: your services and searches take turns, most searched first. Pull again for the next, or pick them yourself under “See what was skipped”.</small>}{l.note && <small>{l.note}</small>}</td></> : <td colSpan={4} className="res-muted">{now === s.key ? "Working…" : "Not pulled yet"}</td>}<td>{!ro && !now && <button type="button" className="map-clear" onClick={() => void run(s.key)}>{l || bad ? "Again" : "Only this"}</button>}{g && !bad && !now && <Check size={14} aria-label="Done" />}</td></tr>; })}</tbody></table></div>
    {area && area.found > 0 && <p className="res-muted">Plus {num(area.found)} searches for your services in the areas you serve. Google has no numbers for most of them; they are never excluded for that.</p>}
    {data && "error" in data && <p className="map-note is-bad">Search numbers: {data.error}</p>}{data && !("error" in data) && data.note && <p className="res-muted">{data.note}</p>}
  </section>
  <footer className="res-foot"><button type="button" className="btn-primary" disabled={!!now || !total} onClick={onNext}>Sort {plural(total, "keyword")}</button>{skippedN > 0 && <button type="button" className="btn" disabled={!!now} onClick={onSkipped}>See what was skipped</button>}{added > 0 && !now && <span className="res-muted">{num(added)} new in this pull</span>}</footer></div>;
}
