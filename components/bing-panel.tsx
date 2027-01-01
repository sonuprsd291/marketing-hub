import { totalsFor } from "@/lib/metrics";
import { getBingKey } from "@/lib/service-config";
import { bingSites, matchSite, bingQueries, bingPages } from "@/lib/integrations/bing";
import type { Client } from "@/lib/db";
import type { Range } from "@/lib/dates";
import { num } from "@/lib/format";
import { searchCells } from "@/lib/screen-number-rules";
import { positionText } from "@/lib/seo-number-rules";
import { db, indexStatus } from "@/lib/db";
import { and, eq, sql } from "drizzle-orm";
import { Card, Stat, Table } from "@/components/ui";

const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";

/** Bing Webmaster clicks, impressions and top queries/pages for one client. Hidden when Bing is not connected for this client. */
export async function BingPanel({ client, cur, prev }: { client: Client; cur: Range; prev: Range }) {
  const key = await getBingKey();
  if (!key || !client.website) return null;
  const [c, p, idx] = await Promise.all([totalsFor(client.id, "bing", cur), totalsFor(client.id, "bing", prev),
    db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, client.id), eq(indexStatus.inSitemap, true), eq(indexStatus.bingState, "indexed"))).then((r) => r[0]?.n ?? 0).catch(() => 0)]);
  let queries: Awaited<ReturnType<typeof bingQueries>> = [], pages: Awaited<ReturnType<typeof bingPages>> = [], note: string | null = null;
  try {
    const site = matchSite(await bingSites(key), client.website);
    if (!site) return null;
    [queries, pages] = await Promise.all([bingQueries(key, site.url, cur.start), bingPages(key, site.url, cur.start)]);
  } catch { note = "Bing query details could not be loaded right now."; }
  if (!c.clicks && !c.impressions && !queries.length && !note) return null;
  const head = (label: string) => [label, "Clicks", "Impr.", "Pos."], s = searchCells(c, p);
  const align = ["left", "right", "right", "right"] as ("left" | "right")[];
  return (
    <section className="mt-6">
      <h2 className="mb-3 text-sm font-semibold text-gray-900">Bing search</h2>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Bing clicks" {...s.clicks} hasData={s.has.now} />
        <Stat label="Bing impressions" {...s.impressions} hasData={s.has.now} />
      </div>
      {note && <p className="mt-2 text-xs text-gray-500">{note}</p>}
      {(queries.length > 0 || pages.length > 0) && <div className="mt-4 grid gap-6 xl:grid-cols-2">
        <Card title="Top Bing queries">
          <Table head={head("Query")} align={align}>{queries.slice(0, 15).map((r) => <tr key={r.key}><td className="max-w-xs truncate" title={r.key}>{r.key}</td><td className="text-right tabular-nums">{num(r.clicks)}</td><td className="text-right tabular-nums">{num(r.impressions)}</td><td className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td></tr>)}</Table>
        </Card>
        <Card title="Top Bing pages">
          <p className="mb-3 text-xs text-gray-500">Only pages that showed up in Bing results in this period.{idx > 0 && <> {num(pages.length)} of {num(idx)} pages Bing has opened did. Bing doesn&apos;t say whether an opened page is in its index; a page appears here once it ranks for what people search.</>}</p>
          <Table head={head("Page")} align={align}>{pages.slice(0, 15).map((r) => <tr key={r.key}><td className="max-w-xs truncate" title={r.key}>{path(r.key)}</td><td className="text-right tabular-nums">{num(r.clicks)}</td><td className="text-right tabular-nums">{num(r.impressions)}</td><td className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td></tr>)}</Table>
        </Card>
      </div>}
    </section>
  );
}
