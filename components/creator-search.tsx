import { Select } from "@/components/select";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { Badge, Card, Empty, Field } from "./ui";
import { SubmitButton } from "./client-widgets";
import { creatorDetails, findCreators } from "@/lib/mcp-creators";
import { creatorReplies } from "@/lib/mcp-collabs";
import { ToolError } from "@/lib/mcp-tools";
import { CREATOR_INTERESTS } from "@/lib/creator-search-rules";
import { addCreators } from "@/app/(app)/social/creator-actions/actions";

export type CreatorQuery = { find?: string; q?: string; interest?: string; country?: string; min?: string; max?: string; after?: string; look?: string; replies?: string };
const words = (s: string) => { const t = s.replaceAll("_", " ").toLowerCase(); return t[0].toUpperCase() + t.slice(1); };
const num = (s?: string) => { const n = Number(s); return s && Number.isFinite(n) && n >= 0 ? n : undefined; };
const count = (n: unknown) => (typeof n === "number" ? n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "Not known");
async function attempt<T>(work: () => Promise<T>): Promise<{ data: T; error: null } | { data: null; error: string }> {
  try { return { data: await work(), error: null }; } catch (e) { return { data: null, error: e instanceof ToolError ? e.message : "Meta didn’t answer. Try again shortly." }; }
}
const Problem = ({ text }: { text: string }) => <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{text}</p>;

/** Finds creators in Meta's marketplace, shows one in detail, and reads the partnership inbox. Nothing is stored or sent. The review page (app/review) uses it read-only and sees replies from its test creator alone. */
export async function CreatorSearch({ c, month, back, q, base = "/social/creators", readOnly = false, repliesFrom }: { c: Client; month: string; back: string; q: CreatorQuery; base?: string; readOnly?: boolean; repliesFrom?: string }) {
  const link = (over: Partial<Record<keyof CreatorQuery, string | undefined>>) => { const u = new URLSearchParams(back.split("?")[1]); for (const [k, v] of Object.entries({ ...q, after: undefined, look: undefined, replies: undefined, ...over })) if (v) u.set(k, v); return `${base}?${u}`; };
  const country = q.find ? q.country?.trim() : "IN";
  const [found, one, replies] = await Promise.all([
    q.find && !q.look ? attempt(() => findCreators(c, { query: q.q, interests: q.interest && (CREATOR_INTERESTS as readonly string[]).includes(q.interest) ? [q.interest] : undefined, countries: country ? [country] : undefined, min_followers: num(q.min), max_followers: num(q.max), after: q.after })) : null,
    q.look ? attempt(() => creatorDetails(c, q.look!)) : null,
    q.replies ? attempt(() => creatorReplies(c, repliesFrom)) : null,
  ]);
  const add = (username: string) => readOnly ? null : <form action={addCreators}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="month" value={month} /><input type="hidden" name="back" value={back} /><input type="hidden" name="usernames" value={username} /><SubmitButton className="btn btn-sm">Add to plan</SubmitButton></form>;
  return <>
    <Card title="Find creators" className="mb-6">
      <form action={base} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><input type="hidden" name="client" value={c.id} /><input type="hidden" name="month" value={month} /><input type="hidden" name="find" value="1" />
        <Field label="Topic or keyword" hint="A few words about what they post."><input name="q" defaultValue={q.q ?? ""} maxLength={100} placeholder="learning music" className="input" /></Field>
        <Field label="Interest"><Select name="interest" defaultValue={q.interest ?? ""} className="input"><option value="">Any</option>{CREATOR_INTERESTS.map((i) => <option key={i} value={i}>{words(i)}</option>)}</Select></Field>
        <Field label="Country code" hint="Two letters, such as IN."><input name="country" defaultValue={country ?? ""} maxLength={2} className="input" /></Field>
        <Field label="Followers from" hint="The fewest. A number, such as 10000."><input name="min" type="number" min="0" defaultValue={q.min ?? ""} className="input" /></Field>
        <Field label="Followers to" hint="The most. A number, such as 100000."><input name="max" type="number" min="1" defaultValue={q.max ?? ""} className="input" /></Field>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5"><button className="btn-primary btn-sm">Search</button><Link href={link({ find: undefined, replies: "1" })} className="btn btn-sm">Check replies</Link></div>
      </form>
      {found?.error && <div className="mt-4"><Problem text={found.error} /></div>}
      {found?.data && <div className="mt-5">
        {found.data.notes.map((n) => <p key={n} className="mb-2 text-xs text-amber-800">{n}</p>)}
        {found.data.creators.length ? <ul className="divide-y divide-slate-100">{found.data.creators.map((x, i) => <li key={x.username ?? i} className="flex flex-wrap items-start justify-between gap-3 py-3">
          <div className="min-w-0 max-w-2xl text-sm"><p className="flex flex-wrap items-center gap-2"><b>@{x.username ?? "unknown"}</b>{x.verified && <Badge tone="blue">Verified</Badge>}<span className="text-slate-500">{count((x as Record<string, unknown>).total_followers)} followers{x.country ? ` · ${x.country}` : ""}</span></p>{x.bio && <p className="mt-1 text-xs text-slate-500">{x.bio}</p>}</div>
          {x.username && <div className="flex gap-2"><Link href={link({ look: x.username })} className="btn btn-sm">View</Link>{add(x.username)}</div>}</li>)}</ul> : <Empty title="No creators match">Try fewer filters.</Empty>}
        {found.data.nextCursor && <Link href={link({ after: found.data.nextCursor })} className="btn btn-sm mt-3">More creators</Link>}
      </div>}
    </Card>
    {one && <Card title={one.data ? `@${one.data.username}` : "Creator"} className="mb-6" actions={<Link href={link({})} className="btn btn-sm">Back to results</Link>}>{one.data ? <div className="space-y-4 text-sm">
      {one.data.notes.map((n) => <p key={n} className="text-xs text-amber-800">{n}</p>)}
      {one.data.bio && <p>{one.data.bio}</p>}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">{([["Followers", (one.data.numbers as Record<string, unknown>).total_followers], ["Reach, 14 days", one.data.numbers.last14Days.creator_reach], ["Views, 14 days", one.data.numbers.last14Days.total_views], ["Accounts engaged, 14 days", one.data.numbers.last14Days.creator_engaged_accounts]] as [string, unknown][]).map(([k, v]) => <div key={k} className="rounded-lg border border-slate-200 p-3"><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-1 text-lg font-semibold">{count(v)}</dd></div>)}</dl>
      {one.data.username && add(one.data.username)}
    </div> : <Problem text={one.error} />}</Card>}
    {replies && <Card title="Replies from creators" className="mb-6">{replies.data ? replies.data.conversations.length ? <ul className="space-y-4 text-sm">{replies.data.conversations.map((t, i) => <li key={i} className="rounded-lg border border-slate-200 p-3"><p className="mb-2 font-semibold">{t.people.map((p) => `@${p}`).join(", ") || "Conversation"}</p>{t.messages.toReversed().map((m, j) => <p key={j} className="mt-1 whitespace-pre-wrap break-words"><span className="text-slate-500">{m.from ?? "Unknown"}:</span> {m.text ?? "(no text)"}</p>)}</li>)}</ul> : <Empty title="No conversations yet">Replies from Instagram’s partnership folder show here.</Empty> : <Problem text={replies.error} />}</Card>}
  </>;
}
