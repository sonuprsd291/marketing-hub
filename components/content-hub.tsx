import Link from "@/components/client-link";
import { ArticleWorkspace } from "@/components/article-workspace";
import { ChannelWorkbench } from "@/components/channel-workbench";
import { selectedClientId, type SP } from "@/lib/queries";

/** SEO > Content: new articles and refreshes of existing pages in one place. */
export async function ContentHub({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const tab = sp.tab === "refresh" ? "refresh" : "articles";
  const client = await selectedClientId(sp);
  const href = (t: string) => `/seo/content?${new URLSearchParams({ ...(client ? { client } : {}), tab: t })}`;
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Content">
        <Link href={href("articles")} role="tab" aria-selected={tab === "articles"} className={`btn btn-sm ${tab === "articles" ? "btn-primary" : ""}`}>New articles</Link>
        <Link href={href("refresh")} role="tab" aria-selected={tab === "refresh"} className={`btn btn-sm ${tab === "refresh" ? "btn-primary" : ""}`}>Improve existing pages</Link>
      </div>
      {tab === "articles" ? <ArticleWorkspace searchParams={searchParams} /> : <ChannelWorkbench channel="seo" mode="content-refresh" searchParams={searchParams} />}
    </>
  );
}
