"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { inArray } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getKeywordDataConfig, saveKeywordDataConfig } from "@/lib/keyword-data-config";
import { setSerpTracking } from "@/lib/keyword-data";
import { getPaidAutopilot, paidPlatforms, savePaidAutopilot } from "@/lib/paid-autopilot";
import { PLATFORMS, platformOn, withPlatform } from "@/lib/paid-platforms";
import { getTrendSettings, saveTrendSettings } from "@/lib/social-trends";
import { saveEmailSwitch } from "@/lib/notify-settings";
import { saveSchedule } from "@/lib/tool-schedules";
import { isTool, scheduleText, toolDef, type ToolId } from "@/lib/tool-schedule-rules";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const all = (fd: FormData, k: string) => fd.getAll(k).map(String);

/** Per-client switch of the tools that have one. Only clients whose switch was shown and changed are written. */
async function saveClients(id: ToolId, fd: FormData) {
  const shown = all(fd, "shown").filter((x) => /^[0-9a-f-]{36}$/i.test(x)), on = new Set(all(fd, "client"));
  if (!shown.length) return;
  const platform = PLATFORMS.find((p) => p.tool === id)?.id;
  for (const c of await db.select().from(clients).where(inArray(clients.id, shown))) {
    const want = on.has(c.id);
    if (id === "rankings") { if (c.serpTracking !== want) await setSerpTracking(c.id, want); }
    else if (platform) { const v = await getPaidAutopilot(c.id); if (platformOn(v, platform) !== want) await savePaidAutopilot(c.id, withPlatform(v, platform, want, paidPlatforms(c).map((p) => p.id))); }
    else if (id === "social_ideas") { const v = await getTrendSettings(c.id); if (v.weekly !== want) await saveTrendSettings(c.id, { ...v, weekly: want }); }
  }
}

/** Saves one tool: its switch, how often, its day, and its own settings. Owner/admin only. */
export async function saveTool(fd: FormData) {
  await requirePermission("manage_settings");
  const id = f(fd, "tool");
  if (!isTool(id)) redirect(`/settings/tools?${new URLSearchParams({ error: "Unknown tool" })}`);
  const t = toolDef(id);
  let msg: { ok: string } | { error: string };
  try {
    if (id === "rankings") {
      // saveKeywordDataConfig keeps every figure within its allowed range.
      const prev = await getKeywordDataConfig(), n = (k: string, was: number) => (f(fd, k) === "" ? was : Number(f(fd, k)));
      await saveKeywordDataConfig({ ...prev, monthlyCapUsd: n("monthlyCapUsd", prev.monthlyCapUsd), clientCapUsd: n("clientCapUsd", prev.clientCapUsd), depth: n("depth", prev.depth), otherEveryDays: n("otherEveryDays", prev.otherEveryDays), device: f(fd, "device") === "desktop" ? "desktop" : "mobile" });
    }
    if (id === "weekly_emails") for (const e of ["seo", "paid", "social"] as const) await saveEmailSwitch(e, all(fd, "email").includes(e));
    await saveClients(id, fd);
    const s = await saveSchedule(id, { on: f(fd, "on") === "on", every: f(fd, "every"), days: all(fd, "day").filter(Boolean).map(Number), date: Number(f(fd, "date")) });
    const text = scheduleText(id, s);
    msg = { ok: s.on ? `${t.label} saved: ${text}${text.includes(":") ? " India time" : ""}.` : `${t.label} is off for all clients.` };
  } catch (e) { msg = { error: `${t.label} was not saved: ${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}` }; }
  revalidatePath("/", "layout");
  redirect(`/settings/tools?${new URLSearchParams(msg)}#${id}`);
}
