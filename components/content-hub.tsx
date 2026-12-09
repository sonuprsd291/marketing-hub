import { redirect } from "next/navigation";
import { ArticleWorkspace } from "@/components/article-workspace";
import { selectedClientId, type SP } from "@/lib/queries";

/** SEO > To do > New articles. Improving existing pages is its own tool in the To do step; old ?tab=refresh links go there. */
export async function ContentHub({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  if (sp.tab === "refresh") {
    const client = await selectedClientId(sp);
    redirect(`/seo/content-refresh${client ? `?client=${client}` : ""}`);
  }
  return <ArticleWorkspace searchParams={searchParams} />;
}
