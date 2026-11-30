import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { authenticate, baseUrl, SCOPE } from "@/lib/oauth";
import * as T from "@/lib/mcp-tools";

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

function server() {
  const s = new McpServer({ name: "dbs-marketing-hub", title: "DBS Marketing Hub", version: "1.0.0" }, {
    instructions: "Read-only access to the DBS Marketing Hub: the agency's clients and their SEO, paid ads and social media data. Start with list_clients, then call the specific tool with the client name. Money is in the client's currency (usually INR). Nothing can be changed through this connector; tell the user to approve or edit in the Hub.",
  });
  s.registerTool("list_clients", { title: "List clients", description: "All active clients with their website, services provided (SEO, paid, social) and which accounts are connected.", inputSchema: {}, annotations: READ }, () => run(T.listClients));
  s.registerTool("client_profile", { title: "Client profile", description: "A client's business profile: what they sell, audience, brand voice, goals, monthly ad budget.", inputSchema: { client: clientArg }, annotations: READ }, ({ client }) => run(async () => T.clientProfile(await T.resolveClient(client))));
  s.registerTool("performance_summary", { title: "Performance summary", description: "KPIs for a date range by source (Search Console, Google Analytics, Meta Ads, Google Ads) with % change vs the previous period of equal length. Paid totals include spend, leads and cost per lead.", inputSchema: { client: clientArg, ...rangeArgs }, annotations: READ }, ({ client, ...r }) => run(async () => T.performance(await T.resolveClient(client), r)));
  s.registerTool("seo_search_performance", { title: "SEO search performance", description: "Search Console queries and pages for the last 28 days vs the 28 before: top queries, queries close to page one, low click-through, gaining and losing queries, top pages.", inputSchema: { client: clientArg, limit: z.number().int().min(5).max(100).optional() }, annotations: READ }, ({ client, limit }) => run(async () => T.seo(await T.resolveClient(client), limit)));
  s.registerTool("seo_rankings", { title: "Keyword rankings", description: "Tracked keywords with their latest Google position, ranking page and 30-day change.", inputSchema: { client: clientArg }, annotations: READ }, ({ client }) => run(async () => T.rankings(await T.resolveClient(client))));
  s.registerTool("paid_campaigns", { title: "Paid campaigns", description: "Meta and Google Ads campaigns with spend, clicks, leads, cost per lead, purchases and ROAS.", inputSchema: { client: clientArg, platform: z.enum(["meta", "google_ads"]).optional() }, annotations: READ }, ({ client, platform }) => run(async () => T.campaigns(await T.resolveClient(client), platform)));
  s.registerTool("social_what_works", { title: "Social: what works", description: "The client's Instagram and Facebook posts from the last 120 days compared with their usual result: top and weakest posts with hooks, formats, best days and times (IST).", inputSchema: { client: clientArg }, annotations: READ }, ({ client }) => run(async () => T.socialResults(await T.resolveClient(client))));
  s.registerTool("ideas", { title: "Ideas waiting", description: "Open ideas from the Hub: scored social post ideas, SEO ideas and ad copy, newest first.", inputSchema: { client: optionalClient, channel: z.enum(["social", "seo", "paid"]).optional() }, annotations: READ }, ({ client, channel }) => run(async () => T.ideas(client ? await T.resolveClient(client) : null, channel)));
  s.registerTool("approvals_waiting", { title: "Approvals waiting", description: "Everything waiting for a person: website (SEO) changes, ad-account changes and social posts.", inputSchema: { client: optionalClient }, annotations: READ }, ({ client }) => run(async () => T.approvals(client ? await T.resolveClient(client) : null)));
  s.registerTool("open_alerts", { title: "Open alerts", description: "Unresolved performance alerts (spend, leads, CPL, traffic drops and similar).", inputSchema: { client: optionalClient }, annotations: READ }, ({ client }) => run(async () => T.openAlerts(client ? await T.resolveClient(client) : null)));
  s.registerTool("change_history", { title: "Change history", description: "Website and ad-account changes made recently (live, undone, failed).", inputSchema: { client: clientArg, days: z.number().int().min(1).max(365).optional() }, annotations: READ }, ({ client, days }) => run(async () => T.history(await T.resolveClient(client), days)));
  s.registerTool("content_calendar", { title: "Content calendar", description: "Social posts scheduled or planned from yesterday to N days ahead (default 30).", inputSchema: { client: optionalClient, days: z.number().int().min(1).max(120).optional() }, annotations: READ }, ({ client, days }) => run(async () => T.calendar(client ? await T.resolveClient(client) : null, days)));
  return s;
}

function unauthorized(req: Request) {
  return new Response(JSON.stringify({ error: "invalid_token", error_description: "Sign in to the Marketing Hub to use this connector." }), {
    status: 401,
    headers: { "Content-Type": "application/json", "WWW-Authenticate": `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource", scope="${SCOPE}"` },
  });
}

async function handle(req: Request) {
  const who = await authenticate(req);
  if (!who) return unauthorized(req);
  // Stateless: a fresh server per request, JSON responses (no long-lived streams to keep open).
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const s = server();
  await s.connect(transport);
  try { return await transport.handleRequest(req); }
  finally { void s.close(); }
}

export const POST = handle;
export const GET = (req: Request) => handle(req);
export const DELETE = (req: Request) => handle(req);
