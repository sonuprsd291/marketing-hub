import { redirect } from "next/navigation";
import type { SP } from "@/lib/queries";

/** Automation now lives in Settings. Old links (bookmarks, emails, the how-it-works guide) keep working. */
export default async function AutomationMoved({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : v === undefined ? [] : [[k, v]])));
  redirect(`/settings/automation${q.size ? `?${q}` : ""}`);
}
