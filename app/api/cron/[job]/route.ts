import { NextResponse, type NextRequest } from "next/server";
import { JOBS, runJob, type JobName } from "@/lib/jobs";

export const maxDuration = 300;

async function handle(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  const key = request.nextUrl.searchParams.get("key");
  if (!secret || (auth !== `Bearer ${secret}` && key !== secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { job } = await params;
  if (!(job in JOBS)) return NextResponse.json({ error: `unknown job: ${job}` }, { status: 404 });
  const result = await runJob(job as JobName);
  return NextResponse.json({ job, ...result }, { status: result.status === "error" ? 500 : 200 });
}

export { handle as GET, handle as POST };
