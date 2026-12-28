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
import { linkTargets, ideasForSource, pageBody, linkPhrase, samePage, type LinkIdea } from "./internal-links-math";
import { proposeChange, routeContext, wpPageStructure } from "./onpage/changes";
import type { SeoChange } from "./db";
import { pickRoute } from "./onpage/fields";
import { pageTypeOf, type BlockEdit, type BlocksPlan } from "./onpage/blocks";

export type LinkScan = { at: string; checked: number; items: LinkIdea[]; sent: string[]; dismissed: string[] };
const key = (clientId: string) => `internal_links:${clientId}`;

export async function loadLinkScan(clientId: string): Promise<LinkScan | null> {
  try { const v = JSON.parse((await getSetting(key(clientId))) ?? "null"); return v && Array.isArray(v.items) ? v : null; } catch { return null; }
}
const saveScan = (clientId: string, s: LinkScan) => setSetting(key(clientId), JSON.stringify(s));

async function readPage(url: string) {
  const res = await safeFetch(url, { headers: { "user-agent": "DBS-MarketingHub-Links/1.0" }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = (await res.text()).slice(0, 2_000_000);
  const body = pageBody(html);
  return { url, text: body.text, links: body.links.map((l) => { try { return new URL(l, url).toString(); } catch { return l; } }) };
}

/**
 * Finds sentences on the client's own pages that already contain the search phrase another page ranks 4–30 for,
 * where no link exists yet. Reads up to 40 pages; nothing changes on the website.
 */
export async function scanInternalLinks(c: Client, maxSources = 40): Promise<LinkScan> {
  if (!c.gscSiteUrl) throw new Error("Connect Search Console for this client first.");
  const rows = foldSections(await gscQuery(c.gscSiteUrl, { startDate: daysAgo(31), endDate: daysAgo(3), dimensions: ["query", "page"], rowLimit: 5000 }), 1)
    .map((r) => ({ query: r.keys[0], page: r.keys[1], impressions: r.impressions, clicks: r.clicks, position: r.position }))
    .filter((r) => !c.website || sameSite(r.page, c.website));
  const goals = await targetKeywords(c.id);
  const targets = linkTargets(rows, c.name, 25, (q) => targetLevel(q, goals));
  const pageImpr = new Map<string, number>();
  for (const r of rows) pageImpr.set(r.page, (pageImpr.get(r.page) ?? 0) + r.impressions);
  const sources = [...pageImpr].sort((a, b) => b[1] - a[1]).map(([p]) => p).filter((p) => !/\.(pdf|jpg|png|webp)$/i.test(p)).slice(0, maxSources);
  // Links to main keyword pages first, then other target pages.
  const levelOf = new Map(targets.map((t) => [t.page, t.level])), rank = (page: string) => (levelOf.get(page) === "main" ? 0 : levelOf.get(page) ? 1 : 2);
  const old = await loadLinkScan(c.id);
  const items: LinkIdea[] = [];
  let checked = 0;
  for (let i = 0; i < sources.length; i += 4) {
    const pages = await Promise.all(sources.slice(i, i + 4).map((u) => readPage(u).catch(() => null)));
    for (const p of pages) { if (!p) continue; checked++; items.push(...ideasForSource(p, targets)); }
  }
  const scan: LinkScan = { at: new Date().toISOString(), checked, items: items.sort((a, b) => rank(a.target) - rank(b.target) || b.score - a.score).slice(0, 60), sent: old?.sent ?? [], dismissed: old?.dismissed ?? [] };
  await saveScan(c.id, scan);
  return scan;
}

export async function dismissLinks(clientId: string, ids: string[]) {
  const s = await loadLinkScan(clientId);
  if (!s) return;
  s.dismissed = [...new Set([...s.dismissed, ...ids])];
  await saveScan(clientId, s);
}

/**
 * Sends the chosen links to To approve, one change per source page.
 * WordPress (plugin 1.3+): the link is added inside the existing paragraph, nothing else on the page changes.
 * Other sites: a manual task that says exactly which words to link.
 */
export async function sendLinks(c: Client, ids: string[]) {
  const s = await loadLinkScan(c.id);
  if (!s) throw new Error("Run a scan first.");
  const chosen = s.items.filter((i) => ids.includes(i.id));
  if (!chosen.length) throw new Error("Tick at least one link.");
  const bySource = new Map<string, LinkIdea[]>();
  for (const i of chosen) bySource.set(i.source, [...(bySource.get(i.source) ?? []), i]);
  const ctx = await routeContext(c);
  let auto = 0, manual = 0;
  const notes: string[] = [], rowsOut: SeoChange[] = [];
  for (const [source, links] of bySource) {
    const list = links.map((l) => `- Link “${l.anchor}” → ${l.target}\n  Where: ${l.snippet}`).join("\n");
    const reason = `Internal links: ${links.length} new link${links.length === 1 ? "" : "s"} from this page to pages Google already shows for these searches (positions ${links.map((l) => l.position).join(", ")}). Links pass authority and help Google understand what each page is about.\n\n${list}`;
    const target = { purpose: "internal-links", hrefs: links.map((l) => l.target).join(" ") };
    let plan: BlocksPlan | null = null;
    const wp = pickRoute(ctx, "content", "", '{"mode":"blocks","hash":"","edits":[]}', source) === "wordpress";
    if (wp) {
      const st = await wpPageStructure(c, source);
      if ("structure" in st && st.structure.editable) {
        const blocks = st.structure.blocks, edits = new Map<string, BlockEdit>();
        for (const l of links) {
          for (const b of blocks.filter((x) => x.kind !== "heading")) {
            const cur = edits.get(b.id)?.html ?? b.html;
            if (cur.includes(l.target)) continue;
            const next = linkPhrase(cur, l.anchor, l.target);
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
      const after = links.map((l) => `<p>${l.snippet.replace(/</g, "&lt;").replace(l.anchor, `<a href="${l.target}">${l.anchor}</a>`)}</p>`).join("\n");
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
