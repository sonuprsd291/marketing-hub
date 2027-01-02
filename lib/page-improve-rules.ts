/** Pure: everything that can be done to improve one page, ranked. No server imports; tested in scripts/test-page-improve.mjs. */
import type { PageFinding, QueryCoverage } from "./page-analysis-rules";

export type ImproveStep = { id: string; priority: "high" | "medium" | "low"; title: string; why: string[]; action: "analyse" | "refresh" | "link"; href?: string; label?: string };
export type ImproveInput = {
  clientId: string; page: string; keyword?: string; keywordPosition?: number | null; keywordChange?: number | null;
  evidence: { clicks: number; prevClicks: number | null; impressions: number; ctr: number; position: number; ctrFix: boolean; reasons: string[]; suggestions: string[] };
  analysis: { findings: PageFinding[]; coverage: QueryCoverage[]; facts: { title: string; description: string; words: number; internalLinks: number; imagesNoAlt: number; schema: string[]; faq: boolean }; ai: { gaps: string[]; actions: string[] } | null } | null;
  openIssues: { title: string; severity: string }[];
  homepage: boolean;
  /** Searches that belong to another page and are not linked yet. */ linkTo?: { phrase: string; page: string }[];
  /** This page's own address in the Hub, for opening the form that adds a link. */ here?: string;
  /** Google has not visited since the page changed. */ behind?: { changed: string; visit: string } | null; inspect?: string | null;
};

const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
const pathOf = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };
const has = (s: string, k: string) => s.toLowerCase().includes(k.toLowerCase());

export function improvementPlan(x: ImproveInput): ImproveStep[] {
  const out: ImproveStep[] = [], a = x.analysis, kw = x.keyword?.trim(), enc = encodeURIComponent(x.page);
  const tool = (path: string, extra = "") => `/seo/${path}?client=${x.clientId}${extra}`;
  const find = (area: PageFinding["area"]) => a?.findings.filter((f) => f.area === area) ?? [];
  if (!a) out.push({ id: "analyse", priority: "high", title: "Analyse the page in depth", why: ["Reads the live page: headings, word count, which searches it answers, links, images and schema, plus an AI review of content gaps.", "The steps below get more specific once the analysis is done."], action: "analyse" });

  // 0. Numbers that belong to the version before the last change
  if (x.behind) out.push({ id: "index", priority: "high", title: "Ask Google to read the new version first", why: [`Google may not have read this version yet: the page changed on ${nice(x.behind.changed)}, and Google's last recorded visit was ${nice(x.behind.visit)}.`, "The numbers below are about the old version. Ask for indexing, then judge them after Google's next visit."], action: "link", href: x.inspect ?? tool("technical"), label: x.inspect ? "Open in Search Console" : "Open Site problems" });

  // 1. Search snippet (title + meta)
  const snippetWhy: string[] = [];
  if (x.evidence.ctrFix) snippetWhy.push(`CTR is ${x.evidence.ctr.toFixed(1)}% at position ${x.evidence.position.toFixed(1)}, below what that position usually earns.`);
  if (kw && a && !has(a.facts.title, kw)) snippetWhy.push(`The SEO title does not contain “${kw}”.`);
  for (const f of find("search")) if (!/noindex/.test(f.text)) snippetWhy.push(f.text);
  out.push({ id: "snippet", priority: snippetWhy.length ? (x.evidence.ctrFix ? "high" : "medium") : "low", title: "Rewrite the SEO title and meta description", why: snippetWhy.length ? snippetWhy : ["Optional: test a sharper title that matches the top searches."], action: "link", href: tool("ctr-rewriter", `&page=${enc}`), label: "Open Titles & descriptions" });

  // 2. Target keyword on the page
  if (kw) {
    const c = a?.coverage.find((q) => q.query.toLowerCase() === kw.toLowerCase());
    const why: string[] = [];
    if (x.keywordPosition != null) why.push(`“${kw}” ranks at position ${x.keywordPosition.toFixed(1)}${x.keywordChange ? ` (${x.keywordChange > 0 ? "up" : "down"} ${Math.abs(x.keywordChange).toFixed(1)})` : ""}.`);
    if (c) { if (!c.inH1) why.push("Not in the H1."); if (!c.inHeadings) why.push("No subheading covers it."); if (!c.inBody) why.push("Not mentioned in the page text."); }
    else if (a) { const t = a.facts.title; if (!has(t, kw)) why.push("Not in the SEO title."); }
    const weak = !c || c.status !== "strong";
    if (weak || (x.keywordPosition ?? 0) > 10) out.push({ id: "keyword", priority: (x.keywordPosition ?? 0) > 3 && weak ? "high" : "medium", title: `Make the page clearly about “${kw}”`, why: [...why, "Use it in the H1 or opening line, one H2 section, and naturally in the copy. Done in the refresh draft."], action: "refresh" });
    if (x.homepage && (x.keywordPosition ?? 0) > 15) out.push({ id: "dedicated", priority: "medium", title: `Consider a dedicated page for “${kw}”`, why: ["The homepage ranks for this search but cannot cover it in depth.", "A focused service, product or article page usually ranks better, linked from the homepage."], action: "link", href: tool("article-drafting"), label: "Open New articles" });
  }

  // 3. Content: gaps, missing searches, thin copy, FAQ, outdated
  const contentWhy = [...find("content").map((f) => f.text), ...find("structure").map((f) => f.text), ...(a?.ai?.gaps ?? []).slice(0, 4)];
  if (!a) contentWhy.push(...x.evidence.suggestions.filter((s) => !/new Google title|internal links/i.test(s)).slice(0, 4));
  const before = x.evidence.prevClicks ?? 0; // not known: no fall
  if (before > x.evidence.clicks * 1.3 && before >= 10) contentWhy.push(`Clicks fell from ${before} to ${x.evidence.clicks}: check for outdated details.`);
  out.push({ id: "content", priority: contentWhy.length >= 2 ? "high" : contentWhy.length ? "medium" : "low", title: "Refresh the content", why: contentWhy.length ? contentWhy : ["No content gaps found. Refresh only if the offer or details have changed."], action: "refresh" });

  // 4. Internal links
  const linkWhy = find("links").map((f) => f.text);
  if (!a && (x.evidence.position >= 8 || before > x.evidence.clicks)) linkWhy.push("Links from related pages help Google see that this page matters.");
const next = x.linkTo?.[0];
  if (next && x.here) out.push({ id: "links", priority: "medium", title: `Link “${next.phrase}” to ${pathOf(next.page)}`, why: ["Your keyword map gives this search to that page, so link to it instead of covering it here.", ...linkWhy.filter((w) => !w.includes(next.phrase))], action: "link", href: `${x.here}&${new URLSearchParams({ words: next.phrase, to: next.page })}#add-link`, label: "Add this link" });
  else out.push({ id: "links", priority: linkWhy.length ? "medium" : "low", title: "Add internal links to and from this page", why: linkWhy.length ? linkWhy : ["Link to it from related pages with descriptive anchor text."], action: "link", href: tool("internal-links"), label: "Open Internal links" });

  // 5. Schema / FAQ markup
  const schemaWhy = find("schema").map((f) => `${f.text} ${f.fix}`);
  if (schemaWhy.length) out.push({ id: "schema", priority: "low", title: "Add structured data", why: schemaWhy, action: "link", href: tool("technical"), label: "Open Site problems" });

  // 6. Technical issues on this URL + images
  const techWhy = [...x.openIssues.map((i) => i.title), ...find("media").map((f) => f.text), ...(a?.findings.filter((f) => /noindex/.test(f.text)).map((f) => f.text) ?? [])];
  if (techWhy.length) out.push({ id: "technical", priority: x.openIssues.some((i) => i.severity === "high") || techWhy.some((t) => /noindex/.test(t)) ? "high" : "medium", title: "Fix technical issues on this page", why: techWhy.slice(0, 6), action: "link", href: tool("technical"), label: "Open Site problems" });

  out.push({ id: "measure", priority: "low", title: "Measure the result", why: ["After a change goes live, give Google 2–4 weeks, then compare clicks and positions."], action: "link", href: tool("changes"), label: "Open History & results" });
  const rank = { high: 0, medium: 1, low: 2 };
  const first = (s: ImproveStep) => (s.id === "index" ? 0 : s.id === "analyse" ? 1 : 2);
  return out.sort((p, q) => first(p) - first(q) || (rank[p.priority] - rank[q.priority]));
}
