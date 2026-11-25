import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db, users, passwordResetTokens } from "./db";
import { sendEmail } from "./email";
import { escapeHtml } from "./html";
import { agencyName } from "./settings";
import { validatePassword } from "./permissions";

export const RESET_TTL_MS = 60 * 60 * 1000;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Creates a single-use reset link and emails it. Never reveals whether the address has an account:
 * unknown, inactive or undeliverable accounts simply return without sending anything.
 */
export async function requestPasswordReset(rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  if (!email || !base) {
    if (!base) console.error("Password reset skipped: APP_URL is not set, so a safe link cannot be built.");
    return;
  }
  const user = await db.query.users.findFirst({ where: sql`lower(${users.email}) = ${email}` });
  if (!user || !user.active) return;
  const token = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    // Only the newest link works.
    await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
    await tx.insert(passwordResetTokens).values({ userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) });
  });
  const link = `${base}/reset-password/${token}`;
  const agency = await agencyName();
  try {
    await sendEmail({
      to: user.email,
      subject: `Reset your ${agency} password`,
      text: `We received a request to reset your password. Open this link within 1 hour:\n\n${link}\n\nIf you didn't ask for this, ignore this email — your password stays the same.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px"><h2>Reset your password</h2><p>We received a request to reset your ${escapeHtml(agency)} password. This link works once and expires in 1 hour.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Choose a new password</a></p><p style="color:#6b7280;font-size:13px">If you didn't ask for this, ignore this email — your password stays the same.</p></div>`,
    });
  } catch (e) {
    console.error("Password reset email failed:", e instanceof Error ? e.message : e);
  }
}

/** The account a reset link belongs to, or null when the link is unknown, used or expired. */
export async function resetLinkOwner(token: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await db
    .select({ email: users.email })
    .from(passwordResetTokens)
    .innerJoin(users, eq(users.id, passwordResetTokens.userId))
    .where(and(eq(passwordResetTokens.tokenHash, hashToken(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date()), eq(users.active, true)))
    .limit(1);
  return row ?? null;
}

/** Sets the new password, signs out every existing session and burns the link. Throws a user-readable Error. */
export async function completePasswordReset(token: string, password: string) {
  validatePassword(password);
  const passwordHash = await bcrypt.hash(password, 12);
  const ok = await db.transaction(async (tx) => {
    // Atomic claim: only one request can flip usedAt from null.
    const [claimed] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.tokenHash, hashToken(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
      .returning({ userId: passwordResetTokens.userId });
    if (!claimed) return false;
    const [user] = await tx
      .update(users)
      .set({ passwordHash, sessionVersion: sql`${users.sessionVersion}+1` })
      .where(and(eq(users.id, claimed.userId), eq(users.active, true)))
      .returning({ id: users.id });
    if (!user) return false;
    await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt), ne(passwordResetTokens.tokenHash, hashToken(token))));
    return true;
  });
  if (!ok) throw new Error("This reset link is invalid or has expired. Request a new one.");
}
