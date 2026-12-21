/**
 * SEO SOP steps 5, 6, 8 and the quality check before publishing: hidden queries behind each keyword, rich-content
 * structure, on-page standards and the publish checklist. Reads raw page HTML only (no fetching).
 * Pure (no server imports) so scripts/test-seo-sop-content.mjs can import it.
 */
import { outlinePage, mentions, type PageOutline } from "./page-analysis-rules";

// ─── Step 5: hidden queries ─────────────────────────────
export type QueryType = "what" | "who" | "how" | "cost" | "compare" | "trust" | "risk" | "logistics" | "next";
export const QUERY_TYPES: { key: QueryType; label: string; examples: string }[] = [
  { key: "what", label: "What", examples: "What is it? What is included?" },
  { key: "who", label: "Who", examples: "Who is it for? Who should not use it?" },
  { key: "how", label: "How", examples: "How does it work? How do I order? How long does it take?" },
  { key: "cost", label: "Cost", examples: "How much does it cost? What affects the price? Minimum order?" },
  { key: "compare", label: "Compare", examples: "How is it different from the alternatives? Which is better for me?" },
  { key: "trust", label: "Trust", examples: "Is it safe, legal, proven? Who else uses it?" },
  { key: "risk", label: "Risk", examples: "What can go wrong? What are the limits?" },
  { key: "logistics", label: "Logistics", examples: "Where do you deliver? Lead time? Support?" },
  { key: "next", label: "Next step", examples: "How do I get a quote or sample?" },
];
export const QUERY_TYPE_LABEL = Object.fromEntries(QUERY_TYPES.map((q) => [q.key, q.label])) as Record<QueryType, string>;
export type QuerySource = "paa" | "autocomplete" | "gsc" | "ai" | "competitor" | "sales" | "forum" | "sop" | "manual";
export const QUERY_SOURCE_LABEL: Record<QuerySource, string> = { paa: "People Also Ask", autocomplete: "Google autocomplete", gsc: "Search Console", ai: "AI assistants", competitor: "Competitor pages", sales: "Sales & support", forum: "Forums & reviews", sop: "SOP checklist", manual: "Typed" };
export type Placement = "todo" | "h2" | "faq" | "open_fact" | "not_relevant";
export const PLACEMENT_LABEL: Record<Placement, string> = { todo: "To place", h2: "H2 section", faq: "FAQ", open_fact: "Open fact (ask client)", not_relevant: "Not relevant" };

/** The question type, from its words. */
export function queryType(q: string): QueryType {
  const s = ` ${q.toLowerCase()} `;
  if (/\b(price|cost|costs|rate|rates|cheap|expensive|budget|moq|minimum order|charges?|fees?|how much)\b/.test(s)) return "cost";
  if (/\b(vs|versus|difference|better|compare|alternative|or)\b/.test(s)) return "compare";
  if (/\b(safe|legal|certified|licen[cs]e|proven|genuine|trusted|reviews?|who else|clients|approved)\b/.test(s)) return "trust";
  if (/\b(risk|problem|disadvantage|cons|limit|wrong|side effects?|fail|damage)\b/.test(s)) return "risk";
  if (/\b(deliver|delivery|shipping|lead time|how long|support|warranty|area|location|where)\b/.test(s)) return "logistics";
  if (/\b(quote|sample|order|book|contact|enquir|buy|get started|apply)\b/.test(s)) return "next";
  if (/\b(who|for whom|suitable|best for)\b/.test(s)) return "who";
  if (/\b(how)\b/.test(s)) return "how";
  return "what";
}

/** The SOP question checklist for one service keyword: one or two per type, to keep or mark not relevant. */
export function sopQuestions(keyword: string, alternative?: string | null): { question: string; type: QueryType }[] {
  const k = keyword.trim();
  if (!k) return [];
  const qs: [string, QueryType][] = [
    [`What is ${k}?`, "what"], [`What is included in ${k}?`, "what"],
    [`Who is ${k} for?`, "who"],
    [`How does ${k} work?`, "how"], [`How do I order ${k}?`, "how"],
    [`How much does ${k} cost?`, "cost"], [`What affects the price of ${k}?`, "cost"], [`What is the minimum order for ${k}?`, "cost"],
    [alternative ? `${k} vs ${alternative}: which is better?` : `How is ${k} different from the alternatives?`, "compare"],
    [`Is ${k} safe and reliable? Who else uses it?`, "trust"],
    [`What are the limits of ${k}?`, "risk"],
    [`Where do you deliver ${k}, and how long does it take?`, "logistics"],
    [`How do I get a quote or sample for ${k}?`, "next"],
  ];
  return qs.map(([question, type]) => ({ question, type }));
}

/** Autocomplete prompts that surface the questions buyers type (free: Google's suggestion service). */
export const autocompletePrompts = (keyword: string) => [keyword, `${keyword} price`, `${keyword} vs`, `how ${keyword}`, `what ${keyword}`, `is ${keyword}`, `${keyword} for`, `${keyword} near`];

/** Reads Google's suggestion response (["q", ["s1", "s2"…], …]). Unknown shapes give nothing. */
export function parseAutocomplete(raw: unknown): string[] {
  if (!Array.isArray(raw) || !Array.isArray(raw[1])) return [];
  return [...new Set((raw[1] as unknown[]).map((s) => (typeof s === "string" ? s : Array.isArray(s) && typeof s[0] === "string" ? s[0] : "")).map((s) => s.replace(/<[^>]+>/g, "").trim().toLowerCase()).filter((s) => s.length > 2 && s.length <= 120))];
}
export const isQuestionText = (q: string) => /^(how|what|why|which|when|where|who|can|does|do|is|are|should|will)\b/i.test(q.trim()) || q.trim().endsWith("?");
export const asQuestion = (q: string) => { const t = q.trim().replace(/\s+/g, " "); const s = t.charAt(0).toUpperCase() + t.slice(1); return isQuestionText(t) && !s.endsWith("?") ? `${s}?` : s; };

export type HiddenQuery = { question: string; type: QueryType; source: QuerySource; placement: Placement; answered: boolean };
export type TypeCoverage = { type: QueryType; label: string; total: number; placed: number; answered: number; notRelevant: boolean; status: "covered" | "partial" | "missing" | "not_relevant" };
/** Every query type covered or marked not relevant (SOP step 5 checklist). */
export function typeCoverage(qs: HiddenQuery[]): TypeCoverage[] {
  return QUERY_TYPES.map(({ key, label }) => {
    const mine = qs.filter((q) => q.type === key), live = mine.filter((q) => q.placement !== "not_relevant");
    const answered = live.filter((q) => q.answered || q.placement === "open_fact").length, placed = live.filter((q) => q.placement !== "todo").length;
    const notRelevant = mine.length > 0 && live.length === 0;
    const status = notRelevant ? "not_relevant" : live.length && answered === live.length ? "covered" : answered || placed ? "partial" : "missing";
    return { type: key, label, total: mine.length, placed, answered, notRelevant, status };
  });
}
/** Questions answered on the live page: in a heading, or every key word in the text. */
export function answeredOnPage(question: string, o: Pick<PageOutline, "headings" | "text">) {
  const q = question.replace(/\?$/, "").replace(/^(what|how|who|why|is|are|can|does|do|where|which)\s+(is|are|does|do|much|long|the|a)?\s*/i, "");
  return o.headings.some((h) => mentions(h.text, q)) || mentions(o.text, q);
}

// ─── Page facts (what the SOP checks on a page) ─────────
const strip = (h: string) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((v) => v !== undefined);
const host = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return ""; } };
const pathOf = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, "") || "/"; } catch { return u; } };

export type Section = { heading: string; level: number; firstParagraph: string; words: number };
export type PageFacts = PageOutline & {
  url: string;
  titleCount: number; metaCount: number; h1Count: number;
  ogTitle: string; ogDescription: string; ogImage: string;
  first100: string; sections: Section[]; links: string[]; lists: number; tables: number;
  images: { src: string; alt: string; sized: boolean; lazy: boolean }[];
  faq: { q: string; a: string }[];
  updated: boolean; author: boolean; cta: boolean;
};

/** Everything the SOP looks at on one page, read from its HTML. */
export function pageFacts(html: string, url: string): PageFacts {
  const o = outlinePage(html, url);
  const head = html.slice(0, 200000);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const prop = (n: string) => { const t = metas.find((m) => (attr(m, "property") ?? attr(m, "name") ?? "").toLowerCase() === n); return t ? (attr(t, "content") ?? "").trim() : ""; };
  const body = html.replace(/^[\s\S]*?<body[^>]*>/i, "").replace(/<(header|nav|footer)\b[\s\S]*?<\/\1>/gi, " ");
  const main = /<(main|article)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(body)?.[2] ?? body;
  const text = strip(main);
  const sections: Section[] = [];
  const re = /<h([23])\b[^>]*>([\s\S]*?)<\/h\1>([\s\S]*?)(?=<h[1-3]\b|$)/gi;
  for (const m of main.matchAll(re)) {
    const p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(m[3]);
    const first = strip(p ? p[1] : m[3]).slice(0, 600);
    sections.push({ heading: strip(m[2]), level: Number(m[1]), firstParagraph: first, words: first.split(/\s+/).filter(Boolean).length });
    if (sections.length >= 60) break;
  }
  const self = host(url);
  const links = [...new Set([...main.matchAll(/<a\b[^>]*>/gi)].map((m) => attr(m[0], "href") ?? "").flatMap((h) => { if (!h || /^(#|mailto:|tel:|javascript:)/i.test(h)) return []; try { const u = new URL(h, url); return host(u.toString()) === self ? [u.toString().replace(/#.*$/, "")] : []; } catch { return []; } }))];
  const images = [...main.matchAll(/<img\b[^>]*>/gi)].map((m) => ({ src: attr(m[0], "src") ?? attr(m[0], "data-src") ?? "", alt: (attr(m[0], "alt") ?? "").trim(), sized: Boolean(attr(m[0], "width") && attr(m[0], "height")), lazy: (attr(m[0], "loading") ?? "").toLowerCase() === "lazy" || /lazy/i.test(attr(m[0], "class") ?? "") })).slice(0, 80);
  // Visible FAQ: question headings (or <dt>/<summary>) with the text that follows.
  const faq: { q: string; a: string }[] = [];
  for (const s of sections) if (s.heading.trim().endsWith("?")) faq.push({ q: s.heading, a: s.firstParagraph });
  for (const m of main.matchAll(/<(summary|dt)\b[^>]*>([\s\S]*?)<\/\1>\s*(?:<\/?[^>]+>\s*)*([\s\S]*?)<\/(details|dd)>/gi)) { const q = strip(m[2]); if (q.endsWith("?") && !faq.some((f) => f.q === q)) faq.push({ q, a: strip(m[3]).slice(0, 600) }); }
  const ctaRe = /\b(get a quote|request a quote|enquire|enquiry|contact us|call (us|now)|whatsapp|book|order now|get started|request (a )?sample|send enquiry|talk to)\b/i;
  return {
    ...o, url,
    titleCount: (head.match(/<title[\s>]/gi) ?? []).length,
    metaCount: metas.filter((m) => (attr(m, "name") ?? "").toLowerCase() === "description").length,
    h1Count: o.h1.length,
    ogTitle: prop("og:title"), ogDescription: prop("og:description"), ogImage: prop("og:image"),
    first100: text.split(/\s+/).slice(0, 100).join(" "),
    sections, links, lists: (main.match(/<(ul|ol)\b/gi) ?? []).length, tables: (main.match(/<table\b/gi) ?? []).length, images, faq,
    updated: /"dateModified"|article:modified_time|\b(updated|last updated|modified)\b/i.test(html),
    author: /"author"|rel=["']author|\bby\s+[A-Z][a-z]+/i.test(html),
    cta: ctaRe.test(text),
  };
}

// ─── Step 8: on-page standards ──────────────────────────
export type Check = { key: string; label: string; ok: boolean; level: "must" | "should"; detail: string };
const c = (key: string, label: string, ok: boolean, detail: string, level: "must" | "should" = "must"): Check => ({ key, label, ok, level, detail });

/** The SOP step 8 table for one page and its primary keyword. */
export function onPageChecks(f: PageFacts, primary: string): Check[] {
  const t = f.title, d = f.description, kw = primary.trim();
  const titleStart = kw ? mentions(t.split(/[|–—-]/)[0] ?? "", kw) : true;
  return [
    c("title_length", "Title 50–60 characters", t.length >= 50 && t.length <= 60, t ? `${t.length} characters: “${t}”` : "No title", "should"),
    c("title_keyword", "Primary keyword first in the title", Boolean(t) && titleStart, kw ? (titleStart ? "Primary keyword leads the title" : `“${kw}” is not at the start of the title`) : "No primary keyword set"),
    c("title_one", "Exactly one title", f.titleCount === 1, `${f.titleCount} title tags`),
    c("meta_length", "Meta description 140–160 characters", d.length >= 140 && d.length <= 160, d ? `${d.length} characters` : "No meta description", "should"),
    c("meta_one", "Exactly one meta description", f.metaCount === 1, `${f.metaCount} meta description tags (theme + SEO plugin both printing one?)`),
    c("h1_one", "One H1", f.h1Count === 1, `${f.h1Count} H1 headings${f.h1Count > 1 ? `: ${f.h1.slice(0, 3).map((h) => `“${h}”`).join(", ")}` : ""}`),
    c("h1_keyword", "H1 contains the primary keyword", !kw || f.h1.some((h) => mentions(h, kw)), f.h1[0] ? `H1: “${f.h1[0]}”` : "No H1"),
    c("first100", "Primary keyword and a direct answer in the first 100 words", !kw || mentions(f.first100, kw), kw ? (mentions(f.first100, kw) ? "Found in the opening" : "Not in the first 100 words") : ""),
    c("h2_keyword", "Primary keyword in at least one H2", !kw || f.sections.some((s) => s.level === 2 && mentions(s.heading, kw)), `${f.sections.filter((s) => s.level === 2).length} H2 headings`, "should"),
    c("url", "Short, lowercase, hyphenated URL", /^\/[a-z0-9/-]*$/.test(pathOf(f.url)) && pathOf(f.url).length <= 75, pathOf(f.url), "should"),
    c("canonical", "Self-referencing canonical", !!f.canonical && pathOf(new URL(f.canonical, f.url).toString()) === pathOf(f.url), f.canonical ? `Canonical: ${f.canonical}` : "No canonical tag"),
    c("og", "Open Graph title, description and image", Boolean(f.ogTitle && f.ogDescription && f.ogImage), [f.ogTitle ? "" : "og:title", f.ogDescription ? "" : "og:description", f.ogImage ? "" : "og:image"].filter(Boolean).join(", ") ? `Missing ${[f.ogTitle ? "" : "og:title", f.ogDescription ? "" : "og:description", f.ogImage ? "" : "og:image"].filter(Boolean).join(", ")}` : "All set", "should"),
    c("alt", "Every image has alt text", f.images.every((i) => i.alt), `${f.images.filter((i) => !i.alt).length} of ${f.images.length} images without alt text`),
    c("img_size", "Images have width and height", f.images.every((i) => i.sized), `${f.images.filter((i) => !i.sized).length} images without a set size`, "should"),
    c("links", "Links to other pages of the site", f.links.length >= 3, `${f.links.length} internal links in the content`, "should"),
    c("cta", "Call to action on the page", f.cta, f.cta ? "Quote / contact / call wording found" : "No quote, call or contact wording found"),
    c("noindex", "Indexable (no noindex)", !/noindex/i.test(f.robots), f.robots ? `robots: ${f.robots}` : "No robots meta"),
  ];
}

// ─── Step 6 + 7: rich content and answer-first ──────────
/** Sections that open with a self-contained answer of about 40–60 words (assistants quote these). */
export function answerFirst(f: PageFacts) {
  const h2 = f.sections.filter((s) => s.level === 2 && !/\b(faq|frequently asked|related|contact)\b/i.test(s.heading));
  const good = h2.filter((s) => s.words >= 25 && s.words <= 80);
  return { sections: h2.length, good: good.length, weak: h2.filter((s) => !(s.words >= 25 && s.words <= 80)).map((s) => s.heading).slice(0, 8) };
}

/** Rich-content structure of a service page (SOP step 6), what is there and what is missing. */
export function richContentChecks(f: PageFacts, o: { primary: string; pageType: string; pillarUrl?: string | null; contactUrl?: string | null }): Check[] {
  const af = answerFirst(f), isBlog = o.pageType === "blog";
  const linksTo = (u?: string | null) => !u || f.links.some((l) => pathOf(l) === pathOf(u));
  return [
    c("answer_open", "Answer-first opening", !o.primary || mentions(f.first100, o.primary), "The first one or two sentences say what it is, who it is for and the main benefit"),
    c("key_facts", isBlog ? "FACTS paragraph about the business" : "Key facts block (4–6 facts)", f.lists + f.tables > 0, `${f.lists} lists, ${f.tables} tables on the page`),
    c("sections", "A section per hidden query (H2 each)", f.sections.filter((s) => s.level === 2).length >= 4, `${f.sections.filter((s) => s.level === 2).length} H2 sections`),
    c("answer_first", "Sections open with a 40–60 word answer", af.sections > 0 && af.good / af.sections >= 0.6, af.sections ? `${af.good} of ${af.sections} sections open with a short self-contained answer` : "No H2 sections", "should"),
    c("how", isBlog ? "“Order / get started” section linking to the service" : "How it works / how to order (numbered steps)", isBlog ? linksTo(o.pillarUrl) : f.sections.some((s) => /\b(how (it works|to order|we work)|process|steps)\b/i.test(s.heading)), isBlog ? (linksTo(o.pillarUrl) ? "Links to the service page" : "No link to the service page") : "A section with the ordering steps"),
    c("compare", "Comparison table against the alternatives", f.tables > 0 || f.sections.some((s) => /\b(vs|compare|comparison|difference)\b/i.test(s.heading)), `${f.tables} tables`, isBlog ? "should" : "must"),
    c("faq", "FAQ (5–10 short questions)", f.faq.length >= 5 && f.faq.length <= 12, `${f.faq.length} visible FAQ questions`),
    c("pillar_link", "Links to its pillar and to contact", linksTo(o.pillarUrl) && linksTo(o.contactUrl), [linksTo(o.pillarUrl) ? "" : "no link to the pillar page", linksTo(o.contactUrl) ? "" : "no link to contact"].filter(Boolean).join(", ") || "Both linked"),
    c("eeat", "Shows who wrote it and when it was updated", f.updated && (!isBlog || f.author), [f.updated ? "" : "no updated date", isBlog && !f.author ? "no author" : ""].filter(Boolean).join(", ") || "Author and date found", "should"),
    c("cta", "Call to action: quote, sample, call or form", f.cta, f.cta ? "Found" : "Missing"),
  ];
}

// ─── Off-offer wording and unproven claims ──────────────
export type WordingHit = { word: string; kind: "off_offer" | "banned" | "claim"; excerpt: string };
const DEFAULT_CLAIMS = ["certified", "guaranteed", "100%", "no.1", "no 1", "number one", "best in", "award-winning", "award winning", "free from", "clinically proven"];
/** Off-offer words (bulk, wholesale, DIY when not offered), banned wording and claims the profile doesn't prove. */
export function wordingHits(text: string, o: { offOffer: string[]; banned: string[]; proof: string }): WordingHit[] {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ")} `, proof = o.proof.toLowerCase();
  const out: WordingHit[] = [];
  const find = (w: string, kind: WordingHit["kind"]) => {
    const word = w.trim().toLowerCase();
    if (word.length < 3 || out.some((x) => x.word === word)) return;
    const i = t.search(new RegExp(`[^a-z0-9]${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z0-9]`));
    if (i >= 0) out.push({ word, kind, excerpt: t.slice(Math.max(0, i - 50), i + word.length + 50).trim() });
  };
  for (const w of o.offOffer) find(w, "off_offer");
  for (const w of o.banned) find(w, "banned");
  for (const w of DEFAULT_CLAIMS) if (!proof.includes(w)) find(w, "claim");
  return out;
}
/** Words from a profile field ("Never say or do", "What you never sell"): short items only, not sentences. */
export function profileWords(raw: string | null | undefined) {
  return [...new Set(String(raw ?? "").split(/[\n,;]+/).map((s) => s.replace(/^(never|no|don't|do not)\s+(say|mention|claim|use|sell)\s+/i, "").replace(/[.“”"]/g, "").trim().toLowerCase()).filter((s) => s.length >= 3 && s.split(" ").length <= 4))].slice(0, 40);
}

// ─── Quality check before publishing ────────────────────
export type QualityInput = {
  facts: PageFacts | null; primary: string; pageType: string;
  hiddenQueries: HiddenQuery[]; wording: WordingHit[];
  schemaOk: boolean | null; changesApproved: boolean; backupTaken: boolean;
  live: { http200: boolean; indexingSubmitted: boolean } | null;
  pillarUrl?: string | null; contactUrl?: string | null;
};
/** The SOP's "Quality check before publishing" list, each item passed or not with what was found. */
export function qualityChecklist(q: QualityInput): Check[] {
  const f = q.facts, kw = q.primary;
  const inAll = f ? [mentions(f.title, kw), f.h1.some((h) => mentions(h, kw)), mentions(f.first100, kw), f.sections.some((s) => s.level === 2 && mentions(s.heading, kw))] : [];
  const live = q.hiddenQueries.filter((h) => h.placement !== "not_relevant"), open = live.filter((h) => !h.answered && h.placement !== "open_fact");
  const rich = f ? richContentChecks(f, { primary: kw, pageType: q.pageType, pillarUrl: q.pillarUrl, contactUrl: q.contactUrl }) : [];
  const ok = (k: string) => rich.find((r) => r.key === k)?.ok ?? false;
  return [
    c("keyword", "Primary keyword in title, H1, first 100 words and one H2", !!f && !!kw && inAll.every(Boolean), !f ? "Page not read yet" : !kw ? "No primary keyword" : `${inAll.filter(Boolean).length} of 4 places`),
    c("queries", "Every hidden query answered or logged as an open fact", live.length > 0 && open.length === 0, live.length ? `${open.length} of ${live.length} still unanswered` : "No hidden queries listed yet"),
    c("wording", "No invented facts, banned claims or off-offer wording", !!f && q.wording.length === 0, !f ? "Page not read yet" : q.wording.length ? q.wording.slice(0, 4).map((w) => `“${w.word}”`).join(", ") : "Nothing found"),
    c("answer_first", "Answer-first opening and key facts block", !!f && ok("answer_open") && ok("key_facts"), !f ? "Page not read yet" : `${ok("answer_open") ? "opening ok" : "opening misses the keyword"}, ${ok("key_facts") ? "facts block found" : "no facts list or table"}`),
    c("links", "Internal links to pillar, related pages and contact", !!f && ok("pillar_link") && f.links.length >= 3, f ? `${f.links.length} internal links${ok("pillar_link") ? "" : "; pillar or contact link missing"}` : "Page not read yet"),
    c("images", "Images have alt text; featured image set", !!f && f.images.every((i) => i.alt) && Boolean(f.ogImage), f ? `${f.images.filter((i) => !i.alt).length} without alt${f.ogImage ? "" : "; no featured/OG image"}` : "Page not read yet"),
    c("schema", "Schema valid and matching the visible page", q.schemaOk === true, q.schemaOk === null ? "Schema not checked yet" : q.schemaOk ? "No errors" : "Schema has problems: see the schema check"),
    c("approved", "Current → Proposed table approved; backup taken", q.changesApproved && q.backupTaken, `${q.changesApproved ? "approved" : "not approved yet"}, ${q.backupTaken ? "backup kept" : "no backup yet"}`),
    c("after", "After publishing: live check, indexing submitted, status updated", !!q.live && q.live.http200 && q.live.indexingSubmitted, q.live ? `${q.live.http200 ? "returns 200" : "not 200"}, ${q.live.indexingSubmitted ? "indexing submitted" : "indexing not submitted"}` : "Not published yet"),
  ];
}
export const passed = (checks: Check[]) => ({ ok: checks.filter((x) => x.ok).length, total: checks.length, mustFail: checks.filter((x) => !x.ok && x.level === "must").length });
