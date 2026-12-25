import type { Metadata } from "next";
import { BrandMark } from "@/components/brand-mark";
import { Card, Empty, Field, Flash, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { CreatorSearch, type CreatorQuery } from "@/components/creator-search";
import { one, type SP } from "@/lib/queries";
import { thisMonth } from "@/lib/creator-collabs";
import { requireReviewAccess, reviewMessages } from "@/lib/meta-review";
import { sendTestMessage, signOutReview, writeTestMessage } from "./actions";

export const metadata: Metadata = { title: "Creators" };
export const dynamic = "force-dynamic";

/** The only page Meta's app reviewers can open: creator search, messages and replies for one client and one test creator. */
export default async function ReviewPage({ searchParams }: { searchParams: SP }) {
  const { r, c } = await requireReviewAccess(), sp = await searchParams, waiting = await reviewMessages(r);
  const query: CreatorQuery = Object.fromEntries((["find", "q", "interest", "country", "min", "max", "after", "look", "replies"] as const).map((k) => [k, one(sp[k])?.slice(0, 500)]));
  return <div className="min-h-screen bg-slate-50">
    <header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
      <span className="rounded-lg bg-[#0b1530] p-1.5 text-white"><BrandMark /></span>
      <div className="min-w-0"><p className="text-sm font-semibold text-slate-900">DBS Marketing Hub</p><p className="text-xs text-slate-500">{c.name} · Social / Creators</p></div>
      <form action={signOutReview} className="ml-auto"><SubmitButton className="btn btn-sm">Sign out</SubmitButton></form></div></header>
    <main className="mx-auto max-w-5xl px-4 py-8">
      <PageHeader title="Creators" description={`${c.name} · review access for Meta. Messages can go only to our own test creator, @${r.creator}.`} />
      <Flash sp={sp} />
      <Card title={`Messages waiting (${waiting.length})`} className="mb-6" padded={false}>
        {waiting.length > 0 ? <ul className="divide-y divide-slate-100">{waiting.map(({ m, c: x }) => {
          const stuck = m.status === "unsure" || m.status === "sending";
          return <li key={m.id} className="p-5">
            <p className="text-xs text-slate-500"><span className="font-semibold text-slate-800">@{x.username}</span>{m.createdBy && ` · Written by ${m.createdBy}`}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{m.text}</p>
            {m.error && <p className="mt-2 text-xs text-amber-800">{m.error}</p>}
            {stuck ? <p className="mt-3 text-xs text-slate-500">Our team is checking whether this one was sent.</p> : <form action={sendTestMessage} className="mt-3"><input type="hidden" name="id" value={m.id} /><SubmitButton className="btn-primary btn-sm" pendingText="Sending…" confirm={`Send this message to @${x.username} now? It can’t be taken back.`}>Approve &amp; send</SubmitButton></form>}
          </li>;
        })}</ul> : <div className="p-5"><Empty title="No messages waiting">Write one below. Nothing is sent until you approve it here.</Empty></div>}
      </Card>
      {!waiting.length && <Card title={`Write a message to @${r.creator}`} className="mb-6"><form action={writeTestMessage} className="space-y-3">
        <Field label="Message"><textarea name="text" required maxLength={1000} rows={4} className="input" /></Field><SubmitButton className="btn btn-sm">Save for approval</SubmitButton></form></Card>}
      <CreatorSearch c={c} month={thisMonth()} back="/review" q={query} base="/review" readOnly repliesFrom={r.creator} />
    </main>
  </div>;
}
