import { Select } from "@/components/select";
import Link from "@/components/client-link";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { PageHeader, Card, Badge, Empty, Flash, Field, Stat } from "./ui";
import { SubmitButton } from "./client-widgets";
import { money } from "@/lib/format";
import { prettyDate } from "@/lib/dates";
import { listCollabs, thisMonth, waitingMessages } from "@/lib/creator-collabs";
import { AD_PERMISSIONS, COLLAB_STAGES, STAGE_LABEL, isMonth, monthPlan } from "@/lib/creator-collab-rules";
import { CreatorSearch, type CreatorQuery } from "./creator-search";
import { creatorLogin } from "@/lib/creator-login";
import { addCreators, draftCreatorMessage, sendCreatorMessageNow, settleCreatorMessage, updateCreator } from "@/app/(app)/social/creator-actions/actions";

const shiftMonth = (m: string, n: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const AD_LABEL = { none: "Not asked", requested: "Asked", granted: "Allowed" };

/** The month's creator collaborations: who, which stage, what is next, and the messages waiting for a yes. */
export async function CreatorsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), ids = c ? [c.id] : null;
  const asked = one(sp.month), month = asked && isMonth(asked) ? asked : thisMonth();
  const here = (m: string) => `/social/creators?client=${c?.id ?? ""}&month=${m}`, back = here(month);
  const [rows, waiting, login] = await Promise.all([listCollabs(ids, { month }), waitingMessages(ids), creatorLogin()]);
  const query: CreatorQuery = Object.fromEntries((["find", "q", "interest", "country", "min", "max", "after", "look", "replies"] as const).map((k) => [k, one(sp[k])?.slice(0, 500)]));
  const plan = monthPlan(rows.map((r) => r.c)), currency = c?.currency || rows[0]?.currency || "INR";
  const sameMoney = new Set(rows.map((r) => r.currency || "INR")).size <= 1;
  const amount = (n: number) => (sameMoney ? money(n, currency) : "Pick a client");
  return <>
    <PageHeader title="Creators" description={`${c?.name ?? "All clients"} · creator collaborations for ${monthName(month)}, from shortlist to ad.`} />
    <Flash sp={sp} />
    {(login.state === "ending" || login.state === "ended") && <p className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{login.state === "ended" ? "The creator login has ended, so search and sending are off." : `The creator login ends on ${prettyDate(login.expires!.toISOString().slice(0, 10))}.`} <Link href="/settings?tab=connections#settings-creators" className="link">Add a new one</Link></p>}
    <div className="mb-5 flex items-center gap-2 text-sm"><Link href={here(shiftMonth(month, -1))} className="btn btn-sm">← {monthName(shiftMonth(month, -1))}</Link><span className="font-semibold text-slate-900">{monthName(month)}</span><Link href={here(shiftMonth(month, 1))} className="btn btn-sm">{monthName(shiftMonth(month, 1))} →</Link></div>
    <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="Creators" value={String(plan.creators)} /><Stat label="Reels agreed" value={String(plan.reelsAgreed)} /><Stat label="Reels live" value={String(plan.reelsLive)} /><Stat label="Fees still to pay" value={amount(plan.stillToPay)} />
    </div>

    {waiting.length > 0 && <Card title={`Messages waiting (${waiting.length})`} className="mb-6" padded={false}><ul className="divide-y divide-slate-100">{waiting.map(({ m, c: x, client }) => {
      const stuck = m.status === "unsure" || m.status === "sending";
      return <li key={m.id} className="p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500"><span className="font-semibold text-slate-800">@{x.username}</span><span>{client}</span>{m.createdBy && <span>Written by {m.createdBy}</span>}{m.status !== "draft" && <Badge tone={m.status === "failed" ? "red" : "amber"}>{m.status === "failed" ? "Not sent" : "Check if it was sent"}</Badge>}</div>
        <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{m.text}</p>
        {m.error && <p className="mt-2 text-xs text-amber-800">{m.error}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {!stuck && <form action={sendCreatorMessageNow}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="back" value={back} /><SubmitButton permission="publish_content" className="btn-primary btn-sm" pendingText="Sending…" confirm={`Send this message to @${x.username} now? It can’t be taken back.`}>Approve &amp; send</SubmitButton></form>}
          <form action={settleCreatorMessage} className="flex flex-wrap gap-2"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="back" value={back} />
            <SubmitButton name="what" value="sent_by_hand" className="btn btn-sm">I sent it by hand</SubmitButton>
            {stuck && <SubmitButton name="what" value="back_to_draft" className="btn btn-sm">Not sent: back to draft</SubmitButton>}
            <SubmitButton name="what" value="reject" className="btn btn-sm">Drop</SubmitButton></form>
        </div>
      </li>;
    })}</ul></Card>}

    <Card title="This month’s creators" className="mb-6" padded={false}>
      {rows.length ? <ul className="divide-y divide-slate-100">{rows.map(({ c: x, client, currency: cur, next }) => <li key={x.id} className="p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><a href={`https://www.instagram.com/${x.username}/`} target="_blank" rel="noreferrer" className="link font-semibold">@{x.username}</a>{!c && <span className="text-slate-500">{client}</span>}<Badge tone={x.stage === "declined" ? "gray" : ["live", "ad", "done"].includes(x.stage) ? "green" : "blue"}>{STAGE_LABEL[x.stage]}</Badge>
          {x.followers !== null && <span className="text-slate-500">{x.followers.toLocaleString("en-IN")} followers</span>}{x.fee !== null && <span className="text-slate-500">{x.fee ? money(x.fee, cur || "INR") : "Products only"}{x.fee > 0 && x.paid ? " · paid" : ""}</span>}{x.reelDate && <span className="text-slate-500">Reel {prettyDate(x.reelDate)}</span>}</div>
        {next && <p className={`mt-1 text-sm ${next.late ? "font-medium text-amber-800" : "text-slate-700"}`}>Next: {next.text}</p>}
        {(x.reason || x.deliverables) && <p className="mt-1 text-xs text-slate-500">{[x.deliverables, x.reason].filter(Boolean).join(" · ")}</p>}
        <details className="mt-2"><summary>Update or write a message</summary>
          <form action={updateCreator} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input type="hidden" name="clientId" value={x.clientId} /><input type="hidden" name="username" value={x.username} /><input type="hidden" name="month" value={x.month} /><input type="hidden" name="back" value={back} />
            <Field label="Stage"><Select name="stage" defaultValue={x.stage} className="input">{COLLAB_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</Select></Field>
            <Field label={`Fee (${cur || "INR"})`} hint="Numbers only. 0 means products only."><input name="fee" type="number" min="0" step="any" defaultValue={x.fee ?? ""} className="input" /></Field>
            <Field label="Reel goes live"><input name="reel_date" type="date" defaultValue={x.reelDate ?? ""} className="input" /></Field>
            <Field label="Ad permission"><Select name="ad_permission" defaultValue={x.adPermission} className="input">{AD_PERMISSIONS.map((s) => <option key={s} value={s}>{AD_LABEL[s]}</option>)}</Select></Field>
            <Field label="What they make" hint="For example 1 reel and 3 stories. Up to 300 characters."><input name="deliverables" maxLength={300} defaultValue={x.deliverables ?? ""} className="input" /></Field>
            <Field label="Draft reel link" hint="Where the draft can be watched. One full web address, starting with https://."><input name="draft_url" type="url" defaultValue={x.draftUrl ?? ""} className="input" /></Field>
            <Field label="Live reel link" hint="The reel on Instagram. One full web address, starting with https://."><input name="post_url" type="url" defaultValue={x.postUrl ?? ""} className="input" /></Field>
            <Field label="Note" hint="No phone numbers or emails"><input name="note" maxLength={1000} defaultValue={x.note ?? ""} className="input" /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="paid" defaultChecked={x.paid} /> Creator paid</label>
            <div className="sm:col-span-2 lg:col-span-3"><SubmitButton className="btn-primary btn-sm">Save</SubmitButton></div>
          </form>
          <form action={draftCreatorMessage} className="mt-4 space-y-2"><input type="hidden" name="clientId" value={x.clientId} /><input type="hidden" name="username" value={x.username} /><input type="hidden" name="back" value={back} />
            <Field label="Message" hint="What the creator will read. Up to 1,000 characters."><textarea name="text" required maxLength={1000} rows={4} className="input" /></Field><SubmitButton className="btn btn-sm">Save for approval</SubmitButton></form>
        </details>
      </li>)}</ul> : <div className="p-5"><Empty title={`No creators planned for ${monthName(month)}`}>{c ? "Add usernames below, or ask Claude to find creators and save them here." : "Pick a client to add creators."}</Empty></div>}
    </Card>

    {c && <CreatorSearch c={c} month={month} back={back} q={query} />}

    {c && <Card title="Add creators by username"><form action={addCreators} className="space-y-3"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="month" value={month} /><input type="hidden" name="back" value={back} />
      <Field label="Instagram usernames or profile links" hint="One per line or separated by commas"><textarea name="usernames" required rows={3} className="input" placeholder={"@creatorone\nhttps://www.instagram.com/creatortwo"} /></Field><SubmitButton className="btn-primary btn-sm">Add to {monthName(month)}</SubmitButton></form></Card>}
  </>;
}
