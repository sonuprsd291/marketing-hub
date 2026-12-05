import { redirect } from "next/navigation";
import type { SP } from "@/lib/queries";

/** "Content & Copy" repeated two pages: its SEO ideas are on SEO ideas, its ad copy on Ads › Write ads. Old links land there. */
export default async function ContentMoved({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const client = typeof sp.client === "string" ? sp.client : "";
  const q = new URLSearchParams(client ? { client } : {});
  redirect(`${sp.type === "ad_copy" ? "/ads/ad-copy" : "/seo/opportunities"}${q.size ? `?${q}` : ""}`);
}
