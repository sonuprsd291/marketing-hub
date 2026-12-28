"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, contentIdeas } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { SOCIAL_IDEA } from "@/lib/social-ideas";
import { HUB_KINDS } from "@/lib/content-hub-rules";
import { HubLinkProblem, askContentHub, askForIdea, cancelRequest } from "@/lib/content-hub";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function finish(fd: FormData, work: () => Promise<string>): Promise<never> {
  let msg: { ok?: string; error?: string };
  try { msg = { ok: await work() }; } catch (e) { msg = { error: e instanceof HubLinkProblem ? e.message : "That didn’t work. Try again." }; }
  const back = f(fd, "back"), u = new URL(/^\/social\//.test(back) ? back : "/social/content-hub", "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error);
  revalidatePath("/social");
  redirect(`${u.pathname}${u.search}`);
}

export async function askForContent(fd: FormData) {
  const user = await requirePermission("edit_content");
  return finish(fd, async () => {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
    if (!c) throw new HubLinkProblem("Client not found.");
    await askContentHub({ clientId: c.id, kind: z.enum(HUB_KINDS).parse(f(fd, "kind")), topic: f(fd, "topic"), note: f(fd, "note"), day: f(fd, "day") || null, by: user.name });
    return "Asked. Content Hub collects it the next time it is open.";
  });
}

export async function takeBackRequest(fd: FormData) {
  await requirePermission("edit_content");
  return finish(fd, async () => { await cancelRequest(z.uuid().parse(f(fd, "clientId")), z.uuid().parse(f(fd, "id"))); return "Request taken back."; });
}

export async function makeIdeaInContentHub(fd: FormData) {
  const user = await requirePermission("edit_content");
  return finish(fd, async () => {
    const idea = await db.query.contentIdeas.findFirst({ where: and(eq(contentIdeas.id, z.uuid().parse(f(fd, "id"))), eq(contentIdeas.type, SOCIAL_IDEA)) });
    if (!idea) throw new HubLinkProblem("Idea not found.");
    if ((idea.data as { postId?: string }).postId) throw new HubLinkProblem("This idea is already in the calendar.");
    await askForIdea(idea, user.name);
    return "Sent to Content Hub. It collects it the next time it is open.";
  });
}
