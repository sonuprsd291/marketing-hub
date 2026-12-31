import { Select } from "@/components/select";
import Link from "@/components/client-link";
import { and, asc, desc, eq } from "drizzle-orm";
import { ChooseClient } from "@/components/choose-client";
import { db, contentHubItems, contentRequests } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { HUB_KINDS, KIND_LABEL, STAGE_LABEL, requestState, type HubStage } from "@/lib/content-hub-rules";
import { indiaWords } from "@/lib/post-rules";
import { askForContent, takeBackRequest } from "@/app/(app)/social/content-hub-actions/actions";
import { PageHeader, Card, Badge, Empty, Field, Flash } from "./ui";
import { SubmitButton } from "./client-widgets";

const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "No date");
const TONE: Record<HubStage, "gray" | "blue" | "green"> = { planned: "gray", making: "gray", check: "blue", ready: "blue", sent: "green", posted: "green" };

/** Both directions on one page: what Content Hub is making for this client, and what was asked of it from here. */
export async function ContentHubPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title="Content Hub" description="What is being made in Content Hub, and what you asked it to make." /><ChooseClient path="/social/content-hub" why="Content Hub makes content for one client at a time." /></>;
  const [items, asked] = await Promise.all([
    db.select().from(contentHubItems).where(eq(contentHubItems.clientId, c.id)).orderBy(asc(contentHubItems.day), asc(contentHubItems.title)),
    db.select().from(contentRequests).where(and(eq(contentRequests.clientId, c.id))).orderBy(desc(contentRequests.createdAt)).limit(30),
  ]);
  const back = `/social/content-hub?client=${c.id}`, byRef = new Map(items.map((x) => [x.ref, x])), seen = items.reduce<Date | null>((m, x) => (!m || x.seenAt > m ? x.seenAt : m), null);
  return <>
    <PageHeader title="Content Hub" description={`${c.name} · what is being made in Content Hub, and what you asked it to make.`} />
    <Flash sp={sp} />
    <Card title="Ask for new content" className="mb-6">
      <form action={askForContent} className="grid gap-4 sm:grid-cols-2"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />
        <div className="sm:col-span-2"><Field label="What is it about?" hint="One subject for one piece, in a few words. Up to 200 characters."><input name="topic" required maxLength={200} className="input" placeholder="e.g. How to choose a first piano" /></Field></div>
        <Field label="Kind"><Select name="kind" className="input" defaultValue="reel">{HUB_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</Select></Field>
        <Field label="Day to post (optional)"><input type="date" name="day" className="input" /></Field>
        <div className="sm:col-span-2"><Field label="Notes (optional)" hint="What the writer or designer should know: facts, links, must-haves. Up to 1,000 characters."><textarea name="note" rows={3} maxLength={1000} className="input" /></Field></div>
        <div className="sm:col-span-2"><SubmitButton className="btn-primary" pendingText="Asking…">Ask Content Hub</SubmitButton></div>
      </form>
      <p className="mt-3 text-xs text-slate-500">Content Hub runs on your computer. It collects requests while it is open and puts them in its calendar. Nothing is written or posted by itself.</p>
    </Card>
    {asked.length > 0 && <Card title="Asked from here" className="mb-6"><ul className="divide-y divide-slate-100">{asked.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0"><p className="text-sm text-slate-800">{r.topic}</p><p className="mt-1 text-xs text-slate-500">{KIND_LABEL[r.kind]} · {day(r.day)} · {requestState(r, byRef)}</p></div>
      {r.status === "open" && <form><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><SubmitButton formAction={takeBackRequest} className="btn btn-sm" pendingText="…">Take back</SubmitButton></form>}
    </li>)}</ul></Card>}
    <Card title="Being made in Content Hub">{items.length ? <>
      <ul className="divide-y divide-slate-100">{items.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0"><p className="text-sm text-slate-800">{x.title}</p><p className="mt-1 text-xs text-slate-500">{KIND_LABEL[x.kind]} · {day(x.day)}</p></div>
        <div className="flex items-center gap-3"><Badge tone={TONE[x.stage]}>{STAGE_LABEL[x.stage]}</Badge>{x.stage === "sent" ? <Link href={`/social/calendar?client=${c.id}`} className="link text-xs">Open calendar</Link> : x.link && <a href={x.link} target="_blank" rel="noreferrer" className="link text-xs">Open in Content Hub</a>}</div>
      </li>)}</ul>
      {seen && <p className="mt-3 text-xs text-slate-500">Last update {indiaWords(seen)}. Links open on the computer where Content Hub runs.</p>}
    </> : <Empty title="Nothing here yet">Open Content Hub, connect this Hub in Settings and link a profile to {c.name}.</Empty>}</Card>
  </>;
}
