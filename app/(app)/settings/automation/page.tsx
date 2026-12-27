import { today } from "@/lib/dates";
import { DateToolbar } from "@/components/date-toolbar";
import { selectedRange, timestampBounds } from "@/lib/date-range";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { desc, and, gte, lt, eq, asc } from "drizzle-orm";
import { db, jobRuns, clients } from "@/lib/db";
import { HowHubWorks } from "@/components/how-hub-works";
import Link from "@/components/client-link";
import { JOBS, type JobName } from "@/lib/jobs";
import { prettyDate } from "@/lib/dates";
import type { SP } from "@/lib/queries";
import { PageHeader, Card, Badge, statusTone, Table, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { runJobNow } from "@/app/(app)/actions";
import { AutomationParts } from "@/components/automation-parts";

const CRON: Record<JobName, string> = {
  editorial: "*/15 * * * *",
  daily: "0 7 * * *",
  publish: "*/15 * * * *",
  social: "*/5 * * * *",
  weekly: "0 9 * * 1",
  monthly: "0 9 1 * *",
};

export default async function AutomationPage({ searchParams }: { searchParams: SP }) {
  const sp=await searchParams;
  const {current}=selectedRange(sp,30), bounds=timestampBounds({...current,end:current.end<today()?today():current.end});
  // Filter by job: the 15-minute jobs otherwise push the daily and weekly runs off the list.
  const job=(Object.keys(JOBS) as JobName[]).find(j=>j===sp.job);
  const runs = await db.select().from(jobRuns).where(and(gte(jobRuns.startedAt,bounds.start),lt(jobRuns.startedAt,bounds.end),...(job?[eq(jobRuns.job,job)]:[]))).orderBy(desc(jobRuns.startedAt)).limit(job?100:40);
  const active = await db.select().from(clients).where(eq(clients.active,true)).orderBy(asc(clients.name));
  const selectedClient = typeof sp.client==="string"?sp.client:undefined;
  let trial: { startedAt: string; endsAt: string; lastStatus: string } | null = null;
  try { trial = JSON.parse(await readFile(path.join(process.cwd(), ".local-trial/state.json"), "utf8")); } catch { /* No local trial configured. */ }
  const app = process.env.APP_URL || "https://your-domain.com";
  return (
    <>
      <PageHeader title="Automation" description="How the Hub works, what runs for each client, and every job's schedule and history." />
      <AutomationParts current="automation" />
      <Flash sp={sp} />
      <HowHubWorks clients={active} selected={selectedClient} />
      <h2 className="mb-1 text-base font-semibold text-slate-900">Schedules</h2>
      <p className="mb-3 text-sm text-slate-600">These server jobs start the tools. To switch a tool on or off or change its day, open <Link href="/settings/tools" className="link">Tools &amp; schedules</Link>. “Run now” on reports runs everything in that job.</p>
      {trial && <Card title="30-day local trial" className="mb-6">
        <p className="text-sm">{prettyDate(trial.startedAt)} to {prettyDate(trial.endsAt)} · {new Date(trial.endsAt) > new Date() ? "Active" : "Ended"}</p>
        <p className="mt-2 text-sm text-gray-600">{trial.lastStatus}</p>
        <p className="mt-2 text-xs text-gray-500">Checks every 15 minutes while this Mac is awake and signed in. Monthly reports run from the 4th to allow Search Console data to settle. Reports and posts follow each client’s approval settings.</p>
      </Card>}
      <div className="grid gap-4 md:grid-cols-2">
        {(Object.entries(JOBS) as [JobName, (typeof JOBS)[JobName]][]).map(([key, job]) => (
          <Card key={key}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold">{job.label}</h3>
                <p className="mt-0.5 text-xs font-medium text-indigo-600">{job.schedule}</p>
                <p className="mt-2 text-sm text-gray-600">{job.description}</p>
              </div>
              <form action={runJobNow}>
                <input type="hidden" name="job" value={key} />
                <SubmitButton permission="run_automation" className="btn-primary whitespace-nowrap" pendingText="Running…">Run now</SubmitButton>
              </form>
            </div>
          </Card>
        ))}
      </div>

      <Card title="Advanced scheduling" className="mt-6">
        <details className="setup-details"><summary className="text-xs font-medium text-slate-600">View server and deployment configuration</summary><div className="mt-4">
        <p className="text-sm text-gray-600">
          Jobs are triggered by calling <code className="rounded bg-gray-100 px-1">/api/cron/&lt;job&gt;</code> with your <code className="rounded bg-gray-100 px-1">CRON_SECRET</code>. On a VPS, add these lines with <code className="rounded bg-gray-100 px-1">crontab -e</code>:
        </p>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-gray-950 p-4 text-xs text-gray-100">
{(Object.keys(CRON) as JobName[])
  .map((k) => `${CRON[k].padEnd(14)} curl -fsS -H "Authorization: Bearer $CRON_SECRET" ${app}/api/cron/${k} > /dev/null`)
  .join("\n")}
        </pre>
        <p className="mt-2 text-xs text-gray-500">On Vercel, <code>vercel.json</code> already defines these crons (Vercel sends the secret automatically). Times use the server’s timezone — set <code>TZ=Asia/Kolkata</code> for IST.</p>
        </div></details>
      </Card>

      <div id="runs" className="mt-8 scroll-mt-20"><DateToolbar defaultDays={30} description="Run history by start date" compare={false}/></div>
      <Card title="Run history" className="mt-4" padded={false}>
        <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3 text-xs">
          {[["", "All jobs"] as const, ...(Object.entries(JOBS) as [JobName, (typeof JOBS)[JobName]][]).map(([k, j]) => [k, j.label] as const)].map(([k, label]) => <Link key={k || "all"} href={`/settings/automation${k ? `?job=${k}` : ""}#runs`} className={`rounded-full border px-2.5 py-1 ${(job ?? "") === k ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{label}</Link>)}
        </div>
        <Table head={["Job", "Status", "Started", "Finished", "Details"]}>
          {runs.map((r) => (
            <tr key={r.id}>
              <td className="font-medium">{(JOBS as Record<string,{label:string}>)[r.job]?.label ?? r.job}</td>
              <td><Badge tone={statusTone(r.status)}>{r.status}</Badge></td>
              <td className="whitespace-nowrap text-xs text-gray-500">{prettyDate(r.startedAt)}</td>
              <td className="whitespace-nowrap text-xs text-gray-500">{prettyDate(r.finishedAt)}</td>
              <td className="max-w-xl text-xs text-gray-600">{r.message}</td>
            </tr>
          ))}
        </Table>
        {!runs.length && <p className="p-5 text-sm text-gray-500">No runs yet.</p>}
      </Card>
    </>
  );
}
