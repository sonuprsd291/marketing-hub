"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { checkIndexCoverage, type EngineRun } from "@/lib/index-coverage";

/** Checks sitemap pages with Google URL Inspection and Bing Webmaster. Read-only: nothing on the website or in Search Console changes. */
export async function checkIndexing(fd: FormData) {
  await requirePermission("edit_content");
  const id = z.uuid().parse(String(fd.get("clientId") ?? "")), only = String(fd.get("only") ?? "") === "not_indexed" ? "not_indexed" as const : undefined;
  const c = await db.query.clients.findFirst({ where: eq(clients.id, id) });
  if (!c) throw new Error("Client not found.");
  const q = new URLSearchParams({ client: c.id });
  try {
    const r = await checkIndexCoverage(c, { limit: only ? 200 : 300, budgetMs: 240_000, only });
    const part = (name: string, x: EngineRun | null) => x ? `${name}: checked ${x.checked}, ${x.indexed} indexed, ${x.notIndexed} not indexed${x.errors ? `, ${x.errors} couldn't be checked` : ""}.` : "";
    q.set("ok", [r.sitemapPages ? `${r.sitemapPages} pages in the sitemap.` : "", part("Google", r.google), part("Bing", r.bing), ...r.notes].filter(Boolean).join(" ").slice(0, 700));
  } catch (e) { q.set("error", (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300)); }
  revalidatePath("/seo/indexing");
  redirect(`/seo/indexing?${q}`);
}
