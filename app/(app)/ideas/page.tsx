import { redirect } from "next/navigation";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { servicesOf, channelOffered } from "@/lib/client-services";
import { IDEA_TABS, movedHref } from "@/lib/workspace-nav";

/** Ideas: opens the first channel's ideas this client gets; the tabs above switch channel. */
export default async function IdeasPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const c = await findClient(await selectedClientId(sp));
  const services = c ? servicesOf(c) : null;
  const tab = IDEA_TABS.find((t) => !services || channelOffered(services, t.service)) ?? IDEA_TABS[0];
  redirect(movedHref(tab.href, sp));
}
