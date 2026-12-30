import Link from "@/components/client-link";
import { ArrowRight } from "lucide-react";
import { Delta } from "@/components/ui";
import { SetupNotice } from "@/components/setup-notice";
import { isEcommerce, reportingFor } from "@/lib/client-reporting";
import { selectedRange } from "@/lib/date-range";
import { addTotals, emptyTotals, totalsByClient } from "@/lib/metrics";
import { money, num } from "@/lib/format";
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
  const cost = (spend: number, n: number) => n > 0 ? spend / n : 0;
  const numbers = [
    has("paid_ads") && { label: "Ad spend", value: money(A.spend, cur), now: A.spend, was: Ap.spend },
    has("paid_ads") && { label: shop ? "Sales from ads" : "Leads from ads", value: num(res[0]), now: res[0], was: res[1] },
    has("paid_ads") && { label: `Cost per ${word}`, value: res[0] > 0 ? money(cost(A.spend, res[0]), cur) : "—", now: cost(A.spend, res[0]), was: cost(Ap.spend, res[1]), invert: true },
    has("seo") && { label: "Clicks from Google", value: num(S.clicks), now: S.clicks, was: Sp.clicks },
    !has("paid_ads") && has("analytics") && { label: "Website visits", value: num(G.sessions), now: G.sessions, was: Gp.sessions },
  ].filter((x) => !!x);
  const watch = one ? [] : clientsToWatch(clients.map((c) => {
    const e = isEcommerce(c), a = get(ads, c.id), b = get(oldAds, c.id);
    return { id: c.id, name: c.name, result: e ? "Sales from ads" : "Leads from ads", results: e ? [a.purchases, b.purchases] : [a.leads, b.leads], clicks: [get(seo, c.id).clicks, get(oldSeo, c.id).clicks] };
  }));
  const more = `/dashboard?${one ? `client=${one.id}&` : ""}tab=numbers`;
  return <>
    {one && <SetupNotice client={one} />}
    {numbers.length > 0 && <section className="home-results" aria-labelledby="home-results">
      <header><h2 id="home-results">Last 30 days</h2><p>compared with the 30 days before</p><Link href={more} className="today-link">See all results <ArrowRight size={14} aria-hidden="true" /></Link></header>
      <dl className="home-numbers">{numbers.map((n) => <div key={n.label}><dt>{n.label}</dt><dd>{n.value} <Delta cur={n.now} prev={n.was} invert={"invert" in n && n.invert} /></dd></div>)}</dl>
    </section>}
    {watch.length > 0 && <section className="home-results" aria-labelledby="home-watch">
      <header><h2 id="home-watch">Falling the most</h2><p>worth a look this week</p></header>
      <div className="home-watch">{watch.map((w) => <Link key={w.id} href={`/clients/${w.id}`}><span>{w.name}</span><strong>{w.label} down {w.drop}%</strong><span>{num(w.now)} now, {num(w.before)} before</span></Link>)}</div>
    </section>}
  </>;
}
