import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { db, clients, creatorCollabs, creatorMessages, settings, users } from "./db";
import { CollabError, approveMessage, draftMessages, saveCollabs, waitingMessages, type Send } from "./creator-collabs";
import { creatorUsername } from "./creator-search-rules";
import { setSetting } from "./settings";
import { REVIEWER, REVIEW_SENDS, REVIEW_SUBJECT, forTestCreator, openReview, reviewEnds, reviewTokenFits, type ReviewLogin } from "./meta-review-rules";

/* Meta's app reviewers sign in here: one client, one test creator, one page. They have no row in `users`, so getSession() never knows them and every other page, action and API stays closed. */

const KEY = "meta_review_login", COOKIE = "mh_review", HOURS = 12;
const secret = () => { const s = process.env.AUTH_SECRET; if (!s || s.length < 16) throw new Error("AUTH_SECRET must be set (min 16 chars)"); return new TextEncoder().encode(s); };
/** Read fresh every time (not through the cached getSetting), so ending the login takes effect at once. */
export const reviewLogin = async () => openReview((await db.query.settings.findFirst({ where: eq(settings.key, KEY) }))?.value ?? null);

/** Makes a new login and ends the old one. The password is returned once and only its hash is kept. */
export async function createReviewLogin(a: { email: string; clientId: string; creator: string }, by: string) {
  const email = z.email().safeParse(a.email.trim().toLowerCase()), id = z.uuid().safeParse(a.clientId), creator = creatorUsername(a.creator);
  if (!email.success) throw new CollabError("Enter a valid email.");
  if (!creator) throw new CollabError("Enter the test creator’s Instagram username.");
  const c = id.success ? await db.query.clients.findFirst({ where: and(eq(clients.id, id.data), eq(clients.active, true)) }) : null;
  if (!c) throw new CollabError("Choose a client.");
  const [taken] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email.data}`);
  if (taken) throw new CollabError("A team member already uses this email. Use another one.");
  const inPlan = await db.query.creatorCollabs.findFirst({ where: and(eq(creatorCollabs.clientId, c.id), eq(creatorCollabs.username, creator)) });
  if (!inPlan) await saveCollabs(c, [{ username: creator }], by);
  const password = randomBytes(15).toString("base64url"), endsAt = reviewEnds();
  await setSetting(KEY, JSON.stringify({ id: randomUUID(), email: email.data, passwordHash: await bcrypt.hash(password, 12), clientId: c.id, creator, endsAt } satisfies ReviewLogin));
  return { email: email.data, password, endsAt };
}
/** Moves the end to a year from now. The email, password and anyone signed in stay as they are. An ended login stays ended. */
export async function extendReviewLogin() {
  const saved = (await db.query.settings.findFirst({ where: eq(settings.key, KEY) }))?.value, r = openReview(saved ?? null);
  if (!saved || !r) throw new CollabError("There is no active review login to extend.");
  // Only the row just read is changed, so a login ended or replaced meanwhile isn't brought back.
  const done = await db.update(settings).set({ value: JSON.stringify({ ...r, endsAt: reviewEnds() } satisfies ReviewLogin) }).where(and(eq(settings.key, KEY), eq(settings.value, saved))).returning({ key: settings.key });
  if (!done.length) throw new CollabError("The review login just changed. Reload the page and try again.");
}
export const endReviewLogin = () => db.delete(settings).where(eq(settings.key, KEY));

/** The reviewer's login when both match, else null and the normal team sign-in goes on. */
export async function checkReviewLogin(email: string, password: string): Promise<ReviewLogin | null> {
  const r = await reviewLogin();
  return r && r.email === email.trim().toLowerCase() && (await bcrypt.compare(password, r.passwordHash)) ? r : null;
}
export async function startReview(r: ReviewLogin) {
  const token = await new SignJWT({ rid: r.id }).setProtectedHeader({ alg: "HS256" }).setSubject(REVIEW_SUBJECT).setIssuedAt().setExpirationTime(`${HOURS}h`).sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/review", maxAge: HOURS * 3600 });
}
export async function leaveReview() { (await cookies()).delete({ name: COOKIE, path: "/review" }); }

/** The reviewer's login and its one client, or the sign-in page. */
export const requireReviewAccess = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value, r = token ? await reviewLogin() : null;
  const payload = token && r ? await jwtVerify(token, secret(), { algorithms: ["HS256"] }).then((x) => x.payload, () => null) : null;
  const c = r && payload && reviewTokenFits(payload, r) ? await db.query.clients.findFirst({ where: and(eq(clients.id, r.clientId), eq(clients.active, true)) }) : null;
  if (!r || !c) redirect("/login");
  return { r, c };
});

export const reviewMessages = async (r: ReviewLogin) => forTestCreator(await waitingMessages([r.clientId]), r);

export async function reviewDraft(r: ReviewLogin, text: string) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, r.clientId) });
  if (!c) throw new CollabError("Client not found.");
  await draftMessages(c, [{ username: r.creator, text }], REVIEWER);
}
/** Sends one waiting message, only ever to the test creator. */
export async function reviewSend(r: ReviewLogin, id: string, meta?: Send) {
  if (!(await reviewMessages(r)).some((x) => x.m.id === id)) throw new CollabError("Message not found.");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(creatorMessages).where(and(eq(creatorMessages.decidedBy, REVIEWER), gt(creatorMessages.decidedAt, new Date(Date.now() - 86400000))));
  if (n >= REVIEW_SENDS) throw new CollabError("The daily limit for test messages is reached. Try again tomorrow.");
  return approveMessage(id, REVIEWER, meta);
}
