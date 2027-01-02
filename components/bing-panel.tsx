import { getBingKey } from "@/lib/service-config";
import { bingSites, matchSite, bingQueries, bingPages } from "@/lib/integrations/bing";
import type { Client } from "@/lib/db";
import type { Range } from "@/lib/dates";
import { num } from "@/lib/format";
import { searchDates, searchTotals } from "@/lib/search-dates";
import { emptyNote, fairNote, googleCells } from "@/lib/screen-number-rules";
import { positionText } from "@/lib/seo-number-rules";
import { db, indexStatus } from "@/lib/db";
import { and, eq, sql } from "drizzle-orm";
import { Fold, Numbers, Table } from "@/components/ui";

const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";

/** Bing Webmaster clicks, times shown and top searches and pages for one client. Hidden only when Bing is not connected for this client: with nothing for these dates, it says so. */
export async function BingPanel({ client, cur, prev }: { client: Client; cur: Range; prev: Range }) {
  const key = await getBingKey();
  if (!key || !client.website) return null;
  const [dates, totals, idx] = await Promise.all([searchDates(client.id, cur, prev, "bing"), searchTotals([client.id], cur, prev, "bing"),
    db.select({ n: sql<number>`count(*)::int` }).from(indexStatus).where(and(eq(indexStatus.clientId, client.id), eq(indexStatus.inSitemap, true), eq(indexStatus.bingState, "indexed"))).then((r) => r[0]?.n ?? 0).catch(() => 0)]);
  let queries: Awaited<ReturnType<typeof bingQueries>> = [], pages: Awaited<ReturnType<typeof bingPages>> = [], failed = false;
  try {
    const site = matchSite(await bingSites(key), client.website);
    if (!site) return null;
    [queries, pages] = await Promise.all([bingQueries(key, site.url, cur.start), bingPages(key, site.url, cur.start)]);
  } catch { failed = true; }
  const s = googleCells(totals.get(client.id), cur), none = emptyNote(s.has.now), note = fairNote(dates, "Bing");
  const list = (label: string, rows: typeof queries, show: (k: string) => string) => <div className="num-stack"><Table stack head={[label, "Clicks", "Times shown", "Position"]} align={["left", "right", "right", "right"]}>
    {rows.slice(0, 15).map((r) => <tr key={r.key}><td className="break-words">{show(r.key)}</td><td data-label="Clicks" className="text-right tabular-nums">{num(r.clicks)}</td><td data-label="Times shown" className="text-right tabular-nums">{num(r.impressions)}</td><td data-label="Position" className="text-right tabular-nums">{positionText(r.position, r.impressions)}</td></tr>)}
  </Table></div>;
  return (
    <div className="fold-list !mt-2.5">
      <Fold title="Bing" hint={none ?? `${s.clicks.value} clicks · shown ${s.impressions.value} times`}>
        <Numbers className="is-plain" cells={[{ label: "Clicks from Bing", ...s.clicks, hint: none }, { label: "Times shown in Bing", ...s.impressions, hint: none }]} />
        {note && <p className="mt-3 text-xs text-slate-500">{note}</p>}
        {failed && <p role="status" className="mt-3 text-xs text-amber-800">Bing&apos;s lists of searches and pages could not be loaded right now.</p>}
        {(queries.length > 0 || pages.length > 0) && <div className="mt-4 grid gap-6 xl:grid-cols-2">
          <section><h3 className="mb-1 text-sm font-semibold">Top searches in Bing</h3>{list("Search", queries, (k) => k)}</section>
          <section><h3 className="mb-1 text-sm font-semibold">Top pages in Bing</h3>{idx > 0 && <p className="text-xs text-slate-500">{num(pages.length)} of the {num(idx)} pages Bing has opened showed up in its results.</p>}{list("Page", pages, path)}</section>
        </div>}
      </Fold>
    </div>
  );
}
