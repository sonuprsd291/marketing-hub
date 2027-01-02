/** Pure on-page checks for one page against its Search Console queries. No server imports: tested in scripts/test-page-analysis.mjs. */
import { contentPart } from "./content-text";
export type PageQuery = { query: string; clicks: number; impressions: number; position: number; /** The client's keyword decisions or rules leave this search out. */ excluded?: boolean };
export type PageOutline = { title: string; description: string; h1: string[]; headings: { level: number; text: string }[]; words: number; text: string; internalLinks: number; externalLinks: number; imagesTotal: number; imagesNoAlt: number; schemaTypes: string[]; hasFaq: boolean; canonical: string; robots: string; /** Links in the page's own content to pages of the same site. */ pageLinks: { text: string; href: string }[]; /** Table rows with cells, and how many of them hold a link. */ tableRows: { rows: number; linked: number }; /** The day the page says it was last changed. */ modified: string | null };
export type QueryCoverage = { query: string; position: number; impressions: number; inTitle: boolean; inH1: boolean; inHeadings: boolean; inBody: boolean; status: "strong" | "partial" | "missing"; excluded?: boolean; /** The keyword map gives this search to this other page. */ owner?: string; /** This page already links there. */ linked?: boolean };
export type PageFinding = { severity: "high" | "medium" | "low"; area: "search" | "content" | "structure" | "links" | "media" | "schema"; text: string; fix: string };

const ENT: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", rupee: "₹" };
export const dec = (v: string) => v.replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d))).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const strip = (h: string) => dec(h.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((v) => v !== undefined);
const host = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return ""; } };

/** Reads the parts of a page that matter for content quality: headings, main text, links, images, structured data. */
export function outlinePage(html: string, pageUrl: string): PageOutline {
  const head = html.slice(0, 200000);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (n: string) => { const t = metas.find((m) => attr(m, "name")?.toLowerCase() === n); return t ? dec(attr(t, "content") ?? "").trim() : ""; };
  const canonTag = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => attr(t, "rel")?.toLowerCase().split(/\s+/).includes("canonical"));
  const schemaTypes = new Set<string>();
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) for (const t of m[1].matchAll(/"@type"\s*:\s*(?:"([^"]+)"|\[([^\]]*)\])/g)) (t[1] ?? t[2] ?? "").split(",").map((s) => s.replace(/["\s]/g, "")).filter(Boolean).forEach((s) => schemaTypes.add(s));
  for (const m of html.matchAll(/itemtype\s*=\s*["']https?:\/\/schema\.org\/(\w+)/gi)) schemaTypes.add(m[1]);
  const body = contentPart(html).html;
  const headings = [...body.matchAll(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({ level: Number(m[1]), text: strip(m[2]) })).filter((h) => h.text).slice(0, 80);
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => strip(m[1])).filter(Boolean);
  const text = strip(body.replace(/<\/(p|div|li|h\d|section|tr)>/gi, "\n"));
  const self = host(pageUrl);
  let internalLinks = 0, externalLinks = 0; const links: PageOutline["pageLinks"] = [];
  for (const m of body.matchAll(/(<a\b[^>]*>)([\s\S]*?)(?=<\/a>|<a\b|$)/gi)) { const href = attr(m[1], "href"); if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) continue; try { const u = new URL(href, pageUrl); if (host(u.toString()) === self) { internalLinks++; if (links.length < 300) links.push({ text: strip(m[2]).slice(0, 120), href: u.toString() }); } else externalLinks++; } catch { /* skip */ } }
  const imgs = [...body.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const imagesNoAlt = imgs.filter((t) => !(attr(t, "alt") ?? "").trim()).length;
  const rows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]).filter((r) => /<td\b/i.test(r));
  const metaProp = metas.find((m) => /^(article:modified_time|og:updated_time)$/i.test(attr(m, "property") ?? "")), stamp = (metaProp && attr(metaProp, "content")) || /"dateModified"\s*:\s*"([^"]+)"/.exec(html)?.[1] || "";
  const hasFaq = schemaTypes.has("FAQPage") || headings.some((h) => /\b(faq|frequently asked)/i.test(h.text)) || headings.filter((h) => h.level >= 2 && h.text.trim().endsWith("?")).length >= 3;
  return { title: dec(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "").replace(/\s+/g, " ").trim(), description: meta("description"), h1, headings, words: text.split(/\s+/).filter(Boolean).length, text: text.slice(0, 16000), internalLinks, externalLinks, imagesTotal: imgs.length, imagesNoAlt, schemaTypes: [...schemaTypes].slice(0, 20), hasFaq, canonical: canonTag ? attr(canonTag, "href") ?? "" : "", robots: meta("robots").toLowerCase(), pageLinks: links, tableRows: { rows: rows.length, linked: rows.filter((r) => /<a\b[^>]*\bhref/i.test(r)).length }, modified: /^\d{4}-\d{2}-\d{2}/.test(stamp) ? stamp.slice(0, 10) : null };
}

const STOP = new Set(["the", "a", "an", "of", "for", "in", "on", "to", "and", "or", "with", "near", "me", "best", "is", "are", "what", "how", "in", "by"]);
/** Lower case words in any script. Vowel signs (\p{M}) are part of Hindi, Tamil and other words, so they stay. */
const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
export const normText = norm;
export const addressOf = (u: string) => { let v = u; try { v = decodeURI(u); } catch { /* keep as written */ } return v.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^https?:\/\/(www\.)?/i, "").toLowerCase(); };
const terms = (q: string) => norm(q).split(" ").filter((t) => t && !STOP.has(t));
/** True when the phrase appears, or every meaningful word of it does (singular/plural tolerant). */
export function mentions(haystack: string, query: string) {
  const h = ` ${norm(haystack)} `, q = norm(query);
  if (q && h.includes(` ${q} `)) return true;
  const t = terms(query);
  return t.length > 0 && t.every((w) => h.includes(` ${w}`) || h.includes(` ${w.replace(/s$/, "")}`));
}

export function queryCoverage(o: PageOutline, queries: PageQuery[], ownerOf: (query: string) => string | null = () => null): QueryCoverage[] {
  const heads = o.headings.map((h) => h.text).join(" \n ");
  return queries.slice(0, 15).map((q) => {
    const inTitle = mentions(o.title, q.query), inH1 = mentions(o.h1.join(" "), q.query), inHeadings = mentions(heads, q.query), inBody = mentions(o.text, q.query);
    const status = (inTitle || inH1 || inHeadings) && inBody ? "strong" : inBody || inHeadings ? "partial" : "missing";
    const owner = ownerOf(q.query);
    return { query: q.query, position: q.position, impressions: q.impressions, inTitle, inH1, inHeadings, inBody, status, ...(q.excluded ? { excluded: true } : {}), ...(owner ? { owner, linked: o.pageLinks.some((l) => addressOf(l.href) === addressOf(owner)) } : {}) };
  });
}

/** How well the page answers a search, in words. A search that is only in the title is not "not on the page". */
export function coverageWord(q: Pick<QueryCoverage, "status" | "inTitle" | "inH1" | "inBody">): { text: string; tone: "green" | "amber" | "red" } {
  if (q.status === "strong") return { text: "Covered", tone: "green" };
  if (q.status === "partial") return { text: q.inBody ? "Mentioned only" : "Only in a heading", tone: "amber" };
  return q.inTitle || q.inH1 ? { text: q.inH1 ? "Only in the main heading" : "Only in the title", tone: "amber" } : { text: "Not on the page", tone: "red" };
}

/** A suggestion made from the numbers alone that the page, now that it is read, follows already. */
export function alreadyDone(suggestion: string, coverage: QueryCoverage[]): boolean {
  const named = suggestion.match(/^(Cover|Answer|Strengthen the opening and headings around) “([^”]+)”/), q = named && coverage.find((c) => c.query.toLowerCase() === named[2].toLowerCase());
  return !!q && (q.status === "strong" || (named[1] === "Cover" && (q.inH1 || q.inHeadings)));
}

/** Evidence-only findings, most important first. Every finding names the fix. */
export function pageFindings(o: PageOutline, all: QueryCoverage[], pageType: "home" | "page" = "page"): PageFinding[] {
  const out: PageFinding[] = [];
  // Searches that belong to another page, or that the client leaves out, are not gaps on this one.
  const cov = all.filter((c) => !c.owner && !c.excluded), top = cov[0];
  for (const c of all.filter((x) => x.owner && !x.linked && !x.excluded).slice(0, 2)) out.push({ severity: "medium", area: "links", text: `“${c.query}” belongs to ${addressOf(c.owner!).replace(/^[^/]+/, "") || "/"}/ in your keyword map, and this page doesn't link there.`, fix: "Link to that page instead of covering it here." });
  const left = all.filter((c) => c.excluded && c.status === "missing" && c.impressions >= 30 && c.position <= 20);
  if (left.length) out.push({ severity: "low", area: "content", text: `${left.slice(0, 3).map((c) => `“${c.query}” (${c.impressions} views)`).join(", ")} ${left.length === 1 ? "is" : "are"} not on the page, and your keyword decisions leave ${left.length === 1 ? "it" : "them"} out, so no edit is suggested.`, fix: "To cover it, mark the search as Keep in Keyword Review." });
  if (/noindex/.test(o.robots)) out.push({ severity: "high", area: "search", text: "The page tells search engines not to index it (noindex).", fix: "Remove noindex if this page should rank." });
  if (!o.title) out.push({ severity: "high", area: "search", text: "No SEO title.", fix: "Add a title of 30–60 characters with the main search term." });
  else if (o.title.length > 65) out.push({ severity: "low", area: "search", text: `SEO title is ${o.title.length} characters and gets cut off in Google.`, fix: "Shorten it to 60 characters or less." });
  if (!o.description) out.push({ severity: "medium", area: "search", text: "No meta description.", fix: "Write a 120–155 character description that answers the main search." });
  if (top && !top.inTitle) out.push({ severity: "medium", area: "search", text: `The top search “${top.query}” (${top.impressions} impressions) is not in the SEO title.`, fix: "Work it into the title naturally." });
  if (!o.h1.length) out.push({ severity: "medium", area: "structure", text: "No H1 heading.", fix: "Add one H1 that states what the page offers." });
  else if (o.h1.length > 1) out.push({ severity: "low", area: "structure", text: `${o.h1.length} H1 headings.`, fix: "Keep one H1; make the others H2." });
  const missing = cov.filter((c) => c.status === "missing" && c.impressions >= 10);
  if (missing.length) out.push({ severity: missing.length >= 3 ? "high" : "medium", area: "content", text: `${missing.length} search${missing.length === 1 ? "" : "es"} with impressions ${missing.length === 1 ? "is" : "are"} not answered on the page: ${missing.slice(0, 4).map((m) => `“${m.query}”`).join(", ")}.`, fix: "Answer each one in its own section or FAQ, if it fits what the business offers." });
  const partial = cov.filter((c) => c.status === "partial" && c.impressions >= 10);
  if (partial.length) out.push({ severity: "low", area: "content", text: `${partial.length} search${partial.length === 1 ? " is" : "es are"} only mentioned in passing: ${partial.slice(0, 4).map((m) => `“${m.query}”`).join(", ")}.`, fix: "Give them a heading so the page clearly covers them." });
  const questions = cov.filter((c) => /^(how|what|why|which|when|where|can|does|is|are|do)\b/i.test(c.query) || c.query.trim().endsWith("?"));
  if (questions.length && !o.hasFaq) out.push({ severity: "medium", area: "content", text: `People ask questions (${questions.slice(0, 3).map((q) => `“${q.query}”`).join(", ")}) but the page has no FAQ.`, fix: "Add a short FAQ with direct 1–2 sentence answers." });
  if (o.imagesNoAlt > 0) out.push({ severity: "low", area: "media", text: `${o.imagesNoAlt} of ${o.imagesTotal} images have no alt text.`, fix: "Describe each image in a few words." });
  if (!o.schemaTypes.length) out.push({ severity: "low", area: "schema", text: "No structured data (schema).", fix: pageType === "home" ? "Add Organization or LocalBusiness schema." : "Add the schema that fits: Product, Service or Article." });
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/** 0–100: share of checks passed, weighted by severity. */
export function pageScore(f: PageFinding[]) { return Math.max(0, 100 - f.reduce((s, x) => s + (x.severity === "high" ? 20 : x.severity === "medium" ? 10 : 4), 0)); }
