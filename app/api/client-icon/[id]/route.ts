import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { db, clients } from "@/lib/db";
import { siteIcon } from "@/lib/site-icon";

/** A client's website icon for the avatars in the menu. Signed-in people only; only the website saved on the client is fetched. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return new Response("Sign in first", { status: 401 });
  const { id } = await params;
  const none = (maxAge: number) => new Response("No icon", { status: 404, headers: { "Cache-Control": `private, max-age=${maxAge}` } });
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return none(0);
  const [client] = await db.select({ website: clients.website }).from(clients).where(eq(clients.id, id)).limit(1);
  const icon = await siteIcon(client?.website);
  if (!icon) return none(3600);
  // "attachment": the file still shows inside the app, but opening its address downloads it, so a site's SVG can never run as a page here.
  return new Response(icon.data, { headers: { "Content-Type": icon.type, "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff", "Content-Disposition": "attachment" } });
}
