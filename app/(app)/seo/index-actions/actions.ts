"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { checkIndexCoverage, checkUrls, sitemapFamily, submitSitemapFile, syncSitemapPages, type EngineRun } from "@/lib/index-coverage";
import { CRAWL, type CrawlVerdict } from "@/lib/crawl-math";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
/** A same-site page the form came from (the page workbench), or null. */
const backTo = (fd: FormData) => { const raw = String(fd.get("back") ?? ""); return raw.startsWith("/seo/") && !raw.startsWith("//") ? raw : null; };
function back(clientId: string, msg: { ok?: string; error?: string }, extra: Record<string, string> = {}, fd?: FormData): never {
  const from = fd ? backTo(fd) : null;
  if (from) { const u = new URL(from, "http://x"); u.searchParams.delete("ok"); u.searchParams.delete("error"); if (msg.ok) u.searchParams.set("ok", msg.ok.slice(0, 700)); if (msg.error) u.searchParams.set("error", msg.error); revalidatePath("/seo"); redirect(`${u.pathname}${u.search}`); }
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
    const crawl = r.crawl?.crawled ? `Page check: ${r.crawl.crawled} fetched${r.crawl.redirects ? `, ${r.crawl.redirects} redirect` : ""}${r.crawl.broken ? `, ${r.crawl.broken} broken` : ""}.` : "";
    msg = { ok: [r.sitemapPages ? `${r.sitemapPages} pages in the sitemap.` : "", r.searchPages ? `${r.searchPages} page${r.searchPages === 1 ? "" : "s"} shown in Google search ${r.searchPages === 1 ? "isn't" : "aren't"} in the sitemap (checked too).` : "", part("Google", r.google), part("Bing", r.bing), crawl, ...r.notes].filter(Boolean).join(" ") };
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

/** Checks one or a few chosen pages now (Google, Bing and the Hub's own fetch), sitemap or not. Read-only. */
export async function checkOneUrl(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd), urls = field(fd, "url").split(/[\s,]+/).filter(Boolean);
  let msg: { ok?: string; error?: string }, q = "";
  try {
    if (!urls.length) throw new Error("Paste a page address first.");
    const out = await checkUrls(c, urls);
    const word = (s: string) => s === "indexed" ? "indexed" : s === "not_indexed" ? "not indexed" : s;
    msg = { ok: out.map((r) => `${r.url.replace(/^https?:\/\/[^/]+/, "") || "/"}: Google ${word(r.google)}, ${r.bing.startsWith("Bing") ? r.bing.replace(/\.$/, "") : `Bing ${r.bing === "indexed" ? "opened it" : r.bing === "not_indexed" ? "has not opened it" : word(r.bing)}`}, page check ${CRAWL[r.crawl as CrawlVerdict]?.label.toLowerCase() ?? (r.crawl || "not run")}${r.added ? " (added to the list)" : ""}.`).join(" ") };
    if (out.length === 1) q = out[0].url;
  } catch (e) { msg = { error: message(e) }; }
  back(c.id, msg, q ? { q: q.replace(/^https?:\/\/[^/]+/, "") || "/" } : {}, fd);
}

/** Makes (or replaces) the Google Sheets link for the client's index coverage. Older links stop working. */
export async function makeIndexSheetLink(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const { newSheetLink } = await import("@/lib/sheet-feed");
  if (!process.env.APP_URL) back(c.id, { error: "Set APP_URL (the Hub's public address) so Google Sheets can reach the link." });
  await newSheetLink(c.id);
  back(c.id, { ok: "Sheet link ready. Paste the formula into cell A1 of a Google Sheet; it refreshes about every hour." }, { sheet: "1" });
}

/** Turns the Google Sheets link off. */
export async function stopIndexSheetLink(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const { stopSheetLink } = await import("@/lib/sheet-feed");
  await stopSheetLink(c.id);
  back(c.id, { ok: "Sheet link turned off. Sheets using it stop updating." });
}
