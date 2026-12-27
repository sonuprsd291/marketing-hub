import type { PostKind } from "./db/schema";
import { cleanText, codeText, httpsLink, verdict, PLATFORM_LABEL, PROCESS_MINUTES, Refused, StillWorking, Temporary } from "./social-publish-rules";

/*
 * Posting to Instagram and Facebook, step by step, following Meta's documentation (read December 2026):
 *   Instagram: Content Publishing, IG User Media / Media Publish / Content Publishing Limit, IG Container, error codes.
 *   Facebook:  Pages API Posts, Page Photos (multi-photo posts), Reels Publishing, Page Stories, Video Thumbnails.
 * Every step is saved before the next one, so a run that is cut off is carried on, never started over.
 * `sentAt` is saved before the one call that makes a post public. If it is set and there is no id, the answer was
 * lost: Meta is asked whether the post is live before anything is sent again.
 */
export type Frame = {
  container?: string; children?: string[]; photos?: string[]; video?: string; uploaded?: boolean; finished?: boolean; cover?: boolean;
  sentAt?: string; id?: string; url?: string | null;
};
export type Work = { frames: Frame[]; since?: string; note?: string };
export type MetaFile = { url: string; video: boolean };
export type MetaPost = { kind: PostKind | null; text: string; link: string | null; files: MetaFile[]; cover: { url: string; bytes: () => Promise<Buffer> } | null };
export type MetaApi = {
  get<T>(path: string, params?: Record<string, string>): Promise<T>;
  post<T>(path: string, params: Record<string, string>): Promise<T>;
  /** Tells Meta to fetch the video from fileUrl into an upload session. */
  upload(uploadUrl: string, fileUrl: string): Promise<{ success?: boolean }>;
  thumbnail(videoId: string, picture: Buffer): Promise<unknown>;
};
export type Run = {
  api: MetaApi; account: string; work: Work;
  /** Saves the work and renews the lock. Throws when another run took over. */
  save(): Promise<void>;
  /** When this run must stop waiting (ms). */
  deadline: number;
  now?: () => number; sleep?: (ms: number) => Promise<void>;
};
export type Live = { id: string; ids: string[]; url: string | null };
type Meta = "facebook" | "instagram";

const now = (r: Run) => (r.now ?? Date.now)();
const WAITS = [2, 3, 5, 10, 15, 20, 30];

/** Waits a little longer each round; when this run is out of time, the next run carries on. */
async function pause(r: Run, round: number, platform: Meta) {
  r.work.since ??= new Date(now(r)).toISOString();
  if (now(r) - Date.parse(r.work.since) > PROCESS_MINUTES * 60000) { delete r.work.since; throw new Refused(`${PLATFORM_LABEL[platform]} took too long to process the file.`); }
  const ms = WAITS[Math.min(round, WAITS.length - 1)] * 1000;
  if (now(r) + ms > r.deadline) { await r.save(); throw new StillWorking(); }
  await (r.sleep ?? ((t) => new Promise((done) => setTimeout(done, t))))(ms);
  await r.save(); // keeps the lock
}

/** The call that makes the post public. */
async function send<T>(r: Run, f: Frame, platform: Meta, fn: () => Promise<T>): Promise<T> {
  f.sentAt ??= new Date(now(r)).toISOString();
  await r.save();
  try { return await fn(); }
  catch (e) {
    if (verdict(platform, e).kind !== "temporary") { delete f.sentAt; await r.save(); }
    throw e;
  }
}
/** "Is it live already?" If Meta cannot say, nothing is sent again. */
async function ask<T>(platform: Meta, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch { throw new Temporary(`${PLATFORM_LABEL[platform]} did not confirm whether the post went out.`); }
}
const since = (f: Frame) => Date.parse(f.sentAt!) - 120000;
const same = (a: string | undefined, b: string) => (a ?? "").replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
const frames = (r: Run, n: number) => { while (r.work.frames.length < n) r.work.frames.push({}); return r.work.frames.slice(0, n); };
const result = (list: Frame[]): Live => ({ id: list[0].id!, ids: list.map((f) => f.id!), url: list.find((f) => f.url)?.url ?? null });

// ─── Instagram ──────────────────────────────────────────
type Container = { status_code?: string; status?: string };
type IgMedia = { id: string; caption?: string; permalink?: string; timestamp?: string };

export async function publishInstagram(r: Run, post: MetaPost): Promise<Live> {
  const story = post.kind === "story", list = frames(r, story ? post.files.length : 1);
  if (!post.files.length) throw new Refused("Instagram needs a picture or a video.");
  const open = list.filter((f) => !f.id);
  if (open.some((f) => !f.container)) await dailyLimit(r, open.length);
  for (const [i, f] of list.entries()) if (!f.id) await igUnit(r, f, story ? { ...post, files: [post.files[i]] } : post, story);
  return result(list);
}

async function dailyLimit(r: Run, needed: number) {
  let q: { quota_usage?: number; config?: { quota_total?: number } } | undefined;
  try { q = (await r.api.get<{ data?: (typeof q)[] }>(`${r.account}/content_publishing_limit`, { fields: "quota_usage,config" })).data?.[0]; } catch { return; /* Meta checks it again when publishing */ }
  if (q?.config?.quota_total && (q.quota_usage ?? 0) + needed > q.config.quota_total) throw new Refused(codeText("instagram", 2207042)!);
}

const dropContainers = (f: Frame) => { delete f.container; delete f.children; delete f.sentAt; };

async function igUnit(r: Run, f: Frame, post: MetaPost, story: boolean) {
  const make = async (params: Record<string, string>) => (await r.api.post<{ id: string }>(`${r.account}/media`, params)).id;
  if (f.sentAt && f.container) {
    const s = await ask("instagram", () => r.api.get<Container>(f.container!, { fields: "status_code" }));
    if (s.status_code === "PUBLISHED") return igFound(r, f, post.text, story);
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") dropContainers(f);
  }
  if (!f.container) {
    const file = post.files[0];
    if (post.files.length > 1) {
      f.children ??= [];
      for (let i = f.children.length; i < post.files.length; i++) { f.children.push(await make({ image_url: post.files[i].url, is_carousel_item: "true" })); await r.save(); }
      for (const id of f.children) await igReady(r, f, id, false);
      f.container = await make({ media_type: "CAROUSEL", children: f.children.join(","), caption: post.text });
    } else if (story) f.container = await make({ media_type: "STORIES", ...(file.video ? { video_url: file.url } : { image_url: file.url }) });
    else if (file.video) f.container = await make({ media_type: "REELS", video_url: file.url, caption: post.text, share_to_feed: "true", ...(post.cover ? { cover_url: post.cover.url } : {}) });
    else f.container = await make({ image_url: file.url, caption: post.text });
    await r.save();
  }
  if (await igReady(r, f, f.container, post.files[0].video) === "published") return igFound(r, f, post.text, story);
  f.id = (await send(r, f, "instagram", () => r.api.post<{ id: string }>(`${r.account}/media_publish`, { creation_id: f.container! }))).id;
  delete r.work.since;
  await r.save(); // the id first: whatever happens next, this one is never posted again
  try { f.url = httpsLink((await r.api.get<IgMedia>(f.id, { fields: "permalink" })).permalink); await r.save(); } catch { /* the link is a bonus */ }
}

/** Instagram must finish with a file before it can be published. */
async function igReady(r: Run, f: Frame, id: string, video: boolean): Promise<"ready" | "published"> {
  for (let round = 0; ; round++) {
    const s = await r.api.get<Container>(id, { fields: "status_code,status" });
    if (!s.status_code || s.status_code === "FINISHED") return "ready";
    if (s.status_code === "PUBLISHED") return "published";
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") {
      dropContainers(f); await r.save();
      const code = Number(/\b(2207\d{3})\b/.exec(s.status ?? "")?.[1]);
      if (s.status_code === "EXPIRED" || (code && verdict("instagram", { status: 400, subcode: code }).kind === "temporary")) throw new Temporary("Instagram had a problem with the file.");
      throw new Refused(codeText("instagram", code || undefined) ?? `Instagram did not accept the ${video ? "video" : "picture"}.`);
    }
    await pause(r, round, "instagram");
  }
}

/** The container says it is published, but the answer with the id was lost: look the post up. */
async function igFound(r: Run, f: Frame, text: string, story: boolean) {
  const known = new Set(r.work.frames.flatMap((x) => x.id ?? []));
  let hit: IgMedia | undefined;
  try {
    const l = await r.api.get<{ data?: IgMedia[] }>(`${r.account}/${story ? "stories" : "media"}`, { fields: "id,caption,permalink,timestamp", limit: "25" });
    hit = (l.data ?? []).filter((m) => !known.has(m.id) && (story || same(m.caption, text)) && (!f.sentAt || !m.timestamp || Date.parse(m.timestamp) >= since(f))).at(story ? -1 : 0);
  } catch { /* it is live either way */ }
  f.id = hit?.id ?? f.container!; f.url = httpsLink(hit?.permalink);
  await r.save();
}

// ─── Facebook ───────────────────────────────────────────
type FbPost = { id: string; message?: string; created_time?: string; permalink_url?: string };
type Phase = { status?: string; error?: { message?: string; code?: number }; errors?: { message?: string; code?: number }[] };
type VideoStatus = { status?: { video_status?: string; uploading_phase?: Phase; processing_phase?: Phase; publishing_phase?: Phase }; permalink_url?: string };
type FbStory = { post_id?: string | number; media_id?: string | number; url?: string };
const fbUrl = (id: string) => `https://www.facebook.com/${id}`;

export async function publishFacebook(r: Run, post: MetaPost): Promise<Live> {
  const story = post.kind === "story", list = frames(r, story ? post.files.length : 1);
  for (const [i, f] of list.entries()) {
    if (f.id) continue;
    if (story) await (post.files[i].video ? fbVideo(r, f, "video_stories", post.files[i].url, post) : fbPhotoStory(r, f, post.files[i].url));
    else if (post.files[0]?.video) await fbVideo(r, f, "video_reels", post.files[0].url, post);
    else await fbFeed(r, f, post);
  }
  return result(list);
}

/** Text, a link, one picture, or several pictures in one post. */
async function fbFeed(r: Run, f: Frame, post: MetaPost) {
  const message = post.files.length && post.link ? `${post.text}\n\n${post.link}` : post.text;
  if (f.sentAt) {
    const l = await ask("facebook", () => r.api.get<{ data?: FbPost[] }>(`${r.account}/published_posts`, { fields: "id,message,created_time,permalink_url", since: String(Math.floor(since(f) / 1000)), limit: "50" }));
    const hit = (l.data ?? []).find((p) => same(p.message, message));
    if (hit) { f.id = hit.id; f.url = httpsLink(hit.permalink_url) ?? fbUrl(hit.id); return r.save(); }
  }
  let id: string;
  if (post.files.length === 1) {
    const x = await send(r, f, "facebook", () => r.api.post<{ id: string; post_id?: string }>(`${r.account}/photos`, { url: post.files[0].url, caption: message }));
    id = x.post_id ?? x.id;
  } else {
    f.photos ??= [];
    for (let i = f.photos.length; i < post.files.length; i++) { f.photos.push((await r.api.post<{ id: string }>(`${r.account}/photos`, { url: post.files[i].url, published: "false" })).id); await r.save(); }
    const params: Record<string, string> = { message };
    f.photos.forEach((p, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: p }); });
    if (!post.files.length && post.link) params.link = post.link;
    id = (await send(r, f, "facebook", () => r.api.post<{ id: string }>(`${r.account}/feed`, params))).id;
  }
  f.id = id; f.url = fbUrl(id);
  await r.save();
}

const fbStories = async (r: Run) => (await r.api.get<{ data?: FbStory[] }>(`${r.account}/stories`, { fields: "post_id,media_id,url", limit: "50" })).data ?? [];
async function storyLink(r: Run, f: Frame, media: string) {
  try { f.url = httpsLink((await fbStories(r)).find((s) => String(s.media_id) === media)?.url); await r.save(); } catch { /* the link is a bonus */ }
}

async function fbPhotoStory(r: Run, f: Frame, url: string) {
  if (f.sentAt && f.photos?.[0]) {
    const hit = (await ask("facebook", () => fbStories(r))).find((s) => String(s.media_id) === f.photos![0]);
    if (hit) { f.id = String(hit.post_id ?? f.photos[0]); f.url = httpsLink(hit.url); return r.save(); }
  }
  if (!f.photos?.length) { f.photos = [(await r.api.post<{ id: string }>(`${r.account}/photos`, { url, published: "false" })).id]; await r.save(); }
  const x = await send(r, f, "facebook", () => r.api.post<{ post_id?: string | number }>(`${r.account}/photo_stories`, { photo_id: f.photos![0] }));
  f.id = String(x.post_id ?? f.photos[0]);
  await r.save();
  await storyLink(r, f, f.photos[0]);
}

/** Reels and video Stories: open an upload session, let Meta fetch the file, finish, then wait until it is live. */
async function fbVideo(r: Run, f: Frame, edge: "video_reels" | "video_stories", url: string, post: MetaPost) {
  const path = `${r.account}/${edge}`;
  if (!f.uploaded) {
    const s = await r.api.post<{ video_id?: string | number; upload_url?: string }>(path, { upload_phase: "start" });
    if (!s.video_id || !/^https:\/\/rupload\.facebook\.com\//.test(s.upload_url ?? "")) throw new Temporary("Facebook did not open an upload.");
    if ((await r.api.upload(s.upload_url!, url)).success === false) throw new Temporary("Facebook could not fetch the video.");
    f.video = String(s.video_id); f.uploaded = true;
    await r.save();
  }
  const status = () => r.api.get<VideoStatus>(f.video!, { fields: "status" });
  if (!f.finished && f.sentAt) {
    const phase = (await ask("facebook", status)).status?.publishing_phase?.status;
    if (phase && phase !== "not_started") { f.finished = true; await r.save(); }
  }
  if (!f.finished) {
    const x = await send(r, f, "facebook", () => r.api.post<{ success?: boolean }>(path, { video_id: f.video!, upload_phase: "finish", ...(edge === "video_reels" ? { video_state: "PUBLISHED", description: post.text } : {}) }));
    if (x.success === false) throw new Temporary("Facebook could not finish the video.");
    f.finished = true; await r.save();
  }
  for (let round = 0; ; round++) {
    const s = (await status()).status ?? {};
    const bad = [s.uploading_phase, s.processing_phase, s.publishing_phase].find((p) => p?.status === "error" || p?.error || p?.errors?.length), why = bad?.error ?? bad?.errors?.[0];
    if (bad || ["error", "expired", "upload_failed"].includes(s.video_status ?? "")) {
      for (const k of ["video", "uploaded", "finished", "sentAt"] as const) delete f[k];
      await r.save();
      const text = cleanText(why?.message ?? "");
      throw new Refused(codeText("facebook", why?.code) ?? (text ? `Facebook did not accept the video: ${text}${/[.!?]$/.test(text) ? "" : "."}` : "Facebook did not accept the video."));
    }
    if (s.publishing_phase?.status === "complete" || s.video_status === "ready") break;
    await pause(r, round, "facebook");
  }
  f.id = f.video; f.url = edge === "video_reels" ? `https://www.facebook.com/reel/${f.video}` : null;
  delete r.work.since;
  await r.save();
  if (edge === "video_stories") return storyLink(r, f, f.video!);
  if (post.cover && !f.cover) {
    f.cover = true; await r.save();
    try { await r.api.thumbnail(f.video!, await post.cover.bytes()); }
    catch (e) { r.work.note = `The Reel is live on Facebook, but its cover picture was not set.${verdict("facebook", e).kind === "permission" ? " The Hub's Meta connection needs the permission pages_manage_engagement for that." : ""}`; await r.save(); }
  }
}
