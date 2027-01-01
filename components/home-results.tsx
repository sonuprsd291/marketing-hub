import Link from "@/components/client-link";
import { ArrowRight } from "lucide-react";
import { Numbers } from "@/components/ui";
import { SetupNotice } from "@/components/setup-notice";
import { isEcommerce, reportingFor } from "@/lib/client-reporting";
import { selectedRange } from "@/lib/date-range";
import { sentByClient, type Totals } from "@/lib/metrics";
import { money, num } from "@/lib/format";
import { clientCells } from "@/lib/screen-number-rules";
import { clientsToWatch } from "@/lib/today-rules";
import type { Client } from "@/lib/db";

/** Lower half of Home: four numbers for the last 30 days and, across clients, the few that are falling. */
export async function HomeResults({ clients, one }: { clients: Client[]; one: Client | null }) {
  const { current, previous } = selectedRange({}), ids = clients.map((c) => c.id);
  const sent = await sentByClient(ids, current, previous), { paid, search, site } = clientCells(clients, sent);
  const shop = Boolean(one && isEcommerce(one)), has = (s: "paid_ads" | "seo" | "analytics") => !one || reportingFor(one).sections.includes(s);
  // A mixed agency adds up leads only, as the Results tab does. Money uses the first client's currency there too.
  const spend = (t: Totals) => t.spend, resultsOf = (e: boolean) => (t: Totals) => (e ? t.purchases : t.leads), clicks = (t: Totals) => t.clicks, m = (v: number) => money(v, clients[0]?.currency ?? "INR");
  const numbers = [
    has("paid_ads") && { label: "Ad spend", ...paid.count(spend, m), hint: paid.hint },
    has("paid_ads") && { label: shop ? "Sales from ads" : "Leads from ads", ...paid.count(resultsOf(shop), num), hint: paid.hint },
    has("paid_ads") && { label: `Cost per ${shop ? "sale" : "lead"}`, ...paid.per(spend, resultsOf(shop), m), invert: true, hint: paid.hint },
    has("seo") && { label: "Clicks from Google", ...search.count(clicks, num), hint: search.hint },
    !has("paid_ads") && has("analytics") && { label: "Website visits", ...site.count((t) => t.sessions, num), hint: site.hint },
  ].filter((x) => !!x);
  const watch = one ? [] : clientsToWatch(clients.map((c) => {
    const e = isEcommerce(c), own = clientCells([c], sent), results = own.paid.count(resultsOf(e), num), google = own.search.count(clicks, num);
    return { id: c.id, name: c.name, result: e ? "Sales from ads" : "Leads from ads", results: [results.cur, results.prev], clicks: [google.cur, google.prev] };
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
