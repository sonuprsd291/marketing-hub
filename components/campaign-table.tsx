import type { campaignStats } from "@/lib/db";
import { money, num, pct, safeDiv } from "@/lib/format";
import { Table, Badge } from "./ui";

type Row = typeof campaignStats.$inferSelect;

export function CampaignTable({ rows, currency }: { rows: Row[]; currency: string }) {
  const sorted = [...rows].sort((a, b) => b.spend - a.spend);
  return (
    <Table
      head={["Campaign", "Platform", "Spend", "Clicks", "CTR", "Results", "Cost / result", ""]}
      align={["left", "left", "right", "right", "right", "right", "right", "left"]}
    >
      {sorted.map((r) => {
        const cpl = safeDiv(r.spend, r.leads);
        return (
          <tr key={r.id}>
            <td className="max-w-xs truncate font-medium" title={r.name}>{r.name}</td>
            <td><Badge tone={r.platform === "meta" ? "indigo" : "blue"}>{r.platform === "meta" ? "Meta" : "Google"}</Badge></td>
            <td className="text-right tabular-nums">{money(r.spend, currency)}</td>
            <td className="text-right tabular-nums">{num(r.clicks)}</td>
            <td className="text-right tabular-nums">{pct(safeDiv(r.clicks, r.impressions) * 100)}</td>
            <td className="text-right tabular-nums">{num(r.leads, 1)}</td>
            <td className="text-right tabular-nums">{r.leads ? money(cpl, currency) : "—"}</td>
            <td>
              {r.spend > 0 && r.leads === 0 && <Badge tone="red">No results</Badge>}
              {r.status && !["ACTIVE", "ENABLED"].includes(r.status) && <Badge>{r.status.toLowerCase()}</Badge>}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}
