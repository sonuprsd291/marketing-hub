import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import Link from "@/components/client-link";
import { db, studioPieces } from "@/lib/db";
import { findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { isConfigured } from "@/lib/settings";
import { offers } from "@/lib/client-services";
import { studioBrand } from "@/lib/studio";
import { cleanDesign, isStudioKind, newDesign } from "@/lib/studio-rules";
import { ChooseClient } from "@/components/choose-client";
import { Can } from "@/components/permissions";
import { Flash, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { StudioEditor } from "@/components/studio-editor";
import { deletePiece } from "../studio-actions/actions";

/** /content/new?kind=graphic|video starts a piece; /content/<id> opens a saved one. */
export default async function StudioPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params, sp = await searchParams, selected = await selectedClientId(sp), isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const piece = isNew ? null : await db.query.studioPieces.findFirst({ where: and(eq(studioPieces.id, id), selected ? eq(studioPieces.clientId, selected) : undefined) });
  if (!isNew && !piece) notFound();
  const wanted = one(sp.kind), kind = piece?.kind ?? (isStudioKind(wanted) ? wanted : "graphic");
  const client = await findClient(piece?.clientId ?? selected);
  const title = piece ? piece.title : `New ${kind}`;
  if (!client) return <><PageHeader title={title} /><ChooseClient path={`/content/new`} why="Content is made in one client's colours and voice." /></>;
  return <>
    <PageHeader title={title} description={`${kind === "video" ? "Short video" : "Graphic"} for ${client.name}`} actions={<>
      <Link href="/content" className="btn">All content</Link>
      {piece && <Can permission="delete_content"><form action={deletePiece}><input type="hidden" name="id" value={piece.id} /><input type="hidden" name="clientId" value={piece.clientId} /><SubmitButton permission="delete_content" className="btn-danger" confirm="Delete this piece? This cannot be undone.">Delete</SubmitButton></form></Can>}
    </>} />
    <Flash sp={sp} />
    <StudioEditor key={piece?.id ?? `new-${kind}`} id={piece?.id ?? null} clientId={client.id} kind={kind} aiReady={await isConfigured.ai()} social={offers(client, "social")}
      initial={{ title: piece?.title ?? "", brief: piece?.brief ?? "", caption: piece?.caption ?? "", design: piece ? cleanDesign(piece.design, kind) : newDesign(kind, await studioBrand(client)) }} />
  </>;
}
