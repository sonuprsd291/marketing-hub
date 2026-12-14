import { ChannelWorkbench } from "@/components/channel-workbench";
import type { SP } from "@/lib/queries";

export const maxDuration = 300;

/** Local: the client's Google Business Profile (calls, directions, reviews and replies, posts, profile details). */
export default async function LocalPage({ searchParams }: { searchParams: SP }) {
  return <ChannelWorkbench channel="seo" mode="gmb" searchParams={searchParams} />;
}
