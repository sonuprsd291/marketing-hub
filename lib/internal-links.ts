import "server-only";
import { foldSections } from "./gsc-sync-math";
import { targetKeywords } from "./target-keywords";
import { targetLevel } from "./target-keywords-math";
import type { Client } from "./db";
import { gscQuery } from "./integrations/google";
import { daysAgo } from "./dates";
import { safeFetch } from "./safe-fetch";
import { getSetting, setSetting } from "./settings";
import { sameSite } from "./sitemap";
import { and, desc, eq, sql } from "drizzle-orm";
import { clients, db, seoChanges } from "./db";
import { siteIndex } from "./seo-safe";
import { phraseOwners } from "./phrase-owners";
import { pageKeywords } from "./page-keywords";
import { findLinks, findWords, linkPhrase, pageBody, samePage, type LinkIdea } from "./internal-links-math";
import { listChanges, proposeChange, routeContext, wpPageStructure } from "./onpage/changes";
import { adviceOf } from "./advice";
import { clientPage } from "./ctr-rewriter";
import { movedTo } from "./onpage/verify";
import type { SeoChange } from "./db";
import type { LinkChange } from "./link-view-rules";
import { pickRoute } from "./onpage/fields";
import { pageTypeOf, parsePlan, type BlockEdit, type BlocksPlan } from "./onpage/blocks";

export type LinkScan = { /** The rules it was made with. */ v?: number; at: string; checked: number; forwarded?: number; gone?: number; /** The client has an approved keyword map. */ mapped?: boolean; items: LinkIdea[]; sent: string[]; dismissed: string[] };
/** Scans made with older rules could point at forwarded pages, so their ideas are not shown any more. */
const RULES = 3;
const key = (clientId: string) => `internal_links:${clientId}`;

export async function loadLinkScan(clientId: string): Promise<LinkScan | null> {
  try { const v = JSON.parse((await getSetting(key(clientId))) ?? "null"); return v && Array.isArray(v.items) ? (v.v === RULES ? v : { ...v, items: [] }) : null; } catch { return null; }
}
export const isOldScan = (s: LinkScan) => s.v !== RULES;
const saveScan = (clientId: string, s: LinkScan) => setSetting(key(clientId), JSON.stringify(s));

async function readPage(url: string) {
  const res = await safeFetch(url, { headers: { "user-agent": "DBS-MarketingHub-Links/1.0" }, signal: AbortSignal.timeout(15000) });
  return { url: res.url || url, status: res.status, html: (await res.text()).slice(0, 2_000_000) };
}

/** Without Search Console and without pages for the keywords nobody knows which page a phrase belongs to. */
const NOTHING_TO_GO_ON = "The Hub doesn't know yet which page each phrase belongs to. Connect Search Console, or approve pages in Keyword Review.";
export const canScan = async (c: Client) => !!c.gscSiteUrl || (await phraseOwners(c.id)).owners.length > 0;

/**
 * Finds paragraphs on the client's live pages that already use a phrase another page is meant for, where no link exists yet.
 * The rules are in internal-links-math. Reads up to 60 pages; nothing changes on the website.
 */
export async function scanInternalLinks(c: Client, maxSources = 60): Promise<LinkScan> {
  const { owners, mapped } = await phraseOwners(c.id);
  if (!c.gscSiteUrl && !owners.length) throw new Error(NOTHING_TO_GO_ON);
  const rows = !c.gscSiteUrl ? [] : foldSections(await gscQuery(c.gscSiteUrl, { startDate: daysAgo(31), endDate: daysAgo(3), dimensions: ["query", "page"], rowLimit: 5000 }), 1)
    .map((r) => ({ query: r.keys[0], page: r.keys[1], impressions: r.impressions, clicks: r.clicks, position: r.position }))
    .filter((r) => !c.website || sameSite(r.page, c.website));
  const [goals, ownKeyword, index, advice, names] = await Promise.all([targetKeywords(c.id), pageKeywords(c.id), siteIndex(c), adviceOf(c.id), db.select({ id: clients.id, name: clients.name }).from(clients)]);
  const found = await findLinks({ site: c.website ?? rows[0]?.page ?? "", brand: c.name, rows, pages: index.pages.map((p) => p.page.url), owners, ownKeyword: (p) => ownKeyword(p)?.keyword ?? null, level: (q) => targetLevel(q, goals), otherBrands: names.filter((x) => x.id !== c.id).map((x) => x.name), rival: (t) => advice.keyword(t)?.kind === "competitor", read: readPage, maxSources, deadline: Date.now() + 150_000 });
  // Nothing was read: that is not the same as nothing found, and the last list stays.
  if (!found.checked) throw new Error("None of the pages opened for the Hub, so nothing was checked. Look at the website, then try again.");
  const old = await loadLinkScan(c.id);
  const scan: LinkScan = { v: RULES, at: new Date().toISOString(), mapped, ...found, sent: old?.sent ?? [], dismissed: old?.dismissed ?? [] };
  await saveScan(c.id, scan);
  return scan;
}

export async function dismissLinks(clientId: string, ids: string[]) {
  const s = await loadLinkScan(clientId), known = ids.filter((id) => s?.items.some((i) => i.id === id));
  if (!s || !known.length) throw new Error("Tick at least one link.");
  await saveScan(clientId, { ...s, dismissed: [...new Set([...s.dismissed, ...known])] });
  return known.length;
}
/** Dismissed, rejected or undone links go back on the list. */
export async function bringBackLinks(clientId: string, ids: string[]) {
  const s = await loadLinkScan(clientId), known = ids.filter((id) => s?.items.some((i) => i.id === id)), keep = (list: string[]) => list.filter((id) => !known.includes(id));
  if (!s || !known.length) throw new Error("This idea is no longer on the list. Scan again.");
  await saveScan(clientId, { ...s, sent: keep(s.sent), dismissed: keep(s.dismissed) });
  return known.length;
}
/** Every change that adds links between the client's own pages, without its text. */
export const linkChanges = (clientId: string): Promise<LinkChange[]> => db.select({ url: seoChanges.url, field: seoChanges.field, target: seoChanges.target, route: seoChanges.route, status: seoChanges.status, applied: seoChanges.applied, error: seoChanges.error, appliedAt: seoChanges.appliedAt, createdAt: seoChanges.createdAt })
  .from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.field, "content"), sql`${seoChanges.target}->>'purpose' = 'internal-links'`)).orderBy(desc(seoChanges.createdAt)).limit(1000);

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
type NewLink = Pick<LinkIdea, "target" | "anchor" | "snippet" | "at" | "why">;
/**
 * Saves the links for one page as one change in Approvals. Links that already wait there for the same page are kept.
 * WordPress (plugin 1.3+): the link is added inside the existing paragraph, nothing else on the page changes.
 * Other sites: a manual task that says exactly which words to link. `chosen` = a person picked the words.
 */
async function draftLinks(c: Client, ctx: Awaited<ReturnType<typeof routeContext>>, source: string, links: NewLink[], waiting: SeoChange | undefined, chosen = false): Promise<{ row: SeoChange; auto: boolean; note?: string; /** The links that are in the draft now. */ placed: NewLink[] }> {
  const before = waiting ? waiting.reason.split(/\n\n(?=- Link )/)[1]?.split("\n\n")[0] : undefined;
  const words = (list: NewLink[]) => ({
    reason: `Internal links from this page. Links pass authority and help Google understand what each page is about.\n\n${[before, ...list.map((l) => `- Link “${l.anchor}” → ${l.target}\n  Why: ${l.why}\n  Where: ${l.snippet}`)].filter(Boolean).join("\n")}`,
    target: { purpose: "internal-links", hrefs: [...new Set([...(waiting?.target.hrefs?.split(" ") ?? []), ...list.map((l) => l.target)])].join(" ") },
  });
  const old = waiting ? parsePlan(waiting.after) : null;
  let plan: BlocksPlan | null = null, placed: NewLink[] = [], note: string | undefined;
  if (pickRoute(ctx, "content", "", '{"mode":"blocks","hash":"","edits":[]}', source) === "wordpress") {
    const st = await wpPageStructure(c, source);
    if ("structure" in st && st.structure.editable) {
      const blocks = st.structure.blocks, edits = new Map<string, BlockEdit>();
      for (const e of old?.edits ?? []) if (blocks.some((b) => b.id === e.id && b.html === e.before)) edits.set(e.id, e);
      for (const l of links) for (const b of blocks.filter((x) => x.kind === "paragraph" || x.kind === "text")) {
        const cur = edits.get(b.id)?.html ?? b.html;
        if (cur.includes(l.target)) continue;
        const next = linkPhrase(cur, l.anchor, l.target, l.snippet, chosen);
        if (next) { edits.set(b.id, { id: b.id, kind: b.kind, level: b.level, before: b.html, html: next, why: `Link to ${l.target}` }); placed.push(l); break; }
      }
      if (placed.length && edits.size >= (old?.edits.length ?? 0)) plan = { mode: "blocks", hash: st.structure.hash, builder: st.structure.builder, pageType: pageTypeOf(st.structure, source), kept: st.structure.kept, total: blocks.length, edits: [...edits.values()] };
    } else if ("reason" in st) note = st.reason;
  }
  if (plan) return { auto: true, placed, row: await proposeChange({ clientId: c.id, url: source, field: "content", after: JSON.stringify(plan), before: plan.edits.map((e) => e.before.replace(/<[^>]+>/g, "")).join("\n\n"), ...words(placed), source: "internal_links" }) };
  // A draft the plugin can add by itself must not be replaced by a task to do by hand.
  if (old) throw new Error(`${new URL(source).pathname} already has links waiting in Approvals. Approve or reject those first.`);
  placed = links;
  const after = [waiting?.after, ...links.map((l) => `<p>${esc(l.snippet.slice(0, l.at))}<a href="${esc(l.target)}">${esc(l.anchor)}</a>${esc(l.snippet.slice(l.at + l.anchor.length))}</p>`)].filter(Boolean).join("\n"), all = words(links);
  return { auto: false, note, placed, row: await proposeChange({ clientId: c.id, url: source, field: "content", after, before: [waiting?.before, ...links.map((l) => l.snippet)].filter(Boolean).join("\n\n"), target: all.target, reason: `${all.reason}\n\nManual update: add each link by hand in the page editor so the design stays as it is.`, source: "internal_links" }) };
}
/** Link changes that still wait, by page: a new link joins the draft instead of replacing it. */
const waitingLinks = async (clientId: string) => (await listChanges(clientId, ["draft", "failed", "manual"], 1000)).filter((r) => r.field === "content" && r.target.purpose === "internal-links");
function openDraft(rows: SeoChange[], source: string) {
  const r = rows.find((x) => samePage(x.url, source));
  if (r?.status === "manual") throw new Error(`${new URL(source).pathname} has an approved link that someone still has to add on the website. Do that first.`);
  return r;
}

/** Pages where an earlier link still waits, so the weekly run picks other pages. */
export async function busyLinkPages(clientId: string) { const rows = await waitingLinks(clientId); return (source: string) => rows.some((r) => samePage(r.url, source)); }

/** Sends the chosen links to Approvals, one change per source page. */
export async function sendLinks(c: Client, ids: string[]) {
  const s = await loadLinkScan(c.id);
  if (!s) throw new Error("Run a scan first.");
  if (isOldScan(s)) throw new Error("The link rules have changed since this scan. Scan again first.");
  const chosen = s.items.filter((i) => ids.includes(i.id) && !isSent(s, i));
  if (!chosen.length) throw new Error("Tick at least one link.");
  const bySource = new Map<string, LinkIdea[]>();
  for (const i of chosen) bySource.set(i.source, [...(bySource.get(i.source) ?? []), i]);
  const [ctx, waiting] = await Promise.all([routeContext(c), waitingLinks(c.id)]);
  let auto = 0, manual = 0, left = 0;
  const notes: string[] = [], rowsOut: SeoChange[] = [];
  // One page that can't be drafted doesn't stop the others; its ideas stay on the list.
  for (const [source, links] of bySource) {
    try {
      const r = await draftLinks(c, ctx, source, links, openDraft(waiting, source));
      rowsOut.push(r.row); if (r.auto) auto++; else manual++;
      if (r.note) notes.push(r.note);
      // Words the plugin can't reach are not sent, so their idea stays on the list.
      left += links.length - r.placed.length;
      s.sent = [...new Set([...s.sent, ...links.filter((i) => r.placed.includes(i)).map((i) => i.id)])];
    } catch (e) { notes.push(e instanceof Error ? e.message : "One page could not be prepared."); }
  }
  await saveScan(c.id, s);
  if (!rowsOut.length) throw new Error(notes[0] ?? "Nothing could be prepared.");
  return { auto, manual, left, notes: [...new Set(notes)], rows: rowsOut };
}

/** A link a person chose: these words on this page open that page. Checked on the live page, then saved to Approvals. */
export async function addLink(c: Client, p: { source: string; words: string; target: string }) {
  const words = p.words.replace(/\s+/g, " ").trim().replace(/^[“"']+|[”"']+$/g, "");
  if (words.length < 3 || words.length > 100) throw new Error("Type the words to link, exactly as they are on the page.");
  const source = clientPage(c, p.source), target = clientPage(c, p.target);
  if (samePage(source, target)) throw new Error("Choose another page. A page can't link to itself.");
  const open = async (url: string) => {
    const r = await readPage(url).catch(() => null), name = new URL(url).pathname;
    if (!r || r.status < 200 || r.status >= 300) throw new Error(`${name} didn't open${r ? ` (HTTP ${r.status})` : ""}, so the link was not saved.`);
    const to = movedTo(url, r.url); if (to) throw new Error(`${name} forwards to ${to}. Use that address instead.`);
    return r;
  };
  const [from] = await Promise.all([open(source), open(target)]), body = pageBody(from.html);
  if (body.links.some((l) => { try { return samePage(new URL(l, source).toString(), target); } catch { return false; } })) throw new Error(`This page already links to ${new URL(target).pathname}.`);
  const at = findWords(body.paras, words);
  if ("closest" in at) throw new Error(`“${words}” is not in a normal paragraph on this page.${at.closest ? ` These words are: “${at.closest}”.` : " Use words that are already there, or add a sentence with a content refresh first."}`);
  const [ctx, waiting] = await Promise.all([routeContext(c), waitingLinks(c.id)]);
  return draftLinks(c, ctx, source, [{ ...at, target, why: "Added by hand" }], openDraft(waiting, source), true);
}

/** Live pages a person can choose from. */
export const linkPages = async (c: Client) => (await siteIndex(c)).pages.map((p) => p.page.url).sort();

export const isSent = (s: LinkScan, i: LinkIdea) => s.sent.includes(i.id) || s.dismissed.includes(i.id);
export { samePage };
