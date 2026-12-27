"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { approveAdChange, rejectAdChange, reopenAdChange, undoAdChange, savePaidLimits, listAdChanges } from "@/lib/ad-actions";
import { parseLimits, ALLOWED } from "@/lib/paid-limits";
import type { AdAction } from "@/lib/db";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
function done(back: string, msg: { ok?: string; error?: string }, hash = "ad-changes"): never {
  const u = new URL(back.startsWith("/") ? back : "/ads/changes", "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error);
  revalidatePath("/ads"); revalidatePath("/inbox");
  redirect(`${u.pathname}${u.search}#${hash}`);
}
const err = (e: unknown) => (e instanceof Error ? e.message.slice(0, 240) : "Failed");

export async function applyAdChangeAction(fd: FormData) {
  const u = await requirePermission("publish_content");
  let msg: { ok?: string; error?: string };
  try { const r = await approveAdChange(z.uuid().parse(field(fd, "id")), u.name ?? u.email ?? "Team"); msg = r.status === "live" ? { ok: `Applied: ${r.title}. Undo is in Ad changes.` } : { error: `Not applied: ${r.error}` }; }
  catch (e) { msg = { error: err(e) }; }
  done(field(fd, "back"), msg);
}

export async function applyAllHeldAction(fd: FormData) {
  const u = await requirePermission("publish_content");
  const clientId = field(fd, "clientId") || null;
  const rows = (await listAdChanges(clientId, ["approved"])).filter((r) => r.applied.held);
  let ok = 0; const failed: string[] = [];
  for (const r of rows) { const x = await approveAdChange(r.id, u.name ?? u.email ?? "Team").catch(() => null); if (x?.status === "live") ok++; else failed.push(r.title); }
  done(field(fd, "back"), failed.length ? { error: `${ok} applied, ${failed.length} failed: ${failed.slice(0, 3).join("; ")}. See the error on each.` } : { ok: `${ok} change${ok === 1 ? "" : "s"} applied.` });
}

export async function rejectAdChangeAction(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try { await rejectAdChange(z.uuid().parse(field(fd, "id"))); msg = { ok: "Rejected. Nothing changed in the ad account." }; } catch (e) { msg = { error: err(e) }; }
  done(field(fd, "back"), msg);
}

export async function reopenAdChangeAction(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try { await reopenAdChange(z.uuid().parse(field(fd, "id"))); msg = { ok: "Back in Ad changes, waiting for approval." }; } catch (e) { msg = { error: err(e) }; }
  done(field(fd, "back"), msg);
}

export async function undoAdChangeAction(fd: FormData) {
  await requirePermission("publish_content");
  let msg: { ok?: string; error?: string };
  try { const r = await undoAdChange(z.uuid().parse(field(fd, "id"))); msg = { ok: `Undone: ${r.title}. The ad account is back the way it was.` }; } catch (e) { msg = { error: `Undo failed: ${err(e)}` }; }
  done(field(fd, "back"), msg);
}

export async function savePaidLimitsAction(fd: FormData) {
  await requirePermission("manage_settings");
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  const modes = Object.fromEntries((Object.keys(ALLOWED) as AdAction[]).map((a) => [a, { approve: fd.get(`${a}_approve`) === "on", live: fd.get(`${a}_live`) === "on" }]));
  const l = parseLimits(JSON.stringify({
    budgetMaxPct: field(fd, "budgetMaxPct"), keepBelowMonthly: fd.get("keepBelowMonthly") === "on", keepOneActiveAd: fd.get("keepOneActiveAd") === "on",
    maxPausesPerWeek: field(fd, "maxPausesPerWeek"), maxNegativesPerWeek: field(fd, "maxNegativesPerWeek"), maxKeywordsPerWeek: field(fd, "maxKeywordsPerWeek"), maxBudgetChangesPerWeek: field(fd, "maxBudgetChangesPerWeek"), maxShoppingTitlesPerWeek: field(fd, "maxShoppingTitlesPerWeek"),
    negativeMatch: field(fd, "negativeMatch"), keywordMatch: field(fd, "keywordMatch"), modes,
  }));
  await savePaidLimits(c.id, l);
  done(field(fd, "back"), { ok: `Paid limits saved for ${c.name}.` }, "paid-limits");
}
