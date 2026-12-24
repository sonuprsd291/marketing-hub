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
const types = (n: SchemaNode) => (Array.isArray(n["@type"]) ? n["@type"] : [n["@type"]]).map(String).filter((t) => t && t !== "undefined");
/** Every JSON-LD node on the page (arrays and @graph flattened). Broken blocks are counted, not thrown. */
export function extractJsonLd(html: string): { nodes: SchemaNode[]; broken: number; blocks: number } {
  const nodes: SchemaNode[] = [];
  let broken = 0, blocks = 0;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as SchemaNode;
    if (Array.isArray(o["@graph"])) (o["@graph"] as unknown[]).forEach(walk);
    if (o["@type"]) nodes.push(o);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    blocks++;
    try { walk(JSON.parse(m[1].trim())); } catch { broken++; }
  }
  return { nodes, broken, blocks };
}

/** Business types that are a LocalBusiness to Google, for city and branch pages. */
const LOCAL = ["LocalBusiness", "ProfessionalService", "Store", "Restaurant", "Hotel", "LodgingBusiness", "FoodEstablishment", "HealthAndBeautyBusiness", "HomeAndConstructionBusiness", "LegalService", "FinancialService", "RealEstateAgent", "TravelAgency", "MedicalBusiness", "MedicalClinic", "Dentist", "AutoRepair", "ElectronicsStore"];
const ORG = ["Organization", "LocalBusiness", "Corporation", "OnlineStore", "Store", "ProfessionalService"];
export const EXPECTED_SCHEMA: Record<string, string[]> = {
  home: ["WebPage|WebSite", "Organization|LocalBusiness"], service: ["Service", "BreadcrumbList"], location: ["Service|LocalBusiness", "BreadcrumbList"],
  product: ["Product", "BreadcrumbList"], category: ["BreadcrumbList"], blog: ["BlogPosting|Article", "BreadcrumbList"], comparison: ["BreadcrumbList"],
  faq: ["FAQPage"], about: ["Organization|LocalBusiness"], contact: [], other: [],
};
export type SchemaFinding = { severity: "high" | "medium" | "low"; text: string };
/** Letters and digits only, so links, bold text, quote styles and spacing inside an answer don't read as a different answer. */
const bare = (s: unknown) => dec(dec(String(s ?? "")).replace(/<[^>]+>/g, " ")).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const pageText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(head|script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ");

/** SOP step 9 rules: one Organization, no placeholders, no fake ratings, FAQ word for word, right URLs, expected types. */
export function schemaAudit(html: string, o: { url: string; pageType: string; visibleFaq: { q: string; a: string }[] }): { types: string[]; findings: SchemaFinding[] } {
  const { nodes, broken } = extractJsonLd(html);
  const f: SchemaFinding[] = [];
  const all = nodes.flatMap(types);
  if (broken) f.push({ severity: "high", text: `${broken} structured-data block${broken === 1 ? " is" : "s are"} not valid JSON.` });
  const orgs = nodes.filter((n) => types(n).some((t) => ORG.includes(t)));
  // A city page may describe its branch as well as the one site-wide Organization.
  const orgKeys = new Set(orgs.filter((n) => o.pageType !== "location" || !types(n).some((t) => LOCAL.includes(t))).map((n) => String(n["@id"] ?? n.name ?? "")));
  if (orgKeys.size > 1) f.push({ severity: "high", text: `${orgKeys.size} different Organization nodes (${[...orgKeys].slice(0, 3).join(", ")}). Keep one with a single #organization @id.` });
  const raw = html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi)?.join(" ") ?? "";
  if (/REPLACE_WITH|YOUR_|example\.com|lorem ipsum|\{\{/i.test(raw)) f.push({ severity: "high", text: "Placeholder text in the schema (REPLACE_WITH, YOUR_…, example.com)." });
  for (const n of nodes) {
    const t = types(n);
    if ((n.aggregateRating || n.review) && t.some((x) => ["Product", "Service", ...ORG].includes(x))) f.push({ severity: "high", text: `${t[0]} has ${n.aggregateRating ? "aggregateRating" : "reviews"}: remove it unless it comes from real, visible reviews.` });
    if (t.includes("Product") && !n.offers) f.push({ severity: "medium", text: "Product without offers: add real offers or leave Product schema out." });
    if (t.some((x) => ["BlogPosting", "Article", "WebPage"].includes(x))) {
      const u = String(n.url ?? n.mainEntityOfPage ?? "");
      if (u && /^https?:/.test(u) && u.replace(/\/+$/, "") !== o.url.replace(/[?#].*$/, "").replace(/\/+$/, "")) f.push({ severity: "medium", text: `${t[0]} points to another URL (${u}).` });
    }
    if (t.includes("FAQPage")) {
      const qs = (Array.isArray(n.mainEntity) ? n.mainEntity : [n.mainEntity]).filter(Boolean) as SchemaNode[];
      const shown = [bare(pageText(html)), ...o.visibleFaq.flatMap((x) => [bare(x.q), bare(x.a)])], onPage = (v: unknown) => { const b = bare(v); return b.length > 0 && shown.some((t) => t.includes(b)); };
      const missing = qs.filter((q) => !onPage(q.name));
      const differs = qs.filter((q) => onPage(q.name) && !onPage((q.acceptedAnswer as SchemaNode | undefined)?.text));
      if (missing.length) f.push({ severity: "high", text: `${missing.length} FAQPage question${missing.length === 1 ? " is" : "s are"} not on the page word for word (e.g. “${String(missing[0].name ?? "").slice(0, 80)}”).` });
      if (differs.length) f.push({ severity: "medium", text: `${differs.length} FAQPage answer${differs.length === 1 ? " differs" : "s differ"} from the visible answer (e.g. “${dec(String(differs[0].name ?? "")).slice(0, 80)}”).` });
    }
    const id = String(n["@id"] ?? "");
    if (id.startsWith("http")) { try { if (new URL(id).host.replace(/^www\./, "") !== new URL(o.url).host.replace(/^www\./, "")) f.push({ severity: "medium", text: `@id on another domain: ${id}` }); } catch { /* not a URL */ } }
  }
  if (o.visibleFaq.length >= 3 && !all.includes("FAQPage")) f.push({ severity: "low", text: "The page has a visible FAQ but no FAQPage schema." });
  for (const need of EXPECTED_SCHEMA[o.pageType] ?? []) if (!need.split("|").some((t) => all.includes(t) || (t === "LocalBusiness" && all.some((x) => LOCAL.includes(x))))) f.push({ severity: "medium", text: `Missing ${need.replace("|", " or ")} schema for a ${o.pageType} page.` });
  const rank = { high: 0, medium: 1, low: 2 };
  return { types: [...new Set(all)], findings: f.sort((a, b) => rank[a.severity] - rank[b.severity]) };
}

export type SchemaInput = {
  pageType: string; url: string; name: string; description: string; siteUrl: string; orgName: string;
  areaServed?: string[]; serviceType?: string; faq?: { q: string; a: string }[];
  breadcrumbs?: { name: string; url: string }[]; author?: string | null; datePublished?: string | null; dateModified?: string | null; image?: string | null;
};
/** JSON-LD built only from facts on the page and in the profile (no ratings, prices or awards). Referenced to one Organization @id. */
export function buildSchema(s: SchemaInput): Record<string, unknown> {
  const site = s.siteUrl.replace(/\/+$/, ""), org = { "@id": `${site}/#organization` };
  const graph: Record<string, unknown>[] = [];
  if (s.breadcrumbs?.length) graph.push({ "@type": "BreadcrumbList", "@id": `${s.url}#breadcrumb`, itemListElement: s.breadcrumbs.map((b, i) => ({ "@type": "ListItem", position: i + 1, name: b.name, item: b.url })) });
  if (s.pageType === "service" || s.pageType === "location") graph.push({ "@type": "Service", "@id": `${s.url}#service`, name: s.name, description: s.description, provider: org, ...(s.areaServed?.length ? { areaServed: s.areaServed } : {}), ...(s.serviceType ? { serviceType: s.serviceType } : {}), url: s.url });
  if (s.pageType === "blog") graph.push({ "@type": "BlogPosting", "@id": `${s.url}#article`, headline: s.name, description: s.description, mainEntityOfPage: s.url, publisher: org, ...(s.author ? { author: { "@type": "Person", name: s.author } } : { author: org }), ...(s.datePublished ? { datePublished: s.datePublished } : {}), ...(s.dateModified ? { dateModified: s.dateModified } : {}), ...(s.image ? { image: s.image } : {}) });
  if (s.pageType === "home") graph.push({ "@type": "WebPage", "@id": `${s.url}#webpage`, url: s.url, name: s.name, about: org, isPartOf: { "@id": `${site}/#website` } });
  if (s.faq?.length) graph.push({ "@type": "FAQPage", "@id": `${s.url}#faq`, mainEntity: s.faq.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })) });
  return { "@context": "https://schema.org", "@graph": graph };
}

/** The one site-wide Organization node (SOP: one @id, logo, contact, address, sameAs to every profile). */
export function organizationSchema(o: { siteUrl: string; name: string; logo?: string | null; phone?: string | null; email?: string | null; address?: string | null; sameAs: string[]; local?: boolean }) {
  const site = o.siteUrl.replace(/\/+$/, "");
  return { "@context": "https://schema.org", "@graph": [
    { "@type": o.local ? "LocalBusiness" : "Organization", "@id": `${site}/#organization`, name: o.name, url: `${site}/`, ...(o.logo ? { logo: o.logo } : {}), ...(o.phone ? { telephone: o.phone } : {}), ...(o.email ? { email: o.email } : {}), ...(o.address ? { address: o.address } : {}), ...(o.sameAs.length ? { sameAs: o.sameAs } : {}) },
    { "@type": "WebSite", "@id": `${site}/#website`, url: `${site}/`, name: o.name, publisher: { "@id": `${site}/#organization` } },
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
