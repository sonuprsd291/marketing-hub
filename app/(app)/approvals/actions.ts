"use server";
import { articleProblems, ideaProblems } from "@/lib/advice";
import { recordFeedback } from "@/lib/ai-learning";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, contentIdeas } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getConnections, sendArticle, sendPageDraft } from "@/lib/site-connections";
import { assertPageReady, localPageText } from "@/lib/local-pages";
import { articleToHtml } from "@/lib/article-html";
import { saveAutopilot, getAutopilot } from "@/lib/seo-autopilot";
import { submitSitemapToGoogle, submitUrlsToBing } from "@/lib/tech-fix";
import { seoIssues } from "@/lib/db";
import { inArray } from "drizzle-orm";
import { sitemapList } from "@/lib/sitemap";
import { approvalKind } from "@/lib/seo-autopilot-policy";
import { proposeRefresh } from "@/lib/onpage/proposals";
import { proposeChange } from "@/lib/onpage/changes";
import { editorialEntries } from "@/lib/db";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
let backTo = "/inbox?tab=website";
function done(msg: { ok?: string; error?: string }): never {
  const u = new URL(backTo, "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error.slice(0, 300));
  revalidatePath("/", "layout");
  redirect(`${u.pathname}${u.search}`);
}
const setBack = (fd: FormData) => { const b = field(fd, "back"); backTo = b.startsWith("/") && !b.startsWith("//") ? b : "/inbox?tab=website"; };
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Approve an automation draft. Refreshes become a website DRAFT; nothing is ever published live from here. */
export async function approveDraft(fd: FormData) {
  await requirePermission("edit_content");
  setBack(fd);
  let msg: { ok?: string; error?: string };
  try {
    const id = z.uuid().parse(field(fd, "id"));
    const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, id) });
    if (!idea || idea.status !== "new") throw new Error("This draft is no longer waiting for approval.");
    const kind = approvalKind(idea);
    // Titles and page updates are checked when they become website changes; these go straight out.
    if ((kind === "article" || kind === "gmb" || kind === "page") && fd.get("acceptRules") !== "1") {
      const broken = (await ideaProblems([idea])).get(idea.id);
      if (broken) throw new Error(`Not approved: this breaks the client's rules. ${broken[0].text} Change it in the tool, or tick “Approve anyway”.`);
    }
    if (kind === "page") {
      // This one puts something on the website (unpublished), so it needs a person who may publish.
      await requirePermission("publish_content");
      const c = await db.query.clients.findFirst({ where: eq(clients.id, idea.clientId) });
      if (!c) throw new Error("Client not found.");
      await assertPageReady(c, idea);
      const [claimed] = await db.update(contentIdeas).set({ status: "approved" }).where(and(eq(contentIdeas.id, id), eq(contentIdeas.status, "new"))).returning({ id: contentIdeas.id });
      if (!claimed) throw new Error("This page is already being sent.");
      let res;
      try { res = await sendPageDraft(c.id, { title: idea.title, html: articleToHtml(localPageText(idea)), slug: String(idea.data.slug ?? ""), seoTitle: String(idea.data.seoTitle ?? ""), metaDescription: String(idea.data.metaDescription ?? "") }); }
      catch (e) { await db.update(contentIdeas).set({ status: "new" }).where(eq(contentIdeas.id, id)); throw e; }
      await db.update(contentIdeas).set({ data: { ...idea.data, sentTo: { ...res, at: new Date().toISOString() } } }).where(eq(contentIdeas.id, id));
      done({ ok: `The page is on the website as a draft. Add real photos and a menu link, then publish it there. ${res.seo}`.trim() });
    }
    if (kind === "refresh") {
      await proposeRefresh(idea.id);
      done({ ok: "It is in Website changes above now, with before and after. Approve it there to put it live." });
    }
    if (kind === "ctr") {
      const v = ((idea.data.variants ?? []) as { title: string; description: string }[])[Number(field(fd, "variant") || 0)];
      if (!v) throw new Error("This rewrite has no options. Open Titles & descriptions to write them.");
      const page = String(idea.data.page ?? "");
      let n = 0; const notes: string[] = [];
      for (const [f, value] of [["title", v.title], ["meta", v.description]] as const) { try { await proposeChange({ clientId: idea.clientId, url: page, field: f, after: value, reason: `Chosen in Approvals${idea.data.targetKeyword ? ` for “${String(idea.data.targetKeyword)}”` : ""}.`, source: "ctr", sourceId: idea.id }); n++; } catch (e) { notes.push(text(e)); } }
      if (!n) throw new Error(notes[0] ?? "Nothing to send.");
      await db.update(contentIdeas).set({ status: "approved", data: { ...idea.data, selected: { ...v, index: Number(field(fd, "variant") || 0), reviewedAt: new Date().toISOString() }, sentToApprovalsAt: new Date().toISOString() } }).where(eq(contentIdeas.id, idea.id));
      done({ ok: "The new title and description are in Website changes above. Approve them there to put them live." });
    }
    let sentTo: Record<string, unknown> | undefined;
    if (kind === "article") {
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
    if (kind === "article" || kind === "gmb") await recordFeedback({ clientId: idea.clientId, feature: kind === "article" ? "article" : "gmb_post", outcome: "approved", aiText: `${idea.title}\n${String(idea.data.article ?? idea.data.body ?? idea.brief ?? "")}`.slice(0, 1500) });
    msg = { ok: kind === "technical" ? `Approved${consoleNote ? `: ${consoleNote}` : ""}. Open Technical to work through the open issues.` : sentTo ? "Approved. A draft was created on the website. Review and publish it there." : "Approved. Copy the posts into Google Business Profile to publish them." };
  } catch (e) { if (e instanceof Error && e.message.startsWith("NEXT_REDIRECT")) throw e; msg = { error: text(e) }; }
  done(msg);
}

export async function rejectDraft(fd: FormData) {
  await requirePermission("edit_content");
  setBack(fd);
  let msg: { ok?: string; error?: string };
  try {
    const id = z.uuid().parse(field(fd, "id"));
    const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, id) });
    await db.update(contentIdeas).set({ status: "dismissed" }).where(and(eq(contentIdeas.id, id), eq(contentIdeas.status, "new")));
    const kind = idea && idea.status === "new" ? approvalKind(idea) : null;
    if (idea && (kind === "article" || kind === "gmb")) await recordFeedback({ clientId: idea.clientId, feature: kind === "article" ? "article" : "gmb_post", outcome: "rejected", aiText: `${idea.title}\n${String(idea.data.article ?? idea.data.body ?? idea.brief ?? "")}`.slice(0, 1500), note: field(fd, "reason") || null });
    msg = { ok: "Draft dismissed." };
  } catch (e) { msg = { error: text(e) }; }
  done(msg);
}

export async function saveAutopilotSettings(fd: FormData) {
  await requirePermission("run_automation");
  setBack(fd);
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

/** New article: approve to publish it on the website (or send it as a website draft). */
export async function approveArticle(fd: FormData) {
  await requirePermission("publish_content");
  setBack(fd);
  let msg: { ok?: string; error?: string };
  try {
    const id = z.uuid().parse(field(fd, "id")), publish = field(fd, "publish") === "1";
    const entry = await db.query.editorialEntries.findFirst({ where: eq(editorialEntries.id, id) });
    if (!entry || entry.status !== "review" || !entry.article.trim()) throw new Error("This article is no longer waiting for approval.");
    const broken = fd.get("acceptRules") === "1" ? null : (await articleProblems([entry])).get(entry.id);
    if (broken) throw new Error(`Not sent: this breaks the client's rules. ${broken[0].text} Change the article, or tick “Approve anyway”.`);
    const conns = (await getConnections(entry.clientId)).filter((c) => c.provider === "wordpress" || c.provider === "shopify");
    const conn = conns.find((c) => c.provider === entry.provider) ?? conns.find((c) => c.provider === "wordpress") ?? conns[0];
    if (!conn) throw new Error("Connect this client's WordPress or Shopify site first (Clients > Edit).");
    const provider = conn.provider === "shopify" ? "shopify" : "wordpress";
    const [claimed] = await db.update(editorialEntries).set({ status: "delivering", updatedAt: new Date() }).where(and(eq(editorialEntries.id, id), eq(editorialEntries.status, "review"))).returning();
    if (!claimed) throw new Error("This article is already being sent.");
    try {
      const res = await sendArticle(entry.clientId, provider, { title: entry.title, html: articleToHtml(entry.article), summary: String(entry.data.metaDescription ?? ""), seoTitle: String(entry.data.seoTitle ?? ""), metaDescription: String(entry.data.metaDescription ?? ""), slug: String(entry.data.slug ?? ""), tags: entry.keywords, publish, blogId: entry.blogId ?? undefined, brief: entry.brief });
      await db.update(editorialEntries).set({ status: "delivered", provider, error: null, data: { ...entry.data, remote: { ...res, provider, published: publish, at: new Date().toISOString() } }, updatedAt: new Date() }).where(eq(editorialEntries.id, id));
      msg = { ok: `${publish ? "Approved and published on the website." : "Approved and created as a website draft. Publish it from the website when ready."} ${res.seo}` };
    } catch (e) {
      await db.update(editorialEntries).set({ status: "review", error: text(e), updatedAt: new Date() }).where(eq(editorialEntries.id, id));
      throw e;
    }
  } catch (e) { msg = { error: text(e) }; }
  done(msg);
}

export async function rejectArticle(fd: FormData) {
  await requirePermission("edit_content");
  setBack(fd);
  const id = z.uuid().parse(field(fd, "id"));
  const [row] = await db.update(editorialEntries).set({ status: "archived", updatedAt: new Date() }).where(and(eq(editorialEntries.id, id), eq(editorialEntries.status, "review"))).returning();
  done(row ? { ok: "Article archived. Nothing was sent to the website." } : { error: "This article is no longer waiting for approval." });
}
