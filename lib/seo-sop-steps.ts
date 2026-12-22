/**
 * The agency's SEO SOP as the Hub's SEO workflow: 10 steps in order, plus the site health check before step 4 and the
 * quality check before publishing. Each step has its output, its checklist and the page where the work is done.
 * Checklist items are ticked by the Hub when it can see the answer, otherwise by a person.
 * Pure (no server imports) so scripts/test-seo-sop-steps.mjs can import it.
 */

export type StepKey = "research" | "filter" | "map" | "pages" | "health" | "queries" | "rich" | "ai" | "onpage" | "schema" | "indexing" | "results";
export type CheckItem = { key: string; label: string; manual?: true };
export type SopStep = { key: StepKey; n: string; title: string; output: string; href: string; act: string; tools: { slug: string; label: string; href?: string }[]; checklist: CheckItem[] };

export const SOP_STEPS: SopStep[] = [
  { key: "research", n: "1", title: "Keyword research", output: "Raw keyword list with volume, per service", href: "/seo/services", act: "Add services and pull keywords", tools: [
    { slug: "services", label: "Services & seeds" }, { slug: "sheet", label: "Keyword sheet" }, { slug: "keywords", label: "Keyword ideas" }, { slug: "search-data", label: "Search terms" },
  ], checklist: [
    { key: "services", label: "Services and segments listed" }, { key: "seeds", label: "Seeds written per service in all three groups" },
    { key: "sources", label: "Expanded with at least three sources" }, { key: "data", label: "Volume and Search Console data pulled for every keyword" },
  ] },
  { key: "filter", n: "2", title: "Sorting and filtering", output: "Buyer-intent keywords kept, the rest excluded with a reason", href: "/seo/sheet?view=check", act: "Tag keywords keep or drop", tools: [
    { slug: "sheet", label: "Check & tag", href: "/seo/sheet?view=check" }, { slug: "sheet-ready", label: "Ready to decide", href: "/seo/sheet?view=ready" }, { slug: "sheet-excluded", label: "Excluded keywords", href: "/seo/sheet?view=excluded" },
  ], checklist: [
    { key: "serp", label: "Google results known for every High and Medium keyword" }, { key: "verdict", label: "Every keyword has a verdict" },
    { key: "excluded", label: "Excluded keywords logged with reasons" }, { key: "priority", label: "Priority set: High, Medium, Low, Hold" },
  ] },
  { key: "map", n: "3", title: "Mapping with intent", output: "One primary keyword per page, supporting keywords grouped, gaps listed", href: "/seo/review", act: "Build the Keyword Review", tools: [
    { slug: "review", label: "Keyword Review" }, { slug: "review-map", label: "Keyword Map", href: "/seo/review?view=map" }, { slug: "rankings", label: "Rank tracking" },
  ], checklist: [
    { key: "high_page", label: "Every High keyword has a page" }, { key: "no_dupes", label: "No primary keyword or intent used twice" },
    { key: "gaps", label: "Gaps listed as new pages" }, { key: "tracking", label: "Rank tracking set up per page" },
  ] },
  { key: "health", n: "✓", title: "Site health & security", output: "No hack, spam pages or hidden links before pages are edited", href: "/seo/site-check", act: "Run the site check", tools: [
    { slug: "site-check", label: "Health & security" }, { slug: "technical", label: "Site problems" },
  ], checklist: [
    { key: "spam", label: "No spam pages in search or the sitemap" }, { key: "hidden_links", label: "No hidden links in page content" },
    { key: "plugins", label: "Admin users and plugins checked (no unknown admins, no nulled plugins)", manual: true },
    { key: "files", label: "Uploads, mu-plugins and themes checked over FTP for planted PHP", manual: true },
  ] },
  { key: "pages", n: "4", title: "Create or edit pages", output: "Page brief per URL: a new page or a rewrite of an existing one", href: "/seo/briefs", act: "Write page briefs", tools: [
    { slug: "briefs", label: "Page briefs" }, { slug: "pages", label: "All pages" }, { slug: "content", label: "New articles" }, { slug: "content-refresh", label: "Improve pages" },
  ], checklist: [
    { key: "briefs", label: "A brief for every page in the Keyword Review" }, { key: "dump", label: "Live content read before writing (backup kept)" },
    { key: "proposed", label: "Current → Proposed sent for approval" }, { key: "menu", label: "Menu links every new buyer page", manual: true },
  ] },
  { key: "queries", n: "5", title: "Solve hidden queries", output: "Every question behind the keyword listed and answered on the page", href: "/seo/briefs?tab=queries", act: "Answer buyer questions", tools: [
    { slug: "briefs", label: "Hidden queries", href: "/seo/briefs?tab=queries" }, { slug: "facts", label: "Client questions", href: "/seo/facts" }, { slug: "insights", label: "Competing pages" },
  ], checklist: [
    { key: "four_sources", label: "Hidden query list built from at least four sources" }, { key: "types", label: "Every query type covered or marked not relevant" },
    { key: "answered", label: "Every query answered on the page or asked to the client" },
  ] },
  { key: "rich", n: "6", title: "Rich content", output: "Complete, specific, scannable page", href: "/seo/briefs?tab=content", act: "Fix page content", tools: [
    { slug: "briefs", label: "Content check", href: "/seo/briefs?tab=content" }, { slug: "content", label: "New articles" }, { slug: "ctr-rewriter", label: "Titles & descriptions" },
  ], checklist: [
    { key: "structure", label: "Service pages follow the 10-part structure" }, { key: "wording", label: "No off-offer wording or unproven claims" },
    { key: "facts_block", label: "Key facts block from client data only" },
  ] },
  { key: "ai", n: "7", title: "AI search optimisation", output: "Content that AI assistants can read, trust and quote", href: "/seo/ai-search", act: "Check AI search access", tools: [
    { slug: "ai-search", label: "AI access & llms.txt" }, { slug: "ai-visibility", label: "AI visibility log", href: "/seo/ai-search?tab=visibility" },
  ], checklist: [
    { key: "robots", label: "robots.txt allows the AI crawlers" }, { key: "server_html", label: "Full text is in the server HTML" },
    { key: "llms", label: "/llms.txt lists the key service pages (hand-written)" }, { key: "org", label: "One Organization node with sameAs links" },
    { key: "listings", label: "Same name, address and phone on Google Business Profile, Bing Places, LinkedIn and directories", manual: true },
    { key: "tested", label: "Assistants tested this month (who appears, which sources are cited)" },
  ] },
  { key: "onpage", n: "8", title: "On-page SEO", output: "Title, meta, H1, headings, URL, links, images done", href: "/seo/briefs?tab=onpage", act: "Fix titles, H1s and links", tools: [
    { slug: "briefs", label: "On-page check", href: "/seo/briefs?tab=onpage" }, { slug: "ctr-rewriter", label: "Titles & descriptions" }, { slug: "internal-links", label: "Internal links" }, { slug: "missing-images", label: "Image alt text" }, { slug: "technical", label: "Site problems" },
  ], checklist: [
    { key: "one_meta", label: "One title and one meta description per URL" }, { key: "one_h1", label: "One H1 per page" },
    { key: "broken", label: "No broken links or 404s on mapped URLs" }, { key: "https", label: "HTTPS everywhere, www/non-www consistent" },
    { key: "forms", label: "Forms work and leads reach the CRM or sheet", manual: true },
  ] },
  { key: "schema", n: "9", title: "Schema", output: "Structured data that matches the visible page", href: "/seo/schema", act: "Check schema", tools: [{ slug: "schema", label: "Schema check" }], checklist: [
    { key: "valid", label: "No schema errors on mapped pages" }, { key: "one_org", label: "No duplicate Organization" }, { key: "matches", label: "Schema matches the visible page (FAQ word for word)" },
    { key: "rich_results", label: "Rich Results Test passes", manual: true },
  ] },
  { key: "indexing", n: "10", title: "Indexing", output: "Page crawled, indexed and tracked", href: "/seo/indexing", act: "Submit pages to Google", tools: [
    { slug: "indexing", label: "Index coverage" }, { slug: "changes", label: "Change log" },
  ], checklist: [
    { key: "submitted", label: "Every new or changed page submitted (IndexNow + URL Inspection)" }, { key: "indexed", label: "Mapped pages indexed (“URL is on Google”)" },
    { key: "no_404", label: "No mapped URL returns 404" }, { key: "monthly", label: "Pages report reviewed this month; robots.txt and sitemap still correct", manual: true },
  ] },
  { key: "results", n: "★", title: "Monthly report", output: "Clicks, keyword movement by page, pages done, leads, indexing fixes, AI check, next month's pages", href: "/seo/reports", act: "Send the monthly report", tools: [
    { slug: "performance", label: "Search performance" }, { slug: "changes", label: "History & results" }, { slug: "reports", label: "SEO report" },
  ], checklist: [{ key: "report", label: "Monthly report sent", manual: true }] },
];

/** Numbers the Hub can see for one client, used to tick checklist items itself. */
export type SopFacts = {
  services: number; servicesWithSegments: number; seedGroupsPerService: number[]; keywords: number; sources: number; withData: number;
  googleDue: number; googleDone: number; pending: number; excludedNoReason: number; keptNoPriority: number;
  highKeywords: number; highMapped: number; duplicatePrimaries: number; gaps: number; pages: number; pagesTracked: number;
  spamPages: number | null; hiddenLinks: number | null;
  briefs: number; pagesRead: number; proposed: number;
  querySourcesPerPage: number[]; typesCoveredPerPage: number[]; unansweredQueries: number;
  richOk: number; wordingHits: number; factsBlockOk: number;
  aiBlocked: number | null; serverHtmlOk: boolean | null; llmsHandWritten: boolean | null; orgCount: number | null; aiChecksThisMonth: number;
  duplicateMeta: number | null; duplicateH1: number | null; broken: number | null; httpsOk: boolean | null;
  schemaErrors: number | null; schemaPagesChecked: number; faqMismatch: number | null;
  submitted: number; mappedLive: number; mappedIndexed: number; mapped404: number;
};
export type Ticks = Record<string, { at: string; by: string }>;
export type ItemState = { key: string; label: string; done: boolean; manual: boolean; detail: string };
export type StepState = { step: SopStep; items: ItemState[]; done: number; total: number; status: "done" | "doing" | "todo" };

const all = (xs: number[], min: number) => xs.length > 0 && xs.every((x) => x >= min);
/** Auto answers: [done, detail]. Undefined = a person ticks it. */
export function autoCheck(step: StepKey, key: string, f: SopFacts): [boolean, string] | undefined {
  const k = `${step}.${key}`;
  switch (k) {
    case "research.services": return [f.services > 0 && f.servicesWithSegments === f.services, `${f.services} service${f.services === 1 ? "" : "s"}, ${f.servicesWithSegments} with buyer segments`];
    case "research.seeds": return [all(f.seedGroupsPerService, 3), f.seedGroupsPerService.length ? `${f.seedGroupsPerService.filter((n) => n >= 3).length} of ${f.seedGroupsPerService.length} services have all three seed groups` : "No services yet"];
    case "research.sources": return [f.sources >= 3, `${f.sources} source${f.sources === 1 ? "" : "s"} used`];
    case "research.data": return [f.keywords > 0 && f.withData === f.keywords, `${f.withData} of ${f.keywords} keywords have volume or Search Console data`];
    case "filter.serp": return [f.googleDue === 0 && f.googleDone > 0, !f.googleDue && !f.googleDone ? "No Google results on record yet" : f.googleDue ? `${f.googleDue} High and Medium keyword${f.googleDue === 1 ? "" : "s"} to check on Google, ${f.googleDone} known` : `${f.googleDone} High and Medium keywords known, none left to check`];
    case "filter.verdict": return [f.keywords > 0 && f.pending === 0, `${f.pending} keyword${f.pending === 1 ? "" : "s"} still to decide`];
    case "filter.excluded": return [f.keywords > 0 && f.excludedNoReason === 0, !f.keywords ? "No keywords yet" : f.excludedNoReason ? `${f.excludedNoReason} excluded without a reason` : "Every exclusion has a reason"];
    case "filter.priority": return [f.keywords > 0 && f.keptNoPriority === 0, f.keptNoPriority ? `${f.keptNoPriority} kept keywords without a priority` : "All kept keywords have a priority"];
    case "map.high_page": return [f.highKeywords > 0 && f.highMapped === f.highKeywords, `${f.highMapped} of ${f.highKeywords} High keywords on a page`];
    case "map.no_dupes": return [f.pages > 0 && f.duplicatePrimaries === 0, f.duplicatePrimaries ? `${f.duplicatePrimaries} clash${f.duplicatePrimaries === 1 ? "" : "es"}` : "No clashes"];
    case "map.gaps": return [f.pages > 0, `${f.gaps} new page${f.gaps === 1 ? "" : "s"} to create`];
    case "map.tracking": return [f.pages > 0 && f.pagesTracked === f.pages, `${f.pagesTracked} of ${f.pages} pages tracked as a rank group`];
    case "health.spam": return f.spamPages === null ? undefined : [f.spamPages === 0, f.spamPages ? `${f.spamPages} spam-looking URLs` : "None found"];
    case "health.hidden_links": return f.hiddenLinks === null ? undefined : [f.hiddenLinks === 0, f.hiddenLinks ? `${f.hiddenLinks} pages with hidden links` : "None found"];
    case "pages.briefs": return [f.pages > 0 && f.briefs === f.pages, `${f.briefs} of ${f.pages} pages have a brief`];
    case "pages.dump": return [f.pages > 0 && f.pagesRead >= f.pages - f.gaps, `${f.pagesRead} of ${f.pages - f.gaps} existing pages read`];
    case "pages.proposed": return [f.proposed > 0, `${f.proposed} change${f.proposed === 1 ? "" : "s"} sent for approval`];
    case "queries.four_sources": return [all(f.querySourcesPerPage, 4), `${f.querySourcesPerPage.filter((n) => n >= 4).length} of ${f.querySourcesPerPage.length} pages with four or more sources`];
    case "queries.types": return [all(f.typesCoveredPerPage, 9), `${f.typesCoveredPerPage.filter((n) => n >= 9).length} of ${f.typesCoveredPerPage.length} pages cover all nine types`];
    case "queries.answered": return [f.briefs > 0 && f.unansweredQueries === 0, `${f.unansweredQueries} question${f.unansweredQueries === 1 ? "" : "s"} not answered or logged`];
    case "rich.structure": return [f.pagesRead > 0 && f.richOk === f.pagesRead, `${f.richOk} of ${f.pagesRead} pages pass the content check`];
    case "rich.wording": return [f.pagesRead > 0 && f.wordingHits === 0, f.wordingHits ? `${f.wordingHits} off-offer or claim word${f.wordingHits === 1 ? "" : "s"} found` : "Clean"];
    case "rich.facts_block": return [f.pagesRead > 0 && f.factsBlockOk === f.pagesRead, `${f.factsBlockOk} of ${f.pagesRead} pages have a facts block`];
    case "ai.robots": return f.aiBlocked === null ? undefined : [f.aiBlocked === 0, f.aiBlocked ? `${f.aiBlocked} AI crawler${f.aiBlocked === 1 ? "" : "s"} blocked` : "All allowed"];
    case "ai.server_html": return f.serverHtmlOk === null ? undefined : [f.serverHtmlOk, f.serverHtmlOk ? "Text is in the HTML" : "Text loads only with JavaScript"];
    case "ai.llms": return f.llmsHandWritten === null ? undefined : [f.llmsHandWritten, f.llmsHandWritten ? "Hand-written list found" : "Missing or plugin-made"];
    case "ai.org": return f.orgCount === null ? undefined : [f.orgCount === 1, `${f.orgCount} Organization node${f.orgCount === 1 ? "" : "s"} on the home page`];
    case "ai.tested": return [f.aiChecksThisMonth > 0, `${f.aiChecksThisMonth} assistant answer${f.aiChecksThisMonth === 1 ? "" : "s"} logged this month`];
    case "onpage.one_meta": return f.duplicateMeta === null ? undefined : [f.duplicateMeta === 0, f.duplicateMeta ? `${f.duplicateMeta} pages with more or fewer than one` : "One each"];
    case "onpage.one_h1": return f.duplicateH1 === null ? undefined : [f.duplicateH1 === 0, f.duplicateH1 ? `${f.duplicateH1} pages without exactly one H1` : "One each"];
    case "onpage.broken": return f.broken === null ? undefined : [f.broken === 0, f.broken ? `${f.broken} broken` : "None"];
    case "onpage.https": return f.httpsOk === null ? undefined : [f.httpsOk, f.httpsOk ? "OK" : "Mixed http/https or www"];
    case "schema.valid": return f.schemaErrors === null ? undefined : [f.schemaPagesChecked > 0 && f.schemaErrors === 0, `${f.schemaErrors} error${f.schemaErrors === 1 ? "" : "s"} on ${f.schemaPagesChecked} pages checked`];
    case "schema.one_org": return f.orgCount === null ? undefined : [f.orgCount <= 1, `${f.orgCount} Organization node${f.orgCount === 1 ? "" : "s"}`];
    case "schema.matches": return f.faqMismatch === null ? undefined : [f.faqMismatch === 0, f.faqMismatch ? `${f.faqMismatch} pages where FAQ schema differs from the page` : "Matches"];
    case "indexing.submitted": return [f.mappedLive > 0 && f.submitted >= f.mappedLive, `${f.submitted} of ${f.mappedLive} live mapped pages submitted`];
    case "indexing.indexed": return [f.mappedLive > 0 && f.mappedIndexed === f.mappedLive, `${f.mappedIndexed} of ${f.mappedLive} indexed`];
    case "indexing.no_404": return [f.mappedLive > 0 && f.mapped404 === 0, !f.mappedLive ? "No live pages on the map yet" : f.mapped404 ? `${f.mapped404} mapped URL${f.mapped404 === 1 ? "" : "s"} return 404: fix first` : "None"];
  }
  return undefined;
}

/** Each step's checklist with what is done, from the Hub's facts and the team's ticks. */
export function stepStates(f: SopFacts, ticks: Ticks): StepState[] {
  return SOP_STEPS.map((step) => {
    const items = step.checklist.map((it): ItemState => {
      const auto = it.manual ? undefined : autoCheck(step.key, it.key, f);
      const tick = ticks[`${step.key}.${it.key}`];
      if (auto) return { key: it.key, label: it.label, done: auto[0] || Boolean(tick), manual: false, detail: tick && !auto[0] ? `${auto[1]} · ticked by ${tick.by}` : auto[1] };
      return { key: it.key, label: it.label, done: Boolean(tick), manual: true, detail: tick ? `Ticked by ${tick.by} on ${tick.at.slice(0, 10)}` : "Tick when done" };
    });
    const done = items.filter((i) => i.done).length;
    return { step, items, done, total: items.length, status: done === items.length ? "done" : done > 0 ? "doing" : "todo" };
  });
}

/** The step to work on now: the first one in SOP order that isn't done (the monthly report never blocks). */
export function currentStep(states: StepState[]): StepState | null {
  return states.find((s) => s.status !== "done" && s.step.key !== "results") ?? null;
}

/** Which step a Search page belongs to, for the menu. */
export function stepOf(path: string, view?: string | null): StepKey | null {
  const slug = path.startsWith("/seo/") ? path.slice(5).split("/")[0] : null;
  if (!slug) return null;
  if (slug === "sheet") return view === "check" || view === "excluded" ? "filter" : "research";
  if (slug === "briefs") return null;
  for (const s of SOP_STEPS) if (s.tools.some((t) => t.slug === slug)) return s.key;
  return null;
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
export type PhaseState = { phase: Phase; steps: StepState[]; done: number; total: number; status: "done" | "doing" | "todo" };
export const phaseOf = (k: StepKey) => PHASES.find((p) => p.steps.includes(k))!;
export function phaseStates(states: StepState[]): PhaseState[] {
  return PHASES.map((phase) => {
    const steps = phase.steps.map((k) => states.find((s) => s.step.key === k)!);
    const done = steps.reduce((n, s) => n + s.done, 0), total = steps.reduce((n, s) => n + s.total, 0);
    return { phase, steps, done, total, status: steps.every((s) => s.status === "done") ? "done" : done > 0 ? "doing" : "todo" };
  });
}

/** The one thing to do next: the first open item of the current step, with where to do it. */
export type NextAction = { phase: Phase; step: SopStep; item: ItemState | null; label: string; href: string };
export function nextAction(states: StepState[]): NextAction | null {
  const cur = currentStep(states);
  if (!cur) return null;
  return { phase: phaseOf(cur.step.key), step: cur.step, item: cur.items.find((i) => !i.done) ?? null, label: cur.step.act, href: cur.step.href };
}
