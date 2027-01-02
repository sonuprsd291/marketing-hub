/**
 * The agency's SEO SOP as the Hub's SEO workflow: 12 steps, numbered once and in the order the four phases show them. Each step has its output, its checklist and the page where the work is done.
 * Checklist items are ticked by the Hub when it can see the answer, otherwise by a person.
 * Pure (no server imports) so scripts/test-seo-sop-steps.mjs can import it.
 */
import { SEO_PAGE } from "./seo-pages";
import type { Platform } from "./website-type";

export type StepKey = "research" | "filter" | "map" | "pages" | "health" | "queries" | "rich" | "ai" | "onpage" | "schema" | "indexing" | "results";
export type CheckItem = { key: string; label: string; manual?: true };
export type SopStep = { key: StepKey; n: string; title: string; output: string; href: string; act: string; checklist: CheckItem[] };

export const SOP_STEPS: SopStep[] = [
  { key: "research", n: "1", title: SEO_PAGE.services, output: "Raw keyword list with volume, per service", href: "/seo/services", act: "Add services and find keywords", checklist: [
    { key: "services", label: "Services and segments listed" }, { key: "seeds", label: "Seeds for every service in all three groups" },
    { key: "planner", label: "Keywords found in Google Keyword Planner" },
    { key: "sources", label: "Expanded with at least three sources" }, { key: "data", label: "Volume and Search Console data pulled for every keyword" },
  ] },
  { key: "filter", n: "2", title: SEO_PAGE.sheet, output: "Buyer-intent keywords kept, the rest excluded with a reason", href: "/seo/sheet", act: "Tag keywords keep or drop", checklist: [
    { key: "serp", label: "Google results known for every High and Medium keyword" }, { key: "verdict", label: "Every keyword has a verdict" },
    { key: "excluded", label: "Excluded keywords logged with reasons" }, { key: "priority", label: "Priority set: High, Medium, Low, Hold" },
  ] },
  { key: "map", n: "3", title: SEO_PAGE.review, output: "One main keyword per page, supporting keywords grouped, gaps listed", href: "/seo/review", act: "Build the Keyword Review", checklist: [
    { key: "high_page", label: "Every High keyword has a page" }, { key: "no_dupes", label: "No primary keyword or intent used twice" },
    { key: "gaps", label: "Gaps listed as new pages" }, { key: "tracking", label: "Rank tracking set up per page" },
  ] },
  { key: "health", n: "4", title: SEO_PAGE["site-check"], output: "No hack, spam pages or hidden links before pages are edited", href: "/seo/site-check", act: "Run the site check", checklist: [
    { key: "spam", label: "No spam pages in search or the sitemap" }, { key: "hidden_links", label: "No hidden links in page content" },
    { key: "plugins", label: "Admin users and plugins checked: nobody unknown, nothing nobody installed", manual: true },
    { key: "files", label: "Website files checked: no PHP files in uploads, nothing unknown in mu-plugins and themes", manual: true },
  ] },
  { key: "ai", n: "5", title: SEO_PAGE["ai-search"], output: "Content that AI assistants can read, trust and quote", href: "/seo/ai-search", act: "Check AI search access", checklist: [
    { key: "robots", label: "robots.txt allows the AI crawlers" }, { key: "server_html", label: "Full text is in the server HTML" },
    { key: "llms", label: "/llms.txt introduces the business and lists its key pages" }, { key: "org", label: "One Organization node with sameAs links" },
    { key: "listings", label: "Same name, address and phone on Google Business Profile, Bing Places, LinkedIn and directories", manual: true },
    { key: "tested", label: "Assistants tested this month (who appears, which sources are cited)" },
  ] },
  { key: "pages", n: "6", title: SEO_PAGE.briefs, output: "Page brief per URL: a new page or a rewrite of an existing one", href: "/seo/briefs", act: "Write page briefs", checklist: [
    { key: "briefs", label: "A brief for every page in the Keyword Review" }, { key: "dump", label: "Live content read before writing (backup kept)" },
    { key: "proposed", label: "Current → Proposed sent for approval" }, { key: "menu", label: "Menu links every new buyer page", manual: true },
  ] },
  { key: "queries", n: "7", title: "Buyer questions", output: "Every question behind the keyword listed and answered on the page", href: "/seo/briefs?tab=queries", act: "Answer buyer questions", checklist: [
    { key: "four_sources", label: "Questions collected from at least four sources" }, { key: "types", label: "Every type of question covered or marked not relevant" },
    { key: "answered", label: "Every question answered on the page or asked to the client" },
  ] },
  { key: "rich", n: "8", title: "Page content", output: "Complete, specific, scannable page", href: "/seo/briefs?tab=content", act: "Fix page content", checklist: [
    { key: "structure", label: "Service pages follow the 10-part structure" }, { key: "wording", label: "No off-offer wording or unproven claims" },
    { key: "facts_block", label: "Key facts block from client data only" },
  ] },
  { key: "onpage", n: "9", title: "On-page SEO", output: "Title, meta, H1, headings, URL, links, images done", href: "/seo/briefs?tab=onpage", act: "Fix titles, H1s and links", checklist: [
    { key: "one_meta", label: "One title and one meta description per URL" }, { key: "one_h1", label: "One H1 per page" },
    { key: "broken", label: "No broken links or 404s on mapped URLs" }, { key: "https", label: "HTTPS everywhere, www/non-www consistent" },
    { key: "forms", label: "Forms work and leads reach the CRM or sheet", manual: true },
  ] },
  { key: "schema", n: "10", title: SEO_PAGE.schema, output: "Structured data that matches the visible page", href: "/seo/schema", act: "Check schema", checklist: [
    { key: "valid", label: "No schema errors on mapped pages" }, { key: "one_org", label: "No duplicate Organization" }, { key: "matches", label: "Schema matches the visible page (FAQ word for word)" },
    { key: "rich_results", label: "Rich Results Test passes", manual: true },
  ] },
  { key: "indexing", n: "11", title: SEO_PAGE.indexing, output: "Page crawled, indexed and tracked", href: "/seo/indexing", act: "Submit pages to Google", checklist: [
    { key: "submitted", label: "Every new or changed page submitted (IndexNow + URL Inspection)" }, { key: "indexed", label: "Mapped pages indexed (“URL is on Google”)" },
    { key: "no_404", label: "No mapped URL returns 404" }, { key: "monthly", label: "Pages report reviewed this month; robots.txt and sitemap still correct", manual: true },
  ] },
  { key: "results", n: "12", title: "Client reports", output: "Clicks, keyword movement by page, pages done, leads, indexing fixes, AI check, next month's pages", href: "/reports", act: "Send the monthly report", checklist: [{ key: "report", label: "Monthly report sent", manual: true }] },
];

/** Numbers the Hub can see for one client, used to tick checklist items itself. */
export type SopFacts = {
  services: number; servicesWithSegments: number; seedGroupsPerService: number[]; plannerKeywords: number; keywords: number; sources: number; withData: number;
  googleDue: number; googleDone: number; pending: number; /** of those: excluded by a rule, not confirmed */ pendingByRule?: number; excludedNoReason: number; keptNoPriority: number;
  highKeywords: number; highMapped: number; duplicatePrimaries: number; gaps: number; pages: number; pagesTracked: number;
  spamPages: number | null; spamToCheck: number; hiddenLinks: number | null;
  briefs: number; pagesRead: number; proposed: number;
  querySourcesPerPage: number[]; typesCoveredPerPage: number[]; unansweredQueries: number;
  richOk: number; wordingHits: number; factsBlockOk: number;
  aiBlocked: number | null; serverHtmlOk: boolean | null; llmsOk: boolean | null; orgCount: number | null; aiChecksThisMonth: number;
  duplicateMeta: number | null; duplicateH1: number | null; broken: number | null; httpsOk: boolean | null;
  schemaErrors: number | null; schemaPagesChecked: number; faqMismatch: number | null;
  submitted: number; mappedLive: number; mappedIndexed: number; mapped404: number;
  excluded?: number; kept?: number; questions?: number;
  /** Names of what is still open, per checklist item ("research.data"), so nothing left behind is forgotten. */ left?: Record<string, string[]>;
  /** What the site runs on, so a checklist never asks for something the site doesn't have. */ platform?: Platform | null;
};
/** Site safety checks in the words of the platform. The keys, and so the ticks, stay the same. */
const PLATFORM_LABEL: Record<Platform, Record<string, string>> = {
  wordpress: {},
  shopify: { "health.plugins": "Staff accounts and apps checked: nobody unknown, no app nobody uses", "health.files": "Theme code checked for scripts and links nobody added" },
  other: { "health.plugins": "Admin users and extensions checked: nobody unknown", "health.files": "Website files checked for code nobody added" },
};
export type Ticks = Record<string, { at: string; by: string }>;
export type ItemState = { key: string; label: string; done: boolean; manual: boolean; detail: string; /** Counted from the list itself: a tick can't say it is done while something is left. */ counted?: boolean; /** The Hub answers this one itself, but has not looked yet. */ unchecked?: boolean; /** What is still open: how many, and their names when known. An item can be done with a few left. */ left?: { n: number; names: string[] } };
export type StepState = { step: SopStep; items: ItemState[]; done: number; total: number; status: "done" | "doing" | "todo"; /** Nothing here has been checked yet: "not checked", never "0 of 6". */ unchecked: boolean };
export const NOT_CHECKED = "Not checked yet";
/** "2/6", or that nothing was checked yet. */
export const countText = (s: { done: number; total: number; unchecked?: boolean }) => (s.unchecked ? NOT_CHECKED : `${s.done}/${s.total}`);

/** This share finished counts as done: a few stragglers never send a client back to an earlier step. They are listed instead. */
export const DONE_SHARE = 0.95;
const atLeast = (xs: number[], min: number) => xs.filter((x) => x >= min).length;
/** Items that are a count, as [finished, all]. Checks where one is too many (spam, 404s, clashes, errors) are not here: those need zero. */
const PARTS: Record<string, (f: SopFacts) => [number, number]> = {
  "research.services": (f) => [f.servicesWithSegments, f.services],
  "research.seeds": (f) => [atLeast(f.seedGroupsPerService, 3), f.seedGroupsPerService.length],
  "research.data": (f) => [f.withData, f.keywords],
  "filter.serp": (f) => [f.googleDone, f.googleDone + f.googleDue],
  "filter.verdict": (f) => [f.keywords - f.pending, f.keywords],
  "filter.excluded": (f) => [(f.excluded ?? f.excludedNoReason) - f.excludedNoReason, f.excluded ?? f.excludedNoReason],
  "filter.priority": (f) => [(f.kept ?? f.keptNoPriority) - f.keptNoPriority, f.kept ?? f.keptNoPriority],
  "map.high_page": (f) => [f.highMapped, f.highKeywords],
  "map.tracking": (f) => [f.pagesTracked, f.pages],
  "pages.briefs": (f) => [f.briefs, f.pages],
  "pages.dump": (f) => [Math.min(f.pagesRead, f.pages - f.gaps), f.pages - f.gaps],
  "queries.four_sources": (f) => [atLeast(f.querySourcesPerPage, 4), f.querySourcesPerPage.length],
  "queries.types": (f) => [atLeast(f.typesCoveredPerPage, 9), f.typesCoveredPerPage.length],
  "queries.answered": (f) => [(f.questions ?? f.unansweredQueries) - f.unansweredQueries, f.questions ?? f.unansweredQueries],
  "rich.structure": (f) => [f.richOk, f.pagesRead],
  "rich.facts_block": (f) => [f.factsBlockOk, f.pagesRead],
  "indexing.submitted": (f) => [Math.min(f.submitted, f.mappedLive), f.mappedLive],
  "indexing.indexed": (f) => [f.mappedIndexed, f.mappedLive],
};
/** Enough of it is finished. `none` = the answer when there is nothing to count. */
const enough = (k: string, f: SopFacts, none = false) => { const [n, of] = PARTS[k](f); return of > 0 ? n / of >= DONE_SHARE : none; };
/** What is still open on a counted item, with names when the Hub has them. */
export function leftOf(k: string, f: SopFacts): { n: number; names: string[] } | undefined {
  const [n, of] = PARTS[k]?.(f) ?? [0, 0];
  return of > n ? { n: of - n, names: f.left?.[k] ?? [] } : undefined;
}
/** Auto answers: [done, detail]. Undefined = a person ticks it. */
export function autoCheck(step: StepKey, key: string, f: SopFacts): [boolean, string] | undefined {
  const k = `${step}.${key}`;
  switch (k) {
    case "research.services": return [enough(k, f), `${f.services} service${f.services === 1 ? "" : "s"}, ${f.servicesWithSegments} with buyer segments`];
    case "research.seeds": return [enough(k, f), f.seedGroupsPerService.length ? `${f.seedGroupsPerService.filter((n) => n >= 3).length} of ${f.seedGroupsPerService.length} services have all three seed groups` : "No services yet"];
    case "research.planner": return [f.plannerKeywords > 0, `${f.plannerKeywords} keyword${f.plannerKeywords === 1 ? "" : "s"} from Keyword Planner`];
    case "research.sources": return [f.sources >= 3, `${f.sources} source${f.sources === 1 ? "" : "s"} used`];
    case "research.data": return [enough(k, f), `${f.withData} of ${f.keywords} keywords have volume or Search Console data`];
    case "filter.serp": return [enough(k, f), !f.googleDue && !f.googleDone ? "No Google results on record yet" : f.googleDue ? `${f.googleDue} High and Medium keyword${f.googleDue === 1 ? "" : "s"} to check on Google, ${f.googleDone} known` : `${f.googleDone} High and Medium keywords known, none left to check`];
    case "filter.verdict": return [enough(k, f), `${f.pending} keyword${f.pending === 1 ? "" : "s"} still to decide${f.pendingByRule ? ` (${f.pendingByRule} excluded by rule, not confirmed)` : ""}`];
    case "filter.excluded": return [f.keywords > 0 && enough(k, f, true), !f.keywords ? "No keywords yet" : f.excludedNoReason ? `${f.excludedNoReason} excluded without a reason` : "Every exclusion has a reason"];
    case "filter.priority": return [f.keywords > 0 && enough(k, f, true), f.keptNoPriority ? `${f.keptNoPriority} kept keywords without a priority` : "All kept keywords have a priority"];
    case "map.high_page": return [enough(k, f), `${f.highMapped} of ${f.highKeywords} High keywords on a page`];
    case "map.no_dupes": return [f.pages > 0 && f.duplicatePrimaries === 0, f.duplicatePrimaries ? `${f.duplicatePrimaries} clash${f.duplicatePrimaries === 1 ? "" : "es"}` : "No clashes"];
    case "map.gaps": return [f.pages > 0, `${f.gaps} new page${f.gaps === 1 ? "" : "s"} to create`];
    case "map.tracking": return [enough(k, f), `${f.pagesTracked} of ${f.pages} pages tracked as a rank group`];
    case "health.spam": return f.spamPages === null ? undefined : [f.spamPages === 0 && !f.spamToCheck, f.spamPages ? `${f.spamPages} spam page${f.spamPages === 1 ? "" : "s"} on the site` : f.spamToCheck ? `No spam found; ${f.spamToCheck} page${f.spamToCheck === 1 ? "" : "s"} to look at` : "None found"];
    case "health.hidden_links": return f.hiddenLinks === null ? undefined : [f.hiddenLinks === 0, f.hiddenLinks ? `${f.hiddenLinks} page${f.hiddenLinks === 1 ? "" : "s"} with hidden links` : "None found"];
    case "pages.briefs": return [enough(k, f), `${f.briefs} of ${f.pages} pages have a brief`];
    case "pages.dump": return [f.pages > 0 && enough(k, f, true), `${f.pagesRead} of ${f.pages - f.gaps} existing pages read`];
    case "pages.proposed": return [f.proposed > 0, `${f.proposed} change${f.proposed === 1 ? "" : "s"} sent for approval`];
    case "queries.four_sources": return [enough(k, f), `${f.querySourcesPerPage.filter((n) => n >= 4).length} of ${f.querySourcesPerPage.length} pages with four or more sources`];
    case "queries.types": return [enough(k, f), `${f.typesCoveredPerPage.filter((n) => n >= 9).length} of ${f.typesCoveredPerPage.length} pages cover all nine types`];
    case "queries.answered": return [f.briefs > 0 && enough(k, f, true), `${f.unansweredQueries} question${f.unansweredQueries === 1 ? "" : "s"} not answered or logged`];
    case "rich.structure": return [enough(k, f), `${f.richOk} of ${f.pagesRead} pages pass the content check`];
    case "rich.wording": return [f.pagesRead > 0 && f.wordingHits === 0, f.wordingHits ? `${f.wordingHits} off-offer or claim word${f.wordingHits === 1 ? "" : "s"} found` : "Clean"];
    case "rich.facts_block": return [enough(k, f), `${f.factsBlockOk} of ${f.pagesRead} pages have a facts block`];
    case "ai.robots": return f.aiBlocked === null ? undefined : [f.aiBlocked === 0, f.aiBlocked ? `${f.aiBlocked} AI crawler${f.aiBlocked === 1 ? "" : "s"} blocked` : "All allowed"];
    case "ai.server_html": return f.serverHtmlOk === null ? undefined : [f.serverHtmlOk, f.serverHtmlOk ? "Text is in the HTML" : "Text loads only with JavaScript"];
    case "ai.llms": return f.llmsOk === null ? undefined : [f.llmsOk, f.llmsOk ? "Business and pages described" : "Missing, or it doesn't describe the business and its pages"];
    case "ai.org": return f.orgCount === null ? undefined : [f.orgCount === 1, `${f.orgCount} Organization node${f.orgCount === 1 ? "" : "s"} on the home page`];
    case "ai.tested": return [f.aiChecksThisMonth > 0, `${f.aiChecksThisMonth} assistant answer${f.aiChecksThisMonth === 1 ? "" : "s"} logged this month`];
    case "onpage.one_meta": return f.duplicateMeta === null ? undefined : [f.duplicateMeta === 0, f.duplicateMeta ? `${f.duplicateMeta} pages with more or fewer than one` : "One each"];
    case "onpage.one_h1": return f.duplicateH1 === null ? undefined : [f.duplicateH1 === 0, f.duplicateH1 ? `${f.duplicateH1} pages without exactly one H1` : "One each"];
    case "onpage.broken": return f.broken === null ? undefined : [f.broken === 0, f.broken ? `${f.broken} broken` : "None"];
    case "onpage.https": return f.httpsOk === null ? undefined : [f.httpsOk, f.httpsOk ? "OK" : "Mixed http/https or www"];
    case "schema.valid": return f.schemaErrors === null ? undefined : [f.schemaPagesChecked > 0 && f.schemaErrors === 0, `${f.schemaErrors} error${f.schemaErrors === 1 ? "" : "s"} on ${f.schemaPagesChecked} pages checked`];
    case "schema.one_org": return f.orgCount === null ? undefined : [f.orgCount <= 1, `${f.orgCount} Organization node${f.orgCount === 1 ? "" : "s"}`];
    case "schema.matches": return f.faqMismatch === null ? undefined : [f.faqMismatch === 0, f.faqMismatch ? `${f.faqMismatch} pages where FAQ schema differs from the page` : "Matches"];
    case "indexing.submitted": return [enough(k, f), `${f.submitted} of ${f.mappedLive} live mapped pages submitted`];
    case "indexing.indexed": return [enough(k, f), `${f.mappedIndexed} of ${f.mappedLive} indexed`];
    case "indexing.no_404": return [f.mappedLive > 0 && f.mapped404 === 0, !f.mappedLive ? "No live pages on the map yet" : f.mapped404 ? `${f.mapped404} mapped URL${f.mapped404 === 1 ? "" : "s"} return 404: fix first` : "None"];
  }
  return undefined;
}

/** Each step's checklist with what is done, from the Hub's facts and the team's ticks. */
export function stepStates(f: SopFacts, ticks: Ticks): StepState[] {
  return SOP_STEPS.map((step) => {
    const items = step.checklist.map((it): ItemState => {
      // Not known what the site runs on (null): the wording that fits any site.
      const label = (f.platform !== undefined && PLATFORM_LABEL[f.platform ?? "other"][`${step.key}.${it.key}`]) || it.label;
      const auto = it.manual ? undefined : autoCheck(step.key, it.key, f);
      const tick = ticks[`${step.key}.${it.key}`];
      const open = auto && leftOf(`${step.key}.${it.key}`, f), left = open ? { left: open } : {};
      if (auto && step.key === "filter" && it.key === "verdict") return { ...left, key: it.key, label, done: auto[0], manual: false, detail: auto[1], counted: true };
      if (auto) return { ...left, key: it.key, label, done: auto[0] || Boolean(tick), manual: false, detail: tick && !auto[0] ? `${auto[1]} · ticked by ${tick.by}` : auto[1] };
      if (!it.manual) return { key: it.key, label, done: Boolean(tick), manual: true, unchecked: !tick, detail: tick ? `${NOT_CHECKED} by the Hub · ticked by ${tick.by}` : NOT_CHECKED };
      return { key: it.key, label, done: Boolean(tick), manual: true, detail: tick ? `Ticked by ${tick.by} on ${tick.at.slice(0, 10)}` : "Tick when done" };
    });
    const done = items.filter((i) => i.done).length;
    return { step, items, done, total: items.length, status: done === items.length ? "done" : done > 0 ? "doing" : "todo", unchecked: done === 0 && items.some((i) => i.unchecked) };
  });
}

/** The step to work on now: the first one in SOP order that isn't done (the monthly report never blocks). */
export function currentStep(states: StepState[]): StepState | null {
  return states.find((s) => s.status !== "done" && s.step.key !== "results") ?? null;
}

/** Which step a page of the workflow is: the four page steps share one address and differ by tab. Other SEO pages belong to no step. */
export const BRIEF_TAB_STEP: Record<string, StepKey> = { brief: "pages", queries: "queries", content: "rich", onpage: "onpage" };
export function stepOf(path: string, tab?: string | null): StepKey | null {
  if (path === "/seo/briefs") return BRIEF_TAB_STEP[tab ?? "brief"] ?? "pages";
  return SOP_STEPS.find((s) => s.href.split("?")[0] === path)?.key ?? null;
}

/**
 * The same steps as four phases, which is how the team sees them: find keywords, set the site up once, improve pages
 * one by one, then go live and report. The checklists stay per step; the phases only group them.
 */
export type PhaseKey = "keywords" | "site" | "pages" | "live";
export type Phase = { key: PhaseKey; n: number; title: string; what: string; steps: StepKey[] };
export const PHASES: Phase[] = [
  { key: "keywords", n: 1, title: "Keywords", what: "Find what buyers search for and give each search one page.", steps: ["research", "filter", "map"] },
  { key: "site", n: 2, title: "Site setup", what: "Once per client: site is safe, AI assistants can read it.", steps: ["health", "ai"] },
  { key: "pages", n: 3, title: "Pages", what: "Page by page: brief, questions, content, title and schema, then send for approval.", steps: ["pages", "queries", "rich", "onpage", "schema"] },
  { key: "live", n: 4, title: "Go live", what: "Get approved pages indexed and report the results.", steps: ["indexing", "results"] },
];
export type PhaseState = { phase: Phase; steps: StepState[]; done: number; total: number; status: "done" | "doing" | "todo"; unchecked: boolean };
export const phaseOf = (k: StepKey) => PHASES.find((p) => p.steps.includes(k))!;
export function phaseStates(states: StepState[]): PhaseState[] {
  return PHASES.map((phase) => {
    const steps = phase.steps.map((k) => states.find((s) => s.step.key === k)!);
    const done = steps.reduce((n, s) => n + s.done, 0), total = steps.reduce((n, s) => n + s.total, 0);
    return { phase, steps, done, total, unchecked: steps.every((s) => s.unchecked), status: steps.every((s) => s.status === "done") ? "done" : done > 0 ? "doing" : "todo" };
  });
}

/** The one thing to do next: the first open item of the current step, with where to do it. */
export type NextAction = { phase: Phase; step: SopStep; item: ItemState | null; label: string; href: string };
export function nextAction(states: StepState[]): NextAction | null {
  const cur = currentStep(states);
  if (!cur) return null;
  return { phase: phaseOf(cur.step.key), step: cur.step, item: cur.items.find((i) => !i.done) ?? null, label: cur.step.act, href: cur.step.href };
}
