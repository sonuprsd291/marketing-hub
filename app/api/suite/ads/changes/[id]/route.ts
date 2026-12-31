import { z } from "zod";
import { decideFromSuite, requireSuiteAdsAccess } from "@/lib/suite-ads";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ decision: z.enum(["approve", "reject"]), by: z.string().trim().min(1).max(120) });

/** POST { decision, by }: a person in the client's Business Suite approves or rejects one waiting ad change. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await requireSuiteAdsAccess(req);
  if (!a) return Response.json({ error: "The ads key is not valid." }, { status: 401 });
  if (!a.approve) return Response.json({ error: "This key can only look. Make one that can approve in the Hub." }, { status: 403 });
  const id = z.uuid().safeParse((await params).id), body = Body.safeParse(await req.json().catch(() => null));
  if (!id.success || !body.success) return Response.json({ error: "Send decision (approve or reject) and who decided." }, { status: 400 });
  const r = await decideFromSuite(a.client, id.data, body.data.decision, body.data.by);
  return r ? Response.json(r) : Response.json({ error: "This change is not waiting any more." }, { status: 409 });
}
