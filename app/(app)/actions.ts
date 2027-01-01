"use server";

import { removeCreatorLogin, saveCreatorLogin } from "@/lib/creator-login";
import { CreatorLoginError } from "@/lib/creator-login-rules";
import { termList } from "@/lib/seo-insights-math";
import { forgetRouteCache } from "@/lib/onpage/changes";
import { ALL_SERVICES, type ServiceId } from "@/lib/client-services";
import { businessTypeSchema, reportingSchema } from "@/lib/client-reporting";
import { parseWebsiteType } from "@/lib/website-type";
import { parseBusinessProfile } from "@/lib/business-profile";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { and, eq, notInArray } from "drizzle-orm";
import { z } from "zod";
import { requireUser, requirePermission, destroySession } from "@/lib/auth";
import { forgetDevice } from "@/lib/push";
import { PUSH_COOKIE } from "@/lib/push-cookie";
import { db, clients, reports, socialPosts, contentIdeas, alerts, type Thresholds } from "@/lib/db";
import { saveIntegration, setSetting, SETTING_KEYS } from "@/lib/settings";
import { runJob, JOBS, type JobName } from "@/lib/jobs";
import { syncClient } from "@/lib/jobs/sync";
import { runAlerts } from "@/lib/jobs/alerts";
import { generateReport, sendReport } from "@/lib/jobs/reports";
import { generateContentIdeas, generateAdCopy } from "@/lib/jobs/content";
import { approvePost, ApproveProblem, freshTries, rejectPost, withoutWork } from "@/lib/social-approve";
import { fromIndiaInput, indiaWords, postVersion, timePassed } from "@/lib/post-rules";
import { generateSocialPosts, publishPost, PLATFORMS, type Platform } from "@/lib/jobs/social";
import { metaMe } from "@/lib/integrations/meta";
import { getGoogleConfig, saveGoogleConfig } from "@/lib/google-config";
import { CLIENT_COOKIE } from "@/lib/queries";
import { sitemapList, sameSite } from "@/lib/sitemap";
import { saveConnection, removeConnection, sendArticle, getConnection, refreshShopifyScopes } from "@/lib/site-connections";
import { sendEmail, verifyEmailConnection } from "@/lib/email";
import { getAiConfig, getEmailConfig, saveAiConfig, saveEmailConfig } from "@/lib/service-config";
import { aiComplete } from "@/lib/ai";
import { hasPermission } from "@/lib/permissions";
import { articleToHtml } from "@/lib/article-html";
import { cleanAlertNote } from "@/lib/alert-notes";
import { withoutAiNotes } from "@/lib/report-plain-rules";
import { whatIsWrong } from "@/lib/form-text";

// ─── helpers ────────────────────────────────────────────
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function back(fd: FormData | null, fallback: string, msg: { ok?: string; error?: string }): never {
  const target = String(fd?.get("returnTo") ?? "") || fallback;
  const url = new URL(target.startsWith("/") ? target : fallback, "http://x");
  url.searchParams.delete("ok");
  url.searchParams.delete("error");
  if (msg.ok) url.searchParams.set("ok", msg.ok);
  if (msg.error) url.searchParams.set("error", msg.error.slice(0, 400));
  revalidatePath("/", "layout");
  redirect(url.pathname + url.search + url.hash);
}

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
const numOrUndef = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === null || Number.isNaN(Number(v)) ? undefined : Number(v);
};

// ─── global client selection ──────────────────────────
export async function setActiveClient(id: string | null) {
  await requireUser();
  const jar = await cookies();
  if (id && /^[0-9a-f-]{36}$/i.test(id)) {
    jar.set(CLIENT_COOKIE, id, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
  } else {
    jar.delete(CLIENT_COOKIE);
  }
}

// ─── auth ───────────────────────────────────────────────
export async function logout() {
  // Signing out also stops this device's push notifications; they come back at the next sign-in here.
  const jar = await cookies(), device = jar.get(PUSH_COOKIE)?.value;
  if (device && /^[0-9a-f-]{36}$/i.test(device)) await forgetDevice(device).catch(() => {});
  jar.delete(PUSH_COOKIE);
  await destroySession();
  redirect("/login");
}

// ─── clients ────────────────────────────────────────────
export async function saveClient(fd: FormData) {
  await requirePermission("manage_clients");
  const id = str(fd, "id");
  const name = str(fd, "name");
  if (!name) back(fd, id ? `/clients/${id}/edit` : "/clients/new", { error: "Client name is required" });

  const businessType = businessTypeSchema.safeParse(str(fd, "businessType") ?? "lead_gen");
  const reporting = reportingSchema.safeParse({ sections: fd.getAll("reportSections"), cadence: str(fd, "reportCadence") ?? "both" });
  if (!businessType.success || !reporting.success) back(fd, id ? `/clients/${id}/edit` : "/clients/new", { error: "Choose a business type, at least one reporting module and a valid report schedule." });
  if (!/^[A-Za-z]{3}$/.test(str(fd, "currency") ?? "INR")) back(fd, id ? `/clients/${id}/edit` : "/clients/new", { error: "Currency must be a three-letter code, such as INR." });
  const sitemapList_ = sitemapList(str(fd, "sitemapUrl"));
  const sitemapRaw = sitemapList_.length ? sitemapList_.join("\n") : null;
  for (const raw of sitemapList_) {
    let ok = false;
    try { const u = new URL(raw); ok = /^https?:$/.test(u.protocol) && (!str(fd, "website") || sameSite(raw, str(fd, "website")!)); } catch { ok = false; }
    if (!ok) back(fd, id ? `/clients/${id}/edit` : "/clients/new", { error: `"${raw.slice(0, 80)}" is not a valid sitemap URL on the client's website (subdomains are fine). Enter full URLs such as https://example.com/sitemap.xml, one per line.` });
  }
  const thresholds: Thresholds = {
    cplMax: numOrUndef(fd, "cplMax"),
    ctrMin: numOrUndef(fd, "ctrMin"),
    zeroLeadSpend: numOrUndef(fd, "zeroLeadSpend"),
    dailySpendMax: numOrUndef(fd, "dailySpendMax"),
    monthlyBudget: numOrUndef(fd, "monthlyBudget"),
  };
  const clientGroup = str(fd, "clientGroup")?.trim() || null;
  const values = {
    name: name!,
    // A business under its own name is simply its own client.
    clientGroup: clientGroup && clientGroup.toLowerCase() !== name!.trim().toLowerCase() ? clientGroup : null,
    businessType: businessType.data!,
    reporting: reporting.data!,
    services: (() => { const s = z.array(z.enum(ALL_SERVICES as [ServiceId, ...ServiceId[]])).safeParse(fd.getAll("services")); return s.success && s.data.length ? [...new Set(s.data)] : null; })(),
    website: str(fd, "website"),
    websiteType: parseWebsiteType(str(fd, "websiteType")),
    sitemapUrl: sitemapRaw,
    industry: str(fd, "industry"),
    contactName: str(fd, "contactName"),
    reportEmails: str(fd, "reportEmails"),
    currency: (str(fd, "currency") ?? "INR").toUpperCase(),
    brandVoice: str(fd, "brandVoice"),
    goals: str(fd, "goals"),
    businessProfile: parseBusinessProfile((n) => fd.get(n)),
    ...(fd.has("brandTerms") ? { brandSearch: { terms: termList(str(fd, "brandTerms")), notBrand: termList(str(fd, "notBrand")) } } : {}),
    gscSiteUrl: str(fd, "gscSiteUrl"),
    ga4PropertyId: str(fd, "ga4PropertyId")?.replace(/^properties\//, "") ?? null,
    metaAdAccountId: str(fd, "metaAdAccountId")?.replace(/^act_/, "") ?? null,
    googleAdsCustomerId: str(fd, "googleAdsCustomerId")?.replace(/-/g, "") ?? null,
    facebookPageId: str(fd, "facebookPageId"),
    instagramAccountId: str(fd, "instagramAccountId"),
    active: fd.get("active") === "on",
    autoPublishSocial: fd.get("autoPublishSocial") === "on",
    thresholds,
    updatedAt: new Date(),
  };

  const oldClient = id ? await db.query.clients.findFirst({where:eq(clients.id,id)}) : null;
  let clientId = id;
  if (id) {
    await db.update(clients).set(values).where(eq(clients.id, id));
    forgetRouteCache(id, sitemapList_); // a new website type or sitemap can change how waiting fixes go live
  } else {
    const [row] = await db.insert(clients).values(values).returning({ id: clients.id });
    clientId = row.id;
  }
  const {recordSourceLink}=await import("@/lib/data-history");
  await Promise.all(([ ["gsc","gscSiteUrl"], ["ga4","ga4PropertyId"], ["meta","metaAdAccountId"], ["google_ads","googleAdsCustomerId"], ["facebook","facebookPageId"], ["instagram","instagramAccountId"] ] as const).map(([source,field])=>recordSourceLink(clientId!,source,values[field],oldClient?.[field]??null)));
  if (!id && fd.get("intake") === "1") {
    // New client whose details come from the client: create the onboarding link straight away.
    const base = process.env.APP_URL;
    if (base) { const { createIntakeLink } = await import("@/lib/client-intake"); await createIntakeLink(clientId!, base); }
    revalidatePath("/", "layout");
    const q = base ? `ok=${encodeURIComponent("Client created. Copy the onboarding link below and send it to the client.")}` : `error=${encodeURIComponent("Client created, but set APP_URL on the server so the onboarding link points to your app's address.")}`;
    redirect(`/clients/${clientId}/edit?${q}#onboarding`);
  }
  back(null, `/clients/${clientId}`, { ok: id ? "Client updated" : "Client created — click “Sync now” to pull data" });
}

export async function deleteClient(fd: FormData) {
  await requirePermission("manage_clients");
  const id = str(fd, "id")!;
  await db.delete(clients).where(eq(clients.id, id));
  const jar = await cookies();
  if (jar.get(CLIENT_COOKIE)?.value === id) jar.delete(CLIENT_COOKIE);
  back(null, "/clients?client=", { ok: "Client deleted" });
}

export async function syncClientNow(fd: FormData) {
  await requirePermission("sync_data");
  const id = str(fd, "clientId")!;
  const c = await db.query.clients.findFirst({ where: eq(clients.id, id) });
  if (!c) back(fd, "/clients", { error: "Client not found" });
  let msg: { ok?: string; error?: string };
  try {
    const results = await syncClient(c!);
    const newAlerts = await runAlerts(c!);
    const failed = results.filter((r) => !r.ok);
    if (!results.length) msg = { error: "Nothing to sync — add Search Console, GA4, Meta or Google Ads IDs to this client first." };
    else if (failed.length) msg = { error: `Synced with errors: ${failed.map((f) => `${f.source} — ${f.message}`).join("; ")}` };
    else msg = { ok: `Synced ${results.map((r) => r.source).join(", ")}. ${newAlerts.length} new alerts.` };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, `/clients/${id}`, msg);
}

// ─── reports ────────────────────────────────────────────
export async function createReport(fd: FormData) {
  await requirePermission("generate_reports");
  const clientId = str(fd, "clientId");
  const type = str(fd, "type") === "monthly" ? "monthly" : "weekly";
  if (!clientId) back(fd, "/reports", { error: "Pick a client" });
  let id: string | null = null;
  let error: string | null = null;
  try {
    id = (await generateReport(clientId!, type)).id;
  } catch (e) {
    error = errMsg(e);
  }
  if (error) back(fd, "/reports", { error });
  back(null, `/reports/${id}`, { ok: "Report generated. Review it, then send." });
}

export async function saveReportSummary(fd: FormData) {
  await requirePermission("edit_content");
  const id = str(fd, "id")!;
  const before = await db.query.reports.findFirst({ where: eq(reports.id, id) });
  // The browser sends Windows line ends, which would make a summary saved as it was look edited.
  const summary = String(fd.get("summary") ?? "").replace(/\r\n/g, "\n"), shown = withoutAiNotes(before?.summary ?? "");
  await db.update(reports).set({ summary }).where(eq(reports.id, id));
  // The first edit of the AI summary teaches later reports how this client's team writes.
  if (before && shown.trim() && shown.trim() !== summary.trim() && before.status === "draft") await (await import("@/lib/ai-learning")).recordFeedback({ clientId: before.clientId, feature: "report_summary", outcome: "edited", aiText: shown, finalText: summary });
  back(fd, `/reports/${id}`, { ok: "Summary saved" });
}

/** Team-only brief: editors and up can change it; it is never sent to the client. */
export async function saveTeamSummary(fd: FormData) {
  await requirePermission("generate_reports");
  const id = str(fd, "id")!;
  await db.update(reports).set({ teamSummary: String(fd.get("teamSummary") ?? "").slice(0, 20000) }).where(eq(reports.id, id));
  back(fd, `/reports/${id}`, { ok: "Team brief saved" });
}

export async function sendReportNow(fd: FormData) {
  const user = await requirePermission("send_reports");
  const id = str(fd, "id")!;
  let msg: { ok?: string; error?: string };
  try {
    await sendReport(id, { by: user.name || user.email, resend: str(fd, "resend") === "1" });
    msg = { ok: "Report emailed to the client" };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, `/reports/${id}`, msg);
}

export async function deleteReport(fd: FormData) {
  await requirePermission("delete_content");
  await db.delete(reports).where(eq(reports.id, str(fd, "id")!));
  back(null, "/reports", { ok: "Report deleted" });
}

// ─── social ─────────────────────────────────────────────
const postSchema = z.object({
  clientId: z.string().uuid("Pick a client"),
  content: z.string().min(1, "Write the post content"),
  platforms: z.array(z.enum(PLATFORMS)).min(1, "Pick at least one platform"),
  imageUrl: z.string().url().nullable(),
  link: z.string().url().nullable(),
  scheduledAt: z.date().nullable(),
});

export async function savePost(fd: FormData) {
  await requirePermission("edit_content");
  const intent = str(fd, "intent") ?? "draft";
  if(intent!=="draft")await requirePermission("publish_content"); // draft | schedule | publish
  const scheduled = str(fd, "scheduledAt");
  const parsed = postSchema.safeParse({
    clientId: str(fd, "clientId"),
    content: str(fd, "content"),
    platforms: fd.getAll("platforms").map(String),
    imageUrl: str(fd, "imageUrl"),
    link: str(fd, "link"),
    scheduledAt: scheduled ? fromIndiaInput(scheduled) : null,
  });
  if (!parsed.success) back(fd, "/social", { error: whatIsWrong(parsed.error, null, { imageUrl: "Image URL", link: "Link" }) ?? parsed.error.issues[0].message });
  const v = parsed.data!;
  if (intent === "schedule" && !v.scheduledAt) back(fd, "/social", { error: "Pick a date/time to schedule" });
  if (intent === "schedule" && timePassed(v.scheduledAt!)) back(fd, "/social", { error: "That time is in the past. Pick a new date and time." });
  const id = str(fd, "id");
  const previous = id ? await db.query.socialPosts.findFirst({ where: eq(socialPosts.id, id) }) : undefined;
  if (id && !previous) back(fd, "/social", { error: "Post not found" });
  if (previous && str(fd, "version") && str(fd, "version") !== postVersion(previous)) back(fd, "/social", { error: "This post was changed after you opened it. Open it again to see the new version." });
  // The files belong to one client, and the sending app knows the post by its client.
  if (previous && (previous.media.length || previous.externalRef)) v.clientId = previous.clientId;
  if (previous?.media.length) v.imageUrl = null;
  if (previous && ["publishing", "published"].includes(previous.status)) back(fd, "/social", { error: `This post is ${previous.status === "published" ? "already published" : "being published right now"}, so it can't be changed.` });
  if (intent !== "draft") {
    const { postIssues } = await import("@/lib/social-guard");
    const { blockerText } = await import("@/lib/social-check");
    const bad = blockerText(await postIssues({ ...v, clientId: v.clientId, kind: previous?.kind, files: previous ? await (await import("@/lib/post-media")).fileFacts(previous) : [] }));
    if (bad) back(fd, "/social", { error: `Cannot ${intent === "schedule" ? "schedule" : "publish"}: ${bad}` });
  }

  if (previous && !["draft", "failed"].includes(previous.status)) await requirePermission("publish_content");
  const values = { ...v, status: intent === "schedule" ? ("scheduled" as const) : ("draft" as const) };
  const [post] = id
    ? await db.update(socialPosts).set({ ...values, error: null, failedAt: null, results: postVersion({ ...previous!, ...values }) === postVersion(previous!) ? freshTries(previous!.results) : withoutWork(previous!.results) }).where(and(eq(socialPosts.id, id), notInArray(socialPosts.status, ["publishing", "published"]))).returning()
    : await db.insert(socialPosts).values(values).returning();
  if (!post) back(fd, "/social", { error: "This post is being published right now, so it can't be changed." });

  if (intent === "publish") {
    back(fd, "/social", published(await publishPost(post)));
  }
  back(fd, "/social", { ok: intent === "schedule" ? `Approved. It goes out on ${indiaWords(post.scheduledAt!)}.` : "Draft saved" });
}

const published = (r: { status: string; error: string | null }) => r.status === "published" ? { ok: "Published" } : r.status === "publishing" ? { ok: "Posting now. Videos need a few minutes; the Hub finishes this by itself." } : { error: `Publish failed: ${r.error}` };

export async function postAction(fd: FormData) {
  await requirePermission("edit_content");
  const id = str(fd, "id")!;
  const action = str(fd, "action");
  if(["approve","publish","unschedule"].includes(action??""))await requirePermission("publish_content");
  if(action==="delete")await requirePermission("delete_content");
  const post = await db.query.socialPosts.findFirst({ where: eq(socialPosts.id, id) });
  if (!post) back(fd, "/social", { error: "Post not found" });
  if (post!.status === "publishing") back(fd, "/social", { error: "This post is being published right now. Wait until it is finished." });

  if (action === "reject") {
    if (post!.status === "scheduled") await requirePermission("publish_content");
    const done = await rejectPost(id);
    back(fd, "/social", done ? { ok: "Post rejected. It will not go out." } : { error: "This post can no longer be rejected." });
  }
  if (action === "delete") {
    const { deleteMedia, mediaIdOf } = await import("@/lib/media");
    await deleteMedia(mediaIdOf(post!.results));
    await (await import("@/lib/ai-learning")).recordSocialFeedback(post!, "delete");
    await db.delete(socialPosts).where(eq(socialPosts.id, id));
    back(fd, "/social", { ok: "Post deleted" });
  }
  if (action === "publish") {
    if (post!.status === "published") back(fd, "/social", { error: "This post is already published." });
    if (str(fd, "version") && str(fd, "version") !== postVersion(post!)) back(fd, "/social", { error: "This post was changed after you opened it. Look at the new version first." });
    const { postIssuesFor } = await import("@/lib/social-guard");
    const { blockerText } = await import("@/lib/social-check");
    const bad = blockerText(await postIssuesFor(post!));
    if (bad) back(fd, "/social", { error: `Cannot ${action}: ${bad}` });
  }
  if (action === "approve") {
    const when = str(fd, "scheduledAt"), at = when ? fromIndiaInput(when) : null;
    if (when && !at) back(fd, "/social", { error: "That date or time is not valid." });
    let message: { ok?: string; error?: string };
    try {
      const { post: row, before } = await approvePost(id, { when: at, version: str(fd, "version") });
      await (await import("@/lib/ai-learning")).recordSocialFeedback(before, "approve");
      message = { ok: `Approved. It goes out on ${indiaWords(row.scheduledAt!)}.` };
    } catch (e) { if (!(e instanceof ApproveProblem)) throw e; message = { error: e.message }; }
    back(fd, "/social", message);
  }
  if (action === "unschedule") {
    const [row] = await db.update(socialPosts).set({ status: "draft" }).where(and(eq(socialPosts.id, id), eq(socialPosts.status, "scheduled"))).returning({ id: socialPosts.id });
    back(fd, "/social", row ? { ok: "Moved back to drafts" } : { error: "This post is no longer waiting for its time." });
  }
  if (action === "publish") {
    back(fd, "/social", published(await publishPost(post!)));
  }
  back(fd, "/social", { error: "Unknown action" });
}

export async function aiGeneratePosts(fd: FormData) {
  const user=await requirePermission("edit_content");
  const clientId = str(fd, "clientId");
  const platforms = fd.getAll("platforms").map(String).filter((p): p is Platform => (PLATFORMS as readonly string[]).includes(p));
  if (!clientId) back(fd, "/social", { error: "Pick a client" });
  if (!platforms.length) back(fd, "/social", { error: "Pick at least one platform" });
  let msg: { ok?: string; error?: string };
  try {
    const posts = await generateSocialPosts(clientId!, {
      topic: str(fd, "topic") ?? undefined,
      url: str(fd, "url") ?? undefined,
      count: Number(str(fd, "count") ?? 3),
      platforms,
      allowScheduling:hasPermission(user.role,"publish_content"),
    });
    const scheduled = posts.filter((p) => p.status === "scheduled").length;
    msg = { ok: scheduled ? `${posts.length} posts created and auto-scheduled` : `${posts.length} draft posts created — review and approve below` };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, "/social", msg);
}

// ─── content ────────────────────────────────────────────
export async function generateIdeas(fd: FormData) {
  await requirePermission("edit_content");
  const clientId = str(fd, "clientId");
  if (!clientId) back(fd, "/seo/opportunities", { error: "Pick a client" });
  let msg: { ok?: string; error?: string };
  try {
    const n = await generateContentIdeas(clientId!);
    msg = n ? { ok: `${n} new content tasks created` } : { ok: "No new opportunities found (sync Search Console data first)" };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, "/seo/opportunities", msg);
}

export async function createAdCopy(fd: FormData) {
  await requirePermission("edit_content");
  const clientId = str(fd, "clientId");
  const offer = str(fd, "offer");
  if (!clientId || !offer) back(fd, "/ads/ad-copy", { error: "Pick a client and describe the offer" });
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId!) });
  let msg: { ok?: string; error?: string };
  try {
    await generateAdCopy(c!, { offer: offer!, platform: str(fd, "platform") === "google" ? "google" : "meta", audience: str(fd, "audience") ?? undefined });
    msg = { ok: "Ad copy generated" };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, "/ads/ad-copy", msg);
}

export async function setIdeaStatus(fd: FormData) {
  await requirePermission("edit_content");
  const status = str(fd, "status");
  if (!status || !["new", "approved", "done", "dismissed"].includes(status)) back(fd, "/seo/opportunities", { error: "Bad status" });
  await db.update(contentIdeas).set({ status: status! }).where(eq(contentIdeas.id, str(fd, "id")!));
  back(fd, "/seo/opportunities", { ok: `Marked ${status}` });
}

export async function ideaToPost(fd: FormData) {
  await requirePermission("edit_content");
  const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, str(fd, "id")!) });
  if (!idea) back(fd, "/seo/opportunities", { error: "Not found" });
  await db.insert(socialPosts).values({
    clientId: idea!.clientId,
    platforms: ["facebook"],
    content: `${idea!.title}\n\n${idea!.brief ?? ""}`.trim(),
    source: "ai",
  });
  back(fd, "/social", { ok: "Draft post created from idea — edit it before approving" });
}

// ─── alerts ─────────────────────────────────────────────
/** "Resolve all" or "Put all away" on the open list: for this client, or for every client. Each keeps who closed it. Critical alerts are never put away. */
export async function resolveAlert(fd: FormData) {
  const user = await requirePermission("edit_content"), clientId = str(fd, "clientId"), away = str(fd, "how") === "away";
  const open = await db.select().from(alerts).where(and(clientId ? eq(alerts.clientId, clientId) : undefined, eq(alerts.resolved, false)));
  const n = await (await import("@/lib/alert-store")).closeAlerts(open, away ? "away" : "fixed", user.name, null);
  back(fd, "/dashboard?tab=alerts", { ok: away ? `${n} alert${n === 1 ? "" : "s"} put away. Each opens again only if it gets worse.` : `${n} alert${n === 1 ? "" : "s"} resolved. Any that are still there open again after the next daily check.` });
}

/** Opens a closed alert again. */
export async function reopenAlertNow(fd: FormData) {
  const user = await requirePermission("edit_content"), a = await db.query.alerts.findFirst({ where: eq(alerts.id, str(fd, "id") ?? "00000000-0000-0000-0000-000000000000") });
  if (!a || !(await (await import("@/lib/alert-store")).reopenAlert(a, user.name))) back(fd, "/dashboard?tab=alerts", { error: "This alert is already open." });
  back(fd, "/dashboard?tab=alerts", { ok: "Opened again" });
}

/** Saves the team's note on an alert (reports use it instead of guessing). how = fixed ("Resolved") or ours ("This was us") closes it too. */
export async function noteAlert(fd: FormData) {
  const user = await requirePermission("edit_content");
  const id = str(fd, "id");
  if (!id) back(fd, "/dashboard?tab=alerts", { error: "Not found" });
  const note = cleanAlertNote(fd.get("note"));
  const how = ({ fixed: "fixed", ours: "ours", away: "away" } as const)[str(fd, "how") ?? ""];
  const prior = await db.query.alerts.findFirst({ where: eq(alerts.id, id!) });
  if (!prior) back(fd, "/dashboard?tab=alerts", { error: "Not found" });
  // Closing without typing a note keeps the one that is there.
  if (!how) await db.update(alerts).set({ note }).where(eq(alerts.id, id!));
  else if (!(await (await import("@/lib/alert-store")).closeAlerts([prior!], how, user.name, note))) back(fd, "/dashboard?tab=alerts", { error: how === "away" && prior!.severity === "critical" ? "A critical alert can't be put away." : "Someone else closed this alert already." });
  if (note && prior?.aiExplanation && !prior.note) {
    const { readExplanation } = await import("@/lib/alert-explain-rules");
    const e = readExplanation(prior.aiExplanation);
    if (e) await (await import("@/lib/ai-learning")).recordFeedback({ clientId: prior.clientId, feature: "alert_explainer", outcome: "edited", aiText: `${prior.message} → AI guessed: ${e.why}`, finalText: `Real reason: ${note}` });
  }
  back(fd, "/dashboard?tab=alerts", { ok: how === "ours" && ["posts_unpublished", "broken_pages"].includes(prior!.type) ? "Closed. The Hub remembers these pages as removed on purpose. The list is under Site problems." : how === "ours" ? "Closed as “This was us”. The same thing won't raise this alert again." : how === "away" ? "Put away. It opens again only if it gets worse." : how ? "Resolved" : note ? "Note saved" : "Note cleared" });
}

/** Asks AI for a likely reason and next step on one alert. A suggestion for the team; reports still use only the team's reason. */
export async function explainAlertNow(fd: FormData) {
  await requirePermission("edit_content");
  const id = str(fd, "id");
  const a = id ? await db.query.alerts.findFirst({ where: eq(alerts.id, id) }) : undefined;
  const c = a ? await db.query.clients.findFirst({ where: eq(clients.id, a.clientId) }) : undefined;
  if (!a || !c) back(fd, "/dashboard?tab=alerts", { error: "Alert not found" });
  const { aiFeatureState } = await import("@/lib/ai-features");
  const state = await aiFeatureState("alert_explainer");
  if (state !== "on") back(fd, "/dashboard?tab=alerts", { error: state === "no_ai" ? "Add an AI provider in Settings → AI first." : "The alert explainer is off in Settings → AI." });
  try { await (await import("@/lib/alert-explain")).explainAlert(a!, c!); }
  catch (e) { back(fd, "/dashboard?tab=alerts", { error: e instanceof Error && e.message === "AI is not configured. Add your API key in Settings." ? e.message : "AI could not explain this alert right now. Try again later." }); }
  back(fd, "/dashboard?tab=alerts", { ok: "Alert explained" });
}

/** Clears one set of AI lessons for a client (they relearn from new decisions). */
export async function clearAiLessons(fd: FormData) {
  await requirePermission("edit_content");
  const clientId = str(fd, "clientId"), feature = str(fd, "feature");
  const { LEARN_FEATURES } = await import("@/lib/ai-learning-rules");
  if (!clientId || !/^[0-9a-f-]{36}$/i.test(clientId) || !feature || !Object.hasOwn(LEARN_FEATURES, feature)) back(fd, "/clients", { error: "Not found" });
  await (await import("@/lib/ai-learning")).clearLessons(clientId!, feature as keyof typeof LEARN_FEATURES);
  back(fd, `/clients/${clientId}`, { ok: "Lessons cleared" });
}

// ─── automation ─────────────────────────────────────────
export async function runJobNow(fd: FormData) {
  await requirePermission("run_automation");
  const name = str(fd, "job") as JobName;
  if (!(name in JOBS)) back(fd, "/settings/automation", { error: "Unknown job" });
  const r = await runJob(name);
  back(fd, "/settings/automation", r.status === "error" ? { error: r.message } : { ok: r.message });
}

// ─── settings ───────────────────────────────────────────
export async function saveAiSettings(fd: FormData) {
  await requirePermission("manage_settings");
  let error: string | null = null;
  try {
    const previous = await getAiConfig();
    const baseUrl = (str(fd, "aiBaseUrl") ?? "").replace(/\/+$/, "");
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) throw new Error("Use an HTTPS API base URL, or HTTP for a local provider.");
    if (url.username || url.password || url.search || url.hash) throw new Error("Enter the API base URL without credentials, query parameters or fragments.");
    const config = {
      enabled: fd.get("aiEnabled") === "on",
      apiKey: str(fd, "aiApiKey") ?? previous.apiKey,
      baseUrl,
      model: str(fd, "aiModel") ?? "",
    };
    if (!config.model) throw new Error("Enter a model name.");
    if (config.enabled && !config.apiKey) throw new Error("Enter your AI API key.");
    await saveAiConfig(config);
  } catch (e) { error = e instanceof Error ? e.message : "Could not save AI settings"; }
  back(fd, "/settings", error ? { error } : { ok: "AI settings saved" });
}

export async function saveEmailSettings(fd: FormData) {
  await requirePermission("manage_settings");
  let error: string | null = null;
  try {
    const previous = await getEmailConfig();
    const config = {
      enabled: fd.get("emailEnabled") === "on",
      host: str(fd, "smtpHost") ?? "",
      port: Number(str(fd, "smtpPort") ?? 587),
      user: str(fd, "smtpUser") ?? "",
      password: String(fd.get("smtpPassword") ?? "") || previous.password,
      from: str(fd, "smtpFrom") ?? "",
    };
    if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error("Enter an SMTP port between 1 and 65535.");
    if ([config.host, config.user, config.from].some(v => /[\r\n]/.test(v))) throw new Error("Email fields must not contain line breaks.");
    if (config.host && !/^[a-zA-Z0-9.:-]+$/.test(config.host)) throw new Error("Enter an SMTP hostname, without https:// or a path.");
    const address = /<([^<>]+)>$/.exec(config.from)?.[1] ?? config.from;
    if (config.from && !z.email().safeParse(address).success) throw new Error("Enter a valid From email, optionally as Agency Name <email@example.com>.");
    if (config.enabled && (!config.host || !config.user || !config.password || !config.from)) throw new Error("Fill in the SMTP host, username, password and From address.");
    await saveEmailConfig(config);
  } catch (e) { error = e instanceof Error ? e.message : "Could not save email settings"; }
  back(fd, "/settings", error ? { error } : { ok: "Email settings saved. You can test the connection below." });
}

export async function testAiConnection(fd: FormData) {
  await requirePermission("manage_settings");
  let msg: { ok?: string; error?: string };
  try {
    const reply = await aiComplete("Reply with OK only.", "Connection test", { maxTokens: 16 });
    msg = reply ? { ok: "AI connection is working" } : { error: "AI returned an empty response. Check your model." };
  } catch { msg = { error: "AI test failed. Check the API key, base URL, model and provider balance." }; }
  back(fd, "/settings", msg);
}

export async function testEmailConnection(fd: FormData) {
  await requirePermission("manage_settings");
  let msg: { ok?: string; error?: string };
  try {
    await verifyEmailConnection();
    msg = { ok: "SMTP connection and login are working. No email was sent." };
  } catch { msg = { error: "SMTP test failed. Check the host, port, username and password or app password." }; }
  back(fd, "/settings", msg);
}

export async function saveGoogleCredentials(fd: FormData) {
  await requirePermission("manage_settings");
  let error: string | null = null;
  try {
    const previous = await getGoogleConfig();
    const config = {
      clientId: str(fd, "googleClientId") ?? "",
      clientSecret: str(fd, "googleClientSecret") ?? previous.clientSecret,
      developerToken: previous.developerToken, // Legacy saved value; current Ads API ignores developer tokens.
      loginCustomerId: (str(fd, "googleLoginCustomerId") ?? "").replace(/[\s-]/g, ""),
      accountEmail: (str(fd, "googleAccountEmail") ?? "").toLowerCase(),
    };
    if (!config.clientId.endsWith(".apps.googleusercontent.com")) throw new Error("Enter a valid Google Web application OAuth client ID.");
    if (!config.clientSecret) throw new Error("Enter the OAuth client secret.");
    if (config.clientId !== previous.clientId && !str(fd, "googleClientSecret")) throw new Error("Enter the matching secret when changing the OAuth client ID.");
    if (!z.email().safeParse(config.accountEmail).success) throw new Error("Enter a valid agency Google email.");
    if (config.loginCustomerId && !/^\d{10}$/.test(config.loginCustomerId)) throw new Error("Google Ads manager ID must contain 10 digits.");
    await saveGoogleConfig(config);
    if (config.clientId !== previous.clientId || config.accountEmail !== previous.accountEmail) {
      await saveIntegration("google", { accessToken: null, refreshToken: null, expiresAt: null, accountLabel: null });
    }
  } catch (e) {
    console.error("Could not save Google configuration", e instanceof Error ? e.name : "Error");
    error = e instanceof Error ? e.message : "Could not save Google credentials";
  }
  back(fd, "/settings", error ? { error } : { ok: "Google credentials saved. Connect your agency Google account below." });
}

export async function saveMetaToken(fd: FormData) {
  await requirePermission("manage_settings");
  const token = str(fd, "token");
  if (!token) back(fd, "/settings", { error: "Paste a token" });
  await saveIntegration("meta", { accessToken: token });
  let msg: { ok?: string; error?: string };
  try {
    const me = await metaMe();
    await saveIntegration("meta", { accessToken: token, accountLabel: me.name });
    const { checkMetaPermissions, missingPermissions } = await import("@/lib/meta-permissions");
    const missing = missingPermissions(await checkMetaPermissions());
    msg = missing.length ? { error: `Meta connected as ${me.name}, but the token is missing ${missing.map((m) => m.perm).join(", ")}. See Permissions below for what that affects.` } : { ok: `Meta connected as ${me.name}. All permissions granted.` };
  } catch (e) {
    msg = { error: `Token saved but test failed: ${errMsg(e)}` };
  }
  back(fd, "/settings", msg);
}

/** The Facebook login for creator search and messages. Checked first: a bad one never replaces a working one. */
export async function saveCreatorLoginToken(fd: FormData) {
  await requirePermission("manage_settings");
  const token = str(fd, "token");
  if (!token) back(fd, "/settings", { error: "Paste a token" });
  let msg: { ok?: string; error?: string };
  try {
    const r = await saveCreatorLogin(token);
    msg = r.missing.length ? { error: `Creator login saved, but it is missing ${r.missing.join(", ")}.` } : { ok: `Creator login saved${r.name ? ` as ${r.name}` : ""}.` };
  } catch (e) { msg = { error: e instanceof CreatorLoginError ? e.message : "The login could not be saved. Try again." }; }
  back(fd, "/settings", msg);
}

export async function disconnect(fd: FormData) {
  await requirePermission("manage_settings");
  const asked = str(fd, "provider");
  if (asked === "meta_creators") { await removeCreatorLogin(); back(fd, "/settings", { ok: "Creator login removed" }); }
  const provider = asked === "google" ? "google" : "meta";
  await saveIntegration(provider, { accessToken: null, refreshToken: null, expiresAt: null, accountLabel: null });
  back(fd, "/settings", { ok: `${provider === "google" ? "Google" : "Meta"} disconnected` });
}

export async function saveAgencySettings(fd: FormData) {
  await requirePermission("manage_settings");
  await setSetting(SETTING_KEYS.agencyName, str(fd, "agencyName") ?? "");
  await setSetting(SETTING_KEYS.alertEmail, str(fd, "alertEmail") ?? "");
  await setSetting(SETTING_KEYS.reportFooter, str(fd, "reportFooter") ?? "");
  back(fd, "/settings", { ok: "Settings saved" });
}

export async function sendTestEmail(fd: FormData) {
  const user = await requirePermission("manage_settings");
  const to = str(fd, "to") ?? user.email;
  let msg: { ok?: string; error?: string };
  try {
    await sendEmail({ to, subject: "Marketing Hub test email", html: "<p>Email delivery is working ✅</p>" });
    msg = { ok: `Test email sent to ${to}` };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, "/settings", msg);
}

// ─── website / store connections (per client) ───────────
export async function saveSiteConnection(fd: FormData) {
  const user = await requirePermission("manage_clients");
  const clientId = str(fd, "clientId")!;
  const provider = str(fd, "provider") === "shopify" ? "shopify" : "wordpress";
  const here = `/clients/${clientId}/edit#site-connections`;
  let msg: { ok?: string; error?: string };
  try {
    const data = await saveConnection({
      clientId,
      provider,
      siteUrl: str(fd, "siteUrl") ?? "",
      username: str(fd, "username"),
      secret: str(fd, "secret"),
      syncOrders: fd.get("syncOrders") === "on",
      setBy: user.name || user.email.split("@")[0],
    });
    const label = provider === "shopify" ? "Shopify" : "WordPress";
    const extra = provider === "wordpress" ? (data.woocommerce ? " · WooCommerce found" : " · WooCommerce not detected") : "";
    msg = { ok: `${label} connected: ${String(data.name ?? "")}${extra}. Click “Sync now” on the client to pull orders.` };
  } catch (e) {
    msg = { error: `Connection failed — nothing saved. ${errMsg(e)}` };
  }
  back(fd, here, msg);
}

export async function removeSiteConnection(fd: FormData) {
  await requirePermission("manage_clients");
  const clientId = str(fd, "clientId")!;
  await removeConnection(clientId, str(fd, "provider") === "shopify" ? "shopify" : "wordpress");
  back(fd, `/clients/${clientId}/edit#site-connections`, { ok: "Connection removed" });
}

/** Re-reads the Shopify token's Admin API scopes. */
export async function checkShopifyScopes(fd: FormData) {
  await requirePermission("manage_clients");
  const clientId = str(fd, "clientId")!;
  const conn = await getConnection(clientId, "shopify");
  if (!conn) back(fd, `/clients/${clientId}/edit#site-connections`, { error: "Connect Shopify first." });
  let msg: { ok?: string; error?: string };
  try { const s = await refreshShopifyScopes(conn!); msg = { ok: `Permissions checked: ${s.length} scopes granted.` }; }
  catch (e) { msg = { error: `Shopify didn't return the permissions: ${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}` }; }
  back(fd, `/clients/${clientId}/edit#site-connections`, msg);
}

/** Send a content idea to the client's website as a DRAFT (never published live from here). */
export async function sendIdeaToSite(fd: FormData) {
  await requirePermission("edit_content");
  const provider = str(fd, "site") === "shopify" ? "shopify" : "wordpress";
  const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, str(fd, "id")!) });
  if (!idea) back(fd, "/seo/opportunities", { error: "Idea not found" });
  let msg: { ok?: string; error?: string };
  try {
    const fullArticle=String(fd.get("article")??idea!.data.article??"");
    const body=fullArticle||idea!.brief||"";
    const title=String(fd.get("title")??idea!.title).slice(0,180);
    const keywords = idea!.keywords.length ? `\n\nTarget keywords: ${idea!.keywords.join(", ")}` : "";
    const res = await sendArticle(idea!.clientId, provider, {
      title,
      html: articleToHtml(fullArticle?body:`${body}${keywords}`),
      summary: body.slice(0,280),
      tags: idea!.keywords,
      publish: false,
    });
    await db
      .update(contentIdeas)
      .set({ title, status: "approved", data: { ...(idea!.data ?? {}), ...(fd.get("article")?{article:String(fd.get("article"))}:{}), sentTo: { provider, ...res, at: new Date().toISOString() } } })
      .where(eq(contentIdeas.id, idea!.id));
    msg = { ok: `Draft created in ${provider === "shopify" ? "Shopify" : "WordPress"} — review and publish it there. ${res.seo}` };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, "/seo/opportunities", msg);
}
