import "server-only";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db, authAttempts } from "./db";

const WINDOW_MS = 15 * 60 * 1000;
type Kind = "login" | "reset" | "register";
export type ThrottleKey = { key: string; max: number };

/** Per-account keys are strict; per-IP keys are looser so one shared address can't lock everyone out. */
export const throttleKeys = (email: string, ip: string | null): ThrottleKey[] => [
  { key: `email:${email}`, max: 5 },
  ...(ip ? [{ key: `ip:${ip}`, max: 20 }] : []),
];

/** True when any key already has its maximum number of attempts inside the last 15 minutes. */
export async function isThrottled(kind: Kind, keys: ThrottleKey[]) {
  const since = new Date(Date.now() - WINDOW_MS);
  for (const { key, max } of keys) {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(authAttempts).where(and(eq(authAttempts.kind, kind), eq(authAttempts.key, key), gt(authAttempts.at, since)));
    if ((row?.n ?? 0) >= max) return true;
  }
  return false;
}

export async function recordAttempt(kind: Kind, keys: ThrottleKey[]) {
  if (!keys.length) return;
  await db.insert(authAttempts).values(keys.map(({ key }) => ({ kind, key })));
  // Opportunistic cleanup keeps the table small without needing a scheduled job.
  if (Math.random() < 0.05) await db.delete(authAttempts).where(lt(authAttempts.at, new Date(Date.now() - 24 * 60 * 60 * 1000))).catch(() => {});
}

export async function clearAttempts(kind: Kind, keys: ThrottleKey[]) {
  if (!keys.length) return;
  await db.delete(authAttempts).where(and(eq(authAttempts.kind, kind), inArray(authAttempts.key, keys.map((k) => k.key))));
}
