/**
 * Keyword Review: suggests which page answers which searches. Group first (seo-group-rules), assign second. A page is
 * chosen by what it is about (type, address, title, H1, service); Search Console and rank-tracking targets only settle
 * ties. A new page is suggested only when no live page fits. Rows a person edited are never changed: what the Hub would
 * do is returned beside them. Pure (no server imports) so scripts/test-seo-map-rules.mjs can import it.
 */
import { groupSearches, size, type Reader, type Reading, type SearchGroup, type SearchKind } from "./seo-group-rules";
import { decideAction, kindOf, type PageAction, type PageType, type Priority, type SopIntent } from "./seo-sop-keywords";
import { isArticle, isUtilityPage, pageKeyOf } from "./seo-safe-rules";
import { pageKind } from "./serp-mix-rules";
import type { Hints, MapPage, MapState } from "./seo-map-edit";

export type MapKeyword = { keyword: string; searches: number | null; volumeKnown: boolean; impressions: number; position: number | null; gscPage: string | null; intent: string; serviceId: string | null; priority: string | null; /** The page the rank tracker expects. */ target?: string | null };
export type SiteRow = { id: string; url: string; title: string | null; h1: string | null; /** False for a page that has an address but isn't on the site yet. */ built?: boolean };
export type MapService = { id: string; name: string; kind: string; pillarUrl: string | null };
export type PlanInput = { keywords: MapKeyword[]; site: SiteRow[]; services: MapService[]; state: MapState; idFor: (key: string) => string };
export type Plan = { state: MapState; counts: { existing: number; new: number; unassigned: number; live: number } };

/** Searches this small don't earn a page of their own. No figure at all is not the same as a small one. */
export const LOW = 10;
const isLow = (g: { rows: MapKeyword[]; searches: number; impressions: number }) => g.searches <= LOW && g.impressions < LOW && g.rows.some((r) => r.volumeKnown || r.impressions > 0 || !r.priority || r.priority === "low");

const path = (u: string) => { try { return decodeURIComponent(new URL(u).pathname).replace(/\.(html?|php|aspx?)$/i, "").replace(/\/+$/, "") || "/"; } catch { return u; } };
const last = (u: string) => (path(u).split("/").filter(Boolean).pop() ?? "").replace(/[-_]+/g, " ");
const GENERIC = new Set("product collection category page index home our item detail solution range catalog catalogue all new area location blog news article post in".split(" "));
const cut = (t: string | null | undefined) => (t ?? "").split(/\s[|–—-]\s/)[0];
type Spot = { row: SiteRow; key: string; kind: SearchKind | "home" | "other"; own: string[]; all: Set<string>; area: string | null; type: PageType };

/** What each live page is about, and which kind of search it can answer. */
export function readSite(site: SiteRow[], reader: Reader): Spot[] {
  return site.filter((r) => !isUtilityPage(r.url)).map((row) => {
    const p = path(row.url), slug = last(row.url), text = `${slug} ${cut(row.title)} ${row.h1 ?? ""}`.toLowerCase();
    const words = (t: string) => reader.topic(t).filter((w) => !GENERIC.has(w));
    const bySlug = words(slug), own = p === "/" ? [] : bySlug.length ? bySlug : words(row.h1 ?? "").length ? words(row.h1 ?? "") : words(cut(row.title));
    const all = new Set([...words(p.replace(/[-_/]+/g, " ")), ...words(cut(row.title)), ...words(row.h1 ?? "")]), area = reader.areaOf(slug) ?? (bySlug.length ? null : reader.areaOf(row.h1 ?? ""));
    const partner = /\b(partners?|dealers?(hip)?|distributors?(hip)?|franchisee?|resellers?|stockists?)\b/.test(slug) || (p !== "/" && /\b(become|dealership|distributorship|franchise)\b/.test(text));
    const listy = /^(best|top|\d+ best|\d+ top)\b|\b(vs|versus|comparison|compared?|brands)\b/.test(slug), article = isArticle(row.url) || /^(how|what|why|when|which|is|are|can)\b/.test((row.h1 ?? cut(row.title)).trim().toLowerCase());
    const kind: Spot["kind"] = p === "/" ? "home" : partner ? "partner" : /^(about|about us|contact|contact us|team|careers?|gallery|testimonials|faqs?|blog|blogs|news|our story|sitemap|locations?|areas we serve)$/.test(slug) ? "other" : listy ? "list" : article ? "question" : "buy";
    const type: PageType = kind === "home" ? "home" : /^about|^our story|^team/.test(slug) ? "about" : /^contact/.test(slug) ? "contact" : /^faqs?$/.test(slug) ? "faq" : kind === "list" ? "comparison" : kind === "question" ? "blog" : kind === "partner" || kind === "other" ? "other" : area ? "location" : /\/(collections?|category|categories|product-category|shop)\//.test(`${p}/`) ? "category" : /\/(products?|p|item)\//.test(p) ? "product" : "service";
    return { row, key: pageKeyOf(row.url), kind, own, all, area, type };
  });
}

type Fit = { spot: Spot; tier: number; weight: number; missing: string[] };
const TIER = { exact: 3, wider: 2, home: 1 };
const titleCase = (s: string) => s.replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());

export function planMap(input: PlanInput, reader: Reader): Plan {
  const { keywords, services, idFor } = input, was = input.state;
  const spots = readSite(input.site, reader), groups = groupSearches(keywords, reader);
  // Words on most pages say little about any one of them.
  const df = new Map<string, number>(); for (const s of spots) for (const w of new Set([...s.own, ...s.all])) df.set(w, (df.get(w) ?? 0) + 1);
  const weight = (w: string) => 0.2 + Math.log((spots.length + 1) / ((df.get(w) ?? 0) + 1) + 1);
  const pillar = new Map(services.filter((s) => s.pillarUrl).map((s) => [pageKeyOf(s.pillarUrl!), s.id]));
  const byWord = new Map<string, Spot[]>(); for (const s of spots) for (const w of new Set([...s.own, ...s.all])) byWord.set(w, [...(byWord.get(w) ?? []), s]);
  const home = spots.find((s) => s.kind === "home") ?? null, brandPage = spots.find((s) => s.type === "about") ?? null;
  const usable = (kind: SearchKind, s: Spot) => s.kind === kind || (kind === "list" && s.kind === "question") || (kind === "partner" && s.kind === "partner");

  const shows = (g: SearchGroup<MapKeyword>) => { const t = new Map<string, number>(); for (const r of g.rows) { if (r.gscPage) t.set(pageKeyOf(r.gscPage), (t.get(pageKeyOf(r.gscPage)) ?? 0) + 1 + r.impressions); if (r.target) t.set(pageKeyOf(r.target), (t.get(pageKeyOf(r.target)) ?? 0) + 1e6); } return t; };
  function fits(g: SearchGroup<MapKeyword>): { best: Fit | null; close: Spot | null } {
    const r = g.reading, google = shows(g);
    if (r.kind === "brand") { const s = home ?? brandPage; return { best: s ? { spot: s, tier: TIER.exact, weight: 0, missing: [] } : null, close: null }; }
    const near = new Set<Spot>(r.words.flatMap((w) => byWord.get(w) ?? [])), out: Fit[] = [], close: [Spot, number][] = [];
    if (r.area || r.kind === "partner") for (const s of spots) if ((r.area && s.area === r.area) || (r.kind === "partner" && s.kind === "partner")) near.add(s);
    for (const s of near) {
      if (!usable(r.kind, s)) continue;
      if (s.area !== r.area) { if (!s.area && r.area && r.words.every((w) => s.all.has(w))) close.push([s, 0]); continue; }
      const extra = s.own.filter((w) => !r.words.includes(w) && (w !== "custom" || s.own.length === 1)), missing = r.words.filter((w) => !s.all.has(w)), shared = s.own.filter((w) => r.words.includes(w));
      const main = pillar.get(s.key), isMain = !!main && main === r.serviceId && r.serviceWords.length > 0;
      if (isMain && extra.length) { extra.length = 0; }
      // A list or an answer may name one thing more than the search and still answer it.
      if (extra.length === 1 && !missing.length && (r.kind === "list" || r.kind === "question")) { out.push({ spot: s, tier: TIER.home, weight: shared.length, missing }); continue; }
      if (extra.length) { if (!missing.length) close.push([s, extra.length]); continue; }
      const aboutIt = !r.head || s.own.includes(r.head) || s.all.has(r.head) || isMain || (s.kind === "partner") || (!!r.area && !s.own.length);
      if (!aboutIt || (!shared.length && !isMain && !(r.area && !s.own.length) && s.kind !== "partner")) continue;
      // A question needs its own answer: a page that shares only the product doesn't count.
      if (r.kind === "question" && missing.length && missing.length / r.words.length > 0.34) { close.push([s, missing.length]); continue; }
      out.push({ spot: s, tier: missing.length === 0 && shared.length === r.words.length ? TIER.exact : TIER.wider, weight: shared.reduce((n, w) => n + weight(w), 0) + (r.words.length - missing.length) * 0.1 + (isMain ? 0.5 : 0), missing });
    }
    const rank = (a: Fit, b: Fit) => b.tier - a.tier || (Math.abs(b.weight - a.weight) > 0.05 ? b.weight - a.weight : 0) || Number(usableExactly(r.kind, b.spot)) - Number(usableExactly(r.kind, a.spot)) || (google.get(b.spot.key) ?? 0) - (google.get(a.spot.key) ?? 0) || a.spot.row.url.length - b.spot.row.url.length || (a.spot.row.url < b.spot.row.url ? -1 : 1);
    out.sort(rank);
    if (!out.length && home && r.kind === "buy" && !r.area && r.words.length && r.words.every((w) => home.all.has(w))) out.push({ spot: home, tier: TIER.home, weight: 0, missing: [] });
    close.sort((a, b) => a[1] - b[1] || (a[0].row.url < b[0].row.url ? -1 : 1));
    return { best: out[0] ?? null, close: close[0]?.[0] ?? null };
  }
  const usableExactly = (kind: SearchKind, s: Spot) => s.kind === kind;

  // ── Assign groups ──
  type Slot = { id: string; spot: Spot | null; reading: Reading; words: string[]; groups: { g: SearchGroup<MapKeyword>; why: string }[]; close: Spot | null };
  const slots = new Map<string, Slot>(), rowOfUrl = new Map(Object.values(was.pages).filter((p) => p.url).map((p) => [pageKeyOf(p.url!), p])), unplaced: { g: SearchGroup<MapKeyword>; close: Spot | null }[] = [], reasons = new Map<string, string>();
  const say = (g: SearchGroup<MapKeyword>) => g.rows[0].keyword;
  for (const g of groups) {
    const { best, close } = fits(g);
    if (!best) { unplaced.push({ g, close }); continue; }
    const id = rowOfUrl.get(best.spot.key)?.id ?? best.spot.row.id, slot = slots.get(id) ?? { id, spot: best.spot, reading: g.reading, words: best.spot.own.length ? best.spot.own : g.reading.words, groups: [], close: null };
    const about = best.spot.own.join(" ") || "it";
    slot.groups.push({ g, why: g.reading.kind === "brand" ? "People searching the business name land on this page." : best.tier === TIER.exact ? `The page's address and title are about “${say(g)}”.` : best.tier === TIER.home && best.spot.kind !== "home" ? `This article covers “${say(g)}”.` : best.tier === TIER.home ? `No page is only about “${say(g)}”, and the homepage names it.` : `Closest live page (${about}). No live page is only about “${say(g)}”.` });
    slots.set(id, slot);
  }
  // New pages: the plainest wording first, so “x for y” joins “x” instead of getting its own page.
  const fresh: Slot[] = [], freshKeys = new Map(Object.values(was.pages).filter((p) => !p.url && p.main).map((p) => [reader.read(p.main!, { intent: p.intent }).key, p.id]));
  const order = [...unplaced].sort((a, b) => Number(isLow(a.g)) - Number(isLow(b.g)) || a.g.reading.words.length - b.g.reading.words.length || b.g.searches - a.g.searches || b.g.impressions - a.g.impressions || (a.g.key < b.g.key ? -1 : 1));
  const sub = (a: string[], b: string[]) => a.length > 0 && a.every((w) => b.includes(w));
  for (const { g, close } of order) {
    const r = g.reading, low = isLow(g);
    const home2 = fresh.find((n) => n.reading.kind === r.kind && n.reading.area === r.area && ((r.kind !== "question" && r.serviceWords.length > 0 && n.reading.serviceId === r.serviceId && n.reading.serviceWords.length > 0) || (sub(n.words, r.words) && (r.kind !== "question" || n.words.length / r.words.length >= 0.66)) || (low && sub(r.words, n.words))));
    if (home2) { home2.groups.push({ g, why: `A variant of “${home2.groups[0] ? say(home2.groups[0].g) : ""}”: same ${r.area ? "service and area" : "topic"}.` }); continue; }
    if (low) {
      // Too small for its own page: the nearest page of the same service, in any area, takes it.
      const parent = [...slots.values(), ...fresh].filter((s) => (s.spot ? usable(r.kind, s.spot) || s.spot.kind === "buy" : s.reading.kind === r.kind || s.reading.kind === "buy") && r.kind !== "partner" && (!s.reading.area || s.reading.area === r.area) && (sub(s.words, r.words) || (r.serviceWords.length > 0 && s.reading.serviceId === r.serviceId && sub(r.serviceWords, s.words)))).sort((a, b) => b.words.filter((w) => r.words.includes(w)).length - a.words.filter((w) => r.words.includes(w)).length || (a.id < b.id ? -1 : 1))[0];
      if (parent) { parent.groups.push({ g, why: "Few or no searches, so it supports the closest page instead of getting its own." }); continue; }
      for (const k of g.rows) reasons.set(k.keyword, close ? `Few or no searches, and no page fits. ${path(close.row.url)} is the closest.` : "Few or no searches, and no live page fits.");
      continue;
    }
    const words = r.kind !== "question" && r.serviceWords.length ? r.serviceWords : r.words;
    fresh.push({ id: freshKeys.get(g.key) ?? idFor(`${r.kind}|${r.area ?? ""}|${[...words].sort().join(" ")}`), spot: null, reading: r, words, groups: [{ g, why: "" }], close });
  }
  for (const s of fresh) slots.set(s.id, s);

  // ── Locked rows stay as they are ──
  const locked = new Set(Object.values(was.pages).filter((p) => p.locked).map((p) => p.id)), next: MapState = { pages: {}, kw: {}, hidden: { ...was.hidden }, park: { ...was.park }, gone: { ...was.gone }, merged: { ...was.merged }, hints: {}, apart: { ...was.apart } };
  const hints: Hints = {}, held = (k: string) => { const p = was.kw[k]; return p && locked.has(p) ? p : null; };
  for (const id of locked) next.pages[id] = was.pages[id];
  for (const k of keywords) next.kw[k.keyword] = held(k.keyword);
  const counts = { existing: 0, new: 0, unassigned: 0, live: input.site.filter((r) => r.built !== false).length }, unbuilt = new Set(input.site.filter((r) => r.built === false).map((r) => pageKeyOf(r.url)));
  for (const slot of slots.values()) {
    // Part of a group already sits on a row a person arranged: the rest is offered there, never on a second page.
    const place = (g: SearchGroup<MapKeyword>) => { const on = g.rows.map((k) => held(k.keyword)).filter(Boolean) as string[]; return on.length && !on.includes(slot.id) ? on.sort((a, b) => on.filter((x) => x === b).length - on.filter((x) => x === a).length || (a < b ? -1 : 1))[0] : slot.id; };
    const mine: MapKeyword[] = [], whys: { why: string; g: SearchGroup<MapKeyword> }[] = [];
    for (const { g, why } of slot.groups) {
      const to = place(g);
      for (const k of g.rows) {
        const now = held(k.keyword);
        if (now) { if (now !== slot.id && to === slot.id) hints[k.keyword] = { page: slot.id, why }; continue; }
        if (was.park[k.keyword]) { hints[k.keyword] = { page: to, why: why || "Same search as the others on this page." }; continue; }
        if (locked.has(to)) { hints[k.keyword] = { page: to, why: to === slot.id ? why || "Fits this page." : "The same search is already on this page." }; continue; }
        mine.push(k); next.kw[k.keyword] = slot.id;
      }
      if (to === slot.id && !locked.has(slot.id) && g.rows.some((k) => next.kw[k.keyword] === slot.id)) whys.push({ why, g });
    }
    if (locked.has(slot.id) || !mine.length) continue;
    const s = slot.spot, r = whys[0]?.g.reading ?? slot.reading, purpose = s?.own.length ? s.own : slot.words, svc = r.serviceId ? services.find((x) => x.id === r.serviceId) ?? null : null;
    // Main keyword: closest to what the page is for, then the most searched.
    const off = (k: MapKeyword) => { const w = reader.read(k.keyword, k), miss = purpose.filter((x) => !w.words.includes(x)).length, more = w.words.filter((x) => !purpose.includes(x)).length; return (s?.kind === "home" ? 0 : miss * 2 + more) + (w.kind === slot.reading.kind || (s && s.kind === w.kind) ? 0 : 4) + (w.area === slot.reading.area ? 0 : 2); };
    const brandHome = s?.kind === "home" && mine.some((k) => reader.read(k.keyword, k).kind === "brand");
    const main = [...mine].sort((a, b) => (brandHome ? Number(reader.read(b.keyword, b).kind === "brand") - Number(reader.read(a.keyword, a).kind === "brand") : 0) || off(a) - off(b) || size(b) - size(a) || a.keyword.length - b.keyword.length || (a.keyword < b.keyword ? -1 : 1))[0];
    const mr = reader.read(main.keyword, main), intent = KIND_INTENT[mr.kind];
    const ranks = !!s && !!main.gscPage && pageKeyOf(main.gscPage) === s.key, pk = s ? pageKind(s.row.url) : "unknown";
    const action: PageAction = !s || s.row.built === false ? "new" : !ranks ? "improve" : decideAction({ url: s.row.url, position: main.position, pageIntent: s.kind === "home" ? null : pk === "article" ? "informational" : pk === "commercial" ? "transactional" : null, clusterIntent: intent, thin: false });
    const total = mine.reduce((n, k) => n + (k.searches ?? 0), 0), where = mr.area ? ` in ${titleCase(mr.area)}` : "";
    const why = s ? [...new Set([whys.find((x) => x.g.rows.includes(main))?.why, whys[0]?.why])].filter(Boolean)[0] ?? "Fits this page." : `No live page fits “${main.keyword}”.${total ? ` ${total.toLocaleString("en-IN")} searches a month.` : ""}${slot.close ? ` Check ${path(slot.close.row.url)} first: it is the closest.` : ""}`;
    const together = mine.length > 1 ? ` The ${mine.length} keywords share one page: ${mr.kind === "brand" ? "they are the business name" : `same ${KIND_PLAIN[mr.kind]}${where}`}.` : "";
    const old = was.pages[slot.id];
    const page: MapPage = { id: slot.id, name: old?.named ? old.name : s ? null : titleCase(main.keyword), named: old?.named ?? false, url: s?.row.url ?? null, main: main.keyword, pillar: svc?.name ?? (mr.kind === "buy" ? titleCase(purpose.join(" ") || main.keyword) : old?.pillar ?? null), cluster: main.keyword, serviceId: svc?.id ?? null,
      type: s?.type ?? (mr.kind === "partner" ? "other" : mr.kind === "list" ? "comparison" : mr.kind === "question" ? "blog" : mr.kind === "brand" ? "home" : mr.area ? "location" : svc && kindOf(svc) === "product" ? "product" : "service"), intent, action, status: old?.status ?? "todo", priority: (main.priority as Priority | null) ?? null, mergeInto: null, note: old?.note ?? null, why: `${why}${together}`, approved: false, locked: false };
    // Nothing changed: a page that was approved stays approved.
    if (old?.approved && old.main === page.main && old.url === page.url && sameSet(mine.map((k) => k.keyword), Object.keys(was.kw).filter((k) => was.kw[k] === slot.id))) { page.approved = true; page.action = old.action; page.why = old.why ?? page.why; page.pillar = old.pillar; page.cluster = old.cluster; page.priority = old.priority; page.type = old.type; page.intent = old.intent; }
    next.pages[slot.id] = page;
  }
  for (const k of keywords) if (!next.kw[k.keyword] && !hints[k.keyword]) hints[k.keyword] = { page: null, why: reasons.get(k.keyword) ?? "No live page fits yet." };
  for (const p of Object.values(next.pages)) if (Object.values(next.kw).includes(p.id)) counts[p.url && !unbuilt.has(pageKeyOf(p.url)) ? "existing" : "new"]++;
  counts.unassigned = Object.values(next.kw).filter((p) => !p).length;
  next.hints = hints;
  return { state: next, counts };
}
const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length;
const KIND_INTENT: Record<SearchKind, SopIntent> = { brand: "navigational", buy: "transactional", list: "commercial", question: "informational", partner: "transactional" };
const KIND_PLAIN: Record<SearchKind, string> = { brand: "name", buy: "thing to buy", list: "comparison", question: "question", partner: "partner offer" };
/** More pages to write than the site has today is almost always a grouping or sitemap problem. */
export const tooManyNew = (c: { new: number; live: number }) => c.new > c.live;
