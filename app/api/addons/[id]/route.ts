import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { db, addons } from "@/lib/db";

/** Download of an uploaded plugin or add-on. Owner and admins only; always saved as a file, never opened in the browser. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user || !hasPermission(user.role, "manage_clients")) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await db.select({ filename: addons.filename, data: addons.data }).from(addons).where(eq(addons.id, id)).limit(1);
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.data), { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${row.filename}"`, "x-content-type-options": "nosniff", "cache-control": "no-store" } });
}
