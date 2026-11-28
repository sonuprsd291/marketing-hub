import { getSession } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { pluginZip } from "@/lib/wp-plugin";

export const dynamic = "force-dynamic";
/** Download of the DBS SEO Connector WordPress plugin (Plugins → Add New → Upload Plugin). */
export async function GET() {
  const user = await getSession();
  if (!user || !hasPermission(user.role, "manage_clients")) return new Response("Forbidden", { status: 403 });
  return new Response(new Uint8Array(await pluginZip()), { headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="dbs-seo-connector.zip"', "cache-control": "no-store" } });
}
