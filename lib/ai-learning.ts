import "server-only";
import { and, desc, eq, gt } from "drizzle-orm";
import { db, aiFeedback, clients } from "./db";
import { getSetting, setSetting } from "./settings";
import { aiJson } from "./ai";
import { aiFeatureOn } from "./ai-features";
import { clip, outcomeOf, lessonsBlock, lessonsPrompt, parseLessons, needsRebuild, FEEDBACK_TEXT_MAX, LESSONS_SYSTEM, LEARN_FEATURES, type LearnFeature, type Lessons, type Outcome } from "./ai-learning-rules";

const key = (clientId: string) => `ai_lessons:${clientId}`;
type Store = Partial<Record<LearnFeature, Lessons>>;

async function readStore(clientId: string): Promise<Store> {
  try { return JSON.parse((await getSetting(key(clientId))) ?? "{}") as Store; } catch { return {}; }
}

/** Records what the team did with an AI draft. Never throws: learning must not block an approval. */
export async function recordFeedback(f: { clientId: string; feature: LearnFeature; outcome: Outcome; aiText: string; finalText?: string; note?: string | null }) {
  try {
    if (!f.aiText.trim()) return;
    await db.insert(aiFeedback).values({ clientId: f.clientId, feature: f.feature, outcome: f.outcome, aiText: f.aiText.slice(0, FEEDBACK_TEXT_MAX), finalText: (f.finalText ?? "").slice(0, FEEDBACK_TEXT_MAX), note: f.note ? clip(f.note, 300) : null });
  } catch (e) { console.error("AI feedback not saved:", e instanceof Error ? e.message : e); }
}

/** The lessons block to add to a prompt for this client and kind of draft ("" when there is nothing to learn from yet). */
export async function learnedContext(clientId: string, feature: LearnFeature): Promise<string> {
  try {
    const [store, recent] = await Promise.all([
      readStore(clientId),
      db.select().from(aiFeedback).where(and(eq(aiFeedback.clientId, clientId), eq(aiFeedback.feature, feature))).orderBy(desc(aiFeedback.createdAt)).limit(6),
    ]);
    const block = lessonsBlock(store[feature], recent);
    return block ? `\n\n${block}` : "";
  } catch { return ""; }
}

/** Weekly: turns new decisions into short rules per client and kind of draft (light model, capped). One client's failure never stops the rest. */
export async function buildLessons(maxCalls = 30): Promise<{ built: number; errors: string[] }> {
  if (!(await aiFeatureOn("learning"))) return { built: 0, errors: [] };
  const list = await db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.active, true));
  let built = 0;
  const errors: string[] = [];
  for (const c of list) {
    const store = await readStore(c.id);
    let changed = false;
    for (const feature of Object.keys(LEARN_FEATURES) as LearnFeature[]) {
      if (built >= maxCalls) break;
      const since = store[feature]?.at ? new Date(store[feature]!.at) : new Date(0);
      const fresh = await db.select({ id: aiFeedback.id }).from(aiFeedback).where(and(eq(aiFeedback.clientId, c.id), eq(aiFeedback.feature, feature), gt(aiFeedback.createdAt, since))).limit(20);
      if (!needsRebuild(store[feature], fresh.length)) continue;
      const rows = await db.select().from(aiFeedback).where(and(eq(aiFeedback.clientId, c.id), eq(aiFeedback.feature, feature))).orderBy(desc(aiFeedback.createdAt)).limit(15);
      try {
        const rules = parseLessons(await aiJson<unknown>(LESSONS_SYSTEM, `Brand: ${c.name}\n${lessonsPrompt(feature, rows, store[feature])}`, 600, { light: true, feature: "AI lessons", timeoutMs: 60000 }));
        built++;
        if (rules.length) { store[feature] = { rules, at: new Date().toISOString(), from: rows.length }; changed = true; }
      } catch (e) { errors.push(`${c.name}/${feature}: ${e instanceof Error ? e.message.slice(0, 100) : "failed"}`); }
    }
    if (changed) await setSetting(key(c.id), JSON.stringify(store));
  }
  return { built, errors };
}

/** For the client page: what the AI has learned so far. */
export async function lessonsFor(clientId: string): Promise<{ feature: LearnFeature; label: string; lessons: Lessons }[]> {
  const store = await readStore(clientId);
  return (Object.keys(LEARN_FEATURES) as LearnFeature[]).filter((f) => store[f]?.rules.length).map((f) => ({ feature: f, label: LEARN_FEATURES[f], lessons: store[f]! }));
}
export async function clearLessons(clientId: string, feature: LearnFeature) {
  const store = await readStore(clientId);
  delete store[feature];
  await setSetting(key(clientId), JSON.stringify(store));
}

/** A person approved or deleted an AI social draft: compare with what the AI first wrote. */
export async function recordSocialFeedback(post: { clientId: string; source: string; content: string; status: string; results: Record<string, unknown> | null }, decision: "approve" | "delete") {
  const original = typeof post.results?.aiOriginal === "string" ? post.results.aiOriginal : post.source === "ai" ? post.content : "";
  if (post.source !== "ai" || !original || post.status !== "draft") return;
  await recordFeedback({ clientId: post.clientId, feature: "social_post", outcome: decision === "delete" ? "rejected" : outcomeOf(original, post.content), aiText: original, finalText: decision === "delete" ? "" : post.content });
}
