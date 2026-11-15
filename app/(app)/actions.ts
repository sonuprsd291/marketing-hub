"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireUser, destroySession } from "@/lib/auth";
import { db, clients, reports, socialPosts, contentIdeas, alerts, type Thresholds } from "@/lib/db";
import { saveIntegration, setSetting, SETTING_KEYS } from "@/lib/settings";
import { runJob, JOBS, type JobName } from "@/lib/jobs";
import { syncClient } from "@/lib/jobs/sync";
import { runAlerts } from "@/lib/jobs/alerts";
import { generateReport, sendReport } from "@/lib/jobs/reports";
import { generateContentIdeas, generateAdCopy } from "@/lib/jobs/content";
import { generateSocialPosts, publishPost, PLATFORMS, type Platform } from "@/lib/jobs/social";
import { metaMe } from "@/lib/integrations/meta";
import { CLIENT_COOKIE } from "@/lib/queries";
import { sendEmail } from "@/lib/email";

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
  redirect(url.pathname + url.search);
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
  await destroySession();
  redirect("/login");
}

// ─── clients ────────────────────────────────────────────
export async function saveClient(fd: FormData) {
  await requireUser();
  const id = str(fd, "id");
  const name = str(fd, "name");
  if (!name) back(fd, id ? `/clients/${id}/edit` : "/clients/new", { error: "Client name is required" });

  const thresholds: Thresholds = {
    cplMax: numOrUndef(fd, "cplMax"),
    ctrMin: numOrUndef(fd, "ctrMin"),
    zeroLeadSpend: numOrUndef(fd, "zeroLeadSpend"),
    dailySpendMax: numOrUndef(fd, "dailySpendMax"),
  };
  const values = {
    name: name!,
    website: str(fd, "website"),
    industry: str(fd, "industry"),
    contactName: str(fd, "contactName"),
    reportEmails: str(fd, "reportEmails"),
    currency: (str(fd, "currency") ?? "INR").toUpperCase(),
    brandVoice: str(fd, "brandVoice"),
    goals: str(fd, "goals"),
    gscSiteUrl: str(fd, "gscSiteUrl"),
    ga4PropertyId: str(fd, "ga4PropertyId")?.replace(/^properties\//, "") ?? null,
    metaAdAccountId: str(fd, "metaAdAccountId")?.replace(/^act_/, "") ?? null,
    googleAdsCustomerId: str(fd, "googleAdsCustomerId")?.replace(/-/g, "") ?? null,
    facebookPageId: str(fd, "facebookPageId"),
    instagramAccountId: str(fd, "instagramAccountId"),
    active: fd.get("active") === "on",
    autoSendReports: fd.get("autoSendReports") === "on",
    autoPublishSocial: fd.get("autoPublishSocial") === "on",
    thresholds,
    updatedAt: new Date(),
  };

  let clientId = id;
  if (id) {
    await db.update(clients).set(values).where(eq(clients.id, id));
  } else {
    const [row] = await db.insert(clients).values(values).returning({ id: clients.id });
    clientId = row.id;
  }
  back(null, `/clients/${clientId}`, { ok: id ? "Client updated" : "Client created — click “Sync now” to pull data" });
}

export async function deleteClient(fd: FormData) {
  await requireUser();
  const id = str(fd, "id")!;
  await db.delete(clients).where(eq(clients.id, id));
  back(null, "/clients", { ok: "Client deleted" });
}

export async function syncClientNow(fd: FormData) {
  await requireUser();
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
  await requireUser();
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
  await requireUser();
  const id = str(fd, "id")!;
  await db.update(reports).set({ summary: String(fd.get("summary") ?? "") }).where(eq(reports.id, id));
  back(fd, `/reports/${id}`, { ok: "Summary saved" });
}

export async function sendReportNow(fd: FormData) {
  await requireUser();
  const id = str(fd, "id")!;
  let msg: { ok?: string; error?: string };
  try {
    await sendReport(id);
    msg = { ok: "Report emailed to the client" };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, `/reports/${id}`, msg);
}

export async function deleteReport(fd: FormData) {
  await requireUser();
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
  await requireUser();
  const intent = str(fd, "intent") ?? "draft"; // draft | schedule | publish
  const scheduled = str(fd, "scheduledAt");
  const parsed = postSchema.safeParse({
    clientId: str(fd, "clientId"),
    content: str(fd, "content"),
    platforms: fd.getAll("platforms").map(String),
    imageUrl: str(fd, "imageUrl"),
    link: str(fd, "link"),
    scheduledAt: scheduled ? new Date(scheduled) : null,
  });
  if (!parsed.success) back(fd, "/social", { error: parsed.error.issues[0].message });
  const v = parsed.data!;
  if (intent === "schedule" && !v.scheduledAt) back(fd, "/social", { error: "Pick a date/time to schedule" });
  if (v.platforms.includes("instagram") && !v.imageUrl) back(fd, "/social", { error: "Instagram posts need an image URL" });

  const id = str(fd, "id");
  const values = { ...v, status: intent === "schedule" ? ("scheduled" as const) : ("draft" as const) };
  const [post] = id
    ? await db.update(socialPosts).set(values).where(eq(socialPosts.id, id)).returning()
    : await db.insert(socialPosts).values(values).returning();

  if (intent === "publish") {
    const r = await publishPost(post);
    back(fd, "/social", r.status === "published" ? { ok: "Published" } : { error: `Publish failed: ${r.error}` });
  }
  back(fd, "/social", { ok: intent === "schedule" ? "Post scheduled" : "Draft saved" });
}

export async function postAction(fd: FormData) {
  await requireUser();
  const id = str(fd, "id")!;
  const action = str(fd, "action");
  const post = await db.query.socialPosts.findFirst({ where: eq(socialPosts.id, id) });
  if (!post) back(fd, "/social", { error: "Post not found" });

  if (action === "delete") {
    await db.delete(socialPosts).where(eq(socialPosts.id, id));
    back(fd, "/social", { ok: "Post deleted" });
  }
  if (action === "approve") {
    const when = str(fd, "scheduledAt");
    const scheduledAt = when ? new Date(when) : post!.scheduledAt ?? new Date();
    await db.update(socialPosts).set({ status: "scheduled", scheduledAt, error: null }).where(eq(socialPosts.id, id));
    back(fd, "/social", { ok: "Approved and scheduled" });
  }
  if (action === "unschedule") {
    await db.update(socialPosts).set({ status: "draft" }).where(eq(socialPosts.id, id));
    back(fd, "/social", { ok: "Moved back to drafts" });
  }
  if (action === "publish") {
    const r = await publishPost(post!);
    back(fd, "/social", r.status === "published" ? { ok: "Published" } : { error: `Publish failed: ${r.error}` });
  }
  back(fd, "/social", { error: "Unknown action" });
}

export async function aiGeneratePosts(fd: FormData) {
  await requireUser();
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
  await requireUser();
  const clientId = str(fd, "clientId");
  if (!clientId) back(fd, "/content", { error: "Pick a client" });
  let msg: { ok?: string; error?: string };
  try {
    const n = await generateContentIdeas(clientId!);
    msg = n ? { ok: `${n} new content tasks created` } : { ok: "No new opportunities found (sync Search Console data first)" };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, "/content", msg);
}

export async function createAdCopy(fd: FormData) {
  await requireUser();
  const clientId = str(fd, "clientId");
  const offer = str(fd, "offer");
  if (!clientId || !offer) back(fd, "/content", { error: "Pick a client and describe the offer" });
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId!) });
  let msg: { ok?: string; error?: string };
  try {
    await generateAdCopy(c!, { offer: offer!, platform: str(fd, "platform") === "google" ? "google" : "meta", audience: str(fd, "audience") ?? undefined });
    msg = { ok: "Ad copy generated" };
  } catch (e) {
    msg = { error: errMsg(e) };
  }
  back(fd, "/content", msg);
}

export async function setIdeaStatus(fd: FormData) {
  await requireUser();
  const status = str(fd, "status");
  if (!status || !["new", "approved", "done", "dismissed"].includes(status)) back(fd, "/content", { error: "Bad status" });
  await db.update(contentIdeas).set({ status: status! }).where(eq(contentIdeas.id, str(fd, "id")!));
  back(fd, "/content", { ok: `Marked ${status}` });
}

export async function ideaToPost(fd: FormData) {
  await requireUser();
  const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, str(fd, "id")!) });
  if (!idea) back(fd, "/content", { error: "Not found" });
  await db.insert(socialPosts).values({
    clientId: idea!.clientId,
    platforms: ["facebook"],
    content: `${idea!.title}\n\n${idea!.brief ?? ""}`.trim(),
    source: "ai",
  });
  back(fd, "/social", { ok: "Draft post created from idea — edit it before approving" });
}

// ─── alerts ─────────────────────────────────────────────
export async function resolveAlert(fd: FormData) {
  await requireUser();
  const id = str(fd, "id");
  const clientId = str(fd, "clientId");
  if (id) await db.update(alerts).set({ resolved: true }).where(eq(alerts.id, id));
  else if (clientId) await db.update(alerts).set({ resolved: true }).where(and(eq(alerts.clientId, clientId), eq(alerts.resolved, false)));
  else await db.update(alerts).set({ resolved: true }).where(eq(alerts.resolved, false));
  back(fd, "/alerts", { ok: "Resolved" });
}

// ─── automation ─────────────────────────────────────────
export async function runJobNow(fd: FormData) {
  await requireUser();
  const name = str(fd, "job") as JobName;
  if (!(name in JOBS)) back(fd, "/automation", { error: "Unknown job" });
  const r = await runJob(name);
  back(fd, "/automation", r.status === "error" ? { error: r.message } : { ok: r.message });
}

// ─── settings ───────────────────────────────────────────
export async function saveMetaToken(fd: FormData) {
  await requireUser();
  const token = str(fd, "token");
  if (!token) back(fd, "/settings", { error: "Paste a token" });
  await saveIntegration("meta", { accessToken: token });
  let msg: { ok?: string; error?: string };
  try {
    const me = await metaMe();
    await saveIntegration("meta", { accessToken: token, accountLabel: me.name });
    msg = { ok: `Meta connected as ${me.name}` };
  } catch (e) {
    msg = { error: `Token saved but test failed: ${errMsg(e)}` };
  }
  back(fd, "/settings", msg);
}

export async function disconnect(fd: FormData) {
  await requireUser();
  const provider = str(fd, "provider") === "google" ? "google" : "meta";
  await saveIntegration(provider, { accessToken: null, refreshToken: null, expiresAt: null, accountLabel: null });
  back(fd, "/settings", { ok: `${provider === "google" ? "Google" : "Meta"} disconnected` });
}

export async function saveAgencySettings(fd: FormData) {
  await requireUser();
  await setSetting(SETTING_KEYS.agencyName, str(fd, "agencyName") ?? "");
  await setSetting(SETTING_KEYS.alertEmail, str(fd, "alertEmail") ?? "");
  await setSetting(SETTING_KEYS.reportFooter, str(fd, "reportFooter") ?? "");
  back(fd, "/settings", { ok: "Settings saved" });
}

export async function sendTestEmail(fd: FormData) {
  const user = await requireUser();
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
