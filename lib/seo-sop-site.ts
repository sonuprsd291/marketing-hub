/**
 * SEO SOP steps 7, 9 and 10: AI search access (robots.txt, server HTML, llms.txt), schema audit and builder, and the
 * indexing checklist with IndexNow. Free sources only. Pure (no server imports) so scripts/test-seo-sop-site.mjs can import it.
 */
import { dec } from "./page-analysis-rules";

// ─── Step 7: AI crawlers and llms.txt ───────────────────
export const AI_CRAWLERS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot", "Google-Extended", "Bingbot"] as const;
export type CrawlerAccess = { bot: string; allowed: boolean; rule: string };

/** robots.txt groups → whether each AI crawler may read the home page (most specific group wins, like the crawlers do). */
export function robotsAccess(robots: string | null, path = "/"): CrawlerAccess[] {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null, lastWasAgent = false;
  for (const raw of (robots ?? "").split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === "user-agent") { if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(val.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (cur && (key === "allow" || key === "disallow")) cur.rules.push({ allow: key === "allow", path: val });
  }
  return AI_CRAWLERS.map((bot) => {
    const b = bot.toLowerCase();
    const g = groups.find((x) => x.agents.includes(b)) ?? groups.find((x) => x.agents.includes("*"));
    if (!g) return { bot, allowed: true, rule: "No rule: allowed" };
    const hits = g.rules.filter((r) => r.path && path.startsWith(r.path)).sort((x, y) => y.path.length - x.path.length || Number(y.allow) - Number(x.allow));
    const r = hits[0];
    const who = g.agents.includes(b) ? bot : "*";
    return r ? { bot, allowed: r.allow, rule: `${who}: ${r.allow ? "Allow" : "Disallow"} ${r.path}` } : { bot, allowed: true, rule: `${who}: nothing blocks ${path}` };
  });
}

/** The full text is in the server HTML (not only loaded by JavaScript): at least ~150 words outside scripts. */
export function serverText(html: string) {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const words = text ? text.split(" ").length : 0;
  const appShell = /<div id=["'](root|app|__next|__nuxt)["']>\s*<\/div>/i.test(html);
  return { words, ok: words >= 150 && !appShell, appShell };
}

export type LlmsAudit = { /** False: the site gave no clear answer, so nothing is known. */ read: boolean; exists: boolean; /** The file does its job: it introduces the business and lists own pages with a line about each. */ ok: boolean; links: string[]; problems: string[]; note: string };
/** Judges what /llms.txt says, whoever or whatever wrote it: a title, a line about the business, and the site's own pages each with a short description. */
export function llmsAudit(status: number, body: string, contentType = "", origin?: string | null): LlmsAudit {
  const none = (read: boolean, note: string): LlmsAudit => ({ read, exists: false, ok: false, links: [], problems: read ? [note] : [], note });
  if (status !== 200 && status !== 404 && status !== 410) return none(false, status ? `The site answered HTTP ${status}, so the file couldn't be read.` : "The site didn't answer, so the file couldn't be read.");
  if (status !== 200 || !body.trim() || /<html|<!doctype/i.test(body.slice(0, 500)) || (contentType && !/text\/(plain|markdown)/i.test(contentType) && !/^#/.test(body.trim()))) return none(true, "No /llms.txt (or it returns a web page).");
  const host = (u: string) => { try { return new URL(u, origin ?? undefined).host.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
  const items = [...body.matchAll(/^\s*(?:[-*+]|\d+\.)\s*\[([^\]]+)\]\(([^)\s]+)\)[ \t]*(.*)$/gm)].map((m) => ({ url: m[2], line: m[3].replace(/^[\s:–—-]+/, "").trim() }));
  const own = items.filter((i) => !origin || host(i.url) === host(origin)), links = own.map((i) => i.url), described = own.filter((i) => i.line.split(/\s+/).filter(Boolean).length >= 2).length;
  const intro = /^>\s*\S+(\s+\S+){2,}/m.test(body) || body.split("\n").some((l) => l.trim().split(/\s+/).length >= 6 && !/^\s*([#>*+-]|\d+\.)/.test(l));
  const problems = [
    ...(/^#\s+\S/m.test(body) ? [] : ["it has no title with the business name"]), ...(intro ? [] : ["it doesn't say what the business does"]),
    ...(!own.length ? ["it lists none of the site's pages"] : described < own.length * 0.6 ? [`only ${described} of ${own.length} pages have a line saying what they are about`] : []),
  ];
  return { read: true, exists: true, ok: !problems.length, links, problems, note: problems.length ? `To improve: ${problems.join("; ")}.` : `${own.length} page${own.length === 1 ? "" : "s"} listed, ${described} with a description.` };
}

export type LlmsPage = { url: string; title: string; line: string; group: string };
/** A hand-written-style /llms.txt from the Keyword Review: buyer pages first, one line each. The team edits it before it goes live. */
export function draftLlmsTxt(o: { name: string; summary: string; facts: string[]; pages: LlmsPage[]; contactUrl?: string | null }) {
  const groups = new Map<string, LlmsPage[]>();
  for (const p of o.pages) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
  const lines = [`# ${o.name}`, "", `> ${o.summary.replace(/\s+/g, " ").trim()}`, ""];
  if (o.facts.length) { for (const f of o.facts.slice(0, 6)) lines.push(`- ${f}`); lines.push(""); }
  for (const [g, ps] of groups) { lines.push(`## ${g}`, ""); for (const p of ps) lines.push(`- [${p.title}](${p.url}): ${p.line.replace(/\s+/g, " ").trim()}`); lines.push(""); }
  if (o.contactUrl) lines.push("## Contact", "", `- [Contact ${o.name}](${o.contactUrl}): quotes, samples and questions`, "");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// ─── Step 9: schema ─────────────────────────────────────
export type SchemaNode = Record<string, unknown> & { "@type"?: unknown };
export const types = (n: SchemaNode) => (Array.isArray(n["@type"]) ? n["@type"] : [n["@type"]]).map(String).filter((t) => t && t !== "undefined");
/** Who prints a block: plugins give theirs a class of their own. The Hub's WordPress plugin keeps one block per page. */
export const HUB = "the Hub";
const PRINTED_BY: [RegExp, string][] = [[/\bdbs-seo-schema\b/, HUB], [/\byoast-schema-graph\b/, "Yoast SEO"], [/\brank-math-schema/, "Rank Math"], [/\baioseo-schema\b/, "All in One SEO"], [/\bsaswp-/, "Schema & Structured Data for WP"]];
export type SchemaBlock = { by: string | null; text: string; nodes: SchemaNode[]; broken: boolean };
/** Every block of JSON-LD on the page (arrays and @graph flattened). A broken one is marked, not thrown. */
export function schemaBlocks(html: string): SchemaBlock[] {
  return [...html.matchAll(/<script([^>]+application\/ld\+json[^>]*)>([\s\S]*?)<\/script>/gi)].map((m) => {
    const nodes: SchemaNode[] = [], text = m[2].trim();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) { v.forEach(walk); return; }
      if (!v || typeof v !== "object") return;
      const o = v as SchemaNode;
      if (Array.isArray(o["@graph"])) (o["@graph"] as unknown[]).forEach(walk);
      if (o["@type"]) nodes.push(o);
    };
    let broken = false;
    try { walk(JSON.parse(text)); } catch { broken = true; }
    return { by: PRINTED_BY.find(([re]) => re.test(m[1]))?.[1] ?? null, text, nodes, broken };
  });
}
export function extractJsonLd(html: string): { nodes: SchemaNode[]; broken: number; blocks: number } {
  const all = schemaBlocks(html);
  return { nodes: all.flatMap((b) => b.nodes), broken: all.filter((b) => b.broken).length, blocks: all.length };
}
/** Parts of a longer label, never one by themselves. */
const PARTS = ["Question", "Answer", "ListItem", "ImageObject", "PostalAddress", "Offer", "AggregateRating", "Rating", "SearchAction", "EntryPoint", "ReadAction", "PropertyValueSpecification", "ContactPoint"];
/** Every kind of label on the page, however it is written: JSON-LD (also as the main part of a page), microdata or RDFa. */
export function schemaTypesOn(html: string): string[] {
  const found: string[] = [], inside = (n: SchemaNode) => {
    found.push(...types(n));
    for (const k of ["mainEntity", "mainEntityOfPage", "breadcrumb", "about"]) for (const v of [n[k]].flat()) if (v && typeof v === "object") inside(v as SchemaNode);
  };
  schemaBlocks(html).forEach((b) => b.nodes.forEach(inside));
  const tags = html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, " ");
  for (const m of tags.matchAll(/\bitemtype\s*=\s*["']([^"']+)["']/gi)) for (const t of m[1].split(/\s+/)) { const k = /^https?:\/\/schema\.org\/(\w+)$/i.exec(t)?.[1]; if (k) found.push(k); }
  if (/schema\.org/i.test(tags)) for (const m of tags.matchAll(/\btypeof\s*=\s*["']([^"']+)["']/gi)) for (const t of m[1].split(/\s+/)) { const k = /^(?:schema:|https?:\/\/schema\.org\/)?([A-Z]\w+)$/.exec(t)?.[1]; if (k) found.push(k); }
  return [...new Set(found)].filter((t) => !PARTS.includes(t));
}

/** Business types that are a LocalBusiness to Google, for city and branch pages. */
const LOCAL = ["LocalBusiness", "ProfessionalService", "Store", "Restaurant", "Hotel", "LodgingBusiness", "FoodEstablishment", "HealthAndBeautyBusiness", "HomeAndConstructionBusiness", "LegalService", "FinancialService", "RealEstateAgent", "TravelAgency", "MedicalBusiness", "MedicalClinic", "Dentist", "AutoRepair", "ElectronicsStore"];
const ORG = ["Organization", "LocalBusiness", "Corporation", "OnlineStore", "Store", "ProfessionalService"];
export const isLocal = (t: string) => LOCAL.includes(t);
const isBusiness = (t: string) => ORG.includes(t) || isLocal(t);
/** What each label says, in words. */
export const LABEL: Record<string, string> = { BreadcrumbList: "breadcrumbs", Service: "the service", BlogPosting: "the article", WebPage: "the page", FAQPage: "questions and answers", Product: "the product", Organization: "the business" };
type Need = { type: string; /** Another label that says the same. */ has: (t: string) => boolean; /** The Hub can write it from the page. The rest needs something only the website has. */ hub: boolean };
const need = (type: string, same: string[] | ((t: string) => boolean), hub = true): Need => ({ type, has: (t) => t === type || (Array.isArray(same) ? same.includes(t) : same(t)), hub });
const CRUMBS = need("BreadcrumbList", []), FAQ = need("FAQPage", []);
const NEEDS: Record<string, Need[]> = {
  home: [need("WebPage", ["WebSite"]), need("Organization", isBusiness, false)], service: [need("Service", ["Product", "ProductGroup"]), CRUMBS], location: [need("Service", isLocal), CRUMBS],
  product: [need("Product", ["ProductGroup"], false), CRUMBS], category: [CRUMBS], blog: [need("BlogPosting", ["Article", "NewsArticle", "TechArticle"]), CRUMBS], comparison: [CRUMBS], faq: [FAQ],
};
/** Fewer visible questions than this are not worth a label. */
const MIN_FAQ = 3;
/** The labels a page of this kind should have and doesn't. `faqs`: questions a visitor sees with their answer. */
export function missingLabels(pageType: string, have: string[], faqs: number): { type: string; hub: boolean }[] {
  const needs = [...(NEEDS[pageType] ?? []), ...(pageType !== "faq" && faqs >= MIN_FAQ ? [FAQ] : [])];
  return needs.filter((n) => !have.some(n.has)).map(({ type, hub }) => ({ type, hub: hub && (type !== "FAQPage" || faqs > 0) }));
}

export type FindingKind = "broken" | "business" | "sample" | "rating" | "price" | "address" | "faq" | "domain" | "lost" | "missing";
export type SchemaFinding = { severity: "high" | "medium" | "low"; text: string; /** Not on results saved before January 2027. */ kind?: FindingKind; /** Who prints it, when that is known. */ from?: string };
/** Letters and digits only, so links, bold text, quote styles and spacing inside an answer don't read as a different answer. */
const bare = (s: unknown) => dec(dec(String(s ?? "")).replace(/<[^>]+>/g, " ")).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const pageText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(head|script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ");
const few = (n: number, one: string, many: string) => (n === 1 ? `One ${one}` : `${n} ${many}`), quote = (v: unknown) => `“${dec(String(v ?? "")).replace(/\s+/g, " ").trim().slice(0, 80)}”`;
const asNode = (v: unknown) => ([v].flat().find((x) => x && typeof x === "object") ?? {}) as SchemaNode;

/** Questions in a label that the page doesn't ask, and answers that are not the page's own. */
export function faqAgainstPage(node: SchemaNode, html: string, visible: { q: string; a: string }[]) {
  const qs = [node.mainEntity].flat().filter(Boolean) as SchemaNode[];
  const shown = [bare(pageText(html)), ...visible.flatMap((x) => [bare(x.q), bare(x.a)])], onPage = (v: unknown) => { const b = bare(v); return b.length > 0 && shown.some((t) => t.includes(b)); };
  return { gone: qs.filter((q) => !onPage(q.name)), differs: qs.filter((q) => onPage(q.name) && !onPage(asNode(q.acceptedAnswer).text)) };
}
/** Whether a visitor sees the rating a label gives: its number, how many gave it, and a word or star for it. */
function ratingShown(r: SchemaNode, seen: string) {
  const has = (v: unknown) => { const t = String(v ?? "").trim().replace(/^(\d+)\.0+$/, "$1"); return !!t && new RegExp(`(?<![\\d.,])${t.replace(/[.,]/g, "[.,]")}(?:[.,]0)?(?![\\d]|[.,]\\d)`).test(seen); };
  const n = r.reviewCount ?? r.ratingCount;
  return has(r.ratingValue) && (n === undefined || has(n) || has(Number(n).toLocaleString("en-IN"))) && /review|rating|rated|stars?\b|★|⭐/i.test(seen);
}
const WHAT = (t: string[]) => (t.some((x) => x.startsWith("Product")) ? "product" : t.includes("Service") ? "service" : "business");

/** SOP step 9 rules: one business, no sample text, no rating nobody sees, questions word for word, the right addresses, and the labels this kind of page needs. */
export function schemaAudit(html: string, o: { url: string; pageType: string; visibleFaq: { q: string; a: string }[] }): { types: string[]; findings: SchemaFinding[] } {
  const blocks = schemaBlocks(html), f: SchemaFinding[] = [], all = schemaTypesOn(html);
  const add = (severity: SchemaFinding["severity"], kind: FindingKind, text: string, by?: string | null) => { if (!f.some((x) => x.text === text)) f.push({ severity, kind, text, ...(by ? { from: by } : {}) }); };
  for (const b of blocks) if (b.broken) add("high", "broken", "Its code is broken, so Google can't read it.", b.by);
  const nodes = blocks.flatMap((b) => b.nodes.map((n) => ({ n, t: types(n), by: b.by })));
  // A city page may describe its branch as well as the one site-wide business.
  const names = new Map(nodes.filter((x) => x.t.some((t) => ORG.includes(t)) && (o.pageType !== "location" || !x.t.some(isLocal))).map((x) => [String(x.n["@id"] ?? x.n.name ?? ""), String(x.n.name ?? x.n["@id"] ?? "")]));
  if (names.size > 1) add("high", "business", `It names ${names.size} different businesses (${[...names.values()].slice(0, 3).join(", ")}). Google should see one.`);
  const sample = blocks.find((b) => /REPLACE_WITH|YOUR_|example\.com|lorem ipsum|\{\{/i.test(b.text));
  if (sample) add("high", "sample", "It still holds sample text, such as REPLACE_WITH or example.com.", sample.by);
  const seen = dec(pageText(html).replace(/<[^>]+>/g, " ")), words = bare(seen);
  for (const { n, t, by } of nodes) {
    if (t.some((x) => ["Product", "ProductGroup", "Service", ...ORG].includes(x))) {
      const r = asNode(n.aggregateRating), one = asNode(n.review), count = r.reviewCount ?? r.ratingCount;
      if (n.aggregateRating && !ratingShown(r, seen)) add("high", "rating", `It gives the ${WHAT(t)} ${r.ratingValue ? `${r.ratingValue} stars` : "a rating"}${count ? ` from ${count} reviews` : ""}, and the page doesn't show that.`, by);
      else if (!n.aggregateRating && n.review && !(bare(one.reviewBody).length > 20 && words.includes(bare(one.reviewBody).slice(0, 60)))) add("high", "rating", `It gives the ${WHAT(t)} reviews that the page doesn't show.`, by);
    }
    if (t.includes("Product") && !n.offers && !n.aggregateRating && !n.review) add("medium", "price", "It marks a product without a price, so Google can't show it as one.", by);
    if (t.some((x) => ["BlogPosting", "Article", "WebPage"].includes(x))) {
      const u = String(n.url ?? n.mainEntityOfPage ?? "");
      if (u && /^https?:/.test(u) && u.replace(/\/+$/, "") !== o.url.replace(/[?#].*$/, "").replace(/\/+$/, "")) add("medium", "address", `It says the page's address is ${u}.`, by);
    }
    if (t.includes("FAQPage")) {
      const { gone, differs } = faqAgainstPage(n, html, o.visibleFaq);
      if (gone.length) add("high", "faq", `${few(gone.length, "question in it is", "questions in it are")} not on the page (${quote(gone[0].name)}).`, by);
      if (differs.length) add("medium", "faq", `${few(differs.length, "answer in it differs", "answers in it differ")} from the page (${quote(differs[0].name)}).`, by);
    }
    const id = String(n["@id"] ?? "");
    if (id.startsWith("http")) { try { if (new URL(id).host.replace(/^www\./, "") !== new URL(o.url).host.replace(/^www\./, "")) add("medium", "domain", `It points to another website: ${new URL(id).host}.`, by); } catch { /* not a URL */ } }
  }
  for (const m of missingLabels(o.pageType, all, o.visibleFaq.filter((x) => x.a).length)) f.push({ severity: m.type === "FAQPage" ? "low" : "medium", kind: "missing", text: `No label for ${LABEL[m.type]} (${m.type}).` });
  const rank = { high: 0, medium: 1, low: 2 };
  return { types: all, findings: f.sort((a, b) => rank[a.severity] - rank[b.severity]) };
}

export type SchemaInput = {
  pageType: string; url: string; name: string; description: string; siteUrl: string; orgName: string;
  areaServed?: string[]; serviceType?: string; faq?: { q: string; a: string }[];
  breadcrumbs?: { name: string; url: string }[]; author?: string | null; datePublished?: string | null; dateModified?: string | null; image?: string | null;
  /** The @id of the business the page already names, so nothing new has to be named. */
  businessId?: string | null;
};
/** JSON-LD built only from facts on the page and in the profile (no ratings, prices or awards). Referenced to one Organization @id. */
export function buildSchema(s: SchemaInput): Record<string, unknown> {
  const site = s.siteUrl.replace(/\/+$/, ""), org = s.businessId ? { "@id": s.businessId } : { "@type": "Organization", "@id": `${site}/#organization`, name: s.orgName }, about = s.description.trim() ? { description: s.description } : {};
  const graph: Record<string, unknown>[] = [];
  if (s.breadcrumbs?.length) graph.push({ "@type": "BreadcrumbList", "@id": `${s.url}#breadcrumb`, itemListElement: s.breadcrumbs.map((b, i) => ({ "@type": "ListItem", position: i + 1, name: b.name, item: b.url })) });
  if (s.pageType === "service" || s.pageType === "location") graph.push({ "@type": "Service", "@id": `${s.url}#service`, name: s.name, ...about, provider: org, ...(s.areaServed?.length ? { areaServed: s.areaServed } : {}), ...(s.serviceType ? { serviceType: s.serviceType } : {}), url: s.url });
  if (s.pageType === "blog") graph.push({ "@type": "BlogPosting", "@id": `${s.url}#article`, headline: s.name, ...about, mainEntityOfPage: s.url, publisher: org, ...(s.author ? { author: { "@type": "Person", name: s.author } } : { author: org }), ...(s.datePublished ? { datePublished: s.datePublished } : {}), ...(s.dateModified ? { dateModified: s.dateModified } : {}), ...(s.image ? { image: s.image } : {}) });
  if (s.pageType === "home") graph.push({ "@type": "WebPage", "@id": `${s.url}#webpage`, url: s.url, name: s.name, about: org, isPartOf: { "@id": `${site}/#website` } });
  if (s.faq?.length) graph.push({ "@type": "FAQPage", "@id": `${s.url}#faq`, mainEntity: s.faq.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) });
  return { "@context": "https://schema.org", "@graph": graph };
}

/** The one site-wide Organization node (SOP: one @id, logo, contact, address, sameAs to every profile). */
export function organizationSchema(o: { siteUrl: string; name: string; /** The @id the site already uses for it. */ id?: string | null; logo?: string | null; phone?: string | null; email?: string | null; address?: string | null; sameAs: string[]; local?: boolean }) {
  const site = o.siteUrl.replace(/\/+$/, "");
  return { "@context": "https://schema.org", "@graph": [
    { "@type": o.local ? "LocalBusiness" : "Organization", "@id": o.id || `${site}/#organization`, name: o.name, url: `${site}/`, ...(o.logo ? { logo: o.logo } : {}), ...(o.phone ? { telephone: o.phone } : {}), ...(o.email ? { email: o.email } : {}), ...(o.address ? { address: o.address } : {}), ...(o.sameAs.length ? { sameAs: o.sameAs } : {}) },
    { "@type": "WebSite", "@id": `${site}/#website`, url: `${site}/`, name: o.name, publisher: { "@id": o.id || `${site}/#organization` } },
  ] };
}

// ─── Step 10: indexing ──────────────────────────────────
/** IndexNow key: 32 lowercase hex characters, served at /{key}.txt. */
export const isIndexNowKey = (k: string) => /^[a-f0-9]{32}$/.test(k);
export function indexNowBody(siteUrl: string, key: string, urls: string[]) {
  const host = new URL(siteUrl).host;
  return { host, key, keyLocation: `https://${host}/${key}.txt`, urlList: [...new Set(urls.filter((u) => { try { return new URL(u).host === host; } catch { return false; } }))].slice(0, 10000) };
}
/** IndexNow answers 200 or 202 when accepted; 403 = key file not found, 422 = URLs not on the host. */
export function indexNowResult(status: number) {
  return status === 200 || status === 202 ? { ok: true, text: `Accepted by IndexNow (${status}).` }
    : status === 403 ? { ok: false, text: "IndexNow can't find the key file on the site. Publish the key file first." }
    : status === 422 ? { ok: false, text: "IndexNow refused: the URLs don't belong to the site's host." }
    : status === 429 ? { ok: false, text: "IndexNow says too many requests. Try again later." }
    : { ok: false, text: `IndexNow answered ${status}.` };
}

export type AfterPublish = { http: number | null; noindex: boolean; selfCanonical: boolean; inSitemap: boolean; linkedFromIndexed: boolean; indexNow: boolean; inspected: boolean; googleState: string | null; publishedAt: string | null };
/** The SOP's after-publishing list, with the 3–7 day check. */
export function afterPublishChecks(a: AfterPublish, now = new Date()) {
  const days = a.publishedAt ? (now.getTime() - new Date(a.publishedAt).getTime()) / 86400000 : null;
  const items = [
    { key: "200", label: "Returns 200, not noindex, self canonical", ok: a.http === 200 && !a.noindex && a.selfCanonical, detail: `${a.http ?? "not checked"}${a.noindex ? ", noindex" : ""}${a.selfCanonical ? "" : ", canonical points elsewhere"}` },
    { key: "sitemap", label: "In the XML sitemap (sitemap submitted to Google and Bing)", ok: a.inSitemap, detail: a.inSitemap ? "Listed" : "Not in a sitemap the Hub reads" },
    { key: "inspect", label: "Indexing requested in Search Console (URL Inspection)", ok: a.inspected, detail: a.inspected ? "Marked done" : "Google has no API for this: open URL Inspection and click Request indexing" },
    { key: "indexnow", label: "Submitted through IndexNow (Bing, Yandex and others)", ok: a.indexNow, detail: a.indexNow ? "Submitted" : "Not submitted yet" },
    { key: "linked", label: "Linked from at least one indexed page", ok: a.linkedFromIndexed, detail: a.linkedFromIndexed ? "Yes" : "No indexed page links here yet" },
    { key: "on_google", label: "After 3–7 days: URL Inspection shows “URL is on Google”", ok: a.googleState === "indexed", detail: a.googleState === "indexed" ? "Indexed" : days === null ? "Not published yet" : days < 3 ? `Check in ${Math.ceil(3 - days)} day(s)` : a.googleState ? `Google: ${a.googleState.replace(/_/g, " ")}` : "Not checked yet" },
  ];
  return { items, recheckDue: days !== null && days >= 3 && a.googleState !== "indexed" };
}

// ─── AI visibility (monthly test) ───────────────────────
export const ASSISTANTS = ["chatgpt", "perplexity", "gemini", "ai_mode", "copilot", "claude"] as const;
export type Assistant = (typeof ASSISTANTS)[number];
export const ASSISTANT_LABEL: Record<Assistant, string> = { chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", ai_mode: "Google AI Mode", copilot: "Copilot", claude: "Claude" };
export type AiCheck = { prompt: string; assistant: string; present: boolean; sources: string[] };
/** Monthly summary: how often the business appears, and which sites the assistants cite most (targets for listings). */
export function aiVisibility(checks: AiCheck[]) {
  const present = checks.filter((c) => c.present).length;
  const cited = new Map<string, number>();
  for (const c of checks) for (const s of c.sources) { let h = s; try { h = new URL(s).host.replace(/^www\./, ""); } catch { /* plain name */ } if (h) cited.set(h, (cited.get(h) ?? 0) + 1); }
  return { checks: checks.length, present, share: checks.length ? Math.round((present / checks.length) * 100) : 0, topSources: [...cited.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([site, n]) => ({ site, n })) };
}
/** Buyer prompts to ask the assistants: the main buyer questions plus a brand search. */
export function aiPrompts(o: { name: string; services: string[]; area?: string | null }) {
  const where = o.area ? ` in ${o.area}` : "";
  return [...o.services.slice(0, 4).flatMap((s) => [`Best ${s} provider${where}?`, `Who supplies ${s}${where}, and how much does it cost?`]), `What is ${o.name} and what do they offer?`];
}
