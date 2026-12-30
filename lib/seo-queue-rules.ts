/**
 * The SEO to-do list: every piece of SEO work for a client in one list, duplicates merged, one item per page, high priority first.
 * Pure (no server imports) so scripts/test-seo-queue.mjs can import it. Data loading is in lib/seo-queue.ts.
 */
import { seoChecks } from "./opportunity-rules";
import { benchmarkCtr, type CtrCurve } from "./ctr-benchmark";
import { frozenLookup, issueWaits } from "./seo-safe-rules";
import type { NewPage } from "./new-page-rules";
import { pageKeywordLookup, type PageKeywordRow } from "./page-keyword-rules";
import { pageLevel, targetWeight, TARGET_LABEL, type TargetKeyword, type TargetLevel } from "./target-keywords-math";

export type PageStat = { page: string; clicks: number; impressions: number; ctr: number; position: number; prevClicks: number };
export type QueueIssue = { id: string; url: string; kind: string; source: string; severity: string; title: string; proposable: boolean };
export type QueueIdea = { id: string; type: string; title: string; brief: string | null; page: string | null; tool?: string | null };
export type IdeaArea = "title" | "content" | "article" | "problem" | "other";
/** Work already started for a page: a website change waiting, approved or going live, or an idea someone is working on. */
export type Busy = { page: string; area: "title" | "content" | "problem" };

export type QueueKind = "target" | "problem" | "title" | "content" | "article" | "index" | "idea";
export type QueueAction =
  | { type: "fix-issue"; issueId: string }                       // AI drafts the fix into Approvals
  | { type: "fix-group"; source: string; kind: string }          // same, for every page with this problem (up to 10)
  | { type: "work-idea"; ideaId: string }                        // accept the idea and open the tool for it
  | { type: "link"; href: string };
export type QueueItem = {
  key: string; clientId: string; kind: QueueKind; title: string; why: string; page: string | null;
  /** Estimated extra clicks a month from doing this. Used to rank; shown when it is a real estimate. */
  gain: number; estimate: boolean; priority: "high" | "medium" | "low";
  action: QueueAction; actionLabel: string; tool: { label: string; href: string };
  ideaId?: string; issueId?: string;
  /** The page ranks for one of the client's target keywords: main ones come first in the list. */
  target?: { keyword: string; level: "main" | "tracked" };
  /** The page's main keyword in the Keyword Review. Null = none chosen yet. Left out when the item is not about one page. */
  mainKeyword?: string | null;
  /** Shown instead while the page is not approved in the Keyword Review. */
  suggestedKeyword?: string;
  /** The client's own rules that concern this item: "Avoid: …" or "Always: …". */
  rules?: string[];
  /** Everything to do on this page, most useful first, when there is more than one job. The item itself repeats the first. */
  jobs?: QueueItem[];
};

export const KIND_LABEL: Record<QueueKind, string> = { target: "Target keyword", problem: "Site problem", title: "Title & description", content: "Improve page", article: "New article", index: "Indexing", idea: "SEO idea" };
/** Filter tabs. Ideas that fit no tool have no tab of their own; they show under All. */
export const QUEUE_TABS: QueueKind[] = ["target", "problem", "title", "content", "article", "index"];

/**
 * Where an idea belongs, from its type or the tool the AI named for it.
 * null = not SEO to-do work (Google Business drafts are reviewed with Google Business Profile).
 */
export function ideaArea(idea: Pick<QueueIdea, "type" | "tool">): IdeaArea | null {
  if (idea.type === "gmb_draft") return null;
  if (idea.type === "ctr_fix" || idea.type === "ctr_rewrite" || idea.tool === "ctr") return "title";
  if (idea.type === "refresh" || idea.tool === "refresh" || idea.tool === "links") return "content";
  if (idea.type === "blog" || idea.tool === "article") return "article";
  if (idea.tool === "technical") return "problem";
  return "other";
}

/** Title rewrites and page improvements need a page; without one the idea can't be acted on, so it stays in Search ideas only. */
const needsPage = (area: IdeaArea, tool?: string | null) => area === "title" || (area === "content" && tool !== "links");

/** Same page whatever the form: https://a.com/x/ and /x match. */
export function pagePath(url: string | null | undefined): string {
  if (!url) return "";
  let p = url.trim();
  try { p = new URL(p, "https://x.invalid").pathname; } catch { /* keep as is */ }
  p = p.replace(/\/+$/, "");
  return p || "/";
}

/** One page = one item, also when only the address style differs. A ?query makes it another page. */
const pageId = (url: string) => { let q = ""; try { q = new URL(url, "https://x.invalid").search; } catch { /* keep the path only */ } return `${pagePath(url).toLowerCase()}${q}`; };
/** What a page can realistically reach from here. Page one is only a goal for a page that is not on it. Null = nothing to push. */
export function pushGoal(position: number): "onto page one" | "into the top 3" | null {
  const p = Math.round(position * 10) / 10;
  return p > 10 ? "onto page one" : p > 3 ? "into the top 3" : null;
}
const niceDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const;
/** High priority first; then the client's main keywords, their other target keywords, and the size of the gain. */
export function queueOrder(a: QueueItem, b: QueueItem) {
  const target = (i: QueueItem) => (i.target?.level === "main" ? 0 : i.target ? 1 : 2);
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || target(a) - target(b) || b.gain - a.gain || a.title.localeCompare(b.title);
}

/** Every job on one page becomes one item: the most useful job leads and the rest are listed under it. */
function onePerPage(items: QueueItem[]): QueueItem[] {
  const by = new Map<string, QueueItem[]>(), out: QueueItem[] = [];
  for (const i of items) if (i.page) by.set(pageId(i.page), [...(by.get(pageId(i.page)) ?? []), i]); else out.push(i);
  for (const list of by.values()) {
    const jobs = list.sort(queueOrder), lead = jobs[0];
    if (jobs.length === 1) { out.push(lead); continue; }
    out.push({ ...lead, title: `Work on ${pagePath(lead.page)}: ${jobs.length} jobs`, why: jobs.map((j) => j.title).join(". ") + ".", gain: jobs.reduce((n, j) => n + j.gain, 0), target: jobs.find((j) => j.target?.level === "main")?.target ?? jobs.find((j) => j.target)?.target, jobs });
  }
  return out;
}
/** The item, or one of its jobs, is of this kind. */
export const hasKind = (i: QueueItem, kind: QueueKind) => (i.jobs ?? [i]).some((j) => j.kind === kind);

const round = (n: number) => Math.max(0, Math.round(n));
const pct = (n: number) => `${n.toFixed(n < 1 ? 2 : 1)}%`;
const priorityOf = (gain: number): QueueItem["priority"] => (gain >= 20 ? "high" : gain >= 5 ? "medium" : "low");
/** More new pages than this are listed as one item. */
const WAIT_EACH = 10;
const SEVERITY_FLOOR: Record<string, number> = { high: 12, medium: 4, low: 1 };
const SEVERITY_SHARE: Record<string, number> = { high: 0.15, medium: 0.05, low: 0.01 };

/** Every piece of work for one client, merged and ranked. */
export function buildQueue(input: {
  clientId: string; pages: PageStat[]; issues: QueueIssue[]; ideas: QueueIdea[]; busy: Busy[];
  /** Pages Google could not take on an earlier day because its daily limit was used up. */
  askAgain?: number;
  notIndexed: number; articlesThisWeek: number; searchConsole: boolean;
  /** Pages changed in the last four weeks: nothing that would rewrite them is listed until their result can be read. */
  frozen?: { url: string; freezeUntil: string }[];
  /** Pages that went live lately and are not in Google yet: each gets one "Waiting for Google" item instead of more work. */
  fresh?: NewPage[];
  /** Pages with a keyword in the Keyword Review. Left out = the review was not read. */
  mainKeywords?: PageKeywordRow[];
  /** This site's non-brand CTR by position; the generic curve is used without it. */
  ctrCurve?: CtrCurve | null;
  /** Tracked keywords (targets) with their Search Console numbers when known. */
  targets?: (TargetKeyword & { position?: number | null; impressions?: number })[];
}): QueueItem[] {
  const { clientId } = input;
  const busy = new Set(input.busy.map((b) => `${pagePath(b.page)}|${b.area}`));
  const isBusy = (page: string | null, area: Busy["area"]) => busy.has(`${pagePath(page)}|${area}`);
  const stat = new Map(input.pages.map((p) => [pagePath(p.page), p]));
  const clicksOf = (url: string) => stat.get(pagePath(url))?.clicks ?? 0;
  const fresh = input.fresh ?? [], isNew = new Set(fresh.map((f) => pageId(f.url)));
  const frozenUntil = frozenLookup(input.frozen ?? []);
  /** No rewriting now: the page changed lately, or Google has not seen it yet. */
  const waits = (url: string | null | undefined) => frozenUntil(url) ?? (url && isNew.has(pageId(url)) ? "new" : null);
  const items: QueueItem[] = [];
  const taken = new Set<string>(); // page|area already in the list
  const q = (path: string) => `${path}${path.includes("?") ? "&" : "?"}client=${clientId}`;
  const pageHref = (page: string) => q(`/seo/page-improve?page=${encodeURIComponent(page)}`);

  // 1. Site problems: one item per problem type; pages with the most clicks count most.
  const groups = new Map<string, QueueIssue[]>();
  for (const i of input.issues) { if (issueWaits(i.kind) && waits(i.url)) continue; const k = `${i.source}|${i.kind}`; groups.set(k, [...(groups.get(k) ?? []), i]); }
  for (const [k, list] of groups) {
    const sev = list.some((i) => i.severity === "high") ? "high" : list.some((i) => i.severity === "medium") ? "medium" : "low";
    const gain = list.reduce((n, i) => n + Math.max(SEVERITY_FLOOR[i.severity] ?? 1, clicksOf(i.url) * (SEVERITY_SHARE[i.severity] ?? 0.01)), 0);
    const one = list.length === 1 ? list[0] : null;
    const pages = list.length;
    const action: QueueAction = one ? (one.proposable ? { type: "fix-issue", issueId: one.id } : { type: "link", href: q("/seo/technical") })
      : list[0].proposable ? { type: "fix-group", source: list[0].source, kind: list[0].kind } : { type: "link", href: q("/seo/technical") };
    for (const i of list) taken.add(`${pagePath(i.url)}|problem`);
    items.push({
      key: `problem:${k}`, clientId, kind: "problem", page: one?.url || null,
      title: one ? one.title : `${list[0].title} (${pages} pages)`,
      why: `${sev === "high" ? "High priority. " : ""}${one ? (clicksOf(one.url) ? `This page gets ${clicksOf(one.url)} clicks a month.` : "Found by the site scan.") : `Found on ${pages} pages${list.reduce((n, i) => n + clicksOf(i.url), 0) ? ` that get ${list.reduce((n, i) => n + clicksOf(i.url), 0)} clicks a month together` : ""}.`}`,
      gain: Math.min(gain, 400), estimate: false, priority: sev as QueueItem["priority"],
      action, actionLabel: action.type === "link" ? "Open in Site problems" : one ? "Draft the fix" : `Draft fixes (${Math.min(pages, 10)})`,
      tool: { label: "Site problems", href: q("/seo/technical") }, issueId: one?.id,
    });
  }

  // 2. Weak titles: seen in Google but rarely clicked for their position.
  const ideaFor = (page: string | null, area: IdeaArea) => input.ideas.find((i) => ideaArea(i) === area && i.page && pagePath(i.page) === pagePath(page));
  for (const p of input.pages) {
    if (waits(p.page) || !seoChecks.ctr(p, input.ctrCurve) || isBusy(p.page, "title") || taken.has(`${pagePath(p.page)}|title`)) continue;
    const exp = benchmarkCtr(p.position, input.ctrCurve), gain = (p.impressions * Math.max(0, exp - p.ctr)) / 100;
    const idea = ideaFor(p.page, "title");
    taken.add(`${pagePath(p.page)}|title`);
    items.push({
      key: `title:${pagePath(p.page)}`, clientId, kind: "title", page: p.page,
      title: `Rewrite the Google title for ${pagePath(p.page)}`,
      why: `Seen ${p.impressions.toLocaleString("en-IN")} times, clicked ${pct(p.ctr)}. This site's non-brand searches at position ${p.position.toFixed(1)} get about ${pct(exp)}.`,
      gain, estimate: false, priority: priorityOf(gain), // ranks the list only: a fixed CTR curve cannot predict real extra clicks
      action: idea ? { type: "work-idea", ideaId: idea.id } : { type: "link", href: q(`/seo/ctr-rewriter?page=${encodeURIComponent(p.page)}`) },
      actionLabel: "Write new title", tool: { label: "Titles & descriptions", href: q("/seo/ctr-rewriter") }, ideaId: idea?.id,
    });
  }

  // 3. Pages to improve: losing clicks, or close to page one.
  for (const p of input.pages) {
    if (waits(p.page) || isBusy(p.page, "content") || taken.has(`${pagePath(p.page)}|content`)) continue;
    const falling = seoChecks.declining(p), goal = pushGoal(p.position), near = !falling && goal !== null && p.position <= 20 && p.impressions >= 200;
    if (!falling && !near) continue;
    const gain = falling ? p.prevClicks - p.clicks : p.impressions * 0.04;
    const idea = ideaFor(p.page, "content");
    taken.add(`${pagePath(p.page)}|content`);
    items.push({
      key: `content:${pagePath(p.page)}`, clientId, kind: "content", page: p.page,
      title: falling ? `Win back clicks on ${pagePath(p.page)}` : `Push ${pagePath(p.page)} ${goal}`,
      why: falling ? `Clicks fell from ${p.prevClicks} to ${p.clicks} compared with the month before.` : `Average position ${p.position.toFixed(1)} with ${p.impressions.toLocaleString("en-IN")} impressions.`,
      gain, estimate: false, priority: priorityOf(gain), // ranks the list only: a fixed CTR curve cannot predict real extra clicks
      action: idea ? { type: "work-idea", ideaId: idea.id } : { type: "link", href: pageHref(p.page) },
      actionLabel: "Improve this page", tool: { label: "Pages to refresh", href: q("/seo/content-refresh") }, ideaId: idea?.id,
    });
  }

  // 4. SEO ideas not already covered above, each listed under the tool that does it.
  const toolOf = (area: IdeaArea, tool?: string | null) =>
    area === "title" ? { label: "Titles & descriptions", href: q("/seo/ctr-rewriter") }
      : area === "content" ? (tool === "links" ? { label: "Internal links", href: q("/seo/internal-links") } : { label: "Pages to refresh", href: q("/seo/content-refresh") })
        : area === "article" ? { label: "New articles", href: q("/seo/content") }
          : area === "problem" ? { label: "Site problems", href: q("/seo/technical") }
            : { label: "Search ideas", href: q("/seo/opportunities") };
  for (const idea of input.ideas) {
    const area = ideaArea(idea);
    if (!area || waits(idea.page) || (needsPage(area, idea.tool) && !idea.page)) continue;
    const page = idea.page, spot = area === "title" || area === "content" || area === "problem" ? area : null;
    if (spot && page && (taken.has(`${pagePath(page)}|${spot}`) || isBusy(page, spot))) continue;
    if (spot && page && idea.tool !== "links") taken.add(`${pagePath(page)}|${spot}`);
    const gain = page ? Math.max(3, clicksOf(page) * 0.1) : area === "article" ? 8 : 4;
    items.push({
      key: `idea:${idea.id}`, clientId, kind: area === "other" ? "idea" : area, page,
      title: idea.title, why: (idea.brief ?? "Suggested by the AI from this client's search data.").split("\n")[0].slice(0, 220),
      gain, estimate: false, priority: priorityOf(gain),
      action: { type: "work-idea", ideaId: idea.id }, actionLabel: area === "article" ? "Write it" : "Work on it",
      tool: toolOf(area, idea.tool), ideaId: idea.id,
    });
  }

  // 5. Pages Google hasn't indexed. New pages get time first: one item each, with the day to look again.
  const broken = new Set(input.issues.filter((i) => i.severity === "high").map((i) => pageId(i.url)));
  const wait = fresh.filter((f) => !broken.has(pageId(f.url)));
  const unknown = "Search Console has no answer for it yet, so the Hub can't say whether Google has it.";
  const waiting = (key: string, title: string, why: string, page: string | null): QueueItem => ({
    key, clientId, kind: "index", page, title, why, gain: 0, estimate: false, priority: "low",
    action: { type: "link", href: page ? pageHref(page) : q("/seo/indexing") }, actionLabel: page ? "See the page" : "See the pages", tool: { label: "Indexing", href: q("/seo/indexing") },
  });
  if (wait.length > WAIT_EACH) items.push(waiting("waiting", `Waiting for Google: ${wait.length} new pages`, `They went live in the last four weeks and are not in Google yet. Leave them alone and look again from ${niceDay(wait[0].review)}.`, null));
  else for (const f of wait) items.push(waiting(`waiting:${pageId(f.url)}`, `Waiting for Google: ${pagePath(f.url)}`, `New since ${niceDay(f.since)}. ${f.checked ? "Google has not added it yet, which is normal for a new page." : unknown} Leave it alone and look again on ${niceDay(f.review)}.`, f.url));
  if (input.askAgain) items.push({
    key: "ask-again", clientId, kind: "index", page: null,
    title: `Ask Google again to index ${input.askAgain} page${input.askAgain === 1 ? "" : "s"}`,
    why: "Google's daily limit was used up last time. It allows new requests today.",
    gain: Math.min(input.askAgain * 3, 60), estimate: false, priority: "high",
    action: { type: "link", href: `${q("/seo/indexing")}#sop-indexing` }, actionLabel: "Open today's list", tool: { label: "Indexing", href: q("/seo/indexing") },
  });
  if (input.notIndexed > 0) items.push({
    key: "index", clientId, kind: "index", page: null,
    title: `${input.notIndexed} page${input.notIndexed === 1 ? " is" : "s are"} not in Google`,
    why: "Pages that aren't indexed can't get any search clicks. See why for each and ask Google to index the good ones.",
    gain: Math.min(input.notIndexed * 3, 60), estimate: false, priority: input.notIndexed >= 10 ? "high" : "medium",
    action: { type: "link", href: q("/seo/indexing?state=not_indexed") }, actionLabel: "See which pages", tool: { label: "Indexing", href: q("/seo/indexing") },
  });

  // 6. Content cadence: one article a week keeps the site growing.
  if (input.articlesThisWeek === 0 && !items.some((i) => i.kind === "article")) items.push({
    key: "article", clientId, kind: "article", page: null,
    title: "Write this week's article",
    why: input.searchConsole ? "Pick a topic people already search for, draft it, and send it to the website as a draft." : "Pick a topic for this client's customers, draft it, and send it to the website as a draft.",
    gain: 8, estimate: false, priority: "medium",
    action: { type: "link", href: q("/seo/content") }, actionLabel: "Pick a topic", tool: { label: "New articles", href: q("/seo/content") },
  });

  // 7. Target keywords. Work on a target keyword's page counts more (main ×3, tracked ×1.5), and main keywords
  // never sit below medium priority. A target that is not yet in the top 3 gets its own item if nothing else covers its page.
  // A keyword that ranks nowhere yet belongs to the page the Keyword Review chose for it.
  const pageFor = new Map((input.mainKeywords ?? []).filter((k) => k.approved !== false).map((k) => [k.keyword.toLowerCase(), k.url]));
  const targets = (input.targets ?? []).map((t) => (t.page ? t : { ...t, page: pageFor.get(t.keyword.toLowerCase()) ?? null }));
  const mainOf = pageKeywordLookup(input.mainKeywords ?? [], targets);
  if (targets.length) {
    for (const i of items) {
      const level: TargetLevel = pageLevel(i.page, targets);
      if (!level) continue;
      const t = targets.filter((x) => x.page && pagePath(x.page) === pagePath(i.page)).sort((a, b) => Number(b.main) - Number(a.main))[0];
      i.gain *= targetWeight(level);
      i.target = { keyword: t.keyword, level };
      i.priority = level === "main" && priorityOf(i.gain) === "low" ? "medium" : priorityOf(i.gain);
    }
    for (const t of targets) {
      const pos = t.position ?? null;
      if ((pos !== null && pos <= 3) || waits(t.page)) continue;
      if (t.page && items.some((i) => i.page && pagePath(i.page) === pagePath(t.page) && i.kind !== "problem")) continue;
      const level = t.main ? "main" : "tracked";
      const own = t.page ? mainOf(t.page) : null, label = own?.approved && own.keyword.toLowerCase() === t.keyword.toLowerCase() ? "Main keyword" : TARGET_LABEL[level];
      // Only say "not ranking" when it was checked; with no data yet, say so instead of guessing.
      const where = pos !== null ? `is at position ${Math.round(pos * 10) / 10}` : t.checked ? "isn't in Google's results yet" : "has no ranking data yet (checks start after the next sync)";
      items.push({
        key: `target|${t.keyword}`, clientId, kind: "target", page: t.page ?? null,
        title: `${label} “${t.keyword}” ${pos !== null ? `is #${Math.round(pos)}` : t.checked ? "isn't ranking" : "has no position yet"}`,
        why: t.page ? `${label} that ${where}. ${pos !== null ? `Goal: ${pushGoal(pos)}. ` : ""}Improve ${pos !== null ? "the page that ranks for it" : "its page"} (${pagePath(t.page)}): answer the search fully, add proof and internal links to it.` : `${label} that ${where}. Pick the page that should rank for it, or plan an article for it.`,
        gain: (t.main ? 25 : 8) + Math.min(40, (t.impressions ?? 0) * 0.02), estimate: false, priority: t.main ? "high" : "medium",
        action: { type: "link", href: t.page ? q(`/seo/page-improve?page=${encodeURIComponent(t.page)}&keyword=${encodeURIComponent(t.keyword)}`) : q(`/seo/content?keyword=${encodeURIComponent(t.keyword)}`) },
        actionLabel: t.page ? "Improve the page" : "Plan content", tool: { label: "Rankings", href: q("/seo/rankings") },
        target: { keyword: t.keyword, level },
      });
    }
  }

  // The Keyword Review says what each page is for.
  if (input.mainKeywords) {
    for (const i of items) if (i.page) { const k = mainOf(i.page); i.mainKeyword = k?.approved ? k.keyword : null; if (k && !k.approved) i.suggestedKeyword = k.keyword; }
  }
  return onePerPage(items).sort(queueOrder);
}

/** Today's list is never longer than this. */
export const TODAY_MAX = 5;
/** What to do today: pages promised for today, then the most valuable jobs in the queue's order. An item that only says "wait for Google" is not a job. */
export const todayList = <T extends QueueItem>(items: T[], max = TODAY_MAX): T[] => { const due = (i: T) => i.key === "ask-again"; return [...items.filter(due), ...items.filter((i) => !due(i) && !/^waiting(?::|$)/.test(i.key))].slice(0, max); };

/** "~40 more clicks a month" for real estimates; otherwise the priority. */
export const gainText = (i: Pick<QueueItem, "gain" | "estimate" | "priority">) =>
  i.estimate && round(i.gain) > 0 ? `~${round(i.gain)} more clicks/month` : `${i.priority[0].toUpperCase()}${i.priority.slice(1)} priority`;
