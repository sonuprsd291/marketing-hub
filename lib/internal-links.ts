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
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, rankKeywords, seoKeywords, seoPages } from "./db";
import { siteIndex } from "./seo-safe";
import { isArticle } from "./seo-safe-rules";
import { pageKeywords } from "./page-keywords";
import { trackedNow } from "./tracked-keywords";
import { findLinks, linkPhrase, samePage, type LinkIdea, type Owner } from "./internal-links-math";
import { proposeChange, routeContext, wpPageStructure } from "./onpage/changes";
import type { SeoChange } from "./db";
import { pickRoute } from "./onpage/fields";
import { pageTypeOf, type BlockEdit, type BlocksPlan } from "./onpage/blocks";

export type LinkScan = { /** The rules it was made with. */ v?: number; at: string; checked: number; forwarded?: number; gone?: number; /** The client has an approved keyword map. */ mapped?: boolean; items: LinkIdea[]; sent: string[]; dismissed: string[] };
/** Scans made with older rules could point at forwarded pages, so their ideas are not shown any more. */
const RULES = 2;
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

const SELLS = new Set(["service", "product", "category", "location"]);
/** Phrases that have their own page: the approved keyword map first (main keywords, then supporting ones), then pages set in Rankings. */
export async function phraseOwners(clientId: string): Promise<{ owners: Owner[]; mapped: boolean }> {
  const pages = await db.select({ id: seoPages.id, url: seoPages.url, type: seoPages.pageType, main: seoPages.primaryKeyword, action: seoPages.action, into: seoPages.mergeInto }).from(seoPages).where(and(eq(seoPages.clientId, clientId), isNotNull(seoPages.approvedAt))).orderBy(asc(seoPages.sort), asc(seoPages.id));
  // A page being merged away hands its keywords to the page it goes into.
  const at = new Map(pages.flatMap((p) => { const url = p.action === "merge" ? p.into : p.url; return url && /^https?:/i.test(url) ? [[p.id, { ...p, url, sells: SELLS.has(p.type) && !isArticle(url), merged: p.action === "merge" }] as const] : []; }));
  const [kws, set] = await Promise.all([
    at.size ? db.select({ keyword: seoKeywords.keyword, pageId: seoKeywords.pageId }).from(seoKeywords).where(and(eq(seoKeywords.clientId, clientId), inArray(seoKeywords.pageId, [...at.keys()]), sql`(${seoKeywords.verdict} <> 'exclude' or 'page' = any(${seoKeywords.locked}))`)).orderBy(sql`coalesce(${seoKeywords.searches}, 0) desc`, asc(seoKeywords.keyword)) : [],
    db.select({ keyword: rankKeywords.keyword, url: rankKeywords.targetUrl }).from(rankKeywords).where(and(eq(rankKeywords.clientId, clientId), trackedNow, isNotNull(rankKeywords.targetUrl))),
  ]);
  const owners: Owner[] = [
    ...[...at.values()].filter((p) => p.main).map((p) => ({ phrase: p.main!, page: p.url, main: !p.merged, by: "map" as const, sells: p.sells })),
    ...kws.map((k) => { const p = at.get(k.pageId!)!; return { phrase: k.keyword, page: p.url, main: false, by: "map" as const, sells: p.sells }; }),
    ...set.filter((r) => /^https?:/i.test(r.url!)).map((r) => ({ phrase: r.keyword, page: r.url!, main: false, by: "rankings" as const, sells: !isArticle(r.url!) })),
  ];
  return { owners, mapped: at.size > 0 };
}

/**
 * Finds paragraphs on the client's live pages that already use a phrase another page is meant for, where no link exists yet.
 * The rules are in internal-links-math. Reads up to 60 pages; nothing changes on the website.
 */
export async function scanInternalLinks(c: Client, maxSources = 60): Promise<LinkScan> {
  if (!c.gscSiteUrl) throw new Error("Connect Search Console for this client first.");
  const rows = foldSections(await gscQuery(c.gscSiteUrl, { startDate: daysAgo(31), endDate: daysAgo(3), dimensions: ["query", "page"], rowLimit: 5000 }), 1)
    .map((r) => ({ query: r.keys[0], page: r.keys[1], impressions: r.impressions, clicks: r.clicks, position: r.position }))
    .filter((r) => !c.website || sameSite(r.page, c.website));
  const [goals, { owners, mapped }, ownKeyword, index] = await Promise.all([targetKeywords(c.id), phraseOwners(c.id), pageKeywords(c.id), siteIndex(c)]);
  const found = await findLinks({ site: c.website ?? rows[0]?.page ?? "", brand: c.name, rows, pages: index.pages.map((p) => p.page.url), owners, ownKeyword: (p) => ownKeyword(p)?.keyword ?? null, level: (q) => targetLevel(q, goals), read: readPage, maxSources, deadline: Date.now() + 150_000 });
  const old = await loadLinkScan(c.id);
  const scan: LinkScan = { v: RULES, at: new Date().toISOString(), mapped, ...found, sent: old?.sent ?? [], dismissed: old?.dismissed ?? [] };
  await saveScan(c.id, scan);
  return scan;
}

export async function dismissLinks(clientId: string, ids: string[]) {
  const s = await loadLinkScan(clientId);
  if (!s) return;
  s.dismissed = [...new Set([...s.dismissed, ...ids])];
  await saveScan(clientId, s);
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
/**
 * Sends the chosen links to To approve, one change per source page.
 * WordPress (plugin 1.3+): the link is added inside the existing paragraph, nothing else on the page changes.
 * Other sites: a manual task that says exactly which words to link.
 */
export async function sendLinks(c: Client, ids: string[]) {
  const s = await loadLinkScan(c.id);
  if (!s) throw new Error("Run a scan first.");
  if (isOldScan(s)) throw new Error("The link rules have changed since this scan. Scan again first.");
  const chosen = s.items.filter((i) => ids.includes(i.id));
  if (!chosen.length) throw new Error("Tick at least one link.");
  const bySource = new Map<string, LinkIdea[]>();
  for (const i of chosen) bySource.set(i.source, [...(bySource.get(i.source) ?? []), i]);
  const ctx = await routeContext(c);
  let auto = 0, manual = 0;
  const notes: string[] = [], rowsOut: SeoChange[] = [];
  for (const [source, links] of bySource) {
    const list = links.map((l) => `- Link “${l.anchor}” → ${l.target}\n  Why: ${l.why}\n  Where: ${l.snippet}`).join("\n");
    const reason = `Internal links: ${links.length} new link${links.length === 1 ? "" : "s"} from this page. Links pass authority and help Google understand what each page is about.\n\n${list}`;
    const target = { purpose: "internal-links", hrefs: links.map((l) => l.target).join(" ") };
    let plan: BlocksPlan | null = null;
    const wp = pickRoute(ctx, "content", "", '{"mode":"blocks","hash":"","edits":[]}', source) === "wordpress";
    if (wp) {
      const st = await wpPageStructure(c, source);
      if ("structure" in st && st.structure.editable) {
        const blocks = st.structure.blocks, edits = new Map<string, BlockEdit>();
        for (const l of links) {
          for (const b of blocks.filter((x) => x.kind === "paragraph" || x.kind === "text")) {
            const cur = edits.get(b.id)?.html ?? b.html;
            if (cur.includes(l.target)) continue;
            const next = linkPhrase(cur, l.anchor, l.target, l.snippet);
            if (next) { edits.set(b.id, { id: b.id, kind: b.kind, level: b.level, before: b.html, html: next, why: `Link to ${l.target}` }); break; }
          }
        }
        if (edits.size) plan = { mode: "blocks", hash: st.structure.hash, builder: st.structure.builder, pageType: pageTypeOf(st.structure, source), kept: st.structure.kept, total: blocks.length, edits: [...edits.values()] };
      } else if ("reason" in st) notes.push(st.reason);
    }
    if (plan) {
      rowsOut.push(await proposeChange({ clientId: c.id, url: source, field: "content", after: JSON.stringify(plan), before: plan.edits.map((e) => e.before.replace(/<[^>]+>/g, "")).join("\n\n"), target, reason, source: "internal_links" }));
      auto++;
    } else {
      const after = links.map((l) => `<p>${esc(l.snippet.slice(0, l.at))}<a href="${esc(l.target)}">${esc(l.anchor)}</a>${esc(l.snippet.slice(l.at + l.anchor.length))}</p>`).join("\n");
      rowsOut.push(await proposeChange({ clientId: c.id, url: source, field: "content", after, before: links.map((l) => l.snippet).join("\n\n"), target, reason: `${reason}\n\nManual update: add each link by hand in the page editor so the design stays as it is.`, source: "internal_links" }));
      manual++;
    }
  }
  s.sent = [...new Set([...s.sent, ...chosen.map((i) => i.id)])];
  await saveScan(c.id, s);
  return { auto, manual, notes: [...new Set(notes)], rows: rowsOut };
}

export const isSent = (s: LinkScan, i: LinkIdea) => s.sent.includes(i.id) || s.dismissed.includes(i.id);
export { samePage };
