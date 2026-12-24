"use server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, contentIdeas } from "@/lib/db";
import { requirePermission, requireUser } from "@/lib/auth";
import { restoredData } from "@/lib/idea-queue-rules";

/** Someone looked at an idea, so its 30 days start again. Changes nothing else. */
export async function markIdeaOpened(id: string) {
  await requireUser();
  if (z.uuid().safeParse(id).success) await db.update(contentIdeas).set({ lastOpenedAt: new Date() }).where(and(eq(contentIdeas.id, id), eq(contentIdeas.status, "new")));
}

/** Puts an archived or merged idea back in the list to review. */
export async function restoreIdea(fd: FormData) {
  await requirePermission("edit_content");
  const raw = String(fd.get("back") ?? ""), u = new URL(/^\/(seo|ads|social)\//.test(raw) ? raw : "/ideas", "http://hub.local");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  const id = z.uuid().safeParse(String(fd.get("id")));
  const idea = id.success ? await db.query.contentIdeas.findFirst({ where: and(eq(contentIdeas.id, id.data), inArray(contentIdeas.status, ["archived", "merged"])) }) : undefined;
  if (idea) {
    await db.update(contentIdeas).set({ status: "new", lastOpenedAt: new Date(), data: restoredData(idea.data, idea.status) }).where(and(eq(contentIdeas.id, idea.id), eq(contentIdeas.status, idea.status)));
    u.searchParams.set("ok", "Idea restored. It is back in the list to review.");
  } else u.searchParams.set("error", "That idea is no longer in the archive.");
  revalidatePath("/", "layout");
  redirect(u.pathname + u.search);
}
