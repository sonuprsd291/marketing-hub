import { createHash } from "node:crypto";
import type { PostKind, PostStatus } from "./db/schema";

/** Pure rules for posts with files (Content Hub hand-over): limits, which files fit which kind, times in India, statuses. */
export const POST_KINDS = ["reel", "carousel", "picture", "story", "text"] as const;
export const POST_FILE_TYPES = ["image/jpeg", "video/mp4"] as const;
export type PostFileType = (typeof POST_FILE_TYPES)[number];
const MB = 1024 * 1024;
export const FILE_LIMIT: Record<PostFileType, number> = { "image/jpeg": 8 * MB, "video/mp4": 300 * MB };
/** Instagram's own limit for a Story video (Meta docs, IG User Media). */
const IG_STORY_VIDEO = 100 * MB;
export const UPLOAD_SECONDS = 30 * 60;
export const KEEP_UNUSED_DAYS = 7;

export function uploadProblem(a: { content_type: string; size: number; sha256: string }): string | null {
  if (!(POST_FILE_TYPES as readonly string[]).includes(a.content_type)) return "Only JPEG pictures (image/jpeg) and MP4 videos (video/mp4) can be sent.";
  if (!Number.isInteger(a.size) || a.size <= 0) return "The file is empty.";
  const video = a.content_type === "video/mp4";
  if (a.size > FILE_LIMIT[a.content_type as PostFileType]) return video ? "This video is larger than 300 MB. Send a smaller file." : "This picture is larger than 8 MB. Send a smaller file.";
  if (!/^[0-9a-f]{64}$/i.test(a.sha256)) return "sha256 must be 64 hex characters.";
  return null;
}

/** The real type from the first bytes, so a renamed file cannot slip through. */
export function sniffPostFile(head: Uint8Array): PostFileType | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 8 && String.fromCharCode(...head.slice(4, 8)) === "ftyp") return "video/mp4";
  return null;
}

export type FileFact = { role: "media" | "cover"; type: string; size: number };
const isVideo = (f: FileFact) => f.type === "video/mp4";

/** The kind the files make when the sender did not say. */
export function guessKind(files: FileFact[]): PostKind | null {
  const main = files.filter((f) => f.role === "media");
  if (!main.length) return null;
  if (main.length === 1) return isVideo(main[0]) ? "reel" : "picture";
  return "carousel";
}

/** Why these files cannot be this kind of post, or null when they fit. */
export function kindProblem(kind: PostKind, files: FileFact[], platforms: string[]): string | null {
  const main = files.filter((f) => f.role === "media"), covers = files.filter((f) => f.role === "cover"), videos = main.filter(isVideo).length;
  if (kind !== "reel" && covers.length) return "Only a Reel can have a cover picture.";
  if (kind === "reel") {
    if (main.length !== 1 || videos !== 1) return "A Reel needs exactly 1 video.";
    if (covers.length > 1) return "A Reel can have only 1 cover picture.";
    if (covers.some(isVideo)) return "The cover of a Reel must be a picture.";
  }
  if (kind === "carousel" && (videos || main.length < 2 || main.length > 10)) return "A carousel needs 2 to 10 pictures and no videos.";
  if (kind === "picture" && (videos || main.length !== 1)) return "A picture post needs exactly 1 picture.";
  if (kind === "story") {
    if (main.length < 1 || main.length > 10) return "A Story needs 1 to 10 files.";
    if (platforms.includes("instagram") && main.some((f) => isVideo(f) && f.size > IG_STORY_VIDEO)) return "Instagram takes Story videos of up to 100 MB. Send a smaller video.";
  }
  if (kind === "text") {
    if (main.length) return "A text post cannot have files.";
    if (platforms.some((p) => p !== "facebook")) return "A text post can go to Facebook only.";
  }
  if (main.length && platforms.includes("linkedin")) return "Posts with these files can go to Facebook and Instagram only.";
  return null;
}

// ─── Times: always India, whatever the server's own time zone is ───
/** "2027-01-05" + "10:30" in Asia/Kolkata, or null when that day or time does not exist. */
export function indiaTime(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00+05:30`);
  return Number.isNaN(d.getTime()) || indiaInput(d) !== `${date}T${time}` ? null : d;
}
/** Value for a datetime-local field, in India time. */
export const indiaInput = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 16) : "");
export const fromIndiaInput = (v: string) => { const [d, t] = v.split("T"); return indiaTime(d ?? "", (t ?? "").slice(0, 5)); };
const WORDS = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
/** "Tue, 5 Jan 2027, 10:30 am (India time)" */
export const indiaWords = (d: Date) => `${WORDS.format(d)} (India time)`;
/** A minute of grace, for a time picked just now. */
export const timePassed = (d: Date, now = new Date()) => d.getTime() < now.getTime() - 60000;

/** Fingerprint of what the approver sees. If the post was replaced meanwhile, the approval is refused. */
export const postVersion = (p: { content: string; platforms: string[]; imageUrl: string | null; link: string | null; kind: string | null; media: { id: string; role: string }[] }) =>
  createHash("sha256").update(JSON.stringify([p.content, [...p.platforms].sort(), p.imageUrl, p.link, p.kind, p.media.map((m) => [m.id, m.role])])).digest("hex").slice(0, 16);

/** The Hub's statuses in the words Content Hub knows. A Hub draft is a post waiting for approval. */
export const outsideStatus = (s: PostStatus) => (s === "draft" ? "needs_approval" : s);
