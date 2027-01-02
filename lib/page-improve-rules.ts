/**
 * Pure: what can be done to improve one page, most important first. Every step stands on something found on the page or in its numbers;
 * where nothing was found there is no step. No server imports; tested in scripts/test-page-improve.mjs.
 */
import type { PageFinding, QueryCoverage } from "./page-analysis-rules";
import type { PageCheck } from "./page-workbench-rules";
import { lowRateText } from "./ctr-benchmark";

export type ImproveStep = { id: string; priority: "high" | "medium" | "low"; title: string; why: string[]; action: "analyse" | "refresh" | "link"; href?: string; label?: string };
export type ImproveInput = {
  clientId: string; page: string; keyword?: string; keywordPosition?: number | null; keywordChange?: number | null;
  /** Null without Search Console: then there is only the page itself to go by. */
  evidence: { clicks: number; prevClicks: number | null; impressions: number; ctr: number; position: number; ctrFix: boolean; /** The click rate to expect at its position. */ expected: number; /** It lost clicks on its own, not with the rest of the site. */ ownFall: boolean; suggestions: string[] } | null;
  /** The saved analysis of the page as it is now. Null when there is none, or when the page changed after it. */
  analysis: { findings: PageFinding[]; coverage: QueryCoverage[]; facts: { title: string }; ai: { gaps: string[]; actions?: string[] } | null } | null;
  /** The page changed on this day, after it was last analysed. */ outdated?: string | null;
  /** What the last page check says (snippetChecks). */ checks: PageCheck[];
  openIssues: { title: string; severity: string }[];
  /** Links the site scan found words for: to this page, and from it. */ linkIdeas?: { in: number; out: number };
  homepage: boolean;
  /** Searches that belong to another page and are not linked yet. */ linkTo?: { phrase: string; page: string }[];
  /** This page's own address in the Hub, for opening the form that adds a link. */ here?: string;
  /** Google has not visited since the page changed. */ behind?: { changed: string; visit: string } | null; inspect?: string | null;
  /** It changed a short while ago: its title, heading and text wait until the result can be read. */ frozen?: { changed: string; until: string } | null;
  /** The page is in the Keyword Review, so Schema lists it. */ schemaTool?: boolean;
  /** Work on this page that already waits for someone. */ waiting?: Waiting;
  /** The client's rules leave this search out, so no page is made about it. */ keywordOut?: boolean;
};
/** `fields`: what each change is about, as on the change ("title", "meta", "content"…). */
type Change = { field: string; label: string };
export type Waiting = { /** In Approvals. */ approve: Change[]; /** Approved and kept for later. */ held?: Change[]; /** Approved, but a person has to put it on the website. */ byHand: Change[]; /** On its way to the website. */ sent?: Change[]; /** A refreshed text nobody sent on yet. */ draft: boolean };

const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
const pathOf = (u: string) => { try { return decodeURIComponent(new URL(u).pathname); } catch { return u; } };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const has = (s: string, k: string) => s.toLowerCase().includes(k.toLowerCase());
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "SEO title: none. Google will make one up." */
const said = (c: PageCheck) => `${c.label}: ${c.text.charAt(0).toLowerCase()}${c.text.slice(1)}`;
/** Suggestions that belong to another step, or only say that nothing was found. */
const OTHER_STEP = /new Google title|internal links|link to that page instead|link to .+ instead|The rest of the site lost clicks|^Review the page against/i;

/** Something stops this address from ranking at all. `only`: nothing else on the page matters until it is solved. */
function blocked(x: ImproveInput, tool: (path: string, extra?: string) => string): { step: ImproveStep; only: boolean } | null {
  const bad = (key: string) => x.checks.find((c) => c.key === key && c.tone === "bad"), step = (title: string, why: string[], href: string, label: string): ImproveStep => ({ id: "blocked", priority: "high", title, why, action: "link", href, label });
  const gone = bad("status"), shut = bad("fetch"), moved = x.checks.find((c) => c.key === "redirect" && c.to);
  const again = (title: string, why: string[]) => step(title, why, "#in-google", "Check it again");
  if (shut) return { only: true, step: again("Check that the page opens", [shut.text, "Open it yourself. If it works, check it again here; if not, the website needs fixing first."]) };
  if (gone) return { only: true, step: gone.fix === "redirect" ? step("Bring the page back, or send its visitors to another page", [gone.text], "#page-checks", "Choose the other page") : again("Get the page working again", [gone.text, "Ask whoever looks after the website or its hosting, then check it again."]) };
  if (moved) return { only: true, step: step("Work on the page this address opens", [`Visitors and Google are sent to ${pathOf(moved.to!)}, so changes belong there.`], tool("page-improve", `&page=${encodeURIComponent(moved.to!)}`), "Open that page") };
  const noindex = bad("index"), read = !x.checks.length && x.analysis?.findings.find((f) => /noindex/.test(f.text));
  if (noindex || read) return { only: false, step: step("Let Google show this page", [(noindex || read as PageFinding).text, "Leave it if the page is hidden on purpose."], noindex ? "#page-checks" : "#in-google", noindex ? "Draft the change" : "Check it again") };
  const canon = bad("canonical");
  return canon ? { only: false, step: step("Name this page as the main one", [`${said(canon)} Leave it if this page is a copy on purpose.`], "#page-checks", "Draft the address") } : null;
}

export function improvementPlan(x: ImproveInput): ImproveStep[] {
  const tool = (path: string, extra = "") => `/seo/${path}?client=${x.clientId}${extra}`, stop = blocked(x, tool);
  if (stop?.only) return [stop.step];
  const out: ImproveStep[] = stop ? [stop.step] : [], a = x.analysis, e = x.evidence, kw = x.keyword?.trim(), enc = encodeURIComponent(x.page);
  const find = (area: PageFinding["area"]) => a?.findings.filter((f) => f.area === area) ?? [];

  // Work that is already done and only waits for someone. The same thing is not suggested again below.
  const w = { held: [], sent: [], ...(x.waiting ?? { approve: [], byHand: [], draft: false }) }, pending = new Set([...w.approve, ...w.held, ...w.byHand, ...w.sent].map((c) => c.field)), names = (l: Change[]) => `${[...new Set(l.map((c) => c.label))].join(", ")}.`;
  const textWaits = w.draft || pending.has("content"), snippetWaits = pending.has("title") || pending.has("meta");
  if (w.approve.length) out.push({ id: "approve", priority: "high", title: `Check ${w.approve.length === 1 ? "the change that waits" : `the ${w.approve.length} changes that wait`} for approval`, why: [names(w.approve)], action: "link", href: `/inbox?tab=website&client=${x.clientId}`, label: "Open Approvals" });
  if (w.held.length) out.push({ id: "held", priority: "high", title: `Put ${w.held.length === 1 ? "the approved change" : `the ${w.held.length} approved changes`} live`, why: [names(w.held)], action: "link", href: `/inbox?tab=website&client=${x.clientId}`, label: "Open Approvals" });
  if (w.byHand.length) out.push({ id: "by-hand", priority: "high", title: `Put ${w.byHand.length === 1 ? "the approved change" : `the ${w.byHand.length} approved changes`} on the website`, why: [names(w.byHand), "The Hub can't make this change itself."], action: "link", href: tool("changes"), label: "See what to change" });
  if (w.draft) out.push({ id: "draft", priority: "high", title: "Check the refreshed text", why: ["It is written and waits for you to read it and send it to Approvals."], action: "link", href: `${tool("content-refresh")}#refresh-drafts`, label: "Open the draft" });

  // Numbers that belong to the version before the last change.
  if (x.behind) out.push({ id: "index", priority: "high", title: "Ask Google to read the new version first", why: [`Google may not have read this version yet: the page changed on ${nice(x.behind.changed)}, and Google's last recorded visit was ${nice(x.behind.visit)}. The numbers are about the old version.`], action: "link", href: x.inspect ?? tool("indexing"), label: x.inspect ? "Open in Search Console" : "Open Indexing" });
  if (e && !a && !x.frozen && !w.draft) out.push(x.outdated
    ? { id: "analyse", priority: "high", title: "Analyse the new version", why: [`The page changed on ${nice(x.outdated)}, after the last analysis, so what that one found may be solved already.`], action: "analyse" }
    : { id: "analyse", priority: "high", title: "Analyse the page", why: ["Reads the live page and shows which searches it answers, what is missing and what to change. Takes up to 2 minutes and changes nothing."], action: "analyse" });

  // Title and description. The page check is newer than the analysis, so what it says about their length counts.
  const search = find("search").filter((f) => !/noindex/.test(f.text)), snippet = x.checks.filter((c) => (c.key === "title" || c.key === "meta") && (c.tone === "bad" || c.tone === "warn"));
  const missing = snippet.filter((c) => c.none), why = x.frozen ? missing.map(said) : [
    ...(e?.ctrFix ? [lowRateText(e, e.expected)] : []),
    ...(x.checks.length ? [...snippet.map(said), ...search.filter((f) => !/^(No SEO title|SEO title is|No meta description)/.test(f.text)).map((f) => f.text)] : search.map((f) => f.text)),
    ...(kw && a && !has(a.facts.title, kw) && !search.some((f) => has(f.text, `“${kw}”`)) ? [`“${kw}” is not in the title.`] : []),
  ];
  if (why.length && !snippetWaits) out.push({ id: "snippet", priority: e?.ctrFix || snippet.some((c) => c.tone === "bad") ? "high" : "medium", title: "Write a better Google title and description", why, action: "link", href: tool("ctr-rewriter", `&page=${enc}`), label: "Open Titles & descriptions" });

  // The search someone came here to improve, unless the keyword map gives it to another page.
  const theirs = kw ? x.linkTo?.find((l) => same(l.phrase, kw)) : undefined;
  if (kw && e && !theirs && !x.frozen && !x.keywordOut) {
    const c = a?.coverage.find((q) => same(q.query, kw)), at = x.keywordPosition ?? null, weak = !c || c.status !== "strong", reasons: string[] = [];
    if (at !== null) reasons.push(`“${kw}” ranks at position ${at.toFixed(1)}${x.keywordChange ? ` (${x.keywordChange > 0 ? "up" : "down"} ${Math.abs(x.keywordChange).toFixed(1)})` : ""}.`);
    if (c && !c.inH1) reasons.push("It is not in the main heading.");
    if (c && !c.inHeadings) reasons.push("No section heading covers it.");
    if (c && !c.inBody) reasons.push("The text doesn't mention it.");
    if ((weak || (at ?? 0) > 10) && !textWaits) out.push({ id: "keyword", priority: (at ?? 0) > 3 && weak ? "high" : "medium", title: `Make the page clearly about “${kw}”`, why: [...reasons, "Use it in the main heading or opening line, in one section heading, and where it fits in the text."], action: "refresh" });
    if (x.homepage && (at ?? 0) > 15) out.push({ id: "dedicated", priority: "medium", title: `Consider a page of its own for “${kw}”`, why: ["The homepage ranks for this search but can't cover it in depth. A service, product or article page usually ranks better."], action: "link", href: tool("article-drafting", `&keyword=${encodeURIComponent(kw)}`), label: "Open New articles" });
  }

  // The text: what is missing, and clicks the page lost on its own.
  if (!x.frozen && !textWaits) {
    const gaps = [...find("content").filter((f) => !/no edit is suggested/.test(f.text)), ...find("structure")].map((f) => f.text).concat((a?.ai?.gaps.length ? a.ai.gaps : a?.ai?.actions ?? []).slice(0, 4), a || !e ? [] : e.suggestions.filter((s) => !OTHER_STEP.test(s)).slice(0, 4));
    if (e?.ownFall) gaps.unshift(`Clicks fell from ${e.prevClicks ?? 0} to ${e.clicks}, more than on the rest of the site. Look for prices, dates and offers that are out of date.`);
    if (gaps.length) out.push({ id: "content", priority: gaps.length >= 2 ? "high" : "medium", title: "Improve the text", why: gaps, action: "refresh" });
  }

  // Links. Adding one doesn't change what the page is about, so these don't wait.
  const next = theirs ?? x.linkTo?.[0], ideas = x.linkIdeas ?? { in: 0, out: 0 };
  if (next && x.here) out.push({ id: "links", priority: theirs ? "high" : "medium", title: `Link “${next.phrase}” to ${pathOf(next.page)}`, why: ["Your keyword map gives this search to that page, so link to it instead of covering it here."], action: "link", href: `${x.here}&${new URLSearchParams({ words: next.phrase, to: next.page })}#add-link`, label: "Add this link" });
  if (ideas.in + ideas.out) out.push({ id: "link-ideas", priority: "medium", title: "Add the links the site scan found", why: [ideas.in ? `${many(ideas.in, "page")} could link here with words already in the text.` : "", ideas.out ? `This page has words that could open ${many(ideas.out, "other page")}.` : ""].filter(Boolean), action: "link", href: "#page-links", label: "Choose the links" });

  const schema = x.schemaTool ? find("schema").map((f) => `${f.text} ${f.fix}`) : [];
  if (schema.length) out.push({ id: "schema", priority: "low", title: "Tell Google what kind of page this is (schema)", why: schema, action: "link", href: tool("schema"), label: "Open Schema" });
  if (x.openIssues.length) out.push({ id: "technical", priority: x.openIssues.some((i) => i.severity === "high") ? "high" : "medium", title: `Fix the ${x.openIssues.length === 1 ? "problem" : `${x.openIssues.length} problems`} found on this page`, why: x.openIssues.map((i) => i.title), action: "link", href: "#page-problems", label: x.openIssues.length === 1 ? "See the problem" : "See the problems" });
  const media = find("media");
  if (media.length && !x.openIssues.some((i) => /alt text/i.test(i.title))) out.push({ id: "images", priority: "low", title: "Describe the images", why: [...media.map((f) => f.text), "Scan the site and the Hub drafts the descriptions."], action: "link", href: tool("technical"), label: "Open Site problems" });

  const rank = { high: 0, medium: 1, low: 2 }, FIRST = ["blocked", "approve", "held", "by-hand", "draft", "index", "analyse"], first = (s: ImproveStep) => (FIRST.includes(s.id) ? FIRST.indexOf(s.id) : FIRST.length);
  return out.sort((p, q) => first(p) - first(q) || rank[p.priority] - rank[q.priority]);
}

const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0] ?? "");
/** What an empty list stands on, so "nothing to do" never hides something nobody looked at. */
export function checkedText(x: { page: string | null; links: string | null; search: boolean }): { complete: boolean; text: string } {
  const parts: [string, string | null | boolean][] = [["title, description and heading", x.page], ["its searches", x.search], ["links", x.links]];
  const yes = parts.flatMap(([t, v]) => (v ? [typeof v === "string" ? `${t} (${v})` : t] : [])), no = parts.flatMap(([t, v]) => (v ? [] : [t]));
  return { complete: !no.length, text: [yes.length ? `Checked: ${list(yes)}.` : "", no.length ? `Not checked yet: ${list(no)}.` : ""].filter(Boolean).join(" ") };
}
