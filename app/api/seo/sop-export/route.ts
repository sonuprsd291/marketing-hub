import { getSession } from "@/lib/auth";
import { findClient } from "@/lib/queries";
import { sheetRows, SHEET_TABS, type SheetTab } from "@/lib/seo-sop";
import { toCsv } from "@/lib/seo-insights-math";

export const dynamic = "force-dynamic";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "client";

/** CSV download of one tab of the client's SEO sheet (SEO steps). Signed-in users only. */
export async function GET(req: Request) {
  if (!(await getSession())) return new Response("Unauthorized", { status: 401 });
  const params = new URL(req.url).searchParams;
  const tab = params.get("tab") as SheetTab;
  if (!(tab in SHEET_TABS)) return new Response("Unknown tab", { status: 400 });
  const client = await findClient(params.get("client") ?? undefined);
  if (!client) return new Response("Not found", { status: 404 });
  const { head, rows } = await sheetRows(client.id, tab);
  return new Response(toCsv(head, rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${slug(client.name)}-${slug(SHEET_TABS[tab])}.csv"`, "cache-control": "no-store" } });
}
