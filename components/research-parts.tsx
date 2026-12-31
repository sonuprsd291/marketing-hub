"use client";
import { Select } from "@/components/select";
import { useMemo, useState } from "react";
import { cn, num } from "@/lib/format";
import { history as loadHistory } from "@/app/(app)/seo/research-actions/actions";
import { planImport, previewEdit, type Edit, type Fields, type PageHit } from "@/lib/seo-research-edit";
import type { Env, Group, State } from "@/lib/seo-research-rules";
import type { AiTest } from "@/lib/seo-research-ai";
import { EXCLUDE_REASON_LABEL, PRIORITY_LABEL, SERP_SHOWS_LABEL, SOP_INTENT_LABEL, VERDICT_LABEL, normKw, type ExcludeReason, type Verdict } from "@/lib/seo-sop-keywords";
import { usd } from "@/lib/ai-usage-shared";
import { Dialog, Rows } from "./map-parts";

export const newId = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const options = <T extends string>(l: Record<T, string>, skip: string[] = []) => (Object.entries(l) as [T, string][]).filter(([k]) => !skip.includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>);
export const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** What a change of the rules, services or profile does, before it is applied. */
export function Preview({ state, env, edit, title, apply, note, onClose, onApply }: { state: State; env: Env; edit: Edit; title: string; apply: string; /** Something else to check first. */ note?: string; onClose: () => void; onApply: () => void }) {
  const r = useMemo(() => { try { return previewEdit(state, edit, env); } catch (e) { return { error: e instanceof Error ? e.message : "That didn't work." }; } }, [state, edit, env]);
  if ("error" in r) return <Dialog title={title} onClose={onClose}><p>{r.error}</p><footer><button type="button" className="btn" data-first onClick={onClose}>Close</button></footer></Dialog>;
  return <Dialog title={title} onClose={onClose} wide>{note && <p>{note}</p>}<p>{r.changed.length ? <><b>{plural(r.changed.length, "keyword")}</b> {r.changed.length === 1 ? "moves" : "move"}:</> : "No keyword on the list changes. New ones will follow it."}</p>
    {r.changed.length > 0 && <ul className="res-effects">{r.changed.slice(0, 200).map((c) => <li key={c.id}><b>{c.keyword}</b><span>{c.from} → {c.to}</span></li>)}{r.changed.length > 200 && <li>and {num(r.changed.length - 200)} more</li>}</ul>}
    {r.stays.length > 0 && <><p><b>{plural(r.stays.length, "keyword")}</b> decided by a person {r.stays.length === 1 ? "stays" : "stay"} as {r.stays.length === 1 ? "it is" : "they are"}. The new rule shows beside {r.stays.length === 1 ? "it" : "them"}.</p><ul className="res-effects">{r.stays.slice(0, 50).map((s) => <li key={s.keyword}><b>{s.keyword}</b><span>stays on {s.verdict}</span></li>)}</ul></>}
    <footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" data-first onClick={onApply}>{apply}</button></footer></Dialog>;
}

/** Keywords that have a page are leaving Keep: name the pages and ask. */
export function PagesDialog({ hits, names, onClose, onPick }: { hits: PageHit[]; names: Record<string, string>; onClose: () => void; onPick: (p: "update" | "leave") => void }) {
  return <Dialog title="This changes the page map" onClose={onClose}><p>{hits.length === 1 ? "This page uses" : "These pages use"} the keywords you are changing:</p>
    <ul className="res-effects">{hits.map((h) => <li key={h.page}><b>{names[h.page] ?? "Page"}</b><span>{h.keywords.slice(0, 5).join(", ")}{h.keywords.length > 5 ? ` and ${h.keywords.length - 5} more` : ""}</span></li>)}</ul>
    <p>The website itself doesn&apos;t change either way.</p>
    <footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn" onClick={() => onPick("leave")}>Change here, leave the pages</button><button type="button" className="btn-primary" data-first onClick={() => onPick("update")}>Change and update the pages</button></footer></Dialog>;
}

type FieldKey = keyof Fields;
export function fieldChoices(field: FieldKey, services: State["services"]): [string, string][] {
  const l: Partial<Record<FieldKey, Record<string, string>>> = { verdict: VERDICT_LABEL, reason: EXCLUDE_REASON_LABEL, intent: SOP_INTENT_LABEL, priority: PRIORITY_LABEL, google: SERP_SHOWS_LABEL };
  return field === "service" ? [["", "No service"], ...Object.entries(services).map(([id, s]): [string, string] => [id, s.name])] : [...(field === "priority" || field === "google" ? [["", field === "google" ? "Not checked" : "None"] as [string, string]] : []), ...Object.entries(l[field] ?? {})];
}
/** Change one field for the ticked groups, the ones shown, or everything containing a word. Counts first. */
export function BulkDialog({ state, groups, ticked, shown, onClose, onApply }: { state: State; groups: Group[]; ticked: Group[]; shown: Group[]; onClose: () => void; onApply: (e: Edit) => void }) {
  const [scope, setScope] = useState<"ticked" | "shown" | "contains">(ticked.length ? "ticked" : "contains"), [text, setText] = useState(""), [field, setField] = useState<FieldKey>("verdict"), [value, setValue] = useState("keep"), [reason, setReason] = useState<ExcludeReason>("not_sold"), [all, setAll] = useState(false);
  const word = normKw(text), pool = scope === "contains" ? (word ? Object.keys(state.kws).filter((id) => state.kws[id].k.includes(word)) : []) : (scope === "ticked" ? ticked : shown).flatMap((g) => g.ids);
  const byPerson = pool.filter((id) => state.kws[id].l.includes(field)), ids = all ? pool : pool.filter((id) => !byPerson.includes(id)), inGroups = groups.filter((g) => g.ids.some((id) => ids.includes(id))).length;
  const set = (field === "area" ? { area: value.trim() || null } : field === "verdict" ? { verdict: value as Verdict, ...(value === "exclude" ? { reason } : {}) } : { [field]: value || null }) as Fields;
  return <Dialog title="Change many at once" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (ids.length) onApply({ op: "set", ids, set, ...(field === "verdict" && !all ? { undecided: true } : {}) }); }}>
    <div className="map-choose">
      {ticked.length > 0 && <label className={cn(scope === "ticked" && "is-on")}><input type="radio" name="scope" checked={scope === "ticked"} onChange={() => setScope("ticked")} /><span>{plural(ticked.length, "ticked group")}</span></label>}
      <label className={cn(scope === "contains" && "is-on")}><input type="radio" name="scope" checked={scope === "contains"} onChange={() => setScope("contains")} /><span>Every keyword containing…</span></label>
      <label className={cn(scope === "shown" && "is-on")}><input type="radio" name="scope" checked={scope === "shown"} onChange={() => setScope("shown")} /><span>{plural(shown.length, "group")} in the list now</span></label></div>
    {scope === "contains" && <input className="input" data-first aria-label="Containing" placeholder="A word or part of one" value={text} onChange={(e) => setText(e.target.value)} />}
    <div className="res-two"><label><span className="label">Change</span><Select className="input" value={field} onChange={(e) => { const f = e.target.value as FieldKey; setField(f); setValue(f === "verdict" ? "keep" : f === "area" ? "" : fieldChoices(f, state.services)[0]?.[0] ?? ""); }}><option value="verdict">Verdict</option><option value="intent">Intent</option><option value="service">Service</option><option value="area">Area</option><option value="priority">Priority</option><option value="google">Google shows</option><option value="reason">Reason (excluded ones)</option></Select></label>
      <label><span className="label">To</span>{field === "area" ? <input className="input" value={value} placeholder="Leave empty for no area" onChange={(e) => setValue(e.target.value)} /> : <Select className="input" value={value} onChange={(e) => setValue(e.target.value)}>{fieldChoices(field, state.services).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}{field === "area" && <small className="field-note">One place: a city, state or country.</small>}</label></div>
    {field === "verdict" && value === "exclude" && <label><span className="label">Reason</span><Select className="input" value={reason} onChange={(e) => setReason(e.target.value as ExcludeReason)}>{options(EXCLUDE_REASON_LABEL)}</Select></label>}
    {byPerson.length > 0 && <label className="map-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Also change {plural(byPerson.length, "keyword")} a person already set</label>}
    <p role="status">{ids.length ? <>This changes <b>{plural(ids.length, "keyword")}</b> in {plural(inGroups, "group")}{ids.length <= 4 ? `: ${ids.map((id) => state.kws[id].k).join(", ")}` : `, such as ${ids.slice(0, 3).map((id) => state.kws[id].k).join(", ")}`}.</> : scope === "contains" && !word ? "Type a word to see what it changes." : "Nothing to change."}</p>
    <footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ids.length}>Change {num(ids.length)}</button></footer></form></Dialog>;
}

export function AddDialog({ onClose, onApply }: { onClose: () => void; onApply: (lines: string[]) => void }) {
  const [text, setText] = useState(""), lines = [...new Set(text.split(/[\n\t]+/).map((l) => l.trim()).filter(Boolean))];
  return <Dialog title="Add keywords" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (lines.length) onApply(lines); }}><textarea className="input" data-first rows={8} aria-label="Keywords, one per line" placeholder={"piano lessons near me\npiano lesson price"} value={text} onChange={(e) => setText(e.target.value)} /><small className="field-note">One keyword per line. You can paste a column from a spreadsheet. Ones already on the list are left alone.</small><footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!lines.length}>Add {lines.length ? plural(lines.length, "keyword") : ""}</button></footer></form></Dialog>;
}

export function ImportDialog({ state, env, onClose, onApply }: { state: State; env: Env; onClose: () => void; onApply: (e: Edit) => void }) {
  const [text, setText] = useState(""), r = useMemo(() => (text.trim() ? planImport(state, text, env, newId) : null), [text, state, env]);
  return <Dialog title="Import a spreadsheet" onClose={onClose} wide><p>Export the sheet, change it, then bring it back: choose the CSV file, or copy the cells and paste them here. Rows you leave out stay as they are.</p>
    <input type="file" accept=".csv,.tsv,.txt,text/csv" aria-label="CSV file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(f.size > 8e6 ? "" : await f.text()); }} /><textarea className="input" rows={5} aria-label="Pasted cells" placeholder="…or paste the cells, with the heading row" value={text} onChange={(e) => setText(e.target.value)} /><small className="field-note">Keep the heading row: the Hub finds the columns by their names. One keyword per row.</small>
    {r && <div className="map-import"><p><b>{r.lines.length ? plural(r.lines.length, "change") : "No changes"}</b>{r.problems.length ? ` · ${plural(r.problems.length, "problem")}` : ""}</p>{r.problems.length > 0 && <ul className="is-bad">{r.problems.slice(0, 50).map((l, i) => <li key={i}>{l}</li>)}</ul>}<ul>{r.lines.slice(0, 200).map((l, i) => <li key={i}>{l}</li>)}</ul></div>}
    <footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!r?.edit} onClick={() => r?.edit && onApply(r.edit)}>Apply {r?.lines.length ? plural(r.lines.length, "change") : ""}</button></footer></Dialog>;
}

type Entry = Awaited<ReturnType<typeof loadHistory>>[number];
export function HistoryDialog({ rows, ro, onClose, onBack }: { rows: Entry[]; ro: boolean; onClose: () => void; onBack: (n: number) => void }) {
  const newest = rows.find((r) => r.state === "done")?.n;
  return <Dialog title="Change history" onClose={onClose} wide>{rows.length ? <ul className="map-versions res-history">{rows.map((h) => <li key={h.n} className={cn(h.state !== "done" && "is-undone")}><span>{h.label}<small>{h.by} · {when(h.at)}{h.state !== "done" ? " · undone" : ""}</small></span>{!ro && h.state === "done" && h.n !== newest && <button type="button" className="btn btn-sm" onClick={() => onBack(h.n)}>Go back to here</button>}</li>)}</ul> : <p>No changes yet.</p>}<p>Going back is a change too, so you can undo it.</p></Dialog>;
}

export function TestDialog({ test, busy, error, onClose, onRun }: { test: AiTest | null; busy: boolean; error: string | null; onClose: () => void; onRun: () => void }) {
  return <Dialog title="How good is the AI for this client?" onClose={onClose} wide><p>The AI reads groups your team already decided, without seeing the answers. Nothing on the list changes. It uses a little AI credit.</p>
    {error && <p className="map-note is-bad">{error}</p>}
    {test && <><div className="res-cards"><div><b>{test.rate}%</b><span>agrees with your team</span><small>{num(test.match)} of {plural(test.groups, "group")}</small></div><div><b>{test.sureRate}%</b><span>right when it says “Sure”</span><small>{num(test.sureMatch)} of {num(test.sure)}</small></div><div className={cn(test.wrongExcludes.length > 0 && "is-bad")}><b>{num(test.wrongExcludes.length)}</b><span>wrong “Sure” excludes</span><small>these would lose real leads</small></div></div>
      {test.wrongExcludes.length > 0 && <><h3>Wrong “Sure” excludes</h3><ul className="res-effects">{test.wrongExcludes.map((r) => <li key={r.keyword}><b>{r.keyword}</b><span>{num(r.searches)}/mo · your team: {VERDICT_LABEL[r.human]} · AI: {r.why || "no reason"}</span></li>)}</ul></>}
      {test.wrongKeeps.length > 0 && <><h3>Wrong “Sure” keeps</h3><ul className="res-effects">{test.wrongKeeps.slice(0, 50).map((r) => <li key={r.keyword}><b>{r.keyword}</b><span>{r.why}</span></li>)}</ul></>}
      <p>{when(test.at)} by {test.by} · {usd(test.cost)}{test.noAnswer ? ` · no answer for ${test.noAnswer}` : ""}</p></>}
    <footer><button type="button" className="btn" onClick={onClose}>Close</button><button type="button" className="btn-primary" disabled={busy} onClick={onRun}>{busy ? "Testing… this can take a few minutes" : test ? "Test again" : "Run the test"}</button></footer></Dialog>;
}

/** Type to find a group. Enter moves the keywords there. */
export function GroupPicker({ title, groups, onClose, onPick }: { title: string; groups: Group[]; onClose: () => void; onPick: (key: string) => void }) {
  const [q, setQ] = useState(""), [at, setAt] = useState(0), words = q.toLowerCase().split(/\s+/).filter(Boolean), hits = groups.filter((g) => words.every((w) => g.name.toLowerCase().includes(w))), n = Math.min(at, hits.length - 1);
  return <Dialog title={title} onClose={onClose}><input className="input" data-first role="combobox" aria-expanded aria-controls="res-pick" aria-activedescendant={hits[n] ? `res-pick-${n}` : undefined} aria-label="Find a group" placeholder="Find a group…" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(hits.length - 1, n + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(0, n - 1)); } else if (e.key === "Enter" && hits[n]) { e.preventDefault(); onPick(hits[n].key); } }} />
    {hits.length ? <Rows id="res-pick" role="listbox" aria-label="Groups" className="map-picks" items={hits} height={50} focus={n} row={(g, i) => <div key={g.key} id={`res-pick-${i}`} role="option" aria-selected={i === n} className={cn("map-pick", i === n && "is-on")} onPointerMove={() => i !== n && setAt(i)} onClick={() => onPick(g.key)}><strong>{g.name}</strong><span>{plural(g.ids.length, "keyword")} · {num(g.searches)}/mo</span></div>} /> : <p className="map-none">No group matches.</p>}</Dialog>;
}
