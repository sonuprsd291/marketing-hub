import Link from "@/components/client-link";
import { ArticleWorkspace } from "@/components/article-workspace";
import { ChannelWorkbench } from "@/components/channel-workbench";
import { selectedClientId, type SP } from "@/lib/queries";
import { and, eq } from "drizzle-orm";
import { db, contentIdeas } from "@/lib/db";
import { Steps, withCurrent } from "@/components/steps";

/** SEO > Content: new articles and refreshes of existing pages in one place. */
export async function ContentHub({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const tab = sp.tab === "refresh" ? "refresh" : "articles";
  const client = await selectedClientId(sp);
  const drafts = client && tab === "refresh" ? await db.select({ status: contentIdeas.status, data: contentIdeas.data }).from(contentIdeas).where(and(eq(contentIdeas.clientId, client), eq(contentIdeas.type, "refresh"))) : [];
  const open = drafts.filter((d) => d.status === "new" || d.status === "approved");
  const unsent = open.filter((d) => !d.data.changeId).length, sent = open.filter((d) => d.data.changeId).length, live = drafts.filter((d) => d.status === "done").length;
  const steps = withCurrent([
    { title: "Pick a page", text: "Pages losing clicks or ranking", href: "#refresh-pages" },
    { title: "AI improves it", text: "Same page, better wording, no new facts", href: "#refresh-pages" },
    { title: "Review & edit", text: "Check the facts it lists", href: "#refresh-drafts", count: unsent },
    { title: "Send to approval", text: "Update this page (via Approvals)", href: "#refresh-drafts", count: unsent },
    { title: "Approve & go live", text: "Before/after, rollback anytime", href: `/seo/approvals${client ? `?client=${client}` : ""}`, count: sent },
  ], [drafts.length > 0, drafts.length > 0, drafts.length > 0 && unsent === 0, drafts.length > 0 && unsent === 0, drafts.length > 0 && unsent === 0 && sent === 0 && live > 0]);
  const href = (t: string) => `/seo/content?${new URLSearchParams({ ...(client ? { client } : {}), tab: t })}`;
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Content">
        <Link href={href("articles")} role="tab" aria-selected={tab === "articles"} className={`btn btn-sm ${tab === "articles" ? "btn-primary" : ""}`}>New articles</Link>
        <Link href={href("refresh")} role="tab" aria-selected={tab === "refresh"} className={`btn btn-sm ${tab === "refresh" ? "btn-primary" : ""}`}>Improve existing pages</Link>
      </div>
      {tab === "refresh" && <Steps steps={steps} />}
      {tab === "articles" ? <ArticleWorkspace searchParams={searchParams} /> : <ChannelWorkbench channel="seo" mode="content-refresh" searchParams={searchParams} />}
    </>
  );
}
