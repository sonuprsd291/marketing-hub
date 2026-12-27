import type { SocialPost } from "@/lib/db";
import type { ShownFile } from "@/lib/post-media";
import { indiaWords, timePassed } from "@/lib/post-rules";
import { httpsLink, PLATFORM_LABEL, type PlatformName } from "@/lib/social-publish-rules";

const KIND: Record<string, string> = { reel: "Reel", carousel: "Carousel", picture: "Picture", story: "Story", text: "Text only" };

/** The files of a post as they will go out: the playing video with its cover, or the pictures in order. */
export function PostMedia({ post, files }: { post: Pick<SocialPost, "kind" | "media">; files?: ShownFile[] }) {
  if (!post.media.length) return null;
  const main = (files ?? []).filter((f) => f.role === "media"), cover = files?.find((f) => f.role === "cover");
  if (!main.length) return <p className="my-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">The files of this post can&apos;t be shown. Check the file storage settings of the Hub.</p>;
  const one = main.length === 1, word = post.kind === "story" ? "Story" : "Picture";
  // Signed links to the file storage; next/image would need to load them through the server.
  /* eslint-disable @next/next/no-img-element */
  return <div className="my-2">
    <ul className={one ? "" : "flex snap-x gap-2 overflow-x-auto pb-2"} aria-label="Files of this post, in order">
      {main.map((f, i) => <li key={`${f.id}-${i}`} className={one ? "" : "w-44 shrink-0 snap-start sm:w-48"}>
        {f.video
          ? <video src={f.url} poster={cover?.url} controls playsInline preload="metadata" aria-label={one ? "Video of this post" : `${word} ${i + 1} of ${main.length}`} className={`rounded-lg bg-slate-900 object-contain ${one ? "max-h-[28rem] w-full max-w-xs" : "h-64 w-full"}`} />
          : <img src={f.url} alt={one ? "Picture of this post" : `${word} ${i + 1} of ${main.length}`} loading="lazy" className={`rounded-lg border border-slate-200 bg-slate-50 object-contain ${one ? "max-h-[28rem] max-w-full" : "h-64 w-full"}`} />}
        {!one && <p className="mt-1 text-center text-xs text-slate-500">{word} {i + 1} of {main.length}</p>}
      </li>)}
    </ul>
    {cover && <div className="mt-2 flex items-center gap-2 text-xs text-slate-500"><img src={cover.url} alt="Cover of the Reel" loading="lazy" className="h-20 rounded-md border border-slate-200 object-contain" />Cover picture</div>}
    {post.kind === "story" && <p className="mt-1 text-xs text-slate-500">Each file goes out as its own Story. Stories show no text, so the text below is only for you.</p>}
  </div>;
  /* eslint-enable @next/next/no-img-element */
}

export const kindLabel = (post: Pick<SocialPost, "kind">) => (post.kind ? KIND[post.kind] : null);

/** When the post goes out, in India time. */
export function GoesOut({ post }: { post: Pick<SocialPost, "status" | "scheduledAt"> }) {
  const at = post.scheduledAt;
  if (post.status === "publishing") return <p className="text-xs text-indigo-700">Being posted now. Videos can take a few minutes.</p>;
  if (!at) return <p className="text-xs text-slate-500">No time set. Pick a date and time to approve it.</p>;
  if (post.status === "scheduled") return <p className="text-xs text-slate-600">Approved. Goes out on <strong>{indiaWords(at)}</strong>.</p>;
  if (timePassed(at)) return <p className="text-xs text-amber-700">Its time has passed: {indiaWords(at)}. Pick a new date and time.</p>;
  return <p className="text-xs text-slate-600">Once approved, it goes out on <strong>{indiaWords(at)}</strong>.</p>;
}

/** Where the post is live already, with links and notes. */
export function LiveOn({ post }: { post: Pick<SocialPost, "status" | "platforms" | "results"> }) {
  const live = post.platforms.map((p) => ({ p: p as PlatformName, r: post.results[p] as { id?: string; url?: string; note?: string } | undefined })).filter((x) => x.r?.id);
  if (!live.length) return null;
  return <div className="mt-2 text-xs text-slate-600">
    <p>{post.status === "published" ? "See it on " : "Already posted on "}{live.map(({ p, r }, i) => { const url = httpsLink(r!.url); return <span key={p}>{i ? " and " : ""}{url ? <a href={url} target="_blank" rel="noopener noreferrer" className="link">{PLATFORM_LABEL[p]}</a> : PLATFORM_LABEL[p]}</span>; })}.{post.status === "published" ? "" : " It will not be posted there again."}</p>
    {live.map(({ p, r }) => r!.note ? <p key={p} className="text-amber-700">{r!.note}</p> : null)}
  </div>;
}
