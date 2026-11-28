import { releaseInfo } from "@/lib/wp-plugin";

export const dynamic = "force-dynamic";
/** Public: client WordPress sites ask here whether a newer DBS SEO Connector exists. The plugin is not secret. */
export async function GET() {
  if (!process.env.APP_URL) return Response.json({ error: "APP_URL is not set" }, { status: 503 });
  return Response.json(await releaseInfo(), { headers: { "cache-control": "public, max-age=300" } });
}
