import { Select } from "@/components/select";
import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getSeoAutopilot } from "@/lib/onpage/autopilot-settings";
import type { AutoJob } from "@/lib/seo-autopilot-policy";
import { scheduleLine } from "@/lib/tool-schedules";
import { SubmitButton } from "@/components/client-widgets";
import { saveSeoAutopilotSettings } from "@/app/(app)/onpage/actions";

type Row = { key: string; job?: AutoJob; title: string; text: React.ReactNode; on: boolean; disabled?: string; extra?: React.ReactNode };

/** Approve / go-live switches for one job. Go live includes approve (enforced when saving). */
function Modes({ job, mode }: { job: AutoJob; mode: { approve: boolean; live: boolean } }) {
  return <span className="autopilot-modes">
    <label title="Skips the approval. The change waits in Approvals for one click on Go live."><input type="checkbox" name={`${job}_approve`} defaultChecked={mode.approve} /> Auto-approve</label>
    <label title="Approved and published on the website automatically. Undone if the page loses 30%+ clicks in the next 14 days."><input type="checkbox" name={`${job}_live`} defaultChecked={mode.live} /> Auto go-live</label>
  </span>;
}

/** One block per client: every weekly SEO job, and how far each may go on its own. */
export async function SeoAutopilotPanel({ clients, back }: { clients: Client[]; back: string }) {
  const rows = await Promise.all(clients.map(async (c) => ({ c, v: await getSeoAutopilot(c.id) })));
  const when = await scheduleLine("seo_autopilot");
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">{when === "Off" ? <><b>The SEO autopilot is off for all clients</b>, so nothing below runs.</> : <>{when} India time, each ticked job pulls fresh data and does its work.</>} <Link href="/settings/tools#seo_autopilot" className="text-blue-700 hover:underline">Change when</Link>. By default everything waits in <strong>Approvals</strong>. <strong>Auto-approve</strong> skips that step and leaves a one-click <em>Go live</em>; <strong>Auto go-live</strong> publishes by itself, and any automatic change is undone if its page loses 30% or more clicks in the next 14 days. You get one email when the week&apos;s work is ready.</p>
      {rows.map(({ c, v }) => {
        const store = ["shopify", "woocommerce"].includes(c.websiteType ?? "");
        const noGsc = c.gscSiteUrl ? undefined : "Needs Search Console";
        const list: Row[] = [
          { key: "technical", job: "technical", title: "Technical fixes", on: v.technical, text: "Scan the site, Google and Bing, then fix every issue it can: titles, descriptions, H1s, image alt text (from the file name when it makes sense), canonicals and redirects." },
          { key: "ctr", job: "ctr", title: "Search snippet rewrites", on: v.ctr, disabled: noGsc, text: "New titles and descriptions for pages that get seen but not clicked.", extra: <Select name="ctrPages" defaultValue={String(v.ctrPages)} className="inline-select ml-1">{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} page{n === 1 ? "" : "s"}</option>)}</Select> },
          { key: "refresh", job: "refresh", title: "Page refresh", on: v.refresh, disabled: noGsc, text: "Improve the one existing page that lost the most clicks." },
          { key: "links", job: "links", title: "Internal links", on: v.links, disabled: noGsc, text: <>Rescan and add the 5 best new links between your pages. <Link href={`/seo/internal-links?client=${c.id}`} className="text-blue-700 hover:underline">Open</Link></> },
          { key: "products", job: "products", title: "Product pages", on: v.products && store, disabled: store ? undefined : "Shopify or WooCommerce only", text: <>Read the next products and write new titles, descriptions and image texts for the 10 most seen ones that need them. <Link href={`/seo/products?client=${c.id}`} className="text-blue-700 hover:underline">Open</Link></> },
          { key: "articles", job: "articles", title: "New article", on: v.articles, text: <>Pick a topic from search data and write it. Auto-approve sends it as a website draft; Auto go-live publishes it. <Link href={`/seo/content?client=${c.id}&tab=articles`} className="text-blue-700 hover:underline">Topic focus &amp; schedule</Link></> },
          { key: "ideas", title: "SEO ideas", on: v.ideas, disabled: noGsc, text: <>3–5 ideas from this week&apos;s data, each tied to a page and the tool that fixes it. <Link href={`/seo/opportunities?client=${c.id}`} className="text-blue-700 hover:underline">Open</Link></> },
          { key: "gmb", title: "Google Business posts", on: v.gmb, text: v.needs.gbpLinked ? "One post a week, written from the client's keywords. It goes to Google after you approve it." : v.needs.gmbProfile ? "Weekly posts from the saved profile, ready to copy into Google." : <>Save the profile on <Link href={`/local?client=${c.id}&part=posts`} className="text-blue-700 hover:underline">Google Business Profile</Link> first.</> },
        ];
        return (
          <form key={c.id} action={saveSeoAutopilotSettings} className="rounded-xl border border-gray-200 bg-white p-4">
            <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="panel-subtitle">{c.name}</h3>{!c.gscSiteUrl && <span className="text-xs text-amber-700">Search Console not connected: several jobs are unavailable</span>}</div>
            <ul className="autopilot-jobs">
              {list.map((r) => <li key={r.key}>
                <label className="flex flex-1 items-start gap-2"><input type="checkbox" name={r.key} defaultChecked={r.on} disabled={Boolean(r.disabled)} className="mt-1" /><span><b>{r.title}</b>{r.extra}{r.disabled && <span className="ml-2 text-xs text-amber-700">{r.disabled}</span>}<br /><span className="text-xs text-gray-500">{r.text}</span></span></label>
                {r.job ? <Modes job={r.job} mode={v.modes[r.job]} /> : <span className="autopilot-modes text-xs text-gray-400">{r.key === "ideas" ? "Ideas only, nothing changes on the site" : "Copied into Google by you"}</span>}
              </li>)}
            </ul>
            <div className="mt-3"><SubmitButton className="btn btn-sm btn-primary" pendingText="Saving…">Save autopilot</SubmitButton></div>
          </form>
        );
      })}
    </div>
  );
}
