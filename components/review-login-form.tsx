"use client";
import { Select } from "@/components/select";
import { useActionState } from "react";
import { keepReviewLogin, makeReviewLogin, stopReviewLogin, type ReviewState } from "@/app/(app)/settings/team/review-actions";
import { SubmitButton } from "./client-widgets";
import { CopyText } from "./channel-tools";
import { Field } from "./ui";

/** Owner only: the login given to Meta's app reviewers. */
export function ReviewLoginForm({ clients, current }: { clients: { id: string; name: string }[]; current: { email: string; client: string; creator: string; ends: string } | null }) {
  const [state, action] = useActionState<ReviewState, FormData>(makeReviewLogin, {});
  return <div className="space-y-4 text-sm">
    <p className="text-slate-600">For Meta’s app review only. It opens one page: creator search, messages and replies for the client you choose. It can message only your test creator, and can’t see other clients or settings.</p>
    {current && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"><p><b>{current.email}</b> · {current.client} · messages only to @{current.creator} · ends {current.ends}</p><div className="flex flex-wrap gap-2"><form action={keepReviewLogin}><SubmitButton permission="manage_team" className="btn btn-sm" pendingText="Extending…">Extend to one year</SubmitButton></form><form action={stopReviewLogin}><SubmitButton permission="manage_team" className="btn-danger btn-sm" confirm="End the review login now? Meta’s reviewers won’t be able to sign in.">End login</SubmitButton></form></div></div>}
    {state.password && <div className="invite-result" role="status"><p className="mb-2 font-semibold">Review login ready</p><p className="mb-3 text-xs text-slate-500">Copy the password now. It is shown only once.</p><p className="mb-1">Email: <code>{state.email}</code></p><p className="mb-3">Password: <code>{state.password}</code></p><CopyText text={state.password} label="Copy password" /></div>}
    <details open={!current || undefined}><summary>{current ? "Make a new one (ends the current login)" : "Create the login"}</summary>
      <form action={action} className="mt-3 grid gap-4 md:grid-cols-3">
        <Field label="Email" hint="Not one a team member uses"><input name="email" type="email" required autoComplete="off" className="input" placeholder="review@agency.com" /></Field>
        <Field label="Client" hint="The only client this login can see."><Select name="clientId" required defaultValue="" className="input"><option value="" disabled>Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Test creator" hint="Your own Instagram account"><input name="creator" required autoComplete="off" className="input" placeholder="username" /></Field>
        <div><SubmitButton permission="manage_team" className="btn-primary" pendingText="Creating…">Create login</SubmitButton></div>
      </form></details>
    {state.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{state.error}</p>}
  </div>;
}
