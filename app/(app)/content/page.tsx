import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { Clapperboard, ImagePlus } from "lucide-react";
import Link from "@/components/client-link";
import { db, clients, studioPieces } from "@/lib/db";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { prettyDate } from "@/lib/dates";
import { Can } from "@/components/permissions";
import { Badge, Card, Empty, Flash, PageHeader, Tabs } from "@/components/ui";
import { StudioThumb } from "@/components/studio-canvas";
import { cleanDesign, isStudioKind, sizeOf, totalSeconds } from "@/lib/studio-rules";

const SHOWN = 60;
/** Content: every graphic and short video made for a client. Old "Content & Copy" links (they carry a type) still land on their new pages. */
export default async function ContentPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, type = one(sp.type);
  if (type) redirect(`${type === "ad_copy" ? "/ads/ad-copy" : "/seo/opportunities"}${one(sp.client) ? `?client=${one(sp.client)}` : ""}`);
  const client = await findClient(await selectedClientId(sp));
  const kind = isStudioKind(one(sp.kind)) ? one(sp.kind)! : "all";
  const rows = await db.select({ piece: studioPieces, clientName: clients.name }).from(studioPieces).innerJoin(clients, eq(clients.id, studioPieces.clientId))
    .where(client ? eq(studioPieces.clientId, client.id) : undefined).orderBy(desc(studioPieces.updatedAt)).limit(300);
  const list = rows.filter((r) => kind === "all" || r.piece.kind === kind), n = (k: string) => rows.filter((r) => r.piece.kind === k).length;
  const create = <Can permission="edit_content"><div className="flex flex-wrap gap-2">
    <Link href="/content/new?kind=graphic" className="btn-primary"><ImagePlus size={16} />New graphic</Link>
    <Link href="/content/new?kind=video" className="btn"><Clapperboard size={16} />New video</Link>
  </div></Can>;
  return <>
    <PageHeader title="Content" description={`${client ? `${client.name} · ` : ""}Make graphics and short videos in the client's colours. AI writes the words, you check them.`} actions={create} />
    <Flash sp={sp} />
    <Tabs active={kind} items={[{ key: "all", label: `All (${rows.length})`, href: "/content" }, { key: "graphic", label: `Graphics (${n("graphic")})`, href: "/content?kind=graphic" }, { key: "video", label: `Videos (${n("video")})`, href: "/content?kind=video" }]} />
    {!list.length ? <Card><Empty title={`No ${kind === "all" ? "content" : `${kind}s`} yet`}>Start with a graphic for the feed, or a short video for Reels and Stories.</Empty></Card>
      : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {list.slice(0, SHOWN).map(({ piece, clientName }) => {
          const design = cleanDesign(piece.design, piece.kind);
          return <Link key={piece.id} href={`/content/${piece.id}?client=${piece.clientId}`} className="hub-card group overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
            <div className="flex h-64 items-center justify-center bg-slate-100 p-4"><StudioThumb design={design} /></div>
            <div className="p-4">
              <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-indigo-700">{piece.title}</p>
              <p className="mt-1 truncate text-xs text-slate-500">{client ? "" : `${clientName} · `}{sizeOf(design.size).label}{piece.kind === "video" ? ` · ${totalSeconds(design.scenes)} sec` : ""} · {prettyDate(piece.updatedAt)}</p>
              <div className="mt-2 flex gap-1.5"><Badge tone={piece.kind === "video" ? "indigo" : "blue"}>{piece.kind === "video" ? "Video" : "Graphic"}</Badge>{piece.sentAt && <Badge tone="green">Added to Social</Badge>}</div>
            </div>
          </Link>;
        })}
      </div>}
    {list.length > SHOWN && <p className="mt-4 text-xs text-slate-500">Showing the {SHOWN} most recent of {list.length}.</p>}
  </>;
}
