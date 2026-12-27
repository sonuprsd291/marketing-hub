import "server-only";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, contentHubItems, contentIdeas, contentRequests, type ContentIdea } from "./db";
import { hubLink, kindOfFormat, realDay, type HubKind, type HubStage } from "./content-hub-rules";
import type { SocialIdeaData } from "./social-ideas";

export class HubLinkProblem extends Error {}
export type HubItemIn = { ref: string; kind: HubKind; title: string; stage: HubStage; date?: string; link?: string };
export type HubTaken = { id: string; ref: string };

/**
 * One call for both directions. Content Hub sends its whole list for a client, which replaces the last one, and says which
 * requests it has put in its calendar. It gets back the requests that are still open. Safe to repeat.
 */
export async function syncContentHub(clientId: string, items: HubItemIn[], taken: HubTaken[]) {
  const byRef = new Map(items.map((x) => [x.ref, x]));
  return db.transaction(async (tx) => {
    // Two calls for one client wait for each other, so a list is never half old and half new.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`content-hub:${clientId}`}, 0))`);
    for (const t of taken) await tx.update(contentRequests).set({ status: "taken", itemRef: t.ref, takenAt: new Date() }).where(and(eq(contentRequests.clientId, clientId), eq(contentRequests.id, t.id), eq(contentRequests.status, "open")));
    const refs = [...byRef.keys()];
    await tx.delete(contentHubItems).where(and(eq(contentHubItems.clientId, clientId), refs.length ? notInArray(contentHubItems.ref, refs) : undefined));
    if (refs.length) await tx.insert(contentHubItems).values([...byRef.values()].map((x) => ({ clientId, ref: x.ref, kind: x.kind, title: x.title.slice(0, 200), stage: x.stage, day: realDay(x.date), link: hubLink(x.link), seenAt: new Date() })))
      .onConflictDoUpdate({ target: [contentHubItems.clientId, contentHubItems.ref], set: { kind: sql`excluded.kind`, title: sql`excluded.title`, stage: sql`excluded.stage`, day: sql`excluded.day`, link: sql`excluded.link`, seenAt: sql`excluded.seen_at` } });
    const open = await tx.select().from(contentRequests).where(and(eq(contentRequests.clientId, clientId), eq(contentRequests.status, "open"))).orderBy(asc(contentRequests.createdAt)).limit(50);
    return { items: refs.length, requests: open.map((r) => ({ id: r.id, kind: r.kind, topic: r.topic, note: r.note, date: r.day })) };
  });
}

export async function askContentHub(a: { clientId: string; kind: HubKind; topic: string; note?: string; day?: string | null; by: string }) {
  const topic = a.topic.trim().slice(0, 200);
  if (!topic) throw new HubLinkProblem("Write what the content is about.");
  if (a.day && !realDay(a.day)) throw new HubLinkProblem("Choose a real date.");
  const [r] = await db.insert(contentRequests).values({ clientId: a.clientId, kind: a.kind, topic, note: (a.note ?? "").trim().slice(0, 1000), day: realDay(a.day), createdBy: a.by }).returning();
  return r;
}

/** Sends one social idea to Content Hub. Asking twice makes one request. */
export async function askForIdea(idea: ContentIdea, by: string) {
  const d = idea.data as SocialIdeaData, note = [d.hook && `Hook: ${d.hook}`, d.angle, d.visual && `Visual: ${d.visual}`].filter(Boolean).join("\n").slice(0, 1000);
  await db.insert(contentRequests).values({ clientId: idea.clientId, kind: kindOfFormat(d.format), topic: idea.title.slice(0, 200), note, day: realDay(d.date), ideaId: idea.id, createdBy: by }).onConflictDoNothing({ target: contentRequests.ideaId });
  await db.update(contentIdeas).set({ status: "approved", data: { ...idea.data, asked: true } }).where(eq(contentIdeas.id, idea.id));
}

/** Only a request that was not collected yet can be taken back. Its idea is open again. */
export async function cancelRequest(clientId: string, id: string) {
  const [gone] = await db.delete(contentRequests).where(and(eq(contentRequests.id, id), eq(contentRequests.clientId, clientId), eq(contentRequests.status, "open"))).returning();
  if (!gone) throw new HubLinkProblem("Content Hub already has this request. Archive it there.");
  if (gone.ideaId) await db.update(contentIdeas).set({ status: "new", data: sql`${contentIdeas.data} - 'asked'` }).where(and(eq(contentIdeas.id, gone.ideaId), inArray(contentIdeas.status, ["approved"])));
}
