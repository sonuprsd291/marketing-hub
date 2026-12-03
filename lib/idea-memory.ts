import "server-only";
import { and, eq, gte, inArray, or } from "drizzle-orm";
import { db, contentIdeas } from "@/lib/db";
import { IDEA_MEMORY_DAYS } from "@/lib/idea-dedupe";

/** Ideas a new suggestion must not repeat: everything still open, plus anything done or dismissed in the last 90 days. */
export function knownIdeas(clientId: string) {
  const since = new Date(Date.now() - IDEA_MEMORY_DAYS * 86400000);
  return db.select({ type: contentIdeas.type, title: contentIdeas.title, data: contentIdeas.data }).from(contentIdeas)
    .where(and(eq(contentIdeas.clientId, clientId), or(inArray(contentIdeas.status, ["new", "approved"]), gte(contentIdeas.createdAt, since))));
}
