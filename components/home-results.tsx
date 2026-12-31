import Link from "@/components/client-link";
import { ArrowRight } from "lucide-react";
import { Numbers } from "@/components/ui";
import { SetupNotice } from "@/components/setup-notice";
import { isEcommerce, reportingFor } from "@/lib/client-reporting";
import { selectedRange } from "@/lib/date-range";
import { addTotals, emptyTotals, totalsByClient } from "@/lib/metrics";
import { num } from "@/lib/format";
import { known } from "@/lib/report-data-rules";
import { adCells, countCell, emptyNote, searchCells } from "@/lib/screen-number-rules";
import { clientsToWatch } from "@/lib/today-rules";
import type { Client } from "@/lib/db";

/** Lower half of Home: four numbers for the last 30 days and, across clients, the few that are falling. */
export async function HomeResults({ clients, one }: { clients: Client[]; one: Client | null }) {
  const { current, previous } = selectedRange({}), ids = clients.map((c) => c.id);
  const [ads, oldAds, seo, oldSeo, ga, oldGa] = await Promise.all([
    totalsByClient(["meta", "google_ads"], current, ids), totalsByClient(["meta", "google_ads"], previous, ids),
    totalsByClient("gsc", current, ids), totalsByClient("gsc", previous, ids),
    totalsByClient("ga4", current, ids), totalsByClient("ga4", previous, ids),
  ]);
  const get = (m: Map<string, ReturnType<typeof emptyTotals>>, id: string) => m.get(id) ?? emptyTotals();
  const sum = (m: Map<string, ReturnType<typeof emptyTotals>>) => [...m.values()].reduce(addTotals, emptyTotals());
  const A = sum(ads), Ap = sum(oldAds), S = sum(seo), Sp = sum(oldSeo), G = sum(ga), Gp = sum(oldGa);
  const shop = Boolean(one && isEcommerce(one)), has = (s: "paid_ads" | "seo" | "analytics") => !one || reportingFor(one).sections.includes(s);
  // A mixed agency adds up leads only, as the Results tab does. Money uses the first client's currency there too.
  const res = shop ? [A.purchases, Ap.purchases] : [A.leads, Ap.leads], cur = clients[0]?.currency ?? "INR", word = shop ? "sale" : "lead";
  const paid = adCells(A, Ap, shop, cur), search = searchCells(S, Sp), site = known({ cur: G, prev: Gp });
  // Why a number shows a dash. One connected client is enough for a total.
  const noAds = emptyNote(paid.has.now, clients.some((c) => c.metaAdAccountId || c.googleAdsCustomerId)), noSearch = emptyNote(search.has.now, clients.some((c) => c.gscSiteUrl)), noSite = emptyNote(site.now, clients.some((c) => c.ga4PropertyId));
  const numbers = [
    has("paid_ads") && { label: "Ad spend", ...paid.spend, hint: noAds },
    has("paid_ads") && { label: shop ? "Sales from ads" : "Leads from ads", ...countCell(paid.has, res[0], res[1], num), hint: noAds },
    has("paid_ads") && { label: `Cost per ${word}`, ...paid.cost, invert: true, hint: noAds },
    has("seo") && { label: "Clicks from Google", ...search.clicks, hint: noSearch },
    !has("paid_ads") && has("analytics") && { label: "Website visits", ...countCell(site, G.sessions, Gp.sessions, num), hint: noSite },
  ].filter((x) => !!x);
  const watch = one ? [] : clientsToWatch(clients.map((c) => {
    const e = isEcommerce(c), { results } = adCells(get(ads, c.id), get(oldAds, c.id), e, c.currency), { clicks } = searchCells(get(seo, c.id), get(oldSeo, c.id));
    return { id: c.id, name: c.name, result: e ? "Sales from ads" : "Leads from ads", results: [results.cur, results.prev], clicks: [clicks.cur, clicks.prev] };
  }));
  const more = `/dashboard?${one ? `client=${one.id}&` : ""}tab=numbers`;
  return <>
    {one && <SetupNotice client={one} />}
    {numbers.length > 0 && <section className="home-results" aria-labelledby="home-results">
      <header><h2 id="home-results">Last 30 days</h2><p>compared with the 30 days before</p><Link href={more} className="today-link">See all results <ArrowRight size={14} aria-hidden="true" /></Link></header>
      <Numbers cells={numbers} />
    </section>}
    {watch.length > 0 && <section className="home-results" aria-labelledby="home-watch">
      <header><h2 id="home-watch">Falling the most</h2><p>worth a look this week</p></header>
      <div className="home-watch">{watch.map((w) => <Link key={w.id} href={`/clients/${w.id}`}><span>{w.name}</span><strong>{w.label} down {w.drop}%</strong><span>{num(w.now)} now, {num(w.before)} before</span></Link>)}</div>
    </section>}
  </>;
}
