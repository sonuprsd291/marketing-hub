import { NextResponse, type NextRequest } from "next/server";
import { JOBS, runScheduledJob, type JobName } from "@/lib/jobs";
import { sameSecret } from "@/lib/auth";

export const maxDuration = 300;

async function handle(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  // Header-only secret, compared in constant time. GET stays enabled because Vercel Cron and the bundled curl cron use it.
  if (!secret || secret.length < 16 || !auth || !sameSecret(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { job } = await params;
  if (!Object.prototype.hasOwnProperty.call(JOBS, job)) return NextResponse.json({ error: `unknown job: ${job}` }, { status: 404 });
  const result = await runScheduledJob(job as JobName);
  return NextResponse.json({ job, ...result }, { status: result.status === "error" ? 500 : 200 });
}

export { handle as GET, handle as POST };
