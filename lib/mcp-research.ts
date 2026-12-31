import "server-only";
/** Keyword research for the Claude connector: the same list, edits, locks, history and undo as the screen. */
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { pageName } from "./seo-map-edit";
import { liveTitles } from "./seo-safe";
import { pageKeyOf } from "./seo-safe-rules";
import { db, seoKeywords, seoPages, type Client } from "./db";
import { resolveClient, ToolError } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import type { ProfileKey } from "./business-profile";
import { approveResearch, editResearch, lookUp, readResearch, researchHistory, type Command } from "./seo-research";
import { aiRunning, runResearchAi, testResearchAi, type AiRun } from "./seo-research-ai";
import { PagesError, acceptEdit, bulkSays, bulkSet, planImport, previewEdit, toCsv, type Edit, type Field, type Fields, type Pages } from "./seo-research-edit";
import { NEED_LABEL, TAB_LABEL, isLeft, needOf, statusCounts, summarise, type Group, type Lock, type Need, type State, type Svc } from "./seo-research-rules";
import { EXCLUDE_REASON_LABEL, PRIORITY_LABEL, SERP_SHOWS_LABEL, SOP_INTENT_LABEL, VERDICT_LABEL, googleSearchUrl, normKw, type ExcludeReason, type Priority, type SerpShows, type SopIntent, type Verdict } from "./seo-sop-keywords";

type Read = Awaited<ReturnType<typeof readResearch>>;
const said = (e: unknown): never => { throw e instanceof ToolError ? e : new ToolError(e instanceof Error ? e.message : "Something went wrong."); };
const serviceId = (s: State, name: string) => { const hit = Object.entries(s.services).filter(([id, x]) => id === name || normKw(x.name) === normKw(name)); if (hit.length !== 1) throw new ToolError(`No service “${name}”. There are: ${Object.values(s.services).map((x) => x.name).join(", ") || "none"}.`); return hit[0][0]; };

const groupOut = (d: Read, g: Group) => {
  const k = d.state.kws[g.main];
  return { group: g.name, key: g.key, mainKeyword: k.k, variants: g.ids.filter((id) => id !== g.main).map((id) => d.state.kws[id].k).slice(0, 60), searches: g.hasNumbers ? g.searches : "No search data", list: TAB_LABEL[g.tab], ...(g.tab === "needs" ? { needsYouBecause: NEED_LABEL[needOf(g, d.state, d.sorter)] } : {}), verdict: g.verdict === "mixed" ? "Different verdicts" : VERDICT_LABEL[g.verdict], ...(k.r ? { reason: EXCLUDE_REASON_LABEL[k.r] } : {}), ...(g.open ? { suggestion: `${VERDICT_LABEL[g.sug.v]}: ${g.sug.why}` } : {}), intent: g.intent, service: g.service ? d.state.services[g.service].name : null, area: g.area, priority: k.p, googleShows: k.x, ...(g.google ? { checkOnGoogle: googleSearchUrl(k.k) } : {}), ...(g.by ? { editedByPerson: g.by } : {}) };
};
export type ListName = "needs" | "keep" | "exclude" | "nodata" | "done" | "google";
export async function researchTool(c: Client, a: { list?: ListName; /** Only groups in “Needs you” with this reason. */ because?: Need; contains?: string; limit?: number; offset?: number; history?: boolean; spreadsheet?: boolean }) {
  const d = await readResearch(c.id), sum = summarise(d.state, d.groups, d.sorter, d.env), text = normKw(a.contains ?? ""), limit = a.limit ?? 50, offset = a.offset ?? 0, ai = d.res?.ai as AiRun | null;
  const needs = d.groups.filter((g) => g.tab === "needs").map((g) => [g.key, needOf(g, d.state, d.sorter)] as const), because = new Map(needs);
  const rows = d.groups.filter((g) => (!a.because || because.get(g.key) === a.because) && (!a.list || (a.list === "google" ? g.google : g.tab === a.list)) && (!text || g.ids.some((id) => d.state.kws[id].k.includes(text))));
  return { client: c.name, left: sum.left, counts: { needsYou: needs.length, needsYouBecause: Object.fromEntries((Object.keys(NEED_LABEL) as Need[]).map((k) => [NEED_LABEL[k], needs.filter(([, n]) => n === k).length])), clearKeep: d.groups.filter((g) => g.tab === "keep").length, clearExclude: d.groups.filter((g) => g.tab === "exclude").length, noSearchData: d.groups.filter((g) => g.tab === "nodata").length, decided: d.groups.filter((g) => !g.open).length, checkOnGoogle: d.groups.filter((g) => g.google).length }, keywords: statusCounts(sum), gaps: sum.gaps.map((g) => `${g.service}${g.area ? ` in ${g.area}` : ""}`).slice(0, 60),
    alwaysExcluded: d.state.rules.map((r) => ({ word: r.word, reason: EXCLUDE_REASON_LABEL[r.reason], by: r.by })), setupConfirmed: d.res?.confirmed ?? null, approved: d.res?.approved ?? null, ai: ai ? { running: aiRunning(ai), read: ai.done, of: ai.total, sure: ai.sure, notSure: ai.unsure, costUsd: ai.cost, ...(ai.error ? { problem: ai.error } : {}) } : null,
    ...(a.spreadsheet ? { spreadsheet: toCsv(d.state, rows, d.env, d.sorter).slice(1) } : { groups: rows.slice(offset, offset + limit).map((g) => groupOut(d, g)) }), paging: { total: rows.length, nextOffset: !a.spreadsheet && offset + limit < rows.length ? offset + limit : null }, ...(a.history ? { history: (await researchHistory(c.id)).slice(0, 60) } : {}),
    note: "Suggestions only, until someone decides. Edit with seo_research_edit. Never state a search number that isn't here." };
}

export type FieldsIn = { verdict?: string; reason?: string | null; intent?: string; service?: string | null; area?: string | null; priority?: string | null; google_shows?: string | null };
const oneOf = <T extends string>(l: Record<T, string>, v: string, what: string): T => { if (!Object.hasOwn(l, v)) throw new ToolError(`“${v}” isn't a ${what}. Use one of: ${Object.keys(l).join(", ")}.`); return v as T; };
function fieldsOf(s: State, f: FieldsIn): Fields {
  if (f.verdict === "exclude" && !f.reason) throw new ToolError(`An excluded keyword needs a reason (${Object.keys(EXCLUDE_REASON_LABEL).join(", ")}).`);
  return { ...(f.verdict !== undefined ? { verdict: oneOf<Verdict>(VERDICT_LABEL, f.verdict, "verdict") } : {}), ...(f.reason != null ? { reason: oneOf<ExcludeReason>(EXCLUDE_REASON_LABEL, f.reason, "reason") } : {}), ...(f.intent !== undefined ? { intent: oneOf<SopIntent>(SOP_INTENT_LABEL, f.intent, "intent") } : {}), ...(f.service !== undefined ? { service: f.service ? serviceId(s, f.service) : null } : {}), ...(f.area !== undefined ? { area: f.area } : {}),
    ...(f.priority !== undefined ? { priority: f.priority ? oneOf<Priority>(PRIORITY_LABEL, f.priority, "priority") : null } : {}), ...(f.google_shows !== undefined ? { google: f.google_shows ? oneOf<SerpShows>(SERP_SHOWS_LABEL, f.google_shows, "Google result") : null } : {}) };
}
const LOCK_OF: Record<string, Lock[]> = { verdict: ["verdict", "own"], reason: ["reason"], intent: ["intent"], service: ["service"], area: ["area"], priority: ["priority"], google: ["google"], group: ["group"] };
/** Keywords where a person set what this edit would change. */
function personSet(d: Read, e: Edit): string[] {
  if (e.op === "batch") return [...new Set(e.edits.flatMap((x) => personSet(d, x)))];
  const by = (ids: string[], locks: Lock[]) => ids.filter((id) => d.state.kws[id]?.l.some((l) => locks.includes(l)) && !d.state.kws[id].by?.endsWith("(Claude)")).map((id) => d.state.kws[id].k);
  if (e.op === "set") return by(e.undecided ? e.ids.filter((id) => d.state.kws[id]?.v === "pending") : e.ids, Object.keys(e.set).flatMap((f) => LOCK_OF[f] ?? []));
  if (e.op === "reset") return by(e.ids, e.fields.flatMap((f) => LOCK_OF[f] ?? []));
  if (e.op === "join") return by(e.ids, ["group", "own"]);
  if (e.op === "remove") return by(e.ids, ["verdict", "reason", "intent", "service", "area", "priority", "google", "group"]);
  if (e.op === "name" || e.op === "main") { const own = d.state.groups[e.key]; return own?.[e.op === "name" ? "name" : "main"] ? [own.name ?? d.state.kws[own.main ?? ""]?.k ?? e.key] : []; }
  return [];
}
const may = async (w: Who, e: Edit): Promise<boolean> => { const profile = (x: Edit): boolean => x.op === "profile" || (x.op === "batch" && x.edits.some(profile)); if (!profile(e)) return false; await allowChange(w, "drafts", "manage_clients"); return true; };

export type ResearchEditArgs = { client: string; action: "set" | "reset" | "move" | "split" | "merge" | "rename" | "make_main" | "add" | "remove" | "restore" | "accept" | "always_exclude" | "stop_excluding" | "service" | "remove_service" | "profile" | "import" | "undo" | "redo" | "go_back";
  keywords?: string[]; groups?: string[]; containing?: string; to?: string; name?: string; set?: FieldsIn; fields?: Field[]; list?: "keep" | "exclude"; word?: string; reason?: string; service?: Partial<Svc> & { name: string; rename?: string }; profile?: Partial<Record<ProfileKey, string>>; spreadsheet?: string; step?: number; pages?: Pages; confirm?: boolean };
export async function researchEditTool(w: Who, a: ResearchEditArgs) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client), by = `${w.name} (Claude)`;
  try {
    if (a.action === "undo" || a.action === "redo" || a.action === "go_back") {
      const cmd: Command = a.action === "go_back" ? { backTo: a.step ?? -1 } : a.action;
      if (!a.confirm && a.action === "go_back") return { client: c.name, changed: false, note: `Nothing changed. This takes back every change after step ${a.step}. See history in seo_research, tell the user, and call again with confirm: true after they agree.` };
      if (!a.confirm) { const last = (await researchHistory(c.id)).filter((h) => h.state === (a.action === "undo" ? "done" : "undone")), h = a.action === "undo" ? last[0] : last.at(-1); if (h && !h.by.endsWith("(Claude)")) return { client: c.name, changed: false, lastChange: h, note: "Nothing changed. A person made this change. Call again with confirm: true only after the user agrees." }; }
      const r = await editResearch(c.id, cmd, by, { clients: (await allowChange(w, "drafts", "manage_clients").then(() => true, () => false)) }); return { client: c.name, done: r.label, undo: r.undo, redo: r.redo };
    }
    const d = await readResearch(c.id), s = d.state, need = <T,>(x: T | undefined, what: string): T => { if (x === undefined || x === "" || (Array.isArray(x) && !x.length)) throw new ToolError(`Give ${what}.`); return x; };
    const findGroup = (ref: string): Group => { const t = normKw(ref), hit = d.groups.filter((g) => g.key === ref || g.name.toLowerCase() === ref.trim().toLowerCase()), l = hit.length ? hit : d.groups.filter((g) => g.ids.some((id) => s.kws[id].k === t)); if (l.length !== 1) throw new ToolError(l.length ? `More than one group is called “${ref}”. Use its key from seo_research.` : `No group “${ref}”. Use a name or key from seo_research.`); return l[0]; };
    const byName = new Map(Object.entries(s.kws).map(([id, k]) => [k.k, id])), gone = new Map(Object.entries(s.removed).map(([id, k]) => [k.k, id])), unknown: string[] = [], groups = (a.groups ?? []).map(findGroup), word = normKw(a.containing ?? "");
    const ids = [...new Set([...(a.keywords ?? []).flatMap((x) => { const id = byName.get(normKw(x)); if (!id) { unknown.push(x); return []; } return [id]; }), ...groups.flatMap((g) => g.ids), ...(word ? Object.keys(s.kws).filter((id) => s.kws[id].k.includes(word)) : [])])], groupOf = new Map(d.groups.flatMap((g) => g.ids.map((id) => [id, g] as const)));
    if (unknown.length && a.action !== "add" && a.action !== "restore") throw new ToolError(`Not on the list: ${unknown.slice(0, 10).join(", ")}. Add them first with action: add.`);
    let e: Edit, lines: string[] = [], look: string[] = [];
    switch (a.action) {
      case "set": { const set = fieldsOf(s, need(a.set, "set: the fields to change")), all = need(ids, "keywords, groups or containing"), part = all.filter((id) => (a.keywords ?? []).some((k) => normKw(k) === s.kws[id].k) && groupOf.get(id)!.ids.some((x) => !all.includes(x)));
        // One keyword of a group keeps its own verdict; the similar spellings are named in the answer, not changed.
        // A keyword the user named is changed as asked. Keywords that only came along with a group or a word keep a decision someone made.
        const named = new Set(all.filter((id) => (a.keywords ?? []).some((k) => normKw(k) === s.kws[id].k))), bulk = (l: string[]): Edit => bulkSet(s, l, set).edit, rest = all.filter((id) => !part.includes(id)); e = set.verdict && part.length ? { op: "batch", label: `${VERDICT_LABEL[set.verdict]} ${all.length} keyword${all.length === 1 ? "" : "s"}`, edits: [{ op: "set", ids: part, set, own: true }, ...(rest.length ? [bulk(rest)] : [])] } : set.verdict && all.some((id) => !named.has(id)) ? { op: "batch", label: `${VERDICT_LABEL[set.verdict]} ${bulkSays(s, all.filter((id) => !named.has(id)))}${named.size ? ` and ${named.size} named` : ""}`, edits: [...(named.size ? [{ op: "set" as const, ids: [...named], set }] : []), bulk(all.filter((id) => !named.has(id)))] } : { op: "set", ids: all, set };
        lines = [...new Set(part.flatMap((id) => groupOf.get(id)!.ids))].filter((id) => !all.includes(id)).map((id) => s.kws[id].k); break; }
      case "reset": e = { op: "reset", ids: need(ids, "keywords or groups"), fields: need(a.fields, "fields") }; break;
      case "move": { const g = findGroup(need(a.to, "to: the group")); e = { op: "join", ids: need(ids, "the keywords"), to: g.key, with: g.ids }; break; }
      case "split": e = { op: "join", ids: need(ids, "the keywords"), to: `own:${randomUUID()}`, name: a.name }; break;
      case "merge": { const g = a.to ? findGroup(a.to) : need(groups, "the groups")[0], rest = groups.filter((x) => x.key !== g.key); e = { op: "join", ids: need(rest, "at least two groups").flatMap((x) => x.ids), to: g.key, with: g.ids, name: a.name ?? g.name }; break; }
      case "rename": { const g = need(groups, "groups: the one to rename")[0]; e = { op: "name", key: g.key, name: need(a.name, "name"), ids: g.ids }; break; }
      case "make_main": { const id = need(ids, "keywords: the new main keyword")[0], g = groupOf.get(id)!; e = { op: "main", key: g.key, id, ids: g.ids }; break; }
      case "add": look = need(a.keywords, "keywords"); e = { op: "add", kws: look.map((k) => ({ id: randomUUID(), k })) }; break;
      case "remove": e = { op: "remove", ids: need(ids, "keywords or groups") }; break;
      case "restore": e = { op: "restore", ids: need((a.keywords ?? []).flatMap((k) => gone.get(normKw(k)) ?? []), "keywords that were removed") }; break;
      case "accept": { const l = need(a.list, "list: keep or exclude"), x = acceptEdit(s, d.groups.filter((g) => g.tab === l && (!groups.length || groups.includes(g)))); if (!x) throw new ToolError("Nothing is waiting in that list."); e = x; if (!a.confirm) return { client: c.name, wouldAccept: d.groups.filter((g) => g.tab === l && (!groups.length || groups.includes(g))).slice(0, 200).map((g) => `${g.name}: ${g.sug.why}`), note: `Nothing changed yet. ${x.op === "batch" ? x.label : ""}: ${bulkSays(s, d.groups.filter((g) => g.tab === l && (!groups.length || groups.includes(g))).flatMap((g) => g.ids))}. Show the user the list and call again with confirm: true only after they agree.` }; break; }
      case "always_exclude": case "stop_excluding": e = { op: "rule", word: need(a.word, "word"), reason: oneOf<ExcludeReason>(EXCLUDE_REASON_LABEL, a.reason ?? s.rules.find((r) => r.word === normKw(a.word ?? ""))?.reason ?? "not_sold", "reason"), on: a.action === "always_exclude" }; break;
      case "service": { const { name, rename, ...x } = need(a.service, "service"), have = Object.entries(s.services).find(([, v]) => normKw(v.name) === normKw(name)); e = { op: "service", id: have?.[0] ?? randomUUID(), set: { ...x, name: rename ?? name } }; break; }
      case "remove_service": e = { op: "service", id: serviceId(s, need(a.name, "name: the service")), set: null }; break;
      case "profile": e = { op: "profile", set: need(a.profile, "profile: the fields to change") }; break;
      case "import": { const plan = planImport(s, need(a.spreadsheet, "spreadsheet: the rows with their heading row"), d.env, randomUUID); if (!plan.edit || !a.confirm) return { client: c.name, changed: false, wouldChange: plan.lines.length, lines: plan.lines.slice(0, 200), problems: plan.problems.slice(0, 100), note: plan.edit ? "Nothing changed yet. Show the user the differences and call again with confirm: true only after they agree." : "Nothing to change." }; e = plan.edit; break; }
    }
    const canClients = await may(w, e);
    if (["always_exclude", "stop_excluding", "service", "remove_service", "profile"].includes(a.action) && !a.confirm) { const p = previewEdit(s, e, d.env); return { client: c.name, changed: false, wouldMove: p.changed.length, keywords: p.changed.slice(0, 200).map((x) => `${x.keyword}: ${x.from} → ${x.to}`), decidedByPersonStay: p.stays.length, note: "Nothing changed yet. Tell the user what moves and call again with confirm: true only after they agree." }; }
    if (!a.confirm) { const hit = personSet(d, e); if (hit.length) return { client: c.name, changed: false, editedByPerson: hit.slice(0, 50), note: `Nothing changed. A person set this on ${hit.length} of the keywords. Tell the user what you want to change, and call again with confirm: true only after they agree.` }; if (word && ids.length > 1) return { client: c.name, changed: false, wouldChange: ids.length, keywords: ids.slice(0, 200).map((id) => s.kws[id].k), note: "Nothing changed yet. Show the user the count and call again with confirm: true." }; }
    if (a.pages) e = { ...e, pages: a.pages };
    let r: Awaited<ReturnType<typeof editResearch>>;
    try { r = await editResearch(c.id, e, by, { clients: canClients }); } catch (x) { if (!(x instanceof PagesError)) throw x; const titles = await liveTitles(c.id), names = new Map((await db.select({ id: seoPages.id, url: seoPages.url, title: seoPages.title, named: seoPages.named, main: seoPages.primaryKeyword }).from(seoPages).where(eq(seoPages.clientId, c.id))).map((p) => [p.id, pageName({ name: p.title, named: p.named, main: p.main, url: p.url }, p.url ? titles.get(pageKeyOf(p.url)) : null)])); return { client: c.name, changed: false, pagesAffected: x.hits.map((h) => ({ page: names.get(h.page) ?? h.page, keywords: h.keywords })), note: "Nothing changed. These keywords are on the page map. Ask the user: pages: update also takes them off those pages, pages: leave keeps the pages as they are. Then call again with their choice." }; }
    if (look.length) await lookUp(c, look.map(normKw)).catch(() => undefined);
    return { client: c.name, done: r.label, undo: r.undo, ...(lines.length ? { similarNotChanged: lines.slice(0, 30), similarNote: "Same search, other spelling. Ask the user before changing these too." } : {}), note: "Saved in keyword research. Undo with action: undo. Nothing changed on the website." };
  } catch (e) { return said(e); }
}

/** Tags what Google shows and sets verdicts, for whole groups: the older, simpler tool, with the same locks and history. */
export async function setKeywordVerdict(w: Who, a: { client: string; items: { keyword: string; google_shows?: string; verdict?: string; reason?: string; priority?: string; note?: string }[]; confirm?: boolean }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client), d = await readResearch(c.id), groupOf = new Map(d.groups.flatMap((g) => g.ids.map((id) => [d.state.kws[id].k, g] as const))), missing: string[] = [], edits: Edit[] = [], notes: { id: string; note: string }[] = [];
  let stayed = 0;
  try {
    for (const i of a.items) {
      const g = groupOf.get(normKw(i.keyword)); if (!g) { missing.push(i.keyword); continue; }
      const { google, ...rest } = fieldsOf(d.state, { ...(i.verdict ? { verdict: i.verdict } : {}), ...(i.verdict && i.reason ? { reason: i.reason } : {}), ...(i.priority ? { priority: i.priority } : {}), ...(i.google_shows ? { google_shows: i.google_shows } : {}) }), id = g.ids.find((x) => d.state.kws[x].k === normKw(i.keyword))!, others = g.ids.filter((x) => x !== id && d.state.kws[x].v === "pending"); stayed += rest.verdict ? g.ids.length - 1 - others.length : 0;
      if (google) edits.push({ op: "set", ids: g.ids, set: { google } });
      if (Object.keys(rest).length) edits.push({ op: "set", ids: [id], set: rest }, ...(rest.verdict ? others.length ? [{ op: "set" as const, ids: others, set: rest, undecided: true }] : [] : g.ids.length > 1 ? [{ op: "set" as const, ids: g.ids.filter((x) => x !== id), set: rest }] : []));
      if (i.note) notes.push(...g.ids.map((id) => ({ id, note: i.note!.slice(0, 300) })));
    }
    if (edits.length) {
      const e: Edit = { op: "batch", edits, label: `Tag ${a.items.length - missing.length} keyword${a.items.length - missing.length === 1 ? "" : "s"}` }, hit = personSet(d, e);
      if (hit.length && !a.confirm) return { client: c.name, saved: 0, editedByPerson: hit.slice(0, 50), note: "Nothing changed. A person set these. Tell the user what you want to change, and call again with confirm: true only after they agree." };
      try { await editResearch(c.id, e, `${w.name} (Claude)`, { clients: false }); } catch (x) { if (x instanceof PagesError) throw new ToolError(`These are on the page map: ${x.hits.flatMap((h) => h.keywords).slice(0, 10).join(", ")}. Use seo_research_edit with pages: update or leave, after asking the user.`); throw x; }
      for (const n of new Set(notes.map((x) => x.note))) await db.update(seoKeywords).set({ note: n }).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.id, notes.filter((x) => x.note === n).map((x) => x.id))));
    }
    return { client: c.name, saved: a.items.length - missing.length, notInSheet: missing, ...(stayed ? { alreadyDecidedStayed: stayed } : {}), note: missing.length ? "Keywords not on the list are skipped; add them with seo_research_edit, action: add." : undefined };
  } catch (e) { return said(e); }
}

export async function aiCheckTool(w: Who, a: { client: string; test?: boolean }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client), by = `${w.name} (Claude)`;
  try {
    if (a.test) { const t = await testResearchAi(c.id, by, { max: 120 }); return { client: c.name, comparedWithTeam: t.groups, matchRate: `${t.rate}%`, sureAndRight: `${t.sureRate}% of ${t.sure}`, wrongSureExcludes: t.wrongExcludes, wrongSureKeeps: t.wrongKeeps, costUsd: t.cost, note: "Nothing on the list changed. Wrong sure excludes would lose real leads: show the user every one." }; }
    const r = await runResearchAi(c.id, by, { max: 240 }), d = await readResearch(c.id);
    return { client: c.name, groupsRead: r.done, sure: r.sure, notSure: r.unsure, costUsd: r.cost, ...(r.error ? { someFailed: r.error } : {}), groupsLeft: d.groups.filter(isLeft).length, note: "Suggestions only: no verdict changed. See the lists in seo_research. Call again if groups the rules can't settle are still unread." };
  } catch (e) { return said(e); }
}
export async function approveResearchTool(w: Who, a: { client: string; confirm?: boolean }) {
  await allowChange(w, "approve", "edit_content");
  const c = await resolveClient(a.client);
  try {
    if (!a.confirm) { const d = await readResearch(c.id), s = summarise(d.state, d.groups, d.sorter, d.env); return { client: c.name, left: s.left, keywords: statusCounts(s), gaps: s.gaps.length, note: s.left ? "Not possible yet: every group needs a verdict." : "Nothing approved yet. Show the user this summary and call again with confirm: true only after they agree." }; }
    return { client: c.name, approved: await approveResearch(c.id, `${w.name} (Claude)`), note: "Keyword research is approved. Next: seo_build_review suggests the pages, as a draft." };
  } catch (e) { return said(e); }
}
