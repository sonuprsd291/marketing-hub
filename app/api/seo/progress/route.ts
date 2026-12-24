import { getSession } from "@/lib/auth";
import { findClient } from "@/lib/queries";
import { sopStates } from "@/lib/seo-sop";
import { phaseStates } from "@/lib/seo-sop-steps";

export const dynamic = "force-dynamic";
/** How far a client is in the four SEO phases, for the bar on top of every SEO page. Signed-in users only. */
export async function GET(req: Request) {
  if (!(await getSession())) return new Response("Unauthorized", { status: 401 });
  const client = await findClient(new URL(req.url).searchParams.get("client") ?? undefined);
  if (!client) return new Response("Not found", { status: 404 });
  const phases = phaseStates(await sopStates(client));
  return Response.json({
    phases: Object.fromEntries(phases.map((p) => [p.phase.key, { done: p.done, total: p.total, unchecked: p.unchecked }])),
    done: phases.flatMap((p) => p.steps).filter((s) => s.status === "done").map((s) => s.step.key),
  }, { headers: { "cache-control": "no-store" } });
}
