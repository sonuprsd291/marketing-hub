import Link from "./client-link";
import { AUTOMATION_PARTS } from "@/lib/settings-navigation";

/** Automation is one settings entry with two halves; this switches between them. */
export function AutomationParts({ current }: { current: (typeof AUTOMATION_PARTS)[number]["id"] }) {
  return <nav aria-label="Automation" className="reports-nav no-print mb-5">
    {AUTOMATION_PARTS.map((p) => <Link key={p.id} href={p.href} aria-current={p.id === current ? "page" : undefined}>{p.label}</Link>)}
  </nav>;
}
