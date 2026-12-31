"use client";
import { Select } from "@/components/select";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ExternalLink, Lock, Redo2, RotateCcw, Search, Star, Undo2, X } from "lucide-react";
import Link from "@/components/client-link";
import { cn, num } from "@/lib/format";
import { usd } from "@/lib/ai-usage-shared";
import * as A from "@/app/(app)/seo/research-actions/actions";
import type { ResearchView } from "@/lib/seo-research";
import { FIELD_LABEL, PagesError, acceptEdit, applyEdit, bulkSays, bulkSet, excludeEdit, playPatch, toCsv, type Edit, type Field, type Fields, type PageHit } from "@/lib/seo-research-edit";
import { NEED_LABEL, RULED_LABEL, TAB_LABEL, excludeFor, isLeft, makeSorter, needOf, ruleSays, ruleWords, sortKeywords, summarise, vocabularyOf, type Group, type Kw, type Need, type State, type Tab } from "@/lib/seo-research-rules";
import { EXCLUDE_REASON_LABEL, VERDICT_LABEL, googleSearchUrl, normKw, type ExcludeReason, type SerpShows, type Verdict } from "@/lib/seo-sop-keywords";
import { MAX_ADD, SKIP_LABEL, canAdd, type SkipReason } from "@/lib/seo-rank-rules";
import { Dialog, Inline, Rows } from "./map-parts";
import { useAllowed } from "./permissions";
import { AddDialog, BulkDialog, GroupPicker, HistoryDialog, ImportDialog, PagesDialog, Preview, TestDialog, fieldChoices, newId, plural, when } from "./research-parts";
import { Pull, Setup } from "./research-setup";

type Stage = "setup" | "pull" | "decide" | "google" | "finish";
type ListTab = Tab | "skipped";
type Open = { kind: "preview"; edit: Edit; title: string; apply: string; note?: string; done?: () => void } | { kind: "pages"; edit: Edit; hits: PageHit[] } | { kind: "bulk" | "add" | "import" | "test" | "keys" } | { kind: "history"; rows: Awaited<ReturnType<typeof A.history>> } | { kind: "move"; ids: string[] } | { kind: "clear"; what: "undecided" | "excluded" | "all" } | { kind: "hold" | "untrack" } | null;
type Say = { text: string; bad?: boolean; undo?: boolean; more?: { label: string; run: () => void } } | null;
type Cut = { ids: string[]; /** null = each group got its own */ reason: ExcludeReason | null; /** Words to always exclude, each with the reason of its group. */ words: [string, ExcludeReason][]; name: string };
const STAGES: [Stage, string][] = [["setup", "Set up"], ["pull", "Pull keywords"], ["decide", "Decide"], ["google", "Check on Google"], ["finish", "Finish"]];
const TABS: ListTab[] = ["needs", "keep", "exclude", "skipped", "nodata", "done"];
const HELP: Record<ListTab, string> = {
  needs: "The Hub isn't sure about these. Your call.", keep: "These clearly fit what the client sells. Read them, then accept.", exclude: "These are clearly not for this client, by reason. Read them, then accept.", skipped: "Found, but never added to the list. Add back any you want.",
  nodata: "The client's services in areas it serves. Google has no numbers for them. They can stay here; they never block you and are never excluded for that.", done: "Decided by your team. Everything can still be changed.",
};
/** What a filter of “Needs you” holds, and what to do with it. */
const NEED_HELP: Record<Need, string> = {
  place: "These name a city or state outside the client's areas. Read them, tick all, then decide them together.", business: "These people look for another business by its name. Read them, tick all, then decide them together.", other: "The Hub saw no other city or business in these. Read them one by one.",
};
const NEEDS: string[] = Object.keys(NEED_LABEL);
const TAGS: { label: string; google: SerpShows; verdict?: Verdict; reason?: ExcludeReason; help: string }[] = [
  { label: "Sells what we sell", google: "service", verdict: "keep", help: "Keeps the group" }, { label: "Articles", google: "article", help: "Only guides and blogs rank" }, { label: "Directories", google: "directory", help: "Listing sites rank" }, { label: "Other meaning", google: "different", verdict: "exclude", reason: "different_meaning", help: "Excludes the group" },
];
const ROW = 62, KROW = 44, GFIELDS = ["verdict", "reason", "intent", "service", "area", "priority", "google"] as const;
const TONE: Record<string, string> = { keep: "is-ok", exclude: "is-bad", hold: "is-wait" };

export function KeywordResearch({ clientId, name, me, view: first, start }: { clientId: string; name: string; me: string; view: ResearchView; start: { stage?: Stage; tab?: Tab; sub?: string; /** Open on this keyword. */ q?: string; add?: boolean } }) {
  const can = useAllowed("edit_content"), ro = !can, canProfile = useAllowed("manage_clients"), canClear = useAllowed("delete_content"), router = useRouter();
  const [view, setView] = useState(first), [state, setState] = useState<State>(first.state), [tags, setTags] = useState<{ undo: string | null; redo: string | null }>({ undo: first.undo, redo: first.redo });
  const [busy, setBusy] = useState(0), [offline, setOffline] = useState(false), [work, setWork] = useState<string | null>(null), [say, setSay] = useState<Say>(null), [open, setOpen] = useState<Open>(start.add ? { kind: "add" } : null);
  const total = Object.keys(state.kws).length, saved = first.place, count0 = Object.keys(first.state.kws).length;
  // A link to one keyword opens the list it is on.
  const [linked] = useState(() => { if (!start.q) return null; const g = sortKeywords(first.state, makeSorter(first.state, first.env, vocabularyOf(first.state)), first.env).find((x) => x.ids.some((id) => first.state.kws[id].k.includes(start.q!))); return g ? { tab: g.tab, key: g.key } : null; });
  const [stage, setStage] = useState<Stage>(start.stage ?? (linked ? "decide" : null) ?? (saved && STAGES.some(([k]) => k === saved.stage) ? saved.stage as Stage : !first.confirmed ? "setup" : count0 ? "decide" : "pull"));
  const [tab, setTab] = useState<ListTab>(linked?.tab ?? start.tab ?? (saved && TABS.includes(saved.tab as ListTab) ? saved.tab as ListTab : "needs")), [at, setAt] = useState<string | null>(linked?.key ?? saved?.group ?? null), [asked, setSub] = useState(start.sub ?? ""), [q, setQ] = useState(start.q ?? ""), [svc, setSvc] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set()), [kwTicked, setKwTicked] = useState<Set<string>>(new Set()), [over, setOver] = useState<string | null>(null), [phone, setPhone] = useState(false), [cut, setCut] = useState<Cut | null>(null);
  const [ai, setAi] = useState(first.ai), [aiOn, setAiOn] = useState(!!first.ai?.running), [test, setTest] = useState(first.aiTest), [testing, setTesting] = useState(false), [testError, setTestError] = useState<string | null>(null), [skipped, setSkipped] = useState<A.SkippedRow[] | null>(null);
  const [word, setWord] = useState("");
  const now = useRef(state), rev = useRef(first.rev), queue = useRef<Promise<unknown>>(Promise.resolve()), waiting = useRef(0), dragged = useRef<string[]>([]), root = useRef<HTMLDivElement>(null), find = useRef<HTMLInputElement>(null), last = useRef<string | null>(null), google = useRef<Window | null>(null), /** A newer list was skipped because edits were on their way. */ behind = useRef(false);
  const put = useCallback((s: State) => { now.current = s; setState(s); }, []);
  const env = view.env;

  // ── Sorting. The reader only depends on the services, profile and rules, so an edit re-sorts in a few milliseconds. ──
  const { services, profile, rules } = state;
  const sorter = useMemo(() => makeSorter({ services, profile, rules }, env, vocabularyOf(view.state)), [services, profile, rules, env, view]);
  // Not compiled by React Compiler, so memoised by hand: thousands of keywords are too many to sort on every render.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const groups = useMemo(() => sortKeywords(state, sorter, env), [state, sorter, env]), byKey = useMemo(() => new Map(groups.map((g) => [g.key, g])), [groups]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), nameOf = (id: string | null) => (id && services[id]?.name) || "";
  const hit = (g: Group) => (!svc || g.service === svc) && words.every((w) => g.name.toLowerCase().includes(w) || (g.area ?? "").includes(w) || g.ids.some((id) => state.kws[id].k.includes(w)));
  const left = groups.filter(isLeft).length, decided = groups.filter((g) => !g.open).length, dueAll = groups.filter((g) => g.google), onGoogle = stage === "google";
  const inTab = onGoogle ? dueAll : groups.filter((g) => g.tab === tab), subOf = (g: Group): string => (tab === "needs" ? needOf(g, state, sorter) : tab === "exclude" ? g.sug.r ?? "other" : tab === "done" ? g.verdict : ""), subs = new Map<string, number>(); if (!onGoogle) for (const g of inTab) { if (!hit(g)) continue; const k = subOf(g); if (k) subs.set(k, (subs.get(k) ?? 0) + 1); }
  // A filter of “Needs you” that is worked off goes back to all.
  const sub = tab === "needs" && !subs.has(asked) ? "" : asked;
  const shown = inTab.filter((g) => (!sub || onGoogle || subOf(g) === sub) && hit(g)), current = shown.find((g) => g.key === at) ?? shown[0] ?? null, index = current ? shown.indexOf(current) : -1;
  const removed = Object.entries(state.removed), skippedTotal = view.runs.reduce((n, r) => n + Object.values(r.reasons as Record<string, number>).reduce((a, b) => a + b, 0), 0);
  const tabCount = (t: ListTab) => (t === "skipped" ? (skipped?.length ?? skippedTotal) + removed.length : groups.filter((g) => g.tab === t).length);

  // ── Edits: shown at once, saved in order behind the scenes ──
  const fresh = useCallback((v: ResearchView) => { behind.current = waiting.current > 0; setView(v); put(v.state); rev.current = v.rev; setTags({ undo: v.undo, redo: v.redo }); setAi(v.ai); setTest(v.aiTest); }, [put]);
  /** Waits for every edit, then takes the server's view. An edit made meanwhile puts it off, never drops it. */
  const reload = useCallback(async () => { behind.current = true; await queue.current; if (waiting.current) return; const v = await A.loadView(clientId).catch(() => null); if (v && !("error" in v) && !waiting.current) fresh(v); }, [clientId, fresh]);
  const send = useCallback((cmd: Edit | "undo" | "redo" | { backTo: number }) => {
    waiting.current++; setBusy((n) => n + 1);
    const job = queue.current.then(async () => {
      const r = await A.editResearch(clientId, cmd, rev.current).catch(() => null);
      waiting.current--;
      if (!r) { setOffline(true); setSay({ text: "Not saved: the Hub couldn't be reached. Check your connection, then reload the page.", bad: true }); return; }
      setOffline(false);
      if ("error" in r) { setSay({ text: r.error, bad: true }); if (r.view) fresh(r.view); return; }
      rev.current = r.rev; setTags({ undo: r.undo, redo: r.redo });
      if (r.view && !waiting.current) fresh(r.view); else { if (r.view) behind.current = true; if (r.patch) put(playPatch(now.current, r.patch)); }
      if (typeof cmd === "string" || "backTo" in cmd) setSay({ text: r.label });
    }).finally(() => { setBusy((n) => n - 1); if (behind.current && !waiting.current) void reload(); });
    queue.current = job; return job;
  }, [clientId, put, fresh, reload]);
  /** False when nothing was applied (an error, or a question about pages first). */
  const edit = (e: Edit, o: { more?: NonNullable<Say>["more"]; quiet?: boolean } = {}): boolean => {
    try {
      const r = applyEdit(now.current, e, env, { by: me, at: new Date().toISOString() });
      if (!r.patch.length) { if (!o.quiet) setSay({ text: "Nothing to change." }); return true; }
      put(r.state); setTags({ undo: r.label, redo: null }); if (!o.quiet) setSay({ text: r.label, undo: true, more: o.more }); void send(e); return true;
    } catch (x) { if (x instanceof PagesError) setOpen({ kind: "pages", edit: e, hits: x.hits }); else setSay({ text: x instanceof Error ? x.message : "That didn't work.", bad: true }); return false; }
  };
  const step = (d: "undo" | "redo") => { if (!ro && (d === "undo" ? tags.undo : tags.redo)) { setCut(null); void send(d); } };
  const settle = useCallback(() => queue.current, []);
  const busyWith = async <T,>(label: string, job: () => Promise<T | { error: string }>): Promise<T | null> => { setWork(label); await queue.current; try { const r = await job(); if (r && typeof r === "object" && "error" in r) { setSay({ text: (r as { error: string }).error, bad: true }); return null; } return r as T; } catch { setSay({ text: "The Hub didn't answer in time. Nothing was lost; try again.", bad: true }); return null; } finally { setWork(null); } };
  const ask = (e: Edit, title: string, apply: string, more?: { note?: string; done?: () => void }) => setOpen({ kind: "preview", edit: e, title, apply, ...more });

  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (waiting.current) e.preventDefault(); }; window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, []);
  useEffect(() => { if (!say || say.bad) return; const t = setTimeout(() => setSay(null), 9000); return () => clearTimeout(t); }, [say]);
  // Where this person stopped. Saved a moment after they stop moving.
  const key = current?.key ?? null;
  useEffect(() => { if (ro) return; const t = setTimeout(() => void A.savePlace(clientId, { stage, tab, group: key }).catch(() => undefined), 1500); return () => clearTimeout(t); }, [clientId, ro, stage, tab, key]);

  // ── AI in the background ──
  useEffect(() => {
    if (!aiOn) return; let stop = false, t: ReturnType<typeof setTimeout>;
    const look = async () => { const r = await A.aiProgress(clientId).catch(() => null); if (stop) return; if (r) { setAi(r.run); if (!r.running && r.run) { setAiOn(false); void reload(); return; } } t = setTimeout(look, 3000); };
    t = setTimeout(look, 1500); return () => { stop = true; clearTimeout(t); };
  }, [aiOn, clientId, reload]);
  const askAi = async () => { await queue.current; const r = await A.startAi(clientId).catch(() => ({ error: "The Hub didn't answer. Try again." })); if ("error" in r) setSay({ text: r.error, bad: true }); else setAiOn(true); };
  const runTest = async () => { setTesting(true); setTestError(null); const r = await A.testAi(clientId).catch(() => ({ error: "The Hub didn't answer in time. Try again." })); setTesting(false); if ("error" in r) setTestError(r.error); else setTest(r); };

  // ── Moving around ──
  const go = (k: string | null, detail = false) => { setAt(k); setKwTicked(new Set()); if (detail) setPhone(true); };
  const toStage = (s: Stage) => { setStage(s); setTicked(new Set()); setKwTicked(new Set()); setCut(null); setPhone(false); setSub(""); setQ(""); if (s === "decide" && !groups.some((g) => g.tab === tab) && tab !== "skipped") setTab(groups.some((g) => g.tab === "needs") ? "needs" : groups.some((g) => g.tab === "keep") ? "keep" : "exclude"); };
  const toTab = (t: ListTab) => { setTab(t); setSub(""); setTicked(new Set()); setKwTicked(new Set()); setAt(null); setCut(null); setPhone(false); };
  useEffect(() => { if (tab !== "skipped" || stage !== "decide" || skipped) return; let on = true; void A.skipped(clientId).then((r) => { if (on) setSkipped(r); }, () => { if (on) setSkipped([]); }); return () => { on = false; }; }, [tab, stage, skipped, clientId]);
  const afterThese = (gs: Group[]) => { const keys = new Set(gs.map((g) => g.key)), from = Math.max(-1, ...gs.map((g) => shown.indexOf(g))); return shown.slice(from + 1).find((g) => !keys.has(g.key)) ?? [...shown.slice(0, Math.max(0, from))].reverse().find((g) => !keys.has(g.key)) ?? null; };

  // ── Deciding ──
  const chosen = ticked.size ? shown.filter((g) => ticked.has(g.key)) : current ? [current] : [];
  const decide = (v: Verdict, gs = chosen) => {
    if (ro || !gs.length) return;
    const next = afterThese(gs), cuts = gs.map((g) => ({ g, ids: g.ids, reason: excludeFor(g, now.current, sorter) })), out = v === "exclude" ? excludeEdit(now.current, cuts) : null;
    if (!edit(out ? out.edit : bulkSet(now.current, gs.flatMap((g) => g.ids), { verdict: v }).edit)) return;
    setCut(out ? { ids: out.ids, reason: out.reasons.length === 1 ? out.reasons[0] : null, name: gs.length === 1 ? gs[0].name : plural(gs.length, "group"), words: [...new Map(cuts.flatMap((c) => ruleWords(c.g, state, sorter).map((w) => [w, c.reason] as const)))].slice(0, 5) } : null);
    setTicked(new Set()); setKwTicked(new Set()); if (tab !== "done" || onGoogle) setAt(next?.key ?? null);
  };
  const beside = (g: Group) => { const w = Math.min(760, Math.round(screen.availWidth * .5)); google.current = window.open(googleSearchUrl(state.kws[g.main].k), "hub-google", `popup,width=${w},height=${screen.availHeight},left=${screen.availWidth - w},top=0`); if (!google.current) setSay({ text: "Your browser blocked the Google window. Allow pop-ups for the Hub.", bad: true }); };
  const tagGoogle = (t: typeof TAGS[number]) => {
    if (!current || ro) return; const next = afterThese([current]);
    if (!edit({ op: "batch", label: `Google check: “${current.name}” → ${t.label}`, edits: [{ op: "set", ids: current.ids, set: { google: t.google } }, ...(t.verdict ? [bulkSet(now.current, current.ids, { verdict: t.verdict, ...(t.reason ? { reason: t.reason } : {}) }).edit] : [])] })) return;
    setAt(next?.key ?? null); if (next && google.current && !google.current.closed) beside(next);
  };
  const clearPool = shown.filter((g) => g.tab === "keep" || g.tab === "exclude"), accept = () => { const e = acceptEdit(now.current, clearPool); if (e && edit(e)) { setTicked(new Set()); setAt(null); } };
  const drop = (g: Group) => { setOver(null); const ids = dragged.current.filter((id) => !g.ids.includes(id)); dragged.current = []; if (ids.length) edit({ op: "join", ids, to: g.key, with: g.ids }); };
  const toggle = (k: string, range = false) => { setTicked((s) => { const n = new Set(s), a = shown.findIndex((g) => g.key === last.current), b = shown.findIndex((g) => g.key === k); if (range && a >= 0 && b >= 0) for (const g of shown.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(g.key); else if (n.has(k)) n.delete(k); else n.add(k); return n; }); last.current = k; };
  const merge = () => { const [to, ...rest] = [...chosen].sort((a, b) => b.searches - a.searches); if (rest.length && edit({ op: "join", ids: rest.flatMap((g) => g.ids), to: to.key, with: to.ids, name: to.name })) { setTicked(new Set()); setAt(to.key); } };

  // ── Keyboard ──
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, typing = t.closest?.("input:not([type=checkbox]),textarea,select,[contenteditable],[role=combobox]"), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (document.querySelector("dialog[open]") || !root.current || typing || e.altKey) return;
      if (k === "z") { e.preventDefault(); step(e.shiftKey ? "redo" : "undo"); return; }
      if (mod) return;
      if ((stage !== "decide" && !onGoogle) || (tab === "skipped" && !onGoogle)) return;
      const move = (i: number) => { e.preventDefault(); const g = shown[Math.max(0, Math.min(shown.length - 1, i))]; if (g) go(g.key); };
      if (k === "arrowdown") move(index + 1); else if (k === "arrowup") move(index - 1); else if (k === "home") move(0); else if (k === "end") move(shown.length - 1); else if (k === "pagedown") move(index + 8); else if (k === "pageup") move(index - 8);
      else if (k === "/") { e.preventDefault(); find.current?.focus(); } else if (k === "?") { e.preventDefault(); setOpen({ kind: "keys" }); }
      else if (k === "g" && current) { e.preventDefault(); beside(current); }
      else if (ro || !current) return;
      else if (e.repeat) return; // a held key must not decide the next group too
      else if (k === "k") { e.preventDefault(); decide("keep"); } else if (k === "e") { e.preventDefault(); decide("exclude"); } else if (k === "h") { e.preventDefault(); decide("hold"); }
      else if (onGoogle && /^[1-4]$/.test(k)) { e.preventDefault(); tagGoogle(TAGS[Number(k) - 1]); }
      else if (k === " " && !t.closest?.("button,a,summary,input")) { e.preventDefault(); toggle(current.key); }
    };
    document.addEventListener("keydown", f); return () => document.removeEventListener("keydown", f);
  });

  const exportCsv = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([toCsv(now.current, groups, env, sorter)], { type: "text/csv" })); a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-keywords.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  const history = async () => { const rows = await busyWith("Reading the history…", () => A.history(clientId)); if (rows) setOpen({ kind: "history", rows }); };
  const clear = async (what: "undecided" | "excluded" | "all" | "undo") => { setOpen(null); const r = await busyWith(what === "undo" ? "Putting keywords back…" : "Clearing…", () => A.clearList(clientId, what)); if (r) { fresh(r.view); setSay({ text: what === "undo" ? `${plural(r.n, "keyword")} put back.` : `${plural(r.n, "keyword")} cleared. More → Undo the last clear brings them back.` }); } };
  const add = (lines: string[]) => { setOpen(null); const kws = lines.map((k) => ({ id: newId(), k })); if (!edit({ op: "add", kws })) return; void queue.current.then(async () => { const v = await A.lookUp(clientId, lines).catch(() => null); if (v && !("error" in v) && !waiting.current) fresh(v); }); };
  const approve = async () => { const r = await busyWith("Saving…", () => A.approve(clientId)); if (r) router.push(`/seo/review?client=${clientId}`); };
  const pulled = async () => { await reload(); router.refresh(); setSkipped(null); if (view.aiReady && !ro) void askAi(); };

  const doneStage: Record<Stage, boolean> = { setup: !!view.confirmed, pull: total > 0, decide: total > 0 && !left, google: total > 0 && !left && !dueAll.length, finish: !!view.approved && !left };
  const under: Record<Stage, string> = { setup: view.confirmed ? "Confirmed" : "Services and seeds", pull: total ? plural(total, "keyword") : "One button", decide: total ? (left ? `${num(left)} left` : "All decided") : "Keep or exclude", google: dueAll.length ? `${num(dueAll.length)} to look at` : "Nothing waiting", finish: view.approved ? "Approved" : "Approve the list" };
  const aiWaiting = groups.filter((g) => g.open && g.tab !== "nodata" && !g.ai && g.sug.from === "hub" && g.sug.r !== "no_volume").length;

  const body = <div className="map-body">
    <section className="map-list" aria-label="Keyword groups">
      {!onGoogle && <div className="res-tabs" role="tablist" aria-label="Lists">{TABS.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={cn(!tabCount(t) && "is-zero")} onClick={() => toTab(t)}><b>{num(tabCount(t))}</b> <span>{t === "skipped" ? "Skipped" : TAB_LABEL[t]}</span></button>)}</div>}
      <p className="res-hint">{onGoogle ? "One search per group, most searched first. Look at the top 10 results, then say what they are. Stop whenever you like: the top ones matter most." : tab === "needs" && sub in NEED_HELP ? NEED_HELP[sub as Need] : HELP[tab]}</p>
      <div className="map-find"><Search size={14} aria-hidden /><input ref={find} type="search" placeholder="Find a keyword" aria-label="Find a keyword" value={q} onChange={(e) => { setQ(e.target.value); setTicked(new Set()); }} onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur(); }} />{Object.keys(services).length > 1 && tab !== "skipped" && <Select aria-label="Service" title={svc ? nameOf(svc) : undefined} className={cn(svc && "is-set")} value={svc} onChange={(e) => { setSvc(e.target.value); setTicked(new Set()); }}><option value="">All services</option>{Object.entries(services).map(([id, s]) => <option key={id} value={id}>{s.name}</option>)}</Select>}</div>
      {(subs.size > 1 || sub) && <div className="map-filters" role="group" aria-label={tab === "needs" ? "Why they need you" : tab === "exclude" ? "Reason" : "Verdict"}><button type="button" aria-pressed={!sub} onClick={() => setSub("")}>All <i>{num([...subs.values()].reduce((a, b) => a + b, 0))}</i></button>{[...subs].sort((a, b) => (tab === "needs" ? NEEDS.indexOf(a[0]) - NEEDS.indexOf(b[0]) : b[1] - a[1])).map(([k, n]) => <button key={k} type="button" aria-pressed={sub === k} onClick={() => { setSub(sub === k ? "" : k); setTicked(new Set()); }}>{tab === "needs" ? NEED_LABEL[k as Need] : tab === "exclude" ? EXCLUDE_REASON_LABEL[k as ExcludeReason] : k === "mixed" ? "Mixed" : VERDICT_LABEL[k as Verdict]} <i>{num(n)}</i></button>)}</div>}
      {ticked.size > 0 && !ro ? <div className="map-bulk"><b>{plural(chosen.length, "group")}</b><button type="button" className="btn btn-sm" onClick={() => decide("keep")}>Keep</button><button type="button" className="btn btn-sm" onClick={() => decide("exclude")}>Exclude</button><button type="button" className="btn btn-sm" onClick={() => decide("hold")}>Hold</button>{chosen.length > 1 && <button type="button" className="btn btn-sm" onClick={merge}>Merge</button>}<button type="button" className="btn btn-sm" onClick={() => setOpen({ kind: "bulk" })}>Change a field…</button><button type="button" className="map-clear" onClick={() => setTicked(new Set())}>Clear</button></div>
        : !onGoogle && tab === "needs" && !ro && shown.length > 1 && ((sub && sub !== "other") || q || svc) ? <div className="map-bulk"><span>Decide {plural(shown.length, "group")} together:</span><button type="button" className="btn btn-sm" onClick={() => setTicked(new Set(shown.map((g) => g.key)))}>Tick all {num(shown.length)}</button></div>
        : !onGoogle && (tab === "keep" || tab === "exclude") && !ro && clearPool.length > 0 && <div className="map-bulk"><b>Read them first.</b><button type="button" className="btn-primary btn-sm" onClick={accept}>{tab === "keep" ? "Keep" : "Exclude"} {bulkSays(state, clearPool.flatMap((g) => g.ids))}</button>{(sub || q || svc) && <small>Only the {plural(clearPool.length, "group")} shown</small>}</div>}
      {cut && !ro && <div className="res-cut"><span>Excluded “{cut.name}” because</span><Select aria-label="Reason" className="inline-select" value={cut.reason ?? "~"} onChange={(e) => { const reason = e.target.value as ExcludeReason; if (edit({ op: "set", ids: cut.ids, set: { reason } }, { quiet: true })) setCut({ ...cut, reason }); }}>{!cut.reason && <option value="~" disabled>Each for its own reason</option>}{fieldChoices("reason", services).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>{cut.words.length > 0 && <><span>Always exclude for this client:</span>{cut.words.map(([w, r]) => <button key={w} type="button" className="btn btn-sm" onClick={() => ask({ op: "rule", word: w, reason: cut.reason ?? r, on: true }, `Always exclude “${w}” for ${name}?`, `Always exclude “${w}”`)}>{w}</button>)}</>}<button type="button" className="map-icon" aria-label="Close" onClick={() => setCut(null)}><X size={14} /></button></div>}
      {tab === "skipped" && !onGoogle ? <SkippedList rows={skipped} removed={removed} q={words} ro={ro} onAdd={async (ks) => { const r = await busyWith("Adding…", () => A.takeSkipped(clientId, ks)); if (r) { fresh(r.view); setSkipped(null); setSay({ text: `${plural(r.added, "keyword")} added. The rules won't exclude ${r.added === 1 ? "it" : "them"} again.` }); } }} onRestore={(ids) => edit({ op: "restore", ids })} />
        : shown.length ? <Rows className="map-listbox-rows" tabIndex={0} role="listbox" aria-multiselectable aria-label="Groups" aria-activedescendant={current ? "res-now" : undefined} items={shown} height={ROW} focus={index} row={(g) => <div key={g.key} id={g === current ? "res-now" : undefined} role="option" aria-selected={g === current} data-group={g.name} style={{ height: ROW }} className={cn("map-row res-row", g === current && "is-on", ticked.has(g.key) && "is-ticked", over === g.key && "is-over")} draggable={!ro} onDragStart={(e) => { dragged.current = g.ids; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", g.name); }} onDragOver={(e) => { if (dragged.current.length) { e.preventDefault(); setOver(g.key); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); drop(g); }} onClick={(e) => { if (e.shiftKey) { toggle(g.key, true); return; } go(g.key, true); }}>
          <input type="checkbox" aria-label={`Tick ${g.name}`} checked={ticked.has(g.key)} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(g.key, (e.nativeEvent as MouseEvent).shiftKey)} />
          <span className={cn("map-dot", TONE[g.open ? g.sug.v : g.verdict])} title={g.open ? `Suggested: ${VERDICT_LABEL[g.sug.v]}` : g.verdict === "mixed" ? "Different verdicts" : VERDICT_LABEL[g.verdict]} />
          <span className="map-row-text"><strong>{g.name}</strong><span>{g.open ? g.sug.why : [sub === g.verdict ? "" : g.verdict === "mixed" ? "Different verdicts" : VERDICT_LABEL[g.verdict], g.verdict === "exclude" ? EXCLUDE_REASON_LABEL[state.kws[g.main].r ?? "other"] : nameOf(g.service), g.by && `by ${g.by}`].filter(Boolean).join(" · ")}</span></span>
          {g.ids.length > 1 ? <span className="map-tag">{num(g.ids.length)} variants</span> : <span className="map-tag is-none" />}
          <span className="map-row-num">{g.hasNumbers ? <>{num(g.searches)}<small>a month</small></> : <small>No search data</small>}</span>
        </div>} /> : <div className="map-none">{q || svc || sub ? <>Nothing matches. <button type="button" className="map-clear" onClick={() => { setQ(""); setSvc(""); setSub(""); }}>Clear the filter</button></> : onGoogle ? "Nothing left to look at on Google." : tab === "needs" ? (total ? "Nothing needs you here. Read Clear keep and Clear exclude next." : "Pull keywords first.") : "Nothing here."}</div>}
    </section>
    <section className="map-detail" aria-label="Group">{current && (onGoogle || tab !== "skipped") ? renderDetail(current) : <div className="map-blank"><h2>{left ? "Pick a group" : "Nothing to decide here"}</h2><p>{left ? "Choose one on the left." : "Go on to the next step when you are ready."}</p></div>}</section>
  </div>;

  /** After one keyword: the same for the rest of its group. Undecided ones first; what someone decided stays. */
  const others = (rest: string[], set: Fields) => ({ more: { label: `Also the other ${num(bulkSet(now.current, rest, set).ids.length)}`, run: () => edit(bulkSet(now.current, rest, set).edit) } });

  // The open group. A plain function of this component: it reads the same state and edits through the same queue.
  function renderDetail(g: Group) {
    const picked = g.ids.filter((id) => kwTicked.has(id)), ids = picked.length ? picked : g.ids, main = state.kws[g.main], ruled = !g.open ? ruleSays(main, sorter) : null, same = <T,>(f: (k: Kw) => T) => { const v = new Set(ids.map((id) => f(state.kws[id]))); return v.size === 1 ? [...v][0] : undefined; };
    const setField = (f: keyof Fields, v: string) => {
      const set = { [f]: f === "area" ? v : v || null, ...(f === "verdict" && v === "exclude" ? { reason: same((k) => k.r) ?? excludeFor(g, state, sorter) } : {}) } as Fields, one = picked.length > 0 && picked.length < g.ids.length;
      const rest = g.ids.filter((id) => !ids.includes(id));
      edit(f === "verdict" && !one ? bulkSet(state, ids, set).edit : { op: "set", ids, set, ...(f === "verdict" && one ? { own: true } : {}) }, one && f === "verdict" ? others(rest, set) : {});
    };
    return <>
      <button type="button" className="map-back" onClick={() => setPhone(false)}><ChevronLeft size={15} /> All groups</button>
      <header className="map-head"><Inline value={g.name} hint="A short name for these searches, for your team." label="Group name" placeholder={main.k} className="is-title" disabled={ro} onSave={(v) => edit({ op: "name", key: g.key, name: v, ids: g.ids })} />
        <p>{g.hasNumbers ? `${num(g.searches)} searches a month` : "No search data"} · {plural(g.ids.length, "keyword")}{g.impressions ? ` · shown ${num(g.impressions)} times in Google` : ""}{!g.open && main.by && <span className="res-edited"> · <Lock size={11} aria-hidden /> Edited by {main.by}{main.at ? `, ${when(main.at)}` : ""}</span>}</p>
        {(g.open || g.verdict === "mixed") && <div className={cn("res-sug", g.open && TONE[g.sug.v])}>{g.open ? <><b>{g.sug.v === "pending" ? "Your call" : `Suggested: ${VERDICT_LABEL[g.sug.v]}`}</b> {g.sug.why}{g.ai && <em>{g.ai.sure ? "AI is sure" : "AI is not sure"}</em>}</> : <><b>Different verdicts</b> Set one for the whole group, or change them below.</>}</div>}
        {ruled && <p className="res-beside">A rule says exclude: {ruled.why} Your verdict stays until you change it. <button type="button" className="map-clear" disabled={ro} onClick={() => decide("exclude", [g])}>Exclude it</button></p>}
        {!g.open && g.ai && g.ai.verdict && g.verdict !== "mixed" && g.ai.verdict !== g.verdict && <p className="res-beside">AI would say {VERDICT_LABEL[g.ai.verdict].toLowerCase()}: {g.ai.why} Your verdict is used as an example next time.</p>}
        {!ro && (onGoogle ? <div className="res-google"><button type="button" className="btn" onClick={() => beside(g)}><ExternalLink size={14} /> Open Google beside this <kbd>G</kbd></button><div>{TAGS.map((t, i) => <button key={t.label} type="button" className="res-tagbtn" onClick={() => tagGoogle(t)}><b>{t.label} <kbd>{i + 1}</kbd></b><small>{t.help}</small></button>)}</div></div>
          : <div className="map-head-actions res-decide"><div className="res-seg" role="group" aria-label="Verdict">{(["keep", "exclude", "hold"] as const).map((v) => <button key={v} type="button" aria-pressed={!g.open && g.verdict === v} className={cn("res-btn", TONE[v])} onClick={() => decide(v, [g])}>{VERDICT_LABEL[v]} <kbd>{v[0].toUpperCase()}</kbd></button>)}</div><button type="button" className="btn btn-sm" onClick={() => beside(g)}><ExternalLink size={13} /> See on Google <kbd>G</kbd></button></div>)}
      </header>
      <div className="map-scroll">
        <div className="res-fields-head">{picked.length ? `${plural(picked.length, "ticked keyword")} only` : g.ids.length > 1 ? `All ${num(g.ids.length)} keywords` : "Details"}</div>
        <div className="map-fields">{GFIELDS.filter((f) => f !== "reason" || same((k) => k.v) === "exclude").map((f) => {
          const get: Record<typeof f, (k: Kw) => string> = { verdict: (k) => k.v, reason: (k) => k.r ?? "", intent: (k) => k.i, service: (k) => (k.l.includes("service") ? k.s ?? "" : g.service ?? ""), area: (k) => k.a ?? sorter.read(k.k).area ?? g.area ?? "", priority: (k) => k.p ?? "", google: (k) => k.x ?? "" };
          const v = same(get[f]), locked = ids.some((id) => state.kws[id].l.includes(f)), by = locked ? state.kws[ids.find((id) => state.kws[id].l.includes(f))!].by : null;
          return <div key={f} className="map-field"><span>{FIELD_LABEL[f]}{locked && <span className="res-by" title={`Edited by ${by ?? "a person"}. The AI, a new pull and the rules can't change it.`}><Lock size={10} aria-hidden /> {by ?? "edited"}</span>}{locked && !ro && <button type="button" className="res-reset" title="Reset to suggestion" aria-label={`Reset ${FIELD_LABEL[f].toLowerCase()} to the suggestion`} onClick={() => edit({ op: "reset", ids, fields: [f as Field] })}><RotateCcw size={11} /></button>}</span>
            {f === "area" ? <Inline value={v ?? ""} hint="One place: a city, state or country. Empty for none." label="Area" placeholder={v === undefined ? "Mixed" : "None"} disabled={ro} onSave={(x) => setField("area", x)} /> : <Select className="input" aria-label={FIELD_LABEL[f]} title={f === "service" && v ? nameOf(v) : undefined} disabled={ro} value={v ?? "~"} onChange={(e) => setField(f, e.target.value)}>{v === undefined && <option value="~" disabled>Mixed</option>}{f === "priority" && v === "" && <option value="">None</option>}{fieldChoices(f, services).filter(([k]) => !(f === "priority" && k === "" && v === "")).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</div>; })}</div>
        <div className="map-kws"><div className="map-kwbar"><b>{g.ids.length > 1 ? `${num(g.ids.length)} keywords in this group` : "Keyword"}</b>{picked.length > 0 && !ro && <><button type="button" className="btn btn-sm" onClick={() => setOpen({ kind: "move", ids: picked })}>Move…</button>{picked.length < g.ids.length && <button type="button" className="btn btn-sm" onClick={() => edit({ op: "join", ids: picked, to: `own:${newId()}` })}>New group</button>}<button type="button" className="btn btn-sm" onClick={() => edit({ op: "remove", ids: picked })}>Remove</button><button type="button" className="map-clear" onClick={() => setKwTicked(new Set())}>Clear</button></>}</div>
          <Rows className="map-kwrows" items={g.ids} height={KROW} row={(id) => { const k = state.kws[id], f = env.facts[id]; return <div key={id} data-kw={k.k} style={{ height: KROW }} className={cn("map-kw res-kw", kwTicked.has(id) && "is-ticked")} draggable={!ro} onDragStart={(e) => { dragged.current = kwTicked.has(id) ? picked : [id]; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", k.k); }} onClick={() => !ro && setKwTicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })}>
            <input type="checkbox" readOnly tabIndex={ro ? -1 : 0} aria-label={`Tick ${k.k}`} checked={kwTicked.has(id)} onClick={(e) => e.stopPropagation()} onChange={() => !ro && setKwTicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })} />
            <span className="map-kw-text">{k.k}{id === g.main && <em>Main</em>}<small>{[k.pg && view.pages[k.pg] ? `Page: ${view.pages[k.pg]}` : "", k.l.length && k.by ? `Edited by ${k.by}` : ""].filter(Boolean).join(" · ")}</small></span>
            <span className="map-kw-num">{f?.n != null ? num(f.n) : "–"}</span>
            <span className="res-verdict" onClick={(e) => e.stopPropagation()}><Select aria-label={`Verdict for ${k.k}`} disabled={ro} value={k.v} className="inline-select" onChange={(e) => { const v = e.target.value as Verdict, set: Fields = { verdict: v, ...(v === "exclude" ? { reason: excludeFor(g, state, sorter) } : {}) }, rest = g.ids.filter((x) => x !== id); edit({ op: "set", ids: [id], set, own: g.ids.length > 1 }, rest.length ? others(rest, set) : {}); }}>{fieldChoices("verdict", services).map(([x, l]) => <option key={x} value={x}>{l}</option>)}</Select></span>
            <button type="button" className="map-star" disabled={ro} aria-pressed={id === g.main} aria-label={id === g.main ? `${k.k} is the main keyword` : `Make ${k.k} the main keyword`} title="Main keyword" onClick={(e) => { e.stopPropagation(); if (id !== g.main) edit({ op: "main", key: g.key, id, ids: g.ids }); }}><Star size={14} fill={id === g.main ? "currentColor" : "none"} /></button>
            <button type="button" className="map-star" disabled={ro} aria-label={`Remove ${k.k}`} title="Remove from the list" onClick={(e) => { e.stopPropagation(); edit({ op: "remove", ids: [id] }); }}><X size={14} /></button></div>; }} /></div>
      </div></>;
  }

  const sum = stage === "finish" ? summarise(state, groups, sorter, env) : null;
  return <div ref={root} className={cn("map res", phone && "is-detail")}>
    <div className="map-top">
      <ol className="map-steps" aria-label="Steps">{STAGES.map(([k, t], i) => <li key={k} aria-current={stage === k ? "step" : undefined} className={cn(doneStage[k] && "is-done", stage === k && "is-now")}><button type="button" onClick={() => toStage(k)}><b>{doneStage[k] && stage !== k ? <Check size={12} aria-label="Done" /> : i + 1}</b><span>{t}<small>{under[k]}</small></span></button></li>)}</ol>
      <div className="map-actions">
        <span className="map-saved" role="status">{work ?? (offline ? "Not saved" : busy ? "Saving…" : ro ? "View only" : "Saved")}</span>
        <button type="button" className="map-icon" disabled={!tags.undo || ro} onClick={() => step("undo")} aria-label={tags.undo ? `Undo: ${tags.undo}` : "Undo"} title={tags.undo ? `Undo: ${tags.undo} (Z)` : "Nothing to undo"}><Undo2 size={16} /></button>
        <button type="button" className="map-icon" disabled={!tags.redo || ro} onClick={() => step("redo")} aria-label={tags.redo ? `Redo: ${tags.redo}` : "Redo"} title={tags.redo ? `Redo: ${tags.redo} (Shift+Z)` : "Nothing to redo"}><Redo2 size={16} /></button>
        <details className="map-more"><summary className="btn btn-sm">More</summary><div onClick={(e) => e.currentTarget.parentElement!.removeAttribute("open")}>
          {!ro && <><button type="button" onClick={() => setOpen({ kind: "add" })}>Add keywords<small>Type or paste a list</small></button><button type="button" disabled={!total} onClick={() => setOpen({ kind: "bulk" })}>Change many at once<small>All containing a word, or all shown</small></button><button type="button" onClick={() => setOpen({ kind: "import" })}>Import a spreadsheet</button></>}
          <button type="button" onClick={exportCsv}>Export a spreadsheet</button><button type="button" onClick={() => void history()}>Change history</button>
          {!ro && view.aiReady && <button type="button" onClick={() => setOpen({ kind: "test" })}>Test the AI<small>Against decisions your team made</small></button>}
          {canClear && view.cleared && <button type="button" onClick={() => void clear("undo")}>Undo the last clear<small>{plural(view.cleared.count, "keyword")} · {view.cleared.by}</small></button>}
          {!ro && total > 0 && <button type="button" className="is-danger" onClick={() => setOpen({ kind: "untrack" })}>Untrack zero-volume keywords<small>In Rankings</small></button>}
          <button type="button" onClick={() => setOpen({ kind: "keys" })}>Keyboard shortcuts</button></div></details>
      </div>
      {total > 0 && <div className="map-progress"><progress max={Math.max(1, decided + left)} value={decided} aria-label="Groups decided" /><span><b>{left ? `${plural(left, "group")} left` : "Every group is decided"}</b> · {num(decided)} decided</span></div>}
      {(stage === "decide") && total > 0 && <div className="res-ai">{!view.aiReady ? <span>AI is off. Everything here works by hand. <Link href="/settings?tab=ai" className="link">Set up AI</Link></span> : aiOn ? <><progress max={Math.max(1, ai?.total ?? 1)} value={ai?.done ?? 0} aria-label="AI progress" /><span>AI is reading: {num(ai?.done ?? 0)} of {num(ai?.total ?? 0)} groups · {usd(ai?.cost ?? 0)} so far. You can keep working.</span></>
        : <><span>{ai ? <>AI read {plural(ai.done, "group")} on {when(ai.startedAt)}: {num(ai.sure)} sure, {num(ai.unsure)} not sure · {usd(ai.cost)}{ai.error && <em> · {ai.error}</em>}</> : "AI can read the groups the rules can't settle. It only suggests; you decide."}</span>{aiWaiting > 0 && !ro && <button type="button" className="btn btn-sm" onClick={() => void askAi()}>{ai?.error ? "Continue" : "Read"} {plural(aiWaiting, "group")} with AI</button>}</>}</div>}
    </div>

    {stage === "setup" && <Setup key={view.seeds.own.join("|")} clientId={clientId} view={view} state={state} ro={ro} canProfile={canProfile} ask={ask} settle={settle} say={(text, bad) => setSay({ text, bad })} onDone={async () => { await reload(); toStage("pull"); }} />}
    {stage === "setup" && canClear && total > 0 && <section className="res-danger" aria-label="Danger area"><h2>Danger area</h2><p>These take keywords off {name}&apos;s list. Pages, rankings and the website don&apos;t change. You will be asked to type a word first.</p><div>{(["undecided", "excluded", "all"] as const).map((w) => <button key={w} type="button" className="btn btn-sm" onClick={() => { setWord(""); setOpen({ kind: "clear", what: w }); }}>Clear {w === "all" ? "every keyword" : `${w} keywords`}…</button>)}</div></section>}
    {stage === "pull" && <Pull clientId={clientId} view={view} total={total} ro={ro} settle={settle} onDone={pulled} onSkipped={() => { toStage("decide"); setTab("skipped"); }} onNext={() => { toStage("decide"); setTab("needs"); }} />}
    {(stage === "decide" || onGoogle) && body}
    {onGoogle && !dueAll.length && <footer className="res-foot"><button type="button" className="btn-primary" onClick={() => toStage(left ? "decide" : "finish")}>{left ? `Decide the ${num(left)} left` : "Go to the summary"}</button></footer>}
    {onGoogle && dueAll.length > 0 && <footer className="res-foot"><button type="button" className="btn" onClick={() => toStage("finish")}>Go to the summary without the rest</button></footer>}
    {stage === "decide" && total > 0 && !left && <footer className="res-foot"><button type="button" className="btn-primary" onClick={() => toStage(dueAll.length ? "google" : "finish")}>{dueAll.length ? `Check ${num(dueAll.length)} on Google` : "Go to the summary"}</button><span className="res-muted">Every group is decided.</span></footer>}
    {sum && <div className="res-page">
      <section><h2>{sum.left ? `${plural(sum.left, "group")} still to decide` : "Every group is decided"}</h2>
        <div className="res-cards"><button type="button" onClick={() => { toStage("decide"); setTab("done"); setSub("keep"); }}><b>{num(sum.kept)}</b><span>kept</span><small>{plural(sum.keptGroups, "group")}</small></button><button type="button" onClick={() => { toStage("decide"); setTab("done"); setSub("exclude"); }}><b>{num(sum.excluded)}</b><span>excluded</span><small>{sum.reasons.slice(0, 2).map(([r, n]) => `${num(n)} ${r.toLowerCase()}`).join(", ") || "none"}</small></button><button type="button" onClick={() => { toStage("decide"); setTab("done"); setSub("hold"); }}><b>{num(sum.held)}</b><span>on hold</span><small>{plural(sum.heldGroups, "group")}</small></button><button type="button" onClick={() => { toStage("decide"); setTab("nodata"); }}><b>{num(sum.noData)}</b><span>no search data</span><small>area keywords, left open</small></button>{sum.undecided > 0 && <button type="button" onClick={() => { toStage("decide"); setTab(groups.some((g) => g.tab === "needs") ? "needs" : "exclude"); }}><b>{num(sum.undecided)}</b><span>undecided</span><small>{sum.byRule ? `${num(sum.byRule)} ${RULED_LABEL.charAt(0).toLowerCase()}${RULED_LABEL.slice(1)}` : "waiting for you"}</small></button>}</div></section>
      <section><h2>Gaps</h2>{sum.gaps.length ? <><p className="res-muted">Services and areas without a kept keyword. A gap is fine if the client doesn&apos;t want that page.</p><ul className="res-gaps">{sum.gaps.map((x) => <li key={`${x.service}|${x.area}`}><b>{x.service}</b><span>{x.area ?? "no area named"}</span>{x.waiting > 0 && <small>{plural(x.waiting, "group")} on hold or open</small>}{!ro && <button type="button" className="map-clear" onClick={() => add([normKw(`${x.service} ${x.area ?? ""}`)])}>Add this keyword</button>}</li>)}</ul></> : <p className="res-muted">None: every service has a kept keyword in every area it serves.</p>}</section>
      {sum.covered.length > 0 && <section><details className="map-extra"><summary>What is covered ({num(sum.covered.length)})</summary><ul className="res-gaps">{sum.covered.map((x) => <li key={`${x.service}|${x.area}`}><b>{x.service}</b><span>{x.area ?? "no area named"}</span><small>{plural(x.groups, "group")} · {num(x.searches)} searches a month</small></li>)}</ul></details></section>}
      <footer className="res-foot">{!ro && (sum.left ? <><button type="button" className="btn-primary" onClick={() => { toStage("decide"); }}>Decide the {num(sum.left)} left</button><button type="button" className="btn" onClick={() => setOpen({ kind: "hold" })}>Hold the {num(sum.left)} left</button></> : <button type="button" className="btn-primary" disabled={!!work || !sum.kept} onClick={() => void approve()}>Approve and go to page map</button>)}<span className="res-muted">{view.approved ? `Last approved by ${view.approved.by}, ${when(view.approved.at)}. ` : ""}You can still change and undo everything afterwards.</span></footer>
    </div>}

    {open?.kind === "preview" && <Preview state={state} env={env} edit={open.edit} title={open.title} apply={open.apply} note={open.note} onClose={() => setOpen(null)} onApply={() => { const { edit: e, done } = open; setOpen(null); if (edit(e)) { setCut(null); done?.(); } }} />}
    {open?.kind === "pages" && <PagesDialog hits={open.hits} names={view.pages} onClose={() => setOpen(null)} onPick={(pages) => { const e = open.edit; setOpen(null); edit({ ...e, pages }); }} />}
    {open?.kind === "bulk" && <BulkDialog state={state} groups={groups} ticked={ticked.size ? chosen : []} shown={stage === "decide" || onGoogle ? shown : groups} onClose={() => setOpen(null)} onApply={(e) => { setOpen(null); if (edit(e)) setTicked(new Set()); }} />}
    {open?.kind === "add" && <AddDialog onClose={() => setOpen(null)} onApply={add} />}
    {open?.kind === "import" && <ImportDialog state={state} env={env} onClose={() => setOpen(null)} onApply={(e) => { setOpen(null); edit(e); }} />}
    {open?.kind === "history" && <HistoryDialog rows={open.rows} ro={ro} onClose={() => setOpen(null)} onBack={(n) => { setOpen(null); void send({ backTo: n }); }} />}
    {open?.kind === "test" && <TestDialog test={test} busy={testing} error={testError} onClose={() => setOpen(null)} onRun={() => void runTest()} />}
    {open?.kind === "move" && <GroupPicker title={`Move ${plural(open.ids.length, "keyword")} to…`} groups={groups.filter((g) => !open.ids.every((id) => g.ids.includes(id)))} onClose={() => setOpen(null)} onPick={(k) => { const g = byKey.get(k)!, ids = open.ids; setOpen(null); if (edit({ op: "join", ids, to: k, with: g.ids })) setKwTicked(new Set()); }} />}
    {open?.kind === "hold" && <Dialog title={`Hold the ${num(left)} left?`} onClose={() => setOpen(null)}><p>This holds {bulkSays(state, groups.filter(isLeft).flatMap((g) => g.ids))}. Held keywords stay on the list as “{VERDICT_LABEL.hold}” and don&apos;t get a page. You can decide them any time.</p><footer><button type="button" className="btn" onClick={() => setOpen(null)}>Cancel</button><button type="button" className="btn-primary" data-first onClick={() => { setOpen(null); edit(bulkSet(now.current, groups.filter(isLeft).flatMap((g) => g.ids), { verdict: "hold" }).edit); }}>Hold {plural(left, "group")}</button></footer></Dialog>}
    {open?.kind === "clear" && <Dialog title={`Clear ${open.what === "all" ? "every keyword" : `${open.what} keywords`}?`} onClose={() => setOpen(null)}><p>They leave {name}&apos;s list. “Undo the last clear” under More brings them back. The change history before the clear can&apos;t bring back cleared keywords.</p><label><span className="label">Type CLEAR to go on</span><input className="input" data-first value={word} autoComplete="off" onChange={(e) => setWord(e.target.value)} /></label><footer><button type="button" className="btn" onClick={() => setOpen(null)}>Cancel</button><button type="button" className="btn-primary" disabled={word.trim().toUpperCase() !== "CLEAR"} onClick={() => void clear(open.what)}>Clear</button></footer></Dialog>}
    {open?.kind === "untrack" && <Dialog title="Untrack zero-volume keywords?" onClose={() => setOpen(null)}><p>Keywords nobody searches leave Rankings, and their saved positions are deleted for good. This can&apos;t be undone. Excluded keywords are already off and keep theirs.</p><footer><button type="button" className="btn" data-first onClick={() => setOpen(null)}>Cancel</button><button type="button" className="btn-primary" onClick={async () => { setOpen(null); const r = await busyWith("Removing…", () => A.untrackNoVolume(clientId)); if (r) setSay({ text: `${plural(r.n, "keyword")} removed from Rankings.` }); }}>Untrack them</button></footer></Dialog>}
    {open?.kind === "keys" && <Dialog title="Keyboard shortcuts" onClose={() => setOpen(null)}><div className="map-keys">{[["K", "Keep"], ["E", "Exclude"], ["H", "Hold"], ["↑ ↓", "Previous or next group"], ["Z", "Undo"], ["Shift Z", "Redo"], ["Space", "Tick the group"], ["Shift click", "Tick a range"], ["G", "Open Google beside the list"], ["1 to 4", "Say what Google shows (step 4)"], ["/", "Find a keyword"]].map(([k, l]) => <div key={k}><span>{l}</span><kbd>{k}</kbd></div>)}</div></Dialog>}
    {say && createPortal(<div className={cn("map-toast", say.bad && "is-bad")} role={say.bad ? "alert" : "status"}><span>{say.text}</span>{say.more && !ro && <button type="button" onClick={() => { const r = say.more!.run; setSay(null); r(); }}>{say.more.label}</button>}{say.undo && tags.undo && !ro && <button type="button" onClick={() => { setSay(null); step("undo"); }}>Undo</button>}<button type="button" aria-label="Dismiss" onClick={() => setSay(null)}>×</button></div>, document.body)}
  </div>;
}

/** Found but never added, plus what a person removed. */
function SkippedList({ rows, removed, q, ro, onAdd, onRestore }: { rows: A.SkippedRow[] | null; removed: [string, Kw][]; q: string[]; ro: boolean; onAdd: (ks: string[]) => void; onRestore: (ids: string[]) => void }) {
  const [asked, setReason] = useState(""), [on, setOn] = useState<Set<string>>(new Set());
  type Line = { key: string; keyword: string; note: string; n: string; id?: string; can: boolean; reason: string };
  const all: Line[] = [...removed.map(([id, k]) => ({ key: id, id, keyword: k.k, note: `Removed${k.by ? ` by ${k.by}` : ""}`, n: "", can: true, reason: "removed" })), ...(rows ?? []).filter((r) => r.reason !== "removed").map((r) => ({ key: r.keyword, keyword: r.keyword, note: r.why ?? SKIP_LABEL[r.reason as SkipReason] ?? r.reason, n: r.searches !== null ? num(r.searches) : r.impressions !== null ? `${num(r.impressions)} shown` : "–", can: canAdd(r.reason as SkipReason), reason: r.reason }))];
  const by = new Map<string, number>(); for (const l of all) by.set(l.reason, (by.get(l.reason) ?? 0) + 1);
  const reason = by.has(asked) ? asked : "";
  const list = all.filter((l) => (!reason || l.reason === reason) && q.every((w) => l.keyword.includes(w))), picked = list.filter((l) => on.has(l.key) && l.can), take = () => { const ids = picked.flatMap((l) => (l.id ? [l.id] : [])), ks = picked.flatMap((l) => (l.id ? [] : [l.keyword])); if (ids.length) onRestore(ids); if (ks.length) onAdd(ks); setOn(new Set()); };
  const why = reason === "place" ? "These name a city or state outside the client's areas. They come after all the others." : (!reason && by.has("over_limit")) || reason === "over_limit" ? `Next in line: nothing is wrong with these, the last pull was full. The next pull adds up to ${num(MAX_ADD)} of them, or tick the ones you need now.` : "";
  if (!rows) return <p className="map-none">Reading the skipped list…</p>;
  if (!all.length) return <p className="map-none">Nothing was skipped.</p>;
  return <><div className="map-filters" role="group" aria-label="Reason"><button type="button" aria-pressed={!reason} onClick={() => setReason("")}>All</button>{[...by].sort((a, b) => b[1] - a[1]).map(([k, n]) => <button key={k} type="button" aria-pressed={reason === k} onClick={() => setReason(reason === k ? "" : k)}>{SKIP_LABEL[k as SkipReason] ?? k} <i>{num(n)}</i></button>)}</div>
    {why && <p className="res-hint res-why">{why}</p>}
    {!ro && <div className="map-bulk">{picked.length ? <><b>{num(picked.length)} ticked</b><button type="button" className="btn-primary btn-sm" onClick={take}>Add to the list</button><button type="button" className="map-clear" onClick={() => setOn(new Set())}>Clear</button></> : <><span>Tick the ones you want on the list.</span>{list.some((l) => l.can) && <button type="button" className="map-clear" onClick={() => setOn(new Set(list.filter((l) => l.can).map((l) => l.key)))}>Tick all {num(list.filter((l) => l.can).length)}</button>}</>}</div>}
    <Rows items={list} height={KROW} row={(l) => <label key={l.key} style={{ height: KROW }} className={cn("map-kw res-skip", on.has(l.key) && "is-ticked")}><input type="checkbox" disabled={!l.can || ro} checked={on.has(l.key)} onChange={() => setOn((s) => { const n = new Set(s); if (n.has(l.key)) n.delete(l.key); else n.add(l.key); return n; })} /><span className="map-kw-text">{l.keyword}<small>{l.note}</small></span><span className="map-kw-num">{l.n}</span></label>} /></>;
}
