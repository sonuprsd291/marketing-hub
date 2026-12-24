"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { clients, db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { setAdTick } from "@/lib/ad-workflow";
import { AD_STEPS } from "@/lib/ad-workflow-steps";

/** Ticks an item, marks it not needed, or clears it. Only a note for the team: nothing changes in an ad account. */
export async function tickAdItem(fd: FormData) {
  const u = await requirePermission("edit_content"), clientId = z.uuid().safeParse(fd.get("clientId")), id = String(fd.get("item") ?? ""), mark = String(fd.get("mark") ?? "");
  const c = clientId.success ? await db.query.clients.findFirst({ where: eq(clients.id, clientId.data), columns: { id: true } }) : null;
  if (!c) redirect("/ads?error=Client+not+found.");
  const step = AD_STEPS.find((x) => x.items.some((i) => i.id === id));
  if (!step || !["done", "skip", "clear"].includes(mark)) redirect(`/ads?client=${c.id}&error=Unknown+item.`);
  await setAdTick(c.id, id, mark as "done" | "skip" | "clear", u.name ?? u.email ?? "Team");
  revalidatePath("/ads");
  redirect(`${step.href}?client=${c.id}&ok=${mark === "clear" ? "Undone" : "Saved"}`);
}
