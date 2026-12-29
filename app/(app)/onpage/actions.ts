"use server";
import { scheduleLine } from "@/lib/tool-schedules";
import { adviceOf, changeProblems } from "@/lib/advice";
import { snippetHits } from "@/lib/advice-rules";
import { frozenPages } from "@/lib/seo-safe";
import { issueWaits, pageKeyOf } from "@/lib/seo-safe-rules";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, seoChanges, seoIssues, contentIdeas, clients } from "@/lib/db";
import { saveSeoAutopilot, type SeoAutopilot } from "@/lib/onpage/autopilot-settings";
import { AUTO_JOBS } from "@/lib/seo-autopilot-policy";
import { requirePermission } from "@/lib/auth";
import { getConnection, refreshWpPlugin, wordpressFor } from "@/lib/site-connections";
import { pluginVersion, updateUrl } from "@/lib/wp-plugin";
import { olderThan } from "@/lib/onpage/changes";
import { saveRepo, removeRepo } from "@/lib/onpage/repos";
import { approveChange, releaseChange, listChanges, rejectChange, reopenChange, rollbackChange, verifyChange, flushRepo, proposeChange, notifySearchEngines, saveWordpressParts } from "@/lib/onpage/changes";
import { plannedPages } from "@/lib/planned-removals";
import { removedOnPurpose } from "@/lib/planned-removals-rules";
import { canPropose, proposeFromIssue, proposeRefresh } from "@/lib/onpage/proposals";
import { ROUTE_LABEL } from "@/lib/onpage/fields";
import { MOVED_PREFIX } from "@/lib/onpage/verify";
import { editPlan, parsePlan, planMarkdown, type PageBlock } from "@/lib/onpage/blocks";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
/** Redirects back to the page the form came from (same-site paths only). */
function back(fd: FormData, msg: { ok?: string; error?: string }, fallback = "/inbox?tab=website"): never {
  const raw = field(fd, "back");
  const to = raw.startsWith("/") && !raw.startsWith("//") ? raw : fallback;
  const [path, hash] = to.split("#");
  const u = new URL(path, "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  if (msg.ok) u.searchParams.set("ok", msg.ok.slice(0, 300));
  if (msg.error) u.searchParams.set("error", msg.error.slice(0, 300));
  revalidatePath("/", "layout");
  redirect(`${u.pathname}${u.search}${hash ? `#${hash}` : ""}`);
}

/* ── Connections ───────────────────────────────────────────── */

export async function checkWpPlugin(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: { ok?: string; error?: string };
  try {
    const conn = await getConnection(z.uuid().parse(field(fd, "clientId")), "wordpress");
    if (!conn) throw new Error("Connect WordPress first.");
    const p = await refreshWpPlugin(conn);
    msg = p ? { ok: `DBS SEO Connector ${p.version} found. Fields are written to ${p.engine === "none" ? "the plugin itself (no SEO plugin installed)" : p.engine}.${p.admin ? "" : " This login is not an administrator, so redirects and home-page schema are not available."}` } : { error: "The DBS SEO Connector plugin was not found on this site. Download it below, then upload it under Plugins → Add New → Upload Plugin." };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg);
}

export async function saveRepoConnection(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: { ok?: string; error?: string };
  try {
    await saveRepo({ clientId: z.uuid().parse(field(fd, "clientId")), repo: field(fd, "repo"), branch: field(fd, "branch"), token: field(fd, "token") || null, batching: field(fd, "batching") === "each" ? "each" : "weekly" });
    msg = { ok: "GitHub connected. Approved changes for this client will go out as pull requests." };
  } catch (e) { msg = { error: `GitHub not saved. ${text(e)}` }; }
  back(fd, msg);
}
export async function removeRepoConnection(fd: FormData) {
  await requirePermission("manage_clients");
  await removeRepo(z.uuid().parse(field(fd, "clientId")));
  back(fd, { ok: "GitHub disconnected." });
}

/* ── Proposing ─────────────────────────────────────────────── */

/** Turns a Technical SEO issue into draft changes waiting in Approvals. Nothing changes on the website. */
export async function sendIssueToApprovals(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try {
    const n = await proposeFromIssue(z.uuid().parse(field(fd, "id")));
    msg = { ok: `${n} change${n === 1 ? "" : "s"} saved to Approvals. Nothing has changed on the website yet.` };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/seo/technical");
}

/** A change typed in by hand (any field), saved as a draft for approval. */
export async function proposeManualChange(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try {
    const f = z.enum(["title", "meta", "h1", "alt", "canonical", "noindex", "schema", "og_title", "og_description", "redirect"]).parse(field(fd, "field"));
    const src = field(fd, "src"), from = field(fd, "from");
    await proposeChange({ clientId: z.uuid().parse(field(fd, "clientId")), url: field(fd, "url"), field: f, after: String(fd.get("after") ?? ""), target: f === "alt" ? { src } : f === "redirect" ? { from: from || field(fd, "url") } : {}, reason: field(fd, "reason"), source: "manual", knownBefore: field(fd, "current") || undefined, acceptRisk: fd.get("acceptRisk") === "1" });
    msg = { ok: "Saved to Approvals." };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/seo/changes");
}

/* ── Approving, going live, rolling back ───────────────────── */

export async function approveOnpage(fd: FormData) {
  const user = await requirePermission("publish_content");
  let msg: { ok?: string; error?: string };
  try {
    const edited = fd.get("after");
    const r = await approveChange(z.uuid().parse(field(fd, "id")), user.email, typeof edited === "string" ? edited : undefined, fd.get("acceptRules") === "1");
    msg = r.status === "failed" ? { error: `Approved, but the website refused it: ${r.error}` }
      : r.status === "verified" ? { ok: "Approved and live. Verified on the page." }
      : r.status === "live" ? { ok: "Approved and sent to the website. It will be verified once the page cache refreshes." }
      : r.status === "queued" ? { ok: r.applied.prUrl ? "Approved and added to a GitHub pull request." : "Approved. It will be added to this week's GitHub pull request within 15 minutes." }
      : { ok: `Approved as a manual task (${ROUTE_LABEL.manual}). Make the change on the website; it is marked verified when the page shows it.` };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg);
}

/** Go live for changes the autopilot approved and held. One id, or every held change for a client (ids omitted). */
export async function releaseOnpage(fd: FormData) {
  const user = await requirePermission("publish_content");
  let msg: { ok?: string; error?: string };
  try {
    const id = field(fd, "id");
    const ids = id ? [z.uuid().parse(id)] : (await listChanges(z.uuid().parse(field(fd, "clientId")), ["approved"], 100)).filter((r) => r.applied.held).map((r) => r.id);
    let ok = 0, failed = 0, why = "";
    for (const x of ids) { try { const r = await releaseChange(x, user.email); if (r.status === "failed") failed++; else ok++; } catch (e) { failed++; why ||= text(e); } }
    msg = failed && id && why ? { error: why } : failed ? { error: `${ok} sent live, ${failed} could not be sent. See History & results.` } : { ok: `${ok} change${ok === 1 ? "" : "s"} sent to the website.` };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg);
}

export async function approveAllOnpage(fd: FormData) {
  const user = await requirePermission("publish_content");
  const clientId = z.uuid().parse(field(fd, "clientId"));
  // Optional url: approve every waiting change on one page only.
  const url = field(fd, "url");
  const rows = (await db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.status, "draft")))).filter((r) => !url || r.url === url);
  // Drafts that break the client's rules wait for a person to look at them one by one.
  const problems = await changeProblems(rows);
  let live = 0, failed = 0, other = 0, why = "";
  for (const r of rows) {
    if (problems.has(r.id) && !r.applied.rulesAccepted) continue;
    try { const x = await approveChange(r.id, user.email); if (x.status === "failed") failed++; else if (x.status === "live" || x.status === "verified") live++; else other++; } catch (e) { failed++; why ||= ` ${text(e)}`; }
  }
  const n = rows.filter((r) => problems.has(r.id) && !r.applied.rulesAccepted).length, left = n ? ` ${n} left for you to look at: ${n === 1 ? "it breaks" : "they break"} the client's rules.` : "";
  back(fd, failed ? { error: `${live} live, ${other} queued or manual, ${failed} failed.${why}${left} See the Changes page for details.` } : { ok: `${live} live, ${other} queued for a pull request or listed as manual tasks.${left}` });
}

export async function rejectOnpage(fd: FormData) {
  const user = await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try { await rejectChange(z.uuid().parse(field(fd, "id")), user.email); msg = { ok: "Rejected. Nothing changed on the website. You can reopen it from History & results." }; } catch (e) { msg = { error: text(e) }; }
  back(fd, msg);
}

export async function reopenOnpage(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try { await reopenChange(z.uuid().parse(field(fd, "id"))); msg = { ok: "Reopened. It is back in To approve." }; } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/seo/changes");
}

export async function rollbackOnpage(fd: FormData) {
  await requirePermission("publish_content");
  let msg: { ok?: string; error?: string };
  try {
    const r = await rollbackChange(z.uuid().parse(field(fd, "id")));
    msg = { ok: r.applied.revertPrUrl ? "Rollback pull request opened. Merge it to restore the previous version." : "Rolled back. The previous version is restored." };
  } catch (e) { msg = { error: `Rollback failed: ${text(e)}` }; }
  back(fd, msg, "/seo/changes");
}

export async function verifyOnpage(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try {
    const ch = await db.query.seoChanges.findFirst({ where: eq(seoChanges.id, z.uuid().parse(field(fd, "id"))) });
    if (!ch) throw new Error("Change not found.");
    const r = await verifyChange(ch);
    msg = r.status === "verified" ? { ok: "Verified: the live page shows the new version." } : r.error?.startsWith(MOVED_PREFIX) ? { error: r.error } : { error: "The live page doesn't show it yet. Caches can take a few minutes; it's re-checked automatically every 15 minutes." };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/seo/changes");
}

export async function sendPrNow(fd: FormData) {
  await requirePermission("publish_content");
  let msg: { ok?: string; error?: string };
  try { const n = await flushRepo(z.uuid().parse(field(fd, "clientId"))); msg = n ? { ok: `${n} change${n === 1 ? "" : "s"} added to the pull request.` } : { ok: "Nothing new to send. Changes that couldn't be found in the code are listed as manual tasks." }; } catch (e) { msg = { error: `GitHub: ${text(e)}` }; }
  back(fd, msg, "/seo/changes");
}


/** Sends up to 10 open issues of one kind to Approvals (AI writes each fix; nothing goes live). */
export async function sendGroupToApprovals(fd: FormData) {
  await requirePermission("edit_content");
  const clientId = z.uuid().parse(field(fd, "clientId")), source = field(fd, "source"), kind = field(fd, "kind");
  const [frozen, planned] = await Promise.all([frozenPages(clientId), plannedPages(clientId)]);
  const rows = (await db.select().from(seoIssues).where(and(eq(seoIssues.clientId, clientId), eq(seoIssues.source, source), eq(seoIssues.kind, kind), eq(seoIssues.status, "open")))).filter((r) => canPropose(r) && !removedOnPurpose(r, planned)).filter((r) => !issueWaits(r.kind) || !frozen.has(pageKeyOf(r.url))).slice(0, 10);
  let n = 0; const errs: string[] = [];
  for (const r of rows) { try { n += await proposeFromIssue(r.id); } catch (e) { errs.push(text(e)); } }
  back(fd, n ? { ok: `${n} change${n === 1 ? "" : "s"} from ${rows.length} page${rows.length === 1 ? "" : "s"} saved to Approvals.${errs.length ? ` ${errs.length} could not be prepared.` : ""}` } : { error: errs[0] ?? "Nothing to send." }, "/seo/technical");
}

/** CTR Rewriter: sends an approved title and description to Approvals as two on-page changes. */
export async function sendCtrToApprovals(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try {
    const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, z.uuid().parse(field(fd, "id"))) });
    if (!idea || (idea.type !== "ctr_fix" && idea.type !== "ctr_rewrite")) throw new Error("This suggestion was not found.");
    const sel = idea.data.selected as { title?: string; description?: string } | undefined;
    if (idea.type === "ctr_rewrite" && !sel) throw new Error("Choose one of the three options first.");
    const d = (idea.type === "ctr_rewrite" ? { page: idea.data.page, title: sel?.title, metaDescription: sel?.description } : idea.data) as { page?: string; title?: string; metaDescription?: string };
    if (!d.page) throw new Error("This suggestion has no page address.");
    const target = idea.data.targetKeyword, hits = snippetHits(await adviceOf(idea.clientId), { title: d.title ?? "", description: d.metaDescription ?? "", keyword: typeof target === "string" ? target : undefined, page: d.page });
    if (hits.length) throw new Error(`Not sent: this version breaks the client's own rules. ${hits.map((h) => h.text).join(" ")}`);
    const reason = `CTR Rewriter: ${String((idea.data as { reason?: string }).reason ?? idea.brief ?? "").slice(0, 300)}`.trim();
    let n = 0; const notes: string[] = [];
    for (const [f, v] of [["title", d.title], ["meta", d.metaDescription]] as const) {
      if (!v?.trim()) continue;
      try { await proposeChange({ clientId: idea.clientId, url: d.page, field: f, after: v, reason, source: "ctr", sourceId: idea.id }); n++; } catch (e) { notes.push(text(e)); }
    }
    if (!n) throw new Error(notes[0] ?? "Nothing to send.");
    await db.update(contentIdeas).set({ data: { ...idea.data, sentToApprovalsAt: new Date().toISOString() } }).where(eq(contentIdeas.id, idea.id));
    msg = { ok: `${n} change${n === 1 ? "" : "s"} saved to Approvals.${notes.length ? ` ${notes.join(" ")}` : ""}` };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/seo/ctr-rewriter");
}

/** Content Refresh: saves any edits, then turns the refreshed draft into a "page content" change in Approvals. */
export async function sendRefreshToApprovals(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string }, clientId = "";
  try {
    const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, z.uuid().parse(field(fd, "id"))) });
    if (!idea || idea.type !== "refresh") throw new Error("This refresh draft was not found.");
    clientId = idea.clientId;
    if (fd.get("blocksForm")) await saveBlockEdits(idea, fd);
    else {
      const edited = String(fd.get("article") ?? "").trim();
      if (edited && edited !== idea.data.article) await db.update(contentIdeas).set({ data: { ...idea.data, article: edited } }).where(eq(contentIdeas.id, idea.id));
    }
    await proposeRefresh(idea.id);
    msg = { ok: "Saved to Approvals as an update to the existing page. Nothing changes on the website until you approve it." };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, `/seo/content-refresh${clientId ? `?client=${clientId}` : ""}`);
}

type Idea = NonNullable<Awaited<ReturnType<typeof db.query.contentIdeas.findFirst>>>;
/** Saves a reviewer's per-block edits of a text-block refresh draft. */
async function saveBlockEdits(idea: Idea, fd: FormData) {
  const bd = idea.data.blocks as { plan: unknown; structure: { blocks: PageBlock[] }; changeLog?: string[]; facts?: string[] } | undefined;
  const plan = bd ? parsePlan(bd.plan) : null;
  if (!bd || !plan) throw new Error("This draft has no text blocks to edit.");
  const next = editPlan(plan, (k) => { const v = fd.get(k); return v === null ? null : String(v); });
  const article = [planMarkdown(bd.structure, next), bd.changeLog?.length && `## Change log\n${bd.changeLog.map((x) => `- ${x}`).join("\n")}`, bd.facts?.length && `## Facts to verify\n${bd.facts.map((x) => `- ${x}`).join("\n")}`].filter(Boolean).join("\n\n");
  await db.update(contentIdeas).set({ data: { ...idea.data, article, blocks: { ...bd, plan: next } } }).where(eq(contentIdeas.id, idea.id));
}

/** Content Refresh: saves per-block edits without sending anything. */
export async function saveRefreshBlocks(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string }, clientId = "";
  try {
    const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, z.uuid().parse(field(fd, "id"))) });
    if (!idea || idea.type !== "refresh") throw new Error("This refresh draft was not found.");
    clientId = idea.clientId;
    await saveBlockEdits(idea, fd);
    msg = { ok: "Draft saved." };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, `/seo/content-refresh${clientId ? `?client=${clientId}` : ""}`);
}

/** One switchboard for every SEO automation of a client. */
export async function saveSeoAutopilotSettings(fd: FormData) {
  await requirePermission("run_automation");
  let msg: { ok?: string; error?: string };
  try {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
    if (!c) throw new Error("Client not found.");
    const on = (k: string) => fd.get(k) === "on";
    const modes = Object.fromEntries(AUTO_JOBS.map((j) => [j, { approve: on(`${j}_approve`), live: on(`${j}_live`) }])) as SeoAutopilot["modes"];
    await saveSeoAutopilot(c, { technical: on("technical"), ctr: on("ctr"), ctrPages: Number(field(fd, "ctrPages") || 2), refresh: on("refresh"), articles: on("articles"), gmb: on("gmb"), links: on("links"), products: on("products"), ideas: on("ideas"), modes });
    const live = AUTO_JOBS.filter((j) => modes[j].live && on(j === "technical" ? "technical" : j)).length;
    msg = { ok: `Autopilot saved for ${c.name}. When it runs: ${await scheduleLine("seo_autopilot")}.${live ? ` ${live} job${live === 1 ? " goes" : "s go"} live automatically; a change is undone if its page loses 30%+ clicks in the next 14 days.` : " Nothing goes live without you."}` };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/inbox?tab=website");
}

/** History: send a live page to Bing again and resubmit the sitemap to Google. */
export async function resubmitOnpage(fd: FormData) {
  await requirePermission("run_automation");
  let msg: { ok?: string; error?: string };
  try {
    const ch = await db.query.seoChanges.findFirst({ where: eq(seoChanges.id, z.uuid().parse(field(fd, "id"))) });
    if (!ch || !["live", "verified"].includes(ch.status)) throw new Error("Only changes that are live can be resubmitted.");
    const r = await notifySearchEngines(ch, true);
    const x = r.applied.indexing as Record<string, string>;
    msg = { ok: `${x.bing}. ${x.google}.` };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/seo/changes");
}

/** Hybrid sites: which addresses WordPress serves (the rest is custom code). */
export async function saveWordpressPartsAction(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: { ok?: string; error?: string };
  try {
    const id = z.uuid().parse(field(fd, "clientId"));
    const list = await saveWordpressParts(id, String(fd.get("parts") ?? ""));
    msg = { ok: list.length ? `Saved. WordPress handles: ${list.join(", ")}.` : "Cleared. The default (/blog/ or the WordPress site address) is used." };
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/clients");
}

/** Asks the client's WordPress site to update the DBS SEO Connector now (plugin 1.4+). */
export async function updateWpPluginNow(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: { ok?: string; error?: string };
  try {
    const conn = await getConnection(z.uuid().parse(field(fd, "clientId")), "wordpress");
    if (!conn) throw new Error("Connect WordPress first.");
    const p = await refreshWpPlugin(conn), latest = await pluginVersion();
    if (!p) throw new Error("The plugin is not installed on this site yet.");
    if (!olderThan(p.version, latest)) msg = { ok: `The site already has the latest version (${p.version}).` };
    else if (olderThan(p.version, "1.4.0") || !p.updates) throw new Error(`This copy of the plugin (${p.version}) can't update itself. Download the plugin below and upload it once (Plugins → Add New → Upload Plugin → Replace current). From 1.4 on, updates are automatic.`);
    else {
      if (!updateUrl()) throw new Error("Set APP_URL on the server so sites can download updates.");
      const r = await wordpressFor(conn).dbsUpdate();
      msg = r.blocked ? { error: "Automatic updates are turned off on this WordPress site (DISALLOW_FILE_MODS or AUTOMATIC_UPDATER_DISABLED). Update the plugin by hand." } : { ok: `Update started: ${r.version} → ${r.latest}. WordPress installs it in the background within a minute or two; click Check plugin to confirm.` };
    }
  } catch (e) { msg = { error: text(e) }; }
  back(fd, msg, "/clients");
}
