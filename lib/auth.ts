import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { eq, count } from "drizzle-orm";
import { db, users } from "./db";

export const SESSION_COOKIE = "mh_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET must be set (min 16 chars)");
  return new TextEncoder().encode(s);
}

export async function createSession(user: { id: string; email: string }) {
  const token = await new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return { userId: payload.sub as string, email: payload.email as string };
  } catch {
    return null;
  }
}

export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/**
 * Verify credentials. If no users exist yet, the first login matching
 * ADMIN_EMAIL / ADMIN_PASSWORD creates the admin account.
 */
export async function verifyLogin(email: string, password: string) {
  const normalized = email.trim().toLowerCase();
  const user = await db.query.users.findFirst({ where: eq(users.email, normalized) });
  if (user) {
    return (await bcrypt.compare(password, user.passwordHash)) ? user : null;
  }
  const [{ value: total }] = await db.select({ value: count() }).from(users);
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (total === 0 && adminEmail && normalized === adminEmail && password === process.env.ADMIN_PASSWORD) {
    const [created] = await db
      .insert(users)
      .values({ email: normalized, name: "Admin", passwordHash: await bcrypt.hash(password, 10) })
      .returning();
    return created;
  }
  return null;
}
