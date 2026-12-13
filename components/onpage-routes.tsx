import { Select } from "@/components/select";
import type { SiteConnection, RepoConnection } from "@/lib/db";
import { publicView } from "@/lib/site-connections";
import { publicRepo } from "@/lib/onpage/repos";
import { Card, Badge, Field } from "./ui";
import { SubmitButton } from "./client-widgets";
import { PasswordInput } from "./password-input";
import { checkWpPlugin, saveRepoConnection, removeRepoConnection, saveWordpressPartsAction, updateWpPluginNow } from "@/app/(app)/onpage/actions";

/** Client edit page: how approved on-page SEO changes reach this client's website. */
export function OnpageRoutes({ clientId, connections, repo, websiteType, wordpressParts = [], latestPlugin = "" }: { clientId: string; connections: SiteConnection[]; repo: RepoConnection | null; websiteType?: string | null; wordpressParts?: string[]; latestPlugin?: string }) {
  const wpRow = connections.find((c) => c.provider === "wordpress");
  const wp = wpRow ? publicView(wpRow) : null, plugin = wp?.data.dbsPlugin ?? null;
  const r = repo ? publicRepo(repo) : null;
  const older = (v: string, min: string) => { const a = v.split(".").map(Number), b = min.split(".").map(Number); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0); return false; };
  const outdated = Boolean(plugin && latestPlugin && older(plugin.version, latestPlugin)), selfUpdating = Boolean(plugin && plugin.updates && !older(plugin.version, "1.4.0"));
  const hybrid = websiteType === "hybrid", isWp = websiteType === "wordpress" || websiteType === "woocommerce" || hybrid;
  const showPlugin = !websiteType || isWp || Boolean(plugin), showGithub = !websiteType || websiteType === "custom" || hybrid || Boolean(r);
  const back = `/clients/${clientId}/edit#onpage-routes`;
  return (
    <div id="onpage-routes" className="scroll-mt-24 space-y-6">
      <div className="border-b border-slate-200 pb-3"><h2 className="text-lg font-semibold">SEO publishing</h2>
      <p className="mt-0.5 text-sm text-gray-500">WordPress sites use the DBS SEO Connector plugin, Shopify stores use the connection above, and custom-built sites get GitHub pull requests. Anything else becomes a manual task. Nothing goes live without approval.</p></div>

      {hybrid && <Card title="Which pages are WordPress?" actions={<Badge tone="indigo">Hybrid site</Badge>}>
        <form action={saveWordpressPartsAction} className="space-y-3">
          <input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} />
          <p className="text-sm text-gray-600">Fixes on these addresses go live through the WordPress plugin. Every other page (services, business pages) is custom code and goes through a GitHub pull request, or becomes a manual task if GitHub isn&rsquo;t connected.</p>
          <Field label="WordPress addresses" hint="One per line: a folder such as /blog/, a full address such as https://blog.example.com/, or a WordPress sitemap such as https://example.com/post-sitemap.xml. WordPress sitemaps already listed in the client’s Sitemap setting (Rank Math, Yoast, AIOSEO or core) are detected automatically: every address in them, including new posts at the site root, goes through the plugin."><textarea name="parts" rows={3} defaultValue={wordpressParts.join("\n")} className="input font-mono text-xs" placeholder={"/blog/\nhttps://blog.example.com/"} /></Field>
          <SubmitButton permission="manage_clients" className="btn btn-sm" pendingText="Saving…">Save WordPress addresses</SubmitButton>
        </form>
      </Card>}

      {showPlugin && <Card title="DBS SEO Connector (WordPress)" actions={!wp ? <Badge>Connect WordPress first</Badge> : plugin ? <Badge tone={outdated ? "amber" : "green"}>{outdated ? `v${plugin.version} · update to ${latestPlugin}` : `Up to date · v${plugin.version}`}</Badge> : <Badge tone="amber">Not installed</Badge>}>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700">
          <li><a href="/api/wp-plugin" className="text-blue-700 hover:underline">Download the plugin (.zip)</a>.</li>
          <li>In WordPress: Plugins → Add New → Upload Plugin, choose the file, then Activate.</li>
          <li>Click “Check plugin” below. It uses the WordPress login saved above. Use an Administrator login if you want redirects and home-page schema.</li>
        </ol>
        {plugin && <p className="mt-3 text-xs text-gray-500">Writes SEO fields to {plugin.engine === "none" ? "its own tags (no SEO plugin found)" : plugin.engine === "yoast" ? "Yoast SEO" : plugin.engine === "rankmath" ? "Rank Math" : "SEOPress"} · {plugin.admin ? "administrator login" : "editor login: redirects and home-page schema unavailable"} · checked {new Date(plugin.checkedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</p>}
        {plugin && <p className={`mt-3 rounded-lg px-3 py-2 text-xs ${outdated && !selfUpdating ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-600"}`}>{selfUpdating ? <>Updates install automatically: WordPress checks twice a day and the app nudges outdated sites daily.{outdated ? " An update is on its way." : ""}</> : <>This copy (v{plugin.version}) can&rsquo;t update itself. Download the plugin above and upload it once (Plugins → Add New → Upload Plugin → <b>Replace current with uploaded</b>). From then on, updates are automatic.</>}</p>}
        {wp && <div className="mt-3 flex flex-wrap gap-2"><form action={checkWpPlugin}><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} /><SubmitButton className="btn btn-sm" pendingText="Checking…">Check plugin</SubmitButton></form>{outdated && selfUpdating && <form action={updateWpPluginNow}><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} /><SubmitButton permission="manage_clients" className="btn-primary btn-sm" pendingText="Starting…">Update now</SubmitButton></form>}</div>}
      </Card>}

      {websiteType === "shopify" && <Card title="Shopify"><p className="text-sm text-gray-600">Approved titles, descriptions, product image alt text and redirects go live through the Shopify connection above. Nothing else to set up here.</p></Card>}
      {showGithub && <Card title="GitHub (custom-built websites)" actions={r ? <Badge tone={r.status === "ok" ? "green" : "red"}>{r.status === "ok" ? "Connected" : "Error"}</Badge> : <Badge>Not connected</Badge>}>
        <form action={saveRepoConnection} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="back" value={back} />
          <Field label="Repository" hint="owner/name, e.g. acme/website"><input name="repo" required defaultValue={r?.repo ?? ""} className="input" placeholder="owner/website" /></Field>
          <Field label="Live branch" hint="The branch your hosting deploys from"><input name="branch" defaultValue={r?.branch ?? "main"} className="input" /></Field>
          <Field label="Access token" hint={r ? "Leave blank to keep the saved one" : <>GitHub → Settings → Developer settings → Fine-grained tokens. Only this repository; permissions <b>Contents</b> and <b>Pull requests</b>: Read and write.</>}><PasswordInput name="token" autoComplete="new-password" className="input" /></Field>
          <Field label="Pull requests"><Select name="batching" defaultValue={r?.batching ?? "weekly"} className="input"><option value="weekly">One batched pull request per week (recommended)</option><option value="each">One pull request per change</option></Select></Field>
          <div className="flex gap-2 md:col-span-2">
            <SubmitButton className="btn-primary" pendingText="Testing…">{r ? "Save & re-test" : "Connect GitHub"}</SubmitButton>
            {r && <SubmitButton className="btn" formAction={removeRepoConnection} confirm="Disconnect GitHub? Open pull requests stay on GitHub.">Disconnect</SubmitButton>}
          </div>
        </form>
        <p className="mt-3 text-xs text-gray-500">The app never pushes to the live branch. It finds the exact current text in the code and changes only that, on a separate branch, then opens a pull request for your developer to merge. Text it can&apos;t find exactly once becomes a manual task.</p>
        {r?.lastError && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{r.lastError}</p>}
      </Card>}
    </div>
  );
}
