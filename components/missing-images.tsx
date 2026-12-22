import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { missingMedia } from "@/lib/missing-media";
import { neededSize, pagePath } from "@/lib/missing-media-rules";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { replaceMissingImage } from "@/app/(app)/seo/technical-actions/actions";

/** Images whose files were deleted from a WordPress site, with an upload to put each one back at its old addresses. */
export async function MissingImages({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const head = <PageHeader title={SEO_PAGE["missing-images"]} description="Images still in the WordPress media library whose files are gone from the server. Upload a replacement once and every post that used it shows it again, at the same address and sizes." actions={client ? <Link href={`/seo/technical?client=${client.id}`} className="btn">Site problems</Link> : undefined} />;
  if (!client) return <>{head}<ChooseClient path="/seo/missing-images" why="This checks one website at a time." /></>;
  const res = await missingMedia(client).catch((e: unknown) => ({ state: "error" as const, message: e instanceof Error ? e.message : "The site did not answer." }));
  return (
    <>
      {head}
      <Flash sp={sp} />
      {res.state === "no-wordpress" && <Empty title="No WordPress connection">Connect {client.name}&apos;s WordPress site in <Link href={`/clients/${client.id}/edit#site-connections`} className="link">Client setup → Website &amp; store</Link>.</Empty>}
      {res.state === "old-plugin" && <Empty title="Plugin update needed">This needs DBS SEO Connector 1.5 or later (the site has {res.version ?? "an older version"}). It updates itself within a day; or open <Link href={`/clients/${client.id}/edit#onpage-routes`} className="link">Client setup → SEO publishing</Link> and press Check plugin.</Empty>}
      {res.state === "error" && <Empty title="Couldn't check the site">{res.message}</Empty>}
      {res.state === "ok" && !res.items.length && <Empty title="No missing images">Every image in {client.name}&apos;s media library has its file.</Empty>}
      {res.state === "ok" && res.items.length > 0 && (
        <Card title={`${res.items.length} image${res.items.length === 1 ? "" : "s"} to replace${res.more ? " (first 3,000 checked)" : ""}${res.items.some((m) => m.pages) ? ` · ${res.items.filter((m) => m.pages?.length).length} on live pages` : ""}`}>
          {res.items.some((m) => m.pages === undefined) && <p className="mb-3 text-sm text-amber-700">The pages each image is on show once the site&apos;s DBS SEO Connector updates to 1.6 (automatic, within a day).</p>}
          <p className="mb-4 text-sm text-slate-600">Images shown on pages come first. For each image, upload a new picture showing the same thing. It is cropped to each size the site used, saved under the old file names, and nothing else on the site changes. Files that still exist are never overwritten.</p>
          <ul className="divide-y divide-slate-100">
            {res.items.map((m) => (
              <li key={m.id} id={`media-${m.id}`} className="scroll-mt-32 py-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-sm font-medium text-slate-900">{m.file}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {m.pages ? (m.pages.length ? null : "Not on any published page · ") : m.post ? <>Used in <a href={m.post.url} target="_blank" rel="noreferrer" className="link">{m.post.title || m.post.url}</a> · </> : "Not attached to a post · "}
                      Upload {neededSize(m)} · {m.missing.length} file{m.missing.length === 1 ? "" : "s"} missing{!m.allMissing && <> <Badge tone="gray">some sizes still there</Badge></>}
                    </p>
                    {m.pages && m.pages.length > 0 && (
                      <p className="mt-1 text-xs text-slate-600">
                        Shown on{" "}
                        {m.pages.map((p, i) => <span key={p.id}>{i > 0 && ", "}<a href={p.url} target="_blank" rel="noreferrer" className="link break-all" title={p.title}>{pagePath(p.url)}</a></span>)}
                        {(m.uses ?? 0) > m.pages.length && <> and {(m.uses ?? 0) - m.pages.length} more</>}
                      </p>
                    )}
                    {m.alt && <p className="mt-0.5 text-xs text-slate-500">Alt text: {m.alt}</p>}
                  </div>
                  <form action={replaceMissingImage} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="clientId" value={client.id} />
                    <input type="hidden" name="mediaId" value={m.id} />
                    <input name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" required aria-label={`Replacement for ${m.file}`} className="max-w-60 text-xs file:mr-2 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-2 file:py-1 file:text-xs" />
                    <SubmitButton permission="publish_content" className="btn btn-sm btn-primary" pendingText="Uploading…">Put back</SubmitButton>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
