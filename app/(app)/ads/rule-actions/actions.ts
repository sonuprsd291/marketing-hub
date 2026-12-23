"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { adRules, clients, db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { goalsFor, runAdRules, simulateRule } from "@/lib/ad-rules";
import { MODE_LABEL, readRule, type RuleMode, type Simulation } from "@/lib/ad-rules-math";

const clientOf = async (id: unknown) => { const x = z.uuid().safeParse(id); return x.success ? (await db.query.clients.findFirst({ where: eq(clients.id, x.data) })) ?? null : null; };
function back(clientId: string, msg: { ok?: string; error?: string }): never {
  revalidatePath("/ads");
  redirect(`/ads/rules?${new URLSearchParams({ client: clientId, ...msg })}`);
}
const modeOf = (v: unknown): RuleMode => (typeof v === "string" && Object.hasOwn(MODE_LABEL, v) ? (v as RuleMode) : "off");

/** Tests a rule on past days. Reads Meta only; saves and changes nothing. */
export async function simulateRuleAction(clientId: string, raw: unknown, days: number): Promise<{ sim: Simulation; error?: undefined } | { sim?: undefined; error: string }> {
  await requirePermission("edit_content");
  const c = await clientOf(clientId);
  if (!c?.metaAdAccountId) return { error: "Connect a Meta ad account first." };
  const { spec, problem } = readRule(raw, (await goalsFor(c)).metrics);
  if (!spec) return { error: problem ?? "The rule isn't complete." };
  try {
    const sim = await simulateRule(c, spec, [30, 60, 90].includes(days) ? days : 60);
    return { sim: { ...sim, events: sim.events.slice(0, 100) } };
  } catch { return { error: "Meta didn't send the past results. Try again, or choose a shorter period." }; }
}

export async function saveRuleAction(fd: FormData) {
  const u = await requirePermission("edit_content"), c = await clientOf(fd.get("clientId"));
  if (!c) redirect("/ads/rules?error=Client+not+found.");
  let raw: unknown = null; try { raw = JSON.parse(String(fd.get("spec") ?? "")); } catch { /* reported below */ }
  const { spec, problem } = readRule(raw, (await goalsFor(c)).metrics), name = String(fd.get("name") ?? "").trim().slice(0, 120), id = z.uuid().safeParse(fd.get("id"));
  if (!spec) back(c.id, { error: `Not saved. ${problem}` });
  if (!name) back(c.id, { error: "Not saved. Give the rule a name." });
  const wanted = modeOf(fd.get("mode")), mode = wanted === "on" && !hasPermission(u.role, "publish_content") ? "watch" : wanted;
  if (id.success) {
    const [row] = await db.update(adRules).set({ name, spec, mode, updatedAt: new Date() }).where(and(eq(adRules.id, id.data), eq(adRules.clientId, c.id))).returning({ id: adRules.id });
    if (!row) back(c.id, { error: "That rule no longer exists." });
  } else await db.insert(adRules).values({ clientId: c.id, name, spec, mode, createdBy: u.name ?? u.email ?? "Team" });
  back(c.id, { ok: `Saved “${name}”. ${mode === "off" ? "It is off until you turn it on." : mode === "watch" ? `It notes what it catches every morning and changes nothing.${wanted === "on" ? " An owner or admin can turn it on." : ""}` : "It checks every morning and asks for your approval."}` });
}

export async function setRuleModeAction(fd: FormData) {
  const mode = modeOf(fd.get("mode"));
  await requirePermission(mode === "on" ? "publish_content" : "edit_content");
  const c = await clientOf(fd.get("clientId")), id = z.uuid().safeParse(fd.get("id"));
  if (!c || !id.success) redirect("/ads/rules?error=Rule+not+found.");
  const [row] = await db.update(adRules).set({ mode, updatedAt: new Date() }).where(and(eq(adRules.id, id.data), eq(adRules.clientId, c.id))).returning({ name: adRules.name });
  back(c.id, row ? { ok: `“${row.name}” is ${mode === "off" ? "off" : mode === "watch" ? "on watch only" : "on. Changes wait in Ad changes for approval"}.` } : { error: "That rule no longer exists." });
}

export async function deleteRuleAction(fd: FormData) {
  await requirePermission("delete_content");
  const c = await clientOf(fd.get("clientId")), id = z.uuid().safeParse(fd.get("id"));
  if (!c || !id.success) redirect("/ads/rules?error=Rule+not+found.");
  await db.delete(adRules).where(and(eq(adRules.id, id.data), eq(adRules.clientId, c.id)));
  back(c.id, { ok: "Rule deleted. Changes it already asked for stay in Ad changes." });
}

export async function runRulesNowAction(fd: FormData) {
  await requirePermission("edit_content");
  const c = await clientOf(fd.get("clientId"));
  if (!c) redirect("/ads/rules?error=Client+not+found.");
  const r = await runAdRules(c);
  back(c.id, r.error ? { error: `Not fully checked. ${r.error}` } : { ok: r.caught ? `Caught ${r.caught}. ${r.drafted ? `${r.drafted} waiting in Ad changes for approval.` : "Nothing needs approval."}` : "Checked. Nothing new caught." });
}
