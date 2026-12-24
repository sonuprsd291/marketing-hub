import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, mediaUploads, type Client } from "./db";
import { getSetting, setSetting } from "./settings";
import { aiJson, brandContext } from "./ai";
import { learnedContext } from "./ai-learning";
import { cleanBrand, clampSeconds, mediaIdsOf, STUDIO_LIMITS, type StudioBrand, type StudioDesign, type StudioKind } from "./studio-rules";

export const STUDIO_BRAND_PREFIX = "studio_brand:";
export async function studioBrand(c: Pick<Client, "id" | "name">): Promise<StudioBrand> {
  try { return cleanBrand(JSON.parse((await getSetting(STUDIO_BRAND_PREFIX + c.id)) ?? "{}"), c.name); } catch { return cleanBrand({}, c.name); }
}
export const saveStudioBrand = (clientId: string, b: StudioBrand) => setSetting(STUDIO_BRAND_PREFIX + clientId, JSON.stringify(b));

/** A design may only use files uploaded for the same client. */
export async function assertOwnMedia(clientId: string, d: Partial<StudioDesign>) {
  const ids = mediaIdsOf(d);
  if (!ids.length) return;
  const rows = await db.select({ id: mediaUploads.id }).from(mediaUploads).where(and(eq(mediaUploads.clientId, clientId), inArray(mediaUploads.id, ids)));
  if (rows.length !== ids.length) throw new Error("A photo or logo is no longer available. Remove it and add it again.");
}

export type StudioCopy = { title: string; caption: string; cta: string; scenes: { headline: string; sub: string; seconds: number }[] };
/** Words for a graphic or a short video, from the brief and the client's profile. Nothing is saved: the person sees it in the editor first. */
export async function writeStudioCopy(c: Client, kind: StudioKind, brief: string, count: number): Promise<StudioCopy> {
  const n = kind === "graphic" ? 1 : count;
  const raw = await aiJson<Record<string, unknown>>(
    `You are a social media manager and art director. Write the words for ${kind === "graphic" ? "ONE social graphic" : `a short silent video of exactly ${n} scenes: scene 1 is the hook, the middle scenes each make one point, the last scene closes`}.
On-screen text is read in seconds: headline 3-9 words, sub at most 16 words (may be empty). cta 2-4 words. ${kind === "video" ? "seconds: 2 to 5 per scene, enough to read it twice. " : ""}
caption: the post text that goes with it, 40-120 words, hook first, one call to action, 3-6 relevant hashtags at the end.
title: a short internal name. Use only the supplied brand facts: never invent offers, prices, numbers, reviews or claims. Plain words, no emojis on screen.
Return JSON {"title","caption","cta","scenes":[{"headline","sub","seconds"}]}.`,
    `${brandContext(c)}\n\nBrief: ${brief}${await learnedContext(c.id, "social_post")}`, 1800, { feature: "Content studio" });
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const scenes = (Array.isArray(raw?.scenes) ? raw.scenes as Record<string, unknown>[] : []).slice(0, n)
    .map((x) => ({ headline: s(x?.headline, STUDIO_LIMITS.headline), sub: s(x?.sub, STUDIO_LIMITS.sub), seconds: clampSeconds(x?.seconds) })).filter((x) => x.headline);
  if (!scenes.length) throw new Error("The AI answer had no usable text. Try again, or add more detail to the brief.");
  return { title: s(raw.title, STUDIO_LIMITS.title), caption: s(raw.caption, STUDIO_LIMITS.caption), cta: s(raw.cta, STUDIO_LIMITS.cta), scenes };
}
