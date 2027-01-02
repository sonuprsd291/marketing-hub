import { Select } from "@/components/select";
import type { ReactNode } from "react";
import { CalendarClock, Sparkles } from "lucide-react";
import Link from "@/components/client-link";
import type { Client, GbpProduct } from "@/lib/db";
import { addPhotos, approveItems, changePostImage, createPost, discardItems, planPosts, productAction, saveListingLinks, saveProfileProduct, takeOffGoogle, updatePost, writeProfileProducts } from "@/app/(app)/local/profile-actions/actions";
import { cn } from "@/lib/format";
import { itemsOf, productsOf, type NamedItem } from "@/lib/gbp-items";
import { BUTTONS, MAX_POST, PHOTO_CATEGORIES, TOPICS, photoKinds, photoPlan, type ListingResult, type PhotoCategory, type PhotoData, type PostData } from "@/lib/gbp-items-rules";
import { listingsOf } from "@/lib/gbp-listings";
import { profilePlaces, type ProfilePlace } from "@/lib/gbp-profile";
import { gbpPhotos, gbpPosts } from "@/lib/integrations/google-business";
import { CopyText } from "./channel-tools";
import { SubmitButton } from "./client-widgets";
import { Approvals, BranchBar, Mark, Meter, NotLinked, Reveal, dayOf } from "./local-ui";
import { OutArrow } from "./move-arrow";
import { Panes } from "./panes";
import { Can } from "./permissions";
import { PhotoAdd, PhotoInput, PostImage } from "./photo-add";
import { Badge, Card, Empty, Field } from "./ui";

/** Local → Photos, Posts, Products and the listings on other sites. Everything for Google is a draft until someone approves it. */

type Part = "photos" | "posts" | "products";
const plain = (e: unknown) => (e instanceof Error ? e.message : "Unknown error").replace(/^\[[\w-]+\]\s*(\d+:\s*)?/, "");
const time = (d: Date) => d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const inputTime = (d: Date) => new Date(d.getTime() + 19800000).toISOString().slice(0, 16);
// eslint-disable-next-line @next/next/no-img-element
const Pic = ({ src, alt, className }: { src: string; alt: string; className?: string }) => <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={cn("rounded-lg bg-slate-100 object-cover", className ?? "h-20 w-24 shrink-0")} />;

async function start(c: Client, location?: string) { const places = await profilePlaces(c.id); return { places, place: places.find((p) => p.id === location) ?? places[0] }; }
const Ids = ({ c, place, back }: { c: Client; place: ProfilePlace; back?: Part }) => <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={place.id} />{back && <input type="hidden" name="back" value={back} />}</>;
const Everywhere = ({ n }: { n: number }) => n > 1 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="everywhere" /> Use for all {n} branches</label>;
const quiet = "text-xs font-medium text-slate-500 hover:text-red-700 hover:underline";
const Remove = ({ c, place, back, name, what }: { c: Client; place: ProfilePlace; back: Part; name: string; what: string }) => <Can permission="publish_content"><form action={takeOffGoogle}><Ids c={c} place={place} back={back} /><input type="hidden" name="name" value={name} /><SubmitButton permission="publish_content" className={quiet} pendingText="Removing…" confirm={`Take this ${what} off Google? This can't be undone here.`}>Remove</SubmitButton></form></Can>;

function Waiting({ c, place, back, items, body, edit }: { c: Client; place: ProfilePlace; back: "photos" | "posts"; items: NamedItem[]; body: (i: NamedItem, foot: ReactNode) => ReactNode; edit?: (i: NamedItem) => ReactNode }) {
  if (!items.length) return null;
  return <Approvals n={items.length} what={back === "posts" ? ["post", "posts"] : ["photo", "photos"]} all={items.length > 1 && <Can permission="publish_content"><form action={approveItems}><Ids c={c} place={place} back={back} />{items.map((i) => <input key={i.id} type="hidden" name="id" value={i.id} />)}<SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Sending…" confirm={`Approve all ${items.length}? Customers will see them on Google.`}>Approve all {items.length}</SubmitButton></form></Can>}>
    <div className={cn("grid gap-4 p-5", back === "posts" ? "lg:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3")}>{items.map((i) => <div key={i.id} className="contents">{body(i, <>
      {i.error && <p className="mb-3 break-words rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">Not sent: {i.error}</p>}
      <div className="flex flex-wrap items-start gap-2"><form className="contents"><Ids c={c} place={place} back={back} /><input type="hidden" name="id" value={i.id} />
        <SubmitButton formAction={approveItems} permission="publish_content" className="btn-primary btn-sm" pendingText="Sending…" confirm="Approve this for Google? Customers will see it.">{i.later ? "Approve" : "Approve and send"}</SubmitButton>
        <SubmitButton formAction={discardItems} permission="edit_content" className="btn btn-sm" pendingText="…">Discard</SubmitButton></form>{edit?.(i)}</div></>)}</div>)}</div>
  </Approvals>;
}

// ── Photos ───────────────────────────────────────────────────────────────────
const photoName = (k?: string) => (k === "LOGO" ? "Logo" : PHOTO_CATEGORIES[k as PhotoCategory] ?? "Other");
export async function GbpPhotos({ client: c, location }: { client: Client; location?: string }) {
  const { places, place } = await start(c, location);
  if (!place) return <NotLinked c={c} />;
  const [items, live] = await Promise.all([itemsOf(c.id, "photo"), gbpPhotos(place.location).catch((e: unknown) => ({ error: plain(e) }))]);
  const plan = "error" in live ? null : photoPlan(live.items.map((p) => ({ category: p.locationAssociation?.category, at: p.createTime })));
  const kinds = photoKinds(plan);
  return <>
    <Waiting c={c} place={place} back="photos" items={items.waiting} body={(i, foot) => <article className="gpost">{i.mediaId && <Pic src={`/api/media/${i.mediaId}`} alt="" className="aspect-4/3 w-full rounded-none" />}<p className="p-4 font-medium text-slate-900">{photoName((i.data as PhotoData).category)}{i.label && <span className="font-normal text-slate-500"> · {i.label}</span>}</p><div className="gpost-foot">{foot}</div></article>} />
    <BranchBar c={c} places={places} id={place.id} part="photos" />
    <Can permission="edit_content"><Card title="Add a photo" className="mb-6" actions={plan?.stale ? <Badge tone="amber">{plan.newest ? `Last photo ${dayOf(plan.newest)}` : "No photos yet"}</Badge> : undefined}>
      {plan?.stale && <p className="mb-4 text-sm text-slate-600">Add at least one new photo a month. Use real photos of this business.</p>}
      <PhotoAdd key={place.id} action={addPhotos} kinds={kinds}><Ids c={c} place={place} /><Everywhere n={places.length} /></PhotoAdd></Card></Can>
    <Card title={`On Google now${"error" in live ? "" : ` · ${live.total}`}`} className="mb-6">{"error" in live ? <p className="break-words text-sm text-red-700">Photos could not be read from Google: {live.error}</p> : !live.items.length ? <Empty title="No photos yet" /> : <><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{live.items.slice(0, 24).map((p) => <figure key={p.name}><Pic src={p.thumbnailUrl ?? p.googleUrl ?? ""} alt={photoName(p.locationAssociation?.category)} className="aspect-4/3 w-full" /><figcaption className="mt-2 flex items-start justify-between gap-2 text-xs text-slate-500"><span><span className="block font-medium text-slate-700">{photoName(p.locationAssociation?.category)}</span>{p.createTime && dayOf(p.createTime)}</span><Remove c={c} place={place} back="photos" name={p.name} what="photo" /></figcaption></figure>)}</div>{live.total > 24 && <p className="mt-4 text-xs text-slate-500">Showing 24 of {live.total}.</p>}</>}</Card>
  </>;
}

// ── Posts ────────────────────────────────────────────────────────────────────
function PostFields({ p, at }: { p?: PostData; at?: Date | null }) {
  return <>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Type"><Select name="topic" defaultValue={p?.topic ?? "STANDARD"} className="input">{Object.entries(TOPICS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <div className="post-extra"><Field label="Title" hint="The offer or event in a few words. Up to 58 characters."><input name="title" maxLength={58} defaultValue={p?.title} className="input" /></Field></div>
      <div className="post-extra"><Field label="Starts"><input name="start" type="date" defaultValue={p?.start} className="input" /></Field></div><div className="post-extra"><Field label="Ends"><input name="end" type="date" defaultValue={p?.end} className="input" /></Field></div>
      <div className="post-offer"><Field label="Coupon code (optional)" hint="The code customers show or type. Up to 58 characters."><input name="coupon" maxLength={58} defaultValue={p?.coupon} className="input" /></Field></div><div className="post-offer"><Field label="Terms (optional)" hint="A sentence or two. Up to 1,000 characters."><input name="terms" maxLength={1000} defaultValue={p?.terms} className="input" /></Field></div>
    </div>
    <Field label="Text" hint="Say the main thing in the first sentence. No phone numbers: use the Call now button."><textarea name="text" required rows={p ? 7 : 5} maxLength={MAX_POST} defaultValue={p?.text} className="input" /></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="post-button"><Field label="Button"><Select name="button" defaultValue={p?.button ?? "LEARN_MORE"} className="input">{Object.entries(BUTTONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field></div>
      <div className="post-url"><Field label="Page it opens" hint="One full web address, starting with https://."><input name="url" inputMode="url" defaultValue={p?.url} placeholder="https://" className="input" /></Field></div>
      <Field label="Post on" hint="India time. Empty means right after approval."><input name="at" type="datetime-local" defaultValue={at ? inputTime(at) : ""} className="input" /></Field>
    </div>
  </>;
}
const STATE: Record<string, { label: string; tone: "green" | "amber" | "red" }> = { LIVE: { label: "Live", tone: "green" }, PROCESSING: { label: "Google is checking it", tone: "amber" }, REJECTED: { label: "Rejected by Google", tone: "red" } };
/** A post drawn the way customers see it, with when and where on top. */
const PostView = ({ i, foot, image }: { i: NamedItem; foot: ReactNode; image: ReactNode }) => { const p = i.data as PostData; return <article className="gpost">
  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-xs text-slate-600"><CalendarClock size={14} aria-hidden /><span className="font-medium text-slate-900">{i.scheduledAt ? time(i.scheduledAt) : "Right after approval"}</span>{i.label && <span>· {i.label}</span>}{p.topic !== "STANDARD" && <Badge tone="blue">{TOPICS[p.topic]}</Badge>}</p>
  {i.mediaId && <Pic src={`/api/media/${i.mediaId}`} alt="" className="aspect-4/3 w-full rounded-none" />}
  {image}
  <div className="px-4 pb-4 pt-3">{p.title && <p className="mb-1 font-semibold text-slate-900">{p.title}</p>}{p.start && <p className="mb-1 text-xs text-slate-500">{dayOf(p.start)}{p.end && p.end !== p.start && ` to ${dayOf(p.end)}`}{p.coupon && ` · Code ${p.coupon}`}</p>}
    <p className="whitespace-pre-line break-words leading-relaxed text-slate-800">{p.text}</p>{p.terms && <p className="mt-1 text-xs text-slate-500">{p.terms}</p>}
    {(p.button || p.url) && <p className="mt-3 text-sm font-semibold text-blue-700" title={p.url || undefined}>{p.button ? BUTTONS[p.button] : "Redeem online"}{p.url && <span className="ml-2 break-all text-xs font-normal text-slate-500">{p.url.replace(/^https?:\/\//, "").replace(/\?.*$/, "")}</span>}</p>}
  </div>
  <div className="gpost-foot">{i.source === "ai" && <p className="mb-2 flex items-center gap-1.5 text-xs text-slate-500"><Sparkles size={13} aria-hidden /> Written by AI. Check the facts first.</p>}{foot}</div>
</article>; };

export async function GbpPosts({ client: c, location, olderHref }: { client: Client; location?: string; olderHref: string }) {
  const { places, place } = await start(c, location);
  if (!place) return <NotLinked c={c} />;
  const [items, live] = await Promise.all([itemsOf(c.id, "post"), gbpPosts(place.location).catch((e: unknown) => ({ error: plain(e) }))]);
  const image = (i: NamedItem, compact = false) => <Can permission="edit_content"><PostImage key={i.mediaId ?? "none"} action={changePostImage} has={!!i.mediaId} compact={compact}><Ids c={c} place={place} /><input type="hidden" name="id" value={i.id} /></PostImage></Can>;
  return <>
    <Waiting c={c} place={place} back="posts" items={items.waiting} body={(i, foot) => <PostView i={i} foot={foot} image={image(i)} />} edit={(i) => <Can permission="edit_content"><Reveal label="Edit"><form action={updatePost} className="post-form space-y-4"><Ids c={c} place={place} /><input type="hidden" name="id" value={i.id} /><PostFields p={i.data as PostData} at={i.scheduledAt} /><SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Saving…">Save changes</SubmitButton></form></Reveal></Can>} />
    {items.planned.length > 0 && <Card title={`Approved, going out later · ${items.planned.length}`} className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{items.planned.map((i) => <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 text-sm">{i.mediaId && <Pic src={`/api/media/${i.mediaId}`} alt="" className="h-12 w-16 shrink-0" />}<span className="min-w-0 flex-1 basis-48"><span className="font-medium text-slate-900">{i.scheduledAt ? time(i.scheduledAt) : "Next run"}</span>{i.label && <span className="text-slate-500"> · {i.label}</span>}<span className="block truncate text-slate-600">{(i.data as PostData).text}</span></span>{image(i, true)}<form action={discardItems}><Ids c={c} place={place} back="posts" /><input type="hidden" name="id" value={i.id} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="…" confirm="Cancel this post?">Cancel</SubmitButton></form></li>)}</ul><p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">A post with a new image goes back for approval.</p></Card>}
    <BranchBar c={c} places={places} id={place.id} part="posts" />
    <Can permission="edit_content"><Card title="New post" className="mb-6"><Panes label="How to write it" items={[
      { label: "Write 4 with AI", body: <form action={planPosts} className="space-y-3"><Ids c={c} place={place} /><Field label="Anything to mention? (optional)" hint="One post a week, each about one of your keywords. You approve each one."><textarea name="notes" rows={2} maxLength={1500} className="input" placeholder="Offers, news, new services" /></Field><SubmitButton permission="edit_content" className="btn-primary" pendingText="Writing…"><Sparkles size={15} aria-hidden /> Write 4 posts</SubmitButton></form> },
      { label: "Write one myself", body: <form action={createPost} className="post-form space-y-4"><Ids c={c} place={place} /><PostFields /><div><p className="local-step">Image (optional)</p><PhotoInput what="image" hint="1200 × 900 looks best" /></div><div className="flex flex-wrap items-center gap-4"><SubmitButton permission="edit_content" className="btn-primary" pendingText="Saving…">Save as draft</SubmitButton><Everywhere n={places.length} /></div></form> },
    ]} /></Card></Can>
    <Card title="On Google now" className="mb-6">{"error" in live ? <p className="break-words text-sm text-red-700">Posts could not be read from Google: {live.error}</p> : !live.length ? <Empty title="No posts yet">A post a week keeps the profile fresh.</Empty> : <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{live.slice(0, 9).map((p) => { const s = STATE[p.state ?? ""]; return <article key={p.name} className="gpost"><p className="flex items-center justify-between gap-2 px-4 pt-3 text-xs text-slate-500">{p.createTime && dayOf(p.createTime)}{s && <Badge tone={s.tone}>{s.label}</Badge>}</p>{p.media?.[0]?.googleUrl && <Pic src={p.media[0].googleUrl} alt="" className="mt-3 aspect-4/3 w-full rounded-none" />}<p className="line-clamp-4 break-words px-4 pb-4 pt-2 text-slate-800">{p.summary}</p><div className="gpost-foot flex items-center justify-between gap-2">{p.searchUrl ? <a href={p.searchUrl} target="_blank" rel="noreferrer" className="link text-xs">See it on Google <OutArrow /></a> : <span />}<Remove c={c} place={place} back="posts" name={p.name} what="post" /></div></article>; })}</div>}</Card>
    <p className="mb-6 text-sm"><Link href={olderHref} className="link">Older drafts and other writing tools</Link></p>
  </>;
}

// ── Products ─────────────────────────────────────────────────────────────────
function ProductForm({ c, place, p }: { c: Client; place: ProfilePlace; p?: GbpProduct }) {
  return <form action={saveProfileProduct} className="space-y-4"><Ids c={c} place={place} />{p && <input type="hidden" name="id" value={p.id} />}
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Name" hint="What a customer would call it. Up to 58 characters."><input name="name" required maxLength={58} defaultValue={p?.name} className="input" /></Field><Field label="Category" hint="A group of your own, in two or three words, such as Repairs."><input name="category" maxLength={58} defaultValue={p?.category} className="input" /></Field><Field label="Price (optional)" hint="As customers should read it, such as ₹500 or From ₹500."><input name="price" maxLength={40} defaultValue={p?.price} className="input" /></Field><Field label="Page it opens" hint="One full web address, starting with https://."><input name="link" type="url" defaultValue={p?.link} placeholder="https://" className="input" /></Field></div>
    <Field label="Description" hint="What it is and who it is for. Up to 1,000 characters."><textarea name="description" rows={4} maxLength={1000} defaultValue={p?.description} className="input" /></Field><Field label={p?.mediaId ? "New photo (optional)" : "Photo"} hint="A JPG or PNG, at least 250 × 250 pixels. 1200 × 900 looks good."><input name="photo" type="file" accept="image/jpeg,image/png" className="input" /></Field>
    <SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Saving…">Save product</SubmitButton></form>;
}
export async function GbpProducts({ client: c, location }: { client: Client; location?: string }) {
  const { places, place } = await start(c, location);
  if (!place) return <NotLinked c={c} />;
  const all = await productsOf(c.id), open = all.filter((p) => !p.doneAt), added = all.filter((p) => p.doneAt);
  const act = (p: GbpProduct, what: string, label: string, look = "btn btn-sm", confirm?: string) => <form action={productAction}><Ids c={c} place={place} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="act" value={what} /><SubmitButton permission="edit_content" className={look} pendingText="…" confirm={confirm}>{label}</SubmitButton></form>;
  const line = (label: string, text: string) => text && <div className="flex items-start justify-between gap-3 py-2.5"><div className="min-w-0"><p className="text-xs text-slate-500">{label}</p><p className="whitespace-pre-line break-words text-slate-900">{text}</p></div><span className="shrink-0"><CopyText text={text} /></span></div>;
  // Products belong to the business, so the branch only matters when one becomes a post or a photo.
  const reuse = (p: GbpProduct) => <form action={productAction} className="flex flex-wrap items-center gap-2"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="id" value={p.id} />{places.length > 1 ? <span className="w-44"><Select name="location" defaultValue={place.id} aria-label="Branch" className="input">{places.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}</Select></span> : <input type="hidden" name="location" value={place.id} />}
    <SubmitButton permission="edit_content" className="btn btn-sm" name="act" value="post" pendingText="…">Draft a post</SubmitButton>{p.mediaId && <SubmitButton permission="edit_content" className="btn btn-sm" name="act" value="photo" pendingText="…">Draft its photo</SubmitButton>}</form>;
  const card = (p: GbpProduct) => <li key={p.id} className="p-5 text-sm"><div className="flex gap-4">{p.mediaId && <a href={`/api/media/${p.mediaId}`} target="_blank" rel="noreferrer" title="Open the photo"><Pic src={`/api/media/${p.mediaId}`} alt={p.name} /></a>}<div className="min-w-0 flex-1"><p className="font-semibold text-slate-900">{p.name}</p><p className="text-slate-500">{[p.category, p.price].filter(Boolean).join(" · ")}</p>{p.description && <p className="mt-1 line-clamp-2 text-slate-600">{p.description}</p>}</div></div>
    <div className="mt-3 flex flex-wrap items-start gap-2">{!p.doneAt && <><Reveal label="Copy to Google"><div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-4 py-1">{line("Name", p.name)}{line("Category", p.category)}{line("Price", p.price)}{line("Description", p.description)}{line("Link", p.link)}</div>{p.source === "ai" && <p className="mt-2 text-xs text-slate-500">Written by AI. Check the facts first.</p>}</Reveal>{act(p, "done", "I added it", "btn-primary btn-sm")}</>}
      <Can permission="edit_content"><Reveal label={p.doneAt ? "Edit or use again" : "Edit"}><div className="space-y-5 rounded-xl border border-slate-200 p-4">{reuse(p)}<ProductForm c={c} place={place} p={p} /><div className="flex gap-2 border-t border-slate-100 pt-4">{p.doneAt && act(p, "open", "It isn't on Google")}{act(p, "delete", "Delete from the Hub", "btn btn-sm", "Delete this product from the Hub?")}</div></div></Reveal></Can></div></li>;
  return <>
    <ol className="mb-6 grid gap-3 text-sm sm:grid-cols-3">{[["Prepare", "AI writes each product, or add your own."], ["Copy to Google", "Google has no way for apps to add products."], ["Tick it off", "Press “I added it” when it is on Google."]].map(([t, d], i) => <li key={t} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-blue-50 text-xs font-bold text-blue-700">{i + 1}</span><span><span className="block font-semibold text-slate-900">{t}</span><span className="text-slate-600">{d}</span></span></li>)}</ol>
    {open.length > 0 && <Card title={`Ready to add · ${open.length}`} className="mb-6" padded={false} actions={<a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm">Open Google <OutArrow /></a>}><ul className="divide-y divide-slate-100">{open.map(card)}</ul></Card>}
    <Can permission="edit_content"><Card title="Prepare products" className="mb-6"><Panes label="How to add products" items={[
      { label: "Write with AI", body: <form action={writeProfileProducts} className="space-y-3"><Ids c={c} place={place} /><Field label="Which products? (optional)" hint="Leave empty to use the client's services and keywords."><textarea name="notes" rows={2} maxLength={1500} className="input" placeholder="Names, prices or details to include" /></Field><SubmitButton permission="edit_content" className="btn-primary" pendingText="Writing…"><Sparkles size={15} aria-hidden /> Prepare products</SubmitButton></form> },
      { label: "Add one myself", body: <ProductForm c={c} place={place} /> },
    ]} /></Card></Can>
    {added.length > 0 && <Card title={`On Google · ${added.length}`} className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{added.map(card)}</ul></Card>}
  </>;
}

// ── Listings on other sites ──────────────────────────────────────────────────
const RESULT: Record<ListingResult, { label: string; tone: "green" | "red" | "gray" }> = { same: { label: "Phone matches", tone: "green" }, differs: { label: "Different phone", tone: "red" }, unread: { label: "Check by hand", tone: "gray" } };
export async function Listings({ client: c, location }: { client: Client; location?: string }) {
  const branches = await listingsOf(c.id), b = branches.find((x) => x.id === location) ?? branches[0];
  if (!b) return <NotLinked c={c} />;
  const wanted = b.sites.filter((s) => !s.skip), n = wanted.filter((s) => s.url).length, wrong = b.sites.filter((s) => s.result === "differs").length;
  return <>
    <BranchBar c={c} places={branches.map((x) => ({ id: x.id, short: x.label }))} id={b.id} part="listings" badge={Object.fromEntries(branches.map((x) => [x.id, x.sites.filter((s) => s.result === "differs").length]))} />
    <Card id="listings" title={`Listed on ${n} of ${wanted.length} sites`} className="mb-6 scroll-mt-24" padded={false} actions={wrong ? <Badge tone="red">{`${wrong} with a different phone`}</Badge> : undefined}>
      <div className="space-y-3 px-5 pt-5"><Meter done={n} of={wanted.length} tone={n === wanted.length ? "green" : "blue"} /><p className="text-sm text-slate-600">No listing yet? Create it, then paste its full link here, starting with https://. The Hub checks that the phone number matches Google.</p></div>
      <form key={b.id} action={saveListingLinks} className="mt-4"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={b.id} />
        <ul className="divide-y divide-slate-100 border-y border-slate-100">{b.sites.map((s) => <li key={s.id} className="grid items-center gap-x-4 gap-y-2 px-5 py-3 text-sm md:grid-cols-[13rem_minmax(0,1fr)_14rem]">
          <span className="flex items-center gap-3 font-medium text-slate-900"><Mark state={s.skip ? "none" : s.url && s.result !== "differs" ? "done" : "todo"} />{s.name}</span>
          <input name={`url:${s.id}`} type="url" defaultValue={s.url} placeholder="Paste the listing link" aria-label={`${s.name} link`} className="input" />
          <span className="flex items-center gap-4">{s.url ? s.result && <Badge tone={RESULT[s.result].tone}>{RESULT[s.result].label}</Badge> : <><a href={s.add} target="_blank" rel="noreferrer" className="link">Create it <OutArrow /></a><label className="flex items-center gap-1.5 text-slate-500"><input type="checkbox" name={`skip:${s.id}`} defaultChecked={s.skip} /> Skip</label></>}</span></li>)}</ul>
        <div className="p-5"><SubmitButton permission="edit_content" className="btn-primary" pendingText="Checking…">Save and check</SubmitButton></div></form></Card>
  </>;
}
