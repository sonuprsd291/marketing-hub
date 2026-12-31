import type { campaignStats } from "@/lib/db";
import { leadStats } from "@/lib/client-reporting";
import { money, num, pct, rateText, safeDiv } from "@/lib/format";
import { Table, Badge } from "./ui";

type Row = Omit<typeof campaignStats.$inferSelect,"id"|"clientId"|"syncedAt"> & {id:string|number};

export function CampaignTable({ rows, currency, ecommerce = false }: { rows: Row[]; currency: string; ecommerce?: boolean }) {
  const sorted = [...rows].sort((a, b) => b.spend - a.spend);
  return (
    <Table
      head={["Campaign", "Platform", "Spend", "Clicks", "CTR", ecommerce ? "Purchases" : "Results", ecommerce ? "Purchase CPA" : "Cost / result", ecommerce ? "ROAS" : ""]}
      align={["left", "left", "right", "right", "right", "right", "right", "left"]}
    >
      {sorted.map((r) => {
        const results = ecommerce ? r.purchases : r.leads;
        const cpl = safeDiv(r.spend, results);
        return (
          <tr key={r.id}>
            <td className="max-w-xs truncate font-medium" title={r.name}>{r.name}</td>
            <td><Badge tone={r.platform === "meta" ? "indigo" : "blue"}>{r.platform === "meta" ? "Meta" : "Google"}</Badge></td>
            <td className="text-right tabular-nums">{money(r.spend, currency)}</td>
            <td className="text-right tabular-nums">{num(r.clicks)}</td>
            <td className="text-right tabular-nums">{rateText(leadStats(r).ctr, pct)}</td>
            <td className="text-right tabular-nums">{num(results, 1)}</td>
            <td className="text-right tabular-nums">{results ? money(cpl, currency) : "—"}</td>
            <td>
              {r.spend > 0 && results === 0 && <Badge tone="red">No results</Badge>}
              {ecommerce && r.spend > 0 && <span className="mr-2 text-xs font-semibold">{(r.purchaseRevenue/r.spend).toFixed(2)}x</span>}
              {r.status && !["ACTIVE", "ENABLED"].includes(r.status) && <Badge>{r.status.toLowerCase()}</Badge>}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}
