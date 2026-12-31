import { asc } from "drizzle-orm";
import { Download } from "lucide-react";
import { db, addons } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { pluginVersion } from "@/lib/wp-plugin";
import { SITE_SHIELD, siteShieldVersion } from "@/lib/site-shield";
import { ADDON_KINDS, fileSize } from "@/lib/addon-rules";
import { prettyDate } from "@/lib/dates";
import { SETTINGS_TABS } from "@/lib/settings-navigation";
import type { SP } from "@/lib/queries";
import { PageHeader, Card, Badge, Flash, Field } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { Select } from "@/components/select";
import { AddonFileInput } from "@/components/addon-file-input";
import { addAddon, deleteAddon, replaceAddon } from "./actions";

const DownloadLink = ({ href, name }: { href: string; name: string }) => <a href={href} download className="btn-primary btn-sm shrink-0" aria-label={`Download ${name}`}><Download size={14} aria-hidden="true" /> Download</a>;

export default async function AddonsPage({ searchParams }: { searchParams: SP }) {
  await requirePermission("manage_settings");
  const tab = SETTINGS_TABS.find((t) => t.id === "addons")!;
  const [version, shieldVersion, rows] = await Promise.all([
    pluginVersion(),
    siteShieldVersion(),
    // Everything except the file itself, which can be several MB.
    db.select({ id: addons.id, name: addons.name, kind: addons.kind, version: addons.version, description: addons.description, filename: addons.filename, size: addons.size, updatedAt: addons.updatedAt }).from(addons).orderBy(asc(addons.name)),
  ]);
  return <>
    <PageHeader title={tab.label} description={tab.description} />
    <Flash sp={await searchParams} />
    <div className="space-y-6">
      <Card title="DBS SEO Connector" actions={<><Badge tone="blue">WordPress</Badge><Badge>v{version}</Badge></>}>
        <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
          <div className="min-w-0 max-w-2xl text-sm text-slate-600">
            <p>Puts approved SEO fixes live on a client&rsquo;s WordPress site. Works with Yoast SEO, Rank Math and SEOPress, or on its own.</p>
            <p className="mt-2 text-xs text-slate-500">To install: in WordPress go to Plugins → Add New → Upload Plugin, choose the file, then Activate. Then open the client&rsquo;s Setup page and click “Check plugin”. This file is always the latest version.</p>
          </div>
          <DownloadLink href="/api/wp-plugin" name="DBS SEO Connector" />
        </div>
      </Card>

      <Card title="DBS Site Shield" actions={<><Badge tone="blue">WordPress</Badge><Badge>v{shieldVersion}</Badge></>}>
        <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
          <div className="min-w-0 max-w-2xl text-sm text-slate-600">
            <p>Basic WordPress security: limits failed logins, emails admins a login code, warns about new admin accounts, blocks PHP in uploads and hides usernames.</p>
            <p className="mt-2 text-xs text-slate-500">To install: in WordPress go to Plugins → Add New → Upload Plugin, choose the file, then Activate. Switch each part on or off under Settings → Site Shield. New versions are not installed on their own: upload the new file again.</p>
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900"><b>Before you activate it:</b> check that the website can send email, because admins need the emailed code to log in. If you are locked out, add <code className="break-all">define( &apos;DBS_SHIELD_LOGIN_OFF&apos;, true );</code> to wp-config.php. If the Hub connects to this site with an Editor login, switch off “Application passwords only for administrators” or the connection stops working.</p>
          </div>
          <DownloadLink href={`/api/addons/${SITE_SHIELD}`} name="DBS Site Shield" />
        </div>
      </Card>

      {rows.map((a) => <Card key={a.id} title={a.name} actions={<><Badge tone="blue">{ADDON_KINDS[a.kind] ?? "Other"}</Badge><Badge>v{a.version}</Badge></>}>
        <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
          <div className="min-w-0 max-w-2xl text-sm text-slate-600">
            {a.description && <p className="mb-2 whitespace-pre-line">{a.description}</p>}
            <p className="break-words text-xs text-slate-500">{a.filename} · {fileSize(a.size)} · updated {prettyDate(a.updatedAt)}</p>
          </div>
          <DownloadLink href={`/api/addons/${a.id}`} name={a.name} />
        </div>
        <details className="mt-4 border-t border-slate-100 pt-3">
          <summary>Upload a new version or delete</summary>
          <form action={replaceAddon} className="mt-3 grid items-start gap-4 md:grid-cols-[140px_minmax(0,1fr)_auto]">
            <input type="hidden" name="id" value={a.id} />
            <Field label="New version" hint="Numbers and dots."><input name="version" required maxLength={20} className="input" placeholder="1.2.0" /></Field>
            <Field label="File"><AddonFileInput /></Field>
            <SubmitButton permission="manage_settings" className="btn md:mt-[26px]" pendingText="Uploading…">Replace file</SubmitButton>
          </form>
          <p className="mt-2 text-xs text-slate-500">The old file is replaced. Websites that already have it are not updated on their own.</p>
          <form action={deleteAddon} className="mt-3"><input type="hidden" name="id" value={a.id} /><SubmitButton permission="manage_settings" className="btn-danger btn-sm" confirm={`Delete ${a.name} from the Hub? Websites that already have it keep it.`}>Delete</SubmitButton></form>
        </details>
      </Card>)}

      <Card title="Add a plugin or add-on">
        <form action={addAddon} className="grid gap-4 md:grid-cols-2">
          <Field label="Name" hint="What the team sees in this list. Up to 80 characters."><input name="name" required maxLength={80} className="input" /></Field>
          <Field label="Used in"><Select name="kind" defaultValue="wordpress" className="input">{Object.entries(ADDON_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</Select></Field>
          <Field label="Version" hint="Numbers and dots, for example 1.0.0."><input name="version" required maxLength={20} className="input" placeholder="1.0.0" /></Field>
          <Field label="File" hint=".zip, .js, .gs, .txt or .json, up to 9 MB. Don’t include passwords or API keys."><AddonFileInput /></Field>
          <div className="md:col-span-2"><Field label="What it does and how to install it (optional)" hint="A few short lines for the team, up to 500 characters."><textarea name="description" rows={3} maxLength={500} className="input" /></Field></div>
          <div className="md:col-span-2"><SubmitButton permission="manage_settings" className="btn-primary" pendingText="Uploading…">Add</SubmitButton></div>
        </form>
      </Card>
    </div>
  </>;
}
