import Link from "next/link";
import { isNotNull } from "drizzle-orm";
import { db, clients } from "@/lib/db";
import { clientOptions, findClient, one, type SP } from "@/lib/queries";
import { lastNDays, lagRange, daysAgo, prettyRange } from "@/lib/dates";
import { totalsFor, totalsByClient, derived, dailySeries, toChart, emptyTotals } from "@/lib/metrics";
import { seoOpportunities, expectedCtr } from "@/lib/jobs/content";
import { num, pct } from "@/lib/format";
import { PageHeader, Card, Stat, Table, Empty, Flash, Delta } from "@/components/ui";
import { TrendChart } from "@/components/charts";
import { ClientPicker, SubmitButton } from "@/components/client-widgets";
import { generateIdeas } from "../actions";

const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, "") || "/";

export default async function SeoPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const options = await clientOptions();
  const client = await findClient(one(sp.client));
  const { current, previous } = lastNDays(7);
  const cur = lagRange(current);
  const prev = lagRange(previous);

  const header = (
    <PageHeader
      title="SEO"
      description={`Search Console & opportunities · ${prettyRange(cur)} (data lags ~2 days)`}
      actions={<ClientPicker clients={options} />}
    />
  );

  if (!client) {
    const list = await db.select().from(clients).where(isNotNull(clients.gscSiteUrl));
    const [c7, p7] = await Promise.all([totalsByClient("gsc", cur), totalsByClient("gsc", prev)]);
    return (
      <>
        {header}
        <Flash sp={sp} />
        <Card padded={false} title="All clients">
          {list.length ? (
            <Table head={["Client", "Clicks", "Impressions", "CTR", "Avg position"]} align={["left", "right", "right", "right", "right"]}>
              {list.map((c) => {
                const t = c7.get(c.id) ?? emptyTotals();
                const p = p7.get(c.id) ?? emptyTotals();
                return (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td><Link href={`/seo?client=${c.id}`} className="font-medium hover:text-indigo-600">{c.name}</Link></td>
                    <td className="text-right tabular-nums">{num(t.clicks)} <Delta cur={t.clicks} prev={p.clicks} /></td>
                    <td className="text-right tabular-nums">{num(t.impressions)} <Delta cur={t.impressions} prev={p.impressions} /></td>
                    <td className="text-right tabular-nums">{pct(derived(t).ctr)}</td>
                    <td className="text-right tabular-nums">{derived(t).position.toFixed(1)} <Delta cur={derived(t).position} prev={derived(p).position} invert /></td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <div className="p-6"><Empty title="No clients have Search Console connected">Add a GSC property on a client.</Empty></div>
          )}
        </Card>
      </>
    );
  }

  const chart = lagRange({ start: daysAgo(56), end: daysAgo(1) });
  const [t, p, series, opp] = await Promise.all([
    totalsFor(client.id, "gsc", cur),
    totalsFor(client.id, "gsc", prev),
    dailySeries(client.id, ["gsc"], chart),
    seoOpportunities(client.id),
  ]);

  return (
    <>
      {header}
      <Flash sp={sp} />
      {!client.gscSiteUrl ? (
        <Card><Empty title={`${client.name} has no Search Console property`}><Link href={`/clients/${client.id}/edit`} className="link">Add one</Link></Empty></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Clicks" value={num(t.clicks)} cur={t.clicks} prev={p.clicks} />
            <Stat label="Impressions" value={num(t.impressions)} cur={t.impressions} prev={p.impressions} />
            <Stat label="CTR" value={pct(derived(t).ctr)} cur={derived(t).ctr} prev={derived(p).ctr} />
            <Stat label="Avg position" value={derived(t).position.toFixed(1)} cur={derived(t).position} prev={derived(p).position} invert />
          </div>

          <Card
            title="Clicks & impressions — 8 weeks"
            className="mt-6"
            actions={
              <form action={generateIdeas}>
                <input type="hidden" name="clientId" value={client.id} />
                <input type="hidden" name="returnTo" value="/content" />
                <SubmitButton className="btn-primary btn-sm" pendingText="Thinking…">✨ Turn opportunities into tasks</SubmitButton>
              </form>
            }
          >
            <TrendChart
              data={toChart(series, chart, { clicks: (x) => x.clicks, impressions: (x) => x.impressions })}
              series={[
                { key: "clicks", label: "Clicks", color: "#0ea5e9" },
                { key: "impressions", label: "Impressions", color: "#cbd5e1", axis: "right" },
              ]}
            />
          </Card>

          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <Card title="Quick wins — positions 4–7" padded={false}>
              <KwTable rows={opp.quickWins} hint="Small on-page improvements can push these into the top 3." />
            </Card>
            <Card title="Striking distance — positions 8–20" padded={false}>
              <KwTable rows={opp.striking} hint="Page 2 terms: expand content, add internal links." />
            </Card>
            <Card title="Low-CTR pages (rewrite title & meta)" padded={false}>
              {opp.ctrFixes.length ? (
                <Table head={["Page", "Pos.", "Impr.", "CTR", "Expected"]} align={["left", "right", "right", "right", "right"]}>
                  {opp.ctrFixes.map((r) => (
                    <tr key={r.id}>
                      <td className="max-w-xs truncate" title={r.page}><a href={r.page} target="_blank" className="hover:text-indigo-600">{path(r.page)}</a></td>
                      <td className="text-right tabular-nums">{r.position.toFixed(1)}</td>
                      <td className="text-right tabular-nums">{num(r.impressions)}</td>
                      <td className="text-right tabular-nums text-red-600">{pct(r.ctr)}</td>
                      <td className="text-right tabular-nums text-gray-500">~{expectedCtr(r.position)}%</td>
                    </tr>
                  ))}
                </Table>
              ) : <p className="p-5 text-sm text-gray-500">No obvious CTR problems. 👍</p>}
            </Card>
            <Card title="Pages losing traffic (refresh these)" padded={false}>
              {opp.declining.length ? (
                <Table head={["Page", "Clicks now", "Before", "Change"]} align={["left", "right", "right", "right"]}>
                  {opp.declining.map((r) => (
                    <tr key={r.id}>
                      <td className="max-w-xs truncate" title={r.page}><a href={r.page} target="_blank" className="hover:text-indigo-600">{path(r.page)}</a></td>
                      <td className="text-right tabular-nums">{num(r.clicks)}</td>
                      <td className="text-right tabular-nums text-gray-500">{num(r.prevClicks)}</td>
                      <td className="text-right"><Delta cur={r.clicks} prev={r.prevClicks} /></td>
                    </tr>
                  ))}
                </Table>
              ) : <p className="p-5 text-sm text-gray-500">No pages are declining significantly.</p>}
            </Card>
            <Card title="Top queries (28 days)" padded={false}>
              <KwTable rows={opp.keywords.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 25)} />
            </Card>
            <Card title="Top pages (28 days)" padded={false}>
              <Table head={["Page", "Clicks", "Impr.", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
                {opp.pages.slice().sort((a, b) => b.clicks - a.clicks).slice(0, 25).map((r) => (
                  <tr key={r.id}>
                    <td className="max-w-xs truncate" title={r.page}>{path(r.page)}</td>
                    <td className="text-right tabular-nums">{num(r.clicks)} <Delta cur={r.clicks} prev={r.prevClicks} /></td>
                    <td className="text-right tabular-nums">{num(r.impressions)}</td>
                    <td className="text-right tabular-nums">{pct(r.ctr)}</td>
                    <td className="text-right tabular-nums">{r.position.toFixed(1)}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
          <p className="mt-4 text-xs text-gray-400">Generated tasks appear in <Link href={`/content?client=${client.id}`} className="link">Content & Copy</Link>.</p>
        </>
      )}
    </>
  );
}

function KwTable({ rows, hint }: { rows: { id: number; query: string; clicks: number; impressions: number; ctr: number; position: number; prevPosition: number | null }[]; hint?: string }) {
  if (!rows.length) return <p className="p-5 text-sm text-gray-500">Nothing here yet.</p>;
  return (
    <>
      {hint && <p className="px-4 pt-3 text-xs text-gray-500">{hint}</p>}
      <Table head={["Query", "Clicks", "Impr.", "CTR", "Pos."]} align={["left", "right", "right", "right", "right"]}>
        {rows.map((k) => (
          <tr key={k.id}>
            <td className="max-w-xs truncate" title={k.query}>{k.query}</td>
            <td className="text-right tabular-nums">{num(k.clicks)}</td>
            <td className="text-right tabular-nums">{num(k.impressions)}</td>
            <td className="text-right tabular-nums">{pct(k.ctr)}</td>
            <td className="whitespace-nowrap text-right tabular-nums">
              {k.position.toFixed(1)}
              {k.prevPosition ? <span className="ml-1"><Delta cur={k.position} prev={k.prevPosition} invert /></span> : null}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}
