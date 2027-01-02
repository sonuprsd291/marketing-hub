import { SEO_PAGE } from "@/lib/seo-pages";
import { STATE, whatChanged } from "@/lib/change-history-rules";
import { getLink } from "@/lib/client-integrations";
import { indiaDay, prettyDate } from "@/lib/dates";
import { num, plural } from "@/lib/format";
import { productView } from "@/lib/product-seo";
import { AT_ONCE, inGroup, offered, seenText, type Product, type Sent } from "@/lib/product-seo-math";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { isConfigured } from "@/lib/settings";
import { checkProducts, fixProducts } from "@/app/(app)/seo/product-actions/actions";
import { ChooseClient } from "./choose-client";
import Link from "./client-link";
import { SubmitButton } from "./client-widgets";
import { Can } from "./permissions";
import { Card, Flash, Fold, NextStepCard, PageHeader } from "./ui";

/** How many rows a list shows before the rest waits behind a click, and how many products one click writes for. */
const SHOWN = 10, FIRST = 10, READS = 300, LINE = "flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-5 py-3 text-sm";
const day = (d: string | Date) => prettyDate(indiaDay(new Date(d))), products = (n: number) => `${num(n)} ${plural(n, "product")}`;
const state = (s: Sent) => `${whatChanged(s.changes)}: ${s.state === "draft" ? "waits for approval since" : `${STATE[s.state].label.toLowerCase()}, ${STATE[s.state].since}`} ${day(s.at)}`;

/** Ten rows, and the rest behind one click. */
function Rows({ list, className, children }: { list: Product[]; className: string; children: (p: Product) => React.ReactNode }) {
  const rest = list.slice(SHOWN), row = (p: Product) => <li key={p.row.url} className={className}>{children(p)}</li>;
  return <><ul className="divide-y divide-slate-100">{list.slice(0, SHOWN).map(row)}</ul>{rest.length > 0 && <details className="more-lines"><summary>Show {num(rest.length)} more</summary><ul className="divide-y divide-slate-100">{rest.map(row)}</ul></details>}</>;
}
/** One product there is nothing to tick for: what happened to it, and where to look. */
function Line({ p, clientId, children }: { p: Product; clientId: string; children: React.ReactNode }) {
  return <><div className="min-w-[15rem] flex-1 break-words"><strong className="font-semibold text-slate-900">{p.name}</strong>{children}</div><Links p={p} clientId={clientId} /></>;
}
function Links({ p, clientId }: { p: Product; clientId: string }) {
  return <p className="flex flex-wrap gap-x-4 gap-y-1"><a href={p.row.url} target="_blank" rel="noreferrer" className="link">Open the page ↗</a><Link href={`/seo/page-improve?${new URLSearchParams({ client: clientId, page: p.row.url })}`} className="link">Everything about it</Link></p>;
}
/** One product to improve: what is wrong, how many people see it, and its texts as they are now behind a click. */
function Row({ p, clientId }: { p: Product; clientId: string }) {
  const seen = seenText(p.seen), texts = [["Title", p.row.title], ["Description", p.row.meta], ["People find it with", p.row.queries.join(", ")]].filter(([l, t]) => t || l !== "People find it with");
  return <>
    <label><input type="checkbox" name="product" value={p.row.url} /><span className="min-w-0 flex-1 break-words">
      <strong className="font-semibold text-slate-900">{p.name}</strong>
      <span className="block text-slate-700">{p.open.map((x) => x.text).join(" · ")}</span>
      {seen && <span className="block text-xs text-slate-500">{seen}</span>}
      {p.note && <span className="block text-xs text-slate-500">{p.note}</span>}
      {p.sent.map((s) => <span key={s.state} className="block text-xs text-slate-500">{state(s)}</span>)}
    </span></label>
    <details><summary>Its texts now</summary><div className="grid gap-2">{texts.map(([l, t]) => <p key={l} className="break-words"><span className="text-slate-500">{l}: </span>{t || "none"}</p>)}<Links p={p} clientId={clientId} /></div></details>
  </>;
}

/** SEO > Pages > Product pages: every product in the sitemap is read in turn, and new texts are written where something is wrong with them. */
export async function ProductSeo({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), title = SEO_PAGE.products, what = "better titles, descriptions and image texts for a shop's products in Google.";
  if (!c) return <><PageHeader title={title} description={what[0].toUpperCase() + what.slice(1)} /><ChooseClient path="/seo/products" why="Product pages are read on one shop at a time." /></>;
  const [v, merchant, ai] = await Promise.all([productView(c), getLink(c.id, "merchant"), isConfigured.ai()]);
  const list = v?.list ?? [], fix = inGroup(list, "fix"), way = inGroup(list, "way"), shut = inGroup(list, "shut"), fine = inGroup(list, "fine"), first = ai ? offered(list).slice(0, FIRST) : [];
  const waits = list.filter((p) => p.sent.some((s) => s.state === "draft" || s.state === "failed")), sent = way.some((p) => p.sent.some((x) => x.state !== "draft" && x.state !== "failed")), unread = v?.unread ?? 0, batch = Math.min(unread, READS), approvals = `/inbox?tab=website&client=${c.id}`;
  const id = <input type="hidden" name="clientId" value={c.id} />;
  const read = (className: string, label: string) => <Can permission="edit_content"><form action={checkProducts}>{id}<SubmitButton className={className} pendingText="Reading… up to 2 minutes">{label}</SubmitButton></form></Can>;
  const step = !c.website ? "website" : !v ? "start" : waits.length ? "approve" : first.length ? "write" : unread ? "read" : null;
  const parts = [[fix.length, "to improve"], [way.length, "sent or live lately"], [fine.length, "fine"], [shut.length, "can't be read"], [unread, "not read yet"]] as const;

  return <>
    <PageHeader title={title} description={`${c.name} · ${what}`} actions={v && step !== "read" && c.website ? read("btn", unread ? `Read ${num(batch)} more` : "Read again") : undefined} />
    <Flash sp={sp} />
    {!ai && <div role="note" className="setup-notice"><span><strong>The AI isn&apos;t set up</strong>, so the Hub shows what is wrong but can&apos;t write new texts.</span><Link href="/settings?tab=ai">Set it up</Link></div>}
    {!c.gscSiteUrl && <div role="note" className="setup-notice"><span><strong>Search Console isn&apos;t connected</strong>, so the Hub doesn&apos;t know which products people see most.</span><Link href={`/clients/${c.id}/edit#channels`}>Connect it</Link></div>}

    {step === "website" ? <NextStepCard title="Add the shop's website" action={<Link href={`/clients/${c.id}/edit`} className="btn-primary">Open client setup</Link>}>The Hub finds the products in its sitemap.</NextStepCard>
      : step === "start" ? <NextStepCard title="Read the product pages" action={read("btn-primary", "Read product pages")}>The Hub finds every product in the sitemap, reads its page and lists what needs a better text. It changes nothing.</NextStepCard>
      : step === "approve" ? <NextStepCard title={`New texts for ${products(waits.length)} wait for approval`} action={<Link href={approvals} className="btn-primary">Open Approvals</Link>}>{offered(list).length ? `After that, ${products(offered(list).length)} can get new texts.` : "Nothing else needs a new text now."}</NextStepCard>
      : step === "write" ? <NextStepCard title={`Write new texts for ${first.length === 1 ? "1 product" : v!.google === "known" ? `the ${first.length} products people see most` : products(first.length)}`} action={<Can permission="edit_content"><form action={fixProducts}>{id}{first.map((p) => <input key={p.row.url} type="hidden" name="product" value={p.row.url} />)}<SubmitButton className="btn-primary" pendingText="Writing… up to 3 minutes">Write new texts</SubmitButton></form></Can>}>
          {first.slice(0, 3).map((p) => p.name).join(", ")}{first.length > 3 ? ` and ${num(first.length - 3)} more` : ""}. Only what is wrong gets a new text, and nothing changes on the website until you approve it.</NextStepCard>
      : step === "read" ? <NextStepCard title={`Read ${batch === unread ? "the last" : "the next"} ${products(batch)}`} action={read("btn-primary", "Read them")}>{num(list.length)} of {num(v!.total)} are read so far.</NextStepCard>
      : <NextStepCard label="Nothing to do now" title={fix.length ? "No product is waiting for a new text" : "Every product has the texts it needs"}>{fix.length ? ai ? `${products(fix.length)} on the list had a text rejected, or the AI couldn't write one. Tick them to try again.` : "Set up the AI to write the new texts." : "Read the pages again after you add products or change them on the website."}</NextStepCard>}

    {fix.length > 0 && <form className="mt-6">{id}
      <Card padded={false} title={`${products(fix.length)} to improve`} actions={ai && <Can permission="edit_content"><span className="flex items-center gap-3">{fix.length > AT_ONCE && <span className="text-xs text-slate-500 max-sm:hidden">Up to {AT_ONCE} at a time</span>}<SubmitButton formAction={fixProducts} className="btn btn-sm" pendingText="Writing… up to 3 minutes">Write for ticked</SubmitButton></span></Can>}>
        <Rows list={fix} className="pick-row">{(p) => <Row p={p} clientId={c.id} />}</Rows>
      </Card>
    </form>}

    {v && <>
      <div className="fold-list">
        {way.length > 0 && <Fold id="way" title="Sent or live lately" hint={products(way.length)} padded={false}>
          <Rows list={way} className={LINE}>{(p) => <Line p={p} clientId={c.id}>{p.sent.map((x) => <span key={x.state} className="block text-slate-600">{state(x)}</span>)}{p.wait && <span className="block text-slate-600">{p.wait}</span>}</Line>}</Rows>
          {sent && <p className="border-t border-slate-100 px-5 py-3 text-sm">Where they stand and what they brought: <Link href={`/seo/changes?client=${c.id}`} className="link">{SEO_PAGE.changes}</Link></p>}
        </Fold>}
        {shut.length > 0 && <Fold id="shut" title="Can't be read" hint={products(shut.length)} padded={false}><Rows list={shut} className={LINE}>{(p) => <Line p={p} clientId={c.id}><span className="block text-slate-600">{p.row.shut}</span></Line>}</Rows></Fold>}
      </div>
      <p className="mt-4 text-sm text-slate-600">{products(v.total)} in the sitemap: {parts.filter(([n]) => n).map(([n, t]) => `${num(n)} ${t}`).join(" · ")}. Last read on {day(v.at)}.{v.google === "empty" && " Google has sent no figures for this website yet."}</p>
    </>}
    {merchant?.config.accountId && <p className="mt-2 text-sm text-slate-600">This shop is in Merchant Center too. <Link href={`/ads/shopping?client=${c.id}#improve-products`} className="link">Improve its products for Shopping</Link></p>}
  </>;
}
