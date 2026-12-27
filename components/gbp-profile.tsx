import type { ReactNode } from "react";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { approveAllProfile, approveProfile, discardProfile, saveProfileEdit, trackProfileLink, undoProfile, writeProfileText } from "@/app/(app)/local/profile-actions/actions";
import { profileChanges, profilePlaces } from "@/lib/gbp-profile";
import { DAYS, EDIT_LABEL, MAX_DESCRIPTION, dayName, holidayRows, hoursText, isTracked, serviceTitle, servicesText, showValue, valuesOf, type ProfileEdit, type ProfileValue, type Special } from "@/lib/gbp-profile-rules";
import { gbpEditable } from "@/lib/integrations/google-business";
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
  const show = (v: ProfileValue) => edit === "holidays" ? holidayRows(v as Special[]).map((r) => `${prettyDate(r.date)}: ${r.hours || "Closed"}`) : showValue(edit, v);
  const a = before ? show(before) : [], b = show(after), list = Array.isArray(after), gone = list ? a.filter((x) => !b.includes(x)) : a, added = list ? b.filter((x) => !a.includes(x)) : b;
  return <div className="grid gap-4 text-sm sm:grid-cols-2">
    <div className="min-w-0"><p className="mb-1 text-xs font-medium text-slate-500">On Google now</p><div className="text-slate-600"><Lines of={gone} /></div></div>
    <div className="min-w-0"><p className="mb-1 text-xs font-medium text-slate-500">New</p><div className="text-slate-900">{list && !added.length ? <p>Removed</p> : <Lines of={added} />}</div></div>
  </div>;
}

/** Local → Profile: what Google shows, one Edit per part. Edits wait at the top until someone approves them. */
export async function GbpProfile({ client: c, location, open }: { client: Client; location?: string; open?: string }) {
  const places = await profilePlaces(c.id);
  if (!places.length) return <Card className="mb-6"><p className="text-sm text-slate-600">Link {c.name}&apos;s Google Business Profile in <Link href={`/clients/${c.id}/edit#lead-sources`} className="link">Client setup → Leads & listings</Link> to edit it here.</p></Card>;
  const place = places.find((p) => p.id === location) ?? places[0], today = todayIst();
  const [changes, live] = await Promise.all([profileChanges(c.id), gbpEditable(place.id).then((raw) => ({ raw, now: valuesOf(raw, today) }), (e: unknown) => ({ error: (e instanceof Error ? e.message : "Unknown error").replace(/^\[[\w-]+\]\s*(\d+:\s*)?/, "") }))]);
  const ids = (edit?: ProfileEdit) => <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="location" value={place.id} />{edit && <input type="hidden" name="edit" value={edit} />}</>;
  const save = <SubmitButton permission="edit_content" className="btn-primary btn-sm" pendingText="Saving…">Save as draft</SubmitButton>;
  const form = (edit: ProfileEdit, body: ReactNode) => <form action={saveProfileEdit} className="space-y-3">{ids(edit)}{body}{save}</form>;
  const ai = (edit: "description" | "services", label: string) => <Can permission="edit_content"><form action={writeProfileText} className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">{ids(edit)}<input name="notes" maxLength={1500} className="input min-w-0 flex-1 basis-56" placeholder="Facts to mention (optional)" aria-label={`Facts for the ${edit}`} /><SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Writing…">{label}</SubmitButton></form></Can>;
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

  if ("error" in live) return <>{waiting}{picker}<Card className="mb-6"><p className="break-words text-sm text-red-700">The profile could not be read from Google: {live.error}</p></Card>{sent}</>;
  const { raw, now } = live, hours = hoursText(now.hours), google = now.services.filter((s) => !s.freeFormServiceItem);
  return <>{waiting}{picker}
    <Card title={place.label} className="mb-6" padded={false} actions={<a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm">Phone, photos and categories on Google <OutArrow /></a>}>
      <div className="divide-y divide-slate-100">
        {part("website", now.website ? <>{now.website}{!isTracked(now.website) && <span className="mt-1 block text-amber-700">Visits aren&apos;t tracked</span>}</> : "No link yet", <>
          {form("website", <input name="website" type="url" required defaultValue={now.website} className="input" aria-label="Website link" />)}
          {now.website && !isTracked(now.website) && <form action={trackProfileLink} className="mt-4 border-t border-slate-100 pt-4">{ids()}<SubmitButton permission="edit_content" className="btn btn-sm" pendingText="Saving…">Add tracking to this link</SubmitButton><p className="mt-2 text-xs text-slate-500">Shows visits and leads from this profile as “business-profile” in Analytics.</p></form>}</>)}
        {part("description", now.description ? `${now.description.slice(0, 140)}${now.description.length > 140 ? "…" : ""}` : "No description yet", <>
          {form("description", <textarea name="description" required rows={6} maxLength={MAX_DESCRIPTION} defaultValue={now.description} className="input" aria-label="Description" />)}{ai("description", "Write with AI")}</>)}
        {part("services", now.services.length ? `${now.services.length} listed` : raw.metadata?.canModifyServiceList === false ? "Google has no service list for this category" : "None listed yet", <>
          {google.length > 0 && <p className="mb-3 text-xs text-slate-500">Kept as they are, chosen from Google&apos;s own list: {google.map(serviceTitle).join(", ")}.</p>}
          {form("services", <><textarea name="services" rows={8} defaultValue={servicesText(now.services)} placeholder={"Screen replacement | Cracked or dark screens replaced the same day\nData recovery"} className="input" aria-label="Services" /><p className="text-xs text-slate-500">One per line: name | short description.</p></>)}{ai("services", "Write descriptions with AI")}</>)}
        {part("hours", hours ? (now.hours.length ? ((n) => `Open ${n} ${n === 1 ? "day" : "days"} a week`)(DAYS.filter((d) => hours[d]).length) : "No hours yet") : "Unusual hours: edit them on Google", hours ? form("hours", <><div className="grid gap-2">{DAYS.map((d) => <label key={d} className="flex items-center gap-3 text-sm"><span className="w-24 shrink-0">{dayName(d)}</span><input name={d} defaultValue={hours[d]} placeholder="Closed" className="input min-w-0 max-w-xs" /></label>)}</div><p className="text-xs text-slate-500">Like 10:00-19:00, or 10:00-14:00, 16:00-20:00 for a break. Empty means closed.</p></>) : <p className="text-sm text-slate-600">These hours can&apos;t be shown day by day here.</p>)}
        {part("holidays", now.holidays.length ? holidayRows(now.holidays).slice(0, 3).map((h) => `${prettyDate(h.date)}: ${h.hours || "closed"}`).join(" · ") : "No holiday dates set", form("holidays", <><HolidayRows key={place.id} rows={holidayRows(now.holidays)} today={today} />{places.length > 1 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="everywhere" /> Add these dates to all {places.length} locations</label>}<p className="text-xs text-slate-500">Leave the hours empty for closed all day.</p></>))}
      </div>
    </Card>{sent}</>;
}
