import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSession } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { zipStore } from "@/lib/zip";

export const dynamic = "force-dynamic";
/** Download of the DBS SEO Connector WordPress plugin (Plugins → Add New → Upload Plugin). */
export async function GET() {
  const user = await getSession();
  if (!user || !hasPermission(user.role, "manage_clients")) return new Response("Forbidden", { status: 403 });
  const dir = path.join(process.cwd(), "wordpress-plugin", "dbs-seo-connector");
  const names = ["dbs-seo-connector.php", "readme.txt"];
  const files = await Promise.all(names.map(async (n) => ({ name: `dbs-seo-connector/${n}`, data: await readFile(path.join(dir, n)) })));
  return new Response(new Uint8Array(zipStore(files)), { headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="dbs-seo-connector.zip"', "cache-control": "no-store" } });
}
