import type { SP } from "@/lib/queries";
import { ApprovalsView } from "@/components/approvals-view";

export const maxDuration = 300;
/** Kept for old links and emails; the same inbox lives at SEO > To approve. */
export default async function ApprovalsPage({ searchParams }: { searchParams: SP }) {
  return <ApprovalsView searchParams={searchParams} base="/approvals" />;
}
