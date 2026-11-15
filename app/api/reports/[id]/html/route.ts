import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { db, reports, clients } from "@/lib/db";
import { reportHtml } from "@/lib/jobs/reports";

/** Standalone report page — open in a tab and use the browser's "Save as PDF". */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const r = await db.query.reports.findFirst({ where: eq(reports.id, id) });
  if (!r) return new Response("Not found", { status: 404 });
  const c = await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) });
  return new Response(await reportHtml(r, c!), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
