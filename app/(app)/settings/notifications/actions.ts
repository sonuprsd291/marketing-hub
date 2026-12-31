"use server";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { db, users } from "@/lib/db";
import { deviceLabel, isNotifyEmail, isNotifyFeature, isPushService } from "@/lib/notify-rules";
import { saveEmailSwitch } from "@/lib/notify-settings";
import { activeDevices, pushKeys, removeDevice, saveDevice, sendTo } from "@/lib/push";
import { PUSH_COOKIE } from "@/lib/push-cookie";

type Result = { ok: true } | { ok: false; error: string };
const Sub = z.object({ endpoint: z.string().max(2000).refine(isPushService), keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{16,32}=*$/) }) });

export async function setPushFeature(id: string, on: boolean): Promise<Result> {
  const user = await requirePermission("edit_profile");
  if (!isNotifyFeature(id)) return { ok: false, error: "Unknown notification." };
  await db.update(users).set({ notifications: sql`${users.notifications} || ${JSON.stringify({ [id]: on === true })}::jsonb` }).where(eq(users.id, user.userId));
  return { ok: true };
}

export async function setEmailFeature(id: string, on: boolean): Promise<Result> {
  await requirePermission("manage_settings");
  if (!isNotifyEmail(id)) return { ok: false, error: "Unknown email." };
  await saveEmailSwitch(id, on === true);
  return { ok: true };
}

/** The key a browser needs to subscribe; null when it can't be read. */
export async function pushPublicKey(): Promise<string | null> {
  await requirePermission("edit_profile");
  return pushKeys().then((k) => k.publicKey, () => null);
}

/** Called when push is turned on, and again after each sign-in so the device follows the person using it. */
export async function registerDevice(raw: unknown): Promise<Result> {
  const user = await requirePermission("edit_profile"), sub = Sub.safeParse(raw);
  if (!sub.success) return { ok: false, error: "This browser's push service isn't supported. Try Chrome, Edge, Firefox or Safari." };
  const id = await saveDevice(user, sub.data, deviceLabel((await headers()).get("user-agent") ?? ""));
  (await cookies()).set(PUSH_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { ok: true };
}

export async function removePushDevice(id: string | null): Promise<Result> {
  const user = await requirePermission("edit_profile"), jar = await cookies(), current = jar.get(PUSH_COOKIE)?.value, target = id ?? current;
  if (target && z.uuid().safeParse(target).success) await removeDevice(user.userId, target);
  if (target === current) jar.delete(PUSH_COOKIE);
  revalidatePath("/settings");
  return { ok: true };
}

export async function sendTestPush(): Promise<Result> {
  const user = await requirePermission("edit_profile"), current = (await cookies()).get(PUSH_COOKIE)?.value;
  const device = (await activeDevices(user.userId)).find((d) => d.id === current);
  if (!device) return { ok: false, error: "This device isn't registered. Turn push off and on again." };
  try {
    const r = await sendTo(device, { title: "Notifications are working", body: "This is a test from the Marketing Hub.", url: "/settings?tab=notifications", tag: "test" });
    return r === "sent" ? { ok: true } : { ok: false, error: "This device had stopped accepting notifications. Turn push off and on again." };
  } catch (e) { return { ok: false, error: `Could not send: ${e instanceof Error ? e.message : "unknown error"}.` }; }
}
