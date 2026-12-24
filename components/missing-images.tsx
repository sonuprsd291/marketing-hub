import { SEO_PAGE } from "@/lib/seo-pages";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { brokenPageImages, missingMedia } from "@/lib/missing-media";
import { getConnections } from "@/lib/site-connections";
import { platformOf } from "@/lib/website-type";
import { kindAdvice } from "@/lib/tech-rules";
import { niceDate } from "@/lib/source-state-rules";
import { neededSize, pagePath, shownText } from "@/lib/missing-media-rules";
import { PageHeader, Card, Badge, Empty, Flash } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { replaceMissingImage } from "@/app/(app)/seo/technical-actions/actions";

/** Images whose files are gone: on WordPress with an upload to put each one back, on any other site the pages and addresses to repair by hand. */
export async function MissingImages({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = await findClient(await selectedClientId(sp));
  const conns = client ? await getConnections(client.id) : [];
  const platform = client ? platformOf(client.websiteType, { wordpress: conns.some((x) => x.provider === "wordpress"), shopify: conns.some((x) => x.provider === "shopify") }) : null, wordpress = platform === "wordpress";
  const head = <PageHeader title={SEO_PAGE["missing-images"]} description={wordpress ? "Images still in the WordPress media library whose files are gone from the server. Upload a replacement once and every post that used it shows it again, at the same address and sizes." : "Pages with pictures that don't load. Each page is opened again now, and the exact image address it uses is tested."} actions={client ? <Link href={`/seo/technical?client=${client.id}`} className="btn">Site problems</Link> : undefined} />;
  if (!client) return <>{head}<ChooseClient path="/seo/missing-images" why="This checks one website at a time." /></>;
  if (!wordpress) return <>{head}<Flash sp={sp} /><BrokenOnPages found={await brokenPageImages(client)} advice={kindAdvice("broken_images", platform)} scan={`/seo/technical?client=${client.id}`} /></>;
  const res = await missingMedia(client).catch((e: unknown) => ({ state: "error" as const, message: e instanceof Error ? e.message : "The site did not answer." }));
  return (
    <>
      {head}
      <Flash sp={sp} />
      {res.state === "no-wordpress" && <Empty title="No WordPress connection">Connect {client.name}&apos;s WordPress site in <Link href={`/clients/${client.id}/edit#site-connections`} className="link">Client setup → Website &amp; store</Link> to put pictures back from here.</Empty>}
      {(res.state === "no-wordpress" || res.state === "old-plugin") && <div className="mt-5"><BrokenOnPages found={await brokenPageImages(client)} advice={kindAdvice("broken_images", null)} scan={`/seo/technical?client=${client.id}`} /></div>}
      {res.state === "old-plugin" && <Empty title="Plugin update needed">This needs DBS SEO Connector 1.5 or later (the site has {res.version ?? "an older version"}). It updates itself within a day; or open <Link href={`/clients/${client.id}/edit#onpage-routes`} className="link">Client setup → SEO publishing</Link> and press Check plugin.</Empty>}
      {res.state === "error" && <Empty title="Couldn't check the site">{res.message}</Empty>}
      {res.state === "ok" && !res.items.length && <Empty title="No missing images">Every image in {client.name}&apos;s media library has its file.</Empty>}
      {res.state === "ok" && res.items.length > 0 && (
        <Card title={`${res.items.length} image${res.items.length === 1 ? "" : "s"} to replace${res.more ? " (first 3,000 checked)" : ""}${res.items.some((m) => m.pages) ? ` · ${res.items.filter((m) => m.use.live.length).length} broken on live pages` : ""}`}>
          {res.items.some((m) => m.pages === undefined) && <p className="mb-3 text-sm text-amber-700">The pages each image is on show once the site&apos;s DBS SEO Connector updates to 1.6 (automatic, within a day).</p>}
          <p className="mb-4 text-sm text-slate-600">Images that fail to load on a live page come first: the Hub opened the page and tested the exact address it uses. For each image, upload a new picture showing the same thing. It is cropped to each size the site used, saved under the old file names, and nothing else on the site changes. Files that still exist are never overwritten.</p>
          <ul className="divide-y divide-slate-100">
            {res.items.map((m) => (
              <li key={m.id} id={`media-${m.id}`} className="scroll-mt-32 py-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-sm font-medium text-slate-900">{m.file}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {m.pages ? <><Badge tone={m.use.live.length ? "red" : "gray"}>{shownText(m.use, true)}</Badge> · </> : m.post ? <>Used in <a href={m.post.url} target="_blank" rel="noreferrer" className="link">{m.post.title || m.post.url}</a> · </> : "Not attached to a post · "}
                      Upload {neededSize(m)} · {m.missing.length} file{m.missing.length === 1 ? "" : "s"} missing{!m.allMissing && <> <Badge tone="gray">some sizes still there</Badge></>}
                    </p>
                    {m.pages && m.pages.length > 0 && (
                      <p className="mt-1 text-xs text-slate-600">
                        {m.use.live.length ? "Broken on" : "Uses this picture:"}{" "}
                        {(m.use.live.length ? m.use.live.map((p) => ({ id: p.url, ...p })) : m.pages).map((p, i) => <span key={p.id}>{i > 0 && ", "}<a href={p.url} target="_blank" rel="noreferrer" className="link break-all" title={p.title}>{pagePath(p.url)}</a></span>)}
                        {!m.use.live.length && (m.uses ?? 0) > m.pages.length && <> and {(m.uses ?? 0) - m.pages.length} more</>}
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

/** Any platform: pages whose pictures fail to load right now, with where to repair them. */
function BrokenOnPages({ found, advice, scan }: { found: Awaited<ReturnType<typeof brokenPageImages>>; advice: string; scan: string }) {
  if (!found.scannedAt) return <Empty title="Not scanned">The website has not been scanned yet, so missing pictures are unknown. Run the scan in <Link href={scan} className="link">Site problems</Link>.</Empty>;
  const when = `Last website scan ${niceDate(found.scannedAt)}.`;
  return <>
    {found.pages.length ? <Card title={`${found.pages.length} live page${found.pages.length === 1 ? "" : "s"} with pictures that don't load`}>
      <p className="mb-3 text-sm text-slate-600">{advice}</p>
      <ul className="divide-y divide-slate-100">{found.pages.map((p) => <li key={p.url} className="py-3 text-sm">
        <a href={p.url} target="_blank" rel="noreferrer" className="link break-all font-medium">{pagePath(p.url)}</a>
        <ul className="mt-1 space-y-0.5 text-xs text-red-700">{p.images.slice(0, 10).map((u) => <li key={u} className="break-all">{u}</li>)}</ul>
      </li>)}</ul>
    </Card> : <Empty title={found.unread.length ? "Couldn't confirm" : "No missing images"}>{found.unread.length ? "The pages could not be opened just now." : found.repaired ? "The pictures the last scan found missing load again." : "Every picture on the scanned pages loads."}</Empty>}
    <p className="mt-3 text-xs text-slate-500">{when}{found.repaired > 0 && found.pages.length > 0 ? ` ${found.repaired} page${found.repaired === 1 ? "" : "s"} from that scan ${found.repaired === 1 ? "is" : "are"} fine now.` : ""}{found.unread.length > 0 ? ` ${found.unread.length} page${found.unread.length === 1 ? "" : "s"} couldn't be opened now.` : ""} New problems show after the next scan.</p>
  </>;
}
