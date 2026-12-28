import type { ReactNode } from "react";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { acceptEdits, approveAllProfile, approveProfile, optimiseAll, discardProfile, saveProfileEdit, trackProfileLink, undoProfile, writeProfileText } from "@/app/(app)/local/profile-actions/actions";
import { profileChanges, profilePlaces } from "@/lib/gbp-profile";
import { outsideEdits } from "@/lib/gbp-check";
import { itemsOf } from "@/lib/gbp-items";
import { profileReport } from "@/lib/gbp-optimise";
import { DAYS, EDIT_LABEL, attributeChoices, attributeName, MAX_DESCRIPTION, dayName, holidayRows, hoursText, isTracked, serviceTitle, servicesText, showValue, type ProfileEdit, type ProfileValue, type Special } from "@/lib/gbp-profile-rules";
import { gbpFindCategories } from "@/lib/integrations/google-business";
import { prettyDate, today as todayIst } from "@/lib/dates";
import { cn } from "@/lib/format";
import { SubmitButton } from "./client-widgets";
import { HolidayRows } from "./holiday-rows";
import { OutArrow } from "./move-arrow";
import { Can } from "./permissions";
import { Badge, Card } from "./ui";

const chip = (on: boolean) => cn("btn btn-sm", on && "border-blue-600! bg-blue-600! text-white!");
const Lines = ({ of }: { of: string[] }) => of.length ? <ul className="space-y-0.5">{of.map((l, i) => <li key={i} className="whitespace-pre-line break-words">{l}</li>)}</ul> : <p className="text-slate-500">Empty</p>;

/** Only what differs for lists; the whole text otherwise. */
function Compare({ edit, before, after }: { edit: ProfileEdit; before: ProfileValue | null; after: ProfileValue }) {
  const show = (v: ProfileValue) => edit === "holidays" ? holidayRows(v as Special[]).map((r) => `${prettyDate(r.date)}: ${r.hours || "Closed"}`) : edit === "opening" && String(v).length === 10 ? [prettyDate(String(v))] : showValue(edit, v);
  const a = before ? show(before) : [], b = show(after), list = typeof after !== "string" && edit !== "categories", gone = list ? a.filter((x) => !b.includes(x)) : a, added = list ? b.filter((x) => !a.includes(x)) : b;
  return <div className="grid gap-4 text-sm sm:grid-cols-2">
    <div className="min-w-0"><p className="mb-1 text-xs font-medium text-slate-500">On Google now</p><div className="text-slate-600"><Lines of={gone} /></div></div>
    <div className="min-w-0"><p className="mb-1 text-xs font-medium text-slate-500">New</p><div className="text-slate-900">{list && !added.length ? <p>Removed</p> : <Lines of={added} />}</div></div>
  </div>;
}

/** Local → Profile: what Google shows, one Edit per part. Edits wait at the top until someone approves them. */
export async function GbpProfile({ client: c, location, open, search }: { client: Client; location?: string; open?: string; search?: string }) {
  const places = await profilePlaces(c.id);
  if (!places.length) return <Card className="mb-6"><p className="text-sm text-slate-600">Link {c.name}&apos;s Google Business Profile in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link> to edit it here.</p></Card>;
  const place = places.find((p) => p.id === location) ?? places[0], today = todayIst();
  const words = search?.trim().slice(0, 60) ?? "";
  const [changes, items, outside, live, found] = await Promise.all([profileChanges(c.id), itemsOf(c.id), outsideEdits(c.id), profileReport(c, place).then((r) => ({ ...r, now: r.values }), (e: unknown) => ({ error: (e instanceof Error ? e.message : "Unknown error").replace(/^\[[\w-]+\]\s*(\d+:\s*)?/, "") })), words ? gbpFindCategories(words).catch(() => []) : []]);
  const ids = (edit?: ProfileEdit) => <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={place.id} />{edit && <input type="hidden" name="edit" value={edit} />}</>;
  const save = <SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Saving…">Save as draft</SubmitButton>;
  const form = (edit: ProfileEdit, body: ReactNode) => <form action={saveProfileEdit} className="space-y-3">{ids(edit)}{body}{save}</form>;
  const ai = (edit: "description" | "services" | "categories", label: string) => <Can permission="edit_content"><form action={writeProfileText} className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">{ids(edit)}{edit !== "categories" && <input name="notes" maxLength={1500} className="input min-w-0 flex-1 basis-56" placeholder="Facts to mention (optional)" aria-label={`Facts for the ${edit}`} />}<SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Writing…">{label}</SubmitButton></form></Can>;
  const part = (edit: ProfileEdit, summary: ReactNode, body: ReactNode) => <details key={edit} id={edit} name="profile-part" open={open === edit} className="group scroll-mt-24">
    <summary className="flex cursor-pointer list-none items-start justify-between gap-4 p-5 [&::-webkit-details-marker]:hidden"><span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">{EDIT_LABEL[edit]}</span><span className="mt-0.5 block break-words text-sm text-slate-600">{summary}</span></span><span className="shrink-0 text-sm font-medium text-blue-700"><span className="group-open:hidden">Edit</span><span className="hidden group-open:inline">Close</span></span></summary>
    <div className="px-5 pb-5">{body}</div>
  </details>;

  const waiting = changes.waiting.length > 0 && <Card id="waiting" title={`Waiting for approval · ${changes.waiting.length}`} className="mb-6 scroll-mt-24" padded={false} actions={changes.waiting.length > 1 && <Can permission="publish_content"><form action={approveAllProfile}>{ids()}{changes.waiting.map((w) => <input key={w.id} type="hidden" name="id" value={w.id} />)}<SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Sending…" confirm={`Send all ${changes.waiting.length} edits to Google? Customers will see them.`}>Approve all</SubmitButton></form></Can>}><ul className="divide-y divide-slate-100">{changes.waiting.map((w) => <li key={w.id} className="space-y-3 p-5">
    <p className="text-sm"><strong className="text-slate-900">{EDIT_LABEL[w.edit]}</strong>{w.label && <span className="text-slate-500"> · {w.label}</span>}</p>
    {w.after !== null && <Compare edit={w.edit} before={w.before} after={w.after} />}
    {w.error && <p className="break-words rounded bg-red-50 px-2 py-1 text-xs text-red-700">Google refused it: {w.error}</p>}
    {w.source === "ai" && <p className="text-xs text-slate-500">Written by AI. Check the facts first.</p>}
    <form className="flex flex-wrap gap-2">{ids()}<input type="hidden" name="id" value={w.id} />
      <SubmitButton formAction={approveProfile} permission="publish_content" className="btn-primary btn-sm" pendingText="Sending…" confirm="Send this to Google? Customers will see it.">Approve and send</SubmitButton>
      <SubmitButton formAction={discardProfile} permission="edit_content" className="btn btn-sm" pendingText="…">Discard</SubmitButton></form>
  </li>)}</ul></Card>;

  const picker = places.length > 1 && <nav aria-label="Location" className="mb-4 flex flex-wrap gap-2">{places.map((p) => <Link key={p.id} href={`/local?${new URLSearchParams({ client: c.id, part: "profile", loc: p.id })}`} aria-current={p.id === place.id ? "page" : undefined} className={chip(p.id === place.id)}>{p.short}</Link>)}</nav>;
  const sent = changes.sent.length > 0 && <details className="mb-6"><summary className="cursor-pointer text-sm font-medium text-blue-700">Sent in the last 30 days ({changes.sent.length})</summary><ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">{changes.sent.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
    <span className="min-w-0">{EDIT_LABEL[s.edit]}{s.label && <span className="text-slate-500"> · {s.label}</span>}<span className="block text-xs text-slate-500">{prettyDate(s.appliedAt)}</span></span>
    {s.status === "undone" ? <Badge tone="gray">Undone</Badge> : s.before !== null && <Can permission="publish_content"><form action={undoProfile}>{ids()}<input type="hidden" name="id" value={s.id} /><SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Undoing…" confirm="Put the old value back on Google?">Undo</SubmitButton></form></Can>}
  </li>)}</ul></details>;

  const link = (part: string, more: Record<string, string> = {}) => `/local?${new URLSearchParams({ client: c.id, part, loc: place.id, ...more })}`;
  const others = (["post", "photo"] as const).flatMap((k) => { const n = items.waiting.filter((i) => i.kind === k).length; return n ? [<Link key={k} href={`${link(`${k}s`)}#waiting`} className="link">{n} {k}{n === 1 ? "" : "s"}</Link>] : []; });
  const more = others.length > 0 && <p className="mb-6 text-sm text-slate-600">Also waiting for approval: {others[0]}{others[1] && <> and {others[1]}</>}.</p>;
  const changed = outside.length > 0 && <Card title="Changed outside the Hub" className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{outside.map((o) => <li key={o.id} className="space-y-3 p-5 text-sm">
    {o.label && <p className="font-semibold text-slate-900">{o.label}</p>}
    {o.changes.map((x) => <p key={x.what} className="break-words text-slate-600"><strong className="text-slate-900">{x.what}</strong>: {x.from || "empty"} → <span className="text-slate-900">{x.to || "empty"}</span>{x.edit && <> <Link href={`/local?${new URLSearchParams({ client: c.id, part: "profile", loc: o.id, edit: x.edit })}#${x.edit}`} className="link">Edit</Link></>}</p>)}
    <form action={acceptEdits}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={o.id} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">This is right</SubmitButton></form>
  </li>)}</ul></Card>;

  if ("error" in live) return <>{waiting}{more}{changed}{picker}<Card className="mb-6"><p className="break-words text-sm text-red-700">The profile could not be read from Google: {live.error}</p></Card>{sent}</>;
  const { raw, now, metas, keywords, items: checks } = live, left = checks.filter((x) => !x.done), used = keywords.filter((k) => k.usedIn.length).length;
  const task = (x: (typeof checks)[number]) => <li key={x.key} className="flex items-start justify-between gap-4 py-2.5"><span className="min-w-0"><strong className="font-medium text-slate-900">{x.label}</strong><span className="block text-slate-600">{x.todo}</span></span><Link href={x.part === "profile" ? `${link("profile", x.edit ? { edit: x.edit } : {})}#${x.edit}` : link(x.part)} className="link shrink-0">{x.key === "keywords" ? "See" : x.part === "profile" ? "Edit" : "Open"}</Link></li>;
  const todo = <Card className="mb-6" title={left.length ? `Profile ${checks.length - left.length} of ${checks.length} complete` : "Profile complete"}>
    <div className="mb-4 h-2 overflow-hidden rounded bg-slate-100"><div className="h-full rounded bg-blue-600" style={{ width: `${Math.round(((checks.length - left.length) / checks.length) * 100)}%` }} /></div>
    {left.length > 0 && <><ul className="divide-y divide-slate-100 text-sm">{left.slice(0, 4).map(task)}</ul>{left.length > 4 && <details className="mt-1 border-t border-slate-100 pt-3"><summary className="cursor-pointer text-sm font-medium text-blue-700">{left.length - 4} more</summary><ul className="divide-y divide-slate-100 text-sm">{left.slice(4).map(task)}</ul></details>}
      <Can permission="edit_content"><form action={optimiseAll} className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">{ids()}<input name="notes" maxLength={1500} className="input min-w-0 flex-1 basis-56" placeholder="Facts to mention (optional)" aria-label="Facts for the AI" /><SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Writing, up to 2 minutes…">Write what&apos;s missing with AI</SubmitButton></form><p className="mt-2 text-xs text-slate-500">Uses your keywords and the client&apos;s saved details. Everything waits for approval.</p></Can></>}
    {keywords.length > 0 && <details id="keywords" open={open === "keywords"} className="mt-4 scroll-mt-24"><summary className="cursor-pointer text-sm font-medium text-blue-700">Your keywords: {used} of {keywords.length} used</summary><ul className="mt-2 divide-y divide-slate-100 text-sm">{keywords.map((k) => <li key={k.keyword} className="flex justify-between gap-4 py-2"><span className="min-w-0 break-words text-slate-900">{k.keyword}{k.searches ? <span className="text-slate-500"> · {k.searches.toLocaleString("en-IN")} searches a month</span> : null}</span><span className={cn("shrink-0", k.usedIn.length ? "text-green-700" : "text-slate-500")}>{k.usedIn.length ? k.usedIn.join(", ") : "Not used"}</span></li>)}</ul><p className="mt-2 text-xs text-slate-500">Use only the ones that are true for this business. Repeating keywords can get a profile suspended.</p></details>}
  </Card>;
  const attr = new Map(now.attributes.map((a) => [a.name, a.value])), groups = [...new Set(metas.map((m) => m.groupDisplayName || "Other"))], setCount = now.attributes.filter((a) => a.value !== null).length;
  const feature = (m: (typeof metas)[number]) => {
    const name = attributeName(m), v = attr.get(name) ?? null, label = m.displayName ?? name, flag = <input type="hidden" name={`set:${name}`} value="1" />;
    if (m.valueType === "URL") return <label key={name} className="block text-sm">{flag}<span className="mb-1 block">{label}</span><input name={name} type="url" defaultValue={typeof v === "string" ? v : ""} placeholder="https://" className="input" /></label>;
    if (m.valueType === "REPEATED_ENUM") return <fieldset key={name} className="text-sm sm:col-span-2">{flag}<legend className="mb-1">{label}</legend><div className="flex flex-wrap gap-x-4 gap-y-1">{attributeChoices(m).map((o) => <label key={o.value} className="flex items-center gap-2"><input type="checkbox" name={name} value={o.value} defaultChecked={Array.isArray(v) && v.includes(o.value)} />{o.label}</label>)}</div></fieldset>;
    const choices = m.valueType === "BOOL" ? [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] : attributeChoices(m);
    return <label key={name} className="flex items-center justify-between gap-3 text-sm">{flag}<span className="min-w-0">{label}</span><select name={name} defaultValue={v === true ? "yes" : v === false ? "no" : typeof v === "string" ? v : ""} className="input w-36! shrink-0"><option value="">Not set</option>{choices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
  };
  const own = [...(now.categories.primary ? [now.categories.primary] : []), ...now.categories.additional], choices = [...own, ...found.filter((x) => !own.some((o) => o.name === x.name))];
  const hours = hoursText(now.hours), google = now.services.filter((s) => !s.freeFormServiceItem);
  return <>{waiting}{more}{changed}{picker}{todo}
    <Card title={place.label} className="mb-6" padded={false} actions={<a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm">Name and address on Google <OutArrow /></a>}>
      <div className="divide-y divide-slate-100">
        {part("categories", own.length ? own.map((x) => x.displayName).join(", ") : "None yet", <>
          <form action="/local" className="mb-4 flex gap-2"><input type="hidden" name="client" value={c.id} /><input type="hidden" name="part" value="profile" /><input type="hidden" name="loc" value={place.id} /><input type="hidden" name="edit" value="categories" /><input name="cq" defaultValue={words} className="input min-w-0 max-w-xs" placeholder="Find a category, like repair" aria-label="Find a category" /><button className="btn btn-sm">Search</button></form>
          {words && !found.length && <p className="mb-3 text-sm text-slate-600">Google has no category matching “{words}”.</p>}
          {choices.length > 0 && form("categories", <><div className="max-h-80 overflow-y-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-500"><th className="w-14 py-1 font-medium">Main</th><th className="w-14 py-1 font-medium">Extra</th><th className="py-1 font-medium">Category</th></tr></thead><tbody>{choices.map((x) => { const val = `${x.name}|${x.displayName}`; return <tr key={x.name} className="border-t border-slate-100"><td className="py-2"><input type="radio" name="primary" required value={val} defaultChecked={now.categories.primary?.name === x.name} aria-label={`${x.displayName} as main category`} /></td><td className="py-2"><input type="checkbox" name="also" value={val} defaultChecked={now.categories.additional.some((a) => a.name === x.name)} aria-label={`${x.displayName} as extra category`} /></td><td className="py-2">{x.displayName}</td></tr>; })}</tbody></table></div><p className="text-xs text-slate-500">Choose only what the business is. Changing the main category can change its ranking and which services it can list.</p></>)}{ai("categories", "Suggest categories with AI")}</>)}
        {part("website", now.website ? <>{now.website}{!isTracked(now.website) && <span className="mt-1 block text-amber-700">Visits aren&apos;t tracked</span>}</> : "No link yet", <>
          {form("website", <input name="website" type="url" required defaultValue={now.website} className="input" aria-label="Website link" />)}
          {now.website && !isTracked(now.website) && <form action={trackProfileLink} className="mt-4 border-t border-slate-100 pt-4">{ids()}<SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">Add tracking to this link</SubmitButton><p className="mt-2 text-xs text-slate-500">Shows visits and leads from this profile as “business-profile” in Analytics.</p></form>}</>)}
        {part("description", now.description ? `${now.description.slice(0, 140)}${now.description.length > 140 ? "…" : ""}` : "No description yet", <>
          {form("description", <textarea name="description" required rows={6} maxLength={MAX_DESCRIPTION} defaultValue={now.description} className="input" aria-label="Description" />)}{ai("description", "Write with AI")}</>)}
        {part("services", now.services.length ? `${now.services.length} listed` : raw.metadata?.canModifyServiceList === false ? "Google has no service list for this category" : "None listed yet", <>
          {google.length > 0 && <p className="mb-3 text-xs text-slate-500">Kept as they are, chosen from Google&apos;s own list: {google.map(serviceTitle).join(", ")}.</p>}
          {form("services", <><textarea name="services" rows={8} defaultValue={servicesText(now.services)} placeholder={"Screen replacement | Cracked or dark screens replaced the same day\nData recovery"} className="input" aria-label="Services" /><p className="text-xs text-slate-500">One per line: name | short description.</p></>)}{ai("services", "Write descriptions with AI")}</>)}
        {part("phone", [now.phone.primary, ...now.phone.additional].filter(Boolean).join(", ") || "No number yet", form("phone", <><div className="grid gap-2 sm:grid-cols-3"><input name="phone" type="tel" required defaultValue={now.phone.primary} className="input" aria-label="Main number" placeholder="Main number" /><input name="phone2" type="tel" defaultValue={now.phone.additional[0]} className="input" aria-label="Second number" placeholder="Second number" /><input name="phone3" type="tel" defaultValue={now.phone.additional[1]} className="input" aria-label="Third number" placeholder="Third number" /></div><p className="text-xs text-slate-500">The first is the one people call. Google may ask you to confirm a new number.</p></>))}
        {part("hours", hours ? (now.hours.length ? ((n) => `Open ${n} ${n === 1 ? "day" : "days"} a week`)(DAYS.filter((d) => hours[d]).length) : "No hours yet") : "Unusual hours: edit them on Google", hours ? form("hours", <><div className="grid gap-2">{DAYS.map((d) => <label key={d} className="flex items-center gap-3 text-sm"><span className="w-24 shrink-0">{dayName(d)}</span><input name={d} defaultValue={hours[d]} placeholder="Closed" className="input min-w-0 max-w-xs" /></label>)}</div><p className="text-xs text-slate-500">Like 10:00-19:00, or 10:00-14:00, 16:00-20:00 for a break. Empty means closed.</p></>) : <p className="text-sm text-slate-600">These hours can&apos;t be shown day by day here.</p>)}
        {part("holidays", now.holidays.length ? holidayRows(now.holidays).slice(0, 3).map((h) => `${prettyDate(h.date)}: ${h.hours || "closed"}`).join(" · ") : "No holiday dates set", form("holidays", <><HolidayRows key={place.id} rows={holidayRows(now.holidays)} today={today} />{places.length > 1 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="everywhere" /> Add these dates to all {places.length} locations</label>}<p className="text-xs text-slate-500">Leave the hours empty for closed all day.</p></>))}
        {part("attributes", metas.length ? (setCount ? `${setCount} set` : "None set yet") : "Could not be read from Google", metas.length ? form("attributes", <><div className="space-y-2">{groups.map((g) => <details key={g} className="rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-medium text-slate-900">{g}</summary><div className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">{metas.filter((m) => (m.groupDisplayName || "Other") === g).map(feature)}</div></details>)}</div><p className="text-xs text-slate-500">Only set what is true. Google offers these for the main category.</p></>) : <p className="text-sm text-slate-600">Try again in a few minutes.</p>)}
        {part("opening", now.opening ? prettyDate(now.opening.length === 7 ? `${now.opening}-01` : now.opening) : "Not set", form("opening", <><input name="opening" type="date" required max={today} defaultValue={now.opening.length === 10 ? now.opening : now.opening.length === 7 ? `${now.opening}-01` : ""} className="input w-44!" aria-label="Opening date" /><p className="text-xs text-slate-500">Use the 1st if you only know the month.</p></>))}
      </div>
    </Card>{sent}</>;
}
