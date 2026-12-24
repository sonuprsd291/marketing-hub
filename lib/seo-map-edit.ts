/**
 * The Keyword Review as a working draft: every edit is a small, named change that can be undone. The screen, the server
 * and the Claude connector all run the same `applyEdit`, so they can't disagree. Nothing here touches the saved map:
 * `saveSet` works out what an approved save would write. Pure (no server imports) so scripts/test-seo-map-edit.mjs can import it.
 */
import { ACTION_LABEL, PAGE_STATUS_LABEL, PAGE_TYPE_LABEL, PRIORITY_LABEL, SOP_INTENT_LABEL, WORK_ORDER, normKw, type PageAction, type PageStatus, type PageType, type Priority, type SopIntent } from "./seo-sop-keywords";
import { pageKeyOf } from "./seo-safe-rules";
import { pageAddress } from "./page-address";

export type MapPage = {
  id: string; name: string | null; url: string | null; main: string | null; pillar: string | null; cluster: string | null; serviceId: string | null;
  type: PageType; intent: SopIntent; action: PageAction; status: PageStatus; priority: Priority | null; mergeInto: string | null; note: string | null;
  /** Why the Hub put these keywords on this page. */ why: string | null;
  approved: boolean; /** Edited or arranged by a person: a rebuild only suggests. */ locked: boolean;
  /** A person typed the name. Any other name follows the live title, or the main keyword. */ named?: boolean;
  /** For a suggested new page: the page nearest to it, which could take its keywords instead. */ closest?: string | null;
};
/** “check”: maybe the same search as `page`, a person decides. “outside”: names a place or service the client profile doesn't have. */
export type Hint = { page: string | null; why: string; kind?: "check" | "outside" };
export type Hints = Record<string, Hint>;
export type MapState = {
  pages: Record<string, MapPage>;
  /** Every kept keyword → its page, or null while it is unassigned. */ kw: Record<string, string | null>;
  /** Live pages a person took off the list, by address. */ hidden: Record<string, boolean>;
  /** Keywords a person left unassigned on purpose. */ park: Record<string, boolean>;
  /** Saved rows a person removed or merged away. */ gone: Record<string, boolean>;
  /** Merged row → the row that took its keywords. */ merged: Record<string, string>;
  /** What the Hub suggests where a person has decided, and why a keyword has no page. */ hints: Hints;
  /** Pairs of pages a person said are not the same search: never advised to merge again. */ apart: Record<string, boolean>;
};
export const emptyState = (): MapState => ({ pages: {}, kw: {}, hidden: {}, park: {}, gone: {}, merged: {}, hints: {}, apart: {} });
export type SitePageRow = { id: string; url: string; title: string | null };
/** What an edit needs to know besides the draft: the live pages without a row, and how big each search is. */
export type Env = { site: Map<string, SitePageRow>; size: (keyword: string) => number; /** Addresses known to be live. Left out when the site couldn't be read. */ live?: Set<string> };
/** The key of two pages, whichever comes first. */
export const pairKey = (a: string, b: string) => [a, b].sort().join("|");
/** A page is there when the site has it, not because someone typed an address for it. */
export const notBuilt = (p: Pick<MapPage, "url" | "action">, live: Set<string>, gone: Set<string>) => { if (!p.url) return true; const k = pageKeyOf(p.url); return !live.has(k) && (p.action === "new" || gone.has(k)); };

export type PageFields = Partial<Pick<MapPage, "name" | "url" | "pillar" | "type" | "intent" | "action" | "status" | "priority" | "mergeInto" | "note">>;
export type Edit =
  | { op: "move"; kws: string[]; to: string | null }
  | { op: "main"; page: string; kw: string }
  | { op: "merge"; pages: string[]; into: string }
  | { op: "split"; kws: string[]; id: string; name?: string }
  | { op: "add"; id: string; main?: string; name?: string; url?: string | null }
  | { op: "set"; pages: string[]; set: PageFields }
  | { op: "remove"; pages: string[] }
  | { op: "approve"; pages: string[]; on: boolean }
  | { op: "unlock"; pages: string[] }
  | { op: "accept"; kws: string[] }
  | { op: "apart"; pages: string[] }
  | { op: "batch"; edits: Edit[]; label?: string };

type Section = keyof MapState;
export type Patch = [Section, string, unknown, unknown][];
export type Step = { label: string; by: string; at: string; patch: Patch };

/** The same content, whatever order the database returns the fields in. */
const canon = (v: unknown): string => JSON.stringify(v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v) ?? "";
const same = (a: unknown, b: unknown) => a === b || canon(a) === canon(b);
const n = (c: number, one: string, many = `${one}s`) => `${c} ${c === 1 ? one : many}`;
const title = (s: string) => s.replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
export const shortUrl = (u: string) => { try { const x = new URL(u); return x.pathname === "/" ? "Homepage" : decodeURIComponent(x.pathname); } catch { return u; } };
/** A name a person typed, else the live title, else the main keyword as it is now. */
export const pageName = (p: Pick<MapPage, "name" | "url" | "main" | "named">, siteTitle?: string | null) => (p.named && p.name) || siteTitle || (p.main ? title(p.main) : p.name || (p.url ? shortUrl(p.url) : "New page"));
const typed = (name: string | null | undefined, main: string | null) => !!name?.trim() && name.trim().toLowerCase() !== main;
/** Keywords per page, biggest first. */
export function byPage(s: MapState, size: Env["size"]): Map<string | null, string[]> {
  const m = new Map<string | null, string[]>();
  for (const [k, p] of Object.entries(s.kw)) { const l = m.get(p); if (l) l.push(k); else m.set(p, [k]); }
  for (const l of m.values()) l.sort((a, b) => size(b) - size(a) || (a < b ? -1 : 1));
  return m;
}

/** Applies one edit. Returns the new draft, the change to undo it, and a plain-English label. `state` is not modified. */
export function applyEdit(state: MapState, edit: Edit, env: Env, opts: { /** The connector's edits need a person's approval again. */ keepApproval?: boolean; website?: string | null } = {}): { state: MapState; patch: Patch; label: string } {
  const s: MapState = { pages: { ...state.pages }, kw: { ...state.kw }, hidden: { ...state.hidden }, park: { ...state.park }, gone: { ...state.gone }, merged: { ...state.merged }, hints: { ...state.hints }, apart: { ...state.apart } };
  const keep = opts.keepApproval ?? true, first = new Map<string, [Section, string, unknown]>();
  const put = (sec: Section, key: string, val: unknown) => {
    const box = s[sec] as Record<string, unknown>, id = `${sec}\n${key}`;
    if (!first.has(id)) first.set(id, [sec, key, key in box ? box[key] : undefined]);
    if (val === undefined) delete box[key]; else box[key] = val;
  };
  const row = (id: string): MapPage => {
    if (s.pages[id]) return s.pages[id];
    const live = env.site.get(id);
    if (!live) throw new Error("That page is no longer in the list.");
    const home = shortUrl(live.url) === "Homepage", p: MapPage = { id, name: null, url: live.url, main: null, pillar: null, cluster: null, serviceId: null, type: home ? "home" : "service", intent: home ? "navigational" : "transactional", action: "improve", status: "todo", priority: null, mergeInto: null, note: null, why: null, approved: false, locked: false, named: false };
    put("pages", id, p); if (s.hidden[pageKeyOf(live.url)]) put("hidden", pageKeyOf(live.url), undefined);
    return p;
  };
  const patchPage = (id: string, set: Partial<MapPage>, lock = true) => { const p = row(id); put("pages", id, { ...p, ...set, ...(lock ? { locked: true, approved: keep ? (set.approved ?? p.approved) : false } : {}) }); };
  const on = (id: string) => Object.keys(s.kw).filter((k) => s.kw[k] === id).sort((a, b) => env.size(b) - env.size(a) || (a < b ? -1 : 1));
  /** A page that lost its main keyword gets its most searched one, so no page is left without. */
  const settle = (id: string) => { const p = s.pages[id]; if (!p) return; const ks = on(id); if (p.main && ks.includes(p.main)) return; if (!ks.length && p.main && !(p.main in s.kw)) return; put("pages", id, { ...p, main: ks[0] ?? null }); };
  const known = (kws: string[]) => { const l = [...new Set(kws.map((k) => (k in s.kw ? k : normKw(k))))]; const miss = l.filter((k) => !(k in s.kw)); if (miss.length) throw new Error(`Not a kept keyword: ${miss.slice(0, 5).map((k) => `“${k}”`).join(", ")}${miss.length > 5 ? ` and ${miss.length - 5} more` : ""}.`); if (!l.length) throw new Error("Choose at least one keyword."); return l; };
  const move = (kws: string[], to: string | null) => {
    if (to) patchPage(to, {});
    const from = new Set<string>();
    for (const k of kws) { const was = s.kw[k]; if (was && was !== to) from.add(was); put("kw", k, to); put("hints", k, undefined); put("park", k, to ? undefined : true); }
    for (const f of from) settle(f);
    if (to) settle(to);
  };
  const nameOf = (id: string) => pageName(s.pages[id] ?? { name: null, url: env.site.get(id)?.url ?? null, main: null }, env.site.get(id)?.title);
  const drop = (id: string) => { const p = s.pages[id]; if (!p) return; put("pages", id, undefined); put("gone", id, true); };

  const run = (e: Edit): string => {
    switch (e.op) {
      case "move": { const ks = known(e.kws); move(ks, e.to); return e.to ? `Move ${n(ks.length, "keyword")} to ${nameOf(e.to)}` : `Unassign ${n(ks.length, "keyword")}`; }
      case "main": {
        const kw = e.kw in s.kw ? e.kw : normKw(e.kw); if (!kw) throw new Error("Type a keyword.");
        const clash = Object.values(s.pages).find((p) => p.id !== e.page && p.main === kw && s.kw[kw] !== p.id);
        if (clash) throw new Error(`“${kw}” is already the main keyword of ${pageName(clash)}.`);
        if (kw in s.kw && s.kw[kw] !== e.page) move([kw], e.page);
        patchPage(e.page, { main: kw }); return `Make “${kw}” the main keyword`;
      }
      case "merge": {
        const from = e.pages.filter((p) => p !== e.into); if (!from.length) throw new Error("Choose two or more pages to merge.");
        patchPage(e.into, {});
        for (const id of from) { const ks = on(id), had = !!state.pages[id] || !!s.pages[id]; if (ks.length) move(ks, e.into); if (had) { drop(id); put("merged", id, e.into); } }
        settle(e.into); return `Merge ${n(from.length, "page")} into ${nameOf(e.into)}`;
      }
      case "split": {
        const ks = known(e.kws); if (s.pages[e.id]) throw new Error("That page already exists.");
        const src = s.pages[s.kw[ks[0]] ?? ""], main = [...ks].sort((a, b) => env.size(b) - env.size(a) || (a < b ? -1 : 1))[0];
        put("pages", e.id, { id: e.id, name: e.name?.trim().slice(0, 160) || title(main), url: null, main, pillar: src?.pillar ?? null, cluster: main, serviceId: src?.serviceId ?? null, type: src && src.type !== "home" ? src.type : "service", intent: src && src.type !== "home" ? src.intent : "transactional", action: "new", status: "todo", priority: null, mergeInto: null, note: null, why: "A person put these keywords together.", approved: false, locked: true, named: typed(e.name, main) } satisfies MapPage);
        move(ks, e.id); return `New page “${e.name?.trim() || title(main)}” with ${n(ks.length, "keyword")}`;
      }
      case "add": {
        if (s.pages[e.id]) throw new Error("That page already exists.");
        const url = e.url ? pageAddress(e.url, opts.website) : null, main = e.main ? normKw(e.main) : null;
        if (!url && !main && !e.name?.trim()) throw new Error("Give the page a name, a main keyword or an address.");
        const taken = url && Object.values(s.pages).find((p) => p.url && pageKeyOf(p.url) === pageKeyOf(url)); if (taken) throw new Error(`${shortUrl(url!)} is already in the list.`);
        put("pages", e.id, { id: e.id, name: e.name?.trim().slice(0, 160) || (main && !url ? title(main) : null), url, main: null, pillar: null, cluster: main, serviceId: null, type: "service", intent: "transactional", action: url && (!env.live || env.live.has(pageKeyOf(url))) ? "improve" : "new", status: "todo", priority: null, mergeInto: null, note: null, why: "Added by a person.", approved: false, locked: true, named: typed(e.name, main) } satisfies MapPage);
        if (main) run({ op: "main", page: e.id, kw: main });
        return `Add page ${nameOf(e.id)}`;
      }
      case "set": {
        if (!e.pages.length) throw new Error("Choose at least one page.");
        const set = cleanFields(e.set, opts.website), label = Object.keys(set).map((k) => FIELD_LABEL[k as keyof PageFields]).join(", ");
        if (!label) throw new Error("Nothing to change.");
        for (const id of e.pages) {
          const p = row(id), x: Partial<MapPage> = { ...set }, there = (u: string) => !env.live || env.live.has(pageKeyOf(u));
          if ("name" in set) x.named = !!set.name;
          if ("url" in set) { if (set.url && p.action === "new" && !set.action && there(set.url)) x.action = "improve"; if (!set.url && !set.action) x.action = "new"; if (set.url) { const other = Object.values(s.pages).find((o) => o.id !== id && o.url && pageKeyOf(o.url) === pageKeyOf(set.url!)); if (other) throw new Error(`${shortUrl(set.url)} already has a row (${pageName(other)}). Merge the two rows instead.`); } }
          if (x.action === "new" && (x.url ?? p.url) && !("url" in set) && there((x.url ?? p.url)!)) throw new Error("“New” is for pages that don't exist yet. This page is live.");
          if (x.action && x.action !== "merge") x.mergeInto = null;
          patchPage(id, x);
        }
        return `Change ${label.toLowerCase()} of ${e.pages.length === 1 ? nameOf(e.pages[0]) : n(e.pages.length, "page")}`;
      }
      case "remove": {
        if (!e.pages.length) throw new Error("Choose at least one page.");
        const label = `Remove ${e.pages.length === 1 ? nameOf(e.pages[0]) : n(e.pages.length, "row")}`;
        for (const id of e.pages) { const url = s.pages[id]?.url ?? env.site.get(id)?.url; for (const k of on(id)) { put("kw", k, null); put("park", k, true); put("hints", k, undefined); } drop(id); if (url) put("hidden", pageKeyOf(url), true); }
        return label;
      }
      case "approve": { let c = 0; for (const id of e.pages) { const p = s.pages[id]; if (p && p.approved !== e.on) { put("pages", id, { ...p, approved: e.on }); c++; } } if (!c) throw new Error(e.on ? "Those pages are already approved." : "Those pages aren't approved."); return `${e.on ? "Approve" : "Un-approve"} ${c === 1 ? nameOf(e.pages.find((id) => s.pages[id])!) : n(c, "page")}`; }
      case "unlock": { for (const id of e.pages) { const p = s.pages[id]; if (p?.locked) put("pages", id, { ...p, locked: false }); } return `Unlock ${n(e.pages.length, "page")}`; }
      case "accept": { const ks = known(e.kws).filter((k) => s.hints[k]?.page); if (!ks.length) throw new Error("There is no suggestion to accept."); const to = new Map<string, string[]>(); for (const k of ks) { const p = s.hints[k].page!; to.set(p, [...(to.get(p) ?? []), k]); } for (const [p, l] of to) if (s.pages[p] || env.site.has(p)) move(l, p); return `Accept ${n(ks.length, "suggestion")}`; }
      case "apart": { const [a, b] = e.pages; if (!a || !b || a === b || !s.pages[a] || !s.pages[b]) throw new Error("Name the two pages."); put("apart", pairKey(a, b), true); return `Keep ${nameOf(a)} and ${nameOf(b)} as two pages`; }
      case "batch": { if (!e.edits.length) throw new Error("Nothing to change."); const l = e.edits.map(run); return e.label ?? (l.length === 1 ? l[0] : `${n(l.length, "change")}: ${l[0]}…`); }
    }
  };
  const label = run(edit), patch: Patch = [];
  for (const [sec, key, before] of first.values()) { const after = (s[sec] as Record<string, unknown>)[key]; if (!same(before, after)) patch.push([sec, key, before ?? null, after ?? null]); }
  return { state: s, patch, label };
}
/** Plays a change forwards or, for undo, backwards. */
export function playPatch(state: MapState, patch: Patch, back = false): MapState {
  const s: MapState = { pages: { ...state.pages }, kw: { ...state.kw }, hidden: { ...state.hidden }, park: { ...state.park }, gone: { ...state.gone }, merged: { ...state.merged }, hints: { ...state.hints }, apart: { ...state.apart } };
  for (const [sec, key, before, after] of patch) { const box = s[sec] as Record<string, unknown>, v = back ? before : after; if (v === null && !(sec === "kw" && key in state.kw)) delete box[key]; else box[key] = v; }
  return s;
}
/** The change between two whole drafts (a rebuild is one step to undo). */
export function diffStates(a: MapState, b: MapState): Patch {
  const out: Patch = [];
  for (const sec of ["pages", "kw", "hidden", "park", "gone", "merged", "hints", "apart"] as const) { const x = (a[sec] ?? {}) as Record<string, unknown>, y = (b[sec] ?? {}) as Record<string, unknown>; for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(x[k], y[k])) out.push([sec, k, x[k] ?? null, y[k] ?? null]); }
  return out;
}

export const FIELD_LABEL: Record<keyof PageFields, string> = { name: "Page name", url: "Page address", pillar: "Topic", type: "Page type", intent: "Purpose", action: "Action", status: "Status", priority: "Priority", mergeInto: "Redirect to", note: "Note" };
const pick = <T extends string>(labels: Record<T, string>, v: unknown, what: string): T => { if (typeof v === "string") { if (v in labels) return v as T; const hit = (Object.entries(labels) as [T, string][]).find(([, l]) => l.toLowerCase() === v.trim().toLowerCase()); if (hit) return hit[0]; } throw new Error(`“${String(v).slice(0, 40)}” isn't a valid ${what}. Use: ${Object.values(labels).join(", ")}.`); };
/** Checks and tidies page fields from the screen, a spreadsheet or the connector. */
export function cleanFields(f: PageFields, website?: string | null): PageFields {
  const o: PageFields = {}, text = (v: unknown, max: number) => { const t = String(v ?? "").trim().slice(0, max); return t || null; };
  if (f.name !== undefined) o.name = text(f.name, 160);
  if (f.pillar !== undefined) o.pillar = text(f.pillar, 120);
  if (f.note !== undefined) o.note = text(f.note, 600);
  if (f.url !== undefined) o.url = pageAddress(String(f.url ?? ""), website);
  if (f.mergeInto !== undefined) o.mergeInto = pageAddress(String(f.mergeInto ?? ""), website);
  if (f.type !== undefined) o.type = pick(PAGE_TYPE_LABEL, f.type, "page type");
  if (f.intent !== undefined) o.intent = pick(SOP_INTENT_LABEL, f.intent, "purpose");
  if (f.action !== undefined) o.action = pick(ACTION_LABEL, f.action, "action");
  if (f.status !== undefined) o.status = pick(PAGE_STATUS_LABEL, f.status, "status");
  if (f.priority !== undefined) o.priority = f.priority ? pick(PRIORITY_LABEL, f.priority, "priority") : null;
  return o;
}

// ─── Needs attention ────────────────────────────────────
/** Someone asking the price, wanting to buy or looking nearby wants another page than someone reading about the thing. */
const LANES: [string, RegExp][] = [["near", /\b(near (me|by)|nearby|nearest)\b/], ["price", /\b(prices?|pricing|costs?|rates?|quotes?|quotation|price ?list)\b/], ["buy", /\b(buy|buying|purchase|order)\b/]];
export const askOf = (k: string) => LANES.find(([, r]) => r.test(k))?.[0] ?? "";
export type Issue = { page: string; kind: "main" | "duplicate" | "same_search" | "merge" | "suggestion"; text: string; other?: string };
/** Problems a person should look at, worst first. `keyOf` reads a search into its group (seo-group-rules). */
export function findIssues(s: MapState, kws: Map<string | null, string[]>, keyOf: (keyword: string, intent: string) => string, name: (p: MapPage) => string = pageName): Issue[] {
  const out: Issue[] = [], pages = Object.values(s.pages), mains = new Map<string, MapPage>(), keys = new Map<string, MapPage[]>();
  for (const p of pages) {
    const ks = kws.get(p.id) ?? [];
    if (ks.length && !p.main) out.push({ page: p.id, kind: "main", text: "No main keyword. Choose the one this page should be found for." });
    if (p.action === "merge" && !p.mergeInto) out.push({ page: p.id, kind: "merge", text: "Set to Merge, but no page to redirect to." });
    if (!p.main) continue;
    const twin = mains.get(p.main), key = `${askOf(p.main)}|${keyOf(p.main, p.intent)}`, same = keys.get(key)?.find((o) => !s.apart?.[pairKey(o.id, p.id)]);
    if (twin) out.push({ page: p.id, kind: "duplicate", other: twin.id, text: `“${p.main}” is also the main keyword of ${name(twin)}. Merge the two or give one another main keyword.` });
    else if (same) out.push({ page: p.id, kind: "same_search", other: same.id, text: `Two pages for one search: “${p.main}” and “${same.main}” (${name(same)}) mean the same. Merge them, or keep both.` });
    if (!twin) mains.set(p.main, p); keys.set(key, [...(keys.get(key) ?? []), p]);
  }
  const waiting = new Map<string, number>(); for (const [k, h] of Object.entries(s.hints)) if (h.page && k in s.kw && s.kw[k] !== h.page && (s.pages[h.page] ?? null)) waiting.set(h.page, (waiting.get(h.page) ?? 0) + 1);
  for (const [id, c] of waiting) out.push({ page: id, kind: "suggestion", text: `The Hub suggests ${n(c, "keyword")} for this page. Add or ignore them.` });
  return out;
}

// ─── What changed outside the draft, and what a save writes ─
/** Brings changes made outside the draft (a new kept keyword, a page that went live) into it. What a person changed in the draft wins. */
export function reconcile(base: MapState, live: MapState, draft: MapState): MapState {
  const eq = same, s: MapState = { ...draft, pages: {}, kw: {} };
  for (const id of new Set([...Object.keys(live.pages), ...Object.keys(draft.pages)])) {
    const b = base.pages[id], l = live.pages[id], d = draft.pages[id];
    if (d && l) { const m = { ...d } as Record<string, unknown>; for (const k of Object.keys(l) as (keyof MapPage)[]) if (b && eq(d[k], b[k])) m[k] = l[k]; s.pages[id] = m as MapPage; }
    else if (d && !(b && !l && eq(d, b))) s.pages[id] = d;
    else if (l && !b) s.pages[id] = l;
  }
  for (const k of Object.keys(live.kw)) { const b = base.kw[k], l = live.kw[k], d = draft.kw[k]; const v = d === undefined ? l : eq(d, b) ? l : d; s.kw[k] = v && s.pages[v] ? v : null; }
  return s;
}
export type SaveSet = {
  /** Rows to write, with their keywords. */ pages: MapPage[]; add: string[]; change: string[]; remove: string[];
  /** Keyword → page after the save, only those that change. */ kw: Record<string, string | null>;
  /** Pages with changes that aren't approved yet. */ waiting: string[]; roles: string[];
};
const saved = (p: MapPage) => { const { approved: _a, locked: _l, why: _w, closest: _c, named, ...rest } = p; void _a; void _c; void _l; void _w; return canon({ ...rest, name: named ? p.name : null }); };
/** What “Save” writes: approved pages only. A row the rebuild replaced goes once its keywords are on approved pages; a row a person removed goes now. */
export function saveSet(live: MapState, draft: MapState): SaveSet {
  const ok = (id: string | null | undefined) => !!id && !!draft.pages[id]?.approved, out: SaveSet = { pages: [], add: [], change: [], remove: [], kw: {}, waiting: [], roles: [] };
  const on = (s: MapState) => { const m = new Map<string, string[]>(); for (const [k, p] of Object.entries(s.kw)) if (p) m.set(p, [...(m.get(p) ?? []), k]); return m; }, was = on(live), now = on(draft);
  const moved = (id: string) => { const a = new Set(was.get(id) ?? []), b = now.get(id) ?? []; return a.size !== b.length || b.some((k) => !a.has(k)); };
  for (const p of Object.values(draft.pages)) {
    const l = live.pages[p.id], text = !l || saved(l) !== saved(p), kws = moved(p.id);
    if (!text && !kws && l.approved === p.approved && l.locked === p.locked) continue;
    if (!p.approved) { if (text || kws) out.waiting.push(p.id); continue; }
    out.pages.push(p); if (!l) out.add.push(p.id); else if (text || kws) out.change.push(p.id);
  }
  for (const id of Object.keys(live.pages)) if (!draft.pages[id] && (draft.gone[id] || (was.get(id) ?? []).every((k) => !(k in draft.kw) || !draft.kw[k] || ok(draft.kw[k])))) out.remove.push(id);
  const gone = new Set(out.remove);
  for (const [k, to] of Object.entries(draft.kw)) { const from = live.kw[k] ?? null; if (from === to) continue; if (ok(to)) out.kw[k] = to; else if (from && (gone.has(from) || ok(from))) out.kw[k] = null; }
  return out;
}
export const needsSave = (x: SaveSet) => x.pages.length > 0 || x.remove.length > 0 || Object.keys(x.kw).length > 0;
export const rowOrder = (p: MapPage, volume: number) => WORK_ORDER[p.type] * 10 + (p.action === "new" ? 0 : 1) - Math.min(0.99, volume / 1e7);

// ─── Spreadsheet ────────────────────────────────────────
export const SHEET_HEAD = ["Page name", "Page address", "Main keyword", "Keyword", "Searches a month", "Action", "Status", "Priority", "Topic"] as const;
const cell = (v: unknown) => { const t = String(v ?? ""), safe = /^[=+\-@\t]/.test(t) && !/^-?\d/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
/** One line per keyword, unassigned ones last, so a sheet can be edited and brought back. */
export function toCsv(s: MapState, env: Env, searches: (k: string) => number | null) {
  const kws = byPage(s, env.size), rows: unknown[][] = [];
  for (const p of Object.values(s.pages).sort((a, b) => rowOrder(a, 0) - rowOrder(b, 0) || (pageName(a) < pageName(b) ? -1 : 1))) {
    const base = [pageName(p, env.site.get(p.id)?.title), p.url ?? "", p.main ?? ""], end = [ACTION_LABEL[p.action], PAGE_STATUS_LABEL[p.status], p.priority ? PRIORITY_LABEL[p.priority] : "", p.pillar ?? ""], ks = kws.get(p.id) ?? [];
    for (const k of ks.length ? ks : [""]) rows.push([...base, k, k ? searches(k) ?? "" : "", ...end]);
  }
  for (const k of kws.get(null) ?? []) rows.push(["", "", "", k, searches(k) ?? "", "", "", "", ""]);
  return `﻿${[SHEET_HEAD as readonly unknown[], ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
/** Reads CSV, or cells pasted from a spreadsheet (tabs). */
export function readCells(text: string): string[][] {
  const t = text.replace(/^﻿/, ""), sep = t.split("\n")[0].includes("\t") ? "\t" : t.split("\n")[0].includes(";") && !t.split("\n")[0].includes(",") ? ";" : ",", rows: string[][] = [];
  let row: string[] = [], c = "", q = false;
  for (let i = 0; i < t.length; i++) { const x = t[i]; if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"' && !c) q = true; else if (x === sep) { row.push(c); c = ""; } else if (x === "\n" || x === "\r") { if (x === "\r" && t[i + 1] === "\n") i++; row.push(c); c = ""; rows.push(row); row = []; } else c += x; }
  if (c || row.length) { row.push(c); rows.push(row); }
  return rows.map((r) => r.map((v) => v.trim().replace(/^'(?=[=+\-@])/, ""))).filter((r) => r.some(Boolean));
}
export type ImportPlan = { edit: Edit | null; lines: string[]; problems: string[] };
/** Compares a sheet with the draft. Nothing changes until the edit it returns is applied; what isn't in the sheet stays as it is. */
export function planImport(s: MapState, text: string, env: Env, newId: () => string, website?: string | null): ImportPlan {
  const cells = readCells(text), problems: string[] = [], lines: string[] = [], edits: Edit[] = [];
  const head = (cells[0] ?? []).map((h) => h.toLowerCase()), col = (...names: string[]) => names.map((x) => head.indexOf(x)).find((i) => i >= 0) ?? -1;
  const C = { name: col("page name", "page"), url: col("page address", "url", "address"), main: col("main keyword", "primary keyword"), kw: col("keyword", "keywords"), action: col("action"), status: col("status"), priority: col("priority"), pillar: col("topic", "pillar") };
  if (C.kw < 0 || (C.name < 0 && C.url < 0)) return { edit: null, lines, problems: ["The first row must have a “Keyword” column and a “Page name” or “Page address” column. Export the sheet to get the right columns."] };
  const pages = Object.values(s.pages), byUrl = new Map(pages.filter((p) => p.url).map((p) => [pageKeyOf(p.url!), p.id])), byName = new Map<string, string>(), fresh = new Set<string>();
  for (const p of env.site.values()) if (!byUrl.has(pageKeyOf(p.url))) byUrl.set(pageKeyOf(p.url), p.id);
  for (const p of pages) { const k = pageName(p, env.site.get(p.id)?.title).toLowerCase(); if (!byName.has(k)) byName.set(k, p.id); }
  const moves = new Map<string | null, string[]>(), mains = new Map<string, string>(), sets = new Map<string, PageFields>(), seen = new Set<string>(), unknown = new Set<string>(), noPage = new Set<string>();
  cells.slice(1).forEach((r, i) => {
    const at = (c: number) => (c >= 0 ? r[c] ?? "" : ""), line = i + 2, name = at(C.name), kw = normKw(at(C.kw));
    let url: string | null = null, id: string | null = null;
    if (at(C.url)) try { url = pageAddress(at(C.url), website); } catch (e) { problems.push(`Row ${line}: ${(e as Error).message}`); return; }
    if (url) { id = byUrl.get(pageKeyOf(url)) ?? null; if (!id) { noPage.add(url); return; } }
    else if (name) { id = byName.get(name.toLowerCase()) ?? null; if (!id) { id = newId(); byName.set(name.toLowerCase(), id); fresh.add(id); edits.push({ op: "add", id, name }); lines.push(`New page “${name}”`); } }
    if (kw) {
      if (!(kw in s.kw)) unknown.add(kw);
      else if (seen.has(kw)) problems.push(`Row ${line}: “${kw}” is in the sheet twice. The first row is used.`);
      else { seen.add(kw); if (s.kw[kw] !== id) moves.set(id, [...(moves.get(id) ?? []), kw]); }
    }
    if (!id) return;
    if (at(C.main) && !mains.has(id)) mains.set(id, normKw(at(C.main)));
    if (!sets.has(id)) {
      const f: Record<string, unknown> = {}, p = s.pages[id];
      if (at(C.action)) f.action = at(C.action); if (at(C.status)) f.status = at(C.status); if (at(C.priority)) f.priority = at(C.priority); if (at(C.pillar)) f.pillar = at(C.pillar); if (url && name && p && name !== pageName(p, env.site.get(id)?.title)) f.name = name;
      try { const c = cleanFields(f as PageFields, website) as Record<string, unknown>; for (const k of Object.keys(c)) if (p ? (p as unknown as Record<string, unknown>)[k] === c[k] : k === "action" || (k === "status" && c[k] === "todo")) delete c[k]; sets.set(id, c as PageFields); } catch (e) { problems.push(`Row ${line}: ${(e as Error).message}`); }
    }
  });
  const label = (id: string | null) => (id ? (fresh.has(id) ? [...byName].find(([, v]) => v === id)?.[0] ?? "the new page" : pageName(s.pages[id] ?? { name: null, url: env.site.get(id)?.url ?? null, main: null }, env.site.get(id)?.title)) : "");
  for (const [id, ks] of moves) { edits.push({ op: "move", kws: ks, to: id }); lines.push(id ? `Move ${n(ks.length, "keyword")} to ${label(id)}: ${ks.slice(0, 3).join(", ")}${ks.length > 3 ? "…" : ""}` : `Unassign ${n(ks.length, "keyword")}: ${ks.slice(0, 3).join(", ")}${ks.length > 3 ? "…" : ""}`); }
  for (const [id, m] of mains) if (m && s.pages[id]?.main !== m) { if (!(m in s.kw)) { problems.push(`Main keyword “${m}” isn't a kept keyword, so it was left out.`); continue; } edits.push({ op: "main", page: id, kw: m }); lines.push(`${label(id)}: main keyword becomes “${m}”`); }
  for (const [id, f] of sets) if (Object.keys(f).length) { edits.push({ op: "set", pages: [id], set: f }); lines.push(`${label(id)}: change ${Object.keys(f).map((k) => FIELD_LABEL[k as keyof PageFields].toLowerCase()).join(", ")}`); }
  if (unknown.size) problems.push(`${n(unknown.size, "keyword")} left out, because ${unknown.size === 1 ? "it isn't" : "they aren't"} kept in keyword research: ${[...unknown].slice(0, 5).join(", ")}${unknown.size > 5 ? "…" : ""}`);
  if (noPage.size) problems.push(`${n(noPage.size, "page address", "page addresses")} left out, because ${noPage.size === 1 ? "it isn't" : "they aren't"} on the site or in the list: ${[...noPage].slice(0, 3).join(", ")}${noPage.size > 3 ? "…" : ""}`);
  return { edit: edits.length ? { op: "batch", edits, label: `Import a spreadsheet (${n(lines.length, "change")})` } : null, lines, problems };
}
