"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { checkIndexCoverage } from "@/lib/index-coverage";

/** Checks sitemap pages with Google URL Inspection. Read-only: nothing on the website or in Search Console changes. */
export async function checkIndexing(fd: FormData) {
  await requirePermission("edit_content");
  const id = z.uuid().parse(String(fd.get("clientId") ?? "")), only = String(fd.get("only") ?? "") === "not_indexed" ? "not_indexed" as const : undefined;
  const c = await db.query.clients.findFirst({ where: eq(clients.id, id) });
  if (!c) throw new Error("Client not found.");
  const q = new URLSearchParams({ client: c.id });
  try {
    const r = await checkIndexCoverage(c, { limit: only ? 200 : 300, budgetMs: 240_000, only });
    q.set("ok", `${r.sitemapPages ? `${r.sitemapPages} pages in the sitemap. ` : ""}Checked ${r.checked}: ${r.indexed} indexed, ${r.notIndexed} not indexed${r.errors ? `, ${r.errors} couldn't be checked` : ""}.${r.notes.length ? ` ${r.notes.join(" ")}` : ""}`.slice(0, 600));
  } catch (e) { q.set("error", (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300)); }
  revalidatePath("/seo/indexing");
  redirect(`/seo/indexing?${q}`);
}
