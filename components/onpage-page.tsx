import { SEO_PAGE } from "@/lib/seo-pages";
import { Select } from "@/components/select";
import Link from "@/components/client-link";
import { eq } from "drizzle-orm";
import { db, clients, type SeoChange } from "@/lib/db";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { getConnection, publicView } from "@/lib/site-connections";
import { getRepo } from "@/lib/onpage/repos";
import { listChanges } from "@/lib/onpage/changes";
import { FIELDS } from "@/lib/onpage/fields";
import { websiteTypeLabel } from "@/lib/website-type";
import { PageHeader, Card, Badge, Empty, Flash, Field } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { OnpageLog } from "@/components/onpage";
import { SeoDigest } from "@/components/seo-digest";
import { checkWpPlugin, proposeManualChange, sendPrNow } from "@/app/(app)/onpage/actions";

const FILTERS: { key: string; label: string; statuses: SeoChange["status"][] }[] = [
  { key: "active", label: "In progress", statuses: ["approved", "queued", "live", "manual", "failed"] },
  { key: "waiting", label: "Waiting for approval", statuses: ["draft"] },
  { key: "done", label: "Verified live", statuses: ["verified"] },
  { key: "undone", label: "Rolled back / rejected", statuses: ["rolled_back", "rejected"] },
  { key: "all", label: "All", statuses: ["draft", "approved", "queued", "live", "verified", "failed", "manual", "rejected", "rolled_back"] },
];

/** SEO > Changes: every on-page change, how it reaches the site, and its status. */
export async function OnpageChanges({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const filter = FILTERS.find((f) => f.key === sp.status) ?? FILTERS[0];
  const [rows, names] = await Promise.all([listChanges(client?.id ?? null, filter.statuses, 300), db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.active, true))]);
  const nameMap = new Map(names.map((n) => [n.id, n.name]));
  const back = `/seo/changes?${new URLSearchParams({ ...(client ? { client: client.id } : {}), status: filter.key })}`;
  const [wp, shop, repo] = client ? await Promise.all([getConnection(client.id, "wordpress"), getConnection(client.id, "shopify"), getRepo(client.id)]) : [null, null, null];
  const plugin = wp ? publicView(wp).data.dbsPlugin ?? null : null;
  const queued = rows.filter((r) => r.status === "queued").length;
  const hid = client ? <input type="hidden" name="clientId" value={client.id} /> : null;
  return (
    <>
      <PageHeader title={SEO_PAGE.changes} description={`${client ? `${client.name} · ` : ""}Every website change: what was there before, what replaced it, how it went live, whether it is verified, and its clicks about 5 weeks later compared with the rest of the site. Every live change can be rolled back.`}
        actions={<Link href={`/inbox?tab=website${client ? `&client=${client.id}` : ""}`} className="btn btn-primary">To approve</Link>} />
      <Flash sp={sp} />
      <div className="mb-3 flex flex-wrap gap-2">
        {FILTERS.map((f) => <Link key={f.key} href={`/seo/changes?${new URLSearchParams({ ...(client ? { client: client.id } : {}), status: f.key })}`} className={`btn btn-sm ${f.key === filter.key ? "btn-primary" : ""}`}>{f.label}</Link>)}
      </div>
      <Card>
        {!rows.length ? <Empty title="No changes here">Draft fixes from the SEO to-do list (step 2), or add one by hand below. They wait in Approvals until you approve them.</Empty> : <OnpageLog rows={rows} back={back} showClient={!client} names={nameMap} />}
      </Card>
      <div className="mt-6"><SeoDigest clientId={client?.id} /></div>
      {client && <h2 className="mb-3 mt-8 text-base font-semibold text-slate-900">How changes reach the site</h2>}
      {client && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Website route">
            <p className="text-sm">{websiteTypeLabel(client.websiteType) ?? "Website type not set"}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {wp && <Badge tone={plugin ? "green" : "amber"}>{plugin ? `DBS plugin ${plugin.version} · ${plugin.engine === "none" ? "no SEO plugin" : plugin.engine}` : "WordPress: plugin not installed"}</Badge>}
              {shop && <Badge tone="green">Shopify connected</Badge>}
              {repo && <Badge tone={repo.status === "ok" ? "green" : "red"}>GitHub · {repo.repo}</Badge>}
              {!wp && !shop && !repo && <Badge>Manual tasks only</Badge>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {wp && <form action={checkWpPlugin}>{hid}<input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Checking…">Check plugin</SubmitButton></form>}
              {wp && !plugin && <a href="/api/wp-plugin" className="btn btn-sm">Download plugin</a>}
              <Link href={`/clients/${client.id}/edit#onpage-routes`} className="btn btn-sm">Connections</Link>
            </div>
          </Card>
          <Card title="GitHub pull requests">
            {repo ? <>
              <p className="text-sm">{repo.repo} → <code>{repo.branch}</code> · {repo.batching === "each" ? "one pull request per change" : "one batched pull request per week"}</p>
              {repo.lastError && <p className="mt-1 text-xs text-red-700">{repo.lastError}</p>}
              <form action={sendPrNow} className="mt-3">{hid}<input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Sending…">Send pull request now{queued ? ` (${queued})` : ""}</SubmitButton></form>
            </> : <p className="text-sm text-gray-600">For custom-built sites. Connect the site&apos;s repository under <Link href={`/clients/${client.id}/edit#onpage-routes`} className="text-blue-700 hover:underline">Connections</Link>.</p>}
          </Card>
          <Card title="Add a change by hand">
            <details>
              <summary>New change</summary>
              <form action={proposeManualChange} className="mt-3 space-y-2">
                {hid}<input type="hidden" name="back" value={back} />
                <Field label="Page URL" hint="The full address of one page on the client's website."><input name="url" required className="input" placeholder={client.website ?? "https://"} /></Field>
                <Field label="What to change"><Select name="field" className="input">{(["title", "meta", "h1", "alt", "canonical", "noindex", "og_title", "og_description", "schema", "redirect"] as const).map((f) => <option key={f} value={f}>{FIELDS[f].label}</option>)}</Select></Field>
                <Field label="New value" hint="The full new text. For a redirect: the page to send visitors to. For indexing: index or noindex."><textarea name="after" required rows={2} className="input" /></Field>
                <Field label="Image address (alt text only)" hint="The full address of the picture. Leave it empty for other changes."><input name="src" className="input" /></Field>
                <Field label="Reason" hint="Why it is worth changing, in one line. The approver reads it."><input name="reason" className="input" /></Field>
                <label className="flex items-start gap-2 text-xs text-gray-600"><input type="checkbox" name="acceptRisk" value="1" className="mt-0.5" />Redirects only: save it even if the old page loses clicks or rankings. Leave empty to check first.</label>
                <SubmitButton className="btn btn-sm btn-primary" pendingText="Saving…">Save for approval</SubmitButton>
              </form>
            </details>
          </Card>
        </div>
      )}
    </>
  );
}
