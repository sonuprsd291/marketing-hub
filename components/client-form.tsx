import { googleAssets } from "@/lib/asset-discovery";
import type { Client } from "@/lib/db";
import { saveClient } from "@/app/(app)/actions";
import { Card, Field } from "./ui";
import { SubmitButton } from "./client-widgets";

export async function ClientForm({ client }: { client?: Client }) {
  const assets = await googleAssets();
  const c = client;
  const th = c?.thresholds ?? {};
  return (
    <form action={saveClient} className="space-y-6">
      {c && <input type="hidden" name="id" value={c.id} />}

      <Card title="Basics">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Client / brand name *">
            <input name="name" required defaultValue={c?.name} className="input" />
          </Field>
          <Field label="Website">
            <input name="website" type="url" placeholder="https://example.com" defaultValue={c?.website ?? ""} className="input" />
          </Field>
          <Field label="Industry">
            <input name="industry" placeholder="e.g. Skincare D2C, Real estate" defaultValue={c?.industry ?? ""} className="input" />
          </Field>
          <Field label="Currency" hint="ISO code used for spend & CPL, e.g. INR, USD">
            <input name="currency" defaultValue={c?.currency ?? "INR"} className="input" maxLength={3} />
          </Field>
          <Field label="Brand voice" hint="Used by AI for captions, ad copy and reports">
            <textarea name="brandVoice" rows={3} defaultValue={c?.brandVoice ?? ""} className="input" placeholder="Warm, expert, no hype. Speaks to busy mothers aged 28-40…" />
          </Field>
          <Field label="Marketing goals">
            <textarea name="goals" rows={3} defaultValue={c?.goals ?? ""} className="input" placeholder="Generate 150 leads/month under ₹300 CPL; rank for 'organic face cream'…" />
          </Field>
        </div>
      </Card>

      <Card title="Reporting">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Contact name">
            <input name="contactName" defaultValue={c?.contactName ?? ""} className="input" />
          </Field>
          <Field label="Report recipients" hint="Comma-separated emails">
            <input name="reportEmails" defaultValue={c?.reportEmails ?? ""} className="input" placeholder="owner@client.com, cmo@client.com" />
          </Field>
        </div>
      </Card>

      <Card title="Connections">
        <p className="mb-4 text-xs text-gray-500">
          Leave blank to skip a channel. Connect your agency Google & Meta accounts in Settings first — choose from the available Google properties below, or enter an ID manually.
        </p>
        {assets?.errors.length ? <p className="mb-3 text-xs text-amber-700">Some Google accounts could not be loaded. Check Settings for details, or enter the property ID manually.</p> : null}
        <datalist id="google-gsc-properties">{assets?.sites.map(x => <option key={x.siteUrl} value={x.siteUrl}>{x.permissionLevel}</option>)}</datalist>
        <datalist id="google-ga4-properties">{assets?.properties.map(x => <option key={x.id} value={x.id}>{x.name} · {x.account}</option>)}</datalist>
        <datalist id="google-ads-accounts">{assets?.ads.filter(x => !x.manager).map(x => <option key={x.id} value={x.id}>{x.name} · {x.currency}</option>)}</datalist>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Search Console property" hint="Exactly as in GSC: https://example.com/ or sc-domain:example.com">
            <input list="google-gsc-properties" name="gscSiteUrl" defaultValue={c?.gscSiteUrl ?? ""} className="input" />
          </Field>
          <Field label="GA4 property ID" hint="Numeric, from GA4 Admin → Property details">
            <input list="google-ga4-properties" name="ga4PropertyId" defaultValue={c?.ga4PropertyId ?? ""} className="input" placeholder="123456789" />
          </Field>
          <Field label="Meta ad account ID" hint="Numbers only (act_ prefix optional)">
            <input name="metaAdAccountId" defaultValue={c?.metaAdAccountId ?? ""} className="input" />
          </Field>
          <Field label="Google Ads customer ID" hint="123-456-7890">
            <input list="google-ads-accounts" name="googleAdsCustomerId" defaultValue={c?.googleAdsCustomerId ?? ""} className="input" />
          </Field>
          <Field label="Facebook Page ID" hint="For publishing posts">
            <input name="facebookPageId" defaultValue={c?.facebookPageId ?? ""} className="input" />
          </Field>
          <Field label="Instagram business account ID" hint="Linked to the Facebook Page above">
            <input name="instagramAccountId" defaultValue={c?.instagramAccountId ?? ""} className="input" />
          </Field>
        </div>
      </Card>

      <Card title="Automation">
        <div className="space-y-3 text-sm">
          <Toggle name="active" checked={c?.active ?? true} label="Active" hint="Included in daily syncs, alerts and scheduled reports" />
          <Toggle name="autoSendReports" checked={c?.autoSendReports ?? false} label="Auto-send reports" hint="Email weekly/monthly reports without waiting for your approval" />
          <Toggle name="autoPublishSocial" checked={c?.autoPublishSocial ?? false} label="Auto-schedule AI posts" hint="AI-generated posts are scheduled straight away (one per day at 10:00) instead of landing in drafts" />
        </div>
      </Card>

      <Card title="Alert thresholds">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Max cost per lead" hint="Critical alert above this">
            <input name="cplMax" type="number" step="any" defaultValue={th.cplMax ?? ""} className="input" />
          </Field>
          <Field label="Min Meta CTR %" hint="Default 0.8">
            <input name="ctrMin" type="number" step="any" defaultValue={th.ctrMin ?? ""} className="input" />
          </Field>
          <Field label="Zero-lead spend" hint="Alert if a day spends this with 0 leads (default 500)">
            <input name="zeroLeadSpend" type="number" step="any" defaultValue={th.zeroLeadSpend ?? ""} className="input" />
          </Field>
          <Field label="Daily spend cap" hint="Alert when total daily spend exceeds">
            <input name="dailySpendMax" type="number" step="any" defaultValue={th.dailySpendMax ?? ""} className="input" />
          </Field>
        </div>
      </Card>

      <div className="flex justify-end">
        <SubmitButton className="btn-primary" pendingText="Saving…">{c ? "Save changes" : "Create client"}</SubmitButton>
      </div>
    </form>
  );
}

function Toggle({ name, checked, label, hint }: { name: string; checked: boolean; label: string; hint: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5 size-4 rounded border-gray-300 text-indigo-600" />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-gray-500">{hint}</span>
      </span>
    </label>
  );
}
