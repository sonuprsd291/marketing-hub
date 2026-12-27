/** Pure rules for posting to Meta: which errors are worth another try, and what they mean in plain words. */
export type PlatformName = "facebook" | "instagram" | "linkedin";
export const PLATFORM_LABEL: Record<PlatformName, string> = { facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn" };
export const NEEDED_PERMISSIONS: Record<"facebook" | "instagram", string[]> = {
  facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
  instagram: ["instagram_basic", "instagram_content_publish", "pages_read_engagement"],
};
/** Minutes before each further try. After these the post is marked failed. */
export const RETRY_MINUTES = [4, 10, 20];
export const LOCK_MINUTES = 10;
/** Longest wait for Meta to process a video, over all runs. */
export const PROCESS_MINUTES = 60;

/** The platform said no, with a sentence a person can act on. Trying the same thing again would not help. */
export class Refused extends Error {}
/** Meta is still working on the file. Not a failed try: the next run carries on where this one stopped. */
export class StillWorking extends Error {}
/** Something passed that may work again in a few minutes. */
export class Temporary extends Error {}

export type Verdict = { kind: "temporary" | "refused" | "permission"; text: string };
type Shape = { name?: string; message?: string; status?: number; code?: number; subcode?: number; transient?: boolean };

/** Removes anything that must not be stored or shown: links (they can be signed) and tokens. */
export const cleanText = (v: string) => v.replace(/https?:\/\/\S+/gi, "[link]").replace(/EAA\w+/g, "[hidden]").replace(/^\[\w+\] \d+: /, "").replace(/^\(#\d+\)\s*/, "").replace(/\s+/g, " ").trim().slice(0, 200);
const sentence = (v: string) => (/[.!?]$/.test(v) ? v : `${v}.`);

const CODES: [number[], (p: string) => string][] = [
  [[2207026], (p) => `${p} did not accept the video. Its format is not supported.`],
  [[2207009, 36003], (p) => `${p} did not accept the picture. Its shape must be between 4:5 (tall) and 1.91:1 (wide).`],
  [[2207004, 36000], (p) => `${p} did not accept the picture. It must be smaller than 8 MB.`],
  [[2207005, 36001], (p) => `${p} did not accept the picture. It must be a JPEG.`],
  [[2207010, 36004], (p) => `${p} did not accept the text. It is too long.`],
  [[2207042], (p) => `${p} has reached its daily limit for posts sent by apps. Approve this post again tomorrow.`],
  [[2207050], (p) => `The ${p} account is restricted. Open the ${p} app and follow what it asks for.`],
  [[2207051, 368], (p) => `${p} blocked this action to protect its community. Open ${p} and check the account.`],
  [[2207028], (p) => `${p} did not accept the carousel. It needs 2 to 10 pictures.`],
  [[1363040], (p) => `${p} did not accept the video. Its shape must be between 16:9 and 9:16.`],
  [[1363127], (p) => `${p} did not accept the video. It must be at least 540 × 960 pixels.`],
  [[1363128], (p) => `${p} did not accept the video. It must be 3 to 90 seconds long.`],
  [[1363129], (p) => `${p} did not accept the video. It must have 24 to 60 frames per second.`],
  [[506], (p) => `${p} refused the post because the same text was posted just before.`],
];
/** Plain sentence for a Meta error number, or null when it is not one we know. */
export const codeText = (platform: PlatformName, ...codes: (number | undefined)[]) => { const hit = CODES.find(([list]) => codes.some((c) => c !== undefined && list.includes(c))); return hit ? hit[1](PLATFORM_LABEL[platform]) : null; };

const PASSING = new Set([-2, -1, 1, 2, 4, 17, 32, 341, 613, 9007, 9004]);
const PASSING_SUB = new Set([2207001, 2207003, 2207006, 2207008, 2207020, 2207027, 2207032, 2207052, 2207053]);

export function verdict(platform: PlatformName, error: unknown): Verdict {
  const p = PLATFORM_LABEL[platform], e = (error ?? {}) as Shape;
  if (error instanceof Refused) return { kind: "refused", text: error.message };
  if (error instanceof Temporary) return { kind: "temporary", text: error.message };
  if (e.status === undefined) {
    // fetch() throws TypeError for a broken connection and TimeoutError/AbortError when time ran out.
    if (["TimeoutError", "AbortError", "TypeError"].includes(e.name ?? "")) return { kind: "temporary", text: `${p} did not answer in time.` };
    return { kind: "refused", text: sentence(cleanText(e.message ?? "") || `${p} did not accept the post`) };
  }
  const known = codeText(platform, e.subcode, e.code);
  if (known) return { kind: "refused", text: known };
  if (e.code === 190 || e.code === 102) return { kind: "refused", text: "The Hub's sign-in to Meta has ended. Connect Meta again in Settings → Connections." };
  if (PASSING_SUB.has(e.subcode ?? 0) || PASSING.has(e.code ?? 0) || e.transient || e.status >= 500 || e.status === 429) return { kind: "temporary", text: `${p} had a problem on its side.` };
  if (e.code === 3 || e.code === 10 || (e.code !== undefined && e.code >= 200 && e.code <= 299)) return { kind: "permission", text: `${p} did not allow the Hub to post on this account.` };
  const detail = cleanText(e.message ?? "");
  return { kind: "refused", text: detail ? `${p} did not accept the post: ${sentence(detail)}` : `${p} did not accept the post.` };
}

export const permissionText = (platform: PlatformName, missing: string[]) => missing.length
  ? `${PLATFORM_LABEL[platform]} needs the Meta permission${missing.length > 1 ? "s" : ""} ${missing.join(", ")}. Add ${missing.length > 1 ? "them" : "it"} to the Hub's Meta connection in Settings.`
  : `${PLATFORM_LABEL[platform]} did not allow the Hub to post on this account. Check that the Hub's Meta user may create content on this Page.`;

/** One line for the whole post: where it is live, then what went wrong. */
export function outcomeText(done: PlatformName[], problems: string[]) {
  return `${done.length ? `Posted on ${done.map((p) => PLATFORM_LABEL[p]).join(" and ")}. ` : ""}${problems.join(" ")}`.trim();
}
export const httpsLink = (v: unknown): string | null => (typeof v === "string" && /^https:\/\/\S+$/.test(v) ? v : null);
