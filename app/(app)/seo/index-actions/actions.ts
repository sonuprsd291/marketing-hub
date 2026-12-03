"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { checkIndexCoverage, sitemapFamily, submitSitemapFile, syncSitemapPages, type EngineRun } from "@/lib/index-coverage";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
function back(clientId: string, msg: { ok?: string; error?: string }, extra: Record<string, string> = {}): never {
  const q = new URLSearchParams({ client: clientId, ...extra });
  if (msg.ok) q.set("ok", msg.ok.slice(0, 700));
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/seo/indexing");
  redirect(`/seo/indexing?${q}`);
}

/** Checks sitemap pages with Google URL Inspection and Bing Webmaster (optionally one sitemap only). Read-only: nothing on the website changes. */
export async function checkIndexing(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd), only = field(fd, "only") === "not_indexed" ? "not_indexed" as const : undefined, sitemap = field(fd, "sitemap");
  let msg: { ok?: string; error?: string };
  try {
    const sitemaps = sitemap ? await sitemapFamily(c.id, sitemap) : undefined;
    const r = await checkIndexCoverage(c, { limit: only ? 200 : 300, budgetMs: 240_000, only, sitemaps });
    const part = (name: string, x: EngineRun | null) => x ? `${name}: checked ${x.checked}, ${x.indexed} indexed, ${x.notIndexed} not indexed${x.errors ? `, ${x.errors} couldn't be checked` : ""}.` : "";
    msg = { ok: [r.sitemapPages ? `${r.sitemapPages} pages in the sitemap.` : "", part("Google", r.google), part("Bing", r.bing), ...r.notes].filter(Boolean).join(" ") };
  } catch (e) { msg = { error: message(e) }; }
  back(c.id, msg, sitemap ? { sitemap } : {});
}

/** Re-reads every sitemap file and its Search Console / Bing status, without checking pages. */
export async function readSitemaps(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const n = await syncSitemapPages(c); msg = n ? { ok: `Sitemaps read: ${n} pages listed.` } : { error: "No pages found in the sitemaps. See the problems listed under Sitemaps." }; } catch (e) { msg = { error: message(e) }; }
  back(c.id, msg);
}

/** Submits one sitemap file to Search Console and Bing Webmaster. Changes nothing on the website. */
export async function submitSitemap(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd), url = z.url().parse(field(fd, "sitemap"));
  let msg: { ok?: string; error?: string };
  try { const out = await submitSitemapFile(c, url); await syncSitemapPages(c).catch(() => 0); msg = { ok: out.join(" ") }; } catch (e) { msg = { error: message(e) }; }
  back(c.id, msg);
}
