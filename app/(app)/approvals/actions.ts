"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, contentIdeas } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getConnections, sendArticle } from "@/lib/site-connections";
import { articleToHtml } from "@/lib/article-html";
import { saveAutopilot, getAutopilot } from "@/lib/seo-autopilot";
import { submitSitemapToGoogle, submitUrlsToBing } from "@/lib/tech-fix";
import { seoIssues } from "@/lib/db";
import { inArray } from "drizzle-orm";
import { sitemapList } from "@/lib/sitemap";
import { approvalKind } from "@/lib/seo-autopilot-policy";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
function done(msg: { ok?: string; error?: string }): never {
  const q = new URLSearchParams();
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error.slice(0, 300));
  revalidatePath("/", "layout");
  redirect(`/approvals?${q}`);
}
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Approve an automation draft. Refreshes become a website DRAFT; nothing is ever published live from here. */
export async function approveDraft(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try {
    const id = z.uuid().parse(field(fd, "id"));
    const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, id) });
    if (!idea || idea.status !== "new") throw new Error("This draft is no longer waiting for approval.");
    const kind = approvalKind(idea);
    let sentTo: Record<string, unknown> | undefined;
    if (kind === "refresh" || kind === "article") {
      const article = String(idea.data.article ?? "").trim();
      if (!article) throw new Error("This draft has no article text.");
      const conns = await getConnections(idea.clientId);
      const conn = conns.find((c) => c.provider === "wordpress") ?? conns[0];
      if (!conn) throw new Error("Connect this client's website first (Clients > Edit > Site connections), then approve again.");
      const provider = conn.provider === "shopify" ? "shopify" : "wordpress";
      const res = await sendArticle(idea.clientId, provider, { title: idea.title.slice(0, 180), html: articleToHtml(article), summary: article.slice(0, 280), tags: idea.keywords, publish: false });
      sentTo = { provider, ...res, at: new Date().toISOString() };
    }
    let consoleNote = "";
    if (kind === "technical") {
      const c = await db.query.clients.findFirst({ where: eq(clients.id, idea.clientId) });
      if (c) {
        const out: string[] = [];
        try { await submitSitemapToGoogle(c); out.push("sitemap sent to Google"); } catch { /* optional */ }
        try {
          const rows = await db.select().from(seoIssues).where(and(eq(seoIssues.clientId, c.id), inArray(seoIssues.status, ["fixed", "awaiting_approval"])));
          const urls = [...new Set([...rows.map((r) => r.url), ...(sitemapList(c.sitemapUrl).length ? sitemapList(c.sitemapUrl) : c.website ? [new URL(c.website).origin + "/sitemap.xml"] : [])].filter((u) => u.startsWith("https://")))];
          if (urls.length) { await submitUrlsToBing(c, urls); out.push(`${urls.length} URLs sent to Bing`); }
        } catch { /* optional */ }
        consoleNote = out.join(", ");
      }
    }
    await db.update(contentIdeas).set({ status: "approved", data: { ...idea.data, approvedAt: new Date().toISOString(), ...(sentTo ? { sentTo } : {}) } }).where(and(eq(contentIdeas.id, id), eq(contentIdeas.status, "new")));
    msg = { ok: kind === "technical" ? `Approved${consoleNote ? `: ${consoleNote}` : ""}. Open Technical to work through the open issues.` : sentTo ? "Approved. A draft was created on the website. Review and publish it there." : kind === "ctr" ? "Approved. Open the CTR Rewriter to apply the wording you want." : "Approved. Copy it into Google Business Profile to publish." };
  } catch (e) { msg = { error: text(e) }; }
  done(msg);
}

export async function rejectDraft(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try {
    const id = z.uuid().parse(field(fd, "id"));
    await db.update(contentIdeas).set({ status: "dismissed" }).where(and(eq(contentIdeas.id, id), eq(contentIdeas.status, "new")));
    msg = { ok: "Draft dismissed." };
  } catch (e) { msg = { error: text(e) }; }
  done(msg);
}

export async function saveAutopilotSettings(fd: FormData) {
  await requirePermission("run_automation");
  let msg: { ok?: string; error?: string };
  try {
    const clientId = z.uuid().parse(field(fd, "clientId"));
    const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
    if (!c) throw new Error("Client not found.");
    const prev = await getAutopilot(clientId);
    const next = { refresh: fd.get("refresh") === "on", gmb: fd.get("gmb") === "on", technical: fd.get("technical") === "on" };
    await saveAutopilot(clientId, { ...prev, ...next });
    msg = { ok: `Autopilot saved for ${c.name}. Drafts will wait here for your approval.` };
  } catch (e) { msg = { error: text(e) }; }
  done(msg);
}
