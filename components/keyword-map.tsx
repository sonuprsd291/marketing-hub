"use client";
import { Select } from "@/components/select";
import { MAIN_KEYWORD, mainKeywordLabel } from "@/lib/page-keyword-rules";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ExternalLink, Lock, Redo2, Search, Star, Undo2 } from "lucide-react";
import Link from "@/components/client-link";
import { cn, num } from "@/lib/format";
import { editMap, previewSave, restoreMap, saveMap, suggestPages } from "@/app/(app)/seo/map-actions/actions";
import type { MapView, SavePreview } from "@/lib/seo-map";
import { applyEdit, byPage, findIssues, needsSave, notBuilt, pageName, planImport, playPatch, rowOrder, saveSet, shortUrl, toCsv, type Edit, type Env, type Issue, type MapPage, type MapState, type PageFields } from "@/lib/seo-map-edit";
import { makeReader } from "@/lib/seo-group-rules";
import { pageKeyOf } from "@/lib/seo-safe-rules";
import { ACTION_HELP, ACTION_LABEL, PAGE_STATUS_LABEL, PAGE_TYPE_LABEL, PRIORITY_LABEL, SOP_INTENT_HELP, SOP_INTENT_LABEL } from "@/lib/seo-sop-keywords";
import type { PageList } from "@/lib/page-address";
import { Dialog, Help, Inline, PagePicker, Rows, type Choice } from "./map-parts";
import { PageListNote, PageListProvider, PageSelect } from "./page-select";
import { sumVolumes } from "@/lib/seo-number-rules";
import { useAllowed } from "./permissions";

type Row = { id: string; page: MapPage | null; name: string; url: string | null; kws: string[]; searches: number; issues: Issue[]; /** Has no live page, whatever address was typed for it. */ planned: boolean };
type Filter = "mapped" | "all" | "attention" | "new" | "existing" | "approved" | "empty";
type Open = { kind: "move"; kws: string[] } | { kind: "merge"; pages: string[] } | { kind: "save"; info: SavePreview } | { kind: "remove"; pages: string[] } | { kind: "import" } | { kind: "versions" } | { kind: "keys" } | { kind: "split"; kws: string[] } | { kind: "redirect"; page: string } | null;
const FREE = "unassigned", ROW = 62, KROW = 40;
const newId = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const options = <T extends string>(l: Record<T, string>, skip: string[] = []) => (Object.entries(l) as [T, string][]).filter(([k]) => !skip.includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** What a keyword is about, worked out once per keyword. */
function topicReader(view: MapView) {
  const reader = makeReader(view.context), seen = new Map<string, string>();
  return (k: string, intent: string) => { const id = `${intent}|${k}`; let v = seen.get(id); if (!v) { v = reader.read(k, { intent }).key; seen.set(id, v); } return v; };
}
/** Every row of the map, plus live pages that have no keywords yet. */
function rowsOf(view: MapView, state: MapState, groups: Map<string | null, string[]>, issues: Issue[], sum: (ks: string[]) => number, planned: (p: MapPage) => boolean): Row[] {
  const byIssue = new Map<string, Issue[]>(); for (const i of issues) byIssue.set(i.page, [...(byIssue.get(i.page) ?? []), i]);
  const titles = new Map(view.site.map((s) => [s.id, s.title])), used = new Set(Object.values(state.pages).filter((p) => p.url).map((p) => pageKeyOf(p.url!)));
  const out: Row[] = Object.values(state.pages).map((p) => { const kws = groups.get(p.id) ?? []; return { id: p.id, page: p, name: pageName(p, p.url ? view.siteTitles[pageKeyOf(p.url)] ?? titles.get(p.id) : null), url: p.url, kws, searches: sum(kws), issues: byIssue.get(p.id) ?? [], planned: planned(p) }; });
  for (const s of view.site) if (!state.pages[s.id] && !used.has(pageKeyOf(s.url)) && !state.hidden[pageKeyOf(s.url)]) out.push({ id: s.id, page: null, name: s.title || shortUrl(s.url), url: s.url, kws: [], searches: 0, issues: [], planned: false });
  return out;
}

export function KeywordMap({ clientId, name, view: first, list, start }: { clientId: string; name: string; view: MapView; list: PageList; start?: string }) {
  const can = useAllowed("edit_content"), ro = !can;
  const [view, setView] = useState(first), [state, setState] = useState<MapState>(first.state), [tags, setTags] = useState({ undo: first.undo, redo: first.redo });
  const [busy, setBusy] = useState(0), [work, setWork] = useState<string | null>(null), [say, setSay] = useState<{ text: string; bad?: boolean; undo?: boolean } | null>(null);
  const [at, setAt] = useState<string | null>(start && (start === FREE || first.state.pages[start]) ? start : null), [ticked, setTicked] = useState<Set<string>>(new Set()), [kwTicked, setKwTicked] = useState<Set<string>>(new Set());
  const [picked, setFilter] = useState<Filter | null>(null), [q, setQ] = useState(""), [open, setOpen] = useState<Open>(null), [over, setOver] = useState<string | null>(null), [phone, setPhone] = useState(false);
  const now = useRef(state), rev = useRef(first.rev), queue = useRef<Promise<unknown>>(Promise.resolve()), waiting = useRef(0), dragged = useRef<string[]>([]), root = useRef<HTMLDivElement>(null), find = useRef<HTMLInputElement>(null), listBox = useRef<HTMLDivElement>(null);
  const put = useCallback((s: MapState) => { now.current = s; setState(s); }, []);

  const facts = useMemo(() => new Map(view.keywords.map((k) => [k.k, k])), [view]);
  const size = useCallback((k: string) => { const f = facts.get(k); return f ? (f.s ?? 0) * 1000 + f.i : 0; }, [facts]);
  const env = useMemo<Env>(() => ({ site: new Map(view.site.map((s) => [s.id, s])), size, ...(view.builtKeys.length ? { live: new Set(view.builtKeys) } : {}) }), [view, size]);
  const keyOf = useMemo(() => topicReader(view), [view]);
  const planned = useMemo(() => { const live = new Set(view.builtKeys), gone = new Set(view.goneKeys); return (p: MapPage) => notBuilt(p, live, gone); }, [view]), called = useCallback((p: MapPage) => pageName(p, p.url ? view.siteTitles[pageKeyOf(p.url)] ?? view.site.find((s) => pageKeyOf(s.url) === pageKeyOf(p.url!))?.title : null), [view]);
  // The React Compiler is not used here, so these stay memoised by hand: 2,000 keywords are too many to regroup on every render.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const groups = useMemo(() => byPage(state, size), [state, size]), issues = useMemo(() => findIssues(state, groups, keyOf, called), [state, groups, keyOf, called]);
  const sum = useCallback((ks: string[]) => sumVolumes(ks.map((k) => ({ searches: facts.get(k)?.s, volumeKey: facts.get(k)?.v }))), [facts]);

  // ── Rows. The order is fixed while someone works, so nothing jumps under the cursor. ──
  const place = useMemo(() => new Map(rowsOf(view, view.state, byPage(view.state, size), [], sum, planned).sort((a, b) => Number(!a.kws.length) - Number(!b.kws.length) || (a.page && b.page ? rowOrder(a.page, a.searches) - rowOrder(b.page, b.searches) : 0) || (a.name < b.name ? -1 : 1)).map((r, i) => [r.id, i])), [view, size, sum, planned]);
  const rows = useMemo(() => rowsOf(view, state, groups, issues, sum, planned).sort((a, b) => (place.get(a.id) ?? -1) - (place.get(b.id) ?? -1)), [view, state, groups, issues, sum, place, planned]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const free = useMemo(() => groups.get(null) ?? [], [groups]), full = rows.filter((r) => r.kws.length), hard = (r: Row) => r.issues.some((i) => i.kind !== "suggestion");
  const filter: Filter = picked ?? (full.length ? "mapped" : "all");
  const count = { mapped: full.length, all: rows.length, attention: rows.filter((r) => r.issues.length).length, new: full.filter((r) => r.planned).length, existing: full.filter((r) => !r.planned).length, approved: full.filter((r) => r.page?.approved).length, empty: rows.filter((r) => !r.kws.length).length };
  const ready = full.filter((r) => !r.page!.approved && !hard(r)), blocked = rows.filter(hard), dirty = useMemo(() => needsSave(saveSet(view.live, state)), [view, state]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = (r: Row) => !words.length || words.every((w) => r.name.toLowerCase().includes(w) || (r.url ?? "").toLowerCase().includes(w) || (r.page?.main ?? "").includes(w) || r.kws.some((k) => k.includes(w)));
  const shown = rows.filter((r) => (filter === "all" || (filter === "mapped" && r.kws.length) || (filter === "attention" && r.issues.length) || (filter === "new" && r.planned && r.kws.length) || (filter === "existing" && !r.planned && r.kws.length) || (filter === "approved" && r.page?.approved && r.kws.length) || (filter === "empty" && !r.kws.length)) && hit(r));
  const current = at === FREE ? null : byId.get(at ?? "") ?? null, sel = at === FREE ? FREE : current?.id ?? null, index = shown.findIndex((r) => r.id === sel);
  const [part, setPart] = useState<Part>("all");
  const hinted = free.filter((k) => { const p = state.hints[k]?.page; return p && state.hints[k].kind !== "check" && (state.pages[p] || env.site.has(p)); });

  // ── Edits: shown at once, saved in order behind the scenes ──
  const send = useCallback((edit: Edit | "undo" | "redo") => {
    waiting.current++; setBusy((n) => n + 1);
    const job = queue.current.then(async () => {
      const r = await editMap(clientId, edit, rev.current).catch(() => ({ error: "Not saved: the Hub couldn't be reached. Check your connection." }) as { error: string; state?: MapState });
      waiting.current--;
      if ("error" in r) { setSay({ text: r.error, bad: true }); if (r.state) put(r.state); else setWork("offline"); return; }
      rev.current = r.rev; setTags({ undo: r.undo, redo: r.redo });
      if (r.state && !waiting.current) put(r.state); else if (r.patch) put(playPatch(now.current, r.patch));
      if (typeof edit === "string") setSay({ text: r.label });
    }).finally(() => setBusy((n) => n - 1));
    queue.current = job; return job;
  }, [clientId, put]);
  const edit = useCallback((e: Edit): boolean => {
    try { const r = applyEdit(now.current, e, env, { website: view.website }); if (!r.patch.length) return true; put(r.state); setTags({ undo: r.label, redo: null }); setSay({ text: `Done: ${r.label}`, undo: true }); setKwTicked(new Set()); void send(e); return true; }
    catch (x) { setSay({ text: x instanceof Error ? x.message : "That didn't work.", bad: true }); return false; }
  }, [env, put, send, view]);
  const step = useCallback((d: "undo" | "redo") => { if (d === "undo" ? tags.undo : tags.redo) void send(d); }, [send, tags]);
  const fresh = (v: MapView) => { setView(v); put(v.state); rev.current = v.rev; setTags({ undo: v.undo, redo: v.redo }); setTicked(new Set()); setKwTicked(new Set()); };
  const busyWith = async <T,>(label: string, job: () => Promise<T | { error: string }>): Promise<T | null> => { setWork(label); await queue.current; try { const r = await job(); if (r && typeof r === "object" && "error" in r) { setSay({ text: (r as { error: string }).error, bad: true }); return null; } return r as T; } catch { setSay({ text: "The Hub didn't answer in time. Nothing was lost; try again.", bad: true }); return null; } finally { setWork(null); } };
  const suggest = async () => { const r = await busyWith("Reading the site and grouping keywords…", () => suggestPages(clientId)); if (r) { fresh(r.view); setFilter("all"); setSay({ text: r.changed ? `${r.total}.${r.counts.check ? ` ${plural(r.counts.check, "keyword")} to check first.` : ""}${r.counts.outside ? ` ${num(r.counts.outside)} not in profile.` : ""} Nothing is built or saved yet.` : "The suggestion is the same as before.", undo: r.changed }); } };
  const askSave = async () => { const r = await busyWith("Checking what changes…", () => previewSave(clientId)); if (r) { if (r.any) setOpen({ kind: "save", info: r }); else setSay({ text: r.waiting ? "Approve a page first. Only approved pages are saved." : "Everything is saved already." }); } };
  const save = async (info: SavePreview, risk: boolean) => { setOpen(null); const r = await busyWith("Saving the map…", () => saveMap(clientId, info.rev, risk)); if (r) { fresh(r.view); setSay({ text: "Saved. The earlier map is kept under More → Versions." }); } };

  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (waiting.current) e.preventDefault(); }; window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, []);
  useEffect(() => { if (!say || say.bad) return; const t = setTimeout(() => setSay(null), 9000); return () => clearTimeout(t); }, [say]);

  const go = (id: string | null, detail = false) => { setAt(id); setKwTicked(new Set()); if (detail) { setPhone(true); const top = root.current?.getBoundingClientRect().top ?? 0; if (top > 160) root.current?.scrollIntoView({ block: "start" }); else if (top < 0 && innerWidth < 900) requestAnimationFrame(() => root.current?.querySelector(".map-detail")?.scrollIntoView({ block: "start" })); } };
  const nextOf = (pool: Row[]) => { const from = rows.findIndex((r) => r.id === sel), ids = new Set(pool.map((r) => r.id)); return rows.slice(from + 1).find((r) => ids.has(r.id)) ?? pool.find((r) => r.id !== sel) ?? null; };
  const nextIssue = () => { const r = sel && blocked.some((b) => b.id === sel) ? nextOf(blocked) ?? blocked[0] : blocked[0]; if (r) { setFilter("attention"); setQ(""); go(r.id, true); } };
  const approveNext = () => { const r = current && ready.some((x) => x.id === current.id) ? current : ready[0]; if (!r) return; if (r.id !== sel) { go(r.id, true); return; } if (edit({ op: "approve", pages: [r.id], on: true })) { const n = nextOf(ready.filter((x) => x.id !== r.id)); if (n) { if (filter === "attention") setFilter("all"); go(n.id, true); } } };
  const drop = (id: string | null) => { setOver(null); const ks = dragged.current; dragged.current = []; if (ks.length) edit({ op: "move", kws: ks, to: id }); };

  // ── Keyboard ──
  const pool = ticked.size ? [...ticked].filter((id) => byId.has(id)) : sel && sel !== FREE ? [sel] : [];
  const kwPool = at === FREE ? free : current?.kws ?? [], chosen = kwPool.filter((k) => kwTicked.has(k));
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, typing = t.closest("input:not([type=checkbox]),textarea,select,[contenteditable],[role=combobox]"), mod = e.ctrlKey || e.metaKey;
      if (document.querySelector("dialog[open]") || !root.current) return;
      if (mod && !typing && !ro && e.key.toLowerCase() === "z") { e.preventDefault(); step(e.shiftKey ? "redo" : "undo"); return; }
      if (mod && !typing && !ro && e.key.toLowerCase() === "y") { e.preventDefault(); step("redo"); return; }
      if (typing || mod || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "/") { e.preventDefault(); find.current?.focus(); } else if (k === "?") { e.preventDefault(); setOpen({ kind: "keys" }); }
      else if (ro) return;
      else if (k === "m" && chosen.length) { e.preventDefault(); setOpen({ kind: "move", kws: chosen }); } else if (k === "n" && chosen.length) { e.preventDefault(); setOpen({ kind: "split", kws: chosen }); }
      else if (k === "a" && pool.length) { e.preventDefault(); const on = pool.some((id) => !byId.get(id)?.page?.approved); edit({ op: "approve", pages: pool, on }); }
      else if (k === "g" && ticked.size > 1) { e.preventDefault(); setOpen({ kind: "merge", pages: pool }); }
    };
    document.addEventListener("keydown", f); return () => document.removeEventListener("keydown", f);
  });
  const listKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT" && e.key === " ") return;
    const move = (i: number) => { e.preventDefault(); const r = shown[Math.max(0, Math.min(shown.length - 1, i))]; if (r) go(r.id); };
    if (e.key === "ArrowDown") move(index + 1); else if (e.key === "ArrowUp") move(index < 0 ? 0 : index - 1); else if (e.key === "Home") move(0); else if (e.key === "End") move(shown.length - 1); else if (e.key === "PageDown") move(index + 8); else if (e.key === "PageUp") move(index - 8);
    else if (e.key === " " && sel && sel !== FREE) { e.preventDefault(); toggle(sel); } else if (e.key === "Enter" && sel) { e.preventDefault(); setPhone(true); root.current?.querySelector<HTMLElement>(".map-detail button, .map-detail input")?.focus(); }
    else if (e.key === "Delete" && pool.length && !ro) { e.preventDefault(); setOpen({ kind: "remove", pages: pool }); }
  };
  const last = useRef<string | null>(null);
  const toggle = (id: string, range = false) => { setTicked((s) => { const n = new Set(s), a = shown.findIndex((r) => r.id === last.current), b = shown.findIndex((r) => r.id === id); if (range && a >= 0 && b >= 0) for (const r of shown.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(r.id); else if (n.has(id)) n.delete(id); else n.add(id); return n; }); last.current = id; };

  const choices = (skip: string | null): Choice[] => rows.filter((r) => r.id !== skip).map((r) => ({ id: r.id, name: r.name, sub: `${r.url ? shortUrl(r.url) : "Planned, not built"}${r.page?.main ? ` · ${r.page.main}` : ""} · ${plural(r.kws.length, "keyword")}`, find: `${r.name} ${r.url ?? "new page"} ${r.kws.join(" ")}`.toLowerCase() }));
  const setPages = (pages: string[], set: PageFields) => edit({ op: "set", pages, set });
  const exportCsv = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([toCsv(now.current, env, (k) => facts.get(k)?.s ?? null)], { type: "text/csv" })); a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-keyword-review.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

  // ── The one main button ──
  const phase = !full.length ? 0 : blocked.length ? 1 : ready.length ? 2 : dirty ? 3 : 4;
  const main = phase === 0 ? "Suggest pages" : phase === 1 ? `Fix next (${blocked.length} left)` : phase === 2 ? (current && ready.some((r) => r.id === current.id) ? "Approve and next" : "Review next page") : phase === 3 ? "Save the map" : null;
  const tooMany = count.new > count.existing, easy = ready.filter((r) => !r.planned);
  const STEPS = [["Group", "The Hub suggests pages"], ["Fix", `${blocked.length} to fix`], ["Approve", `${count.approved} of ${full.length}`], ["Save", dirty ? "Changes to save" : ready.length ? "After approval" : "Up to date"]] as const;

  return <PageListProvider clientId={clientId} list={list}><div ref={root} className={cn("map", phone && "is-detail")}>
    <div className="map-top">
      <ol className="map-steps" aria-label="Steps">{STEPS.map(([t, s], i) => <li key={t} aria-current={phase === i ? "step" : undefined} className={cn(phase > i && "is-done", phase === i && "is-now")}><b>{phase > i ? <Check size={12} aria-label="Done" /> : i + 1}</b><span>{t}<small>{s}</small></span></li>)}</ol>
      <div className="map-actions">
        <span className="map-saved" role="status">{work && work !== "offline" ? work : busy ? "Saving draft…" : work === "offline" ? "Draft not saved" : ro ? "View only" : "Draft saved"}</span>
        <button type="button" className="map-icon" disabled={!tags.undo || ro} onClick={() => step("undo")} aria-label={tags.undo ? `Undo: ${tags.undo}` : "Undo"} title={tags.undo ? `Undo: ${tags.undo} (Ctrl+Z)` : "Nothing to undo"}><Undo2 size={16} /></button>
        <button type="button" className="map-icon" disabled={!tags.redo || ro} onClick={() => step("redo")} aria-label={tags.redo ? `Redo: ${tags.redo}` : "Redo"} title={tags.redo ? `Redo: ${tags.redo} (Ctrl+Shift+Z)` : "Nothing to redo"}><Redo2 size={16} /></button>
        <details className="map-more"><summary className="btn btn-sm">More</summary><div onClick={(e) => { e.currentTarget.parentElement!.removeAttribute("open"); }}>
          {phase > 0 && !ro && <button type="button" onClick={suggest}>Update suggestions<small>Locked pages stay as they are</small></button>}
          {!ro && <button type="button" onClick={() => setOpen({ kind: "import" })}>Import a spreadsheet</button>}
          <button type="button" onClick={exportCsv}>Export a spreadsheet</button><button type="button" onClick={() => setOpen({ kind: "versions" })}>Versions and history</button><button type="button" onClick={() => setOpen({ kind: "keys" })}>Keyboard shortcuts</button></div></details>
        {dirty && phase < 3 && !ro && <button type="button" className="btn btn-sm" disabled={!!work} onClick={askSave}>Save</button>}
        {!ro && easy.length > 0 && <button type="button" className="btn btn-sm" disabled={!!work} title="Existing pages with nothing to fix. New pages are approved one by one. Nothing is saved or changed on the website yet." onClick={() => edit({ op: "approve", pages: easy.map((r) => r.id), on: true })}>Approve {num(easy.length)} existing {easy.length === 1 ? "page" : "pages"}</button>}
        {main && !ro ? <button type="button" className="btn-primary btn-sm" disabled={!!work && work !== "offline"} onClick={() => { if (phase === 0) void suggest(); else if (phase === 1) nextIssue(); else if (phase === 2) approveNext(); else void askSave(); }}>{main}</button> : phase === 4 && <Link className="btn-primary btn-sm" href={`/seo/briefs?client=${clientId}`}>Write page briefs</Link>}
      </div>
      <div className="map-progress"><progress max={Math.max(1, full.length)} value={count.approved} aria-label="Pages approved" /><span><b>{plural(full.length, "page")}: {num(count.existing)} existing, {num(count.new)} new</b> · {count.approved} approved · {num(free.length)} unassigned</span></div>
      {tooMany && <p className="map-warn">More new pages ({num(count.new)}) than existing ones ({num(count.existing)}). Check each new page against its closest page before you approve it, and that the whole sitemap was read.</p>}
    </div>

    <div className="map-body">
      <section className="map-list" aria-label="Pages">
        <div className="map-find"><Search size={14} aria-hidden /><input ref={find} type="search" placeholder="Find a page or keyword" aria-label="Find a page or keyword" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); listBox.current?.focus(); if (shown[0] && index < 0) go(shown[0].id); } }} /></div>
        <div className="map-filters" role="group" aria-label="Show">{([["mapped", "With keywords"], ["attention", "Needs attention"], ["new", "Planned, not built"], ["existing", "Existing"], ["approved", "Approved"], ["empty", "No keywords"], ["all", "All"]] as [Filter, string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} <i>{num(count[k])}</i></button>)}</div>
        {ticked.size > 0 && !ro && <div className="map-bulk" role="toolbar" aria-label="Change the ticked pages"><b>{ticked.size} ticked</b>
          <button type="button" className="btn btn-sm" onClick={() => edit({ op: "approve", pages: pool, on: true })}>Approve</button>
          {ticked.size > 1 && <button type="button" className="btn btn-sm" onClick={() => setOpen({ kind: "merge", pages: pool })}>Merge…</button>}
          <Select aria-label="Set action" value="" onChange={(e) => e.target.value && setPages(pool, { action: e.target.value } as PageFields)}><option value="">Action…</option>{options(ACTION_LABEL, ["merge"])}</Select>
          <Select aria-label="Set priority" value="" onChange={(e) => e.target.value && setPages(pool, { priority: e.target.value } as PageFields)}><option value="">Priority…</option>{options(PRIORITY_LABEL)}</Select>
          <Select aria-label="Set status" value="" onChange={(e) => e.target.value && setPages(pool, { status: e.target.value } as PageFields)}><option value="">Status…</option>{options(PAGE_STATUS_LABEL)}</Select>
          <button type="button" className="btn btn-sm" onClick={() => setOpen({ kind: "remove", pages: pool })}>Remove…</button><button type="button" className="map-clear" onClick={() => setTicked(new Set())}>Clear</button></div>}
        <div ref={listBox} tabIndex={0} role="listbox" aria-label={`${plural(shown.length, "page")}. Arrow keys to move, Space to tick, Enter to open.`} aria-multiselectable aria-activedescendant={index >= 0 ? `map-${sel}` : undefined} className="map-listbox" onKeyDown={listKey}>
          {shown.length ? <Rows items={shown} height={ROW} focus={index} row={(r) => <PageRow key={r.id} r={r} on={r.id === sel} ticked={ticked.has(r.id)} over={over === r.id} frozen={r.url ? view.frozen[pageKeyOf(r.url)] : undefined} hard={hard(r)} ro={ro}
            open={() => go(r.id, true)} tick={(range) => toggle(r.id, range)} dragOver={(v) => setOver(v ? r.id : null)} drop={() => drop(r.id)} />} />
            : <p className="map-none">{q ? "Nothing matches this search." : filter === "attention" ? "Nothing needs attention." : full.length ? "No pages here." : "No pages yet. Press “Suggest pages”."}</p>}
        </div>
        <button type="button" className={cn("map-free", sel === FREE && "is-on", over === FREE && "is-over")} onClick={() => go(FREE, true)} onDragOver={(e) => { e.preventDefault(); setOver(FREE); }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); drop(null); }}>
          <span>Unassigned keywords</span><b>{num(free.length)}</b>{hinted.length > 0 && <small>{num(hinted.length)} with a suggestion</small>}</button>
      </section>

      <section className="map-detail" aria-label="Selected page">
        <button type="button" className="map-back" onClick={() => setPhone(false)}><ChevronLeft size={15} /> All pages</button>
        {sel === FREE ? <><header className="map-head"><h2>Unassigned keywords</h2><p>Kept keywords without a page. They stay here until you give them one, so nothing gets lost.</p>
            {hinted.length > 0 && !ro && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "accept", kws: hinted })}>Accept all {num(hinted.length)} suggestions</button>}</header>
          <FreeTabs free={free} state={state} pick={part} setPick={setPart} />
          <KeywordList key={`free-${part}`} kws={free.filter((k) => part === "all" || partOf(state, k) === part)} facts={facts} state={state} rows={byId} ticked={kwTicked} setTicked={setKwTicked} ro={ro} edit={edit} ask={setOpen} drag={(ks) => { dragged.current = ks; }} page={null} /></>
          : current ? <Detail key={current.id} r={current} rows={byId} state={state} facts={facts} frozen={current.url ? view.frozen[pageKeyOf(current.url)] : undefined} ro={ro} edit={edit} ask={setOpen} go={(id) => go(id, true)} ticked={kwTicked} setTicked={setKwTicked} drag={(ks) => { dragged.current = ks; }} clientId={clientId} saved={!!view.live.pages[current.id]} />
          : <div className="map-blank"><h2>{full.length ? "Choose a page" : "Start by grouping the keywords"}</h2><p>{full.length ? "Pick a page on the left to see its keywords and approve it." : "The Hub groups your kept keywords, matches them to live pages and suggests a new page only where none fits. You check it before anything is saved."}</p>{!full.length && !ro && <button type="button" className="btn-primary" disabled={!!work} onClick={suggest}>{work ?? "Suggest pages"}</button>}</div>}
      </section>
    </div>

    {say && createPortal(<div className={cn("map-toast", say.bad && "is-bad")} role={say.bad ? "alert" : "status"}><span>{say.text}</span>{say.undo && tags.undo && !ro && <button type="button" onClick={() => { setSay(null); step("undo"); }}>Undo</button>}<button type="button" aria-label="Dismiss" onClick={() => setSay(null)}>×</button></div>, document.body)}

    {open?.kind === "move" && <PagePicker title={`Move ${plural(open.kws.length, "keyword")} to…`} first={at === FREE ? [] : [{ id: FREE, name: "Leave unassigned", sub: "Keep them, without a page", find: "leave unassigned none" }]} choices={choices(sel)} onClose={() => setOpen(null)} onPick={(id) => { const ks = open.kws; setOpen(null); edit({ op: "move", kws: ks, to: id === FREE ? null : id }); }} />}
    {open?.kind === "split" && <NewPage kws={open.kws} onClose={() => setOpen(null)} onDone={(n) => { const id = newId(), ks = open.kws; setOpen(null); if (edit({ op: "split", kws: ks, id, name: n })) go(id); }} />}
    {open?.kind === "merge" && <Merge rows={open.pages.map((id) => byId.get(id)!).filter(Boolean)} onClose={() => setOpen(null)} onDone={(into) => { const pages = open.pages; setOpen(null); if (edit({ op: "merge", pages, into })) { setTicked(new Set()); go(into); } }} />}
    {open?.kind === "remove" && <Dialog title={`Remove ${plural(open.pages.length, "row")}?`} onClose={() => setOpen(null)}><p>Only the {open.pages.length === 1 ? "row leaves" : "rows leave"} this list. The live web page is not deleted or changed. {plural(open.pages.reduce((n, id) => n + (byId.get(id)?.kws.length ?? 0), 0), "keyword")} will move to Unassigned.</p>
      <footer><button type="button" className="btn" onClick={() => setOpen(null)}>Cancel</button><button type="button" className="btn-primary" data-first onClick={() => { const pages = open.pages; setOpen(null); if (edit({ op: "remove", pages })) { setTicked(new Set()); setAt(null); setPhone(false); } }}>Remove from this list</button></footer></Dialog>}
    {open?.kind === "save" && <SaveDialog info={open.info} onClose={() => setOpen(null)} onSave={(risk) => save(open.info, risk)} />}
    {open?.kind === "import" && <Import plan={(t) => planImport(now.current, t, env, newId, view.website)} onClose={() => setOpen(null)} onDone={(e) => { setOpen(null); edit(e); }} />}
    {open?.kind === "versions" && <Dialog title="Versions and history" onClose={() => setOpen(null)}>
      <h3>Saved versions</h3>{view.versions.length ? <ul className="map-versions">{view.versions.map((v) => <li key={v.id}><span>{when(v.at)}<small>{v.label} · {plural(v.pages, "page")}{v.by ? ` · ${v.by}` : ""}</small></span>{!ro && <button type="button" className="btn btn-sm" onClick={async () => { setOpen(null); const r = await busyWith("Putting the earlier map back…", () => restoreMap(clientId, v.id)); if (r) { fresh(r.view); setSay({ text: `The map of ${r.when} is back. The one it replaced is kept as a version.` }); } }}>Restore</button>}</li>)}</ul> : <p>A version is kept each time you save the map.</p>}
      <h3>Changes in this draft</h3>{view.history.length ? <ul className="map-versions">{view.history.map((h, i) => <li key={i}><span>{h.label}<small>{h.by} · {when(h.at)}</small></span></li>)}</ul> : <p>No changes yet.</p>}</Dialog>}
    {open?.kind === "keys" && <Dialog title="Keyboard shortcuts" onClose={() => setOpen(null)}><dl className="map-keys">{[["↑ ↓", "Move through pages or keywords"], ["Space", "Tick a page or keyword"], ["Enter", "Open the page"], ["A", "Approve the page, or all ticked pages"], ["M", "Move the ticked keywords"], ["N", "New page from the ticked keywords"], ["G", "Merge the ticked pages"], ["Delete", "Remove the page row"], ["/", "Search"], ["Ctrl + Z", "Undo"], ["Ctrl + Shift + Z", "Redo"]].map(([k, t]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{t}</dd></div>)}</dl></Dialog>}
  </div></PageListProvider>;
}

type Part = "all" | "check" | "outside" | "other";
const partOf = (s: MapState, k: string): Part => (s.park[k] ? "other" : s.hints[k]?.kind ?? "other");
function FreeTabs({ free, state, pick, setPick }: { free: string[]; state: MapState; pick: Part; setPick: (p: Part) => void }) {
  const n = (p: Part) => free.filter((k) => partOf(state, k) === p).length; if (!n("check") && !n("outside")) return null;
  return <div className="map-filters" role="group" aria-label="Show unassigned keywords">{([["all", "All", free.length], ["check", "Check first", n("check")], ["outside", "Not in profile", n("outside")], ["other", "Other", n("other")]] as [Part, string, number][]).filter(([k, , c]) => k === "all" || k === pick || c).map(([k, l, c]) => <button key={k} type="button" aria-pressed={pick === k} onClick={() => setPick(k)}>{l} <i>{num(c)}</i></button>)}</div>;
}

function PageRow({ r, on, ticked, over, frozen, hard, ro, open, tick, dragOver, drop }: { r: Row; on: boolean; ticked: boolean; over: boolean; frozen?: string; hard: boolean; ro: boolean; open: () => void; tick: (range: boolean) => void; dragOver: (v: boolean) => void; drop: () => void }) {
  const p = r.page, dot = hard ? ["bad", "Needs attention"] : !r.kws.length ? ["off", "No keywords"] : p?.approved ? ["ok", "Approved"] : ["wait", "Waiting for approval"];
  return <div id={`map-${r.id}`} role="option" aria-selected={on} aria-label={`${r.name}, ${dot[1]}, ${p?.main ?? "no main keyword"}, ${plural(r.kws.length, "keyword")}`} className={cn("map-row", on && "is-on", over && "is-over", ticked && "is-ticked")} style={{ height: ROW }} onClick={open} onDragOver={(e) => { e.preventDefault(); if (!over) dragOver(true); }} onDragLeave={() => dragOver(false)} onDrop={(e) => { e.preventDefault(); drop(); }}>
    <input type="checkbox" tabIndex={-1} aria-label={`Tick ${r.name}`} checked={ticked} disabled={ro} onClick={(e) => { e.stopPropagation(); tick(e.shiftKey); }} onChange={() => {}} />
    <span className={`map-dot is-${dot[0]}`} title={dot[1]} />
    <span className="map-row-text"><strong title={p?.main ?? r.name}>{p?.locked && <Lock size={11} aria-label="Locked" />}{p?.main ?? r.name}</strong><span title={r.name}>{p?.main && r.name.toLowerCase() !== p.main ? r.name : r.url ? shortUrl(r.url) : p?.main ? "No address yet" : "No main keyword"}</span></span>
    <span className="map-row-num">{r.kws.length ? <>{plural(r.kws.length, "keyword")}<small>{num(r.searches)}/mo</small></> : null}</span>
    <span className={`map-tag is-${frozen ? "frozen" : r.planned ? "new" : p?.action ?? "none"}`} title={frozen ? `Changed recently. Leave it until ${frozen}.` : r.planned ? "Planned, not built" : undefined}>{frozen ? "Frozen" : r.planned ? "Planned" : p ? ACTION_LABEL[p.action] : "Live"}</span>
  </div>;
}

type ListProps = { facts: Map<string, MapView["keywords"][number]>; state: MapState; rows: Map<string, Row>; ticked: Set<string>; setTicked: (s: Set<string>) => void; ro: boolean; edit: (e: Edit) => boolean; ask: (o: Open) => void; drag: (ks: string[]) => void };
function KeywordList({ kws, facts, state, rows, ticked, setTicked, ro, edit, ask, drag, page }: ListProps & { kws: string[]; page: string | null }) {
  const [q, setQ] = useState(""), [at, setAt] = useState(0), last = useRef(-1), shown = q ? kws.filter((k) => q.toLowerCase().split(/\s+/).every((w) => k.includes(w))) : kws, main = page ? state.pages[page]?.main : null;
  const sel = kws.filter((k) => ticked.has(k)), all = shown.length > 0 && shown.every((k) => ticked.has(k)), n = Math.min(at, Math.max(0, shown.length - 1));
  const tick = (i: number, range = false) => { const s = new Set(ticked); if (range && last.current >= 0) for (const k of shown.slice(Math.min(i, last.current), Math.max(i, last.current) + 1)) s.add(k); else if (s.has(shown[i])) s.delete(shown[i]); else s.add(shown[i]); last.current = i; setTicked(s); };
  return <div className="map-kws">
    <div className="map-kwbar"><label><input type="checkbox" checked={all} disabled={ro || !shown.length} onChange={() => setTicked(new Set(all ? [] : shown))} aria-label="Tick all keywords shown" /></label>
      {sel.length ? <><b>{sel.length} ticked</b><button type="button" className="btn btn-sm" onClick={() => ask({ kind: "move", kws: sel })}>Move to…</button><button type="button" className="btn btn-sm" onClick={() => ask({ kind: "split", kws: sel })}>New page</button>{page && sel.length === 1 && sel[0] !== main && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "main", page, kw: sel[0] })}>Make main keyword</button>}{page && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "move", kws: sel, to: null })}>Unassign</button>}{!page && sel.some((k) => state.hints[k]?.page) && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "accept", kws: sel.filter((k) => state.hints[k]?.page) })}>Accept suggestions</button>}</>
        : <><b>{plural(kws.length, "keyword")}</b>{kws.length > 8 && <input type="search" className="input" placeholder="Filter, e.g. price" aria-label="Filter these keywords" value={q} onChange={(e) => setQ(e.target.value)} />}</>}</div>
    {shown.length ? <Rows items={shown} height={page ? KROW : 52} focus={n} role="listbox" aria-label="Keywords. Arrow keys to move, Space to tick, M to move, N for a new page." aria-multiselectable aria-activedescendant={`kw-${n}`} tabIndex={0} className="map-kwrows"
      onKeyDown={(e) => { const go = (i: number) => { e.preventDefault(); const to = Math.max(0, Math.min(shown.length - 1, i)); if (e.shiftKey) tick(to, true); setAt(to); }; if (e.key === "ArrowDown") go(n + 1); else if (e.key === "ArrowUp") go(n - 1); else if (e.key === "Home") go(0); else if (e.key === "End") go(shown.length - 1); else if (e.key === " " && !ro) { e.preventDefault(); tick(n); } else if (e.key === "Enter" && page && !ro && shown[n] !== main) { e.preventDefault(); edit({ op: "main", page, kw: shown[n] }); } }}
      row={(k, i) => { const f = facts.get(k), h = state.hints[k], to = h?.page && h.page !== page ? rows.get(h.page) : null; return <div key={k} id={`kw-${i}`} role="option" aria-selected={ticked.has(k)} className={cn("map-kw", i === n && "is-at", ticked.has(k) && "is-ticked")} style={{ height: page ? KROW : 52 }} draggable={!ro} onDragStart={(e) => { const ks = ticked.has(k) ? sel : [k]; drag(ks); e.dataTransfer.setData("text/plain", ks.join("\n")); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => drag([])} onClick={(e) => { setAt(i); if (!ro) tick(i, e.shiftKey); }}>
        <input type="checkbox" tabIndex={-1} checked={ticked.has(k)} disabled={ro} onChange={() => {}} aria-label={`Tick ${k}`} />
        <span className="map-kw-text">{k}{k === main && <em>Main</em>}{(!page || to) && <small title={h?.why}>{to && h!.kind === "check" ? <>Check first: maybe the same as {to.name}</> : to ? <>Suggested: {to.name}. {h!.why}</> : h?.why.replace(/^Not in profile: /, "") ?? "Left unassigned by a person."}</small>}</span>
        <span className="map-kw-num">{f?.s === null || f?.s === undefined ? "No data" : num(f.s)}</span>
        {!ro && (to ? <button type="button" className="btn btn-sm" onClick={(e) => { e.stopPropagation(); edit({ op: "accept", kws: [k] }); }}>Move there</button> : page && k !== main ? <button type="button" className="map-star" title="Make main keyword" aria-label={`Make “${k}” the main keyword`} onClick={(e) => { e.stopPropagation(); edit({ op: "main", page, kw: k }); }}><Star size={14} /></button> : <span className="map-star" />)}</div>; }} /> : <p className="map-none">{q ? "No keyword matches." : page ? "No keywords yet. Drag some here, or tick keywords on another page and use “Move to…”." : "Every kept keyword has a page."}</p>}
  </div>;
}

function Detail({ r, rows, state, facts, frozen, ro, edit, ask, go, ticked, setTicked, drag, clientId, saved }: ListProps & { r: Row; frozen?: string; go: (id: string) => void; clientId: string; saved: boolean }) {
  const p = r.page, id = r.id, set = (f: PageFields) => edit({ op: "set", pages: [id], set: f }), field = (label: string, help: React.ReactNode, el: React.ReactNode, wide = false) => <div className={cn("map-field", wide && "is-wide")}><span>{label}{help && <Help term={label}>{help}</Help>}</span>{el}</div>;
  const near = p?.closest && p.closest !== id ? rows.get(p.closest) ?? null : null, offers = Object.keys(state.hints).filter((k) => state.hints[k].page === id && k in state.kw && state.kw[k] !== id);
  return <><header className="map-head">
      <Inline value={r.name} hint="A short name for your team, up to 160 characters." label="Page name" placeholder="Name this page" className="is-title" disabled={ro} onSave={(name) => set({ name })} />
      <div className="map-url">{r.planned && r.url ? <span>{shortUrl(r.url)} · Planned, not built</span> : r.url ? <a href={r.url} target="_blank" rel="noreferrer">{shortUrl(r.url)} <ExternalLink size={12} aria-label="opens in a new tab" /></a> : <span>Planned, not built</span>}{p?.locked && <span className="map-lock"><Lock size={11} /> Locked<Help term="a locked page">A person edited or arranged this page, so “Update suggestions” never changes it. It shows its ideas here instead.</Help>{!ro && <button type="button" onClick={() => edit({ op: "unlock", pages: [id] })}>Unlock</button>}</span>}</div>
      {!ro && <div className="map-head-actions">{p && (r.kws.length > 0 || saved) && <button type="button" className={p.approved ? "btn btn-sm" : "btn-primary btn-sm"} onClick={() => edit({ op: "approve", pages: [id], on: !p.approved })}>{p.approved ? "Approved ✓ Take back" : "Approve this page"}</button>}<button type="button" className="btn btn-sm" onClick={() => ask({ kind: "remove", pages: [id] })} title="The live web page is not deleted">Remove row (keeps the web page)</button>{p && saved && <Link className="btn btn-sm" href={`/seo/briefs?client=${clientId}&page=${id}`}>Brief</Link>}</div>}
    </header>
    <div className="map-scroll">
      {frozen && <p className="map-note is-info">This page changed recently. Leave it alone until {new Date(frozen).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, so the result can be read.</p>}
      {r.issues.filter((i) => i.kind !== "suggestion").map((i, n) => <div key={n} className="map-note is-bad"><p>{i.text}</p>{!ro && i.other && <><button type="button" className="btn btn-sm" onClick={() => ask({ kind: "merge", pages: [id, i.other!] })}>Merge the two…</button><button type="button" className="btn btn-sm" onClick={() => go(i.other!)}>See the other page</button>{i.kind === "same_search" && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "apart", pages: [id, i.other!] })}>Keep both, don&apos;t ask again</button>}</>}{!ro && i.kind === "main" && r.kws[0] && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "main", page: id, kw: r.kws[0] })}>Use “{r.kws[0]}”</button>}</div>)}
      {offers.length > 0 && <div className="map-note is-idea"><p><b>The Hub suggests adding {plural(offers.length, "keyword")}:</b> {offers.slice(0, 6).join(", ")}{offers.length > 6 ? "…" : ""}<br />{state.hints[offers[0]].why}</p>{!ro && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "accept", kws: offers })}>Add {offers.length === 1 ? "it" : "all"}</button>}</div>}
      <div className="map-main"><span>{p?.main ? mainKeywordLabel(p) : MAIN_KEYWORD}<Help term="main keyword">The one search this page should be found for. Each page has its own. It is only suggested until the page is approved.</Help></span><Inline value={p?.main ?? ""} hint="One search, as a customer types it." label="Main keyword" placeholder="Choose or type one" disabled={ro} onSave={(kw) => kw && edit({ op: "main", page: id, kw })} />{p?.main && facts.get(p.main)?.s != null && <small>{num(facts.get(p.main)!.s!)} searches a month</small>}</div>
      {r.planned && p && !p.approved && !p.locked && r.kws.length > 0 ? <div className="map-note is-idea"><p><b>Suggested new page.</b> {p.why}{near && <> <button type="button" className="map-link" onClick={() => go(near.id)}>See {near.name}</button></>}</p>{!ro && near && <button type="button" className="btn btn-sm" onClick={() => { if (edit({ op: "merge", pages: [id, near.id], into: near.id })) go(near.id); }}>Add to that page instead</button>}</div>
        : p?.why && <p className="map-why"><b>Why together:</b> {p.why}</p>}
      <div className="map-fields">
        {field("Action", <>{(Object.keys(ACTION_LABEL) as (keyof typeof ACTION_LABEL)[]).map((a) => <span key={a}><b>{ACTION_LABEL[a]}:</b> {ACTION_HELP[a]}<br /></span>)}</>, <Select className="input" disabled={ro} aria-label="Action" value={p?.action ?? "improve"} onChange={(e) => set({ action: e.target.value } as PageFields)}>{options(ACTION_LABEL)}</Select>)}
        {field("Priority", "How soon to work on this page.", <Select className="input" disabled={ro} aria-label="Priority" value={p?.priority ?? ""} onChange={(e) => set({ priority: e.target.value || null } as PageFields)}><option value="">Not set</option>{options(PRIORITY_LABEL)}</Select>)}
        {field("Status", "How far the work on this page is.", <Select className="input" disabled={ro} aria-label="Status" value={p?.status ?? "todo"} onChange={(e) => set({ status: e.target.value } as PageFields)}>{options(PAGE_STATUS_LABEL)}</Select>)}
        {field("Page address", "The live page these keywords belong to. Leave it as “New page” if it doesn't exist yet.", <PageSelect value={r.url} empty="New page (no address yet)" label="Page address" className="input" disabled={ro} onPick={(url) => set({ url: url || null })} />, true)}
        {p?.action === "merge" && field("Redirect to", "Visitors of this page will be sent there. Before saving, the Hub checks which rankings would be lost.", <PageSelect value={p.mergeInto} empty="Choose a page" label="Redirect to" className="input" disabled={ro} onPick={(url) => set({ mergeInto: url || null })} />, true)}
      </div>
      <details className="map-extra"><summary>More fields</summary><div className="map-fields">
        {field("Page type", "What kind of page this is. It decides the order of work.", <Select className="input" disabled={ro} aria-label="Page type" value={p?.type ?? "service"} onChange={(e) => set({ type: e.target.value } as PageFields)}>{options(PAGE_TYPE_LABEL)}</Select>)}
        {field("Purpose", <>{(Object.keys(SOP_INTENT_LABEL) as (keyof typeof SOP_INTENT_LABEL)[]).map((i) => <span key={i}><b>{SOP_INTENT_LABEL[i]}:</b> {SOP_INTENT_HELP[i]}<br /></span>)}</>, <Select className="input" disabled={ro} aria-label="Purpose" value={p?.intent ?? "transactional"} onChange={(e) => set({ intent: e.target.value } as PageFields)}>{options(SOP_INTENT_LABEL)}</Select>)}
        {field("Topic", "The service or subject this page belongs to.", <Inline value={p?.pillar ?? ""} hint="One service or subject, in a few words." label="Topic" placeholder="Add a topic" disabled={ro} onSave={(pillar) => set({ pillar })} />)}
        {field("Note", null, <Inline area value={p?.note ?? ""} hint="For your team, up to 600 characters." label="Note" placeholder="Add a note" disabled={ro} onSave={(note) => set({ note })} />)}
      </div><PageListNote /></details>
      <KeywordList kws={r.kws} facts={facts} state={state} rows={rows} ticked={ticked} setTicked={setTicked} ro={ro} edit={edit} ask={ask} drag={drag} page={id} />
    </div></>;
}

function NewPage({ kws, onClose, onDone }: { kws: string[]; onClose: () => void; onDone: (name: string) => void }) {
  const [name, setName] = useState(kws[0].replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()));
  return <Dialog title={`New page with ${plural(kws.length, "keyword")}`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); onDone(name); }}><label className="label" htmlFor="np-name">Page name</label><input id="np-name" className="input" data-first value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} /><small className="field-note">A short name for your team. The most searched keyword becomes the page&apos;s main keyword. You can change both later.</small><footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn-primary">Create page</button></footer></form></Dialog>;
}
function Merge({ rows, onClose, onDone }: { rows: Row[]; onClose: () => void; onDone: (into: string) => void }) {
  const best = [...rows].sort((a, b) => Number(!!b.url) - Number(!!a.url) || b.searches - a.searches)[0], [into, setInto] = useState(best?.id ?? ""), rest = rows.filter((r) => r.id !== into);
  return <Dialog title={`Merge ${rows.length} pages`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); onDone(into); }}><p>Which one stays? All keywords move to it.</p><div className="map-choose">{rows.map((r) => <label key={r.id} className={cn(into === r.id && "is-on")}><input type="radio" name="into" data-first={r.id === best?.id || undefined} checked={into === r.id} onChange={() => setInto(r.id)} /><span><strong>{r.name}</strong><small>{r.url ? shortUrl(r.url) : "New page"} · {plural(r.kws.length, "keyword")} · {num(r.searches)}/mo</small></span></label>)}</div>
    {rest.some((r) => r.url) && <p>This changes only the keyword map. {plural(rest.filter((r) => r.url).length, "live web page")} stay online, without keywords.</p>}<footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn-primary">Merge and move {plural(rest.reduce((n, r) => n + r.kws.length, 0), "keyword")}</button></footer></form></Dialog>;
}
function SaveDialog({ info, onClose, onSave }: { info: SavePreview; onClose: () => void; onSave: (risk: boolean) => void }) {
  const [ok, setOk] = useState(false), line = (label: string, l: string[]) => l.length > 0 && <details><summary><b>{num(l.length)}</b> {label}</summary><ul>{l.slice(0, 200).map((n, i) => <li key={i}>{n}</li>)}</ul></details>;
  return <Dialog title="Save the map?" onClose={onClose}><div className="map-sum">{line(info.add.length === 1 ? "page added" : "pages added", info.add)}{line(info.change.length === 1 ? "page changed" : "pages changed", info.change)}{line(info.remove.length === 1 ? "row removed (web page stays)" : "rows removed (web pages stay)", info.remove)}{info.placed > 0 && <p><b>{num(info.placed)}</b> {info.placed === 1 ? "keyword gets" : "keywords get"} a page</p>}{info.moved > 0 && <p><b>{num(info.moved)}</b> {info.moved === 1 ? "keyword moves" : "keywords move"} to another page</p>}{info.unassigned > 0 && <p><b>{num(info.unassigned)}</b> {info.unassigned === 1 ? "keyword becomes" : "keywords become"} unassigned</p>}{!info.add.length && !info.change.length && !info.remove.length && <p>Only approvals change.</p>}</div>
    {info.waiting > 0 && <p>{plural(info.waiting, "page")} not approved yet. {info.waiting === 1 ? "It stays" : "They stay"} in your draft.</p>}
    {info.risks.map((r) => <p key={r.page} className="map-note is-bad"><b>{r.page}</b> is set to Merge. {r.text} Keep it and link to the other page instead.</p>)}{info.risks.length > 0 && <label className="map-check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I accept that these rankings may be lost</label>}
    <p>Nothing changes on the website. The map as it is now is kept, so you can put it back.</p><footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" data-first disabled={info.risks.length > 0 && !ok} onClick={() => onSave(ok)}>Save</button></footer></Dialog>;
}
function Import({ plan, onClose, onDone }: { plan: (text: string) => ReturnType<typeof planImport>; onClose: () => void; onDone: (e: Edit) => void }) {
  const [text, setText] = useState(""), r = useMemo(() => (text.trim() ? plan(text) : null), [text, plan]);
  return <Dialog title="Import a spreadsheet" onClose={onClose} wide><p>Export the sheet, change it, then bring it back: choose the CSV file, or copy the cells and paste them here. You see every change before it applies.</p>
    <input type="file" accept=".csv,.tsv,.txt,text/csv" aria-label="CSV file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(f.size > 5e6 ? "" : await f.text()); }} /><textarea className="input" rows={5} aria-label="Pasted cells" placeholder="…or paste the cells, with the heading row" value={text} onChange={(e) => setText(e.target.value)} /><small className="field-note">Keep the heading row: the Hub finds the columns by their names. One keyword per row.</small>
    {r && <div className="map-import"><p><b>{r.lines.length ? plural(r.lines.length, "change") : "No changes"}</b>{r.problems.length ? ` · ${plural(r.problems.length, "problem")}` : ""}</p>{r.problems.length > 0 && <ul className="is-bad">{r.problems.slice(0, 50).map((l, i) => <li key={i}>{l}</li>)}</ul>}<ul>{r.lines.slice(0, 200).map((l, i) => <li key={i}>{l}</li>)}</ul>{r.lines.length > 200 && <p>and {r.lines.length - 200} more</p>}</div>}
    <footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!r?.edit} onClick={() => r?.edit && onDone(r.edit)}>Apply to the draft</button></footer></Dialog>;
}
