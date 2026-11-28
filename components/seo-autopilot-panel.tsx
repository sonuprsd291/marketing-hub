import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import { getSeoAutopilot } from "@/lib/onpage/autopilot-settings";
import { SubmitButton } from "@/components/client-widgets";
import { saveSeoAutopilotSettings } from "@/app/(app)/onpage/actions";

/** One row of switches per client: everything the weekly SEO autopilot does. */
export async function SeoAutopilotPanel({ clients, back }: { clients: Client[]; back: string }) {
  const rows = await Promise.all(clients.map(async (c) => ({ c, v: await getSeoAutopilot(c.id) })));
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">Every Monday from 9:00 India time the autopilot does the work below and puts the results in <strong>To approve</strong>. You get one email when it is ready. Nothing goes live until you approve it.</p>
      {rows.map(({ c, v }) => (
        <form key={c.id} action={saveSeoAutopilotSettings} className="rounded-xl border border-gray-200 bg-white p-4">
          <input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-gray-900">{c.name}</span>{!c.gscSiteUrl && <span className="text-xs text-amber-700">Search Console not connected: rewrites and refreshes are unavailable</span>}</div>
          <div className="grid gap-2 text-sm md:grid-cols-2 xl:grid-cols-3">
            <label className="flex items-start gap-2"><input type="checkbox" name="technical" defaultChecked={v.technical} className="mt-1" /><span><b>Technical fixes</b><br /><span className="text-xs text-gray-500">Scan the site, Google and Bing, then write up to 15 fixes (titles, descriptions, H1s, alt text, canonicals, redirects).</span></span></label>
            <label className="flex items-start gap-2"><input type="checkbox" name="ctr" defaultChecked={v.ctr} disabled={!c.gscSiteUrl} className="mt-1" /><span><b>Search snippet rewrites</b> <select name="ctrPages" defaultValue={String(v.ctrPages)} className="ml-1 rounded border-gray-300 py-0 text-xs">{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} page{n === 1 ? "" : "s"}</option>)}</select><br /><span className="text-xs text-gray-500">New titles and descriptions for pages that get seen but not clicked.</span></span></label>
            <label className="flex items-start gap-2"><input type="checkbox" name="refresh" defaultChecked={v.refresh} disabled={!c.gscSiteUrl} className="mt-1" /><span><b>Page refresh</b><br /><span className="text-xs text-gray-500">Improve the one existing page that most needs it.</span></span></label>
            <label className="flex items-start gap-2"><input type="checkbox" name="articles" defaultChecked={v.articles} className="mt-1" /><span><b>New article</b><br /><span className="text-xs text-gray-500">Pick a topic from search data and write it. <Link href={`/seo/content?client=${c.id}&tab=articles`} className="text-blue-700 hover:underline">Topic focus &amp; schedule</Link></span></span></label>
            <label className="flex items-start gap-2"><input type="checkbox" name="gmb" defaultChecked={v.gmb} className="mt-1" /><span><b>Google Business posts</b><br /><span className="text-xs text-gray-500">{v.needs.gmbProfile ? "Weekly posts from the saved profile." : <>Save the profile on <Link href={`/seo/gmb?client=${c.id}`} className="text-blue-700 hover:underline">GMB</Link> first.</>}</span></span></label>
          </div>
          <div className="mt-3"><SubmitButton className="btn btn-sm btn-primary" pendingText="Saving…">Save autopilot</SubmitButton></div>
        </form>
      ))}
    </div>
  );
}
