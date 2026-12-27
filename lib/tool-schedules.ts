import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, settings } from "./db";
import { localDay, monday, shiftDay } from "./editorial-policy";
import { AUTOPILOT_TZ } from "./seo-autopilot-policy";
import { getSetting } from "./settings";
import { capital, changedSchedule, cycleOf, parseSchedules, runDue, scheduleText, toolDef, type ToolId, type ToolSchedule, type ToolSchedules } from "./tool-schedule-rules";

/** One place for "does this tool run, and when" (Settings → Tools & schedules). Per-client switches still decide for whom. */
const KEY = "tool_schedules";
export const getSchedules = async (): Promise<ToolSchedules> => parseSchedules(await getSetting(KEY));
export const getSchedule = async (id: ToolId): Promise<ToolSchedule> => (await getSchedules())[id];
/** "Every Monday from 9:00", ready to show. */
export const scheduleLine = async (id: ToolId) => capital(scheduleText(id, await getSchedule(id)));

export async function saveSchedule(id: ToolId, raw: unknown): Promise<ToolSchedule> {
  return db.transaction(async (tx) => {
    // Locked, so two people saving different tools at once can't undo each other.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${KEY}))`);
    const [row] = await tx.select().from(settings).where(eq(settings.key, KEY));
    const all = parseSchedules(row?.value), { day, hour } = indiaNow();
    // Tools inside the 7:00 data sync start with the next one, so a change made later in the day counts from tomorrow.
    const next = changedSchedule(id, all[id], raw, toolDef(id).hour === 7 && hour >= 7 ? shiftDay(day, 1) : day);
    const value = JSON.stringify({ ...all, [id]: next });
    await tx.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    return next;
  });
}

/** Today's date and hour in India. */
export function indiaNow(now = new Date()) {
  return { day: localDay(now, AUTOPILOT_TZ), hour: Number(new Intl.DateTimeFormat("en-GB", { timeZone: AUTOPILOT_TZ, hour: "2-digit", hourCycle: "h23" }).format(now)) };
}
/** The run of this tool that should happen now (its scheduled date), or null. */
export async function toolRunDue(id: ToolId, now = new Date()): Promise<string | null> {
  const { day, hour } = indiaNow(now);
  return runDue(id, await getSchedule(id), day, hour);
}
/** The run whose results count as this week's: the one scheduled since Monday, else Monday itself (nothing ran yet). */
export async function currentCycle(id: ToolId, now = new Date()): Promise<string> {
  const { day } = indiaNow(now), week = monday(day), cycle = cycleOf(await getSchedule(id), day);
  return cycle && cycle > week ? cycle : week;
}

const claimKey = (id: ToolId) => `tool_run:${id}`;
/** Takes one run for this process. False when another run already took it. */
export async function claimRun(id: ToolId, cycle: string): Promise<boolean> {
  const rows = await db.insert(settings).values({ key: claimKey(id), value: cycle })
    .onConflictDoUpdate({ target: settings.key, set: { value: cycle }, setWhere: sql`${settings.value} is distinct from ${cycle}` }).returning({ key: settings.key });
  return rows.length > 0;
}
/** Gives a run back when it could not start or failed, so the next check tries again. */
export const releaseRun = (id: ToolId, cycle: string) => db.delete(settings).where(and(eq(settings.key, claimKey(id)), eq(settings.value, cycle)));
