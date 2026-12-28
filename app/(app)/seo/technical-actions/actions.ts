"use server";
import { and, eq, inArray } from "drizzle-orm";
import { sitemapList } from "@/lib/sitemap";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, seoIssues } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { auditSite, auditGoogle, auditBing, inspectionPages } from "@/lib/tech-audit";
import { queueNextFixes } from "@/lib/tech-fix-queue";
import { KIND_LABEL } from "@/lib/tech-rules";
import { addPlanned, forgetPlanned } from "@/lib/planned-removals";
import { readRemovals } from "@/lib/planned-removals-rules";
import { draftThinContent } from "@/lib/thin-content";
import { replaceMissingMedia } from "@/lib/missing-media";
import { planFix, setIssueStatus, submitUrlsToBing, submitSitemapToGoogle, issueWithClient } from "@/lib/tech-fix";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
function done(clientId: string, msg: { ok?: string; error?: string }, back = ""): never {
  // Back to the SEO page the person came from (e.g. the to-do list); otherwise Site problems.
  const to = /^\/seo\/[a-z-]+$/.test(back) ? back : "/seo/technical";
  const q = new URLSearchParams({ client: clientId });
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error.slice(0, 300));
  revalidatePath(to);
  redirect(`${to}?${q}`);
}
const text = (e: unknown) => (e instanceof Error ? e.message.replace(/apikey=[^&\s]+/gi, "apikey=***") : "Something went wrong.");
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}

export async function scanTechnical(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd), scope = z.enum(["all", "site", "google", "bing"]).parse(field(fd, "scope"));
  const parts: string[] = [], errors: string[] = [];
  const run = async (label: string, fn: () => Promise<{ pages: number; found: number; fixed: number; notes: string[] }>) => {
    try { const r = await fn(); parts.push(`${label}: ${r.found} issue${r.found === 1 ? "" : "s"}${r.fixed ? `, ${r.fixed} now fixed` : ""}`); errors.push(...r.notes); } catch (e) { errors.push(`${label}: ${text(e)}`); }
  };
  if (scope === "all" || scope === "site") await run("Website", () => auditSite(c));
  if (scope === "all" || scope === "google") await run("Google", async () => auditGoogle(c, await inspectionPages(c)));
  if (scope === "all" || scope === "bing") await run("Bing", () => auditBing(c));
  done(c.id, parts.length ? { ok: `${parts.join(" · ")}.${errors.length ? ` Note: ${errors.join(" ")}` : ""}` } : { error: errors.join(" ") || "Nothing to scan." });
}

async function onIssue(fd: FormData, fn: (x: Awaited<ReturnType<typeof issueWithClient>>) => Promise<string>) {
  await requirePermission("edit_content");
  const id = z.uuid().parse(field(fd, "id"));
  let clientId = field(fd, "clientId"), msg: { ok?: string; error?: string };
  try { const x = await issueWithClient(id); clientId = x.c.id; msg = { ok: await fn(x) }; } catch (e) { msg = { error: text(e) }; }
  done(clientId, msg, field(fd, "back"));
}
export const planIssue = async (fd: FormData) => onIssue(fd, async ({ c, issue }) => { await planFix(c, issue); return "AI fix plan ready."; });
export const draftIssueContent = async (fd: FormData) => onIssue(fd, async ({ c, issue }) => { const d = await draftThinContent(c, issue); return `Page draft ready: ${d.words} words (was ${d.before}).${d.toFill.length ? ` ${d.toFill.length} facts to fill in.` : ""} Copy it into the page yourself; nothing was changed on the website.`; });
export const markIssue = async (fd: FormData) => onIssue(fd, async ({ issue }) => { const s = z.enum(["open", "fixed", "ignored"]).parse(field(fd, "status")); await setIssueStatus(issue.id, s); return s === "fixed" ? "Marked fixed. The next scan verifies it." : s === "ignored" ? "Ignored." : "Reopened."; });
export const resubmitBing = async (fd: FormData) => onIssue(fd, async ({ c, issue }) => `Submitted ${await submitUrlsToBing(c, [issue.url])} URL to Bing for re-crawling.`);

export async function submitFixedToBing(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  try {
    const rows = await db.select().from(seoIssues).where(and(eq(seoIssues.clientId, c.id), inArray(seoIssues.status, ["fixed", "awaiting_approval"])));
    const urls = [...new Set(rows.map((r) => r.url).filter((u) => u.startsWith("https://")))];
    done(c.id, { ok: `Submitted ${await submitUrlsToBing(c, urls)} fixed URLs to Bing.` });
  } catch (e) { if (e instanceof Error && e.message.startsWith("NEXT_REDIRECT")) throw e; done(c.id, { error: text(e) }); }
}
export async function submitSitemaps(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const out: string[] = [];
  try { await submitSitemapToGoogle(c); out.push("Sitemap submitted to Google."); } catch (e) { out.push(text(e)); }
  try { await submitUrlsToBing(c, (sitemapList(c.sitemapUrl).length ? sitemapList(c.sitemapUrl) : [new URL(c.website ?? "").origin + "/sitemap.xml"])); out.push("Sitemap sent to Bing."); } catch (e) { out.push(text(e)); }
  done(c.id, { ok: out.join(" ") });
}

/** Pages the team is removing on purpose: they raise no hack alert and are never "restore it" advice. */
export async function planRemovals(fd: FormData) {
  const user = await requirePermission("edit_content"), c = await client(fd), { pages, bad } = readRemovals(field(fd, "pages") ?? "", c.website);
  if (!pages.length) done(c.id, { error: bad.length ? `Not a page of ${c.website ?? "this website"}: ${bad.slice(0, 3).join(", ")}` : "Paste at least one page address." });
  await addPlanned(c.id, pages, user.name);
  done(c.id, { ok: `${pages.length} page${pages.length === 1 ? "" : "s"} marked as removed on purpose.${bad.length ? ` Left out, not a page of this website: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? ` and ${bad.length - 3} more` : ""}.` : ""}` });
}
export async function unplanRemoval(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd), page = field(fd, "page") ?? "";
  await forgetPlanned(c.id, (p) => page === "all" || p.page === page);
  done(c.id, { ok: page === "all" ? "The list is empty again." : "Taken off the list." });
}

/** Queues the next small batch of one problem type; the worker prepares it every 15 minutes. */
export async function queueFixBatch(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const kind = field(fd, "kind") || undefined, source = field(fd, "source") || undefined;
  // done() redirects, so it must run outside the try (a redirect is thrown and would be caught as an error).
  let msg: { ok?: string; error?: string };
  try {
    const r = await queueNextFixes(c.id, { kind, source }), n = r.added;
    msg = r.wait ? { error: r.wait } : n ? { ok: `${n} fix${n === 1 ? "" : "es"} started: ${KIND_LABEL[r.kind!] ?? r.kind}. ${n === 1 ? "It is" : "They are"} prepared within about 15 minutes and wait in Approvals, unless Technical fixes is set to approve on its own.${r.left ? ` ${r.left} more of this type can follow after that.` : ""}` } : { error: "Nothing fixable is open." };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

/** Uploads a replacement for an image whose file is gone. Writes only the missing files on the client's site. */
export async function replaceMissingImage(fd: FormData) {
  await requirePermission("publish_content");
  const c = await client(fd), id = z.coerce.number().int().positive().parse(field(fd, "mediaId")), file = fd.get("file");
  const back = (msg: { ok?: string; error?: string }): never => {
    const q = new URLSearchParams({ client: c.id });
    if (msg.ok) q.set("ok", msg.ok);
    if (msg.error) q.set("error", msg.error.slice(0, 300));
    revalidatePath("/seo/missing-images");
    redirect(`/seo/missing-images?${q}#media-${id}`);
  };
  if (!(file instanceof File)) back({ error: "Choose an image to upload." });
  let msg: { ok?: string; error?: string };
  try {
    const r = await replaceMissingMedia(c, id, file as File);
    msg = { ok: `Image put back: ${r.restored.length} file${r.restored.length === 1 ? "" : "s"} restored${r.errors.length ? `; not restored: ${r.errors.join("; ")}` : ""}. Posts using it show it again.` };
  } catch (e) { msg = { error: text(e) }; }
  back(msg);
}
