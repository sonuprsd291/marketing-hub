import { getSession } from "@/lib/auth";
import { findClient } from "@/lib/queries";
import { adWorkflowFor } from "@/lib/ad-workflow";
import { adPhaseStates } from "@/lib/ad-workflow-steps";

export const dynamic = "force-dynamic";
/** How far a client is in the four Ads phases, for the bar on top of every Ads page. Signed-in users only. */
export async function GET(req: Request) {
  if (!(await getSession())) return new Response("Unauthorized", { status: 401 });
  const client = await findClient(new URL(req.url).searchParams.get("client") ?? undefined);
  if (!client) return new Response("Not found", { status: 404 });
  const { states } = (await adWorkflowFor([client])).get(client.id)!;
  return Response.json({
    phases: Object.fromEntries(adPhaseStates(states).map((p) => [p.phase.key, { done: p.done, total: p.total, problems: p.problems }])),
    done: states.filter((s) => s.status === "done").map((s) => s.step.key),
  }, { headers: { "cache-control": "no-store" } });
}
