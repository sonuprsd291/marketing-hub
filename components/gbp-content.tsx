import type { ReactNode } from "react";
import Link from "@/components/client-link";
import type { Client, GbpProduct } from "@/lib/db";
import { addPhotos, approveItems, createPost, discardItems, planPosts, productAction, saveListingLinks, saveProfileProduct, takeOffGoogle, updatePost, writeProfileProducts } from "@/app/(app)/local/profile-actions/actions";
import { prettyDate } from "@/lib/dates";
import { cn } from "@/lib/format";
import { itemsOf, productsOf, type NamedItem } from "@/lib/gbp-items";
import { BUTTONS, MAX_POST, PHOTO_CATEGORIES, TOPICS, photoPlan, type ListingResult, type PhotoCategory, type PhotoData, type PostData } from "@/lib/gbp-items-rules";
import { listingsOf } from "@/lib/gbp-listings";
import { profilePlaces, type ProfilePlace } from "@/lib/gbp-profile";
import { gbpPhotos, gbpPosts } from "@/lib/integrations/google-business";
import { CopyText } from "./channel-tools";
import { SubmitButton } from "./client-widgets";
import { OutArrow } from "./move-arrow";
import { Can } from "./permissions";
import { Badge, Card, Field } from "./ui";

/** Local → Photos, Posts, Products and the listings on other sites. Everything for Google is a draft until someone approves it. */

type Part = "photos" | "posts" | "products";
const more = "cursor-pointer text-sm font-medium text-blue-700";
const plain = (e: unknown) => (e instanceof Error ? e.message : "Unknown error").replace(/^\[[\w-]+\]\s*(\d+:\s*)?/, "");
const time = (d: Date) => d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const inputTime = (d: Date) => new Date(d.getTime() + 19800000).toISOString().slice(0, 16);
// eslint-disable-next-line @next/next/no-img-element
const Pic = ({ src, alt, big }: { src: string; alt: string; big?: boolean }) => <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={cn("rounded-lg bg-slate-100 object-cover", big ? "aspect-4/3 w-full" : "h-20 w-24 shrink-0")} />;

async function start(c: Client, location?: string) { const places = await profilePlaces(c.id); return { places, place: places.find((p) => p.id === location) ?? places[0] }; }
const NotLinked = ({ c }: { c: Client }) => <Card className="mb-6"><p className="text-sm text-slate-600">Link {c.name}&apos;s Google Business Profile in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link> first.</p></Card>;
const Picker = ({ c, places, id, part }: { c: Client; places: ProfilePlace[]; id: string; part: Part }) => places.length > 1 && <nav aria-label="Location" className="mb-4 flex flex-wrap gap-2">{places.map((p) => <Link key={p.id} href={`/local?${new URLSearchParams({ client: c.id, part, loc: p.id })}`} aria-current={p.id === id ? "page" : undefined} className={cn("btn btn-sm", p.id === id && "border-blue-600! bg-blue-600! text-white!")}>{p.short}</Link>)}</nav>;
const Ids = ({ c, place, back }: { c: Client; place: ProfilePlace; back?: Part }) => <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={place.id} />{back && <input type="hidden" name="back" value={back} />}</>;
const Everywhere = ({ n }: { n: number }) => n > 1 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="everywhere" /> Use for all {n} locations</label>;
const Remove = ({ c, place, back, name, what }: { c: Client; place: ProfilePlace; back: Part; name: string; what: string }) => <Can permission="publish_content"><form action={takeOffGoogle}><Ids c={c} place={place} back={back} /><input type="hidden" name="name" value={name} /><SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Removing…" confirm={`Take this ${what} off Google? This can't be undone here.`}>Remove</SubmitButton></form></Can>;

function Waiting({ c, place, back, items, body }: { c: Client; place: ProfilePlace; back: "photos" | "posts"; items: NamedItem[]; body: (i: NamedItem) => ReactNode }) {
  if (!items.length) return null;
  return <Card id="waiting" title={`Waiting for approval · ${items.length}`} className="mb-6 scroll-mt-24" padded={false} actions={items.length > 1 && <Can permission="publish_content"><form action={approveItems}><Ids c={c} place={place} back={back} />{items.map((i) => <input key={i.id} type="hidden" name="id" value={i.id} />)}<SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Sending…" confirm={`Approve all ${items.length}? Customers will see them on Google.`}>Approve all</SubmitButton></form></Can>}>
    <ul className="divide-y divide-slate-100">{items.map((i) => <li key={i.id} className="space-y-3 p-5">{body(i)}
      {i.error && <p className="break-words rounded bg-red-50 px-2 py-1 text-xs text-red-700">Not sent: {i.error}</p>}
      <form className="flex flex-wrap gap-2"><Ids c={c} place={place} back={back} /><input type="hidden" name="id" value={i.id} />
        <SubmitButton formAction={approveItems} permission="publish_content" className="btn-primary btn-sm" pendingText="Sending…" confirm="Approve this for Google? Customers will see it.">{i.later ? "Approve" : "Approve and send"}</SubmitButton>
        <SubmitButton formAction={discardItems} permission="edit_content" className="btn btn-sm" pendingText="…">Discard</SubmitButton></form>
    </li>)}</ul></Card>;
}

// ── Photos ───────────────────────────────────────────────────────────────────
export async function GbpPhotos({ client: c, location }: { client: Client; location?: string }) {
  const { places, place } = await start(c, location);
  if (!place) return <NotLinked c={c} />;
  const [items, live] = await Promise.all([itemsOf(c.id, "photo"), gbpPhotos(place.location).catch((e: unknown) => ({ error: plain(e) }))]);
  const plan = "error" in live ? null : photoPlan(live.items.map((p) => ({ category: p.locationAssociation?.category, at: p.createTime })));
  return <>
    <Waiting c={c} place={place} back="photos" items={items.waiting} body={(i) => <div className="flex items-center gap-4">{i.mediaId && <Pic src={`/api/media/${i.mediaId}`} alt="" />}<p className="text-sm"><strong className="text-slate-900">{PHOTO_CATEGORIES[(i.data as PhotoData).category]}</strong>{i.label && <span className="text-slate-500"> · {i.label}</span>}</p></div>} />
    <Picker c={c} places={places} id={place.id} part="photos" />
    <div className="mb-6 grid gap-6 lg:grid-cols-2">
      <Card title="Add a photo"><form action={addPhotos} className="space-y-4"><Ids c={c} place={place} />
        <Field label="Photo" hint="JPG or PNG, up to 5 MB. 1200 × 900 looks good."><input name="photo" type="file" required accept="image/jpeg,image/png" className="input" /></Field>
        <Field label="What it shows"><select name="category" defaultValue={plan?.needs[0]?.category ?? "AT_WORK"} className="input">{Object.entries(PHOTO_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Everywhere n={places.length} /><SubmitButton permission="edit_content" className="btn-primary" pendingText="Saving…">Save as draft</SubmitButton>
        <p className="text-xs text-slate-500">Use real photos of this business. A new cover photo or logo replaces the old one.</p></form></Card>
      <Card title="Photos to take">{!plan ? <p className="break-words text-sm text-red-700">Photos could not be read from Google: {"error" in live && live.error}</p> : <>
        {plan.needs.length ? <ul className="divide-y divide-slate-100 text-sm">{plan.needs.map((n) => <li key={n.category} className="flex justify-between gap-4 py-2.5"><span className="min-w-0"><strong className="font-medium text-slate-900">{PHOTO_CATEGORIES[n.category]}</strong><span className="block text-slate-600">{n.tip}</span></span><span className="shrink-0 text-slate-500">{n.have} of {n.want}</span></li>)}</ul> : <p className="text-sm text-slate-600">Every kind of photo is there.</p>}
        <p className={cn("mt-3 text-sm", plan.stale ? "text-amber-700" : "text-slate-600")}>{plan.newest ? `Newest photo: ${prettyDate(plan.newest)}.` : "No photos yet."}{plan.stale && " Add at least one new photo a month."}</p></>}</Card>
    </div>
    {!("error" in live) && live.items.length > 0 && <Card title={`On Google now · ${live.total}`} className="mb-6"><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{live.items.slice(0, 24).map((p) => { const cat = p.locationAssociation?.category as PhotoCategory | undefined; return <figure key={p.name} className="space-y-2"><Pic big src={p.thumbnailUrl ?? p.googleUrl ?? ""} alt={cat ? PHOTO_CATEGORIES[cat] ?? "Photo" : "Photo"} /><figcaption className="flex items-center justify-between gap-2 text-xs text-slate-500"><span>{cat ? PHOTO_CATEGORIES[cat] ?? "Other" : "Other"}{p.createTime && <span className="block">{prettyDate(p.createTime)}</span>}</span><Remove c={c} place={place} back="photos" name={p.name} what="photo" /></figcaption></figure>; })}</div>{live.total > 24 && <p className="mt-4 text-xs text-slate-500">Showing 24 of {live.total}.</p>}</Card>}
  </>;
}

// ── Posts ────────────────────────────────────────────────────────────────────
function PostFields({ p, at }: { p?: PostData; at?: Date | null }) {
  return <>
    <Field label="Text" hint="The first sentence shows in search, so say the main thing there."><textarea name="text" required rows={p ? 8 : 5} maxLength={MAX_POST} defaultValue={p?.text} className="input" /></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Button"><select name="button" defaultValue={p?.button ?? "LEARN_MORE"} className="input">{Object.entries(BUTTONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Button link"><input name="url" type="url" defaultValue={p?.url} placeholder="https:// (not needed for Call now)" className="input" /></Field>
      <Field label={p ? "New picture (optional)" : "Picture (optional)"}><input name="photo" type="file" accept="image/jpeg,image/png" className="input" /></Field>
      <Field label="Post on" hint="India time. Empty = right after approval."><input name="at" type="datetime-local" defaultValue={at ? inputTime(at) : ""} className="input" /></Field>
    </div>
    <details open={!!p && p.topic !== "STANDARD"}><summary className={more}>Make it an offer or event</summary><div className="mt-3 grid gap-4 sm:grid-cols-2">
      <Field label="Type"><select name="topic" defaultValue={p?.topic ?? "STANDARD"} className="input">{Object.entries(TOPICS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Title"><input name="title" maxLength={58} defaultValue={p?.title} className="input" /></Field>
      <Field label="Starts"><input name="start" type="date" defaultValue={p?.start} className="input" /></Field><Field label="Ends"><input name="end" type="date" defaultValue={p?.end} className="input" /></Field>
      <Field label="Coupon code (offers)"><input name="coupon" maxLength={58} defaultValue={p?.coupon} className="input" /></Field><Field label="Terms (offers)"><input name="terms" maxLength={1000} defaultValue={p?.terms} className="input" /></Field>
    </div></details>
  </>;
}
const STATE: Record<string, { label: string; tone: "green" | "amber" | "red" }> = { LIVE: { label: "Live", tone: "green" }, PROCESSING: { label: "Google is checking it", tone: "amber" }, REJECTED: { label: "Rejected by Google", tone: "red" } };
const Post = ({ i }: { i: NamedItem }) => { const p = i.data as PostData; return <div className="flex gap-4">{i.mediaId && <Pic src={`/api/media/${i.mediaId}`} alt="" />}<div className="min-w-0 flex-1 text-sm">
  <p className="mb-1 text-slate-500">{i.scheduledAt ? time(i.scheduledAt) : "Right after approval"}{i.label && ` · ${i.label}`}{p.topic !== "STANDARD" && ` · ${TOPICS[p.topic]}: ${p.title}`}</p>
  <p className="whitespace-pre-line break-words text-slate-900">{p.text}</p>{p.button && <p className="mt-2 break-all text-xs text-slate-500">Button: {BUTTONS[p.button]}{p.url && ` → ${p.url}`}</p>}{i.source === "ai" && i.status === "draft" && <p className="mt-2 text-xs text-slate-500">Written by AI. Check the facts first.</p>}</div></div>; };

export async function GbpPosts({ client: c, location, olderHref }: { client: Client; location?: string; olderHref: string }) {
  const { places, place } = await start(c, location);
  if (!place) return <NotLinked c={c} />;
  const [items, live] = await Promise.all([itemsOf(c.id, "post"), gbpPosts(place.location).catch((e: unknown) => ({ error: plain(e) }))]);
  return <>
    <Waiting c={c} place={place} back="posts" items={items.waiting} body={(i) => <><Post i={i} /><Can permission="edit_content"><details><summary className={more}>Edit</summary><form action={updatePost} className="mt-3 space-y-4"><Ids c={c} place={place} /><input type="hidden" name="id" value={i.id} /><PostFields p={i.data as PostData} at={i.scheduledAt} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">Save</SubmitButton></form></details></Can></>} />
    {items.planned.length > 0 && <Card title={`Approved, going out later · ${items.planned.length}`} className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{items.planned.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><span className="min-w-0 flex-1"><strong className="font-medium text-slate-900">{i.scheduledAt ? time(i.scheduledAt) : "Next run"}</strong>{i.label && <span className="text-slate-500"> · {i.label}</span>}<span className="block truncate text-slate-600">{(i.data as PostData).text}</span></span><form action={discardItems}><Ids c={c} place={place} back="posts" /><input type="hidden" name="id" value={i.id} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="…" confirm="Cancel this post?">Cancel</SubmitButton></form></li>)}</ul></Card>}
    <Picker c={c} places={places} id={place.id} part="posts" />
    <Can permission="edit_content"><Card title="Write a month of posts with AI" className="mb-6"><form action={planPosts} className="flex flex-wrap items-center gap-2"><Ids c={c} place={place} /><input name="notes" maxLength={1500} className="input min-w-0 flex-1 basis-56" placeholder="Offers or news to mention (optional)" aria-label="Notes for the posts" /><SubmitButton permission="edit_content" className="btn-primary" pendingText="Writing…">Write 4 posts</SubmitButton></form><p className="mt-2 text-xs text-slate-500">One a week, each answering one of your keywords. They wait for approval.</p></Card>
      <Card className="mb-6"><details><summary className="cursor-pointer text-sm font-semibold text-slate-900">Write one yourself</summary><form action={createPost} className="mt-4 space-y-4"><Ids c={c} place={place} /><PostFields /><Everywhere n={places.length} /><SubmitButton permission="edit_content" className="btn-primary" pendingText="Saving…">Save as draft</SubmitButton></form></details></Card></Can>
    <Card title="On Google now" className="mb-6" padded={false}>{"error" in live ? <p className="break-words p-5 text-sm text-red-700">Posts could not be read from Google: {live.error}</p> : !live.length ? <p className="p-5 text-sm text-slate-600">No posts yet.</p> : <ul className="divide-y divide-slate-100">{live.slice(0, 10).map((p) => { const s = STATE[p.state ?? ""]; return <li key={p.name} className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm"><span className="min-w-0 flex-1 basis-60"><span className="line-clamp-2 break-words text-slate-900">{p.summary}</span><span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">{p.createTime && prettyDate(p.createTime)}{s && <Badge tone={s.tone}>{s.label}</Badge>}{p.searchUrl && <a href={p.searchUrl} target="_blank" rel="noreferrer" className="link">See it</a>}</span></span><Remove c={c} place={place} back="posts" name={p.name} what="post" /></li>; })}</ul>}</Card>
    <p className="mb-6 text-sm"><Link href={olderHref} className="link">Older drafts and other writing tools</Link></p>
  </>;
}

// ── Products ─────────────────────────────────────────────────────────────────
function ProductForm({ c, place, p }: { c: Client; place: ProfilePlace; p?: GbpProduct }) {
  return <form action={saveProfileProduct} className="mt-4 space-y-4"><Ids c={c} place={place} />{p && <input type="hidden" name="id" value={p.id} />}
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Name"><input name="name" required maxLength={58} defaultValue={p?.name} className="input" /></Field><Field label="Category"><input name="category" maxLength={58} defaultValue={p?.category} className="input" /></Field><Field label="Price (optional)"><input name="price" maxLength={40} defaultValue={p?.price} className="input" /></Field><Field label="Link"><input name="link" type="url" defaultValue={p?.link} placeholder="https://" className="input" /></Field></div>
    <Field label="Description"><textarea name="description" rows={5} maxLength={1000} defaultValue={p?.description} className="input" /></Field><Field label={p?.mediaId ? "New photo (optional)" : "Photo"}><input name="photo" type="file" accept="image/jpeg,image/png" className="input" /></Field>
    <SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">Save</SubmitButton></form>;
}
export async function GbpProducts({ client: c, location }: { client: Client; location?: string }) {
  const { places, place } = await start(c, location);
  if (!place) return <NotLinked c={c} />;
  const all = await productsOf(c.id), open = all.filter((p) => !p.doneAt), added = all.filter((p) => p.doneAt);
  const act = (p: GbpProduct, what: string, label: string, confirm?: string) => <form action={productAction}><Ids c={c} place={place} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="act" value={what} /><SubmitButton permission="edit_content" className={what === "done" ? "btn-primary btn-sm" : "btn btn-sm"} pendingText="…" confirm={confirm}>{label}</SubmitButton></form>;
  const copy = (label: string, text: string) => text && <div className="flex items-start justify-between gap-3 py-2"><div className="min-w-0"><p className="text-xs text-slate-500">{label}</p><p className="whitespace-pre-line break-words text-slate-900">{text}</p></div><span className="shrink-0"><CopyText text={text} /></span></div>;
  const row = (p: GbpProduct) => <li key={p.id} className="p-5"><details><summary className="cursor-pointer text-sm font-semibold text-slate-900">{p.name}{p.category && <span className="font-normal text-slate-500"> · {p.category}</span>}</summary>
    <div className="mt-3 flex flex-col gap-4 text-sm sm:flex-row">{p.mediaId && <a href={`/api/media/${p.mediaId}`} target="_blank" rel="noreferrer"><Pic src={`/api/media/${p.mediaId}`} alt={p.name} /></a>}<div className="min-w-0 flex-1 divide-y divide-slate-100">{copy("Name", p.name)}{copy("Category", p.category)}{copy("Price", p.price)}{copy("Description", p.description)}{copy("Link", p.link)}</div></div>
    {p.source === "ai" && !p.doneAt && <p className="mt-2 text-xs text-slate-500">Written by AI. Check the facts first.</p>}
    <div className="mt-3 flex flex-wrap gap-2">{act(p, p.doneAt ? "open" : "done", p.doneAt ? "Not on Google" : "I added it on Google")}{act(p, "post", "Draft a post")}{p.mediaId && act(p, "photo", "Draft its photo")}{act(p, "delete", "Delete", "Delete this product from the Hub?")}</div>
    <Can permission="edit_content"><details className="mt-3"><summary className={more}>Edit</summary><ProductForm c={c} place={place} p={p} /></details></Can></details></li>;
  return <>
    <Picker c={c} places={places} id={place.id} part="products" />
    <Card title="Products for Google" className="mb-6" actions={<a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm">Add on Google <OutArrow /></a>}>
      <p className="text-sm text-slate-600">Google doesn&apos;t let apps add products, so this is the one part done by hand: prepare them here, copy each into “Edit products” on Google, then tick it off.</p>
      <Can permission="edit_content"><form action={writeProfileProducts} className="mt-4 flex flex-wrap items-center gap-2"><Ids c={c} place={place} /><input name="notes" maxLength={1500} className="input min-w-0 flex-1 basis-56" placeholder="Products or details to include (optional)" aria-label="Notes for the products" /><SubmitButton permission="edit_content" className="btn-primary" pendingText="Writing…">Prepare with AI</SubmitButton></form>
        <details className="mt-4"><summary className={more}>Add one yourself</summary><ProductForm c={c} place={place} /></details></Can></Card>
    {open.length > 0 && <Card title={`To add on Google · ${open.length}`} className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{open.map(row)}</ul></Card>}
    {added.length > 0 && <Card title={`Added on Google · ${added.length}`} className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{added.map(row)}</ul></Card>}
  </>;
}

// ── Listings on other sites ──────────────────────────────────────────────────
const RESULT: Record<ListingResult, { label: string; tone: "green" | "red" | "gray" }> = { same: { label: "Phone matches", tone: "green" }, differs: { label: "Different phone", tone: "red" }, unread: { label: "Check by hand", tone: "gray" } };
export async function Listings({ client: c }: { client: Client }) {
  const branches = await listingsOf(c.id);
  if (!branches.length) return null;
  return <Card id="listings" title="Listings on other sites" className="mb-6 scroll-mt-24" padded={false}><p className="px-5 pt-4 text-sm text-slate-600">The same name, address and phone everywhere helps Google trust the profile. Paste each listing&apos;s link; the Hub compares the phone number.</p><div className="divide-y divide-slate-100">{branches.map((b, i) => { const n = b.sites.filter((s) => s.url).length, total = b.sites.filter((s) => !s.skip).length; return <details key={b.id} open={i === 0} className="p-5"><summary className="cursor-pointer text-sm font-semibold text-slate-900">{b.label} <span className="font-normal text-slate-500">· {n} of {total} listed</span></summary>
    <form action={saveListingLinks} className="mt-4 space-y-3"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={b.id} />
      {b.sites.map((s) => <div key={s.id} className="grid items-center gap-2 text-sm sm:grid-cols-[11rem_1fr_9rem]"><span className="font-medium text-slate-900">{s.name}</span><input name={`url:${s.id}`} type="url" defaultValue={s.url} placeholder="Link to the listing" aria-label={`${s.name} link`} className="input" /><span>{s.url ? s.result && <Badge tone={RESULT[s.result].tone}>{RESULT[s.result].label}</Badge> : <span className="flex items-center gap-3 text-xs"><a href={s.add} target="_blank" rel="noreferrer" className="link">Add</a><label className="flex items-center gap-1 text-slate-500"><input type="checkbox" name={`skip:${s.id}`} defaultChecked={s.skip} /> Not needed</label></span>}</span></div>)}
      <SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Checking…">Save and check</SubmitButton></form></details>; })}</div></Card>;
}
