import { redirect } from "next/navigation";
import type { SP } from "@/lib/queries";
import { websiteApprovalsRedirect } from "@/lib/workspace-nav";

/** Old links and emails: website changes are approved on the one Approvals page. */
export default async function ApprovalsPage({ searchParams }: { searchParams: SP }) {
  redirect(websiteApprovalsRedirect(await searchParams));
}
