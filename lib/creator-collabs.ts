import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, clients, creatorCollabs, creatorMessages, type Client, type CreatorCollab } from "./db";
import { creatorUsername, withoutContacts } from "./creator-search-rules";
import { AD_PERMISSIONS, COLLAB_STAGES, OPEN_MESSAGES, isDay, isHttp, isMonth, messageBlock, nextStep, sendProblem, stageAfterSend, type AdPermission, type CollabStage } from "./creator-collab-rules";
import { ApiError } from "./integrations/http";
import { metaCreators, sendCreatorMessage } from "./integrations/meta-creators";
import { creatorToken } from "./creator-login";
import { CreatorLoginError } from "./creator-login-rules";
import { taskToday } from "./tasks";

/* Creator collaborations: used by the Creators page and the Claude connector alike. */

/** A problem the person can fix; its text is shown as it is. */
export class CollabError extends Error {}
export const thisMonth = () => taskToday().slice(0, 7);

export type CollabInput = {
  username: string; month?: string; stage?: string; followers?: number | null; reason?: string | null; product?: string | null; deliverables?: string | null; brief?: string | null;
  fee?: number | null; paid?: boolean; reel_date?: string | null; draft_url?: string | null; post_url?: string | null; ad_permission?: string; ad_id?: string | null; note?: string | null;
};
const text = (v: string | null | undefined, max: number) => (v === undefined ? undefined : withoutContacts(v?.trim() || undefined)?.slice(0, max) ?? null);

function values(a: CollabInput) {
  const link = (v: string | null | undefined, what: string) => { if (v && !isHttp(v)) throw new CollabError(`The ${what} must be a full link starting with https://.`); return v === undefined ? undefined : v || null; };
  if (a.stage !== undefined && !(COLLAB_STAGES as readonly string[]).includes(a.stage)) throw new CollabError("Unknown stage.");
  if (a.ad_permission !== undefined && !(AD_PERMISSIONS as readonly string[]).includes(a.ad_permission)) throw new CollabError("Unknown ad permission.");
  if (a.reel_date && !isDay(a.reel_date)) throw new CollabError("Give the reel date as YYYY-MM-DD.");
  if (a.fee != null && !(a.fee >= 0 && a.fee <= 1e9)) throw new CollabError("The fee must be a number, 0 or more.");
  return {
    stage: a.stage as CollabStage | undefined, followers: a.followers, reason: text(a.reason, 500), product: text(a.product, 200), deliverables: text(a.deliverables, 300), brief: text(a.brief, 4000), fee: a.fee, paid: a.paid,
    reelDate: a.reel_date === undefined ? undefined : a.reel_date || null, draftUrl: link(a.draft_url, "draft link"), postUrl: link(a.post_url, "reel link"), adPermission: a.ad_permission as AdPermission | undefined, adId: a.ad_id === undefined ? undefined : a.ad_id?.trim() || null, note: text(a.note, 1000),
  };
}

/** Adds creators to a month, or updates them: only the fields given change. All or nothing. */
export async function saveCollabs(c: Client, list: CollabInput[], by: string) {
  const ready = list.map((a) => {
    const username = creatorUsername(a.username), month = a.month ?? thisMonth();
    if (!username) throw new CollabError(`“${a.username}” is not an Instagram username.`);
    if (!isMonth(month)) throw new CollabError("Give the month as YYYY-MM.");
    return { username, month, v: Object.fromEntries(Object.entries(values(a)).filter(([, x]) => x !== undefined)) as Partial<typeof creatorCollabs.$inferInsert> };
  });
  return db.transaction(async (tx) => {
    const out: { username: string; month: string; created: boolean; id: string }[] = [];
    for (const { username, month, v } of ready) {
      const [r] = await tx.insert(creatorCollabs).values({ clientId: c.id, username, month, createdBy: by, ...v })
        .onConflictDoUpdate({ target: [creatorCollabs.clientId, creatorCollabs.username, creatorCollabs.month], set: { ...v, updatedAt: new Date() } }).returning({ id: creatorCollabs.id, created: sql<boolean>`(xmax = 0)` });
      out.push({ username, month, created: r.created, id: r.id });
    }
    return out;
  });
}

type Sent = { waiting: number; sent30: number; lastSent: string | null };
/** Messages per creator, counted over all of a client's months: Meta's limit is per creator, not per plan. */
async function sentTo(rows: Pick<CreatorCollab, "clientId" | "username">[]): Promise<(r: Pick<CreatorCollab, "clientId" | "username">) => Sent> {
  if (!rows.length) return () => ({ waiting: 0, sent30: 0, lastSent: null });
  const got = await db.select({
    clientId: creatorCollabs.clientId, username: creatorCollabs.username,
    waiting: sql<number>`count(*) filter (where ${inArray(creatorMessages.status, OPEN_MESSAGES)})::int`,
    sent30: sql<number>`count(*) filter (where ${creatorMessages.status} = 'sent' and ${creatorMessages.sentAt} > now() - interval '30 days')::int`,
    lastSent: sql<string | null>`(max(${creatorMessages.sentAt}) at time zone 'Asia/Kolkata')::date::text`,
  }).from(creatorMessages).innerJoin(creatorCollabs, eq(creatorMessages.collabId, creatorCollabs.id))
    .where(and(inArray(creatorCollabs.clientId, [...new Set(rows.map((r) => r.clientId))]), inArray(creatorCollabs.username, [...new Set(rows.map((r) => r.username))]))).groupBy(creatorCollabs.clientId, creatorCollabs.username);
  const map = new Map(got.map((g) => [`${g.clientId}:${g.username}`, g]));
  return (r) => map.get(`${r.clientId}:${r.username}`) ?? { waiting: 0, sent30: 0, lastSent: null };
}

/** Creators of a month (or every month), each with the next step. */
export async function listCollabs(clientIds: string[] | null, a: { month?: string; stage?: CollabStage } = {}) {
  const rows = await db.select({ c: creatorCollabs, client: clients.name, currency: clients.currency }).from(creatorCollabs).innerJoin(clients, eq(creatorCollabs.clientId, clients.id))
    .where(and(eq(clients.active, true), clientIds ? inArray(creatorCollabs.clientId, clientIds) : undefined, a.month ? eq(creatorCollabs.month, a.month) : undefined, a.stage ? eq(creatorCollabs.stage, a.stage) : undefined))
    .orderBy(asc(clients.name), desc(creatorCollabs.month), asc(creatorCollabs.reelDate), asc(creatorCollabs.username)).limit(500);
  const of = await sentTo(rows.map((r) => r.c)), today = taskToday();
  return rows.map((r) => { const messages = of(r.c); return { ...r, messages, next: nextStep(r.c, messages, today) }; });
}

/** Messages that need a person: to approve, or to sort out after a failed send. */
export const waitingMessages = (clientIds: string[] | null) =>
  db.select({ m: creatorMessages, c: creatorCollabs, client: clients.name }).from(creatorMessages).innerJoin(creatorCollabs, eq(creatorMessages.collabId, creatorCollabs.id)).innerJoin(clients, eq(creatorCollabs.clientId, clients.id))
    .where(and(eq(clients.active, true), inArray(creatorMessages.status, OPEN_MESSAGES), clientIds ? inArray(creatorCollabs.clientId, clientIds) : undefined)).orderBy(asc(creatorMessages.createdAt)).limit(100);

/** Saves message drafts. Nothing is sent. The creator must be in the plan already (the newest month is used). */
export async function draftMessages(c: Client, list: { username: string; text: string }[], by: string) {
  const names = list.map((x) => { const u = creatorUsername(x.username); if (!u) throw new CollabError(`“${x.username}” is not an Instagram username.`); return u; });
  if (new Set(names).size !== names.length) throw new CollabError("One message per creator at a time.");
  const rows = await db.select().from(creatorCollabs).where(and(eq(creatorCollabs.clientId, c.id), inArray(creatorCollabs.username, names))).orderBy(desc(creatorCollabs.month));
  const of = await sentTo(rows);
  const ready = names.map((username, i) => {
    const row = rows.find((r) => r.username === username), body = list[i].text.trim();
    if (!row) throw new CollabError(`@${username} is not in ${c.name}'s creator plan yet. Add them first.`);
    if (!body || body.length > 1000) throw new CollabError("A message needs 1 to 1,000 characters.");
    if (/\[[^\]]*\]|\{\{/.test(body)) throw new CollabError(`The message to @${username} still has a blank to fill in, like [name].`);
    const s = of(row), why = s.waiting ? "A message to them is already waiting." : messageBlock(row.stage, s.sent30);
    if (why) throw new CollabError(`@${username}: ${why}`);
    return { collabId: row.id, text: body, createdBy: by };
  });
  const saved = await db.insert(creatorMessages).values(ready).returning({ id: creatorMessages.id });
  return saved.map((s, i) => ({ id: s.id, creator: names[i], text: ready[i].text }));
}

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new CollabError("That message id is not valid.");
  const [r] = await db.select({ m: creatorMessages, c: creatorCollabs, client: clients }).from(creatorMessages).innerJoin(creatorCollabs, eq(creatorMessages.collabId, creatorCollabs.id)).innerJoin(clients, eq(creatorCollabs.clientId, clients.id)).where(eq(creatorMessages.id, id));
  if (!r) throw new CollabError("Message not found.");
  return r;
}
async function markSent(id: string, c: CreatorCollab, by: string, via: "meta" | "hand") {
  await db.transaction(async (tx) => {
    await tx.update(creatorMessages).set({ status: "sent", sentVia: via, sentAt: new Date(), decidedBy: by, decidedAt: new Date(), error: null }).where(eq(creatorMessages.id, id));
    await tx.update(creatorCollabs).set({ stage: stageAfterSend(c.stage), updatedAt: new Date() }).where(eq(creatorCollabs.id, c.id));
  });
}

export type Send = { token: typeof creatorToken; find: typeof metaCreators; send: typeof sendCreatorMessage };
const META: Send = { token: creatorToken, find: metaCreators, send: sendCreatorMessage };

/** A person approved this message: send it. Claimed first, so two approvals can never send it twice. */
export async function approveMessage(id: string, by: string, meta: Send = META): Promise<{ status: "sent" | "failed" | "unsure"; error: string | null }> {
  const { m, c, client } = await load(id);
  if (!["draft", "failed"].includes(m.status)) throw new CollabError(m.status === "sent" ? "This message was already sent." : "This message can't be sent now. Check the Instagram partnership folder first.");
  const why = messageBlock(c.stage, (await sentTo([c]))(c).sent30);
  if (why) throw new CollabError(why);
  if (!client.instagramAccountId || !client.facebookPageId) throw new CollabError(`${client.name} needs both its Instagram account and its Facebook Page connected.`);
  const [mine] = await db.update(creatorMessages).set({ status: "sending", decidedBy: by, decidedAt: new Date(), error: null }).where(and(eq(creatorMessages.id, id), inArray(creatorMessages.status, ["draft", "failed"]))).returning({ id: creatorMessages.id });
  if (!mine) throw new CollabError("Someone else is sending this message.");
  const stop = async (status: "failed" | "unsure", error: string) => { await db.update(creatorMessages).set({ status, error }).where(eq(creatorMessages.id, id)); return { status, error }; };

  let token: string, to: string | undefined;
  try {
    token = await meta.token(client.facebookPageId);
    to = (await meta.find(client.instagramAccountId, token, { username: c.username, fields: "messaging_id,is_paid_partnership_messages_enabled" })).data?.[0]?.messaging_id;
  } catch (e) { return stop("failed", e instanceof CreatorLoginError ? e.message : e instanceof ApiError ? sendProblem(e.code, e.subcode, e.message) : "Could not reach Meta. Nothing was sent; try again."); }
  if (!to) return stop("failed", "Meta gives no way to message this creator: they haven't joined the creator marketplace, have over 250,000 followers or switched brand messages off. Send it by hand or by email, then mark it as sent.");
  try { await meta.send(client.facebookPageId, token, to, m.text); }
  // Only a clear "no" from Meta means nothing went out. A timeout or server error may have sent it, so a person checks before anything is sent again.
  catch (e) { return e instanceof ApiError && e.status >= 400 && e.status < 500 ? stop("failed", sendProblem(e.code, e.subcode, e.message)) : stop("unsure", "Meta didn't confirm. Check the Instagram partnership folder: mark it as sent, or put it back to draft."); }
  await markSent(id, c, by, "meta");
  return { status: "sent", error: null };
}

/** reject = drop it; sent_by_hand = a person sent it outside the Hub; back_to_draft = it did not go out. */
export async function settleMessage(id: string, what: "reject" | "sent_by_hand" | "back_to_draft", by: string) {
  const { m, c } = await load(id);
  if (!OPEN_MESSAGES.includes(m.status)) throw new CollabError(`This message is already ${m.status}.`);
  if (m.status === "sending" && Date.now() - (m.decidedAt?.getTime() ?? 0) < 120000) throw new CollabError("This message is being sent. Try again in two minutes.");
  if (what === "sent_by_hand") await markSent(id, c, by, "hand");
  else await db.update(creatorMessages).set({ status: what === "reject" ? "rejected" : "draft", decidedBy: by, decidedAt: new Date(), error: null }).where(eq(creatorMessages.id, id));
  return { id, creator: c.username, status: what === "reject" ? "rejected" : what === "sent_by_hand" ? "sent" : "draft" };
}
