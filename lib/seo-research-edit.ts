/**
 * Every edit a person (or Claude, for a person) can make in keyword research, as one function: the screen applies it at
 * once, the server applies the same edit again and saves it. Each edit returns a patch, so anything can be undone.
 * Pure (no server imports) so scripts/test-seo-research-edit.mjs can import it.
 */
import { startAreas } from "./area-rules";
import { PROFILE_FIELDS, type BusinessProfile, type ProfileKey } from "./business-profile";
import { readCells } from "./seo-map-edit";
import { clientRuleFor, wordKeys } from "./seo-profile-rules";
import { EXCLUDE_REASON_LABEL, PRIORITY_LABEL, SERP_SHOWS_LABEL, SERVICE_KIND_LABEL, SOP_INTENT_LABEL, VERDICT_LABEL, isList, isRealKeyword, normKw, sopIntent, splitLines, type ExcludeReason, type Priority, type SerpShows, type SopIntent, type Verdict } from "./seo-sop-keywords";
import { NO_FACTS, TAB_LABEL, keepPriority, makeSorter, ruleSays, sortKeywords, vocabularyOf, whereOf, type Env, type Group, type Kw, type Lock, type State, type Svc } from "./seo-research-rules";

export type Fields = { verdict?: Verdict; reason?: ExcludeReason | null; intent?: SopIntent; service?: string | null; area?: string | null; priority?: Priority | null; google?: SerpShows | null };
export type Field = keyof Fields | "group";
/** The longest one entry of a service's lists may be. */
export const MAX_ENTRY = 120;
export const FIELD_LABEL: Record<Field, string> = { verdict: "Verdict", reason: "Reason", intent: "Intent", service: "Service", area: "Area", priority: "Priority", google: "Google shows", group: "Group" };
/** What happens to keywords that already have a page when they stop being kept. Never decided without asking. */
export type Pages = "update" | "leave";
export type Edit = { pages?: Pages } & (
  | { op: "set"; ids: string[]; set: Fields; /** for one keyword of a group: it keeps this verdict when the group changes */ own?: boolean; /** bulk and suggested verdicts: what someone decided meanwhile stays, checked again on the server */ undecided?: boolean }
  | { op: "reset"; ids: string[]; fields: Field[] }
  /** Move, merge and split: these keywords form or join group `to`. `with` are the ones already in it. */
  | { op: "join"; ids: string[]; to: string; with?: string[]; name?: string }
  | { op: "name"; key: string; name: string; ids: string[] }
  | { op: "main"; key: string; id: string | null; ids: string[] }
  | { op: "add"; kws: { id: string; k: string }[] }
  | { op: "remove"; ids: string[] } | { op: "restore"; ids: string[] }
  | { op: "rule"; word: string; reason: ExcludeReason; on: boolean }
  | { op: "profile"; set: Partial<Record<ProfileKey, string>> }
  | { op: "service"; id: string; set: Partial<Svc> | null }
  | { op: "batch"; edits: Edit[]; label?: string });
export type Who = { by: string; at: string };
type Section = "kw" | "groups" | "removed" | "services" | "profile" | "rules";
/** [what, which one, before, after]. For a keyword that stays, only the fields that changed. */
export type Patch = [Section, string, unknown, unknown][];
export type PageHit = { page: string; keywords: string[] };
/** Thrown when an edit takes keywords off the page map and nobody said what to do with the pages. */
export class PagesError extends Error { constructor(public hits: PageHit[]) { super("Some of these keywords are on the page map. Choose what to do with those pages first."); } }

const n = (x: number, one: string) => `${x.toLocaleString("en-IN")} ${one}${x === 1 ? "" : "s"}`;
const canon = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";
const same = (a: unknown, b: unknown) => a === b || canon(a) === canon(b);
const pick = <T extends string>(labels: Record<T, string>, v: string, what: string): T => { if (!Object.hasOwn(labels, v)) throw new Error(`“${v}” isn't a ${what}.`); return v as T; };
const lock = (k: Kw, w: Who, add: Lock[], drop: Lock[] = []): Kw => ({ ...k, l: [...new Set([...k.l.filter((x) => !drop.includes(x)), ...add])], by: w.by, at: w.at });
export const autoIntent = (id: string, k: string, env: Env): SopIntent => { const a = env.facts[id]?.ai; return (a?.sure !== undefined && a.intent) || sopIntent(k, env.brand); };
export const emptyKw = (k: string, env: Env): Kw => ({ k, v: "pending", r: null, p: null, i: sopIntent(k, env.brand), s: null, a: null, g: null, x: null, l: [], by: null, at: null, ok: false, pg: null, ro: null });

const setKw = (k: Kw, f: Fields, w: Who, services: State["services"], own?: boolean): Kw => {
  let out = k;
  if (f.verdict !== undefined) {
    const v = pick(VERDICT_LABEL, f.verdict, "verdict");
    if (v === "pending") out = { ...lock(out, w, [], ["verdict", "reason", "own", "page"]), v, r: null };
    else out = { ...lock(out, w, ["verdict", ...(own ? ["own" as const] : [])], v === "keep" ? ["page"] : []), v, r: v === "exclude" ? pick(EXCLUDE_REASON_LABEL, f.reason ?? (k.v === "exclude" ? k.r : null) ?? "other", "reason") : null, p: v === "exclude" ? null : v === "keep" ? f.priority ?? out.p ?? keepPriority(out.i) : out.p };
  } else if (f.reason !== undefined && out.v === "exclude") out = { ...lock(out, w, ["reason"]), r: pick(EXCLUDE_REASON_LABEL, f.reason ?? "other", "reason") };
  if (f.intent !== undefined && f.intent !== out.i) out = { ...lock(out, w, ["intent"]), i: pick(SOP_INTENT_LABEL, f.intent, "intent") };
  else if (f.intent !== undefined && !out.l.includes("intent")) out = lock(out, w, ["intent"]);
  if (f.service !== undefined) { if (f.service && !services[f.service]) throw new Error("That service isn't on the list any more."); out = { ...lock(out, w, ["service"]), s: f.service }; }
  if (f.area !== undefined) out = { ...lock(out, w, ["area"]), a: normKw(f.area ?? "").slice(0, 60) };
  if (f.priority !== undefined && f.verdict === undefined && out.v !== "exclude") out = { ...lock(out, w, ["priority"]), p: f.priority && pick(PRIORITY_LABEL, f.priority, "priority") };
  if (f.google !== undefined) out = { ...lock(out, w, f.google ? ["google"] : [], f.google ? [] : ["google"]), x: f.google && pick(SERP_SHOWS_LABEL, f.google, "Google result") };
  return out;
};
const resetKw = (id: string, k: Kw, fields: Field[], w: Who, env: Env): Kw => {
  let out: Kw = { ...k, l: k.l.filter((l) => !fields.includes(l as Field) && !(l === "own" && fields.includes("verdict"))), at: w.at };
  for (const f of fields) {
    if (f === "verdict") out = { ...out, v: "pending", r: null, p: out.l.includes("priority") ? out.p : null, l: out.l.filter((l) => l !== "reason" && l !== "page") };
    if (f === "reason" && out.v === "exclude") out.r = "other";
    if (f === "intent") out.i = autoIntent(id, k.k, env);
    if (f === "service") out.s = null;
    if (f === "area") out.a = null;
    if (f === "priority") out.p = out.v === "keep" ? keepPriority(out.i) : null;
    if (f === "google") out.x = null;
    if (f === "group") out.g = null;
  }
  if (!out.l.length) out.by = null;
  return out;
};

type Draft = { s: State; own: Set<keyof State> };
/** Copies a part of the state before its first change, so the state the screen holds is never touched. */
const part = <K extends keyof State>(d: Draft, k: K): State[K] => { if (!d.own.has(k)) { const v = d.s[k]; d.s[k] = (Array.isArray(v) ? [...v] : { ...v }) as State[K]; d.own.add(k); } return d.s[k]; };

function run(d: Draft, e: Edit, w: Who, env: Env): string {
  const s = d.s, live = (ids: string[]) => [...new Set(ids)].filter((id) => s.kws[id]), what = (ids: string[]) => (ids.length === 1 && s.kws[ids[0]] ? `“${s.kws[ids[0]].k}”` : n(ids.length, "keyword"));
  switch (e.op) {
    case "set": {
      const asked = live(e.ids), all = e.undecided ? asked.filter((id) => s.kws[id].v === "pending") : asked, stay = asked.length - all.length, skip = e.set.verdict !== undefined && !e.own && all.length > 1 ? all.filter((id) => s.kws[id].l.includes("own") && s.kws[id].v !== e.set.verdict) : [], ids = all.filter((id) => !skip.includes(id)), kws = part(d, "kws"), was = what(ids);
      for (const id of ids) kws[id] = setKw(kws[id], e.set, w, s.services, e.own);
      const [f, v] = Object.entries(e.set)[0] ?? [];
      const label = e.set.verdict !== undefined ? `${VERDICT_LABEL[e.set.verdict]} ${was}${e.set.verdict === "exclude" && e.set.reason ? ` (${EXCLUDE_REASON_LABEL[e.set.reason].toLowerCase()})` : ""}` : `${FIELD_LABEL[f as Field] ?? "Change"} of ${was}: ${f === "service" ? (v ? s.services[v as string]?.name : "none") : f === "reason" ? EXCLUDE_REASON_LABEL[v as ExcludeReason] : f === "google" ? (v ? SERP_SHOWS_LABEL[v as SerpShows] : "not checked") : f === "priority" ? (v ? PRIORITY_LABEL[v as Priority] : "none") : f === "intent" ? SOP_INTENT_LABEL[v as SopIntent] : v || "none"}`;
      return skip.length ? `${label}. ${n(skip.length, "keyword")} with a verdict of ${skip.length === 1 ? "its" : "their"} own stayed` : stay ? `${label}. ${n(stay, "keyword")} decided already stayed` : label;
    }
    case "reset": { const ids = live(e.ids), kws = part(d, "kws"), was = what(ids); for (const id of ids) kws[id] = resetKw(id, kws[id], e.fields, w, env); return `Reset ${e.fields.map((f) => FIELD_LABEL[f].toLowerCase()).join(", ")} of ${was}`; }
    case "join": {
      const ids = live(e.ids), kws = part(d, "kws"); if (!ids.length) return "Nothing to move";
      for (const id of [...ids, ...live(e.with ?? [])]) kws[id] = { ...(ids.includes(id) ? lock(kws[id], w, ["group"]) : kws[id]), g: e.to };
      if (e.name) part(d, "groups")[e.to] = { ...s.groups[e.to], name: e.name.trim().slice(0, 120) };
      return `Move ${what(ids)} to ${e.name ? `“${e.name.trim()}”` : `“${s.groups[e.to]?.name ?? s.kws[(e.with ?? [])[0]]?.k ?? "a new group"}”`}`;
    }
    // A named group is pinned, so a later pull or a new synonym can't take it apart.
    case "name": { const name = e.name.trim().slice(0, 120), kws = part(d, "kws"), g = part(d, "groups"); for (const id of live(e.ids)) if (kws[id].g !== e.key) kws[id] = { ...kws[id], g: e.key }; const { name: old, ...rest } = g[e.key] ?? {}; g[e.key] = name ? { ...rest, name } : rest; return name ? `Rename a group to “${name}”` : `Take back the name “${old ?? ""}”`; }
    case "main": { if (e.id && !s.kws[e.id]) throw new Error("That keyword isn't on the list any more."); const kws = part(d, "kws"), g = part(d, "groups"); if (e.id) for (const id of live([...e.ids, e.id])) if (kws[id].g !== e.key) kws[id] = { ...kws[id], g: e.key }; const { main: _, ...rest } = g[e.key] ?? {}; void _; g[e.key] = e.id ? { ...rest, main: e.id } : rest; return e.id ? `Main keyword: “${s.kws[e.id].k}”` : "Main keyword: the most searched one"; }
    case "add": {
      const have = new Set(Object.values(s.kws).map((k) => k.k)), gone = new Map(Object.entries(s.removed).map(([id, k]) => [k.k, id])), kws = part(d, "kws"); let added = 0, back = 0;
      for (const { id, k: raw } of e.kws) {
        const k = normKw(raw), old = gone.get(k);
        if (!k || have.has(k) || k.length > 80 || k.split(" ").length > 10 || isList(raw) || !isRealKeyword(k)) continue;
        have.add(k);
        if (old) { kws[old] = s.removed[old]; delete part(d, "removed")[old]; back++; } else { kws[id] = emptyKw(k, env); added++; }
      }
      if (!added && !back) throw new Error("Nothing new here: they are on the list already, or aren't searches. Type one keyword per line.");
      return `Add ${n(added + back, "keyword")}`;
    }
    case "remove": { const ids = live(e.ids), label = `Remove ${what(ids)}`, kws = part(d, "kws"), gone = part(d, "removed"); for (const id of ids) { gone[id] = { ...kws[id], by: w.by, at: w.at }; delete kws[id]; } return label; }
    case "restore": { const have = new Set(Object.values(s.kws).map((k) => k.k)), ids = [...new Set(e.ids)].filter((id) => s.removed[id] && !have.has(s.removed[id].k)), kws = part(d, "kws"), gone = part(d, "removed"); for (const id of ids) { kws[id] = gone[id]; delete gone[id]; } return `Put back ${what(ids)}`; }
    case "rule": {
      const word = normKw(e.word).slice(0, 60), words = wordKeys(word), rules = part(d, "rules"), at = rules.findIndex((r) => wordKeys(r.word).join(" ") === words.join(" "));
      if (!words.length) throw new Error("Type the word to exclude.");
      if (!e.on) { if (at >= 0) rules.splice(at, 1); return `Stop always excluding “${word}”`; }
      const own = Object.values(s.services).find((x) => { const o = wordKeys(x.name); return words.every((y) => o.includes(y)); });
      if (own) throw new Error(`“${word}” is part of your service “${own.name}”. This rule would exclude your own keywords.`);
      const rule = { word, reason: pick(EXCLUDE_REASON_LABEL, e.reason, "reason"), by: w.by, at: w.at };
      if (at >= 0) rules[at] = rule; else rules.push(rule);
      return `Always exclude “${word}”`;
    }
    case "profile": { const p = part(d, "profile") as Record<string, string | undefined>, keys = (Object.keys(e.set) as ProfileKey[]).filter((k) => PROFILE_FIELDS.some((f) => f.key === k)); for (const k of keys) { const v = (e.set[k] ?? "").replace(/\r\n/g, "\n").trim().slice(0, 6000); if (v) p[k] = v; else delete p[k]; } return `Change ${keys.map((k) => PROFILE_FIELDS.find((f) => f.key === k)!.label.toLowerCase()).join(", ")}`; }
    case "service": {
      const all = part(d, "services"), old = all[e.id];
      if (!e.set) { if (!old) return "Nothing to remove"; delete all[e.id]; for (const [id, k] of Object.entries(s.kws)) if (k.s === e.id) part(d, "kws")[id] = { ...k, s: null }; return `Remove the service “${old.name}”`; }
      const name = (e.set.name ?? old?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120), list = (v: string[] | undefined, was: string[] | undefined, max: number, box: string, one: string, fits = MAX_ENTRY) => {
        if (!v) return was ?? [];
        const all = [...new Set(v.map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))], long = all.find((x) => x.length > fits);
        if (long) throw new Error(`“${box}” needs a list: one ${one} per line. This is too long for one ${one}: “${long.slice(0, 60)}…”`);
        if (all.length > max) throw new Error(`“${box}” takes up to ${max} entries. This has ${all.length}.`);
        return all;
      };
      if (!name || isList(name)) throw new Error("Give the service one short name buyers would type, without commas.");
      if (Object.entries(all).some(([id, x]) => id !== e.id && normKw(x.name) === normKw(name))) throw new Error(`“${name}” is on the list already.`);
      all[e.id] = { name, kind: pick(SERVICE_KIND_LABEL, e.set.kind ?? old?.kind ?? "auto", "service type"), segments: list(e.set.segments, old?.segments, 20, "Who buys it", "type of buyer"), problems: list(e.set.problems, old?.problems, 20, "Problems it solves", "problem", 160), alternatives: list(e.set.alternatives, old?.alternatives, 10, "What buyers compare it with", "thing"), areas: list(e.set.areas, old?.areas, 100, "Areas served", "place"), pillarUrl: e.set.pillarUrl !== undefined ? e.set.pillarUrl : old?.pillarUrl ?? null, sort: old?.sort ?? Math.max(-1, ...Object.values(all).map((x) => x.sort)) + 1 };
      return old ? `Change the service “${name}”` : `Add the service “${name}”`;
    }
    case "batch": { const labels = e.edits.map((x) => run(d, x, w, env)); return e.label ?? (labels.length === 1 ? labels[0] : `${labels[0] ?? "Nothing"}${labels.length > 1 ? ` and ${labels.length - 1} more` : ""}`); }
  }
}
const pagesOf = (e: Edit): Pages | undefined => e.pages ?? (e.op === "batch" ? e.edits.map(pagesOf).find(Boolean) : undefined);

/** Applies an edit. The state given stays as it was. */
export function applyEdit(state: State, e: Edit, env: Env, w: Who): { state: State; patch: Patch; label: string } {
  const d: Draft = { s: { ...state }, own: new Set() }, label = run(d, e, w, env), after = d.s, pages = pagesOf(e), hits = new Map<string, string[]>();
  if (d.own.has("kws")) for (const [id, was] of Object.entries(state.kws)) {
    const now = after.kws[id];
    if (!was.pg || now === was || (now && (now.v === "keep" || was.v !== "keep"))) continue;
    hits.set(was.pg, [...(hits.get(was.pg) ?? []), was.k]);
    if (pages === "leave" && now) after.kws[id] = { ...now, l: [...new Set<Lock>([...now.l, "page"])] };
    else if (pages && now) after.kws[id] = { ...now, pg: null, ro: null };
    else if (pages && after.removed[id]) after.removed[id] = { ...after.removed[id], pg: null, ro: null };
  }
  if (hits.size && !pages) throw new PagesError([...hits].map(([page, keywords]) => ({ page, keywords })));
  return { state: after, patch: diffStates(state, after), label: label[0].toUpperCase() + label.slice(1) };
}
export function diffStates(a: State, b: State): Patch {
  const out: Patch = [];
  if (a.kws !== b.kws) {
    for (const [id, x] of Object.entries(a.kws)) {
      const y = b.kws[id]; if (x === y) continue;
      if (!y) { out.push(["kw", id, x, null]); continue; }
      const from: Record<string, unknown> = {}, to: Record<string, unknown> = {}; for (const f of Object.keys(y) as (keyof Kw)[]) if (!same(x[f], y[f])) { from[f] = x[f]; to[f] = y[f]; }
      // “Who and when” alone is not a change.
      if (Object.keys(to).some((f) => f !== "at" && f !== "by")) out.push(["kw", id, from, to]);
    }
    for (const id of Object.keys(b.kws)) if (!a.kws[id]) out.push(["kw", id, null, b.kws[id]]);
  }
  for (const sec of ["groups", "removed", "services", "profile"] as const) if (a[sec] !== b[sec]) { const x = a[sec] as Record<string, unknown>, y = b[sec] as Record<string, unknown>; for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(x[k], y[k])) out.push([sec, k, x[k] ?? null, y[k] ?? null]); }
  if (!same(a.rules, b.rules)) out.push(["rules", "", a.rules, b.rules]);
  return out;
}
/** Plays a patch forwards or backwards. Keywords that are gone since are skipped. */
export function playPatch(s: State, patch: Patch, back = false): State {
  const d: Draft = { s: { ...s }, own: new Set() };
  for (const [sec, id, a, b] of patch) {
    const from = back ? b : a, to = back ? a : b;
    if (sec === "rules") { d.s.rules = to as State["rules"]; continue; }
    if (sec === "kw") { const cur = d.s.kws[id]; if (to === null) delete part(d, "kws")[id]; else if (from === null) part(d, "kws")[id] = to as Kw; else if (cur) part(d, "kws")[id] = { ...cur, ...(to as Partial<Kw>) }; continue; }
    const m = part(d, sec) as Record<string, unknown>; if (to === null) delete m[id]; else m[id] = to;
  }
  return d.s;
}

// ─── Preview ────────────────────────────────────────────
export type Effect = { id: string; keyword: string; from: string; to: string };
export type Preview = { changed: Effect[]; /** Decided by a person, so it stays; the rule would say something else. */ stays: { keyword: string; verdict: string; why: string }[] };
const standing = (k: Kw, g: Group) => (k.v !== "pending" ? VERDICT_LABEL[k.v] : `${TAB_LABEL[g.tab]}${g.tab === "exclude" && g.sug.r ? `: ${EXCLUDE_REASON_LABEL[g.sug.r].toLowerCase()}` : ""}`);
/** Which keywords an edit of the services, the profile or a rule moves, before it is applied. */
export function previewEdit(state: State, e: Edit, env: Env): Preview {
  const after = applyEdit(state, { ...e, pages: e.pages ?? "leave" }, env, { by: "", at: "" }).state, view = (s: State) => { const sorter = makeSorter(s, env, vocabularyOf(s)), m = new Map<string, Group>(); for (const g of sortKeywords(s, sorter, env)) for (const id of g.ids) m.set(id, g); return { sorter, m }; }, a = view(state), b = view(after), out: Preview = { changed: [], stays: [] };
  for (const [id, k] of Object.entries(after.kws)) {
    const was = state.kws[id], from = was ? standing(was, a.m.get(id)!) : "Not on the list", to = standing(k, b.m.get(id)!), svc = (x: typeof a, s: State) => { const w = whereOf(s.kws[id], env.facts[id] ?? NO_FACTS, x.sorter).service; return w ? s.services[w]?.name ?? "" : "no service"; };
    if (from !== to) out.changed.push({ id, keyword: k.k, from, to });
    else if (was && state.services !== after.services && svc(a, state) !== svc(b, after)) out.changed.push({ id, keyword: k.k, from: svc(a, state), to: svc(b, after) });
    const now = ruleSays(k, b.sorter); if (now && was && !ruleSays(was, a.sorter)) out.stays.push({ keyword: k.k, verdict: VERDICT_LABEL[k.v], why: now.why });
  }
  for (const [id, k] of Object.entries(state.kws)) if (!after.kws[id]) out.changed.push({ id, keyword: k.k, from: standing(k, a.m.get(id)!), to: "Removed" });
  const size = (id: string) => env.facts[id]?.n ?? 0; out.changed.sort((x, y) => size(y.id) - size(x.id)); return out;
}
/** Undecided keywords a new “always exclude” word would catch. */
export const caughtBy = (s: State, word: string) => { const f = clientRuleFor([{ word, reason: "not_sold", by: "", at: "" }]); return Object.entries(s.kws).filter(([, k]) => f(k.k)); };

// ─── Group edits ────────────────────────────────────────
/** Accepts what the Hub suggests for these groups, as one edit. Undecided keywords only. */
/**
 * One verdict for many keywords. Undecided ones change; what a person decided stays. Only when nothing in the
 * selection is undecided is it a deliberate change of decisions already made. Used by the screen and the connector.
 */
export function bulkSet(s: State, ids: string[], set: Fields): { edit: Edit; ids: string[]; stay: string[] } {
  const open = ids.filter((id) => s.kws[id]?.v === "pending"), free = ids.filter((id) => !s.kws[id]?.l.includes("own")), to = open.length ? open : free.length ? free : ids;
  return { edit: { op: "set", ids: to, set, ...(open.length ? { undecided: true } : {}) }, ids: to, stay: ids.filter((id) => !to.includes(id)) };
}
/** Excludes groups in one edit, each for its own reason. The same rules for what stays as bulkSet. */
export function excludeEdit(s: State, groups: { ids: string[]; reason: ExcludeReason }[]): { edit: Edit; ids: string[]; reasons: ExcludeReason[] } {
  const { edit, ids } = bulkSet(s, groups.flatMap((g) => g.ids), { verdict: "exclude" }), take = new Set(ids), by = new Map<ExcludeReason, string[]>();
  for (const g of groups) { const own = g.ids.filter((id) => take.has(id)), l = by.get(g.reason); if (!own.length) continue; if (l) l.push(...own); else by.set(g.reason, own); }
  const edits = [...by].map(([reason, ids]): Edit => ({ ...edit, op: "set", ids, set: { verdict: "exclude", reason } }));
  return { edit: edits.length === 1 ? edits[0] : { op: "batch", edits, label: `Exclude ${n(groups.length, "group")}` }, ids, reasons: [...by.keys()] };
}
/** What a bulk button really does: “145 undecided keywords, 20 kept stay”. */
export function bulkSays(s: State, ids: string[]): string {
  const open = ids.filter((id) => s.kws[id].v === "pending").length, stay = ids.filter((id) => s.kws[id].v !== "pending"), kept = stay.every((id) => s.kws[id].v === "keep");
  return `${n(open, "undecided keyword")}${stay.length ? `, ${stay.length} ${kept ? "kept" : "decided"} ${stay.length === 1 ? "stays" : "stay"}` : ""}`;
}
export function acceptEdit(s: State, groups: Group[]): Edit | null {
  const by = new Map<string, { set: Fields; ids: string[] }>(); let count = 0;
  for (const g of groups) { if (!g.open || (g.sug.v !== "keep" && g.sug.v !== "exclude" && g.sug.v !== "hold")) continue; const set: Fields = { verdict: g.sug.v, ...(g.sug.v === "exclude" ? { reason: g.sug.r ?? "other" } : g.sug.p ? { priority: g.sug.p } : {}) }, k = canon(set), x = by.get(k) ?? { set, ids: [] }; x.ids.push(...g.ids.filter((id) => s.kws[id].v === "pending")); by.set(k, x); count++; }
  if (!count) return null;
  const edits: Edit[] = [...by.values()].map((x) => ({ op: "set", ids: x.ids, set: x.set, undecided: true })), v = new Set(groups.map((g) => g.sug.v));
  return { op: "batch", edits, label: `${v.size === 1 ? VERDICT_LABEL[[...v][0]] : "Accept"} ${n(count, "group")}` };
}

// ─── Spreadsheet ────────────────────────────────────────
export const SHEET_HEAD = ["Keyword", "Group", "Main keyword", "Verdict", "Reason", "Intent", "Service", "Area", "Priority", "Google shows", "Searches a month", "Impressions", "Suggestion", "Why"] as const;
const cell = (v: unknown) => { const t = String(v ?? ""), safe = /^[=+\-@\t]/.test(t) && !/^-?\d/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export function toCsv(s: State, groups: Group[], env: Env, sorter: ReturnType<typeof makeSorter>) {
  const rows = groups.flatMap((g) => g.ids.map((id) => { const k = s.kws[id], f = env.facts[id] ?? NO_FACTS, w = whereOf(k, f, sorter); return [k.k, g.name, g.main === id ? "yes" : "", VERDICT_LABEL[k.v], k.r ? EXCLUDE_REASON_LABEL[k.r] : "", SOP_INTENT_LABEL[k.i], w.service ? s.services[w.service].name : "", w.area ?? "", k.p ? PRIORITY_LABEL[k.p] : "", k.x ? SERP_SHOWS_LABEL[k.x] : "", f.n ?? (g.tab === "nodata" ? "No search data" : ""), f.im, k.v === "pending" ? VERDICT_LABEL[g.sug.v] : "", k.v === "pending" ? g.sug.why : ""]; }));
  return `﻿${[SHEET_HEAD as readonly unknown[], ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
export type ImportPlan = { edit: Edit | null; lines: string[]; problems: string[] };
/** Compares a sheet with the list. Rows and columns that aren't in the sheet stay as they are. */
export function planImport(s: State, text: string, env: Env, newId: () => string): ImportPlan {
  const cells = readCells(text), problems: string[] = [], lines: string[] = [], edits: Edit[] = [], head = (cells[0] ?? []).map((h) => h.toLowerCase()), col = (x: string) => head.indexOf(x), at = { k: col("keyword"), g: col("group"), m: col("main keyword"), v: col("verdict"), r: col("reason"), i: col("intent"), s: col("service"), a: col("area"), p: col("priority"), x: col("google shows") };
  if (at.k < 0) return { edit: null, lines, problems: ["The first row needs a “Keyword” column. Export the sheet to get the right columns."] };
  const sorter = makeSorter(s, env, vocabularyOf(s)), groups = sortKeywords(s, sorter, env), groupOf = new Map(groups.flatMap((g) => g.ids.map((id) => [id, g] as const))), byName = new Map<string, Group>(), idOf = new Map(Object.entries(s.kws).map(([id, k]) => [k.k, id])), seen = new Set<string>();
  for (const g of groups) if (!byName.has(g.name.toLowerCase())) byName.set(g.name.toLowerCase(), g);
  const find = <T extends string>(labels: Record<T, string>, v: string): T | undefined => (Object.keys(labels) as T[]).find((x) => x.toLowerCase() === v.toLowerCase() || labels[x].toLowerCase() === v.toLowerCase()), svcId = new Map(svcNames(s)), sets = new Map<string, { set: Fields; ids: string[]; text: string }>(), moves = new Map<string, string[]>(), fresh: { id: string; k: string }[] = [];
  const put = (id: string, set: Fields, label: string) => { const key = canon(set), x = sets.get(key) ?? { set, ids: [], text: label }; x.ids.push(id); sets.set(key, x); };
  cells.slice(1).forEach((r, i) => {
    const get = (c: number) => (c >= 0 ? r[c] ?? "" : ""), row = i + 2, k = normKw(get(at.k)); if (!k) return;
    if (seen.has(k)) { problems.push(`Row ${row}: “${k}” is in the sheet twice. The first row is used.`); return; } seen.add(k);
    let id = idOf.get(k); const now = id ? s.kws[id] : null;
    if (!id) { if (isList(get(at.k)) || !isRealKeyword(k) || k.length > 80) { problems.push(`Row ${row}: “${get(at.k).slice(0, 60)}” isn't one keyword.`); return; } id = Object.entries(s.removed).find(([, x]) => x.k === k)?.[0] ?? newId(); fresh.push({ id, k }); }
    const bad = (what: string, v: string) => problems.push(`Row ${row}: “${v}” isn't a ${what}, so it was left out.`), w = now ? whereOf(now, env.facts[id] ?? NO_FACTS, sorter) : { service: null, area: null };
    const v = get(at.v) ? find(VERDICT_LABEL, get(at.v)) : undefined, reason = get(at.r) ? find(EXCLUDE_REASON_LABEL, get(at.r)) : undefined; if (get(at.v) && !v) bad("verdict", get(at.v)); if (get(at.r) && !reason) bad("reason", get(at.r));
    if (v && v !== (now?.v ?? "pending")) put(id, v === "exclude" ? { verdict: v, reason: reason ?? "other" } : { verdict: v }, `${VERDICT_LABEL[v]}${v === "exclude" ? ` (${EXCLUDE_REASON_LABEL[reason ?? "other"].toLowerCase()})` : ""}`);
    else if (now?.v === "exclude" && reason && reason !== now.r) put(id, { reason }, `Reason: ${EXCLUDE_REASON_LABEL[reason]}`);
    if (get(at.i)) { const x = find(SOP_INTENT_LABEL, get(at.i)); if (!x) bad("intent", get(at.i)); else if (x !== (now?.i ?? null)) put(id, { intent: x }, `Intent: ${SOP_INTENT_LABEL[x]}`); }
    if (get(at.s)) { const x = svcId.get(get(at.s).toLowerCase()); if (!x) bad("service on the list", get(at.s)); else if (x !== w.service) put(id, { service: x }, `Service: ${s.services[x].name}`); }
    if (at.a >= 0 && normKw(get(at.a)) !== normKw(w.area ?? "") && (now || get(at.a))) put(id, { area: normKw(get(at.a)) }, `Area: ${get(at.a) || "none"}`);
    if (get(at.p) && v !== "exclude") { const x = find(PRIORITY_LABEL, get(at.p)); if (!x) bad("priority", get(at.p)); else if (x !== now?.p) put(id, { priority: x }, `Priority: ${PRIORITY_LABEL[x]}`); }
    if (get(at.x)) { const x = find(SERP_SHOWS_LABEL, get(at.x)); if (!x) bad("Google result", get(at.x)); else if (x !== now?.x) put(id, { google: x }, `Google shows: ${SERP_SHOWS_LABEL[x]}`); }
    const g = get(at.g); if (g && g.toLowerCase() !== (now ? groupOf.get(id)!.name.toLowerCase() : k)) moves.set(g, [...(moves.get(g) ?? []), id]);
    if (now && /^(yes|y|x|1)$/i.test(get(at.m)) && groupOf.get(id)!.main !== id && g.toLowerCase() === groupOf.get(id)!.name.toLowerCase()) { const x = groupOf.get(id)!; edits.push({ op: "main", key: x.key, id, ids: x.ids }); lines.push(`Main keyword of “${x.name}” becomes “${k}”`); }
  });
  if (fresh.length) { edits.unshift({ op: "add", kws: fresh }); lines.push(`Add ${n(fresh.length, "keyword")}: ${fresh.slice(0, 3).map((f) => f.k).join(", ")}${fresh.length > 3 ? "…" : ""}`); }
  const word = (id: string) => s.kws[id]?.k ?? fresh.find((f) => f.id === id)?.k ?? "";
  for (const x of sets.values()) { edits.push({ op: "set", ids: x.ids, set: x.set, own: x.set.verdict !== undefined || undefined }); lines.push(`${x.text}: ${x.ids.length === 1 ? word(x.ids[0]) : `${n(x.ids.length, "keyword")} (${x.ids.slice(0, 3).map(word).join(", ")}${x.ids.length > 3 ? "…" : ""})`}`); }
  for (const [name, ids] of moves) {
    const to = byName.get(name.toLowerCase()), from = groupOf.get(ids[0]);
    if (!to && from && from.ids.length === ids.length && ids.every((id) => groupOf.get(id) === from)) { edits.push({ op: "name", key: from.key, name, ids }); lines.push(`Rename “${from.name}” to “${name}”`); }
    else { edits.push({ op: "join", ids, to: to?.key ?? `m:${newId()}`, with: to?.ids, name: to ? undefined : name }); lines.push(`Move ${n(ids.length, "keyword")} to “${name}”${to ? "" : " (new group)"}`); }
  }
  return { edit: edits.length ? { op: "batch", edits, label: `Import a spreadsheet (${n(lines.length, "change")})` } : null, lines, problems };
}
const svcNames = (s: State): [string, string][] => Object.entries(s.services).map(([id, x]) => [x.name.toLowerCase(), id]);
export type { BusinessProfile };
/** Services from the profile's “What you sell” lines that aren't on the list yet. Lines that name several things are left for a person. */
export function servicesFrom(s: State, newId: () => string): Edit | null {
  const have = new Set(Object.values(s.services).map((x) => normKw(x.name))), lines = splitLines(s.profile.offerings, 12).filter((l) => !isList(l) && isRealKeyword(l) && l.split(" ").length <= 8 && !have.has(normKw(l))), segments = splitLines(s.profile.audience, 8).filter((x) => !isList(x) && x.split(" ").length <= 5), areas = startAreas(s.profile.markets);
  return lines.length ? { op: "batch", edits: lines.map((name) => ({ op: "service", id: newId(), set: { name, segments, areas } })), label: `Add ${n(lines.length, "service")} from the profile` } : null;
}
