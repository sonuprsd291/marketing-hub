import "server-only";
/** The Keyword Review for the Claude connector: the same draft, edits, locks, undo and versions as the screen. */
import { SUGGESTED_KEYWORD } from "./page-keyword-rules";
import { randomUUID } from "node:crypto";
import type { Client } from "./db";
import { resolveClient, ToolError } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { editMap, loadMap, previewSave, restoreVersion, saveMap, suggestMap, type MapView } from "./seo-map";
import { byPage, findIssues, notBuilt, pageName, planImport, type Edit, type MapPage, type PageFields } from "./seo-map-edit";
import { makeReader } from "./seo-group-rules";
import { pageKeyOf } from "./seo-safe-rules";
import { sumVolumes } from "./seo-number-rules";
import { normKw } from "./seo-sop-keywords";

const fail = (e: unknown): never => { throw e instanceof ToolError ? e : new ToolError(e instanceof Error ? e.message : "Something went wrong."); };
const FREE = "unassigned";
const namer = (v: MapView) => (p: MapPage) => pageName(p, p.url ? v.siteTitles[pageKeyOf(p.url)] : null);

/** Finds a page by id, address, main keyword or name. Two matches are never guessed between. */
function findPage(v: MapView, ref: string): string {
  const pages = Object.values(v.state.pages), key = (() => { try { return pageKeyOf(ref.startsWith("/") ? new URL(ref, v.website ?? "https://example.com").toString() : ref); } catch { return null; } })();
  const hits = [...new Set([...pages.filter((p) => p.id === ref || (p.url && key && pageKeyOf(p.url) === key) || (p.main && p.main === normKw(ref)) || (p.name ?? "").toLowerCase() === ref.trim().toLowerCase()).map((p) => p.id), ...v.site.filter((s) => s.id === ref || (key && pageKeyOf(s.url) === key)).map((s) => s.id)])];
  if (hits.length === 1) return hits[0];
  throw new ToolError(hits.length ? `More than one page matches “${ref}”. Use its id from seo_map.` : `No page matches “${ref}”. Use an id, address or main keyword from seo_map.`);
}
function overview(v: MapView, o: { show?: "all" | "attention" | "new" | "existing" | "approved" | "unassigned"; contains?: string; offset?: number; limit?: number } = {}) {
  const facts = new Map(v.keywords.map((k) => [k.k, k])), groups = byPage(v.state, (k) => (facts.get(k)?.s ?? 0) * 1000 + (facts.get(k)?.i ?? 0)), reader = makeReader(v.context), name = namer(v), issues = findIssues(v.state, groups, (k, intent) => reader.read(k, { intent }).key, name), live = new Set(v.builtKeys), gone = new Set(v.goneKeys), planned = (p: MapPage) => notBuilt(p, live, gone);
  const pages = Object.values(v.state.pages).filter((p) => p.url || groups.get(p.id)?.length), full = pages.filter((p) => groups.get(p.id)?.length), free = groups.get(null) ?? [], of = (id: string) => issues.filter((i) => i.page === id);
  const row = (p: MapPage) => { const ks = groups.get(p.id) ?? []; return { id: p.id, page: name(p), url: p.url, onSite: planned(p) ? "Planned, not built" : "Live", mainKeyword: p.main, ...(p.main && !p.approved ? { mainKeywordIs: SUGGESTED_KEYWORD } : {}), supporting: ks.filter((k) => k !== p.main), searches: !ks.some((k) => facts.get(k)?.s != null) ? null : sumVolumes(ks.map((k) => ({ searches: facts.get(k)?.s, volumeKey: facts.get(k)?.v }))), action: p.action, priority: p.priority, status: p.status, approved: p.approved, editedByPerson: p.locked, whyTogether: p.why, attention: of(p.id).map((i) => i.text), ...(p.mergeInto ? { mergeInto: p.mergeInto } : {}), ...(p.url && v.frozen[pageKeyOf(p.url)] ? { frozenUntil: v.frozen[pageKeyOf(p.url)] } : {}) }; };
  const find = o.contains?.toLowerCase(), offset = o.offset ?? 0, limit = o.limit ?? 50, show = o.show ?? "all";
  const list = pages.map(row).filter((r) => (show === "all" || (show === "attention" && r.attention.length) || (show === "new" && r.onSite !== "Live") || (show === "existing" && r.onSite === "Live") || (show === "approved" && r.approved)) && (!find || [r.page, r.url, r.mainKeyword, ...r.supporting].some((x) => x?.toLowerCase().includes(find)))).sort((a, b) => (b.searches ?? 0) - (a.searches ?? 0) || (a.id < b.id ? -1 : 1));
  const loose = free.filter((k) => !find || k.includes(find)).map((k) => { const h = v.state.hints[k], to = h?.page ? v.state.pages[h.page] : null; return { keyword: k, searches: facts.get(k)?.s ?? null, ...(to ? { suggestedPage: name(to), suggestedPageId: to.id } : {}), ...(h?.why ? { why: h.why } : {}), ...(h?.kind ? { status: h.kind === "check" ? "Check first" : "Not in profile" } : {}) }; }), total = show === "unassigned" ? loose.length : list.length;
  return { counts: { pages: full.length, approved: full.filter((p) => p.approved).length, plannedNotBuilt: full.filter(planned).length, existing: full.filter((p) => !planned(p)).length, livePagesWithoutKeywords: Math.max(0, v.livePages - full.filter((p) => !planned(p)).length), unassignedKeywords: free.length, needAttention: new Set(issues.map((i) => i.page)).size },
    ...(full.filter(planned).length > full.filter((p) => !planned(p)).length ? { warning: "More new pages than existing ones. Check that the whole sitemap was read, and merge new pages that answer the same search." } : {}),
    pages: show === "unassigned" ? [] : list.slice(offset, offset + limit), ...(show === "unassigned" ? { unassigned: loose.slice(offset, offset + limit) } : {}), paging: { total, nextOffset: offset + limit < total ? offset + limit : null }, undo: v.undo, redo: v.redo };
}

export async function mapTool(c: Client, a: Parameters<typeof overview>[1] & { versions?: boolean }) {
  const [v, save] = await Promise.all([loadMap(c), previewSave(c)]);
  return { client: c.name, note: "This is the working draft. Only approved pages are saved to the map, and nothing here changes the website.", ...overview(v, a), notSavedYet: { add: save.add.length, change: save.change.length, remove: save.remove.length, approvedNeeded: save.waiting, redirectRisks: save.risks }, ...(a?.versions ? { versions: v.versions, recentChanges: v.history } : {}) };
}
export async function mapSuggestTool(w: Who, a: { client: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  try { const r = await suggestMap(c, `${w.name} (Claude)`); return { client: c.name, total: r.total, suggested: r.counts, changed: r.changed, ...overview(await loadMap(c)), note: "A draft only: nothing is saved to the map. Pages a person edited were not changed. Show the user the counts and the reasons, then edit with seo_map_edit." }; } catch (e) { return fail(e); }
}

export type MapEditArgs = { client: string; action: "move" | "make_main" | "merge" | "split" | "add_page" | "set" | "remove" | "unlock" | "accept" | "keep_both" | "import" | "undo" | "redo"; keywords?: string[]; pages?: string[]; to?: string; name?: string; url?: string; set?: PageFields; spreadsheet?: string; confirm?: boolean };
/** One edit of the draft. Editing a page a person has worked on needs their yes first. */
export async function mapEditTool(w: Who, a: MapEditArgs) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client), by = `${w.name} (Claude)`;
  try {
    if (a.action === "undo" || a.action === "redo") { const r = await editMap(c, a.action, by, { connector: true }); return { client: c.name, done: r.label, undo: r.undo, redo: r.redo }; }
    const v = await loadMap(c), page = (r: string) => findPage(v, r), kws = (a.keywords ?? []).map(normKw).filter(Boolean), unknown = a.action === "make_main" ? [] : kws.filter((k) => !(k in v.state.kw));
    if (unknown.length) throw new ToolError(`Not in the kept keywords: ${unknown.slice(0, 10).join(", ")}. Keep them first with set_keyword_verdict.`);
    const need = <T,>(x: T | undefined, what: string): T => { if (x === undefined || (Array.isArray(x) && !x.length)) throw new ToolError(`Give ${what}.`); return x; };
    const pages = (a.pages ?? []).map(page), to = a.to === undefined ? undefined : a.to === FREE ? null : page(a.to);
    let edit: Edit, lines: string[] = [];
    switch (a.action) {
      case "move": edit = { op: "move", kws: need(kws, "the keywords"), to: need(to, "to: a page, or “unassigned”") }; break;
      case "make_main": edit = { op: "main", page: need(to ?? pages[0], "to: the page"), kw: need(kws, "the keyword")[0] }; break;
      case "merge": { const into = need(to ?? undefined, "to: the page that stays"); edit = { op: "merge", pages: [...new Set([...need(pages, "the pages to merge"), into])], into }; break; }
      case "split": edit = { op: "split", kws: need(kws, "the keywords"), id: randomUUID(), name: a.name }; break;
      case "add_page": edit = { op: "add", id: randomUUID(), main: kws[0], name: a.name, url: a.url ?? null }; break;
      case "set": edit = { op: "set", pages: need(pages, "the pages"), set: need(a.set, "set: the fields to change") }; break;
      case "remove": edit = { op: "remove", pages: need(pages, "the pages") }; break;
      case "unlock": edit = { op: "unlock", pages: need(pages, "the pages") }; break;
      case "keep_both": edit = { op: "apart", pages: need(pages.length === 2 ? pages : undefined, "pages: the two that should both stay") }; break;
      case "accept": edit = { op: "accept", kws: need(kws, "the keywords") }; break;
      case "import": { const facts = new Map(v.keywords.map((k) => [k.k, k])), plan = planImport(v.state, need(a.spreadsheet, "spreadsheet: the rows with their heading row"), { site: new Map(v.site.map((s) => [s.id, s])), size: (k) => (facts.get(k)?.s ?? 0) * 1000 + (facts.get(k)?.i ?? 0), ...(v.builtKeys.length ? { live: new Set(v.builtKeys) } : {}) }, randomUUID, c.website); lines = plan.lines; if (!plan.edit) return { client: c.name, changes: 0, problems: plan.problems }; if (!a.confirm) return { client: c.name, wouldChange: lines.length, lines: lines.slice(0, 200), problems: plan.problems.slice(0, 50), note: "Nothing changed yet. Show the user this list and call again with confirm: true after they agree." }; edit = plan.edit; break; }
    }
    const froms = kws.map((k) => v.state.kw[k]).filter((x): x is string => !!x), hit = [...new Set([...pages, ...(to ? [to] : []), ...froms])].map((id) => v.state.pages[id]).filter((p) => p?.locked);
    if (hit.length && !a.confirm) return { client: c.name, changed: false, editedByPerson: hit.slice(0, 20).map((p) => ({ id: p.id, page: namer(v)(p) })), note: "Nothing changed. These pages are locked: a person edited or arranged them. Tell the user what you want to change on them, and call again with confirm: true only after they agree." };
    const r = await editMap(c, edit, by, { connector: true });
    return { client: c.name, done: r.label, undo: r.undo, ...(edit.op === "split" || edit.op === "add" ? { newPageId: edit.id } : {}), note: "Changed in the draft. The pages need a person's approval before they are saved. Undo with action: undo." };
  } catch (e) { return fail(e); }
}
/** Approves draft pages and saves them to the map, or puts an earlier map back. The first call only shows what would change. */
export async function mapSaveTool(w: Who, a: { client: string; action: "approve_and_save" | "restore"; pages?: string[]; all_ready?: boolean; version?: string; accept_ranking_loss?: boolean; confirm?: boolean }) {
  await allowChange(w, "approve", "edit_content");
  const c = await resolveClient(a.client), by = `${w.name} (Claude)`;
  try {
    const v = await loadMap(c);
    if (a.action === "restore") {
      const pick = a.version ? v.versions.find((x) => x.id === a.version) : v.versions[0];
      if (!pick) throw new ToolError("There is no such version. See seo_map with versions: true.");
      if (!a.confirm) return { client: c.name, wouldRestore: pick, note: "Nothing changed yet. Call again with confirm: true after the user agrees." };
      const r = await restoreVersion(c, pick.id, by); return { client: c.name, restored: r.when, pages: r.pages, note: "The map it replaced is kept as a version." };
    }
    const o = overview(v, { limit: 5000 }), ready = o.pages.filter((p) => p.mainKeyword && !p.approved && !p.attention.length).map((p) => p.id), ids = a.all_ready ? ready : (a.pages ?? []).map((r) => findPage(v, r)), waiting = ids.filter((id) => !v.state.pages[id]?.approved);
    if (!a.confirm) return { client: c.name, wouldApprove: waiting.map((id) => namer(v)(v.state.pages[id])).slice(0, 200), alreadyApproved: o.counts.approved, needAttention: o.counts.needAttention, note: "Nothing approved or saved yet. Show the user this list and call again with confirm: true only after they agree." };
    if (waiting.length) await editMap(c, { op: "approve", pages: waiting, on: true }, by);
    const r = await saveMap(c, by, { acceptRisk: a.accept_ranking_loss });
    return { client: c.name, saved: { added: r.add, changed: r.change, removed: r.remove, keywordsPlaced: r.placed, keywordsMoved: r.moved, stillWaiting: r.waiting }, note: "Saved to the Keyword Review. The earlier map is kept: put it back with action: restore. Nothing changed on the website." };
  } catch (e) { return fail(e); }
}
