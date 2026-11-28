import { pluginZip } from "@/lib/wp-plugin";

export const dynamic = "force-dynamic";
/** Public: the update package WordPress downloads during an automatic plugin update. Same file as the signed-in download. */
export async function GET() {
  return new Response(new Uint8Array(await pluginZip()), { headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="dbs-seo-connector.zip"', "cache-control": "public, max-age=300" } });
}
