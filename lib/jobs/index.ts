import {runEditorial} from "../editorial";
import { backfillGsc } from "../gsc-store";
import {runSeoAutopilot} from "../seo-autopilot";
import {runFixQueues} from "../tech-fix-queue";
import {runIndexCoverage} from "../index-coverage";
import {runWeeklyScans} from "../weekly-scans";
import {runPaidAutopilot} from "../paid-autopilot";
import {runSocialAutopilot} from "../social-ideas";
import {runOnpageJobs} from "../onpage/changes";
import { reportDue, reportingFor } from "../client-reporting";
import { groupByClient, leadOf } from "../client-groups";
import { and, eq, gt } from "drizzle-orm";
import { db, clients, jobRuns, type Alert } from "../db";
import { syncClient } from "./sync";
import { keywordDataDaily, collectSerpResults } from "../keyword-data";
import { collectMapResults, mapGridWeekly } from "../map-grid";
import { runAlerts } from "./alerts";
import { generateReport, generateReportOnce } from "./reports";
import { generateContentIdeas } from "./content";
import { measureOutcomes, measureChangeOutcomes } from "../seo-outcomes";
import { autoUndoCheck } from "../autopilot-advance";
import { emailSeoDigest } from "../seo-digest";
import { emailPaidDigest } from "../paid-digest";
import { cleanupMedia } from "../media";
import { emailSocialDigest } from "../social-digest";
import { measureSocialOutcomes } from "../social-outcomes";
import { syncAllSocialMedia } from "../social-media-sync";
import { measurePaidOutcomes } from "../paid-outcomes";
import { publishDuePosts } from "./social";
import { publishDueItems } from "../gbp-items";
import { pullAllIndiamart } from "../indiamart";
import { sendEmail } from "../email";
import { emailWanted } from "../notify-settings";
import { runNotifications } from "../notify";
import { escapeHtml } from "../html";
import { claimRun, getSchedule, getSchedules, releaseRun, toolRunDue } from "../tool-schedules";
import { type ToolId } from "../tool-schedule-rules";
import { getSetting, SETTING_KEYS, isConfigured, agencyName } from "../settings";

export const JOBS = {
  editorial: {label:"Autopilot & automations",schedule:"Every 15 minutes",description:"Runs the weekly SEO, paid and social autopilots on their scheduled days (one task per client per run, 3 clients at a time), plus article and CTR automations on the days you picked. Also scans each active website (read-only), and starts reports and summary emails that have a day of their own. Everything it makes waits for approval unless you turned on auto-approve or auto go-live. Also sends approved website changes live and checks they show on the page, and checks sitemap pages with Google and Bing (Index coverage, a small batch per client each run), and once a week that each link built on another website is still there."},
  daily: { label: "Daily data sync + alerts", schedule: "Every day 07:00", description: "Pulls yesterday's data for every active client (Search Console, GA4, Bing, rankings, search volumes, live Google positions where turned on, Google Ads, Meta Ads, store orders, Business Suite leads, Google Business, Merchant Center, LinkedIn), checks for problems, emails the alert digest and measures how earlier changes did. Also keeps each SEO client's list of sites for off-page links filled. Every weekly task is built from this data." },
  publish: { label: "Publish scheduled posts + IndiaMART enquiries", schedule: "Every 15 minutes", description: "Publishes approved social posts whose scheduled time has arrived, pulls new IndiaMART enquiries (sent on to the client's Business Suite when connected) saves finished live Google position checks and sends push notifications. Also loads a slice of each client's 16-month Search Console history (every search × page × country × device, and rich results) until it is complete." },
  social: { label: "Post approved social posts", schedule: "Every 5 minutes", description: "Posts approved social posts to Facebook, Instagram and LinkedIn at their date and time. Each post is locked first, so it can never go out twice. A temporary error is tried again up to 3 times, only on the platform that failed; then the post is marked failed and shown on Today." },
  weekly: { label: "Weekly reports + digests", schedule: "Mondays 09:00, or the days set in Tools & schedules", description: "Creates weekly reports (never emailed on their own: each waits in Reports → Review and send) and emails the SEO, paid and social digests. Also writes SEO ideas for clients whose autopilot SEO ideas switch is off, skipping anything CTR automation or autopilot page refresh already covers." },
  monthly: { label: "Monthly reports", schedule: "1st of month 09:00, or the day set in Tools & schedules", description: "Creates last month's report for every client. Each waits in Reports → Review and send." },
} as const;

export type JobName = keyof typeof JOBS;

const activeClients = () => db.select().from(clients).where(eq(clients.active, true));

async function logRun<T>(job: string, fn: () => Promise<{ status: "success" | "partial" | "error"; message: string; value?: T }>, guardMinutes = 30) {
  // Overlap guard: skip if the same job started within the last 30 min (or guardMinutes) and is still running.
  const since = new Date(Date.now() - guardMinutes * 60 * 1000);
  const [busy] = await db.select({ id: jobRuns.id }).from(jobRuns).where(and(eq(jobRuns.job, job), eq(jobRuns.status, "running"), gt(jobRuns.startedAt, since))).limit(1);
  if (busy) return { status: "success" as const, skipped: true, message: `${job} skipped: previous run still in progress` };
  const [run] = await db.insert(jobRuns).values({ job, status: "running" }).returning();
  try {
    const r = await fn();
    await db.update(jobRuns).set({ status: r.status, message: r.message, finishedAt: new Date() }).where(eq(jobRuns.id, run.id));
    return r;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.update(jobRuns).set({ status: "error", message, finishedAt: new Date() }).where(eq(jobRuns.id, run.id));
    return { status: "error" as const, message };
  }
}

async function emailAlertDigest(items: { client: string; alert: Alert }[]) {
  const to = (await getSetting(SETTING_KEYS.alertEmail)) || process.env.ALERT_EMAIL;
  if (!to || !items.length || !(await isConfigured.smtp()) || !(await emailWanted("alerts"))) return;
  const rows = items
    .map(
      ({ client, alert }) =>
        `<tr><td style="padding:8px;border-top:1px solid #eee"><strong>${escapeHtml(client)}</strong></td><td style="padding:8px;border-top:1px solid #eee;color:${alert.severity === "critical" ? "#dc2626" : "#d97706"}">${escapeHtml(alert.severity)}</td><td style="padding:8px;border-top:1px solid #eee">${alert.message}</td></tr>`,
    )
    .join("");
  await sendEmail({
    to,
    subject: `⚠️ ${items.length} marketing alert${items.length > 1 ? "s" : ""} need attention`,
    html: `<div style="font-family:Arial,sans-serif"><h2>${escapeHtml(await agencyName())} — daily alerts</h2><table style="border-collapse:collapse;font-size:14px">${rows}</table><p><a href="${process.env.APP_URL ?? ""}/alerts">Open alerts</a></p></div>`,
  });
}

/** The parts of the weekly and monthly jobs, each with its own switch and day in Settings → Tools & schedules. */
const REPORT_TOOLS = { weekly: ["weekly_reports", "seo_ideas", "weekly_emails"], monthly: ["monthly_reports"] } as const satisfies Record<string, readonly ToolId[]>;

/**
 * What the server's schedule calls. The weekly and monthly calls run only the parts still on their built-in day; a part
 * with a day of its own is started by the 15-minute job (runScheduledReports), so the server's schedule never needs editing.
 */
export async function runScheduledJob(name: JobName) {
  if (name === "weekly" || name === "monthly") {
    const s = await getSchedules(), parts = REPORT_TOOLS[name].filter((id) => s[id].on && !s[id].since);
    return parts.length ? runJob(name, parts) : { status: "success" as const, message: `${name} job: nothing on the built-in schedule` };
  }
  if (name === "editorial") await runScheduledReports().catch((e) => console.error("scheduled reports:", e instanceof Error ? e.message : e));
  return runJob(name);
}
async function runScheduledReports() {
  const s = await getSchedules();
  for (const name of ["weekly", "monthly"] as const) {
    const runs: { id: ToolId; cycle: string }[] = [];
    for (const id of REPORT_TOOLS[name]) {
      const cycle = s[id].since ? await toolRunDue(id) : null;
      if (cycle && await claimRun(id, cycle)) runs.push({ id, cycle });
    }
    if (!runs.length) continue;
    const r = await runJob(name, runs.map((x) => x.id));
    if (r.status === "error" || "skipped" in r) for (const x of runs) await releaseRun(x.id, x.cycle);
  }
}

/** `parts` limits the weekly and monthly jobs to some of their tools; without it ("Run now") everything runs. */
export async function runJob(name: JobName, parts?: readonly ToolId[]) {
  const wants = (id: ToolId) => !parts || parts.includes(id);
  switch (name) {
    case "editorial": return logRun("editorial",async()=>{
      const r=await runEditorial();
      let onpage="";
      try{const n=await runOnpageJobs();if(n.length)onpage=` On-page: ${n.join("; ")}.`;}catch(e){onpage=` On-page checks failed: ${e instanceof Error?e.message:String(e)}.`;}
      try{const q=await runFixQueues();if(q)onpage+=` Fix queue: ${q} change${q===1?"":"s"} prepared.`;}catch{onpage+=" Fix queue could not run.";}
      try{const ix=(await getSchedule("index_coverage")).on?await runIndexCoverage():{checked:0,errors:[] as string[]};if(ix.checked)onpage+=` Index coverage: ${ix.checked} page${ix.checked===1?"":"s"} checked.`;if(ix.errors.length)onpage+=` Index coverage: ${ix.errors.slice(0,3).join("; ")}.`;}catch{onpage+=" Index coverage could not run.";}
      try{const l=await (await import("../offpage")).checkDueLinks();if(l.checked)onpage+=` Off-page links: ${l.checked} checked${l.lost?`, ${l.lost} not found`:""}.`;}catch{onpage+=" Off-page links could not be checked.";}
      try{const w=await runWeeklyScans();if(w.scanned.length)onpage+=` Weekly website scan: ${w.scanned.join(", ")}.`;if(w.errors.length)onpage+=` Weekly website scan: ${w.errors.slice(0,3).join("; ")}.`;}catch{onpage+=" Weekly website scan could not run.";}
      try{const p=await runPaidAutopilot();if(p.generated)onpage+=` Paid autopilot: ${p.generated} finding${p.generated===1?"":"s"}.`;if(p.errors.length)onpage+=` Paid autopilot: ${p.errors.join("; ")}.`;}catch{onpage+=" Paid autopilot could not run.";}
      try{const so=await runSocialAutopilot();if(so.generated)onpage+=` Social ideas: ${so.generated}.`;if(so.errors.length)onpage+=` Social ideas: ${so.errors.join("; ")}.`;}catch{onpage+=" Social ideas could not run.";}
      try{const a=await runSeoAutopilot();return {status:a.errors.length?"partial" as const:r.status,message:`${r.message}. Autopilot: ${a.generated} weekly draft${a.generated===1?"":"s"} ready for approval${a.errors.length?`. ${a.errors.join("; ")}`:""}${onpage}`};}
      catch{return {status:"partial" as const,message:`${r.message}. Autopilot could not run.${onpage}`};}
    });
    case "daily":
      return logRun("daily", async () => {
        const list = await activeClients();
        const failures: string[] = [];
        const newAlerts: { client: string; alert: Alert }[] = [];
        for (const c of list) {
          const results = await syncClient(c);
          for (const r of results.filter((r) => !r.ok)) failures.push(`${c.name}/${r.source}: ${r.message}`);
          for (const e of await keywordDataDaily(c).catch((e) => [`keyword data: ${e instanceof Error ? e.message : e}`])) failures.push(`${c.name}/${e}`);
          for (const e of await mapGridWeekly(c).catch((e) => [e instanceof Error ? e.message : String(e)])) failures.push(`${c.name}/map ranking: ${e}`);
          try {
            for (const a of await runAlerts(c, new Set(results.filter((r) => r.ok).map((r) => r.source)))) newAlerts.push({ client: c.name, alert: a });
          } catch (e) {
            failures.push(`${c.name}/alerts: ${e instanceof Error ? e.message : e}`);
          }
        }
        await collectSerpResults().then((r) => { if (r.errors.length) failures.push(`live positions: ${r.errors.join("; ")}`); }).catch((e) => failures.push(`live positions: ${e instanceof Error ? e.message : e}`));
        // Every saved website login: sign in, raise an alert if it stopped working or its key is past its rotation date.
        let sites = "";
        await import("../site-health").then((m) => m.checkSiteConnections(list)).then((r) => {
          newAlerts.push(...r.alerts);
          failures.push(...r.errors);
          if (r.checked) sites = `, ${r.checked} website login${r.checked === 1 ? "" : "s"} checked${r.failed.length ? ` (failing: ${r.failed.join(", ")})` : ""}`;
        }).catch((e) => failures.push(`website logins: ${e instanceof Error ? e.message : e}`));
        try { if (!(await import("../secret-box")).credentialKeyInfo().configured) sites += ". CREDENTIALS_KEY is not set: saved logins still use the AUTH_SECRET key"; }
        catch (e) { failures.push(e instanceof Error ? e.message : String(e)); }
        // AI "likely why + next step" on today's open alerts (Settings → AI → Alert explainer). Capped; failures are reported, not fatal.
        let explained = "";
        await import("../alert-explain").then((m) => m.explainOpenAlerts(list.map((c) => c.id))).then((r) => {
          failures.push(...r.errors.slice(0, 3).map((e) => `alert explainer: ${e}`));
          if (r.explained) explained = `, ${r.explained} alert${r.explained === 1 ? "" : "s"} explained`;
        }).catch((e) => failures.push(`alert explainer: ${e instanceof Error ? e.message : e}`));
        // Meta ad rules: note what they catch and draft what they ask for. Nothing changes in an ad account until a person approves it.
        let ruleMsg = "";
        await import("../ad-rules").then((m) => m.runAllAdRules(list)).then((r) => { failures.push(...r.errors); if (r.caught) ruleMsg = `, ad rules caught ${r.caught}`; }).catch((e) => failures.push(`ad rules: ${e instanceof Error ? e.message : e}`));
        // Off-page: read links the team logged and keep each SEO client's list of sites topped up. Nothing is submitted anywhere.
        await import("../offpage").then((m) => m.fillAll(list)).then((e) => failures.push(...e)).catch((e) => failures.push(`off-page list: ${e instanceof Error ? e.message : e}`));
        await measurePaidOutcomes().catch((e) => failures.push(`paid outcomes: ${e instanceof Error ? e.message : e}`));
        await cleanupMedia().catch(() => {});
        await import("../post-media").then((m) => m.cleanupPostMedia()).catch((e) => failures.push(`unused post files: ${e instanceof Error ? e.message : e}`));
        await import("../ai-usage").then((m) => m.pruneAiCache()).catch(() => {});
        await measureSocialOutcomes().catch((e) => failures.push(`social outcomes: ${e instanceof Error ? e.message : e}`));
        await syncAllSocialMedia().then((r) => { if (r.errors.length) failures.push(`post results: ${r.errors.slice(0, 3).join("; ")}`); }).catch((e) => failures.push(`post results: ${e instanceof Error ? e.message : e}`));
        await measureOutcomes().catch((e) => failures.push(`outcomes: ${e instanceof Error ? e.message : e}`));
        await measureChangeOutcomes().catch((e) => failures.push(`on-page results: ${e instanceof Error ? e.message : e}`));
        await import("../seo-safe").then((m) => m.compareReleases()).catch((e) => failures.push(`page comparisons: ${e instanceof Error ? e.message : e}`));
        // Undo automatic go-live changes whose page lost 30%+ clicks in the next 14 days.
        await autoUndoCheck().catch((e) => failures.push(`auto-undo: ${e instanceof Error ? e.message : e}`));
        // Duplicate ideas become one, and old ideas, approved ones nobody started and those for a page that is gone go to the archive. Both can be restored.
        let tidied = "";
        await import("../idea-queue").then((m) => m.tidyIdeas()).then((r) => { failures.push(...r.errors.slice(0, 3).map((e) => `ideas: ${e}`)); if (r.merged || r.archived || r.back) tidied = `, ${r.merged} duplicate idea${r.merged === 1 ? "" : "s"} joined, ${r.archived} old idea${r.archived === 1 ? "" : "s"} archived${r.back ? `, ${r.back} approved idea${r.back === 1 ? "" : "s"} moved back to review` : ""}`; }).catch((e) => failures.push(`ideas: ${e instanceof Error ? e.message : e}`));
        // Repeating work past its end date finishes on its own.
        await import("../tasks").then((m) => m.closeEndedRepeats()).catch((e) => failures.push(`ended repeating work: ${e instanceof Error ? e.message : e}`));
        await emailAlertDigest(newAlerts).catch((e) => failures.push(`alert email: ${e.message}`));
        return {
          status: failures.length ? "partial" : "success",
          message: `${list.length} clients synced, ${newAlerts.length} new alerts${explained}${ruleMsg}${tidied}${sites}${failures.length ? `. Errors: ${failures.join("; ")}` : ""}`,
        };
      });
    case "social":
      // Posts are locked one by one, so a run cut off by a restart must not block the next ones for long.
      return logRun("social", async () => {
        const r = await publishDuePosts(90000);
        return { status: r.failed ? "partial" : "success", message: `${r.published} published, ${r.failed} failed${r.waiting ? `, ${r.waiting} still working (video processing or another try later)` : ""}` };
      }, 6);
    case "publish":
      return logRun("publish", async () => {
        // The social job does this every 5 minutes; here too, for servers whose schedule does not have that job yet.
        const r = await publishDuePosts();
        // Google Business Profile posts someone approved for a later time.
        const gbp = await publishDueItems().catch((e) => ({ sent: 0, errors: [e instanceof Error ? e.message : String(e)] }));
        const gbpMsg = `${gbp.sent ? `. ${gbp.sent} Google Business post${gbp.sent === 1 ? "" : "s"} sent` : ""}${gbp.errors.length ? `. Google Business posts: ${gbp.errors.slice(0, 3).join("; ")}` : ""}`;
        // IndiaMART enquiries are pulled here too, so they reach the CRM within ~15 minutes.
        const im = await pullAllIndiamart().catch((e) => [`IndiaMART: ${e instanceof Error ? e.message : e}`]);
        // Live Google checks queued by the daily sync are read as soon as DataForSEO finishes them.
        const serp = await collectSerpResults().catch((e) => ({ saved: 0, errors: [e instanceof Error ? e.message : String(e)] }));
        const maps = await collectMapResults().catch((e) => ({ saved: 0, errors: [e instanceof Error ? e.message : String(e)] }));
        serp.errors.push(...maps.errors.map((e) => `Map ranking: ${e}`));
        const serpMsg = `${serp.saved ? `. ${serp.saved} live position${serp.saved === 1 ? "" : "s"} saved` : ""}${serp.errors.length ? `. Live positions: ${serp.errors.join("; ")}` : ""}`;
        // A slice of the 16-month Search Console backfill each run, so the daily sync never runs long.
        const gsc = await backfillGsc(90000).catch((e) => ({ days: 0, errors: [e instanceof Error ? e.message : String(e)] }));
        const gscMsg = `${gsc.days ? `. Search Console: ${gsc.days} day${gsc.days === 1 ? "" : "s"} of full data loaded` : ""}${gsc.errors.length ? `. Search Console backfill: ${gsc.errors.slice(0, 3).join("; ")}` : ""}`;
        // Last, so it also covers what this run just did.
        const push = await runNotifications().catch((e) => ({ sent: 0, errors: [e instanceof Error ? e.message : String(e)] }));
        const pushMsg = `${push.sent ? `. ${push.sent} notification${push.sent === 1 ? "" : "s"} sent` : ""}${push.errors.length ? `. Notifications: ${push.errors.join("; ")}` : ""}`;
        return { status: r.failed || gbp.errors.length || serp.errors.length || gsc.errors.length || push.errors.length ? "partial" : "success", message: `${r.published} published, ${r.failed} failed${im.length ? `. IndiaMART: ${im.join("; ")}` : ""}${gbpMsg}${serpMsg}${gscMsg}${pushMsg}` };
      });
    case "weekly":
    case "monthly":
      return logRun(name, async () => {
        const list = await activeClients();
        // One report per client: a client with several businesses reports through its lead business.
        const leads = new Set(groupByClient(list).map((g) => leadOf(g.businesses).id));
        const errors: string[] = [];
        let made = 0;
        let ideas = 0;
        for (const c of list) {
          try {
            if (wants(name === "weekly" ? "weekly_reports" : "monthly_reports") && leads.has(c.id) && reportDue(c, name) && await generateReportOnce(c.id, name)) made++;
          } catch (e) {
            errors.push(`${c.name}: ${e instanceof Error ? e.message : e}`);
          }
          if (name === "weekly" && wants("seo_ideas") && c.gscSiteUrl && reportingFor(c).sections.includes("seo")) {
            ideas += await generateContentIdeas(c.id, { weekly: true }).catch(() => 0);
          }
        }
        const emails = name === "weekly" && wants("weekly_emails");
        if (emails) await emailPaidDigest().catch((e) => errors.push(`paid digest: ${e instanceof Error ? e.message : e}`));
        if (emails) await emailSocialDigest().catch((e) => errors.push(`social digest: ${e instanceof Error ? e.message : e}`));
        if (emails) await emailSeoDigest().catch((e) => errors.push(`seo digest: ${e instanceof Error ? e.message : e}`));
        // What the team approved, edited or rejected this week becomes short per-client rules for later drafts.
        let lessons = 0;
        if (name === "weekly" && wants("seo_ideas")) await import("../ai-learning").then((m) => m.buildLessons()).then((r) => { lessons = r.built; errors.push(...r.errors.slice(0, 3).map((e) => `AI lessons: ${e}`)); }).catch((e) => errors.push(`AI lessons: ${e instanceof Error ? e.message : e}`));
        return {
          status: errors.length ? "partial" : "success",
          message: `${made} ${name} reports created${name === "weekly" ? `, ${ideas} content ideas${lessons ? `, ${lessons} AI lesson sets updated` : ""}` : ""}${errors.length ? `. Errors: ${errors.join("; ")}` : ""}`,
        };
      });
  }
}

export { syncClient, runAlerts, generateReport, generateContentIdeas, publishDuePosts };
