import { PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { syncClientNow, createReport } from "@/app/(app)/actions";
import { prettyDate, prettyRange, type Range } from "@/lib/dates";
import { websiteTypeLabel } from "@/lib/website-type";

type HeaderClient = { id: string; name: string; website: string | null; websiteType: string | null; lastSyncedAt: Date | null };

/** Client settings lives in the top bar on every page, so it isn't repeated here.
 * The same header and actions on every client workspace page, whatever the business type. */
export function ClientHeader({ client: c, range, here, title }: { client: HeaderClient; range: Range; here: string; title?: string }) {
  const type = websiteTypeLabel(c.websiteType);
  return <PageHeader
    title={title ?? c.name}
    description={<>
      {title && <>{c.name} · </>}
      {c.website && <><a href={c.website} target="_blank" rel="noreferrer" className="link">{c.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a> · </>}
      {type && <>{type} site · </>}Last synced {prettyDate(c.lastSyncedAt)} · {prettyRange(range)}
    </>}
    actions={<>
      <form action={syncClientNow}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="returnTo" value={here} /><SubmitButton className="btn-primary" pendingText="Syncing…">↻ Sync now</SubmitButton></form>
      <form action={createReport}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="type" value="weekly" /><input type="hidden" name="returnTo" value={here} /><SubmitButton pendingText="Building…">Weekly report</SubmitButton></form>
      <form action={createReport}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="type" value="monthly" /><input type="hidden" name="returnTo" value={here} /><SubmitButton pendingText="Building…">Monthly report</SubmitButton></form>
    </>}
  />;
}
