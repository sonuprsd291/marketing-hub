import { getSession } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { readUpdateProgress } from "@/lib/updates";

export const dynamic = "force-dynamic";
export async function GET() {
  const user = await getSession();
  if (!user || !hasPermission(user.role, "manage_settings")) return new Response("Forbidden", { status: 403 });
  return Response.json(await readUpdateProgress(), { headers: { "cache-control": "no-store" } });
}
