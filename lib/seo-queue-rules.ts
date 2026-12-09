/**
 * The SEO to-do list: every piece of SEO work for a client in one list, duplicates merged, biggest impact first.
 * Pure (no server imports) so scripts/test-seo-queue.mjs can import it. Data loading is in lib/seo-queue.ts.
 */
import { expectedCtr, seoChecks } from "./opportunity-rules";

export type PageStat = { page: string; clicks: number; impressions: number; ctr: number; position: number; prevClicks: number };
export type QueueIssue = { id: string; url: string; kind: string; source: string; severity: string; title: string; proposable: boolean };
export type QueueIdea = { id: string; type: string; title: string; brief: string | null; page: string | null; tool?: string | null };
export type IdeaArea = "title" | "content" | "article" | "problem" | "other";
/** Work already started for a page: a website change waiting, approved or going live, or an idea someone is working on. */
export type Busy = { page: string; area: "title" | "content" | "problem" };

export type QueueKind = "problem" | "title" | "content" | "article" | "index" | "idea";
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
};

export const KIND_LABEL: Record<QueueKind, string> = { problem: "Site problem", title: "Title & description", content: "Improve page", article: "New article", index: "Indexing", idea: "SEO idea" };
/** Filter tabs. Ideas that fit no tool have no tab of their own; they show under All. */
export const QUEUE_TABS: QueueKind[] = ["problem", "title", "content", "article", "index"];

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

/** Title rewrites and page improvements need a page; without one the idea can't be acted on, so it stays in SEO ideas only. */
const needsPage = (area: IdeaArea, tool?: string | null) => area === "title" || (area === "content" && tool !== "links");

/** Same page whatever the form: https://a.com/x/ and /x match. */
export function pagePath(url: string | null | undefined): string {
  if (!url) return "";
  let p = url.trim();
  try { p = new URL(p, "https://x.invalid").pathname; } catch { /* keep as is */ }
  p = p.replace(/\/+$/, "");
  return p || "/";
}

const round = (n: number) => Math.max(0, Math.round(n));
const pct = (n: number) => `${n.toFixed(n < 1 ? 2 : 1)}%`;
const priorityOf = (gain: number): QueueItem["priority"] => (gain >= 20 ? "high" : gain >= 5 ? "medium" : "low");
const SEVERITY_FLOOR: Record<string, number> = { high: 12, medium: 4, low: 1 };
const SEVERITY_SHARE: Record<string, number> = { high: 0.15, medium: 0.05, low: 0.01 };

/** Every piece of work for one client, merged and ranked. */
export function buildQueue(input: {
  clientId: string; pages: PageStat[]; issues: QueueIssue[]; ideas: QueueIdea[]; busy: Busy[];
  notIndexed: number; articlesThisWeek: number; searchConsole: boolean;
}): QueueItem[] {
  const { clientId } = input;
  const busy = new Set(input.busy.map((b) => `${pagePath(b.page)}|${b.area}`));
  const isBusy = (page: string | null, area: Busy["area"]) => busy.has(`${pagePath(page)}|${area}`);
  const stat = new Map(input.pages.map((p) => [pagePath(p.page), p]));
  const clicksOf = (url: string) => stat.get(pagePath(url))?.clicks ?? 0;
  const items: QueueItem[] = [];
  const taken = new Set<string>(); // page|area already in the list
  const q = (path: string) => `${path}${path.includes("?") ? "&" : "?"}client=${clientId}`;
  const pageHref = (page: string) => q(`/seo/page-improve?page=${encodeURIComponent(page)}`);

  // 1. Site problems: one item per problem type; pages with the most clicks count most.
  const groups = new Map<string, QueueIssue[]>();
  for (const i of input.issues) { const k = `${i.source}|${i.kind}`; groups.set(k, [...(groups.get(k) ?? []), i]); }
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
    if (!seoChecks.ctr(p) || isBusy(p.page, "title") || taken.has(`${pagePath(p.page)}|title`)) continue;
    const exp = expectedCtr(p.position), gain = (p.impressions * Math.max(0, exp - p.ctr)) / 100;
    const idea = ideaFor(p.page, "title");
    taken.add(`${pagePath(p.page)}|title`);
    items.push({
      key: `title:${pagePath(p.page)}`, clientId, kind: "title", page: p.page,
      title: `Rewrite the Google title for ${pagePath(p.page)}`,
      why: `Seen ${p.impressions.toLocaleString("en-IN")} times, clicked ${pct(p.ctr)}. Pages at position ${p.position.toFixed(1)} usually get about ${pct(exp)}.`,
      gain, estimate: true, priority: priorityOf(gain),
      action: idea ? { type: "work-idea", ideaId: idea.id } : { type: "link", href: q(`/seo/ctr-rewriter?page=${encodeURIComponent(p.page)}`) },
      actionLabel: "Write new title", tool: { label: "Titles & descriptions", href: q("/seo/ctr-rewriter") }, ideaId: idea?.id,
    });
  }

  // 3. Pages to improve: losing clicks, or close to page one.
  for (const p of input.pages) {
    if (isBusy(p.page, "content") || taken.has(`${pagePath(p.page)}|content`)) continue;
    const falling = seoChecks.declining(p), near = !falling && p.position >= 8 && p.position <= 20 && p.impressions >= 200;
    if (!falling && !near) continue;
    const gain = falling ? p.prevClicks - p.clicks : p.impressions * 0.04;
    const idea = ideaFor(p.page, "content");
    taken.add(`${pagePath(p.page)}|content`);
    items.push({
      key: `content:${pagePath(p.page)}`, clientId, kind: "content", page: p.page,
      title: falling ? `Win back clicks on ${pagePath(p.page)}` : `Push ${pagePath(p.page)} onto page one`,
      why: falling ? `Clicks fell from ${p.prevClicks} to ${p.clicks} compared with the month before.` : `Average position ${p.position.toFixed(1)} with ${p.impressions.toLocaleString("en-IN")} impressions. A stronger page could reach the top 5.`,
      gain, estimate: true, priority: priorityOf(gain),
      action: idea ? { type: "work-idea", ideaId: idea.id } : { type: "link", href: pageHref(p.page) },
      actionLabel: "Improve this page", tool: { label: "Improve pages", href: q("/seo/content-refresh") }, ideaId: idea?.id,
    });
  }

  // 4. SEO ideas not already covered above, each listed under the tool that does it.
  const toolOf = (area: IdeaArea, tool?: string | null) =>
    area === "title" ? { label: "Titles & descriptions", href: q("/seo/ctr-rewriter") }
      : area === "content" ? (tool === "links" ? { label: "Internal links", href: q("/seo/internal-links") } : { label: "Improve pages", href: q("/seo/content-refresh") })
        : area === "article" ? { label: "New articles", href: q("/seo/content") }
          : area === "problem" ? { label: "Site problems", href: q("/seo/technical") }
            : { label: "SEO ideas", href: q("/seo/opportunities") };
  for (const idea of input.ideas) {
    const area = ideaArea(idea);
    if (!area || (needsPage(area, idea.tool) && !idea.page)) continue;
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

  // 5. Pages Google hasn't indexed.
  if (input.notIndexed > 0) items.push({
    key: "index", clientId, kind: "index", page: null,
    title: `${input.notIndexed} page${input.notIndexed === 1 ? " is" : "s are"} not in Google`,
    why: "Pages that aren't indexed can't get any search clicks. See why for each and ask Google to index the good ones.",
    gain: Math.min(input.notIndexed * 3, 60), estimate: false, priority: input.notIndexed >= 10 ? "high" : "medium",
    action: { type: "link", href: q("/seo/indexing?state=not_indexed") }, actionLabel: "See which pages", tool: { label: "Index coverage", href: q("/seo/indexing") },
  });

  // 6. Content cadence: one article a week keeps the site growing.
  if (input.articlesThisWeek === 0 && !items.some((i) => i.kind === "article")) items.push({
    key: "article", clientId, kind: "article", page: null,
    title: "Write this week's article",
    why: input.searchConsole ? "Pick a topic people already search for, draft it, and send it to the website as a draft." : "Pick a topic for this client's customers, draft it, and send it to the website as a draft.",
    gain: 8, estimate: false, priority: "medium",
    action: { type: "link", href: q("/seo/content") }, actionLabel: "Pick a topic", tool: { label: "New articles", href: q("/seo/content") },
  });

  return items.sort((a, b) => b.gain - a.gain || a.title.localeCompare(b.title));
}

/** "~40 more clicks a month" for real estimates; otherwise the priority. */
export const gainText = (i: Pick<QueueItem, "gain" | "estimate" | "priority">) =>
  i.estimate && round(i.gain) > 0 ? `~${round(i.gain)} more clicks/month` : `${i.priority[0].toUpperCase()}${i.priority.slice(1)} priority`;
