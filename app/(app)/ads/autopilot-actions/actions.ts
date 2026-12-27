"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getPaidAutopilot, paidPlatforms, savePaidAutopilot, runPaidChecksNow } from "@/lib/paid-autopilot";
import { scheduleLine } from "@/lib/tool-schedules";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
function done(clientId: string, back: string, msg: { ok?: string; error?: string }): never {
  const q = new URLSearchParams({ client: clientId });
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/ads");
  redirect(`${back.startsWith("/ads") || back.startsWith("/clients/") ? back.split(/[?#]/)[0] : "/ads/opportunities"}?${q}#paid-autopilot`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}

export async function savePaidAutopilotAction(fd: FormData) {
  await requirePermission("run_automation");
  const c = await client(fd);
  const on = (k: string) => fd.get(k) === "on";
  await savePaidAutopilot(c.id, { ...(await getPaidAutopilot(c.id)), on: on("on"), budget: on("budget"), performance: on("performance"), tiredAds: on("tiredAds"), searchTerms: on("searchTerms"), ideas: on("ideas"), seoBridge: on("seoBridge") });
  done(c.id, field(fd, "back"), { ok: on("on") ? `Paid autopilot on for ${c.name}: its findings land in Ad ideas. When it runs: ${(await Promise.all(paidPlatforms(c).map(async (p) => `${p.label}: ${(await scheduleLine(p.tool)).toLowerCase()}`))).join("; ")}. Ad-account changes follow the Paid limits switches.` : `Paid autopilot off for ${c.name}.` });
}

export async function runPaidNow(fd: FormData) {
  await requirePermission("run_automation");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const n = await runPaidChecksNow(c); msg = { ok: n ? `${n} new finding${n === 1 ? "" : "s"} and change${n === 1 ? "" : "s"} (Ad ideas, Ad changes).` : "Checked: nothing new worth doing this week." }; }
  catch (e) { msg = { error: e instanceof Error ? e.message.slice(0, 200) : "Check failed" }; }
  done(c.id, field(fd, "back"), msg);
}
