import "server-only";
import { createHash } from "node:crypto";
import { generateVAPIDKeys, sendNotification, type PushSubscription, type RequestOptions } from "web-push";
import { and, asc, eq } from "drizzle-orm";
import { db, pushDevices, settings, users } from "./db";
import { seal, open } from "./secret-box";
import { isPushService, type PushMessage } from "./notify-rules";

/** The Hub's own push keys, made on first use. The private key is sealed; the browser gets the public one. */
const KEYS = "push_keys", KEYS_PURPOSE = "push-keys", DEVICE_PURPOSE = "push-device", MAX_DEVICES = 10;
type Keys = { publicKey: string; privateKey: string };

export async function pushKeys(): Promise<Keys> {
  const read = async () => (await db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEYS)))[0]?.value;
  let saved = await read();
  if (!saved) {
    // Two requests at once: the first one saved wins, and both read that one back.
    await db.insert(settings).values({ key: KEYS, value: seal(KEYS_PURPOSE, JSON.stringify(generateVAPIDKeys())) }).onConflictDoNothing();
    saved = await read();
  }
  return JSON.parse(open(KEYS_PURPOSE, saved!)) as Keys;
}

const hash = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");

export async function saveDevice(user: { userId: string; sessionVersion: number }, sub: PushSubscription, label: string): Promise<string> {
  const row = { userId: user.userId, secret: seal(DEVICE_PURPOSE, JSON.stringify(sub)), label, sessionVersion: user.sessionVersion };
  const [d] = await db.insert(pushDevices).values({ ...row, endpointHash: hash(sub.endpoint) }).onConflictDoUpdate({ target: pushDevices.endpointHash, set: row }).returning({ id: pushDevices.id });
  const all = await db.select({ id: pushDevices.id }).from(pushDevices).where(eq(pushDevices.userId, user.userId)).orderBy(asc(pushDevices.createdAt));
  for (const old of all.filter((x) => x.id !== d.id).slice(0, Math.max(0, all.length - MAX_DEVICES))) await removeDevice(user.userId, old.id);
  return d.id;
}
export const removeDevice = (userId: string, id: string) => db.delete(pushDevices).where(and(eq(pushDevices.id, id), eq(pushDevices.userId, userId)));
export const forgetDevice = (id: string) => db.delete(pushDevices).where(eq(pushDevices.id, id));

/** Devices of people who can still sign in, added since their last "sign out everywhere". */
export const activeDevices = (userId?: string) => db.select({ id: pushDevices.id, userId: pushDevices.userId, label: pushDevices.label, secret: pushDevices.secret, createdAt: pushDevices.createdAt, role: users.role, prefs: users.notifications })
  .from(pushDevices).innerJoin(users, eq(users.id, pushDevices.userId))
  .where(and(eq(users.active, true), eq(users.sessionVersion, pushDevices.sessionVersion), userId ? eq(pushDevices.userId, userId) : undefined)).orderBy(asc(pushDevices.createdAt));

export type Transport = (sub: PushSubscription, payload: string, options: RequestOptions) => Promise<unknown>;

/** Sends one message to one device. "gone" = the browser unsubscribed, and the device was removed. Errors never carry the device's address. */
export async function sendTo(device: { id: string; secret: string }, m: PushMessage, transport: Transport = sendNotification): Promise<"sent" | "gone"> {
  const sub = JSON.parse(open(DEVICE_PURPOSE, device.secret)) as PushSubscription;
  if (!isPushService(sub.endpoint)) throw new Error("unknown push service");
  const app = process.env.APP_URL ?? "";
  try {
    await transport(sub, JSON.stringify(m), { TTL: 86400, timeout: 10000, vapidDetails: { subject: app.startsWith("https://") ? app : "mailto:hub@example.com", ...(await pushKeys()) } });
    return "sent";
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) { await forgetDevice(device.id); return "gone"; }
    throw new Error(status ? `push service answered ${status}` : "push service could not be reached");
  }
}
