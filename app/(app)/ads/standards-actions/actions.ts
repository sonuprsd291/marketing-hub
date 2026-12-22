"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { metricsFor, readStandards } from "@/lib/ad-metrics";
import { getAdStandards, saveAdStandards } from "@/lib/ad-standards";

export async function saveAdStandardsAction(fd: FormData) {
  const scope = fd.get("scope") === "agency" ? "agency" : "client";
  await requirePermission(scope === "agency" ? "manage_settings" : "manage_clients");
  const id = z.uuid().safeParse(fd.get("clientId"));
  const c = id.success ? await db.query.clients.findFirst({ where: eq(clients.id, id.data) }) : null;
  if (!c) redirect("/ads/meta?error=Client+not+found.");
  const q = new URLSearchParams({ client: c.id, scope });
  const who = scope === "agency" ? `all ${c.currency || "INR"} clients` : c.name;
  if (fd.get("reset") === "1") {
    await saveAdStandards(c, scope, {});
    q.set("ok", `Standards reset for ${who}.`);
  } else {
    const agency = scope === "client" ? (await getAdStandards(c)).agency : {};
    const { standards, problem } = readStandards((k) => String(fd.get(k) ?? ""), metricsFor(c.currency || "INR", agency));
    if (problem) q.set("error", problem);
    else { await saveAdStandards(c, scope, standards); q.set("ok", `Standards saved for ${who}.`); }
  }
  revalidatePath("/ads");
  redirect(`/ads/standards?${q}`);
}
