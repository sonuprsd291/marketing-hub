import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, seoKeywords, type Client } from "./db";
import { ToolError, resolveClient } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { workbook, sopFacts, setKeywords, addQueries, logAiCheck, verdictContext, suggestionFor, type PageAudit, type Brief } from "./seo-sop";
import { stepStates, currentStep, type Ticks } from "./seo-sop-steps";
import { normKw, googleSearchUrl, VERDICT_LABEL, SERP_SHOWS_LABEL, EXCLUDE_REASON_LABEL, PRIORITY_LABEL, type Verdict, type SerpShows, type ExcludeReason, type Priority } from "./seo-sop-keywords";
import { typeCoverage, passed } from "./seo-sop-content";
import { ASSISTANT_LABEL } from "./seo-sop-site";
import { asHidden } from "./seo-sop";

/*
 * The SEO steps (agency SOP) through the Claude connector. Read tools show the workbook; write tools only record
 * the team's research (what Google shows, questions buyers ask, AI answers). Nothing here changes a website.
 */

const pageLabel = (p: { url: string | null; primaryKeyword: string | null }) => p.url ?? `(new page) ${p.primaryKeyword ?? ""}`;

/** Where the client is in the 10 steps, and the Keyword Review (one row per page). */
export async function keywordReview(c: Client, a: { pending?: boolean; limit?: number }) {
  const w = await workbook(c.id);
  const states = stepStates(await sopFacts(c, w), w.wf.ticks as Ticks), cur = currentStep(states);
  const ctx = verdictContext(c, w.services);
  const limit = Math.min(a.limit ?? 100, 500);
  return {
    client: c.name,
    steps: states.map((s) => ({ step: s.step.n, title: s.step.title, done: `${s.done}/${s.total}`, open: s.items.filter((i) => !i.done).map((i) => i.label) })),
    now: cur ? `Step ${cur.step.n}: ${cur.step.title}` : "All steps done",
    services: w.services.map((s) => ({ name: s.name, segments: s.segments, areas: s.areas })),
    keywords: { total: w.keywords.length, kept: w.keywords.filter((k) => k.verdict === "keep").length, excluded: w.keywords.filter((k) => k.verdict === "exclude").length, toCheck: w.keywords.filter((k) => k.verdict === "pending").length },
    ...(a.pending ? {
      toCheck: w.keywords.filter((k) => k.verdict === "pending").sort((x, y) => (y.searches ?? 0) + y.impressions - ((x.searches ?? 0) + x.impressions)).slice(0, limit)
        .map((k) => { const s = suggestionFor(k, ctx); return { keyword: k.keyword, searches: k.volumeKnown ? k.searches : null, impressions: k.impressions, intent: k.intent, googleShows: k.serpShows, googleUrl: googleSearchUrl(k.keyword), suggestion: `${VERDICT_LABEL[s.verdict]}: ${s.why}` }; }),
      note: "Open googleUrl, look at the top 10, then call set_keyword_verdict with what Google shows (and a verdict when sure).",
    } : {}),
    review: w.pages.slice(0, limit).map((p) => {
      const ks = w.keywords.filter((k) => k.pageId === p.id);
      return { id: p.id, pillar: p.pillar, page: pageLabel(p), primary: p.primaryKeyword, intent: p.intent, supporting: ks.filter((k) => k.keyword !== p.primaryKeyword).map((k) => k.keyword), volume: ks.reduce((s, k) => s + (k.searches ?? 0), 0), action: p.action, note: p.note, status: p.status };
    }),
  };
}

/** One page of the Keyword Review: brief, hidden queries with coverage, checks and open facts. */
export async function pageBrief(c: Client, a: { page: string }) {
  const w = await workbook(c.id);
  const ref = a.page.trim();
  const p = w.pages.find((x) => x.id === ref) ?? w.pages.find((x) => x.url === ref) ?? w.pages.find((x) => x.primaryKeyword === normKw(ref)) ?? w.pages.find((x) => (x.url ?? "").includes(ref));
  if (!p) throw new ToolError(`No page “${ref}” in ${c.name}'s Keyword Review. Use seo_keyword_review for ids.`);
  const au = p.audit as PageAudit, b = p.brief as Brief, qs = w.queries.filter((q) => q.pageId === p.id);
  const sum = (x?: { ok: boolean; label: string; level: string }[]) => x ? { ...passed(x as never), failing: x.filter((i) => !i.ok).map((i) => i.label) } : null;
  return {
    client: c.name, id: p.id, page: pageLabel(p), type: p.pageType, intent: p.intent, action: p.action, status: p.status,
    keywords: w.keywords.filter((k) => k.pageId === p.id).map((k) => ({ keyword: k.keyword, role: k.role, searches: k.searches })),
    current: au.snapshot ?? null, readAt: au.readAt ?? null,
    brief: b.writtenAt ? { coverage: b.coverage, gaps: b.gaps, outline: b.outline, factsAvailable: b.factsAvailable, factsMissing: b.factsMissing, linksTo: b.linksTo, linksFrom: b.linksFrom, cta: b.cta } : null,
    hiddenQueries: qs.map((q) => ({ question: q.question, type: q.type, source: q.source, placement: q.placement, answeredOnPage: q.answered })),
    queryTypes: typeCoverage(qs.map(asHidden)).map((t) => ({ type: t.label, status: t.status })),
    checks: { onPage: sum(au.onpage), richContent: sum(au.rich), quality: sum(au.quality), schema: au.schema ?? null, wording: au.wording ?? [] },
    rule: "Never invent facts, prices, numbers or certifications. Missing facts go to the client as open facts.",
  };
}

export async function openFacts(c: Client) {
  const w = await workbook(c.id);
  const page = new Map(w.pages.map((p) => [p.id, pageLabel(p)]));
  return { client: c.name, facts: w.facts.map((f) => ({ question: f.question, status: f.status, answer: f.answer, page: f.pageId ? page.get(f.pageId) : "all pages", publishedAt: f.sourceUrl })) };
}

// ─── Write: research only (no website changes) ──────────
export async function setKeywordVerdict(w: Who, a: { client: string; items: { keyword: string; google_shows?: string; verdict?: string; reason?: string; priority?: string; note?: string }[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const rows = await db.select().from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), inArray(seoKeywords.keyword, a.items.map((i) => normKw(i.keyword)))));
  const byKw = new Map(rows.map((r) => [r.keyword, r]));
  const done: string[] = [], missing: string[] = [];
  for (const i of a.items) {
    const k = byKw.get(normKw(i.keyword));
    if (!k) { missing.push(i.keyword); continue; }
    const verdict = i.verdict && i.verdict in VERDICT_LABEL ? i.verdict as Verdict : undefined;
    const reason = i.reason && i.reason in EXCLUDE_REASON_LABEL ? i.reason as ExcludeReason : null;
    if (verdict === "exclude" && !reason) throw new ToolError(`“${i.keyword}”: an excluded keyword needs a reason (${Object.keys(EXCLUDE_REASON_LABEL).join(", ")}).`);
    await setKeywords(c.id, [k.id], {
      serpShows: i.google_shows && i.google_shows in SERP_SHOWS_LABEL ? i.google_shows as SerpShows : undefined, verdict, reason: verdict ? reason : undefined,
      priority: i.priority && i.priority in PRIORITY_LABEL ? i.priority as Priority : undefined, note: i.note?.slice(0, 300),
    });
    done.push(k.keyword);
  }
  return { client: c.name, saved: done.length, notInSheet: missing, note: missing.length ? "Keywords not in the sheet are skipped; add them in SEO → Steps → Research." : undefined };
}

export async function addHiddenQueries(w: Who, a: { client: string; page: string; questions: string[]; source?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const brief = await pageBrief(c, { page: a.page });
  const src = ["paa", "autocomplete", "ai", "competitor", "sales", "forum", "manual"].includes(a.source ?? "") ? a.source! : "manual";
  const n = await addQueries(c.id, brief.id, a.questions.map((q) => ({ question: q, source: src as "manual" })));
  return { client: c.name, page: brief.page, added: n, note: "Place each question (H2, FAQ, open fact or not relevant) in SEO → Pages → Briefs." };
}

export async function logAiCheckTool(w: Who, a: { client: string; prompt: string; assistant: string; mentioned: boolean; said?: string; sources?: string[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  if (!(a.assistant in ASSISTANT_LABEL)) throw new ToolError(`Assistant must be one of ${Object.keys(ASSISTANT_LABEL).join(", ")}.`);
  await logAiCheck(c.id, w.userId, { prompt: a.prompt, assistant: a.assistant, present: a.mentioned, said: a.said ?? "", sources: (a.sources ?? []).join("\n") });
  return { client: c.name, logged: true };
}
