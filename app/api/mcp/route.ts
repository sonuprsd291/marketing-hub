import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { authenticate, baseUrl, getWriteMode, hasWrite, SCOPE, WRITE_SCOPE } from "@/lib/oauth";
import * as T from "@/lib/mcp-tools";
import * as W from "@/lib/mcp-write";
import * as K from "@/lib/mcp-tasks";
import { SERVICE_KEYS, PRIORITY_KEYS, RECURRENCE_KEYS, STATUS_KEYS } from "@/lib/task-rules";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const clientArg = z.string().min(1).max(120).describe("Client name (or part of it) or client id. Use list_clients to see names.");
const optionalClient = clientArg.optional().describe("Client name or id. Leave out for all clients.");
const rangeArgs = {
  days: z.number().int().min(1).max(365).optional().describe("Last N days ending yesterday (default 30)."),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Start date YYYY-MM-DD (use with end)."),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("End date YYYY-MM-DD (use with start)."),
};

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] });
async function run(fn: () => Promise<unknown>) {
  try { return ok(await fn()); }
  catch (e) { return { isError: true, content: [{ type: "text" as const, text: e instanceof T.ToolError ? e.message : "The Hub could not read that data. Try again shortly." }] }; }
}

function server(who: W.Who, mode: "off" | "drafts" | "approve") {
  const s = new McpServer({ name: "dbs-marketing-hub", title: "DBS Marketing Hub", version: "1.0.0" }, {
    instructions: "Access to the DBS Marketing Hub: the agency's clients and their SEO, paid ads, social media, leads & sales (CRM, IndiaMART), Google Business Profile, Merchant Center and LinkedIn data, plus the agency's own task list (list_tasks; create_task and update_task with write access). Start with list_clients, then call the specific tool with the client name. Money is in the client's currency (usually INR). Changes are possible only if this connection was granted write access; always confirm with the user before calling a change tool.",
  });
  s.registerTool("list_clients", { title: "List clients", description: "All active clients with their website, services provided (SEO, paid, social) and which accounts are connected (Search Console, Google Analytics, Google/Meta Ads, Facebook, Instagram, website and store).", inputSchema: {}, annotations: READ }, () => run(T.listClients));
  s.registerTool("client_profile", { title: "Client profile", description: "A client's business profile: what they sell, audience, brand voice, goals, monthly ad budget.", inputSchema: { client: clientArg }, annotations: READ }, ({ client }) => run(async () => T.clientProfile(await T.resolveClient(client))));
  s.registerTool("performance_summary", { title: "Performance summary", description: "KPIs for a date range by source (Search Console, Google Analytics, Meta Ads, Google Ads) with % change vs the previous period of equal length. Paid totals include spend, leads and cost per lead.", inputSchema: { client: clientArg, ...rangeArgs }, annotations: READ }, ({ client, ...r }) => run(async () => T.performance(await T.resolveClient(client), r)));
  s.registerTool("seo_search_performance", { title: "SEO search performance", description: "Search Console queries and pages for the last 28 days vs the 28 before: top queries, queries close to page one, low click-through, gaining and losing queries, top pages.", inputSchema: { client: clientArg, limit: z.number().int().min(5).max(100).optional() }, annotations: READ }, ({ client, limit }) => run(async () => T.seo(await T.resolveClient(client), limit)));
  s.registerTool("seo_rankings", { title: "Keyword rankings", description: "Tracked keywords with their latest Google position, ranking page and 30-day change.", inputSchema: { client: clientArg }, annotations: READ }, ({ client }) => run(async () => T.rankings(await T.resolveClient(client))));
  s.registerTool("index_coverage", { title: "Index coverage", description: "Sitemap health (each sitemap file: opens, pages listed, submitted in Search Console and Bing, problems) and which sitemap pages Google and Bing have indexed and which they have not, with the reason (crawled not indexed, noindex, 404, duplicate, redirect…) and advice. Lists the not-indexed pages.", inputSchema: { client: clientArg, limit: z.number().int().min(1).max(500).optional() }, annotations: READ }, ({ client, limit }) => run(async () => T.indexCoverage(await T.resolveClient(client), limit)));
  s.registerTool("paid_campaigns", { title: "Paid campaigns", description: "Meta and Google Ads campaigns with spend, clicks, leads, cost per lead, purchases and ROAS.", inputSchema: { client: clientArg, platform: z.enum(["meta", "google_ads"]).optional() }, annotations: READ }, ({ client, platform }) => run(async () => T.campaigns(await T.resolveClient(client), platform)));
  s.registerTool("lead_results", { title: "Leads & sales by channel", description: "Leads from the client's CRM (DBS Business Suite) and IndiaMART for a date range: how many came from each channel and campaign (Google Ads, Meta Ads, WhatsApp ads, SEO, IndiaMART…), how many were won, won value, ad spend, cost per lead and per sale, return on spend. No personal data.", inputSchema: { client: clientArg, ...rangeArgs }, annotations: READ }, ({ client, ...r }) => run(async () => T.leadResults(await T.resolveClient(client), r)));
  s.registerTool("google_business_profile", { title: "Google Business Profile", description: "Calls, website clicks, direction requests and profile views (Search/Maps) for a date range vs the previous period, star rating, and reviews still waiting for a reply.", inputSchema: { client: clientArg, ...rangeArgs }, annotations: READ }, ({ client, ...r }) => run(async () => T.googleBusiness(await T.resolveClient(client), r)));
  s.registerTool("merchant_center", { title: "Merchant Center", description: "Google Shopping clicks and impressions (ads and free listings) vs the previous period, how many products are showing, limited or not showing, and the most common product feed problems.", inputSchema: { client: clientArg, ...rangeArgs }, annotations: READ }, ({ client, ...r }) => run(async () => T.merchantCenter(await T.resolveClient(client), r)));
  s.registerTool("linkedin_page", { title: "LinkedIn page", description: "The client's LinkedIn company page: followers, post impressions, clicks, reactions, comments, reposts and engagement rate for a date range vs the previous period.", inputSchema: { client: clientArg, ...rangeArgs }, annotations: READ }, ({ client, ...r }) => run(async () => T.linkedinPage(await T.resolveClient(client), r)));
  s.registerTool("social_what_works", { title: "Social: what works", description: "The client's Instagram and Facebook posts from the last 120 days compared with their usual result: top and weakest posts with hooks, formats, best days and times (IST).", inputSchema: { client: clientArg }, annotations: READ }, ({ client }) => run(async () => T.socialResults(await T.resolveClient(client))));
  s.registerTool("ideas", { title: "Ideas waiting", description: "Open ideas from the Hub: scored social post ideas, SEO ideas and ad copy, newest first.", inputSchema: { client: optionalClient, channel: z.enum(["social", "seo", "paid"]).optional() }, annotations: READ }, ({ client, channel }) => run(async () => T.ideas(client ? await T.resolveClient(client) : null, channel)));
  s.registerTool("approvals_waiting", { title: "Approvals waiting", description: "Everything waiting for a person: website (SEO) changes, ad-account changes and social posts.", inputSchema: { client: optionalClient }, annotations: READ }, ({ client }) => run(async () => T.approvals(client ? await T.resolveClient(client) : null)));
  s.registerTool("open_alerts", { title: "Open alerts", description: "Unresolved performance alerts (spend, leads, CPL, traffic drops and similar).", inputSchema: { client: optionalClient }, annotations: READ }, ({ client }) => run(async () => T.openAlerts(client ? await T.resolveClient(client) : null)));
  s.registerTool("change_history", { title: "Change history", description: "Website and ad-account changes made recently (live, undone, failed).", inputSchema: { client: clientArg, days: z.number().int().min(1).max(365).optional() }, annotations: READ }, ({ client, days }) => run(async () => T.history(await T.resolveClient(client), days)));
  s.registerTool("content_calendar", { title: "Content calendar", description: "Social posts scheduled or planned from yesterday to N days ahead (default 30).", inputSchema: { client: optionalClient, days: z.number().int().min(1).max(120).optional() }, annotations: READ }, ({ client, days }) => run(async () => T.calendar(client ? await T.resolveClient(client) : null, days)));
  const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const taskClient = z.string().min(1).max(120).optional().describe("Client name or id, or \"internal\" for agency work. Leave out for all.");
  const person = z.string().max(200).optional().describe("Teammate: \"me\", their email, or name. \"none\" for unassigned.");
  s.registerTool("list_tasks", { title: "List tasks", description: "The agency's task list in the Hub (client work and internal work): title, client, service, status, priority, due date, owner, overdue flag and a link. Open tasks by default, soonest due first.", inputSchema: { client: taskClient, status: z.enum(["open", "done", "all", ...STATUS_KEYS] as [string, ...string[]]).optional().describe("open (default), done, all, or one status."), assignee: person, due_before: ymd.optional().describe("Only tasks due on or before YYYY-MM-DD."), limit: z.number().int().min(1).max(200).optional() }, annotations: READ }, (a) => run(async () => K.listTasks(a as Parameters<typeof K.listTasks>[0], who)));
  if (!hasWrite(who.scope) || mode === "off") return s;

  // ── Changes (only on connections granted write access, and only as far as the agency allows) ──
  const DRAFT = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
  const APPLY = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } as const;
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("YYYY-MM-DD (India time).");
  const time = z.string().regex(/^\d{2}:\d{2}$/).optional().describe("HH:MM 24h, India time. Default 19:00.");
  s.registerTool("create_social_post", { title: "Create social post draft", description: "Creates a draft Facebook/Instagram post in the Hub calendar. It is not published: it waits for approval.", inputSchema: { client: clientArg, text: z.string().min(1).max(2200).describe("Full caption including hashtags."), platforms: z.array(z.enum(["facebook", "instagram"])).optional(), date, time }, annotations: DRAFT }, (a) => run(() => W.createSocialPost(who, a)));
  s.registerTool("find_social_ideas", { title: "Find social ideas", description: "Runs the Hub’s idea finder (own best posts, competitors, trends, festivals, news) and saves new scored ideas. Takes about a minute.", inputSchema: { client: clientArg, focus: z.string().max(1000).optional(), count: z.number().int().min(3).max(10).optional() }, annotations: DRAFT }, (a) => run(() => W.findSocialIdeas(who, a)));
  s.registerTool("add_idea_to_calendar", { title: "Add idea to calendar", description: "Turns a social idea (id from the ideas tool) into a draft post on its suggested date.", inputSchema: { idea_id: z.string() }, annotations: DRAFT }, (a) => run(() => W.addIdeaToCalendar(who, a)));
  s.registerTool("write_ad_copy", { title: "Write ad copy", description: "Writes and saves a full Google and/or Meta ad asset set in Paid → Ad copy. Nothing changes in the ad accounts.", inputSchema: { client: clientArg, platform: z.enum(["google", "meta", "both"]), offer: z.string().min(2).max(1500).describe("Product, offer or details to advertise."), audience: z.string().max(1000).optional() }, annotations: DRAFT }, (a) => run(() => W.writeAdCopy(who, a)));
  s.registerTool("create_task", { title: "Create task", description: "Adds a task to the Hub's task list (agency work to do). Changes nothing on websites, ad accounts or social profiles.", inputSchema: { client: taskClient.describe("Client name or id, or \"internal\" (default) for agency work."), title: z.string().min(1).max(200), description: z.string().max(5000).optional(), service: z.enum(SERVICE_KEYS as [string, ...string[]]).optional(), type: z.string().max(80).optional().describe("e.g. Blog / article, Ad creative, Monthly report."), priority: z.enum(PRIORITY_KEYS as [string, ...string[]]).optional(), due_date: ymd.optional().describe("YYYY-MM-DD (India time)."), assignee: person, estimate: z.string().max(20).optional().describe("e.g. 45m, 1h 30m."), recurrence: z.enum(RECURRENCE_KEYS as [string, ...string[]]).optional().describe("daily, weekly or monthly for repeating work (e.g. daily link building). A repeating task stays open; log each day's work with update_task.log_work."), repeat_days: z.array(z.number().int().min(0).max(6)).max(7).optional().describe("Weekdays it repeats on (0 = Sunday … 6 = Saturday), e.g. [1,2,3,4,5] for weekdays or [1,4] for Mon and Thu."), client_visible: z.boolean().optional().describe("Show under Work completed in the client's report when done (default true).") }, annotations: DRAFT }, (a) => run(() => K.createTask(who, a)));
  s.registerTool("update_task", { title: "Update task", description: "Changes a Hub task (id from list_tasks): status (done needs a link to the finished work, on the task or in a logged work entry; marking a repeating task done ends it), title, description, priority, due date, owner, links to the finished work (deliverable_url sets the main one; add_link adds another), logs a day's work (log_work: what was done, links such as each backlink built, time spent; a repeating task then moves on to its next day), or adds a comment.", inputSchema: { id: z.string(), status: z.enum(STATUS_KEYS as [string, ...string[]]).optional(), title: z.string().max(200).optional(), description: z.string().max(5000).optional(), priority: z.enum(PRIORITY_KEYS as [string, ...string[]]).optional(), due_date: z.string().max(10).optional().describe("YYYY-MM-DD, or empty to clear."), assignee: person, deliverable_url: z.string().max(1000).optional().describe("http(s) link to the finished work (the main one), or empty to remove it."), add_link: z.object({ url: z.string().max(1000), label: z.string().max(80).optional() }).optional().describe("Add one more link to the finished work, with an optional label like \"Article 2\"."), log_work: z.object({ note: z.string().max(5000).optional().describe("What was done."), links: z.array(z.string().max(1000)).max(30).optional().describe("http(s) links to what was done, e.g. each backlink or post."), time: z.string().max(20).optional().describe("Time spent, e.g. 45m or 1h 30m."), day: ymd.optional().describe("Day the work was done (default today, India time).") }).optional().describe("Log a day's work on the task, e.g. today's link building."), comment: z.string().max(5000).optional() }, annotations: DRAFT }, (a) => run(() => K.updateTask(who, a)));
  if (mode === "approve") {
    s.registerTool("decide_website_change", { title: "Approve or reject a website change", description: "Approves (and applies, per the client’s setup) or rejects a waiting SEO website change. Id from approvals_waiting.", inputSchema: { id: z.string(), decision: z.enum(["approve", "reject"]) }, annotations: APPLY }, (a) => run(() => W.decideWebsiteChange(who, a)));
    s.registerTool("decide_ad_change", { title: "Approve or reject an ad-account change", description: "Approves and applies a waiting Meta/Google Ads change (within the client’s Paid limits), or rejects it. Applied changes can be undone in the Hub.", inputSchema: { id: z.string(), decision: z.enum(["approve", "reject"]) }, annotations: APPLY }, (a) => run(() => W.decideAdChange(who, a)));
    s.registerTool("approve_social_post", { title: "Approve and schedule a social post", description: "Approves a draft post and schedules it to publish at the given time (or its planned time).", inputSchema: { id: z.string(), date, time }, annotations: APPLY }, (a) => run(() => W.approveSocialPost(who, a)));
  }
  return s;
}

function unauthorized(req: Request) {
  return new Response(JSON.stringify({ error: "invalid_token", error_description: "Sign in to the Marketing Hub to use this connector." }), {
    status: 401,
    headers: { "Content-Type": "application/json", "WWW-Authenticate": `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource", scope="${SCOPE} ${WRITE_SCOPE}"` },
  });
}

async function handle(req: Request) {
  const who = await authenticate(req);
  if (!who) return unauthorized(req);
  // Stateless: a fresh server per request, JSON responses (no long-lived streams to keep open).
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const s = server({ userId: who.userId, email: who.email, name: who.name, role: who.role, scope: who.scope }, await getWriteMode());
  await s.connect(transport);
  try { return await transport.handleRequest(req); }
  finally { void s.close(); }
}

export const POST = handle;
export const GET = (req: Request) => handle(req);
export const DELETE = (req: Request) => handle(req);
