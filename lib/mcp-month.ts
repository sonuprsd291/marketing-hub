import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, clients, seoIssues, type Client } from "./db";
import { ToolError, resolveClient, range } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { monthStatus } from "./month";
import { cycleProgress } from "./month-cycle";
import { planClientMonth } from "./month-plan";
import { monthWork, teamMembers, memberName, taskToday } from "./tasks";
import { matchMember, monthRange, serviceLabel, onTime, taskLinks, recurrenceLabel, isOverdue } from "./task-rules";
import { clientPage } from "./ctr-rewriter";
import { pageEvidence } from "./refresh-candidates";
import { analysePage, savedPageAnalysis, type PageAnalysis } from "./page-analysis";
import { rankTable } from "./rank-tracker";
import { improvementPlan } from "./page-improve-rules";

/*
 * The monthly cycle (plan → work → approve → report), the team's work report and page improvement through the Claude connector.
 * Planning a month adds Hub tasks; analysing a page reads the live page. Neither changes a website, ad account or social profile.
 */

const app = () => process.env.APP_URL || "";
const hrs = (m: number) => Math.round((m / 60) * 10) / 10;
const ym = (v: string | undefined) => { if (v && !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new ToolError("month: use YYYY-MM."); return v; };
const fail = (e: unknown) => (e instanceof ToolError ? e : new ToolError(e instanceof Error ? e.message : "That could not be done."));

/** This month's plan → work → approve → report status for one client, or every active client (least done first). */
export async function monthProgress(c: Client | null) {
  const list = c ? [c] : await db.select().from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name));
  const s = await monthStatus(list.map((x) => x.id));
  const rows = list.map((x) => {
    const steps = s.steps(x.id);
    return {
      client: x.name, progressPct: cycleProgress(steps), neverPlanned: s.byClient.get(x.id)?.isNew ?? false,
      steps: steps.map((st) => ({ step: st.label, state: st.state, status: st.text, ...(st.late ? { late: true } : {}) })),
      link: `${app()}/clients/${x.id}`,
    };
  }).sort((a, b) => a.progressPct - b.progressPct);
  return { month: s.month.label, reportCovers: s.reportMonth, today: s.today, clients: rows };
}

/** What the team delivered in a month: finished tasks, repeating work logged, hours, on-time rate and what is still open. */
export async function workReport(a: { client?: string; month?: string }) {
  const c = a.client ? await resolveClient(a.client) : null;
  const today = taskToday();
  const m = monthRange(ym(a.month), today.slice(0, 7));
  const [{ done, open, summary, minutesByTask, recurring }, members, names] = await Promise.all([
    monthWork(m, c?.id ?? null), teamMembers(), db.select({ id: clients.id, name: clients.name }).from(clients),
  ]);
  const who = new Map(members.map((u) => [u.id, memberName(u)])), cname = new Map(names.map((n) => [n.id, n.name]));
  const person = (id: string | null) => (id ? who.get(id) ?? "Former member" : "Unassigned");
  const client = (id: string | null) => (id ? cname.get(id) ?? "Archived client" : "Internal (agency)");
  const { total, onTimeRate } = summary;
  return {
    month: m.label, client: c?.name ?? "All clients",
    totals: { finished: total.done, hoursLogged: hrs(total.minutes), onTimePct: onTimeRate(total), stillOpen: total.open, overdueNow: total.overdue },
    finished: [...done].sort((x, y) => +new Date(x.completedAt!) - +new Date(y.completedAt!)).slice(0, 200).map((t) => ({
      title: t.title, ...(c ? {} : { client: client(t.clientId) }), service: serviceLabel(t.service), type: t.type, by: person(t.assigneeId),
      finishedOn: t.completedAt ? new Date(t.completedAt).toISOString().slice(0, 10) : null, due: t.dueDate, onTime: onTime(t), hours: hrs(minutesByTask.get(t.id) ?? 0),
      links: taskLinks(t).map((l) => (l.label ? `${l.label}: ${l.url}` : l.url)), link: `${app()}/tasks/${t.id}`,
    })),
    ongoing: recurring.map((r) => ({ title: r.task.title, ...(c ? {} : { client: client(r.task.clientId) }), service: serviceLabel(r.task.service), repeats: recurrenceLabel(r.task), by: person(r.task.assigneeId), daysWorked: r.entries, linksLogged: r.links, hours: hrs(r.minutes), lastLogged: r.lastDay })),
    overdue: open.filter((t) => isOverdue(t, today)).slice(0, 50).map((t) => ({ title: t.title, ...(c ? {} : { client: client(t.clientId) }), due: t.dueDate, by: person(t.assigneeId), link: `${app()}/tasks/${t.id}` })),
  };
}

const analysisOut = (x: PageAnalysis | null) => x && {
  analysedAt: x.at, score: x.score, facts: x.facts,
  findings: x.findings.map((f) => ({ severity: f.severity, area: f.area, problem: f.text, fix: f.fix })),
  searchCoverage: x.coverage.map((q) => ({ query: q.query, position: Math.round(q.position * 10) / 10, impressions: q.impressions, covered: q.status })),
  review: x.ai, ...(x.aiError ? { reviewError: x.aiError } : {}),
};

async function pageFor(a: { client: string; page: string; days?: number; start?: string; end?: string }) {
  const c = await resolveClient(a.client);
  let page: string, raw = a.page.trim();
  // A path ("/services") is a page on the client's own website
  if (raw.startsWith("/") && !raw.startsWith("//") && c.website) { try { raw = new URL(raw, c.website).toString(); } catch { /* checked below */ } }
  try { page = clientPage(c, raw); } catch (e) { throw new ToolError(`${e instanceof Error ? e.message : "That page can't be used."} Give a full https URL on ${c.name}'s website, or a path like /services.`); }
  const r = range(a);
  return { c, page, current: { start: r.start, end: r.end }, previous: { start: r.prevStart, end: r.prevEnd } };
}

/** SEO > Improve this page: Search Console evidence, the saved in-depth analysis and a ranked plan for one page. */
export async function pagePlan(a: { client: string; page: string; keyword?: string; days?: number; start?: string; end?: string }) {
  const { c, page, current, previous } = await pageFor(a);
  const keyword = a.keyword?.trim().slice(0, 200) || undefined;
  const [ev, analysis, issues, ranks] = await Promise.all([
    pageEvidence(c, current, previous, page, keyword).catch((e) => { throw fail(e); }),
    savedPageAnalysis(c.id, page),
    db.select({ title: seoIssues.title, severity: seoIssues.severity }).from(seoIssues).where(and(eq(seoIssues.clientId, c.id), eq(seoIssues.url, page), eq(seoIssues.status, "open"))).limit(20),
    keyword ? rankTable(c.id) : Promise.resolve([]),
  ]);
  const rank = keyword ? ranks.find((r) => r.keyword.toLowerCase() === keyword.toLowerCase()) : undefined;
  const homepage = new URL(page).pathname.replace(/\/$/, "") === "";
  const steps = improvementPlan({ clientId: c.id, page, keyword, keywordPosition: rank?.current ?? null, keywordChange: rank?.change ?? null, evidence: ev, analysis, openIssues: issues, homepage });
  const doIt = { analyse: "Use analyse_page.", refresh: "Create a refresh draft in the Hub (Improve this page → Create refresh draft).", link: "" };
  return {
    client: c.name, page, keyword: keyword ?? null, period: current,
    searchConsole: { clicks: ev.clicks, prevClicks: ev.prevClicks, impressions: ev.impressions, ctrPct: Math.round(ev.ctr * 10) / 10, position: ev.position ? Math.round(ev.position * 10) / 10 : null, topQueries: ev.queries.slice(0, 20).map((q) => ({ query: q.query, position: Math.round(q.position * 10) / 10, impressions: q.impressions, clicks: q.clicks })) },
    ...(rank ? { keywordRank: { position: rank.current, best: rank.best, change: rank.change } } : {}),
    plan: steps.map((s) => ({ priority: s.priority, step: s.title, why: s.why, how: s.action === "link" ? `${s.label}: ${app()}${s.href}` : doIt[s.action] })),
    analysis: analysisOut(analysis) ?? "Not analysed yet. Use analyse_page for headings, search coverage, links, schema and an AI review of content gaps.",
    openTechnicalIssues: issues,
    link: `${app()}/seo/page-improve?${new URLSearchParams({ client: c.id, page, ...(keyword ? { keyword } : {}) })}`,
  };
}

/** Reads the live page in depth and saves the analysis (used by the page plan and refresh drafts). Never changes the website. */
export async function analysePageTool(w: Who, a: { client: string; page: string; keyword?: string; days?: number; start?: string; end?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const { c, page, current, previous } = await pageFor(a);
  try {
    const item = await pageEvidence(c, current, previous, page, a.keyword?.trim().slice(0, 200) || undefined);
    return { client: c.name, page, ...analysisOut(await analysePage(c, current, item)) };
  } catch (e) { throw fail(e); }
}

/** Plan a client's month in one go: the monthly templates for the services they buy, plus reporting (and onboarding if asked). */
export async function planMonth(w: Who, a: { client: string; month?: string; assignee?: string; onboarding?: boolean }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  let assigneeId: string | null = null;
  if (a.assignee && !/^(none|nobody|unassigned)$/i.test(a.assignee)) {
    const r = matchMember(await teamMembers(), a.assignee, w.userId);
    if ("error" in r) throw new ToolError(r.error);
    assigneeId = r.member.id;
  }
  try {
    const r = await planClientMonth(c, w.userId, { month: ym(a.month), assigneeId, onboarding: a.onboarding });
    return {
      client: c.name, month: r.label, templates: r.packs, tasksCreated: r.created.length, alreadyPlannedSkipped: r.skipped,
      message: r.created.length ? `${r.created.length} tasks planned for ${r.label}.` : `${r.label} is already planned. Nothing new to add.`,
      tasks: r.created.map((t) => ({ ...t, service: serviceLabel(t.service), link: `${app()}/tasks/${t.id}` })),
    };
  } catch (e) { throw fail(e); }
}
