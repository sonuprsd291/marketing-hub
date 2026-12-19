import { eq } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { requireFeedAccess } from "@/lib/sheet-feed";
import { indexCoverage } from "@/lib/mcp-tools";

export const dynamic = "force-dynamic";

/** Index coverage as CSV for Google Sheets (=IMPORTDATA). Signed link per client; page addresses and index facts only. */
export async function GET(req: Request) {
  const u = new URL(req.url), id = u.searchParams.get("client") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(await requireFeedAccess(id, u.searchParams.get("t")))) return new Response("Link not valid. Make a new one in SEO → Index coverage.", { status: 403 });
  const c = await db.query.clients.findFirst({ where: eq(clients.id, id) });
  if (!c) return new Response("Not found", { status: 404 });
  const r = await indexCoverage(c, { show: "all", format: "csv", limit: 2000 });
  const csv = "csv" in r && typeof r.csv === "string" ? r.csv : "";
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
