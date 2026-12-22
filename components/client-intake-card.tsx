import { OutArrow } from "./move-arrow";
import type { Client } from "@/lib/db";
import { intakeChanges, intakeLink, intakeSubmission } from "@/lib/client-intake";
import { Card, Badge } from "./ui";
import { SubmitButton } from "./client-widgets";
import { CopyText } from "./channel-tools";
import { createIntake, disableIntake, applyIntakeAnswers, dismissIntakeAnswers } from "@/app/(app)/clients/intake-actions";

const ACCESS_LABEL: Record<string, string> = { search_console: "Search Console", analytics: "Google Analytics", website_admin: "Website login", google_ads: "Google Ads", meta_business: "Meta Business" };

/** Client settings: the shareable onboarding form and the client's submitted answers. */
export async function ClientIntakeCard({ client: c }: { client: Client }) {
  const [link, sub] = await Promise.all([intakeLink(c.id), intakeSubmission(c.id)]);
  const rows = sub ? intakeChanges(c, sub.values) : [];
  const id = <input type="hidden" name="clientId" value={c.id} />;
  return (
    <div id="onboarding" className="scroll-mt-24 space-y-6">
      <div className="border-b border-slate-200 pb-3"><h2 className="text-lg font-semibold">Onboarding form</h2><p className="mt-0.5 text-sm text-slate-500">Send the client a private link. They fill in their business details, marketing profile and account access; you review the answers here before anything is saved.</p></div>
      <Card title="Shareable link" actions={link ? <Badge tone="green">Active</Badge> : <Badge>Not created</Badge>}>
        {link?.url ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-lg bg-slate-50 px-3 py-2 text-xs">{link.url}</code><CopyText text={link.url} label="Copy link" /><a href={link.url} target="_blank" rel="noreferrer" className="btn btn-sm">Preview <OutArrow /></a></div>
            <div className="flex flex-wrap gap-2">
              <form action={createIntake}>{id}<SubmitButton permission="manage_clients" className="btn btn-sm" confirm="Create a new link? The current one stops working.">New link</SubmitButton></form>
              <form action={disableIntake}>{id}<SubmitButton permission="manage_clients" className="btn btn-sm" confirm="Turn off this link? The client won’t be able to open the form.">Turn off</SubmitButton></form>
            </div>
            <p className="text-xs text-slate-500">The form only asks about the services you provide to {c.name}. Anyone with the link can open the form, so send it only to the client.</p>
          </div>
        ) : (
          <form action={createIntake} className="flex flex-wrap items-center justify-between gap-3">{id}<p className="text-sm text-slate-600">No link yet. Create one and send it to {c.name} on WhatsApp or email.</p><SubmitButton permission="manage_clients" className="btn-primary">Create onboarding link</SubmitButton></form>
        )}
      </Card>
      {sub && (
        <Card title={`Answers from ${sub.by || "the client"}`} actions={<Badge tone="amber">Submitted {new Date(sub.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</Badge>}>
          <form action={applyIntakeAnswers} className="space-y-4">
            {id}
            {rows.length ? (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {rows.map((r) => (
                  <li key={r.key} className="grid gap-2 p-3 text-sm md:grid-cols-[1.5rem_10rem_1fr_1fr]">
                    <input type="checkbox" name="use" value={r.key} defaultChecked className="mt-1 size-4 accent-blue-600" aria-label={`Use ${r.label}`} />
                    <span className="font-medium text-slate-700">{r.label}</span>
                    <span className="whitespace-pre-wrap text-xs text-slate-400">{r.now ? <><span className="block text-[10px] uppercase">Now</span>{r.now}</> : <span className="italic">empty now</span>}</span>
                    <span className="whitespace-pre-wrap text-xs text-slate-900"><span className="block text-[10px] uppercase text-blue-600">Client says</span>{r.next}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">Everything the client sent already matches this client’s settings.</p>}
            {(sub.values.accessGiven.length > 0 || sub.values.notes) && (
              <div className="rounded-xl bg-slate-50 p-3 text-sm">
                {sub.values.accessGiven.length > 0 && <p><strong>Access given:</strong> {sub.values.accessGiven.map((a) => ACCESS_LABEL[a] ?? a).join(", ")}. Check it in each platform, then connect the accounts.</p>}
                {sub.values.notes && <p className="mt-2 whitespace-pre-wrap"><strong>Notes:</strong> {sub.values.notes}</p>}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {rows.length > 0 && <SubmitButton permission="manage_clients" className="btn-primary" pendingText="Saving…">Save ticked answers to {c.name}</SubmitButton>}
              <SubmitButton permission="manage_clients" formAction={dismissIntakeAnswers} className="btn" confirm="Dismiss these answers without saving them?">Dismiss</SubmitButton>
            </div>
            <p className="text-xs text-slate-500">Empty answers never clear anything. The client can reopen the link to update their answers.</p>
          </form>
        </Card>
      )}
    </div>
  );
}
