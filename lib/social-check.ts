import { riskyClaims } from "./ad-copy-check";
import { kindProblem, type FileFact } from "./post-rules";
import type { PostKind } from "./db/schema";

/** Pure pre-publish checks for one social post. "block" stops scheduling or publishing; "warn" is advice. */
export type PostIssue = { level: "block" | "warn"; code: string; message: string };
export type PostInput = { content: string; platforms: string[]; imageUrl?: string | null; link?: string | null; kind?: PostKind | null; files?: FileFact[] };
export type PostContext = { facebookPageId?: string | null; instagramAccountId?: string | null; linkedinOrgId?: string | null; banned?: string[] };

const LIMITS: Record<string, number> = { facebook: 63206, instagram: 2200, linkedin: 3000 };
const MAX_HASHTAGS = 30;

export function parseBanned(raw: string | null | undefined): string[] {
  return (raw ?? "").split(/[\n,]/).map((w) => w.trim().toLowerCase()).filter(Boolean);
}

export function checkPost(post: PostInput, ctx: PostContext = {}): PostIssue[] {
  const out: PostIssue[] = [];
  const add = (level: PostIssue["level"], code: string, message: string) => out.push({ level, code, message });
  const text = post.content ?? "";
  if (!text.trim()) add("block", "empty", "Post text is empty");
  for (const p of post.platforms) {
    const max = LIMITS[p];
    if (max && text.length > max) add("block", "too_long", `Text is ${text.length} characters; ${p} allows ${max}`);
  }
  if (post.platforms.includes("instagram")) {
    if (!post.imageUrl && !post.files?.length) add("block", "needs_image", "Instagram needs an image");
    if ((text.match(/#\w+/g) ?? []).length > MAX_HASHTAGS) add("block", "hashtags", `Instagram allows at most ${MAX_HASHTAGS} hashtags`);
    if (!ctx.instagramAccountId) add("block", "no_instagram", "No Instagram account connected for this client");
  }
  if (post.platforms.includes("linkedin") && !ctx.linkedinOrgId) add("block", "no_linkedin", "No LinkedIn page linked for this client (Client setup → Leads & listings)");
  if (post.platforms.includes("facebook") && !ctx.facebookPageId) add("block", "no_facebook", "No Facebook Page connected for this client");
  if (post.files?.some((f) => f.type === "missing")) add("block", "file_gone", "A file of this post is no longer stored. Send the post again from Content Hub");
  else if (post.kind && (post.files?.length || (post.kind === "text" && !post.imageUrl))) { const why = kindProblem(post.kind, post.files ?? [], post.platforms); if (why) add("block", "files", why); }
  if (post.imageUrl && !/^https:\/\//i.test(post.imageUrl)) add("block", "image_url", "Image URL must be a public https link");
  if (post.link && !/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(post.link)) add("block", "bad_link", "Link is not a valid web address");
  const lower = text.toLowerCase();
  for (const w of ctx.banned ?? []) if (w && lower.includes(w)) add("block", "banned", `Contains a word this client does not allow: “${w}”`);
  for (const why of new Set(riskyClaims(text))) add("warn", "claim", why);
  if (post.platforms.length === 0) add("block", "no_platform", "Pick at least one platform");
  return out;
}

export const blockers = (issues: PostIssue[]) => issues.filter((i) => i.level === "block");

/** Plain-text summary of blockers, for error messages. */
export const blockerText = (issues: PostIssue[]) => blockers(issues).map((i) => i.message).join("; ");

/**
 * Picks a posting time. Preference order: the best past hour (by engagement, needs 3+ results),
 * else 10:00. Walks forward day by day, skipping slots within 3 hours of an existing post.
 */
export function suggestSlot(existing: Date[], from: Date, bestHour?: number | null, tz = 0): Date {
  const hour = bestHour ?? 10;
  const day = new Date(from);
  day.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i < 60; i++) {
    const slot = new Date(day.getTime() + i * 86400000);
    slot.setUTCHours(hour, 0, 0, 0);
    slot.setTime(slot.getTime() - tz * 60000);
    if (slot <= from) continue;
    if (existing.every((e) => Math.abs(e.getTime() - slot.getTime()) >= 3 * 3600000 && !sameDay(e, slot))) return slot;
  }
  return new Date(from.getTime() + 86400000);
}
const sameDay = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);

/** Days in [start, start+days) with no scheduled post. */
export function calendarGaps(scheduled: Date[], start: Date, days: number): string[] {
  const have = new Set(scheduled.map((d) => d.toISOString().slice(0, 10)));
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    if (!have.has(d)) out.push(d);
  }
  return out;
}

/** Best posting hour (UTC-offset adjusted) from published posts with engagement, or null with too little data. */
export function bestHour(samples: { at: Date; score: number }[], tz = 0): number | null {
  if (samples.length < 3) return null;
  const by = new Map<number, number[]>();
  for (const s of samples) {
    const h = new Date(s.at.getTime() + tz * 60000).getUTCHours();
    by.set(h, [...(by.get(h) ?? []), s.score]);
  }
  let best: number | null = null, top = -1;
  for (const [h, v] of by) {
    const avg = v.reduce((a, b) => a + b, 0) / v.length;
    if (avg > top) { top = avg; best = h; }
  }
  return best;
}
