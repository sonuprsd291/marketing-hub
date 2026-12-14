import { redirect } from "next/navigation";
import { movedHref } from "@/lib/workspace-nav";
import type { SP } from "@/lib/queries";

/** Alerts moved into Today, as its Alerts tab. Old links keep their client, dates and messages. */
export default async function AlertsPage({ searchParams }: { searchParams: SP }) {
  redirect(movedHref("/dashboard", { ...(await searchParams), tab: "alerts" }));
}
